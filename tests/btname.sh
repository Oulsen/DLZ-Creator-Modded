#!/bin/bash
# The Bluetooth name (#17) on a folder as rootfs, in seconds: the patcher (install/sd-system/dlzmod-btname)
# and faderlink's start (dlzmod-faderlink, run by dash as on the mixer, its paths moved into the folder
# and every exec replaced by a line saying what it would start: nothing of faderlink ever runs here).
# Without the dump (also on GitHub):
# - the frame and its checksum reproduce both stock frames ("#DLZ | Creator XS" 0x88, "#DLZ | Creator" 0x56)
# - the patcher refuses (exit 1, nothing written): no name, a bad name, no faderlink, another size, a
#   link, the stock size with other bytes
# - the start: stock without a name, with the marker, on a second start in one boot (also after a
#   refusal), when /run cannot be written; a rename's request takes the marker away first (also for
#   Back to the original name, which then starts stock); a refused copy starts stock and says so;
#   stock with a name not given yet (a refusal, also after a request; a second start after a copy
#   that ran with Bluetooth off) puts the marker and the request back first, before the status
# With the dump mounted read-only at /mnt/dlz (WSL; a copy of its faderlink, the dump itself is only read):
# - XS and full-size: names of 1, 13 and 16 (XS) characters patched, only the frame's bytes and the
#   immediate differ from stock, the frame is the formula's, the end pointer and the code around it
#   unchanged; 17 on the XS and 14 on the full-size refused
# - a leftover temp file and a link at the temp path are replaced, never followed
# - the start with a name: the copy in /dev/shm is started (/run is noexec), status "patched" in /run
# Usage: bash tests/btname.sh (from anywhere; WSL or Linux: dash, python3)
set -uo pipefail

REPO=$(cd "$(dirname "$0")/.." && pwd)
FIX=$REPO/install/sd-system/dlzmod-btname
WRAP=$REPO/install/sd-system/dlzmod-faderlink
DUMP=${DLZ_DUMP:-/mnt/dlz}/usr/local/bin/faderlink
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
F=0
ok() { echo "  ok: $*"; }; bad() { echo "  FAIL: $*"; F=$((F + 1)); }
is() { [ "$2" = "$3" ] && ok "$1" || bad "$1 (expected '$2', got '$3')"; }
command -v dash > /dev/null || { echo "needs dash (WSL or Linux)"; exit 2; }
sum() { sha256sum "$1" | cut -d' ' -f1; }
STOCK=$(sed -n 's/^STOCK = "\(.*\)"/\1/p' "$FIX")
SIZE=$(sed -n 's/^SIZE = //p' "$FIX")

echo "== the frame"
out=$(python3 -I -B - "$FIX" << 'EOF'
import importlib.machinery, importlib.util, sys
loader = importlib.machinery.SourceFileLoader("btname", sys.argv[1])
spec = importlib.util.spec_from_loader("btname", loader)
m = importlib.util.module_from_spec(spec)
loader.exec_module(m)
print(m.frame(b"DLZ | Creator XS").hex(), m.frame(b"DLZ | Creator").hex(), m.frame(b"A").hex())
print(m.MODELS["XS"]["end"] - m.MODELS["XS"]["sub"] > 0, len(m.MODELS["XS"]["name"]), len(m.MODELS["full-size"]["name"]))
EOF
)
set -- $out
is "XS stock frame (checksum 0x88)" "a51323444c5a207c2043726561746f72205853885a" "$1"
is "full-size stock frame (checksum 0x56)" "a51023444c5a207c2043726561746f72565a" "$2"
# A5 04 '#' 'A' chk 5A: chk = ~(4 + 0x23 + 0x41) = ~0x68 = 0x97
is "a one-character frame" "a5042341975a" "$3"
is "the longest names: the stock ones" "True 16 13" "$4 $5 $6"

