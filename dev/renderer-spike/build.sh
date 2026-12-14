#!/bin/bash
# #241 renderer spike: build the shim, the replay tool and the shader check for the mixer (armhf).
# PC only, in WSL. Never part of a card, an image or the updater; the files go to build/ (private).
#
# Needs
#  - the dump mounted read-only at /mnt/dlz (install/mount-ro.sh): GL/EGL/GBM headers and the
#    mixer's own libEGL/libGLESv2/libgbm to link against (DLZ=... to point elsewhere)
#  - an armhf cross gcc as CC (default arm-linux-gnueabihf-gcc). Without installing one: unpack
#    Ubuntu's packages into a folder of your own (apt-get download gcc-15-arm-linux-gnueabihf
#    cpp-15-arm-linux-gnueabihf gcc-15-arm-linux-gnueabihf-base libgcc-15-dev-armhf-cross
#    libc6-dev-armhf-cross libc6-armhf-cross linux-libc-dev-armhf-cross libgcc-s1-armhf-cross
#    libmpc3 libisl23; dpkg -x each into R) and set
#    CC="env LD_LIBRARY_PATH=R/usr/lib/x86_64-linux-gnu R/usr/bin/arm-linux-gnueabihf-gcc-15
#        --sysroot=R -B/usr/arm-linux-gnueabihf/bin/"   (binutils-arm-linux-gnueabihf installed)
#
# -std=gnu11 keeps a new glibc's C23 names (__isoc23_*) out; the check at the end makes sure
# nothing needs a glibc newer than the mixer's 2.35.
#
# Usage (from the repo root, in WSL): bash dev/renderer-spike/build.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
D=${DLZ:-/mnt/dlz}
L=$D/usr/lib/arm-linux-gnueabihf
OUT=${OUT:-$here/../../build/renderer-spike}
CC=${CC:-arm-linux-gnueabihf-gcc}
[ -f "$D/usr/include/GLES2/gl2.h" ] || { echo "dump not mounted at $D" >&2; exit 1; }
mkdir -p "$OUT"
CFLAGS="-std=gnu11 -O2 -Wall -Wextra -Wno-unused-parameter -idirafter $D/usr/include -I$here"

$CC $CFLAGS -fPIC -shared -o "$OUT/rspike_shim.so" "$here/rspike_shim.c" -ldl
$CC $CFLAGS -o "$OUT/rspike_replay" "$here/rspike_replay.c" \
	"$L/libEGL.so.1" "$L/libGLESv2.so.2" "$L/libgbm.so.1" -Wl,--allow-shlib-undefined
$CC $CFLAGS -o "$OUT/rspike_shadertest" "$here/rspike_shadertest.c"

for f in rspike_shim.so rspike_replay rspike_shadertest; do
	newest=$(arm-linux-gnueabihf-objdump -T "$OUT/$f" | grep -o 'GLIBC_[0-9.]*' | sort -V | tail -1)
	echo "$f: newest glibc symbol $newest"
	if [ "$(printf '%s\nGLIBC_2.35\n' "$newest" | sort -V | tail -1)" != GLIBC_2.35 ]; then
		echo "$f needs a newer glibc than the mixer's 2.35" >&2
		exit 1
	fi
done
sha256sum "$OUT"/rspike_*
