#!/bin/bash
# How soon a crashed mixer service starts again (install/sd-system/dlzmod-restart-pace) without a card,
# in seconds: no root, no dump (also on GitHub). Stand-ins for sleep, killall and
# systemctl; a pretend /proc and /run.
# - the first start of a power-on: no wait, no word, dspserver not touched
# - crashes in a row: three starts at once, then 5, 15 and 45 s, 45 s from then on, and off after 10
# - a restart that was asked for: at once, and the count starts again
# - a crash after 30 s of running: at once, and the count starts again
# - a graphics service that died: dspserver goes on (glesgui holds it stopped while its graphics start)
# - a state file that cannot be read or written: starts at once
# - what calls it: the five drop-ins, and dlzmod-faderlink; the units that flash call nothing new;
#   systemd's own limit stays (without the script a loop ends as on stock)
# What systemd makes of it: tests/crash-restart.sh (needs the dump).
# Usage: bash tests/restart-pace.sh (from anywhere)
set -uo pipefail

REPO=$(cd "$(dirname "$0")/.." && pwd)
SD=$REPO/install/sd-system
PACE=$SD/dlzmod-restart-pace
T=$(mktemp -d)
export T
trap 'rm -rf "$T"' EXIT
F=0
ok() { echo "  ok: $*"; }
bad() { echo "  FAIL: $*"; F=$((F + 1)); }
is() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (expected '$2', got '$3')"; fi; }

B=$T/bin
mkdir -p "$B" "$T/proc" "$T/run"
# sleep moves the pretend clock on and notes how long
cat > "$B/sleep" <<'S'
#!/bin/sh
echo "$1" >> "$T/slept"
read -r up _ < "$T/proc/uptime"
echo "$((${up%.*} + $1)).00 1.00" > "$T/proc/uptime"
S
cat > "$B/killall" <<'S'
#!/bin/sh
echo "$*" >> "$T/killed"
exit 1
S
# systemctl: how often systemd restarted the unit by itself ($T/nrestarts; missing: no answer), and stops
cat > "$B/systemctl" <<'S'
#!/bin/sh
case $1 in show) cat "$T/nrestarts" ;; *) echo "$*" >> "$T/asked" ;; esac
S
chmod +x "$B"/*

fresh() { rm -rf "$T/run"; mkdir "$T/run"; echo 1 > "$T/nrestarts"; echo "12.34 1.00" > "$T/proc/uptime"; }
# after <seconds>: the clock that much later (the service ran that long)
after() {
  local up
  read -r up _ < "$T/proc/uptime"
  echo "$((${up%.*} + $1)).34 1.00" > "$T/proc/uptime"
}
# start <service>: sets $out, $rc, $slept (0 without a wait), $killed and $asked
start() {
  : > "$T/slept"
  : > "$T/killed"
  : > "$T/asked"
  out=$(PATH=$B:$PATH DLZMOD_PACE_PROC=$T/proc DLZMOD_PACE_RUN=$T/run sh "$PACE" "$@" 2>&1)
  rc=$?
  slept=$(cat "$T/slept")
  slept=${slept:-0}
  killed=$(cat "$T/killed")
  asked=$(cat "$T/asked")
}

echo "== the first start of a power-on"
fresh
start glesgui
is "exit 0" 0 "$rc"
is "no wait" 0 "$slept"
is "says nothing" "" "$out"
is "leaves dspserver alone" "" "$killed"

echo "== a crash a second after each start"
waits=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
  after 1
  start glesgui
  waits="$waits $slept"
done
is "at once twice, then a growing pause" " 0 0 5 15 45 45 45 45 45 45" "$waits"
case $out in *"glesgui stopped after 1 s (10 short runs in a row), starts again in 45 s"*) ok "the log says so" ;; *) bad "log line: $out" ;; esac
start evolve-app
is "each service has its own count" "0 " "$slept $out"

is "still not left off" "" "$asked"
after 1
start glesgui
is "the 11th: left off" "stop --no-block glesgui.service" "$asked"
case $out in *"glesgui stopped 11 times in a row within 30 s, left off until the next power-on"*) ok "the log says so" ;; *) bad "log line: $out" ;; esac

echo "== a restart that was asked for"
echo 0 > "$T/nrestarts"
for _ in 1 2 3 4 5 6; do
  after 1
  start glesgui
  is "at once, no word" "0 " "$slept $out"
done
echo 1 > "$T/nrestarts"
after 1
start glesgui
is "a crash after it: the first of its count" 0 "$slept"
case $out in *"(1 short runs in a row)"*) ok "counted anew" ;; *) bad "log line: $out" ;; esac
rm "$T/nrestarts"
for _ in 1 2; do after 1; start glesgui; done
is "systemd does not answer: taken for a crash" 5 "$slept"
echo 1 > "$T/nrestarts"

echo "== a run of 30 s"
for _ in 1 2 3; do after 1; start glesgui; done
after 29
start glesgui
is "29 s: still a short run" 45 "$slept"
after 30
start glesgui
is "30 s: at once" 0 "$slept"
case $out in *"(0 short runs in a row)"*) ok "counted anew" ;; *) bad "log line: $out" ;; esac

echo "== dspserver goes on"
for u in glesgui weston-mackie evolve-node evolve-app dspserver faderlink; do
  fresh
  start "$u"
  after 1
  start "$u"
  case $u in
    glesgui | weston-mackie) is "after $u" "-CONT /usr/local/bin/dspserver" "$killed" ;;
    *) is "not signalled after $u" "" "$killed" ;;
  esac
done

echo "== a state file it cannot use"
for text in "" "x" "3" "3 -5" "3 4x"; do
  fresh
  printf '%s\n' "$text" > "$T/run/dlzmod-restart-glesgui"
  start glesgui
  is "'$text': starts at once, exit 0" "0 0" "$slept $rc"
  is "'$text': counts from here" "0 12" "$(cat "$T/run/dlzmod-restart-glesgui")"
done
fresh
mkdir "$T/run/dlzmod-restart-glesgui"
start glesgui
is "not writable: at once" 0 "$slept"

echo "== what calls it"
for u in glesgui weston-mackie evolve-node evolve-app dspserver; do
  c=$SD/$u.service.d/dlzmod.conf
  is "$u: before its start, its result ignored" "ExecStartPre=-/usr/local/sbin/dlzmod-restart-pace %p" "$(grep '^ExecStartPre=.*pace' "$c")"
  is "$u: systemd's own limit stays" "" "$(grep '^StartLimit' "$c")"
done
is "faderlink: from its script" 1 "$(grep -cF '"$PACE" faderlink' "$SD/dlzmod-faderlink")"
is "nothing in the units that flash or update" "" "$(grep -lE 'restart-pace|StartLimit|Restart=(always|on)' "$SD"/{flash-gd32,flash-fpga,upgraderun,upgradedaemon}.service.d/dlzmod.conf)"

if [ "$F" = 0 ]; then echo "ALL OK"; else echo "$F FAILED"; exit 1; fi
