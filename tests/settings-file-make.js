// The settings file (Download Settings, #384) as a released version writes it, for the tests that load
// it with the current code (install/server-mod/tests/settingsold.js): that version's own server mod,
// taken from git, its real download run on a small invented mixer. Both models, into
// tests/fixtures/settings-files/; the same bytes every time.
//   node tests/settings-file-make.js v0.9.0           from the tag v0.9.0
//   node tests/settings-file-make.js v0.9.1 <commit>  from a commit, for a version without a tag here
// Everything in the mixer is made up here: nothing of Mackie's, nothing of this PC's.
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { modText } = require("./mod-parts.js");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(__dirname, "fixtures", "settings-files");
const WHEN = Date.UTC(2026, 0, 1, 12, 0, 0);
const NAMES = { mixerName: "test-studio", btName: "Test Studio", timezone: "Europe/Amsterdam" };

// what the invented mixer has set. The last three lines are what a load must not take: the lock PIN and
// version (the download leaves them out), the session's own, what goes on now, and a key no version has
const STATE = {
  "i.0.name": "Host", "i.1.name": "Guest", "i.0.gain": 0.35, "i.0.mute": 1, "i.0.phantom": 0, "i.0.colorhex": "#00aa55",
  bank: 0, "bank.temp": -1, "settings.rec.autoDucking": 1, "settings.rec.onetap": 1,
  "B.0.0.file": "sd:/Recorded_Samples/Blip.wav", "B.0.0.name": "Blip", "B.0.0.ok": 1, "B.0.0.state": 2, "B.0.0.mode": 0,
  "dlzmod.theme": 2, "dlzmod.meterMode": 1, "dlzmod.hideHeader": 1, "dlzmod.recDate": 1, "dlzmod.updateAuto": 0,
  "dlzmod.sleepAfter": 15, "dlzmod.button": 0.5, "dlzmod.lim.bypass": 0, "dlzmod.lim.thresh": -6,
  "dlzmod.duck.depth": 0.4, "dlzmod.link.0": 1, "dlzmod.link.1": 1,
  lock: "7351", version: "test-version",
  "dlzmod.sleep": 1, "dlzmod.rta": 3, "dlzmod.updateSeen": "v0.0.1", "i.0.mix": 0.7, recState: 0,
  "dlzmod.notAKey": 5,
};

// a WAV of eight made-up samples
function sound() {
  const data = Buffer.from([0, 0, 0, 16, 0, 32, 0, 16, 0, 0, 0, 240, 0, 224, 0, 240]);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(48000, 24);
  head.writeUInt32LE(96000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

// a file of the invented mixer, its time fixed: the tar carries it
function put(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  fs.utimesSync(file, WHEN / 1000, WHEN / 1000);
}

// the invented mixer's files under dir, with one preset of each kind that version has
function mixer(dir, version, model, kinds) {
  const at = (f) => path.join(dir, f);
  put(at("state.json"), JSON.stringify(STATE, null, 2));
  for (const k of kinds) {
    const preset = k === "snaps" ? { "i.0.gain": 0.5, "dlzmod.theme": 1 } : { gain: 0.5 };
    put(at("presets/" + k + "/Test " + k + ".json"), JSON.stringify(preset));
  }
  put(at("sd/Recorded_Samples/Blip.wav"), sound());
  put(at("update/installed"), version + "\n");
  put(at("bt-name"), NAMES.btName);
  put(at("zoneinfo/" + NAMES.timezone), "TZif");
  put(at("timezone"), NAMES.timezone + "\n");
  if (model === "xs") put(at("dlzlite"), "");
}

// that version's server mod, loaded as server.js has it, with a clock that stands still
function load(ref, dir) {
  const git = (file) => execFileSync("git", ["show", ref + ":install/server-mod/" + file], { cwd: ROOT, maxBuffer: 16 << 20 });
  const src = path.join(dir, "server-mod");
  const list = git("parts.txt");
  put(path.join(src, "parts.txt"), list);
  for (const line of list.toString().split("\n")) {
    const name = line.replace(/#.*/, "").trim();
    if (name) put(path.join(src, name), git(name));
  }
  const ctx = vm.createContext({ require, process, Buffer, URL, setTimeout, clearTimeout, setImmediate, setInterval,
    clearInterval, console: { log() {}, error: console.error } });
  vm.runInContext(`Date = class extends Date {
    constructor(...a) { super(...(a.length ? a : [${WHEN}])); }
    static now() { return ${WHEN}; }
  };`, ctx);
  vm.runInContext(modText(src), ctx);
  return ctx;
}

// the places the mod reads of the mixer, turned to the invented one
function point(ctx, dir, model) {
  const at = (f) => path.join(dir, f);
  const real = {};
  for (const n of ["DLZMOD_hostPaths", "DLZMOD_btPaths", "DLZMOD_tzPaths", "DLZMOD_settingsModName"]) {
    if (typeof ctx[n] !== "function") throw new Error(n + " is not in this version: adjust " + path.basename(__filename));
    real[n] = ctx[n];
  }
  ctx.DLZMOD_hostPaths = () => real.DLZMOD_hostPaths({ hostname: () => NAMES.mixerName });
  ctx.DLZMOD_btPaths = () => real.DLZMOD_btPaths({ btName: at("bt-name"), liteFile: at("dlzlite") });
  ctx.DLZMOD_tzPaths = () => real.DLZMOD_tzPaths({ zoneinfo: at("zoneinfo"), localtime: at("localtime"), timezone: at("timezone") });
  ctx.DLZMOD_settingsModName = () => real.DLZMOD_settingsModName(at("update"));
  ctx.getDataKey = () => undefined;
  ctx.isDLZLite = model === "xs";
}

// what the download sends a browser
function download(ctx, dir) {
  const chunks = [];
  const res = Object.assign(new (require("events"))(), { headersSent: false, destroyed: false });
  return new Promise((resolve, reject) => {
    res.writeHead = (status) => {
      res.headersSent = true;
      if (status !== 200) reject(new Error("the download answered " + status));
    };
    res.write = (b) => chunks.push(Buffer.from(b)) > 0;
    res.destroy = () => reject(new Error("the download broke off"));
    res.end = (b) => {
      if (b) chunks.push(Buffer.from(b));
      resolve(Buffer.concat(chunks));
    };
    ctx.DLZMOD_settingsDownload({ method: "GET" }, res, [path.join(dir, "sd"), "-"],
      ctx.DLZMOD_settingsPaths({ state: path.join(dir, "state.json"), presets: path.join(dir, "presets") }));
  });
}

async function make(version, ref, model) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzsettingsfile-"));
  try {
    const ctx = load(ref, dir);
    mixer(dir, version, model, ctx.DLZMOD_settingsKinds());
    point(ctx, dir, model);
    const tar = await download(ctx, dir);
    // a place of the mixer's that was not turned to the invented one would put this PC's into the file
    for (const want of [...Object.values(NAMES), version, "dlzmod-pad:Blip.wav"]) {
      if (!tar.includes('"' + want + '"')) throw new Error("not in the " + model + " file: " + want);
    }
    const file = path.join(OUT, version + "-" + model + ".tar");
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(file, tar);
    console.log(path.relative(ROOT, file).replace(/\\/g, "/") + " " + tar.length + " bytes, from " + ref);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const [version, ref = version] = process.argv.slice(2);
  if (!/^v\d+\.\d+\.\d+$/.test(version || "")) {
    throw new Error("usage: node tests/settings-file-make.js vX.Y.Z [commit]");
  }
  for (const model of ["xs", "full"]) await make(version, ref, model);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
