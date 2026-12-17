/* #241 renderer spike: the recording format shared by the shim and the replay tool.
 * A recording is a list of records: u32 tag, u32 payload length, payload. Little endian, armhf.
 * HDR first, then the stock shader sources, then BUF and DRAW records in call order, END last.
 */
#ifndef RSPIKE_FORMAT_H
#define RSPIKE_FORMAT_H

#include <stdint.h>

#define RSPIKE_VERSION 1u
#define RSPIKE_TAG(a, b, c, d) ((uint32_t)(a) | (uint32_t)(b) << 8 | (uint32_t)(c) << 16 | (uint32_t)(d) << 24)
#define RSPIKE_TAG_HDR RSPIKE_TAG('H', 'D', 'R', ' ')
#define RSPIKE_TAG_SRC_VS RSPIKE_TAG('S', 'R', 'C', 'V') /* NUL-terminated text */
#define RSPIKE_TAG_SRC_FS RSPIKE_TAG('S', 'R', 'C', 'F')
#define RSPIKE_TAG_BUF RSPIKE_TAG('B', 'U', 'F', ' ')   /* u32 buffer id, then the bytes */
#define RSPIKE_TAG_DRAW RSPIKE_TAG('D', 'R', 'A', 'W') /* struct rspike_draw */
#define RSPIKE_TAG_END RSPIKE_TAG('E', 'N', 'D', ' ')

struct rspike_hdr {
	uint32_t version, frame, shader_mode, reserved;
};

struct rspike_draw {
	uint32_t mode, first, count;
	uint32_t prog_is_nvg; /* the program's fragment shader is glesgui's NanoVG shader */
	uint32_t buf, fbo;
	uint32_t attr_on[2], attr_size[2], attr_type[2], attr_stride[2], attr_off[2];
	float frag[44];       /* the NanoVG uniform array frag[11] */
	float view[2];        /* viewSize */
	uint32_t tex_w, tex_h, tex_fmt; /* texture on unit 0, 0 when none */
	int32_t vp[4];
	uint32_t blend_on, blend[4]; /* srcRGB, dstRGB, srcAlpha, dstAlpha */
	uint32_t stencil_on, st_func, st_ref, st_mask, st_wmask;
	uint32_t st_op[2][3]; /* front, back: sfail, dpfail, dppass */
	uint32_t cmask[4];
	uint32_t cull_on, cull_face, front_face, scissor_on;
};

/* Decimal digits to a number; atoi/atol would need a glibc newer than the mixer's (__isoc23_*). */
static inline long rspike_num(const char *s)
{
	long v = 0;
	while (*s >= '0' && *s <= '9')
		v = v * 10 + (*s++ - '0');
	return v;
}

#endif
