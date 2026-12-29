// Save Settings, Load Settings and Save Logs on the mixer's own screen: files on the SD card
// (DLZDATA) or a USB stick. Save writes the tar GET /dlzmod-settings.tar sends; Load copies the picked
// file to where Load Settings in a browser puts an upload, through the same checks and question
// (dlzmod-server-settingsfile.js), so the owner's own file is only ever read. The logs' text is
// dlzmod-server-savelogs.js. Notes: notes/mod.md, "Settings and logs on the mixer itself".

const DLZMOD_FILES_DIR = "dlzmod-settings";
// Load's list shows this many files at most, the newest
const DLZMOD_FILES_SHOWN = 60;
const DLZMOD_FILES_TITLES = { save: "Save Settings", logs: "Save Logs" };

// DLZMOD_FILES {op: "list" | "save" | "pick" | "logs"}, from the mixer's own screen only (also in
// DLZMOD_SCREEN_ONLY). list answers DLZMOD_FILES_LIST; the others DLZMOD_FILES_RESULT, but a picked
// file that is good is asked about instead (DLZMOD_SETTINGS_ASK). roots: () => [SD card, USB stick]
// mount points, "-" when empty. Never rejects. o: tests
async function DLZMOD_files(args, send, roots, o = {}) {
  const reply = DLZMOD_updateReply(send);
  const a = args && typeof args === "object" ? args : {};
  const title = DLZMOD_FILES_TITLES[a.op] || "Load Settings";
  const result = (r) => reply("DLZMOD_FILES_RESULT", Object.assign({ title: title }, r));
  try {
    if (!(send && send.dlzmodLocal === true)) return result({ ok: false, text: "Only on the mixer's own screen." });
    const busy = DLZMOD_filesBusy();
    if (busy) return result({ ok: false, text: busy });
    if (a.op === "list") return reply("DLZMOD_FILES_LIST", await DLZMOD_filesList(roots(), o));
    const r = await DLZMOD_filesGuard((job) => DLZMOD_filesWork(a, job, roots(), send, o), o);
    if (r) result(r);
  } catch (e) {
    console.error("dlzmod: " + title + ":", e.message);
    result({ ok: false, text: e.refuse ? e.message : "That did not work. Try again." });
  }
}

// the job of an op: its result for DLZMOD_FILES_RESULT, or null when the screen is asked instead
async function DLZMOD_filesWork(a, job, roots, send, o) {
  if (a.op === "save") return DLZMOD_settingsSave(a.to, job, roots, o);
  if (a.op === "pick") return DLZMOD_settingsPicked(a, job, roots, send, o);
  if (a.op === "logs") return DLZMOD_logsSave(job, roots, o);
  return { ok: false, text: "That did not work." };
}

// why nothing may be read from or written to the media now, or ""
function DLZMOD_filesBusy() {
  if (DLZMOD_updateWrite.running || DLZMOD_settingsState.loading) {
    return "The mixer is busy with another file.\nTry again when it has finished.";
  }
  return DLZMOD_recNoRead() ? "The mixer is busy with a recording.\nTry again when it has finished." : "";
}

// a medium's look for settings files that has not answered yet, by medium (DLZMOD_filesLook)
var DLZMOD_filesState = { looks: {} };

// ---- one job at a time, with an end

// work(job) with the one write to the media held (DLZMOD_updateWrite). Its result; or a refusal when
// nothing has moved for `limit` ms: a stick that hangs in the kernel never answers, and the screen must.
// The write stays held until the work has really ended, so no second writer comes next to a stuck one.
// job: beat, the last sign of life; limit; stop, why the work must end (DLZMOD_filesStop); end, what
// that ends at once; mark and shared, see DLZMOD_filesTick. o.limit, o.every: tests
async function DLZMOD_filesGuard(work, o = {}) {
  const job = { beat: DLZMOD_monoNow(), limit: o.limit || 60000, stop: "", end: null, mark: 0, shared: false };
  let timer;
  const stuck = new Promise((resolve, reject) => {
    timer = setInterval(() => {
      DLZMOD_filesTick(job);
      if (DLZMOD_monoNow() - job.beat < job.limit) return;
      DLZMOD_filesStop(job, "The SD card or USB drive does not answer.\nTake the USB drive out and try again.");
      reject(DLZMOD_settingsRefuse(job.stop));
      // the work may never end: the media that do answer still go read-only
      DLZMOD_roLater();
    }, o.every || 1000);
  });
  DLZMOD_updateWrite.running = true;
  const run = (async () => work(job))().finally(() => {
    DLZMOD_updateWrite.running = false;
    DLZMOD_roLater();
  });
  try {
    return await Promise.race([run, stuck]);
  } finally {
    clearInterval(timer);
  }
}

