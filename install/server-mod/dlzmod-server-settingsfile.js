// Download Settings and Load Settings: the mixer's settings as one tar, and back. Reading one is
// dlzmod-server-settingstar.js. The path of a load:
//   1. Load Settings in a browser: POST /dlzmod-settings-upload puts the file on the SD card
//      (DLZDATA/dlzmod-settings/), checks it and asks on the mixer's own screen (DLZMOD_SETTINGS_ASK).
//      Load Settings on that screen does the same with a file from the card or a USB stick
//      (dlzmod-server-mediafiles.js)
//   2. Load on the screen (DLZMOD_SETTINGS_LOAD): the pad sounds go to the SD card, the presets to /srv,
//      and the values that differ are set live, one by one, the way stock loads a snapshot
//   3. the state from before is kept until the screen has loaded at a later start; when it does not,
//      DLZMOD_settingsStart (patch.py, first thing in stock's start) puts it back
// Notes: notes/mod.md, "Settings download and load".

// the upload waiting for the screen's answer ({id, file}), a load under way, and its values being set
// (no state save meanwhile, DLZMOD_save: a power cut must not find half of them on the card)
var DLZMOD_settingsState = { pending: null, loading: false, setting: false };

// the files this feature reads and writes. A function, not constants: DLZMOD_settingsStart runs
// before the constants of this script are set. boot: the kernel's id of this boot
function DLZMOD_settingsPaths(o = {}) {
  return { state: o.state || "/srv/srv_data.json", presets: o.presets || "/srv/presets",
    stage: o.stage || "/var/lib/dlzmod-settings", update: o.update || "/var/lib/dlzmod-update",
    boot: o.boot || "/proc/sys/kernel/random/boot_id" };
}

// state keys a load never takes from the file, whatever it holds: the System Lock PIN and the version
// are this mixer's own (a file must not unlock or relock it), and sleep (the server's own switch),
// the EQ page's measured channel and the last version the update dot was cleared for describe the
// session, not the setup
function DLZMOD_settingsExcluded() {
  return ["lock", "version", "dlzmod.sleep", "dlzmod.rta", "dlzmod.updateSeen"];
}

// keys that say what is going on now (cards, recording, playing, a held button), or follow from another
// key: set live they would be wrong. The channel faders too, as in stock's snapshots: the level is where
// the fader stands. A pad's length and title come back from dspserver when it loads the sound
function DLZMOD_settingsMomentary(k) {
  return /^(hw_|usb|sd|bt|rec[A-Z]|timer|player\.|pad\.|sample\.|Bleep\.|K\.|ez\.|B\.temp\.|ctrl\.intercom\.|settings\.ndi\.(source|scan|netdevices|ip)$)/.test(k) ||
    /^(ip|streaming|eqBand|autoDucking|censorBleep|bank\.temp|ctrl\.fade\.enable|fx\.mode|fx\.ch|fx\.voice\.mode|settings\.demo)$/.test(k) ||
    /^([ip]\.\d+|[sm])\.mix$|^[a-z](\.\d+)?\.lock$|^B\.\d+\.\d+\.(curtime|active|title|length)$/.test(k);
}

// "null", "array" or typeof: what the JSON type of a value is
function DLZMOD_settingsType(v) {
  return v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
}

// never null, a number or text out of any setting's reach (1e999 reads as Infinity, saved as null):
// stock's start throws on a null file name, and then saves factory settings without the lock. A
// channel's name is part of its recording's file name, so no way out of the folder in it
function DLZMOD_settingsSane(key, value) {
  if (value === null) return false;
  if (typeof value === "number") return Math.abs(value) <= 1e9;
  if (typeof value !== "string") return true;
  if (value.length > 1024 || value.includes("\0")) return false;
  return !(DLZMOD_isTrackName(key) && value.split(/[\\/]/).includes(".."));
}

// whether a value from the file may take the place of this mixer's: the same JSON type, or two that
// stock itself mixes under one key: a switch as true/false or 1/0, a value this mixer has not set yet
// (null), and a channel's icon ("" and 0 are both the default one, else the glyph)
function DLZMOD_settingsFits(key, have, value) {
  if (!DLZMOD_settingsSane(key, value)) return false;
  const a = DLZMOD_settingsType(have), b = DLZMOD_settingsType(value);
  if (a === b) return true;
  const loose = ["null", "boolean", "number"];
  if (loose.includes(a) && loose.includes(b)) return true;
  if (a === "null") return b !== "object" && b !== "array";
  return /(^|\.)icon$/.test(key) && (a === "string" ? value === 0 : have === 0 && b === "string");
}

// the mixer's state with the file's values on top: a key is taken only when this mixer has it, the
// value fits (DLZMOD_settingsFits) and it is not excluded. So a key of the other model or another
// version never comes in, and the lock stays. Returns {state, taken, left: the keys not taken}
function DLZMOD_settingsMerge(base, file) {
  const out = Object.assign({}, base);
  const skip = DLZMOD_settingsExcluded();
  const left = [];
  let taken = 0;
  for (const k of Object.keys(file)) {
    if (DLZMOD_settingsMomentary(k)) continue;
    const ok = k !== "__proto__" && !skip.includes(k) && Object.prototype.hasOwnProperty.call(base, k) &&
      DLZMOD_settingsFits(k, base[k], file[k]);
    if (ok) {
      out[k] = file[k];
      taken++;
    } else left.push(k);
  }
  return { state: out, taken: taken, left: left };
}

// ---- the pads' sounds: Mackie's own six are in /srv on every card, the owner's are files on the SD
// card or a USB stick, which a pad's file key names. In a settings file they are pads/<leaf>, and
// the key says "dlzmod-pad:<leaf>"

// the state's keys that name a pad's sound file
function DLZMOD_settingsPadKeys(state) {
  return Object.keys(state).filter((k) => /^B\.(\d+|temp)\.\d+\.(ctrl\.censor\.)?file$/.test(k) &&
    typeof state[k] === "string" && state[k] !== "");
}

