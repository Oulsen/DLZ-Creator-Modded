#!/bin/bash
# The patches against the dump's own app.js, server.js and XS audio graph, without a card (WSL, root, from the repo root,
# the dump mounted read-only at /mnt/dlz by install/mount-ro.sh; it is only read):
# - every anchor occurs exactly once (patch.py --check, as the installer and the updater run it)
# - the patched files still parse, by the mixer's own node (the dump's, under qemu): the originals
#   first, as a control that the check can read them at all
# - the patched server.js keeps the refusals the updater checks for (its SERVER_MARKERS)
# - the patched audio graph builds Mackie's blocks unchanged, the EQ spectrum's (#131) only on the mod's
#   own buffers (tests/graph-check.js, by the mixer's node)
# - the patched app.js carries the version's CHANGELOG.md section (What's New after an update, #224)
# - the time zones to pick from (#9, DLZMOD_zoneList) are in the mixer's tzdata, and each row's offset is the
#   zone's winter offset (standard time: the lower of January's and July's, by the mixer's node)
# - every Mackie class, helper and lang key the app mod uses exists in the stock app.js (tests/names-check.js)
# - Mackie's tab names in Settings, in every language it has, are in the mod's list of text widths
#   (tests/tab-widths.js)
# - stopping the active pads unmutes what only a pad muted, never what was muted by hand
#   (tests/pads-stop-check.js)
# - the top sheet's clear goes only when the sheet is known to be empty (tests/overlay-check.js, #243)
#   bash tests/patches.sh
set -u
cd "$(dirname "$0")/.." || exit 2
DUMP=${DUMP:-/mnt/dlz}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
fail=0
ok() { echo "ok    $*"; }
bad() { echo "FAIL  $*"; fail=1; }
[ -f "$DUMP/srv/app.js" ] && [ -f "$DUMP/srv/server.js" ] || { echo "no dump at $DUMP: wsl -d Ubuntu -u root -e bash install/mount-ro.sh"; exit 2; }
L=$DUMP/usr/lib/arm-linux-gnueabihf
dnode() { QEMU_LD_PREFIX=$DUMP LD_LIBRARY_PATH=$L/blas:$L/lapack:$L qemu-arm "$DUMP/usr/bin/node" "$@"; }
# a mod folder's parts, in the order its parts.txt lists them (as patch.py joins them)
parts() { awk -v d="$1" '{ sub(/#.*/, ""); gsub(/[ \t\r]/, "") } NF { print d "/" $0 }' "$1/parts.txt"; }
dnode --version > /dev/null 2>&1 || { echo "the dump's node does not run (qemu-arm?)"; exit 2; }
echo "node: the dump's $(dnode --version)"

