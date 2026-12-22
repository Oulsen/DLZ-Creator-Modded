#!/bin/bash
# Load Settings rehearsal (#384; root in WSL, repo root, the dump mounted at /mnt/dlz): a load and the
# start after it, on the mixer's own node (the dump's, under qemu, through tests/settings-rig.js), with a
# real FAT image as DLZDATA and a real ext4 image as the system partition (mounted as on the card).
# Cases: a load and its start; power cuts during the load and during the start; DLZDATA full; the
# system partition full at the load and at the start; the system partition read-only at the start.
# A power cut is a copy of both images taken while it writes (what is still in the cache is lost).
# Every copy is then started as the mixer would: the state must be the old one or the whole new one, no
# file half, and after a new state the pads' sounds must be there.
# Usage: bash tests/settings.sh
set -u
# own mount namespace (as upload.sh): the read-only remount only ever sees the test card
if [ -z "${M7_NS:-}" ]; then M7_NS=1 exec unshare -m --propagation private bash "$0" "$@"; fi
HERE=$(cd "$(dirname "$0")" && pwd)
DUMP=${DUMP:-/mnt/dlz}
[ -x "$DUMP/usr/bin/node" ] || { echo "no dump at $DUMP: wsl -d Ubuntu -u root -e bash install/mount-ro.sh"; exit 2; }
for t in mkfs.vfat fsck.fat mkfs.ext4 e2fsck losetup qemu-arm python3; do command -v $t > /dev/null || { echo "missing: $t"; exit 2; }; done
LIB=$DUMP/usr/lib/arm-linux-gnueabihf
W=$(mktemp -d /root/settings-rh.XXXXXX)
TMPFS=""
cleanup() {
  for m in $(awk -v w="$W" 'index($2, w) == 1 || index($2, "/tmp/mnt/") == 1 { print $2 }' /proc/mounts); do umount "$m" 2> /dev/null; done
  losetup -a | awk -F: -v w="$W" 'index($0, w) { print $1 }' | while read -r l; do losetup -d "$l" 2> /dev/null; done
  [ -z "$TMPFS" ] || umount /tmp/mnt 2> /dev/null
  rm -rf "$W"
}
trap cleanup EXIT
F=0
ok() { echo "  ok: $*"; }; bad() { echo "  FAIL: $*"; F=$((F + 1)); }
rig() {
  QEMU_LD_PREFIX=$DUMP LD_LIBRARY_PATH=$LIB/blas:$LIB/lapack:$LIB qemu-arm "$DUMP/usr/bin/node" "$HERE/settings-rig.js" "$HERE/../install/server-mod" "$@" 2>&1
}
mkdir -p /tmp/mnt && mount -t tmpfs tmpfs /tmp/mnt && TMPFS=1 || { echo "no tmpfs on /tmp/mnt"; exit 2; }
MP=/tmp/mnt/dlzdata; SYS=$W/run/sys
mkdir -p $MP "$SYS"
rig make "$W/settings.tar"; [ -s "$W/settings.tar" ] || { echo "no settings file made"; exit 1; }

