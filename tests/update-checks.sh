#!/bin/bash
# Fast checks of the drop-in updater (install/sd-system/dlzmod-update): no card image, no dump, no
# root, seconds instead of minutes; runs in CI and on any PC with bash and git.
#   bash tests/update-checks.sh
# The rehearsals on card images (tests/update.sh) stay the proof for what only a card shows.
set -u
cd "$(dirname "$0")/.." || exit 2
NEW=install/sd-system/dlzmod-update
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
fail=0
ok() { echo "ok    $*"; }
bad() { echo "FAIL  $*"; fail=1; }

# 1. Every released updater accepts this copy. A card in the field runs its own updater, which places
# a new copy of itself only if that copy keeps its guard list and its gate strings (the block "the
# new copy of this script" in the updater). The block is cut from each tag's updater and run as is.
#   gate <tag's updater text> <candidate file>: prints the refusal, exit 1 when refused
also() { awk '/^GUARDS_ALSO="/ { on = 1 } on { print } on && /"$/ { exit }' | sed 's/^GUARDS_ALSO="//; s/"$//'; }
gate() {
  local GUARDS GUARDS_ALSO block new=$2
  GUARDS_ALSO=$(also <<< "$1")
  GUARDS=$(sed -n '/^GUARDS="/,/"$/p' <<< "$1" | sed 's/^GUARDS="//; s/"$//')
  block=$(awk '/^if grep -qx usr\/local\/sbin\/dlzmod-update <<< "\$changed"; then$/ { on = 1; next }
               on && /^fi$/ { exit } on' <<< "$1")
  [ -n "$GUARDS" ] && [ -n "$block" ] || { echo "its gate was not found"; return 2; }
  ( refuse() { echo "$*"; exit 1; }; eval "$block" )
}
tags=$(git -c safe.directory="$PWD" tag -l 'v*')
[ -n "$tags" ] || bad "no v* tags here (a shallow clone? git fetch --depth=1 origin '+refs/tags/v*:refs/tags/v*')"
for t in $tags; do
  old=$(git -c safe.directory="$PWD" show "$t:$NEW" 2>/dev/null) || { bad "$t has no $NEW"; continue; }
  out=$(gate "$old" "$NEW") && ok "the $t updater accepts this one (the tags here: $(echo $tags); newer ones: git fetch --tags)" \
    || bad "the $t updater refuses this one: $out"
done
# Every file and link this version's sd-system step installs is one each released updater may place
# (its allowlist, `allowed`): a card on that version takes it as a new file. (#1: a new drop-in folder
# would have made every card refuse the update; the card rehearsals start from a card that already
# has every file.) Installed with the factory-access step done before, as on any card the mod runs
# on, into a tree that holds that version's updater: apply-mod.sh leaves out what it does not know
# (the #140/#141 drop-ins, which the new updater places at the next start). `current`: an empty
# tree, a fresh install.
# (Ubuntu's own files are downloads: stand-ins here, the list as it ships and a line of text per file)
export DLZMOD_UBUNTU=$TMP/ubuntu
mkdir -p "$DLZMOD_UBUNTU"
. install/release/ubuntu.sh
ubuntu_files "$NEW" > "$DLZMOD_UBUNTU/files.txt" || { echo "FAIL  no list of Ubuntu's files"; exit 1; }
while IFS= read -r p; do mkdir -p "$DLZMOD_UBUNTU/${p%/*}"; echo "new $p" > "$DLZMOD_UBUNTU/$p"; done < "$DLZMOD_UBUNTU/files.txt"
for t in $tags current; do
  if [ $t = current ]; then old=$(cat "$NEW"); else old=$(git -c safe.directory="$PWD" show "$t:$NEW" 2>/dev/null) || continue; fi
  fn=$(sed -n '/^allowed() {$/,/^}$/p' <<< "$old")
  [ -n "$fn" ] || { bad "the $t updater: its allowlist was not found"; continue; }
  tree=$TMP/tree-$t
  mkdir -p "$tree/var/lib/dlzmod-update" && : > "$tree/var/lib/dlzmod-update/factory-access-removed"
  [ $t = current ] || { mkdir -p "$tree/usr/local/sbin" && printf '%s\n' "$old" > "$tree/usr/local/sbin/dlzmod-update"; }
  if ! MNT=$tree TOOLS=install bash -c 'set -e; . install/apply-mod.sh; install_sd_system' > "$TMP/sd-$t.out" 2>&1; then
    bad "install_sd_system over the $t updater failed: $(tail -3 "$TMP/sd-$t.out")"; continue
  fi
  paths=$(cd "$tree" && find . \( -type f -o -type l \) ! -path ./var/lib/dlzmod-update/factory-access-removed \
    | sed 's#^\./##' | LC_ALL=C sort)
  no=$(bash -c "$fn"'
    while IFS= read -r p; do allowed "$p" || echo "$p"; done' <<< "$paths")
  [ -z "$no" ] && ok "the $t updater may place every sd-system file ($(wc -l <<< "$paths") paths)" \
    || bad "the $t updater refuses: $(echo $no)"
  # and their shape (modes, link targets, no early start but its own drop-ins): `shape_ok`, with the
  # drop-in text it compares against
  fn=$(sed -n -e '/^EARLY_CONF=\$(cat/,/^)$/p' -e '/^FADERLINK_CONF=\$(cat/,/^)$/p' -e '/^APT_FILE=/p' -e '/^APT_CONF=\$(cat/,/^)$/p' -e '/^shape_ok() {$/,/^}$/p' <<< "$old")
  no=$(S=$tree bash -c "$fn"'
    while IFS= read -r p; do shape_ok "$p" || echo "$p"; done' <<< "$paths")
  [ -z "$no" ] && ok "the $t updater takes their shape" || bad "the $t updater refuses the shape of: $(echo $no)"
done
# the check can fail: a drop-in for a unit no updater knows
no=$(bash -c "$(sed -n '/^allowed() {$/,/^}$/p' "$NEW")"'; allowed etc/systemd/system/cron.service.d/dlzmod.conf || echo refused')
[ "$no" = refused ] && ok "and refuses a drop-in for another unit" || bad "the allowlist takes a drop-in for another unit"
# and the shape check too: a unit of its own that starts early (why #1's clock floor runs inside the
# updater, not as a unit)
mkdir -p "$TMP/tree-early/etc/systemd/system"
printf '[Unit]\nDefaultDependencies=no\n' > "$TMP/tree-early/etc/systemd/system/dlzmod-early.service"
no=$(S=$TMP/tree-early bash -c "$(sed -n -e '/^EARLY_CONF=\$(cat/,/^)$/p' -e '/^shape_ok() {$/,/^}$/p' "$NEW")"'
  shape_ok etc/systemd/system/dlzmod-early.service || echo refused')
[ "$no" = refused ] && ok "and refuses a unit that starts early" || bad "the shape check takes a unit that starts early"
# the check itself must be able to fail: this copy's own gate against copies that drop a gate string
# or change the guard list
# (a refusal is exit 1; 2 = this copy's own gate was not found, which must not count as a refusal)
cur=$(cat "$NEW")
out=$(gate "$cur" "$NEW") && ok "this copy's own gate accepts itself" || bad "this copy's own gate on itself: $out"
# a check dropped from the code only: the gate block's own list still names it (it must not count)
codesub() {   # codesub <text> <replacement>: in $NEW, outside the gate block
  awk -v a="$1" -v b="$2" -v s='if grep -qx usr/local/sbin/dlzmod-update <<< "$changed"; then' '
    function rep(t,   i) { while ((i = index(t, a)) > 0) t = substr(t, 1, i - 1) b substr(t, i + length(a)); return t }
    $0 == s { blk = 1 }
    !blk { $0 = rep($0) }
    { print }
    blk && /^fi$/ { blk = 0 }' "$NEW"
}
codesub '--reuid=65533' '--reuid=0' > "$TMP/no-gate"
grep -qF -- '--reuid=65533' "$TMP/no-gate" && grep -c -- '--reuid=65533' "$TMP/no-gate" | grep -qx 1 \
  || bad "the control copy is not what it should be (the gate list keeps the string, the code loses it)"
out=$(gate "$cur" "$TMP/no-gate"); [ $? = 1 ] && ok "a copy that drops a check from its code (its gate list unchanged) is refused: $out" || bad "a copy that drops a check from its code: not refused ($out)"
codesub '/device/type" 2>/dev/null)" = SD' '/device/type" 2>/dev/null)" = XX' > "$TMP/no-sd"
out=$(gate "$cur" "$TMP/no-sd"); [ $? = 1 ] && ok "a copy without the rehearsal-settings refusal (#84) is refused: $out" || bad "a copy without the #84 refusal: not refused ($out)"
codesub '[ "$APPROVED" = yes ] || wait_for_approval' '[ "$APPROVED" = yes ] || true' > "$TMP/no-ask"
out=$(gate "$cur" "$TMP/no-ask"); [ $? = 1 ] && ok "a copy that installs without Install on the screen (#65) is refused: $out" || bad "a copy without the approval gate: not refused ($out)"
codesub 'if [ "$(cat "$STATE/approved" 2>/dev/null)" = "$SUM" ]' 'if true' > "$TMP/any-ok"
out=$(gate "$cur" "$TMP/any-ok"); [ $? = 1 ] && ok "a copy that takes any approval (#65) is refused: $out" || bad "a copy that takes any approval: not refused ($out)"
codesub '! withdrawn "$k" || KEY=withdrawn' ': withdrawn "$k"' > "$TMP/no-withdrawn"
out=$(gate "$cur" "$TMP/no-withdrawn"); [ $? = 1 ] && ok "a copy that trusts withdrawn keys again (#63) is refused: $out" || bad "a copy without the withdrawal check: not refused ($out)"
codesub 'grep -qx -- "$1" "$STATE/withdrawn"' 'false' > "$TMP/no-list"
out=$(gate "$cur" "$TMP/no-list"); [ $? = 1 ] && ok "a copy that ignores the withdrawal list (#63) is refused: $out" || bad "a copy that ignores the list: not refused ($out)"
codesub 'case $w in release|dev) ;; *) fail' 'case $w in release|dev|release2) ;; *) fail' > "$TMP/wd-spare"
out=$(gate "$cur" "$TMP/wd-spare"); [ $? = 1 ] && ok "a copy that lets the spare key be withdrawn (#63) is refused: $out" || bad "a copy that lets release2 be withdrawn: not refused ($out)"
codesub 'if [ "$KEYFILE" != release2 ]; then' 'if false; then' > "$TMP/wd-any"
out=$(gate "$cur" "$TMP/wd-any"); [ $? = 1 ] && ok "a copy that lets any key withdraw (#63) is refused: $out" || bad "a copy that lets any key withdraw: not refused ($out)"
sed 's/^if grep -qx usr\/local\/sbin\/dlzmod-update <<< "\$changed"; then$/if true; then/' "$NEW" > "$TMP/no-block"
out=$(gate "$cur" "$TMP/no-block"); [ $? = 1 ] && ok "a copy without the check of its own next copy is refused: $out" || bad "a copy without the check of its next copy: not refused ($out)"
sed '/^GUARDS="/s/^GUARDS="./GUARDS="0/' "$NEW" > "$TMP/guards"
out=$(gate "$cur" "$TMP/guards"); [ $? = 1 ] && ok "a copy with a changed guard list is refused: $out" || bad "a copy with a changed guard list: not refused ($out)"
# a guard changed over two updates: the first copy carries the coming list as GUARDS_ALSO (every released
# updater still takes it, as its GUARDS stays), and only that copy takes a next one with that list
[ -z "$(also <<< "$cur")" ] && grep -qx 'GUARDS_ALSO=""' "$NEW" && ok "GUARDS_ALSO is empty: only GUARDS counts" || bad "GUARDS_ALSO is not empty"
withalso() {   # withalso <list> <file>: this updater with that GUARDS_ALSO
  L=$1 awk '/^GUARDS_ALSO=""$/ { print "GUARDS_ALSO=\"" ENVIRON["L"] "\""; next } { print }' "$NEW" > "$2"
}
coming=$(sed -n '/^GUARDS="/,/"$/p' "$TMP/guards" | sed 's/^GUARDS="//; s/"$//')
withalso "$coming" "$TMP/first"
[ "$(also < "$TMP/first")" = "$coming" ] && bash -n "$TMP/first" || bad "the first copy does not carry the coming list"
for t in $tags; do
  out=$(gate "$(git -c safe.directory="$PWD" show "$t:$NEW")" "$TMP/first") && ok "the $t updater accepts a copy that carries a coming guard list" \
    || bad "the $t updater refuses a copy with GUARDS_ALSO: $out"
done
out=$(gate "$(cat "$TMP/first")" "$TMP/guards") && ok "that copy accepts a next one with the coming list" || bad "the coming list is refused: $out"
out=$(gate "$(cat "$TMP/first")" "$NEW") && ok "and one with today's list" || bad "today's list is refused: $out"
sed '/^GUARDS="/s/^GUARDS="./GUARDS="1/' "$NEW" > "$TMP/third"
out=$(gate "$(cat "$TMP/first")" "$TMP/third"); [ $? = 1 ] && ok "but no third list: $out" || bad "a third guard list is taken ($out)"

# every function in the updater is defined before any line uses it (the live-only eMMC check once
# called `later` before its definition: bash said "command not found" and went on)
n=0
for fn in $(grep -oE '^[a-z_]+\(\) \{' "$NEW" | cut -d'(' -f1); do
  def=$(grep -nE "^$fn\(\) \{" "$NEW" | head -1 | cut -d: -f1)
  use=$(sed 's/[[:space:]]#.*$//' "$NEW" | grep -nE "(^|[^a-z_\$])$fn([^a-z_(]|$)" | grep -v ':\s*#' | grep -v 'trap ' | head -1 | cut -d: -f1)
  n=$((n + 1))
  [ -z "$use" ] || [ "$use" -ge "$def" ] || bad "$fn used on line $use before its definition on line $def"
done
[ $n -gt 10 ] && ok "function order ($n functions)" || bad "function order: only $n functions found"

# its copy of the scheduling drop-ins (#140, placed on a card an older updater left without them) is
# the text that ships, for each unit, and this updater's allowlist takes them
sched=$(sed -n "/^SCHED_CONF=\$(cat << 'SCHED_EOF'$/,/^SCHED_EOF$/p" "$NEW" | sed '1d;$d')
for u in glesgui evolve-node evolve-app; do
  [ -n "$sched" ] && [ "$sched" = "$(cat "install/sd-system/$u.service.d/dlzmod.conf")" ] \
    && ok "SCHED_CONF matches sd-system/$u.service.d/dlzmod.conf" || bad "SCHED_CONF differs from sd-system/$u.service.d/dlzmod.conf"
  grep -qF "$u.service.d:dlzmod.conf" "$NEW" && ok "allowlist takes $u.service.d/dlzmod.conf" || bad "allowlist lacks $u.service.d/dlzmod.conf"
done
# the same for the early-start drop-ins (#141)
early=$(sed -n "/^EARLY_CONF=\$(cat << 'EARLY_EOF'$/,/^EARLY_EOF$/p" "$NEW" | sed '1d;$d')
for u in dlzmod-update dlzmod-grow-data; do
  [ -n "$early" ] && [ "$early" = "$(cat "install/sd-system/$u.service.d/dlzmod.conf")" ] \
    && ok "EARLY_CONF matches sd-system/$u.service.d/dlzmod.conf" || bad "EARLY_CONF differs from sd-system/$u.service.d/dlzmod.conf"
  grep -qF "$u.service.d:dlzmod.conf" "$NEW" && ok "allowlist takes $u.service.d/dlzmod.conf" || bad "allowlist lacks $u.service.d/dlzmod.conf"
done
# the same for faderlink's drop-in (#17, the Bluetooth name), which has no DefaultDependencies line
# (the gate refuses a drop-in that sets it to no)
fl=$(sed -n "/^FADERLINK_CONF=\$(cat << 'FADERLINK_EOF'$/,/^FADERLINK_EOF$/p" "$NEW" | sed '1d;$d')
[ -n "$fl" ] && [ "$fl" = "$(cat install/sd-system/faderlink.service.d/dlzmod.conf)" ] \
  && ok "FADERLINK_CONF matches sd-system/faderlink.service.d/dlzmod.conf" || bad "FADERLINK_CONF differs from sd-system/faderlink.service.d/dlzmod.conf"
grep -qF "faderlink.service.d:dlzmod.conf" <<< "$(sed -n '/^allowed() {/,/^}/p' "$NEW")" \
  && ok "allowlist takes faderlink.service.d/dlzmod.conf" || bad "allowlist lacks faderlink.service.d/dlzmod.conf"
! grep -qi "DefaultDependencies" <<< "$fl" && ok "faderlink's drop-in keeps its unit's dependencies" || bad "faderlink's drop-in touches DefaultDependencies"
# its text pinned (shape_ok): the shipped one taken, any other refused (a wrong ExecStart stops
# faderlink and dspserver with it)
mkdir -p "$TMP/tree-fl/etc/systemd/system/faderlink.service.d"
flcheck() {   # flcheck <text>: what the shape check says about a package's faderlink drop-in
  printf '%s\n' "$1" > "$TMP/tree-fl/etc/systemd/system/faderlink.service.d/dlzmod.conf"
  S=$TMP/tree-fl bash -c "$(sed -n -e '/^EARLY_CONF=\$(cat/,/^)$/p' -e '/^FADERLINK_CONF=\$(cat/,/^)$/p' -e '/^shape_ok() {$/,/^}$/p' "$NEW")"'
    shape_ok etc/systemd/system/faderlink.service.d/dlzmod.conf && echo taken || echo refused'
}
[ "$(flcheck "$fl")" = taken ] && ok "the shape check takes faderlink's drop-in as shipped" || bad "the shape check refuses faderlink's shipped drop-in"
for other in "$(sed 's#exec /usr/local/bin/faderlink#exec /bin/true#' <<< "$fl")" "$fl"$'\n# one line more' "[Service]"; do
  [ "$(flcheck "$other")" = refused ] && ok "and refuses it with another text ($(wc -l <<< "$other") lines)" \
    || bad "the shape check takes faderlink's drop-in with another text"
done
# the same for the switch-off of Ubuntu's package sources (#54): the text that ships, pinned in shape_ok (apt
# runs commands its settings name, as root)
apt=$(sed -n "/^APT_CONF=\$(cat << 'APT_EOF'$/,/^APT_EOF$/p" "$NEW" | sed '1d;$d')
aptf=$(sed -n 's/^APT_FILE=//p' "$NEW")
[ -n "$apt" ] && [ "$apt" = "$(cat install/sd-system/99dlzmod-no-sources)" ] \
  && ok "APT_CONF matches sd-system/99dlzmod-no-sources" || bad "APT_CONF differs from sd-system/99dlzmod-no-sources"
[ "$(grep -v '^//' <<< "$apt")" = "$(printf 'Dir::Etc::sourcelist "/dev/null";\nDir::Etc::sourceparts "/dev/null";')" ] \
  && ok "it names no source list and nothing else" || bad "the switch-off says something else: $(grep -v '^//' <<< "$apt")"
[ -e "$TMP/tree-current/$aptf" ] && [ ! -e "$TMP/tree-v0.9.1/$aptf" ] && grep -q "package sources: this card's updater does not know" "$TMP/sd-v0.9.1.out" \
  && ok "a new card gets it, the update of a v0.9.1 card leaves it to the new updater" || bad "the switch-off: not on a new card, or put on a card whose updater refuses it"
aptcheck() {   # aptcheck <text>: what the shape check says about a package's switch-off
  mkdir -p "$TMP/tree-apt/${aptf%/*}"; printf '%s\n' "$1" > "$TMP/tree-apt/$aptf"
  S=$TMP/tree-apt bash -c "$(sed -n -e '/^APT_FILE=/p' -e '/^APT_CONF=\$(cat/,/^)$/p' -e '/^shape_ok() {$/,/^}$/p' "$NEW")"'
    shape_ok "$APT_FILE" && echo taken || echo refused'
}
[ "$(aptcheck "$apt")" = taken ] && ok "the shape check takes the switch-off as shipped" || bad "the shape check refuses the shipped switch-off"
for other in "$apt"$'\nAPT::Update::Pre-Invoke {"true";};' "Dir::Etc::sourcelist \"/etc/apt/x\";" ""; do
  [ "$(aptcheck "$other")" = refused ] && ok "and refuses another text ($(wc -l <<< "$other") lines)" || bad "the shape check takes another text for apt"
done
# placed at a start where it is missing; one the owner emptied, to use apt, stays
aptplace() {   # aptplace: place_no_sources on $TMP/card-apt
  ROOT=$TMP/card-apt bash -c "$(sed -n -e '/^APT_FILE=/p' -e '/^APT_CONF=\$(cat/,/^)$/p' -e '/^place_text() {/,/^}$/p' -e '/^place_no_sources() {/,/^}$/p' "$NEW")"'
    log() { echo "REPORT: $*"; }; place_no_sources'
}
mkdir -p "$TMP/card-apt/${aptf%/*}"
aptplace > "$TMP/out-apt"; [ "$(cat "$TMP/card-apt/$aptf")" = "$apt" ] && [ "$(stat -c %a "$TMP/card-apt/$aptf")" = 644 ] && [ "$(ls "$TMP/card-apt/${aptf%/*}")" = "${aptf##*/}" ] \
  && grep -q "switched off" "$TMP/out-apt" && ok "a start without an update file places it where it is missing" || bad "it is not placed: $(cat "$TMP/out-apt")"
! grep -q "^REPORT" "$TMP/out-apt" && ok "said in the journal, without a report on DLZDATA" || bad "a report for it: $(cat "$TMP/out-apt")"
: > "$TMP/card-apt/$aptf"; [ -z "$(aptplace)" ] && [ ! -s "$TMP/card-apt/$aptf" ] && ok "and leaves one the owner emptied" || bad "an emptied one was changed"
grep -A 12 '^missing_dropins() {' "$NEW" | grep -qx '  place_no_sources' && ok "missing_dropins asks for it" || bad "nothing places it at a start"
# a broken but executable wrapper: stock's faderlink, not a failed start (dspserver Requires= faderlink)
grep -qF "if [ -x /usr/local/sbin/dlzmod-faderlink ] && /bin/sh -n /usr/local/sbin/dlzmod-faderlink; then exec /usr/local/sbin/dlzmod-faderlink; fi; exec /usr/local/bin/faderlink" <<< "$fl" \
  && ok "faderlink's drop-in starts the script only when dash can read it" || bad "faderlink's drop-in: no syntax check before the script"
# its copy of the card's start-up script (#221): the text that ships (none yet), its image's sum, and
# the check itself catches each kind of mismatch (on copies)
out=$(bash install/release/bootscr-check.sh "$NEW" install/sd-system/boot.cmd) && ok "start-up script: ${out#ok }" || bad "start-up script: $out"
bc=$TMP/boot.cmd; bu=$TMP/dlzmod-update-boot
printf 'setenv dlzmod 1\necho "dlzmod test"\n' > "$bc"
withboot() {   # withboot <text> <sum>: the updater with that BOOT_CMD and BOOT_SUM
  T=$1 S=$2 awk '/^BOOT_SUM="/ { print "BOOT_SUM=\"" ENVIRON["S"] "\""; next }
    { print } /^BOOT_CMD=\$\(cat << .BOOT_EOF.$/ && ENVIRON["T"] != "" { print ENVIRON["T"] }' "$NEW" > "$bu"
}
withboot "$(cat "$bc")" ""; sum=$(bash install/release/bootscr-check.sh "$bu" "$bc" | sed -n 's/^BOOT_SUM is not the sha256 of the image of BOOT_CMD (\(.*\))$/\1/p')
[ ${#sum} = 64 ] || bad "start-up script: no image sum from a test text"
withboot "$(cat "$bc")" "$sum"
out=$(bash install/release/bootscr-check.sh "$bu" "$bc") && ok "start-up script: a test text with its sum passes" || bad "start-up script: a test text with its sum refused: $out"
# the image is the one the installer's own maker (install/dumper/mkscr.py, as mkimage) makes of the
# same text, time 0, no name; also for a text with a lone ")" line (the end of BOOT_CMD's heredoc)
for txt in "$(cat "$bc")" "$(printf 'echo a\n)\necho b')"; do
  printf '%s\n' "$txt" > "$TMP/t.cmd"
  bash -c 'eval "$(bash install/release/bootscr-check.sh --code "$1")"; BOOT_CMD=$(cat "$2"); boot_image "$3"' - "$bu" "$TMP/t.cmd" "$TMP/ours.scr"
  SOURCE_DATE_EPOCH=0 python3 -I install/dumper/mkscr.py -n '' "$TMP/t.cmd" "$TMP/ref.scr" > /dev/null
  cmp -s "$TMP/ours.scr" "$TMP/ref.scr" && ok "start-up script: the image = mkscr.py's ($(wc -l < "$TMP/t.cmd") lines)" || bad "start-up script: the image differs from mkscr.py's"
done
withboot "$(printf 'echo a\n)\necho b')" ""
[ "$(bash -c 'eval "$(bash install/release/bootscr-check.sh --code "$1")"; printf %s "$BOOT_CMD"' - "$bu")" = "$(printf 'echo a\n)\necho b')" ] \
  && ok "start-up script: a lone ')' line stays in BOOT_CMD" || bad "start-up script: a lone ')' line cuts BOOT_CMD"
withboot "$(cat "$bc")" "$(printf '%064d' 0)"
bash install/release/bootscr-check.sh "$bu" "$bc" > /dev/null && bad "start-up script: a wrong BOOT_SUM passes" || ok "start-up script: a wrong BOOT_SUM refused"
withboot "$(cat "$bc")" "$sum"
bash install/release/bootscr-check.sh "$bu" "$TMP/none.cmd" > /dev/null && bad "start-up script: a text with nothing to ship passes" || ok "start-up script: a text with nothing to ship refused"
printf 'setenv dlzmod 2\n' > "$TMP/other.cmd"
bash install/release/bootscr-check.sh "$bu" "$TMP/other.cmd" > /dev/null && bad "start-up script: a text unlike boot.cmd passes" || ok "start-up script: a text unlike boot.cmd refused"
# no U-Boot command that writes the eMMC or hardware; a write to the card (mmc 0) passes
for l in 'mmc dev 1' 'mmc write 0x42000000 0 100' 'fatwrite mmc 1:1 ${loadaddr} x 4' 'mw.l 0x1c20000 1' 'i2c dev 0' 'setenv a 1; gpt write mmc 0 x'; do
  printf '%s\n' "$l" > "$TMP/w.cmd"; withboot "$l" ""
  out=$(bash install/release/bootscr-check.sh "$bu" "$TMP/w.cmd")
  [[ $out == *"may write the eMMC or hardware"* ]] && ok "start-up script: '$l' refused" || bad "start-up script: '$l' not refused ($out)"
done
l='fatwrite mmc 0:2 ${loadaddr} dlzmod-boots 4'; printf '%s\n' "$l" > "$TMP/w.cmd"; withboot "$l" ""
out=$(bash install/release/bootscr-check.sh "$bu" "$TMP/w.cmd")
[[ $out == "BOOT_SUM is not"* ]] && ok "start-up script: a write to the card passes the command check" || bad "start-up script: '$l': $out"
# v0.3.0's full install widens the allowlist for later drop-ins: #96's Weston drop-in, v0.5.0's audio
# graph (and the graph in the snapshot, so a failed patch of it is put back)
al=$(sed -n '/^allowed() {/,/^}/p' "$NEW")
for e in 'weston-mackie.service.d:dlzmod.conf' 'mixergraph.js|mixergraph-dlzlite.js|mixergraph.js.orig|mixergraph-dlzlite.js.orig'; do
  grep -qF -- "$e" <<< "$al" && ok "allowlist takes $e" || bad "allowlist lacks $e"
done
grep -qF 'usr/local/share/evolve-a1/mixergraph-dlzlite.js' <<< "$(sed -n '/^SNAP_GLOBS=/,/"$/p' "$NEW")" \
  && ok "the snapshot holds the audio graph" || bad "the audio graph is not in SNAP_GLOBS"
# #346: every path the allowlist lets an update place is one the snapshot holds (SNAP_GLOBS), so a
# put-back can bring the old file back or remove a new one. The paths come from allowed()'s own
# patterns (a * as "x"), each made as a file in an empty tree that snap_list (the updater's own) must list
allow_paths() {   # the allowlist's patterns as paths, from the updater text on stdin
  python3 -c '
import re, sys
al = sys.stdin.read()
out = []
for d, names in re.findall(r"^\s*([A-Za-z0-9_./-]+)\) case \$b in ([^)]+)\) return 0", al, re.M):
    out += [d + "/" + n for n in names.split("|")]
m = re.search(r"case \$rest:\$b in\n(.*?)\n\s*esac", al, re.S)
for alts in re.findall(r"^\s*([A-Za-z0-9_.*:|-]+)\) return 0", m.group(1) if m else "", re.M):
    for a in alts.split("|"):
        rest, b = a.split(":")
        out.append("etc/systemd/system/" + rest + "/" + b)
print("\n".join(p.replace("*", "x") for p in out))'
}
snap_misses() {   # snap_misses <SNAP_GLOBS and snap_list text>: the allowed paths snap_list does not list
  local t=$TMP/tree-snap p
  rm -rf "$t"
  while IFS= read -r p; do mkdir -p "$(dirname "$t/$p")" && : > "$t/$p"; done <<< "$ap"
  comm -23 <(LC_ALL=C sort <<< "$ap") <(ROOT=$t bash -c "$1"'
    snap_list')
}
ap=$(sed -n '/^allowed() {$/,/^}$/p' "$NEW" | allow_paths)
na=$(grep -c . <<< "$ap")
no=$(bash -c "$(sed -n '/^allowed() {$/,/^}$/p' "$NEW")"'
  while IFS= read -r p; do allowed "$p" || echo "$p"; done' <<< "$ap")
[ "$na" -ge 20 ] && [ -z "$no" ] && ok "the allowlist read as $na paths, each one it takes" \
  || bad "the allowlist read as $na paths (want 20 or more), refused by it: $(echo $no)"
snapfn=$(sed -n '/^SNAP_GLOBS=/,/"$/p;/^snap_list() {/,/^}/p' "$NEW")
miss=$(snap_misses "$snapfn")
[ -z "$miss" ] && ok "every path an update may place is in the snapshot ($na paths)" || bad "placed but not in the snapshot: $(echo $miss)"
# the check can fail: SNAP_GLOBS without the udev rules
miss=$(snap_misses "$(sed 's# etc/udev/rules.d/\*dlzmod\*##' <<< "$snapfn")")
[ "$miss" = etc/udev/rules.d/xdlzmodx.rules ] && ok "and finds a path the snapshot lacks ($miss)" || bad "a snapshot without the udev rules: '$miss'"
# Ubuntu's own files (SYSTEM_FILES): exactly the ones the security packages change, nothing next to them
upfn() {   # upfn <name...>: those functions and lists of this updater, as text
  local n
  for n in "$@"; do
    case $n in
      SYSTEM_FILES|SNAP_GLOBS) sed -n "/^$n=\"/,/\"\$/p" "$NEW" ;;
      SELF_FILES) grep "^SELF_FILES=" "$NEW" ;;
      *) sed -n "/^$n() {/,/^}/p" "$NEW" ;;
    esac
  done
}
sysfiles=$(upfn SYSTEM_FILES | sed 's/^SYSTEM_FILES="//; s/"$//')
A=usr/lib/arm-linux-gnueabihf
want=$(printf '%s\n' usr/bin/{openssl,scp,sftp,ssh,ssh-add,ssh-keygen,ssh-keyscan} $A/engines-3/{afalg,loader_attic,padlock}.so \
  $A/lib{crypto,ssl}.so.3 $A/ossl-modules/legacy.so usr/lib/openssh/{sftp-server,ssh-pkcs11-helper,ssh-sk-helper} usr/sbin/sshd)
[ "$sysfiles" = "$want" ] && ok "SYSTEM_FILES: the 17 files" || bad "SYSTEM_FILES is another list: $(echo $sysfiles)"
takes() { bash -c "$(upfn SYSTEM_FILES allowed)"' ; allowed "$1"' _ "$1"; }
no=""; while IFS= read -r p; do takes "$p" || no="$no $p"; done <<< "$want"
[ -z "$no" ] && ok "the allowlist takes each of them" || bad "the allowlist refuses:$no"
yes=""
for p in etc/ssh/sshd_config etc/ssh/sshd_config.d/x.conf etc/ssh/ssh_config etc/ssh/moduli etc/ssh/ssh_host_ed25519_key \
    root/.ssh/authorized_keys etc/pam.d/sshd etc/default/ssh etc/ssl/openssl.cnf etc/shadow etc/apt/sources.list var/lib/dpkg/status \
    var/lib/dpkg/info/openssl.list usr/bin/ssh-agent usr/lib/openssh/ssh-keysign usr/bin/ssh-copy-id usr/bin/c_rehash usr/bin/bash \
    usr/sbin/sshd2 usr/sbin/init $A/libc.so.6 $A/libcrypto.so $A/libcrypto.so.3x $A/libcrypto.so.3.dlzmod-new $A/libssl.so.1.1 \
    $A/engines-3/x.so $A/ossl-modules/fips.so $A usr/lib/openssh usr/lib/openssh/x usr/lib/systemd/system/ssh.service \
    lib/arm-linux-gnueabihf/libcrypto.so.3 "$A/../arm-linux-gnueabihf/libcrypto.so.3" usr/bin/../bin/ssh ./usr/bin/ssh /usr/bin/ssh \
    root/.dlzlite boot/boot.scr usr/local/bin/flash-gd32.sh; do
  ! takes "$p" || yes="$yes $p"
done
[ -z "$yes" ] && ok "and no neighbour: settings, keys, dpkg's records, other libraries, a path with .." || bad "the allowlist takes:$yes"
# no updater has them in its SNAP_GLOBS. One without a list for them (before v0.10.0) has none of them in its
# stage, so the package's steps, which replace only what they find there, leave them out: the update goes
# through without them
T411=$TMP/sys; mkdir -p "$T411/card"
while IFS= read -r p; do mkdir -p "$(dirname "$T411/card/$p")"; echo "old $p" > "$T411/card/$p"; chmod 755 "$T411/card/$p"; done <<< "$want"
for t in $tags; do
  old=$(git -c safe.directory="$PWD" show "$t:$NEW" 2>/dev/null)
  l=$(ROOT=$T411/card bash -c "$(sed -n '/^SNAP_GLOBS=/,/"$/p;/^snap_list() {/,/^}/p' <<< "$old")"'; snap_list')
  if grep -q '^SYSTEM_FILES="' <<< "$old"; then what="the $t updater has them on a list of their own, not in SNAP_GLOBS"
  else what="the $t updater's stage has none of them"; fi
  grep -qF 'snap_list' <<< "$old" && [ -z "$l" ] && ok "$what" || bad "$what: no, it has $(echo $l)"
done
slist() { ROOT=$T411/card bash -c "$(upfn SYSTEM_FILES system_list)"'; system_list'; }
[ "$(slist)" = "$want" ] && ok "the snapshot takes all of them" || bad "system_list: $(slist | tr '\n' ' ')"
grep -qF 'snap_list > "$STATE/previous.list.new" && system_list >> "$STATE/previous.list.new"' "$NEW" && ok "and it is asked for them" || bad "the snapshot does not use system_list"
mv "$T411/card/usr/bin/scp" "$T411/scp"; ln -s ssh "$T411/card/usr/bin/scp"; chmod 4755 "$T411/card/usr/bin/sftp"
[ "$(slist)" = "$(grep -vx 'usr/bin/s\(cp\|ftp\)' <<< "$want")" ] && ok "but not a link or a setuid file in their place" || bad "system_list with a link and a setuid file: $(slist | tr '\n' ' ')"
rm "$T411/card/usr/bin/scp"; mv "$T411/scp" "$T411/card/usr/bin/scp"; chmod 755 "$T411/card/usr/bin/sftp"
# their shape: a plain file in place of the old one with its mode, and only with the old one in the snapshot
mkdir -p "$T411/state"; f=$A/libcrypto.so.3
# what the package's step makes of them (install_ubuntu_files): first the list as it ships, then with all of
# SYSTEM_FILES in it, as when OpenSSL is taken in: each over the card's own with its mode, never one the
# card lacks (an older updater's stage has none), never through a link
# ubu [<code run in the stage>] [<the card's root, when the stage is not the card>]
ubu() { rm -rf "$T411/u"; cp -a "$T411/card" "$T411/u"; (cd "$T411/u" && eval "${1:-:}"); MNT=$T411/u TOOLS=/none bash -c 'set -e; . install/apply-mod.sh; install_ubuntu_files "$@"' _ "${@:2}" 2>&1; }
NOTYET="does not place them yet" LACKS="does not have them as plain files:"
out=$(ubu); changed=$(while IFS= read -r p; do cmp -s "$T411/card/$p" "$T411/u/$p" || echo "$p"; done <<< "$want")
[ "$changed" = "$(cat "$DLZMOD_UBUNTU/files.txt")" ] && [ "$(wc -l <<< "$changed")" = 10 ] && ! grep -qE 'openssl|libcrypto|libssl|engines-3|ossl-modules' <<< "$changed" \
  && ok "the package's step replaces OpenSSH's 10 files; OpenSSL's 7 stay as on the card" || bad "the shipped list replaces: $(echo $changed)"
SHIPPED=$DLZMOD_UBUNTU; DLZMOD_UBUNTU=$TMP/ubuntu-all; cp -r "$SHIPPED" "$DLZMOD_UBUNTU"; echo "$want" > "$DLZMOD_UBUNTU/files.txt"
while IFS= read -r p; do mkdir -p "$DLZMOD_UBUNTU/${p%/*}"; echo "new $p" > "$DLZMOD_UBUNTU/$p"; done <<< "$want"
chmod 700 "$T411/card/usr/bin/ssh"; out=$(ubu); chmod 755 "$T411/card/usr/bin/ssh"
no=$(while IFS= read -r p; do [ "$(cat "$T411/u/$p")" = "new $p" ] || echo "$p"; done <<< "$want")
[ -z "$no" ] && [ "$(stat -c %a "$T411/u/usr/bin/ssh" "$T411/u/usr/bin/scp" | tr '\n' ' ')" = "700 755 " ] && grep -q ": 17 files as" <<< "$out" && ! grep -q "left out" <<< "$out" \
  && ok "with all 17 on the list it replaces all 17, each with the old one's mode" || bad "install_ubuntu_files: $out; old: $(echo $no)"
out=$(ubu 'rm usr/sbin/sshd usr/bin/scp; ln -s ssh usr/bin/scp')
[ ! -e "$T411/u/usr/sbin/sshd" ] && [ "$(readlink "$T411/u/usr/bin/scp")" = ssh ] \
  && grep -qF "$LACKS /usr/bin/scp /usr/sbin/sshd" <<< "$out" && ! grep -qF "$NOTYET" <<< "$out" \
  && ok "but none the card lacks or has as a link, and says which" || bad "install_ubuntu_files added a file: $out"
out=$(ubu 'rm -r usr' "$T411/card"); [ -z "$(find "$T411/u" -type f)" ] && grep -q "17 files left out, .*$NOTYET" <<< "$out" && ! grep -qF "$LACKS" <<< "$out" \
  && ok "an older updater's stage: nothing added, said so" || bad "an older updater's stage: $out"
# the updater's stage never has a link or a setuid file: those are the card's, not the updater's reason
rm -rf "$T411/c4"; cp -a "$T411/card" "$T411/c4"; rm "$T411/c4/usr/sbin/sshd"; ln -sf ssh "$T411/c4/usr/bin/scp"; chmod 4755 "$T411/c4/usr/bin/sftp"
out=$(ubu 'rm -r usr' "$T411/c4"); grep -q "14 files left out, .*$NOTYET" <<< "$out" && grep -qF "$LACKS /usr/bin/scp /usr/bin/sftp /usr/sbin/sshd" <<< "$out" \
  && ok "both reasons at once, each with its own files" || bad "the two reasons: $out"
grep -qxF '  [ ! -f "$MNT/usr/local/sbin/dlzmod-update" ] || card=""' install/apply-mod.sh && grep -qxF '  install_ubuntu_files "$card"' install/apply-mod.sh \
  && ok "an update compares its stage with the card itself" || bad "an update does not look at the card for the reason"
mv "$DLZMOD_UBUNTU/usr/sbin/sshd" "$T411/sshd.kept"; ubu > /dev/null && bad "a package without one of them installs" || ok "a file missing in the package stops the step"
DLZMOD_UBUNTU=$SHIPPED
# the released updaters that know them (v0.10.0 on), each with its own functions on a small card: snapshot and
# stage, then this package's step, then its allowlist, shape check and placing. (Not here: its sandbox, the
# library check and the rest of the package's steps)
oldplaces() {   # oldplaces <file with an updater>: what it refuses or cannot do; the card is $T411/c5
  rm -rf "$T411/c5" "$T411/w5"; cp -a "$T411/card" "$T411/c5"; mkdir -p "$T411/c5/state" "$T411/w5"
  ROOT=$T411/c5 STATE=$T411/c5/state WORK=$T411/w5 REPORT=$T411/w5/report SUM=sum LC_ALL=C bash -c 'set -u
    log() { :; }; refuse() { echo "refused: $*"; exit 1; }; later() { echo "later: $*"; exit 1; }; unshare() { :; }; setpriv() { :; }
    '"$(NEW=$1; upfn SYSTEM_FILES SNAP_GLOBS system_list snap_list take_snapshot fill_stage list_changes allowed system_ok shape_ok place)"'
    take_snapshot; fill_stage
    (set -e; MNT=$S TOOLS=/none; . install/apply-mod.sh; install_ubuntu_files "$ROOT") >> "$REPORT" || refuse "the step"
    list_changes
    while IFS= read -r p; do allowed "$p" && shape_ok "$p" || refuse "$p"; done <<< "$changed"
    while IFS= read -r p; do place "$p" || refuse "placing $p"; done <<< "$changed"' 2>&1
}
n=0
for t in $tags; do
  git -c safe.directory="$PWD" show "$t:$NEW" > "$TMP/upd-tag" 2>/dev/null; grep -q '^SYSTEM_FILES="' "$TMP/upd-tag" || continue
  n=$((n + 1))
  out=$(oldplaces "$TMP/upd-tag")
  no=$(while IFS= read -r p; do
    if grep -qxF "$p" "$SHIPPED/files.txt"; then w="new $p"; else w="old $p"; fi
    [ "$(cat "$T411/c5/$p") $(stat -c %a "$T411/c5/$p")" = "$w 755" ] || echo "$p"; done <<< "$want")
  [ -z "$out$no" ] && [ "$(grep -c '^placed ' "$T411/w5/report")" = 10 ] \
    && ok "the $t updater places OpenSSH's 10 files, OpenSSL's 7 stay" || bad "the $t updater: $out; wrong: $(echo $no)"
  rm -rf "$T411/c3" "$T411/st3"; mv "$T411/c5/state" "$T411/st3"; mv "$T411/c5" "$T411/c3"
  LC_ALL=C ROOT=$T411/c3 STATE=$T411/st3 REPORT=$T411/report bash -c 'set -u; on_term() { :; }
    '"$(upfn SYSTEM_FILES SNAP_GLOBS system_list snap_list extra_dropins clean_new SELF_FILES restore)"'; restore keep-settings' \
    && diff -r "$T411/card" "$T411/c3" > /dev/null && ok "and this updater puts the old ones back from its snapshot" || bad "Go Back from the $t updater's snapshot: $(diff -r "$T411/card" "$T411/c3" | head -3)"
done
[ $n -gt 0 ] || bad "no released updater that knows them among the tags here (git fetch --tags)"
shp() {   # shp <taken|refused> <what> [<code run on the stage and card>]
  local got
  rm -rf "$T411/stage" "$T411/c2"; cp -a "$T411/card" "$T411/stage"; cp -a "$T411/card" "$T411/c2"
  printf '%s\n' "$want" > "$T411/state/previous.list"; echo new > "$T411/stage/$f"
  (cd "$T411" && eval "${3:-:}")
  got=$(S=$T411/stage ROOT=$T411/c2 STATE=$T411/state bash -c "$(upfn SYSTEM_FILES system_ok shape_ok)"'; shape_ok "$1" && echo taken || echo refused' _ "$f")
  [ "$got" = "$1" ] && ok "a library $2: $1" || bad "a library $2: $got"
}
shp taken "replaced"
shp refused "removed" 'rm stage/$f'
shp refused "turned into a link" 'ln -sf /etc/shadow stage/$f'
shp refused "emptied" ': > stage/$f'
shp refused "with another mode" 'chmod 777 stage/$f'
shp refused "made setuid" 'chmod 4755 stage/$f'
shp refused "the card does not have" 'rm c2/$f'
shp refused "that is a link on the card" 'ln -sf /x c2/$f'
shp refused "the snapshot does not hold" 'sed -i /libcrypto/d state/previous.list'

# a put-back with these files: run with the updater's own functions, on a tree, with an openssl, systemctl
# and udevadm in PATH that only say they were called (they need the library that may be broken)
mkdir -p "$T411/bin"
for c in openssl systemctl udevadm kmod; do printf '#!/bin/sh\necho %s >> "%s/called"\nexit 127\n' "$c" "$T411" > "$T411/bin/$c"; chmod 755 "$T411/bin/$c"; done
back() {   # back [<text to put in place of the updater's functions>]: restore on $T411/c3; its status
  PATH=$T411/bin:$PATH LC_ALL=C ROOT=$T411/c3 STATE=$T411/st3 REPORT=$T411/report bash -c 'set -u; on_term() { :; }
    '"${1:-$(upfn SYSTEM_FILES SNAP_GLOBS system_list snap_list extra_dropins clean_new SELF_FILES restore)}"'; restore keep-settings'
}
card3() {   # card3 <old|new>: a card half way through an update, with an older updater's snapshot or this one's
  rm -rf "$T411/c3" "$T411/st3" "$T411/called"; cp -a "$T411/card" "$T411/c3"; mkdir -p "$T411/st3" "$T411/c3/srv" "$T411/c3/usr/local/sbin"
  echo old > "$T411/c3/srv/app.js"
  { echo srv/app.js; [ "$1" = old ] || printf '%s\n' "$want"; } | LC_ALL=C sort > "$T411/st3/previous.list"
  tar -cpf "$T411/st3/previous.tar" -C "$T411/c3" -T "$T411/st3/previous.list"
  echo new > "$T411/c3/srv/app.js"; echo x > "$T411/c3/usr/local/sbin/dlzmod-added"
}
diff3() {   # what still differs from the card before the update
  [ "$(cat "$T411/c3/srv/app.js")" = old ] || echo "srv/app.js"
  [ ! -e "$T411/c3/usr/local/sbin/dlzmod-added" ] || echo "usr/local/sbin/dlzmod-added"
  diff -r "$T411/card/usr" "$T411/c3/usr" | grep -v '^Only in .*/c3/usr: local$'
}
card3 old; back && [ -z "$(diff3)" ] \
  && ok "a put-back from an older updater's snapshot (without them) leaves the libraries and sshd on the card" || bad "a put-back from an older snapshot: $(diff3 | head -3)"
# (it can fail: the same files as part of SNAP_GLOBS would be removed, and the card would not start again)
card3 old; back "$(upfn SYSTEM_FILES SNAP_GLOBS system_list snap_list extra_dropins clean_new SELF_FILES restore | sed "s#^SNAP_GLOBS=\"#&$f #")"
[ ! -e "$T411/c3/$f" ] && ok "(and in SNAP_GLOBS it would have removed libcrypto: why they are a list of their own)" || bad "the control kept libcrypto"
card3 new; rm "$T411/c3/$f"; echo x > "$T411/c3/$f"; chmod 755 "$T411/c3/$f"; echo half > "$T411/c3/$f.dlzmod-new"
: > "$T411/c3/$A/libssl.so.3"; rm "$T411/c3/usr/bin/openssl"; ln -f "$T411/c3/$f" "$T411/inuse"
back && [ -z "$(diff3)" ] && ok "a broken libcrypto and libssl, no openssl, a cut-off temp file: all put back, the temp file gone" || bad "a put-back with a broken library: $(diff3 | head -3)"
[ ! -e "$T411/called" ] && ok "and nothing that needs the library was called" || bad "the put-back called: $(sort -u "$T411/called" | tr '\n' ' ')"
[ "$(cat "$T411/inuse")" = x ] && ok "by rename: a program that has the file open keeps its own" || bad "the put-back wrote into the file in place"
card3 new; ln -f "$T411/c3/$f" "$T411/inuse"; mkdir -p "$T411/stage/$A"; rm -f "$T411/stage/$f"; echo new > "$T411/stage/$f"; chmod 755 "$T411/stage/$f"
S=$T411/stage ROOT=$T411/c3 REPORT=$T411/report bash -c "$(upfn place)"'; place "$1"' _ "$f" && [ "$(cat "$T411/c3/$f")" = new ] \
  && [ "$(cat "$T411/inuse")" = "old $f" ] && ok "placed by rename too" || bad "the library was not placed by rename"

# the library check (LIB_CHECK), with stand-ins for systemd and udevadm: anything that does not work
# refuses (216); only a kill for memory is another try (137)
lc=$(sed -n "/^LIB_CHECK=\$(cat << 'LIB_CHECK_EOF'\$/,/^LIB_CHECK_EOF\$/p" "$NEW" | sed '1d;$d' \
  | sed "s#/usr/lib/systemd/systemd#$T411/l/systemd#; s#/usr/bin/udevadm#$T411/l/udevadm#; s#/lib/ld-linux-armhf.so.3#$T411/l/loader#")
mkdir -p "$T411/l/usr/bin"
libcheck() {   # libcheck <systemd's exit> <udevadm's> <openssl's> <its exit for a file that was not signed> <the library loaded instead> <the loader's end>
  local i=0 c
  printf '#!/bin/sh\nfor l in libcrypto libssl; do printf "\\t%%s.so.3 => %%s/%%s.so.3 (0x1)\\n" $l "%s" $l; done\n' "${5:-$T411/l/$A}" > "$T411/l/loader"
  echo "${6:-}" >> "$T411/l/loader"
  for c in systemd udevadm usr/bin/openssl; do
    i=$((i + 1))
    printf '#!/bin/sh\ncase " $* " in *" -in sig "*) [ %s != 137 ] || kill -9 $$; exit %s ;; esac\n[ "$LD_BIND_NOW:$LD_LIBRARY_PATH" = "1:%s" ] || exit 99\n[ %s != 137 ] || kill -9 $$\nexit %s\n' \
      "$4" "$4" "$T411/l/$A" "${!i}" "${!i}" > "$T411/l/$c"
  done
  chmod 755 "$T411"/l/{loader,systemd,udevadm,usr/bin/openssl}
  bash -c "$lc" _ "$T411/l" key pkg sig > "$T411/lc.out" 2>&1; echo $?
}
for c in "0 0 0 1 0" "127 0 0 1 216" "139 0 0 1 216" "0 1 0 1 216" "0 0 1 1 216" "137 0 0 1 137" "0 0 137 1 137" "0 0 0 0 216" "0 0 0 137 137"; do
  read -r c1 c2 c3 c4 cw <<< "$c"; got=$(libcheck "$c1" "$c2" "$c3" "$c4")
  [ "$got" = "$cw" ] && ok "library check, systemd/udev/openssl/openssl on an unsigned file exit $c1/$c2/$c3/$c4: $cw" \
    || bad "library check $c1/$c2/$c3/$c4: $got, not $cw ($(cat "$T411/lc.out"))"
done
[ "$(libcheck 0 0 0 1 /usr/lib/arm-linux-gnueabihf)" = 216 ] && ok "library check: the card's own library loaded instead of the new one: 216" || bad "a new library that is not loaded passes"
[ "$(libcheck 0 0 0 1 '' 'kill -9 $$')" = 137 ] && ok "library check: the loader stopped for memory: 137, another try" || bad "a stopped loader is taken for a bad library"
[ "$(libcheck 0 0 0 1 '' 'exit 1')" = 0 ] && ok "library check: what the loader lists counts, not its exit" || bad "the loader's exit counts"
grep -qF '/bin/bash -c "$LIB_CHECK" _ /run/sb/stage "$KEY" /run/sb/package.tar /run/sb/package.tar.sig' "$NEW" && grep -qF 'guards_ok && libs_ok; then' "$NEW" \
  && grep -qE '^ +216\) refuse ' "$NEW" && ok "it runs in the sandbox before anything is placed, and on the card before the updater itself is" || bad "the library check is not used"

# #346: patch.py's own exit code for an anchor that does not fit (ANCHOR_MISS), which the sandbox turns
# into "does not fit this firmware" (213); any other failure of its check is another code
am=$(sed -n 's/^ANCHOR_MISS = \([0-9]*\)$/\1/p' install/patch.py)
printf 'nothing of the firmware\n' > "$TMP/nofit.js"
python3 install/patch.py --check app "$TMP/nofit.js" > /dev/null 2>&1; rc=$?
[ -n "$am" ] && [ "$rc" = "$am" ] && ok "patch.py: an anchor that does not fit exits $am" || bad "patch.py: an anchor that does not fit exits $rc (ANCHOR_MISS '$am')"
python3 install/patch.py --check nothing "$TMP/nofit.js" > /dev/null 2>&1; rc=$?
[ "$rc" != 0 ] && [ "$rc" != "$am" ] && ok "patch.py: another failure exits $rc, not $am" || bad "patch.py: a usage error exits $rc"
grep -qF "[ \"\$c\" != $am ] || exit 213" "$NEW" && ok "the sandbox turns $am (and only it) into 213" || bad "the sandbox does not map patch.py's $am to 213"
# #346: the load check of the patched files (the updater's NODE_CHECK in its sandbox, the installer's
# check_bundles), with a stand-in for /usr/bin/node: only a parse error refuses; a check that cannot
# run (exit 127, node's own error without a SyntaxError line) goes on with one line; a signal passes on
# (the updater: later). And the sandbox runs it by its path in a clean shell of its own
NT=$TMP/nodecheck; mkdir -p "$NT/stage/srv" "$NT/stage/usr/local/share/evolve-a1" "$NT/pkg/mod"
for f in srv/app.js srv/server.js usr/local/share/evolve-a1/mixergraph-dlzlite.js usr/local/share/evolve-a1/mixergraph.js; do
  : > "$NT/stage/$f"
done
: > "$NT/pkg/package.env"
cat > "$NT/node" << EOF
#!/bin/bash
case \$(cat "$NT/mode") in
  ok) exit 0 ;;
  syntax) printf '%s:2\n} x\n^\n\nSyntaxError: Unexpected token x\n    at wrapSafe (node:internal)\n\nNode.js v18\n' "\${@: -1}" >&2; exit 1 ;;
  long) { printf '%s:1\n' "\${@: -1}"; head -c 900000 /dev/zero | tr '\0' 'a'
          printf '\n   ^\n\nSyntaxError: Unexpected token x\n    at wrapSafe (node:internal)\n\nNode.js v18\n'; } >&2; exit 1 ;;
  notfound) printf 'node:internal/modules/cjs/loader:1080\n  throw err;\n\nError: Cannot find module\n' >&2; exit 1 ;;
  nostart) echo "node: cannot start" >&2; exit 127 ;;
  killed) kill -9 \$\$ ;;
esac
EOF
chmod 755 "$NT/node"
nc=$(sed -n "/^NODE_CHECK=\$(cat << 'NODE_CHECK_EOF'\$/,/^NODE_CHECK_EOF\$/p" "$NEW" | sed '1d;$d' | sed "s#/usr/bin/node#$NT/node#g")
cb=$(sed -n '/^check_bundles() {$/,/^}$/p' install/card-core.sh | sed "s#/usr/bin/node#$NT/node#g")
[ -n "$nc" ] && [ -n "$cb" ] && ! grep -qw node <<< "$(sed "s#$NT/node##g" <<< "$nc" | grep -v '^ *#' | grep -v 'echo')" \
  && ok "the load check found in both, node only by its path" || bad "the load check: NODE_CHECK or check_bundles not found, or node called by name"
# both run the same short program, not node --check (its ~800 KB of output is cut to 64 KB in a pipe)
chkjs() { sed -n "/^ *$1='/,/^}'\$/p" | sed "1s/^ *$1='//"; }
[ -n "$(chkjs CHK <<< "$nc")" ] && [ "$(chkjs CHK <<< "$nc")" = "$(chkjs chk <<< "$cb")" ] \
  && ! grep -qF -- "$NT/node --check" <<< "$nc$cb" \
  && ok "the load check: the same program in both, not node --check" || bad "the load check: the updater's and the installer's programs differ, or node --check is used"
# no here-string or here-document: bash puts a large one (node's ~800 KB output) in a temp file, and
# the update sandbox's /tmp is a 64k tmpfs (case 85c in update.sh shows it there)
! grep -v '^ *#' <<< "$nc$cb" | grep -q '<<' && ok "the load check feeds node's output through a pipe, not a temp file" \
  || bad "the load check uses a here-string or here-document: a large one does not fit the sandbox's /tmp"
# long: node repeats the failing source line, for a bundle one minified line of ~800 KB; the timeout
# stands for the updater's TimeoutStartSec (a check that takes minutes must fail here, not on the mixer)
for m in ok syntax long notfound nostart killed; do
  echo "$m" > "$NT/mode"
  o=$(env -i PATH=/usr/bin:/bin timeout 30 bash -c "$nc" _ "$NT/stage" 2>&1); rc=$?
  oi=$(MNT=$NT/stage TOOLS=$NT/pkg/mod timeout 30 bash -c 'set -Eeuo pipefail; die() { echo "$*"; exit 1; }; '"$cb"'; check_bundles' 2>&1); ri=$?
  case $m in
    ok) [ "$rc" = 0 ] && [ -z "$o" ] && [ "$ri" = 0 ] ;;
    syntax|long) [ "$rc" = 215 ] && grep -q "does not load: SyntaxError: Unexpected token x" <<< "$o" && [ "$ri" = 1 ] \
              && grep -q "SyntaxError: Unexpected token x), the card is not finished" <<< "$oi" ;;
    notfound|nostart) [ "$rc" = 0 ] && [ "$(grep -c "the load check could not run" <<< "$o")" = 4 ] && [ "$ri" = 0 ] \
              && [ "$(grep -c "the load check could not run" <<< "$oi")" = 4 ] ;;
    killed) [ "$rc" = 137 ] && grep -q "exit 137" <<< "$o" && [ "$ri" = 0 ] ;;
  esac && ok "load check, node $m: updater exit $rc, installer exit $ri" || bad "load check, node $m: updater exit $rc ($o), installer exit $ri ($oi)"
