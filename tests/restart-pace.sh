#!/bin/bash
# How soon a crashed mixer service starts again (install/sd-system/dlzmod-restart-pace) without a card,
# in seconds: no root, no dump (also on GitHub). Stand-ins for sleep, killall and
# systemctl; a pretend /proc and /run.
# - the first start of a power-on: no wait, no word, dspserver not touched
# - crashes in a row: three starts at once, then 5, 15 and 45 s, 45 s from then on, and off after 10
# - a restart that was asked for: at once, and the count starts again
# - a crash after 30 s of running: at once, and the count starts again
# - a graphics service that died: dspserver goes on (glesgui holds it stopped while its graphics start)
# - graphics memory left behind by glesgui: Weston starts anew above the limit, not below it; by the number
#   of ends where the memory cannot be read; never a Weston that itself just started; a Weston that fails or
#   brings no X display holds glesgui up for a bounded time; the count and the end after 10 stay
# - a state file that cannot be read or written: starts at once
# - the note for the message on the screen: one line per start after a crash, none for any other start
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
# systemctl: how often systemd restarted the unit by itself ($T/nrestarts; missing: no answer), and stops and
# restarts; $T/weston: what a restart of Weston does
cat > "$B/systemctl" <<'S'
#!/bin/sh
case $1 in show) cat "$T/nrestarts" ;; *) echo "$*" >> "$T/asked" ;; esac
case $1 in restart) . "$T/weston" ;; esac
S
# holds <bytes>: the kernel's list of graphics buffers, with that total
cat > "$B/holds" <<'S'
#!/bin/sh
printf '%s\n' 'Dma-buf Objects:' '02490368 00000000 00080005 00000002 drm 00015508' 'Total 0 devices attached' '' \
  "Total 17 objects, $1 bytes" > "$T/bufinfo"
