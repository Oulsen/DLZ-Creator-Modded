# Ubuntu's packages for remote login and encryption, pinned in ubuntu-packages.txt (sourced by
# mkpackage.sh and build-sd.sh). Fetched on the PC at build time, never by a mixer, into build/ubuntu/
# (git-ignored); a file whose sha256 is not the pinned one is refused. They are only unpacked: no
# setup script of a package runs, here or on a mixer. ubuntu-check.sh compares the pins with Ubuntu's
# signed index.
UBUNTU_PINS=${BASH_SOURCE[0]%/*}/ubuntu-packages.txt
# Ubuntu's archive drops a version when a newer one is out; Launchpad, where Ubuntu builds its
# packages, keeps every one, so an older tag still builds
UBUNTU_ARCHIVE=https://ports.ubuntu.com/ubuntu-ports
UBUNTU_LAUNCHPAD=https://launchpad.net/ubuntu/+archive/primary/+files

# ubuntu_fetch <sha256> <path in the archive> <file>
ubuntu_fetch() {
  local sha=$1 path=$2 file=$3 url
  if [ ! -f "$file" ]; then
    mkdir -p "${file%/*}"
    for url in "$UBUNTU_ARCHIVE/$path" "$UBUNTU_LAUNCHPAD/${path##*/}"; do
      curl -fsSL --retry 2 -o "$file.part" "$url" && mv "$file.part" "$file" && break
      echo "not at $url" >&2
    done
  fi
  [ -f "$file" ] || { echo "$path: not downloaded" >&2; return 1; }
  echo "$sha  $file" | sha256sum -c --quiet \
    || { echo "$file does not match the pinned sha256: refusing (delete it to download again)" >&2; return 1; }
}

# ubuntu_files <dlzmod-update>: the files the updater may replace, one per line; only these are taken
ubuntu_files() { sed -n '/^SYSTEM_FILES="/,/"$/p' "$1" | sed 's/^SYSTEM_FILES="//; s/"$//'; }

# ubuntu_prepare <download folder> <dlzmod-update> <new folder>: fills the folder with files.txt (the
# list install_ubuntu_files reads), those files under their paths and each package's copyright file.
# Stops when a file is missing from the packages or is no 32-bit ARM program
ubuntu_prepare() {
  local debs=$1 updater=$2 out=$3 work=$3/unpacked kind name version sha path f
  mkdir -p "$out/copyright" "$work" || return 1
  while read -r kind name version sha path; do
    [ "$kind" = take ] || continue
    ubuntu_fetch "$sha" "$path" "$debs/${path##*/}" || return 1
    [ "$(dpkg-deb -W --showformat '${Package} ${Version} ${Architecture}' "$debs/${path##*/}")" = "$name $version armhf" ] \
      || { echo "${path##*/} is not $name $version for armhf" >&2; return 1; }
    dpkg-deb -x "$debs/${path##*/}" "$work" || return 1
    # (a link to a sister package's in some: the text itself is wanted)
    [ ! -f "$work/usr/share/doc/$name/copyright" ] || cat "$work/usr/share/doc/$name/copyright" > "$out/copyright/$name" || return 1
  done < <(tr -d '\r' < "$UBUNTU_PINS")
  ubuntu_files "$updater" > "$out/files.txt"
  [ -s "$out/files.txt" ] || { echo "$updater: SYSTEM_FILES not found" >&2; return 1; }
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
