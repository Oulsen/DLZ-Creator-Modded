// Tests for dlzmod-server-paircode.js: pairing by scanning a code, the one-time key and its limits
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { ctx, HOST, test, pairIn, cookie, plain, pairOne, sendTo, remoteTo, paired, fakeNet, gate, httpReq, httpRes,
  INSTALL, modText } = require("./harness");
const { DLZMOD_net: net, DLZMOD_pairSet: pairSet, DLZMOD_pairTry: pairTry, DLZMOD_pairStatus: pairStatus,
  DLZMOD_pairForget: pairForget, DLZMOD_pairSetPin: setPin, DLZMOD_pairValid: pairValid, DLZMOD_pairCodeNew: newCode,
  DLZMOD_pairCodeTry: tryCode, DLZMOD_pairCodeEnd: endCode, DLZMOD_pairCodeOn: codeOn, DLZMOD_pairCodeSeen: seen } = ctx;

const T = 1000000000;
const WRONG = "A".repeat(22);
// Remote Control on, with a fresh state
const on = (name) => {
  const dir = pairIn("code-" + name);
  pairSet(true);
  return dir;
};
// the popup asks every 2 s that it is open, from one time to another
const open = (from, to) => {
  for (let t = from; t <= to; t += 2000) seen(t);
};
// a POST to /dlzmod-pair, as a phone's
const post = (body, headers) => new Promise((resolve) => {
  const req = httpReq("192.168.1.50", "/dlzmod-pair", { method: "POST", headers });
  const res = httpRes(), end = res.end;
  res.end = function (b) {
    end.call(this, b);
    resolve(res);
  };
  ctx.DLZMOD_remoteHttp(req, res, () => resolve("next"));
  req.emit("data", body);
  req.emit("end");
});
// every line logged while fn runs
const logged = async (fn) => {
  const said = [], { log, error } = ctx.console;
  ctx.console.log = ctx.console.error = (...a) => said.push(a.join(" "));
  try {
    await fn();
  } finally {
    Object.assign(ctx.console, { log, error });
  }
  return said.join("\n");
};

