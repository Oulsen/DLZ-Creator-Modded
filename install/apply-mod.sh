# The mod's own changes to a rootfs, shared by card-core.sh (a new card, on its mounted rootfs) and
# sd-system/dlzmod-update (an update on the running mod card, rootfs = /), so both apply the same
# files the same way. Sourced (bash); needs MNT (the rootfs, "" for the running system) and TOOLS (the
# mod files: patch.py, modversion.py, app-mod/, server-mod/, sd-system/; VERSION next to them).
# Callers run with set -e: any failing step stops them.
#
# Every file is replaced atomically (written next to the target, flushed, renamed over it) and only
# when it differs: on the running card a power cut must leave the old file or the new one, never an
# empty guard (the next start runs flash-gd32/upgradedaemon before any repair).

# put_file <mode> <source> <target>
put_file() {
  local tmp=$3.dlzmod-new
  if [ -f "$3" ] && [ ! -L "$3" ] && cmp -s "$2" "$3" && [ "$(stat -c %a "$3")" = "$1" ]; then return 0; fi
  mkdir -p "$(dirname "$3")"
  cp "$2" "$tmp"
  chmod "$1" "$tmp"
  sync "$tmp"
  mv -f "$tmp" "$3"
}
# put_link <link target> <link path>
put_link() {
  [ -L "$2" ] && [ "$(readlink "$2")" = "$1" ] && return 0
  mkdir -p "$(dirname "$2")"
  ln -sfn "$1" "$2.dlzmod-new"
  mv -Tf "$2.dlzmod-new" "$2"
}

