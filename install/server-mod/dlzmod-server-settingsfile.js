// Download Settings and Load Settings: the mixer's settings as one tar, and back. Reading one is
// dlzmod-server-settingstar.js. The path of a load:
//   1. Load Settings in a browser: POST /dlzmod-settings-upload puts the file on the SD card
//      (DLZDATA/dlzmod-settings/), checks it and asks on the mixer's own screen (DLZMOD_SETTINGS_ASK)
//   2. Load on the screen (DLZMOD_SETTINGS_LOAD): the stage is built in /var/lib/dlzmod-settings/stage
//      (the state and presets), the pad sounds go to the SD card, the names and time zone are set
//   3. the next start: DLZMOD_settingsStart (patch.py, first thing in stock's start) puts the stage in
//      place before stock reads its settings, and falls back to stock's own on any failure
// Notes: notes/mod.md, "Settings download and load".

// the upload waiting for the screen's answer ({id, file}) and a load under way
var DLZMOD_settingsState = { pending: null, loading: false };

// the files this feature reads and writes. A function, not constants: DLZMOD_settingsStart runs
// before the constants of this script are set. boot: the kernel's id of this boot; mod: where the
// updater keeps the mod's version
function DLZMOD_settingsPaths(o = {}) {
  return { state: o.state || "/srv/srv_data.json", presets: o.presets || "/srv/presets",
    stage: o.stage || "/var/lib/dlzmod-settings",
    boot: o.boot || "/proc/sys/kernel/random/boot_id", mod: o.mod || "/var/lib/dlzmod-update" };
}

// state keys a load never takes from the file, whatever it holds: the System Lock PIN and the version
// are this mixer's own (a file must not unlock or relock it), and sleep (the server's own switch),
// the EQ page's measured channel and the last version the update dot was cleared for describe the
// session, not the setup
function DLZMOD_settingsExcluded() {
  return ["lock", "version", "dlzmod.sleep", "dlzmod.rta", "dlzmod.updateSeen"];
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
  return !(/^[ip]\.[^.]+\.name$/.test(key) && value.split(/[\\/]/).includes(".."));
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
    if (parts.left.length) {
      head["X-DLZMod-Left-Out"] = encodeURIComponent(JSON.stringify({ n: parts.left.length,
        names: parts.left.slice(0, 5).map((n) => Array.from(n).slice(0, 40).join("")) }));
    }
    if (req.method === "HEAD") return end(200, head);
    res.writeHead(200, Object.assign({ "Cache-Control": "no-store" }, head));
    for (const m of parts.head) if (!(await DLZMOD_settingsSendBuffer(res, m.name, m.buf))) return;
    for (const f of parts.files) {
      if (res.destroyed) return;
      if ((await DLZMOD_logsSend(res, f.path, f.name)) === false) return;
    }
    res.end(Buffer.alloc(1024));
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
  let got = 0;
  let writeErr = null;
  try {
    // a break leaves the request as it is (DLZMOD_uploadDrain reads the rest)
    for await (const c of req.iterator({ destroyOnReturn: false })) {
      if (rec.on) break;
      got += c.length;
      if (got > len) break;
      await DLZMOD_writeAll(fh, c).catch((e) => Promise.reject((writeErr = e)));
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
    // synced again under its new name: FAT writes a renamed file's size only when the kernel writes
    // its inode back (DLZMOD_uploadPlace)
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
    return refuse(409, "Another file is being sent to the mixer.\nTry again when it has finished.");
  }
  if (DLZMOD_recNoRead()) return refuse(503, "The mixer is busy with a recording.\nSend the settings when it has finished.");
  if (!root || root === "-") return refuse(503, "The mixer does not see its SD card's DLZDATA partition.");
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
  DLZMOD_uploadAnswer(res, 200, "The settings file is on the mixer.\nConfirm on the mixer's screen, then switch the mixer off and on.");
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

// the stage's files out of the settings file: the presets as they are, the merged state, and
// this boot's id, which keeps the same boot from applying it, and the mod's version. Written into stage.tmp, every file and
// folder flushed, then one rename to stage: the next start sees all of it or none
async function DLZMOD_settingsStage(file, scan, state, p, bootId) {
  const fsp = require("fs").promises;
  const tmp = p.stage + "/stage.tmp";
  await fsp.mkdir(p.stage, { recursive: true });
  await fsp.rm(tmp, { recursive: true, force: true });
  const src = await fsp.open(file, "r");
  try {
    await fsp.mkdir(tmp);
    for (const e of scan.entries) if (e.kind === "preset") await DLZMOD_settingsExtract(src, e, tmp + "/" + e.name);
    DLZMOD_settingsNoRec();
    DLZMOD_writeDurable(tmp + "/state.json", JSON.stringify(state, null, 2), 0o644);
    DLZMOD_writeDurable(tmp + "/bootid", bootId + "\n", 0o644);
    DLZMOD_writeDurable(tmp + "/mod", DLZMOD_settingsModName(p.mod) + "\n", 0o644);
    await fsp.rm(p.stage + "/stage", { recursive: true, force: true });
    await fsp.rename(tmp, p.stage + "/stage");
    DLZMOD_syncDir(p.stage);
  } catch (e) {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
    throw e;
  } finally {
    await src.close();
  }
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
      () => DLZMOD_btNameSet({ name: sys.btName }, Object.assign((m) => said("Bluetooth name")(m.data.ok), { dlzmodLocal: true }), o.bt)],
    ["time zone", typeof sys.timezone === "string", () => DLZMOD_tzSet(sys.timezone, run, said("time zone"), o.tz)],
  ];
  for (const [what, has, go] of steps) {
    if (!has) continue;
    try {
      await go();
    } catch (e) {
      console.error("dlzmod: settings: " + what + " not set:", e.message);
    }
  }
}

