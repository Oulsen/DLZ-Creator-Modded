// Tests for dlzmod-server-oscnet.js and dlzmod-server-osc.js: OSC packets, the devices allowed to
// control the mixer, what each address does on both models, what goes back, the limits and the state file
const assert = require("assert");
const dgram = require("dgram");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { ctx, test, tick, tmpDir, plain, sendTo, remoteTo, paired, result, fakeNet, INSTALL, sleepRig, sleepDone } = require("./harness");
const { DLZMOD_oscRead: read, DLZMOD_oscWrite: write, DLZMOD_oscOut: out, DLZMOD_net: net } = ctx;
const inMod = (code) => vm.runInContext(code, ctx);
const MS = inMod("DLZMOD_OSC_MS"), MAX = inMod("DLZMOD_OSC_MAX");
const real = { dir: ctx.DLZMOD_oscDir, socket: ctx.DLZMOD_oscSocket, durable: ctx.DLZMOD_writeDurable };
const TABLET = "192.168.1.20", LAPTOP = "192.168.1.30", STRANGER = "192.168.1.99";
// a stand-in for Mackie's fader law: also only upward
const law = (t) => -60 + 70 * t;
const dbOf = (v) => Math.round(law(v) * 100) / 100;

// a mixer with OSC on: server.js's state and message function as stand-ins, with stock's way of taking a
// mute of a mic or player: every message is a press that flips it, whatever its value
function rig(o = {}) {
  const lite = o.lite !== false;
  const state = Object.assign({ bank: 0, lock: "", recState: 0, "i.0.mix": -200, "i.0.mute": 0, "i.0.lock": 0, "i.0.name": "Host",
    "i.1.mix": -200, "i.1.mute": 0, "p.0.mix": 0, "p.0.mute": 0, "p.1.mix": 0, "s.mix": 0, "s.mute": 0, "m.mix": 0, "m.mute": 0,
    "a.0.mix": -10, "B.0.0.active": 0 }, o.state);
  const r = { state, ran: [], sent: [], errors: [], sockets: [], pressed: {} };
  for (const k of Object.keys(state)) if (/^[ip]\.\d\.mute$/.test(k)) r.pressed[k] = !!state[k];
  const set = (k, v) => {
    state[k] = v;
    out({ [k]: v });
  };
  r.set = set;
  // a rejected answer, as an async function gives one
  const run = async (m) => {
    r.ran.push(plain(m));
    if (o.run) o.run(m);
    if ("cmd" in m) return;
    for (const [k, v] of Object.entries(m)) {
      const press = /^[ip]\.\d\.mute$/.test(k);
      if (press) r.pressed[k] = !r.pressed[k];
      set(k, press ? +r.pressed[k] : v);
    }
  };
  ctx.DLZMOD_oscSocket = () => {
    const s = Object.assign(new (require("events"))(), { closed: false, bind(port, address, done) {
      s.bound = [port, address];
      if (o.bindFails) setImmediate(() => s.emit("error", Object.assign(new Error("bind"), { code: "EADDRINUSE" })));
      else setImmediate(done);
    }, send(buf, port, ip) {
      r.sent.push([ip, port, plainMsg(buf)]);
    }, close() {
      s.closed = true;
    } });
    r.sockets.push(s);
    return s;
  };
  const dir = o.dir || tmpDir("osc");
  ctx.DLZMOD_oscDir = () => dir;
  r.dir = dir;
  r.file = path.join(dir, "state.json");
  if (o.saved !== null) fs.writeFileSync(r.file, JSON.stringify(o.saved || { on: true, port: 8000, devices: [{ ip: TABLET, port: 0 }] }));
  r.was = { get: ctx.getDataKey, lite: ctx.isDLZLite, error: ctx.console.error, log: ctx.console.log, set: ctx.setDataKey };
  Object.assign(ctx, { getDataKey: (k) => state[k], setDataKey: set, isDLZLite: lite, DLZMOD_osc: undefined });
  ctx.console.error = (...a) => r.errors.push(a.join(" "));
  ctx.console.log = (...a) => r.errors.push(a.join(" "));
  ctx.DLZMOD_oscStart(run, (t, m) => r.ran.push(["broadcast", m]), law);
  r.from = (ip, buf, port = 9000) => {
    const s = r.sockets[r.sockets.length - 1];
    if (!s.closed) s.emit("message", buf, { address: ip, port });
  };
  r.osc = (p, type, v, ip = TABLET, port) => r.from(ip, type ? write(p, type, v) : noArg(p), port);
  // what a device got for one address since the last look
  r.got = (p, ip = TABLET) => r.sent.filter((x) => x[0] === ip && x[2].path === p).map((x) => x[2].value);
  r.quiet = async () => {   // past the first full answer
    await tick(MS.send * 2);
    r.sent.length = 0;
    r.ran.length = 0;
  };
  r.end = () => {
    state.lock = "";   // or a held pad's timer stays
    ctx.DLZMOD_oscClose();
    assert.strictEqual(ctx.DLZMOD_osc.held.size, 0);
    Object.assign(ctx, { getDataKey: r.was.get, setDataKey: r.was.set, isDLZLite: r.was.lite, DLZMOD_osc: undefined,
      DLZMOD_oscDir: real.dir, DLZMOD_oscSocket: real.socket, DLZMOD_writeDurable: real.durable });
    ctx.console.error = r.was.error;
    ctx.console.log = r.was.log;
  };
  return r;
}
// a packet the mixer sent: path and value (the mixer's reader takes no strings)
function plainMsg(buf) {
  const m = plain(read(buf)[0]);
  if (m.value === null) m.value = buf.toString("utf8", buf.indexOf(",s\0\0") + 4).replace(/\0+$/, "");
  return m;
}
const pad4 = (t) => Buffer.concat([Buffer.from(t), Buffer.alloc(4 - (t.length % 4))]);
const noArg = (p) => Buffer.concat([pad4(p), pad4(",")]);
const bundle = (...parts) => Buffer.concat([pad4("#bundle"), Buffer.alloc(8), ...parts.flatMap((b) => {
  const n = Buffer.alloc(4);
  n.writeInt32BE(b.length);
  return [n, b];
})]);
// a test on a mixer with OSC on and listening
const osc = (name, o, fn) => test("osc: " + name, async () => {
  const r = rig(o);
  try {
    await tick(5);
    await fn(r);
  } finally {
    r.end();
  }
});
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 0.02, why + ": " + a + " is not " + b);