// the file a pad's key names ("sd:" and "usb:" as stock takes them), when it is a real file on one of
// the two media and no link leads out of it: {path, size}; else null
async function DLZMOD_settingsPadFile(value, roots) {
  const path = require("path");
  const fsp = require("fs").promises;
  let f = value.replace(/\\/g, "/");
  for (const [pre, root] of [["sd:", roots[0]], ["usb:", roots[1]]]) {
    if (f.startsWith(pre) && root && root !== "-") f = root + "/" + f.slice(pre.length).replace(/^\/+/, "");
  }
  try {
    const real = await fsp.realpath(f);
    for (const root of roots) {
      if (!root || root === "-") continue;
      const rel = path.relative(await fsp.realpath(root), real);
      if (rel === "" || rel.split(path.sep)[0] === ".." || path.isAbsolute(rel)) continue;
      const st = await fsp.stat(real);
      return st.isFile() ? { path: real, size: st.size } : null;
    }
  } catch (e) {
    // gone, or its medium is out: left out, and the owner is told
  }
  return null;
}

// a pad sound's name in the settings file: its own, one that is taken already (in any letter case, as
// FAT compares) or cannot be used gets a number
function DLZMOD_settingsPadLeaf(file, used) {
  const path = require("path");
  const ext = path.extname(file).toLowerCase();
  const own = path.basename(file).slice(0, -ext.length);
  const fits = (s) => (DLZMOD_settingsEntryKind("pads/" + s + ext) || {}).kind === "pad";
  const base = fits(own) ? own : "Pad sound";
  for (let n = 1; ; n++) {
    const s = n === 1 ? base : (fits(base + " (" + n + ")") ? base : "Pad sound") + " (" + n + ")";
    if (!used.has((s + ext).toLowerCase())) {
      used.add((s + ext).toLowerCase());
      return s + ext;
    }
  }
}

// the pads' own sounds to send, [{name, path}]; their keys in state are changed to the names in the
// file. One that is gone, of another type or too big keeps its key, and its name goes into left
async function DLZMOD_settingsPads(state, roots, left, lim = DLZMOD_settingsLimits()) {
  const out = [], used = new Set(), seen = new Map();
  let total = 0;
  for (const k of DLZMOD_settingsPadKeys(state)) {
    if (state[k].startsWith("/srv/")) continue;
    const f = await DLZMOD_settingsPadFile(state[k], roots);
    let leaf = f && seen.get(f.path);
    if (f && !leaf && /\.(wav|mp3|flac)$/i.test(f.path) && f.size <= lim.pad && total + f.size <= lim.pads) {
      leaf = DLZMOD_settingsPadLeaf(f.path, used);
      total += f.size;
      seen.set(f.path, leaf);
      out.push({ name: "pads/" + leaf, path: f.path });
    }
    if (leaf) state[k] = "dlzmod-pad:" + leaf;
    else {
      const name = state[k].split(/[\\/]/).pop();
      if (!left.includes(name)) left.push(name);
    }
  }
  return out;
}

// ---- Download Settings

// the mod's version as the updater wrote it ("v0.9.0", or "" when the card has none)
function DLZMOD_settingsModName(dir = "/var/lib/dlzmod-update") {
  return DLZMOD_updateFile(dir)("installed") || DLZMOD_updateFile(dir)("version");
}

// the names the mod itself keeps: the mixer name, the Bluetooth name ("" = the stock one) and the zone
function DLZMOD_settingsSystem() {
  return { mixerName: String(DLZMOD_hostPaths().get() || ""), btName: DLZMOD_btSaved(), timezone: DLZMOD_tzCurrent() };
}

// the state as it is saved on the card, without what a file must not carry out of the mixer (the
// System Lock PIN, plain text; the version); throws when it is no state
async function DLZMOD_settingsExportState(file) {
  const s = JSON.parse(await require("fs").promises.readFile(file, "utf8"));
  if (DLZMOD_settingsType(s) !== "object") throw new Error("the saved state is not an object");
  delete s.lock;
  delete s.version;
  return s;
}

// the presets to send, [{name, path}] by name: regular files only, that the load would take back. Any
// other one goes into left, by its name (file names are no secret): one broken preset must not make
// the whole file one that is refused
async function DLZMOD_settingsFiles(p, left, lim = DLZMOD_settingsLimits()) {
  const fsp = require("fs").promises;
  const out = [];
  let total = 0;
  for (const k of DLZMOD_settingsKinds()) {
    const dir = p.presets + "/" + k;
    if (!(await DLZMOD_recReal(dir))) continue;
    for (const n of (await fsp.readdir(dir)).sort()) {
      if (!n.endsWith(".json")) continue;
      const st = await fsp.lstat(dir + "/" + n).catch(() => null);
      if (!st || !st.isFile()) continue;
      const ok = DLZMOD_settingsEntryKind("presets/" + k + "/" + n) && st.size <= lim.preset && total + st.size <= lim.presets &&
        await fsp.readFile(dir + "/" + n, "utf8").then((t) => DLZMOD_settingsType(JSON.parse(t)) === "object").catch(() => false);
      if (!ok) {
        left.push(n.slice(0, -5));
        continue;
      }
      total += st.size;
      out.push({ name: "presets/" + k + "/" + n, path: dir + "/" + n });
    }
  }
  return out;
}

// the three small files first, the list of the others, and the names of what does not fit
async function DLZMOD_settingsParts(p, roots, now = new Date()) {
  const json = (name, v) => ({ name: name, buf: Buffer.from(JSON.stringify(v, null, 2) + "\n") });
  const made = { format: 1, mod: DLZMOD_settingsModName(), model: DLZMOD_settingsModel(), made: now.toISOString() };
  const left = [];
  const state = await DLZMOD_settingsExportState(p.state);
  const files = await DLZMOD_settingsFiles(p, left);
  const pads = await DLZMOD_settingsPads(state, roots, left);
  if (left.length) console.log("dlzmod: settings: left out of the download: " + left.join(", "));
  return { head: [json("dlzmod-settings.json", made), json("state.json", state), json("system.json", DLZMOD_settingsSystem())],
    files: files.concat(pads), left: left };
}