// the state to stage: the card's saved one with the file's values on top (DLZMOD_settingsMerge)
async function DLZMOD_settingsMerged(state, p) {
  const base = JSON.parse(await require("fs").promises.readFile(p.state, "utf8"));
  if (DLZMOD_settingsType(base) !== "object") throw new Error("the saved state is not an object");
  return DLZMOD_settingsMerge(base, state);
}

// a load: the file read and checked again, the pad sounds put on the card, the stage built, the names
// set. Returns the text for the screen; throws a refusal (.refuse) or the card's error. o.paths,
// o.run, o.model, o.names, o.mounts: tests
async function DLZMOD_settingsLoadRun(root, o = {}) {
  const p = o.paths || DLZMOD_settingsPaths();
  const file = root + "/dlzmod-settings/settings.tar";
  const bootId = DLZMOD_settingsBootId(p);
  if (!bootId) throw new Error("no boot id");
  const scan = await DLZMOD_settingsScan(file, o.model || DLZMOD_settingsModel());
  // the read-only remount waits while the card is written
  const watch = setInterval(() => (DLZMOD_media().lastRw = DLZMOD_monoNow()), 1000);
  let pads = { paths: new Map(), made: [] };
  let merged;
  try {
    pads = await DLZMOD_settingsPadsPlace(file, scan, root, o.mounts);
    merged = await DLZMOD_settingsMerged(DLZMOD_settingsPadState(scan.state, pads.paths), p);
    await DLZMOD_settingsStage(file, scan, merged.state, p, bootId);
  } catch (e) {
    await DLZMOD_settingsPadsUndo(pads.made);
    throw e;
  } finally {
    clearInterval(watch);
  }
  console.log("dlzmod: settings: staged: " + merged.taken + " state keys, " + (scan.entries.length - pads.paths.size) + " presets; " +
    pads.paths.size + " pad sounds on the card, " + pads.made.length + " new; " + merged.left.length + " state keys left out" +
    (merged.left.length ? ": " + merged.left.slice(0, 20).join(", ") : ""));
  await DLZMOD_settingsNames(scan.system, o.run || DLZMOD_run, o.names);
  return "Switch the mixer off and on to load the settings.";
}

// why a screen answer {id, load} is not acted on: the text for the screen, "" when it is. A Cancel
// is only refused for who sent it and which file
function DLZMOD_settingsLoadRefused(a, send, p) {
  const s = DLZMOD_settingsState;
  if (!(send && send.dlzmodLocal === true)) return "Settings can only be loaded\non the mixer's own screen.";
  if (!s.pending || a.id !== s.pending.id) return "This settings file is no longer waiting on the card.";
  if (!a.load) return "";
  if (s.loading || DLZMOD_updateWrite.running) return "Another file is being sent to the mixer.\nTry again when it has finished.";
  if (DLZMOD_recNoRead()) return "The mixer is busy with a recording.\nLoad the settings when it has finished.";
  const f = DLZMOD_updateFile(p.mod);
  const update = DLZMOD_updatePendingFrom(f), back = DLZMOD_updateRevertFrom(f);
  if ((update && update.approved) || (back && back.asked)) {
    return "The mixer changes to another version of the mod\nat the next start. Load the settings after it.";
  }
  return "";
}