test("osc: reads and writes OSC 1.0 (padding, types, a missing type tag, bundles)", () => {
  assert.strictEqual(write("/ch/1/mute", "i", 1).toString("latin1"), "/ch/1/mute\0\0,i\0\0\0\0\0\x01");
  assert.strictEqual(write("/abc", "f", 1).toString("latin1"), "/abc\0\0\0\0,f\0\0\x3f\x80\0\0", "a full word gets four zeros");
  for (const [t, v] of [["i", 1], ["f", 0.5]]) assert.deepStrictEqual(plain(read(write("/x", t, v))), [{ path: "/x", value: v }]);
  const d = Buffer.alloc(8);
  d.writeDoubleBE(0.25);
  assert.strictEqual(read(Buffer.concat([pad4("/x"), pad4(",d"), d]))[0].value, 0.25);
  assert.strictEqual(read(Buffer.concat([pad4("/x"), pad4(",T")]))[0].value, 1);
  assert.strictEqual(read(Buffer.concat([pad4("/x"), pad4(",F")]))[0].value, 0);
  assert.strictEqual(read(noArg("/x"))[0].value, undefined);
  assert.strictEqual(read(pad4("/x"))[0].value, undefined, "old senders leave the type tag out");
  assert.strictEqual(read(write("/x", "s", "hi"))[0].value, null, "a text is no value");
  assert.deepStrictEqual(plain(read(bundle(write("/a", "i", 1), write("/b", "i", 2)))), [{ path: "/a", value: 1 }, { path: "/b", value: 2 }]);
});
test("osc: malformed packets give nothing and never throw", () => {
  const good = write("/ch/1/fader", "f", 0.5), inner = bundle(good);
  const nan = Buffer.from(good), inf = Buffer.from(good);
  nan.writeUInt32BE(0x7fc00000, nan.length - 4);
  inf.writeUInt32BE(0x7f800000, inf.length - 4);
  assert.strictEqual(read(nan)[0].value, null);
  assert.strictEqual(read(inf)[0].value, null);
  const tooMany = bundle(...Array.from({ length: MAX.messages + 1 }, () => write("/a", "i", 1)));
  const long = Buffer.concat([pad4("/a"), pad4(",i"), Buffer.alloc(MAX.packet)]);
  const badSize = Buffer.from(inner);
  badSize.writeInt32BE(-4, 16);
  const hugeSize = Buffer.from(inner);
  hugeSize.writeInt32BE(0x7ffffffc, 16);
  for (const [why, b] of Object.entries({ empty: Buffer.alloc(0), odd: good.subarray(0, 19), noSlash: pad4("abc"), noEnd: Buffer.from("/abc"),
    tooMany, long, badSize, hugeSize, nested: bundle(good, inner), cutBundle: inner.subarray(0, 20), header: pad4("#bundle"), otherHash: pad4("#x\0") })) {
    assert.deepStrictEqual(plain(read(b)), [], why);
  }
  assert.strictEqual(read(good.subarray(0, good.length - 4))[0].value, null, "the argument is missing");
  // anything at all: a fixed pseudo-random run, valid packets with bytes changed among them
  let seed = 62;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let i = 0; i < 5000; i++) {
    const b = i % 2 ? Buffer.from(rnd(2) ? good : inner) : Buffer.alloc(rnd(80));
    for (let k = 0; k < 1 + rnd(6) && b.length; k++) b[rnd(b.length)] = rnd(256);
    for (const m of read(b)) assert.ok(typeof m.path === "string" && (m.value == null || Number.isFinite(m.value)));
  }
});

test("osc: off without a state file or with a damaged one: no socket, no timer, nothing kept", async () => {
  const good = { on: true, port: 8000, devices: [{ ip: TABLET, port: 0 }] };
  const bad = ["{", "null", "[]", JSON.stringify({ on: "yes", port: 8000, devices: [] }), JSON.stringify({ ...good, port: 80 }),
    JSON.stringify({ ...good, devices: [{ ip: "tablet", port: 0 }] }), JSON.stringify({ ...good, devices: [{ ip: TABLET, port: 1 }] }),
    JSON.stringify({ ...good, devices: [good.devices[0], good.devices[0]] }), JSON.stringify({ ...good, devices: [null] }),
    JSON.stringify({ ...good, devices: Array.from({ length: 6 }, (_, i) => ({ ip: "10.0.0." + i, port: 0 })) })];
  for (const text of [null, ...bad, good]) {
    const dir = tmpDir("osc");
    if (typeof text === "string") fs.writeFileSync(path.join(dir, "state.json"), text);
    const r = rig({ dir, saved: text === good ? undefined : null });
    try {
      await tick(2);
      out({ "i.0.mix": 1 });
      assert.strictEqual(r.sockets.length, text === good ? 1 : 0, String(text));
      if (text !== good) assert.ok(!ctx.DLZMOD_osc.live && !ctx.DLZMOD_osc.paused && !ctx.DLZMOD_oscStatus().on);
      assert.strictEqual(r.errors.length, typeof text === "string" ? 1 : 0, "a damaged one is said, none is a fresh card");
    } finally {
      r.end();
    }
  }
});

osc("an unknown device changes nothing, gets nothing, and is shown; allowed it works, removed it stops", { saved: { on: true, port: 8000, devices: [] } }, async (r) => {
  r.osc("/ch/1/fader", "f", 0.5, STRANGER);
  r.osc("/refresh", "i", 1, STRANGER);
  r.from("10.0.0.9", Buffer.from("hello there!"));
  await tick(MS.send * 2);
  assert.deepStrictEqual([r.ran, r.sent], [[], []]);
  assert.deepStrictEqual(plain(ctx.DLZMOD_oscStatus().asking), [STRANGER], "only what looks like OSC");
  const sent = [];
  await net({ op: "oscAllow", ip: "192.168.1.77" }, sendTo(sent));
  assert.match(result(sent)[0].text, /not heard/, "only a device that was heard");
  sent.length = 0;
  await net({ op: "oscAllow", ip: STRANGER }, sendTo(sent));
  assert.deepStrictEqual(result(sent), [], "no popup when it worked");
  assert.deepStrictEqual(sent[0].data.osc.devices, [{ ip: STRANGER, port: 0 }]);
  assert.deepStrictEqual(sent[0].data.osc.asking, []);
  r.osc("/ch/1/fader", "f", 0.5, STRANGER);
  near(r.state["i.0.mix"], law(0.5), "it moves the fader now");
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(r.file, "utf8")).devices, [{ ip: STRANGER, port: 0 }]);
  await net({ op: "oscRemove", ip: STRANGER }, sendTo(sent));
  r.ran.length = 0;
  r.osc("/ch/1/fader", "f", 0.1, STRANGER);
  assert.deepStrictEqual(r.ran, []);
  r.sent.length = 0;
  r.set("i.0.mix", 3);
  await tick(MS.send * 2);
  assert.deepStrictEqual(r.sent, [], "no answers either");
});
osc("remembers only the newest unknown senders, for 10 minutes", {}, async (r) => {
  for (let i = 0; i < 500; i++) r.osc("/x", "i", 1, "10.0.1." + (i % 250));
  assert.strictEqual(ctx.DLZMOD_osc.asking.size, MAX.asking);
  assert.strictEqual(ctx.DLZMOD_oscStatus().asking[0], "10.0.1.249");
  assert.deepStrictEqual(plain(ctx.DLZMOD_oscStatus(ctx.DLZMOD_monoNow() + 600001).asking), []);
});