# a rootfs: rig <dir> [xs|full] [name]: the model marker, the name file; faderlink is put by the case
rig() {
  local r=$1
  mkdir -p "$r/usr/local/bin" "$r/var/lib/dlzmod" "$r/root" "$r/run" "$r/dev/shm"
  [ "${2:-xs}" = xs ] && : > "$r/root/.dlzlite"
  [ -z "${3+x}" ] || printf '%s' "$3" > "$r/var/lib/dlzmod/bt-name"
}
# patch <name> <root>: refused, nothing written
refused() {
  python3 -I -B "$FIX" "$2/out" "$2" > "$T/out" 2>&1 && bad "$1: exit 0 ($(cat "$T/out"))" || ok "$1: exit 1"
  grep -qF "faderlink starts as stock" "$T/out" && ok "$1: says so" || bad "$1: says '$(cat "$T/out")'"
  is "$1: nothing written" "" "$(ls "$2" | grep '^out')"
}

echo "== the patcher, without the dump"
r=$T/noname; rig "$r" xs; head -c "$SIZE" /dev/zero > "$r/usr/local/bin/faderlink"; refused "no name" "$r"
for n in "" " Studio" "Studio " "x234567890123456X" "Caf$(printf '\xc3\xa9')" "$(printf 'a\tb')"; do
  r=$T/bad$RANDOM; rig "$r" xs "$n"; head -c "$SIZE" /dev/zero > "$r/usr/local/bin/faderlink"; refused "the name '$n'" "$r"
done
r=$T/nofl; rig "$r" xs Studio; refused "no faderlink" "$r"
r=$T/size; rig "$r" xs Studio; head -c 1000 /dev/zero > "$r/usr/local/bin/faderlink"; refused "another size" "$r"
r=$T/zeros; rig "$r" xs Studio; head -c "$SIZE" /dev/zero > "$r/usr/local/bin/faderlink"; refused "the stock size, other bytes" "$r"
r=$T/link; rig "$r" xs Studio; head -c "$SIZE" /dev/zero > "$r/elsewhere"; ln -s ../../../elsewhere "$r/usr/local/bin/faderlink"
refused "a link" "$r"

# the start: a copy of dlzmod-faderlink with its paths in <root> and each exec replaced by a line
# naming what it would start; run as the unit runs it (dash)
start() {
  local r=$1
  sed -e "s#/usr/local/bin/faderlink#$r/usr/local/bin/faderlink#; s#^DIR=/run/#DIR=$r/run/#; s#^SHM=/dev/shm/#SHM=$r/dev/shm/#" \
      -e "s#^NAME=/var/lib/dlzmod/#NAME=$r/var/lib/dlzmod/#; s#^ASK=/var/lib/dlzmod/#ASK=$r/var/lib/dlzmod/#" \
      -e "s#^MARK=/root/#MARK=$r/root/#; s#sync /root /var/lib/dlzmod#sync $r/root $r/var/lib/dlzmod#" \
      -e "s#/usr/local/sbin/dlzmod-btname \"\$SHM/faderlink\"#$FIX \"\$SHM/faderlink\" $r#" \
      -e 's#exec "\([^"]*\)" "\$@"#echo "START \1"; exit 0#' "$WRAP" > "$r/wrapper"
  grep -v '^[[:space:]]*#' "$r/wrapper" | grep -qw exec && { bad "the test's copy still execs"; return; }
  # (never this machine's own /root, /var/lib, /run or /dev/shm)
  grep -qE '^(STOCK|DIR|SHM|NAME|ASK|MARK)=/(usr|run|var|root|dev)/|sync /root|sbin/dlzmod-btname' "$r/wrapper" \
    && { bad "the test's copy still has a path of the system it runs on"; return; }
  dash "$r/wrapper" > "$T/start" 2>&1
}
started() { grep '^START ' "$T/start" | sed 's/^START //'; }
st() { cat "$1/run/dlzmod-faderlink/status" 2>/dev/null; }
echo "== the start, without the dump"
# /run is noexec on the mixer (a copy there could never run; WSL cannot show it): the copy is made
# and started in /dev/shm, only tried and status stay in /run
grep -q '^SHM=/dev/shm/dlzmod-faderlink$' "$WRAP" && grep -q 'exec "$SHM/faderlink" "$@"' "$WRAP" \
  && ! grep -qE 'dlzmod-btname "\$DIR|exec "\$DIR' "$WRAP" \
  && ok "the copy made and started in /dev/shm, not in /run (noexec)" || bad "the copy's path: not /dev/shm"