# Brick guards (notes/modding-guide.md, Brick risks), the first-boot DLZDATA grower, the report of
# each start and its boot log for DLZDATA (dlzmod-logs/, readable in a card reader), the network log
# of a development card and the drop-in update. The guards go first
# and are flushed before anything else changes
install_sd_system() {
  local s=$TOOLS/sd-system u f sched=yes early=yes nosrc=yes card=$MNT
  # an update checked by an updater that does not know the scheduling drop-ins (v0.2.0 and older) may
  # not place them (its allowlist): left out then, the new updater places them at the next start
  # (read here, before install_update_unit below puts the new copy in); the early-start ones too, and
  # the switch-off of the package sources (the updaters from before v0.11.0)
  [ ! -f "$MNT/usr/local/sbin/dlzmod-update" ] || grep -qF 'glesgui.service.d:dlzmod.conf' "$MNT/usr/local/sbin/dlzmod-update" || sched=no
  [ ! -f "$MNT/usr/local/sbin/dlzmod-update" ] || grep -qF 'dlzmod-update.service.d:dlzmod.conf' "$MNT/usr/local/sbin/dlzmod-update" || early=no
  [ ! -f "$MNT/usr/local/sbin/dlzmod-update" ] || grep -qF 'etc/apt/apt.conf.d) case $b in 99dlzmod-no-sources)' "$MNT/usr/local/sbin/dlzmod-update" || nosrc=no
  # with an updater there this is an update: MNT is that updater's stage, the card itself is /
  [ ! -f "$MNT/usr/local/sbin/dlzmod-update" ] || card=""
  # the FPGA loader's gate first: its drop-in calls it (no FPGA load from a card in another mixer)
  put_file 755 "$s/dlzmod-cardcheck" "$MNT/usr/local/sbin/dlzmod-cardcheck"
  # before the drop-ins that call it
  put_file 755 "$s/dlzmod-restart-pace" "$MNT/usr/local/sbin/dlzmod-restart-pace"
  for u in flash-gd32 flash-fpga upgradedaemon upgraderun dspserver; do
    put_file 644 "$s/$u.service.d/dlzmod.conf" "$MNT/etc/systemd/system/$u.service.d/dlzmod.conf"
  done
  put_file 755 "$s/dlzmod-emmc-ro" "$MNT/usr/local/sbin/dlzmod-emmc-ro"
  put_file 644 "$s/dlzmod-emmc-ro.service" "$MNT/etc/systemd/system/dlzmod-emmc-ro.service"
  put_link /etc/systemd/system/dlzmod-emmc-ro.service "$MNT/etc/systemd/system/sysinit.target.wants/dlzmod-emmc-ro.service"
  # and the eMMC locked whenever it appears, also after that unit ran (sd-system/60-dlzmod-emmc-ro.rules)
  put_file 644 "$s/60-dlzmod-emmc-ro.rules" "$MNT/etc/udev/rules.d/60-dlzmod-emmc-ro.rules"
  sync
  # Mackie's GUI and node processes at normal scheduling instead of real-time (they could starve
  # the rest of the start), and started again when they keep crashing; dspserver stays real-time
  if [ "$sched" = yes ]; then
    for u in glesgui evolve-node evolve-app; do
      put_file 644 "$s/$u.service.d/dlzmod.conf" "$MNT/etc/systemd/system/$u.service.d/dlzmod.conf"
    done
  else
    echo "scheduling drop-ins: this card's updater does not know them yet, its new copy places them at the next start"
  fi
  # the mod's own start steps without waiting for basic.target (the FPGA load), so Mackie's node
  # processes, ordered after them, start when stock starts them
  if [ "$early" = yes ]; then
    for u in dlzmod-update dlzmod-grow-data; do
      put_file 644 "$s/$u.service.d/dlzmod.conf" "$MNT/etc/systemd/system/$u.service.d/dlzmod.conf"
    done
  else
    echo "early-start drop-ins: this card's updater does not know them yet, its new copy places them at the next start"
  fi
  # Weston after the update step, so the screen keeps the update's message; left out, like the
  # drop-ins above, when the card's updater does not allow it yet (the ones from before v0.3.0)
  if [ ! -f "$MNT/usr/local/sbin/dlzmod-update" ] || grep -qF 'weston-mackie.service.d:dlzmod.conf' "$MNT/usr/local/sbin/dlzmod-update"; then
    put_file 644 "$s/weston-mackie.service.d/dlzmod.conf" "$MNT/etc/systemd/system/weston-mackie.service.d/dlzmod.conf"
  else
    echo "Weston drop-in: this card's updater does not allow it yet, it comes with the next update"
  fi
  # faderlink through dlzmod-faderlink (the Bluetooth name); left out, like the drop-ins above,
  # when the card's updater does not allow it yet (the ones from before v0.8.0): the new copy places
  # it at the next start (FADERLINK_CONF). Its scripts come first, so the drop-in never points at a
  # missing one (it starts stock's faderlink then anyway)
  put_file 755 "$s/dlzmod-btname" "$MNT/usr/local/sbin/dlzmod-btname"
  put_file 755 "$s/dlzmod-faderlink" "$MNT/usr/local/sbin/dlzmod-faderlink"
  sync
  if [ ! -f "$MNT/usr/local/sbin/dlzmod-update" ] || grep -qF 'faderlink.service.d:dlzmod.conf' "$MNT/usr/local/sbin/dlzmod-update"; then
    put_file 644 "$s/faderlink.service.d/dlzmod.conf" "$MNT/etc/systemd/system/faderlink.service.d/dlzmod.conf"
  else
    echo "faderlink drop-in (Bluetooth name): this card's updater does not know it yet, its new copy places it at the next start"
  fi
  # dspserver waits for server.js before starting (dlzmod-wait-hub, its drop-in above)
  for f in dlzmod-grow-data dlzmod-bootlog dlzmod-bootreport dlzmod-clock dlzmod-wait-hub dlzmod-netlog dlzmod-glesgui dlzmod-pinlog dlzmod-diagsnap; do
    put_file 755 "$s/$f" "$MNT/usr/local/sbin/$f"
  done
  # dlzmod-pinlog: Diagnostic Logging, idle without its marker as dlzmod-netlog without its file
  for f in dlzmod-grow-data dlzmod-bootreport dlzmod-netlog dlzmod-clock dlzmod-pinlog; do
    put_file 644 "$s/$f.service" "$MNT/etc/systemd/system/$f.service"
    put_link "/etc/systemd/system/$f.service" "$MNT/etc/systemd/system/multi-user.target.wants/$f.service"
  done
  # the boot log is not a step of the start (dlzmod-bootreport starts it at the end): its unit
  # without a multi-user link
  put_file 644 "$s/dlzmod-bootlog.service" "$MNT/etc/systemd/system/dlzmod-bootlog.service"
  rm -f "$MNT/etc/systemd/system/multi-user.target.wants/dlzmod-bootlog.service"
  # the update installs its own new copy itself, last, once everything else passed its checks
  [ "${DLZMOD_SELF_LAST:-}" = 1 ] || install_update_unit
  # USB Wi-Fi sticks the stock driver drives but does not list (sd-system/90-dlzmod-usb-wifi.rules)
  put_file 644 "$s/90-dlzmod-usb-wifi.rules" "$MNT/etc/udev/rules.d/90-dlzmod-usb-wifi.rules"
  # Realtek sticks that start as a driver CD are ejected into Wi-Fi mode (sd-system/70-dlzmod-wifi-zerocd.rules)
  put_file 755 "$s/dlzmod-zerocd-eject" "$MNT/usr/local/sbin/dlzmod-zerocd-eject"
  put_file 644 "$s/70-dlzmod-wifi-zerocd.rules" "$MNT/etc/udev/rules.d/70-dlzmod-wifi-zerocd.rules"
  # SSH makes this card's own host keys when it starts (ssh.service.d/dlzmod.conf)
  put_file 644 "$s/ssh.service.d/dlzmod.conf" "$MNT/etc/systemd/system/ssh.service.d/dlzmod.conf"
  # sshd only via ssh.service, whose drop-in decides when: stock's socket-activated ssh@.service
  # (ssh.socket, not enabled in stock) would skip that check, so it is masked
  put_link /dev/null "$MNT/etc/systemd/system/ssh.socket"
  # Ubuntu's package sources off (99dlzmod-no-sources says why)
  if [ "$nosrc" = yes ]; then
    put_file 644 "$s/99dlzmod-no-sources" "$MNT/etc/apt/apt.conf.d/99dlzmod-no-sources"
  else
    echo "package sources: this card's updater does not know their switch-off yet, its new copy places it at the next start"
  fi
  sync
  # here and not as steps of their own: an older updater on the card only calls the steps it knew
  install_ubuntu_files "$card"
  remove_factory_access
  echo "guards: eMMC read-only unit, GD32 flash and Mackie updater disabled, FPGA load only in this card's mixer; DLZDATA grower, boot log, clock saver, update and dspserver start guard enabled"
}