for (const [model, lite, strips] of [
  ["XS", true, { 1: "i.0", 2: "i.1", 3: "p.0", 5: "p.1", 9: "v.0", 11: "v.1" }],
  ["full-size", false, { 1: "i.0", 2: "i.1", 3: "i.2", 4: "i.3", 5: "p.0", 7: "p.1", 9: "p.2" }]]) {
  osc("the addresses of the " + model, { lite }, async (r) => {
    await r.quiet();
    for (const [n, ch] of Object.entries(strips)) {
      for (const [what, v, want] of [["fader", 1, 10], ["solo", 1, 1], ["mute", 1, 1]]) {
        r.osc("/ch/" + n + "/" + what, "f", v);
        await tick(MS.apply + 5);
        assert.strictEqual(r.state[ch + "." + (what === "fader" ? "mix" : what)], want, "/ch/" + n + "/" + what);
      }
    }
    const paths = [...ctx.DLZMOD_osc.live.paths.keys()];
    const chans = Object.keys(strips).flatMap((n) => ["fader", "mute", "solo", "name"].map((w) => "/ch/" + n + "/" + w));
    const phones = (lite ? [1, 2] : [1, 2, 3, 4]).map((n) => "/phones/" + n + "/level");
    assert.deepStrictEqual(paths.sort(), [...chans, ...phones, "/pads/fader", "/pads/mute", "/pads/solo", "/pads/stop", "/main/fader",
      "/main/mute", ...[1, 2, 3, 4, 5, 6].map((n) => "/pad/" + n), "/record", "/record/pause", "/refresh"].sort(), "and nothing else");
  });
}
osc("the pads channel, the main mix and the headphones", {}, async (r) => {
  r.osc("/pads/fader", "f", 0);
  r.osc("/main/fader", "f", 0.5);
  r.osc("/phones/2/level", "f", 1);
  r.osc("/pads/mute", "i", 1);
  r.osc("/main/mute", "i", 1);
  await tick(MS.apply * 2);
  assert.deepStrictEqual([r.state["s.mix"], dbOf(0.5), r.state["a.1.mix"], r.state["s.mute"], r.state["m.mute"]], [-200, r.state["m.mix"], 10, 1, 1]);
});
osc("nothing outside the list: wildcards, other keys, names, settings", {}, async (r) => {
  await r.quiet();
  for (const p of ["/ch/*/mute", "/ch/[1-9]/mute", "/ch/{1,2}/mute", "/*", "//mute", "/lock", "/i.0.mix", "/ch/1/gain", "/ch/6/mute", "/ch/1/phantom",
    "/__proto__", "/constructor", "/ch/1/mute/", "/CH/1/MUTE", "/pad/7", "/pad/0", "/main/solo", "/snapshot"]) r.osc(p, "i", 1);
  r.osc("/ch/1/name", "s", "New");
  r.osc("/ch/1/name", "i", 5);
  r.osc("/ch/1/mute", "s", "1");
  await tick(MS.send * 2);
  assert.deepStrictEqual(r.ran, []);
});
osc("a level outside 0 to 1 is dropped, not taken as full", {}, async (r) => {
  for (const v of [75, 1.01, -0.5, 1e30]) r.osc("/ch/1/fader", "f", v);
  await tick(MS.apply * 2);
  assert.deepStrictEqual(r.ran, []);
});

osc("mute: a value it already has is no press; a different one is exactly one", {}, async (r) => {
  await r.quiet();
  const say = (v) => r.osc("/ch/1/mute", "i", v);
  say(0);
  assert.deepStrictEqual(r.ran, []);
  say(1);
  say(1);
  say(1);
  assert.deepStrictEqual([r.ran, r.state["i.0.mute"]], [[{ "i.0.mute": 1 }], 1]);
  say(0);
  say(0);
  assert.deepStrictEqual([r.ran.length, r.state["i.0.mute"]], [2, 0]);
});
osc("mute: right at the first message after a snapshot changed it without counting", {}, async (r) => {
  r.set("i.0.mute", 1);   // as a snapshot: the state, not the button's count
  r.osc("/ch/1/mute", "i", 0);
  assert.strictEqual(r.state["i.0.mute"], 0);
});
osc("mute: one that a pad holds is left alone, and the device is told so", { state: { "i.0.mute": 1, "i.0.lock": 1 } }, async (r) => {
  r.osc("/ch/1/fader", "f", 0);
  await r.quiet();
  r.osc("/ch/1/mute", "i", 0);
  await tick(MS.send * 2);
  assert.deepStrictEqual([r.ran, r.got("/ch/1/mute")], [[], [1]]);
});

