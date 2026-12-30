#!/bin/bash
# The build tools' refusals around the update keys, in seconds: no root, no dump, no card image (also
# on GitHub). Each case gives a tool bad input and checks that it stops with its message before it
# builds or writes anything, plus the good cases that do not need a build:
# - mkkeys.sh: no key folder inside the repo, never overwrites, a dev key pair next to each other
# - mkpackage.sh and build-sd.sh: DLZMOD_SIGNING_KEYS/dev.pub must be a public key and the one of
#   the dev.pem next to it
# - card-core.sh (install_update_keys, run on its own): which keys a card gets per channel;
#   DLZMOD_DEV_PUB only without a package.env, never a private key
# - mkinstaller.sh: a release package's image only from a clean tree at the package's COMMIT
# - ubuntu-check.sh: a newer SSH or encryption package stops the release build, also of one that stays as
#   on the card, an index it cannot trust too; ubuntu.sh: only the pinned packages, only the listed files
#   without the `stock` ones, no setup script
# Needs: Linux or WSL (not Git Bash: the tools it checks run there), bash, openssl, git, python3,
# gpg, gpgv, xz, dpkg.
# Usage: bash tests/guards.sh (from anywhere)
set -uo pipefail

REPO=$(cd "$(dirname "$0")/.." && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
F=0
ok() { echo "  ok: $*"; }; bad() { echo "  FAIL: $*"; F=$((F + 1)); }
# expect <name> <text the tool must say> <command...>: refused (non-zero) with that text
expect() {
  local name=$1 text=$2 rc; shift 2
  "$@" > "$T/out" 2>&1; rc=$?
  if [ $rc != 0 ] && grep -qF -- "$text" "$T/out"; then ok "$name"
  else bad "$name (rc=$rc, expected \"$text\")"; sed 's/^/    | /' "$T/out"; fi
}
keys_before=$(cd "$REPO" && git status --porcelain -- install/keys; sha256sum install/keys/*.pub)

echo "== mkkeys.sh"
MK=$REPO/install/release/mkkeys.sh
expect "a key folder inside the repo is refused" "inside the repo" bash "$MK" "$REPO/build/guards-keys" dev
[ ! -e "$REPO/build/guards-keys" ] && ok "and nothing made there" || bad "a folder was made in the repo"
bash "$MK" "$T/own" dev > "$T/out" 2>&1 && [ -s "$T/own/dev.pem" ] && [ -s "$T/own/dev.pub" ] \
  && ok "dev: dev.pem and dev.pub in the key folder" || { bad "dev key pair not made"; sed 's/^/    | /' "$T/out"; }
[ "$(openssl pkey -in "$T/own/dev.pem" -pubout | tr -d '\r')" = "$(tr -d '\r' < "$T/own/dev.pub")" ] \
  && ok "dev.pub belongs to dev.pem" || bad "dev.pub does not belong to dev.pem"
expect "an existing key is never overwritten" "not overwritten" bash "$MK" "$T/own" dev
bash "$MK" "$T/other" dev > /dev/null 2>&1 || bad "second dev key pair not made"

# bad key folders: dev.pub from another pair, a private key as dev.pub
mkdir -p "$T/mismatch" "$T/private"
cp "$T/own/dev.pem" "$T/mismatch/" && cp "$T/other/dev.pub" "$T/mismatch/"
cp "$T/own/dev.pem" "$T/private/" && cp "$T/own/dev.pem" "$T/private/dev.pub"

echo "== mkpackage.sh (dev channel)"
# tools it checks for before the keys, which these cases never reach: stubs where missing
mkdir -p "$T/stub"
for c in cpio dpkg-deb curl qemu-arm mknod; do
  command -v "$c" > /dev/null || printf '#!/bin/sh\necho "stub %s must not run" >&2; exit 99\n' "$c" > "$T/stub/$c"
done
chmod +x "$T/stub/"* 2> /dev/null
PK() { PATH=$T/stub:$PATH DLZMOD_SIGNING_KEYS=$1 bash "$REPO/install/release/mkpackage.sh" "$T/pkg-out"; }
expect "dev.pub of another key pair is refused" "is not the public key of" PK "$T/mismatch"
expect "a private key as dev.pub is refused" "is not a public key" PK "$T/private"
[ ! -e "$T/pkg-out" ] && ok "and no package started" || bad "mkpackage wrote $T/pkg-out"

echo "== build-sd.sh (before the dump is read)"
BS() { DLZMOD_SIGNING_KEYS=$1 bash "$REPO/install/build-sd.sh" "$T/no-dump.img" "$T/card.img"; }
expect "dev.pub of another key pair is refused" "is not the public key of" BS "$T/mismatch"
expect "a private key as dev.pub is refused" "is not a public key" BS "$T/private"
expect "own key pair accepted (stops at the missing dump)" "no-dump.img is not a file" BS "$T/own"
grep -qF "dev key on the card: $T/own/dev.pub" "$T/out" && ok "and it is the card's dev key" || bad "own dev key not chosen"
expect "no own key: the repo's (stops at the missing dump)" "no-dump.img is not a file" BS ""
grep -qF "dev key on the card: $REPO/install/keys/dev.pub" "$T/out" && ok "and it is install/keys/dev.pub" || bad "repo dev key not chosen"
[ ! -e "$T/card.img" ] && ok "no card image written" || bad "build-sd wrote a card image"

echo "== card-core.sh: install_update_keys"
# the two functions on their own, on a copy of the tools' keys; TOOLS/../package.env as the installer has it
fns=$(sed -n '/^die() {/p; /^update_channel() {/,/^}/p; /^install_update_keys() {/,/^}/p' "$REPO/install/card-core.sh")
[ "$(grep -c '() {' <<< "$fns")" = 3 ] || bad "card-core.sh's functions not found"
mkdir -p "$T/core/tools/keys"
cp "$REPO/install/keys/"*.pub "$T/core/tools/keys/"
# keys <package.env CHANNEL or "none"> [env...]: runs it, prints the card's key files and dev.pub's sum
keys() {
  local chan=$1; shift
  rm -rf "$T/core/mnt" "$T/core/package.env"; mkdir -p "$T/core/mnt"
  [ "$chan" = none ] || echo "CHANNEL=$chan" > "$T/core/package.env"
  env "$@" TOOLS="$T/core/tools" MNT="$T/core/mnt" bash -c "$fns"'
    install_update_keys > /dev/null || exit 1
    ls "$MNT/usr/local/share/dlzmod-keys" | tr "\n" " "
    [ ! -f "$MNT/usr/local/share/dlzmod-keys/dev.pub" ] || sha256sum < "$MNT/usr/local/share/dlzmod-keys/dev.pub" | cut -c1-16'
}
sum() { tr -d '\r' < "$1" | sha256sum | cut -c1-16; }
r=$(keys release 2>&1); [ "$r" = "release.pub release2.pub " ] && ok "release package: release keys only" || bad "release package: $r"
r=$(keys release DLZMOD_DEV_PUB="$T/own/dev.pub" DLZMOD_CHANNEL=dev 2>&1)
[ "$r" = "release.pub release2.pub " ] && ok "release package: DLZMOD_CHANNEL / DLZMOD_DEV_PUB from outside ignored" || bad "release package with env: $r"
r=$(keys dev DLZMOD_DEV_PUB="$T/own/dev.pub" 2>&1)
[ "$r" = "dev.pub release.pub release2.pub $(sum "$REPO/install/keys/dev.pub")" ] \
  && ok "dev package: its own dev.pub, DLZMOD_DEV_PUB ignored" || bad "dev package: $r"
r=$(keys none DLZMOD_CHANNEL=dev DLZMOD_DEV_PUB="$T/own/dev.pub" 2>&1)
[ "$r" = "dev.pub release.pub release2.pub $(sum "$T/own/dev.pub")" ] \
  && ok "build-sd (no package.env): DLZMOD_DEV_PUB on the card" || bad "build-sd own key: $r"
r=$(keys none DLZMOD_CHANNEL=dev 2>&1)
[ "$r" = "dev.pub release.pub release2.pub $(sum "$REPO/install/keys/dev.pub")" ] \
  && ok "build-sd without own key: the repo's dev.pub" || bad "build-sd repo key: $r"
r=$(keys none DLZMOD_CHANNEL=dev DLZMOD_DEV_PUB="$T/own/dev.pem" 2>&1)
grep -q "is not a public key" <<< "$r" && ok "a private key as DLZMOD_DEV_PUB is refused" || bad "private key: $r"
r=$(keys none 2>&1)
grep -q "update keys unknown" <<< "$r" && ok "no package.env and no DLZMOD_CHANNEL: refused" || bad "no channel: $r"
r=$(keys beta 2>&1)
grep -q "bad CHANNEL" <<< "$r" && ok "an unknown CHANNEL is refused" || bad "bad channel: $r"
# #63: the package's WITHDRAWN keys are left out and go on the card's withdrawal list
wkeys() {   # wkeys <CHANNEL> <WITHDRAWN>: the card's key files, then its list
  rm -rf "$T/core/mnt"; mkdir -p "$T/core/mnt"
  printf 'CHANNEL=%s\nWITHDRAWN=%s\n' "$1" "$2" > "$T/core/package.env"
  TOOLS="$T/core/tools" MNT="$T/core/mnt" bash -c "$fns"'
    install_update_keys > /dev/null || exit 1
    ls "$MNT/usr/local/share/dlzmod-keys" | tr "\n" " "; echo "| $(cat "$MNT/var/lib/dlzmod-update/withdrawn" 2>/dev/null | tr "\n" " ")"'
}
r=$(wkeys release release 2>&1); [ "$r" = "release2.pub | release " ] && ok "withdrawn release key: not installed, on the list" || bad "withdrawn release key: $r"
r=$(wkeys dev dev,release 2>&1); [ "$r" = "release2.pub | dev release " ] && ok "dev card, dev and release withdrawn: only release2" || bad "two withdrawn: $r"
r=$(wkeys release "" 2>&1); [ "$r" = "release.pub release2.pub | " ] && ok "nothing withdrawn: no list" || bad "nothing withdrawn: $r"
r=$(wkeys release release2 2>&1); grep -q "cannot be withdrawn (release2)" <<< "$r" && ok "withdrawing release2 is refused" || bad "release2 withdrawn: $r"
r=$(wkeys release '../x' 2>&1); grep -q "cannot be withdrawn" <<< "$r" && ok "an odd name in WITHDRAWN is refused" || bad "odd name: $r"
# build-sd.sh (no package.env): the repo's keys/withdrawn instead; a package's WITHDRAWN wins over it
bkeys() {   # bkeys <keys/withdrawn content>: as wkeys, for a dev card from build-sd.sh
  rm -rf "$T/core/mnt" "$T/core/package.env"; mkdir -p "$T/core/mnt"
  printf "$1" > "$T/core/tools/keys/withdrawn"
  DLZMOD_CHANNEL=dev TOOLS="$T/core/tools" MNT="$T/core/mnt" bash -c "$fns"'
    install_update_keys > /dev/null || exit 1
    ls "$MNT/usr/local/share/dlzmod-keys" | tr "\n" " "; echo "| $(cat "$MNT/var/lib/dlzmod-update/withdrawn" 2>/dev/null | tr "\n" " ")"'
}
r=$(bkeys '# withdrawn keys\r\nrelease\r\n' 2>&1); [ "$r" = "dev.pub release2.pub | release " ] && ok "build-sd: keys/withdrawn honoured (CRLF, comment)" || bad "build-sd withdrawn: $r"
r=$(bkeys 'release2\n' 2>&1); grep -q "cannot be withdrawn (release2)" <<< "$r" && ok "build-sd: release2 in keys/withdrawn refused" || bad "build-sd release2: $r"
r=$(wkeys dev "" 2>&1); [ "$r" = "dev.pub release.pub release2.pub | " ] && ok "a package's empty WITHDRAWN wins over keys/withdrawn" || bad "package vs keys/withdrawn: $r"
rm -f "$T/core/tools/keys/withdrawn"

echo "== mkinstaller.sh (release package)"
# a copy of the tool in its own small git repo; every package says PLACEHOLDER=yes, so a package that
# passes the commit check stops at the next refusal, before any download or loop device
R=$T/inst-repo
mkdir -p "$R/install/release" "$R/install/installer"
cp "$REPO/install/release/mkinstaller.sh" "$REPO/install/release/vendor.sh" "$R/install/release/"
cp "$REPO/install/installer/boot.txt" "$R/install/installer/"
cp "$REPO/VERSION" "$R/"
g() { git -C "$R" -c user.name=guards -c user.email=guards@localhost -c core.autocrlf=false -c commit.gpgsign=false "$@" > /dev/null; }
g init -q && g add -A && g commit -qm one && g commit -q --allow-empty -m two
# pkg <BUILD> <COMMIT>: a package directory with a manifest that matches
pkg() {
  rm -rf "$T/ipkg"; mkdir -p "$T/ipkg"
  echo initrd > "$T/ipkg/initrd.cpio.gz"
  printf 'DLZMOD_VERSION=%s\nBUILD=%s\nCOMMIT=%s\nPLACEHOLDER=yes\nBUILT=2026-01-01T00:00:00Z\n' \
    "$(tr -d '\r' < "$REPO/VERSION")" "$1" "$2" > "$T/ipkg/package.env"
  (cd "$T/ipkg" && sha256sum initrd.cpio.gz package.env > manifest)
}
MI() { env -u ALLOW_PLACEHOLDER bash "$R/install/release/mkinstaller.sh" "$T/ipkg" "$T/inst-out"; }
head=$(git -C "$R" rev-parse --short HEAD)
pkg release "$head"; expect "clean tree at the package's commit accepted (stops at the placeholder)" "placeholder" MI
pkg release "$(git -C "$R" rev-parse HEAD)"; expect "the full commit hash accepted too" "placeholder" MI
pkg release "$(git -C "$R" rev-parse --short HEAD~1)"; expect "a package from another commit is refused" "package was built from commit" MI
pkg release "$head+dirty"; expect "a +dirty commit is refused" "package was built from commit" MI
pkg release HEAD; expect "a commit name that is not a hash is refused" "package was built from commit" MI
pkg release ""; expect "a package without COMMIT is refused" "package was built from commit" MI
echo "# changed" >> "$R/install/installer/boot.txt"
pkg release "$head"; expect "a changed boot.txt is refused" "needs a clean tree" MI
pkg "dev-$head+dirty" "$head+dirty"; expect "a dev package's image may come from a changed tree" "placeholder" MI
g checkout -q -- install/installer/boot.txt
touch "$R/install/new-file"
pkg release "$head"; expect "a new file under install/ is refused" "needs a clean tree" MI
rm "$R/install/new-file"
rm -rf "$R/.git"
pkg release "$head"; expect "a tree git cannot read is refused" "git cannot read" MI
[ ! -e "$T/inst-out" ] && ok "no image started" || bad "mkinstaller wrote $T/inst-out"

echo "== Ubuntu's packages (ubuntu-check.sh, ubuntu.sh)"
# a small archive of our own, signed with a throwaway key: two suites, two packages
UB=$T/ub; mkdir -p "$UB/pool" "$UB/gpg" "$UB/gpg2"; chmod 700 "$UB/gpg" "$UB/gpg2"
for g in gpg gpg2; do
  gpg --homedir "$UB/$g" --batch --quiet --passphrase '' --quick-gen-key "guards $g" ed25519 sign never 2> /dev/null \
    && gpg --homedir "$UB/$g" --export > "$UB/$g.gpg" || bad "no throwaway key from gpg"
done
entry() { printf 'Package: %s\nVersion: %s\nFilename: pool/%s.deb\nSHA256: %s\n\n' "$1" "$2" "$1" "$3"; }
S1=$(printf '%064d' 1) S2=$(printf '%064d' 2) S3=$(printf '%064d' 3)
ago() { LC_ALL=C date -u -d "$1 days ago" '+%a, %d %b %Y %H:%M:%S UTC'; }
suite() {   # suite <name> [<key folder>]: its package list from stdin, indexed and signed (DATE: the index's date, else now)
  local d=$UB/dists/$1 sum
  mkdir -p "$d/main/binary-armhf/by-hash/SHA256"
  xz -c > "$d/Packages.xz"; sum=$(sha256sum < "$d/Packages.xz" | cut -d' ' -f1)
  cp "$d/Packages.xz" "$d/main/binary-armhf/by-hash/SHA256/$sum"
  printf 'Suite: %s\nDate: %s\nMD5Sum:\n %s 1 main/binary-armhf/Packages.xz\nSHA256:\n %s 1 main/binary-armhf/Packages.xz\n' "$1" "${DATE-$(ago 0)}" "$S3" "$sum" > "$d/Release"
  gpg --homedir "$UB/${2:-gpg}" --batch --yes --quiet --passphrase '' --clearsign -o "$d/InRelease" "$d/Release" 2> /dev/null
}
UC() { bash "$REPO/install/release/ubuntu-check.sh" --mirror "file://$UB" --keyring "$UB/gpg.gpg" --pins "$UB/pins" --today "${TODAY:-$(date -u +%F)}"; }
uc() {   # uc <exit> <text> <what>
  local rc; UC > "$T/out" 2>&1; rc=$?
  if [ $rc = "$1" ] && grep -qF -- "$2" "$T/out"; then ok "$3"; else bad "$3 (rc=$rc, expected $1 and \"$2\")"; sed 's/^/    | /' "$T/out"; fi
}
secure() { { entry liba 1.0-1ubuntu1.9 "$S1"; entry sshb 1:8-1 "$S2"; } | suite jammy-security; }
take=$(printf 'take liba 1.0-1ubuntu1.9 %s pool/liba.deb\ntake sshb 1:8-1 %s pool/sshb.deb' "$S1" "$S2")
echo "$take" > "$UB/pins"; secure; entry liba 1.0-1ubuntu1.9 "$S1" | suite jammy-updates
uc 0 "the 2 packages are the newest" "the newest ones pass"
grep -qF "sshb: the mod brings 1:8-1, Ubuntu's newest is 1:8-1" "$T/out" && ok "each is listed with both versions" || bad "the list is missing"
printf '%s\r\n' "$take" > "$UB/pins"; uc 0 "are the newest" "(a pins file with CRLF is read too)"; echo "$take" > "$UB/pins"
entry liba 1.0-1ubuntu1.10 "$S3" | suite jammy-updates
uc 1 "take liba 1.0-1ubuntu1.10 $S3 pool/liba.deb" "a newer one (.10 after .9) stops, with the line that takes it in"
{ echo "$take"; echo "skip liba 1.0-1ubuntu1.10 only for big-endian processors"; } > "$UB/pins"
uc 0 "left out: only for big-endian processors" "left out with a reason: goes on"
{ echo "$take"; echo "skip liba 1.0-1ubuntu1.10"; } > "$UB/pins"; uc 1 "STOP" "left out without a reason: stops"
{ echo "$take"; echo "skip liba 1.0-1ubuntu1.9 only for big-endian processors"; } > "$UB/pins"; uc 1 "STOP" "a reason for another version: stops"
{ echo "$take"; echo "skip sshb 1.0-1ubuntu1.10 only for big-endian processors"; } > "$UB/pins"; uc 1 "STOP" "a reason for another package: stops"
entry liba 1.0-1ubuntu1.9 "$S1" | suite jammy-updates
echo "${take/$S1/$S3}" > "$UB/pins"; uc 1 "not the one in Ubuntu's index" "a pinned sha256 that Ubuntu does not list: stops"
echo "${take/1ubuntu1.9/1ubuntu2}" > "$UB/pins"; uc 1 "newer than anything Ubuntu offers" "a version Ubuntu never had: stops"
{ echo "$take"; echo "take nolib 1 $S1 pool/nolib.deb"; } > "$UB/pins"; uc 1 "does not have it" "an unknown package: stops"
{ echo "$take"; echo "tkae liba"; } > "$UB/pins"; uc 1 "neither take, skip nor stock" "a misspelt line: stops"
{ echo "$take"; grep liba <<< "$take"; } > "$UB/pins"; uc 1 "more than one take line for: liba" "two take lines for one package: stops"
# a package that stays as on the card: skipped, never taken
only=$(grep sshb <<< "$take"; echo "skip liba 1.0-1ubuntu1.8 only for big-endian processors")
{ echo "$only"; echo "stock liba usr/lib/liba.so"; } > "$UB/pins"
uc 1 "take liba 1.0-1ubuntu1.9 $S1 pool/liba.deb" "one that stays as on the card, with a version newer than the skipped one: stops"
grep -qF "liba: stays as on the card, Ubuntu's newest is 1.0-1ubuntu1.9" "$T/out" && ok "and says that it stays as on the card" || bad "the message does not say that it stays as on the card"
{ echo "${only/1ubuntu1.8/1ubuntu1.9}"; echo "stock liba usr/lib/liba.so"; } > "$UB/pins"; uc 0 "left out: only for big-endian processors" "skipped again with a reason: goes on"
{ echo "$only"; echo "skip liba 1.0-1ubuntu1.9"; } > "$UB/pins"; uc 1 "STOP" "skipped again without a reason: stops"
echo "skip nolib 1.0 only for big-endian processors" > "$UB/pins"; uc 1 "does not have it" "a skipped package Ubuntu does not have: stops"
: > "$UB/pins"; uc 2 "names no package" "an empty pins file: not checked"
echo "$take" > "$UB/pins"
{ entry liba 1.0-1ubuntu1.9 "$S1"; entry sshb 1:8-1 "$S2"; } | suite jammy-security gpg2
uc 2 "its signature is not good" "an index signed with another key: not checked"
secure; cp "$UB/dists/jammy-security/Release" "$UB/dists/jammy-security/InRelease"; uc 2 "its signature is not good" "an unsigned one: not checked"
secure; { cat "$UB/dists/jammy-security/InRelease"; echo "Suite: jammy-security"; } > "$UB/x"; cp "$UB/dists/jammy-updates/InRelease" "$UB/dists/jammy-security/InRelease"
uc 2 "is of another suite" "another suite's signed index: not checked"
secure; for f in "$UB"/dists/jammy-security/main/binary-armhf/by-hash/SHA256/*; do entry liba 1.0-1ubuntu1.9 "$S3" | xz -c > "$f"; done
uc 2 "not the signed one" "a changed package list: not checked"
mv "$UB/dists/jammy-updates" "$UB/dists/gone"; secure; uc 2 "could not be read" "an archive that does not answer: not checked"
# files that stay as on the card, their package without a line of its own: nobody would see its newer versions
entry liba 1.0-1ubuntu1.9 "$S1" | suite jammy-updates
{ grep sshb <<< "$take"; echo "stock liba usr/lib/liba.so"; } > "$UB/pins"
uc 1 "liba: files of it stay as on the card (stock), but it has neither a take nor a skip line" "stock files without a take or skip line for their package: stops"
# an old index, still signed well, hides what came since
echo "$take" > "$UB/pins"; TODAY=2027-01-31
dated() { entry liba 1.0-1ubuntu1.9 "$S1" | DATE=$1 suite jammy-updates; { entry liba 1.0-1ubuntu1.9 "$S1"; entry sshb 1:8-1 "$S2"; } | DATE='Sat, 30 Jan 2027 12:00:00 UTC' suite jammy-security; }
dated 'Fri, 01 Jan 2027 00:00:00 UTC'; uc 0 "are the newest" "an index of 30 days ago passes"
dated 'Thu, 31 Dec 2026 00:00:00 UTC'; uc 2 "jammy-updates: the index is 31 days old" "one of 31 days ago: not checked"
{ echo "Date: Sat, 30 Jan 2027 12:00:00 UTC"; cat "$UB/dists/jammy-updates/InRelease"; } > "$UB/x"; cp "$UB/x" "$UB/dists/jammy-updates/InRelease"
uc 2 "jammy-updates: the index is 31 days old" "also with a newer date outside the signed text"
for d in "" "no date"; do dated "$d"; uc 2 "jammy-updates: the index has no date that can be read" "one with the date '$d': not checked"; done
dated 'Thu, 31 Dec 2026 00:00:00 UTC'
TODAY=2027-05-31; uc 2 "days old" "an old index on the last day of the free fixes: not checked"
TODAY=2027-06-01; uc 0 "Note: Ubuntu's jammy-updates index is 152 days old" "the day after only a note"
TODAY=""
# the real addresses: curl is held to https, also after a redirect (a stand-in for curl notes its options)
mkdir -p "$UB/bin"; printf '#!/bin/sh\necho "$*" >> "%s/curl.args"\nexit 1\n' "$UB" > "$UB/bin/curl"; chmod 755 "$UB/bin/curl"
only_https() {   # only_https <calls> <what>
  if [ "$(grep -c '^' "$UB/curl.args")" = "$1" ] && [ "$(grep -cE -- '--proto =https --proto-redir =https .*https://' "$UB/curl.args")" = "$1" ]; then ok "$2"; else bad "$2"; sed 's/^/    | /' "$UB/curl.args"; fi
  rm -f "$UB/curl.args"
}
PATH=$UB/bin:$PATH bash "$REPO/install/release/ubuntu-check.sh" --keyring "$UB/gpg.gpg" --pins "$UB/pins" > /dev/null 2>&1; only_https 1 "ubuntu-check.sh reads the index over https only"
PATH=$UB/bin:$PATH bash -c '. "$1/install/release/ubuntu.sh"; ubuntu_fetch x pool/x.deb "$2/none/x.deb"' _ "$REPO" "$UB" > /dev/null 2>&1; only_https 2 "ubuntu.sh downloads over https only, from both places"
# the download and what is taken out of it: a package of our own with one listed file
printf 'SYSTEM_FILES="usr/bin/toola\nusr/lib/libb.so.3"\n' > "$UB/updater"
elf() { printf '\177ELF\001\001\001\000\000\000\000\000\000\000\000\000\003\000%b\000' "$1"; }
mkdeb() {   # mkdeb <what toola's processor byte is>: pool/tool.deb, its pin in $UB/pins
  mkdir -p "$UB/deb/DEBIAN" "$UB/deb/usr/bin" "$UB/deb/usr/lib" "$UB/deb/usr/share/doc/tool" "$UB/launchpad"
  printf 'Package: tool\nVersion: 1:2-3\nArchitecture: armhf\nMaintainer: guards\nDescription: test\n' > "$UB/deb/DEBIAN/control"
  printf '#!/bin/sh\ntouch "%s/postinst-ran"\n' "$UB" > "$UB/deb/DEBIAN/postinst"; chmod 755 "$UB/deb/DEBIAN/postinst"
  elf "$1" > "$UB/deb/usr/bin/toola"; elf '\050' > "$UB/deb/usr/lib/libb.so.3"; echo other > "$UB/deb/usr/bin/other"
  echo licence > "$UB/deb/usr/share/doc/tool/copyright"
  dpkg-deb --root-owner-group --build "$UB/deb" "$UB/pool/tool.deb" > /dev/null || bad "no test package"
  echo "take tool ${2:-1:2-3} $(sha256sum < "$UB/pool/tool.deb" | cut -d' ' -f1) pool/tool.deb" > "$UB/pins"
  rm -rf "$UB/debs" "$UB/out"
}
UP() { bash -c 'set -euo pipefail; . "$1/install/release/ubuntu.sh"; UBUNTU_PINS=$2/pins UBUNTU_ARCHIVE=file://$2 UBUNTU_LAUNCHPAD=file://$2/launchpad UBUNTU_PROTO="=file"
  ubuntu_prepare "$2/debs" "$2/updater" "$2/out"' _ "$REPO" "$UB"; }
mkdeb '\050'; UP > "$T/out" 2>&1 && [ "$(cd "$UB/out" && find . -type f | LC_ALL=C sort | tr '\n' ' ')" = "./copyright/tool ./files.txt ./usr/bin/toola ./usr/lib/libb.so.3 " ] \
  && [ "$(cat "$UB/out/files.txt")" = "$(printf 'usr/bin/toola\nusr/lib/libb.so.3')" ] && ok "only the listed files are taken, with the licence" || { bad "ubuntu_prepare"; cat "$T/out"; }
[ ! -e "$UB/postinst-ran" ] && ok "the package's setup script did not run" || bad "a setup script ran"
rm -rf "$UB/out"; echo x >> "$UB/debs/tool.deb"; expect "a kept download that changed is refused" "does not match the pinned sha256" UP
mkdeb '\050'; mv "$UB/pool/tool.deb" "$UB/launchpad/"; UP > /dev/null 2>&1 && ok "a version the archive dropped comes from Launchpad" || bad "no second source"
mkdeb '\050'; echo x >> "$UB/pool/tool.deb"; expect "a download that is not the pinned one is refused" "does not match the pinned sha256" UP
mkdeb '\050'; rm "$UB/pool/tool.deb" "$UB/launchpad/tool.deb"; expect "a package that is nowhere stops the build" "not downloaded" UP
mkdeb '\050' 1:2-4; expect "another version than the pin says is refused" "is not tool 1:2-4" UP
mkdeb '\267'; expect "a program for another processor is refused" "is no 32-bit ARM program" UP
# the files that stay as on the card (stock)
mkdeb '\050'; cp "$UB/pins" "$UB/pins.take"; printf 'SYSTEM_FILES="usr/bin/toola\nusr/lib/libb.so.3\nusr/lib/libz.so.3"\n' > "$UB/updater"
expect "a listed file neither taken nor stock stops the build" "usr/lib/libz.so.3 is in none of" UP
rm -rf "$UB/out"; printf 'stock libz usr/lib/libz.so.3\r\n' >> "$UB/pins"
UP > "$T/out" 2>&1 && [ "$(cat "$UB/out/files.txt")" = "$(printf 'usr/bin/toola\nusr/lib/libb.so.3')" ] && [ ! -e "$UB/out/usr/lib/libz.so.3" ] \
  && ok "a stock file is not on the list and not in the package" || { bad "a stock file"; cat "$T/out"; }
rm -rf "$UB/out"; echo "stock tool usr/lib/libb.so.3" >> "$UB/pins"; expect "a stock file that a taken package has stops the build" "usr/lib/libb.so.3 is to stay as on the card" UP
rm -rf "$UB/out"; { cat "$UB/pins.take"; echo "stock libz usr/lib/libz.so"; } > "$UB/pins"; expect "a stock file the updater does not know stops the build" "not on the updater's list: usr/lib/libz.so" UP
rm -rf "$UB/out"; printf 'stock tool usr/bin/toola\nstock tool usr/lib/libb.so.3\nstock libz usr/lib/libz.so.3\n' > "$UB/pins"; expect "a list with every file stock stops the build" "every file is stock" UP
mkdeb '\050'; printf 'SYSTEM_FILES="usr/bin/toolz"\n' > "$UB/updater"; expect "a listed file no package has stops the build" "is in none of" UP
: > "$UB/updater"; rm -rf "$UB/out"; expect "an updater without its list stops the build" "SYSTEM_FILES not found" UP
# the build stops at the check, before it builds anything
mkdir -p "$T/br/install/release"; cp "$REPO/install/release/build-release.sh" "$T/br/install/release/"; cp "$REPO/VERSION" "$T/br/"
printf 'exit "$(cat "%s/br/rc")"\n' "$T" > "$T/br/install/release/ubuntu-check.sh"; printf 'echo BUILDS\n' > "$T/br/install/release/buildenv.sh"
for rc in 1 2; do echo $rc > "$T/br/rc"; expect "build-release.sh stops when the check exits $rc" "RELEASE BUILD FAILED" bash "$T/br/install/release/build-release.sh" "$T"
  ! grep -q BUILDS "$T/out" && ok "and builds nothing" || bad "it built after exit $rc"; done
echo 0 > "$T/br/rc"; bash "$T/br/install/release/build-release.sh" "$T" > "$T/out" 2>&1; grep -q BUILDS "$T/out" && ok "and builds when it passes" || bad "it does not build after a good check"
for g in gpg gpg2; do gpgconf --homedir "$UB/$g" --kill all 2> /dev/null; done
# the shipped pins: the packages of one source at one version, as Ubuntu builds them, and with OpenSSL
# left out only OpenSSH's files
PINS=$REPO/install/release/ubuntu-packages.txt
[ "$(awk '$1 == "take" { split($5, p, "/"); v[p[4]] = v[p[4]] " " $3 } END { for (s in v) { m = split(v[s], a, " "); for (i = 2; i <= m; i++) if (a[i] != a[1]) print s } }' "$PINS")" = "" ] \
  && ok "ubuntu-packages.txt: the packages of one source at one version" || bad "ubuntu-packages.txt mixes versions of one source"
names() { awk -v k="$1" '$1 == k { print k == "stock" ? $2 ":" $3 : $2 }' "$PINS" | LC_ALL=C sort -u | tr '\n' ' '; }
[ "$(names take)" = "openssh-client openssh-server openssh-sftp-server " ] && [ "$(names skip)" = "libssl3 openssl " ] \
  && ok "it takes OpenSSH's three packages and leaves OpenSSL's two out" || bad "ubuntu-packages.txt takes: $(names take); leaves out: $(names skip)"
A=usr/lib/arm-linux-gnueabihf
got=$(. "$REPO/install/release/ubuntu.sh"; ubuntu_files "$REPO/install/sd-system/dlzmod-update")
[ "$got" = "$(printf '%s\n' usr/bin/{scp,sftp,ssh,ssh-add,ssh-keygen,ssh-keyscan} usr/lib/openssh/{sftp-server,ssh-pkcs11-helper,ssh-sk-helper} usr/sbin/sshd)" ] \
  && [ "$(names stock)" = "$(printf 'libssl3:%s ' $A/engines-3/{afalg,loader_attic,padlock}.so $A/lib{crypto,ssl}.so.3 $A/ossl-modules/legacy.so)openssl:usr/bin/openssl " ] \
  && ok "the mod brings OpenSSH's ten files; OpenSSL's seven stay as on the card" || bad "the mod brings: $(echo $got); stock: $(names stock)"

# DLZMOD_UBUNTU, another folder with these files (build-sd.sh): never next to a package.env, in both places that
# read it. The package's own folder first with a list, then without one
UT=$T/env/tools; mkdir -p "$UT/ubuntu/usr/bin" "$UB/other/usr/bin"; cp "$REPO/install/apply-mod.sh" "$REPO/install/card-core.sh" "$UT/"
for f in "$UT/ubuntu" "$UB/other"; do echo usr/bin/toola > "$f/files.txt"; echo "of ${f##*/}" > "$f/usr/bin/toola"; done
placed() {   # what install_ubuntu_files puts on a card with DLZMOD_UBUNTU set
  mkdir -p "$T/env/mnt/usr/bin"; echo old > "$T/env/mnt/usr/bin/toola"
  DLZMOD_UBUNTU=$UB/other MNT=$T/env/mnt TOOLS=$UT bash -c 'set -e; . "$TOOLS/apply-mod.sh"; install_ubuntu_files' > /dev/null; cat "$T/env/mnt/usr/bin/toola"
}
finds() {   # whether card-core.sh's check before the first write finds the list (the other tools are missing here)
  local out; out=$(DLZMOD_UBUNTU=$UB/other bash "$UT/card-core.sh" --preflight 2>&1)
  case $out in *"nothing written:"*" ubuntu/files.txt"*) echo no ;; *"nothing written:"*) echo yes ;; *) echo "$out" ;; esac
}
[ "$(placed)" = "of other" ] && ok "without a package.env DLZMOD_UBUNTU's files go on the card" || bad "DLZMOD_UBUNTU ignored in a PC build: $(placed)"
echo CHANNEL=release > "$T/env/package.env"
[ "$(placed)" = "of ubuntu" ] && ok "next to one the package's own, DLZMOD_UBUNTU ignored" || bad "DLZMOD_UBUNTU used next to a package.env: $(placed)"
rm "$UT/ubuntu/files.txt"
[ "$(finds)" = no ] && ok "and the check before the first write misses the package's own list" || bad "card-core.sh's check takes DLZMOD_UBUNTU next to a package.env"
rm "$T/env/package.env"; [ "$(finds)" = yes ] && ok "(without a package.env it takes DLZMOD_UBUNTU's)" || bad "card-core.sh's check misses DLZMOD_UBUNTU's list in a PC build"

echo "== the repo"
[ "$(cd "$REPO" && git status --porcelain -- install/keys; sha256sum install/keys/*.pub)" = "$keys_before" ] \
  && ok "install/keys unchanged" || bad "install/keys changed"

echo
[ $F = 0 ] && echo "ALL GUARD CHECKS PASSED" || { echo "$F GUARD CHECK(S) FAILED"; exit 1; }