// a small file into the tar: its header, the data, the padding; false: the connection is gone
async function DLZMOD_settingsSendBuffer(res, name, buf) {
  if (!(await DLZMOD_logsWrite(res, DLZMOD_tarHeader(name, buf.length, Date.now() / 1000)))) return false;
  const pad = (512 - buf.length % 512) % 512;
  return DLZMOD_logsWrite(res, Buffer.concat([buf, Buffer.alloc(pad)]));
}

// the names of what is not in the file, for a message: {n, names: the first few, cut}; null when all is in
function DLZMOD_settingsLeft(left) {
  if (!left.length) return null;
  return { n: left.length, names: left.slice(0, 5).map((n) => Array.from(n).slice(0, 40).join("")) };
}

// the entries of parts (DLZMOD_settingsParts) to res, the connection or a file (DLZMOD_filesSink), without
// the tar's end; false: it closed. A file that is gone meanwhile is added to parts.left
async function DLZMOD_settingsSend(res, parts) {
  for (const m of parts.head) if (!(await DLZMOD_settingsSendBuffer(res, m.name, m.buf))) return false;
  for (const f of parts.files) {
    if (res.destroyed) return false;
    const sent = await DLZMOD_logsSend(res, f.path, f.name);
    if (sent === false) return false;
    if (sent === null) parts.left.push(f.name.split("/").pop());
  }
  return true;
}

// GET /dlzmod-settings.tar (HEAD: whether it can be had now, and in X-DLZMod-Left-Out what will not be in
// it, URL-encoded JSON {n, names}), through DLZMOD_recHttp's route, so the pairing and recording rules of
// the logs and recordings apply: a recording gets 503. The parts that can fail are read before the
// answer starts. roots: the SD card's and the USB stick's mount points
function DLZMOD_settingsDownload(req, res, roots, p = DLZMOD_settingsPaths()) {
  const end = (status, headers) => {
    res.writeHead(status, Object.assign({ "Cache-Control": "no-store" }, headers));
    res.end();
  };
  if (req.method !== "GET" && req.method !== "HEAD") return end(405, { Allow: "GET, HEAD" });
  if (DLZMOD_recNoRead()) return end(503, { "Retry-After": "30" });
  const head = { "Content-Type": "application/x-tar", "Content-Disposition": "attachment; filename=\"dlzmod-settings-" +
    DLZMOD_settingsModel() + "-" + DLZMOD_logsStamp(new Date()) + ".tar\"" };
  DLZMOD_settingsParts(p, roots).then(async (parts) => {
    const left = DLZMOD_settingsLeft(parts.left);
    if (left) head["X-DLZMod-Left-Out"] = encodeURIComponent(JSON.stringify(left));
    if (req.method === "HEAD") return end(200, head);
    res.writeHead(200, Object.assign({ "Cache-Control": "no-store" }, head));
    if (await DLZMOD_settingsSend(res, parts)) res.end(Buffer.alloc(1024));
  }).catch((e) => {
    console.error("dlzmod: settings download:", e && e.message);
    if (!res.headersSent) end(500);
    else res.destroy();
  });
}

// ---- Load Settings, step 1: the file onto the card

// not an upload of the page's (method, origin, size): [status, text], answered at once and the
// connection closed; null when it is one
function DLZMOD_settingsMalformed(req, h) {
  if (req.method !== "POST") return [405, ""];
  if (!DLZMOD_isLocal(req.socket && req.socket.remoteAddress) && !DLZMOD_originOk(h)) {
    return [403, "Only from the mixer's own page: open the mixer by its IP address or its .local name."];
  }
  const len = DLZMOD_uploadLength(h);
  if (len < 0) return [411, ""];
  if (len < 1024 || len > DLZMOD_settingsLimits().upload) return [413, "This is not a settings file (wrong size)."];
  return null;
}

// the request's body into fh as it comes; stops early when rec.on (a recording started) or more than
// len came. The number of bytes that came
async function DLZMOD_settingsReceive(req, fh, len, rec) {
  const write = DLZMOD_syncedWriter(fh);
  let got = 0;
  let writeErr = null;
  try {
    // a break leaves the request as it is (DLZMOD_uploadDrain reads the rest)
    for await (const c of req.iterator({ destroyOnReturn: false })) {
      if (rec.on) break;
      got += c.length;
      if (got > len) break;
      await write(c).catch((e) => Promise.reject((writeErr = e)));
    }
  } catch (e) {
    // the card (a full one) throws on; the computer that went away: the caller sees too few bytes
    if (writeErr) throw writeErr;
  }
  return got;
}

// the body to a hidden temp file on the card, checked there (DLZMOD_settingsScan), and only then
// moved over an earlier, unconfirmed upload; the temp file goes on any failure. Rejects with a text
// for the sender (.refuse, .cut) or the card's error
async function DLZMOD_settingsStore(req, root, len, mounts, model) {
  const fsp = require("fs").promises;
  const dir = root + "/dlzmod-settings";
  const part = dir + "/.upload.tar.part";
  const cut = (text) => Object.assign(new Error(text), { cut: true });
  let fh = null;
  let watch = null;
  try {
    await DLZMOD_uploadPrepare(root, dir, mounts, [part]);
    // a recording that starts stops the writing, and the read-only remount waits while it is written
    const rec = { on: false };
    watch = setInterval(() => {
      DLZMOD_media().lastRw = DLZMOD_monoNow();
      if (DLZMOD_recNoRead()) rec.on = true;
    }, 1000);
    fh = await fsp.open(part, "w");
    const got = await DLZMOD_settingsReceive(req, fh, len, rec);
    if (rec.on) throw cut("The mixer started a recording, so the upload stopped. Nothing was kept.");
    if (got !== len) throw cut("The upload was cut off. Nothing was kept.");
    await fh.sync();
    await fh.close();
    fh = null;
    const scan = await DLZMOD_settingsScan(part, model);
    if (req.dlzmodGone) throw cut("The upload was cut off. Nothing was kept.");
    // synced again under its new name: FAT writes a renamed file's size only when the kernel writes
    // its inode back (DLZMOD_uploadPlace)
    // a question still open on the screen was about the file that goes now
    DLZMOD_settingsState.pending = null;
    await fsp.rename(part, dir + "/settings.tar");
    await DLZMOD_syncFile(dir + "/settings.tar");
    DLZMOD_syncDir(dir);
    return DLZMOD_settingsSummary(scan);
  } catch (e) {
    if (fh) await fh.close().catch(() => {});
    await fsp.rm(part, { force: true }).catch(() => {});
    throw e;
  } finally {
    if (watch) clearInterval(watch);
  }
}