osc("a fast fader: only the newest values go in, at most 40 a second, and the last one counts", {}, async (r) => {
  await r.quiet();
  const t0 = Date.now();
  let n = 0;
  while (Date.now() - t0 < 200) {
    r.osc("/ch/1/fader", "f", (n % 50) / 100);
    if (n++ % 5 === 0) await tick(1);
    if (n > 400) break;
  }
  r.osc("/ch/1/fader", "f", 0.77);
  await tick(MS.apply * 3);
  near(r.state["i.0.mix"], law(0.77), "the last");
  assert.ok(r.ran.length <= (Date.now() - t0) / MS.apply + 2, r.ran.length + " of " + n);
  await tick(MS.send * 2);
  assert.deepStrictEqual(r.got("/ch/1/fader"), [], "its own moves are not sent back");
});
osc("changes on the mixer go to every device that lacks them, 20 a second at most, the latest value", {
  saved: { on: true, port: 8000, devices: [{ ip: TABLET, port: 0 }, { ip: LAPTOP, port: 7001 }] } }, async (r) => {
  r.osc("/ch/1/fader", "f", 0);
  await r.quiet();
  const t0 = Date.now();
  let last = 0;
  while (Date.now() - t0 < 300) {
    r.set("i.0.mix", dbOf(last = 0.2 + (Date.now() - t0) / 1000));
    await tick(2);
  }
  await tick(MS.send * 2);
  for (const ip of [TABLET, LAPTOP]) {
    const got = r.got("/ch/1/fader", ip);
    assert.ok(got.length >= 3 && got.length <= (Date.now() - t0) / MS.send + 1, ip + ": " + got.length);
    near(got[got.length - 1], last, "the latest");
  }
  r.sent.length = 0;
  r.osc("/ch/1/fader", "f", 0.9);
  await tick(MS.send * 2);
  assert.deepStrictEqual([r.got("/ch/1/fader"), r.got("/ch/1/fader", LAPTOP).length], [[], 1], "the other device only");
  assert.deepStrictEqual([...new Set(r.sent.map((x) => x[1]))], [7001], "to its fixed port");
});
osc("a fader that one device moves is seen by the others meanwhile, 20 a second at most, and not by itself", {
  saved: { on: true, port: 8000, devices: [{ ip: TABLET, port: 0 }, { ip: LAPTOP, port: 7001 }] } }, async (r) => {
  r.osc("/ch/1/fader", "f", 0);
  await r.quiet();
  // sent faster than levels go in, so one is always on its way when the send timer looks
  const live = ctx.DLZMOD_osc.live, t0 = Date.now();
  let last = 0, waiting = 0;
  while (Date.now() - t0 < 500) {
    r.osc("/ch/1/fader", "f", last = 0.2 + (Date.now() - t0) / 1000);
    if (live.pending.size) waiting++;
    await tick(5);
  }
  const during = r.got("/ch/1/fader", LAPTOP).length, most = (Date.now() - t0) / MS.send + 1;
  assert.ok(waiting > 5, "a stream with values waiting");
  assert.ok(during >= 4 && during <= most, during + " while it moves");
  await tick(MS.send * 3);
  near(r.got("/ch/1/fader", LAPTOP).pop(), last, "the last value");
  assert.deepStrictEqual(r.got("/ch/1/fader"), [], "nothing back under its own finger");
});
osc("two devices on one fader: neither gets the old value while its own is on its way", {
  saved: { on: true, port: 8000, devices: [{ ip: TABLET, port: 0 }, { ip: LAPTOP, port: 0 }] } }, async (r) => {
  for (const ip of [TABLET, LAPTOP]) r.osc("/ch/1/fader", "f", 0.1, ip);
  await r.quiet();
  const live = ctx.DLZMOD_osc.live;
  r.osc("/ch/1/fader", "f", 0.3);   // goes in at once, the next two wait
  r.osc("/ch/1/fader", "f", 0.4);
  r.osc("/ch/1/fader", "f", 0.5, LAPTOP);
  ctx.DLZMOD_oscFlush(live);
  assert.deepStrictEqual([r.got("/ch/1/fader"), r.got("/ch/1/fader", LAPTOP)], [[], []]);
  await tick(MS.send * 3);
  assert.strictEqual(r.got("/ch/1/fader").length, 1);
  near(r.got("/ch/1/fader")[0], 0.5, "the other's, once it is in");
  assert.deepStrictEqual(r.got("/ch/1/fader", LAPTOP), []);
});
osc("an app that sends back what it is sent does not pull the fader back or tap a pad", {}, async (r) => {
  r.osc("/refresh", "i", 1);
  await r.quiet();
  r.set("i.0.mix", dbOf(0.4));
  await tick(MS.send + 20);
  assert.strictEqual(r.got("/ch/1/fader").length, 1);
  r.set("i.0.mix", dbOf(0.6));
  r.osc("/ch/1/fader", "f", 0.4);
  await tick(MS.apply * 2);
  near(r.state["i.0.mix"], law(0.6), "the hand on the mixer wins");
  await tick(MS.send * 2);
  r.osc("/ch/1/fader", "f", 0.6);
  assert.deepStrictEqual(r.ran, [], "the value it has: nothing to do");
  r.set("B.0.0.active", 1);
  await tick(MS.send + 20);
  assert.deepStrictEqual(r.got("/pad/1"), [1]);
  r.osc("/pad/1", "i", 1);
  assert.deepStrictEqual(r.ran, []);
  await tick(MS.padEcho);
  r.osc("/pad/1", "i", 1);
  assert.strictEqual(r.ran.length, 1, "a tap a moment later is one");
});
osc("everything at the first packet, on /refresh and after a minute's silence, once a second at most", {}, async (r) => {
  r.osc("/refresh", "i", 1);
  await tick(MS.send * 2);
  const all = r.sent.length;
  assert.deepStrictEqual([r.got("/ch/1/name"), r.got("/ch/1/mute"), r.got("/record")], [["Host"], [0], [0]]);
  near(r.got("/phones/1/level")[0], 50 / 70, "a level as its position");
  r.sent.length = 0;
  for (let i = 0; i < 20; i++) r.osc("/refresh", "", 0, TABLET, 9019 - i);
  await tick(MS.send * 2);
  assert.strictEqual(r.sent.length, 0, "20 more at once: nothing new, whatever port they come from");
  const peer = ctx.DLZMOD_osc.live.peers.get(TABLET);
  peer.full -= 1000;
  r.osc("/refresh", "i", 0);   // a button let go
  await tick(MS.send * 2);
  assert.strictEqual(r.sent.length, 0);
  r.osc("/refresh", "i", 1);
  await tick(MS.send * 2);
  assert.strictEqual(r.sent.length, all);
  r.sent.length = 0;
  Object.assign(peer, { full: peer.full - 61000, at: peer.at - 61000 });
  r.osc("/nothing", "i", 1);
  await tick(MS.send * 2);
  assert.strictEqual(r.sent.length, all, "back after a minute");
  r.sent.length = 0;
  r.osc("/ch/1/mute");
  await tick(MS.send * 2);
  assert.deepStrictEqual([r.sent.length, r.got("/ch/1/mute")], [1, [0]], "an address alone asks for its value");
});

