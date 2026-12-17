/* #241 renderer spike: replay a frame recorded by rspike_shim on the mixer's GPU (dev card only).
 *
 * Off screen: a GBM device on lima's render node, a surfaceless EGL context and a 1024x600
 * framebuffer object. It never opens the display, Weston or the FIFO, and writes only the
 * optional picture (--ppm) where it is told. Runs next to the stock UI.
 *
 *   rspike_replay rec.bin [--shader stock|fast|flat] [--batch] [--clear] [--rgb565]
 *                         [--reps N] [--ppm out.ppm] [--compare] [--parse-only]
 *
 *   --shader   the NanoVG fragment shader as recorded (stock) or a variant (rspike_shader.h)
 *   --batch    a purpose-built renderer's way: runs of plain solid fills without a scissor or
 *              stencil merged into single draws with per-vertex colour and a 1-line shader;
 *              everything else drawn as recorded
 *   --clear    clear before each frame (glesgui does not, so the GPU reloads the last picture)
 *   --compare  draw once with the stock shader and once as asked, on a cleared buffer,
 *              and count the pixels that differ (textures are blank in both)
 *
 * Prints per repetition: start time (CLOCK_MONOTONIC, to match a lima kernel trace), CPU submit
 * time, glFinish wait, total; then min and median. Textures are blank stand-ins of the recorded
 * size and format: sampling costs the same, the picture shows no text or images.
 */
#define _GNU_SOURCE
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <GLES2/gl2.h>
#include <GLES2/gl2ext.h>
#include <gbm.h>

#include "rspike_shader.h"
#include "rspike_format.h"

#define MAX_IDS 4096
#define MAX_TEX 64

struct draw {
	struct rspike_draw d;
	GLuint glbuf;            /* 0: its vertex data was not in the recording */
	const unsigned char *cpu; /* the same bytes, for --batch */
	uint32_t cpu_len;
};

struct seg {
	int draw;               /* index into draws, or -1 for a batch */
	GLint first;
	GLsizei count;
	GLuint fbo;
	int32_t vp[4];
	float view[2];
};

static struct draw *draws;
static int ndraws;
static struct seg *segs;
static int nsegs, nmerged;
static GLuint batch_vbo, fbo[2], prog_nvg, prog_batch;
static GLint loc_frag, loc_view, loc_tex, loc_bview;
static struct { uint32_t w, h, fmt; GLuint id; } texs[MAX_TEX];
static int ntexs, skipped;
static int width = 1024, height = 600;
static int nogl; /* --parse-only: read and sum up the recording, no GPU (PC check under qemu) */

static double now_ms(void)
{
	struct timespec t;
	clock_gettime(CLOCK_MONOTONIC, &t);
	return t.tv_sec * 1e3 + t.tv_nsec / 1e6;
}

static void die(const char *m)
{
	fprintf(stderr, "rspike_replay: %s\n", m);
	exit(1);
}

static int find_lima(char *path, size_t n)
{
	for (int i = 128; i < 192; i++) {
		char l[96], t[256];
		snprintf(l, sizeof l, "/sys/class/drm/renderD%d/device/driver", i);
		ssize_t k = readlink(l, t, sizeof t - 1);
		if (k <= 0)
			continue;
		t[k] = 0;
		const char *b = strrchr(t, '/');
		if (!strcmp(b ? b + 1 : t, "lima")) {
			snprintf(path, n, "/dev/dri/renderD%d", i);
			return 1;
		}
	}
	return 0;
}

