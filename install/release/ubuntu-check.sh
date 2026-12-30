#!/bin/bash
# Is what the mod brings of Ubuntu's SSH and encryption packages (ubuntu-packages.txt) still the newest
# for Ubuntu 22.04, and has one that stays as on the card a newer version than the one left out? Lists
# each package with its version and the newest one in Ubuntu's own index, whose signature is checked with
# Ubuntu's archive key, and compares the pinned sha256s with that index. Runs on the PC before the release
# build (build-release.sh); GitHub's build of the tag checks the sha256s only.
#
# Usage: ubuntu-check.sh [--mirror <url>] [--keyring <file>] [--pins <file>] [--today <date>]
#        (the options: for tests)
# Exit: 0 all newest, or a newer one left out with a reason; 1 a newer one, a pin the index does not
# confirm, or files that stay as on the card without a line for their package; 2 the index could not be
# read, its signature is not good or it is too old: not checked
# Needs: curl, gpgv, xz, dpkg, sha256sum, and the package ubuntu-keyring (WSL's Ubuntu has them all)
set -uo pipefail

MIRROR=https://ports.ubuntu.com/ubuntu-ports
KEYRING=/usr/share/keyrings/ubuntu-archive-keyring.gpg
PINS=$(cd "$(dirname "$0")" && pwd)/ubuntu-packages.txt
SUITES="jammy-security jammy-updates"
INDEX=main/binary-armhf/Packages.xz
PROTO='=https'   # curl takes nothing else, after a redirect neither
MAX_DAYS=30      # Ubuntu signs a new index every day: an older one is a copy that hides what came since
TODAY=$(date -u +%F)
FREE_UNTIL=2027-05-31   # Ubuntu's free fixes for 22.04 end (notes/updates.md, "Ubuntu's packages")
while [ $# -gt 0 ]; do
  case $1 in
    --mirror) MIRROR=${2:?}; case $2 in file://*) PROTO='=file' ;; esac; shift 2 ;;
    --keyring) KEYRING=${2:?}; shift 2 ;;
    --pins) PINS=${2:?}; shift 2 ;;
    --today) TODAY=${2:?}; shift 2 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
unchecked() { echo "ubuntu-check: $*: not checked" >&2; exit 2; }
for c in curl gpgv xz dpkg sha256sum; do command -v "$c" > /dev/null || unchecked "$c is missing"; done
[ -f "$KEYRING" ] || unchecked "no keyring $KEYRING (package ubuntu-keyring)"
[ -f "$PINS" ] || unchecked "no $PINS"

W=$(mktemp -d)
trap 'rm -rf "$W"' EXIT
fetch() { curl -fsSL --proto "$PROTO" --proto-redir "$PROTO" --retry 2 -m 120 -o "$2" "$1" || unchecked "$1 could not be read"; }
free() { [ "${TODAY//-/}" -le "${FREE_UNTIL//-/}" ]; }   # Ubuntu's free fixes still come
fresh() {   # fresh <suite>: its signed Date is there and, while free fixes come, not too old
  local date age
  date=$(sed -n '/^Date: /{s///p;q}' "$W/Release")
  # (date reads an empty text as today)
  [ -n "$date" ] && age=$(date -u -d "$date" +%s 2> /dev/null) || unchecked "$1: the index has no date that can be read"
  age=$((($(date -u -d "$TODAY" +%s) - age) / 86400))
  [ "$age" -gt "$MAX_DAYS" ] || return 0
  ! free || unchecked "$1: the index is $age days old ($date), more than $MAX_DAYS"
  echo "Note: Ubuntu's $1 index is $age days old"
}