grep -q 'timeout 10 ' "$WRAP" && ok "the patcher at most 10 s" || bad "the patcher's timeout: not 10 s"
r=$T/s-stock; rig "$r" xs; : > "$r/root/.bt-name-set-v2"
start "$r"; is "no name: stock" "$r/usr/local/bin/faderlink" "$(started)"
is "no name: no status, only the sign that the script ran" "ran" "$(ls "$r/run/dlzmod-faderlink")"
is "  its folder 700" "700" "$(stat -c %a "$r/run/dlzmod-faderlink")"
r=$T/s-sent; rig "$r" xs Studio; : > "$r/root/.bt-name-set-v2"
start "$r"; is "a name, already sent (marker): stock" "$r/usr/local/bin/faderlink" "$(started)"
r=$T/s-ref; rig "$r" xs Studio; head -c 1000 /dev/zero > "$r/usr/local/bin/faderlink"
start "$r"; is "a name, an unknown faderlink: stock" "$r/usr/local/bin/faderlink" "$(started)"
is "  status refused" "refused" "$(st "$r")"
grep -qF "dlzmod-btname: not the faderlink this knows" "$T/start" && ok "  its reason in the log" || bad "  no reason: $(cat "$T/start")"
[ -e "$r/root/.bt-name-set-v2" ] && [ -e "$r/var/lib/dlzmod/bt-name-new" ] \
  && ok "  marker and request put back (stock sends nothing, the next start tries again)" || bad "  marker or request missing"
[ "$r/var/lib/dlzmod/bt-name-new" -nt "$r/run/dlzmod-faderlink/status" ] \
  && bad "  the request newer than the status (the panel would say: next start)" || ok "  the status not older than the request"
start "$r"; is "  the second start in this boot: stock without a try" "$r/usr/local/bin/faderlink" "$(started)"
grep -qF dlzmod-btname "$T/start" && bad "  the patcher ran again" || ok "  the patcher not run again"
rm -r "$r/run/dlzmod-faderlink"   # the next boot
start "$r"; grep -qF dlzmod-btname "$T/start" && ok "  the next boot: tried again" || bad "  the next boot: not tried again"
is "  refused again: stock" "$r/usr/local/bin/faderlink" "$(started)"
[ -e "$r/root/.bt-name-set-v2" ] && [ -e "$r/var/lib/dlzmod/bt-name-new" ] && ok "  marker and request back again" || bad "  marker or request missing"
r=$T/s-ask; rig "$r" xs; : > "$r/root/.bt-name-set-v2"; : > "$r/var/lib/dlzmod/bt-name-new"
start "$r"; is "back to the original (request, no name): stock" "$r/usr/local/bin/faderlink" "$(started)"
[ ! -e "$r/root/.bt-name-set-v2" ] && [ ! -e "$r/var/lib/dlzmod/bt-name-new" ] \
  && ok "  the marker and the request gone (stock sends its own name)" || bad "  marker or request left"
r=$T/s-ask2; rig "$r" xs Studio; head -c 1000 /dev/zero > "$r/usr/local/bin/faderlink"
: > "$r/root/.bt-name-set-v2"; : > "$r/var/lib/dlzmod/bt-name-new"
start "$r"; is "a rename's request, the copy refused: stock" "$r/usr/local/bin/faderlink" "$(started)"
grep -qF "dlzmod-btname: not the faderlink this knows" "$T/start" && ok "  the copy was tried (the marker taken away first)" || bad "  no try: $(cat "$T/start")"
is "  status refused" "refused" "$(st "$r")"
[ -e "$r/root/.bt-name-set-v2" ] && [ -e "$r/var/lib/dlzmod/bt-name-new" ] \
  && ok "  marker and request put back (stock would send Mackie's name)" || bad "  marker or request missing"