osc("pads: press and release, only a pad OSC holds; a second press without a release is a new tap", {}, async (r) => {
  await r.quiet();
  const val = () => r.ran.map((m) => [m.cmd, m.args.idx, m.args.val]);
  r.osc("/pad/2", "i", 0);
  assert.deepStrictEqual(r.ran, [], "nothing held: a pad held by hand stays held");
  r.osc("/pad/2", "f", 1);
  r.osc("/pad/2", "f", 1);
  r.osc("/pad/2", "f", 0);
  assert.deepStrictEqual(val(), [["PADPRSD", 1, 1], ["PADPRSD", 1, 0], ["PADPRSD", 1, 1], ["PADPRSD", 1, 0]]);
  r.ran.length = 0;
  r.osc("/pads/stop", "i", 1);
  r.osc("/pads/stop", "i", 0);
  assert.deepStrictEqual(r.ran, [{ cmd: "STOP_ACTIVE_PADS", id: 0 }]);
});
osc("pads: /pads/stop does not end the mute of the mixer's start; a censor pad's it does", {}, async (r) => {
  await r.quiet();
  r.state["Bleep.sample.mute"] = 9;
  r.osc("/pads/stop", "i", 1);
  assert.deepStrictEqual(r.ran, []);
  r.state["Bleep.sample.mute"] = 2;
  r.osc("/pads/stop", "i", 1);
  assert.deepStrictEqual(r.ran, [{ cmd: "STOP_ACTIVE_PADS", id: 0 }]);
});
osc("pads: let go after 30 s, when the device is removed and when OSC goes off", {}, async (r) => {
  assert.strictEqual(MS.hold, 30000);
  const last = () => r.ran[r.ran.length - 1].args;
  MS.hold = 30;
  try {
    r.osc("/pad/1", "i", 1);
    await tick(60);
    assert.deepStrictEqual(last(), { idx: 0, val: 0 });
  } finally {
    MS.hold = 30000;
  }
  r.osc("/pad/3", "i", 1);
  await net({ op: "oscRemove", ip: TABLET }, sendTo([]));
  assert.deepStrictEqual(last(), { idx: 2, val: 0 });
  ctx.DLZMOD_osc.devices = [{ ip: TABLET, port: 0 }];
  r.osc("/pad/4", "i", 1);
  await net({ op: "osc", on: false }, sendTo([]));
  assert.deepStrictEqual(last(), { idx: 3, val: 0 });
});
osc("System Lock: the pads do nothing, the rest works; a pad held meanwhile is let go later", {}, async (r) => {
  await r.quiet();
  r.osc("/pad/1", "i", 1);
  r.ran.length = 0;
  r.state.lock = "x";
  r.osc("/pad/1", "i", 0);
  r.osc("/pad/2", "i", 1);
  r.osc("/pads/stop", "i", 1);
  assert.deepStrictEqual(r.ran, []);
  ctx.DLZMOD_osc.rec.at = -Infinity;   // no change of the recording just before
  r.osc("/ch/1/mute", "i", 1);
  r.osc("/record", "i", 1);
  assert.deepStrictEqual(r.ran, [{ "i.0.mute": 1 }, { cmd: "REC_START", id: 0 }]);
  r.ran.length = 0;
  r.state.lock = "";
  r.osc("/pad/1", "i", 0);
  assert.deepStrictEqual(r.ran, [{ cmd: "PADPRSD", id: 0, args: { idx: 0, val: 0 } }]);
});
// System Lock on while a pad is held, OSC closed one way or another, the lock off only later
const flood = (r) => {
  for (let i = 0; i <= MAX.all; i++) r.osc("/x", "i", 1, STRANGER);
};
const fails = () => {
  for (let i = 0; i < MAX.errors; i++) ctx.DLZMOD_oscFailed(new Error("test"));
};
for (const [how, close, open] of [["a flood", flood], ["the stop after errors", fails],
  ["switching it off", () => net({ op: "osc", on: false }, sendTo([]))],
  ["removing the device", () => net({ op: "oscRemove", ip: TABLET }, sendTo([])), true],
  ["another port", () => net({ op: "oscPort", port: 8001 }, sendTo([])), true]]) {
  osc("pads held when the System Lock went on are let go after it, also after " + how, {}, async (r) => {
    await r.quiet();
    MS.locked = 20;
    try {
      r.osc("/pad/1", "i", 1);
      r.osc("/pad/3", "i", 1);
      r.ran.length = 0;
      r.state.lock = "x";
      await close(r);
      assert.strictEqual(!!ctx.DLZMOD_osc.live, !!open);
      await tick(60);
      assert.deepStrictEqual([r.ran, ctx.DLZMOD_osc.held.size], [[], 2], "not while it is locked");
      r.state.lock = "";
      await tick(60);
      // each has a timer of its own: either can be first
      const released = r.ran.map((m) => [m.cmd, m.args.idx, m.args.val]).sort((a, b) => a[1] - b[1]);
      assert.deepStrictEqual(released, [["PADPRSD", 0, 0], ["PADPRSD", 2, 0]], "once each");
      assert.strictEqual(ctx.DLZMOD_osc.held.size, 0, "and no timer left");
    } finally {
      MS.locked = 1000;
    }
  });
}
osc("pads: a release that fails keeps neither the next pad held nor its own for good", {}, async (r) => {
  await r.quiet();
  r.osc("/pad/1", "i", 1);
  r.osc("/pad/2", "i", 1);
  r.ran.length = 0;
  const { hub } = ctx.DLZMOD_osc, run = hub.run;
  hub.run = () => {
    hub.run = run;
    throw new Error("only this once");
  };
  MS.hold = 20;
  try {
    ctx.DLZMOD_oscClose();
    assert.deepStrictEqual(r.ran.map((m) => m.args), [{ idx: 1, val: 0 }]);
    await tick(50);
    assert.deepStrictEqual(r.ran.map((m) => m.args), [{ idx: 1, val: 0 }, { idx: 0, val: 0 }]);
  } finally {
    MS.hold = 30000;
  }
});
osc("recording: start, pause, go on, stop, only where it changes something; a 2 sent back does nothing", {}, async (r) => {
  await r.quiet();
  const cmds = { "/record": { 0: [["1", "REC_START"], ["0", ""]], 1: [["1", ""], ["0", "REC_STOP"]], 2: [["1", "REC_CONT"], ["0", "REC_STOP"], ["2", ""]],
    3: [["1", ""], ["0", ""]], 5: [["1", "REC_START"], ["0", ""]] },
    "/record/pause": { 0: [["1", ""], ["0", ""]], 1: [["1", "REC_PAUSE"], ["0", ""]], 2: [["1", ""], ["0", "REC_CONT"]] } };
  for (const [p, states] of Object.entries(cmds)) for (const [state, tries] of Object.entries(states)) for (const [v, want] of tries) {
    r.ran.length = 0;
    r.state.recState = +state;
    ctx.DLZMOD_osc.rec.at = -Infinity;
    r.osc(p, "i", +v);
    assert.deepStrictEqual(r.ran.map((m) => m.cmd), want ? [want] : [], p + " " + v + " at " + state);
  }
  r.sent.length = 0;
  r.set("recState", 2);
  r.osc("/refresh", "i", 1);
  await tick(MS.send * 2);
  assert.deepStrictEqual([r.got("/record").pop(), r.got("/record/pause").pop()], [2, 1]);
});