// the question on the mixer's own screen: "asked", or "noscreen" (no screen connected, or one that
// could not take it)
function DLZMOD_settingsAsk(summary, id, screen = DLZMOD_noteState.screen) {
  if (!screen) return "noscreen";
  try {
    screen({ cmd: "DLZMOD_SETTINGS_ASK", id: 0, data: Object.assign({ id: id }, summary) });
  } catch (e) {
    console.error("dlzmod: settings upload: the question not sent:", e.message);
    if (DLZMOD_noteState.screen === screen) DLZMOD_noteState.screen = null;
    return "noscreen";
  }
  return "asked";
}

// the file waiting on the card removed, with the remount it needs (DLZMOD_uploadPrepare removes the
// files it is given); the card goes read-only again later
async function DLZMOD_settingsRemove(root, mounts = "/proc/mounts") {
  const dir = root + "/dlzmod-settings";
  try {
    await DLZMOD_uploadPrepare(root, dir, mounts, [dir + "/settings.tar", dir + "/.upload.tar.part"]);
    DLZMOD_syncDir(dir);
  } finally {
    DLZMOD_roLater();
  }
}

// POST /dlzmod-settings-upload (through DLZMOD_recHttp's route): the settings file as the body, same
// rules as Upload Update (DLZMOD_updateUpload): paired devices and the mixer's own page only, one write
// at a time, not while recording, Content-Length required. Streamed to the card (~120 MB free RAM).
// root: the SD card's mount point ("-" when empty); o.mounts, o.model: tests
function DLZMOD_settingsUpload(root, req, res, o = {}) {
  const h = req.headers || {};
  const malformed = DLZMOD_settingsMalformed(req, h);
  if (malformed) {
    req.resume();
    return DLZMOD_uploadAnswer(res, malformed[0], malformed[1], true);
  }
  const refuse = (status, text) => DLZMOD_uploadDrain(req, () => DLZMOD_uploadAnswer(res, status, text));
  if (DLZMOD_updateWrite.running || DLZMOD_settingsState.loading) {
    return refuse(409, DLZMOD_writeBusy("Another file is being sent to the mixer.\nTry again when it has finished."));
  }
  if (DLZMOD_recNoRead()) return refuse(503, "The mixer is busy with a recording.\nSend the settings when it has finished.");
  if (!root || root === "-") return refuse(503, "The mixer cannot find DLZDATA on its SD card.");
  DLZMOD_updateWrite.running = true;
  DLZMOD_settingsUploaded(root, req, res, refuse, o).catch((e) => console.error("dlzmod: settings upload:", e.message))
    .finally(() => {
      // node 18 ends the whole server on an unhandled rejection: nothing above may throw past here
      DLZMOD_updateWrite.running = false;
      DLZMOD_roLater();
    });
}

// the upload's run and its answer: stored and checked, then the screen asked
async function DLZMOD_settingsUploaded(root, req, res, refuse, o) {
  const id = require("crypto").randomBytes(8).toString("hex");
  let summary;
  try {
    summary = await DLZMOD_settingsStore(req, root, DLZMOD_uploadLength(req.headers), o.mounts || "/proc/mounts",
      o.model || DLZMOD_settingsModel());
  } catch (e) {
    console.error("dlzmod: settings upload:", e.message);
    if (e.refuse) return refuse(400, e.message + "\nNothing was kept.");
    return refuse(e.code === "ENOSPC" ? 507 : 500, e.code === "ENOSPC" ? "The SD card is full. Nothing was kept."
      : e.cut ? e.message : "The mixer could not store the settings. Nothing was kept.");
  }
  if (DLZMOD_settingsAsk(summary, id) === "noscreen") {
    await DLZMOD_settingsRemove(root, o.mounts).catch((e) => console.error("dlzmod: settings upload:", e.message));
    DLZMOD_settingsState.pending = null;
    return refuse(503, "The mixer's screen is not connected right now.\nNothing was kept. Try again in a minute.");
  }
  DLZMOD_settingsState.pending = { id: id };
  console.log("dlzmod: settings: a file is on the card, asked on the screen");
  DLZMOD_uploadAnswer(res, 200, "The settings file is on the mixer.\nConfirm on the mixer's screen.");
}

// ---- Load Settings, step 2: the screen's answer

// a recording has the card to itself: a load that is still copying stops, and its caller cleans up
function DLZMOD_settingsNoRec() {
  if (DLZMOD_recNoRead()) throw DLZMOD_settingsRefuse("The mixer started a recording, so the load stopped.\nNothing was changed.");
}

// whether the file at path holds the same bytes as an entry of the settings file
async function DLZMOD_settingsSame(src, e, path) {
  const h = await require("fs").promises.open(path, "r");
  try {
    const st = await h.stat();
    if (!st.isFile() || st.size !== e.size) return false;
    const a = Buffer.alloc(65536), b = Buffer.alloc(65536);
    for (let done = 0; done < e.size;) {
      DLZMOD_settingsNoRec();
      const n = Math.min(a.length, e.size - done);
      const x = await src.read(a, 0, n, e.offset + done);
      const y = await h.read(b, 0, x.bytesRead || n, done);
      if (!x.bytesRead || x.bytesRead !== y.bytesRead || !a.subarray(0, x.bytesRead).equals(b.subarray(0, x.bytesRead))) return false;
      done += x.bytesRead;
    }
    return true;
  } finally {
    await h.close();
  }
}

