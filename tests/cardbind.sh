#!/bin/bash
# Card bound to its mixer, both models (root in WSL, repo root, dump mounted). Both models run the same
# firmware (only /root/.dlzlite and the GD32 marker differ), so the full-size gets the quick checks:
# 1. the gate itself (cardcheck.sh, fake tree, ~30 s)
# 2. one card per model from the rig cache (rig.sh: an install rehearsal once per package and model);
#    on each: mixer-id = the rehearsal's stand-in hash, the gate and its FPGA drop-in as in the source,
#    check-rootfs.sh accepts it as its own model and refuses it as the other
# 3. the drop-in update tests, side by side on scratch copies: XS all cases in SHARDS parts (default 4;
#    SHARDS=1: one part, the updater switching the PC's own user namespace setting), full-size QUICK=1
# FULL=1 adds the full-size install rehearsal from a fresh source (fullsize.sh, ~8 min): only when the
# install's write path changes, and once on a release candidate.
# Usage: [FULL=1] [SHARDS=N] [DLZMOD_SIGNING_KEYS=<dev key folder>] cardbind.sh [pkg dir, default: a package of
#        the working tree]
set -u
fails=0
note() { echo "  $1"; case $1 in FAIL*) fails=$((fails+1)) ;; esac; }
PKG=${1:-}
if [ -z "$PKG" ]; then
  echo "=== package"
  bash install/release/mkpackage.sh 2>&1 | grep -E "^package:|NOT SIGNED|rror" | tail -3
  PKG=$(ls -dt build/release/dlzmod-*/ | head -1)
fi
PKG=${PKG%/}
echo "package dir: $PKG"

echo "=== the gate"
bash tests/cardcheck.sh > build/cardbind-gate.log 2>&1 || fails=$((fails+1))
grep -E "FAIL|^cardcheck:" build/cardbind-gate.log

want=$(echo rehearsal-emmc-cid | sha256sum | cut -d' ' -f1)
for m in XS full-size; do
  echo "=== $m card (rig cache)"
  card=$(bash tests/rig.sh card $m "$PKG") || { note "FAIL: no $m card"; continue; }
  other=XS; [ $m = XS ] && other=full-size
  L=$(losetup -P -r -f --show "$card"); mkdir -p /mnt/cbc; mount -o ro,noload "${L}p1" /mnt/cbc
  [ "$(cat /mnt/cbc/etc/dlzmod/mixer-id)" = "$want" ] && note "ok: mixer-id is the installer's hash" \
    || note "FAIL: mixer-id '$(cat /mnt/cbc/etc/dlzmod/mixer-id 2>&1)'"
  cmp -s /mnt/cbc/usr/local/sbin/dlzmod-cardcheck install/sd-system/dlzmod-cardcheck && [ -x /mnt/cbc/usr/local/sbin/dlzmod-cardcheck ] \
    && note "ok: dlzmod-cardcheck installed, executable, same as the source" || note "FAIL: dlzmod-cardcheck"
  cmp -s /mnt/cbc/etc/systemd/system/flash-fpga.service.d/dlzmod.conf install/sd-system/flash-fpga.service.d/dlzmod.conf \
    && note "ok: flash-fpga drop-in installed" || note "FAIL: flash-fpga drop-in"
  cmp -s /mnt/cbc/var/lib/dlzmod-update/welcome /mnt/cbc/var/lib/dlzmod-update/installed \
    && note "ok: a fresh card has its welcome due" || note "FAIL: no welcome on a fresh card"
  sh install/check-rootfs.sh /mnt/cbc $m > /dev/null 2>&1 && note "ok: check-rootfs.sh accepts it as $m" || note "FAIL: refused as $m"
  sh install/check-rootfs.sh /mnt/cbc $other > /dev/null 2>&1 && note "FAIL: accepted as $other" || note "ok: refused as $other"
  umount /mnt/cbc; losetup -d "$L"; rmdir /mnt/cbc
done

