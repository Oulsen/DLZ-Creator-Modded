# The older releases that still need the "This is an older version" box (install/release/older-box.sh;
# tests/older-box.sh). Input: the pages of GitHub's release list (an array of arrays); env TAG, the
# newest release. Output: one line per release to change, {id, tag, body} with the box above the notes
# as they are. Left out: TAG and any version above it (published, but not set as the latest), drafts,
# prereleases, tags that are not vX.Y.Z (test releases) and notes that have the box.
def version: ltrimstr("v") | split(".") | map(tonumber);
"**This is an older version.**" as $mark
| ("> [!IMPORTANT]\n> " + $mark + " Get the newest one here: [latest release](https://github.com/"
   + env.GH_REPO + "/releases/latest)\n\n") as $box
| .[][]
| select((.draft or .prerelease) | not)
| select(.tag_name | test("^v[0-9]+\\.[0-9]+\\.[0-9]+$"))
| select((.tag_name | version) < (env.TAG | version))
| (.body // "") as $body
| select($body | contains($mark) | not)
| {id, tag: .tag_name, body: ($box + $body)}
