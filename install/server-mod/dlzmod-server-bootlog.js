// The last starts' boot log copied to the SD card.

// the copy's look every few seconds (timer, tick), whether one runs, the file last seen (its mtime)
// and how often it was tried
var DLZMOD_bootlogState = { timer: null, tick: null, running: false, file: undefined, tries: 0 };

// The last starts' syslog (dlzmod-bootlog puts it in /run ~2.5 min after power-on) copied to the SD
// card's dlzmod-logs/ through the queue of remounts: a second mount of DLZDATA early in a start, where
// starts can hang, left a broken FAT chain. Not while the mixer records or an upload runs.
// Each new file once, at most 3 tries (a card the kernel set read-only for its errors refuses every
// one). Never in the first 90 s after power-on: the start that installs this as an update still runs
// the old early dlzmod-bootlog job (the updater does not reload systemd). root: () => the SD card's
// mount point ("-" when empty)
function DLZMOD_bootlogCopy(root, src = "/run/dlzmod-bootlog/syslog-last-boots.txt", mounts = "/proc/mounts", every = 15000,
  uptime = "/proc/uptime") {
  const fs = require("fs");
  const s = DLZMOD_bootlogState;
  // Diagnostic Logging's 7-day limit starts with the server too and has no hook of its own
  if (src === "/run/dlzmod-bootlog/syslog-last-boots.txt") DLZMOD_diagWatch();
  clearInterval(s.timer);
  s.timer = setInterval(() => s.tick(), every);
  s.tick = async () => {
    if (s.running) return;
    s.running = true;
    try {
      let mtime;
      try {
        if (!(parseFloat(fs.readFileSync(uptime, "utf8")) >= 90)) return;
        mtime = fs.statSync(src).mtimeMs;
      } catch (e) {
        return;   // not there yet
      }
      if (mtime !== s.file) {
        s.file = mtime;
        s.tries = 0;
      }
      if (s.tries >= 3) return;
      const r = root();
      if (!r || r === "-" || DLZMOD_recNoRead() || DLZMOD_updateWrite.running) return;
      s.tries++;
      try {
        await DLZMOD_bootlogWrite(src, r + "/dlzmod-logs", r, mounts);
        s.tries = 3;
        console.log("dlzmod: boot log copied to " + r + "/dlzmod-logs");
      } catch (e) {
        console.error("dlzmod: boot log copy:", e.message);
      } finally {
        DLZMOD_roLater();
      }
    } catch (e) {
      // node 18 ends the whole server on an unhandled rejection
      console.error("dlzmod: boot log copy:", e.message);
    } finally {
      s.running = false;
    }
  };
}

// the remount and the writing in one turn of the queue, so no read-only remount comes in between (a
// recording that starts meanwhile gets its read-write remount after it: ~1 s). A power cut leaves the
// old pair, or the .prev with the temp file next to it (removed by the next copy)
async function DLZMOD_bootlogWrite(src, dir, root, mounts) {
  const fsp = require("fs").promises;
  const name = dir + "/syslog-last-boots";
  const part = dir + "/.syslog-last-boots.txt.part";
  const data = await fsp.readFile(src);
  await DLZMOD_rw(async () => {
    const x = await DLZMOD_run("/usr/bin/mount", ["-o", "remount,rw", root]);
    if (!x.ok) throw new Error("remount: " + x.err.trim());
    if (!DLZMOD_uploadMounted(await fsp.readFile(mounts, "utf8"), root)) {
      throw new Error(root + " is not a writable FAT medium");
    }
    await fsp.mkdir(dir, { recursive: true });
    if (!(await DLZMOD_recReal(dir))) throw new Error(dir + " is not a folder");
    await fsp.rm(part, { force: true });
    const fh = await fsp.open(part, "w");
    try {
      await DLZMOD_writeAll(fh, data);
      await fh.sync();
    } catch (e) {
      // a full card: no orphan of the log's size left behind
      await fh.close().catch(() => {});
      await fsp.rm(part, { force: true }).catch(() => {});
      throw e;
    } finally {
      await fh.close().catch(() => {});
    }
    // each file synced under its new name: over an existing .prev, FAT's rename frees the old file's
    // clusters but writes the reused folder entry only with the renamed file's own inode, which a
    // sync of the folder does not write; a power cut before that left .prev pointing at free
    // clusters [PC test: tests/bootlog-copy.sh]
    const prev = await fsp.rename(name + ".txt", name + ".prev.txt").then(() => true, (e) => {
      if (e.code !== "ENOENT") throw e;
      return false;
    });
    if (prev) await DLZMOD_syncFile(name + ".prev.txt");
    await fsp.rename(part, name + ".txt");
    await DLZMOD_syncFile(name + ".txt");
    DLZMOD_syncDir(dir);
  });
}

