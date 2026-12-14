/* PC self-test only: calls GL the way glesgui's NanoVG does (three-part shader sources, one
 * vertex upload per frame, a uniform array per draw, glFinish after each frame), through the shim,
 * against fakegl. Arms a recording during frame 2. Usage: driver vert.glsl frag.glsl go-file */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <GLES2/gl2.h>

const char *fake_last_source(void);

static char *slurp(const char *p)
{
	FILE *f = fopen(p, "rb");
	if (!f)
		exit(2);
	char *b = calloc(1, 1 << 16);
	size_t n = fread(b, 1, (1 << 16) - 1, f);
	b[n] = 0;
	fclose(f);
	return b;
}

int main(int argc, char **argv)
{
	if (argc != 4)
		return 2;
	const char *hdr = "#version 100\n#define NANOVG_GL2 1\n#define UNIFORMARRAY_SIZE 11\n";
	const char *opts = "#define EDGE_AA 1\n";
	const char *vsrc[3] = { hdr, opts, slurp(argv[1]) }, *fsrc[3] = { hdr, opts, slurp(argv[2]) };

	GLuint vs = glCreateShader(GL_VERTEX_SHADER), fs = glCreateShader(GL_FRAGMENT_SHADER);
	glShaderSource(vs, 3, vsrc, NULL);
	glCompileShader(vs);
	glShaderSource(fs, 3, fsrc, NULL);
	glCompileShader(fs);
	printf("fragment source given to GL has the fast path: %s\n",
	       strstr(fake_last_source(), "rsA") ? "yes" : "no");
	GLuint p = glCreateProgram();
	glAttachShader(p, vs);
	glAttachShader(p, fs);
	glBindAttribLocation(p, 0, "vertex");
	glBindAttribLocation(p, 1, "tcoord");
	glLinkProgram(p);
	GLint lf = glGetUniformLocation(p, "frag"), lv = glGetUniformLocation(p, "viewSize");

	enum { RECTS = 40 };
	float vb[RECTS * 4 * 4];
	for (int r = 0; r < RECTS; r++) { /* rectangles as 4-vertex fans: x y u v */
		float x = 20.0f * r, y = 10.0f, w = 18.0f, h = 30.0f;
		float q[16] = { x, y, 0.5f, 1, x, y + h, 0.5f, 1, x + w, y + h, 0.5f, 1, x + w, y, 0.5f, 1 };
		memcpy(vb + r * 16, q, sizeof q);
	}
	for (int frame = 0; frame < 6; frame++) {
		if (frame == 2) { /* armed after this frame; frame 3 is too small, so frame 4 is recorded */
			FILE *g = fopen(argv[3], "w");
			if (g)
				fclose(g);
		}
		int rects = frame == 3 ? 5 : RECTS;
		glViewport(0, 0, 1024, 600);
		glUseProgram(p);
		glEnable(GL_CULL_FACE);
		glEnable(GL_BLEND);
		glBlendFuncSeparate(GL_ONE, GL_ONE_MINUS_SRC_ALPHA, GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
		glBindBuffer(GL_ARRAY_BUFFER, 7);
		glBufferData(GL_ARRAY_BUFFER, sizeof vb, vb, GL_STREAM_DRAW);
		glEnableVertexAttribArray(0);
		glEnableVertexAttribArray(1);
		glVertexAttribPointer(0, 2, GL_FLOAT, GL_FALSE, 16, (const void *)0);
		glVertexAttribPointer(1, 2, GL_FLOAT, GL_FALSE, 16, (const void *)8);
		float view[2] = { 1024, 600 };
		glUniform2fv(lv, 1, view);
		for (int r = 0; r < rects; r++) {
			float frag[44] = { 0 };
			frag[24] = frag[25] = frag[26] = 0.5f; /* innerCol */
			frag[27] = 1.0f;
			frag[32] = frag[33] = frag[34] = frag[35] = 1.0f; /* no scissor */
			frag[40] = 1.0f;                                    /* strokeMult */
			if (r == 7)
				frag[0] = 0.25f; /* one clipped draw: not for the fast path */
			glUniform4fv(lf, 11, frag);
			if (r == 9) { /* one stencil pass, as for a concave fill */
				glEnable(GL_STENCIL_TEST);
				glStencilFunc(GL_ALWAYS, 0, 0xff);
				glStencilOpSeparate(GL_FRONT, GL_KEEP, GL_KEEP, GL_INCR_WRAP);
				glStencilOpSeparate(GL_BACK, GL_KEEP, GL_KEEP, GL_DECR_WRAP);
			}
			glDrawArrays(GL_TRIANGLE_FAN, r * 4, 4);
			if (r == 9)
				glDisable(GL_STENCIL_TEST);
		}
		glFinish();
	}
	return 0;
}
