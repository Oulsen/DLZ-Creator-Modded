#!/bin/bash
# #241 renderer spike, PC self-test in WSL: the shim inside a stand-in program under qemu-arm, with
# a stand-in libGL; then the replay tool reads the recording (--parse-only, no GPU).
# The NanoVG shader texts come from the dump's glesgui (located by content, read-only) into a temp
# folder that is removed at the end: they are not stored in the repo.
# Usage (repo root, WSL, dump mounted): CC=... bash dev/renderer-spike/selftest/run.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
D=${DLZ:-/mnt/dlz}
CC=${CC:-arm-linux-gnueabihf-gcc}
B=${OUT:-$here/../../../build/renderer-spike}
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
CFLAGS="-std=gnu11 -O2 -Wall -Wno-unused-parameter -idirafter $D/usr/include -I$here/.."
[ -f "$B/rspike_shim.so" ] && [ -f "$B/rspike_replay" ] || { echo "run build.sh first" >&2; exit 1; }

python3 - "$D/usr/local/bin/glesgui" "$T" <<'EOF'
import sys
d = open(sys.argv[1], "rb").read()
def text_around(marker):
    i = d.index(marker)
    s = d.rindex(b"\0", 0, i) + 1
    return d[s:d.index(b"\0", i)]
open(sys.argv[2] + "/frag.glsl", "wb").write(text_around(b"float scissorMask("))
open(sys.argv[2] + "/vert.glsl", "wb").write(text_around(b"gl_Position = vec4(2.0*vertex.x"))
EOF

$CC $CFLAGS -fPIC -shared -Wl,-soname,libGL.so.1 -o "$T/libGL.so.1" "$here/fakegl.c"
$CC $CFLAGS -o "$T/driver" "$here/driver.c" "$T/libGL.so.1"

run() { QEMU_LD_PREFIX=$D qemu-arm -E LD_LIBRARY_PATH="$T" -E LD_PRELOAD="$B/rspike_shim.so" \
	-E RSPIKE_LOG="$T/log" -E RSPIKE_REC="$T/rec" -E RSPIKE_REC_MIN_DRAWS=10 "$@"; }

fail() { echo "FAIL: $*" >&2; exit 1; }
out=$(run -E RSPIKE_SHADER=fast "$T/driver" "$T/vert.glsl" "$T/frag.glsl" "$T/rec.go")
echo "$out"
grep -q "fast path: yes" <<<"$out" || fail "fast variant not given to GL"
cat "$T/log"
[ "$(grep -vc '^#' "$T/log")" = 6 ] || fail "expected 6 frame lines"
# logged frame 2: 40 draws, 1 stencil pass, 39 with the fast path's uniforms (all but the clipped one;
# the stencil pass has them too, the shader's type decides there)
awk '!/^#/ && $1 == 2 { if ($3 != 40 || $5 != 1 || $6 != 39) exit 1 }' "$T/log" || fail "frame 2 counts"
[ -f "$T/rec-0.bin" ] || fail "no recording"
[ ! -e "$T/rec.go" ] || fail "trigger not removed"
grep -q "recorded frame 5 (40 draws)" "$T/log" || fail "recorded the wrong frame"
rep=$(QEMU_LD_PREFIX=$D qemu-arm "$B/rspike_replay" "$T/rec-0.bin" --parse-only)
echo "$rep"
grep -q "recorded frame 5 " <<<"$rep" || fail "recording header frame"
grep -q "draws 40: NanoVG 40, stencil 1, textured 0, fast-path 39, offscreen 0, no vertex data 0; vertices 160" <<<"$rep" \
	|| fail "replay summary"
# merged: 38 (not the clipped one, not the stencil pass): batch 0-6, draw 7, batch 8, draw 9,
# batch 10-39 = 5 draw calls
grep -q "40 draws -> 5 draw calls (38 merged" <<<"$rep" || fail "batch segments"
out=$(run -E RSPIKE_SHADER=stock "$T/driver" "$T/vert.glsl" "$T/frag.glsl" "$T/rec2.go")
grep -q "fast path: no" <<<"$out" || fail "stock run changed the shader"
echo "selftest OK"