osc("recording: a start right after a stop waits until stock is through with the last take", {
  state: { recState: 1, recFile: "REC_1" } }, async (r) => {
  assert.strictEqual(MS.record, 1000, "stock clears the name 50 ms after the stop");
  await r.quiet();
  MS.record = 150;
  try {
    r.set("recState", 0);   // stopped by hand; as stock's: the name goes later
    setTimeout(() => r.set("recFile", ""), 50);
    r.osc("/record", "i", 1);
    await tick(90);
    assert.deepStrictEqual(r.ran, []);
    await tick(110);
    assert.deepStrictEqual([r.ran, r.state.recFile], [[{ cmd: "REC_START", id: 0 }], ""]);
    // off and on within that time: only the last counts
    r.ran.length = 0;
    r.set("recState", 1);
    for (const v of [0, 1, 0, 1]) r.osc("/record", "i", v);
    await tick(200);
    assert.deepStrictEqual(r.ran, []);
  } finally {
    MS.record = 1000;
  }
});
osc("recording: a stop that comes too early is carried out later, also when OSC closed; a start is not", {}, async (r) => {
  await r.quiet();
  MS.record = 60;
  MS.starting = 10;
  const close = () => net({ op: "osc", on: false }, sendTo([]));
  const open = async () => {
    await net({ op: "osc", on: true }, sendTo([]));
    r.ran.length = 0;
  };
  try {
    // a start on its way: the state says READY until the card is ready
    inMod("DLZMOD_recStarting = { gone: false }");
    r.osc("/record", "i", 0);
    await tick(80);
    assert.deepStrictEqual(r.ran, []);
    inMod("DLZMOD_recStarting = null");
    r.set("recState", 1);
    await close();
    await tick(120);
    assert.deepStrictEqual(r.ran, [{ cmd: "REC_STOP", id: 0 }], "after a start that took its time, OSC closed meanwhile");
    assert.ok(!ctx.DLZMOD_osc.rec.timer && !ctx.DLZMOD_osc.rec.want);
    r.set("recState", 0);
    await open();
    r.osc("/record", "i", 1);
    assert.ok(ctx.DLZMOD_osc.rec.timer, "waits");
    await close();
    await tick(100);
    assert.deepStrictEqual(r.ran, []);
  } finally {
    inMod("DLZMOD_recStarting = null");
    Object.assign(MS, { record: 1000, starting: 200 });
  }
});
osc("recording: days of starts, refused or not, come to a few; another card is tried at once", {}, async (r) => {
  await r.quiet();
  const { rec } = ctx.DLZMOD_osc, day = 86400000;
  const flood = async (days, t0) => {   // one start a second, as fast as they go
    r.ran.length = 0;
    for (let t = t0; t < t0 + days * day; t += 1000) {
      rec.want = "record";
      ctx.DLZMOD_oscRecStep(t);
      if (r.ran.length !== rec.seen) for (let i = 0; i < 5; i++) await null;   // the hub's answer
      rec.seen = r.ran.length;
    }
    return r.ran.length;
  };
  const t0 = ctx.DLZMOD_monoNow() + 5000;
  const refused = await flood(3, t0);
  assert.ok(refused >= 5 && refused <= 5 + 3 * 121, refused + " refused in 3 days");
  r.set("sd", 0);
  r.set("sd", 0);
  rec.starts.at = t0 + 3 * day;
  r.set("sd", 0);
  assert.strictEqual(rec.starts.at, t0 + 3 * day, "the same again: not another card");
  r.ran.length = 0;
  r.set("sd", 1);
  rec.want = "record";
  ctx.DLZMOD_oscRecStep(t0 + 3 * day + 2000);
  assert.strictEqual(r.ran.length, 1);
  for (let i = 0; i < 5; i++) await null;
  // starts that work, each stopped again
  const started = ctx.DLZMOD_oscStarted;
  ctx.DLZMOD_oscStarted = () => {};
  try {
    const ran = await flood(1, t0 + 5 * day);
    assert.ok(ran >= 30 && ran <= 30 + 721, ran + " in a day");
  } finally {
    ctx.DLZMOD_oscStarted = started;
  }
});
osc("recording: twenty short takes one after the other all start", {}, async (r) => {
  await r.quiet();
  const { rec } = ctx.DLZMOD_osc;
  let t = ctx.DLZMOD_monoNow() + 5000;
  for (let i = 0; i < 20; i++) {
    for (const [want, state] of [["record", 1], ["stop", 0]]) {
      rec.want = want;
      ctx.DLZMOD_oscRecStep(t += 2000);
      r.state.recState = state;
      for (let k = 0; k < 5; k++) await null;
    }
  }
  assert.strictEqual(r.ran.filter((m) => m.cmd === "REC_START").length, 20);
});

