// Tests for what the parts do at the server's start and with the mixer's own files, with stand-ins for port 89, GitHub and the backlight
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ctx, test, REAL, plain, tick, sleepBacklight0, sleepRig, sleepDone } = require("./harness");
const { DLZMOD_net: net } = ctx;

// What the server mod does at its start and with the mixer's own files, with stand-ins for what
// would bind port 89, reach GitHub or write the backlight
const logsTo = (errs) => {
  const err = ctx.console.error;
  ctx.console.error = (...a) => errs.push(a.join(" "));
  return () => (ctx.console.error = err);
};
// node's own modules as the mod requires them, one swapped for a stand-in; returns the undo
const swapModule = (name, stand) => {
  const req = ctx.require;
  ctx.require = (m) => (m === name ? stand : req(m));
  return () => (ctx.require = req);
};

test("paths on the card: the pairing state where an update keeps it, the clock's source in RAM", () => {
  // both are read by cards already out there: a rename needs a migration
  assert.strictEqual(REAL.pairDir(), "/var/lib/dlzmod-remote");
  assert.strictEqual(REAL.clockFile(), "/run/dlzmod-clock-how", "a tmpfs: gone at a power-off, kept over a restart");
});

test("diagnostic logging's count: this boot's id (none without /proc) and the kernel's uptime", () => {
  const a = REAL.diagSys(), b = REAL.diagSys();
  if (fs.existsSync("/proc/sys/kernel/random/boot_id")) assert.match(a.boot, /^[0-9a-f-]{36}$/);
  else assert.strictEqual(a.boot, "", "the PC sandbox: one boot");
  assert.strictEqual(b.boot, a.boot, "the same boot");
  assert.ok(Math.abs(a.up - os.uptime() * 1000) < 5000, "uptime in ms: " + a.up);
  assert.ok(b.up >= a.up, "never back");
});

test("time zone: a link that cannot be made throws, leaves nothing (the Network / Time tab says it did not work)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlztz-"));
  const zone = path.join(dir, "zoneinfo", "Europe", "Amsterdam");
  assert.throws(() => ctx.DLZMOD_tzLink(zone, path.join(dir, "etc", "localtime")));
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});