static void gl_init(void)
{
	char node[64];
	EGLint major, minor, n;
	EGLConfig cfg;
	static const EGLint cfg_attr[] = { EGL_RENDERABLE_TYPE, EGL_OPENGL_ES2_BIT, EGL_NONE };
	static const EGLint ctx_attr[] = { EGL_CONTEXT_CLIENT_VERSION, 2, EGL_NONE };

	if (!find_lima(node, sizeof node))
		die("no lima render node");
	int fd = open(node, O_RDWR | O_CLOEXEC);
	if (fd < 0)
		die("cannot open the lima render node");
	struct gbm_device *gbm = gbm_create_device(fd);
	if (!gbm)
		die("gbm_create_device failed");
	PFNEGLGETPLATFORMDISPLAYEXTPROC get_dpy =
		(PFNEGLGETPLATFORMDISPLAYEXTPROC)eglGetProcAddress("eglGetPlatformDisplayEXT");
	if (!get_dpy)
		die("no eglGetPlatformDisplayEXT");
	EGLDisplay dpy = get_dpy(EGL_PLATFORM_GBM_KHR, gbm, NULL);
	if (dpy == EGL_NO_DISPLAY || !eglInitialize(dpy, &major, &minor))
		die("eglInitialize failed");
	eglBindAPI(EGL_OPENGL_ES_API);
	if (!eglChooseConfig(dpy, cfg_attr, &cfg, 1, &n) || n < 1)
		die("no EGL config");
	EGLContext ctx = eglCreateContext(dpy, cfg, EGL_NO_CONTEXT, ctx_attr);
	if (ctx == EGL_NO_CONTEXT || !eglMakeCurrent(dpy, EGL_NO_SURFACE, EGL_NO_SURFACE, ctx))
		die("no surfaceless GLES2 context");
	const char *r = (const char *)glGetString(GL_RENDERER);
	printf("# %s on %s, %s\n", r, node, (const char *)glGetString(GL_VERSION));
	if (!r || !strstr(r, "Mali"))
		die("not the Mali GPU (a software renderer would time the CPU)");
	const char *ext = (const char *)glGetString(GL_EXTENSIONS);
	printf("# timer queries: %s\n", ext && strstr(ext, "GL_EXT_disjoint_timer_query") ? "advertised" : "none");
}

static void make_fbos(int rgb565)
{
	const char *ext = (const char *)glGetString(GL_EXTENSIONS);
	int packed = ext && strstr(ext, "GL_OES_packed_depth_stencil");

	for (int i = 0; i < 2; i++) {
		GLuint rb[2];
		glGenFramebuffers(1, &fbo[i]);
		glBindFramebuffer(GL_FRAMEBUFFER, fbo[i]);
		glGenRenderbuffers(2, rb);
		glBindRenderbuffer(GL_RENDERBUFFER, rb[0]);
		glRenderbufferStorage(GL_RENDERBUFFER, rgb565 ? GL_RGB565 : GL_RGBA8_OES, width, height);
		glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, rb[0]);
		glBindRenderbuffer(GL_RENDERBUFFER, rb[1]);
		if (packed) {
			glRenderbufferStorage(GL_RENDERBUFFER, GL_DEPTH24_STENCIL8_OES, width, height);
			glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, GL_RENDERBUFFER, rb[1]);
		} else {
			glRenderbufferStorage(GL_RENDERBUFFER, GL_STENCIL_INDEX8, width, height);
		}
		glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_STENCIL_ATTACHMENT, GL_RENDERBUFFER, rb[1]);
		if (glCheckFramebufferStatus(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE)
			die("framebuffer incomplete");
		glClearColor(0, 0, 0, 1);
		glClearStencil(0);
		glClear(GL_COLOR_BUFFER_BIT | GL_STENCIL_BUFFER_BIT);
	}
	printf("# framebuffer %dx%d %s, stencil %s\n", width, height, rgb565 ? "RGB565" : "RGBA8",
	       packed ? "D24S8" : "S8");
}

static GLuint compile(GLenum type, const char *src)
{
	GLint ok = 0;
	GLuint s = glCreateShader(type);
	glShaderSource(s, 1, &src, NULL);
	glCompileShader(s);
	glGetShaderiv(s, GL_COMPILE_STATUS, &ok);
	if (!ok) {
		char log[2048] = "";
		glGetShaderInfoLog(s, sizeof log, NULL, log);
		fprintf(stderr, "%s\n", log);
		die("shader does not compile");
	}
	return s;
}

static GLuint link_prog(const char *vs, const char *fs, const char *const *attrs, int nattrs)
{
	GLint ok = 0;
	GLuint p = glCreateProgram();
	glAttachShader(p, compile(GL_VERTEX_SHADER, vs));
	glAttachShader(p, compile(GL_FRAGMENT_SHADER, fs));
	for (int i = 0; i < nattrs; i++)
		glBindAttribLocation(p, (GLuint)i, attrs[i]);
	glLinkProgram(p);
	glGetProgramiv(p, GL_LINK_STATUS, &ok);
	if (!ok)
		die("program does not link");
	return p;
}