# 1. the signed index of each suite: "<package> <version> <sha256> <path>" per line in $W/offered
: > "$W/offered"
for suite in $SUITES; do
  fetch "$MIRROR/dists/$suite/InRelease" "$W/InRelease"
  # only the signed text is read from here on (gpgv's own output), nothing around it
  gpgv --keyring "$KEYRING" --output "$W/Release" "$W/InRelease" 2> "$W/gpgv" \
    || { cat "$W/gpgv" >&2; unchecked "$suite: its signature is not good"; }
  grep -qx "Suite: $suite" "$W/Release" || unchecked "$suite: the index is of another suite"
  fresh "$suite"
  sum=$(awk -v f="$INDEX" '/^SHA256:/ { on = 1; next } /^[^ ]/ { on = 0 } on && $3 == f { print $1; exit }' "$W/Release")
  [ ${#sum} = 64 ] || unchecked "$suite: no sha256 for $INDEX"
  # by its hash: the newest index can already be another one than this Release file's
  fetch "$MIRROR/dists/$suite/${INDEX%/*}/by-hash/SHA256/$sum" "$W/Packages.xz"
  echo "$sum  $W/Packages.xz" | sha256sum -c --quiet || unchecked "$suite: the package list is not the signed one"
  xz -dc "$W/Packages.xz" > "$W/Packages" || unchecked "$suite: the package list does not unpack"
  awk '/^Package: / { p = $2 } /^Version: / { v = $2 } /^Filename: / { f = $2 } /^SHA256: / { s = $2 }
    /^$/ { if (p != "") print p, v, s, f; p = "" } END { if (p != "") print p, v, s, f }' "$W/Packages" >> "$W/offered"
  echo "Ubuntu's $suite of $(sed -n 's/^Date: //p' "$W/Release"), signature good"
done

# 2. each package named there against the newest one offered
tr -d '\r' < "$PINS" | grep -v '^#' | grep . > "$W/pins"
bad=0 n=0
wrong() { echo "  STOP: $*"; bad=1; }
while read -r name; do
  read -r version sha path < <(awk -v p="$name" '$1 == "take" && $2 == p { print $3, $4, $5; exit }' "$W/pins")
  n=$((n + 1)) newest="" nsha="" npath=""
  while read -r _ v s f; do
    if [ -z "$newest" ] || dpkg --compare-versions "$v" gt "$newest"; then newest=$v nsha=$s npath=$f; fi
  done < <(awk -v p="$name" '$1 == p' "$W/offered")
  if [ -n "$version" ]; then has="the mod brings $version"; else has="stays as on the card"; fi
  echo "$name: $has, Ubuntu's newest is ${newest:-none}"
  if [ -z "$newest" ]; then
    wrong "Ubuntu's index does not have it"
  elif [ "$version" = "$newest" ]; then
    [ "$sha $path" = "$nsha $npath" ] || wrong "its sha256 or path is not the one in Ubuntu's index ($nsha $npath)"
  elif [ -n "$version" ] && dpkg --compare-versions "$newest" lt "$version"; then
    wrong "the mod's is newer than anything Ubuntu offers"
  else
    reason=$(awk -v p="$name" -v v="$newest" '$1 == "skip" && $2 == p && $3 == v { $1 = $2 = $3 = ""; sub(/^ +/, ""); print; exit }' "$W/pins")
    if [ ${#reason} -ge 10 ]; then
      echo "  left out: $reason"
    else
      wrong "take it in, or leave it out with a reason in words. In $(basename "$PINS"), one of:"
      echo "    take $name $newest $nsha $npath"
      echo "    skip $name $newest <reason>"
    fi
  fi
done < <(awk '($1 == "take" || $1 == "skip") && !seen[$2]++ { print $2 }' "$W/pins")
[ "$n" -gt 0 ] || unchecked "$PINS names no package"
while read -r name; do
  wrong "$name: files of it stay as on the card (stock), but it has neither a take nor a skip line, so its newer versions would not be seen"
done < <(awk '$1 == "take" || $1 == "skip" { named[$2] } $1 == "stock" { stock[$2] } END { for (p in stock) if (!(p in named)) print p }' "$W/pins")
while read -r kind _; do
  case $kind in take|skip|stock) ;; *) wrong "$(basename "$PINS"): a line that is neither take, skip nor stock: $kind" ;; esac
done < "$W/pins"
twice=$(awk '$1 == "take" && seen[$2]++ { print $2 }' "$W/pins")
[ -z "$twice" ] || wrong "$(basename "$PINS"): more than one take line for: $twice"
free || echo "Note: Ubuntu's free fixes for 22.04 ended on $FREE_UNTIL, so \"newest\" says nothing about later holes"
[ "$bad" = 0 ] || exit 1
echo "ubuntu-check: the $n packages are the newest, or a newer one is left out with a reason"