done
grep -qF '/usr/bin/env -i PATH=/usr/bin:/bin /bin/bash -c "$NODE_CHECK" _ /run/sb/stage' "$NEW" \
  && [ "$(grep -c 'kill -9 -1' "$NEW")" = 1 ] && ! grep -q 'apply-mod.sh.*node --check\|^ *node --check' "$NEW" \
  && ok "the sandbox runs the load check in a clean shell of its own, after the steps' processes are gone" \
  || bad "the sandbox does not run NODE_CHECK in a clean shell of its own"

# 2. Checks only (DLZMOD_CHECK_ONLY=1): this updater's checks of steps 1 and 2 (signature, package
# shape, model, firmware, version, guards) on a fixture tree, against packages made here the way
# mkpackage.sh lays them out, signed with throwaway keys. Never as root: the mode writes nothing, and
# a run that is not in it must not get far.
[ "$(id -u)" != 0 ] || { bad "runs as a normal user only (not root)"; exit 1; }
for c in openssl cpio gzip tar sha256sum; do command -v $c > /dev/null || { bad "needs $c"; exit 1; }; done
TK=$TMP/keys; mkdir -p "$TK"
for k in release release2 dev other; do
  openssl genpkey -algorithm ed25519 -out "$TK/$k.pem" 2> /dev/null && openssl pkey -in "$TK/$k.pem" -pubout -out "$TK/$k.pub" \
    || { bad "no ed25519 key from openssl"; exit 1; }
