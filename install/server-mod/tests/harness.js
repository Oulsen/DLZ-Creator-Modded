// The server mod's tests share this: the mod loaded in a vm context the way it runs once appended to
// server.js, the stand-ins and helpers more than one feature file uses, and the test registry.
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");

// install/server-mod, where the mod's parts live, and install/, where patch.py and the other mod folders are
const MOD_DIR = path.join(__dirname, "..");
const INSTALL = path.join(MOD_DIR, "..");
const { modText } = require(path.join(INSTALL, "..", "tests", "mod-parts.js"));

// no test ever restarts the PC it runs on, whatever a change does (the mod shares this module)
const childProcess = require("child_process");
for (const name of ["execFile", "spawn", "exec"]) {
  const real = childProcess[name];
  childProcess[name] = function (file, args, ...rest) {
    const words = [file].concat(Array.isArray(args) ? args : []).join(" ");
    if (/\b(reboot|poweroff|halt|shutdown|kexec)\b/.test(words)) throw new Error("tests never restart this PC: " + words);
    return real.call(this, file, args, ...rest);
  };
}

// URL is a global of the hub's node as of every script it runs (DLZMOD_relGet needs it)
const ctx = vm.createContext({ require, process, Buffer, URL, setTimeout, clearTimeout, setImmediate, setInterval,
  clearInterval, console: { log() {}, error() {} } });
// the parts joined, as patch.py appends them; the first part's name lets tests/coverage.js tell the
// mods apart
const MOD_FILE = path.join(MOD_DIR, "dlzmod-server.js");
vm.runInContext(modText(MOD_DIR), ctx, { filename: MOD_FILE });
ctx.getDataKey = () => undefined;   // the hub's keys (server.js): none set, a test puts its own
// the mixer's own paths and uptime, swapped for stand-ins below; kept to test them as they are
const REAL = { pairDir: ctx.DLZMOD_pairDir, clockFile: ctx.DLZMOD_clockFile, diagSys: ctx.DLZMOD_diagSys,
  run: ctx.DLZMOD_run, relGet: ctx.DLZMOD_relGet };
// the pairing state (#45) in a folder of its own, never this PC's /var/lib; pairIn() gives a test a fresh one
const pairIn = (name) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzpair-" + name + "-"));
  ctx.DLZMOD_pairDir = () => dir;
  return dir;
};
pairIn("start");
// how the clock was set (#208) in a file of its own, never this PC's /run; clockReset() removes it
const CLOCK_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dlzclock-")), "dlzmod-clock-how");
ctx.DLZMOD_clockFile = () => CLOCK_FILE;
ctx.DLZMOD_DEVICES_SAVE_MS = 1e9;   // a save meant for later must not come in the middle of another test
const NAME = (n) => new RegExp("^REC_" + n + "_[a-z]{2,10}$");
const files = (o) => (name) => o[name] || "";
const plain = (o) => o && JSON.parse(JSON.stringify(o));   // objects from the vm context
// what faderlink was sent, without #331's button level (sent at every connect too)
const noButton = (sent) => sent.filter((m) => !("settings.brightness.button" in m));

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const SUM_A = "a".repeat(64), SUM_B = "b".repeat(64);
const pendingDir = (sum = SUM_A, version = "v0.2.0 (dev-c0e3084)") => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzupd-"));
  fs.writeFileSync(path.join(dir, "installed"), "v0.1.0\n");
  fs.writeFileSync(path.join(dir, "shown"), "v0.1.0\n");
  fs.writeFileSync(path.join(dir, "pending"), sum + " " + version + "\n");
  return dir;
};
const SCAN = " :Studio 5G:82:WPA2\n :Studio 5G:61:WPA2\n*:Home\\:Net:74:WPA2 WPA3\n :Cafe:51:\n" +
  " ::30:WPA2\n :Office:40:WPA2 802.1X\n :New:35:WPA3\n";