# cards: a fresh DLZDATA with the uploaded file (read-only, as on the mixer) and a system partition with
# the old state and an old preset of a name that the file has too
cards() {
  umount $MP 2> /dev/null; umount "$SYS" 2> /dev/null
  rm -f "$W/fat.img" "$W/sys.img"; truncate -s 48M "$W/fat.img"; truncate -s 24M "$W/sys.img"
  mkfs.vfat -F 32 -s 1 -n DLZDATA "$W/fat.img" > /dev/null 2>&1; mkfs.ext4 -q -m 0 "$W/sys.img"
  mount -o loop "$W/fat.img" $MP && mkdir $MP/dlzmod-settings && cp "$W/settings.tar" $MP/dlzmod-settings/ &&
    sync && mount -o remount,ro $MP && mount -o loop,noatime,commit=10,errors=remount-ro "$W/sys.img" "$SYS" || { echo "card setup failed"; exit 1; }
  mkdir -p "$SYS/srv/presets/snaps" "$SYS/lib"
  echo '{"who":"old","lock":"own","B.0.0.file":"","B.0.1.file":"","B.0.2.file":""}' > "$SYS/srv/srv_data.json"
  echo '{"who":"old"}' > "$SYS/srv/presets/snaps/s0.json"
  echo boot-1 > "$W/run/boot_id"; sync
}
# judge <system folder> <DLZDATA>: "old", "new" or "BAD ..." (python, not the code under test)
judge() {
  python3 - "$1" "$2" << 'PY'
import json, pathlib, sys
s, d = map(pathlib.Path, sys.argv[1:])
bad = []
try:
    st = json.loads((s / "srv/srv_data.json").read_text())
except Exception as e:
    sys.exit(print("BAD state unreadable:", e))
if st.get("lock") != "own": bad.append("the lock changed")
new = 0
for f in (s / "srv/presets/snaps").glob("*.json"):
    try: new += json.loads(f.read_text())["who"] == "new"
    except Exception: bad.append("half preset " + f.name)
if st["who"] == "new":
    if new != 300: bad.append(f"new state, {new} of 300 presets")
    for i in range(3):
        p = d / "DLZ_Pad_Sounds" / f"p{i}.wav"
        if st[f"B.0.{i}.file"] != "/tmp/mnt/dlzdata/DLZ_Pad_Sounds/" + p.name: bad.append("pad key " + str(i))
        elif not p.exists() or p.read_bytes() != bytes([i + 1]) * (4 << 20): bad.append("pad sound " + p.name)
if any((s / "lib/dlzmod-settings").glob("stage*")): bad.append("a stage left")
print("BAD " + "; ".join(bad) if bad else st["who"])
PY
}
# snap <n>: both images as they are now. The system first: a stage seen there must have its sounds
snap() { cp --sparse=always "$W/sys.img" "$W/cut$1.sys"; cp --sparse=always "$W/fat.img" "$W/cut$1.fat"; }
# after <n>: the mixer's next start with that copy: both mounted (the journal replayed), checked, started, judged
after() {
  local d=$W/c$1/sys f=$W/f$1
  mkdir -p "$d" "$f"; echo "boot-next" > "$W/c$1/boot_id"
  mount -o loop,noatime,errors=remount-ro "$W/cut$1.sys" "$d" && mount -o loop,ro "$W/cut$1.fat" "$f" || { echo "BAD does not mount"; return; }
  local s; s=$(rig start "$d")
  local r; r=$(judge "$d" "$f")
  umount "$d" "$f"
  e2fsck -fn "$W/cut$1.sys" > /dev/null 2>&1 || r="BAD ext4 errors ($r)"
  echo "$r: $(grep -o '^start [a-z]*' <<< "$s")"
  rm -f "$W/cut$1.sys" "$W/cut$1.fat"
}
# cuts <what> <command...>: power cuts while the command runs, each started and judged (6 at a time)
cuts() {
  local what=$1 n=0 i; shift
  rm -f "$W"/res.*
  "$@" > "$W/cuts.out" & local p=$!
  while kill -0 $p 2> /dev/null; do snap $n; n=$((n + 1)); sleep 0.15; done
  wait $p; snap $n
  for i in $(seq 0 $n); do
    after "$i" > "$W/res.$i" &
    [ $((i % 6)) = 5 ] && wait
  done
  wait
  echo "  $((n + 1)) power cuts: $(cat "$W"/res.* | sort | uniq -c | tr -s ' ' | tr '\n' ',')"
  if grep -q BAD "$W"/res.*; then bad "$what: $(grep -h BAD "$W"/res.* | sort -u | head -4 | tr '\n' ';')"
  else ok "$what: every power cut starts with the old state or the whole new one"; fi
}

