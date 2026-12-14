/* #241 renderer spike: LD_PRELOAD shim for glesgui (dev card only, RAM only, never on a card image).
 *
 * Sits between glesgui and libGL.so.1 and passes every call on. It
 *  - logs one line per frame (glFinish, which glesgui calls once after each swap on X11): draw
 *    calls, vertices, uploads, stencil draws, draws the fast shader path would take, the main
 *    thread's CPU time since the last frame, and how long glFinish waited for the GPU;
 *  - can swap glesgui's NanoVG fragment shader for a variant (rspike_shader.h) at start;
 *    falls back to the stock text if the variant does not compile;
 *  - can record the GL draw stream of one big frame (Overview) for rspike_replay: vertex data,
 *    per-draw uniforms and state, texture sizes (no texture contents, so no fonts or pictures).
 *
 * Environment (all optional):
 *   RSPIKE_SHADER     stock | fast | flat           (default stock)
 *   RSPIKE_LOG        per-frame log                 (default /dev/shm/rspike.log)
 *   RSPIKE_MAX_LINES  stop logging after this many  (default 20000, ~1.5 MB)
 *   RSPIKE_REC        recording prefix              (default /dev/shm/rspike-rec)
 *                     touch <prefix>.go to arm it: the next frame with at least
 *                     RSPIKE_REC_MIN_DRAWS draws (default 300) goes to <prefix>-<n>.bin,
 *                     then the .go file is removed. At most RSPIKE_REC_MAX (default 3) per run.
 */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <GLES2/gl2.h>

#include "rspike_shader.h"
#include "rspike_format.h"

#define MAX_SH 256
#define MAX_PROG 64
#define MAX_TEX 4096
#define MAX_BUF 4096

#define REAL(name) static __typeof__(&name) real_##name
#define LOAD(name) (real_##name ? real_##name : (real_##name = (__typeof__(&name))dlsym(RTLD_NEXT, #name)))

REAL(glShaderSource); REAL(glCompileShader); REAL(glGetShaderiv); REAL(glGetShaderInfoLog);
REAL(glAttachShader); REAL(glUseProgram); REAL(glGetUniformLocation); REAL(glUniform4fv);
REAL(glUniform2fv); REAL(glBindBuffer); REAL(glBufferData); REAL(glVertexAttribPointer);
REAL(glEnableVertexAttribArray); REAL(glDisableVertexAttribArray);
REAL(glActiveTexture); REAL(glBindTexture); REAL(glTexImage2D); REAL(glTexSubImage2D);
REAL(glBlendFuncSeparate); REAL(glEnable); REAL(glDisable); REAL(glStencilFunc); REAL(glStencilOp);
REAL(glStencilOpSeparate); REAL(glStencilMask); REAL(glColorMask); REAL(glCullFace);
REAL(glFrontFace); REAL(glBindFramebuffer); REAL(glViewport); REAL(glDrawArrays); REAL(glFinish);

/* ---- settings ---- */
static int mode_shader;
static FILE *logf;
static long max_lines = 20000, lines;
static char rec_prefix[200] = "/dev/shm/rspike-rec";
static char rec_go[220];
static unsigned rec_min_draws = 300, rec_max = 3, rec_done;

/* ---- shadow state ---- */
static char *sh_src[MAX_SH];      /* original text per shader id */
static unsigned char sh_swapped[MAX_SH];
static GLuint prog_vs[MAX_PROG], prog_fs[MAX_PROG];
static GLint loc_frag[MAX_PROG], loc_view[MAX_PROG];
static float prog_frag[MAX_PROG][44], prog_view[MAX_PROG][2];
static GLuint cur_prog, cur_buf, cur_fbo, active_unit, tex_unit0;
static struct { uint32_t w, h, fmt; } tex_info[MAX_TEX];
static struct rspike_draw st; /* state part of the next draw record */

/* ---- per-frame counters ---- */
static struct {
	unsigned draws, draws_nvg, stencil, fast_ok, fbo_binds, uni4;
	unsigned long verts, buf_bytes, tex_bytes;
	int any;
	struct timespec first_call;
} fr;
static unsigned long frame_no;
static struct timespec t0, cpu_last;

