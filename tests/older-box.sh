#!/bin/bash
# The "This is an older version" box on older releases (install/release/older-box.sh and .jq, run by
# .github/workflows/older-box.yml): who gets it, who is left alone, the notes under it unchanged, and
# the stops. Offline: a stand-in gh answers from files and keeps what would be sent. The cases run side
# by side, each in its own folder. Needs jq (JQ= another one); CI runs it.
set -u
REPO=$(cd "$(dirname "$0")/.." && pwd)
export JQ=${JQ:-jq}
fail=0
ok() { printf 'ok    %s\n' "$1"; }
bad() { printf 'WRONG %s\n' "$1"; fail=1; }
check() { local what=$1; shift; if "$@" > /dev/null; then ok "$what"; else bad "$what"; fi; }

T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
mkdir "$T/bin"
cat > "$T/bin/gh" <<'GH'
#!/bin/bash
# stand-in: `gh api` for the latest release, the list and the PATCH of one release
case "$*" in
  *releases/latest*) if [ -e "$C/moved" ] && ls "$C"/sent-* > /dev/null 2>&1; then cat "$C/moved"; else cat "$C/latest"; fi ;;
  *"-X PATCH"*) [ ! -e "$C/refuse" ] || exit 1
    id=$(printf '%s\n' "$*" | sed 's#.*/releases/\([0-9]*\) .*#\1#')
    while [ "$1" != --input ]; do shift; done
    cp "$2" "$C/sent-$id" ;;
  *--paginate*) cat "$C/list" ;;
  *) echo "unexpected: gh $*" >&2; exit 2 ;;
esac
GH
chmod +x "$T/bin/gh"

# start <case> <tag>: the script in the background, in the case's own folder; its exit status in rc
new() { mkdir "$T/$1"; cp "$T/list" "$T/$1/list"; echo v0.9.0 > "$T/$1/latest"; }
start() { { C=$T/$1 PATH="$T/bin:$PATH" TAG=$2 GH_REPO=o/r bash "$REPO/install/release/older-box.sh" > "$T/$1/out" 2>&1; echo $? > "$T/$1/rc"; } & }
rc() { cat "$T/$1/rc"; }
sent() { (cd "$T/$1" && ls -d sent-* 2>/dev/null | tr '\n' ' '); }

BOX=$'> [!IMPORTANT]\n> **This is an older version.** Get the newest one here: [latest release](https://github.com/o/r/releases/latest)\n\n'
# two pages, as --paginate --slurp gives them; notes with CRLF, quotes, $(...) and backslashes
"$JQ" -n --arg box "$BOX" '[[
    {id: 9, tag_name: "v0.9.0", draft: false, prerelease: false, body: "New"},
    {id: 10, tag_name: "v0.10.0", draft: true, prerelease: false, body: "Draft"},
    {id: 7, tag_name: "v0.9.0-test1", draft: false, prerelease: false, body: "Test"},
    {id: 6, tag_name: "v0.8.5", draft: false, prerelease: true, body: "Pre"},
    {id: 11, tag_name: "v0.11.0", draft: false, prerelease: false, body: "Newer, not set as the latest"},
    {id: 8, tag_name: "v0.8.0", draft: false, prerelease: false, body: "**Update** \"a\" $(id) `b` \\n\r\n- One\r\n"}
  ], [
    {id: 5, tag_name: "v0.7.0", draft: false, prerelease: false, body: ($box + "Old")},
    {id: 4, tag_name: "v0.6.0", draft: false, prerelease: false, body: null}
  ]]' > "$T/list"

new normal; start normal v0.9.0
new notlatest; start notlatest v0.8.0
new done; "$JQ" '[[.[][] | select(.id == 9 or .id == 5)]]' "$T/list" > "$T/done/list"; start done v0.9.0
new refuse; touch "$T/refuse/refuse"; start refuse v0.9.0
new moved; echo v0.8.0 > "$T/moved/moved"; start moved v0.9.0
new broken; echo 'not json' > "$T/broken/list"; start broken v0.9.0
wait

check "publishing the latest release: exit 0" [ "$(rc normal)" = 0 ]
check "the box for older releases without it only, on every page" [ "$(sent normal)" = "sent-4 sent-8 " ]
check "a newer version that is not the latest gets no box" [ ! -e "$T/normal/sent-11" ]
check "box on top, the notes under it as they were" "$JQ" -e --arg box "$BOX" --slurpfile l "$T/list" \
  '.body == $box + ($l[0][0][] | select(.id == 8).body)' "$T/normal/sent-8"
check "empty notes: the box alone" "$JQ" -e --arg box "$BOX" '.body == $box' "$T/normal/sent-4"
check "an older release is never made the latest" "$JQ" -e '.make_latest == "false" and (keys == ["body","make_latest"])' "$T/normal/sent-8"
check "a release that is not the latest: exit 0, nothing sent" [ "$(rc notlatest)$(sent notlatest)" = 0 ]
check "every older one has the box: exit 0, nothing sent" [ "$(rc done)$(sent done)" = 0 ]
check "GitHub refuses an edit: the job fails" [ "$(rc refuse)" != 0 ]
check "another release became the latest: the job fails" [ "$(rc moved)" = 1 ]
check "and says so" grep -q 'latest release is now v0.8.0' "$T/moved/out"
check "a list that cannot be read: the job fails" [ "$(rc broken)" != 0 ]
check "and nothing is sent" [ -z "$(sent broken)" ]

[ $fail = 0 ] && echo "ALL OK" || { echo "FAILED"; exit 1; }
