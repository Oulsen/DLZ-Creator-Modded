# Ubuntu's packages that the mod brings, pinned in ubuntu-packages.txt (sourced by mkpackage.sh and
# build-sd.sh). Fetched on the PC at build time, never by a mixer, into build/ubuntu/
# (git-ignored); a file whose sha256 is not the pinned one is refused. They are only unpacked: no
# setup script of a package runs, here or on a mixer. ubuntu-check.sh compares the pins with Ubuntu's
# signed index.
UBUNTU_PINS=${BASH_SOURCE[0]%/*}/ubuntu-packages.txt
# Ubuntu's archive drops a version when a newer one is out; Launchpad, where Ubuntu builds its
# packages, keeps every one, so an older tag still builds
UBUNTU_ARCHIVE=https://ports.ubuntu.com/ubuntu-ports
UBUNTU_LAUNCHPAD=https://launchpad.net/ubuntu/+archive/primary/+files
UBUNTU_PROTO='=https'   # curl takes nothing else, after a redirect neither (the tests: '=file')

# ubuntu_fetch <sha256> <path in the archive> <file>
ubuntu_fetch() {
  local sha=$1 path=$2 file=$3 url
  if [ ! -f "$file" ]; then
    mkdir -p "${file%/*}"
    for url in "$UBUNTU_ARCHIVE/$path" "$UBUNTU_LAUNCHPAD/${path##*/}"; do
      curl -fsSL --proto "$UBUNTU_PROTO" --proto-redir "$UBUNTU_PROTO" --retry 2 -o "$file.part" "$url" && mv "$file.part" "$file" && break
      echo "not at $url" >&2
    done
  fi
  [ -f "$file" ] || { echo "$path: not downloaded" >&2; return 1; }
  echo "$sha  $file" | sha256sum -c --quiet \
    || { echo "$file does not match the pinned sha256: refusing (delete it to download again)" >&2; return 1; }
}

# ubuntu_files <dlzmod-update>: the files the mod brings, one per line: those the updater may replace
# (SYSTEM_FILES) without the ones that stay as on the card (the `stock` lines). Stops at a `stock` line
# the updater does not know: a misspelt one would leave its file in
ubuntu_files() {
  local all stock unknown
  all=$(sed -n '/^SYSTEM_FILES="/,/"$/p' "$1" | sed 's/^SYSTEM_FILES="//; s/"$//')
  [ -n "$all" ] || { echo "$1: SYSTEM_FILES not found" >&2; return 1; }
  stock=$(tr -d '\r' < "$UBUNTU_PINS" | sed -n 's/^stock  *[^ ][^ ]*  *//p')
  unknown=$(printf '%s\n' "$stock" | grep -vxF -- "$all" | grep .) \
    && { echo "${UBUNTU_PINS##*/}: stock, but not on the updater's list: $unknown" >&2; return 1; }
  [ -n "$stock" ] || { echo "$all"; return; }
  printf '%s\n' "$all" | grep -vxF -- "$stock" || { echo "${UBUNTU_PINS##*/}: every file is stock" >&2; return 1; }
}

# ubuntu_prepare <download folder> <dlzmod-update> <new folder>: fills the folder with files.txt (the
# list install_ubuntu_files reads), those files under their paths and each package's copyright file.
# Stops when a file is missing from the packages or is no 32-bit ARM program, and when a package that is
# taken in has a file that is to stay as on the card
ubuntu_prepare() {
  local debs=$1 updater=$2 out=$3 work=$3/unpacked kind name version sha path f
  mkdir -p "$out/copyright" "$work" || return 1
  # (piped, not `< <(...)`: a sourced file here is one that sh can read too; `return` ends the loop's shell)
  tr -d '\r' < "$UBUNTU_PINS" | while read -r kind name version sha path; do
    [ "$kind" = take ] || continue
    ubuntu_fetch "$sha" "$path" "$debs/${path##*/}" || return 1
    [ "$(dpkg-deb -W --showformat '${Package} ${Version} ${Architecture}' "$debs/${path##*/}")" = "$name $version armhf" ] \
      || { echo "${path##*/} is not $name $version for armhf" >&2; return 1; }
    dpkg-deb -x "$debs/${path##*/}" "$work" || return 1
    # (a link to a sister package's in some: the text itself is wanted)
    [ ! -f "$work/usr/share/doc/$name/copyright" ] || cat "$work/usr/share/doc/$name/copyright" > "$out/copyright/$name" || return 1
  done || return 1
  tr -d '\r' < "$UBUNTU_PINS" | while read -r kind name f; do
    [ "$kind" != stock ] || [ ! -e "$work/$f" ] \
      || { echo "$f is to stay as on the card (stock), but a package that is taken in has it" >&2; return 1; }
  done || return 1
  ubuntu_files "$updater" > "$out/files.txt" || return 1
  while IFS= read -r f; do
    [ -f "$work/$f" ] && [ ! -L "$work/$f" ] || { echo "$f is in none of Ubuntu's pinned packages" >&2; return 1; }
    # ELF, 32 bits, little-endian, ARM (e_machine 40)
    [ "$(od -An -tx1 -N20 "$work/$f" | tr -d ' \n' | cut -c1-12,37-40)" = 7f454c4601012800 ] \
      || { echo "$f is no 32-bit ARM program" >&2; return 1; }
    mkdir -p "$out/${f%/*}" && cp "$work/$f" "$out/$f" || return 1
  done < "$out/files.txt"
  rm -rf "${out:?}/unpacked"
  # fixed modes for the same package from the same commit; on a card each file gets the old one's mode
  find "$out" -type d -exec chmod 755 {} + -o -type f -exec chmod 644 {} +
}