N=${SHARDS:-4}
echo "=== drop-in update tests (XS all in $N parts, full-size quick; side by side)"
rm -f build/cardbind-update-*.log
UNS=/proc/sys/user/max_user_namespaces
uns=""
# every exit (a failure, Ctrl-C, TERM): the parts stopped, the PC's setting put back, the copies removed
# (background jobs of a script ignore Ctrl-C: without this they would run on with the setting back on)
done_parts() { kill $(jobs -p) 2>/dev/null; wait; [ -z "$uns" ] || echo "$uns" > $UNS; uns=""; rm -f /root/cb-XS-*.img /root/cb-full.img; }
trap done_parts EXIT; trap 'exit 130' INT TERM
cards=() ok_cards=yes
if ! [[ $N =~ ^[1-9][0-9]*$ ]]; then note "FAIL: SHARDS='$N' (a number from 1)"; ok_cards=no
else
  for k in $(seq 1 $N); do c=$(bash tests/rig.sh copy XS "$PKG" /root/cb-XS-$k.img) && cards+=("$c") || { note "FAIL: scratch copy XS $k"; ok_cards=no; }; done
  F=$(bash tests/rig.sh copy full-size "$PKG" /root/cb-full.img) || { note "FAIL: scratch copy full-size"; ok_cards=no; }
fi
if [ $ok_cards = no ]; then note "FAIL: drop-in update tests not run"
elif [ "$N" = 1 ]; then
  # one part: the updater switches the PC's own setting, as on the mixer (the runs take turns on the lock)
  bash tests/update.sh "${cards[0]}" "$PKG.tar" > build/cardbind-update-XS-1.log 2>&1 &
  QUICK=1 bash tests/update.sh "$F" "$PKG.tar" > build/cardbind-update-full-size.log 2>&1 &
  wait
else
  # parts side by side (#145): the PC's setting held at 0 for all of them (taken under update.sh's lock, so
  # no other run switches it meanwhile; put back on any exit), each part's updater switching its own copy
  exec 9> /tmp/dlzmod-update-test-userns.lock
  if ! flock -w 600 9; then note "FAIL: another update test holds the lock for 10 min"
  elif ! u=$(cat $UNS) || [ "$u" = 0 ]; then note "FAIL: max_user_namespaces is 0 before the run (left by an earlier run: set it back to the value of /proc/sys/user/max_pid_namespaces)"
  else
    uns=$u; echo 0 > $UNS
    for k in $(seq 1 $N); do
      SHARD=$k/$N UNS_PRIVATE=$uns bash tests/update.sh "${cards[k-1]}" "$PKG.tar" > build/cardbind-update-XS-$k.log 2>&1 9>&- &
    done
    QUICK=1 UNS_PRIVATE=$uns bash tests/update.sh "$F" "$PKG.tar" > build/cardbind-update-full-size.log 2>&1 9>&- &
    wait
    echo "$uns" > $UNS; uns=""
  fi
  exec 9>&-
fi
for l in build/cardbind-update-*.log; do
  [ -e "$l" ] || continue
  r=$(grep -E "^ALL UPDATE CHECKS PASSED|FAIL" "$l" | head -5)
  grep -q "^ALL UPDATE CHECKS PASSED" "$l" && note "ok: ${l#build/} ($(grep -c '^  ok' "$l") ok, $(grep -o '^== timing: [0-9]* s' "$l" | grep -o '[0-9]* s'))" || note "FAIL: ${l#build/}: $r"
done
done_parts
if [ "${FULL:-}" = 1 ]; then
  echo "=== full-size install rehearsal from a fresh source"
  SKIP_XS=1 bash tests/fullsize.sh "$PKG" 2>&1 | grep -E "^test image|^== |step [45]|card-core|rc=|^card|FAIL|refus" | tail -12
fi
echo "cardbind: $([ $fails = 0 ] && echo "ALL PASSED" || echo "$fails FAILED")"
[ $fails = 0 ]