r=$T/s-tried; rig "$r" xs Studio; mkdir -p "$r/run/dlzmod-faderlink"; : > "$r/run/dlzmod-faderlink/tried"
: > "$r/var/lib/dlzmod/bt-name-new"; : > "$r/root/.bt-name-set-v2"
start "$r"; is "a rename asked for after this boot's try: stock" "$r/usr/local/bin/faderlink" "$(started)"
[ -e "$r/root/.bt-name-set-v2" ] && [ -e "$r/var/lib/dlzmod/bt-name-new" ] \
  && ok "  marker and request kept for the next start" || bad "  marker or request gone"
r=$T/s-off; rig "$r" xs Studio; mkdir -p "$r/run/dlzmod-faderlink"; : > "$r/run/dlzmod-faderlink/tried"
echo patched > "$r/run/dlzmod-faderlink/status"
start "$r"; is "the copy ran with Bluetooth off and stopped: stock" "$r/usr/local/bin/faderlink" "$(started)"
[ -e "$r/root/.bt-name-set-v2" ] && [ -e "$r/var/lib/dlzmod/bt-name-new" ] \
  && ok "  marker and request put back (stock sends nothing, the next start tries again)" || bad "  marker or request missing"
r=$T/s-offback; rig "$r" xs; mkdir -p "$r/run/dlzmod-faderlink"; : > "$r/run/dlzmod-faderlink/tried"
start "$r"; is "a second start after Back (no name, no marker): stock" "$r/usr/local/bin/faderlink" "$(started)"
[ ! -e "$r/root/.bt-name-set-v2" ] && [ ! -e "$r/var/lib/dlzmod/bt-name-new" ] \
  && ok "  nothing put back (stock sends its own name)" || bad "  marker or request written"
r=$T/s-shmlink; rig "$r" xs Studio; head -c 1000 /dev/zero > "$r/usr/local/bin/faderlink"
mkdir -p "$r/elsewhere"; echo keep > "$r/elsewhere/faderlink"; ln -s "$r/elsewhere" "$r/dev/shm/dlzmod-faderlink"
start "$r"; is "a link at the copy's folder (copy refused): stock" "$r/usr/local/bin/faderlink" "$(started)"
grep -qF "dlzmod-btname: not the faderlink this knows" "$T/start" && ok "  the patcher ran (in a new folder)" || bad "  no try: $(cat "$T/start")"
is "  the link's target untouched" "keep" "$(cat "$r/elsewhere/faderlink" 2>&1)"
[ -e "$r/dev/shm/dlzmod-faderlink" ] || [ -L "$r/dev/shm/dlzmod-faderlink" ] \
  && bad "  something left at the copy's folder" || ok "  nothing left in /dev/shm"
r=$T/s-shmold; rig "$r" xs Studio; mkdir -p "$r/run/dlzmod-faderlink"; : > "$r/run/dlzmod-faderlink/tried"
mkdir -p "$r/dev/shm/dlzmod-faderlink"; : > "$r/dev/shm/dlzmod-faderlink/faderlink"
start "$r"; [ -e "$r/dev/shm/dlzmod-faderlink" ] && bad "a second start: the old copy left" || ok "a second start: the old copy removed"
miss=""
for c in s-stock s-sent s-ref s-ask s-ask2 s-tried s-off s-offback s-shmlink s-shmold; do
  [ -f "$T/$c/run/dlzmod-faderlink/ran" ] || miss="$miss $c"
done
[ -z "$miss" ] && ok "every start leaves /run/dlzmod-faderlink/ran (else the panel asks for one more start)" || bad "no ran after:$miss"
r=$T/s-norun; rig "$r" xs Studio; rmdir "$r/run"; : > "$r/run"
start "$r"; is "/run not writable: stock" "$r/usr/local/bin/faderlink" "$(started)"
[ -e "$r/root/.bt-name-set-v2" ] && [ -e "$r/var/lib/dlzmod/bt-name-new" ] \
  && ok "  marker and request put back" || bad "  marker or request missing"