static const char batch_vs[] =
	"uniform vec2 viewSize;\n"
	"attribute vec2 vertex; attribute vec2 tcoord; attribute vec4 color; attribute float smult;\n"
	"varying vec2 ft; varying vec4 col; varying float sm;\n"
	"void main(void) {\n"
	"\tft = tcoord; col = color; sm = smult;\n"
	"\tgl_Position = vec4(2.0*vertex.x/viewSize.x - 1.0, 1.0 - 2.0*vertex.y/viewSize.y, 0, 1);\n"
	"}\n";
static const char batch_fs[] =
	"precision mediump float;\n"
	"varying vec2 ft; varying vec4 col; varying float sm;\n"
	"void main(void) {\n"
	"\tgl_FragColor = col * (min(1.0, (1.0-abs(ft.x*2.0-1.0))*sm) * min(1.0, ft.y));\n"
	"}\n";

static void make_programs(const char *vs, const char *fs, int mode)
{
	static const char *const nvg_attrs[] = { "vertex", "tcoord" };
	static const char *const b_attrs[] = { "vertex", "tcoord", "color", "smult" };
	char *var = rspike_variant(fs, mode);

	if (mode != RSPIKE_STOCK && !var)
		die("the recorded fragment shader is not the expected NanoVG shader");
	prog_nvg = link_prog(vs, var ? var : fs, nvg_attrs, 2);
	free(var);
	loc_frag = glGetUniformLocation(prog_nvg, "frag");
	loc_view = glGetUniformLocation(prog_nvg, "viewSize");
	loc_tex = glGetUniformLocation(prog_nvg, "tex");
	prog_batch = link_prog(batch_vs, batch_fs, b_attrs, 4);
	loc_bview = glGetUniformLocation(prog_batch, "viewSize");
}

static GLuint dummy_tex(uint32_t w, uint32_t h, uint32_t fmt)
{
	GLenum f;
	int bpp;

	for (int i = 0; i < ntexs; i++)
		if (texs[i].w == w && texs[i].h == h && texs[i].fmt == fmt)
			return texs[i].id;
	if (ntexs == MAX_TEX || !w || !h || w > 4096 || h > 4096)
		return 0;
	switch (fmt) {
	case GL_ALPHA: f = GL_ALPHA; bpp = 1; break;
	case GL_LUMINANCE: case 0x1903 /* GL_RED */: f = GL_LUMINANCE; bpp = 1; break;
	case GL_LUMINANCE_ALPHA: f = GL_LUMINANCE_ALPHA; bpp = 2; break;
	case GL_RGB: f = GL_RGB; bpp = 3; break;
	default: f = GL_RGBA; bpp = 4; break;
	}
	void *zero = calloc((size_t)w * h, (size_t)bpp);
	GLuint id;
	glGenTextures(1, &id);
	glBindTexture(GL_TEXTURE_2D, id);
	glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
	glTexImage2D(GL_TEXTURE_2D, 0, (GLint)f, (GLsizei)w, (GLsizei)h, 0, f, GL_UNSIGNED_BYTE, zero);
	free(zero);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
	texs[ntexs].w = w;
	texs[ntexs].h = h;
	texs[ntexs].fmt = fmt;
	texs[ntexs].id = id;
	return texs[ntexs++].id;
}