// DLZMOD_SETTINGS_LOAD {id, load}, from the mixer's own screen only (also in DLZMOD_SCREEN_ONLY): the
// answer to DLZMOD_SETTINGS_ASK. load false removes the file; true builds the stage. Answers
// DLZMOD_SETTINGS_RESULT to the sender
async function DLZMOD_settingsLoad(args, send, root, o = {}) {
  const reply = DLZMOD_updateReply(send);
  const result = (ok, text) => reply("DLZMOD_SETTINGS_RESULT", { ok: ok, text: text });
  const s = DLZMOD_settingsState;
  const a = args && typeof args === "object" ? args : {};
  const refused = DLZMOD_settingsLoadRefused(a, send, o.paths || DLZMOD_settingsPaths());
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
    result(true, text);
  } catch (e) {
    console.error("dlzmod: settings load:", e.message);
    result(false, e.refuse ? e.message : e.code === "ENOSPC" ? "The mixer has no room to prepare the settings.\nNothing was changed."
      : "The settings could not be prepared.\nNothing was changed.");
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

// ---- Load Settings, step 3: the next start

// stock's start function calls this first (patch.py), awaited, inside its own try: it never throws or
// rejects, and on any failure stock reads its own settings as always. o: paths (tests)
async function DLZMOD_settingsStart(o = {}) {
  try {
    const p = DLZMOD_settingsPaths(o);
    const done = DLZMOD_settingsApply(p);
    return done === "none" ? DLZMOD_settingsTrial(p) : done;
  } catch (e) {
    console.error("dlzmod: settings: staged settings not applied:", e && e.message);
    return "failed";
  }
}

// a staged load, applied when this boot is not the one that staged it (a restart of the server alone
// in the same boot must not apply it: the screen says to switch off and on). "none": no stage;
// "waiting": same boot; "applied"; "failed": the stage removed. Every step can be repeated after a
// power cut, and the stage goes last. A stage.tmp is always a load cut off while it was prepared
function DLZMOD_settingsApply(p) {
  const fs = require("fs");
  const stage = p.stage + "/stage";
  fs.rmSync(p.stage + "/stage.tmp", { recursive: true, force: true });
  if (!fs.existsSync(stage)) return "none";
  try {
    const now = DLZMOD_settingsBootId(p);
    if (!now) return "waiting";
    const was = fs.readFileSync(stage + "/bootid", "utf8").trim();
    if (!was) throw new Error("the stage has no boot id");
    if (was === now) {
      console.log("dlzmod: settings: the staged settings wait for the next start");
      return "waiting";
    }
    // an update or Go Back in between: the staged state is the other version's
    if (fs.readFileSync(stage + "/mod", "utf8").trim() !== DLZMOD_settingsModName(p.mod)) throw new Error("staged by another version of the mod");
    DLZMOD_settingsPlace(p, stage, now);
    return "applied";
  } catch (e) {
    DLZMOD_settingsFailed(p, stage, e);
    return "failed";
  }
}

// the stage's presets and state in place, then the stage removed. Renames on one partition: no room is
// needed and nothing is copied, so the start stays short however many presets there are
function DLZMOD_settingsPlace(p, stage, now) {
  const fs = require("fs");
  // the state still in the stage: the mixer's own one is not replaced yet, and is kept until the screen
  // has come up with the new one (DLZMOD_settingsTrial)
  if (fs.existsSync(stage + "/state.json")) {
    DLZMOD_writeDurable(p.stage + "/tried", now + "\n", 0o644);
    DLZMOD_writeDurable(p.stage + "/before.json", fs.readFileSync(p.state), 0o644);
  }
  let presets = 0;
  for (const k of DLZMOD_settingsKinds()) presets += DLZMOD_settingsMoveDir(stage + "/presets/" + k, p.presets + "/" + k, /\.json$/);
  console.log("dlzmod: settings: " + presets + " presets in place");
  if (fs.existsSync(stage + "/state.json")) {
    fs.renameSync(stage + "/state.json", p.state);
    DLZMOD_syncDir(require("path").dirname(p.state));
    console.log("dlzmod: settings: state in place");
  }
  // the state is in: what is left of the stage is tried again at the next start, and is no failed load
  try {
    fs.rmSync(stage, { recursive: true, force: true });
    DLZMOD_syncDir(p.stage);
    console.log("dlzmod: settings: stage removed, loaded");
  } catch (e) {
    console.error("dlzmod: settings: loaded, the stage not removed:", e.message);
  }
}

// every plain file of src whose name matches moved into dest (made when missing); the stage's files are
// flushed already. Returns how many. A name that a settings file could not have held is not moved
function DLZMOD_settingsMoveDir(src, dest, re) {
  const fs = require("fs");
  if (!fs.existsSync(src)) return 0;
  fs.mkdirSync(dest, { recursive: true });
  let n = 0;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (!e.isFile() || !re.test(e.name) || !DLZMOD_settingsLeafOk(e.name)) continue;
    fs.renameSync(src + "/" + e.name, dest + "/" + e.name);
    n++;
  }
  DLZMOD_syncDir(dest);
  return n;
}

