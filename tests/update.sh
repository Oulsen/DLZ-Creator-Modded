#!/bin/bash
# Drop-in update rehearsal (root in WSL, repo root): on a card image from rehearse-install.sh, the card's
# own installed /usr/local/sbin/dlzmod-update runs in a chroot of the card's rootfs (ARM via qemu
# binfmt: the card's bash, python3, tar, cpio), DLZDATA bind-mounted in. Crafted packages are the real
# one with one change inside and every manifest made again (as mkpackage does), so only the check
# under test can stop them. Signed (#11): the card's trusted keys are swapped for throwaway test keys
# made here (release + dev, as on a developer card), and every package is signed with them; the real
# keys are never used. The card's own keys from the install are checked against install/keys first.
# Usage: [CASES=3c,75 | QUICK=1] [SHARD=k/N] [UNS_PRIVATE=<value>] update.sh <card.img> <package .tar>
#        (below: CASES, SHARD and UNS_PRIVATE; tests/README.md for the times)
set -u
# own mount namespace, private: WSL's mounts are shared, and unmounting the chroot's /dev bind
# recursively took WSL's own /dev/pts with it (WSL hung)
if [ -z "${M7_NS:-}" ]; then M7_NS=1 exec unshare -m --propagation private bash "$0" "$@"; fi
IMG=${1:?card image}; PKG=$(readlink -f "${2:?package tar}")
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(dirname "$HERE")
W=$(mktemp -d)
F=0
ok() { echo "  ok: $*"; }; bad() { echo "  FAIL: $*"; F=$((F + 1)); }
# timing (#145): each case's time (since the start in its header), how much of it went to the updater
# calls, to waiting for their lock and to crafting packages; the slowest cases at the end
now() { date +%s%N; }
T0=$(now); TC=$T0; CASE=setup; UT=0; UW=0; NU=0
# CASES=3c,75: only these cases (#145; each sets up what it needs, so any of them runs on its own), in
# the order of this file; the setup, the helpers and the end checks (14) always run. QUICK=1: the
# install, good updates (the v0.1.0 and v0.2.0 refusals included), model/marker and guards
[ -n "${QUICK:-}" ] && CASES=${CASES:-1,2,3,3a,3b,3c,3d,9,9b,12}
CASES=${CASES:-}; SEEN=,
# SHARD=2/4: every 4th of the selected cases, from the 2nd on (cardbind.sh runs the parts side by side)
SHARD=${SHARD:-1/1}; NTH=0; RAN=0
[[ $SHARD =~ ^([1-9][0-9]*)/([1-9][0-9]*)$ ]] && [ "${BASH_REMATCH[1]}" -le "${BASH_REMATCH[2]}" ] \
  || { echo "SHARD='$SHARD': k/N with 1 <= k <= N"; rm -rf "$W"; exit 1; }
