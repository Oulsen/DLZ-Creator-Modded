// Tests for dlzmod-server-bluetooth.js: Bluetooth Name
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { ctx, SCREEN, plain, test, PHONE, ROOTS, INSTALL } = require("./harness");
const { DLZMOD_cmdAllowed: cmdOk } = ctx;

// Bluetooth Name (#17): its files in a folder of their own, never this PC's /root, /var/lib or /run
const btRig = (o = {}) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dlzbt-"));
  const p = { btName: path.join(d, "lib", "bt-name"), btAsk: path.join(d, "lib", "bt-name-new"),
    btMarker: path.join(d, ".bt-name-set-v2"), liteFile: path.join(d, ".dlzlite"), btStatus: path.join(d, "run", "status"),
    btRan: path.join(d, "run", "ran") };
  if (o.xs !== false) fs.writeFileSync(p.liteFile, "");
  if (o.sent !== false) fs.writeFileSync(p.btMarker, "");   // stock: the module had its name
  if (o.ran !== false) {   // dlzmod-faderlink ran in this boot
    fs.mkdirSync(path.dirname(p.btRan), { recursive: true });
    fs.writeFileSync(p.btRan, "");
  }
  if (o.name !== undefined) {
    fs.mkdirSync(path.dirname(p.btName), { recursive: true });
    fs.writeFileSync(p.btName, o.name);
  }
  if (o.last !== undefined) {
    fs.mkdirSync(path.dirname(p.btStatus), { recursive: true });
    fs.writeFileSync(p.btStatus, o.last + "\n");
  }
  const paths = ctx.DLZMOD_btPaths(p);
  const set = (name, to = SCREEN, bus = null) => {
    const out = [];
    ctx.DLZMOD_btNameSet({ name: name }, Object.assign((m) => out.push(plain(m)), { dlzmodLocal: to.dlzmodLocal, dlzmodPaired: to.dlzmodPaired }), paths, bus);
    return out;
  };
  const state = (to = SCREEN) => {
    const out = [];
    ctx.DLZMOD_btName({}, Object.assign((m) => out.push(plain(m)), { dlzmodLocal: to.dlzmodLocal, dlzmodPaired: to.dlzmodPaired }), paths);
    return out[0];
  };
  const has = (f) => fs.existsSync(p[f]);
  const read = (f) => fs.readFileSync(p[f], "utf8");
  return { p, paths, set, state, has, read, dir: d };
};
test("bluetooth name: the stock name and the longest name by model (/root/.dlzlite, only read)", () => {
  const xs = btRig(), full = btRig({ xs: false });
  assert.strictEqual(ctx.DLZMOD_btStock(xs.paths), "DLZ | Creator XS");
  assert.strictEqual(ctx.DLZMOD_btStock(full.paths), "DLZ | Creator");
  assert.deepStrictEqual([xs.state().data.max, full.state().data.max], [16, 13]);
  assert.ok(xs.has("liteFile") && !full.has("liteFile"), "the model marker as it was");
});
test("bluetooth name: printable ASCII, no space at either end, 1 to the model's longest", () => {
  const v = ctx.DLZMOD_btValid;
  for (const n of ["A", "Studio Mixer", "x".repeat(16), "DLZ | Creator XS", "#1 ~{}!"]) assert.ok(v(n, 16), n);
  for (const n of ["", " a", "a ", "x".repeat(17), "Café", "a\tb", "a\nb", "\u0000", undefined, 5]) assert.ok(!v(n, 16), String(n));
  assert.ok(v("x".repeat(13), 13) && !v("x".repeat(14), 13), "full-size: 13");
});
// a clock of the test's own for fn(tick), and no rename by a paired device before it
const atOwnTime = (fn) => {
  const mono = ctx.DLZMOD_monoNow, get = ctx.getDataKey;
  let now = 1e6;
  ctx.DLZMOD_monoNow = () => now;
  ctx.DLZMOD_btPaired.at = -Infinity;
  try {
    fn((ms) => (now += ms));
  } finally {
    ctx.DLZMOD_monoNow = mono;
    ctx.getDataKey = get;
    ctx.DLZMOD_btPaired.at = -Infinity;
  }
};
const PAIRED = Object.assign(() => {}, { dlzmodPaired: true });
test("bluetooth name: paired devices together rename at most every 10 s; the screen, and a name it has, any time", () => {
  atOwnTime((tick) => {
    const b = btRig(), files = () => [b.read("btName"), fs.statSync(b.p.btName).ino, fs.statSync(b.p.btAsk).ino];
    assert.strictEqual(b.set("One", PAIRED)[0].data.ok, true);
    const was = files();
    tick(9999);
    const soon = b.set("Two", PAIRED)[0].data;
    assert.deepStrictEqual([soon.ok, soon.text], [false, "The name was changed a moment ago.\nTry again in a few seconds."]);
    assert.match(b.set("One", PAIRED)[0].data.text, /^That name is already set/, "the name it has: no waiting");
    assert.match(b.set("Café", PAIRED)[0].data.text, /^Not a usable name/, "a wrong name says so first");
    assert.deepStrictEqual(files(), was, "none of the three wrote anything");
    assert.ok(b.set("Three")[0].data.ok && b.set("Four")[0].data.ok, "the mixer's own screen has no limit");
    assert.strictEqual(b.set("Five", PAIRED)[0].data.ok, false, "and does not end the wait");
    tick(1);
    assert.strictEqual(b.set("Five", PAIRED)[0].data.ok, true);
    assert.strictEqual(b.read("btName"), "Five");
  });
});
test("bluetooth name: while the mixer records not from a paired device, and that is no change to wait after", () => {
  atOwnTime(() => {
    const b = btRig();
    ctx.getDataKey = (k) => (k === "recState" ? 1 : undefined);
    const r = b.set("Studio", PAIRED)[0].data;
    assert.deepStrictEqual([r.ok, r.text], [false, "The mixer is busy with a recording.\nTry again when it has finished."]);
    assert.ok(!b.has("btName") && !b.has("btAsk"), "nothing written");
    assert.strictEqual(b.set("Screen")[0].data.ok, true, "the mixer's own screen as before");
    ctx.getDataKey = () => undefined;
    assert.strictEqual(b.set("Studio", PAIRED)[0].data.ok, true);
  });
});
test("bluetooth name: a new one tells every screen and browser to ask again, without the name; nothing else does", () => {
  atOwnTime(() => {
    const b = btRig(), told = [], bus = { send: (m) => told.push(plain(m)) };
    b.set("Café", SCREEN, bus);
    b.set("Studio", PHONE, bus);
    b.set("", SCREEN, bus);   // the name it has
    assert.deepStrictEqual(told, []);
    b.set("Studio", PAIRED, bus);
    b.set("Hall", SCREEN, bus);
    assert.deepStrictEqual(told, Array(2).fill({ cmd: "DLZMOD_BT_NAME_CHANGED", id: 0, data: {} }));
    const err = ctx.console.error, errs = [];
    ctx.console.error = (...a) => errs.push(a.join(" "));
    try {
      assert.strictEqual(b.set("Last", SCREEN, { send: () => {
        throw new Error("gone");
      } })[0].data.ok, true, "saved all the same");
    } finally {
      ctx.console.error = err;
    }
    assert.match(errs[0], /telling the others: gone/);
  });
});
test("bluetooth name: from the mixer's own screen and paired devices, not from another one", () => atOwnTime((tick) => {
  const b = btRig(), paired = Object.assign(() => {}, { dlzmodPaired: true });
  for (const to of [PHONE, Object.assign(() => {}, { dlzmodPaired: 1 }), Object.assign(() => {}, { dlzmodLocal: "yes" })]) {
    const out = b.set("Studio", to);
    assert.strictEqual(out[0].cmd, "DLZMOD_BT_NAME_RESULT");
    assert.strictEqual(out[0].data.ok, false);
    assert.match(out[0].data.text, /only be changed on the\nmixer's own screen or a paired device/);
  }
  assert.ok(!b.has("btName") && !b.has("btAsk") && b.has("btMarker"), "nothing written, the marker kept");
  const H = { DLZMOD_BT_NAME: () => {}, DLZMOD_BT_NAME_SET: () => {} };
  assert.strictEqual(cmdOk(H, "DLZMOD_BT_NAME_SET", { name: "x" }, PHONE, ROOTS), "only on the mixer's own screen");
  assert.strictEqual(cmdOk(H, "DLZMOD_BT_NAME_SET", { name: "x" }, paired, ROOTS), "");
  assert.strictEqual(cmdOk(H, "DLZMOD_BT_NAME_SET", { name: "x" }, SCREEN, ROOTS), "");
  assert.strictEqual(cmdOk(H, "DLZMOD_BT_NAME", {}, PHONE, ROOTS), "");
  // a paired device: checked and saved as from the screen, and its state says it may (remote false)
  for (const n of ["Café", "x".repeat(17), undefined]) assert.strictEqual(b.set(n, paired)[0].data.ok, false, String(n));
  assert.ok(!b.has("btName") && !b.has("btAsk"), "a wrong name writes nothing");
  assert.strictEqual(b.set(" Studio ", paired)[0].data.ok, true);
  assert.deepStrictEqual([b.read("btName"), b.has("btAsk"), b.has("btMarker")], ["Studio", true, true]);
  assert.deepStrictEqual(b.state(paired).data, b.state(SCREEN).data);
  tick(10000);
  b.set("", paired);
  assert.ok(!b.has("btName"), "back to the original name");
  // another device sees the name, marked remote
  const s = btRig().state(PHONE);
  assert.strictEqual(s.cmd, "DLZMOD_BT_NAME_STATE");
  assert.deepStrictEqual(s.data, { name: "", stock: "DLZ | Creator XS", max: 16, pending: false, asked: false, again: false, last: "", remote: true });
}));
test("bluetooth name: a new name is the request and the name, trimmed; the marker stays for faderlink's start", () => {
  const b = btRig();
  const out = b.set("  Studio Mixer ");
  assert.strictEqual(out[0].data.ok, true);
  assert.match(out[0].data.text, /^New Bluetooth name:\nStudio Mixer\nPhones show it from the next start of the mixer,\nonce Bluetooth is on\./);
  assert.match(out[0].data.text, /paired before\nmay show the old name until it pairs again\.$/);
  assert.strictEqual(b.read("btName"), "Studio Mixer", "no newline, no spaces at the ends");
  assert.strictEqual(b.read("btAsk"), "");
  assert.ok(b.has("btMarker"), "never removed here: a running faderlink would send its own name");
  assert.deepStrictEqual(b.state().data, { name: "Studio Mixer", stock: "DLZ | Creator XS", max: 16, pending: true, asked: true, again: false, last: "", remote: false });
  assert.ok(!fs.readdirSync(path.dirname(b.p.btName)).some((f) => f.endsWith(".dlzmod-new")), "no temp file left");
  // the same name again: nothing written, it says so
  fs.unlinkSync(b.p.btAsk);
  fs.unlinkSync(b.p.btMarker);   // faderlink took the request, the name not sent yet (Bluetooth off)
  assert.strictEqual(b.set("Studio Mixer")[0].data.text, "That name is already set:\nStudio Mixer\nPhones see it once Bluetooth is on.");
  assert.ok(!b.has("btAsk"));
  assert.deepStrictEqual([b.state().data.pending, b.state().data.asked], [true, false]);
  fs.writeFileSync(b.p.btAsk, "");   // put back by faderlink's start (refused): from the next start
  assert.match(b.set("Studio Mixer")[0].data.text, /^That name is already set:\nStudio Mixer\nPhones show it from the next start/);
  fs.unlinkSync(b.p.btAsk);
  fs.writeFileSync(b.p.btMarker, "");   // sent
  assert.strictEqual(b.set("Studio Mixer")[0].data.text, "That is the name it already has:\nStudio Mixer");
  assert.strictEqual(b.state().data.pending, false);
});
test("bluetooth name: lengths 1, 13 and 16 by model; longer, accents and control characters refused", () => {
  const xs = btRig(), full = btRig({ xs: false });
  for (const [b, n] of [[xs, "A"], [xs, "x".repeat(16)], [full, "A"], [full, "y".repeat(13)]]) {
    assert.strictEqual(b.set(n)[0].data.ok, true, n);
    assert.strictEqual(b.read("btName"), n);
  }
  for (const [b, n, why] of [[xs, "x".repeat(17), /^At most 16 characters/], [full, "y".repeat(14), /^At most 13 characters/],
    [xs, "Café", /without accents/], [xs, "a\tb", /without accents/], [xs, "a\u0000b", /without accents/]]) {
    const out = b.set(n);
    assert.strictEqual(out[0].data.ok, false, n);
    assert.match(out[0].data.text, why, n);
  }
  assert.strictEqual(xs.read("btName"), "x".repeat(16), "the last good name kept");
  assert.strictEqual(full.read("btName"), "y".repeat(13));
  for (const bad of [undefined, 5, null, {}]) {
    const out = [];
    ctx.DLZMOD_btNameSet({ name: bad }, Object.assign((m) => out.push(plain(m)), { dlzmodLocal: true }), xs.paths);
    assert.strictEqual(out[0].data.ok, false, String(bad));
  }
});
test("bluetooth name: empty or the stock name goes back to the original; nothing to do says so", () => {
  const b = btRig();
  assert.strictEqual(b.set("")[0].data.text, "Bluetooth already has its original name:\nDLZ | Creator XS");
  assert.ok(!b.has("btAsk") && !b.has("btName"), "nothing written");
  b.set("Studio");
  for (const back of ["", "   ", "DLZ | Creator XS"]) {
    b.set("Studio");
    const out = b.set(back);
    assert.strictEqual(out[0].data.ok, true, JSON.stringify(back));
    assert.match(out[0].data.text, /^Back to the original name:\nDLZ \| Creator XS\nPhones show it/);
    assert.ok(!b.has("btName") && b.has("btAsk") && b.has("btMarker"), "the name gone, the request there");
    assert.deepStrictEqual(b.state().data, { name: "", stock: "DLZ | Creator XS", max: 16, pending: true, asked: true, again: false, last: "", remote: false });
  }
  // full-size: its own stock name is the original
  const f = btRig({ xs: false });
  f.set("Studio");
  assert.match(f.set("DLZ | Creator")[0].data.text, /^Back to the original name:\nDLZ \| Creator\n/);
});
test("bluetooth name: the panel's state (pending, this start's faderlink, a name file it would not write)", () => {
  // [rig options, request there, {name, pending, last}]
  for (const [o, ask, want] of [
    [{}, false, { name: "", pending: false, last: "" }],
    [{ name: "Studio" }, false, { name: "Studio", pending: false, last: "" }],
    [{ name: "Studio", sent: false }, false, { name: "Studio", pending: true, last: "" }],   // Bluetooth was off
    [{ name: "Studio" }, true, { name: "Studio", pending: true, last: "" }],
    [{}, true, { name: "", pending: true, last: "" }],   // back to the original, not done yet
    [{ sent: false }, false, { name: "", pending: false, last: "" }],   // no own name and nothing asked (Bluetooth never on, or after Back once the start took the request): no note
    [{ name: "Studio\n", last: "patched" }, false, { name: "Studio", pending: false, last: "patched" }],
    [{ name: "Studio", last: "refused" }, false, { name: "Studio", pending: false, last: "refused" }],
    [{ name: "Studio", last: "something" }, false, { name: "Studio", pending: false, last: "" }],
    [{ name: "x".repeat(17) }, false, { name: "", pending: false, last: "" }],
    [{ name: "Café" }, false, { name: "", pending: false, last: "" }],
    [{ name: " Studio" }, false, { name: "", pending: false, last: "" }],
  ]) {
    const b = btRig(o);
    if (ask) {
      fs.mkdirSync(path.dirname(b.p.btAsk), { recursive: true });
      fs.writeFileSync(b.p.btAsk, "");
    }
    const s = b.state().data;
    assert.deepStrictEqual({ name: s.name, pending: s.pending, last: s.last }, want, JSON.stringify([o, ask]));
  }
});
test("bluetooth name: a request newer than this start's faderlink is asked; one it put back before its status is not", () => {
  const T0 = new Date("2026-01-01T10:00:00Z"), T1 = new Date("2026-01-01T10:05:00Z");
  const rig = (o, askAt, statusAt) => {
    const b = btRig(o);
    fs.mkdirSync(path.dirname(b.p.btAsk), { recursive: true });
    fs.writeFileSync(b.p.btAsk, "");
    fs.utimesSync(b.p.btAsk, askAt, askAt);
    if (statusAt) fs.utimesSync(b.p.btStatus, statusAt, statusAt);
    return b.state().data;
  };
  // refused at this start, request and marker put back before the status: red, not "next start"
  let s = rig({ name: "Studio", last: "refused" }, T0, T1);
  assert.deepStrictEqual([s.pending, s.asked, s.last], [true, false, "refused"]);
  // the same time: not asked (only a later rename is)
  s = rig({ name: "Studio", last: "refused" }, T0, T0);
  assert.strictEqual(s.asked, false);
  // a rename after that start: asked
  s = rig({ name: "Other", last: "refused" }, T1, T0);
  assert.deepStrictEqual([s.pending, s.asked, s.last], [true, true, "refused"]);
  s = rig({ name: "Studio", last: "patched" }, T1, T0);
  assert.deepStrictEqual([s.pending, s.asked], [true, true]);
  // no start of the copy in this boot (no status): any request is for the next start
  s = rig({ name: "Studio" }, T0);
  assert.deepStrictEqual([s.pending, s.asked, s.last], [true, true, ""]);
});
test("bluetooth name: a rename that waits while faderlink's start script did not run in this boot: one more start", () => {
  // the script ran: the usual notes
  let b = btRig({ name: "Studio", sent: false });
  assert.deepStrictEqual([b.state().data.pending, b.state().data.again], [true, false]);
  // it did not run (its drop-in placed at this start, after systemd had loaded the units)
  for (const o of [{ name: "Studio", ran: false, sent: false }, { name: "Studio", ran: false }, { ran: false, sent: false }]) {
    b = btRig(o);
    if (o.sent !== false) {
      fs.mkdirSync(path.dirname(b.p.btAsk), { recursive: true });
      fs.writeFileSync(b.p.btAsk, "");   // a rename's request, not taken
    }
    const s = b.state().data;
    assert.deepStrictEqual([s.pending, s.again], [o.name !== undefined, o.name !== undefined], JSON.stringify(o));
  }
  b = btRig({ ran: false });
  b.set("Studio");
  assert.deepStrictEqual([b.state().data.pending, b.state().data.again], [true, true], "a rename in such a boot");
  // nothing waits: no note, whether it ran or not
  for (const o of [{ ran: false }, { name: "Studio", ran: false }, {}]) {
    const s = btRig(o).state().data;
    assert.deepStrictEqual([s.pending, s.again], [false, false], JSON.stringify(o));
  }
});
test("bluetooth name: a write that fails says so", () => {
  const b = btRig();
  fs.mkdirSync(path.dirname(b.p.btName), { recursive: true });
  fs.mkdirSync(b.p.btAsk);   // a folder where the request goes: the write fails
  const out = b.set("Studio");
  assert.strictEqual(out[0].data.ok, false);
  assert.match(out[0].data.text, /^Could not save the name\./);
  assert.ok(!b.has("btName") || b.read("btName") !== "Studio", "no name without its request");
});
test("bluetooth name: patch.py registers the commands and answers, the rename in the screen's list and the paired devices'", () => {
  const src = fs.readFileSync(path.join(INSTALL, "patch.py"), "utf8");
  for (const hook of ["DLZMOD_BT_NAME(e,t,a,i){DLZMOD_btName(e,i)}", "DLZMOD_BT_NAME_SET(e,t,a,i){DLZMOD_btNameSet(e,i,void 0,ee)}", "DLZMOD_btNameChanged()",
    "DLZMOD_setBtName(t)", "DLZMOD_btNameResult(t)", "DLZMOD_btNameRow(this,i)", "DLZMOD_btNamePaint(t,this)", "DLZMOD_btNameAsk()"]) {
    assert.ok(src.includes(hook), hook);
  }
  const only = vm.runInContext("DLZMOD_SCREEN_ONLY", ctx);
  assert.ok(only.includes("DLZMOD_BT_NAME_SET"));
  assert.ok(!only.includes("DLZMOD_BT_NAME"));
  assert.deepStrictEqual(plain(vm.runInContext("DLZMOD_PAIRED_TOO.filter((c) => !DLZMOD_PAIRED_FILES.includes(c))", ctx)),
    ["DLZMOD_BT_NAME_SET"], "nothing else of the screen's for a paired device");
  // the paths the card's scripts use (sd-system/dlzmod-faderlink, dlzmod-btname)
  const p = ctx.DLZMOD_btPaths();
  const wrapper = fs.readFileSync(path.join(INSTALL, "sd-system", "dlzmod-faderlink"), "utf8");
  const patcher = fs.readFileSync(path.join(INSTALL, "sd-system", "dlzmod-btname"), "utf8");
  for (const f of [p.name, p.ask, p.marker, path.dirname(p.status)]) assert.ok(wrapper.includes(f), "wrapper: " + f);
  assert.strictEqual(path.dirname(p.ran), path.dirname(p.status));
  assert.ok(wrapper.includes('/usr/bin/touch "$DIR/' + path.basename(p.ran) + '"'), "wrapper: " + p.ran);
  assert.ok(patcher.includes(p.name) && patcher.includes(p.lite), "patcher: the name and the model marker");
  assert.ok(patcher.includes('"' + "DLZ | Creator XS" + '"') && patcher.includes('"' + "DLZ | Creator" + '"'), "patcher: the stock names");
});
test("bluetooth: on again when server.js comes back after a crash, off at power-on as stock (#6)", () => {
  const marker = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dlzbts-")), "init-done");
  assert.strictEqual(ctx.DLZMOD_btAtStart(1, marker), 0, "power-on: stock turns it on once the screen is up");
  fs.writeFileSync(marker, "");
  assert.strictEqual(ctx.DLZMOD_btAtStart(1, marker), 1, "the mixer had started: as it was");
  assert.strictEqual(ctx.DLZMOD_btAtStart(0, marker), 0, "never on by itself");
  assert.strictEqual(ctx.DLZMOD_btAtStart(undefined, marker), 0, "an older state without the key");
});
