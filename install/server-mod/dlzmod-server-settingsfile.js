// Download Settings and Load Settings: the mixer's settings as one tar, and back. Reading one is
// dlzmod-server-settingstar.js. The path of a load:
//   1. Load Settings in a browser: POST /dlzmod-settings-upload puts the file on the SD card
//      (DLZDATA/dlzmod-settings/), checks it and asks on the mixer's own screen (DLZMOD_SETTINGS_ASK)
//   2. Load on the screen (DLZMOD_SETTINGS_LOAD): the stage is built in /var/lib/dlzmod-settings/stage
//      and the names and time zone are set
//   3. the next start: DLZMOD_settingsStart (patch.py, first thing in stock's start) puts the stage in
//      place before stock reads its settings, and falls back to stock's own on any failure
// Notes: notes/mod.md, "Settings download and load".

// the upload waiting for the screen's answer ({id, file}) and a load under way
var DLZMOD_settingsState = { pending: null, loading: false };

// the files this feature reads and writes. A function, not constants: DLZMOD_settingsStart runs
// before the constants of this script are set. boot: the kernel's id of this boot
function DLZMOD_settingsPaths(o = {}) {
  return { state: o.state || "/srv/srv_data.json", presets: o.presets || "/srv/presets",
    samples: o.samples || "/srv/bankPlayer/default/loaded", stage: o.stage || "/var/lib/dlzmod-settings",
    boot: o.boot || "/proc/sys/kernel/random/boot_id" };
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

// the mixer's state with the file's values on top: a key is taken only when this mixer has it, with the
// same JSON type, and it is not excluded. So a key of the other model or another version never comes
// in, and the lock stays. Returns {state, taken, left}
function DLZMOD_settingsMerge(base, file) {
  const out = Object.assign({}, base);
  const skip = DLZMOD_settingsExcluded();
  let taken = 0, left = 0;
  for (const k of Object.keys(file)) {
    const ok = !skip.includes(k) && Object.prototype.hasOwnProperty.call(base, k) &&
      DLZMOD_settingsType(base[k]) === DLZMOD_settingsType(file[k]);
    if (ok && k !== "__proto__") {
      out[k] = file[k];
      taken++;
    } else left++;
  }
  return { state: out, taken: taken, left: left };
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

// the presets and samples to send, [{name, path}] by name: regular files only, a name and size the
// load would take back; any other is left out and logged (by its name: file names are no secret)
async function DLZMOD_settingsFiles(p, lim = DLZMOD_settingsLimits()) {
  const fsp = require("fs").promises;
  const out = [];
  const dirs = DLZMOD_settingsKinds().map((k) => ["presets/" + k + "/", p.presets + "/" + k, ".json", lim.preset])
    .concat([["samples/", p.samples, ".wav", lim.sample]]);
  for (const [prefix, dir, ext, cap] of dirs) {
    if (!(await DLZMOD_recReal(dir))) continue;
    for (const n of (await fsp.readdir(dir)).sort()) {
      if (!n.toLowerCase().endsWith(ext)) continue;
      const st = await fsp.lstat(dir + "/" + n).catch(() => null);
      if (!st || !st.isFile()) continue;
      if (!DLZMOD_settingsEntryKind(prefix + n) || st.size > cap) {
        console.log("dlzmod: settings: left out of the download: " + prefix + n);
        continue;
      }
      out.push({ name: prefix + n, path: dir + "/" + n });
    }
  }
  return out;
}

// the three small files first, and the list of the others
async function DLZMOD_settingsParts(p, now = new Date()) {
  const json = (name, v) => ({ name: name, buf: Buffer.from(JSON.stringify(v, null, 2) + "\n") });
  const made = { format: 1, mod: DLZMOD_settingsModName(), model: DLZMOD_settingsModel(), made: now.toISOString() };
  return { head: [json("dlzmod-settings.json", made), json("state.json", await DLZMOD_settingsExportState(p.state)),
    json("system.json", DLZMOD_settingsSystem())], files: await DLZMOD_settingsFiles(p) };
}

// a small file into the tar: its header, the data, the padding; false: the connection is gone
async function DLZMOD_settingsSendBuffer(res, name, buf) {
  if (!(await DLZMOD_logsWrite(res, DLZMOD_tarHeader(name, buf.length, Date.now() / 1000)))) return false;
  const pad = (512 - buf.length % 512) % 512;
  return DLZMOD_logsWrite(res, Buffer.concat([buf, Buffer.alloc(pad)]));
}

// GET /dlzmod-settings.tar (HEAD: whether it can be had now), through DLZMOD_recHttp's route, so the
// pairing and recording rules of the logs and recordings apply: a recording gets 503. The parts that can
// fail are read before the answer starts
function DLZMOD_settingsDownload(req, res, p = DLZMOD_settingsPaths()) {
  const end = (status, headers) => {
    res.writeHead(status, Object.assign({ "Cache-Control": "no-store" }, headers));
    res.end();
  };
  if (req.method !== "GET" && req.method !== "HEAD") return end(405, { Allow: "GET, HEAD" });
  if (DLZMOD_recNoRead()) return end(503, { "Retry-After": "30" });
  const head = { "Content-Type": "application/x-tar", "Content-Disposition": "attachment; filename=\"dlzmod-settings-" +
    DLZMOD_settingsModel() + "-" + DLZMOD_logsStamp(new Date()) + ".tar\"" };
  if (req.method === "HEAD") return end(200, head);
  DLZMOD_settingsParts(p).then(async (parts) => {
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

// the stage's files out of the settings file: presets and samples as they are, the merged state, and
// this boot's id, which keeps the same boot from applying it. Written into stage.tmp, every file and
// folder flushed, then one rename to stage: the next start sees all of it or none
async function DLZMOD_settingsStage(file, scan, state, p, bootId) {
  const fsp = require("fs").promises;
  const tmp = p.stage + "/stage.tmp";
  await fsp.mkdir(p.stage, { recursive: true });
  await fsp.rm(tmp, { recursive: true, force: true });
  const src = await fsp.open(file, "r");
  try {
    await fsp.mkdir(tmp);
    for (const e of scan.entries) await DLZMOD_settingsExtract(src, e, tmp + "/" + e.name);
    DLZMOD_writeDurable(tmp + "/state.json", JSON.stringify(state, null, 2), 0o644);
    DLZMOD_writeDurable(tmp + "/bootid", bootId + "\n", 0o644);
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
    for (let done = 0; done < e.size;) {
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
    ["Bluetooth name", typeof sys.btName === "string",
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
async function DLZMOD_settingsMerged(scan, p) {
  const base = JSON.parse(await require("fs").promises.readFile(p.state, "utf8"));
  if (DLZMOD_settingsType(base) !== "object") throw new Error("the saved state is not an object");
  return DLZMOD_settingsMerge(base, scan.state);
}

// a load: the file read and checked again, the stage built, the names set. Returns the text for the
// screen; throws a refusal (.refuse) or the card's error. o.paths, o.run, o.model, o.names: tests
async function DLZMOD_settingsLoadRun(root, o = {}) {
  const p = o.paths || DLZMOD_settingsPaths();
  const bootId = DLZMOD_settingsBootId(p);
  if (!bootId) throw new Error("no boot id");
  const scan = await DLZMOD_settingsScan(root + "/dlzmod-settings/settings.tar", o.model || DLZMOD_settingsModel());
  const merged = await DLZMOD_settingsMerged(scan, p);
  await DLZMOD_settingsStage(root + "/dlzmod-settings/settings.tar", scan, merged.state, p, bootId);
  console.log("dlzmod: settings: staged: " + merged.taken + " state keys, " + scan.entries.length +
    " presets and samples (" + merged.left + " state keys left out)");
  await DLZMOD_settingsNames(scan.system, o.run || DLZMOD_run, o.names);
  return "Switch the mixer off and on to load the settings.";
}

// why a screen answer {id, load} is not acted on: the text for the screen, "" when it is. A Cancel
// is only refused for who sent it and which file
function DLZMOD_settingsLoadRefused(a, send) {
  const s = DLZMOD_settingsState;
  if (!(send && send.dlzmodLocal === true)) return "Settings can only be loaded\non the mixer's own screen.";
  if (!s.pending || a.id !== s.pending.id) return "This settings file is no longer waiting on the card.";
  if (!a.load) return "";
  if (s.loading || DLZMOD_updateWrite.running) return "Another file is being sent to the mixer.\nTry again when it has finished.";
  if (DLZMOD_recNoRead()) return "The mixer is busy with a recording.\nLoad the settings when it has finished.";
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
  const refused = DLZMOD_settingsLoadRefused(a, send);
  if (refused) return result(false, refused);
  const dir = root();
  // Cancel while another write runs: nothing is removed under it (and its one-write flag stays);
  // the file on the card waits for the next upload to replace it
  if (!a.load && (s.loading || DLZMOD_updateWrite.running)) return void (s.pending = null);
  if (!a.load) return DLZMOD_settingsDrop(dir, o);
  s.loading = true;
  try {
    const text = await DLZMOD_settingsLoadRun(dir, o);
    s.pending = null;
    await DLZMOD_settingsDrop(dir, o);
    result(true, text);
  } catch (e) {
    console.error("dlzmod: settings load:", e.message);
    result(false, e.refuse ? e.message : e.code === "ENOSPC" ? "The mixer has no room to prepare the settings.\nNothing was changed."
      : "The settings could not be prepared.\nNothing was changed.");
  } finally {
    s.loading = false;
  }
}

// the waiting file removed from the card (Cancel, or after the stage is built); never throws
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
    return DLZMOD_settingsApply(DLZMOD_settingsPaths(o));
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
    DLZMOD_settingsPlace(p, stage);
    return "applied";
  } catch (e) {
    DLZMOD_settingsFailed(p, stage, e);
    return "failed";
  }
}

// the stage's samples, presets and state in place, then the stage removed
function DLZMOD_settingsPlace(p, stage) {
  const fs = require("fs");
  const samples = DLZMOD_settingsCopyDir(stage + "/samples", p.samples, /\.wav$/i);
  let presets = 0;
  for (const k of DLZMOD_settingsKinds()) presets += DLZMOD_settingsCopyDir(stage + "/presets/" + k, p.presets + "/" + k, /\.json$/);
  console.log("dlzmod: settings: " + samples + " samples and " + presets + " presets in place");
  if (fs.existsSync(stage + "/state.json")) {
    DLZMOD_settingsCopyFile(stage + "/state.json", p.state);
    fs.unlinkSync(stage + "/state.json");
    console.log("dlzmod: settings: state in place");
  }
  fs.rmSync(stage, { recursive: true, force: true });
  DLZMOD_syncDir(p.stage);
  console.log("dlzmod: settings: stage removed, loaded");
}

// every plain file of src whose name matches into dest (made when missing): a temp file, flushed, a
// rename. Returns how many. A name that a settings file could not have held is not copied
function DLZMOD_settingsCopyDir(src, dest, re) {
  const fs = require("fs");
  if (!fs.existsSync(src)) return 0;
  fs.mkdirSync(dest, { recursive: true });
  let n = 0;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (!e.isFile() || !re.test(e.name) || !DLZMOD_settingsLeafOk(e.name)) continue;
    DLZMOD_settingsCopyFile(src + "/" + e.name, dest + "/" + e.name);
    n++;
  }
  DLZMOD_syncDir(dest);
  return n;
}

// a file into place beside its target: copied to a hidden temp file there, flushed, renamed over
function DLZMOD_settingsCopyFile(src, dest) {
  const fs = require("fs");
  const path = require("path");
  const tmp = path.dirname(dest) + "/." + path.basename(dest) + ".dlzmod-new";
  try {
    fs.copyFileSync(src, tmp);
    const fd = fs.openSync(tmp, "r+");
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, dest);
  } catch (e) {
    // a full card: the half copy goes, so stock's own saves keep their room
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

// the stage that could not be applied, removed: kept, it would hold up to the upload's size on the
// system partition, and a full one fails stock's own saves. Stock goes on with the settings it has
function DLZMOD_settingsFailed(p, stage, e) {
  const fs = require("fs");
  console.error("dlzmod: settings: the staged settings were not applied, the mixer's own are kept:", e.message);
  try {
    fs.rmSync(stage, { recursive: true, force: true });
    DLZMOD_syncDir(p.stage);
  } catch (err) {
    console.error("dlzmod: settings: the stage not removed:", err.message);
  }
}