echo "== A: a load, and its start"
cards
cuts "power cuts during the load" rig load $MP "$SYS"
grep -q '"ok":true' "$W/cuts.out" && ok "the load: $(grep -o '"text".*' "$W/cuts.out")" || bad "the load: $(cat "$W/cuts.out")"
grep -q "^old" "$W"/res.* && grep -q "^new" "$W"/res.* && ok "the copies span the switch from old to new" || bad "the copies did not catch both old and new"
[ "$(rig start "$SYS" | grep -o '^start [a-z]*')" = "start waiting" ] && ok "a server restart in the same boot waits" || bad "applied in the same boot"
echo boot-2 > "$W/run/boot_id"
cuts "power cuts during the start" rig start "$SYS"
grep "^start" "$W/cuts.out" | sed 's/^/  (under qemu, 300 presets: /; s/$/)/'
[ "$(judge "$SYS" $MP)" = new ] && ok "after the start: the whole new state, presets and pad sounds" || bad "after the start: $(judge "$SYS" $MP)"
ls $MP/dlzmod-settings | grep -q . && bad "the uploaded file is still on DLZDATA" || ok "the uploaded file is gone"
umount $MP; fsck.fat -n "$W/fat.img" > "$W/fsck" 2>&1 && ok "fsck.fat: clean" || bad "fsck.fat: $(tr '\n' ' ' < "$W/fsck" | cut -c1-300)"

echo "== B: DLZDATA full at the load"
cards; mount -o remount,rw $MP; dd if=/dev/zero of=$MP/filler bs=1M 2> /dev/null; truncate -s -6M $MP/filler; sync; mount -o remount,ro $MP
rig load $MP "$SYS" > "$W/out"; grep -q 'no room' "$W/out" && ok "$(grep -o '"text".*' "$W/out")" || bad "$(cat "$W/out")"
[ -z "$(ls -A $MP/DLZ_Pad_Sounds)" ] && ok "no pad sound left" || bad "left: $(ls -A $MP/DLZ_Pad_Sounds)"
[ "$(judge "$SYS" $MP)" = old ] && ok "nothing changed" || bad "$(judge "$SYS" $MP)"

echo "== C: the system partition full at the load"
cards; dd if=/dev/zero of="$SYS/filler" bs=64k 2> /dev/null; truncate -s -512K "$SYS/filler"; sync
rig load $MP "$SYS" > "$W/out"; grep -q 'no room' "$W/out" && ok "$(grep -o '"text".*' "$W/out")" || bad "$(cat "$W/out")"
[ -z "$(ls -A $MP/DLZ_Pad_Sounds)" ] && [ "$(judge "$SYS" $MP)" = old ] && ok "nothing changed, no pad sound left" || bad "$(judge "$SYS" $MP) $(ls -A $MP/DLZ_Pad_Sounds)"

echo "== D: the system partition nearly full, then full, at the start"
cards; rig load $MP "$SYS" > /dev/null; dd if=/dev/zero of="$SYS/filler" bs=64k 2> /dev/null; truncate -s -512K "$SYS/filler"; sync; echo boot-2 > "$W/run/boot_id"
s=$(rig start "$SYS" | grep -o '^start [a-z]*'); r=$(judge "$SYS" $MP)
[ "$s" = "start applied" ] && [ "$r" = new ] && ok "512 KB free is enough: the presets are moved, not copied" || bad "$s: $r"
cards; rig load $MP "$SYS" > /dev/null; dd if=/dev/zero of="$SYS/filler" bs=64k 2> /dev/null; dd if=/dev/zero of="$SYS/filler2" bs=1k 2> /dev/null; sync; echo boot-2 > "$W/run/boot_id"
s=$(rig start "$SYS" | grep -o '^start [a-z]*'); r=$(judge "$SYS" $MP)
[ "$s" = "start failed" ] && [ "$r" = old ] && ok "the old state stays, the stage is gone" || bad "$s: $r"

echo "== E: the system partition read-only at the start"
cards; rig load $MP "$SYS" > /dev/null; sync; mount -o remount,ro "$SYS"; echo boot-2 > "$W/run/boot_id"
s=$(rig start "$SYS" | grep -o '^start [a-z]*'); grep -q '"who":"old"' "$SYS/srv/srv_data.json" && [ "$s" = "start failed" ] && ok "the start goes on with the old state" || bad "$s"

echo; [ $F = 0 ] && echo "ALL OK" || echo "$F FAILED"
exit $((F > 0))