/* Walks the recording: uploads vertex buffers, collects draws, returns the stock sources. */
static void load(const unsigned char *p, size_t len, const char **vs, const char **fs)
{
	GLuint map[MAX_IDS] = { 0 };
	const unsigned char *cpu[MAX_IDS] = { 0 };
	uint32_t cpu_len[MAX_IDS] = { 0 };
	size_t off = 0;
	int cap = 0;

	*vs = *fs = NULL;
	while (off + 8 <= len) {
		uint32_t tag, n;
		memcpy(&tag, p + off, 4);
		memcpy(&n, p + off + 4, 4);
		const unsigned char *d = p + off + 8;
		if (off + 8 + n > len)
			die("recording cut short");
		off += 8 + (size_t)n;
		if (tag == RSPIKE_TAG_HDR) {
			struct rspike_hdr h;
			if (n < sizeof h)
				die("bad header");
			memcpy(&h, d, sizeof h);
			if (h.version != RSPIKE_VERSION)
				die("recording version differs");
			printf("# recorded frame %u (shader mode %u at recording)\n", h.frame, h.shader_mode);
		} else if (tag == RSPIKE_TAG_SRC_VS && n && d[n - 1] == 0) {
			*vs = (const char *)d;
		} else if (tag == RSPIKE_TAG_SRC_FS && n && d[n - 1] == 0) {
			*fs = (const char *)d;
		} else if (tag == RSPIKE_TAG_BUF && n >= 4) {
			uint32_t id;
			memcpy(&id, d, 4);
			if (id >= MAX_IDS)
				continue;
			GLuint b = 1;
			if (!nogl) {
				glGenBuffers(1, &b);
				glBindBuffer(GL_ARRAY_BUFFER, b);
				glBufferData(GL_ARRAY_BUFFER, n - 4, d + 4, GL_STATIC_DRAW);
			}
			map[id] = b;
			cpu[id] = d + 4;
			cpu_len[id] = n - 4;
		} else if (tag == RSPIKE_TAG_DRAW && n == sizeof(struct rspike_draw)) {
			if (ndraws == cap) {
				cap = cap ? cap * 2 : 1024;
				draws = realloc(draws, sizeof *draws * (size_t)cap);
				if (!draws)
					die("out of memory");
			}
			struct draw *w = &draws[ndraws++];
			memcpy(&w->d, d, sizeof w->d);
			uint32_t id = w->d.buf < MAX_IDS ? w->d.buf : 0;
			w->glbuf = map[id];
			w->cpu = cpu[id];
			w->cpu_len = cpu_len[id];
		} else if (tag == RSPIKE_TAG_END) {
			break;
		}
	}
	if (!*vs || !*fs)
		die("no shader sources in the recording");
	printf("# %d draws\n", ndraws);
}

static int mergeable(const struct draw *w)
{
	const struct rspike_draw *d = &w->d;
	return d->prog_is_nvg && rspike_fast_eligible(d->frag) && !d->stencil_on && d->blend_on &&
	       d->blend[0] == GL_ONE && d->blend[1] == GL_ONE_MINUS_SRC_ALPHA && d->blend[2] == GL_ONE &&
	       d->blend[3] == GL_ONE_MINUS_SRC_ALPHA && d->cmask[0] && d->cmask[1] && d->cmask[2] &&
	       d->cmask[3] && w->cpu && d->attr_on[0] && d->attr_on[1] && d->attr_type[0] == GL_FLOAT &&
	       d->attr_type[1] == GL_FLOAT && d->attr_size[0] == 2 && d->attr_size[1] == 2 &&
	       (d->mode == GL_TRIANGLES || d->mode == GL_TRIANGLE_STRIP || d->mode == GL_TRIANGLE_FAN);
}

/* Fetch vertex i of a draw as 9 floats: x y u v r g b a strokeMult. 0 when out of range. */
static int fetch(const struct draw *w, uint32_t i, float *o)
{
	const struct rspike_draw *d = &w->d;
	uint32_t stride[2];
	for (int a = 0; a < 2; a++)
		stride[a] = d->attr_stride[a] ? d->attr_stride[a] : 8;
	size_t p0 = d->attr_off[0] + (size_t)i * stride[0], p1 = d->attr_off[1] + (size_t)i * stride[1];
	if (p0 + 8 > w->cpu_len || p1 + 8 > w->cpu_len)
		return 0;
	memcpy(o, w->cpu + p0, 8);
	memcpy(o + 2, w->cpu + p1, 8);
	memcpy(o + 4, &d->frag[24], 16); /* innerCol, premultiplied by NanoVG */
	o[8] = d->frag[40];               /* strokeMult */
	return 1;
}