S
chmod +x "$B"/*
holds() { "$B/holds" "$1"; }

fresh() {
  rm -rf "$T/run"
  mkdir -p "$T/run" "$T/proc/net"
  echo 1 > "$T/nrestarts"
  echo "12.34 1.00" > "$T/proc/uptime"
  holds 2500000
  x_display > "$T/proc/net/unix"
  echo 'holds 2500000' > "$T/weston"
}
# x_display: the kernel's line of a listening X display; x_client: of a connection to one
x_display() { echo '00000000: 00000002 00000000 00010000 0001 01 23456 @/tmp/.X11-unix/X0'; }
x_client() { echo '00000000: 00000003 00000000 00000000 0001 03 23457 @/tmp/.X11-unix/X0'; }
# weston_since <s since power-on>: Weston's last start
weston_since() { echo "0 $1" > "$T/run/dlzmod-restart-weston-mackie"; }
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
  out=$(PATH=$B:$PATH DLZMOD_PACE_PROC=$T/proc DLZMOD_PACE_RUN=$T/run \
    DLZMOD_PACE_BUFINFO=$T/bufinfo sh "$PACE" "$@" 2>&1)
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

echo "== graphics memory left behind"
RENEW="restart weston-mackie.service"
# one_end <bytes in use> <service, default glesgui>: ends once after a run of 7 s, Weston up since power-on
one_end() {
  fresh
  start "${2:-glesgui}"
  weston_since 12
  after 40
  start "${2:-glesgui}"
  holds "$1"
  after 7
  start "${2:-glesgui}"
}
one_end 40000000
is "40 MB: Weston stays" "" "$asked"
one_end 40000001
is "above it: Weston starts anew" "$RENEW" "$asked"
is "glesgui then at once" "0 0" "$slept $rc"
case $out in *"(1 short runs in a row)"*"40 MB of graphics memory in use without glesgui, Weston starts anew first"*"2500000 bytes"*"after Weston's restart"*) ok "the log says so" ;; *) bad "log line: $out" ;; esac
is "the end is counted as a short run" "1 59" "$(cat "$T/run/dlzmod-restart-glesgui")"
is "dspserver goes on" "-CONT /usr/local/bin/dspserver" "$killed"
one_end 106467328 evolve-app
is "not for another service" "" "$asked"
one_end 106467328 weston-mackie
is "not by Weston itself" "" "$asked"

fresh
start glesgui
weston_since 12
holds 60000000
after 86400
start glesgui
is "ends far apart add up too" "$RENEW" "$asked"
echo 0 > "$T/nrestarts"
holds 60000000
after 86400
start glesgui
is "also at a restart that was asked for" "$RENEW 0" "$asked $slept"

echo "== the memory cannot be read"
for text in "" "Total 3 objects" "Total 3 objects, x bytes"; do
  fresh
  printf '%s\n' "$text" > "$T/bufinfo"
  start glesgui
  weston_since 12
  after 86400
  start glesgui
  is "'$text': the first end, Weston stays" "" "$asked"
  after 86400
  start glesgui
  is "'$text': the second, Weston starts anew" "$RENEW" "$asked"
done
fresh
rm "$T/bufinfo"
start glesgui
start weston-mackie
after 40
start glesgui
start weston-mackie
after 40
start glesgui
is "no such file: counted from Weston's last start" "" "$asked"
after 40
start glesgui
is "then the second end" "$RENEW" "$asked"

echo "== a Weston that just started"
one_end 2500000
holds 106467328
weston_since 40
start glesgui
is "ran under 30 s: stays, its own crashes keep their count" "" "$asked"
weston_since 29
start glesgui
is "ran 30 s: starts anew" "$RENEW" "$asked"
echo x > "$T/run/dlzmod-restart-weston-mackie"
start glesgui
is "its last start not known: stays" "" "$asked"

echo "== a Weston that does not come back"
fresh
start glesgui
weston_since 12
after 40
holds 106467328
echo ': > "$T/proc/net/unix"' > "$T/weston"
start glesgui
is "no X display: 10 s, then starts anyway" "10 0" "$(wc -l < "$T/slept") $rc"
case $out in *"no X display from Weston after 10 s"*) ok "the log says so" ;; *) bad "log line: $out" ;; esac
x_client > "$T/proc/net/unix"
echo : > "$T/weston"
weston_since 12
start glesgui
is "a connection left over is no display" 10 "$(wc -l < "$T/slept")"
x_display > "$T/proc/net/unix"
echo 'exit 1' > "$T/weston"
weston_since 12
start glesgui
is "systemd refuses: starts at once" "0 0" "$slept $rc"
case $out in *"Weston's restart failed (1)"*) ok "the log says so" ;; *) bad "log line: $out" ;; esac

echo "== crashes without end, 15 MB left at each, Weston frees them"
fresh
start glesgui
weston_since 12
after 40
start glesgui
held=2500000
renewed=0
over=0
waits=""
# as systemd does it: Weston's own script runs with its restart
echo 'holds 2500000; echo "0 $(cut -d. -f1 "$T/proc/uptime")" > "$T/run/dlzmod-restart-weston-mackie"' > "$T/weston"
for _ in 1 2 3 4 5 6 7 8 9 10; do
  held=$(($(sed -n 's/^Total .*, \(.*\) bytes$/\1/p' "$T/bufinfo") + 15000000))
  [ "$held" -le 100000000 ] || over=1
  holds "$held"
  after 7
  start glesgui
  [ "$asked" != "$RENEW" ] || renewed=$((renewed + 1))
  waits="$waits $slept"
done
is "the pauses stay" " 0 0 5 15 45 45 45 45 45 45" "$waits"
is "Weston anew every third end" 3 "$renewed"
is "never near the 128 MB" 0 "$over"
holds 106467328
after 7
start glesgui
is "the 11th: left off, before any look at the memory" "stop --no-block glesgui.service" "${asked%%$'\n'*}"

echo "== the longest wait"
sum=0
for n in $(grep -oE '^[^#]*timeout [0-9]+' "$PACE" | grep -oE '[0-9]+$'); do sum=$((sum + n)); done
sum=$((sum + 2 + 10 + 45))   # read_held runs twice; the X display; the longest pause
if [ "$sum" -lt 90 ]; then ok "$sum s, under glesgui's 90 s"; else bad "$sum s, not under glesgui's 90 s"; fi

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

echo "== noted for the message on the screen"
NOTES=$T/run/dlzmod-crashes
fresh
start dspserver
is "a power-on's first start: nothing" no "$([ -e "$NOTES" ] && echo yes || echo no)"
for n in 0 "" x; do
  echo "$n" > "$T/nrestarts"
  after 1
  start dspserver
  is "systemd's count '$n': nothing" no "$([ -e "$NOTES" ] && echo yes || echo no)"
done
rm "$T/nrestarts"
after 40
start dspserver
is "systemd does not answer: nothing" no "$([ -e "$NOTES" ] && echo yes || echo no)"
echo 1 > "$T/nrestarts"
after 40
start dspserver
is "a crash: the service and when it started again" "dspserver 95" "$(cat "$NOTES")"
for _ in 1 2 3; do after 1; start dspserver; done
start glesgui
after 40
start glesgui
is "one more line each, after its pause" "dspserver 95,dspserver 96,dspserver 97,dspserver 103,glesgui 143" \
  "$(paste -sd, "$NOTES")"
fresh
start evolve-node
mkdir "$NOTES"
after 1
start evolve-node
is "cannot be written: starts all the same" "0 1 13" "$slept $(cat "$T/run/dlzmod-restart-evolve-node")"

echo "== what calls it"
for u in glesgui weston-mackie evolve-node evolve-app dspserver; do
  c=$SD/$u.service.d/dlzmod.conf
  is "$u: before its start, its result ignored" "ExecStartPre=-/usr/local/sbin/dlzmod-restart-pace %p" "$(grep '^ExecStartPre=.*pace' "$c")"
  is "$u: systemd's own limit stays" "" "$(grep '^StartLimit' "$c")"
done
is "faderlink: from its script" 1 "$(grep -cF '"$PACE" faderlink' "$SD/dlzmod-faderlink")"
is "nothing in the units that flash or update" "" "$(grep -lE 'restart-pace|StartLimit|Restart=(always|on)' "$SD"/{flash-gd32,flash-fpga,upgraderun,upgradedaemon}.service.d/dlzmod.conf)"

if [ "$F" = 0 ]; then echo "ALL OK"; else echo "$F FAILED"; exit 1; fi