done
GUARDS=$(sed -n '/^GUARDS="/,/"$/p' "$NEW" | sed 's/^GUARDS="//; s/"$//')
GUARD_SRC=$(sed -n '/^GUARD_SRC="/,/"$/p' "$NEW" | sed 's/^GUARD_SRC="//; s/"$//' | tr '\n' ' ')
SERVER_MARKERS=$(sed -n "/^SERVER_MARKERS='/,/'\$/p" "$NEW" | sed "s/^SERVER_MARKERS='//; s/'\$//")
VER=$(tr -d '\r\n' < VERSION)
R=$TMP/root D=$TMP/data U=$TMP/data/dlzmod-update

# fixture(): a fresh card tree as the installer leaves it, as far as these checks read it: the trusted
# keys (release + release2 + dev, a developer card), the XS mark and its GD32 marker, the firmware,
# the installed version, the guards, the update unit and its links, server.js's refusals
fixture() {
  rm -rf "$R" "$D"; mkdir -p "$R/root" "$R/var/lib/dpkg" "$R/var/lib/dlzmod-update" "$R/srv" \
    "$R/usr/local/share/dlzmod-keys" "$R/usr/local/sbin" "$R/etc/systemd/system/sysinit.target.wants" \
    "$R/etc/systemd/system/multi-user.target.wants" "$U"
  cp "$TK/release.pub" "$TK/release2.pub" "$TK/dev.pub" "$R/usr/local/share/dlzmod-keys/"
  : > "$R/root/.dlzlite"; : > "$R/root/.gd32-loaded-firmware-dlzlite-154.bin"
  printf 'Package: evolve-node\nStatus: install ok installed\nVersion: 3297\n' > "$R/var/lib/dpkg/status"
  echo '{"version": "1.2.0 build 1731"}' > "$R/srv/srv_data.json"
  echo "$VER" > "$R/var/lib/dlzmod-update/version"
  local i=0 sum f src
  while read -r sum f; do
    i=$((i + 1)); src=$(echo $GUARD_SRC | cut -d' ' -f$i)
    mkdir -p "$(dirname "$R/$f")" && cp "install/$src" "$R/$f"
  done <<< "$GUARDS"
  ln -s /etc/systemd/system/dlzmod-emmc-ro.service "$R/etc/systemd/system/sysinit.target.wants/dlzmod-emmc-ro.service"
  ln -s /etc/systemd/system/dlzmod-update.service "$R/etc/systemd/system/multi-user.target.wants/dlzmod-update.service"
  cp install/sd-system/dlzmod-update.service "$R/etc/systemd/system/"
  install -m 755 "$NEW" "$R/usr/local/sbin/dlzmod-update"
  printf '%s\n' "$SERVER_MARKERS" > "$R/srv/server.js"
}
# mkpkg <name> [<code in pkg/>] [<code in the outer folder>]: $TMP/<name>.tar and .sig, signed with
# the key in SIGNKEY (default dev); the code hooks run before the manifests are made (as update.sh's craft)
setchan() { sed -i "s/^CHANNEL=.*/CHANNEL=$1/" package.env; }
mkpkg() {
  local b=$TMP/build-$1 top=dlzmod-$VER-dev-test
  rm -rf "$b"; mkdir -p "$b/r/pkg/mod/app-mod" "$b/r/pkg/mod/server-mod" "$b/r/pkg/mod/graph-mod" "$b/r/pkg/mod/keys" "$b/$top"
  local m=$b/r/pkg/mod
  for f in card-core.sh check-rootfs.sh apply-mod.sh patch.py modversion.py; do cp "install/$f" "$m/"; done
  local d p
  for d in app-mod server-mod; do   # each mod's parts.txt and its parts, as mkpackage.sh puts them in
    cp "install/$d/parts.txt" "$m/$d/"
    while IFS= read -r p; do cp "install/$d/$p" "$m/$d/"; done < <(awk '{ sub(/#.*/, ""); gsub(/[ \t\r]/, "") } NF' "install/$d/parts.txt")
  done
  cp install/graph-mod/dlzmod-graph.js "$m/graph-mod/"
  cp -r install/sd-system "$m/sd-system"
  cp -r "$DLZMOD_UBUNTU" "$m/ubuntu"
  cp "$TK/release.pub" "$TK/release2.pub" "$TK/dev.pub" "$m/keys/"
  echo "$VER" > "$b/r/pkg/VERSION"
  printf '%s\n' "DLZMOD_VERSION=$VER" MODEL=XS MODELS=XS,full-size EVOLVE_NODE=3297 REINSTALL=no PLACEHOLDER=no \
    DRYRUN_ONLY=no BUILT=2026-01-01T00:00:00Z COMMIT=test BUILD=dev-test CHANNEL=dev > "$b/r/pkg/package.env"
  (cd "$b/r/pkg" && eval "${2:-:}" && find . -type f ! -name manifest | LC_ALL=C sort | sed 's#^\./##' | xargs sha256sum > manifest) || return 1
  (cd "$b/r" && find . | LC_ALL=C sort | cpio -o -H newc --quiet) | gzip -9 -n > "$b/$top/initrd.cpio.gz"
  cp "$b/r/pkg/package.env" "$b/$top/package.env"
  (cd "$b/$top" && eval "${3:-:}" && sha256sum initrd.cpio.gz package.env > manifest) || return 1
  tar --format=ustar -cf "$TMP/$1.tar" -C "$b" "$top" && rm -rf "$b"
  sign "$TMP/$1.tar" "${SIGNKEY:-dev}"
}
sign() { openssl pkeyutl -sign -inkey "$TK/$2.pem" -rawin -in "$1" -out "$1.sig"; }
put() { cp "$TMP/$1.tar" "$U/dlzmod-$1.tar"; [ ! -e "$TMP/$1.tar.sig" ] || cp "$TMP/$1.tar.sig" "$U/dlzmod-$1.tar.sig"; }
flip() { printf "$(printf '\\%03o' $(( $(od -An -tu1 -j4000 -N1 "$1") ^ 1 )))" | dd of="$1" bs=1 seek=4000 conv=notrunc 2> /dev/null; }
# a fingerprint of everything in the trees (names, sizes, modes, times, content) and the updater's
# temp files: a checks-only run must leave all of it as it was
tree() { (cd "$TMP" && find root data -printf '%p %s %m %T@ %l\n' | LC_ALL=C sort; find root data -type f -exec sha256sum {} + | LC_ALL=C sort)
  ls /tmp | grep '^dlzmod-' || true; }
