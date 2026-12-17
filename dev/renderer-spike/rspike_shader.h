/* #241 renderer spike: shader variants for glesgui's NanoVG fragment shader.
 *
 * Used by the shim (live, inside glesgui) and the replay tool (offline on the GPU). The stock
 * text is never stored here: both take it at run time (glShaderSource or a recording) and add a
 * few lines after the start of main(). If the text is not the shader we expect (markers below),
 * nothing is changed and the caller keeps the original.
 *
 * fast: a solid fill (type 0) without a scissor skips the scissor maths and the first discard.
 *       Same picture by construction: without a scissor NanoVG sets scissorMat to zero and
 *       scissorExt/scissorScale to 1, so the stock scissorMask() is 1 and the stock type-0 path
 *       reduces to exactly these lines. Draws with a scissor, images, text and stencil passes take
 *       the stock path.
 * flat: every fragment is innerCol, nothing else. Wrong picture (text as boxes, no edge
 *       smoothing, no clips): only a floor for what the same triangles cost with the
 *       cheapest possible shader. For timing, never to keep.
 */
#ifndef RSPIKE_SHADER_H
#define RSPIKE_SHADER_H

#include <stdlib.h>
#include <string.h>

enum { RSPIKE_STOCK = 0, RSPIKE_FAST = 1, RSPIKE_FLAT = 2 };

static const char *const rspike_markers[] = {
	"#define scissorMat mat3(frag[0].xyz",
	"#define innerCol frag[6]",
	"#define scissorExt frag[8].xy",
	"#define scissorScale frag[8].zw",
	"#define type frag[10].w",
	"float scissorMask(",
	"float strokeMask()",
	"gl_FragColor",
};

static const char rspike_fast_text[] =
	"\n\tif (type == 0.0 && frag[8] == vec4(1.0) && frag[0].xy == vec2(0.0)) {\n"
	"#ifdef EDGE_AA\n"
	"\t\tfloat rsA = strokeMask();\n"
	"\t\tif (rsA < 0.0001) discard;\n"
	"\t\tgl_FragColor = innerCol * rsA;\n"
	"#else\n"
	"\t\tgl_FragColor = innerCol;\n"
	"#endif\n"
	"\t\treturn;\n"
	"\t}\n";

static const char rspike_flat_text[] = "\n\tgl_FragColor = innerCol; return;\n";

/* 1 when src is glesgui's NanoVG fragment shader (all markers present). */
static inline int rspike_is_nvg_frag(const char *src)
{
	if (!src)
		return 0;
	for (size_t i = 0; i < sizeof rspike_markers / sizeof rspike_markers[0]; i++)
		if (!strstr(src, rspike_markers[i]))
			return 0;
	return 1;
}

/* malloc'd variant of src, or NULL (mode stock, not our shader, no main, out of memory). */
static inline char *rspike_variant(const char *src, int mode)
{
	static const char main_sig[] = "void main(void) {";
	const char *add, *p, *at = NULL;
	size_t head, alen, slen;
	char *out;

	if (mode == RSPIKE_FAST)
		add = rspike_fast_text;
	else if (mode == RSPIKE_FLAT)
		add = rspike_flat_text;
	else
		return NULL;
	if (!rspike_is_nvg_frag(src))
		return NULL;
	for (p = strstr(src, main_sig); p; p = strstr(p + 1, main_sig))
		at = p; /* the last main(): the fragment shader's own */
	if (!at)
		return NULL;
	head = (size_t)(at - src) + sizeof main_sig - 1;
	alen = strlen(add);
	slen = strlen(src);
	out = malloc(slen + alen + 1);
	if (!out)
		return NULL;
	memcpy(out, src, head);
	memcpy(out + head, add, alen);
	memcpy(out + head + alen, src + head, slen - head + 1);
	return out;
}

/* The fast path's condition, on the CPU, for counting draws it would take (frag = 44 floats). */
static inline int rspike_fast_eligible(const float *frag)
{
	return frag[43] == 0.0f && frag[32] == 1.0f && frag[33] == 1.0f && frag[34] == 1.0f &&
	       frag[35] == 1.0f && frag[0] == 0.0f && frag[1] == 0.0f;
}

#endif