// one pad sound into dir under its own name; when another sound has that name, with a number behind
// it, and one that is there already is used as it is. Returns {path, made}
async function DLZMOD_settingsPadPlace(src, e, dir) {
  const fs = require("fs");
  const ext = require("path").extname(e.leaf);
  const part = dir + "/.pad.part";
  for (let n = 1; ; n++) {
    const dest = dir + "/" + (n === 1 ? e.leaf : e.leaf.slice(0, -ext.length) + " (" + n + ")" + ext);
    if (fs.existsSync(dest)) {
      if (await DLZMOD_settingsSame(src, e, dest)) return { path: dest, made: false };
      continue;
    }
    await DLZMOD_settingsExtract(src, e, part);
    await fs.promises.rename(part, dest);
    // synced again under its new name, as the upload (DLZMOD_settingsStore)
    await DLZMOD_syncFile(dest);
    DLZMOD_syncDir(dir);
    return { path: dest, made: true };
  }
}

// the file's pad sounds onto the SD card (DLZDATA/DLZ_Pad_Sounds), now and not at the next start: the
// audio software waits for the server there only so long (dlzmod-wait-hub). Returns {paths: leaf to
// path, made: the files that are new}; on a failure the new ones are removed again
async function DLZMOD_settingsPadsPlace(file, scan, root, mounts = "/proc/mounts") {
  const fsp = require("fs").promises;
  const pads = scan.entries.filter((e) => e.kind === "pad");
  const out = { paths: new Map(), made: [] };
  if (!pads.length) return out;
  const dir = root + "/DLZ_Pad_Sounds";
  await DLZMOD_uploadPrepare(root, dir, mounts, [dir + "/.pad.part"]);
  const src = await fsp.open(file, "r");
  try {
    for (const e of pads) {
      const r = await DLZMOD_settingsPadPlace(src, e, dir);
      out.paths.set(e.leaf, r.path);
      if (r.made) out.made.push(r.path);
    }
    return out;
  } catch (e) {
    await DLZMOD_settingsPadsUndo(out.made.concat(dir + "/.pad.part"));
    throw e;
  } finally {
    await src.close();
  }
}

// pad sounds a failed load had put on the card; one that stays is only logged
async function DLZMOD_settingsPadsUndo(files) {
  for (const f of files) {
    await require("fs").promises.rm(f, { force: true })
      .catch((e) => console.error("dlzmod: settings: a pad sound of the stopped load not removed:", e.message));
  }
}

// the file's state with its pad keys naming files again: the placed sounds, Mackie's own, or a file on
// a medium that the download could not take along: when it is not there now, the pad is closed as stock
// does it (it loads such a pad by itself once the file is there). Any other path is dropped with all of
// that pad's keys, and the pad stays as it is on this mixer
function DLZMOD_settingsPadState(state, paths) {
  const fs = require("fs");
  const out = Object.assign({}, state);
  const drop = [];
  for (const k of DLZMOD_settingsPadKeys(state)) {
    const v = state[k];
    const leaf = v.startsWith("dlzmod-pad:") ? v.slice(11) : null;
    if (leaf !== null && paths.has(leaf)) out[k] = paths.get(leaf);
    else if (leaf !== null || v.split(/[\\/]/).includes("..") ||
      !/^(\/srv\/bankPlayer\/default\/|\/tmp\/mnt\/|sd:|usb:)/.test(v)) drop.push(k.slice(0, -4));
    else if (!fs.existsSync(v) && !k.includes(".ctrl.")) Object.assign(out, DLZMOD_settingsPadClosed(k.slice(0, -4), state));
  }
  for (const k of Object.keys(out)) if (drop.some((d) => k.startsWith(d))) delete out[k];
  return out;
}

// the keys of a pad whose sound is not there, as stock closes one; only those the file has
function DLZMOD_settingsPadClosed(pad, state) {
  const closed = { ok: 0, state: 0, colorhex: "#000000", active: 0 };
  return Object.fromEntries(Object.entries(closed).map(([k, v]) => [pad + k, v]).filter(([k]) => k in state));
}

// the file's presets into /srv/presets: first all of them beside it (p.stage, the same partition), then
// each renamed into place, so a full card or a recording leaves the mixer's own as they are. keep: called
// between the two (DLZMOD_settingsKeep, a write that can fail as well). Returns how many
async function DLZMOD_settingsPresets(file, scan, p, keep) {
  const fsp = require("fs").promises;
  const tmp = p.stage + "/stage";
  const own = scan.entries.filter((e) => e.kind === "preset");
  await fsp.mkdir(p.stage, { recursive: true });
  await fsp.rm(tmp, { recursive: true, force: true });
  const src = await fsp.open(file, "r");
  try {
    for (const e of own) {
      await DLZMOD_settingsExtract(src, e, tmp + "/" + e.name);
      if (e.folder === "snaps" || e.folder === "ch") await DLZMOD_settingsPresetClean(tmp + "/" + e.name, e.folder);
    }
    DLZMOD_settingsNoRec();
    keep();
    for (const e of own) {
      const dest = p.presets + e.name.slice("presets".length);
      await fsp.mkdir(require("path").dirname(dest), { recursive: true });
      await fsp.rename(tmp + "/" + e.name, dest);
    }
    for (const k of new Set(own.map((e) => e.folder))) DLZMOD_syncDir(p.presets + "/" + k);
    DLZMOD_syncDir(p.presets);
    return own.length;
  } finally {
    await src.close();
    await fsp.rm(tmp, { recursive: true, force: true }).catch((e) => console.error("dlzmod: settings: left in " + tmp + ":", e.message));
  }
}

// A snapshot or channel preset from the file: the keys a load never takes (the lock PIN) and the values
// that do harm (DLZMOD_settingsSane) are left out, as all its keys are set once it is loaded. A channel
// preset's keys are a channel's own, without the channel ("name")
async function DLZMOD_settingsPresetClean(path, folder) {
  const all = JSON.parse(await require("fs").promises.readFile(path, "utf8"));
  const key = (k) => (folder === "ch" ? "i.0." + k : k);
  const out = Object.keys(all).filter((k) => DLZMOD_settingsExcluded().includes(key(k)) || !DLZMOD_settingsSane(key(k), all[k]));
  if (!out.length) return;
  for (const k of out) delete all[k];
  DLZMOD_writeDurable(path, JSON.stringify(all), 0o644);
  console.log("dlzmod: settings: " + out.length + " keys left out of presets/" + folder + ": " + out.slice(0, 20).join(", "));
}

