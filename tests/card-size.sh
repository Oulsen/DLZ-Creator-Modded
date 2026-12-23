#!/bin/bash
# The installer's size test (ic_size_test in install-card.sh) on stand-ins for cards, made with
# device-mapper over a sparse file (root in WSL, repo root, no dump or image needed; about a minute): a
# good card passes; one that starts over at its real size, one that drops the writes past it and one
# that gives errors there are refused, each with the reason for the screen. The pinned busybox runs it,
# as on the mixer.
set -u
R=$PWD
[ -f "$R/vendor/busybox.bin" ] || { echo "vendor/busybox.bin is missing"; exit 1; }
modprobe dm_mod 2>/dev/null
modprobe dm_zero || { echo "dm_zero: modprobe failed"; exit 1; }
W=$(mktemp -d)
N=ic-size-$$
mkdir "$W/bb"
qemu-arm "$R/vendor/busybox.bin" --list | while read -r a; do ln -s "$R/vendor/busybox.bin" "$W/bb/$a"; done
truncate -s 64G "$W/store"
L=$(losetup -f --show "$W/store") || { echo "losetup failed"; rm -rf "$W"; exit 1; }
trap 'dmsetup remove "$N" 2>/dev/null; losetup -d "$L"; rm -rf "$W"' EXIT
F=0
G=2097152   # sectors in 1 GiB
cat > "$W/run.sh" <<RUN_EOF
export PATH=$W/bb
LOG=$W/log CH=/nowhere SD=\$1
log() { echo "\$*" >> "\$LOG"; }
. $R/install/installer/install-card.sh
ic_size_test \$2
RUN_EOF
# card <name> <pass|fail> <GiB it says> <device-mapper table>
card() {
  local got why t0=$SECONDS
  : > "$W/log"
  rm -f /tmp/ic-why /tmp/ic-newcard
  dmsetup create "$N" <<< "$4" || { echo "  FAIL: $1: no device"; F=$((F + 1)); return; }
  if "$W/bb/sh" "$W/run.sh" "/dev/mapper/$N" $(($3 * 1024)); then got=pass; else got=fail; fi
  why=$(cat /tmp/ic-why 2>/dev/null)
  if [ "$got" = fail ] && { [ -z "$why" ] || [ ! -e /tmp/ic-newcard ]; }; then got="refused without a reason"; fi
  if [ "$got" = pass ] && [ -n "$why" ]; then got="passed with a reason"; fi
  dmsetup remove "$N"
  if [ "$got" = "$2" ]; then
    echo "  ok: $1: $got ($((SECONDS - t0)) s): $(tail -n 1 "$W/log")"
  else
    echo "  FAIL: $1: $got, expected $2"
    sed 's/^/      /' "$W/log"
    F=$((F + 1))
  fi
  rm -f /tmp/ic-why /tmp/ic-newcard
}
wrap() {   # wrap <real GiB> <GiB it says>: every address past the real size starts over
  local at=0 n
  while [ $at -lt "$2" ]; do
    n=$(($2 - at < $1 ? $2 - at : $1))
    echo "$((at * G)) $((n * G)) linear $L 0"
    at=$((at + n))
  done
}
cut_at() {   # cut_at <real GiB> <GiB it says> <zero|error>: what lies past the real size is dropped or fails
  echo "0 $(($1 * G)) linear $L 0"
  echo "$(($1 * G)) $((($2 - $1) * G)) $3"
}
card "a good 16 GB card" pass 14 "0 $((14 * G)) linear $L 0"
card "a good 64 GB card" pass 58 "0 $((58 * G)) linear $L 0"
card "8 GB sold as 16, starts over" fail 14 "$(wrap 8 14)"
card "16 GB sold as 128, starts over" fail 119 "$(wrap 16 119)"
card "32 GB sold as 64, starts over" fail 58 "$(wrap 32 58)"
card "16 GB sold as 64, drops the rest" fail 58 "$(cut_at 15 58 zero)"
card "its last GB dropped" fail 60 "$(cut_at 59 60 zero)"
card "16 GB sold as 64, errors past it" fail 58 "$(cut_at 15 58 error)"
if [ $F = 0 ]; then echo "ALL CARD SIZE TESTS PASSED"; else echo "$F TEST(S) FAILED"; exit 1; fi
