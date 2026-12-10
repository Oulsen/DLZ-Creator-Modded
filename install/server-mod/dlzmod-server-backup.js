// The installer's backup of the internal memory on the card: its state, Delete Backup.

// DLZDATA/dlzmod-backup holds the image, its README and, during or after a cut install, the image's
// .part (notes/installer.md, "eMMC backup"). These exact names are all that is ever looked at or
// removed: no name comes from a client, nothing outside that one folder, nothing recursive.
const DLZMOD_BACKUP_DIR = "dlzmod-backup";
const DLZMOD_BACKUP_IMAGE = "emmc-user.img.zst";
const DLZMOD_BACKUP_FILES = [DLZMOD_BACKUP_IMAGE, DLZMOD_BACKUP_IMAGE + ".part", "README.txt"];
// a Delete Backup under way: one at a time
var DLZMOD_backupDeleteState = { running: false };

// what the Mod page shows: {card, busy, present, size, partial, local}. card: DLZDATA is seen; busy: the
// mixer records, so the card is left alone; present/size: the finished image (a stat, the file is
// never read); partial: size of a leftover .part, 0 when none. Links and folders under these names
// do not count as the backup
async function DLZMOD_backupState(root, local) {
  const fsp = require("fs").promises;
  const s = { card: false, busy: false, present: false, size: 0, partial: 0, local: !!local };
  const r = root();
  if (!r || r === "-") return s;
  s.card = true;
  if (DLZMOD_recNoRead()) {
    s.busy = true;
    return s;
  }
  const stat = async (name) => {
    try {
      const st = await fsp.lstat(r + "/" + DLZMOD_BACKUP_DIR + "/" + name);
      return st.isFile() ? st.size : -1;
    } catch (e) {
      return -1;
    }
  };
  const img = await stat(DLZMOD_BACKUP_IMAGE);
  const part = await stat(DLZMOD_BACKUP_IMAGE + ".part");
  s.present = img >= 0;
  s.size = img >= 0 ? img : 0;
  s.partial = part > 0 ? part : 0;
  return s;
}

// the Mod page asks (DLZMOD_BACKUP): the state, to anyone who asks; the answer goes to the sender only
async function DLZMOD_backup(args, send, root) {
  try {
    const local = !!(send && send.dlzmodLocal === true);
    send({ cmd: "DLZMOD_BACKUP_STATE", id: 0, data: await DLZMOD_backupState(root, local) });
  } catch (e) {
    console.error("dlzmod: backup state:", e.message);
  }
}

// Delete Backup (DLZMOD_BACKUP_DELETE, also in DLZMOD_SCREEN_ONLY): from the mixer's own screen only,
// not while it records or an update is sent. DLZDATA is read-only: written through the queue of
// remounts like the boot log copy, read-only again afterwards (DLZMOD_roLater)
async function DLZMOD_backupDelete(args, send, root, mounts = "/proc/mounts") {
  const reply = (cmd, data) => {
    try {
      send({ cmd: cmd, id: 0, data: data });
    } catch (e) {
      // best effort: the sender's connection may be gone, and there is no one else to tell
    }
  };
  const result = (ok, text) => reply("DLZMOD_BACKUP_RESULT", { ok: ok, text: text });
  const local = !!(send && send.dlzmodLocal === true);
  if (!local) return result(false, "The backup can only be deleted\non the mixer's own screen.");
  const s = DLZMOD_backupDeleteState;
  if (s.running) return result(false, "The backup is being deleted.\nTry again in a moment.");
  if (DLZMOD_updateWrite.running) {
    return result(false, "An update is being sent to the mixer.\nTry again when it has finished.");
  }
  if (DLZMOD_recNoRead()) return result(false, "The mixer is busy with a recording.\nDelete the backup when it has finished.");
  const r = root();
  if (!r || r === "-") return result(false, "The mixer does not see the DLZDATA\npartition of its SD card.");
  s.running = true;
  try {
    const was = await DLZMOD_backupState(root, true);
    if (!was.present && !was.partial) {
      result(false, "There is no backup on the card.");
    } else {
      const n = await DLZMOD_backupRemove(r, mounts);
      console.log("dlzmod: backup deleted on the screen (" + n + " files)");
      result(true, "The backup is deleted.\nInstalling the mod again makes a new one.");
    }
  } catch (e) {
    console.error("dlzmod: backup delete:", e.message);
    result(false, e.refused || "The backup could not be deleted.\nTry again.");
  } finally {
    s.running = false;
    DLZMOD_roLater();
  }
  await DLZMOD_backup(args, send, root);
}

// the remount and the removing in one turn of the queue (no read-only remount in between). Each of
// the three names, inside <root>/dlzmod-backup only and only when it is a plain file; then the
// folder, only if nothing else is in it (rmdir refuses otherwise), so something the owner put there
// stays. Returns how many files went
async function DLZMOD_backupRemove(root, mounts) {
  const fsp = require("fs").promises;
  const dir = root + "/" + DLZMOD_BACKUP_DIR;
  let n = 0;
  await DLZMOD_rw(async () => {
    const x = await DLZMOD_run("/usr/bin/mount", ["-o", "remount,rw", root]);
    if (!x.ok) throw new Error("remount: " + x.err.trim());
    if (!DLZMOD_uploadMounted(await fsp.readFile(mounts, "utf8"), root)) {
      throw new Error(root + " is not a writable FAT medium");
    }
    // a recording that started while the remount waited its turn
    if (DLZMOD_recNoRead()) {
      throw Object.assign(new Error("recording"), { refused: "The mixer is busy with a recording.\nDelete the backup when it has finished." });
    }
    if (!(await DLZMOD_recReal(dir))) throw new Error(dir + " is not a folder");
    for (const name of DLZMOD_BACKUP_FILES) {
      const f = dir + "/" + name;
      let st;
      try {
        st = await fsp.lstat(f);
      } catch (e) {
        if (e.code === "ENOENT") continue;
        throw e;
      }
      if (!st.isFile()) continue;
      await fsp.unlink(f);
      n++;
    }
    await fsp.rmdir(dir).catch(() => {});
    DLZMOD_syncDir(root);
  });
  return n;
}