// one entry's bytes from the settings file into dest, in 64 KB pieces, flushed with its folder
async function DLZMOD_settingsExtract(src, e, dest) {
  const fsp = require("fs").promises;
  const dir = require("path").dirname(dest);
  await fsp.mkdir(dir, { recursive: true });
  const out = await fsp.open(dest, "w");
  try {
    const buf = Buffer.alloc(65536);
    DLZMOD_settingsNoRec();
    for (let done = 0; done < e.size;) {
      DLZMOD_settingsNoRec();
      const { bytesRead } = await src.read(buf, 0, Math.min(buf.length, e.size - done), e.offset + done);
      if (!bytesRead) throw new Error("the settings file ended early");
      await DLZMOD_writeAll(out, buf.subarray(0, bytesRead));
      done += bytesRead;
    }
    await out.sync();
  } finally {
    await out.close();
  }
  DLZMOD_syncDir(dir);
  DLZMOD_syncDir(require("path").dirname(dir));
}

// the kernel's id of this boot, "" when it cannot be read
function DLZMOD_settingsBootId(p = DLZMOD_settingsPaths()) {
  try {
    return require("fs").readFileSync(p.boot, "utf8").trim();
  } catch (e) {
    console.error("dlzmod: settings: boot id:", e.message);
    return "";
  }
}

// the names and the zone in the file, through the setters of the Mixer Name, Bluetooth Name and Time
// Zone: each checks its value itself, and a refused one is logged and skipped. No value is logged.
// o.host, o.bt, o.tz: the setters' paths (tests)
async function DLZMOD_settingsNames(system, run, o = {}) {
  const sys = system && typeof system === "object" ? system : {};
  const said = (what) => (ok) => console.log("dlzmod: settings: " + what + (ok ? " set" : " refused, kept as it is"));
  const steps = [
    ["mixer name", typeof sys.mixerName === "string" && sys.mixerName !== "",
      () => DLZMOD_hostSet(sys.mixerName, run, said("mixer name"), o.host)],
    // the name it has already is not sent to the Bluetooth module again
    ["Bluetooth name", typeof sys.btName === "string" && sys.btName !== DLZMOD_btSaved(o.bt),
      () => DLZMOD_btNameSet({ name: sys.btName },
        Object.assign((m) => said("Bluetooth name")(m.data.ok), { dlzmodLocal: true }), o.bt, o.bus)],
    ["time zone", typeof sys.timezone === "string", () => DLZMOD_tzSet(sys.timezone, run, said("time zone"), o.tz)],
  ];
  const set = [];
  for (const [what, has, go] of steps) {
    if (!has) continue;
    set.push(what);
    try {
      await go();
    } catch (e) {
      console.error("dlzmod: settings: " + what + " not set:", e.message);
    }
  }
  return set;
}

// the file's state for this mixer. While stock's setup assistant tries sounds on bank A, the bank's own
// pads are in B.temp and the bank's number in bank.temp: back where they belong, as stock's start does
function DLZMOD_settingsFileState(state) {
  const out = Object.assign({}, state);
  if (state["bank.temp"] === undefined || state["bank.temp"] === -1) return out;
  for (const k of Object.keys(state)) if (k.startsWith("B.temp.")) out["B.0." + k.slice(7)] = state[k];
  out.bank = state["bank.temp"];
  return out;
}

// the state from before the load on the card, for DLZMOD_settingsTrial. A state kept there already stays:
// it is the last one the mixer has started with, this one came with a load no start has tried yet
function DLZMOD_settingsKeep(p, state, bootId) {
  DLZMOD_writeDurable(p.stage + "/tried", bootId + "\n", 0o644);
  if (require("fs").existsSync(p.stage + "/before.json")) return;
  DLZMOD_writeDurable(p.stage + "/before.json", JSON.stringify(state, null, 2), 0o644);
}

// ---- the values, live. live: stock's own ({state: all its values, seed: its mute buttons and held pads
// from a state, pad: a pad's colour and light, save: the state save, forced}, patch.py)

// value by value as a snapshot is loaded (stock's setDataKey: the screen, dspserver, faderlink and the
// saved state all get it), only what differs from now. The pads last. Returns how many differ
async function DLZMOD_settingsApply(live, state, set = globalThis.setDataKey) {
  const now = live.state();
  const differ = Object.keys(state).filter((k) => JSON.stringify(state[k]) !== JSON.stringify(now[k]));
  const padOf = (k) => (/^B\.\d+\.\d+\./.exec(k) || [""])[0];
  for (const k of differ) if (!padOf(k)) set(k, state[k]);
  // as stock sets it for a screen's change of One Tap
  if (differ.includes("settings.rec.onetap") && !now.hw_amix) set("hw_rec_ban", state["settings.rec.onetap"]);
  // the mute buttons' memory and what a pad holds (a fade, an intercom), as at a start and a factory reset
  const seeded = Object.assign({}, live.state());
  live.seed(seeded);
  // ducking follows its setting, as stock sets the two for a screen's change of it
  for (const k of ["autoDucking", "pad.ducking"]) if (k in seeded) seeded[k] = state["settings.rec.autoDucking"] || 0;
  for (const k of Object.keys(seeded)) if (seeded[k] !== live.state()[k]) set(k, seeded[k]);
  DLZMOD_settingsBleepOff(live, set);
  const pads = [...new Set(differ.map(padOf))].filter(Boolean);
  await DLZMOD_settingsPadsLive(live, state, pads, set);
  if (differ.includes("bank")) for (let n = 0; n < 6; n++) live.pad("B." + state.bank + "." + n + ".");
  return differ.length;
}

// a bleep pad that is held or latched mutes the channels until it stops: stopped, as at a bank switch
// (Bleep.sample.mute: the pad's number from 1; 9 is stock's mute until the first setup is done)
function DLZMOD_settingsBleepOff(live, set) {
  const now = live.state();
  const n = now["Bleep.sample.mute"];
  if (!(n >= 1 && n <= 6)) return;
  const p = "B." + now["Bleep.bank.mute"] + "." + (n - 1) + ".";
  if (now[p + "file"]) set(p + "state", 2);
  set("Bleep.bank.mute", 0);
  set("Bleep.sample.mute", 0);
  live.pad(p);
}