static void build_segments(int batch)
{
	size_t cap = 0, nv = 0;
	float *v = NULL;

	segs = calloc((size_t)ndraws + 1, sizeof *segs);
	if (!segs)
		die("out of memory");
	for (int i = 0; i < ndraws; i++) {
		struct draw *w = &draws[i];
		if (!batch || !mergeable(w)) {
			struct seg *s = &segs[nsegs++];
			s->draw = i;
			continue;
		}
		struct seg *s = nsegs ? &segs[nsegs - 1] : NULL;
		if (!s || s->draw >= 0 || s->fbo != w->d.fbo || memcmp(s->vp, w->d.vp, sizeof s->vp)) {
			s = &segs[nsegs++];
			s->draw = -1;
			s->first = (GLint)nv;
			s->count = 0;
			s->fbo = w->d.fbo;
			memcpy(s->vp, w->d.vp, sizeof s->vp);
			memcpy(s->view, w->d.view, sizeof s->view);
		}
		uint32_t c = w->d.count, f = w->d.first, ntri;
		ntri = w->d.mode == GL_TRIANGLES ? c / 3 : (c >= 3 ? c - 2 : 0);
		if (cap < (nv + (size_t)ntri * 3) * 9) {
			cap = (nv + (size_t)ntri * 3) * 9 * 2 + 4096;
			v = realloc(v, cap * sizeof *v);
			if (!v)
				die("out of memory");
		}
		for (uint32_t t = 0; t < ntri; t++) {
			uint32_t k[3];
			if (w->d.mode == GL_TRIANGLES) {
				k[0] = f + 3 * t; k[1] = k[0] + 1; k[2] = k[0] + 2;
			} else if (w->d.mode == GL_TRIANGLE_FAN) {
				k[0] = f; k[1] = f + t + 1; k[2] = f + t + 2;
			} else if (t & 1) { /* strip: keep the winding of odd triangles */
				k[0] = f + t + 1; k[1] = f + t; k[2] = f + t + 2;
			} else {
				k[0] = f + t; k[1] = f + t + 1; k[2] = f + t + 2;
			}
			float tri[27];
			if (!fetch(w, k[0], tri) || !fetch(w, k[1], tri + 9) || !fetch(w, k[2], tri + 18))
				continue;
			memcpy(v + nv * 9, tri, sizeof tri);
			nv += 3;
			s->count += 3;
		}
		nmerged++;
	}
	if (nv && !nogl) {
		glGenBuffers(1, &batch_vbo);
		glBindBuffer(GL_ARRAY_BUFFER, batch_vbo);
		glBufferData(GL_ARRAY_BUFFER, (GLsizeiptr)(nv * 9 * sizeof *v), v, GL_STATIC_DRAW);
	}
	free(v);
	printf("# %d draws -> %d draw calls (%d merged into batches)\n", ndraws, nsegs, nmerged);
}

static void draw_one(const struct draw *w)
{
	const struct rspike_draw *d = &w->d;

	if (!w->glbuf || !d->prog_is_nvg) {
		skipped++;
		return;
	}
	glBindFramebuffer(GL_FRAMEBUFFER, fbo[d->fbo ? 1 : 0]);
	glViewport(d->vp[0], d->vp[1], d->vp[2], d->vp[3]);
	if (d->blend_on) {
		glEnable(GL_BLEND);
		glBlendFuncSeparate(d->blend[0], d->blend[1], d->blend[2], d->blend[3]);
	} else {
		glDisable(GL_BLEND);
	}
	if (d->stencil_on) {
		glEnable(GL_STENCIL_TEST);
		glStencilFunc(d->st_func, (GLint)d->st_ref, d->st_mask);
		glStencilOpSeparate(GL_FRONT, d->st_op[0][0], d->st_op[0][1], d->st_op[0][2]);
		glStencilOpSeparate(GL_BACK, d->st_op[1][0], d->st_op[1][1], d->st_op[1][2]);
	} else {
		glDisable(GL_STENCIL_TEST);
	}
	glStencilMask(d->st_wmask);
	glColorMask((GLboolean)d->cmask[0], (GLboolean)d->cmask[1], (GLboolean)d->cmask[2],
		    (GLboolean)d->cmask[3]);
	if (d->cull_on) {
		glEnable(GL_CULL_FACE);
		glCullFace(d->cull_face);
	} else {
		glDisable(GL_CULL_FACE);
	}
	glFrontFace(d->front_face);
	glUseProgram(prog_nvg);
	glUniform4fv(loc_frag, 11, d->frag);
	glUniform2fv(loc_view, 1, d->view);
	glUniform1i(loc_tex, 0);
	glBindTexture(GL_TEXTURE_2D, d->tex_w ? dummy_tex(d->tex_w, d->tex_h, d->tex_fmt) : 0);
	glBindBuffer(GL_ARRAY_BUFFER, w->glbuf);
	glDisableVertexAttribArray(2);
	glDisableVertexAttribArray(3);
	for (GLuint a = 0; a < 2; a++) {
		if (d->attr_on[a]) {
			glEnableVertexAttribArray(a);
			glVertexAttribPointer(a, (GLint)d->attr_size[a], d->attr_type[a], GL_FALSE,
					      (GLsizei)d->attr_stride[a], (const void *)(uintptr_t)d->attr_off[a]);
		} else {
			glDisableVertexAttribArray(a);
		}
	}
	glDrawArrays(d->mode, (GLint)d->first, (GLsizei)d->count);
}