let fakeNets = 0;
function fakeNet(o = {}) {
  const calls = [];
  const links = { key: "fake " + fakeNets++, wireless: !o.nostick };   // its own: no status kept from another fake
  const run = async (file, args, input, timeout) => {
    calls.push({ file, args: [...args], input, timeout });
    const a = args.join(" ");
    if (/device status$/.test(a)) return { ok: true, out: "eth0:ethernet:unavailable\n" + (o.nostick ? "" : "wlan0:wifi:" + (o.state || "connected") + "\n"), err: "" };
    if (/wifi list/.test(a)) return { ok: !o.scanFails, out: o.scanFails ? "" : SCAN, err: "" };
    if (/IP4.ADDRESS/.test(a)) return { ok: true, out: "192.168.1.42/24\n", err: "" };
    if (/connection up/.test(a)) return o.wrong ? { ok: false, out: "", err: "Error: Connection activation failed: Secrets were required, but not provided." } : { ok: true, out: "", err: "" };
    if (a === "is-active ssh") return { ok: !!o.ssh, out: o.ssh ? "active\n" : "inactive\n", err: "" };
    if (o.fail && file.endsWith(o.fail)) return { ok: false, out: "", err: "failed" };
    return { ok: true, out: "", err: "" };
  };
  // Diagnostic Logging's marker (#302) in a folder of its own, never this PC's /var/lib
  // the mixer's name (#17) from a fake, its hosts file and model marker in a folder of its own
  const hd = tmpDir("host");
  fs.writeFileSync(path.join(hd, "hosts"), o.hosts === undefined ? HOSTS_XS : o.hosts);
  if (o.xs !== false) fs.writeFileSync(path.join(hd, "dlzlite"), "");
  return { run, calls, links: () => links, diagFile: o.diagFile || path.join(tmpDir("diag"), "lib", "diag-on"),
    hostsFile: path.join(hd, "hosts"), liteFile: path.join(hd, "dlzlite"), hostname: o.hostname || (() => o.host || "mackie-dlz-creator-xs") };
}
// faderlink's /etc/hosts of the XS (the name on the 127.0.1.1 line and the ::1 line)
const HOSTS_XS = "127.0.0.1   localhost\n127.0.1.1   mackie-dlz-creator-xs\n::1         localhost mackie-dlz-creator-xs ip6-localhost ip6-loopback\nfe00::0     ip6-localnet\n";
const tmpDir = (name) => fs.mkdtempSync(path.join(os.tmpdir(), "dlznet-" + name + "-"));
// the device's own screen (server.js stamps its connection's send, see patch.py); remote: a browser on the LAN
const local = (fn) => Object.assign(fn, { dlzmodLocal: true });
const sendTo = (sent) => local((m) => sent.push(plain(m)));
const remoteTo = (sent) => (m) => sent.push(plain(m));
const result = (sent) => sent.filter((m) => m.cmd === "DLZMOD_NET_RESULT").map((m) => m.data);
const HANDLERS = Object.fromEntries(["MEDIA_DELETE", "MEDIA_RENAME", "MEDIA_SWITCH_TRACK", "MEDIA_DIR", "PRESET_WRITE",
  "PRESET_READ", "PRESET_LIST", "PRESET_DELETE", "PRESET_RENAME", "SNAP_SAVE", "SNAP_LOAD", "SNAP_DELETE", "SNAP_RENAME",
  "SAMPLE_LOAD", "SAMPLE_PREVIEW_START", "FORMAT_USB", "REC_START", "DLZMOD_NET", "FACTORY_RESET", "RESET", "RESTART_GUI",
  "DLZMOD_UPDATE_APPROVE", "DLZMOD_UPDATE_RESTART", "DLZMOD_SETTINGS_LOAD"].map((c) => [c, () => {}]));
const ROOTS = ["/media/sd", "-"];
const SCREEN = local(() => {}), PHONE = () => {};
const cookie = (token) => "io=x; dlzmod_pair=" + token;
const HOST = "192.168.1.20";
// a paired device: the PIN from the screen's status, the token from the answer
const pairOne = (now = Date.now()) => pairTry(pairStatus(now).pin, now).token;
// express-like request and response for the HTTP gate
const httpReq = (address, p, o = {}) => Object.assign(new (require("events"))(), { socket: { remoteAddress: address }, path: p,
  method: o.method || "GET", headers: Object.assign({ host: HOST }, o.headers || {}), setEncoding() {}, resume() {
    this.resumed = true;
  }, destroy() {
    this.destroyed = true;
  } });
const httpRes = () => ({ status: 0, headers: {}, body: "", on() {},
  setHeader(name, value) {
    this.headers[name] = value;
  },
  writeHead(status, headers) {
    this.status = status;
    Object.assign(this.headers, headers);
  },
  end(b) {
    this.body += b || "";
  } });
const gate = (req) => {
  const res = httpRes();
  let next = false;
  remoteHttp(req, res, () => (next = true));
  return next ? "next" : res;
};
const tick = (ms) => new Promise((r) => setTimeout(r, ms));
// express-like response for DLZMOD_recHttp; done resolves at the end of the answer or at res.download
const recRes = () => {
  const res = Object.assign(new (require("events"))(), { status: 0, headers: {}, body: "", headersSent: false });
  res.done = new Promise((resolve) => {
    res.writeHead = (status, headers) => {
      res.status = status;
      res.headersSent = true;
      Object.assign(res.headers, headers);
    };
    res.end = (b) => {
      res.body += b || "";
      resolve(res);
    };
    res.download = (file, name, opts, cb) => {
      res.sent = { file, name, opts };
      res.cb = cb;
      resolve(res);
    };
    res.destroy = () => {
      res.destroyed = true;
      res.emit("close");
    };
  });
  return res;
};
const recCall = (keys, roots, p, method = "GET") => {
  ctx.getDataKey = (k) => keys[k];
  const res = recRes();
  let next = false;
  recHttp(() => roots)({ path: p, method }, res, () => (next = true));
  return next ? "next" : res.done;
};
const upMedia = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dlzup-sd-"));
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "dlzup-state-"));
  const mounts = path.join(state, "mounts");
  fs.writeFileSync(mounts, "/dev/mmcblk0p1 / ext4 rw,noatime 0 0\n/dev/mmcblk0p2 " + root.replace(/ /g, "\\040") +
    " vfat rw,relatime,fmask=0022 0 0\n");
  const remounts = [];
  ctx.DLZMOD_run = async (f, args) => (remounts.push([f].concat(args)), { ok: true, out: "", err: "" });
  ctx.getDataKey = () => undefined;
  return { root, state, mounts, remounts, dir: path.join(root, "dlzmod-update") };
};
// the rig's mount table made longer than 4 KiB with its media at the end, and fs.promises.readFile of it
// cut after the first 4 KiB, as node 18 can do with /proc/mounts; returns the undo
const longMounts = (mounts) => {
  const other = Array.from({ length: 100 }, (x, n) => "tmpfs /run/other/" + n + " tmpfs rw,nosuid,nodev 0 0\n");
  fs.writeFileSync(mounts, other.join("") + fs.readFileSync(mounts, "utf8"));
  const real = fs.promises.readFile;
  fs.promises.readFile = async (f, ...a) => {
    const all = await real(f, ...a);
    return f === mounts ? all.slice(0, 4096) : all;
  };
  return () => (fs.promises.readFile = real);
};
const ls = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);