# The list of Ubuntu's files, which lie next to it: in ubuntu/ here, or in DLZMOD_UBUNTU (build-sd.sh).
# That only without a package.env, as card-core.sh's DLZMOD_DEV_PUB: the installer's environment can come
# from the kernel command line, so a package always uses its own files
ubuntu_list() {
  if [ -n "${DLZMOD_UBUNTU:-}" ] && [ ! -f "$TOOLS/../package.env" ]; then echo "$DLZMOD_UBUNTU/files.txt"; else echo "$TOOLS/ubuntu/files.txt"; fi
}
# Ubuntu's newer files that the mod brings (release/ubuntu-packages.txt: which, and which stay as on the
# card), each over the card's own, with its mode. Only where the card has one as a plain file: an updater
# from before v0.10.0 has none of them in its stage and may not place them, so they are left out there and
# come with the update after. No package's setup script runs, and dpkg's records keep the old versions.
# install_ubuntu_files [<the card's root>]: another folder than MNT in an update; only looked at, to say why
# a file is left out (an updater keeps links, setuid and setgid files out of its stage)
install_ubuntu_files() {
  local list f card=${1-$MNT} placed=0 later=0 missing=""
  list=$(ubuntu_list)
  while IFS= read -r f; do
    if [ -f "$MNT/$f" ] && [ ! -L "$MNT/$f" ]; then
      put_file "$(stat -c %a "$MNT/$f")" "${list%/*}/$f" "$MNT/$f"
      placed=$((placed + 1))
    elif [ -f "$card/$f" ] && [ ! -L "$card/$f" ] && [ ! -u "$card/$f" ] && [ ! -g "$card/$f" ]; then
      later=$((later + 1))
    else
      missing="$missing /$f"
    fi
  done < "$list"
  sync
  echo "Ubuntu's security fixes: $placed files as this version brings them"
  [ "$later" = 0 ] || echo "Ubuntu's security fixes: $later files left out, this card's updater does not place them yet: they come with the next update"
  [ -z "$missing" ] || echo "Ubuntu's security fixes: left out, as this card does not have them as plain files:$missing"
}

