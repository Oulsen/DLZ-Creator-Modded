#!/bin/bash
# Crashes of the mixer services under the mixer's own systemd (249, from the dump, under qemu, as a
# user manager in a folder of its own): Mackie's unit files from the dump with the mod's drop-ins as they
# ship; only the programs are stand-ins. No card, no mixer; the dump is only read. About a minute.
# Each case once with Mackie's units alone (the control: it shows what the drop-ins change) and once
# with the drop-ins:
# - screen:  glesgui crashes 6 times in a row, then runs
# - weston:  the same for Weston, which glesgui needs
# - fader:   the same for faderlink, which dspserver needs
# - audio:   one crash of dspserver, one of faderlink
# - stop:    (drop-ins only) glesgui and faderlink stopped in a pause, as a restart of the mixer does
# and in every one: flash-gd32, flash-fpga, upgradedaemon and upgraderun ran once at most.
# Needs: WSL (Ubuntu, systemd as pid 1), root, qemu-arm, the dump at /mnt/dlz (install/mount-ro.sh).
# Usage: bash tests/crash-restart.sh (from anywhere)
set -uo pipefail

REPO=$(cd "$(dirname "$0")/.." && pwd)
DUMP=${DUMP:-/mnt/dlz}
UNITS="flash-gd32 flash-fpga faderlink dspserver weston-mackie glesgui evolve-node evolve-app upgradedaemon upgraderun"
SCREEN="weston-mackie glesgui"

# --- inside the unit systemd-run makes (its own cgroup, which the test's systemd needs)
sc() { systemctl --user "$@"; }
starts() { grep -cx "$1" "$W/ev"; }
state() { sc show "$1" -p ActiveState --value; }

