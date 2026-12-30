// Tests for dlzmod-server-devices.js: the paired devices one by one, and a device that pairs another one
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { ctx, HOST, test, pairIn, cookie, plain, sendTo, fakeNet, result, gate, httpReq, httpRes, INSTALL,
  modText, clockRun, clockReset } = require("./harness");
const { DLZMOD_net: net, DLZMOD_pair: pair, DLZMOD_pairSet: pairSet, DLZMOD_pairTry: pairTry, DLZMOD_pairStatus: status,
  DLZMOD_pairForget: forgetAll, DLZMOD_pairSetPin: setPin, DLZMOD_pairValid: valid, DLZMOD_pairHash: hashOf,
  DLZMOD_pairCodeTry: tryCode, DLZMOD_pairCodeNew: newCode, DLZMOD_remoteAdmit: admit, DLZMOD_deviceKind: kindOf } = ctx;

const UA = {
  iPhone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1",
  iPad: "Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 Version/12.1 Mobile/15E148 Safari/604.1",
  "Android phone": "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36",
  "Android tablet": "Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
  "Windows computer": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
  Mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15",
  "Linux computer": "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
};
const NOW = Date.UTC(2026, 11, 30, 13, 2);
const state = () => JSON.parse(fs.readFileSync(path.join(ctx.DLZMOD_pairDir(), "state.json"), "utf8"));
// the state read again, as after a restart
const restart = () => {
  const dir = ctx.DLZMOD_pairDir();
  ctx.DLZMOD_pairDir = () => dir + "-elsewhere";
  pair();
  ctx.DLZMOD_pairDir = () => dir;
};
// from: what is on the card at the start (as another version left it), else Remote Control goes on now
const on = (name, from) => {
  const dir = pairIn("dev-" + name);
  if (from) fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify(from) + "\n");
  else pairSet(true);
  ctx.DLZMOD_deviceAsks.clear();
  return dir;
};
const list = () => plain(status(undefined, true).list);
const byName = (name) => list().find((d) => d.name === name);
const pairAs = (kind, now = ctx.DLZMOD_monoNow()) => pairTry(status(now).pin, now, "192.168.1.50", kind).token;
// a paired device's open page: its socket and what the mixer sent it
const connect = (token, o = {}) => {
  const got = [], send = (m) => got.push(plain(m));
  const socket = Object.assign(new (require("events"))(), {
    handshake: { headers: { host: o.host || HOST, cookie: cookie(token), "user-agent": o.ua || UA.iPhone } },
    request: { socket: { localAddress: "::ffff:192.168.1.20" } }, dropped: 0,
    disconnect() {
      got.push("dropped");
      this.dropped++;
      this.emit("disconnect");
    } });
  assert.strictEqual(admit(socket, send), true);
  return { send, got, socket, hash: hashOf(token) };
};
const ask = async (send, a, got) => {
  got.length = 0;
  await net(a, send, fakeNet());
  return got[0].data;
};
// a command from the mixer's own screen: what it answers
const screen = async (a) => {
  const got = [];
  await net(a, sendTo(got), fakeNet());
  return got;
};
const allow = (name, may = true) => screen({ op: "deviceMay", id: byName(name).id, on: may });
const code = (d) => ask(d.send, { op: "pairCode", show: true }, d.got);
// an iPhone that may pair others, connected
const guestWithRight = async (name) => {
  on(name);
  const d = connect(pairAs("iPhone"));
  await allow("iPhone");
  return d;
};
// where the temp file goes: every save fails, as on a full or read-only card
const blockSaves = () => {
  const block = path.join(ctx.DLZMOD_pairDir(), "state.json.dlzmod-new");
  fs.mkdirSync(block);
  return () => fs.rmdirSync(block);
};
const withDate = (ms, fn) => {
  const now = vm.runInContext("Date", ctx), real = now.now;
  now.now = () => ms;
  try {
    return fn();
  } finally {
    now.now = real;
  }
};
const post = (body, headers) => new Promise((resolve) => {
  const req = httpReq("192.168.1.50", "/dlzmod-pair", { method: "POST", headers: { origin: "http://" + HOST, ...headers } });
  const res = httpRes(), end = res.end;
  res.end = function (b) {
    end.call(this, b);
    resolve(res);
  };
  ctx.DLZMOD_remoteHttp(req, res, () => resolve("next"));
  req.emit("data", body);
  req.emit("end");
});

