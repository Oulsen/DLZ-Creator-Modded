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
# - asked:   (drop-ins only) evolve-app restarted on request again and again: never a pause
# - giveup:  (drop-ins only) dspserver, Weston and evolve-app crash without end: left off after 4 tries
#   (the mixer: 10), and what needs them with them
# - noscript: (drop-ins only) dlzmod-restart-pace missing: ends as with Mackie's units alone
# - leak...: (drop-ins only) each glesgui leaves 20 MB of the 128 MB for graphics behind until Weston starts anew;
#   Weston up for a few seconds before the first crash (the limit of 30 s as 3 s):
#   leak: 6 crashes; leakoff: the same without the look at the memory (the control: the 7th finds none);
#   leakgiveup: crashes without end; leakweston: the new Weston crashes 3 times; leaknox: it brings no X display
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

# units <stock|mod> <case>: Mackie's units with stand-in programs; for mod the drop-ins, their paths in $W. Each
# drop-in is appended to its unit, which is how systemd reads them: under qemu it does not find the
# *.service.d folders
units() {
  local u
  mkdir -p "$W/units" "$W/sbin" "$W/run-state" "$W/proc/net"
  ln -s /proc/uptime "$W/proc/uptime"
  for u in $UNITS; do
    # a user manager has no login session, tty or other users; the rest of the unit stays
    grep -vE '^(User|PAMName|UtmpIdentifier|TTY[A-Za-z]*|RequiresMountsFor|Conflicts|WorkingDirectory|ExecStart(Pre)?)=' \
      "$DUMP/etc/systemd/system/$u.service" > "$W/units/$u.service"
    printf '[Service]\nExecStart=%s %s\n' "$W/program" "$u" >> "$W/units/$u.service"
  done
  printf '[Unit]\nDescription=stand-in\n' | tee "$W/units/basic.target" "$W/units/sysinit.target" \
    "$W/units/local-fs.target" "$W/units/shutdown.target" > "$W/units/default.target"
  [ "$1" = mod ] || return 0
  # the 45 s pause as 6 s: the pauses themselves are tests/restart-pace.sh's. Its systemctl asks this
  # test's systemd (Mackie's screen units set another XDG_RUNTIME_DIR)
  sed "s#/run}#$W/run-state}#; s#:-/proc}#:-$W/proc}#; s#/sys/kernel/debug/dma_buf/bufinfo}#$W/bufinfo}#; s#\*) wait=45#*) wait=6#; s#wait=15#wait=6#; s#systemctl #env XDG_RUNTIME_DIR=$W/run systemctl --user #" \
    "$REPO/install/sd-system/dlzmod-restart-pace" > "$W/sbin/dlzmod-restart-pace"
  sed "s#^STOCK=.*#STOCK=$W/faderlink#; s#^DIR=.*#DIR=$W/fl#; s#/usr/local/sbin/#$W/sbin/#; s#=/var/lib/dlzmod/#=$W/#; s#^MARK=.*#MARK=$W/mark#" \
    "$REPO/install/sd-system/dlzmod-faderlink" > "$W/sbin/dlzmod-faderlink"
  printf '#!/bin/sh\nexec %s faderlink\n' "$W/program" > "$W/faderlink"
  printf '#!/bin/sh\n' > "$W/sbin/dlzmod-wait-hub"
  chmod +x "$W"/sbin/* "$W/faderlink"
  case $2 in *giveup) sed -i 's/^TRIES=10$/TRIES=4/' "$W/sbin/dlzmod-restart-pace" ;; esac
  case $2 in leak*) sed -i 's/^SHORT=30$/SHORT=3/' "$W/sbin/dlzmod-restart-pace"; echo 20000000 > "$W/leaves" ;; esac
  [ "$2" != leakoff ] || sed -i 's/^HELD_MAX=.*/HELD_MAX=999999999/' "$W/sbin/dlzmod-restart-pace"
  [ "$2" != noscript ] || rm "$W/sbin/dlzmod-restart-pace"
  for u in faderlink dspserver $SCREEN evolve-node evolve-app; do
    # (dspserver's LD_PRELOAD is an ARM library: not for the stand-in)
    grep -vE '^Environment=LD_PRELOAD' "$REPO/install/sd-system/$u.service.d/dlzmod.conf" |
      sed "s#/usr/local/sbin/#$W/sbin/#g" >> "$W/units/$u.service"
  done
}