// the changed pads: stopped, their sounds loaded by dspserver, then the pad's other keys. dspserver answers
// a sound with its title, and the server then names the pad after its file: the names wait for all of
// them, or until none has come for `wait` ms
async function DLZMOD_settingsPadsLive(live, state, pads, set, wait = 15000) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const sounds = pads.filter((p) => state[p + "file"] !== live.state()[p + "file"]);
  for (const p of pads) set(p + "state", state[p + "file"] ? 2 : 0);
  for (const p of sounds) set(p + "file", "");
  if (sounds.length) await sleep(50);
  const loading = sounds.filter((p) => state[p + "file"] && state[p + "ok"] !== 0);
  for (const p of sounds) {
    set(p + "title", "");
    set(p + "file", state[p + "file"]);
  }
  for (let t = 0, left = loading.length; t < wait && left; t += 50) {
    await sleep(50);
    const still = loading.filter((p) => !live.state()[p + "title"]).length;
    if (still < left) t = 0;
    left = still;
  }
  for (const p of pads) DLZMOD_settingsPadLive(live, state, p, set);
}

// a changed pad's keys but its sound: stopped, or closed when it has none
function DLZMOD_settingsPadLive(live, state, p, set) {
  for (const k of Object.keys(state)) {
    if (k.startsWith(p) && !/\.(state|file|colorhex)$/.test(k) && !DLZMOD_settingsMomentary(k)) set(k, state[k]);
  }
  set(p + "state", !state[p + "file"] || state[p + "ok"] === 0 ? 0 : 2);
  live.pad(p);
}

// the levels are not loaded, but linked mics have one: the second mic gets the first one's of now
function DLZMOD_settingsLinkLevels(state, lite = globalThis.isDLZLite) {
  DLZMOD_linkPairs(lite).forEach(([a, b], n) => {
    if (state["dlzmod.link." + n] && state[a + ".mix"] !== undefined) state[b + ".mix"] = state[a + ".mix"];
  });
}

// the values set with the state save held, then saved at once: "loaded" on the screen means on the card
async function DLZMOD_settingsApplySaved(live, state, set) {
  let n;
  DLZMOD_settingsState.setting = true;
  try {
    n = await DLZMOD_settingsApply(live, state, set);
  } finally {
    DLZMOD_settingsState.setting = false;
  }
  // false: a save is still running (its values are from before), or it failed (logged there)
  for (let i = 0; i < 25; i++) {
    if (await live.save()) return n;
    await new Promise((r) => setTimeout(r, 200));
  }
  console.error("dlzmod: settings: the loaded settings are not saved yet, the next save tries again");
  return n;
}

// a load: the file read and checked again, the pad sounds and presets put on the card, the values set,
// the names last. Returns the text for the screen; throws a refusal (.refuse) or the card's error, and
// then no value was changed. o.live: stock's (DLZMOD_settingsApply); o.paths, o.run, o.model, o.names,
// o.mounts, o.set: tests
async function DLZMOD_settingsLoadRun(root, o) {
  const p = o.paths || DLZMOD_settingsPaths();
  const file = root + "/dlzmod-settings/settings.tar";
  const bootId = DLZMOD_settingsBootId(p);
  if (!bootId) throw new Error("no boot id");
  const scan = await DLZMOD_settingsScan(file, o.model || DLZMOD_settingsModel());
  // the read-only remount waits while the card is written
  const watch = setInterval(() => (DLZMOD_media().lastRw = DLZMOD_monoNow()), 1000);
  let pads = { paths: new Map(), made: [] };
  let presets;
  try {
    pads = await DLZMOD_settingsPadsPlace(file, scan, root, o.mounts);
    presets = await DLZMOD_settingsPresets(file, scan, p, () => DLZMOD_settingsKeep(p, o.live.state(), bootId));
  } catch (e) {
    await DLZMOD_settingsPadsUndo(pads.made);
    throw e;
  } finally {
    clearInterval(watch);
  }
  const own = DLZMOD_settingsPadState(DLZMOD_settingsFileState(scan.state), pads.paths);
  // a file from before two mics could be linked means not linked, as such a snapshot does
  DLZMOD_linkSnap(own, (k) => o.live.state()[k]);
  DLZMOD_hpUsbSnap(own, (k) => o.live.state()[k]);
  const merged = DLZMOD_settingsMerge(o.live.state(), own);
  DLZMOD_settingsLinkLevels(merged.state);
  const n = await DLZMOD_settingsApplySaved(o.live, merged.state, o.set);
  console.log("dlzmod: settings: loaded: " + n + " values changed, " + presets + " presets, " + pads.paths.size + " pad sounds (" +
    pads.made.length + " new); " + merged.left.length + " keys left out" + (merged.left.length ? ": " + merged.left.slice(0, 20).join(", ") : ""));
  const names = await DLZMOD_settingsNames(scan.system, o.run || DLZMOD_run, Object.assign({ bus: o.bus }, o.names));
  return "The settings are loaded." + (names.includes("Bluetooth name") ? "\nThe Bluetooth name changes at the next start." : "");
}

// why a screen answer {id, load} is not acted on: the text for the screen, "" when it is. A Cancel
// is only refused for who sent it and which file
function DLZMOD_settingsLoadRefused(a, send, live) {
  const s = DLZMOD_settingsState;
  if (!(send && send.dlzmodLocal === true)) return "Settings can only be loaded\non the mixer's own screen.";
  if (!s.pending || a.id !== s.pending.id) return "This settings file is no longer waiting on the card.";
  if (!a.load) return "";
  if (s.loading || DLZMOD_updateWrite.running) {
    return DLZMOD_writeBusy("Another file is being sent to the mixer.\nTry again when it has finished.");
  }
  if (DLZMOD_recNoRead()) return "The mixer is busy with a recording.\nLoad the settings when it has finished.";
  if (![undefined, -1].includes(live.state()["bank.temp"])) return "Finish the setup assistant first,\nthen load the settings.";
  return "";
}

