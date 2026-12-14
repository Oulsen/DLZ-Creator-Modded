/* PC self-test only: a stand-in libGL.so.1 with no GPU behind it, so the shim can be run under
 * qemu-arm. Every call does nothing; shaders always compile; the last shader text is kept. */
#include <stdlib.h>
#include <string.h>
#include <GLES2/gl2.h>

static char last_src[1 << 16];
static GLuint next_id = 1;

const char *fake_last_source(void) { return last_src; }

void glShaderSource(GLuint s, GLsizei count, const GLchar *const *str, const GLint *len)
{
	size_t n = 0;
	for (GLsizei i = 0; i < count; i++) {
		size_t k = (len && len[i] >= 0) ? (size_t)len[i] : strlen(str[i]);
		if (n + k >= sizeof last_src)
			break;
		memcpy(last_src + n, str[i], k);
		n += k;
	}
	last_src[n] = 0;
}
GLuint glCreateShader(GLenum t) { return next_id++; }
GLuint glCreateProgram(void) { return next_id++; }
void glCompileShader(GLuint s) {}
void glGetShaderiv(GLuint s, GLenum p, GLint *v) { *v = 1; }
void glGetShaderInfoLog(GLuint s, GLsizei n, GLsizei *l, GLchar *log) { if (n) log[0] = 0; }
void glAttachShader(GLuint p, GLuint s) {}
void glBindAttribLocation(GLuint p, GLuint i, const GLchar *n) {}
void glLinkProgram(GLuint p) {}
void glUseProgram(GLuint p) {}
GLint glGetUniformLocation(GLuint p, const GLchar *n)
{
	return !strcmp(n, "frag") ? 0 : !strcmp(n, "viewSize") ? 1 : 2;
}
void glUniform4fv(GLint l, GLsizei c, const GLfloat *v) {}
void glUniform2fv(GLint l, GLsizei c, const GLfloat *v) {}
void glBindBuffer(GLenum t, GLuint b) {}
void glBufferData(GLenum t, GLsizeiptr s, const void *d, GLenum u) {}
void glVertexAttribPointer(GLuint i, GLint s, GLenum t, GLboolean n, GLsizei st, const void *p) {}
void glEnableVertexAttribArray(GLuint i) {}
void glDisableVertexAttribArray(GLuint i) {}
void glActiveTexture(GLenum t) {}
void glBindTexture(GLenum t, GLuint x) {}
void glTexImage2D(GLenum t, GLint l, GLint i, GLsizei w, GLsizei h, GLint b, GLenum f, GLenum ty,
		  const void *p) {}
void glTexSubImage2D(GLenum t, GLint l, GLint x, GLint y, GLsizei w, GLsizei h, GLenum f, GLenum ty,
		     const void *p) {}
void glBlendFuncSeparate(GLenum a, GLenum b, GLenum c, GLenum d) {}
void glEnable(GLenum c) {}
void glDisable(GLenum c) {}
void glStencilFunc(GLenum f, GLint r, GLuint m) {}
void glStencilOp(GLenum a, GLenum b, GLenum c) {}
void glStencilOpSeparate(GLenum f, GLenum a, GLenum b, GLenum c) {}
void glStencilMask(GLuint m) {}
void glColorMask(GLboolean r, GLboolean g, GLboolean b, GLboolean a) {}
void glCullFace(GLenum m) {}
void glFrontFace(GLenum m) {}
void glBindFramebuffer(GLenum t, GLuint f) {}
void glViewport(GLint x, GLint y, GLsizei w, GLsizei h) {}
void glDrawArrays(GLenum m, GLint f, GLsizei c) {}
void glFinish(void) {}