test("run: a program that cannot start answers with its error, never rejects (the hub must not crash)", async () => {
  const missing = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dlzrun-")), "no-such-program");
  const r = await REAL.run(missing, ["x"], "input to a program that is not there", 5000);
  assert.deepStrictEqual([r.ok, typeof r.out, typeof r.err], [false, "string", "string"]);
  assert.ok(r.err.length > 0, "says why");
  // where the mixer's chrt and nice are (Linux), a program runs under them with its input
  if (fs.existsSync("/usr/bin/chrt") && fs.existsSync("/usr/bin/nice")) {
    const ok = await REAL.run(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"], "hello", 5000);
    assert.deepStrictEqual([ok.ok, ok.out], [true, "hello"], ok.err);
  }
});

test("port 89: the screen's connection on loopback only, IPv4 and IPv6; no IPv6 only logs", () => {
  const listens = [], v6 = [], errs = [];
  const server = { listen: (...a) => listens.push(["server", ...a]) };
  const net = { createServer: () => {
    const s = { h: {}, on(ev, f) {
      this.h[ev] = f;
      return this;
    }, listen: (...a) => listens.push(["v6", ...a]) };
    v6.push(s);
    return s;
  } };
  const undo = [swapModule("net", net), logsTo(errs)];
  try {
    const onConnection = () => {};
    ctx.DLZMOD_listen89(server, onConnection);
    assert.deepStrictEqual(listens, [["server", 89, "127.0.0.1"], ["v6", 89, "::1"]], "never every interface");
    assert.strictEqual(v6.length, 1);
    assert.strictEqual(v6[0].h.connection, onConnection, "the ::1 side serves the screen as stock's port 89 does");
    v6[0].h.error(new Error("listen EADDRNOTAVAIL: address not available ::1:89"));
    assert.deepStrictEqual(errs, ["dlzmod: port 89 on ::1: listen EADDRNOTAVAIL: address not available ::1:89"]);
  } finally {
    undo.forEach((f) => f());
  }
});

test("release: only GitHub's own hosts are asked, also after a redirect to its download host", async () => {
  assert.deepStrictEqual(plain(ctx.DLZMOD_relHosts()),
    ["api.github.com", "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"]);
  const asked = [];
  const answers = {
    "api.github.com": { statusCode: 302, headers: { location: "https://release-assets.githubusercontent.com/a" } },
    "release-assets.githubusercontent.com": { statusCode: 200, headers: {} },
    "github.com": { statusCode: 301, headers: { location: "/elsewhere-on-github" } },
    "objects.githubusercontent.com": { statusCode: 302, headers: { location: "https://evil.example/x" } },
  };
  const https = { get(u, o, cb) {
    asked.push(u.hostname + u.pathname);
    const res = Object.assign({ resume() {} }, answers[u.hostname]);
    if (u.pathname === "/elsewhere-on-github") res.statusCode = 200;
    setImmediate(() => cb(res));
    return { on() {}, destroy() {} };
  } };
  const get = ctx.DLZMOD_relGet, undo = swapModule("https", https);
  ctx.DLZMOD_relGet = REAL.relGet;
  try {
    assert.strictEqual((await ctx.DLZMOD_relGet("https://api.github.com/repos/x")).statusCode, 200);
    assert.strictEqual((await ctx.DLZMOD_relGet("https://github.com/x")).statusCode, 200, "a relative redirect");
    assert.deepStrictEqual(asked, ["api.github.com/repos/x", "release-assets.githubusercontent.com/a", "github.com/x",
      "github.com/elsewhere-on-github"]);
    asked.length = 0;
    await assert.rejects(ctx.DLZMOD_relGet("https://objects.githubusercontent.com/y"),
      /not one of GitHub's addresses: evil\.example/);
    assert.deepStrictEqual(asked, ["objects.githubusercontent.com/y"], "the other host never asked");
  } finally {
    ctx.DLZMOD_relGet = get;
    undo();
  }
});

test("update check by itself: one timer however often started, the last card kept; a failed check logs", async () => {
  const s = ctx.DLZMOD_relState, keep = { tick: ctx.DLZMOD_releaseTick, root: s.root, usb: s.usb }, errs = [];
  let n = 0;
  ctx.DLZMOD_releaseTick = () => (n++, Promise.reject(new Error("no network")));
  const undo = logsTo(errs);
  try {
    const root = () => "/tmp/mnt/mmcblk0p3", usb = () => ["/tmp/mnt/sda1"];
    ctx.DLZMOD_releaseWatch(() => "/tmp/mnt/old", 15);
    const timer = s.timer, net = s.netTimer;
    ctx.DLZMOD_releaseWatch(root, 15, usb);
    assert.ok(timer && net, "the check and the network's watch");
    assert.deepStrictEqual([s.timer, s.netTimer], [timer, net], "one of each");
    assert.deepStrictEqual([s.root, s.usb], [root, usb], "Download writes to the card of the last start");
    await tick(80);
    assert.ok(n >= 2, "checked every period: " + n);
    assert.ok(errs.length >= 2 && errs.every((e) => e === "dlzmod: update check: no network"), errs.join("; "));
  } finally {
    clearInterval(s.timer);
    clearInterval(s.netTimer);
    Object.assign(s, { timer: null, netTimer: null, root: keep.root, usb: keep.usb });
    ctx.DLZMOD_releaseTick = keep.tick;
    undo();
  }
});

test("sleep: the backlight's switch, 4 off and 0 on; a write that fails only logs", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzbl-")), keep = ctx.DLZMOD_SLEEP_BL, errs = [];
  const undo = logsTo(errs);
  try {
    ctx.DLZMOD_SLEEP_BL = path.join(dir, "bl_power");
    sleepBacklight0(true);
    assert.strictEqual(fs.readFileSync(ctx.DLZMOD_SLEEP_BL, "utf8"), "4");
    sleepBacklight0(false);
    assert.strictEqual(fs.readFileSync(ctx.DLZMOD_SLEEP_BL, "utf8"), "0");
    ctx.DLZMOD_SLEEP_BL = path.join(dir, "no-backlight", "bl_power");
    sleepBacklight0(true);
    assert.strictEqual(errs.length, 1);
    assert.match(errs[0], /^dlzmod: sleep: backlight: .*ENOENT/);
  } finally {
    ctx.DLZMOD_SLEEP_BL = keep;
    undo();
  }
});

test("sleep: at the server's start the screen lit, the idle check right away and every period; a throw logs", async () => {
  const r = sleepRig(), keep = ctx.DLZMOD_sleepTick, errs = [];
  let n = 0;
  ctx.DLZMOD_sleepTick = () => {
    if (++n === 2) throw new Error("hub not ready");
  };
  const undo = logsTo(errs);
  try {
    ctx.DLZMOD_sleepStart(10);
    assert.deepStrictEqual(r.bl, [0], "lit: a server that ended while asleep left it dark");
    await r.flush();
    assert.strictEqual(n, 1, "checked right away, without waiting a period");
    await tick(80);
    assert.ok(n >= 3, "every period, also after a check that threw: " + n);
    assert.deepStrictEqual(errs, ["dlzmod: sleep: hub not ready"]);
    ctx.DLZMOD_sleepStart(60000);
    await r.flush();
    const now = n;
    await tick(40);
    assert.strictEqual(n, now, "started again: the old timer is gone");
  } finally {
    clearInterval(ctx.DLZMOD_sleepState().timer);
    ctx.DLZMOD_sleepTick = keep;
    undo();
    sleepDone();
  }
});

test("sleep: at the start a stored asleep goes back to awake without an error, the hub not yet listening", async () => {
  const r = sleepRig({ "dlzmod.sleep": 1 }), errs = [], sent = [];
  const keep = { get: ctx.getDataKey, set: ctx.setDataKey };
  const undo = logsTo(errs);
  // server.js: setDataKey sends through its socket server, which it makes only after the step that
  // runs DLZMOD_sleepStart has returned
  let hub = null;
  ctx.getDataKey = r.get;
  ctx.setDataKey = (k, v) => {
    r.state[k] = v;
    hub.send({ [k]: v });
  };
  try {
    await (async () => ctx.DLZMOD_sleepStart(60000))();
    hub = { send: (m) => sent.push(plain(m)) };
    await r.flush();
    assert.deepStrictEqual(errs, []);
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    assert.deepStrictEqual(sent, [{ "dlzmod.sleep": 0 }], "sent to the screens, not only stored");
  } finally {
    clearInterval(ctx.DLZMOD_sleepState().timer);
    Object.assign(ctx, { getDataKey: keep.get, setDataKey: keep.set });
    undo();
    sleepDone();
  }
});