osc("limits: a scene of every mute and solo at once goes through in full, and the next one too", { lite: false }, async (r) => {
  await r.quiet();
  const all = [...ctx.DLZMOD_osc.live.paths.values()].filter((c) => c.kind === "mute" || c.kind === "solo");
  assert.strictEqual(all.length, 17);
  for (const v of [1, 0]) {
    r.from(TABLET, bundle(...all.map((c) => write(c.path, "i", v))));
    assert.deepStrictEqual(all.map((c) => r.state[c.key] || 0), all.map(() => v));
  }
});
osc("limits: actions packed into bundles are few, per device and for all; the device gets the mixer's state after it", {
  saved: { on: true, port: 8000, devices: [1, 2, 3, 4, 5].map((n) => ({ ip: "10.0.0." + n, port: 0 })) } }, async (r) => {
  const flip = bundle(...Array.from({ length: 30 }, (_, i) => write("/ch/1/mute", "i", i % 2 ? 0 : 1)),
    ...Array.from({ length: 30 }, () => write("/pads/stop", "i", 1)));
  for (let i = 0; i < 10; i++) r.from("10.0.0.1", flip);
  assert.ok(r.ran.length >= MAX.acts.most && r.ran.length <= MAX.acts.most + 5, r.ran.length + " of 600");
  for (let n = 2; n <= 5; n++) for (let i = 0; i < 10; i++) r.from("10.0.0." + n, flip);
  assert.ok(r.ran.length >= MAX.allActs.most && r.ran.length <= MAX.allActs.most + 10, r.ran.length + " of 3000");
  await tick(MS.send * 2);
  r.osc("/ch/1/mute", "i", r.state["i.0.mute"] ? 0 : 1, "10.0.0.1");
  r.osc("/ch/1/mute", "i", r.state["i.0.mute"] ? 0 : 1, "10.0.0.1");
  r.sent.length = 0;
  await tick(1200 + MS.send * 2);
  assert.strictEqual(r.got("/ch/1/mute", "10.0.0.1").pop(), r.state["i.0.mute"]);
});
osc("limits: a device's messages count, not its packets; what is over is not opened", {}, async (r) => {
  await r.quiet();
  const live = ctx.DLZMOD_osc.live, from = { address: TABLET, port: 9000 }, now = ctx.DLZMOD_monoNow() + 5000;
  const full = bundle(...Array.from({ length: 60 }, () => write("/ch/1/fader", "f", 0.5)));
  for (let i = 0; i < 100; i++) ctx.DLZMOD_oscPacket(live, full, from, now);
  const { n } = live.peers.get(TABLET).rate;
  assert.ok(n >= MAX.device && n < MAX.device + 64, n + " of 6000");
  r.ran.length = 0;
  ctx.DLZMOD_oscPacket(live, bundle(write("/ch/2/mute", "i", 1)), from, now);
  assert.deepStrictEqual(r.ran, []);
});
osc("limits: letting a pad go and stopping a recording never fail for one", {}, async (r) => {
  await r.quiet();
  const live = ctx.DLZMOD_osc.live, from = { address: TABLET, port: 9000 }, now = ctx.DLZMOD_monoNow() + 5000;
  const say = (b, at = now) => ctx.DLZMOD_oscPacket(live, b, from, at);
  const last = () => r.ran[r.ran.length - 1];
  // no action left
  say(write("/pad/1", "i", 1));
  while (live.peers.get(TABLET).acts.n >= 1) say(write("/pads/stop", "i", 1));
  say(write("/pad/2", "i", 1));
  assert.strictEqual(last().cmd, "STOP_ACTIVE_PADS", "no other press");
  say(write("/pad/1", "i", 0));
  assert.deepStrictEqual(last().args, { idx: 0, val: 0 });
  // no message left
  say(write("/pad/3", "i", 1), now + 1500);
  say(write("/pad/4", "i", 1), now + 1500);
  while (live.peers.get(TABLET).rate.n < MAX.device) say(noArg("/none"), now + 1500);
  say(write("/pad/3", "i", 0), now + 1500);
  assert.deepStrictEqual([last().args, ctx.DLZMOD_osc.held.size], [{ idx: 2, val: 0 }, 1]);
  say(bundle(write("/pad/4", "i", 0)), now + 1500);
  assert.deepStrictEqual([last().args, ctx.DLZMOD_osc.held.size], [{ idx: 3, val: 0 }, 0], "a bundle, not opened");
  r.state.recState = 1;
  ctx.DLZMOD_osc.rec.at = -Infinity;
  say(write("/record", "i", 0), now + 1500);
  assert.strictEqual(last().cmd, "REC_STOP");
});
osc("limits: one device over its messages a second is cut off for that second, then told the mixer's values", {}, async (r) => {
  await r.quiet();
  const p = write("/ch/1/mute", "i", 1), now = ctx.DLZMOD_monoNow();
  const live = ctx.DLZMOD_osc.live;
  for (let i = 0; i <= MAX.device; i++) ctx.DLZMOD_oscPacket(live, i < MAX.device ? noArg("/none") : p, { address: TABLET, port: 9000 }, now + 5000);
  assert.deepStrictEqual(r.ran, [], "the one over the limit did nothing");
  ctx.DLZMOD_oscPacket(live, p, { address: TABLET, port: 9000 }, now + 6001);
  assert.strictEqual(r.state["i.0.mute"], 1, "the next second again");
  r.sent.length = 0;
  await tick(1100 + MS.send * 2);
  assert.ok(r.sent.length > 30, "everything once more, a lost last value among it");
});
osc("limits: a flood closes the socket for a while, said once; it opens again by itself", {}, async (r) => {
  MAX.pauseMs = 40;
  try {
    for (let n = 0; n < 2; n++) {
      for (let i = 0; i < MAX.all + 500; i++) r.osc("/x", "i", 1, STRANGER);
      assert.ok(r.sockets[n].closed && !ctx.DLZMOD_osc.live);
      assert.match(ctx.DLZMOD_oscStatus().stopped, /paused/);
      await tick(80);
      assert.ok(ctx.DLZMOD_osc.live.ready && r.sockets.length === n + 2, "open again");
    }
    assert.strictEqual(r.errors.filter((e) => /too many packets/.test(e)).length, 1);
    for (let i = 0; i < MAX.all + 1; i++) r.osc("/x", "i", 1, STRANGER);
    await net({ op: "osc", on: false }, sendTo([]));
    await tick(80);
    assert.ok(!ctx.DLZMOD_osc.live && r.sockets.length === 3, "switched off during a pause: it stays off");
  } finally {
    MAX.pauseMs = 10000;
  }
});
osc("errors never leave it: thrown, rejected and in a hook; five in a minute switch it off, said once", {
  run: () => {
    throw new Error("hub trouble");
  } }, async (r) => {
  r.osc("/ch/1/mute", "i", 1);   // hub.run is async here: rejected, at its second try too
  await tick(2);
  assert.ok(ctx.DLZMOD_osc.live, "a few are only logged");
  ctx.DLZMOD_osc.hub.run = () => {
    throw new Error("thrown right away");
  };
  r.osc("/ch/1/mute", "i", 1);
  ctx.DLZMOD_osc.live.keys.get = () => {
    throw new Error("in the hook");
  };
  out({ "i.0.mix": 1 });
  assert.ok(ctx.DLZMOD_osc.live, "four");
  out({ "i.0.mix": 1 });
  assert.ok(!ctx.DLZMOD_osc.live && r.sockets[0].closed);
  assert.match(ctx.DLZMOD_oscStatus().stopped, /Stopped after repeated errors/);
  assert.strictEqual(r.errors.filter((e) => /stopped/.test(e)).length, 1);
  out({ "i.0.mix": 1 });
  r.osc("/ch/1/mute", "i", 1);
  ctx.DLZMOD_osc.hub.run = async () => {};
  await net({ op: "osc", on: false }, sendTo([]));
  await net({ op: "osc", on: true }, sendTo([]));
  assert.deepStrictEqual([!!ctx.DLZMOD_osc.live, ctx.DLZMOD_oscStatus().stopped], [true, ""], "off and on starts it again");
});
osc("a port in use is said on the page and as the answer; the next port works", { saved: null, bindFails: true }, async (r) => {
  const sent = [];
  await net({ op: "osc", on: true }, sendTo(sent));
  assert.match(result(sent)[0].text, /Port 8000 is in use/);
  assert.strictEqual(result(sent)[0].title, "OSC");
  assert.match(sent[0].data.osc.stopped, /in use/);
  assert.ok(!ctx.DLZMOD_osc.live);
  for (const port of [80, 1023, 65536, 8000.5, "8001", NaN, undefined]) {
    sent.length = 0;
    await net({ op: "oscPort", port }, sendTo(sent));
    assert.match(result(sent)[0].text, /1024 to 65535/, String(port));
  }
});