// the stage that could not be applied, removed: kept, it would hold up to the upload's size on the
// system partition, and a full one fails stock's own saves. Stock goes on with the settings it has
function DLZMOD_settingsFailed(p, stage, e) {
  const fs = require("fs");
  console.error("dlzmod: settings: the staged settings were not applied, the mixer's own are kept:", e.message);
  try {
    // no trial: the mixer's own state was not replaced
    fs.rmSync(p.stage + "/before.json", { force: true });
    fs.rmSync(stage, { recursive: true, force: true });
    DLZMOD_syncDir(p.stage);
  } catch (err) {
    console.error("dlzmod: settings: the stage not removed:", err.message);
  }
  DLZMOD_settingsNote(p, "The settings could not be loaded.\nThe mixer kept its own.");
}

// loaded settings are on trial until the mixer's own screen has loaded with them (DLZMOD_settingsReached):
// values that stop the screen would come back at every start, and Factory Reset needs a screen. Two starts
// without it, and the third puts the settings from before the load back. tried: the boot ids so far
function DLZMOD_settingsTrial(p) {
  const fs = require("fs");
  if (!fs.existsSync(p.stage + "/before.json")) return "none";
  const now = DLZMOD_settingsBootId(p);
  const tried = fs.readFileSync(p.stage + "/tried", "utf8").split("\n").filter(Boolean);
  if (!now || tried.includes(now)) return "none";
  if (tried.length < 2) {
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
// the start is said once. Never throws
function DLZMOD_settingsReached(send, p = DLZMOD_settingsPaths()) {
  const fs = require("fs");
  try {
    if (fs.existsSync(p.stage + "/note")) {
      const text = fs.readFileSync(p.stage + "/note", "utf8");
      fs.unlinkSync(p.stage + "/note");
      send({ cmd: "DLZMOD_SETTINGS_RESULT", id: 0, data: { ok: false, text: text } });
    }
    if (!fs.existsSync(p.stage + "/before.json")) return;
    fs.unlinkSync(p.stage + "/before.json");
    DLZMOD_syncDir(p.stage);
    console.log("dlzmod: settings: the screen loaded with the loaded settings");
  } catch (e) {
    console.error("dlzmod: settings: the start with the loaded settings not noted:", e.message);
  }
}

// whether a load waits for the next start: Install and Go Back wait for it then (DLZMOD_updateApprove,
// DLZMOD_updateRevert), else its older state would land on the other version
function DLZMOD_settingsWaiting(p = DLZMOD_settingsPaths()) {
  return require("fs").existsSync(p.stage + "/stage");
}

// Factory Reset (patch.py): a load that waits for the next start would undo it. Never throws
function DLZMOD_settingsForget(p = DLZMOD_settingsPaths()) {
  const fs = require("fs");
  try {
    if (!DLZMOD_settingsWaiting(p)) return;
    fs.rmSync(p.stage + "/stage", { recursive: true, force: true });
    DLZMOD_syncDir(p.stage);
    console.log("dlzmod: settings: the waiting load dropped by the factory reset");
  } catch (e) {
    console.error("dlzmod: settings: the waiting load not dropped:", e.message);
  }
}
