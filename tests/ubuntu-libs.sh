#!/bin/bash
# Do the mixer's programs work with the Ubuntu files the mod brings (install/release/ubuntu-packages.txt), in
# every mix with the card's own? An update replaces the files one by one, so a power cut can leave any
# mix until the next start puts it right. The dump's own ARM programs run under qemu, in an overlay over
# the read-only dump that only this script sees (nothing reaches the dump). About a minute.
#   wsl -d Ubuntu -u root -e bash tests/ubuntu-libs.sh [<pins file>]    (from the repo root; the dump at /mnt/dlz)
# After every change of ubuntu-packages.txt, together with ubuntu-check.sh. The pins file: another one to
# try before it goes in, for example with OpenSSL taken in.
#
# The mixes: libcrypto and libssl each old and new when the mod brings them (now it does not), the other
# files old and new; then a login and a file copy with the client, the server and sftp-server each old and new.
# Checked per mix: each program that loads libssl or libcrypto, itself or through another library,
# finds the same libraries and symbols as in stock (every symbol looked up); and those that can do a
# small job without the mixer's hardware do it. dspserver only loads: it needs the FPGA.
set -uo pipefail
if [ "${DLZ_OWN_NS:-}" != 1 ]; then DLZ_OWN_NS=1 exec unshare -m --propagation private bash "$0" "$@"; fi
cd "$(dirname "$0")/.." || exit 2
DUMP=/mnt/dlz
mountpoint -q "$DUMP" || { echo "no dump at $DUMP (install/mount-ro.sh)"; exit 2; }
command -v qemu-arm > /dev/null || { echo "needs qemu-arm (binfmt)"; exit 2; }
. install/release/ubuntu.sh
[ -z "${1:-}" ] || UBUNTU_PINS=$1
W=$(mktemp -d)
M=$W/m
cleanup() {
  umount "$M/proc" "$M/dev" "$M" 2> /dev/null
  if mountpoint -q "$M"; then echo "$M is still mounted: left there"; else rm -rf --one-file-system "$W"; fi
}
trap cleanup EXIT
fail=0
ok() { echo "ok    $*"; }
bad() { echo "FAIL  $*"; fail=1; }

ubuntu_prepare build/ubuntu install/sd-system/dlzmod-update "$W/new" || exit 2
mkdir "$W/u" "$W/w" "$M" "$W/stock"
mount -t overlay overlay -o "lowerdir=$DUMP,upperdir=$W/u,workdir=$W/w" "$M" || exit 2
mount -t proc proc "$M/proc" && mount --bind /dev "$M/dev" || exit 2

A=usr/lib/arm-linux-gnueabihf
# (notes/system.md, "Ubuntu's packages", says how each of them gets to the libraries)
LOADS="usr/local/bin/dspserver usr/lib/systemd/systemd usr/lib/systemd/systemd-journald
usr/lib/systemd/systemd-logind usr/bin/udevadm usr/bin/kmod usr/sbin/NetworkManager usr/sbin/wpa_supplicant
usr/sbin/dhclient usr/sbin/sshd usr/bin/ssh usr/bin/ssh-keygen usr/bin/ssh-agent usr/lib/openssh/ssh-keysign
usr/lib/openssh/sftp-server usr/bin/scp usr/bin/openssl usr/bin/curl usr/bin/wget usr/bin/ffmpeg
$A/engines-3/afalg.so $A/engines-3/loader_attic.so $A/ossl-modules/legacy.so"
# must not load them at all: they start whatever these files are
FREE="usr/bin/node usr/local/bin/glesgui usr/local/bin/faderlink usr/bin/weston usr/bin/bash usr/bin/tar usr/bin/systemctl"
loaded() {   # loaded <program>: the libraries it gets and every symbol it does not find
  local o c
  o=$(chroot "$M" /usr/bin/env LD_BIND_NOW=1 LD_WARN=1 LD_TRACE_LOADED_OBJECTS=1 /lib/ld-linux-armhf.so.3 "/$1" 2>&1); c=$?
  sed -E 's/ \(0x[0-9a-f]+\)//' <<< "$o"; echo "exit $c"
}
run() {   # run <wanted text> <command...>
  local want=$1 o; shift
  o=$(LD_BIND_NOW=1 timeout 60 chroot "$M" "$@" 2>&1 < /dev/null)
  n=$((n + 1)); grep -qE -- "$want" <<< "$o" || wrong="$wrong; $1: $(head -2 <<< "$o" | cut -c1-160)"
}
jobs_ok() {   # jobs_ok <mix>
  run '^v18' /usr/bin/node --version
  run '^systemd 249' /usr/lib/systemd/systemd --version
  run '^249' /usr/bin/udevadm --version
  run '^kmod version' /usr/bin/kmod --version
  run '^1\.36' /usr/sbin/NetworkManager --version
  run '^wpa_supplicant v2' /usr/sbin/wpa_supplicant -v
  run '^ffmpeg version' /usr/bin/ffmpeg -version
  run '^curl 7' /usr/bin/curl --version
  # what the updater itself needs: a signature made and checked
  run 'Signature Verified' /bin/sh -c "cd /tmp && openssl genpkey -algorithm ed25519 -out s-$1 && openssl pkeyutl -sign -inkey s-$1 -rawin -in /etc/hostname -out g-$1 && openssl pkeyutl -verify -inkey s-$1 -rawin -in /etc/hostname -sigfile g-$1"
  run 'legacy' /usr/bin/openssl list -providers -provider legacy -provider default
  run 'OpenSSH_8.9p1' /usr/bin/ssh -V
  # a new host key, and the server's settings read with it
  run 'sshd ok' /bin/sh -c "mkdir -p /run/sshd && ssh-keygen -q -t rsa -b 2048 -N '' -f /tmp/k-$1 && /usr/sbin/sshd -t -h /tmp/k-$1 && echo sshd ok"
}