// DLZMOD_SETTINGS_LOAD {id, load}, from the mixer's own screen only (also in DLZMOD_SCREEN_ONLY): the
// answer to DLZMOD_SETTINGS_ASK. load false removes the file; true loads it (o.live: DLZMOD_settingsApply).
// Answers DLZMOD_SETTINGS_RESULT to the sender, after all its values (INIT, as stock's snapshot load)
async function DLZMOD_settingsLoad(args, send, root, o) {
  const reply = DLZMOD_updateReply(send);
  const result = (ok, text) => reply("DLZMOD_SETTINGS_RESULT", { ok: ok, text: text });
  const s = DLZMOD_settingsState;
  const a = args && typeof args === "object" ? args : {};
  const refused = DLZMOD_settingsLoadRefused(a, send, o.live);
  if (refused) return result(false, refused);
  const dir = root();
  // Cancel while another write runs: nothing is removed under it (and its one-write flag stays);
  // the file on the card waits for the next upload to replace it
  if (!a.load && (s.loading || DLZMOD_updateWrite.running)) return void (s.pending = null);
  if (!a.load) return DLZMOD_settingsDrop(dir, o);
  // the one write to the card, from here to the end: no update upload or boot log copy in between
  s.loading = true;
  DLZMOD_updateWrite.running = true;
  try {
    const text = await DLZMOD_settingsLoadRun(dir, o);
    s.pending = null;
    await DLZMOD_settingsRemove(dir, o.mounts).catch((e) => console.error("dlzmod: settings: the file on the card not removed:", e.message));
    reply("INIT", o.live.state());
    result(true, text);
  } catch (e) {
    console.error("dlzmod: settings load:", e.message);
    result(false, e.refuse ? e.message : e.code === "ENOSPC" ? "The mixer has no room for the settings.\nNothing was changed."
      : "The settings could not be loaded.");
  } finally {
    s.loading = false;
    DLZMOD_updateWrite.running = false;
    DLZMOD_roLater();
  }
}

// the waiting file removed from the card (Cancel); never throws
async function DLZMOD_settingsDrop(root, o = {}) {
  DLZMOD_settingsState.pending = null;
  // one write to the card at a time, as the upload (the boot log copy waits for it)
  DLZMOD_updateWrite.running = true;
  try {
    await DLZMOD_settingsRemove(root, o.mounts);
  } catch (e) {
    console.error("dlzmod: settings: the file on the card not removed:", e.message);
  } finally {
    DLZMOD_updateWrite.running = false;
  }
}

// ---- Load Settings, step 3: the starts after it

// stock's start function calls this first (patch.py), awaited, inside its own try: it never throws or
// rejects, and on any failure stock reads its own settings as always. o: paths (tests)
async function DLZMOD_settingsStart(o = {}) {
  try {
    const p = DLZMOD_settingsPaths(o);
    // presets of a load that a power cut stopped
    require("fs").rmSync(p.stage + "/stage", { recursive: true, force: true });
    return DLZMOD_settingsTrial(p);
  } catch (e) {
    console.error("dlzmod: settings: the start after a load not checked:", e && e.message);
    return "failed";
  }
}

// loaded settings are on trial until the mixer's own screen has loaded with them (DLZMOD_settingsReached):
// values that stop the screen would come back at every start, and Factory Reset needs a screen. Two starts
// without it, and the third puts the settings from before the load back. tried: the boot ids so far, the
// first one the load's own. The starts after an update are the updater's to judge ("confirm", gone once the
// screen loads or the version before is back): counted here too, a bad update would take the settings along
function DLZMOD_settingsTrial(p) {
  const fs = require("fs");
  if (!fs.existsSync(p.stage + "/before.json") || fs.existsSync(p.update + "/confirm")) return "none";
  const now = DLZMOD_settingsBootId(p);
  const tried = fs.readFileSync(p.stage + "/tried", "utf8").split("\n").filter(Boolean);
  if (!now || tried.includes(now)) return "none";
  if (tried.length < 3) {
    DLZMOD_writeDurable(p.stage + "/tried", tried.concat(now).join("\n") + "\n", 0o644);
    return "none";
  }
  fs.renameSync(p.stage + "/before.json", p.state);
  DLZMOD_syncDir(require("path").dirname(p.state));
  console.error("dlzmod: settings: the screen did not load with the loaded settings, the earlier ones are back");
  DLZMOD_settingsNote(p, "The mixer did not start well with the loaded\nsettings. The earlier ones are back.");
  return "restored";
}

// a text for the mixer's screen when it loads (DLZMOD_settingsReached)
function DLZMOD_settingsNote(p, text) {
  try {
    DLZMOD_writeDurable(p.stage + "/note", text, 0o644);
  } catch (e) {
    console.error("dlzmod: settings: the note for the screen not saved:", e.message);
  }
}

// the mixer's own screen has loaded (DLZMOD_updateNoteSend): the trial is over, and what went wrong at
// the start is said once. Not in the start of the load itself: a new language restarts the screen, and
// that says nothing about a start with the new settings. Never throws
function DLZMOD_settingsReached(send, p = DLZMOD_settingsPaths()) {
  const fs = require("fs");
  try {
    if (fs.existsSync(p.stage + "/note")) {
      const text = fs.readFileSync(p.stage + "/note", "utf8");
      fs.unlinkSync(p.stage + "/note");
      send({ cmd: "DLZMOD_SETTINGS_RESULT", id: 0, data: { ok: false, text: text } });
    }
    if (!fs.existsSync(p.stage + "/before.json")) return;
    const tried = fs.existsSync(p.stage + "/tried") ? fs.readFileSync(p.stage + "/tried", "utf8").split("\n")[0] : "";
    if (tried && tried === DLZMOD_settingsBootId(p)) return;
    fs.unlinkSync(p.stage + "/before.json");
    DLZMOD_syncDir(p.stage);
    console.log("dlzmod: settings: the screen loaded with the loaded settings");
  } catch (e) {
    console.error("dlzmod: settings: the start with the loaded settings not noted:", e.message);
  }
}