# Mackie's factory network access, removed from the card once (a new card, or the first update that
# brings this; the marker keeps keys and settings the owner adds later). The eMMC keeps its own.
# - the saved factory Wi-Fi network (netplan turns it into a NetworkManager connection at each start)
# - Mackie's root login keys: the whole stock file, or on a card where sd.env added a key, the
#   stock lines (kept in authorized_keys.orig by card-core.sh's install_ssh)
# - the SSH host keys every mixer shares (new ones per card when SSH starts, ssh.service.d/dlzmod.conf)
# - SSH itself: off until the owner turns it on with their own password (Settings, Modded)
# A power cut part-way leaves no marker, so the next run does it again (each step can be repeated).
remove_factory_access() {
  local mark=$MNT/var/lib/dlzmod-update/factory-access-removed keys=$MNT/root/.ssh/authorized_keys tmp dev=0
  if [ -e "$mark" ]; then
    echo "factory access: removed before"
    return 0
  fi
  rm -f "$MNT/etc/netplan/wlan0.yaml"
  # a developer card (sd.env added a key, the stock file kept as .orig): its SSH stays on
  [ -f "$keys.orig" ] && dev=1
  if [ -f "$keys" ]; then
    tmp=$keys.dlzmod-new
    if [ -f "$keys.orig" ]; then
      grep -vxF -f "$keys.orig" "$keys" > "$tmp" || true
    else
      : > "$tmp"
    fi
    chmod 600 "$tmp"
    sync "$tmp"
    mv -f "$tmp" "$keys"
    rm -f "$keys.orig"
  fi
  rm -f "$MNT"/etc/ssh/ssh_host_*
  if [ "$dev" = 0 ]; then
    rm -f "$MNT/etc/systemd/system/multi-user.target.wants/ssh.service"
    # an update on the running card: the sshd started at this boot still holds Mackie's keys
    if [ -z "$MNT" ]; then timeout 20 systemctl stop ssh.service || true; fi
  fi
  sync
  tmp=$(mktemp)
  echo "factory Wi-Fi network, Mackie's SSH keys and host keys removed, SSH off" > "$tmp"
  put_file 644 "$tmp" "$mark"
  rm -f "$tmp"
  sync
  echo "factory access: Wi-Fi network, SSH keys and host keys removed, SSH off until turned on"
}

# the drop-in update itself (sd-system/dlzmod-update)
install_update_unit() {
  put_file 755 "$TOOLS/sd-system/dlzmod-update" "$MNT/usr/local/sbin/dlzmod-update"
  put_file 644 "$TOOLS/sd-system/dlzmod-update.service" "$MNT/etc/systemd/system/dlzmod-update.service"
  put_link /etc/systemd/system/dlzmod-update.service "$MNT/etc/systemd/system/multi-user.target.wants/dlzmod-update.service"
  sync
}

# Our UI mods into /srv/app.js, the media/firmware guards into /srv/server.js, the EQ spectrum's
# analyser and the fourth EQ band into the audio graphs: one firmware for both
# models, so both files, and the model's own one runs. patch.py patches from the kept *.orig every
# time, so it can run again; it writes atomically.
apply_patches() {
  python3 "$TOOLS/patch.py" app "$MNT/srv/app.js"
  python3 "$TOOLS/patch.py" server "$MNT/srv/server.js"
  python3 "$TOOLS/patch.py" graph "$MNT/usr/local/share/evolve-a1/mixergraph-dlzlite.js"
  python3 "$TOOLS/patch.py" graph-full "$MNT/usr/local/share/evolve-a1/mixergraph.js"
}