static void draw_batch(const struct seg *s)
{
	if (!s->count)
		return;
	glBindFramebuffer(GL_FRAMEBUFFER, fbo[s->fbo ? 1 : 0]);
	glViewport(s->vp[0], s->vp[1], s->vp[2], s->vp[3]);
	glEnable(GL_BLEND);
	glBlendFuncSeparate(GL_ONE, GL_ONE_MINUS_SRC_ALPHA, GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
	glDisable(GL_STENCIL_TEST);
	glDisable(GL_CULL_FACE);
	glColorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	glUseProgram(prog_batch);
	glUniform2fv(loc_bview, 1, s->view);
	glBindBuffer(GL_ARRAY_BUFFER, batch_vbo);
	static const GLint size[4] = { 2, 2, 4, 1 }, off[4] = { 0, 8, 16, 32 };
	for (GLuint a = 0; a < 4; a++) {
		glEnableVertexAttribArray(a);
		glVertexAttribPointer(a, size[a], GL_FLOAT, GL_FALSE, 36, (const void *)(uintptr_t)off[a]);
	}
	glDrawArrays(GL_TRIANGLES, s->first, s->count);
}

static void replay(void)
{
	skipped = 0;
	for (int i = 0; i < nsegs; i++) {
		if (segs[i].draw >= 0)
			draw_one(&draws[segs[i].draw]);
		else
			draw_batch(&segs[i]);
	}
}

static void clear_all(void)
{
	for (int i = 0; i < 2; i++) {
		glBindFramebuffer(GL_FRAMEBUFFER, fbo[i]);
		glViewport(0, 0, width, height);
		glColorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
		glStencilMask(0xff);
		glClear(GL_COLOR_BUFFER_BIT | GL_STENCIL_BUFFER_BIT);
	}
}

static unsigned char *read_rgba(void)
{
	unsigned char *px = malloc((size_t)width * height * 4);
	if (!px)
		die("out of memory");
	glBindFramebuffer(GL_FRAMEBUFFER, fbo[0]);
	glPixelStorei(GL_PACK_ALIGNMENT, 1);
	glReadPixels(0, 0, width, height, GL_RGBA, GL_UNSIGNED_BYTE, px);
	return px;
}

/* What the recorded frame is made of. */
static void summary(void)
{
	int nvg = 0, stencil = 0, tex = 0, fast = 0, novb = 0, fbo = 0;
	unsigned long verts = 0;
	for (int i = 0; i < ndraws; i++) {
		const struct rspike_draw *d = &draws[i].d;
		nvg += d->prog_is_nvg != 0;
		stencil += d->stencil_on != 0;
		tex += d->tex_w != 0;
		fast += d->prog_is_nvg && rspike_fast_eligible(d->frag);
		novb += !draws[i].glbuf;
		fbo += d->fbo != 0;
		verts += d->count;
	}
	printf("# draws %d: NanoVG %d, stencil %d, textured %d, fast-path %d, offscreen %d, "
	       "no vertex data %d; vertices %lu\n", ndraws, nvg, stencil, tex, fast, fbo, novb, verts);
}

static int cmp_double(const void *a, const void *b)
{
	double x = *(const double *)a, y = *(const double *)b;
	return x < y ? -1 : x > y;
}

int main(int argc, char **argv)
{
	const char *file = NULL, *ppm = NULL, *vs, *fs;
	int mode = RSPIKE_STOCK, batch = 0, clear = 0, rgb565 = 0, reps = 20, compare = 0;

	for (int i = 1; i < argc; i++) {
		if (!strcmp(argv[i], "--shader") && i + 1 < argc) {
			const char *m = argv[++i];
			mode = !strcmp(m, "fast") ? RSPIKE_FAST : !strcmp(m, "flat") ? RSPIKE_FLAT : RSPIKE_STOCK;
		} else if (!strcmp(argv[i], "--batch")) {
			batch = 1;
		} else if (!strcmp(argv[i], "--clear")) {
			clear = 1;
		} else if (!strcmp(argv[i], "--rgb565")) {
			rgb565 = 1;
		} else if (!strcmp(argv[i], "--parse-only")) {
			nogl = 1;
		} else if (!strcmp(argv[i], "--compare")) {
			compare = 1;
		} else if (!strcmp(argv[i], "--reps") && i + 1 < argc) {
			reps = (int)rspike_num(argv[++i]);
		} else if (!strcmp(argv[i], "--ppm") && i + 1 < argc) {
			ppm = argv[++i];
		} else if (argv[i][0] != '-' && !file) {
			file = argv[i];
		} else {
			die("usage: rspike_replay rec.bin [--shader stock|fast|flat] [--batch] [--clear] "
			    "[--rgb565] [--reps N] [--ppm out.ppm] [--compare] [--parse-only]");
		}
	}
	if (!file)
		die("no recording given");
	if (reps < 1 || reps > 1000)
		reps = 20;

	FILE *f = fopen(file, "rb");
	if (!f)
		die("cannot open the recording");
	fseek(f, 0, SEEK_END);
	long len = ftell(f);
	fseek(f, 0, SEEK_SET);
	if (len <= 0 || len > (128L << 20))
		die("recording empty or too large");
	unsigned char *buf = malloc((size_t)len);
	if (!buf || fread(buf, 1, (size_t)len, f) != (size_t)len)
		die("cannot read the recording");
	fclose(f);

	if (!nogl) {
		gl_init();
		make_fbos(rgb565);
	}
	load(buf, (size_t)len, &vs, &fs);
	summary();
	if (nogl) {
		build_segments(1);
		return 0;
	}
	make_programs(vs, fs, mode);
	build_segments(batch);

	if (compare) {
		/* the same frame with the stock shader, one draw per recorded draw, as reference */
		GLuint asked = prog_nvg;
		struct seg *asked_segs = segs;
		int asked_n = nsegs, asked_m = nmerged;
		make_programs(vs, fs, RSPIKE_STOCK);
		segs = NULL;
		nsegs = nmerged = 0;
		build_segments(0);
		clear_all();
		replay();
		unsigned char *a = read_rgba();
		free(segs);
		segs = asked_segs;
		nsegs = asked_n;
		nmerged = asked_m;
		prog_nvg = asked;
		loc_frag = glGetUniformLocation(prog_nvg, "frag");
		loc_view = glGetUniformLocation(prog_nvg, "viewSize");
		loc_tex = glGetUniformLocation(prog_nvg, "tex");
		clear_all();
		replay();
		unsigned char *b = read_rgba();
		long diff = 0;
		int maxd = 0;
		for (long i = 0; i < (long)width * height; i++) {
			int dpx = 0;
			for (int c = 0; c < 4; c++) {
				int e = abs((int)a[i * 4 + c] - (int)b[i * 4 + c]);
				if (e > dpx)
					dpx = e;
			}
			if (dpx) {
				diff++;
				if (dpx > maxd)
					maxd = dpx;
			}
		}
		printf("# compare with stock: %ld of %d pixels differ, largest step %d\n", diff, width * height, maxd);
		free(a);
		free(b);
	}

	double *tot = calloc((size_t)reps, sizeof *tot), *fin = calloc((size_t)reps, sizeof *fin);
	if (!tot || !fin)
		die("out of memory");
	printf("# rep start_mono_ms submit_ms finish_ms total_ms\n");
	for (int r = -1; r < reps; r++) { /* r = -1: warm-up, not counted */
		double a = now_ms();
		if (clear)
			clear_all();
		replay();
		double b = now_ms();
		glFinish();
		double c = now_ms();
		if (r < 0)
			continue;
		tot[r] = c - a;
		fin[r] = c - b;
		printf("%d %.3f %.2f %.2f %.2f\n", r, a, b - a, c - b, c - a);
	}
	if (skipped)
		printf("# %d draws skipped per frame (no vertex data or another program)\n", skipped);
	qsort(tot, (size_t)reps, sizeof *tot, cmp_double);
	qsort(fin, (size_t)reps, sizeof *fin, cmp_double);
	printf("# total min %.2f median %.2f ms; glFinish wait min %.2f median %.2f ms\n", tot[0],
	       tot[reps / 2], fin[0], fin[reps / 2]);

	if (ppm) {
		unsigned char *px = read_rgba();
		FILE *o = fopen(ppm, "wb");
		if (o) {
			fprintf(o, "P6\n%d %d\n255\n", width, height);
			for (int y = height - 1; y >= 0; y--)
				for (int x = 0; x < width; x++)
					fwrite(px + ((size_t)y * width + x) * 4, 1, 3, o);
			fclose(o);
		}
		free(px);
	}
	return 0;
}