// the reason a job ends early, and what it still waits for ended with it
function DLZMOD_filesStop(job, text) {
  job.stop = text;
  if (job.end) job.end();
}

// each second: a recording that started ends the job, and while it writes (mark: its own last
// read-write use) the read-only remount waits. shared: something else made a medium writable since
function DLZMOD_filesTick(job) {
  const m = DLZMOD_media();
  if (job.mark && m.lastRw !== job.mark) job.shared = true;
  if (job.mark) m.lastRw = job.mark = DLZMOD_monoNow();
  if (job.stop || !DLZMOD_recNoRead()) return;
  DLZMOD_filesStop(job, "The mixer started a recording, so this stopped.\nTry again when it has finished.");
}

// between two steps of a job: it is alive, and goes on only when nothing ended it
function DLZMOD_filesAlive(job) {
  job.beat = DLZMOD_monoNow();
  if (job.stop) throw DLZMOD_settingsRefuse(job.stop);
}

// p's result, or `late` after ms
async function DLZMOD_filesWithin(p, ms, late) {
  let timer;
  try {
    return await Promise.race([p, new Promise((resolve) => (timer = setTimeout(() => resolve(late), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

// ---- writing a file to a medium

// "sd" or "usb" to {root, usb, name}, null when it is not in the mixer, or not one the screen offers:
// stock mounts a stick in a format it does not support too (ext4), and that one must stay as it is
function DLZMOD_filesMedium(to, roots) {
  const usb = to === "usb";
  const root = usb ? roots[1] : to === "sd" ? roots[0] : "";
  return root && root !== "-" && !DLZMOD_recMedium(to, globalThis.getDataKey) ? { root: root, usb: usb, name: usb ? "USB drive" : "SD card" } : null;
}

// what the tar writers (DLZMOD_logsWrite) see as the connection: each piece to the end of the open
// file fh. error: why it closed
function DLZMOD_filesSink(fh, job) {
  const out = new (require("events").EventEmitter)();
  const write = DLZMOD_syncedWriter(fh);
  const put = async (buf) => {
    DLZMOD_filesAlive(job);
    await write(buf);
  };
  return Object.assign(out, {
    destroyed: false, error: null,
    destroy() {
      if (out.destroyed) return;
      out.destroyed = true;
      out.emit("close");
    },
    write(buf) {
      put(buf).then(() => out.emit("drain"), (e) => {
        out.error = e;
        out.destroy();
      });
      return false;
    },
  });
}

// the sink's own error, a recording, or a file that could not be read: why a write ended early
function DLZMOD_filesCut(out, job) {
  if (out.error) return out.error;
  DLZMOD_filesTick(job);
  return job.stop ? DLZMOD_settingsRefuse(job.stop) : new Error("a file could not be read to its end");
}

// a folder's entries to the medium, not blocking the server as DLZMOD_syncDir does: a slow or pulled
// stick answers when it likes. A PC with Windows cannot open a folder (the unit tests)
async function DLZMOD_filesSyncDir(dir) {
  let d = null;
  try {
    d = await require("fs").promises.open(dir, "r");
    await d.sync();
  } catch (e) {
    if (process.platform !== "win32") throw e;
  } finally {
    if (d) await d.close();
  }
}

// stem + ext, or with a number behind the stem when the folder has that name already
async function DLZMOD_filesFreeName(dir, stem, ext) {
  for (let n = 1; n < 1000; n++) {
    const name = stem + (n === 1 ? "" : "-" + n) + ext;
    try {
      await require("fs").promises.lstat(dir + "/" + name);
    } catch (e) {
      if (e.code === "ENOENT") return name;
      throw e;
    }
  }
  throw new Error("no free name for " + stem + ext);
}

// too little free space by df: the same error as a write that finds the medium full
function DLZMOD_filesNoRoom() {
  return Object.assign(new Error("not enough room"), { code: "ENOSPC" });
}

// a new file in a folder of the medium (to): f = {dir, stem, ext, size: bytes it needs, fill(out): writes
// it, check(path): throws when it is not good}. Temp file, sync, check, rename, sync again under its new name
// (FAT, DLZMOD_uploadPlace). On a failure nothing of it stays; a power cut or a pulled stick leaves the
// hidden temp file, which the next save removes, or just after the rename a file that may be short, which
// Load refuses. Returns its name
async function DLZMOD_filesWrite(job, to, f, mounts = "/proc/mounts") {
  const fsp = require("fs").promises;
  const dir = to.root + "/" + f.dir;
  const part = dir + "/.dlzmod-save.part";
  const free = await DLZMOD_mediaFree(to.root);
  if (free !== null && free * 1024 < f.size + 1024 * 1024) throw DLZMOD_filesNoRoom();
  DLZMOD_filesAlive(job);
  job.mark = await DLZMOD_uploadPrepare(to.root, dir, mounts, [part]);
  let fh = null;
  let made = part;
  try {
    DLZMOD_filesAlive(job);
    fh = await fsp.open(part, "w");
    // a stick pulled just before the open: its mount point is a plain folder in RAM then
    if (!DLZMOD_uploadMounted(await fsp.readFile(mounts, "utf8"), to.root)) throw new Error("it is not mounted any more");
    const out = DLZMOD_filesSink(fh, job);
    if ((await f.fill(out)) === false) throw DLZMOD_filesCut(out, job);
    await fh.sync();
    await fh.close();
    fh = null;
    if (f.check) await f.check(part);
    DLZMOD_filesAlive(job);
    const name = await DLZMOD_filesFreeName(dir, f.stem, f.ext);
    await fsp.rename(part, dir + "/" + name);
    made = dir + "/" + name;
    await DLZMOD_syncFile(made);
    await DLZMOD_filesSyncDir(dir);
    return name;
  } catch (e) {
    // best effort, both: a stick that is gone has nothing left to close or remove
    if (fh) await fh.close().catch(() => {});
    await fsp.rm(made, { force: true }).catch(() => {});
    throw e;
  }
}

// the stick read-only again at once, so the owner can take it out: true when it is. Not when anything
// else made a medium writable meanwhile (a recording that starts has only its remount to show for
// it): then, and after a refusal, DLZMOD_roLater does it later
async function DLZMOD_filesReadOnly(job, root) {
  job.beat = DLZMOD_monoNow();
  const done = DLZMOD_mountQueue(async () => {
    if (job.shared || DLZMOD_media().lastRw !== job.mark || DLZMOD_recNoRead()) return false;
    return (await DLZMOD_run("/usr/bin/mount", ["-o", "remount,ro", root])).ok;
  }).catch(() => false);
  return DLZMOD_filesWithin(done, 10000, false);
}

// the answer after a save: where the file is, and what to know about that place
async function DLZMOD_filesSaved(job, to, what, dir, name, card) {
  console.log("dlzmod: " + what + " saved on the " + to.name);
  const last = !to.usb ? card : (await DLZMOD_filesReadOnly(job, to.root)) ? "You can take the USB drive out now."
    : "Leave the USB drive in for now:\nthe mixer still uses it.";
  return "The " + what + " are saved on the " + to.name + ",\nin the folder " + dir + ":\n" + name + "\n" + last;
}

// a failed save in words
function DLZMOD_filesError(e, what, to) {
  if (e.refuse) return e.message;
  if (e.code === "ENOSPC") return "There is not enough room on the " + to.name + ".\nThe " + what + " are not saved.";
  return "The " + what + " could not be saved on the " + to.name + "." +
    (to.usb ? "\nIs it still in, and not write-protected?" : "\nTry again.");
}

// ---- Save Settings

// the size of the tar DLZMOD_settingsSend makes of parts
async function DLZMOD_settingsTarSize(parts) {
  const room = (n) => 512 + Math.ceil(n / 512) * 512;
  let sum = 1024;
  for (const m of parts.head) sum += room(m.buf.length);
  for (const f of parts.files) {
    // one that is gone now is left out by the send too
    const st = await require("fs").promises.stat(f.path).catch(() => null);
    if (st) sum += room(st.size);
  }
  return sum;
}

// Save Settings: the tar of Download Settings to the medium the owner picked, read back once before it
// gets its name. left: what is not in it, for the screen (as X-DLZMod-Left-Out)
async function DLZMOD_settingsSave(medium, job, roots, o = {}) {
  const to = DLZMOD_filesMedium(medium, roots);
  if (!to) throw DLZMOD_settingsRefuse("The mixer does not see " + (medium === "usb" ? "a USB drive." : "its SD card."));
  try {
    const parts = await DLZMOD_settingsParts(o.paths || DLZMOD_settingsPaths(), roots);
    const model = DLZMOD_settingsModel();
    const name = await DLZMOD_filesWrite(job, to, { dir: DLZMOD_FILES_DIR,
      stem: "dlzmod-settings-" + model + "-" + DLZMOD_logsStamp(new Date()), ext: ".tar",
      size: await DLZMOD_settingsTarSize(parts),
      fill: async (out) => (await DLZMOD_settingsSend(out, parts)) && DLZMOD_logsWrite(out, Buffer.alloc(1024)),
      check: (file) => DLZMOD_settingsScan(file, model).catch((e) => {
        throw new Error("the saved file is not good: " + e.message);   // a plain error: not the owner's file's fault
      }),
    }, o.mounts);
    const text = await DLZMOD_filesSaved(job, to, "settings", DLZMOD_FILES_DIR, name,
      "It is lost when the card is written again:\na file on a USB drive stays.");
    return { ok: true, text: text, left: DLZMOD_settingsLeft(parts.left) };
  } catch (e) {
    console.error("dlzmod: settings not saved on the " + to.name + ":", e.message);
    return { ok: false, text: DLZMOD_filesError(e, "settings", to) };
  }
}

// ---- Load Settings: the list, and the picked file

// a settings file's name, as the web page takes it too
function DLZMOD_filesName(name) {
  return DLZMOD_plainName(name) && /^dlzmod-settings-.{1,80}\.tar$/.test(name);
}

// when a file was made, "2026-12-29 10:30": the time in its name (a copy keeps that), else the file's own
function DLZMOD_filesTime(name, mtime) {
  const stamp = /(\d{4}-\d\d-\d\d)-(\d\d)(\d\d)/;
  const m = stamp.exec(name) || stamp.exec(DLZMOD_logsStamp(mtime));
  return m[1] + " " + m[2] + ":" + m[3];
}

// one medium's settings files, from its dlzmod-settings folder and its top folder: [{medium, dir, name,
// size, time}]. Of a folder with very many only the last names are looked at
async function DLZMOD_filesFind(medium, root) {
  const fsp = require("fs").promises;
  const found = [];
  for (const dir of [DLZMOD_FILES_DIR, ""]) {
    const path = dir ? root + "/" + dir : root;
    if (!(await DLZMOD_recReal(path))) continue;
    const names = (await fsp.readdir(path)).filter(DLZMOD_filesName).sort().slice(-4 * DLZMOD_FILES_SHOWN);
    for (const name of names) {
      const st = await fsp.lstat(path + "/" + name).catch(() => null);
      if (!st || !st.isFile()) continue;
      found.push({ medium: medium, dir: dir, name: name, size: st.size, time: DLZMOD_filesTime(name, st.mtime) });
    }
  }
  return found;
}

// DLZMOD_filesFind once per medium: a stick that hangs holds one of node's four file threads per look, and
// four of them would stop every file the server reads or writes. null: it cannot be read
function DLZMOD_filesLook(medium, at) {
  const looks = DLZMOD_filesState.looks;
  if (!looks[medium]) {
    looks[medium] = DLZMOD_filesFind(medium, at.root).catch((e) => {
      console.error("dlzmod: settings files on the " + at.name + ":", e.message);
      return null;
    }).finally(() => delete looks[medium]);
  }
  return looks[medium];
}

// the settings files on the card and the stick, newest first: {files, error}. A medium that cannot be
// read, or does not answer in 10 s, is named in error
async function DLZMOD_filesList(roots, o = {}) {
  const files = [];
  const bad = [];
  for (const medium of ["usb", "sd"]) {
    const at = DLZMOD_filesMedium(medium, roots);
    if (!at) continue;
    const found = await DLZMOD_filesWithin(DLZMOD_filesLook(medium, at), o.wait || 10000, null);
    if (found) files.push(...found);
    else bad.push("The " + at.name + " cannot be read.");
  }
  files.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
  return { files: files.slice(0, DLZMOD_FILES_SHOWN), error: bad.join("\n") };
}

// the file's bytes as a stream like an upload's (body). body ends with the job, also when the medium
// hangs in a read: the copy on the card is then closed and removed, and the card can go read-only.
// close(): resolves when the file itself is closed, which a read that hangs holds up. A link is not followed
function DLZMOD_filesSource(path, job) {
  const fs = require("fs");
  const src = fs.createReadStream(path, { flags: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW });
  const body = new (require("stream").PassThrough)();
  const closed = new Promise((resolve) => src.once("close", resolve));
  // the store stops reading early at a recording, and an error with no one listening ends the server
  body.on("error", () => {});
  src.on("error", (e) => body.destroy(e));
  src.on("data", () => (job.beat = DLZMOD_monoNow()));
  src.pipe(body);
  job.end = () => body.destroy();
  return { body: body, close: () => {
    body.destroy();
    src.destroy();
    return closed;
  } };
}

// what the picked file (a: {medium, dir, name}) is: {path, size, medium}, or a refusal
async function DLZMOD_filesPicked(a, roots) {
  const at = DLZMOD_filesMedium(a.medium, roots);
  const ok = at && DLZMOD_filesName(a.name) && (a.dir === "" || a.dir === DLZMOD_FILES_DIR);
  const dir = ok && (a.dir ? at.root + "/" + a.dir : at.root);
  if (!ok || !(await DLZMOD_recReal(dir, dir + "/" + a.name))) {
    throw DLZMOD_settingsRefuse("This file is not there any more.\nIs the USB drive still in?");
  }
  const size = (await require("fs").promises.lstat(dir + "/" + a.name)).size;
  if (size < 1024 || size > DLZMOD_settingsLimits().upload) throw DLZMOD_settingsRefuse("This is not a settings file (wrong size).");
  return { path: dir + "/" + a.name, size: size, medium: at };
}

// a file from the list: copied to the card and checked there exactly as an upload (DLZMOD_settingsStore),
// then the same question on the screen. All that is removed or replaced later is that copy, and a stick
// pulled after this does not matter. Returns nothing once the screen is asked
async function DLZMOD_settingsPicked(a, job, roots, send, o = {}) {
  const sd = DLZMOD_filesMedium("sd", roots);
  if (!sd) throw DLZMOD_settingsRefuse("The mixer cannot find DLZDATA on its SD card.");
  const f = await DLZMOD_filesPicked(a, roots);
  const src = DLZMOD_filesSource(f.path, job);
  try {
    const free = await DLZMOD_mediaFree(sd.root);
    if (free !== null && free * 1024 < f.size + 1024 * 1024) throw DLZMOD_filesNoRoom();
    const summary = await DLZMOD_settingsStore(src.body, sd.root, f.size, o.mounts || "/proc/mounts",
      o.model || DLZMOD_settingsModel());
    // given up on meanwhile, or a recording: the copy stays until the next file replaces it
    DLZMOD_filesAlive(job);
    const id = require("crypto").randomBytes(8).toString("hex");
    DLZMOD_settingsState.pending = { id: id };
    if (DLZMOD_settingsAsk(summary, id, send) === "asked") return null;
    DLZMOD_settingsState.pending = null;
    await DLZMOD_settingsRemove(sd.root, o.mounts);
    return null;
  } catch (e) {
    console.error("dlzmod: settings file from the " + f.medium.name + ":", e.message);
    // the job's own reason first: what it ends looks like a file that was cut off
    return { ok: false, text: job.stop || DLZMOD_filesPickError(e, f.medium) };
  } finally {
    // waited for: until a hanging read ends the write stays held, so no next one can hang beside it
    await src.close();
  }
}

// a picked file that did not come in, in words
function DLZMOD_filesPickError(e, medium) {
  if (e.refuse) return e.message;
  if (e.code === "ENOSPC") return "The SD card is full: the mixer needs room\nthere to load the settings.";
  if (e.cut && /recording/.test(e.message)) {
    return "The mixer started a recording, so this stopped.\nTry again when it has finished.";
  }
  if (e.cut) return "The file could not be read to its end." + (medium.usb ? "\nIs the USB drive still in?" : "");
  return "The mixer could not load this file. Try again.";
}