# glesgui's touch after a clock step back (sd-system/dlzmod-glesgui). A new card only: not in the update's
# sandbox (its stage is in RAM, glesgui is 42 MB); an updated card's updater runs the script at a
# start without an update file. Leaves an unknown glesgui alone; a failure costs only the fix.
patch_glesgui() {
  python3 "$TOOLS/sd-system/dlzmod-glesgui" "$MNT" || echo "glesgui: left as it is (touch after a clock step back as stock)"
}

# The mod's settings with their defaults in the hub state from the first boot. Without them the
# hub learns a key only when the UI first sends it, and in the PC sandbox that can be a 0 at startup
# (meter mode "Mackie" instead of the default "Both"). Defaults come from DLZMOD_keys() in
# app-mod/dlzmod.js (one source); only missing keys are added, the rest of the file stays as it is.
set_mod_defaults() {
  local f=$MNT/srv/srv_data.json
  [ -f "$f.orig" ] || put_file "$(stat -c %a "$f")" "$f" "$f.orig"
  python3 - "$f" "$TOOLS/app-mod/dlzmod.js" <<'PY'
import json, os, re, sys
f, js = sys.argv[1:]
m = re.search(r"function DLZMOD_keys\(\) \{\s*return (\{[^}]*\});", open(js, encoding="utf-8").read())
if not m:
    sys.exit("dlzmod.js: DLZMOD_keys() not found")
defaults = json.loads(m.group(1))
text = open(f, encoding="utf-8").read()
data = json.loads(text)
missing = {k: v for k, v in defaults.items() if k not in data}
if missing:
    i = text.index("{") + 1
    sep = "," if data else ""
    new = text[:i] + ",".join(f"\n  {json.dumps(k)}: {json.dumps(v)}" for k, v in missing.items()) + sep + text[i:]
    json.loads(new)   # still valid JSON, or the build stops here
    tmp = f + ".dlzmod-new"   # atomic: a power cut leaves the old state or the new one
    with open(tmp, "w", encoding="utf-8", newline="") as o:
        o.write(new)
        o.flush()
        os.fsync(o.fileno())
    os.chmod(tmp, os.stat(f).st_mode & 0o7777)
    os.replace(tmp, f)
print("srv_data.json: mod defaults " + (", ".join(f"{k}={v}" for k, v in missing.items()) or "already present"))
PY
}

# the mod version this card carries (the drop-in update refuses older packages), and the same with
# the build for people ("v0.1.0 (dev-b2f2852)"; a release or a PC build: the version alone), which
# the server mod compares with what the screen last showed (the update popup)
record_version() {
  local d=$MNT/var/lib/dlzmod-update build="" tmp
  put_file 644 "$TOOLS/../VERSION" "$d/version"
  [ -f "$TOOLS/../package.env" ] && build=$(sed -n 's/^BUILD=//p' "$TOOLS/../package.env")
  tmp=$(mktemp)
  if [ -n "$build" ] && [ "$build" != release ]; then
    printf '%s (%s)\n' "$(cat "$TOOLS/../VERSION")" "$build" > "$tmp"
  else
    cat "$TOOLS/../VERSION" > "$tmp"
  fi
  put_file 644 "$tmp" "$d/installed"
  rm -f "$tmp"
}

# a fresh install: the version it put on the card counts as shown, no "updated" popup at the first start
mark_version_shown() {
  local d=$MNT/var/lib/dlzmod-update
  put_file 644 "$d/installed" "$d/shown"
}

# a fresh install: the screen's welcome is due, for this version only (dlzmod-server-welcome.js). Never called by the
# update: this file is how the mod tells the two apart
mark_fresh_install() {
  local d=$MNT/var/lib/dlzmod-update
  put_file 644 "$d/installed" "$d/welcome"
}