test("devices: what a device is comes from a fixed list, never its own words", () => {
  for (const [kind, ua] of Object.entries(UA)) {
    assert.strictEqual(kindOf(ua), kind, ua);
    assert.ok(vm.runInContext("DLZMOD_DEVICE", ctx).KINDS.includes(kind));
  }
  assert.strictEqual(kindOf(UA.Mac, true), "iPad", "an iPad calls itself a Mac, which has no touch screen");
  assert.strictEqual(kindOf(UA["Windows computer"], true), "Windows computer");
  for (const ua of ["", undefined, "curl/8.0", "<b>evil</b>", "x".repeat(20000)]) assert.strictEqual(kindOf(ua), "", String(ua).slice(0, 20));
});
test("devices: a pairing by PIN or code keeps what the device is and when; its browser's own words go nowhere", async () => {
  const dir = on("kept"), said = [], { log } = ctx.console;
  ctx.console.log = (...a) => said.push(a.join(" "));
  try {
    await post("pin=" + status().pin + "&touch=1", { "user-agent": UA.Mac + " SECRETWORDS" });
    await post("key=" + newCode() + "&touch=0", { "user-agent": UA["Android phone"] + " SECRETWORDS" });
  } finally {
    ctx.console.log = log;
  }
  assert.deepStrictEqual(list().map((d) => [d.name, d.kind, d.by, d.may, d.connected]),
    [["Android phone", "Android phone", "", false, false], ["iPad", "iPad", "", false, false]], "the newest first");
  assert.ok(list().every((d) => /^\d+ [A-Z][a-z]{2}, \d\d:\d\d$/.test(d.when)));
  const card = fs.readFileSync(path.join(dir, "state.json"), "utf8");
  assert.ok(!/SECRETWORDS|Mozilla/.test(card + said.join() + JSON.stringify(list())));
  assert.strictEqual(said.length, 2);
  const before = list();
  restart();
  const kept = (l) => l.map((d) => ({ ...d, id: "" }));
  assert.deepStrictEqual(kept(list()), kept(before), "kept over a restart");
  for (const d of list()) assert.ok(/^[0-9a-f]{12}$/.test(d.id) && !card.includes(d.id), "an id of its own, not the hash");
  assert.ok(!state().tokens.some((t) => JSON.stringify(list()).includes(t)));
});
test("devices: the time in the mixer's zone, with the year when it is another; none with a clock that was not set", () => {
  const when = ctx.DLZMOD_deviceWhen;
  assert.strictEqual(when(NOW, "Europe/Amsterdam", NOW), "30 Dec, 14:02");
  assert.strictEqual(when(NOW, "Etc/UTC", Date.UTC(2027, 0, 2)), "30 Dec 2026, 13:02");
  assert.strictEqual(when(0, "Etc/UTC", NOW), "");
  on("clock");
  withDate(Date.UTC(2023, 5, 1), () => {
    pairAs("Mac");
    assert.strictEqual(list()[0].when, "");
  });
  restart();
  assert.strictEqual(list()[0].when, "", "nor after a restart");
});
test("devices: paired while the clock was behind: the time moves along when it is set, an older pairing's stays", async () => {
  const back = NOW - 5 * 86400000, { setTimeout: real, getDataKey: get } = ctx, later = [];
  const saved = () => state().tokens.map((t) => state().devices[t].at);
  on("jump");
  try {
    ctx.setTimeout = (fn) => later.push(fn);
    ctx.getDataKey = () => undefined;
    withDate(back - 86400000, () => pairAs("Mac"));
    restart();
    withDate(back, () => pairAs("iPhone"));
    withDate(NOW, () => {
      const times = list().map((d) => d.when.slice(0, 6));
      assert.deepStrictEqual(times, ["30 Dec", "24 Dec"]);
    });
    assert.ok(Math.abs(saved()[1] - back) < 60000, "the card has the old one");
    // each way the clock is set: by hand or by a paired browser, and once chrony has the internet's time
    for (const [way, set] of [["set", () => ctx.DLZMOD_clockSet(NOW, "device", clockRun().run, null, "Etc/UTC")],
      ["internet", () => ctx.DLZMOD_clockSource(clockRun({ leap: "Normal" }).run)]]) {
      clockReset();
      later.length = 0;
      await set();
      assert.strictEqual(later.length, 1, way + ": saved a little later");
      withDate(NOW, () => later[0]());
      assert.deepStrictEqual([Math.abs(saved()[1] - NOW) < 60000, Math.abs(saved()[0] - back + 86400000) < 60000], [true, true], way);
    }
    restart();
    withDate(NOW, () => assert.strictEqual(list()[0].when.slice(0, 6), "30 Dec"));
    later.length = 0;
    clockReset();
    await ctx.DLZMOD_clockSet(NOW, "hand", clockRun().run, null, "Etc/UTC");
    assert.strictEqual(later.length, 0, "nothing paired since the start: nothing to save");
  } finally {
    Object.assign(ctx, { setTimeout: real, getDataKey: get });
    clockReset();
  }
});
test("devices: the list asked for every 3 s makes no new time zone formatter each time", () => {
  on("zones");
  for (let i = 0; i < 16; i++) withDate(Date.UTC(2026, i % 12, 3 + i), () => pairAs("Mac"));
  restart();
  const intl = vm.runInContext("Intl", ctx), real = intl.DateTimeFormat;
  let made = 0;
  intl.DateTimeFormat = function (...a) {
    made++;
    return new real(...a);
  };
  try {
    withDate(NOW, () => {
      const first = list();
      assert.ok(made <= 17, "the first time one for each device and one for today: " + made);
      made = 0;
      assert.deepStrictEqual(list(), first);
      assert.strictEqual(made, 0);
    });
  } finally {
    intl.DateTimeFormat = real;
  }
});
test("devices: a state file of v0.10.0: all stay paired, nothing known of them, what they are at the next connection, kept", () => {
  const token = "a".repeat(64), other = "b".repeat(64);
  const from = { on: true, pin: "482915", own: true, tokens: [hashOf(token), hashOf(other)] };
  const dir = on("v0.10", from);
  assert.ok(valid(cookie(token)) && valid(cookie(other)));
  assert.deepStrictEqual(list().map((d) => [d.name, d.when, d.by, d.may]), [["Device", "", "", false], ["Device", "", "", false]]);
  const later = [], { setTimeout: real, getDataKey: get } = ctx;
  try {
    ctx.setTimeout = (fn, ms) => later.push([fn, ms]);
    connect(token, { ua: UA["Windows computer"] });
    assert.deepStrictEqual(list().map((d) => [d.name, d.connected]), [["Device", false], ["Windows computer", true]]);
    assert.deepStrictEqual([state(), later.length], [from, 1], "not in the middle of connecting");
    connect(token, { ua: UA["Windows computer"] });
    connect(other, { ua: "?" });
    assert.strictEqual(later.length, 1, "once, and not for one it still does not know");
    const key = newCode();
    ctx.getDataKey = (k) => (k === "recState" ? 1 : undefined);
    later.pop()[0]();
    assert.deepStrictEqual([state(), later.length], [from, 1], "not while it records: later");
    ctx.getDataKey = () => undefined;
    later.pop()[0]();
    assert.strictEqual(later.length, 0);
    assert.deepStrictEqual([state().pin, state().own, state().tokens], [from.pin, from.own, from.tokens]);
    assert.ok(ctx.DLZMOD_pairCodeOn(ctx.DLZMOD_monoNow()) && key, "a code on the screen goes on");
  } finally {
    Object.assign(ctx, { setTimeout: real, getDataKey: get });
  }
  restart();
  assert.deepStrictEqual(list().map((d) => d.name), ["Device", "Windows computer"], "kept over a restart");
  assert.ok(fs.existsSync(path.join(dir, "state.json")));
});
test("devices: back to v0.10.0 and here again: its tokens are the same plain list, and what it leaves out does no harm", async () => {
  on("back");
  const token = pairAs("iPhone");
  await allow("iPhone");
  const s = state();
  assert.deepStrictEqual(s.tokens, [hashOf(token)], "as v0.10.0 reads it");
  assert.deepStrictEqual([s.on, typeof s.pin, s.own], [true, "string", false]);
  // v0.10.0 pairs one more and writes only what it knows
  const more = "c".repeat(64);
  on("back2", { on: true, pin: "123456", own: false, tokens: s.tokens.concat(hashOf(more)) });
  assert.ok(valid(cookie(token)) && valid(cookie(more)));
  assert.deepStrictEqual(list().map((d) => [d.name, d.may]), [["Device", false], ["Device", false]], "the right is gone too");
});
test("devices: a damaged part is dropped alone: every token stays, and nobody gets a right or a name out of it", () => {
  const t = ["1", "2", "3"].map((c) => c.repeat(64));
  const bad = { [t[0]]: { name: "A\u0000\u202eB\nC" + "x".repeat(40), kind: "<b>", at: "now", by: 7, byName: {}, may: "true" },
    [t[1]]: "junk", ["9".repeat(64)]: { name: "Gone", may: true }, __proto__: { may: true } };
  for (const devices of [bad, null, "x", [1], 5]) {
    on("damaged", { on: true, pin: "123456", own: false, tokens: t, devices });
    assert.strictEqual(status().devices, 3, JSON.stringify(devices));
    assert.ok(list().every((d) => d.may === false && d.when === "" && d.by === "" && d.kind === "Device"));
  }
  on("damaged", { on: true, pin: "123456", own: false, tokens: t, devices: bad });
  assert.strictEqual(list()[2].name, ("ABC" + "x".repeat(40)).slice(0, 24));
  setPin("482915");
  assert.deepStrictEqual(Object.keys(state().devices).sort(), t, "one without a token goes");
});
test("devices: Forget This Device ends its pairing, drops its pages with a last word, and leaves the others", async () => {
  on("forget");
  const phone = connect(pairAs("iPhone")), mac = connect(pairAs("Mac"));
  const pin = status().pin;
  const got = await screen({ op: "deviceForget", id: byName("iPhone").id });
  assert.deepStrictEqual(got.map((m) => m.cmd), ["DLZMOD_NET_RESULT", "DLZMOD_NET_STATE"]);
  assert.deepStrictEqual([got[0].data.ok, got[0].data.quiet, got[1].data.pair.list.length], [true, true, 1]);
  assert.deepStrictEqual(phone.got, [{ cmd: "DLZMOD_UNPAIRED", id: 0, data: true }, "dropped"], "the word before the drop");
  assert.deepStrictEqual([mac.got, mac.socket.dropped, list()[0].connected], [[], 0, true]);
  assert.notStrictEqual(status().pin, pin, "a random PIN is new: it may have been seen");
  assert.strictEqual(state().tokens.length, 1);
});
test("devices: Forget keeps an own PIN, ends the code of the device, and one that is gone already says so", async () => {
  const d = await guestWithRight("forgetcode");
  setPin("482915");
  const { key } = await code(d);
  assert.ok(key);
  const id = byName("iPhone").id;
  await screen({ op: "deviceForget", id });
  assert.strictEqual(status().pin, "482915");
  assert.strictEqual(tryCode(key).ok, false);
  assert.ok(!valid("dlzmod_pair=x") && list().length === 0);
  for (const op of ["deviceForget", "deviceName", "deviceMay"]) {
    assert.deepStrictEqual(result(await screen({ op, id })).map((r) => [r.ok, r.text]),
      [[false, "This device is not paired any more"]], op);
  }
  pairAs("Mac");
  assert.strictEqual(result(await screen({ op: "deviceWipe", id: list()[0].id }))[0].ok, false);
});
test("devices: a forget or a right taken away that the card cannot save holds at once, as Forget All does", async () => {
  for (const [op, more, removed, held] of [
    ["deviceForget", {}, /^The device is forgotten\.\nThe card could not save it,\nso Remote Control is off\.$/, /^Forgotten now, but/],
    ["deviceMay", { on: false }, /^The card could not save the change,\nso Remote Control is off\.$/, /^Off now, but/],
  ]) {
    // the file can still go: Remote Control is off, everybody is dropped
    let d = await guestWithRight("nosave"), mac = connect(pairAs("Mac")), unblock = blockSaves();
    assert.match(result(await screen({ op, id: byName("iPhone").id, ...more }))[0].text, removed);
    assert.deepStrictEqual([status().on, d.socket.dropped, mac.socket.dropped], [false, 1, 1]);
    unblock();
    restart();
    assert.strictEqual(status().on, false, "nor after a restart");
    // it cannot go either: held in memory, and the screen says that it may come back
    d = await guestWithRight("nosave2");
    mac = connect(pairAs("Mac"));
    fs.unlinkSync(path.join(ctx.DLZMOD_pairDir(), "state.json"));
    fs.mkdirSync(path.join(ctx.DLZMOD_pairDir(), "state.json", "x"), { recursive: true });
    unblock = blockSaves();
    assert.match(result(await screen({ op, id: byName("iPhone").id, ...more }))[0].text, held);
    assert.strictEqual(mac.socket.dropped, 0);
    assert.strictEqual((await ask(d.send, { op: "status" }, d.got)).mayPair, undefined);
    assert.strictEqual(d.socket.dropped, op === "deviceForget" ? 1 : 0);
    unblock();
  }
});
test("devices: a name or the right that the card cannot save is not given", async () => {
  on("nogive");
  pairAs("iPhone");
  const unblock = blockSaves();
  for (const a of [{ op: "deviceName", name: "Mine" }, { op: "deviceMay", on: true }]) {
    assert.deepStrictEqual(result(await screen({ ...a, id: list()[0].id })).map((r) => [r.ok, r.text]),
      [[false, "Could not save the change"]]);
  }
  unblock();
  assert.deepStrictEqual([list()[0].name, list()[0].may, status().on], ["iPhone", false, true]);
});
test("devices: Rename: a plain name of at most 24 characters, what it is when empty; the others that name it follow", async () => {
  const d = await guestWithRight("rename");
  tryCode((await code(d)).key, undefined, "192.168.1.51", "Mac");
  const rename = (name) => screen({ op: "deviceName", id: list()[1].id, name });
  await rename("  Kitchen\u0007 \u202ephone " + "x".repeat(40));
  assert.ok(/^Kitchen phone x+$/.test(list()[1].name) && list()[1].name.length === 24, list()[1].name);
  assert.strictEqual(list()[0].by, list()[1].name);
  for (const name of ["", undefined, { toString: null }]) {
    await rename("Mine");
    await rename(name);
    assert.strictEqual(list()[1].name, "iPhone", String(typeof name));
  }
  await rename("Studio");
  restart();
  assert.deepStrictEqual(list().map((x) => [x.name, x.by, x.may]), [["Mac", "Studio", false], ["Studio", "", true]]);
  await screen({ op: "deviceForget", id: list()[1].id });
  assert.strictEqual(list()[0].by, "iPhone", "forgotten: as it was called when it paired");
});
test("devices: 16 paired: a right PIN or code is refused in words, a wrong PIN does not count, the code works once one is gone", async () => {
  on("cap");
  const first = connect(pairAs("iPhone")), T = ctx.DLZMOD_monoNow();
  for (let i = 0; i < 14; i++) pairAs("Mac");
  assert.strictEqual(status().full, false);
  pairAs("Mac");
  assert.strictEqual(status().full, true);
  const key = newCode(), { pin } = status(), text = /16 devices are paired\. Forget one on the mixer first\./;
  for (const body of ["pin=" + pin, "key=" + key, ...Array(6).fill("pin=000000")]) {
    const r = await post(body);
    assert.match(r.body, text, body.slice(0, 4));
    assert.strictEqual(r.headers["Set-Cookie"], undefined);
  }
  assert.deepStrictEqual([pair().fails, pair().pauses, pair().until > T, status().code, status().pin], [0, 0, false, true, pin]);
  assert.deepStrictEqual([first.socket.dropped, status().devices, Object.keys(state().devices).length], [0, 16, 16]);
  // (a place free by itself: a Forget would end the code)
  const p = pair(), last = p.tokens.pop();
  assert.strictEqual(tryCode(key).ok, true);
  assert.ok(!p.tokens.includes(last));
});
test("devices: a state file with more than 16 loads as before: the newest 16", () => {
  const tokens = Array.from({ length: 18 }, (x, i) => String(i).padStart(64, "0"));
  on("over", { on: true, pin: "123456", own: false, tokens });
  assert.deepStrictEqual([plain(pair().tokens), status().full], [tokens.slice(2), true]);
});
test("devices: Forget This Device takes those it paired along when asked, never others", async () => {
  for (const [more, left] of [[{}, ["Mac", "Android phone", "iPad"]], [{ paired: "yes" }, ["Mac", "Android phone", "iPad"]],
    [{ paired: true }, ["Mac"]]]) {
    const d = await guestWithRight("along"), children = [];
    for (const kind of ["iPad", "Android phone"]) children.push(connect(tryCode((await code(d)).key, undefined, "?", kind).token));
    pairAs("Mac");
    await screen({ op: "deviceForget", id: byName("iPhone").id, ...more });
    assert.deepStrictEqual(list().map((x) => x.name), left);
    assert.deepStrictEqual(children.map((c) => c.socket.dropped), left.length === 1 ? [1, 1] : [0, 0]);
  }
});
test("devices: what a forgotten device still sends or loads ends at once, the others' goes on", async () => {
  const run = (token) => {
    const req = httpReq("192.168.1.50", "/dlzmod-rec/x", { headers: { cookie: cookie(token) } });
    const res = Object.assign(new (require("events"))(), httpRes(), { destroyed: 0, destroy() {
      this.destroyed++;
      this.emit("close");
    } });
    for (const k of ["on", "emit"]) res[k] = require("events").prototype[k];
    let went = false;
    ctx.DLZMOD_remoteHttp(req, res, () => (went = true));
    assert.ok(went);
    return { req, res };
  };
  for (const [what, end, others] of [["forgotten", () => screen({ op: "deviceForget", id: byName("iPhone").id }), 0],
    ["Forget All Devices", () => forgetAll(), 1], ["off", () => pairSet(false), 1]]) {
    on("requests");
    const phone = pairAs("iPhone"), a = run(phone), b = run(pairAs("Mac")), done = run(phone);
    done.res.emit("close");
    assert.strictEqual(ctx.DLZMOD_pairedRequests.size, 2, "a finished one is not kept");
    await end();
    assert.deepStrictEqual([a.res.destroyed, a.req.dlzmodGone, b.res.destroyed, done.res.destroyed], [1, true, others, 0], what);
    forgetAll();
    ctx.DLZMOD_pairedRequests.clear();
  }
});
test("devices: paired with the PIN while Pair a Device is not open on the mixer: its screen says so", async () => {
  on("told");
  ctx.DLZMOD_pairPopup.seen = -Infinity;
  const told = [], screen0 = ctx.DLZMOD_noteState.screen, { log } = ctx.console;
  ctx.DLZMOD_noteState.screen = (m) => told.push(plain(m.data));
  ctx.console.log = () => {};
  const poll = () => screen({ op: "status", only: "pair", code: true });
  try {
    pairAs("Mac");
    assert.deepStrictEqual(told, [{ id: list()[0].id, name: "Mac", kind: "Mac", by: "" }]);
    for (const open of [() => screen({ op: "pairCode", show: true }), poll, () => screen({ op: "pairCode", show: false })]) {
      await open();
      pairAs("Mac");
      assert.strictEqual(told.length, 1, "somebody sees it in the popup");
    }
    await screen({ op: "pairCode", show: false, closed: true });
    pairAs("iPad");
    assert.strictEqual(told.length, 2, "closed");
    await poll();
    pairAs("iPhone", ctx.DLZMOD_monoNow() + 5001);
    assert.strictEqual(told.length, 3, "silent: the mixer sleeps, or the screen went");
  } finally {
    ctx.DLZMOD_noteState.screen = screen0;
    ctx.console.log = log;
  }
});
test("pairing by a device: the screen's popup does not take it for its own, and its random PIN stays", async () => {
  const d = await guestWithRight("notmine"), before = status();
  assert.strictEqual(tryCode((await code(d)).key).ok, true);
  assert.deepStrictEqual([status().pairings, status().pin], [before.pairings, before.pin]);
  assert.strictEqual(tryCode(newCode()).ok, true);
  assert.strictEqual(status().pairings, before.pairings + 1);
  assert.notStrictEqual(status().pin, before.pin);
});
test("devices: the card is written for a pairing, a forget, a name and the right, never for a look or a connection", async () => {
  const d = await guestWithRight("writes"), write = ctx.DLZMOD_writeDurable;
  let writes = 0;
  ctx.DLZMOD_writeDurable = (...a) => (writes++, write(...a));
  try {
    connect(pairAs("Mac"));
    assert.strictEqual(writes, 1);
    for (let i = 0; i < 3; i++) {
      await screen({ op: "status", only: "pair", list: true });
      await ask(d.send, { op: "status" }, d.got);
      await code(d);
      await ask(d.send, { op: "pairCode", show: false }, d.got);
    }
    d.socket.emit("disconnect");
    assert.strictEqual(writes, 1);
  } finally {
    ctx.DLZMOD_writeDurable = write;
  }
});