linked=""
for x in $FREE; do
  readelf -d "$DUMP/$x" | grep -E 'NEEDED.*lib(ssl|crypto)' && linked="$linked $x"
done
# (glesgui and node stop the loader's listing under qemu: their direct libraries, and node's start above)
[ -z "$linked" ] && ok "do not link libssl or libcrypto: $FREE" || bad "link libssl or libcrypto now:$linked"
for x in $LOADS; do
  loaded "$x" > "$W/stock/${x//\//_}"
  grep -qE 'lib(crypto|ssl)\.so\.3 =>' "$W/stock/${x//\//_}" || bad "$x does not load them (the list here is wrong)"
done
put() { local from=$DUMP; [ "$1" = old ] || from=$W/new; cp "$from/$2" "$M/$2"; }
ages() { if grep -qxF "$1" "$W/new/files.txt"; then echo old new; else echo old; fi; }
RUNS=$(grep -vE '/lib(crypto|ssl)\.so\.3$' "$W/new/files.txt")
echo "the mod brings: $(tr '\n' ' ' < "$W/new/files.txt")"
for c in $(ages $A/libcrypto.so.3); do for s in $(ages $A/libssl.so.3); do for p in old new; do
  put $c $A/libcrypto.so.3; put $s $A/libssl.so.3
  for f in $RUNS; do put $p "$f"; done
  n=0 wrong=""
  for x in $LOADS; do
    n=$((n + 1)); [ "$(loaded "$x")" = "$(cat "$W/stock/${x//\//_}")" ] || wrong="$wrong; $x loads otherwise than in stock"
  done
  jobs_ok "$c$s$p"
  [ -z "$wrong" ] && ok "libcrypto $c, libssl $s, the programs $p: $n checks" || bad "libcrypto $c, libssl $s, the programs $p$wrong"
done; done; done
# a login with a key and a file copied over it, the way a computer does it (the libraries as the last mix
# left them: all the mod brings are new). sshd as inetd starts it, so nothing listens on the PC
cat > "$M/tmp/login.sh" <<'EOF'
set -e
cd /tmp; rm -rf l; mkdir -p l /run/sshd
ssh-keygen -q -t ed25519 -N '' -f l/host; ssh-keygen -q -t ed25519 -N '' -f l/me
printf '%s\n' 'HostKey /tmp/l/host' 'AuthorizedKeysFile /tmp/l/me.pub' 'StrictModes no' 'UsePAM no' 'PermitRootLogin yes' \
  'Subsystem sftp /usr/lib/openssh/sftp-server' > l/server
printf '%s\n' 'Host mixer' 'User root' 'IdentityFile /tmp/l/me' 'BatchMode yes' 'StrictHostKeyChecking no' \
  'UserKnownHostsFile /dev/null' 'ProxyCommand /usr/sbin/sshd -i -f /tmp/l/server' > l/client
[ "$(ssh -F l/client mixer 'echo in as $(id -un)')" = "in as root" ]
echo "get /etc/hostname l/copy" | sftp -q -F l/client -b - mixer > /dev/null
cmp /etc/hostname l/copy
echo "login and copy ok"
EOF
CLIENT=$(grep -vxE 'usr/sbin/sshd|usr/lib/openssh/sftp-server' <<< "$RUNS")
login() {   # login <client> <server> <sftp-server>, each old or new
  local f o
  for f in $CLIENT; do put "$1" "$f"; done; put "$2" usr/sbin/sshd; put "$3" usr/lib/openssh/sftp-server
  o=$(timeout 120 chroot "$M" /bin/sh /tmp/login.sh 2>&1 < /dev/null)
  grep -qx 'login and copy ok' <<< "$o"
}
for p in "old old old" "old old new" "old new old" "old new new" "new old old" "new old new" "new new old" "new new new"; do
  # shellcheck disable=SC2086 # three words
  if login $p; then ok "a login and a file copy with client, server and sftp-server $p"; else bad "no login or copy with client, server and sftp-server $p"; fi
done
# the checks can fail: a server that is cut off, and a libcrypto without a symbol its users need
truncate -s 100000 "$M/usr/sbin/sshd"
chroot "$M" /bin/sh /tmp/login.sh > /dev/null 2>&1 < /dev/null && bad "a login with a cut-off sshd passes" || ok "(and a cut-off sshd is noticed)"
put old usr/sbin/sshd
sed 's/EVP_DigestInit_ex/EVP_DigestInit_xx/g' "$DUMP/$A/libcrypto.so.3" > "$M/$A/libcrypto.so.3"
[ "$(loaded usr/sbin/sshd)" != "$(cat "$W/stock/usr_sbin_sshd")" ] && ok "(and a libcrypto that lacks a symbol is noticed)" || bad "a libcrypto that lacks a symbol passes"
exit $fail