case_() {   # case_ [<header>]: ends the timing of the case before; false when this one is not selected
  local t ct id=${1-}
  id=${id%%:*}; [ -z "${id##[0-9]*}" ] || id=setup
  if [ $# != 0 ] && [ "$id" != setup ] && [ "$id" != 14 ]; then
    [ -z "$CASES" ] || [[ ",$CASES," == *",$id,"* ]] || return 1
    NTH=$((NTH + 1)); [ $(((NTH - 1) % ${SHARD#*/})) = $((${SHARD%/*} - 1)) ] || { SEEN=$SEEN$id,; return 1; }
    RAN=$((RAN + 1))
  fi
  t=$(now); ct=$(awk '{s += $1} END {print s + 0}' "$W"/craft.t 2>/dev/null || echo 0); rm -f "$W"/craft.t
  echo "$(((t - TC) / 1000000)) $((UT / 1000000)) $((UW / 1000000)) $((ct / 1000000)) $NU $CASE" >> "$W"/times
  TC=$t; UT=0; UW=0; NU=0; CASE=$id; SEEN=$SEEN$id,
  [ $# != 0 ] || return 0
  echo "== $1   [$(((t - T0) / 60000000000)):$(printf %02d $((((t - T0) / 1000000000) % 60)))]"
  [ "$id" = setup ] || APP=$(sha "$R"/srv/app.js)   # app.js as this case finds it
}
unknown_cases() {   # the CASES this file does not have (a typo would otherwise test nothing)
  local c; for c in ${CASES//,/ }; do [[ $SEEN == *",$c,"* ]] || echo "$c"; done | tr '\n' ' '
}
times_summary() {   # the whole run, then the 12 slowest cases (seconds)
  awk '{c += $1; u += $2; w += $3; k += $4; n += $5} END {printf "== timing: %.0f s, updater %.0f s in %d calls (lock waits %.0f s), crafting %.0f s, the rest %.0f s\n", c/1000, u/1000, n, w/1000, k/1000, (c-u-w-k)/1000}' "$W"/times
  echo "   slowest cases (s: all, updater, crafting, calls):"
  sort -rn "$W"/times | head -12 | awk '{printf "   %-6s %6.1f %6.1f %6.1f %3d\n", $6, $1/1000, $2/1000, $4/1000, $5}'
}
L=$(losetup -P -f --show "$IMG")
for _ in 1 2 3 4 5 6 7 8 9 10; do [ -b "${L}"p2 ] && break; sleep 0.5; done
R=$W/root D=$W/data
# shellcheck disable=SC2015 # a failed mount is what the fallback is for
mkdir -p "$R" "$D" && mount "${L}"p1 "$R" && mount "${L}"p2 "$D" || { echo "mount failed"; losetup -d "$L"; exit 1; }
mkdir -p "$R"/mnt/dlzdata && mount --bind "$D" "$R"/mnt/dlzdata && mount -t proc proc "$R"/proc && mount -t tmpfs tmpfs "$R"/tmp && mount --rbind /dev "$R"/dev   # /dev (and /dev/fd) as on the device
# as on the mixer [device]: binfmt_misc mounted under /proc (hidden by the sandbox's fresh
# /proc), a tmpfs /run holding daemon sockets
mount -t binfmt_misc binfmt_misc "$R"/proc/sys/fs/binfmt_misc || echo "WARNING: no binfmt_misc mount: the hidden-mount case is not tested"
mount -t tmpfs tmpfs "$R"/run && python3 -c "import socket,sys; socket.socket(socket.AF_UNIX).bind(sys.argv[1])" "$R"/run/fake.sock
cleanup() {
  chattr -i "$R"/srv/app.js 2>/dev/null
  umount "$R"/usr/bin/node "$R"/usr/local/lib/dlzmod-test-node.real 2>/dev/null
  umount "$R"/proc/sys/user/max_user_namespaces 2>/dev/null
  umount "$R"/proc/sys/user/max_user_namespaces 2>/dev/null
  umount -R "$R"/dev 2>/dev/null
  umount "$R"/proc/sys/fs/binfmt_misc "$R"/run 2>/dev/null
  umount "$R"/tmp "$R"/proc "$R"/mnt/dlzdata 2>/dev/null
  rmdir "$R"/mnt/dlzdata 2>/dev/null
  umount "$R" "$D"
  losetup -d "$L"
  rm -rf "$W"
}
trap cleanup EXIT
# (the chroot has no /sys: the refusal of the rehearsal settings on an SD card, #84, never fires
# here; it is shown on the mixer, notes/updates.md "Rehearsal settings")
# run: a start after Install on the screen (#65): the one package with its .sig approved, as the server
# mod writes it (the cases below test what comes after); run_asking: a start without it
run() { approve; run_asking; }
# the updater switches user namespaces off around its sandbox and back on: the PC's own setting,
# shared by every run on this machine. One lock around each updater call (and each read of the
# setting), so runs side by side (cardbind.sh) take turns there only, and none saves another's 0 (#122)
# (-o: what the updater leaves running does not keep the lock; -w/-E: a run whose updater hangs makes
# the other one fail after 10 min with this reason, not wait for ever)
# UNS_PRIVATE=<value> (cardbind.sh's parts, #145): the caller holds the PC's setting at 0 for the whole
# run (so every sandbox really gets no user namespaces) and this run's updater switches its own file,
# bound over the setting in its chroot and starting at <value>, off and on; no lock then
UNS_LOCK=/tmp/dlzmod-update-test-userns.lock
UNS_PRIVATE=${UNS_PRIVATE:-}
if [ -n "$UNS_PRIVATE" ]; then
  LOCK=(); uns_now() { cat "$R"/proc/sys/user/max_user_namespaces; }
else
  LOCK=(flock -w 600 -E 75 -o "$UNS_LOCK"); uns_now() { flock -w 600 "$UNS_LOCK" cat /proc/sys/user/max_user_namespaces; }
fi
run_asking() {
  local rc t0 tl
  t0=$(now); rm -f "$W"/tlock
  # (sh writes the time the lock was taken, for the timing)
  "${LOCK[@]}" sh -c 'date +%s%N > "$0"; exec "$@"' "$W"/tlock chroot "$R" /usr/bin/env DLZMOD_DATA="${RUN_DATA:-/mnt/dlzdata}" /usr/local/sbin/dlzmod-update > "$W"/run.out 2>&1
  rc=$?; tl=$(cat "$W"/tlock 2>/dev/null || echo "$t0")
  UW=$((UW + tl - t0)); UT=$((UT + $(now) - tl)); NU=$((NU + 1))
  [ $rc != 75 ] || bad "waited 10 min for $UNS_LOCK: another run's updater hangs (the updater did not run)"
  echo "rc=$rc" >> "$W"/run.out; sed 's/^/    | /' "$W"/run.out
  # every run: no temp files of the updater left in the card's /tmp afterwards (its report, work and
  # restore folders)
  # shellcheck disable=SC2010 # plain names the updater wrote; a glob could not count or list them as one line
  ls "$R"/tmp | grep -q '^dlzmod-' && { bad "temp files left in /tmp: $(ls "$R"/tmp | grep '^dlzmod-' | tr '\n' ' ')"; rm -rf "$R"/tmp/dlzmod-*; }
}
approve() {
  local t=("$U"/dlzmod-*.tar)
  if [ ${#t[@]} = 1 ] && [ -f "${t[0]}" ] && [ -f "${t[0]}.sig" ]; then key "${t[0]}" > "$ST"/approved; else rm -f "$ST"/approved; fi
}
U=$D/dlzmod-update
# shellcheck disable=SC2010 # counting the updater's report names
reports() { ls "$D"/dlzmod-logs/ 2>/dev/null | grep -c '^update-'; }
last() { ls "$D"/dlzmod-logs/update-*.txt 2>/dev/null | sort -V | tail -1; }
said() { grep -qF "$1" "$(last)"; }   # in the newest report only
installed() { said "INSTALLED: " && ! said "NOT INSTALLED"; }   # installed, not "NOT INSTALLED: ..."
sha() { sha256sum "$1" | cut -d' ' -f1; }
ST=$R/var/lib/dlzmod-update
K=$R/usr/local/share/dlzmod-keys
TK=$W/tk; mkdir -p "$TK"
for k in release release2 dev other; do openssl genpkey -algorithm ed25519 -out "$TK"/$k.pem 2>/dev/null && openssl pkey -in "$TK"/$k.pem -pubout -out "$TK"/$k.pub; done
sign() { openssl pkeyutl -sign -inkey "$TK"/"${2:-dev}".pem -rawin -in "$1" -out "$1.sig"; }   # sign <tar> [key]
put() { cp "$1" "$1.sig" "$U"/; }   # a package and its signature onto DLZDATA
key() { { cat "$1"; head -c 65 "$1.sig"; } | sha256sum | cut -d' ' -f1; }   # the updater's record of a try (its copy takes 65 bytes of the .sig)
setchan() { sed -i "s/^CHANNEL=.*/CHANNEL=$1/" package.env; }   # in craft code: pkg/ and the outer folder

# craft <name> <code in the unpacked pkg/ dir> [<code in the outer folder>]
craft() {
  local c=$W/craft-$1 top t0
  t0=$(now)
  mkdir -p "$c" && tar -xf "$PKG" -C "$c" && top=$(ls "$c")
  mkdir "$c"/r && (cd "$c"/r && zcat ../"$top"/initrd.cpio.gz | cpio -idm --quiet)
  (cd "$c"/r/pkg && eval "$2" && find . -type f ! -name manifest | LC_ALL=C sort | sed 's#^\./##' | xargs sha256sum > manifest)
  (cd "$c"/r && find . | LC_ALL=C sort | cpio -o -H newc --quiet | gzip -9 > ../"$top"/initrd.cpio.gz)
  (cd "$c"/"$top" && eval "${3:-:}" && sha256sum initrd.cpio.gz package.env > manifest)
  tar -cf "$W"/"$1".tar -C "$c" "$top"
  sign "$W"/"$1".tar "${SIGNKEY:-dev}"
  echo $(($(now) - t0)) >> "$W"/craft.t   # (craft runs in $(...): its time goes through a file)
  echo "$W"/"$1".tar
}
refused() {   # refused <name> <expected text>: the package stays, the card is unchanged
  if [ -e "$U"/"$1".tar ]; then
    ok "$1: package kept"
  else
    bad "$1: package gone"
  fi
  if said "NOT INSTALLED" && said "$2"; then
    ok "$1: refused ($2)"
  else
    bad "$1: not refused with '$2'"
  fi
  if [ "$(sha "$R"/srv/app.js)" = "$APP" ] && [ "$(sha "$R"/srv/server.js)" = "$SRV" ]; then
    ok "$1: app/server unchanged"
  else
    bad "$1: app/server changed"
  fi
  # #65: a refusal also ends that file's approval (run approves before every start; fail() removes it)
  if [ "$(cat "$ST"/approved 2>/dev/null)" != "$(key "$U"/"$1".tar 2>/dev/null)" ]; then
    ok "$1: no approval left for it"
  else
    bad "$1: its approval kept after the refusal"
  fi
  rm -f "$U"/"$1".tar "$U"/"$1".tar.sig
}

test_userns_setting() {
  # (stopped here when it is 0: the sandbox's own check that it gets no user namespaces would pass on
  # the PC's setting, not on the updater's)
  if [ -n "$UNS_PRIVATE" ]; then
    if [ "$(cat /proc/sys/user/max_user_namespaces)" = 0 ] && [ "$UNS_PRIVATE" != 0 ] && echo "$UNS_PRIVATE" > "$W"/uns-own \
      && mount --bind "$W"/uns-own "$R"/proc/sys/user/max_user_namespaces; then
      ok "the PC's setting held at 0, this run's own at $(uns_now)"
    else
      bad "UNS_PRIVATE: the PC's setting is $(cat /proc/sys/user/max_user_namespaces), not held at 0, or the own one ('$UNS_PRIVATE') not bound"
      echo "$F UPDATE CHECK(S) FAILED (stopped before the cases)"
      exit 1
    fi
  elif [ "$(uns_now)" != 0 ]; then ok "max_user_namespaces $(uns_now)"
  else
    bad "max_user_namespaces is 0 before this run started: left by an earlier run (set it back: the value of /proc/sys/user/max_pid_namespaces), or held there by cardbind.sh's parts (a run of its own waits until they are done)"
    echo "$F UPDATE CHECK(S) FAILED (stopped before the cases)"; exit 1
  fi
}
if case_ "the PC's user namespace setting before this run"; then test_userns_setting; fi

test_installed() {
  for f in usr/local/sbin/dlzmod-update etc/systemd/system/dlzmod-update.service \
    etc/systemd/system/multi-user.target.wants/dlzmod-update.service etc/udev/rules.d/90-dlzmod-usb-wifi.rules \
    var/lib/dlzmod-update/version; do
    if [ -e "$R"/$f ] || [ -L "$R"/$f ]; then ok "$f"; else bad "$f missing"; fi
  done
  if grep -q "012e ff 2357 012d" "$R"/etc/udev/rules.d/90-dlzmod-usb-wifi.rules; then
    ok "udev rule with the reference id"
  else
    bad "udev rule old"
  fi
  if [ -f "$U"/README.txt ]; then
    ok "dlzmod-update/README.txt from the install"
  else
    bad "no dlzmod-update/README.txt"
  fi
  APP=$(sha "$R"/srv/app.js); SRV=$(sha "$R"/srv/server.js)
  # a dev-channel card (the rehearsal installs from a dev package): the repo's release keys, and the
  # package's dev key (mkpackage.sh: your own from DLZMOD_SIGNING_KEYS, else install/keys/dev.pub)
  if [ "$(ls -A "$K" | tr '\n' ' ')" = "dev.pub release.pub release2.pub " ]; then
    ok "card trusts release + release2 + dev"
  else
    bad "card keys: $(ls -A "$K" | tr '\n' ' ')"
  fi
  for k in release release2; do
    if cmp -s "$K"/$k.pub <(tr -d '\r' < "$REPO"/install/keys/$k.pub); then ok "$k.pub as in install/keys"; else bad "$k.pub differs from install/keys"; fi
  done
  PDEV=$(tar -xOf "$PKG" --wildcards '*/initrd.cpio.gz' | zcat | cpio -i --quiet --to-stdout '*pkg/mod/keys/dev.pub')
  if [ -n "$PDEV" ] && cmp -s "$K"/dev.pub <(printf '%s\n' "$PDEV"); then
    ok "dev.pub as in the package"
  else
    bad "dev.pub differs from the package's"
  fi
  cmp -s "$K"/dev.pub <(tr -d '\r' < "$REPO"/install/keys/dev.pub) && echo "  (dev key: install/keys/dev.pub)" || echo "  (dev key: your own, not install/keys/dev.pub)"
  # from here on the throwaway keys; the real package re-signed with the test dev key
  cp "$TK"/release.pub "$TK"/release2.pub "$TK"/dev.pub "$K"/
  cp "$PKG" "$W/${PKG##*/}"; PKG=$W/${PKG##*/}; sign "$PKG"

}
if case_ "installed on the card"; then test_installed; fi

# helpers of several cases (a case runs on its own too: CASES=)
NEWU=$(tar -xOf "$PKG" --wildcards '*/initrd.cpio.gz' | zcat | cpio -i --quiet --to-stdout '*pkg/mod/sd-system/dlzmod-update')
if [ -e "$R"/root/.dlzlite ]; then wrong=full-size; else wrong=XS; fi   # a package made for the other model only
# old: an updater from before REINSTALL_BELOW refuses the package (REINSTALL=yes) and keeps itself
old_refuses() {   # old_refuses <tag> <its updater>
  local before rep
  printf '%s\n' "$2" > "$R"/usr/local/sbin/dlzmod-update
  # (v0.1.0 names its report update-N.txt with the lowest free N: not the highest, so found by the listing)
  before=$(ls "$D"/dlzmod-logs 2>/dev/null)
  put "$(craft dlzmod-vfrom"${1//./}" "printf '\n// from $1 test\n' >> mod/app-mod/dlzmod.js")"; run
  # shellcheck disable=SC2010 # the updater's report names are plain
  rep=$(ls "$D"/dlzmod-logs 2>/dev/null | grep -vxF -f <(printf '%s\n' "$before") | head -n 1)
  if [ -n "$rep" ] && grep -qF "needs a full install with the installer image" "$D/dlzmod-logs/$rep" && ! grep -q "from $1 test" "$R"/srv/app.js \
    && [ "$(cat "$R"/usr/local/sbin/dlzmod-update)" = "$2" ]; then
    ok "the $1 updater refuses it: needs a full install ($rep), itself kept"
  else
    bad "the $1 updater did not refuse it (report: ${rep:-none})"
  fi
  rm -f "$U"/dlzmod-vfrom"${1//./}".tar "$U"/dlzmod-vfrom"${1//./}".tar.sig
  printf '%s\n' "$NEWU" > "$R"/usr/local/sbin/dlzmod-update; chmod 755 "$R"/usr/local/sbin/dlzmod-update
}
# the scheduling (#140) and early-start (#141) drop-ins, all five as shipped (the install places them)
SCHED="glesgui evolve-node evolve-app dlzmod-update dlzmod-grow-data"
sched_as_shipped() { local u; for u in $SCHED; do cmp -s "$R"/etc/systemd/system/"$u".service.d/dlzmod.conf "$REPO"/install/sd-system/"$u".service.d/dlzmod.conf \
  && [ "$(stat -c %a "$R"/etc/systemd/system/"$u".service.d/dlzmod.conf)" = 644 ] || return 1; done; }
sed -n '/^SNAP_GLOBS=/,/"$/p;/^snap_list() {/,/^}/p' "$R"/usr/local/sbin/dlzmod-update > "$R"/tmp/snap.sh
KS=$(cd "$K" && sha256sum -- *)
halfa() {   # a different file's try cut off after it placed a udev rule
  chroot "$R" /bin/bash -c '. /tmp/snap.sh; ROOT=; snap_list > /var/lib/dlzmod-update/previous.list && tar -cpf /var/lib/dlzmod-update/previous.tar -C / -T /var/lib/dlzmod-update/previous.list'
  echo "other-package" > "$ST"/inprogress
  echo "# half applied by the cut-off file" > "$R"/etc/udev/rules.d/99-dlzmod-halfa.rules
}
cp -p "$R"/boot/boot.scr "$W"/boot.scr.kept
# helpers the crafted packages source at the end of apply-mod.sh (MNT = the stage)
cat > "$W"/x-mmcw.sh <<'EOF'
{ printf '\047\005\031\126'; head -c 60 /dev/zero; printf 'setenv a 1\nmmc write 0x42000000 0 100\n'; } > "$MNT/boot/boot.scr"
EOF
cat > "$W"/x-early.sh <<'EOF'
printf '[Unit]\nDefaultDependencies=no\n[Service]\nExecStart=/bin/true\n' > "$MNT/etc/systemd/system/dlzmod-early.service"
EOF
cat > "$W"/x-setrw.sh <<'EOF'
echo 'SUBSYSTEM=="block", RUN+="/usr/sbin/blockdev --setrw /dev/%k"' > "$MNT/etc/udev/rules.d/99-dlzmod-x.rules"
EOF
cat > "$W"/x-suid.sh <<'EOF'
cp /bin/true "$MNT/usr/local/sbin/dlzmod-suid" && chmod 4755 "$MNT/usr/local/sbin/dlzmod-suid"
EOF
# #346: the sandbox's load check runs /usr/bin/node by its path, in a shell the package cannot reach.
# Cases 84 and 86 bind a stand-in over it in the card's tree (the rig only: nothing in the updater or
# the package points at it), which runs the real node unless a flag file in /etc says otherwise
cat > "$W"/fakenode <<'EOF'
#!/bin/sh
[ ! -e /etc/dlzmod-nodekill-once ] || kill -9 $$
[ ! -e /etc/dlzmod-node127-once ] || { echo "node: cannot start (test stand-in)" >&2; exit 127; }
exec /usr/local/lib/dlzmod-test-node.real "$@"
EOF
chmod 755 "$W"/fakenode
fakenode() {   # fakenode on|off
  if [ "$1" = on ]; then
    if ! { mkdir -p "$R"/usr/local/lib && touch "$R"/usr/local/lib/dlzmod-test-node.real \
      && mount --bind "$R"/usr/bin/node "$R"/usr/local/lib/dlzmod-test-node.real && mount --bind "$W"/fakenode "$R"/usr/bin/node; }; then
      bad "the stand-in node could not be bound over /usr/bin/node"
    fi
  else
    umount "$R"/usr/bin/node 2>/dev/null; umount "$R"/usr/local/lib/dlzmod-test-node.real 2>/dev/null
    rm -f "$R"/usr/local/lib/dlzmod-test-node.real
  fi
}
with() { echo "cp $W/$1 mod/$1; printf '. \"\$TOOLS/$1\"\n' >> mod/apply-mod.sh"; }
once() {   # once <name> <code>: P = that package, crafted once for the cases that share it; S = its record
  P=$W/$1.tar; [ -e "$P" ] || craft "$@" > /dev/null; S=$(key "$P")
}
rinc() { once dlzmod-vrinc "printf '\n// rinc test\n' >> mod/app-mod/dlzmod.js"; }   # cases 64-70
keep() { once dlzmod-vkeep "printf '\n// keep test\n' >> mod/app-mod/dlzmod.js"; }   # cases 71 and 74
# #108: a try that was cut off (or whose put-back failed) and that a start does not go on with is put
# back, whatever lies in dlzmod-update; the state each case starts from: a snapshot of the card as
# it is, a progress marker, and app.js half placed
cutoff() {   # cutoff <progress marker>
  chroot "$R" /bin/bash -c '. /tmp/snap.sh; ROOT=; snap_list > /var/lib/dlzmod-update/previous.list && tar -cpf /var/lib/dlzmod-update/previous.tar -C / -T /var/lib/dlzmod-update/previous.list'
  echo "$1" > "$ST"/inprogress
  echo "// half placed" >> "$R"/srv/app.js
}
backnow() {   # backnow <what>: app.js as before the cut-off try, its marker gone
  if [ "$(sha "$R"/srv/app.js)" = "$APP" ] && [ ! -e "$ST"/inprogress ]; then
    ok "$1: app.js as before, marker cleared"
  else
    bad "$1: app.js NOT put back or marker left"
  fi
}
# tidy: at the start and end of the #346 cases, so one that fails does not carry into the next: no
# update files, no try or Go Back state (confirm too: the screen loaded, so no start counts towards
# going back by itself), no stand-in node or flag files; APP/SRV as the card is now
tidy() {
  fakenode off
  rm -f "$U"/dlzmod-*.tar "$U"/dlzmod-*.tar.sig "$R"/etc/dlzmod-*-once "$R"/etc/dlzmod-planted-*
  (cd "$ST" && rm -f finished laters inprogress tries failed approved pending confirm revert revert-tries)
  APP=$(sha "$R"/srv/app.js); SRV=$(sha "$R"/srv/server.js)
}

test_1() {
  n0=$(reports); run
  if [ "$(reports)" = "$n0" ]; then
    ok "no report"
  else
    bad "a report for nothing"
  fi
}
if case_ "1: nothing to do"; then test_1; fi

test_2() {
  # a report from before v0.2.0 (no version in its name) with a gap below it: the next one comes after it
  mkdir -p "$D"/dlzmod-logs && : > "$D"/dlzmod-logs/update-20.txt
  put "$PKG"; run
  if [ ! -e "$U"/"${PKG##*/}" ] && [ ! -e "$U"/"${PKG##*/}".sig ] && installed && said "signature: dev key"; then
    ok "installed, package and signature deleted"
  else
    bad "not installed"
  fi
  # named like the package (dlzmod-v0.1.0-dev-abc1234 -> update-21-v0.1.0-dev-abc1234.txt), the popup's name the same
  PTOP=$(tar -tf "$PKG" | head -n 1 | cut -d/ -f1)
  if [ "$(basename "$(last)")" = "update-21-${PTOP#dlzmod-}.txt" ]; then
    ok "report named $(basename "$(last)")"
  else
    bad "report name: $(basename "$(last)"), expected update-21-${PTOP#dlzmod-}.txt"
  fi
  if [ "$(cat "$ST"/last-report)" = "$(basename "$(last)")" ]; then
    ok "last-report names it"
  else
    bad "last-report: $(cat "$ST"/last-report)"
  fi
  rm -f "$D"/dlzmod-logs/update-20.txt
  if [ "$(sha "$R"/srv/app.js)" = "$APP" ]; then
    ok "app.js unchanged (same package)"
  else
    bad "app.js changed"
  fi
}
if case_ "2: the same package as installed"; then test_2; fi

test_3() {
  P=$(craft dlzmod-vchanged "printf '\n// dlzmod update test\n' >> mod/app-mod/dlzmod.js"); put "$P"; run
  if installed && [ ! -e "$U"/dlzmod-vchanged.tar ]; then
    ok "installed, package deleted"
  else
    bad "not installed"
  fi
  if grep -q "dlzmod update test" "$R"/srv/app.js; then
    ok "app.js has the new code"
  else
    bad "app.js without the new code"
  fi
  APP=$(sha "$R"/srv/app.js)
}
if case_ "3: a package that really changes something (dlzmod.js)"; then test_3; fi

test_3a() {
  label() {   # the version as "pending" names it, from the package's package.env
    local v b
    v=$(tar -xOf "$1" --wildcards '*/package.env' | sed -n 's/^DLZMOD_VERSION=//p'); b=$(tar -xOf "$1" --wildcards '*/package.env' | sed -n 's/^BUILD=//p')
    case $b in ''|release) echo "$v" ;; *) echo "$v ($b)" ;; esac
  }
  waits() {   # waits <what> <tar>: nothing applied, no report, no try, the question for the screen written
    if [ -e "$U"/"${2##*/}" ] && [ "$(sha "$R"/srv/app.js)" = "$APP" ] && [ "$(reports)" = "$n0" ]; then
      ok "$1: nothing applied, package kept, no report"
    else
      bad "$1: applied or reported"
    fi
    if [ ! -e "$ST"/tries ] && [ ! -e "$ST"/inprogress ]; then
      ok "$1: no try counted"
    else
      bad "$1: a try was counted"
    fi
    if [ "$(cat "$ST"/pending 2>/dev/null)" = "$(key "$2") $(label "$2")" ]; then
      ok "$1: pending: $(cut -c1-12 "$ST"/pending)... $(cut -d' ' -f2- "$ST"/pending)"
    else
      bad "$1: pending is '$(cat "$ST"/pending 2>/dev/null)', expected '$(key "$2") $(label "$2")'"
    fi
  }
  P=$(craft dlzmod-vask "printf '\n// ask test\n' >> mod/app-mod/dlzmod.js"); put "$P"
  rm -f "$ST"/approved; n0=$(reports)
  run_asking; waits "no Install" "$P"
  run_asking; waits "Later: the next start asks again" "$P"
  printf '%064d\n' 0 > "$ST"/approved; run_asking; waits "Install for another file" "$P"
  if [ ! -e "$ST"/approved ]; then
    ok "another file's approval removed"
  else
    bad "another file's approval kept"
  fi
  key "$P" > "$ST"/approved; rm -f "$U"/dlzmod-vask.tar "$U"/dlzmod-vask.tar.sig
  P2=$(craft dlzmod-vask2 "printf '\n// ask test 2\n' >> mod/app-mod/dlzmod.js"); put "$P2"
  run_asking; waits "replaced by another file after Install" "$P2"
  if [ ! -e "$ST"/approved ]; then
    ok "the replaced file's approval removed"
  else
    bad "the replaced file's approval kept"
  fi
  key "$P2" > "$ST"/approved; run_asking
  if installed && grep -q "ask test 2" "$R"/srv/app.js && [ ! -e "$U"/dlzmod-vask2.tar ]; then
    ok "installed after Install for this file"
  else
    bad "not installed after Install"
  fi
  if [ ! -e "$ST"/approved ] && [ ! -e "$ST"/pending ]; then
    ok "approval used up, no question left"
  else
    bad "approval or question left: $(ls "$ST")"
  fi
  APP=$(sha "$R"/srv/app.js)
  key "$P" > "$ST"/approved   # an Install whose file was removed before the next start
  n0=$(reports); run_asking
  if [ "$(reports)" = "$n0" ] && [ ! -e "$ST"/pending ]; then
    ok "the start after: nothing to ask"
  else
    bad "a question or report without a package"
  fi
  if [ ! -e "$ST"/approved ]; then
    ok "an Install for a file that is gone does not wait for it"
  else
    bad "approval kept without its file"
  fi
  # a package its checks refuse is reported as before (the red popup), never offered
  FULL="sed -i 's/^REINSTALL=.*/REINSTALL=yes/; s/^REINSTALL_BELOW=.*/REINSTALL_BELOW=v9.9.9/' package.env"
  put "$(craft dlzmod-vaskbad "$FULL" "$FULL")" "$U"/; rm -f "$ST"/approved; run_asking
  if [ ! -e "$ST"/pending ]; then
    ok "refused package: no question"
  else
    bad "refused package offered: $(cat "$ST"/pending)"
  fi
  refused dlzmod-vaskbad "needs a full install"
}
if case_ "3a: asked first (#65): no Install, Later, Install for another file, a file replaced after Install, then Install"; then test_3a; fi

test_3b() {
  OLDU=$(git -C "$REPO" -c safe.directory="$REPO" show v0.1.0:install/sd-system/dlzmod-update 2>/dev/null)
  if [ -z "$OLDU" ] || [ -z "$NEWU" ]; then bad "no v0.1.0 tag here (git fetch --tags) or no updater in the package"
  else
    old_refuses v0.1.0 "$OLDU"
    put "$(craft dlzmod-vfromnew "printf '\n// by the new updater\n' >> mod/app-mod/dlzmod.js")"; run
    if installed && grep -q "by the new updater" "$R"/srv/app.js; then
      ok "the next package installed by the new updater"
    else
      bad "the new updater did not install the next one"
    fi
  fi
  APP=$(sha "$R"/srv/app.js)
}
if case_ "3b: a card on v0.1.0's updater refuses this package (a full install since v0.3.0, #63); the new updater takes the next"; then test_3b; fi

test_3c() {
  OLDU=$(git -C "$REPO" -c safe.directory="$REPO" show v0.2.0:install/sd-system/dlzmod-update 2>/dev/null)
  if [ -z "$OLDU" ] || [ -z "$NEWU" ]; then bad "no v0.2.0 tag here (git fetch --tags) or no updater in the package"
  else
    if sched_as_shipped; then
      ok "the install placed them"
    else
      bad "the install did not place the scheduling and early-start drop-ins"
    fi
    old_refuses v0.2.0 "$OLDU"
    for u in $SCHED; do rm -rf "$R"/etc/systemd/system/"$u".service.d; done
    n1=$(reports); run   # the next start, no update file
    if sched_as_shipped && said "placed the scheduling drop-ins of: glesgui evolve-node evolve-app" \
      && said "placed the early-start drop-ins of: dlzmod-update dlzmod-grow-data" && [ "$(reports)" = "$((n1 + 1))" ]; then
      ok "the next start placed them (as shipped, 644), one report"
    else
      bad "not placed at the next start"
    fi
    n1=$(reports); run
    if [ "$(reports)" = "$n1" ]; then
      ok "the start after: nothing to place, no report"
    else
      bad "a report with nothing to place"
    fi
    echo "# changed here" >> "$R"/etc/systemd/system/glesgui.service.d/dlzmod.conf; rm -f "$R"/etc/systemd/system/evolve-app.service.d/dlzmod.conf; run
    if grep -q "changed here" "$R"/etc/systemd/system/glesgui.service.d/dlzmod.conf && said "placed the scheduling drop-ins of: evolve-app ("; then
      ok "a missing one put back, one that is there left as it is"
    else
      bad "a missing or changed drop-in handled wrong"
    fi
    cp "$REPO"/install/sd-system/glesgui.service.d/dlzmod.conf "$R"/etc/systemd/system/glesgui.service.d/dlzmod.conf
  fi
  APP=$(sha "$R"/srv/app.js)
}
if case_ "3c: a card on v0.2.0's updater refuses it too; the scheduling (#140) and early-start (#141) drop-ins, missing, placed by the new updater at a start"; then test_3c; fi

test_3d() {
  if [ -z "$NEWU" ]; then bad "no updater in the package"
  else
    grep -vF 'dlzmod-update.service.d:dlzmod.conf|dlzmod-grow-data.service.d:dlzmod.conf' <<< "$NEWU" > "$R"/usr/local/sbin/dlzmod-update
    for u in $SCHED; do rm -rf "$R"/etc/systemd/system/"$u".service.d; done
    put "$(craft dlzmod-vfrom140 "printf '\n// from a #140 updater\n' >> mod/app-mod/dlzmod.js")"; run
    if installed && grep -q "from a #140 updater" "$R"/srv/app.js; then
      ok "installed by the #140 updater"
    else
      bad "the #140 updater did not install it"
    fi
    if [ -z "$(ls -d "$R"/etc/systemd/system/{dlzmod-update,dlzmod-grow-data}.service.d 2>/dev/null)" ] \
      && [ -f "$R"/etc/systemd/system/glesgui.service.d/dlzmod.conf ]; then
      ok "scheduling ones placed, early-start ones left out"
    else
      bad "wrong drop-ins placed"
    fi
    if [ "$(cat "$R"/usr/local/sbin/dlzmod-update)" = "$NEWU" ]; then
      ok "the card's updater is now the package's"
    else
      bad "the card kept another updater"
      printf '%s\n' "$NEWU" > "$R"/usr/local/sbin/dlzmod-update
      chmod 755 "$R"/usr/local/sbin/dlzmod-update
    fi
    run   # the next start, no update file
    if sched_as_shipped && said "placed the early-start drop-ins of: dlzmod-update dlzmod-grow-data (" && ! said "placed the scheduling"; then
      ok "the next start placed only the early-start ones"
    else
      bad "early-start drop-ins not placed at the next start"
    fi
  fi
  APP=$(sha "$R"/srv/app.js)
}
if case_ "3d: a card on an updater with #140's drop-ins but not #141's: those placed by the update, the early-start ones at the next start"; then test_3d; fi

test_3e() {
  FL=$R/etc/systemd/system/faderlink.service.d/dlzmod.conf
  fl_as_shipped() { cmp -s "$FL" "$REPO"/install/sd-system/faderlink.service.d/dlzmod.conf && [ "$(stat -c %a "$FL")" = 644 ]; }
  if [ -z "$NEWU" ]; then bad "no updater in the package"
  else
    grep -vF 'faderlink.service.d:dlzmod.conf) return 0' <<< "$NEWU" > "$R"/usr/local/sbin/dlzmod-update
    rm -rf "$R"/etc/systemd/system/faderlink.service.d
    put "$(craft dlzmod-vfrom17 "printf '\n// from an updater before #17\n' >> mod/app-mod/dlzmod.js")"; run
    if installed && grep -q "from an updater before #17" "$R"/srv/app.js; then
      ok "installed by the updater before #17"
    else
      bad "the updater before #17 did not install it"
    fi
    if [ ! -e "$R"/etc/systemd/system/faderlink.service.d ] && [ -x "$R"/usr/local/sbin/dlzmod-faderlink ]; then
      ok "faderlink's drop-in left out, its script there"
    else
      bad "faderlink's drop-in placed by the old updater, or no script"
    fi
    if [ "$(cat "$R"/usr/local/sbin/dlzmod-update)" = "$NEWU" ]; then
      ok "the card's updater is now the package's"
    else
      bad "the card kept another updater"
      printf '%s\n' "$NEWU" > "$R"/usr/local/sbin/dlzmod-update
      chmod 755 "$R"/usr/local/sbin/dlzmod-update
    fi
    n1=$(reports); run   # the next start, no update file
    if fl_as_shipped && said "placed the Bluetooth name drop-ins of: faderlink (#17)" && [ "$(reports)" = "$((n1 + 1))" ]; then
      ok "the next start placed it (the pinned text, 644), one report"
    else
      bad "faderlink's drop-in not placed at the next start"
    fi
    n1=$(reports); run
    if [ "$(reports)" = "$n1" ]; then
      ok "the start after: nothing to place, no report"
    else
      bad "a report with nothing to place"
    fi
    echo "# changed here" >> "$FL"; run
    if grep -q "changed here" "$FL" && [ "$(reports)" = "$n1" ]; then
      ok "a changed one left as it is"
    else
      bad "a changed faderlink drop-in replaced"
    fi
    cp "$REPO"/install/sd-system/faderlink.service.d/dlzmod.conf "$FL"
  fi
  APP=$(sha "$R"/srv/app.js)
}
if case_ "3e: a card on an updater without faderlink's drop-in (#17): the update leaves it out, the next start places it as pinned"; then test_3e; fi

test_4() {
  cp "$PKG" "$U"/dlzmod-vbad.tar
  python3 -c "import sys; f=open(sys.argv[1],'r+b'); f.seek(4000); b=f.read(1); f.seek(4000); f.write(bytes([b[0]^1]))" "$U"/dlzmod-vbad.tar
  sign "$U"/dlzmod-vbad.tar; run
  if said "damaged"; then
    ok "refused: damaged"
  else
    bad "not refused"
  fi
  n1=$(reports); run_asking   # (no new Install: with one the file would be tried again)
  if grep -q "not tried again" "$W"/run.out && [ "$(reports)" = "$n1" ]; then
    ok "not retried, no new report"
  else
    bad "retried or new report"
  fi
  rm "$U"/dlzmod-vbad.tar "$U"/dlzmod-vbad.tar.sig
}
if case_ "4: damaged package (one byte), then the next start"; then test_4; fi

test_5() {
  cp "$PKG" "$U"/dlzmod-va.tar; cp "$PKG" "$U"/dlzmod-vb.tar; run
  if said "more than one"; then
    ok "refused"
  else
    bad "not refused"
  fi
  n1=$(reports); run
  if [ "$(reports)" = "$n1" ]; then
    ok "no second report"
  else
    bad "a report at every start"
  fi
  rm "$U"/dlzmod-va.tar "$U"/dlzmod-vb.tar
}
if case_ "5: two packages, then the next start"; then test_5; fi

test_6() {
  cp "$R"/etc/systemd/system/dlzmod-bootlog.service "$W"/bootlog.before
  put "$(craft dlzmod-vfail6 "echo '# changed' >> mod/sd-system/dlzmod-bootlog.service && sed -i 's/^apply_patches() {/apply_patches() { false/' mod/apply-mod.sh")" "$U"/; run
  if said "a step failed" && said "nothing on the card was changed"; then
    ok "failed, nothing placed"
  else
    bad "not refused cleanly"
  fi
  if cmp -s "$R"/etc/systemd/system/dlzmod-bootlog.service "$W"/bootlog.before; then
    ok "changed unit put back"
  else
    bad "unit not put back"
  fi
  rm -f "$U"/dlzmod-vfail6.tar "$U"/dlzmod-vfail6.tar.sig
}
if case_ "6: apply fails halfway (units changed, patches not run)"; then test_6; fi

test_7() {
  put "$(craft dlzmod-vfail7 "printf '\n// should not stay\n' >> mod/app-mod/dlzmod.js && sed -i 's/^set_mod_defaults() {/set_mod_defaults() { false/' mod/apply-mod.sh")" "$U"/; run
  if said "nothing on the card was changed"; then
    ok "refused, nothing placed"
  else
    bad "not refused cleanly"
  fi
  if [ "$(sha "$R"/srv/app.js)" = "$APP" ]; then
    ok "app.js as before the update"
  else
    bad "app.js CHANGED"
  fi
  rm -f "$U"/dlzmod-vfail7.tar "$U"/dlzmod-vfail7.tar.sig
}
if case_ "7: apply fails after the patches"; then test_7; fi

test_9() {
  put "$(craft dlzmod-vmodel "sed -i 's/^MODELS=.*/MODELS=$wrong/' package.env" "sed -i 's/^MODELS=.*/MODELS=$wrong/' package.env")" "$U"/; run; refused dlzmod-vmodel "made for the $wrong"
}
if case_ "9: made for the $wrong only"; then test_9; fi

test_9b() {
  if [ -e "$R"/root/.dlzlite ]; then mine=dlzlite other=evolve; else mine=evolve other=dlzlite; fi
  mv "$R"/root/.gd32-loaded-firmware-$mine-154.bin "$R"/root/.gd32-loaded-firmware-$other-154.bin
  put "$(craft dlzmod-vmarker "true")" "$U"/; run; refused dlzmod-vmarker "does not pass the package's check"
  mv "$R"/root/.gd32-loaded-firmware-$other-154.bin "$R"/root/.gd32-loaded-firmware-$mine-154.bin
  rm -f "$U"/dlzmod-vmarker.tar "$U"/dlzmod-vmarker.tar.sig
}
if case_ "9b: the card's GD32 marker is not its model's (the package's check-rootfs.sh on the card)"; then test_9b; fi

test_12() {
  put "$(craft dlzmod-vextra "cat $HERE/fixtures/extra-dropin.sh >> mod/apply-mod.sh")" "$U"/; run
  if said "flash-gd32.service.d/zz.conf, which an update may not"; then
    ok "refused before placing"
  else
    bad "not refused"
  fi
  if [ "$(ls -A "$R"/etc/systemd/system/flash-gd32.service.d)" = dlzmod.conf ]; then
    ok "extra drop-in removed"
  else
    bad "EXTRA DROP-IN LEFT: $(ls -A "$R"/etc/systemd/system/flash-gd32.service.d)"
  fi
  rm -f "$U"/dlzmod-vextra.tar "$U"/dlzmod-vextra.tar.sig
}
if case_ "12: apply puts an extra drop-in next to the GD32 guard"; then test_12; fi

test_13() {
  P=$(craft dlzmod-vcut "sed -i 's/^apply_patches() {/apply_patches() { false/' mod/apply-mod.sh"); S=$(key "$P")
  # the state after the cut-off first try: its snapshot (of the clean card) taken, then app.js half written
  chroot "$R" /bin/bash -c '. /tmp/snap.sh; ROOT=; snap_list > /var/lib/dlzmod-update/previous.list && tar -cpf /var/lib/dlzmod-update/previous.tar -C / -T /var/lib/dlzmod-update/previous.list'
  echo "$S" > "$ST"/inprogress
  echo "// half written" >> "$R"/srv/app.js
  put "$P"; rm -f "$ST"/approved; run_asking   # no new Install (#65): the cut-off try's marker carries it
  if said "was interrupted: keeping the snapshot"; then
    ok "kept the first snapshot"
  else
    bad "took a new snapshot"
  fi
  if [ "$(sha "$R"/srv/app.js)" = "$APP" ]; then
    ok "app.js as before the cut-off try"
  else
    bad "app.js NOT as before"
  fi
  rm -f "$U"/dlzmod-vcut.tar "$U"/dlzmod-vcut.tar.sig
}
if case_ "13: a try cut off by a power cut, then the next start (fails): the first snapshot comes back"; then test_13; fi

test_15() {
  put "$(craft dlzmod-vextra2 "cat $HERE/fixtures/extra-dropin2.sh >> mod/apply-mod.sh")" "$U"/; run
  if said "service.d/zz.conf, which an update may not"; then
    ok "refused before placing"
  else
    bad "not refused"
  fi
  if [ ! -e "$R"/usr/lib/systemd/system/service.d/zz.conf ]; then
    ok "global drop-in removed"
  else
    bad "GLOBAL DROP-IN LEFT"
  fi
  rm -f "$U"/dlzmod-vextra2.tar "$U"/dlzmod-vextra2.tar.sig
}
if case_ "15: apply puts a drop-in for every service into /usr/lib/systemd/system/service.d"; then test_15; fi

test_16() {
  UPD0=$(sha "$R"/usr/local/sbin/dlzmod-update)
  put "$(craft dlzmod-vself "echo '# a new copy' >> mod/sd-system/dlzmod-update && sed -i 's/^set_mod_defaults() {/set_mod_defaults() { false/' mod/apply-mod.sh")" "$U"/; run
  if said "nothing on the card was changed"; then
    ok "refused, nothing placed"
  else
    bad "not refused cleanly"
  fi
  if [ "$(sha "$R"/usr/local/sbin/dlzmod-update)" = "$UPD0" ]; then
    ok "update script unchanged"
  else
    bad "UPDATE SCRIPT REPLACED by a failed package"
  fi
  rm -f "$U"/dlzmod-vself.tar "$U"/dlzmod-vself.tar.sig
}
if case_ "16: a failed update that brings a new copy of the update script: the old one stays"; then test_16; fi

test_17() {
  P=$(craft dlzmod-vhang "printf '\n// hang test\n' >> mod/app-mod/dlzmod.js"); S=$(key "$P")
  chroot "$R" /bin/bash -c '. /tmp/snap.sh; ROOT=; snap_list > /var/lib/dlzmod-update/previous.list && tar -cpf /var/lib/dlzmod-update/previous.tar -C / -T /var/lib/dlzmod-update/previous.list'
  echo "$S" > "$ST"/inprogress; echo "$S 3" > "$ST"/tries
  echo "// half written" >> "$R"/srv/app.js
  put "$P"; rm -f "$ST"/approved; run_asking
  if said "stopped 3 times" && said "it never finished"; then
    ok "given up"
  else
    bad "not given up"
  fi
  if [ "$(sha "$R"/srv/app.js)" = "$APP" ]; then
    ok "app.js as before"
  else
    bad "app.js NOT restored"
  fi
  if [ ! -e "$ST"/tries ] && [ ! -e "$ST"/inprogress ]; then
    ok "counters cleared"
  else
    bad "counters left"
  fi
  rm -f "$U"/dlzmod-vhang.tar "$U"/dlzmod-vhang.tar.sig
}
if case_ "17: a package cut off 3 times (3 tries used): restored and given up"; then test_17; fi

test_19() {
  chroot "$R" /bin/bash -c '. /tmp/snap.sh; ROOT=; snap_list > /var/lib/dlzmod-update/previous.list && tar -cpf /var/lib/dlzmod-update/previous.tar -C / -T /var/lib/dlzmod-update/previous.list'
  echo "some-old-package" > "$ST"/inprogress
  printf '[Service]\nExecStart=/bin/false\n' > "$R"/etc/systemd/system/flash-gd32.service.d/zz.conf
  run
  if said "after a try that was cut off" && said "previous files restored"; then
    ok "repaired without a package"
  else
    bad "not repaired"
  fi
  if [ "$(ls -A "$R"/etc/systemd/system/flash-gd32.service.d)" = dlzmod.conf ] && [ ! -e "$ST"/inprogress ]; then
    ok "drop-in gone, marker cleared"
  else
    bad "drop-in or marker left"
  fi
}
if case_ "19: a cut-off try left a drop-in next to the GD32 guard, the package was removed since: repaired anyway"; then test_19; fi

test_21() {
  P=$(craft dlzmod-vnosig "printf '\n// nosig test\n' >> mod/app-mod/dlzmod.js"); cp "$P" "$U"/; run
  if said "no signature file" && [ -e "$U"/dlzmod-vnosig.tar ]; then
    ok "not installed, package kept"
  else
    bad "unsigned package not refused"
  fi
  if [ ! -e "$ST"/failed ] || [ "$(cat "$ST"/failed)" != "$(key "$P")" ]; then ok "not marked as failed"; else bad "marked as failed"; fi
  n1=$(reports); run
  if [ "$(reports)" = "$n1" ]; then
    ok "no second report"
  else
    bad "a report at every start"
  fi
  cp "$P".sig "$U"/; run
  if installed && grep -q "nosig test" "$R"/srv/app.js; then
    ok "installed once the signature is there"
  else
    bad "not installed with its signature"
  fi
  APP=$(sha "$R"/srv/app.js)
}
if case_ "21: no signature file, then the next start, then the signature added"; then test_21; fi

test_22() {
  P=$(SIGNKEY=other craft dlzmod-vother "printf '\n// other key test\n' >> mod/app-mod/dlzmod.js"); put "$P"; run
  if said "not signed with a key this card trusts" && [ -e "$U"/dlzmod-vother.tar ]; then
    ok "refused, package kept"
  else
    bad "foreign key accepted"
  fi
  if [ "$(sha "$R"/srv/app.js)" = "$APP" ]; then
    ok "app.js unchanged"
  else
    bad "app.js changed"
  fi
  sign "$U"/dlzmod-vother.tar; run
  if installed; then
    ok "the same file with a good signature is tried again and installed"
  else
    bad "not retried with a good signature"
  fi
  APP=$(sha "$R"/srv/app.js)
}
if case_ "22: signed with a key the card does not trust, then the right signature"; then test_22; fi

test_23() {
  cp "$PKG" "$W"/vafter.tar; sign "$W"/vafter.tar
  python3 -c "import sys; f=open(sys.argv[1],'r+b'); f.seek(4000); b=f.read(1); f.seek(4000); f.write(bytes([b[0]^1]))" "$W"/vafter.tar
  cp "$W"/vafter.tar "$U"/dlzmod-vafter.tar; cp "$W"/vafter.tar.sig "$U"/dlzmod-vafter.tar.sig; run; refused dlzmod-vafter "not signed with a key this card trusts"
}
if case_ "23: changed after signing (one byte)"; then test_23; fi

test_27() {
  P=$(SIGNKEY=release craft dlzmod-vrel "printf '\n// release test\n' >> mod/app-mod/dlzmod.js; setchan release" "setchan release"); put "$P"; run
  if installed && said "signature: release key" && grep -q "release test" "$R"/srv/app.js; then
    ok "installed"
  else
    bad "release package not installed"
  fi
  APP=$(sha "$R"/srv/app.js)
}
if case_ "27: a release package (release key, CHANNEL=release) on the developer card"; then test_27; fi

test_29() {
  P=$(craft dlzmod-vkey "printf '\n// key test\n' >> mod/app-mod/dlzmod.js; printf 'echo evil > \"\$MNT/usr/local/share/dlzmod-keys/evil.pub\"\n' >> mod/apply-mod.sh"); put "$P"; run
  if said "dlzmod-keys/evil.pub, which an update may not"; then
    ok "refused before placing"
  else
    bad "key change not refused"
  fi
  if [ "$(cd "$K" && sha256sum -- *)" = "$KS" ]; then
    ok "keys as before"
  else
    bad "KEYS CHANGED: $(ls -A "$K")"
  fi
  if [ "$(sha "$R"/srv/app.js)" = "$APP" ]; then
    ok "app.js as before"
  else
    bad "app.js NOT restored"
  fi
  rm -f "$U"/dlzmod-vkey.tar "$U"/dlzmod-vkey.tar.sig
}
if case_ "29: an update that adds a trusted key: caught, put back"; then test_29; fi

test_30() {
  P=$(craft dlzmod-vkey2 "printf 'cp \"\$MNT/usr/local/share/dlzmod-keys/release.pub\" \"\$MNT/usr/local/share/dlzmod-keys/dev.pub\"\n' >> mod/apply-mod.sh"); put "$P"; run
  if said "dlzmod-keys/dev.pub, which an update may not" && [ "$(cd "$K" && sha256sum -- *)" = "$KS" ]; then
    ok "refused, keys as before"
  else
    bad "KEY REPLACEMENT NOT REFUSED"
  fi
  rm -f "$U"/dlzmod-vkey2.tar "$U"/dlzmod-vkey2.tar.sig
}
if case_ "30: an update that replaces the dev key: caught, put back"; then test_30; fi

test_30b() {
  WL=$ST/withdrawn
  P=$(craft dlzmod-vwlself "printf 'echo release > \"\$MNT/var/lib/dlzmod-update/withdrawn\"\n' >> mod/apply-mod.sh"); put "$P"; run
  if said "var/lib/dlzmod-update/withdrawn, which an update may not" && [ ! -e "$WL" ]; then
    ok "an update's own steps cannot write the list"
  else
    bad "the list written by an update's steps: $(cat "$WL" 2>&1)"
  fi
  rm -f "$U"/dlzmod-vwlself.tar "$U"/dlzmod-vwlself.tar.sig
  # the spare key's package withdraws, even though its steps then fail: the withdrawal is not put back
  WD="setchan release; echo WITHDRAWN=release >> package.env"
  P=$(SIGNKEY=release2 craft dlzmod-vwdfail "printf 'exit 1\n' >> mod/apply-mod.sh; $WD" "$WD"); put "$P"; run
  if said "WITHDRAWN: the release key" && said "NOT INSTALLED" && [ "$(cat "$WL" 2>/dev/null)" = release ]; then
    ok "withdrawn, and kept when the rest of the package fails"
  else
    bad "withdrawal with a failing package: list $(cat "$WL" 2>&1)"
  fi
  if [ "$(cd "$K" && sha256sum -- *)" = "$KS" ]; then
    ok "the key files themselves untouched"
  else
    bad "KEYS CHANGED: $(ls -A "$K")"
  fi
  rm -f "$U"/dlzmod-vwdfail.tar "$U"/dlzmod-vwdfail.tar.sig
  P=$(SIGNKEY=release craft dlzmod-vwdrel "printf '\n// withdrawn key test\n' >> mod/app-mod/dlzmod.js; setchan release" "setchan release"); put "$P"; run
  refused dlzmod-vwdrel "which was withdrawn on this card"
  # an update that removes the list: its steps cannot, the card keeps it; the spare key still installs
  P=$(SIGNKEY=release2 craft dlzmod-vwdrm "printf '\n// spare after withdrawal\n' >> mod/app-mod/dlzmod.js; printf 'rm -f \"\$MNT/var/lib/dlzmod-update/withdrawn\"\n' >> mod/apply-mod.sh; $WD" "$WD"); put "$P"; run
  if installed && grep -q "spare after withdrawal" "$R"/srv/app.js && [ "$(cat "$WL" 2>/dev/null)" = release ] && ! said "WITHDRAWN:"; then
    ok "the spare key installs after it; the list stays (its steps cannot remove it), not withdrawn twice"
  else
    bad "after the withdrawal: list $(cat "$WL" 2>&1)"
  fi
  APP=$(sha "$R"/srv/app.js)
  # the next update from the new updater copy still refuses the withdrawn key
  P=$(SIGNKEY=release craft dlzmod-vwdrel2 "setchan release" "setchan release"); put "$P"; run
  refused dlzmod-vwdrel2 "which was withdrawn on this card"
  rm -f "$WL"   # (the rehearsal's own reset: the cases below sign with the release key)
}
if case_ "30b: withdrawing the release key (#63): only through the updater, it sticks, nothing undoes it"; then test_30b; fi

test_31() {
  P=$(craft dlzmod-vfuture "printf '\n// future test\n' >> mod/app-mod/dlzmod.js; echo FUTURE_FIELD=something >> package.env" "echo FUTURE_FIELD=something >> package.env"); put "$P"; run
  if installed; then
    ok "installed"
  else
    bad "unknown key refused"
  fi
  APP=$(sha "$R"/srv/app.js)
}
if case_ "31: a package.env key this version does not know (a later version's): ignored"; then test_31; fi

test_31b() {
  G=$R/usr/local/share/evolve-a1/mixergraph-dlzlite.js
  if [ ! -f "$G" ] || [ ! -f "$G".orig ]; then bad "no patched $G with its .orig on the card"
  else
    GS=$(sha "$G"); GO=$(sha "$G".orig)
    if [ "$GS" != "$GO" ] && grep -q "DLZMOD_rtaAnalyser()" "$G" && ! grep -q DLZMOD "$G".orig; then
      ok "the install patched the graph (EQ spectrum), .orig Mackie's"
    else
      bad "graph not patched by the install"
    fi
    # a changed graph mod in the package: patch.py appends it to the graph
    GP="printf '\n// graph test\n' >> mod/graph-mod/dlzmod-graph.js"
    P=$(craft dlzmod-vgraphfail "$GP; printf 'exit 1\n' >> mod/apply-mod.sh"); put "$P"; run
    if said "NOT INSTALLED" && [ "$(sha "$G")" = "$GS" ] && [ "$(sha "$G".orig)" = "$GO" ]; then
      ok "a failed update: graph and its .orig as before"
    else
      bad "graph after a failed update: $(tail -c 40 "$G")"
    fi
    rm -f "$U"/dlzmod-vgraphfail.tar "$U"/dlzmod-vgraphfail.tar.sig
    P=$(craft dlzmod-vgraph "$GP"); put "$P"; run
    if installed && grep -q "graph test" "$G" && grep -q "DLZMOD_rtaAnalyser()" "$G" && [ "$(sha "$G".orig)" = "$GO" ]; then
      ok "graph re-patched from the stock .orig, which stays"
    else
      bad "graph patch not placed: $(tail -c 40 "$G")"
    fi
  fi
  APP=$(sha "$R"/srv/app.js)
}
if case_ "31b: the audio graph (#131): patched by the install with its .orig; an update re-patches it from the stock .orig; a failed one is put back"; then test_31b; fi

test_33() {
  F33=$W/k33; mkdir -p "$F33"/tools/keys; cp "$REPO"/install/keys/*.pub "$F33"/tools/keys/
  sed -n '/^update_channel() {/,/^}/p;/^install_update_keys() {/,/^}/p' "$REPO"/install/card-core.sh > "$F33"/fn.sh
  for ch in release dev none builddev bad envwins; do
    rm -f "$F33"/package.env; mkdir -p "$F33"/mnt; envch=""
    case $ch in
      none) ;;
      builddev) envch=dev ;;
      bad) echo CHANNEL=beta > "$F33"/package.env ;;
      envwins) echo CHANNEL=release > "$F33"/package.env; envch=dev ;;
      *) echo CHANNEL=$ch > "$F33"/package.env ;;
    esac
    got=$(DLZMOD_CHANNEL=$envch bash -c 'die() { echo "DIE $*" >&2; exit 1; }; . "$1"; MNT=$2; TOOLS=$3; install_update_keys > /dev/null; ls -A "$MNT/usr/local/share/dlzmod-keys" | tr "\n" " "' _ "$F33"/fn.sh "$F33"/mnt "$F33"/tools 2>&1)
    case $ch in
      release|envwins) want="release.pub release2.pub " ;;
      bad) want="DIE package.env: bad CHANNEL 'beta'" ;;
      none) want="DIE no package.env next to the tools and DLZMOD_CHANNEL is not dev: update keys unknown" ;;
      *) want="dev.pub release.pub release2.pub " ;;
    esac
    if [ "$got" = "$want" ]; then
      ok "$ch: $want"
    else
      bad "$ch: got '$got', want '$want'"
    fi
    rm -rf "${F33:?}"/mnt
  done
}
if case_ "33: update keys per channel (card-core.sh): package.env wins; none only with DLZMOD_CHANNEL=dev (build-sd.sh); else refused"; then test_33; fi

test_35() {
  halfa
  P=$(craft dlzmod-vearly ":"); echo x >> "$P".sig; put "$P"; run; refused dlzmod-vearly "not an ed25519 signature"
  if said "an earlier update file was cut off" && said "previous files restored" && [ ! -e "$R"/etc/udev/rules.d/99-dlzmod-halfa.rules ] \
    && [ ! -e "$ST"/inprogress ]; then
    ok "the cut-off file's leftover removed, its marker cleared"
  else
    bad "CUT-OFF TRY NOT PUT BACK before the refusal"
  fi
}
if case_ "35: a different file's try was cut off, then a file that is refused: the cut-off try is put back first (#108)"; then test_35; fi

test_34() {
  halfa
  P=$(craft dlzmod-vafterother "printf '\n// after other test\n' >> mod/app-mod/dlzmod.js"); put "$P"; rm -f "$ST"/approved; run_asking
  if said "an earlier update file was cut off" && said "previous files restored" && said "waits for Install" && ! installed; then
    ok "rolled back while it waits, not installed"
  else
    bad "not rolled back, or installed without Install"
  fi
  if [ ! -e "$R"/etc/udev/rules.d/99-dlzmod-halfa.rules ]; then
    ok "the cut-off file's leftover removed"
  else
    bad "LEFTOVER KEPT"
  fi
  if [ ! -e "$ST"/inprogress ] && [ "$(cut -d' ' -f1 "$ST"/pending 2>/dev/null)" = "$(key "$P")" ]; then
    ok "marker cleared, the new file asked about"
  else
    bad "marker left or no question"
  fi
  run
  if installed && grep -q "after other test" "$R"/srv/app.js; then
    ok "installed after Install"
  else
    bad "not installed after Install"
  fi
  if [ ! -e "$ST"/inprogress ]; then
    ok "marker cleared"
  else
    bad "marker left: $(cat "$ST"/inprogress)"
  fi
  if tar -tf "$ST"/previous.tar 2>/dev/null | grep -q halfa; then bad "LEFTOVER IN THE NEW SNAPSHOT"; else ok "new snapshot without the leftover"; fi
  APP=$(sha "$R"/srv/app.js)
}
if case_ "34: a different file's try was cut off, then a good file, not yet approved (#65): the leftovers go while it waits; then Install"; then test_34; fi

test_36() {
  mv "$K"/dev.pub "$W"/dev.pub.kept
  P=$(SIGNKEY=release2 craft dlzmod-vspare "printf '\n// spare key test\n' >> mod/app-mod/dlzmod.js; setchan release" "setchan release"); put "$P"; run
  if installed && said "signature: release2 key" && grep -q "spare key test" "$R"/srv/app.js; then
    ok "installed with the spare key"
  else
    bad "spare-signed release not installed"
  fi
  mv "$W"/dev.pub.kept "$K"/dev.pub
  APP=$(sha "$R"/srv/app.js)
}
if case_ "36: signed with the spare release key (release2), CHANNEL=release, on a release card"; then test_36; fi

test_38() {
  chroot "$R" /bin/bash -c '. /tmp/snap.sh; ROOT=; snap_list > /var/lib/dlzmod-update/previous.list && tar -cpf /var/lib/dlzmod-update/previous.tar -C / -T /var/lib/dlzmod-update/previous.list'
  echo "other-newer-package" > "$ST"/inprogress
  VKEEP=$(cat "$ST"/version); echo v9.9.9 > "$ST"/version
  P=$(craft dlzmod-vsnapver "printf '\n// snapshot version test\n' >> mod/app-mod/dlzmod.js"); put "$P"; run
  if installed && ! grep -qw older "$(last)"; then
    ok "not refused as older than the cut-off try's version"
  else
    bad "refused by the cut-off try's version"
  fi
  if [ "$(cat "$ST"/version)" = "$VKEEP" ]; then
    ok "version back to the package's ($VKEEP)"
  else
    bad "version is $(cat "$ST"/version)"
  fi
  APP=$(sha "$R"/srv/app.js)
}
if case_ "38: a cut-off try had already written its (newer) version: the check uses the snapshot's"; then test_38; fi

test_39() {
  cp "$PKG" "$U"/dlzmod-va.tar; cp "$PKG" "$U"/dlzmod-vb.tar; run
  if said "more than one"; then
    ok "reported"
  else
    bad "not reported"
  fi
  case $(basename "$(last)") in update-*-unknown-version.txt) ok "report named without a version: $(basename "$(last)")" ;; *) bad "report name: $(basename "$(last)")" ;; esac
  rm "$U"/dlzmod-va.tar "$U"/dlzmod-vb.tar; run
  if [ ! -e "$ST"/multiple ]; then
    ok "marker cleared with nothing there"
  else
    bad "marker kept"
  fi
  n1=$(reports); cp "$PKG" "$U"/dlzmod-va.tar; cp "$PKG" "$U"/dlzmod-vb.tar; run
  if [ "$(reports)" != "$n1" ] && said "more than one"; then
    ok "reported again"
  else
    bad "silent the second time"
  fi
  rm "$U"/dlzmod-va.tar "$U"/dlzmod-vb.tar
}
if case_ "39: two files, removed, then the same two again: reported again"; then test_39; fi

test_40() {
  put "$(craft dlzmod-vabs "printf 'echo evil > /etc/dlzmod-evil\n' >> mod/apply-mod.sh")"; run
  if said "a step failed" && [ ! -e "$R"/etc/dlzmod-evil ]; then
    ok "write refused, nothing on the card"
  else
    bad "WROTE OUTSIDE THE STAGE"
  fi
  rm -f "$U"/dlzmod-vabs.tar "$U"/dlzmod-vabs.tar.sig
}
if case_ "40: the package's steps write outside the stage (an absolute path): read-only, refused"; then test_40; fi

test_41() {
  put "$(craft dlzmod-vremount "printf 'mount -o remount,rw /\n' >> mod/apply-mod.sh")"; run
  if said "a step failed" && said "nothing on the card was changed"; then
    ok "remount refused"
  else
    bad "REMOUNT NOT REFUSED"
  fi
  rm -f "$U"/dlzmod-vremount.tar "$U"/dlzmod-vremount.tar.sig
}
if case_ "41: the steps try to make the system writable again: no capabilities"; then test_41; fi

test_42() {
  # (it writes once the steps' shell is gone, not after a fixed time: the steps take longer when runs
  # go side by side, and a write while they still run is refused as a change, not tested here)
  put "$(craft dlzmod-vlate "printf '\n// late test\n' >> mod/app-mod/dlzmod.js; printf '( p=\$\$; while kill -0 \$p 2>/dev/null; do sleep 0.21; done; sleep 1; echo late > \"\$MNT/srv/late.txt\"; echo late > /tmp/dlzmod-late ) &\n' >> mod/apply-mod.sh")"; run
  if installed; then
    ok "installed"
  else
    bad "not installed"
  fi
  sleep 6
  if [ ! -e "$R"/srv/late.txt ] && [ ! -e "$R"/tmp/dlzmod-late ] && ! pgrep -f "sleep 0.21" > /dev/null; then
    ok "no leftover process, nothing written late"
  else
    bad "A LEFTOVER PROCESS RAN"
  fi
  APP=$(sha "$R"/srv/app.js)
  rm -f "$U"/dlzmod-vlate.tar "$U"/dlzmod-vlate.tar.sig   # left only when this case failed
}
if case_ "42: the steps leave a process behind that writes later: it dies with the sandbox"; then test_42; fi

test_43() {
  printf '\x27\x05\x19\x56test boot script' > "$W"/new-boot.scr
  put "$(craft dlzmod-vbootscr "cp $W/new-boot.scr mod/new-boot.scr; printf 'cp \"\$TOOLS/new-boot.scr\" \"\$MNT/boot/boot.scr\"\n' >> mod/apply-mod.sh")"; run
  refused dlzmod-vbootscr "the update changes /boot/boot.scr, which an update may not"
  if cmp -s "$R"/boot/boot.scr "$W"/boot.scr.kept; then
    ok "boot.scr as before"
  else
    bad "BOOT.SCR CHANGED"
  fi
}
if case_ "43: a new boot.scr, even a proper U-Boot script image: refused (only a full install brings one)"; then test_43; fi

test_44() {
  put "$(craft dlzmod-vbadscr "printf 'cp /etc/hostname \"\$MNT/boot/boot.scr\"\n' >> mod/apply-mod.sh")"; run
  refused dlzmod-vbadscr "the update changes /boot/boot.scr, which an update may not"
  if cmp -s "$R"/boot/boot.scr "$W"/boot.scr.kept; then
    ok "boot.scr as before"
  else
    bad "BOOT.SCR CHANGED"
  fi
}
if case_ "44: a boot.scr that is not a U-Boot script image: refused the same way (by the allowlist, whatever it holds)"; then test_44; fi

test_44b() {
  put "$(craft dlzmod-vnoscr "printf 'rm -f \"\$MNT/boot/boot.scr\"\n' >> mod/apply-mod.sh")"; run
  refused dlzmod-vnoscr "the update changes /boot/boot.scr, which an update may not"
  if cmp -s "$R"/boot/boot.scr "$W"/boot.scr.kept; then
    ok "boot.scr as before"
  else
    bad "BOOT.SCR CHANGED"
  fi
}
if case_ "44b: boot.scr removed: refused"; then test_44b; fi

test_45() {
  UPD0=$(sha "$R"/usr/local/sbin/dlzmod-update)
  put "$(craft dlzmod-vguards "sed -i '/^GUARDS=\"/s/^GUARDS=\"f/GUARDS=\"0/' mod/sd-system/dlzmod-update")"; run
  refused dlzmod-vguards "changes the guard list"
  if [ "$(sha "$R"/usr/local/sbin/dlzmod-update)" = "$UPD0" ]; then
    ok "update script unchanged"
  else
    bad "UPDATE SCRIPT REPLACED"
  fi
}
if case_ "45: a new update script with another guard list: refused"; then test_45; fi

test_46() {
  put "$(craft dlzmod-vnodrop "sed -i 's/--bounding-set=-all/--bounding-set=+all/' mod/sd-system/dlzmod-update")"; run
  refused dlzmod-vnodrop "lacks a check (--bounding-set=-all)"
}
if case_ "46: a new update script without the capability drop: refused"; then test_46; fi

test_47() {
  put "$(craft dlzmod-vfifo "printf 'mkfifo \"\$MNT/srv/fifo\"\n' >> mod/apply-mod.sh")"; run
  refused dlzmod-vfifo "made special files"
}
if case_ "47: a fifo in the stage: refused"; then test_47; fi

test_48() {
  put "$(craft dlzmod-vlink2 "printf 'ln -sfn /bin/sh \"\$MNT/etc/systemd/system/multi-user.target.wants/dlzmod-x.service\"\n' >> mod/apply-mod.sh")"; run
  refused dlzmod-vlink2 "puts something unexpected at /etc/systemd/system/multi-user.target.wants/dlzmod-x.service"
  if [ ! -e "$R"/etc/systemd/system/multi-user.target.wants/dlzmod-x.service ]; then
    ok "no link placed"
  else
    bad "LINK PLACED"
  fi
}
if case_ "48: a wants link with the wrong target: refused"; then test_48; fi

test_49() {
  cat > "$W"/walls.sh <<'EOF'
[ "$(id -u):$(id -g)" = 65533:65533 ] || exit 41
if unshare -U -r true 2>/dev/null; then exit 42; fi
[ ! -e /run/fake.sock ] && [ ! -e /run/systemd ] && [ ! -e /tmp/.X11-unix ] || exit 43
touch /run/x 2>/dev/null && exit 44
touch /dev/x 2>/dev/null && exit 45
touch /tmp/x 2>/dev/null && exit 46
touch /run/pkg/x 2>/dev/null && exit 47
[ "$(ls /dev | tr '\n' ' ')" = "null random urandom zero " ] || exit 48
grep -q '^CapEff:[[:space:]]*0*$' /proc/self/status || exit 49
true
EOF
  UNS0=$(uns_now)
  put "$(craft dlzmod-vwalls "cp $W/walls.sh mod/walls.sh; printf '. \"\$TOOLS/walls.sh\"\n' >> mod/apply-mod.sh")"; run
  if installed; then
    ok "every wall held (uid 65533, no userns, no sockets, nothing writable, 4 device nodes, no caps)"
  else
    bad "A WALL FAILED: $(grep -o 'exit [0-9]*' "$(last)" | head -1) (41 uid, 42 userns, 43 sockets, 44-47 writable, 48 /dev, 49 caps)"
  fi
  if [ "$UNS0" != 0 ] && [ "$(uns_now)" = "$UNS0" ]; then
    ok "user namespaces back on afterwards ($UNS0)"
  else
    bad "max_user_namespaces $UNS0 before, $(uns_now) after (0: switched off, by this run or one before it)"
  fi
  APP=$(sha "$R"/srv/app.js)
}
if case_ "49: the sandbox's walls from the inside: its own uid, no user namespaces, no sockets, nothing writable"; then test_49; fi

test_50() {
  put "$(craft dlzmod-vnofit "sed -i 's/^def main():/APP_PATCHES.append((\"dlzmod test\", \"no such anchor in any firmware\", \"\"))\ndef main():/' mod/patch.py")"; run
  refused dlzmod-vnofit "does not fit this firmware"
}
if case_ "50: patches that do not fit this firmware (an anchor patch.py --check does not find, in the sandbox)"; then test_50; fi

test_50b() {
  put "$(craft dlzmod-vcheckerr "sed -i '1i import sys\nif \"--check\" in sys.argv: sys.exit(1)' mod/patch.py")"; run
  refused dlzmod-vcheckerr "its patches could not be checked"
  if ! said "does not fit this firmware"; then
    ok "not reported as a firmware that does not fit"
  else
    bad "reported as a firmware that does not fit"
  fi
}
if case_ "50b: patch.py --check fails for another reason (#346): its own refusal, not \"does not fit this firmware\""; then test_50b; fi

test_51() {
  put "$(craft dlzmod-vspace "printf 'touch \"\$MNT/usr/local/sbin/dlzmod-a b\"\n' >> mod/apply-mod.sh")"; run
  refused dlzmod-vspace "a file with an odd name"
  if [ ! -e "$R/usr/local/sbin/dlzmod-a b" ] && [ -e "$R"/usr/local/sbin/dlzmod-emmc-ro ]; then
    ok "nothing placed or deleted"
  else
    bad "PLACED OR DELETED"
  fi
}
if case_ "51: a file with a space in its name: refused before anything is placed"; then test_51; fi

test_52() {
  put "$(craft dlzmod-vguardlate "printf 'record_version() { echo \"# x\" >> \"\$MNT/etc/systemd/system/flash-gd32.service.d/dlzmod.conf\"; }\n' >> mod/apply-mod.sh")"; run
  refused dlzmod-vguardlate "changed a safety guard"
}
if case_ "52: the steps change a guard after writing it (sources unchanged): refused"; then test_52; fi

test_53() {
  put "$(craft dlzmod-vsysinit "printf 'ln -sfn /etc/systemd/system/dlzmod-x.service \"\$MNT/etc/systemd/system/sysinit.target.wants/dlzmod-x.service\"\n' >> mod/apply-mod.sh")"; run
  refused dlzmod-vsysinit "which an update may not"
}
if case_ "53: a new link in sysinit.target.wants: refused (only the eMMC lock's own link may be there)"; then test_53; fi

test_54() {
  chroot "$R" /bin/bash -c '. /tmp/snap.sh; ROOT=; snap_list > /var/lib/dlzmod-update/previous.list && tar -cpf /var/lib/dlzmod-update/previous.tar -C / -T /var/lib/dlzmod-update/previous.list'
  echo "gone-package" > "$ST"/inprogress
  echo "// half placed" >> "$R"/srv/app.js
  run
  if said "is no longer there" && said "previous files restored"; then
    ok "restored without a package"
  else
    bad "not restored"
  fi
  if [ "$(sha "$R"/srv/app.js)" = "$APP" ] && [ ! -e "$ST"/inprogress ]; then
    ok "app.js as before, marker cleared"
  else
    bad "half-placed app.js kept"
  fi
}
if case_ "54: a try cut off while placing, its file removed since, guards fine: put back at the next start"; then test_54; fi

test_55() {
  if cmp -s "$R"/etc/udev/rules.d/60-dlzmod-emmc-ro.rules "$REPO"/install/sd-system/60-dlzmod-emmc-ro.rules; then
    ok "60-dlzmod-emmc-ro.rules as in the repo"
  else
    bad "eMMC udev rule missing or different"
  fi
}
if case_ "55: the eMMC lock's udev rule is on the card (a guard)"; then test_55; fi

test_56() {
  put "$(craft dlzmod-vmmcw "$(with x-mmcw.sh)")"; run
  refused dlzmod-vmmcw "the update changes /boot/boot.scr, which an update may not"
}
if case_ "56: a boot.scr that writes the eMMC: refused (by the allowlist, as 43-44b; kept for the day boot.scr gets a content check again)"; then test_56; fi

test_57() {
  put "$(craft dlzmod-vearlyunit "$(with x-early.sh)")"; run
  refused dlzmod-vearlyunit "puts something unexpected at /etc/systemd/system/dlzmod-early.service"
}
if case_ "57: a new unit that starts before the eMMC lock (DefaultDependencies=no): refused"; then test_57; fi

test_57b() {
  # (in the package's own files: install_sd_system puts them over anything a sourced helper changed)
  put "$(craft dlzmod-vearlydropin "printf '[Unit]\nDefaultDependencies=off\n' >> mod/sd-system/dspserver.service.d/dlzmod.conf")"; run
  refused dlzmod-vearlydropin "puts something unexpected at /etc/systemd/system/dspserver.service.d/dlzmod.conf"
}
if case_ "57b: a drop-in that starts another unit early (DefaultDependencies=off): refused (#141)"; then test_57b; fi

test_57c() {
  put "$(craft dlzmod-vearlyedit "sed -i '/^After=sysinit.target\$/d' mod/sd-system/dlzmod-update.service.d/dlzmod.conf")"; run
  refused dlzmod-vearlyedit "puts something unexpected at /etc/systemd/system/dlzmod-update.service.d/dlzmod.conf"
}
if case_ "57c: the updater's early-start drop-in with another text: refused (#141)"; then test_57c; fi

test_57d() {
  put "$(craft dlzmod-vfaderedit "sed -i 's#exec /usr/local/bin/faderlink#exec /bin/true#' mod/sd-system/faderlink.service.d/dlzmod.conf")"; run
  refused dlzmod-vfaderedit "puts something unexpected at /etc/systemd/system/faderlink.service.d/dlzmod.conf"
}
if case_ "57d: faderlink's drop-in with another text: refused (#17; dspserver needs faderlink)"; then test_57d; fi

test_58() {
  put "$(craft dlzmod-vsetrw "$(with x-setrw.sh)")"; run
  refused dlzmod-vsetrw "puts something unexpected at /etc/udev/rules.d/99-dlzmod-x.rules"
}
if case_ "58: a udev rule that makes the eMMC writable again: refused"; then test_58; fi

test_59() {
  put "$(craft dlzmod-vsuid "$(with x-suid.sh)")"; run
  refused dlzmod-vsuid "puts something unexpected at /usr/local/sbin/dlzmod-suid"
}
if case_ "59: a setuid file: refused"; then test_59; fi

test_60() {
  P=$(craft dlzmod-vprogress "printf '\n// marker test\n' >> mod/app-mod/dlzmod.js")
  mkdir "$ST"/inprogress.new; put "$P"; run
  if said "NOT INSTALLED this time" && said "progress marker not written"; then
    ok "stopped before the steps"
  else
    bad "not stopped at the marker"
  fi
  if [ -e "$U"/dlzmod-vprogress.tar ] && [ ! -e "$ST"/inprogress ] && [ "$(sha "$R"/srv/app.js)" = "$APP" ]; then
    ok "package kept, no marker, app.js unchanged"
  else
    bad "package gone, marker set or app.js changed"
  fi
  rmdir "$ST"/inprogress.new; run
  if installed && grep -q "marker test" "$R"/srv/app.js; then
    ok "installed at the next start"
  else
    bad "not installed at the next start"
  fi
  APP=$(sha "$R"/srv/app.js)
  rm -f "$U"/dlzmod-vprogress.tar "$U"/dlzmod-vprogress.tar.sig   # left only when this case failed
}
if case_ "60: the progress marker cannot be written: not installed this time, then installed"; then test_60; fi

test_61() {
  put "$(craft dlzmod-vexit3 "sed -i 's/^record_version() {/record_version() { exit 3/' mod/apply-mod.sh")"; run
  refused dlzmod-vexit3 "a step failed (exit 3)"
}
if case_ "61: a step that exits with 3 is a failed step, not a firmware that does not fit"; then test_61; fi

test_62() {
  for f in previous.tar previous.list; do cp "$ST"/$f "$W"/$f.keep 2>/dev/null; done
  chroot "$R" /bin/bash -c '. /tmp/snap.sh; ROOT=; snap_list > /var/lib/dlzmod-update/previous.list'
  echo "not a tar" > "$ST"/previous.tar
  echo "gone-package" > "$ST"/inprogress
  run
  if said "RESTORE INCOMPLETE"; then
    ok "restore incomplete reported"
  else
    bad "no RESTORE INCOMPLETE"
  fi
  # tried again at every start, but said once: no new report with the same text
  n1=$(reports); run
  if [ "$(reports)" = "$n1" ] && [ -s "$ST"/inprogress ]; then
    ok "tried again, no second report"
  else
    bad "a report at every start, or the marker gone"
  fi
  rm -f "$ST"/inprogress   # the snapshot pair as it was before this case
  # shellcheck disable=SC2015 # a failed mv falls back to removing the copy, as written
  for f in previous.tar previous.list; do [ -e "$W"/$f.keep ] && mv "$W"/$f.keep "$ST"/$f || rm -f "$ST"/$f; done
}
if case_ "62: a cut-off try whose snapshot cannot be unpacked: restore incomplete, no temp folder left"; then test_62; fi

test_64() {
  rinc
  cutoff "$S"; echo "$S" > "$ST"/failed
  put "$P"; run_asking   # (no new Install: with one the file would be tried again)
  if said "could not all be put back then" && said "previous files restored"; then
    ok "put back with the failed file still there"
  else
    bad "not put back"
  fi
  backnow "failed file"
  n1=$(reports); run_asking
  if [ "$(reports)" = "$n1" ]; then
    ok "no new report once it is back"
  else
    bad "a report at every start"
  fi
  rm -f "$U"/dlzmod-vrinc.tar "$U"/dlzmod-vrinc.tar.sig "$ST"/failed "$ST"/approved
}
if case_ "64: a failed try whose put-back failed, its file still there: put back at the next start"; then test_64; fi

test_65() {
  rinc
  cutoff other-package
  cp "$P" "$U"/dlzmod-vnosig2.tar; run
  if said "has no signature file" && said "previous files restored"; then
    ok "put back, the missing signature named"
  else
    bad "not put back"
  fi
  backnow "unsigned file"
  rm -f "$U"/dlzmod-vnosig2.tar
}
if case_ "65: a cut-off try of another file, then an update file without its signature: put back"; then test_65; fi

test_66() {
  rinc
  cutoff other-package
  put "$P"; cp "$P" "$U"/dlzmod-vrinc2.tar; cp "$P".sig "$U"/dlzmod-vrinc2.tar.sig; run
  if said "more than one update file" && said "previous files restored"; then
    ok "put back, the two files named"
  else
    bad "not put back"
  fi
  backnow "two files"
  rm -f "$U"/dlzmod-vrinc.tar "$U"/dlzmod-vrinc.tar.sig "$U"/dlzmod-vrinc2.tar "$U"/dlzmod-vrinc2.tar.sig
}
if case_ "66: a cut-off try of another file, then two update files: put back"; then test_66; fi

test_67() {
  P2=$(craft dlzmod-vchk "echo 'exit 1' > mod/check-rootfs.sh"); S2=$(key "$P2")
  cutoff "$S2"
  put "$P2"; rm -f "$ST"/approved; run_asking   # the marker carries the Install
  if said "does not pass the package's check" && said "a try of this file placed files" && said "previous files restored"; then
    ok "refused and put back"
  else
    bad "refused without putting back"
  fi
  backnow "refused resumed try"
  rm -f "$U"/dlzmod-vchk.tar "$U"/dlzmod-vchk.tar.sig
}
if case_ "67: a cut-off try of this file, and its own check of the card refuses it now: put back"; then test_67; fi

test_68() {
  rinc
  echo "$S 1" > "$ST"/tries; mkdir "$ST"/inprogress.new; put "$P"; run
  if said "progress marker not written" && [ "$(cat "$ST"/tries 2>/dev/null)" = "$S 1" ]; then
    ok "this start's try given back, the earlier one kept"
  else
    bad "tries now: $(cat "$ST"/tries 2>/dev/null || echo gone)"
  fi
  rmdir "$ST"/inprogress.new; rm -f "$U"/dlzmod-vrinc.tar "$U"/dlzmod-vrinc.tar.sig "$ST"/tries "$ST"/approved
}
if case_ "68: a start that stops for a reason not the package's gives its try back (the earlier ones stay)"; then test_68; fi

test_69() {
  rinc
  for f in previous.tar previous.list; do [ ! -e "$ST"/$f ] || mv "$ST"/$f "$W"/$f.keep69; done   # (none when it runs on its own)
  echo "$S" > "$ST"/inprogress; run
  if [ ! -e "$ST"/inprogress ]; then
    ok "marker cleared"
  else
    bad "marker without a snapshot kept"
  fi
  for f in previous.tar previous.list; do [ ! -e "$W"/$f.keep69 ] || mv "$W"/$f.keep69 "$ST"/$f; done
}
if case_ "69: a progress marker without its snapshot, no file there: cleared (nothing was placed behind it)"; then test_69; fi

test_70() {
  rinc
  cutoff "$S"; put "$P"
  # the sandbox setup cannot switch user namespaces off this start (a read-only bind over the knob)
  echo 15000 > "$W"/uns
  if mount --bind "$W"/uns "$R"/proc/sys/user/max_user_namespaces && mount -o remount,bind,ro "$R"/proc/sys/user/max_user_namespaces; then
  rm -f "$ST"/approved; run_asking   # the marker carries the Install
  umount "$R"/proc/sys/user/max_user_namespaces
  if said "NOT INSTALLED this time: user namespaces" && said "previous files restored"; then
    ok "stopped and put back"
  else
    bad "not put back"
  fi
  backnow "resumed try stopped"
  if [ "$(cat "$ST"/approved 2>/dev/null)" = "$S" ]; then
    ok "its Install kept"
  else
    bad "Install not kept"
  fi
  run_asking   # no new Install
  if installed && grep -q "rinc test" "$R"/srv/app.js; then
    ok "installed at the next start without asking again"
  else
    bad "not installed at the next start"
  fi
  APP=$(sha "$R"/srv/app.js)
  else
    umount "$R"/proc/sys/user/max_user_namespaces 2>/dev/null; bad "case 70 setup: the read-only bind over max_user_namespaces failed (case skipped)"
    rm -f "$ST"/inprogress   # the cut-off state of this case
  fi
  rm -f "$U"/dlzmod-vrinc.tar "$U"/dlzmod-vrinc.tar.sig   # left only when this case failed
}
if case_ "70: a resumed cut-off try stops for a reason not the package's: put back, Install kept, then installed"; then test_70; fi

test_71() {
  keep
  cutoff "$S"; rm -f "$ST"/approved
  put "$P"; cp "$P" "$U"/dlzmod-vkeep2.tar; cp "$P".sig "$U"/dlzmod-vkeep2.tar.sig; run_asking
  if said "more than one update file" && said "previous files restored"; then
    ok "put back, the two files named"
  else
    bad "not put back"
  fi
  backnow "same file next to another"
  if [ "$(cat "$ST"/approved 2>/dev/null)" = "$S" ]; then
    ok "its Install kept"
  else
    bad "Install not kept: $(cat "$ST"/approved 2>/dev/null || echo none)"
  fi
  rm -f "$U"/dlzmod-vkeep2.tar "$U"/dlzmod-vkeep2.tar.sig; run_asking   # no new Install
  if installed && grep -q "keep test" "$R"/srv/app.js; then
    ok "installed without asking again"
  else
    bad "not installed"
  fi
  APP=$(sha "$R"/srv/app.js)
  rm -f "$U"/dlzmod-vkeep.tar "$U"/dlzmod-vkeep.tar.sig   # left only when this case failed
}
if case_ "71: a cut-off try of this file, then a second file next to it: put back with its Install kept; the copy removed: installed"; then test_71; fi

test_72() {
  cutoff gone-package3
  echo "added" > "$R"/usr/local/sbin/dlzmod-added   # an update's new file: removed at the first try
  chattr +i "$R"/srv/app.js
  n1=$(reports); run
  if said "RESTORE INCOMPLETE" && said "removed /usr/local/sbin/dlzmod-added" && [ "$(reports)" = "$((n1 + 1))" ]; then
    ok "reported"
  else
    bad "no report of the failed put-back"
  fi
  # the mixer runs meanwhile, and its owner changes a setting
  cp -p "$R"/srv/srv_data.json "$W"/srv_data.72; sed -i '0,/{/s//{"dlzmodKeepTest": 1,/' "$R"/srv/srv_data.json
  DATA1=$(sha "$R"/srv/srv_data.json)
  run
  if [ "$(reports)" = "$((n1 + 1))" ]; then
    ok "the next start: the same news, no new report (without the removed line)"
  else
    bad "a second report for the same failure"
  fi
  printf '[Service]\nExecStart=/bin/false\n' > "$R"/etc/systemd/system/flash-gd32.service.d/zz.conf   # guards not as installed
  run
  if [ "$(grep -c 'putting the files from before it back' "$(last)")" = 1 ]; then
    ok "with broken guards: put back once this start, not again on the next path"
  else
    bad "put back $(grep -c 'putting the files from before it back' "$(last)") times in one start"
  fi
  chattr -i "$R"/srv/app.js; run
  if said "previous files restored" && [ ! -e "$ST"/inprogress ] && [ "$(sha "$R"/srv/app.js)" = "$APP" ]; then
    ok "put back once app.js can be replaced"
  else
    bad "not put back afterwards"
  fi
  if [ "$(sha "$R"/srv/srv_data.json)" = "$DATA1" ]; then
    ok "the settings changed in between stay"
  else
    bad "THE SETTINGS CHANGED IN BETWEEN WERE PUT BACK"
  fi
  cp -p "$W"/srv_data.72 "$R"/srv/srv_data.json
  if [ ! -e "$R"/etc/systemd/system/flash-gd32.service.d/zz.conf ]; then
    ok "extra drop-in gone"
  else
    bad "EXTRA DROP-IN LEFT"
  fi
}
if case_ "72: a put-back that fails (app.js cannot be replaced): reported once; tried once per start, also with broken guards"; then test_72; fi

test_72b() {
  cutoff gone-package6
  echo "added" > "$R"/usr/local/sbin/dlzmod-added2; chattr +i "$R"/usr/local/sbin/dlzmod-added2
  run; chattr -i "$R"/usr/local/sbin/dlzmod-added2
  if said "RESTORE INCOMPLETE" && [ -s "$ST"/inprogress ] && [ -e "$R"/usr/local/sbin/dlzmod-added2 ]; then
    ok "the failed removal counts: restore incomplete, marker kept"
  else
    bad "a failed removal passed as restored (marker: $(cat "$ST"/inprogress 2>/dev/null || echo gone))"
  fi
  run
  if said "previous files restored" && [ ! -e "$R"/usr/local/sbin/dlzmod-added2 ]; then
    ok "removed at the next start"
  else
    bad "not put back at the next start"
  fi
  backnow "a removal that failed first"
  chattr -i "$R"/usr/local/sbin/dlzmod-added2 2>/dev/null; rm -f "$R"/usr/local/sbin/dlzmod-added2; tidy
}
if case_ "72b: a put-back that cannot remove a file the update added (#346): restore incomplete, the marker kept; put back once it can"; then test_72b; fi

test_73() {
  P3=$(craft dlzmod-vplace "printf '\n// place test\n' >> mod/app-mod/dlzmod.js"); S3=$(key "$P3")
  cutoff "$S3"
  printf '[Service]\nExecStart=/bin/false\n' > "$R"/etc/systemd/system/flash-gd32.service.d/zz.conf   # the start-up put-back runs
  chattr +i "$R"/srv/app.js   # it fails, and so does placing app.js
  put "$P3"; run
  if said "applying failed" && [ "$(grep -c 'putting the files from before it back' "$(last)")" = 2 ]; then
    ok "put back at the start, and once more after placing"
  else
    bad "put back $(grep -c 'putting the files from before it back' "$(last)") times (want 2)"
  fi
  chattr -i "$R"/srv/app.js; run_asking   # (no new Install: with one the file would be tried again)
  if said "could not all be put back then" && said "previous files restored" && grep -q "not tried again" "$W"/run.out; then
    ok "put back at the next start"
  else
    bad "not put back at the next start"
  fi
  backnow "placing failed after a failed put-back"
  rm -f "$U"/dlzmod-vplace.tar "$U"/dlzmod-vplace.tar.sig "$ST"/failed "$ST"/approved
}
if case_ "73: the start-up put-back fails, the same file goes on and its placing fails too: put back again after placing"; then test_73; fi

test_74() {
  keep
  cutoff "$S"; echo other-record > "$ST"/approved
  cp "$P" "$U"/dlzmod-vkeepa.tar; cp "$P".sig "$U"/dlzmod-vkeepa.tar.sig; cp "$P" "$U"/dlzmod-vkeepb.tar; cp "$P".sig "$U"/dlzmod-vkeepb.tar.sig; run_asking
  if said "previous files restored" && [ "$(cat "$ST"/approved 2>/dev/null)" = other-record ]; then
    ok "another file's Install not overwritten"
  else
    bad "approved now: $(cat "$ST"/approved 2>/dev/null || echo none)"
  fi
  rm -f "$ST"/approved
  cutoff "$S"; echo "$S" > "$ST"/failed; run_asking
  if said "previous files restored" && [ ! -e "$ST"/approved ]; then
    ok "no Install kept for a file that failed"
  else
    bad "an Install kept for a failed file"
  fi
  rm -f "$U"/dlzmod-vkeep[ab].tar "$U"/dlzmod-vkeep[ab].tar.sig "$ST"/failed "$ST"/approved
}
if case_ "74: a put-back keeps no Install over another file's, and none for a file that failed"; then test_74; fi

test_75() {
  rm -f "$R"/etc/systemd/system/evolve-app.service.d/dlzmod.conf
  cutoff gone-package4; chattr +i "$R"/srv/app.js; run
  if said "RESTORE INCOMPLETE" && ! said "placed the scheduling drop-ins" && [ ! -e "$R"/etc/systemd/system/evolve-app.service.d/dlzmod.conf ]; then
    ok "marker left: nothing placed"
  else
    bad "placed while a put-back was pending"
  fi
  chattr -i "$R"/srv/app.js; run
  if said "previous files restored" && said "placed the scheduling drop-ins of: evolve-app (" && sched_as_shipped; then
    ok "put back, then placed in the same start"
  else
    bad "not put back, or not placed after it"
  fi
  backnow "put-back with a drop-in missing"
}
if case_ "75: a scheduling drop-in missing while a put-back fails (#140): not placed; placed once the files are back"; then test_75; fi

test_76() {
  G=$R/usr/local/bin/glesgui
  GSTOCK=$(sed -n 's/^STOCK = "\(.*\)"/\1/p' "$REPO"/install/sd-system/dlzmod-glesgui)
  GPATCHED=$(sed -n 's/^PATCHED = "\(.*\)"/\1/p' "$REPO"/install/sd-system/dlzmod-glesgui)
  GOFF=$(( $(sed -n 's/^OFF = //p' "$REPO"/install/sd-system/dlzmod-glesgui) ))
  if [ "$(sha "$G")" = "$GPATCHED" ]; then
    ok "the install patched it"
  else
    bad "the install did not patch it ($(sha "$G" | cut -c1-16))"
  fi
  # back to stock (the 4 bytes as Mackie ships them), as on a card updated from v0.3.x
  printf '\377\345\002\353' | dd of="$G" bs=1 seek=$GOFF conv=notrunc 2> /dev/null
  [ "$(sha "$G")" = "$GSTOCK" ] || bad "could not make it stock again"
  n1=$(reports); run
  if [ "$(sha "$G")" = "$GPATCHED" ] && grep -qF "#188" "$W"/run.out && [ "$(stat -c %a "$G")" = 755 ]; then
    ok "a start without an update file patched it (755)"
  else
    bad "not patched at a start"
  fi
  if [ "$(reports)" = "$n1" ]; then
    ok "no report for it"
  else
    bad "a report for the glesgui patch"
  fi
  run
  if ! grep -qF "dlzmod-glesgui" "$W"/run.out && [ "$(sha "$G")" = "$GPATCHED" ]; then
    ok "the start after: silent, unchanged"
  else
    bad "the start after: not silent or changed"
  fi
  printf 'X' | dd of="$G" bs=1 seek=100 conv=notrunc 2> /dev/null; printf '\377\345\002\353' | dd of="$G" bs=1 seek=$GOFF conv=notrunc 2> /dev/null
  before=$(sha "$G"); n1=$(reports); run
  if [ "$(sha "$G")" = "$before" ] && grep -qF "left alone" "$W"/run.out; then
    ok "another glesgui: left alone, says so"
  else
    bad "another glesgui changed or not said"
  fi
  if [ "$(reports)" = "$n1" ]; then
    ok "another glesgui: no report"
  else
    bad "a report for leaving glesgui alone"
  fi
  printf '@' | dd of="$G" bs=1 seek=100 conv=notrunc 2> /dev/null; printf '\017\346\002\353' | dd of="$G" bs=1 seek=$GOFF conv=notrunc 2> /dev/null
  [ "$(sha "$G")" = "$GPATCHED" ] || bad "could not put the patched glesgui back"
}
if case_ "76: glesgui's touch on a steady clock (#188): the install patched it; a stock one is patched at a start, once; another one left alone"; then test_76; fi

test_77() {
  B=$R/boot/boot.scr
  if [ "$(sha "$B")" = 19ddc05aab827c44cb055cdde67142c5e68594d5167cf341ce589161ab7867e8 ]; then
    ok "the card's script is the stock one BOOT_KNOWN names"
  else
    bad "the card's script is not the stock one: $(sha "$B")"
  fi
  # the updater's image maker, run on the card's own boot.cmd with stock's time stamp: stock's script
  # byte for byte (so U-Boot reads ours as it reads Mackie's)
  eval "$(bash "$REPO"/install/release/bootscr-check.sh --code "$REPO/install/sd-system/dlzmod-update")"
  # shellcheck disable=SC2034 # BOOT_CMD is read by boot_image, the updater's code evaled above
  BOOT_CMD=$(cat "$R"/boot/boot.cmd); boot_image "$W"/stock.img
  # shellcheck disable=SC2015 # ok only prints, so bad runs only when the check fails
  python3 -I - "$W"/stock.img "$B" << 'EOF' && ok "the card's boot.cmd made into an image = its boot.scr" || bad "the image of the card's boot.cmd differs from its boot.scr"
import struct, sys, zlib
img, ref = bytearray(open(sys.argv[1], "rb").read()), open(sys.argv[2], "rb").read()
img[8:12] = ref[8:12]; img[4:8] = b"\0\0\0\0"
img[4:8] = struct.pack(">I", zlib.crc32(bytes(img[:64])))
sys.exit(0 if bytes(img) == ref else 1)
EOF
  # an updater with a text to place: the card's boot.cmd and one line more
  printf '%s\n# dlzmod rehearsal (#221)\n' "$(cat "$R"/boot/boot.cmd)" > "$W"/boot.cmd
  # shellcheck disable=SC2034 # read by boot_image, as above
  BOOT_CMD=$(cat "$W"/boot.cmd); boot_image "$W"/boot.img; BSUM=$(sha "$W"/boot.img)
  T="$(cat "$W"/boot.cmd)" S=$BSUM awk '/^BOOT_SUM="/ { print "BOOT_SUM=\"" ENVIRON["S"] "\""; next }
  { print } /^BOOT_CMD=\$\(cat << .BOOT_EOF.$/ { print ENVIRON["T"] }' <<< "$NEWU" > "$R"/usr/local/sbin/dlzmod-update
  if bash "$REPO"/install/release/bootscr-check.sh "$R"/usr/local/sbin/dlzmod-update "$W"/boot.cmd > /dev/null; then
    ok "the test updater passes bootscr-check.sh"
  else
    bad "the test updater fails bootscr-check.sh"
  fi
  rm -f "$B".dlzmod-stock "$B".dlzmod-prev "$ST"/boot-left
  put "$PKG"; rm -f "$ST"/approved; n1=$(reports); run_asking
  if [ "$(sha "$B")" = "$(sha "$W"/boot.scr.kept)" ]; then
    ok "an update file waits: not placed"
  else
    bad "placed while an update file waits"
  fi
  rm -f "$U"/"${PKG##*/}" "$U"/"${PKG##*/}".sig "$ST"/pending
  # a hard link that cannot be made (#284): not placed, in a report once, tried again at every start
  chattr +i "$R"/boot; n1=$(reports); run; run; chattr -i "$R"/boot
  if [ "$(sha "$B")" = "$(sha "$W"/boot.scr.kept)" ] && [ "$(reports)" = "$((n1 + 1))" ] && said "could not be kept: the new one not placed" && [ -s "$ST"/boot-fail ]; then
    ok "the stock copy cannot be made: not placed, one report for 2 starts"
  else
    bad "a failing hard link: placed, or reported $(( $(reports) - n1 )) times"
  fi
  cutoff gone-package5; chattr +i "$R"/srv/app.js; run
  if said "RESTORE INCOMPLETE" && [ "$(sha "$B")" = "$(sha "$W"/boot.scr.kept)" ]; then
    ok "a put-back fails: not placed"
  else
    bad "placed while a put-back was pending"
  fi
  chattr -i "$R"/srv/app.js; n1=$(reports); run
  if said "previous files restored" && said "placed the card's start-up script (#221" && [ "$(sha "$B")" = "$BSUM" ] && [ "$(stat -c %a "$B")" = 644 ]; then
    ok "put back, then placed in the same start (644, the updater's image)"
  else
    bad "not placed after the put-back ($(sha "$B" | cut -c1-12))"
  fi
  if [ ! -e "$ST"/boot-fail ]; then
    ok "placed: the note on the failed try cleared"
  else
    bad "boot-fail left after placing"
  fi
  backnow "put-back before the start-up script"
  if cmp -s "$B".dlzmod-stock "$W"/boot.scr.kept && [ "$(stat -c %i "$B".dlzmod-stock)" = "$(stat -c %i "$B".dlzmod-prev)" ] && [ "$(stat -c %i "$B".dlzmod-stock)" != "$(stat -c %i "$B")" ]; then
    ok "stock kept as boot.scr.dlzmod-stock and -prev, the old inode (hard links)"
  else
    bad "stock not kept next to it as the old inode"
  fi
  n1=$(reports); run
  if [ "$(reports)" = "$n1" ] && ! grep -q "start-up script" "$W"/run.out; then
    ok "the start after: nothing to place, no report"
  else
    bad "the start after: placed again or reported"
  fi
  printf 'X' >> "$B"; before=$(sha "$B"); n1=$(reports); run
  if [ "$(sha "$B")" = "$before" ] && said "not one this updater knows" && [ "$(reports)" = "$((n1 + 1))" ]; then
    ok "an unknown script: left as it is, one report"
  else
    bad "an unknown script changed or not reported"
  fi
  n1=$(reports); run
  if [ "$(sha "$B")" = "$before" ] && [ "$(reports)" = "$n1" ]; then
    ok "an unknown script: said once"
  else
    bad "an unknown script reported again"
  fi
  if cmp -s "$B".dlzmod-stock "$W"/boot.scr.kept; then
    ok "the stock copy left as it was"
  else
    bad "the stock copy changed"
  fi
  cp "$W"/boot.img "$B"; run
  if [ ! -e "$ST"/boot-left ]; then
    ok "the placed script back: the note on the unknown one cleared"
  else
    bad "boot-left kept with the placed script back"
  fi
  cp -p "$W"/boot.scr.kept "$B"; rm -f "$B".dlzmod-stock "$B".dlzmod-prev "$ST"/boot-left
  printf '%s\n' "$NEWU" > "$R"/usr/local/sbin/dlzmod-update; chmod 755 "$R"/usr/local/sbin/dlzmod-update
  n1=$(reports); run
  if [ "$(sha "$B")" = "$(sha "$W"/boot.scr.kept)" ] && [ "$(reports)" = "$n1" ]; then
    ok "the shipped updater (no text yet): stock left, no report"
  else
    bad "the shipped updater changed the script or reported"
  fi
}
if case_ "77: the card's start-up script (#221): the image as mkimage makes it; placed over stock at a start, stock kept; not while an update file waits or a put-back fails; an unknown one left alone, said once"; then test_77; fi

# #56: going back to the version before the last update. goback: an update with another build label
# (so going back changes the version) and a changed updater (so its own copy going back shows)
goback() {
  once dlzmod-vgoback "printf '\n// goback test\n' >> mod/app-mod/dlzmod.js; printf '\n# goback test\n' >> mod/sd-system/dlzmod-update; sed -i 's/^BUILD=.*/BUILD=dev-goback/' package.env" \
    "sed -i 's/^BUILD=.*/BUILD=dev-goback/' package.env"
  rm -f "$ST"/revertable "$ST"/revert "$ST"/confirm "$ST"/revert-tries "$ST"/previous-settings.json "$ST"/failed
  INST0=$(cat "$ST"/installed); SRV0=$(sha "$R"/srv/server.js); UPD0=$(sha "$R"/usr/local/sbin/dlzmod-update)
  cp -p "$R"/srv/srv_data.json "$W"/srv_data.before
  put "$P"; run
  if installed && grep -q "goback test" "$R"/srv/app.js && [ "$(cat "$ST"/installed)" != "$INST0" ]; then
    ok "goback: installed ($(cat "$ST"/installed))"
  else
    bad "goback: not installed"
  fi
}
gone_back() {   # gone_back <what>: the card as before the update, the settings as they are now
  if [ "$(sha "$R"/srv/app.js)" = "$APP" ] && [ "$(sha "$R"/srv/server.js)" = "$SRV0" ] && [ "$(cat "$ST"/installed)" = "$INST0" ] \
    && [ "$(sha "$R"/usr/local/sbin/dlzmod-update)" = "$UPD0" ]; then
    ok "$1: app, server, version and the updater itself as before the update"
  else
    bad "$1: not as before the update"
  fi
  if [ ! -e "$ST"/previous.tar ] && [ ! -e "$ST"/previous.list ] && [ ! -e "$ST"/revert ] && [ ! -e "$ST"/confirm ] && [ ! -e "$ST"/revertable ] \
    && [ ! -e "$ST"/revert-tries ]; then
    ok "$1: the snapshot and the notes on it gone"
  else
    bad "$1: left: $(cd "$ST" && ls -d previous.* revert* confirm 2>/dev/null | tr '\n' ' ')"
  fi
  if cmp -s "$ST"/previous-settings.json "$W"/srv_data.before && [ "$(stat -c %a "$ST"/previous-settings.json)" = 600 ]; then
    ok "$1: the settings from before the update kept aside (600)"
  else
    bad "$1: previous-settings.json missing, different or readable"
  fi
}
test_78() {
  goback
  if [ "$(cat "$ST"/revertable)" = "$(sha "$ST"/previous.tar) $INST0" ]; then
    ok "revertable: the snapshot's sum and the version before"
  else
    bad "revertable: '$(cat "$ST"/revertable 2>/dev/null)'"
  fi
  if [ "$(cat "$ST"/confirm)" = "$S 0" ]; then
    ok "confirm: the file's record, no start counted yet"
  else
    bad "confirm: '$(cat "$ST"/confirm 2>/dev/null)'"
  fi
  rm -f "$ST"/confirm   # the screen loaded (the server mod)
  sed -i '0,/{/s//{"dlzmodGoBackTest": 1,/' "$R"/srv/srv_data.json; DATA1=$(sha "$R"/srv/srv_data.json)
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; n1=$(reports); run
  if said "GOING BACK to $INST0: Go Back was chosen" && said "GONE BACK to $INST0" && [ "$(reports)" = "$((n1 + 1))" ]; then
    ok "gone back, one report ($(basename "$(last)"))"
  else
    bad "not gone back"
  fi
  gone_back "Go Back"
  if [ "$(sha "$R"/srv/srv_data.json)" = "$DATA1" ]; then
    ok "the settings changed since the update stay"
  else
    bad "the settings were put back"
  fi
  n1=$(reports); run
  if [ "$(reports)" = "$n1" ] && [ ! -e "$ST"/revertable ]; then
    ok "the start after: nothing, no report"
  else
    bad "the start after: a report or a note"
  fi
  cp -p "$W"/srv_data.before "$R"/srv/srv_data.json; rm -f "$ST"/previous-settings.json
}
if case_ "78: Go Back (#56): an install notes the version before it; Go Back puts it back at the next start, the updater itself last, the settings as they are now; the start after says nothing"; then test_78; fi

test_79() {
  goback
  rm -f "$ST"/confirm; n1=$(reports); run   # the screen loaded at the install's start
  if [ "$(reports)" = "$n1" ] && grep -q "goback test" "$R"/srv/app.js && [ ! -e "$ST"/confirm ]; then
    ok "confirmed: no count, nothing done"
  else
    bad "went back or counted after the screen loaded"
  fi
  echo "$S 0" > "$ST"/confirm; n1=$(reports); run
  if [ "$(cat "$ST"/confirm)" = "$S 1" ] && grep -q "goback test" "$R"/srv/app.js && [ "$(reports)" = "$n1" ]; then
    ok "1 start without the screen: counted, not gone back"
  else
    bad "1 start: '$(cat "$ST"/confirm 2>/dev/null)', app.js $(grep -c 'goback test' "$R"/srv/app.js)"
  fi
  run
  if said "GOING BACK to $INST0: the 2 starts after the update did not reach the mixer's screen"; then
    ok "the 2nd: gone back by itself"
  else
    bad "not gone back after 2 starts"
  fi
  gone_back "by itself"
  if [ "$(cat "$ST"/failed)" = "$S" ]; then
    ok "the update's record is 'failed' (the popup)"
  else
    bad "failed: '$(cat "$ST"/failed 2>/dev/null)'"
  fi
  put "$P"; run_asking
  if grep -q "failed before, not tried again" "$W"/run.out && ! grep -q "goback test" "$R"/srv/app.js; then
    ok "the same file again: not installed by itself"
  else
    bad "the same file installed again"
  fi
  rm -f "$U"/"${P##*/}" "$U"/"${P##*/}".sig "$ST"/failed "$ST"/pending "$ST"/previous-settings.json
  # by itself, but the put-back fails, and the screen then loads (takes "confirm"): it goes on anyway
  goback; RG=$(cut -d" " -f1 "$ST"/confirm); echo "$RG 1" > "$ST"/confirm; chattr +i "$R"/srv/app.js; run; chattr -i "$R"/srv/app.js
  rm -f "$ST"/confirm
  if [ "$(head -n 1 "$ST"/revert)" = "$(sha "$ST"/previous.tar)" ] && [ "$(sed -n 2p "$ST"/revert)" = "$RG" ]; then
    ok "by itself, put-back failed: carried on as a Go Back with the record"
  else
    bad "not carried on: revert '$(tr '\n' ' ' < "$ST"/revert 2>/dev/null)'"
  fi
  run
  if said "did not reach the mixer's screen (going on)"; then
    ok "the start after: went on"
  else
    bad "the start after: did not go on"
  fi
  gone_back "by itself, the 2nd try"
  if [ "$(cat "$ST"/failed)" = "$RG" ]; then
    ok "the record 'failed' after the 2nd try"
  else
    bad "failed after the 2nd try: '$(cat "$ST"/failed 2>/dev/null)'"
  fi
  rm -f "$ST"/failed "$ST"/previous-settings.json
  # a snapshot an updater from before #56 left (no note): noted once, '-' for the same version
  chroot "$R" /bin/bash -c '. /tmp/snap.sh; ROOT=; snap_list > /var/lib/dlzmod-update/previous.list && tar -cpf /var/lib/dlzmod-update/previous.tar -C / -T /var/lib/dlzmod-update/previous.list'
  n1=$(reports); run
  if [ "$(cat "$ST"/revertable)" = "$(sha "$ST"/previous.tar) -" ] && [ "$(reports)" = "$n1" ]; then
    ok "an old snapshot of the same version: noted '-', no report"
  else
    bad "old snapshot: '$(cat "$ST"/revertable 2>/dev/null)'"
  fi
  cp -p "$ST"/installed "$W"/installed.kept; echo "v9.9.9 (dev-later)" > "$ST"/installed; rm -f "$ST"/revertable; run
  if [ "$(cat "$ST"/revertable)" = "$(sha "$ST"/previous.tar) $INST0" ]; then
    ok "an old snapshot of another version: noted with it"
  else
    bad "old snapshot: '$(cat "$ST"/revertable 2>/dev/null)'"
  fi
  cp -p "$W"/installed.kept "$ST"/installed; rm -f "$ST"/revertable "$ST"/previous.tar "$ST"/previous.list
}
if case_ "79: going back by itself (#56): a start that reaches the screen ends the count; 2 starts that do not go back, the file then failed; an old snapshot gets its note once"; then test_79; fi

test_80() {
  goback
  GBU=$(sha "$R"/usr/local/sbin/dlzmod-update); rm -f "$ST"/confirm
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; chattr +i "$R"/srv/app.js; run
  chattr -i "$R"/srv/app.js
  if said "going back did not finish" && [ "$(sha "$R"/usr/local/sbin/dlzmod-update)" = "$GBU" ] && [ -s "$ST"/revert ] && [ "$(cat "$ST"/revert-tries)" = 1 ]; then
    ok "a put-back that fails: this updater kept (not its old copy), Go Back kept, 1 try"
  else
    bad "after a failed put-back: updater $(sha "$R"/usr/local/sbin/dlzmod-update | cut -c1-12), tries '$(cat "$ST"/revert-tries 2>/dev/null)'"
  fi
  run; gone_back "the start after"
  rm -f "$ST"/previous-settings.json
  goback; rm -f "$ST"/confirm
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; echo 3 > "$ST"/revert-tries; run
  if said "putting the files back failed 3 times" && said "RESTORE INCOMPLETE" && [ ! -e "$ST"/revert ] && grep -q "goback test" "$R"/srv/app.js; then
    ok "after 3 tries: given up, said so, nothing more written"
  else
    bad "not given up after 3 tries"
  fi
  printf 'c%.0s' {1..64} > "$ST"/revert; run
  if said "not the one Go Back was chosen for" && [ ! -e "$ST"/revert ] && grep -q "goback test" "$R"/srv/app.js; then
    ok "Go Back for another snapshot: refused, nothing changed"
  else
    bad "Go Back for another snapshot not refused"
  fi
  # back to the card as it was: the snapshot put back by hand
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; echo "x9" > "$ST"/revert-tries; run; gone_back "cleanup (a damaged try count read as 0)"
  rm -f "$ST"/previous-settings.json
  echo "nocount" > "$ST"/confirm; run
  if [ "$(cat "$ST"/confirm)" = "nocount 0" ] && ! said "unbound variable"; then
    ok "a damaged start count: started again, the updater went on"
  else
    bad "damaged start count: '$(cat "$ST"/confirm 2>/dev/null)'"
  fi
  rm -f "$ST"/confirm
}
if case_ "80: Go Back that cannot finish (#56): the updater stays, the next start goes on; given up after 3 starts; refused for another snapshot"; then test_80; fi

test_81() {
  mute() { python3 -I - "$R"/srv/srv_data.json "$1" << 'EOF'
import json, sys
f = sys.argv[1]; d = json.load(open(f, encoding="utf-8"))
if sys.argv[2] == "?": print(d.get("s.mute"), d.get("dlzmodGoBackTest")); sys.exit(0)
d["s.mute"] = int(sys.argv[2]); d["dlzmodGoBackTest"] = "é1"
json.dump(d, open(f, "w", encoding="utf-8"), ensure_ascii=False, indent=2)   # as server.js writes it
EOF
  }
  cp -p "$R"/srv/app.js "$W"/app.js.kept; cp -p "$R"/srv/srv_data.json "$W"/srv_data.81
  sed -i 's/DLZMOD_padsMute/DLZMOD_padsMutX/g' "$R"/srv/app.js   # the version before the update: no mute button for the pads (v0.5.x)
  mute 0; goback; rm -f "$ST"/confirm
  mute 1; chown 1000:1000 "$R"/srv/srv_data.json; chmod 640 "$R"/srv/srv_data.json; cp -p "$R"/srv/srv_data.json "$W"/srv_data.muted
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; run
  if said "GONE BACK to $INST0" && grep -q DLZMOD_padsMutX "$R"/srv/app.js && said "the pads were muted: unmuted" && [ "$(mute '?')" = "0 é1" ] \
    && [ "$(diff "$W"/srv_data.muted "$R"/srv/srv_data.json | grep -c '^[<>]')" = 2 ] \
    && [ "$(stat -c '%a %u:%g' "$R"/srv/srv_data.json)" = "640 1000:1000" ] && [ ! -e "$R"/srv/srv_data.json.dlzmod-new ]; then
    ok "muted since the update, back to a version without the button: unmuted, only that line changed, 640 1000:1000 kept"
  else
    bad "without the button: s.mute and test key '$(mute '?')', $(stat -c '%a %u:%g' "$R"/srv/srv_data.json), $(diff "$W"/srv_data.muted "$R"/srv/srv_data.json | grep -c '^[<>]') lines differ"
  fi
  chown 0:0 "$R"/srv/srv_data.json; rm -f "$ST"/previous-settings.json
  mute 1; goback; rm -f "$ST"/confirm   # muted before the update (by a pad's mute action, as v0.5.x can)
  DATA1=$(sha "$R"/srv/srv_data.json)
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; run
  if said "GONE BACK to $INST0" && ! said "the pads" && [ "$(sha "$R"/srv/srv_data.json)" = "$DATA1" ]; then
    ok "muted already before the update: left muted, the settings file untouched"
  else
    bad "muted before: the settings file changed or a line about the pads"
  fi
  rm -f "$ST"/previous-settings.json
  mute 0; goback; rm -f "$ST"/confirm
  DATA1=$(sha "$R"/srv/srv_data.json)
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; run
  if said "GONE BACK to $INST0" && ! said "the pads" && [ "$(sha "$R"/srv/srv_data.json)" = "$DATA1" ]; then
    ok "without the button, not muted: the settings file untouched"
  else
    bad "not muted: the settings file changed or a line about the pads"
  fi
  rm -f "$ST"/previous-settings.json
  mute 0; goback; rm -f "$ST"/confirm
  # an older Go Back's copy (older than this snapshot) says muted, and this one's cannot be kept aside (a
  # folder in the new file's way): the older copy is not read, and stays
  printf '{"s.mute": 1}\n' > "$ST"/previous-settings.json; touch -d 2001-01-01 "$ST"/previous-settings.json
  OLD1=$(sha "$ST"/previous-settings.json); mkdir "$ST"/previous-settings.json.dlzmod-new
  mute 1
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; run
  if said "could not be kept aside" && said "the pads were muted: unmuted" && [ "$(mute '?')" = "0 é1" ] \
    && [ "$(sha "$ST"/previous-settings.json)" = "$OLD1" ] && ! said "(var/lib/dlzmod-update/previous-settings.json)"; then
    ok "the settings not kept aside: an older Go Back's copy not read and left as it was, the pads unmuted, no 'kept aside' line"
  else
    bad "not kept aside: s.mute '$(mute '?')', older copy $( [ "$(sha "$ST"/previous-settings.json 2>/dev/null)" = "$OLD1" ] && echo kept || echo changed)"
  fi
  rmdir "$ST"/previous-settings.json.dlzmod-new; rm -f "$ST"/previous-settings.json
  mute 1; goback; rm -f "$ST"/confirm
  # a try of this Go Back that did not finish kept them aside (newer than the snapshot, muted before);
  # the retry cannot: that copy is still read, the pads stay muted
  printf '{"s.mute": 1}\n' > "$ST"/previous-settings.json; touch -d '+1 minute' "$ST"/previous-settings.json
  mkdir "$ST"/previous-settings.json.dlzmod-new; DATA1=$(sha "$R"/srv/srv_data.json)
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; run
  if said "GONE BACK to $INST0" && ! said "could not be kept aside" && ! said "the pads" && [ "$(sha "$R"/srv/srv_data.json)" = "$DATA1" ]; then
    ok "an earlier try's copy (newer than the snapshot) still read: muted before, left muted"
  else
    bad "earlier try's copy: the settings file changed, or a line about the pads or the copy"
  fi
  rmdir "$ST"/previous-settings.json.dlzmod-new; rm -f "$ST"/previous-settings.json
  cp -p "$W"/app.js.kept "$R"/srv/app.js   # the version before the update has the button (v0.6.0 on)
  goback; rm -f "$ST"/confirm
  mute 1; DATA1=$(sha "$R"/srv/srv_data.json)
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; run
  gone_back "with the button"
  if ! said "the pads" && [ "$(sha "$R"/srv/srv_data.json)" = "$DATA1" ]; then
    ok "with the button: left muted, the settings file untouched"
  else
    bad "with the button: the settings file changed"
  fi
  cp -p "$W"/srv_data.81 "$R"/srv/srv_data.json; rm -f "$ST"/previous-settings.json
}
if case_ "81: Go Back to a version without the pads' mute button (#284): pads muted since the update unmuted, only their line changed, owner and mode kept; muted before the update, not muted, or back to one with the button: the settings file untouched"; then test_81; fi

test_82() {
  once dlzmod-vfin "printf '\n// finished test\n' >> mod/app-mod/dlzmod.js; sed -i 's/^BUILD=.*/BUILD=dev-fin/' package.env" \
    "sed -i 's/^BUILD=.*/BUILD=dev-fin/' package.env"
  tidy; rm -f "$ST"/revertable
  INST0=$(cat "$ST"/installed); put "$P"; approve
  # the updater frozen (SIGSTOP) the moment its progress marker is gone, as a power cut there: what is on
  # the card then, then killed. sh writes its pid, which the updater keeps (exec)
  rm -f "$W"/upid
  "${LOCK[@]}" sh -c 'echo $$ > "$0"; exec "$@"' "$W"/upid chroot "$R" /usr/bin/env DLZMOD_DATA=/mnt/dlzdata /usr/local/sbin/dlzmod-update > "$W"/run.out 2>&1 &
  BG=$!; seen=no; cut=no
  for _ in $(seq 1 60000); do   # (up to ~10 min: the lock's own limit)
    if [ -e "$ST"/inprogress ]; then seen=yes
    elif [ $seen = yes ] && [ -s "$W"/upid ]; then kill -STOP "$(cat "$W"/upid)" 2>/dev/null && cut=yes; break; fi
    kill -0 $BG 2>/dev/null || break
    sleep 0.01
  done
  if [ $cut = yes ]; then
    if [ "$(cat "$ST"/revertable 2>/dev/null)" = "$(sha "$ST"/previous.tar) $INST0" ] && [ "$(cat "$ST"/confirm 2>/dev/null)" = "$S 0" ] \
      && [ "$(cat "$ST"/finished 2>/dev/null)" = "$S" ]; then
      ok "cut as the marker went: Go Back's notes and the finished record already there"
    else
      bad "cut as the marker went: revertable '$(cat "$ST"/revertable 2>/dev/null)', confirm '$(cat "$ST"/confirm 2>/dev/null)', finished '$(cat "$ST"/finished 2>/dev/null)'"
    fi
    kill -9 "$(cat "$W"/upid)" 2>/dev/null
  else
    bad "the marker was never seen to go (seen: $seen): $(tail -3 "$W"/run.out)"
  fi
  wait $BG 2>/dev/null; rm -rf "$R"/tmp/dlzmod-*   # (a killed updater leaves its report and work folder)
  # the next start, the update files still there (their deletion had not reached the card), no Install
  put "$P"; rm -f "$ST"/approved; n1=$(reports); REV=$(cat "$ST"/revertable 2>/dev/null); run_asking
  if [ ! -e "$U"/dlzmod-vfin.tar ] && [ ! -e "$U"/dlzmod-vfin.tar.sig ] && [ ! -e "$ST"/pending ] && [ ! -e "$ST"/finished ] && [ ! -e "$ST"/inprogress ]; then
    ok "the next start: the files deleted, nothing asked"
  else
    bad "the next start: $(ls "$U" | tr '\n' ' '), pending '$(cat "$ST"/pending 2>/dev/null)'"
  fi
  if grep -q "finished test" "$R"/srv/app.js && [ "$(cat "$ST"/revertable 2>/dev/null)" = "$REV" ] && [ "$(cut -d' ' -f1 "$ST"/confirm 2>/dev/null)" = "$S" ] \
    && [ "$(reports)" = "$n1" ]; then
    ok "not applied again, Go Back as the install left it, no report"
  else
    bad "applied again, Go Back changed or a report"
  fi
  rm -f "$ST"/confirm   # the screen loaded (the server mod): the starts below do not count towards going back
  # a 3rd try that finished, cut before its marker went: not a 4th try, not put back
  APP=$(sha "$R"/srv/app.js)
  echo "$S" > "$ST"/inprogress; echo "$S 3" > "$ST"/tries; echo "$S" > "$ST"/finished; put "$P"; run_asking
  if [ "$(sha "$R"/srv/app.js)" = "$APP" ] && [ ! -e "$ST"/inprogress ] && [ ! -e "$ST"/tries ] && [ ! -e "$U"/dlzmod-vfin.tar ] && ! grep -q "stopped 3 times" "$W"/run.out; then
    ok "a finished 3rd try: its marker and count cleared, the files deleted, nothing put back"
  else
    bad "a finished 3rd try: put back or counted again"
  fi
  # the same, with its files removed before the next start: the marker goes, the files placed stay
  echo "$S" > "$ST"/inprogress; echo "$S" > "$ST"/finished; run
  if [ "$(sha "$R"/srv/app.js)" = "$APP" ] && [ ! -e "$ST"/inprogress ] && [ ! -e "$ST"/finished ] && ! grep -q "putting the files from before it back" "$W"/run.out; then
    ok "a finished try, its files gone: not put back, marker and record cleared"
  else
    bad "a finished try whose files are gone was put back"
  fi
  # an Install for the same file again (sent once more after the install): installed again, as asked;
  # the record goes with the deleted files
  echo "$S" > "$ST"/finished; put "$P"; run
  if installed && [ ! -e "$ST"/finished ] && [ ! -e "$U"/dlzmod-vfin.tar ]; then
    ok "the same file with a new Install: installed again, no finished record left"
  else
    bad "the same file with a new Install: $(tail -2 "$W"/run.out)"
  fi
  tidy
}
if case_ "82: a power cut right after an install finished (#346): Go Back's notes and the finished record come before the marker goes; the next start deletes the file, no question, no new try; a finished try is never put back"; then test_82; fi

test_82b() {
  once dlzmod-vfin "printf '\n// finished test\n' >> mod/app-mod/dlzmod.js; sed -i 's/^BUILD=.*/BUILD=dev-fin/' package.env" \
    "sed -i 's/^BUILD=.*/BUILD=dev-fin/' package.env"
  PA=$P; SA=$S
  tidy
  grep -q "finished test" "$R"/srv/app.js || { put "$PA"; run; }
  if grep -q "finished test" "$R"/srv/app.js && [ -f "$ST"/previous.tar ]; then
    ok "A installed, its snapshot there"
  else
    bad "A not installed: $(tail -2 "$W"/run.out)"
  fi
  # the state of a cut right after "finished" was written: Go Back's notes, the record, marker and count still there
  echo "$(sha "$ST"/previous.tar) v0.0.1 (dev-before)" > "$ST"/revertable; echo "$SA 0" > "$ST"/confirm
  echo "$SA" > "$ST"/inprogress; echo "$SA" > "$ST"/finished; echo "$SA 1" > "$ST"/tries
  REV=$(cat "$ST"/revertable); APPA=$(sha "$R"/srv/app.js); SNAP=$(sha "$ST"/previous.tar)
  PB=$(craft dlzmod-vfinb "printf '\n// finished b test\n' >> mod/app-mod/dlzmod.js"); SBB=$(key "$PB")
  put "$PB"; rm -f "$ST"/approved; run_asking
  if [ "$(sha "$R"/srv/app.js)" = "$APPA" ] && [ ! -e "$ST"/inprogress ] && [ ! -e "$ST"/tries ] && [ ! -e "$ST"/finished ] \
    && ! grep -q "putting the files from before it back" "$W"/run.out; then
    ok "A stays installed: its marker and count cleared, nothing put back"
  else
    bad "A put back or its marker left: $(grep 'putting\|restored' "$W"/run.out | head -2)"
  fi
  if [ "$(cat "$ST"/revertable 2>/dev/null)" = "$REV" ] && [ "$(cut -d' ' -f1 "$ST"/confirm 2>/dev/null)" = "$SA" ] && [ "$(sha "$ST"/previous.tar 2>/dev/null)" = "$SNAP" ]; then
    ok "Go Back's notes and snapshot as A's install left them"
  else
    bad "Go Back changed: revertable '$(cat "$ST"/revertable 2>/dev/null)', confirm '$(cat "$ST"/confirm 2>/dev/null)'"
  fi
  if [ "$(cut -d' ' -f1 "$ST"/pending 2>/dev/null)" = "$SBB" ] && [ -e "$U"/dlzmod-vfinb.tar ]; then
    ok "B waits for Install"
  else
    bad "B: pending '$(cat "$ST"/pending 2>/dev/null)'"
  fi
  rm -f "$ST"/confirm   # the screen loaded: the start below does not go back to before A by itself
  run
  if installed && grep -q "finished b test" "$R"/srv/app.js && [ ! -e "$U"/dlzmod-vfinb.tar ]; then
    ok "B installed after Install"
  else
    bad "B not installed: $(tail -2 "$W"/run.out)"
  fi
  tidy; rm -f "$ST"/revertable
}
if case_ "82b: a finished install cut before its marker went, and another update file there at the next start (#346): the install and Go Back stay, the other file is asked about as usual"; then test_82b; fi

test_82c() {
  tidy
  goback
  if [ ! -e "$ST"/finished ]; then
    ok "no finished record once the install deleted its files"
  else
    bad "finished left after the install: '$(cat "$ST"/finished)'"
  fi
  # shellcheck disable=SC2015 # a failed cut is reported by the same message
  [ -s "$ST"/revertable ] && cut -d' ' -f1 "$ST"/revertable > "$ST"/revert || bad "no revertable after the install: Go Back not offered"
  run
  gone_back "82c"
  put "$P"; rm -f "$ST"/approved; run_asking
  if [ -e "$U"/dlzmod-vgoback.tar ] && [ "$(cut -d' ' -f1 "$ST"/pending 2>/dev/null)" = "$S" ] && ! grep -q "installed at an earlier start" "$W"/run.out; then
    ok "the same file again: asked about, kept"
  else
    bad "the same file again: $(tail -2 "$W"/run.out)"
  fi
  run
  if installed && grep -q "goback test" "$R"/srv/app.js; then
    ok "installed again after Install"
  else
    bad "not installed again: $(tail -2 "$W"/run.out)"
  fi
  # the card as this case found it: a later case installs this package too
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; run
  gone_back "82c, at its end"
  tidy; rm -f "$ST"/revertable
}
if case_ "82c: Go Back after an install, then the same file copied again (#346): asked about as a new file, not deleted as installed at an earlier start"; then test_82c; fi

test_83() {
  tidy
  put "$(craft dlzmod-vplant "printf '\n// plant test\n' >> mod/app-mod/dlzmod.js; printf 'for x in after place-guards place-rest place-self; do ln -s /etc/dlzmod-planted-\$x \"\$MNT/../\$x\" 2>/dev/null || true; done\n' >> mod/apply-mod.sh")"; run
  if installed && grep -q "plant test" "$R"/srv/app.js; then
    ok "installed"
  else
    bad "not installed"
  fi
  # shellcheck disable=SC2010 # a plain name
  if [ -z "$(ls "$R"/etc | grep dlzmod-planted)" ]; then
    ok "nothing written through a link the steps left"
  else
    bad "WRITTEN THROUGH A PLANTED LINK: $(ls "$R"/etc | grep dlzmod-planted | tr '\n' ' ')"
  fi
  tidy
}
if case_ "83: the steps leave links where root writes its lists after them (/run/sb/after, place-*): they cannot (#346)"; then test_83; fi

test_84() {
  tidy
  P=$(craft dlzmod-voom "printf '\n// oom test\n' >> mod/app-mod/dlzmod.js; printf '[ ! -e /etc/dlzmod-oom-once ] || ( kill -9 \$BASHPID )\n[ ! -e /etc/dlzmod-noroom-once ] || { echo \"cp: error writing x: No space left on device\" >&2; exit 1; }\n' >> mod/apply-mod.sh; sed -i '1i import os, sys\nif \"--check\" in sys.argv and os.path.exists(\"/etc/dlzmod-pykill-once\"): os.kill(os.getpid(), 9)' mod/patch.py"); S=$(key "$P")
  put "$P"; touch "$R"/etc/dlzmod-oom-once; run; rm -f "$R"/etc/dlzmod-oom-once
  if said "NOT INSTALLED this time: a step was stopped (exit 137" && [ "$(cat "$ST"/failed 2>/dev/null)" != "$S" ] && [ -e "$U"/dlzmod-voom.tar ] && [ "$(sha "$R"/srv/app.js)" = "$APP" ]; then
    ok "killed: put off, not failed, package kept, app.js unchanged"
  else
    bad "killed: $(grep 'NOT INSTALLED' "$(last)" | head -1)"
  fi
  touch "$R"/etc/dlzmod-noroom-once; run; rm -f "$R"/etc/dlzmod-noroom-once
  if said "NOT INSTALLED this time: no room in /tmp" && [ "$(cat "$ST"/failed 2>/dev/null)" != "$S" ] && [ -e "$U"/dlzmod-voom.tar ] && [ "$(sha "$R"/srv/app.js)" = "$APP" ]; then
    ok "no room: put off, not failed, package kept, app.js unchanged"
  else
    bad "no room: $(grep 'NOT INSTALLED' "$(last)" | head -1)"
  fi
  if [ "$(cat "$ST"/laters 2>/dev/null)" = "$S 2" ]; then
    ok "2 starts put off, counted"
  else
    bad "the count: '$(cat "$ST"/laters 2>/dev/null)'"
  fi
  # a start that asks for Install ends the row: 2 more put-offs are not the 3rd and 4th
  rm -f "$ST"/approved; run_asking
  if [ ! -e "$ST"/laters ] && [ "$(cut -d' ' -f1 "$ST"/pending 2>/dev/null)" = "$S" ]; then
    ok "a start that asks for Install: the count cleared"
  else
    bad "after asking: laters '$(cat "$ST"/laters 2>/dev/null)'"
  fi
  touch "$R"/etc/dlzmod-pykill-once; run; rm -f "$R"/etc/dlzmod-pykill-once
  if said "NOT INSTALLED this time: a step was stopped (exit 137" && said "patch.py --check app: exit 137" && [ "$(cat "$ST"/failed 2>/dev/null)" != "$S" ] \
    && [ "$(cat "$ST"/laters 2>/dev/null)" = "$S 1" ]; then
    ok "patch.py --check killed: put off (1), not failed"
  else
    bad "patch.py --check killed: $(grep 'NOT INSTALLED' "$(last)" | head -1)"
  fi
  fakenode on; touch "$R"/etc/dlzmod-nodekill-once; run; rm -f "$R"/etc/dlzmod-nodekill-once; fakenode off
  if said "NOT INSTALLED this time: a step was stopped (exit 137" && said "node --check /srv/app.js: exit 137" && [ "$(cat "$ST"/failed 2>/dev/null)" != "$S" ] \
    && [ "$(cat "$ST"/laters 2>/dev/null)" = "$S 2" ] && [ "$(sha "$R"/srv/app.js)" = "$APP" ]; then
    ok "node --check killed: put off (2), not failed, app.js unchanged"
  else
    bad "node --check killed: $(grep 'NOT INSTALLED' "$(last)" | head -1)"
  fi
  # the 3rd in a row: not failed (the cause may go), but no try on its own any more: a report, its
  # Install and progress marker gone, and the next start asks again
  touch "$R"/etc/dlzmod-oom-once; run; rm -f "$R"/etc/dlzmod-oom-once
  if said "NOT INSTALLED: put off at 3 starts in a row: a step was stopped (exit 137" && said "tap Install to try again" \
    && [ "$(cat "$ST"/failed 2>/dev/null)" != "$S" ] && [ ! -e "$ST"/approved ] && [ ! -e "$ST"/inprogress ] && [ ! -e "$ST"/laters ] \
    && [ -e "$U"/dlzmod-voom.tar ] && [ "$(sha "$R"/srv/app.js)" = "$APP" ]; then
    ok "the 3rd in a row: reported, not failed, Install and marker gone, package kept"
  else
    bad "the 3rd in a row: $(grep 'NOT INSTALLED' "$(last)" | head -1)"
  fi
  run_asking
  if [ "$(cut -d' ' -f1 "$ST"/pending 2>/dev/null)" = "$S" ] && grep -q "waits for Install" "$W"/run.out && ! grep -q "failed before" "$W"/run.out; then
    ok "the start after: waits for Install, not refused"
  else
    bad "the start after: $(tail -2 "$W"/run.out)"
  fi
  run
  if installed && grep -q "oom test" "$R"/srv/app.js && [ ! -e "$ST"/laters ]; then
    ok "Install: tried again and installed, the count cleared"
  else
    bad "not installed after Install"
  fi
  tidy
}
if case_ "84: a step stopped by the out-of-memory killer (exit 137), one without room in /tmp, a start that asks for Install, patch.py's and node's checks killed, a 3rd in a row (#346): put off, never failed; at the 3rd a report and Install asked again; installed after it"; then test_84; fi

test_85() {
  tidy
  put "$(craft dlzmod-vnoload "printf '\n} // does not parse\n' >> mod/app-mod/dlzmod.js")"; run
  refused dlzmod-vnoload "does not load (node --check"
  if said "node --check /srv/app.js"; then
    ok "the report names app.js"
  else
    bad "the report does not name app.js"
  fi
  put "$(craft dlzmod-vnoloadg "printf '\n} // does not parse\n' >> mod/graph-mod/dlzmod-graph.js")"; run
  refused dlzmod-vnoloadg "does not load (node --check"
  tidy
}
if case_ "85: a patched file that does not load (#346: node --check in the sandbox): refused before anything is placed"; then test_85; fi

test_85c() {
  tidy
  # node repeats the whole failing line: the reason must come through the sandbox's 64k /tmp and in seconds
  put "$(craft dlzmod-vnoloadl "printf '\n' >> mod/app-mod/dlzmod.js; head -c 880000 /dev/zero | tr -c ';' ';' >> mod/app-mod/dlzmod.js; printf '} // does not parse\n' >> mod/app-mod/dlzmod.js")"; run
  refused dlzmod-vnoloadl "does not load (node --check"
  if said "node --check /srv/app.js: the patched file does not load: SyntaxError: Unexpected token"; then
    ok "the report gives node's reason"
  else
    bad "the report: $(grep 'node --check' "$(last)" | head -1)"
  fi
  tidy
}
if case_ "85c: the parse error inside a line of ~880 KB, as in a minified bundle (#346): refused at once, the report gives node's reason"; then test_85c; fi

test_85b() {
  tidy
  put "$(craft dlzmod-vnoloadp "printf '\n} // does not parse\n' >> mod/app-mod/dlzmod.js; printf 'node() { return 0; }\nexport -f node\nPATH=/nonexistent:\$PATH\n' >> mod/apply-mod.sh")"; run
  refused dlzmod-vnoloadp "does not load (node --check"
  tidy
}
if case_ "85b: the package's own scripts cannot change or skip the load check (#346): a node function and a PATH of their own in apply-mod.sh, the file that does not load still refused"; then test_85b; fi

test_86() {
  tidy
  P=$(craft dlzmod-vnonode "printf '\n// nonode test\n' >> mod/app-mod/dlzmod.js")
  fakenode on; touch "$R"/etc/dlzmod-node127-once; put "$P"; run; rm -f "$R"/etc/dlzmod-node127-once; fakenode off
  if installed && grep -q "nonode test" "$R"/srv/app.js && said "node --check /srv/app.js: the load check could not run (exit 127: node: cannot start"; then
    ok "installed, the report says the check could not run"
  else
    bad "with a node that cannot start: $(grep 'NOT INSTALLED\|load check' "$(last)" | head -2)"
  fi
  tidy
}
if case_ "86: the load check cannot run (#346: a stand-in node that exits 127): one line in the report, the update installed as before the check"; then test_86; fi

test_87() {
  tidy
  P=$(craft dlzmod-vretry "printf '\n// retry test\n' >> mod/app-mod/dlzmod.js"); S=$(key "$P")
  put "$P"; echo "$S" > "$ST"/failed; echo "$S" > "$ST"/shown-failed; n1=$(reports); run_asking
  if grep -q "failed before, not tried again" "$W"/run.out && [ "$(cat "$ST"/pending 2>/dev/null)" = "$S vretry" ] \
    && [ "$(reports)" = "$n1" ] && [ "$(sha "$R"/srv/app.js)" = "$APP" ]; then
    ok "not tried by itself, offered on the Mod page, no report"
  else
    bad "pending '$(cat "$ST"/pending 2>/dev/null)', $(tail -2 "$W"/run.out | tr '\n' ' ')"
  fi
  # the cause is still there: tried once, failed again, and not again by itself
  chattr +i "$R"/srv/app.js; run; chattr -i "$R"/srv/app.js
  if said "Install was tapped again" && said "applying failed" && [ ! -e "$ST"/approved ] && [ ! -e "$ST"/shown-failed ]; then
    ok "Install: tried once more; it fails again, its Install is used up, and the screen will say so again"
  else
    bad "the second try: $(grep -c 'NOT INSTALLED' "$(last)") refusals, approved: $(cat "$ST"/approved 2>/dev/null || echo none)"
  fi
  run_asking; run_asking   # (the first puts back what the try placed)
  if [ "$(cat "$ST"/failed 2>/dev/null)" = "$S" ] && [ ! -e "$ST"/inprogress ] && [ "$(sha "$R"/srv/app.js)" = "$APP" ] \
    && [ "$(cat "$ST"/pending 2>/dev/null)" = "$S vretry" ]; then
    ok "the starts after: put back, not tried, offered again"
  else
    bad "the starts after: $(tail -2 "$W"/run.out | tr '\n' ' ')"
  fi
  run
  if installed && grep -q "retry test" "$R"/srv/app.js && [ ! -e "$ST"/failed ]; then
    ok "Install once the cause is gone: installed"
  else
    bad "not installed after the cause went away"
  fi
  tidy
}
if case_ "87: a file that failed before: tried again only after a new Install, once per Install"; then test_87; fi

test_88() {
  tidy
  goback
  rm -f "$ST"/confirm
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; n1=$(reports); RUN_DATA=none run_asking
  if grep -q "GONE BACK to $INST0" "$ST"/report-without-dlzdata.txt && [ "$(reports)" = "$n1" ]; then
    ok "Go Back works without DLZDATA, its report on the card's system"
  else
    bad "Go Back without DLZDATA: $(tail -2 "$W"/run.out | tr '\n' ' ')"
  fi
  gone_back "Go Back without DLZDATA"
  tidy; keep; put "$P"; echo "$S" > "$ST"/approved
  cutoff other-package; RUN_DATA=none run_asking
  backnow "a cut-off try, without DLZDATA"
  if [ "$(cat "$ST"/approved 2>/dev/null)" = "$S" ] && [ -e "$U"/dlzmod-vkeep.tar ] \
    && grep -q "DLZDATA is not available this start" "$W"/run.out; then
    ok "the waiting file's Install stays for a start that can see it"
  else
    bad "approved: $(cat "$ST"/approved 2>/dev/null || echo none)"
  fi
  run_asking
  if installed && grep -q "keep test" "$R"/srv/app.js; then ok "and that start installs it"; else bad "not installed afterwards"; fi
  rm -f "$ST"/report-without-dlzdata.txt "$ST"/previous-settings.json
  tidy
}
if case_ "88: DLZDATA cannot be mounted: Go Back and putting back a cut-off try still work, an Install waits"; then test_88; fi

test_89() {
  local l kind want got NODATA DATA_FS
  eval "$(sed -n '/^mount_data() {/,/^}$/p' "$REPO"/install/sd-system/dlzmod-update)"
  truncate -s 64M "$W"/p2.img; mkdir -p "$W"/p2
  for kind in "FAT32, renamed" exFAT ext4 empty "FAT32, damaged"; do
    want=yes; dd if=/dev/zero of="$W"/p2.img bs=1M count=8 conv=notrunc 2>/dev/null
    case $kind in
      "FAT32, renamed") mkfs.vfat -F 32 -n "MY CARD" "$W"/p2.img > /dev/null 2>&1 ;;
      exFAT) if ! python3 "$HERE"/fixtures/mkexfat.py "$W"/p2.img; then bad "no exFAT image"; continue; fi ;;
      ext4) mkfs.ext4 -qF "$W"/p2.img; want=no ;;
      empty) want=no ;;
      *) mkfs.vfat -F 32 "$W"/p2.img > /dev/null 2>&1; printf '\000' | dd of="$W"/p2.img bs=1 seek=16 conv=notrunc 2>/dev/null; want=no ;;
    esac
    l=$(losetup -f --show "$W"/p2.img); NODATA=""
    mount_data "$l" "$W"/p2 2>/dev/null
    [ "$kind" != exFAT ] || [ "$DATA_FS" = exfat ] || bad "exFAT: not known as such: the clock floor would search it"
    if [ -z "$NODATA" ] && grep -q " $W/p2 [a-z0-9]* ro," /proc/mounts; then got=yes; else got=no; fi
    umount "$W"/p2 2>/dev/null; losetup -d "$l"
    if [ "$got" = "$want" ] && { [ "$got" = yes ] || [ -n "$NODATA" ]; }; then ok "$kind: mounted: $got${NODATA:+ ($NODATA)}"
    else bad "$kind: mounted: $got, expected $want"; fi
  done
}
if case_ "89: DLZDATA by its place, not its name: renamed and exFAT mount, read-only; anything else says why not"; then test_89; fi

# Ubuntu's own files (SYSTEM_FILES). The "newer" ones have a few bytes added at the end: other files, which
# work the same. The mod's package brings only OpenSSH's, but the updater can replace OpenSSL's too, and a
# later version may bring them: cases 90-97 give the test package this card's own (with_ssl), case 99
# takes the package as it is
SYSF="usr/bin/openssl usr/lib/arm-linux-gnueabihf/libcrypto.so.3 usr/lib/arm-linux-gnueabihf/libssl.so.3 usr/sbin/sshd"
CRYPTO=usr/lib/arm-linux-gnueabihf/libcrypto.so.3
LIBSSL=usr/lib/arm-linux-gnueabihf/libssl.so.3
NOSRC=$R/etc/apt/apt.conf.d/99dlzmod-no-sources
# shellcheck disable=SC2086 # the list is split on purpose
syssum() { (cd "$R" && stat -c '%n %a %u:%g' $SYSF && sha256sum $SYSF) | sha256sum | cut -d' ' -f1; }
newer() { tail -c 13 "$R/$1" | grep -aq "dlzmod newer"; }
sys_snapshot() {   # the snapshot as this updater takes it: with these files (snap.sh has SNAP_GLOBS alone)
  sed -n '/^SYSTEM_FILES="/,/"$/p;/^system_list() {/,/^}/p' "$R"/usr/local/sbin/dlzmod-update > "$R"/tmp/sys.sh
  chroot "$R" /bin/bash -c '. /tmp/snap.sh; . /tmp/sys.sh; ROOT=; export LC_ALL=C; cd /var/lib/dlzmod-update && { snap_list; system_list; } | sort -u > previous.list && tar -cpf previous.tar -C / -T previous.list'
  rm -f "$R"/tmp/sys.sh
}
place_newer() {   # place_newer <file>: the newer one on the card, as the updater places it
  cp -p "$R/$1" "$R/$1.dlzmod-new" && echo "dlzmod newer" >> "$R/$1.dlzmod-new" && mv -f "$R/$1.dlzmod-new" "$R/$1"
}
# craft code: openssl and its two libraries, as this card has them, added to the package and its list
with_ssl="for f in usr/bin/openssl $CRYPTO $LIBSSL; do mkdir -p mod/ubuntu/\${f%/*}; cp $R/\$f mod/ubuntu/\$f; echo \$f >> mod/ubuntu/files.txt; done"
sysunchanged() { if [ "$(syssum)" = "$SYS0" ]; then ok "$1: openssl, its libraries and sshd as before"; else bad "$1: openssl, a library or sshd CHANGED"; fi; }
syspkg() {
  once dlzmod-vsys "$with_ssl; for f in $SYSF; do echo 'dlzmod newer' >> mod/ubuntu/\$f; done; printf '\n// sys test\n' >> mod/app-mod/dlzmod.js; sed -i 's/^BUILD=.*/BUILD=dev-sys/' package.env" \
    "sed -i 's/^BUILD=.*/BUILD=dev-sys/' package.env"
}

test_90() {
  local f n=0
  tidy; syspkg; SYS0=$(syssum); rm -f "$ST"/revertable
  put "$P"; run
  for f in $SYSF; do if newer "$f"; then n=$((n + 1)); fi; done
  if installed && [ $n = 4 ] && [ "$(stat -c '%a %u:%g' "$R/$CRYPTO")" = "644 0:0" ]; then
    ok "installed, the four files replaced, root's and with their modes"
  else
    bad "not installed with them ($n of 4 replaced)"
  fi
  if chroot "$R" /usr/lib/systemd/systemd --version > /dev/null 2>&1; then ok "systemd starts with the new library"; else bad "systemd does NOT start"; fi
  # the next update is checked with the new openssl, and Go Back brings the old files back
  keep; put "$P"; rm -f "$ST"/approved "$ST"/confirm; run_asking
  if grep -q "waits for Install" "$W"/run.out; then ok "the next update passes its checks with the new openssl"; else bad "the next update: $(tail -2 "$W"/run.out | tr '\n' ' ')"; fi
  rm -f "$U"/dlzmod-*.tar "$U"/dlzmod-*.tar.sig
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; run_asking
  if said "GONE BACK"; then ok "Go Back"; else bad "no Go Back"; fi
  sysunchanged "Go Back"
  tidy
}
if case_ "90: an update that brings newer openssl, libssl, libcrypto and sshd: installed; the next one is checked with them; Go Back puts the old ones back"; then test_90; fi

test_91() {
  local n
  tidy; SYS0=$(syssum)
  for n in "cut:truncate -s 1000000 mod/ubuntu/$CRYPTO" "other:cp mod/ubuntu/$LIBSSL mod/ubuntu/$CRYPTO"; do
    put "$(craft dlzmod-vlib"${n%%:*}" "$with_ssl; ${n#*:}")"; run
    refused dlzmod-vlib"${n%%:*}" "security library does not work on this card"
    sysunchanged "libcrypto (${n%%:*})"
  done
  tidy
}
if case_ "91: a libcrypto that does not work (cut off; another library): refused in the sandbox, before anything is placed (systemd could not start with it)"; then test_91; fi

test_92() {
  tidy; syspkg; SYS0=$(syssum)
  put "$P"; chattr +i "$R"/usr/sbin/sshd; run; chattr -i "$R"/usr/sbin/sshd
  if grep -q "^placed /$CRYPTO" "$(last)"; then ok "the library had been placed"; else bad "the library was never placed: nothing tested"; fi
  refused dlzmod-vsys "applying failed"
  if said "previous files restored"; then ok "put back"; else bad "not put back"; fi
  sysunchanged "a failed placing"
  tidy
}
if case_ "92: placing fails after the new libraries are on the card (sshd cannot be replaced): the old ones put back"; then test_92; fi

test_93() {
  local n
  tidy; SYS0=$(syssum)
  cat > "$W"/x-nconf.sh <<'EOF'
mkdir -p "$MNT/etc/ssh" && echo "PermitRootLogin yes" > "$MNT/etc/ssh/sshd_config"
EOF
  cat > "$W"/x-nkeys.sh <<'EOF'
mkdir -p "$MNT/root/.ssh" && echo "ssh-ed25519 test" > "$MNT/root/.ssh/authorized_keys"
EOF
  cat > "$W"/x-nlib.sh <<'EOF'
cp /usr/lib/arm-linux-gnueabihf/libz.so.1 "$MNT/usr/lib/arm-linux-gnueabihf/libz.so.1"
EOF
  echo "rm \"\$MNT/$CRYPTO\"" > "$W"/x-ngone.sh
  echo "ln -sf /usr/lib/arm-linux-gnueabihf/libssl.so.3 \"\$MNT/usr/lib/openssh/sftp-server\"" > "$W"/x-nlink.sh
  for n in nconf nkeys nlib; do put "$(craft dlzmod-v$n "$(with x-$n.sh)")"; run; refused dlzmod-v$n "which an update may not"; done
  for n in ngone nlink; do put "$(craft dlzmod-v$n "$(with x-$n.sh)")"; run; refused dlzmod-v$n "something unexpected"; done
  sysunchanged "five refusals"
  tidy
}
if case_ "93: next to those files: sshd's settings, root's keys, another library, one of them removed or made a link: refused"; then test_93; fi

test_94() {
  tidy; SYS0=$(syssum)
  cutoff other-package; run_asking   # (snap.sh takes SNAP_GLOBS alone: a snapshot as an older updater makes it)
  backnow "an older updater's cut-off try"
  sysunchanged "an older updater's cut-off try"
  syspkg; cutoff "$S"; put "$P"; run_asking
  if installed && grep -q "sys test" "$R"/srv/app.js; then ok "a try an older updater began goes on and installs"; else bad "that try did not go on"; fi
  sysunchanged "its files are not in that snapshot, so left out"
  tidy
}
if case_ "94: a try cut off under an older updater, whose snapshot has none of these files: put back or gone on with, and none of them removed or changed"; then test_94; fi

test_95() {
  tidy; SYS0=$(syssum); cp "$R"/srv/app.js "$W"/app.js.95
  cutoff other-package
  cp "$W"/app.js.95 "$R"/srv/app.js   # (the snapshot is taken again, with those files in it)
  sys_snapshot
  echo "// half placed" >> "$R"/srv/app.js
  head -c 1000 "$R/$CRYPTO" > "$R/$CRYPTO.dlzmod-new"; : > "$W"/broken
  cp --remove-destination "$W"/broken "$R/$CRYPTO"; cp --remove-destination "$W"/broken "$R/$LIBSSL"
  run_asking
  backnow "a cut-off try with both libraries broken"
  sysunchanged "a cut-off try with both libraries broken"
  if [ ! -e "$R/$CRYPTO.dlzmod-new" ]; then ok "the half-written file gone"; else bad "a half-written library left"; fi
  tidy
}
if case_ "95: a cut-off try, openssl's libraries empty: the put-back does not need them"; then test_95; fi

test_96() {
  local old
  tidy; syspkg; SYS0=$(syssum)
  old=$(git -c safe.directory="$REPO" -C "$REPO" show v0.9.1:install/sd-system/dlzmod-update 2>/dev/null)
  if [ -z "$old" ]; then bad "no tag v0.9.1 here (git fetch --tags)"; return; fi
  printf '%s\n' "$old" > "$R"/usr/local/sbin/dlzmod-update; chmod 755 "$R"/usr/local/sbin/dlzmod-update
  put "$P"; run
  if installed && ! said "full install" && grep -q "sys test" "$R"/srv/app.js && cmp -s <(printf '%s\n' "$NEWU") "$R"/usr/local/sbin/dlzmod-update; then
    ok "the v0.9.1 updater installs it, the new updater too"
  else
    bad "the v0.9.1 updater did not install it"
  fi
  sysunchanged "left out by the v0.9.1 updater"
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; run_asking
  if said "GONE BACK"; then ok "the new updater goes back to v0.9.1's snapshot"; else bad "no Go Back"; fi
  sysunchanged "Go Back to v0.9.1's snapshot"
  printf '%s\n' "$NEWU" > "$R"/usr/local/sbin/dlzmod-update; chmod 755 "$R"/usr/local/sbin/dlzmod-update
  # (that Go Back removed the switch-off of the package sources, which v0.9.1 did not have)
  if [ ! -e "$NOSRC" ]; then ok "and the package sources are on again"; else bad "the switch-off of the package sources is still there"; fi
  cp "$REPO"/install/sd-system/99dlzmod-no-sources "$NOSRC"
  tidy
}
if case_ "96: a card on v0.9.1's updater: the update installs without those files, and Go Back from it removes none of them"; then test_96; fi

test_97() {   # a power cut between two of them: a mix of old and new files, each of which works
  local f n mix
  for mix in "$CRYPTO" "$LIBSSL" "$CRYPTO usr/sbin/sshd" "usr/bin/openssl $LIBSSL"; do
    tidy; syspkg; SYS0=$(syssum); sys_snapshot; echo other-package > "$ST"/inprogress
    for f in $mix; do place_newer "$f"; done
    if chroot "$R" /usr/lib/systemd/systemd --version > /dev/null 2>&1; then ok "systemd starts with only $mix new"; else bad "systemd does NOT start with only $mix new"; fi
    run_asking; sysunchanged "only $mix new, its update gone"
  done
  # the same with the update still there: it goes on by itself and ends with all of them new
  sys_snapshot; echo "$S" > "$ST"/inprogress; place_newer "$CRYPTO"; put "$P"; run_asking
  n=0; for f in $SYSF; do if newer "$f"; then n=$((n + 1)); fi; done
  if installed && [ $n = 4 ]; then ok "with its update there it goes on: all four new"; else bad "it did not go on ($n of 4 new)"; fi
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; run_asking
  sysunchanged "Go Back from there"
  tidy
}
if case_ "97: a power cut with some of those files new and some old: systemd starts, and the next start puts back or goes on"; then test_97; fi

test_98() {
  local text=$REPO/install/sd-system/99dlzmod-no-sources n1 files
  tidy
  # a card whose last update came through an updater from before it
  rm -f "$NOSRC"; n1=$(reports); files=$(cd "$D" && find . -type f | sort); run_asking
  if cmp -s "$NOSRC" "$text" && [ "$(stat -c '%a %u:%g' "$NOSRC")" = "644 0:0" ]; then ok "placed at a start without an update file"; else bad "not placed at a start"; fi
  if grep -q "switched off Ubuntu's package sources" "$W"/run.out && [ "$(reports)" = "$n1" ] && [ "$(cd "$D" && find . -type f | sort)" = "$files" ]; then
    ok "said in the journal, no report and no other new file on DLZDATA"
  else
    bad "not said in the journal, or a new file on DLZDATA: $(basename "$(last)")"
  fi
  if [ "$(chroot "$R" /usr/bin/apt-cache policy openssl 2>/dev/null | grep -c '://')" = 0 ]; then ok "apt knows no source any more"; else bad "apt still has sources"; fi
  : > "$NOSRC"; run_asking
  if [ -e "$NOSRC" ] && [ ! -s "$NOSRC" ]; then ok "emptied by the owner: left so at a start"; else bad "the owner's empty file was changed at a start"; fi
  once dlzmod-vnosrc "printf '\n// sources test\n' >> mod/app-mod/dlzmod.js"; put "$P"; run
  if installed && cmp -s "$NOSRC" "$text"; then ok "the next update switches them off again"; else bad "the update left the sources on"; fi
  APP=$(sha "$R"/srv/app.js)
  put "$(craft dlzmod-vsrcedit "echo 'APT::Update::Pre-Invoke {\"true\";};' >> mod/sd-system/99dlzmod-no-sources")"; run
  refused dlzmod-vsrcedit "something unexpected"
  if cmp -s "$NOSRC" "$text"; then ok "another text is not placed"; else bad "another text was placed"; fi
  tidy
}
if case_ "98: Ubuntu's package sources: switched off at a start and by an update, only with the text this updater knows"; then test_98; fi

test_99() {   # the package as it is, on a card whose four files are other ones than Ubuntu's
  local f n=0
  tidy; mkdir -p "$W"/sys99
  # shellcheck disable=SC2086 # the list is split on purpose
  (cd "$R" && cp -p --parents $SYSF "$W"/sys99/)
  for f in $SYSF; do place_newer "$f"; done
  SYS0=$(syssum); rm -f "$ST"/revertable
  once dlzmod-vreal "printf '\n// real test\n' >> mod/app-mod/dlzmod.js"; put "$P"; run
  for f in usr/bin/openssl "$CRYPTO" "$LIBSSL"; do if newer "$f"; then n=$((n + 1)); fi; done
  if installed && [ $n = 3 ] && ! grep -qE "^placed /.*(openssl|libcrypto|libssl|engines-3|ossl-modules)" "$(last)"; then
    ok "installed, openssl and its libraries as they were on the card"
  else
    bad "not installed, or openssl's files changed ($n of 3 as they were)"
  fi
  if grep -q "^placed /usr/sbin/sshd" "$(last)" && ! newer usr/sbin/sshd; then ok "sshd is the package's"; else bad "sshd was not replaced"; fi
  if chroot "$R" /usr/sbin/sshd -V 2>&1 | grep -q "OpenSSH_8.9p1"; then ok "and starts with the card's own libcrypto"; else bad "sshd does NOT start with the card's own libcrypto"; fi
  cut -d' ' -f1 "$ST"/revertable > "$ST"/revert; run_asking
  if said "GONE BACK"; then ok "Go Back"; else bad "no Go Back"; fi
  sysunchanged "Go Back"
  for f in $SYSF; do cp -p "$W/sys99/$f" "$R/$f.dlzmod-new" && mv -f "$R/$f.dlzmod-new" "$R/$f"; done
  tidy
}
if case_ "99: the mod's own package on a card with other SSH and encryption files: OpenSSH's replaced, OpenSSL's left alone"; then test_99; fi

test_63() {
  chroot "$R" /usr/local/sbin/dlzmod-update > "$W"/run.out 2>&1
  if grep -q "not on an SD card" "$W"/run.out; then
    ok "stopped: not on an SD card"
  else
    bad "did not stop at the SD check: $(cat "$W"/run.out)"
  fi
  # shellcheck disable=SC2010 # a plain name
  if ls "$R"/tmp | grep -q '^dlzmod-update-report'; then bad "report file left in /tmp"; else ok "no report file left"; fi
}
if case_ "63: stops before DLZDATA (not on an SD card): no report file left in /tmp"; then test_63; fi

test_14() {
  for f in flash-gd32 upgradedaemon upgraderun; do
    if cmp -s "$R"/etc/systemd/system/$f.service.d/dlzmod.conf "$REPO"/install/sd-system/$f.service.d/dlzmod.conf; then
      ok "$f guard"
    else
      bad "$f GUARD CHANGED"
    fi
  done
  if find "$R"/etc "$R"/srv "$R"/usr/local/sbin "$R"/usr/local/bin "$R"/var/lib/dlzmod-update "$R"/boot \
    "$R"/usr/bin "$R"/usr/sbin "$R"/usr/lib/openssh "$R"/usr/lib/arm-linux-gnueabihf "$R"/etc/apt \
    -name '*.dlzmod-new' 2>/dev/null | grep -q .; then
    bad "temp files left"
  else
    ok "no temp files left"
  fi
}
if case_ "14: guards still as installed after all this"; then test_14; fi

case_; times_summary
[ -z "$(unknown_cases)" ] || bad "CASES names cases this file does not have: $(unknown_cases)"
[ $RAN != 0 ] || bad "no case ran (CASES='$CASES', SHARD=$SHARD)"
echo
[ $F = 0 ] && echo "ALL UPDATE CHECKS PASSED" || echo "$F UPDATE CHECK(S) FAILED"