// Clock (#13): chronyc's answer, date -s and the clock script's save, all stand-ins
const TRACK = (leap) => "C0A80101,192.168.1.1,3,1761660000.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,64.0," + leap + "\n";
const clockRun = (o = {}) => {
  const calls = [];
  const run = async (file, args) => {
    calls.push([file].concat(args));
    if (file === "/usr/bin/chronyc") return { ok: true, out: TRACK(o.leap || "Not synchronised"), err: "" };
    if (file === "/usr/bin/date") return { ok: o.date !== false, out: "", err: o.date === false ? "date: cannot set date" : "" };
    if (file === "/usr/local/sbin/dlzmod-clock") return { ok: o.save !== false, out: "", err: "" };
    return { ok: true, out: "", err: "" };
  };
  return { run, calls, sets: () => calls.filter((c) => c[0] !== "/usr/bin/chronyc") };
};
const paired = (sent) => Object.assign((m) => sent.push(plain(m)), { dlzmodPaired: true });
const clockReset = () => {
  ctx.DLZMOD_timeRun.clock = null;
  ctx.DLZMOD_timeRun.busy = false;
  fs.rmSync(CLOCK_FILE, { force: true });
};

// #20 sleep mode: a mixer's state (XS: 6 pads in bank 0, pad 2 a sleep pad when asked), faderlink
// catching what it gets, the backlight written to a list
const sleepRig = (o = {}) => {
  const state = { bank: 0, "dlzmod.controls": "", "dlzmod.sleep": 0, "settings.brightness.lit": 0.8,
    "settings.brightness.dim": 0.25, "settings.brightness.k": 0.8, "settings.brightness.pad": 0.8,
    "settings.brightness.button": 0.7, "i.0.mute": 1, "i.0.colorhex": "#ea1a5b", ...o };
  for (let n = 0; n < 6; n++) {
    state[`B.0.${n}.mode`] = 0;
    state[`B.0.${n}.colorhex`] = "#123456";
  }
  if (o.sleepPad !== false) {
    state["B.0.2.mode"] = 1;
    state["B.0.2.ctrl.mode"] = "sleep";
  }
  const r = { state, sent: [], bl: [], get: (k) => state[k], set: (k, v) => (state[k] = v) };
  // faderlink's connection: what the hub sends it lands in r.sent too
  const sio = (m) => r.sent.push(plain(m));
  sio.dlzmodLocal = true;
  sio.dlzmodSio = true;
  r.conn = { send: sio };
  ctx.DLZMOD_sleepStore = null;
  ctx.DLZMOD_ctlMapLast = null;
  ctx.DLZMOD_ctlFader = r.conn;
  ctx.DLZMOD_sleepBacklight = (off) => r.bl.push(off ? 4 : 0);
  r.cmd = (cmd, args) => ctx.DLZMOD_sleepCmd({ cmd, args }, r.conn, r.get, r.set, 1);
  r.flush = () => new Promise((res) => setImmediate(res));
  return r;
};
const sleepBacklight0 = ctx.DLZMOD_sleepBacklight;
const sleepDone = () => {
  ctx.DLZMOD_ctlFader = null;
  ctx.DLZMOD_sleepStore = null;
  ctx.DLZMOD_sleepBacklight = sleepBacklight0;
};

const { DLZMOD_pairTry: pairTry, DLZMOD_pairStatus: pairStatus, DLZMOD_remoteHttp: remoteHttp,
  DLZMOD_recHttp: recHttp } = ctx;

module.exports = { CLOCK_FILE, clockReset, clockRun, cookie, ctx, fakeNet, files, gate, HANDLERS, HOST, HOSTS_XS,
  httpReq, httpRes, INSTALL, local, longMounts, ls, modText, NAME, noButton, paired, pairIn, pairOne, pendingDir, PHONE, plain,
  REAL, recCall, recRes, remoteTo, result, ROOTS, SCAN, SCREEN, sendTo, sleepBacklight0, sleepDone, sleepRig, SUM_A,
  SUM_B, test, tests, tick, tmpDir, upMedia };