/* ---- recording (only while armed) ---- */
static int armed;
static unsigned char *rec;
static size_t rec_len, rec_cap;

static double ms_between(const struct timespec *a, const struct timespec *b)
{
	return (b->tv_sec - a->tv_sec) * 1e3 + (b->tv_nsec - a->tv_nsec) / 1e6;
}

static void rec_put(uint32_t tag, const void *data, uint32_t len)
{
	size_t need = rec_len + 8 + len;
	if (need > rec_cap) {
		size_t cap = rec_cap ? rec_cap : (1u << 20);
		while (cap < need)
			cap *= 2;
		if (cap > (16u << 20)) { /* never more than 16 MB: the mixer has ~85-120 MB free */
			armed = 0;
			return;
		}
		unsigned char *n = realloc(rec, cap);
		if (!n) {
			armed = 0;
			return;
		}
		rec = n;
		rec_cap = cap;
	}
	memcpy(rec + rec_len, &tag, 4);
	memcpy(rec + rec_len + 4, &len, 4);
	if (len)
		memcpy(rec + rec_len + 8, data, len);
	rec_len = need;
}

static void frame_touch(void)
{
	if (!fr.any) {
		fr.any = 1;
		clock_gettime(CLOCK_MONOTONIC, &fr.first_call);
	}
}

__attribute__((constructor)) static void rspike_init(void)
{
	const char *s;
	char path[256];

	s = getenv("RSPIKE_SHADER");
	if (s && !strcmp(s, "fast"))
		mode_shader = RSPIKE_FAST;
	else if (s && !strcmp(s, "flat"))
		mode_shader = RSPIKE_FLAT;
	if ((s = getenv("RSPIKE_MAX_LINES")))
		max_lines = rspike_num(s);
	if ((s = getenv("RSPIKE_REC")) && strlen(s) < sizeof rec_prefix)
		strcpy(rec_prefix, s);
	snprintf(rec_go, sizeof rec_go, "%s.go", rec_prefix);
	if ((s = getenv("RSPIKE_REC_MIN_DRAWS")))
		rec_min_draws = (unsigned)rspike_num(s);
	if ((s = getenv("RSPIKE_REC_MAX")))
		rec_max = (unsigned)rspike_num(s);
	s = getenv("RSPIKE_LOG");
	snprintf(path, sizeof path, "%s", s ? s : "/dev/shm/rspike.log");
	logf = fopen(path, "a");
	if (logf) {
		setvbuf(logf, NULL, _IOFBF, 1 << 16);
		fprintf(logf, "# rspike pid %d shader %s\n", (int)getpid(),
			mode_shader == RSPIKE_FAST ? "fast" : mode_shader == RSPIKE_FLAT ? "flat" : "stock");
		fprintf(logf, "# frame t_ms draws nvg stencil fast_ok fbo uni4 verts buf_kb tex_kb "
			      "cpu_ms flush_ms finish_ms\n");
		fflush(logf);
	}
	clock_gettime(CLOCK_MONOTONIC, &t0);
	clock_gettime(CLOCK_THREAD_CPUTIME_ID, &cpu_last);
	st.blend[0] = GL_ONE;
	st.blend[1] = GL_ZERO;
	st.blend[2] = GL_ONE;
	st.blend[3] = GL_ZERO;
	st.st_func = GL_ALWAYS;
	st.st_mask = st.st_wmask = 0xffffffffu;
	for (int f = 0; f < 2; f++)
		st.st_op[f][0] = st.st_op[f][1] = st.st_op[f][2] = GL_KEEP;
	st.cmask[0] = st.cmask[1] = st.cmask[2] = st.cmask[3] = 1;
	st.cull_face = GL_BACK;
	st.front_face = GL_CCW;
}

/* ---- shaders ---- */