OUT=$TMP/out
check() {   # check <expected text> [<label>]: a checks-only run, its last line, and nothing changed
  local before; before=$(tree)
  DLZMOD_CHECK_ONLY=1 DLZMOD_ROOT=$R DLZMOD_DATA=$D bash "$NEW" > "$OUT" 2>&1; echo "rc=$?" >> "$OUT"
  if grep -qF -- "$1" "$OUT"; then ok "${2:-$1}"; else bad "${2:-$1}: got $(grep -v '^rc=' "$OUT" | tail -1)"; sed 's/^/    | /' "$OUT"; fi
  [ "$(tree)" = "$before" ] || bad "${2:-$1}: the run changed the trees or left temp files"
}
fresh() { fixture; rm -f "$U"/*; }

# #180: a package without a file apply-mod.sh puts on the card must be refused before anything
# changes, by the update (its list + GUARD_SRC) and by the install (card-core.sh's list); a file only
# missed by apply-mod.sh would make the update fail halfway, where only the rollback catches it.
# Only apply-mod.sh is read: files card-core.sh or the updater use themselves stay in their lists by hand
echo "-- the completeness lists hold every file apply-mod.sh takes"
missing=$(python3 - <<'EOF'
import re
am = open('install/apply-mod.sh', encoding='utf-8').read()
used = {'sd-system/' + n for n in re.findall(r'"\$s/([A-Za-z0-9._/-]+)"', am)}
used |= {n for n in re.findall(r'"\$TOOLS/([A-Za-z0-9._/-]+)"', am) if not n.startswith('../')}
loopvars = set()
for var, items, body in re.findall(r'for (\w+) in ([^;]+); do\n(.*?)\n\s*done', am, re.S):
    for suf in re.findall(r'"\$s/\$' + var + r'([A-Za-z0-9._/-]*)"', body):
        used |= {'sd-system/' + i + suf for i in items.split()}
        loopvars.add(var)
# every line that names a package file must be one of the forms above: a new form (unquoted, ${s},
# a loop on one line, another variable) fails here instead of slipping past the check
lv = '|'.join(loopvars) or '-'
for n, line in enumerate(am.split('\n'), 1):
    code = line.split('#', 1)[0]
    if not re.search(r'\$\{?(s|TOOLS)\b', code) or re.match(r'\s*local s=\$TOOLS/sd-system\b', code):
        continue
    rest = re.sub(r'"\$s/[A-Za-z0-9._/-]+"|"\$TOOLS/[A-Za-z0-9._/-]+"|"\$s/\$(' + lv + r')[A-Za-z0-9._/-]*"', '', code)
    if re.search(r'\$\{?(s|TOOLS)\b', rest):
        print('apply-mod.sh:%d: a package file in a form this check does not read: %s' % (n, line.strip()))
for known in ('sd-system/dlzmod-netlog.service', 'sd-system/dlzmod-cardcheck', 'sd-system/ssh.service.d/dlzmod.conf'):
    if known not in used: print('apply-mod.sh: %s not found, the parse is broken' % known)
def listed(path, start):
    s = open(path, encoding='utf-8').read()
    i = s.index(start)
    return set(s[i:s.index('; do', i)].split())
upd = listed('install/sd-system/dlzmod-update', 'for f in apply-mod.sh')
upd |= set(re.search(r'^GUARD_SRC="([^"]*)"', open('install/sd-system/dlzmod-update', encoding='utf-8').read(), re.M).group(1).split())
core = listed('install/card-core.sh', 'for f in check-rootfs.sh')
if '|| missing="$missing ubuntu/files.txt"' in open('install/card-core.sh', encoding='utf-8').read(): core.add('ubuntu/files.txt')
if len(used) < 32: print('apply-mod.sh: only %d files found, the parse is broken' % len(used))
for f in sorted(used - upd): print('the update does not check ' + f)
for f in sorted(used - core): print('the install does not check ' + f)
EOF
)
[ -z "$missing" ] && ok "every file apply-mod.sh takes is checked by the update and the install" \
  || { bad "completeness lists:"; sed 's/^/    | /' <<< "$missing"; }

echo "-- checks only: the entry guard"
fixture
out=$(DLZMOD_CHECK_ONLY=yes DLZMOD_ROOT=$R DLZMOD_DATA=$D bash "$NEW" 2>&1); rc=$?
[ $rc = 2 ] && ok "another value than 1: refused ($out)" || bad "DLZMOD_CHECK_ONLY=yes: rc $rc, $out"
out=$(DLZMOD_CHECK_ONLY=1 DLZMOD_ROOT=$R bash "$NEW" 2>&1); rc=$?
[ $rc = 2 ] && ok "without DLZMOD_DATA: refused" || bad "without DLZMOD_DATA: rc $rc, $out"
out=$(DLZMOD_CHECK_ONLY=1 DLZMOD_ROOT=/ DLZMOD_DATA=$D bash "$NEW" 2>&1); rc=$?
[ $rc = 2 ] && ok "DLZMOD_ROOT=/: refused" || bad "DLZMOD_ROOT=/: rc $rc, $out"
out=$(DLZMOD_CHECK_ONLY=1 DLZMOD_DATA=$D bash "$NEW" 2>&1); rc=$?
[ $rc = 2 ] && ok "without DLZMOD_ROOT: refused" || bad "without DLZMOD_ROOT: rc $rc, $out"
before=$(tree)
out=$(DLZMOD_CHECK_ONLY=1 DLZMOD_ROOT=$R/.. DLZMOD_DATA=$D bash "$NEW" 2>&1); rc=$?
[ $rc = 0 ] && [ "$(tree)" = "$before" ] && ok "a rehearsal folder that is not / is accepted, nothing written" \
  || bad "DLZMOD_ROOT=$R/..: rc $rc or the trees changed: $out"

echo "-- checks only: a good package passes, and stays"
mkpkg good
fresh; put good; check "CHECKS PASSED" "the package passes"
[ -e "$U/dlzmod-good.tar" ] && [ ! -e "$U/README.txt" ] && [ ! -d "$D/dlzmod-logs" ] && ok "package kept, no README, no report" || bad "DLZDATA written"
fresh; put good; check "signature: dev key" "verified by the dev key"
fresh; check "rc=0" "nothing to check: nothing happens"
[ "$(grep -vc '^rc=' "$OUT")" = 0 ] || bad "nothing to check: it said something: $(grep -v '^rc=' "$OUT" | head -3)"

echo "-- checks only: refused (the package)"
fresh; cp "$TMP/good.tar" "$U/dlzmod-bad.tar"; flip "$U/dlzmod-bad.tar"; sign "$U/dlzmod-bad.tar" dev; check "damaged" "4: one byte changed, signed again"
fresh; cp "$TMP/good.tar" "$U/dlzmod-a.tar"; cp "$TMP/good.tar.sig" "$U/dlzmod-a.tar.sig"; cp "$TMP/good.tar" "$U/dlzmod-b.tar"; cp "$TMP/good.tar.sig" "$U/dlzmod-b.tar.sig"
check "more than one update file" "5: two packages"
mkpkg link "ln -s /etc mod/evil"; fresh; put link; check "links or special files" "8: a link in the initramfs"
mkpkg model "sed -i 's/^MODELS=.*/MODELS=full-size/' package.env" "sed -i 's/^MODELS=.*/MODELS=full-size/' package.env"
fresh; put model; check "made for the full-size, this is the XS" "9: made for the other model"
fresh; mv "$R/root/.gd32-loaded-firmware-dlzlite-154.bin" "$R/root/.gd32-loaded-firmware-evolve-154.bin"; put good
check "does not pass the package's check" "9b: the card's GD32 marker is the other model's"
mkpkg old "echo v0.0.9 > VERSION && sed -i 's/^DLZMOD_VERSION=.*/DLZMOD_VERSION=v0.0.9/' package.env" "sed -i 's/^DLZMOD_VERSION=.*/DLZMOD_VERSION=v0.0.9/' package.env"
fresh; put old; check "taken, a dev package on a developer card" "10: an older dev package on a developer card: taken (a patch to try)"
SIGNKEY=release mkpkg relold "setchan release && echo v0.0.9 > VERSION && sed -i 's/^DLZMOD_VERSION=.*/DLZMOD_VERSION=v0.0.9/' package.env" \
  "setchan release && sed -i 's/^DLZMOD_VERSION=.*/DLZMOD_VERSION=v0.0.9/' package.env"
fresh; put relold; check "older (v0.0.9)" "10b: an older release package, also on a developer card: refused"
fresh; rm "$R/usr/local/share/dlzmod-keys/dev.pub"; put relold; check "older (v0.0.9)" "10c: an older release package on a release card: refused"
mkpkg guard "echo 'ExecStart=/usr/local/bin/flash-gd32.sh' >> mod/sd-system/flash-gd32.service.d/dlzmod.conf"
fresh; put guard; check "changes a safety guard" "11: a guard that starts the GD32 flash again"
# the second of two updates that change a guard: the package's and the card's guards may be either
# complete list of an updater that carries the coming one, never a mix
UPD=$NEW; gfile=etc/systemd/system/flash-gd32.service.d/dlzmod.conf
{ cat install/sd-system/flash-gd32.service.d/dlzmod.conf; echo 'ExecStart=/usr/local/bin/flash-gd32.sh'; } > "$TMP/newguard"
withalso "$(sed "s#^[0-9a-f]* \($gfile\)\$#$(sha256sum < "$TMP/newguard" | cut -d' ' -f1) \1#" <<< "$GUARDS")" "$TMP/upd-also"
mkpkg guardmix "echo 'ExecStart=/usr/local/bin/flash-gd32.sh' >> mod/sd-system/flash-gd32.service.d/dlzmod.conf; echo '# x' >> mod/sd-system/dlzmod-cardcheck"
NEW=$TMP/upd-also
fresh; put guard; check "CHECKS PASSED" "11b: the coming guards, by an updater that carries their list"
fresh; put good; check "CHECKS PASSED" "11c: today's guards, by the same updater"
fresh; cp "$TMP/newguard" "$R/$gfile"; put guard; check "CHECKS PASSED" "11d: a card that has the coming guards"
fresh; cp "$TMP/newguard" "$R/$gfile"; echo "# x" >> "$R/usr/local/sbin/dlzmod-emmc-ro"; put guard
check "the guards on this card are not as installed" "11e: a card with one of them changed"
fresh; put guardmix; check "changes a safety guard" "11f: a package whose guards are neither list"
NEW=$UPD
mkpkg bomb "head -c 70000000 /dev/zero > mod/big"; fresh; put bomb; check "unpacks too big" "18: an initramfs that unpacks past the limit"
fresh; gzip -c "$TMP/good.tar" > "$U/dlzmod-gz.tar"; sign "$U/dlzmod-gz.tar" dev; check "not a plain tar" "20: a compressed tar"
fresh; cp "$TMP/good.tar" "$U/dlzmod-nosig.tar"; check "has no signature file" "21: no signature file"
SIGNKEY=other mkpkg other; fresh; put other; check "not signed with a key this card trusts" "22: a key the card does not trust"
fresh; cp "$TMP/good.tar" "$U/dlzmod-after.tar"; cp "$TMP/good.tar.sig" "$U/dlzmod-after.tar.sig"; flip "$U/dlzmod-after.tar"
check "not signed with a key this card trusts" "23: changed after signing"
fresh; put good; echo x >> "$U/dlzmod-good.tar.sig"; check "not an ed25519 signature" "24: a signature file of the wrong size"
fresh; rm "$R/usr/local/share/dlzmod-keys/dev.pub"; put good; check "not signed with a key this card trusts" "25: a test build on a release card"
SIGNKEY=release mkpkg relasdev; fresh; put relasdev; check "a 'dev' package signed with the release key" "26: release key, marked dev"
SIGNKEY=release mkpkg rel "setchan release" "setchan release"; fresh; put rel; check "CHECKS PASSED" "27: a release package on a developer card"
mkpkg devasrel "setchan release" "setchan release"; fresh; put devasrel; check "a 'release' package signed with the dev key" "28: dev key, marked release"
mkpkg future "echo FUTURE_FIELD=something >> package.env" "echo FUTURE_FIELD=something >> package.env"
fresh; put future; check "CHECKS PASSED" "31: a package.env key this version does not know"
fresh; rm -r "$R/usr/local/share/dlzmod-keys"; put good; check "has no update keys" "32: a card without update keys"
SIGNKEY=release2 mkpkg spare "setchan release" "setchan release"
fresh; rm "$R/usr/local/share/dlzmod-keys/dev.pub"; put spare; check "signature: release2 key" "36: the spare release key on a release card"
fresh; rm "$R/usr/local/share/dlzmod-keys/dev.pub"; put spare; check "CHECKS PASSED" "36: and it passes"
SIGNKEY=release2 mkpkg spareasdev; fresh; put spareasdev; check "a 'dev' package signed with the release key" "37: the spare key, marked dev"
mkpkg missing "rm mod/check-rootfs.sh"; fresh; put missing; check "incomplete: check-rootfs.sh missing" "a package without a file it needs"
for nf in dlzmod-netlog dlzmod-netlog.service dlzmod-glesgui; do   # #180 (mkpkg uses $f)
  mkpkg "no-$nf" "rm mod/sd-system/$nf"; fresh; put "no-$nf"; check "incomplete: sd-system/$nf missing" "a package without sd-system/$nf"
done
mkpkg noubuntu "rm mod/ubuntu/files.txt"; fresh; put noubuntu; check "incomplete: ubuntu/files.txt missing" "a package without its list of Ubuntu's files"
mkpkg noparse "echo 'if then' >> mod/apply-mod.sh"; fresh; put noparse; check "its scripts do not parse" "a package whose steps do not parse"
mkpkg reinstall "sed -i 's/^REINSTALL=.*/REINSTALL=yes/' package.env" "sed -i 's/^REINSTALL=.*/REINSTALL=yes/' package.env"
fresh; put reinstall; check "needs a full install" "a package that needs a full install"
# REINSTALL_BELOW: a card installed at that version or later takes it; an older one does not
rb() { echo "sed -i 's/^REINSTALL=.*/REINSTALL=yes/' package.env && echo REINSTALL_BELOW=$1 >> package.env"; }
mkpkg below "$(rb "$VER")" "sed -i 's/^REINSTALL=.*/REINSTALL=yes/' package.env"
fresh; put below; check "CHECKS PASSED" "REINSTALL_BELOW: a card on that version takes it"
fresh; echo v0.0.9 > "$R/var/lib/dlzmod-update/version"; put below; check "needs a full install with the installer image (cards from before $VER)" "REINSTALL_BELOW: an older card is refused"
fresh; rm "$R/var/lib/dlzmod-update/version"; put below; check "needs a full install" "REINSTALL_BELOW: a card without a version is refused"
mkpkg belowbad "$(rb x)"; fresh; put belowbad; check "REINSTALL_BELOW is not a version" "REINSTALL_BELOW: not a version"

echo "-- checks only: withdrawn keys (#63)"
rel() { echo "setchan release${1:+ && echo WITHDRAWN=$1 >> package.env}"; }
RELCARD() { fresh; rm "$R/usr/local/share/dlzmod-keys/dev.pub"; }
SIGNKEY=release2 mkpkg wd "$(rel release)" "setchan release"
RELCARD; put wd; check "WITHDRAWN: the release key" "the spare key withdraws the release key"
RELCARD; put wd; check "CHECKS PASSED" "and the package itself passes"
SIGNKEY=release mkpkg wdbyrel "$(rel release)" "setchan release"
RELCARD; put wdbyrel; check "the release key: not withdrawn, only the spare release key can withdraw a key (this file is signed with the release key)" "the release key cannot withdraw (itself): the name is ignored"
RELCARD; put wdbyrel; check "CHECKS PASSED" "and the package itself passes (every package carries the whole list)"
SIGNKEY=release mkpkg wd2 "$(rel release2)" "setchan release"
RELCARD; put wd2; check "it withdraws a key that cannot be withdrawn (release2)" "nobody withdraws the spare key"
SIGNKEY=release2 mkpkg wd2self "$(rel release2)" "setchan release"
RELCARD; put wd2self; check "it withdraws a key that cannot be withdrawn (release2)" "the spare key cannot withdraw itself"
SIGNKEY=release2 mkpkg wdx "$(rel 'release,../x')" "setchan release"
RELCARD; put wdx; check "it withdraws a key that cannot be withdrawn (../x)" "an odd name in WITHDRAWN"
mkpkg wddev "setchan dev && echo WITHDRAWN=dev >> package.env" "setchan dev"
fresh; put wddev; check "the dev key: not withdrawn, only the spare release key can withdraw a key (this file is signed with the dev key)" "the dev key cannot withdraw itself: the name is ignored"
# a card whose list has the key (after the spare's package, or from the installer)
withdraw() { printf '%s\n' "$@" > "$R/var/lib/dlzmod-update/withdrawn"; }
RELCARD; withdraw release; put rel; check "signed with the release key, which was withdrawn on this card" "a withdrawn key verifies nothing"
fresh; withdraw dev; put good; check "signed with the dev key, which was withdrawn on this card" "a withdrawn dev key on a developer card"
RELCARD; withdraw release; put spare; check "CHECKS PASSED" "the spare key still works after the release key is withdrawn"
RELCARD; withdraw release; put wdbyrel; check "signed with the release key, which was withdrawn" "a withdrawn key cannot sign a withdrawal either"
# a package that names a key the card already withdrew needs no spare key (a later dev build)
mkpkg wddone "setchan dev && echo WITHDRAWN=release >> package.env" "setchan dev"
fresh; withdraw release; put wddone; check "CHECKS PASSED" "a key already withdrawn: any trusted key may name it"
grep -qF "the release key: withdrawn on this card" "$OUT" && ok "the report says it was withdrawn before" || bad "no line for the key withdrawn before"
grep -q WITHDRAWN "$OUT" && bad "a key already withdrawn was withdrawn again" || ok "and it is not withdrawn again"

echo "-- the withdrawal sticks (a real run on the fixture: it stops at the question for the screen)"
# not checks only: the run writes the list, then waits for Install on the screen (#65), nothing applied
run() { DLZMOD_ROOT=$R DLZMOD_DATA=$D bash "$NEW" > "$OUT" 2>&1; echo "rc=$?" >> "$OUT"; }
RELCARD; put wd; run
[ "$(cat "$R/var/lib/dlzmod-update/withdrawn" 2>/dev/null)" = release ] && ok "the list holds the release key" || { bad "the list after the spare's package: $(cat "$R/var/lib/dlzmod-update/withdrawn" 2>&1)"; sed 's/^/    | /' "$OUT"; }
grep -q "waits for Install" "$OUT" && ok "and the package waits for Install as any other" || bad "the withdrawal package did not wait for Install: $(tail -1 "$OUT")"
# the next start (the same card, a release-signed file): refused; the list as it was
rm -f "$U"/*; put rel; run
grep -q "which was withdrawn on this card" "$OUT" && ok "at the next start the release key is refused" || bad "next start: $(grep -v '^rc=' "$OUT" | tail -1)"
[ "$(cat "$R/var/lib/dlzmod-update/withdrawn")" = release ] && ok "the list unchanged" || bad "the list changed"
# refused packages leave it too: one that withdraws again, and one from the spare key with an odd name
rm -f "$U"/* "$R/var/lib/dlzmod-update/failed"; put wdx; run
[ "$(cat "$R/var/lib/dlzmod-update/withdrawn")" = release ] && ok "a refused package leaves the list as it is" || bad "the list after a refused package: $(cat "$R/var/lib/dlzmod-update/withdrawn")"
# the withdrawal of a package that is refused later still counts (it is the signer's)
SIGNKEY=release2 mkpkg wdold "$(rel release) && echo v0.0.9 > VERSION && sed -i 's/^DLZMOD_VERSION=.*/DLZMOD_VERSION=v0.0.9/' package.env" \
  "setchan release && sed -i 's/^DLZMOD_VERSION=.*/DLZMOD_VERSION=v0.0.9/' package.env"
RELCARD; put wdold; run
grep -q "older (v0.0.9)" "$OUT" && [ "$(cat "$R/var/lib/dlzmod-update/withdrawn" 2>/dev/null)" = release ] \
  && ok "a withdrawal in a package refused for another reason still counts" || bad "withdrawal in a refused package: $(cat "$R/var/lib/dlzmod-update/withdrawn" 2>&1), $(grep -v '^rc=' "$OUT" | tail -1)"
# a list that cannot be read (here a folder) withdraws every key
RELCARD; mkdir "$R/var/lib/dlzmod-update/withdrawn"; put rel; run
grep -q "signed with the release key, which was withdrawn on this card" "$OUT" && ok "a list that cannot be read withdraws every key" || bad "unreadable list: $(grep -v "^rc=" "$OUT" | tail -1)"
rmdir "$R/var/lib/dlzmod-update/withdrawn"

echo "-- a cause that keeps putting a file off: at the 3rd start in a row a report, its Install gone, then asked again; never failed (#346; real runs on the fixture)"
fresh; G=$R/etc/systemd/system/flash-gd32.service.d/dlzmod.conf; cp "$G" "$TMP/guard.kept"; echo "# x" >> "$G"; put good
gsum=$(cat "$TMP/good.tar" "$TMP/good.tar.sig" | sha256sum | cut -d' ' -f1)
for n in 1 2; do
  run
  grep -q "NOT INSTALLED this time: the guards on this card are not as installed" "$OUT" && [ ! -e "$R/var/lib/dlzmod-update/failed" ] \
    && [ "$(cat "$R/var/lib/dlzmod-update/laters" 2>/dev/null)" = "$gsum $n" ] \
    && ok "start $n: put off, counted ($n), not failed" || { bad "start $n: laters '$(cat "$R/var/lib/dlzmod-update/laters" 2>&1)'"; sed 's/^/    | /' "$OUT"; }
done
echo "$gsum" > "$R/var/lib/dlzmod-update/approved"; run
grep -q "NOT INSTALLED: put off at 3 starts in a row: the guards on this card are not as installed.*; tap Install to try again" "$OUT" \
  && [ ! -e "$R/var/lib/dlzmod-update/failed" ] && [ ! -e "$R/var/lib/dlzmod-update/laters" ] && [ ! -e "$R/var/lib/dlzmod-update/approved" ] \
  && [ -e "$U/dlzmod-good.tar" ] && ok "start 3: the report, not failed, its Install and the count gone, the file kept" \
  || { bad "start 3: $(grep -v '^rc=' "$OUT" | tail -1)"; sed 's/^/    | /' "$OUT"; }
run
grep -q "NOT INSTALLED this time: the guards" "$OUT" && ! grep -q "failed before" "$OUT" && [ "$(cat "$R/var/lib/dlzmod-update/laters" 2>/dev/null)" = "$gsum 1" ] \
  && ok "start 4, the cause still there: put off again, a new count (1), not refused" || bad "start 4: $(grep -v '^rc=' "$OUT" | tail -1)"
cp "$TMP/guard.kept" "$G"; run
grep -q "waits for Install" "$OUT" && [ "$(cut -d' ' -f1 "$R/var/lib/dlzmod-update/pending" 2>/dev/null)" = "$gsum" ] && [ ! -e "$R/var/lib/dlzmod-update/failed" ] \
  && ok "the cause gone: the same file waits for Install, not refused" || { bad "the cause gone: $(grep -v '^rc=' "$OUT" | tail -1)"; sed 's/^/    | /' "$OUT"; }
# another file's put-off starts its own count; a damaged count starts again
fresh; echo "# x" >> "$R/etc/systemd/system/flash-gd32.service.d/dlzmod.conf"; put good
echo "0000 7" > "$R/var/lib/dlzmod-update/laters"; run
[ "$(cat "$R/var/lib/dlzmod-update/laters")" = "$gsum 1" ] && ok "another file's count: this one starts at 1" || bad "after another file's count: '$(cat "$R/var/lib/dlzmod-update/laters")'"
echo "$gsum x9" > "$R/var/lib/dlzmod-update/laters"; run
[ "$(cat "$R/var/lib/dlzmod-update/laters")" = "$gsum 1" ] && ok "a damaged count starts again at 1" || bad "a damaged count: '$(cat "$R/var/lib/dlzmod-update/laters")'"
# only starts in a row count: one that asks for Install (the guard as installed again) ends the row,
# and so does one without a file
fresh; G=$R/etc/systemd/system/flash-gd32.service.d/dlzmod.conf; cp "$G" "$TMP/guard.kept"; put good
echo "# x" >> "$G"; run
cp "$TMP/guard.kept" "$G"; run
grep -q "waits for Install" "$OUT" && [ ! -e "$R/var/lib/dlzmod-update/laters" ] && ok "put off, then a start that asks for Install: the count cleared" \
  || { bad "after asking: laters '$(cat "$R/var/lib/dlzmod-update/laters" 2>&1)'"; sed 's/^/    | /' "$OUT"; }
echo "# x" >> "$G"; run; run
grep -q "NOT INSTALLED this time: the guards" "$OUT" && [ ! -e "$R/var/lib/dlzmod-update/failed" ] \
  && [ "$(cat "$R/var/lib/dlzmod-update/laters" 2>/dev/null)" = "$gsum 2" ] \
  && ok "later, asked, later, later: 2 in a row, not failed" || { bad "later, asked, later, later: laters '$(cat "$R/var/lib/dlzmod-update/laters" 2>&1)'"; sed 's/^/    | /' "$OUT"; }
rm -f "$U"/dlzmod-good.tar*; run
[ ! -e "$R/var/lib/dlzmod-update/laters" ] && ok "a start without a file: the count cleared" || bad "a start without a file: laters '$(cat "$R/var/lib/dlzmod-update/laters")'"
put good; run
[ "$(cat "$R/var/lib/dlzmod-update/laters" 2>/dev/null)" = "$gsum 1" ] && ok "the file back: its count starts at 1" || bad "the file back: laters '$(cat "$R/var/lib/dlzmod-update/laters" 2>&1)'"

echo "-- checks only: the card's side"
fresh; echo "v9.9.9" > "$R/var/lib/dlzmod-update/version"; put rel; check "older ($VER) than this card's v9.9.9" "a card on a newer version: a release package refused"
fresh; echo "v9.9.9" > "$R/var/lib/dlzmod-update/version"; put good; check "CHECKS PASSED" "a card on a newer version: a dev package taken"
# 38: a cut-off try had written its newer version; the snapshot from before it holds the real one
fresh; echo "v9.9.9" > "$R/var/lib/dlzmod-update/version"; echo other > "$R/var/lib/dlzmod-update/inprogress"
mkdir -p "$TMP/snap/var/lib/dlzmod-update"; echo "$VER" > "$TMP/snap/var/lib/dlzmod-update/version"
tar -cf "$R/var/lib/dlzmod-update/previous.tar" -C "$TMP/snap" var/lib/dlzmod-update/version; echo var/lib/dlzmod-update/version > "$R/var/lib/dlzmod-update/previous.list"
put good; check "CHECKS PASSED" "38: the version from a cut-off try's snapshot counts"
fresh; echo "# x" >> "$R/etc/systemd/system/flash-gd32.service.d/dlzmod.conf"; put good
check "the guards on this card are not as installed" "a card whose guard was changed"
fresh; mkdir -p "$R/etc/systemd/system/flash-gd32.service.d"; echo "[Service]" > "$R/etc/systemd/system/flash-gd32.service.d/zz.conf"; put good
check "the guards on this card are not as installed" "a card with an extra drop-in next to a guard"
fresh; printf 'nothing\n' > "$R/srv/server.js"; put good; check "the guards on this card are not as installed" "a server.js without its refusals"
fresh; rm "$R/root/.dlzlite"; put good; check "does not pass the package's check" "a full-size card with the XS marker"

echo "-- check-rootfs.sh: the build number shown (#311)"
cr() { sh install/check-rootfs.sh "$R" 2>/dev/null | head -n 1; }
fresh; printf '%s\nx.version="17.01.2024 (build 1731)",x.y=1\n' "$SERVER_MARKERS" > "$R/srv/server.js"; : > "$R/srv/srv_data.json"
case $(cr) in *"(build 1731)"*) ok "from server.js when the state file is empty (an unreplayed journal)" ;; *) bad "empty state file: $(cr)" ;; esac
printf '%s\n' "$SERVER_MARKERS" > "$R/srv/server.js"; echo '{"version": "17.01.2024 (build 1794)"}' > "$R/srv/srv_data.json"
case $(cr) in *"(build 1794)"*) ok "from the state file when server.js has none" ;; *) bad "state file only: $(cr)" ;; esac
printf '%s\nx.version="17.01.2024 (build 1731)",x.y=1\n' "$SERVER_MARKERS" > "$R/srv/server.js"
case $(cr) in *"(build 1731)"*) ok "server.js first when both have one" ;; *) bad "both: $(cr)" ;; esac
printf '%s\n' "$SERVER_MARKERS" > "$R/srv/server.js"; echo '{"version": "half written (build ' > "$R/srv/srv_data.json"
case $(cr) in *"(build ?)"*) ok "'build' without a number counts as none" ;; *) bad "no digits: $(cr)" ;; esac
: > "$R/srv/srv_data.json"
case $(cr) in *"(build ?)"*) ok "neither: build ?" ;; *) bad "neither: $(cr)" ;; esac

# DLZDATA/dlzmod-update/README.txt: the installer writes it and the updater replaces any other text, so
# a difference would rewrite it on DLZDATA at the first start of every new card
ru=$(sed -n '/^readme() {/,/^}/p' "$NEW" | grep -o '"[^"]*"')
ri=$(sed -n '/"Updates for DLZ Creator Modded go here/,/README.txt"/p' install/installer/install-card.sh | grep -o '"[^"]*"' | grep -v '\$\|step 1')
[ -n "$ru" ] && [ "$ru" = "$ri" ] && ok "dlzmod-update/README.txt: the installer's text is the updater's" || bad "dlzmod-update/README.txt differs between install-card.sh and the updater"

[ $fail = 0 ] && echo "ALL OK" || { echo "SOME FAILED"; exit 1; }