for t in app:srv/app.js server:srv/server.js graph:usr/local/share/evolve-a1/mixergraph-dlzlite.js graph-full:usr/local/share/evolve-a1/mixergraph.js; do
  src=$DUMP/${t#*:}
  t=${t%%:*}
  out=$(python3 install/patch.py --check $t "$src" 2>&1) && ok "$t.js: every anchor once" || bad "$t.js anchors: $out"
  cp "$src" "$TMP/$t.js"
  python3 install/patch.py $t "$TMP/$t.js" > "$TMP/$t.out" 2>&1 || { bad "$t.js: patching failed: $(tail -3 "$TMP/$t.out")"; continue; }
  cmp -s "$TMP/$t.js.orig" "$src" && ! cmp -s "$TMP/$t.js" "$src" && ok "$t.js patched (original kept as .orig)" || bad "$t.js: not patched"
  cp "$TMP/$t.js.orig" "$TMP/orig-$t.js"   # node only reads .js/.cjs/.mjs names
  if dnode --check "$TMP/orig-$t.js" > "$TMP/$t.check" 2>&1; then
    dnode --check "$TMP/$t.js" > "$TMP/$t.check" 2>&1 && ok "$t.js: the patched file parses" || bad "$t.js: the patched file does not parse: $(head -5 "$TMP/$t.check")"
  else
    bad "$t.js: the original does not parse either (the check cannot judge it): $(head -3 "$TMP/$t.check")"
  fi
done
MARKERS=$(sed -n "/^SERVER_MARKERS='/,/'\$/p" install/sd-system/dlzmod-update | sed "s/^SERVER_MARKERS='//; s/'\$//")
[ "$(grep -c . <<< "$MARKERS")" = 3 ] || bad "the updater's SERVER_MARKERS: $(grep -c . <<< "$MARKERS") lines, expected 3"
while IFS= read -r m; do
  grep -qF -- "$m" "$TMP/server.js" && ok "server.js keeps: ${m:0:60}" || bad "server.js lost a refusal: $m"
done <<< "$MARKERS"
# the audio graph as dspserver builds it: Mackie's blocks as they were, the mod's on its own buffers
if [ -f "$TMP/graph.js.orig" ]; then
  if dnode tests/graph-check.js "$TMP/graph.js.orig" "$TMP/graph.js" install/app-mod > "$TMP/graph.check" 2>&1; then
    ok "graph.js: $(grep -c '^ok' "$TMP/graph.check") checks of the patched graph (tests/graph-check.js)"
  else
    bad "graph.js: $(grep -v '^ok' "$TMP/graph.check" | head -5)"
  fi
else
  bad "graph.js: no patched graph, tests/graph-check.js not run"
fi
if [ -f "$TMP/graph-full.js.orig" ]; then
  if dnode tests/graph-check.js "$TMP/graph-full.js.orig" "$TMP/graph-full.js" install/app-mod > "$TMP/graph-full.check" 2>&1; then
    ok "graph-full.js: $(grep -c '^ok' "$TMP/graph-full.check") checks of the patched graph (tests/graph-check.js)"
  else
    bad "graph-full.js: $(grep -v '^ok' "$TMP/graph-full.check" | head -5)"
  fi
else
  bad "graph-full.js: no patched graph, tests/graph-check.js not run"
fi
# #243: the top sheet's clear in Mackie's own code, as patched
if [ -f "$TMP/app.js" ]; then
  if dnode tests/overlay-check.js "$TMP/app.js" > "$TMP/overlay.check" 2>&1; then
    ok "app.js: $(grep -c '^ok' "$TMP/overlay.check") checks of the top sheet's clear (tests/overlay-check.js)"
  else
    bad "app.js: top sheet: $(grep -v '^ok' "$TMP/overlay.check" | head -5)"
  fi
fi
# stopping the active pads keeps what was muted by hand (/pads/stop), with Mackie's own code as
# patched. The control: unpatched, the cases with a mute by hand (1 and 3) fail on both models
if [ -f "$TMP/server.js" ]; then
  if dnode tests/pads-stop-check.js "$TMP/server.js" > "$TMP/stop.check" 2>&1; then
    ok "server.js: $(grep -c '^ok' "$TMP/stop.check") checks of stopping the active pads (tests/pads-stop-check.js)"
  else
    bad "server.js: stopping the active pads: $(grep -v '^ok' "$TMP/stop.check" | head -5)"
  fi
  dnode tests/pads-stop-check.js "$TMP/server.js.orig" > "$TMP/stop-orig.check" 2>&1
  got=$(sed -n 's/^FAIL \([a-z-]*: case [0-9]\).*/\1/p' "$TMP/stop-orig.check" | tr '\n' ';')
  [ "$got" = "xs: case 1;xs: case 3;full: case 1;full: case 3;" ] && ok "server.js unpatched: cases 1 and 3 fail on both models, as they must" \
    || bad "the pads stop check on the unpatched server.js: failed '$got': $(head -3 "$TMP/stop-orig.check")"
fi
# the Mackie names the app mod reaches into (classes, $NET, lang keys) exist in the stock app.js
if dnode tests/names-check.js install/app-mod "$TMP/orig-app.js" > "$TMP/names.check" 2>&1; then
  ok "$(sed -n 's/^ok *//p' "$TMP/names.check") (tests/names-check.js)"
else
  bad "app.js: Mackie names of the app mod: $(grep -v '^ok' "$TMP/names.check" | head -5)"
fi
# the widths the mod knows for Settings' tabs cover Mackie's names in every language
if dnode tests/tab-widths.js install/app-mod "$TMP/orig-app.js" > "$TMP/tabs.check" 2>&1; then
  ok "$(sed -n 's/^ok *//p' "$TMP/tabs.check") (tests/tab-widths.js)"
else
  bad "app.js: Settings' tabs: $(grep -v '^ok' "$TMP/tabs.check" | head -5)"
fi
# #224: the patched app carries VERSION's CHANGELOG.md section, as patch.py groups it (not empty:
# every version's section gets a bullet per finished issue)
if [ -f "$TMP/app.js" ]; then
  sed -n '/^function DLZMOD_versionNotes() {$/,/^}$/p' "$TMP/app.js" > "$TMP/notes.js"
  echo 'process.stdout.write(DLZMOD_versionNotes())' >> "$TMP/notes.js"
  want=$(python3 -c 'import sys; sys.path.insert(0, "install"); import patch, modversion; sys.stdout.write(patch.version_notes(modversion.read_version()))')
  got=$(dnode "$TMP/notes.js" 2>&1)
  if [ "$got" != "$want" ]; then bad "app.js: the version's notes: '${got:0:80}', expected '${want:0:80}'"
  elif [ -n "$want" ]; then ok "app.js: What's New after an update has $(grep -c '^•' <<< "$got") items of $(tr -d '\r\n' < VERSION)"
  else ok "app.js: no notes ($(tr -d '\r\n' < VERSION)'s CHANGELOG.md section has no items yet: right after a version bump)"; fi
fi
# patch.py's grouping on a fixed changelog: release-notes.sh's groups and order, CRLF, another
# version's items left out, an unprefixed bullet last, no section and no file: no notes
printf '# Changelog\r\n\r\n## v9.1.0\r\n\r\n- (MOD BUG) M bug\r\n- (DLZ FEATURE) D feat\r\n- odd one\r\n- (MOD FEATURE) M feat\r\n\r\n## v9.0.0\r\n\r\n- (DLZ BUG) old\r\n' > "$TMP/CHANGELOG.md"
got=$(python3 -c 'import sys; sys.path.insert(0, "install"); import patch; from pathlib import Path
p = Path(sys.argv[1])
print(repr([patch.version_notes("v9.1.0", p), patch.version_notes("v9.2.0", p), patch.version_notes("v9.1.0", p.with_name("none.md"))]))' "$TMP/CHANGELOG.md" 2>/dev/null)
want="['DLZ features\\n• D feat\\n\\nMod features\\n• M feat\\n\\nMod bugs fixed\\n• M bug\\n\\n• odd one', '', '']"
[ "$got" = "$want" ] && ok "patch.py: the notes grouped as the release notes (fixed changelog)" || bad "patch.py notes: $got"
# the mod's own files parse as they are, before they are appended: each part alone too (a part ends
# between two top-level statements)
for f in $(parts install/app-mod) $(parts install/server-mod) install/graph-mod/dlzmod-graph.js; do
  dnode --check "$f" > "$TMP/f.check" 2>&1 && ok "$f parses" || bad "$f does not parse: $(head -3 "$TMP/f.check")"
done
# the time zones: the function alone, from the app mod (the rest of it needs Mackie's UI)
parts install/app-mod | xargs cat | sed -n '/^function DLZMOD_zoneList() {$/,/^}$/p' > "$TMP/zones.js"
echo 'for (const z of DLZMOD_zoneList()) {
  const off = (m) => new Intl.DateTimeFormat("en-GB", { timeZone: z.zone, timeZoneName: "longOffset" })
    .formatToParts(new Date(Date.UTC(2026, m, 15))).find((x) => x.type === "timeZoneName").value;
  const mins = (o) => o === "GMT" ? 0 : (o[3] === "-" ? -1 : 1) * (+o.slice(4, 6) * 60 + +o.slice(7, 9));
  let std;
  try {
    std = Math.min(mins(off(0)), mins(off(6)));
  } catch (e) {
    console.log(z.zone + " unknown to the node on the mixer");
    continue;
  }
  const label = z.offset === "UTC" ? 0 : mins(z.offset.replace(/^UTC/, "GMT"));
  console.log(z.zone + " " + (std === label ? "ok" : "offset " + z.offset + ", is " + std + " min"));
}' >> "$TMP/zones.js"
if dnode "$TMP/zones.js" > "$TMP/zones.out" 2>&1 && [ -s "$TMP/zones.out" ]; then
  n=0
  while read -r zone res; do
    n=$((n + 1))
    [ "$res" = ok ] || bad "time zones: $zone: $res"
    head -c 4 "$DUMP/usr/share/zoneinfo/$zone" 2>/dev/null | grep -q TZif || bad "time zones: $zone is not in the mixer's tzdata"
  done < "$TMP/zones.out"
  ok "time zones: $n checked against the mixer's tzdata and offsets"
else
  bad "time zones: the zone list does not run: $(head -3 "$TMP/zones.out")"
fi

# the channel icons (#375): the server mod's reader on the dump's own Solid font gives its names, and each
# icon the picker offers (DLZMOD_ICON_EXTRAS) is the glyph of the name given beside it
{ cat install/server-mod/dlzmod-server-icons.js; sed -n '/^var DLZMOD_ICON_EXTRAS = \[$/,/^\];$/p' install/app-mod/dlzmod-icons.js
  echo 'const r = DLZMOD_iconNames({ woff: process.argv[2] }), by = new Map(r.names);
const bad = DLZMOD_ICON_EXTRAS.filter((e) => by.get(e[0]) !== e[1].charCodeAt(0)).map((e) => e[0]);
const std = ["plus", "infinity", "question"].filter((n) => !by.has(n));
console.log(r.names.length + " " + bad.length + " " + bad.concat(std).join(","));' ; } > "$TMP/icons.js"
read -r n nbad names < <(dnode "$TMP/icons.js" "$DUMP/srv/fonts/fa/fa-solid-900.woff" 2>&1 | tail -1)
if [ "${n:-0}" -ge 1850 ] 2>/dev/null && [ "${nbad:-1}" = 0 ] && [ -z "${names:-}" ]; then
  ok "channel icons: ${n} names read from the dump's Solid font, every icon the picker offers is the glyph of its name"
else
  bad "channel icons: names read: ${n:-none}, picker icons that do not match their name: ${names:-?}"
fi

[ $fail = 0 ] && echo "ALL OK" || { echo "SOME FAILED"; exit 1; }