void glShaderSource(GLuint shader, GLsizei count, const GLchar *const *string, const GLint *length)
{
	size_t total = 0;
	char *src, *var;

	LOAD(glShaderSource);
	if (shader >= MAX_SH || count <= 0 || !string) {
		real_glShaderSource(shader, count, string, length);
		return;
	}
	for (GLsizei i = 0; i < count; i++)
		total += (length && length[i] >= 0) ? (size_t)length[i] : strlen(string[i]);
	src = malloc(total + 1);
	if (!src) {
		real_glShaderSource(shader, count, string, length);
		return;
	}
	total = 0;
	for (GLsizei i = 0; i < count; i++) {
		size_t n = (length && length[i] >= 0) ? (size_t)length[i] : strlen(string[i]);
		memcpy(src + total, string[i], n);
		total += n;
	}
	src[total] = 0;
	free(sh_src[shader]);
	sh_src[shader] = src;
	sh_swapped[shader] = 0;
	var = rspike_variant(src, mode_shader);
	if (var) {
		const GLchar *one = var;
		real_glShaderSource(shader, 1, &one, NULL);
		sh_swapped[shader] = 1;
		free(var);
		if (logf)
			fprintf(logf, "# shader %u: variant set\n", shader);
	} else {
		real_glShaderSource(shader, count, string, length);
	}
}

void glCompileShader(GLuint shader)
{
	GLint ok = 0;

	LOAD(glCompileShader);
	real_glCompileShader(shader);
	if (shader >= MAX_SH || !sh_swapped[shader])
		return;
	LOAD(glGetShaderiv);
	real_glGetShaderiv(shader, GL_COMPILE_STATUS, &ok);
	if (ok)
		return;
	if (logf) { /* our variant failed: log why, then compile the stock text */
		char info[1024] = "";
		LOAD(glGetShaderInfoLog);
		real_glGetShaderInfoLog(shader, sizeof info, NULL, info);
		fprintf(logf, "# shader %u: variant failed, stock used: %s\n", shader, info);
		fflush(logf);
	}
	const GLchar *one = sh_src[shader];
	LOAD(glShaderSource);
	real_glShaderSource(shader, 1, &one, NULL);
	sh_swapped[shader] = 0;
	real_glCompileShader(shader);
}

void glAttachShader(GLuint program, GLuint shader)
{
	LOAD(glAttachShader);
	real_glAttachShader(program, shader);
	if (program >= MAX_PROG || shader >= MAX_SH || !sh_src[shader])
		return;
	if (rspike_is_nvg_frag(sh_src[shader]))
		prog_fs[program] = shader;
	else if (strstr(sh_src[shader], "gl_Position"))
		prog_vs[program] = shader;
}

void glUseProgram(GLuint program)
{
	LOAD(glUseProgram);
	real_glUseProgram(program);
	cur_prog = program;
}

GLint glGetUniformLocation(GLuint program, const GLchar *name)
{
	LOAD(glGetUniformLocation);
	GLint loc = real_glGetUniformLocation(program, name);
	if (program < MAX_PROG && name) {
		if (!strcmp(name, "frag"))
			loc_frag[program] = loc + 1; /* +1: 0 means unknown */
		else if (!strcmp(name, "viewSize"))
			loc_view[program] = loc + 1;
	}
	return loc;
}

void glUniform4fv(GLint location, GLsizei count, const GLfloat *value)
{
	LOAD(glUniform4fv);
	real_glUniform4fv(location, count, value);
	fr.uni4++;
	if (cur_prog < MAX_PROG && value && loc_frag[cur_prog] && location == loc_frag[cur_prog] - 1)
		memcpy(prog_frag[cur_prog], value, sizeof(float) * 4 * (count > 11 ? 11 : count));
}

void glUniform2fv(GLint location, GLsizei count, const GLfloat *value)
{
	LOAD(glUniform2fv);
	real_glUniform2fv(location, count, value);
	if (cur_prog < MAX_PROG && value && loc_view[cur_prog] && location == loc_view[cur_prog] - 1)
		memcpy(prog_view[cur_prog], value, sizeof(float) * 2);
}

/* ---- buffers, attributes, textures ---- */

void glBindBuffer(GLenum target, GLuint buffer)
{
	LOAD(glBindBuffer);
	real_glBindBuffer(target, buffer);
	if (target == GL_ARRAY_BUFFER)
		cur_buf = buffer;
}