case_() {   # case_ <case, above> <seconds>: what crashes how often, then what is left
  : > "$W/ev"
  case $1 in
    screen) echo 6 > "$W/crash-glesgui" ;;
    weston) echo 6 > "$W/crash-weston-mackie" ;;
    fader) echo 6 > "$W/crash-faderlink" ;;
    noscript) echo 99 > "$W/crash-glesgui" ;;
    giveup) echo 99 | tee "$W/crash-dspserver" "$W/crash-weston-mackie" > "$W/crash-evolve-app" ;;
    stop) echo 99 | tee "$W/crash-faderlink" > "$W/crash-glesgui" ;;
    leak | leakoff) echo 6 > "$W/crash-glesgui" ;;
    leakgiveup) echo 99 > "$W/crash-glesgui" ;;
    leakweston | leaknox) echo 2 > "$W/crash-glesgui" ;;
  esac
  case $1 in leak*)
    sc start weston-mackie
    sleep 4
    [ "$1" != leakweston ] || echo 3 > "$W/crash-weston-mackie"
    [ "$1" != leaknox ] || touch "$W/no-display"
    ;;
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
  if [ "$1" = asked ]; then
    # (slower than systemd's limit of 5 in 10 s, which counts these too)
    SECONDS=0
    for _ in 1 2 3 4 5 6; do sc restart evolve-app; sleep 2.2; done
    [ "$SECONDS" -le 18 ] && echo "asked 6 times: evolve-app $(state evolve-app) $(starts evolve-app)"
  fi
  if [ "$1" = stop ]; then
    SECONDS=0
    sc stop glesgui faderlink
    [ "$SECONDS" -le 1 ] && echo "stopped at once: $(state glesgui) $(state faderlink)"
  fi
  local u
  for u in $UNITS; do echo "$u: $(state "$u") $(starts "$u")"; done
  # what the message on the screen would be made from: the crashes, by service
  echo "noted: $(cut -d' ' -f1 "$W/run-state/dlzmod-crashes" 2> /dev/null | sort | uniq -c | awk '{ printf "%s %s ", $2, $1 }')"
  echo "glesgui without memory: $(starts glesgui-stuck), without a display: $(starts glesgui-blind)"
}

if [ "${1:-}" = inside ]; then
  W=$2
  export W XDG_RUNTIME_DIR=$W/run SYSTEMD_UNIT_PATH=$W/units DBUS_SESSION_BUS_ADDRESS=unix:path=/nonexistent
  mkdir -p "$W/run"
  # a program: notes its start; crashes while its count lasts, else runs (the flash steps end). Weston
  # frees the graphics memory and brings the X display (gone with its end), glesgui takes memory and
  # leaves it taken
  cat > "$W/program" <<P
#!/bin/sh
echo "\$1" >> $W/ev
holds() { echo "\$1" > $W/held; echo "Total 9 objects, \$1 bytes" > $W/bufinfo; }
case \$1 in
  flash-*|upgraderun) exit 0 ;;
  weston-mackie) : > $W/proc/net/unix; holds 2500000 ;;
  glesgui)
    [ -s $W/proc/net/unix ] || echo glesgui-blind >> $W/ev
    holds \$((\$(cat $W/held) + \$(cat $W/leaves 2> /dev/null || echo 0)))
    [ "\$(cat $W/held)" -le 134217728 ] || echo glesgui-stuck >> $W/ev
    ;;