// ---- a device pairs another one

test("pairing by a device: off by default, set only on the mixer's own screen, and never by a device for itself", async () => {
  on("right");
  const d = connect(pairAs("iPhone")), id = list()[0].id;
  assert.strictEqual(list()[0].may, false);
  for (const a of [{ op: "deviceMay", id, on: true }, { op: "deviceName", id, name: "x" }, { op: "deviceForget", id },
    { op: "pairForget" }, { op: "pairPin" }, { op: "pairShow" }]) {
    const got = await ask(d.send, a, d.got);
    assert.deepStrictEqual([got.ok, got.key], [false, undefined], a.op);
  }
  const s0 = await code(d);
  assert.deepStrictEqual([s0.key, s0.mayPair, status().code], [undefined, undefined, false], "no code either");
  assert.deepStrictEqual([list()[0].may, list()[0].name, status().devices], [false, "iPhone", 1]);
  assert.strictEqual((await ask(d.send, { op: "status" }, d.got)).mayPair, undefined);
  await screen({ op: "deviceMay", id, on: "yes" });
  assert.strictEqual(list()[0].may, false, "only a plain yes");
  await allow("iPhone");
  assert.strictEqual((await ask(d.send, { op: "status" }, d.got)).mayPair, true);
  const s = await ask(d.send, { op: "deviceMay", id, on: false }, d.got);
  assert.deepStrictEqual([s.ok, list()[0].may], [false, true]);
});
test("pairing by a device: a code of its own; the other one is paired by it, may not pair, and the screen says so", async () => {
  const d = await guestWithRight("pairs"), told = [], screen0 = ctx.DLZMOD_noteState.screen;
  ctx.DLZMOD_noteState.screen = (m) => told.push(plain(m));
  try {
    const { key } = await code(d);
    assert.match(key, /^[\w-]{22}$/);
    const r = await post("key=" + key, { "user-agent": UA["Android phone"] });
    assert.strictEqual(r.status, 303);
    const [added, by] = list();
    assert.deepStrictEqual(told, [{ cmd: "DLZMOD_DEVICE_ADDED", id: 0,
      data: { id: added.id, name: "Android phone", kind: "Android phone", by: "iPhone" } }], "the list's id, no token");
    assert.deepStrictEqual([added.name, added.by, added.may, by.paired], ["Android phone", "iPhone", false, 1]);
    const s = await ask(d.send, { op: "status", only: "pair", code: true }, d.got);
    assert.deepStrictEqual([s.pair.pairings, s.pair.code], [1, false], "its popup says Paired");
    assert.strictEqual((await post("key=" + key)).headers["Set-Cookie"], undefined, "once");
    // the new one cannot go on from there
    const token = /dlzmod_pair=([0-9a-f]{64})/.exec(r.headers["Set-Cookie"])[1], next = connect(token);
    assert.strictEqual((await code(next)).key, undefined);
    // a pairing on the screen itself needs no message
    pairAs("Mac");
    assert.strictEqual(tryCode(newCode()).ok, true);
    assert.strictEqual(told.length, 1);
    ctx.DLZMOD_noteState.screen = null;
    assert.strictEqual(tryCode((await code(d)).key).ok, true, "no screen connected: paired all the same");
  } finally {
    ctx.DLZMOD_noteState.screen = screen0;
  }
});
test("pairing by a device: it never learns the PIN, the other devices or another address than its own", async () => {
  const d = await guestWithRight("learns");
  connect(pairAs("Mac"));
  setPin("482915");
  const all = [];
  for (const a of [{ op: "status" }, { op: "status", only: "pair", code: true, list: true }, { op: "status", only: "osc" },
    { op: "pairCode", show: true }, { op: "pairCode", show: false }]) all.push(await ask(d.send, a, d.got));
  for (const s of all) {
    assert.deepStrictEqual(Object.keys(s.pair).sort(), ["code", "ips", "on", "pairings"]);
    assert.deepStrictEqual([s.pair.ips, s.pair.pairings, s.unknown, s.ip], [[HOST], 0, true, ""]);
    assert.ok(!Object.keys(s).some((k) => /list|devices|osc|name/.test(k)));
  }
  assert.ok(!/482915|Mac/.test(JSON.stringify(all)));
});
test("pairing by a device: the address in its code: the IP it uses, else the mixer's end of its connection", async () => {
  on("address");
  const token = pairAs("iPhone");
  await allow("iPhone");
  for (const [host, ip] of [["10.0.0.7:80", "10.0.0.7"], ["studio-a.local", "192.168.1.20"], ["[fe80::1]", "192.168.1.20"]]) {
    const d = connect(token, { host });
    assert.deepStrictEqual((await code(d)).pair.ips, [ip], host);
  }
  const at = (localAddress) => ctx.DLZMOD_deviceAddress({ handshake: { headers: { host: "studio-a.local" } },
    request: { socket: { localAddress } } });
  assert.deepStrictEqual([at("fe80::1"), at("127.0.0.1"), at(undefined)], Array(3).fill("studio-a.local"));
  assert.strictEqual(ctx.DLZMOD_deviceAddress({ handshake: { headers: { host: "a.local" } } }), "a.local");
});
test("pairing by a device: the right gone, the device forgotten, Remote Control off: its code is worth nothing", async () => {
  const ends = {
    "the right taken away": () => allow("iPhone", false), "forgotten": () => screen({ op: "deviceForget", id: byName("iPhone").id }),
    "Forget All Devices": () => forgetAll(), "off": () => pairSet(false), "off and on": () => (pairSet(false), pairSet(true)),
    // as if the change had missed the code: it is looked at once more when it is used
    "the right, in memory alone": () => (pair().devices[pair().tokens[0]].may = false),
  };
  for (const [what, end] of Object.entries(ends)) {
    const d = await guestWithRight("ends"), { key } = await code(d);
    assert.ok(key, what);
    await end();
    const before = status().devices;
    assert.strictEqual(tryCode(key).ok, false, what);
    assert.strictEqual(status().devices, before, what);
  }
  // wrong PINs, from anybody on the network, only hold it up, as they do the screen's own code
  const h = await guestWithRight("held"), { key } = await code(h);
  for (let i = 0; i < 5; i++) pairTry("000000");
  assert.ok(tryCode(key).wait > 0);
  pair().until = 0;
  assert.strictEqual(tryCode(key).ok, true, "after the pause");
  const d = await guestWithRight("paused");
  pair().pauses = 10;
  const s = await code(d);
  assert.match((await post("pin=000000")).body, /On the mixer open Settings, Network \/ Time, Web Browser, then try again\./);
  assert.deepStrictEqual([s.key, s.refused, pair().pauses], [undefined, "Too many wrong PINs.\nTry again later.", 10],
    "and it does not let pairing go on, as the screen does");
});
test("pairing by a device: the right taken away with its popup open: closing it or a new code is no error, and no code", async () => {
  const d = await guestWithRight("closes"), { key } = await code(d);
  await allow("iPhone", false);
  assert.strictEqual(tryCode(key).ok, false, "the open code ended with the right");
  const mine = (await screen({ op: "pairCode", show: true }))[0].data.key;
  for (const show of [true, false]) {
    d.got.length = 0;
    await net({ op: "pairCode", show }, d.send, fakeNet());
    assert.deepStrictEqual(d.got.map((m) => [m.cmd, m.data.mayPair, m.data.key]), [["DLZMOD_NET_STATE", undefined, undefined]]);
  }
  assert.strictEqual(tryCode(mine).ok, true, "the screen's code is left alone");
  // a connection that is no paired device's gets nothing of it
  const got = [];
  await net({ op: "pairCode", show: false }, (m) => got.push(m), fakeNet());
  assert.strictEqual(got[0].cmd, "DLZMOD_NET_RESULT");
});
test("devices: an iPad paired as a Mac before is an iPad once its page says that it has a touch screen", async () => {
  on("touch");
  const d = connect(pairAs("Mac"), { ua: UA.Mac }), pc = connect(pairAs("Windows computer"));
  for (const x of [d, pc]) {
    await net({ op: "deviceTouch" }, x.send, fakeNet());
    assert.deepStrictEqual(x.got, []);
  }
  assert.deepStrictEqual(list().map((x) => x.kind), ["Windows computer", "iPad"]);
  assert.deepStrictEqual(await screen({ op: "deviceTouch" }), []);
});
test("pairing by a device: one code on the whole mixer; the mixer's own screen wins, a device ends only its own", async () => {
  const d = await guestWithRight("one"), e = connect(pairAs("Mac"));
  await allow("Mac");
  const theirs = (await code(d)).key;
  assert.strictEqual(status().code, false, "not the screen's own");
  assert.match((await code(e)).refused, /^Another device is being paired/);
  await ask(e.send, { op: "pairCode", show: false }, e.got);
  await screen({ op: "pairCode", show: false });
  const s = await ask(d.send, { op: "status", only: "pair", code: true }, d.got);
  assert.strictEqual(s.pair.code, true, "neither another device nor the screen's popup closing ends it");
  const mine = (await screen({ op: "pairCode", show: true }))[0].data.key;
  assert.strictEqual((await ask(d.send, { op: "status", only: "pair", code: true }, d.got)).pair.code, false, "the screen's");
  assert.strictEqual(tryCode(theirs).ok, false);
  assert.match((await code(d)).refused, /^Another device is being paired/);
  await ask(d.send, { op: "pairCode", show: false }, d.got);
  assert.strictEqual(status().code, true);
  const seen = ctx.DLZMOD_pairCodeState.seen -= 5000;
  await ask(d.send, { op: "status", only: "pair", code: true }, d.got);
  assert.strictEqual(ctx.DLZMOD_pairCodeState.seen, seen, "nor does its popup keep the screen's");
  assert.strictEqual(tryCode(mine).ok, true);
  assert.strictEqual(list()[0].by, "", "paired by the screen");
});
test("pairing by a device: 5 codes in a minute, 3 minutes each, gone 15 s after its popup's last word", async () => {
  on("limits");
  const d = connect(pairAs("iPhone")), T = 5e9;
  await allow("iPhone");
  const at = (t, a = { show: true }) => {
    d.got.length = 0;
    ctx.DLZMOD_deviceCode(a, d.send, (cmd, data) => d.got.push(plain(data)), t);
    return d.got[0];
  };
  for (let i = 0; i < 5; i++) assert.ok(at(T + i).key, "code " + i);
  for (const t of [T + 5, T + 59999]) assert.strictEqual(at(t).refused, "Too many codes.\nTry again in a minute.");
  const { key } = at(T + 60001);
  assert.strictEqual(tryCode(key, T + 60001 + 15000).ok, false, "silent for 15 s");
  const k2 = at(T + 200000).key;
  const poll = (t) => ctx.DLZMOD_deviceStatus({ code: true }, d.send, t);
  for (let t = T + 200000; t < T + 379999; t += 2000) assert.strictEqual(poll(t).pair.code, true);
  assert.strictEqual(tryCode(k2, T + 380000).ok, false, "3 minutes");
});
test("pairing by a device: never a 17th device, which would push out one of the owner's", async () => {
  const d = await guestWithRight("full");
  for (let i = 0; i < 14; i++) pairAs("Mac");
  const { key } = await code(d);
  assert.strictEqual(tryCode(key).ok, true, "the 16th");
  assert.match((await code(d)).refused, /^16 devices are paired/);
  // a code from before, used once there are 16
  assert.strictEqual(tryCode(ctx.DLZMOD_pairCodeNew(undefined, d.hash)).full, true);
  assert.strictEqual(status().devices, 16);
});
test("forgotten: the mixer tells a browser that is not paired, and only that one, on the page and with Remote Control off", () => {
  on("mark");
  const token = pairAs("iPhone"), mark = (o) => gate(httpReq("192.168.1.50", "/", o)).headers;
  const mine = { method: "HEAD", headers: { cookie: cookie(token) } };
  assert.strictEqual(gate(httpReq("192.168.1.50", "/", mine)), "next", "paired");
  assert.strictEqual(gate(httpReq("192.168.1.50", "/srv_data.json", { headers: mine.headers })).headers["X-Dlzmod-Unpaired"], undefined);
  forgetAll();
  assert.strictEqual(mark(mine)["X-Dlzmod-Unpaired"], "1");
  pairSet(false);
  assert.strictEqual(mark(mine)["X-Dlzmod-Unpaired"], "1");
});
test("devices: a last word or a drop that fails keeps nobody else connected", () => {
  on("broken");
  const a = connect(pairAs("iPhone")), b = connect(pairAs("Mac"));
  a.socket.disconnect = () => {
    throw new Error("closing already");
  };
  ctx.DLZMOD_pairedSockets.get(a.socket).send = () => {
    throw new Error("gone");
  };
  forgetAll();
  assert.deepStrictEqual([b.socket.dropped, ctx.DLZMOD_pairedSockets.size], [1, 0]);
});