void glBufferData(GLenum target, GLsizeiptr size, const void *data, GLenum usage)
{
	LOAD(glBufferData);
	frame_touch();
	real_glBufferData(target, size, data, usage);
	if (target != GL_ARRAY_BUFFER)
		return;
	fr.buf_bytes += (unsigned long)size;
	if (armed && data && size > 0 && size < (32 << 20)) {
		size_t n = 4 + (size_t)size;
		unsigned char *tmp = malloc(n);
		if (tmp) {
			uint32_t id = cur_buf;
			memcpy(tmp, &id, 4);
			memcpy(tmp + 4, data, (size_t)size);
			rec_put(RSPIKE_TAG_BUF, tmp, (uint32_t)n);
			free(tmp);
		}
	}
}

void glVertexAttribPointer(GLuint index, GLint size, GLenum type, GLboolean normalized, GLsizei stride,
			   const void *pointer)
{
	LOAD(glVertexAttribPointer);
	real_glVertexAttribPointer(index, size, type, normalized, stride, pointer);
	if (index < 2) {
		st.attr_size[index] = (uint32_t)size;
		st.attr_stride[index] = (uint32_t)stride;
		st.attr_off[index] = (uint32_t)(uintptr_t)pointer;
		st.attr_type[index] = type;
	}
}

void glEnableVertexAttribArray(GLuint index)
{
	LOAD(glEnableVertexAttribArray);
	real_glEnableVertexAttribArray(index);
	if (index < 2)
		st.attr_on[index] = 1;
}

void glDisableVertexAttribArray(GLuint index)
{
	LOAD(glDisableVertexAttribArray);
	real_glDisableVertexAttribArray(index);
	if (index < 2)
		st.attr_on[index] = 0;
}

void glActiveTexture(GLenum texture)
{
	LOAD(glActiveTexture);
	real_glActiveTexture(texture);
	active_unit = texture - GL_TEXTURE0;
}

void glBindTexture(GLenum target, GLuint texture)
{
	LOAD(glBindTexture);
	real_glBindTexture(target, texture);
	if (target == GL_TEXTURE_2D && active_unit == 0)
		tex_unit0 = texture;
}

static unsigned bytes_per_pixel(GLenum format, GLenum type)
{
	if (type == GL_UNSIGNED_SHORT_5_6_5 || type == GL_UNSIGNED_SHORT_4_4_4_4 ||
	    type == GL_UNSIGNED_SHORT_5_5_5_1)
		return 2;
	switch (format) {
	case GL_ALPHA:
	case GL_LUMINANCE:
		return 1;
	case GL_LUMINANCE_ALPHA:
		return 2;
	case GL_RGB:
		return 3;
	default:
		return 4;
	}
}

void glTexImage2D(GLenum target, GLint level, GLint internalformat, GLsizei width, GLsizei height,
		  GLint border, GLenum format, GLenum type, const void *pixels)
{
	LOAD(glTexImage2D);
	frame_touch();
	real_glTexImage2D(target, level, internalformat, width, height, border, format, type, pixels);
	if (pixels)
		fr.tex_bytes += (unsigned long)width * height * bytes_per_pixel(format, type);
	if (target == GL_TEXTURE_2D && level == 0 && active_unit == 0 && tex_unit0 < MAX_TEX) {
		tex_info[tex_unit0].w = (uint32_t)width;
		tex_info[tex_unit0].h = (uint32_t)height;
		tex_info[tex_unit0].fmt = format;
	}
}

void glTexSubImage2D(GLenum target, GLint level, GLint xoffset, GLint yoffset, GLsizei width,
		     GLsizei height, GLenum format, GLenum type, const void *pixels)
{
	LOAD(glTexSubImage2D);
	frame_touch();
	real_glTexSubImage2D(target, level, xoffset, yoffset, width, height, format, type, pixels);
	fr.tex_bytes += (unsigned long)width * height * bytes_per_pixel(format, type);
}

/* ---- fixed-function state ---- */

void glBlendFuncSeparate(GLenum sfactorRGB, GLenum dfactorRGB, GLenum sfactorAlpha, GLenum dfactorAlpha)
{
	LOAD(glBlendFuncSeparate);
	real_glBlendFuncSeparate(sfactorRGB, dfactorRGB, sfactorAlpha, dfactorAlpha);
	st.blend[0] = sfactorRGB;
	st.blend[1] = dfactorRGB;
	st.blend[2] = sfactorAlpha;
	st.blend[3] = dfactorAlpha;
}