if [ ! -f "$DUMP" ]; then
  echo "== with the dump: skipped (no $DUMP; WSL: install/mount-ro.sh)"
else
  echo "== with the dump"
  is "the dump's faderlink is the stock one" "$STOCK" "$(sum "$DUMP")"
  # patched <name> <model> <text>: the copy, its mode, only frame + immediate differ, the frame's bytes
  patched() {
    local r=$T/p$RANDOM model=$2 n=$3 end sub
    rig "$r" "$model" "$n"; cp "$DUMP" "$r/usr/local/bin/faderlink"
    python3 -I -B "$FIX" "$r/out" "$r" > "$T/out" 2>&1 && ok "$1: exit 0" || { bad "$1: exit $? ($(cat "$T/out"))"; return; }
    grep -qF "\"$n\" for this start" "$T/out" && ok "$1: says so" || bad "$1: says '$(cat "$T/out")'"
    is "$1: mode 755" "755" "$(stat -c %a "$r/out")"
    is "$1: no temp file" "" "$(ls "$r" | grep -F out.new)"
    if [ "$model" = xs ]; then end=$((0xb5e25)); sub=$((0x2a490)); else end=$((0xb5e3a)); sub=$((0x2a688)); fi
    local frame
    frame=$(python3 -I -B -c 'import sys
n = sys.argv[1].encode(); p = b"#" + n; l = len(p) + 2
print((bytes([0xA5, l]) + p + bytes([~(l + sum(p)) & 0xFF, 0x5A])).hex())' "$n")
    local len=$(( ${#frame} / 2 ))
    is "$1: the frame ends where stock's does" "$frame" "$(dd if="$r/out" bs=1 skip=$((end - len)) count=$len 2> /dev/null | od -An -tx1 | tr -d ' \n')"
    is "$1: the immediate is the frame's length" "$(printf %02x $len)" "$(dd if="$r/out" bs=1 skip=$sub count=1 2> /dev/null | od -An -tx1 | tr -d ' \n')"
    # every byte that differs: the immediate or inside the frame (cmp -l counts from 1)
    local outside
    outside=$(cmp -l "$DUMP" "$r/out" | awk -v s=$((sub + 1)) -v lo=$((end - len + 1)) -v hi=$end '$1 != s && ($1 < lo || $1 > hi)' | head -3)
    is "$1: nothing else differs from stock" "" "$outside"
    is "$1: the dump's file unchanged" "$STOCK" "$(sum "$DUMP")"
  }
  patched "XS, 1 character" xs "A"
  patched "XS, 13 characters" xs "Studio Mixer!"
  patched "XS, 16 characters" xs "x234567890123456"
  patched "XS, the stock name" xs "DLZ | Creator XS"
  patched "full-size, 1 character" full "B"
  patched "full-size, 13 characters" full "My Mixer 1234"
  patched "full-size, the stock name" full "DLZ | Creator"
  r=$T/xs17; rig "$r" xs "x2345678901234567"; cp "$DUMP" "$r/usr/local/bin/faderlink"; refused "XS, 17 characters" "$r"
  r=$T/full14; rig "$r" full "x2345678901234"; cp "$DUMP" "$r/usr/local/bin/faderlink"; refused "full-size, 14 characters" "$r"
  r=$T/nl; rig "$r" xs; printf 'Studio\n' > "$r/var/lib/dlzmod/bt-name"; cp "$DUMP" "$r/usr/local/bin/faderlink"
  python3 -I -B "$FIX" "$r/out" "$r" > "$T/out" 2>&1 && ok "a name with one newline (echo): taken" || bad "a name with one newline: $(cat "$T/out")"
  r=$T/other; rig "$r" xs Studio; cp "$DUMP" "$r/usr/local/bin/faderlink"
  printf 'X' | dd of="$r/usr/local/bin/faderlink" bs=1 seek=100 conv=notrunc 2> /dev/null
  refused "the stock size, one byte else" "$r"
  r=$T/left; rig "$r" xs Studio; cp "$DUMP" "$r/usr/local/bin/faderlink"; echo keep > "$r/target"; ln -s target "$r/out.new"
  python3 -I -B "$FIX" "$r/out" "$r" > "$T/out" 2>&1 && ok "a link at the temp path: patched" || bad "a link at the temp path: $(cat "$T/out")"
  is "  its target unchanged" "keep" "$(cat "$r/target")"
  is "  no temp file" "" "$(ls "$r" | grep -F out.new)"

  r=$T/s-real; rig "$r" xs Studio; cp "$DUMP" "$r/usr/local/bin/faderlink"
  start "$r"; is "the start with a name: the copy in /dev/shm" "$r/dev/shm/dlzmod-faderlink/faderlink" "$(started)"
  is "  status patched (in /run)" "patched" "$(st "$r")"
  is "  mode of the copy's folder 700" "700" "$(stat -c %a "$r/dev/shm/dlzmod-faderlink")"
  # (the XS frame's last byte is also a string "Z" a pointer in .data points at: it stays 5a)
  is "  the frame's last byte, shared with a string, unchanged" "5a" "$(od -An -tx1 -j $((0xb5e24)) -N1 "$r/dev/shm/dlzmod-faderlink/faderlink" | tr -d ' ')"
  is "  nothing executable in /run" "" "$(find "$r/run" -type f -perm -u+x)"
  start "$r"; is "  a second start in this boot (faderlink stopped): stock" "$r/usr/local/bin/faderlink" "$(started)"
  [ -e "$r/dev/shm/dlzmod-faderlink" ] && bad "  the stopped copy left in /dev/shm" || ok "  the stopped copy removed"
  [ -e "$r/root/.bt-name-set-v2" ] && [ -e "$r/var/lib/dlzmod/bt-name-new" ] \
    && ok "  marker and request put back (the copy sent nothing: Bluetooth off)" || bad "  marker or request missing"
  rm -r "$r/run/dlzmod-faderlink"   # the next boot
  start "$r"; is "  the next boot: the copy again" "$r/dev/shm/dlzmod-faderlink/faderlink" "$(started)"
  r=$T/s-reallink; rig "$r" xs Studio; cp "$DUMP" "$r/usr/local/bin/faderlink"
  mkdir -p "$r/elsewhere"; ln -s "$r/elsewhere" "$r/dev/shm/dlzmod-faderlink"
  start "$r"; is "a link at the copy's folder: the copy in a new folder" "$r/dev/shm/dlzmod-faderlink/faderlink" "$(started)"
  [ -d "$r/dev/shm/dlzmod-faderlink" ] && [ ! -L "$r/dev/shm/dlzmod-faderlink" ] && [ -z "$(ls "$r/elsewhere")" ] \
    && ok "  a real folder, the link's target untouched" || bad "  the link followed"
  [ ! -e "$r/root/.bt-name-set-v2" ] && [ ! -e "$r/var/lib/dlzmod/bt-name-new" ] \
    && ok "  the marker and the request taken away before it" || bad "  marker or request left"
  r=$T/s-full; rig "$r" full "Studio"; cp "$DUMP" "$r/usr/local/bin/faderlink"
  start "$r"; is "full-size: the copy in /dev/shm" "$r/dev/shm/dlzmod-faderlink/faderlink" "$(started)"
  # (cmp -l counts from 1: the XS frame is bytes 0xb5e11..0xb5e25, the full-size one 0xb5e29..0xb5e3a)
  d=$(cmp -l "$DUMP" "$r/dev/shm/dlzmod-faderlink/faderlink" | awk '{print $1}')
  [ -z "$(awk -v lo=$((0xb5e11)) -v hi=$((0xb5e25)) '$1 >= lo && $1 <= hi' <<< "$d")" ] \
    && [ -n "$(awk -v lo=$((0xb5e29)) -v hi=$((0xb5e3a)) '$1 >= lo && $1 <= hi' <<< "$d")" ] \
    && ok "  the full-size frame changed, the XS frame not" || bad "  the wrong frame changed"
fi

[ "$F" = 0 ] && echo "ALL OK" || { echo "$F FAILED"; exit 1; }