esac
n=\$(cat $W/crash-\$1 2> /dev/null || echo 0)
if [ "\$n" -gt 0 ]; then echo \$((n - 1)) > $W/crash-\$1; sleep 0.2; kill -SEGV \$\$; fi
[ "\$1" = weston-mackie ] || exec sleep 600
# (no rm: systemd's TERM reaches a program started here too)
trap ': > $W/proc/net/unix; exit 0' TERM
sleep 0.5
[ -e $W/no-display ] || echo '0: 00000002 00000000 00010000 0001 01 1 @/tmp/.X11-unix/X0' > $W/proc/net/unix
sleep 600 &
wait
: > $W/proc/net/unix   # (its sleep got the TERM first)
P
  chmod +x "$W/program"
  units "$3" "$4"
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
run mod asked 4
run mod giveup 28
run mod noscript 8
run mod leak 34
run mod leakoff 34
run mod leakgiveup 24
run mod leakweston 14
run mod leaknox 18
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
echo "== asked for"
has mod-asked 'asked 6 times: evolve-app active 7' "a restart on request never waits"
echo "== noted for the message on the screen: crashes only, under the name of what crashed"
has mod-asked 'noted: ' "restarts on request: nothing"
has mod-stop 'noted: faderlink 2 glesgui 2 ' "stopped in the pause after the third crash: not that one"
has mod-screen 'noted: glesgui 6 ' "each crash of glesgui, once"
has mod-weston 'noted: weston-mackie 6 ' "Weston's, not the glesgui that starts again with it"
has mod-fader 'noted: faderlink 6 ' "faderlink's, not the dspserver that starts again with it"
has mod-audio 'noted: dspserver 1 faderlink 1 ' "one of dspserver, then one of faderlink"
has mod-giveup 'noted: dspserver 4 evolve-app 4 weston-mackie 4 ' "each start after a crash, not the crash that leaves it off"
has mod-leakweston 'noted: glesgui 2 weston-mackie 3 ' "not the Weston that starts anew for glesgui"
echo "== crashes without end"
for u in dspserver weston-mackie evolve-app; do has mod-giveup "$u: inactive 5" "$u is left off after its tries"; done
has mod-giveup 'glesgui: inactive [1-9]' "and glesgui with Weston"
has mod-giveup 'faderlink: active 1' "faderlink runs on"
has mod-noscript 'glesgui: failed 5' "without the script: given up after 5 starts, as on stock"
echo "== glesgui leaves graphics memory behind at each crash"
has mod-leakoff 'glesgui without memory: [1-9][0-9]*, .*' "Weston never started anew: glesgui ends up without"
has mod-leakoff 'weston-mackie: active 1' "(one Weston)"
has mod-leak 'glesgui without memory: 0, without a display: 0' "Weston started anew: always memory and a display"
has mod-leak 'glesgui: active 7' "glesgui runs after its 6 crashes"
has mod-leak 'weston-mackie: active [2-4]' "Weston started anew a few times, not at each crash"
has mod-leak 'dspserver: active 1' "dspserver runs on"
has mod-leakgiveup 'glesgui: inactive 5' "glesgui is still left off after its tries"
has mod-leakgiveup 'weston-mackie: active [2-9]' "though Weston started anew in between"
has mod-leakweston 'weston-mackie: active 5' "the new Weston crashes 3 times: runs in the end"
has mod-leakweston 'glesgui: active 3' "and glesgui once it does"
has mod-leakweston 'glesgui without memory: 0, without a display: 0' "not before its display is there"
has mod-leaknox 'glesgui: active 3' "a new Weston without a display: glesgui starts anyway"
has mod-leaknox 'glesgui without memory: 0, without a display: 1' "(without one)"
echo "== nothing flashed or updated again"
for f in "$T"/*.out; do
  n=${f##*/}
  has "${n%.out}" 'flash-gd32: active 1' "${n%.out}: flash-gd32 once"
  has "${n%.out}" 'flash-fpga: active 1' "${n%.out}: flash-fpga once"
  has "${n%.out}" 'upgradedaemon: active 1' "${n%.out}: upgradedaemon once"
  has "${n%.out}" 'upgraderun: inactive 0' "${n%.out}: upgraderun never"
done

if [ "$F" = 0 ]; then echo "ALL OK"; else echo "$F FAILED"; exit 1; fi