static void cap_set(GLenum cap, uint32_t on)
{
	if (cap == GL_BLEND)
		st.blend_on = on;
	else if (cap == GL_STENCIL_TEST)
		st.stencil_on = on;
	else if (cap == GL_CULL_FACE)
		st.cull_on = on;
	else if (cap == GL_SCISSOR_TEST)
		st.scissor_on = on;
}

void glEnable(GLenum cap)
{
	LOAD(glEnable);
	real_glEnable(cap);
	cap_set(cap, 1);
}

void glDisable(GLenum cap)
{
	LOAD(glDisable);
	real_glDisable(cap);
	cap_set(cap, 0);
}

void glStencilFunc(GLenum func, GLint ref, GLuint mask)
{
	LOAD(glStencilFunc);
	real_glStencilFunc(func, ref, mask);
	st.st_func = func;
	st.st_ref = (uint32_t)ref;
	st.st_mask = mask;
}

void glStencilOp(GLenum fail, GLenum zfail, GLenum zpass)
{
	LOAD(glStencilOp);
	real_glStencilOp(fail, zfail, zpass);
	for (int f = 0; f < 2; f++) {
		st.st_op[f][0] = fail;
		st.st_op[f][1] = zfail;
		st.st_op[f][2] = zpass;
	}
}

void glStencilOpSeparate(GLenum face, GLenum sfail, GLenum dpfail, GLenum dppass)
{
	LOAD(glStencilOpSeparate);
	real_glStencilOpSeparate(face, sfail, dpfail, dppass);
	for (int f = 0; f < 2; f++) {
		if ((f == 0 && face == GL_BACK) || (f == 1 && face == GL_FRONT))
			continue;
		st.st_op[f][0] = sfail;
		st.st_op[f][1] = dpfail;
		st.st_op[f][2] = dppass;
	}
}

void glStencilMask(GLuint mask)
{
	LOAD(glStencilMask);
	real_glStencilMask(mask);
	st.st_wmask = mask;
}

void glColorMask(GLboolean red, GLboolean green, GLboolean blue, GLboolean alpha)
{
	LOAD(glColorMask);
	real_glColorMask(red, green, blue, alpha);
	st.cmask[0] = red;
	st.cmask[1] = green;
	st.cmask[2] = blue;
	st.cmask[3] = alpha;
}

void glCullFace(GLenum mode)
{
	LOAD(glCullFace);
	real_glCullFace(mode);
	st.cull_face = mode;
}

void glFrontFace(GLenum mode)
{
	LOAD(glFrontFace);
	real_glFrontFace(mode);
	st.front_face = mode;
}

void glBindFramebuffer(GLenum target, GLuint framebuffer)
{
	LOAD(glBindFramebuffer);
	frame_touch();
	real_glBindFramebuffer(target, framebuffer);
	cur_fbo = framebuffer;
	fr.fbo_binds++;
}

void glViewport(GLint x, GLint y, GLsizei width, GLsizei height)
{
	LOAD(glViewport);
	real_glViewport(x, y, width, height);
	st.vp[0] = x;
	st.vp[1] = y;
	st.vp[2] = width;
	st.vp[3] = height;
}

/* ---- draws and frames ---- */

void glDrawArrays(GLenum mode, GLint first, GLsizei count)
{
	LOAD(glDrawArrays);
	frame_touch();
	real_glDrawArrays(mode, first, count);
	fr.draws++;
	fr.verts += (unsigned long)count;
	if (st.stencil_on)
		fr.stencil++;
	int nvg = cur_prog < MAX_PROG && prog_fs[cur_prog];
	if (nvg) {
		fr.draws_nvg++;
		if (rspike_fast_eligible(prog_frag[cur_prog]))
			fr.fast_ok++;
	}
	if (!armed)
		return;
	st.mode = mode;
	st.first = (uint32_t)first;
	st.count = (uint32_t)count;
	st.prog_is_nvg = (uint32_t)nvg;
	st.buf = cur_buf;
	st.fbo = cur_fbo;
	if (cur_prog < MAX_PROG) {
		memcpy(st.frag, prog_frag[cur_prog], sizeof st.frag);
		memcpy(st.view, prog_view[cur_prog], sizeof st.view);
	}
	if (tex_unit0 && tex_unit0 < MAX_TEX) {
		st.tex_w = tex_info[tex_unit0].w;
		st.tex_h = tex_info[tex_unit0].h;
		st.tex_fmt = tex_info[tex_unit0].fmt;
	} else {
		st.tex_w = st.tex_h = st.tex_fmt = 0;
	}
	rec_put(RSPIKE_TAG_DRAW, &st, sizeof st);
}

