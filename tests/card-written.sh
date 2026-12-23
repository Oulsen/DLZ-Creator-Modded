#!/bin/bash
# card-core.sh's read-back of what it wrote (check_written), on a small ext4 image (root in WSL, repo
# root, nothing else needed). The installer has no clock: for it every file of the mixer's system is
# from the future. Stood in for here by files dated 2099, which must not be read back
set -u
W=$(mktemp -d); MNT=$W/mnt; F=0
trap 'umount "$MNT" 2>/dev/null; rm -rf "$W"' EXIT
ok() { echo "  ok: $1"; }
bad() { echo "  FAIL: $1"; F=$((F + 1)); }
die() { echo "die: $*"; exit 1; }
eval "$(sed -n '/^check_written() {/,/^}$/p' install/card-core.sh)"
mkdir "$MNT"; truncate -s 64M "$W/c.img"; mkfs.ext4 -qF "$W/c.img"
mount -o loop "$W/c.img" "$MNT"; for i in 1 2 3; do echo "system $i" > "$MNT/system $i"; done; umount "$MNT"
for i in 1 2 3; do debugfs -w -R "set_inode_field \"/system $i\" ctime 20990101" "$W/c.img" 2>/dev/null; done

STARTED=$(mktemp -p "$W"); mount -o loop "$W/c.img" "$MNT"
[ "$(find "$MNT" -name 'system*' -cnewer "$STARTED" | wc -l)" = 3 ] || bad "setup: the system's files are not ahead of the clock"
out=$( (check_written) 2>&1 )
[ "$out" = "die: no written files found to check" ] && ok "nothing written: said so" || bad "nothing written: $out"
echo one > "$MNT/new 1"; echo two > "$MNT/new 2"; echo changed >> "$MNT/system 2"
out=$( (check_written) 2>&1 )
case $out in
  "read back from the card: 3 written files, all correct") ok "the two new files and the changed one, no others" ;;
  *) bad "read back: $out" ;;
esac
[ $F = 0 ] && echo "ALL PASSED" || { echo "$F FAILED"; exit 1; }
