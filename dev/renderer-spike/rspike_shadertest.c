/* #241 renderer spike: check the shader variants on a fragment shader text from a file.
 * PC-side check (under qemu-arm or natively): rspike_shadertest frag.glsl fast|flat > variant.glsl
 * Exit 0 and the variant on stdout when the markers are found, exit 1 otherwise.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "rspike_shader.h"

int main(int argc, char **argv)
{
	if (argc != 3) {
		fprintf(stderr, "usage: rspike_shadertest frag.glsl fast|flat\n");
		return 2;
	}
	FILE *f = fopen(argv[1], "rb");
	if (!f)
		return 2;
	static char src[1 << 16];
	size_t n = fread(src, 1, sizeof src - 1, f);
	fclose(f);
	src[n] = 0;
	int mode = !strcmp(argv[2], "flat") ? RSPIKE_FLAT : RSPIKE_FAST;
	char *v = rspike_variant(src, mode);
	if (!v) {
		fprintf(stderr, "not the expected NanoVG fragment shader\n");
		return 1;
	}
	fputs(v, stdout);
	free(v);
	return 0;
}