static void rec_begin(void)
{
	struct rspike_hdr h = { RSPIKE_VERSION, (uint32_t)frame_no, (uint32_t)mode_shader, 0 };

	rec_len = 0;
	armed = 1;
	rec_put(RSPIKE_TAG_HDR, &h, sizeof h);
	/* the stock sources of the NanoVG program(s), for the replay to build its variants */
	for (int p = 0; p < MAX_PROG; p++) {
		if (!prog_fs[p] || !prog_vs[p] || !sh_src[prog_fs[p]] || !sh_src[prog_vs[p]])
			continue;
		rec_put(RSPIKE_TAG_SRC_VS, sh_src[prog_vs[p]], (uint32_t)strlen(sh_src[prog_vs[p]]) + 1);
		rec_put(RSPIKE_TAG_SRC_FS, sh_src[prog_fs[p]], (uint32_t)strlen(sh_src[prog_fs[p]]) + 1);
		break;
	}
}

static void rec_free(void)
{
	free(rec);
	rec = NULL;
	rec_len = rec_cap = 0;
}

/* a frame over the cap: logged, the trigger removed and counted, so it is not tried again each frame */
static void rec_overflow(void)
{
	if (logf) {
		fprintf(logf, "# recording frame %lu stopped: over 16 MB\n", frame_no);
		fflush(logf);
	}
	rec_done++;
	unlink(rec_go);
	rec_free();
}

static void rec_end_frame(void)
{
	char path[256];
	FILE *f;

	if (!armed) {
		if (rec) /* ran out of room during the frame */
			rec_overflow();
		return;
	}
	if (fr.draws < rec_min_draws) {
		rec_begin(); /* too small: drop it, stay armed for the next frame */
		return;
	}
	rec_put(RSPIKE_TAG_END, NULL, 0);
	if (!armed) { /* ran out of room */
		rec_overflow();
		return;
	}
	uint32_t frame32 = (uint32_t)frame_no; /* the header's frame: this one, as in the log */
	memcpy(rec + 8 + offsetof(struct rspike_hdr, frame), &frame32, 4);
	snprintf(path, sizeof path, "%s-%u.bin", rec_prefix, rec_done);
	f = fopen(path, "wb");
	if (f) {
		fwrite(rec, 1, rec_len, f);
		fclose(f);
	}
	if (logf)
		fprintf(logf, "# recorded frame %lu (%u draws) to %s\n", frame_no, fr.draws, path);
	rec_done++;
	armed = 0;
	unlink(rec_go);
	rec_free();
}

void glFinish(void)
{
	struct timespec a, b, cpu;

	LOAD(glFinish);
	clock_gettime(CLOCK_MONOTONIC, &a);
	real_glFinish();
	clock_gettime(CLOCK_MONOTONIC, &b);
	clock_gettime(CLOCK_THREAD_CPUTIME_ID, &cpu);
	frame_no++;
	if (logf && lines < max_lines && fr.any) {
		fprintf(logf, "%lu %.1f %u %u %u %u %u %u %lu %.1f %.1f %.2f %.2f %.2f\n", frame_no,
			ms_between(&t0, &a), fr.draws, fr.draws_nvg, fr.stencil, fr.fast_ok, fr.fbo_binds,
			fr.uni4, fr.verts, fr.buf_bytes / 1024.0, fr.tex_bytes / 1024.0,
			ms_between(&cpu_last, &cpu), ms_between(&fr.first_call, &a), ms_between(&a, &b));
		if (++lines % 32 == 0)
			fflush(logf);
	}
	rec_end_frame();
	if (!armed && rec_done < rec_max && access(rec_go, F_OK) == 0)
		rec_begin();
	memset(&fr, 0, sizeof fr);
	cpu_last = cpu;
}