# units <stock|mod>: Mackie's units with stand-in programs; for mod the drop-ins, their paths in $W. Each
# drop-in is appended to its unit, which is how systemd reads them: under qemu it does not find the
# *.service.d folders
units() {
  local u
  mkdir -p "$W/units" "$W/sbin" "$W/run-state" "$W/proc"
  for u in $UNITS; do
    # a user manager has no login session, tty or other users; the rest of the unit stays
    grep -vE '^(User|PAMName|UtmpIdentifier|TTY[A-Za-z]*|RequiresMountsFor|Conflicts|WorkingDirectory|ExecStart(Pre)?)=' \
      "$DUMP/etc/systemd/system/$u.service" > "$W/units/$u.service"
    printf '[Service]\nExecStart=%s %s\n' "$W/program" "$u" >> "$W/units/$u.service"
  done
  printf '[Unit]\nDescription=stand-in\n' | tee "$W/units/basic.target" "$W/units/sysinit.target" \
    "$W/units/local-fs.target" "$W/units/shutdown.target" > "$W/units/default.target"
  [ "$1" = mod ] || return 0
  # the 45 s pause as 6 s: the pauses themselves are tests/restart-pace.sh's
  sed "s#/run}#$W/run-state}#; s#\*) wait=45#*) wait=6#; s#wait=15#wait=6#" \
    "$REPO/install/sd-system/dlzmod-restart-pace" > "$W/sbin/dlzmod-restart-pace"
  sed "s#^STOCK=.*#STOCK=$W/faderlink#; s#^DIR=.*#DIR=$W/fl#; s#/usr/local/sbin/#$W/sbin/#; s#=/var/lib/dlzmod/#=$W/#; s#^MARK=.*#MARK=$W/mark#" \
    "$REPO/install/sd-system/dlzmod-faderlink" > "$W/sbin/dlzmod-faderlink"
  printf '#!/bin/sh\nexec %s faderlink\n' "$W/program" > "$W/faderlink"
  printf '#!/bin/sh\n' > "$W/sbin/dlzmod-wait-hub"
  chmod +x "$W"/sbin/* "$W/faderlink"
  for u in faderlink dspserver $SCREEN evolve-node evolve-app; do
    # (dspserver's LD_PRELOAD is an ARM library: not for the stand-in)
    grep -vE '^Environment=LD_PRELOAD' "$REPO/install/sd-system/$u.service.d/dlzmod.conf" |
      sed "s#/usr/local/sbin/#$W/sbin/#g" >> "$W/units/$u.service"
  done
}

case_() {   # case_ <screen|weston|fader|audio|stop> <seconds>: what crashes how often, then what is left
  : > "$W/ev"
  case $1 in
    screen) echo 6 > "$W/crash-glesgui" ;;
    weston) echo 6 > "$W/crash-weston-mackie" ;;
    fader) echo 6 > "$W/crash-faderlink" ;;
    stop) echo 99 | tee "$W/crash-faderlink" > "$W/crash-glesgui" ;;
  esac
  sc start --no-block faderlink dspserver $SCREEN evolve-node evolve-app upgradedaemon
  sleep "$2"
  if [ "$1" = audio ]; then
    sc kill -s SEGV dspserver
    sleep 2
    echo "after dspserver: dspserver $(starts dspserver) faderlink $(starts faderlink)"
    sc kill -s SEGV --kill-who=main faderlink
    sleep 2
    echo "after faderlink: dspserver $(starts dspserver) faderlink $(starts faderlink)"
  fi
  if [ "$1" = stop ]; then
    SECONDS=0
    sc stop glesgui faderlink
    [ "$SECONDS" -le 1 ] && echo "stopped at once: $(state glesgui) $(state faderlink)"
  fi
  local u
  for u in $UNITS; do echo "$u: $(state "$u") $(starts "$u")"; done
}

if [ "${1:-}" = inside ]; then
  W=$2
  export W XDG_RUNTIME_DIR=$W/run SYSTEMD_UNIT_PATH=$W/units DBUS_SESSION_BUS_ADDRESS=unix:path=/nonexistent
  mkdir -p "$W/run"
  # a program: notes its start; crashes while its count lasts, else runs (the flash steps end)
  cat > "$W/program" <<P
#!/bin/sh
echo "\$1" >> $W/ev
case \$1 in flash-*|upgraderun) exit 0 ;; esac
n=\$(cat $W/crash-\$1 2> /dev/null || echo 0)
if [ "\$n" -gt 0 ]; then echo \$((n - 1)) > $W/crash-\$1; sleep 0.2; kill -SEGV \$\$; fi
exec sleep 600
P
  chmod +x "$W/program"
  units "$3"
  L=$DUMP/usr/lib/arm-linux-gnueabihf
  qemu-arm -L "$DUMP" -E LD_LIBRARY_PATH="$L:$DUMP/usr/lib/systemd" "$DUMP/usr/lib/systemd/systemd" \
    --user --log-target=console > "$W/log" 2>&1 &
  for _ in $(seq 50); do [ -S "$W/run/systemd/private" ] && break; sleep 0.2; done
  [ -S "$W/run/systemd/private" ] || { echo "the dump's systemd did not start"; tail -n 5 "$W/log"; exit 1; }
  case_ "$4" "$5"
  exit 0
fi

# --- the test
[ "$(id -u)" = 0 ] || { echo "needs root"; exit 2; }
[ -f "$DUMP/usr/lib/systemd/systemd" ] || { echo "no dump at $DUMP: wsl -d Ubuntu -u root -e bash install/mount-ro.sh"; exit 2; }
command -v qemu-arm > /dev/null && command -v systemd-run > /dev/null || { echo "needs qemu-arm and systemd-run"; exit 2; }
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
F=0
ok() { echo "  ok: $*"; }
bad() { echo "  FAIL: $*"; F=$((F + 1)); }
# run <stock|mod> <case> <seconds>, in the background: the answers in $T/<stock|mod>-<case>.out
run() {
  local d=$T/$1-$2
  mkdir "$d"
  systemd-run -q --collect --wait --pipe -p Delegate=yes -p TimeoutStopSec=2 -E DUMP="$DUMP" \
    bash "$REPO/tests/crash-restart.sh" inside "$d" "$@" > "$d.out" 2>&1 &
}
# has <stock|mod>-<case> <line> <what it means>
has() { if grep -qxE -- "$2" "$T/$1.out"; then ok "$3"; else bad "$3 (no line '$2' in $1: $(tr '\n' ';' < "$T/$1.out" | tail -c 600))"; fi; }

for m in stock mod; do
  run $m screen 30
  run $m weston 30
  run $m fader 30
  run $m audio 4
done
run mod stop 4
wait

echo "== glesgui crashes 6 times"
has stock-screen 'glesgui: failed 5' "Mackie's units alone: given up after 5 starts"
has mod-screen 'glesgui: active 7' "with the drop-ins: runs at the 7th start"
has mod-screen 'dspserver: active 1' "dspserver runs on"
echo "== Weston crashes 6 times"
has stock-weston 'weston-mackie: failed 5' "Mackie's units alone: given up"
has stock-weston 'glesgui: inactive [1-9]' "and glesgui stays off with it"
has mod-weston 'weston-mackie: active 7' "with the drop-ins: Weston runs"
has mod-weston 'glesgui: active [0-9]+' "and glesgui"
echo "== faderlink crashes 6 times"
has stock-fader 'faderlink: failed 5' "Mackie's units alone: given up"
has stock-fader 'dspserver: inactive [1-9]' "and dspserver stays off with it"
has mod-fader 'faderlink: active 7' "with the drop-ins: faderlink runs"
has mod-fader 'dspserver: active [0-9]+' "and dspserver"
echo "== one crash"
for m in stock mod; do
  has $m-audio 'after dspserver: dspserver 2 faderlink 1' "$m: dspserver starts again alone"
  has $m-audio 'after faderlink: dspserver 3 faderlink 2' "$m: faderlink takes dspserver with it"
done
echo "== stopped in a pause"
has mod-stop 'stopped at once: inactive inactive' "neither holds a restart of the mixer up"
echo "== nothing flashed or updated again"
for f in "$T"/*.out; do
  n=${f##*/}
  has "${n%.out}" 'flash-gd32: active 1' "${n%.out}: flash-gd32 once"
  has "${n%.out}" 'flash-fpga: active 1' "${n%.out}: flash-fpga once"
  has "${n%.out}" 'upgradedaemon: active 1' "${n%.out}: upgradedaemon once"
  has "${n%.out}" 'upgraderun: inactive 0' "${n%.out}: upgraderun never"
done

if [ "$F" = 0 ]; then echo "ALL OK"; else echo "$F FAILED"; exit 1; fi