test("osc: only the mixer's own screen changes it or sees it; its state never is a hub key", async () => {
  const r = rig({ saved: null });
  const keys = [];
  ctx.setDataKey = (k) => keys.push(k);
  try {
    ctx.DLZMOD_osc.asking.set(STRANGER, ctx.DLZMOD_monoNow());
    for (const make of [remoteTo, paired]) {
      const sent = [];
      for (const a of [{ op: "osc", on: true }, { op: "oscAllow", ip: STRANGER }, { op: "oscPort", port: 9000 }, { op: "oscRemove", ip: STRANGER },
        { op: "oscAnswer", ip: STRANGER, port: 9000 }, { op: "status", only: "osc" }, { op: "status" }]) await net(a, make(sent), fakeNet());
      assert.ok(!ctx.DLZMOD_osc.on && !ctx.DLZMOD_osc.devices.length && ctx.DLZMOD_osc.port === 8000);
      assert.ok(!JSON.stringify(sent).includes(STRANGER) && !sent.some((m) => m.data.osc), "nothing about it");
    }
    const sent = [];
    await net({ op: "osc", on: true }, sendTo(sent));
    await net({ op: "status", only: "osc" }, sendTo(sent));
    const s = sent[sent.length - 1].data.osc;
    assert.deepStrictEqual(Object.keys(s).sort(), ["asking", "devices", "ips", "on", "port", "stopped"]);
    await net({ op: "osc", on: false }, sendTo(sent));
    assert.deepStrictEqual(keys, []);
    assert.ok(!JSON.stringify(r.errors).includes("192.168."), "no address in the log");
  } finally {
    r.end();
  }
});
osc("a card that cannot save: nothing opens up; off and Remove hold, and the next start is off", {}, async (r) => {
  ctx.DLZMOD_writeDurable = () => {
    throw new Error("read-only");
  };
  const say = async (a) => {
    const sent = [];
    await net(a, sendTo(sent));
    return (result(sent)[0] || {}).text;
  };
  r.osc("/x", "i", 1, STRANGER);
  assert.match(await say({ op: "oscAllow", ip: STRANGER }), /could not save/);
  assert.match(await say({ op: "oscPort", port: 9001 }), /could not save/);
  assert.deepStrictEqual([ctx.DLZMOD_osc.devices.length, ctx.DLZMOD_osc.port], [1, 8000]);
  assert.match(await say({ op: "oscRemove", ip: TABLET }), /OSC is off after a restart/);
  assert.deepStrictEqual([ctx.DLZMOD_osc.devices.length, fs.existsSync(r.file)], [0, false]);
  assert.strictEqual(await say({ op: "osc", on: false }), undefined);
  assert.match(await say({ op: "osc", on: true }), /could not save/);
  assert.ok(!ctx.DLZMOD_osc.live);
});
osc("a sixth device is refused; the answer port is set and taken back", {
  saved: { on: true, port: 8000, devices: [1, 2, 3, 4, 5].map((n) => ({ ip: "10.0.0." + n, port: 0 })) } }, async (r) => {
  const sent = [];
  r.osc("/x", "i", 1, STRANGER);
  await net({ op: "oscAllow", ip: STRANGER }, sendTo(sent));
  assert.match(result(sent)[0].text, /5 devices at most/);
  await net({ op: "oscAnswer", ip: "10.0.0.2", port: 7000 }, sendTo(sent));
  await tick(MS.send * 2);
  assert.deepStrictEqual([...new Set(r.sent.map((x) => x[0] + ":" + x[1]))], ["10.0.0.2:7000"], "a fixed port gets the state without a packet from it");
  await net({ op: "oscAnswer", ip: "10.0.0.2", port: 0 }, sendTo(sent));
  r.sent.length = 0;
  r.osc("/x", "i", 1, "10.0.0.2", 5555);
  await tick(MS.send * 2);
  assert.strictEqual(r.sent[0][1], 5555);
});

test("osc: the changes reach DLZMOD_oscOut through the hook every message of the hub passes, also without faderlink", async () => {
  const r = rig();
  try {
    await tick(5);
    r.osc("/ch/1/fader", "f", 0);
    await r.quiet();
    r.state["m.mute"] = 1;
    ctx.DLZMOD_ctlLeds({ "m.mute": 1 });
    await tick(MS.send * 2);
    assert.deepStrictEqual(r.got("/main/mute"), [1]);
  } finally {
    r.end();
  }
});
test("osc: neither wakes the mixer nor puts off its sleep; a paired browser's change still does", () => {
  const r = sleepRig();
  try {
    const s = ctx.DLZMOD_sleepState();
    const conn = { send: Object.assign(() => {}, { dlzmodOsc: true }) };
    s.last = 5;
    ctx.DLZMOD_sleepKeys({ "i.0.mix": 1 }, conn, r.get, r.set, 1);
    assert.strictEqual(s.last, 5);
    ctx.DLZMOD_sleepKeys({ "i.0.mix": 1 }, { send: () => {} }, r.get, r.set, 1);
    assert.notStrictEqual(s.last, 5);
    s.on = true;
    ctx.DLZMOD_sleepKeys({ "i.0.mute": 1 }, conn, r.get, r.set, 1);
    assert.ok(s.on && !ctx.DLZMOD_sleepCmd({ cmd: "PADPRSD", args: { idx: 1, val: 1 } }, conn, r.get, r.set, 1) && s.on);
  } finally {
    sleepDone();
  }
});
test("osc: Factory Reset, a settings file and Go Back leave its state alone, and none can switch it on", async () => {
  const r = rig({ saved: null });
  try {
    // a reset and a loaded file go through setDataKey, value by value
    for (const k of ["dlzmod.osc", "dlzmod.osc.on", "osc"]) r.set(k, 1);
    await tick(2);
    assert.ok(!ctx.DLZMOD_osc.on && !r.sockets.length && !fs.existsSync(r.file));
  } finally {
    r.end();
  }
  assert.strictEqual(real.dir(), "/var/lib/dlzmod-osc");
  const text = (f) => fs.readFileSync(path.join(INSTALL, f), "utf8");
  for (const f of ["server-mod/dlzmod-server-settingsfile.js", "server-mod/dlzmod-server-settingstar.js", "sd-system/dlzmod-update", "apply-mod.sh"]) {
    assert.ok(!text(f).includes("dlzmod-osc"), f + " does not touch the folder");
  }
  // the only folder under /var/lib an update or Go Back may place or remove files in
  assert.deepStrictEqual(text("sd-system/dlzmod-update").match(/^ {4}var\/lib\/\S+\)/gm), ["    var/lib/dlzmod-update)"]);
});
test("osc: over a real socket on this PC", async () => {
  const r = rig({ saved: null });
  ctx.DLZMOD_oscSocket = real.socket;
  const app = dgram.createSocket("udp4");
  try {
    await new Promise((ok) => app.bind(0, "127.0.0.1", ok));
    const free = dgram.createSocket("udp4");
    const port = await new Promise((ok) => free.bind(0, "127.0.0.1", () => ok(free.address().port)));
    free.close();
    Object.assign(ctx.DLZMOD_osc, { port, devices: [{ ip: "127.0.0.1", port: 0 }] });
    const sent = [];
    await net({ op: "osc", on: true }, sendTo(sent));
    assert.deepStrictEqual(result(sent), []);
    const got = [];
    app.on("message", (b) => got.push(plainMsg(b)));
    app.send(write("/ch/1/fader", "f", 0.5), port, "127.0.0.1");
    await tick(200);
    near(r.state["i.0.mix"], law(0.5), "it arrived");
    assert.ok(got.some((m) => m.path === "/ch/2/fader") && !got.some((m) => m.path === "/ch/1/fader"));
    await net({ op: "osc", on: false }, sendTo(sent));
  } finally {
    app.close();
    r.end();
  }
});
