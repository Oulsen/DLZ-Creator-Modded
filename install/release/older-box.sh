#!/bin/bash
# Puts the box "This is an older version", with a link to the latest release, above the notes of every
# older release that has none yet (.github/workflows/older-box.yml, when a release is published;
# tests/older-box.sh). Every older one, not only the last: a run that failed is made up for at the
# next release. Needs gh (GH_TOKEN with contents: write), jq, GH_REPO and TAG, the published release.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
JQ=${JQ:-jq}
: "${TAG:?}" "${GH_REPO:?}"
export TAG GH_REPO

latest() { gh api "repos/$GH_REPO/releases/latest" --jq .tag_name; }

now=$(latest)
if [ "$now" != "$TAG" ]; then
  echo "$TAG is not the latest release ($now is): nothing changed"
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
gh api --paginate --slurp "repos/$GH_REPO/releases?per_page=100" > "$work/releases.json"
"$JQ" -c -f "$HERE/older-box.jq" "$work/releases.json" > "$work/todo"

while IFS= read -r line; do
  # the notes go from file to file through jq, never through the shell; make_latest: an edit must not
  # make an older release the latest one
  printf '%s\n' "$line" > "$work/one.json"
  id=$("$JQ" -r .id "$work/one.json" | tr -d '\r')
  tag=$("$JQ" -r .tag "$work/one.json" | tr -d '\r')
  "$JQ" '{body, make_latest: "false"}' "$work/one.json" > "$work/patch.json"
  gh api -X PATCH "repos/$GH_REPO/releases/$id" --input "$work/patch.json" > /dev/null
  echo "Box added: $tag"
done < "$work/todo"
[ -s "$work/todo" ] || echo "Every older release has the box"

now=$(latest)
[ "$now" = "$TAG" ] || { echo "::error::the latest release is now $now, not $TAG: set it back on GitHub"; exit 1; }