test("pair code: 128 random bits, another each time; only its hash is kept, in memory; never the PIN", () => {
  const dir = on("key");
  const keys = [newCode(T), newCode(T), newCode(T)];
  for (const k of keys) {
    assert.match(k, /^[A-Za-z0-9_-]{22}$/);
    assert.strictEqual(Buffer.from(k, "base64url").length, 16);
  }
  assert.strictEqual(new Set(keys).size, 3);
  const s = ctx.DLZMOD_pairCodeState;
  assert.strictEqual(Buffer.from(s.hash).toString("hex"), crypto.createHash("sha256").update(keys[2]).digest("hex"));
  assert.ok(!JSON.stringify([s, pairStatus(T)]).includes(keys[2]), "not in the status either");
  assert.ok(!keys.some((k) => k.includes(pairStatus(T).pin)));
  assert.deepStrictEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"))).sort(),
    ["devices", "on", "own", "pin", "tokens"], "nothing of it on the card");
});
test("pair code: from the cryptographic random source, compared in constant time", () => {
  on("source");
  const { randomBytes, timingSafeEqual } = crypto, sizes = [];
  let compared = 0;
  crypto.randomBytes = (n) => (sizes.push(n), randomBytes(n));
  crypto.timingSafeEqual = (a, b) => (compared++, timingSafeEqual(a, b));
  try {
    const key = newCode(T);
    assert.deepStrictEqual(sizes, [16]);
    for (const k of [WRONG, "", key + "x", undefined]) assert.strictEqual(tryCode(k, T).ok, false, String(k));
    assert.strictEqual(compared, 4, "also for a key of another length");
    assert.strictEqual(tryCode(key, T).ok, true);
  } finally {
    Object.assign(crypto, { randomBytes, timingSafeEqual });
  }
});
test("pair code: the right key pairs one device, once; a random PIN is new after it, an own PIN stays", () => {
  on("once");
  const key = newCode(T), pin = pairStatus(T).pin;
  const r = tryCode(key, T);
  assert.ok(r.ok && pairValid(cookie(r.token)));
  assert.deepStrictEqual([pairStatus(T).devices, pairStatus(T).pairings, pairStatus(T).code], [1, 1, false]);
  assert.notStrictEqual(pairStatus(T).pin, pin);
  assert.deepStrictEqual(plain(tryCode(key, T)), { ok: false, wait: 0 }, "used");
  setPin("482915");
  assert.strictEqual(tryCode(newCode(T), T).ok, true);
  assert.strictEqual(pairStatus(T).pin, "482915");
});
test("pair code: 3 minutes at most, however long the popup is open", () => {
  on("time");
  const key = newCode(T);
  open(T, T + 178000);
  assert.strictEqual(pairStatus(T + 179999).code, true);
  open(T + 179000, T + 179999);
  assert.strictEqual(tryCode(key, T + 180000).ok, false);
  assert.strictEqual(pairStatus(T + 179999).code, false, "ended for good");
  const k2 = newCode(T);
  open(T, T + 178000);
  assert.strictEqual(tryCode(k2, T + 179999).ok, true, "just in time");
});
test("pair code: gone 15 s after the popup last said that it is open (the screen restarted, the mixer sleeps)", () => {
  on("silence");
  const key = newCode(T);
  seen(T + 10000);
  assert.strictEqual(codeOn(T + 24999), true);
  assert.strictEqual(tryCode(key, T + 25000).ok, false);
  seen(T + 25001);
  assert.strictEqual(codeOn(T + 25001), false, "a late word does not bring it back");
});
test("pair code: ends with a new code, Hide, off, Forget, a new PIN, a pairing by PIN, and a restart", () => {
  const ends = {
    "a new code": () => newCode(T), "Hide or Close": () => endCode(), "off and on": () => (pairSet(false), pairSet(true)),
    "Forget All Devices": () => pairForget(), "a new PIN": () => setPin("482915"),
    "a pairing by PIN": () => assert.ok(pairTry(pairStatus(T).pin, T).ok),
  };
  for (const [what, end] of Object.entries(ends)) {
    on("ends");
    const key = newCode(T);
    end();
    assert.strictEqual(tryCode(key, T).ok, false, what);
  }
  const dir = on("off");
  const key = newCode(T);
  pairSet(false);
  assert.deepStrictEqual(plain(tryCode(key, T)), { ok: false, off: true, wait: 0 });
  assert.strictEqual(newCode(T), "", "no code while Remote Control is off");
  pairSet(true);
  const k2 = newCode(T);
  const again = vm.createContext({ require, process, Buffer, URL, setTimeout, clearTimeout, setImmediate, setInterval,
    clearInterval, console: { log() {}, error() {} } });
  vm.runInContext(modText(path.join(INSTALL, "server-mod")), again);
  again.DLZMOD_pairDir = () => dir;
  assert.strictEqual(again.DLZMOD_pairStatus(T).on, true, "the pairing itself is kept");
  assert.strictEqual(again.DLZMOD_pairCodeTry(k2, T).ok, false, "the code is not");
});
test("pair code: off that the card cannot take ends it too; a pairing the card cannot take leaves it for another try", () => {
  const dir = on("nosave");
  const key = newCode(T), block = path.join(dir, "state.json.dlzmod-new");
  fs.mkdirSync(block);   // where the temp file goes: every save fails
  assert.deepStrictEqual(plain(tryCode(key, T)), { ok: false, wait: 0, failed: true });
  assert.strictEqual(pairStatus(T).code, true);
  assert.strictEqual(pairForget(), "removed");
  assert.strictEqual(pairStatus(T).code, false);
  fs.rmdirSync(block);
});
test("pair code: wrong and old keys never count and never clear the count of wrong PINs; the pause holds up a code too", () => {
  on("limit");
  const pin = pairStatus(T).pin, bad = pin === "000000" ? "111111" : "000000";
  const old = newCode(T), key = newCode(T), p = ctx.DLZMOD_pair();
  for (let i = 0; i < 100; i++) {
    assert.deepStrictEqual(plain(tryCode(i % 2 ? old : WRONG, T)), { ok: false, wait: 0 });
  }
  assert.deepStrictEqual([p.fails, p.pauses, p.until], [0, 0, 0]);
  for (let i = 0; i < 4; i++) {
    assert.strictEqual(pairTry(bad, T).wait, 0);
    tryCode(WRONG, T);
  }
  assert.deepStrictEqual(plain(pairTry(bad, T)), { ok: false, wait: 60 }, "the fifth wrong PIN, whatever came between");
  assert.strictEqual(tryCode(WRONG, T + 1000).ok, false);
  assert.strictEqual(tryCode(key, T + 1000).ok, false, "the right key during the pause");
  assert.strictEqual(pairTry(pin, T + 1000).ok, false, "the right PIN as well");
  assert.strictEqual(p.pauses, 1);
  open(T, T + 60000);
  assert.strictEqual(tryCode(key, T + 60000).ok, true);
  assert.strictEqual(p.pauses, 0, "a real pairing clears it");
});
test("pair code: a wrong key is not logged, saves nothing, and without a code on screen is not even compared", async () => {
  const dir = on("cheap"), state = path.join(dir, "state.json"), before = fs.statSync(state).mtimeMs;
  const { createHash } = crypto;
  let hashed = 0;
  crypto.createHash = (...a) => (hashed++, createHash(...a));
  try {
    assert.strictEqual(await logged(async () => {
      for (let i = 0; i < 20; i++) await post("key=" + WRONG, { origin: "http://" + HOST });
    }), "");
  } finally {
    crypto.createHash = createHash;
  }
  assert.deepStrictEqual([hashed, fs.statSync(state).mtimeMs, pairStatus().wait], [0, before, 0]);
});
test("pair code: made and ended only from the mixer's own screen, the key only in that one answer", async () => {
  on("screen");
  for (const other of [remoteTo, paired]) {
    const sent = [];
    await net({ op: "pairCode", show: true }, other(sent), fakeNet());
    assert.ok(!JSON.stringify(sent).includes("key"));
    assert.strictEqual(pairStatus().code, false);
  }
  const mine = [], theirs = [];
  let key = "";
  const said = await logged(async () => {
    await net({ op: "pairCode", show: true }, sendTo(mine), fakeNet());
    key = mine[0].data.key;
    await net({ op: "pairCode", show: false }, paired(theirs), fakeNet());
    await net({ op: "status", only: "pair", code: true }, sendTo(mine), fakeNet());
    await net({ op: "status" }, sendTo(mine), fakeNet());
    await net({ op: "status" }, paired(theirs), fakeNet());
    tryCode(WRONG);
    assert.strictEqual(pairStatus().code, true, "another device cannot end it");
    assert.ok(tryCode(key).ok);
  });
  assert.deepStrictEqual([mine[0].cmd, mine[0].data.only, mine[0].data.pair.code], ["DLZMOD_NET_STATE", "pair", true]);
  assert.match(key, /^[\w-]{22}$/);
  assert.ok(!JSON.stringify([mine.slice(1), theirs]).includes(key));
  assert.ok(said.includes("a device was paired") && !said.includes(key), "never in the log");
  await net({ op: "pairCode", show: true }, sendTo(mine), fakeNet());
  const last = [];
  await net({ op: "pairCode", show: false }, sendTo(last), fakeNet());
  assert.deepStrictEqual([last[0].data.key, last[0].data.pair.code], [undefined, false]);
});
test("pair code: Show lets pairing go on after too many wrong ones; the popup's word keeps the code", async () => {
  on("resume");
  ctx.DLZMOD_pair().pauses = 10;
  assert.strictEqual(pairStatus().stopped, true);
  await net({ op: "pairCode", show: true }, sendTo([]), fakeNet());
  assert.strictEqual(pairStatus().stopped, false);
  const s = ctx.DLZMOD_pairCodeState;
  s.seen -= 10000;
  const before = s.seen;
  await net({ op: "status", only: "pair" }, sendTo([]), fakeNet());
  assert.strictEqual(s.seen, before, "the page's own poll is no word of the popup");
  await net({ op: "status", only: "pair", code: true }, sendTo([]), fakeNet());
  assert.ok(s.seen > before);
});
test("pair code: opening the address pairs nothing and keeps the key; the page's own POST does, from this mixer's page only", async () => {
  on("http");
  const key = newCode();
  for (const method of ["GET", "HEAD", "GET"]) {
    const page = gate(httpReq("192.168.1.50", "/dlzmod-pair", { method }));
    assert.strictEqual(page.status, 200);
    assert.deepStrictEqual([page.headers["Set-Cookie"], page.headers["Cache-Control"], page.headers["X-Frame-Options"]],
      [undefined, "no-store", "DENY"]);
    assert.ok(page.body.includes("(" + ctx.DLZMOD_pairCodeSend + ")(document, window)"));
    assert.ok(!page.body.includes(key) && !page.body.includes(pairStatus().pin));
  }
  // a key in the address's own part, as nobody should send it
  gate(Object.assign(httpReq("192.168.1.50", "/dlzmod-pair"), { url: "/dlzmod-pair?key=" + key, query: { key } }));
  assert.deepStrictEqual([pairStatus().code, pairStatus().devices], [true, 0]);
  assert.strictEqual((await post("key=" + key, { origin: "http://evil.example" })).status, 403);
  assert.strictEqual((await post("key=" + key, { host: "evil.example", origin: "http://evil.example" })).status, 421);
  assert.strictEqual(pairStatus().code, true);
  const ok = await post("key=" + key, { origin: "http://" + HOST });
  assert.deepStrictEqual([ok.status, ok.headers.Location], [303, "/"]);
  const m = /^dlzmod_pair=([0-9a-f]{64}); .*HttpOnly; SameSite=Strict$/.exec(ok.headers["Set-Cookie"]);
  assert.ok(m && pairValid(cookie(m[1])));
  const again = await post("key=" + key, { origin: "http://" + HOST });
  assert.strictEqual(again.headers["Set-Cookie"], undefined);
  assert.match(again.body, /This code no longer works/);
  assert.match(again.body, /name="pin"/, "the PIN form as the way on");
  assert.ok(!again.body.includes(key));
});
test("pair code: a paired device goes straight to the mixer without using it, the key off its address", () => {
  on("known");
  const token = pairOne();
  newCode();
  const r = gate(httpReq("192.168.1.50", "/dlzmod-pair", { headers: { cookie: cookie(token) } }));
  assert.deepStrictEqual([r.status, r.headers.Location], [303, "/#"]);
  assert.deepStrictEqual([pairStatus().code, pairStatus().devices], [true, 1]);
  pairSet(false);
  assert.strictEqual(gate(httpReq("192.168.1.50", "/dlzmod-pair")).status, 403, "off");
});
test("pair code: the page takes the key out of the address first, sends it once, and only when somebody sees it", () => {
  const visit = (o) => {
    const log = [], on = {}, listen = (n, f) => (on[n] = f);
    const input = {}, els = { pin: { hidden: false }, wait: { hidden: true },
      scan: { querySelector: () => input, submit: () => log.push("sent " + input.value) } };
    const doc = Object.assign({ visibilityState: "visible", getElementById: (id) => els[id], addEventListener: listen }, o.doc);
    const win = { location: { hash: o.hash, pathname: "/dlzmod-pair", replace: (u) => log.push("to " + u) },
      history: { replaceState: (a, b, u) => log.push("address " + u) }, addEventListener: listen };
    win.self = win;
    win.top = o.framed ? {} : win;
    ctx.DLZMOD_pairCodeSend(doc, win);
    return { log, on, doc, els };
  };
  const phone = visit({ hash: "#" + WRONG });
  assert.deepStrictEqual(phone.log, ["address /dlzmod-pair", "sent " + WRONG]);
  assert.deepStrictEqual([phone.els.pin.hidden, phone.els.wait.hidden], [true, false]);
  phone.on.visibilitychange();
  assert.strictEqual(phone.log.length, 2, "once");
  phone.on.pageshow({ persisted: false });
  assert.strictEqual(phone.log.length, 2);
  phone.on.pageshow({ persisted: true });
  assert.strictEqual(phone.log[2], "to /", "back to it later");
  for (const hidden of [{ visibilityState: "hidden" }, { prerendering: true }]) {
    const preview = visit({ hash: "#" + WRONG, doc: hidden });
    assert.deepStrictEqual(preview.log, ["address /dlzmod-pair"]);
    Object.assign(preview.doc, { visibilityState: "visible", prerendering: false });
    preview.on[hidden.prerendering ? "prerenderingchange" : "visibilitychange"]();
    assert.strictEqual(preview.log[1], "sent " + WRONG, "opened after all");
  }
  assert.deepStrictEqual(visit({ hash: "#" + WRONG, framed: true }).log, [], "inside somebody else's page");
  const bare = visit({ hash: "" });
  assert.deepStrictEqual([bare.log, bare.els.pin.hidden], [[], false], "no key: the PIN form");
});
test("pair code: a second scan in the same tab loads the code's page, from every page a try can end on", async () => {
  on("again");
  const listens = (r) => r.body.includes("(" + ctx.DLZMOD_pairScanAgain + ")(window)");
  const p = ctx.DLZMOD_pair();
  assert.ok(listens(await post("key=" + WRONG, { origin: "http://" + HOST })), "an old code");
  assert.ok(listens(gate(httpReq("192.168.1.50", "/dlzmod-pair"))), "opened without a code");
  p.until = Infinity;
  assert.ok(listens(await post("key=" + WRONG, { origin: "http://" + HOST })), "a pause");
  p.until = 0;
  pairSet(false);
  assert.ok(listens(gate(httpReq("192.168.1.50", "/dlzmod-pair"))), "off");
  const on2 = {}, went = [];
  const win = { location: { hash: "", replace: (u) => went.push(u) }, addEventListener: (n, f) => (on2[n] = f) };
  ctx.DLZMOD_pairScanAgain(win);
  on2.hashchange();
  assert.deepStrictEqual(went, [], "no code, nothing to load");
  win.location.hash = "#" + WRONG;
  on2.hashchange();
  assert.deepStrictEqual(went, ["/dlzmod-pair?again#" + WRONG], "in place of the entry that has the key");
});
test("pair code: the address for the code: Wi-Fi, then the cable, last what only a computer on a cable reaches", () => {
  const v4 = (address, internal = false) => ({ family: "IPv4", address, internal });
  const ips = (list) => plain(ctx.DLZMOD_pairAddresses(list));
  assert.deepStrictEqual(ips({ lo: [v4("127.0.0.1", true)], usb0: [v4("10.10.10.1")],
    eth0: [{ family: "IPv6", address: "fe80::1", internal: false }, v4("192.168.1.42")], wlan0: [v4("10.0.0.7")] }),
  ["10.0.0.7", "192.168.1.42", "10.10.10.1"]);
  assert.deepStrictEqual(ips({ eth0: [v4("169.254.9.9")], wlan0: undefined }), ["169.254.9.9"]);
  assert.deepStrictEqual(ips({ wlan0: [v4("169.254.1.1")], eth0: [v4("192.168.1.42")] }), ["192.168.1.42", "169.254.1.1"]);
  assert.deepStrictEqual(ips({ lo: [v4("127.0.0.1", true)] }), []);
});
