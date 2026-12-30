// Tests for dlzmod-server-access.js: who may do what, the checks on stock's file commands and keys
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { ctx, test, PHONE, HANDLERS, SCREEN, ROOTS, plain, INSTALL } = require("./harness");
const { DLZMOD_isLocal: isLocal } = ctx;

// #47: stock's file commands, checked before they run
const { DLZMOD_cmdAllowed: cmdOk, DLZMOD_keyAllowed: keyOk, DLZMOD_inMedia: inMedia, DLZMOD_noOrig: noOrig } = ctx;
test("files: a refused key is logged once in a while, with its name and reason, never its value (#345)", () => {
  const lines = [];
  const log = ctx.console.log;
  ctx.console.log = (...a) => lines.push(a.join(" "));
  try {
    ctx.DLZMOD_keyRefusedLog = null;
    assert.strictEqual(keyOk("lock", "1234", PHONE), false);
    assert.strictEqual(lines.length, 1);
    assert.ok(/^dlzmod: key refused: lock \(/.test(lines[0]) && !lines[0].includes("1234"), lines[0]);
    for (let i = 0; i < 50; i++) keyOk("recFile", "/etc/shadow" + i, PHONE);
    assert.strictEqual(lines.length, 1, "a flood stays out of the log");
    ctx.DLZMOD_keyRefusedLog.at -= 13000;   // the next window
    keyOk("sample.file", "x", PHONE);
    assert.strictEqual(lines.length, 2);
    assert.ok(/50 more/.test(lines[1]) && !lines[1].includes("shadow"), lines[1]);
    ctx.DLZMOD_keyRefusedLog.at -= 13000;
    assert.strictEqual(keyOk("m.fader", 0.5, PHONE), true);
    assert.strictEqual(lines.length, 2, "an allowed key says nothing");
  } finally {
    ctx.console.log = log;
    ctx.DLZMOD_keyRefusedLog = null;
  }
});
test("commands: a mod command's action is text or left out: anything else would throw where it is named", () => {
  const all = { DLZMOD_NET() {}, DLZMOD_TIME() {}, DLZMOD_RELEASE() {} };
  const paired = Object.assign(() => {}, { dlzmodPaired: true });
  for (const cmd of Object.keys(all)) {
    for (const send of [SCREEN, paired, PHONE]) {
      for (const op of [{ toString: null }, ["status"], 1, null]) {
        assert.strictEqual(cmdOk(all, cmd, { op: op }, send, ROOTS), "not an action", cmd + " " + JSON.stringify(op));
      }
      assert.notStrictEqual(cmdOk(all, cmd, { op: "status" }, send, ROOTS), "not an action");
      assert.notStrictEqual(cmdOk(all, cmd, undefined, send, ROOTS), "not an action");
    }
  }
});
test("files: the screen keeps every file command, with names as stock uses them", () => {
  for (const [cmd, args] of [["MEDIA_DELETE", { path: "sd:/DLZ_Creator_XS_Recordings/REC_0001_otter.wav" }],
    ["MEDIA_RENAME", { path: "/srv/bankPlayer/default/loaded/a.wav", newName: "Vocals....wav" }],
    ["PRESET_WRITE", { type: "eq", name: "AC/DC", data: {} }], ["PRESET_READ", { type: "eq", name: "AC_DC" }],
    ["PRESET_RENAME", { type: "rev", name: "Hall", newName: "Big hall" }], ["SNAP_SAVE", { name: "a/b" }],
    ["SNAP_RENAME", { name: "Show 1", newName: "Show/2" }], ["SAMPLE_LOAD", { path: "\\srv\\bankPlayer\\default\\x.wav" }],
    ["PRESET_LIST", { type: "snaps" }], ["REC_START", undefined], ["DLZMOD_NET", { op: "status" }],
    ["DLZMOD_UPDATE_APPROVE", { sum: "a".repeat(64) }]]) {
    assert.strictEqual(cmdOk(HANDLERS, cmd, args, SCREEN, ROOTS), "", cmd);
  }
});
test("files: other devices keep mixing and presets, but no delete, rename, sample path or format", () => {
  for (const cmd of ["MEDIA_DELETE", "MEDIA_RENAME", "PRESET_DELETE", "PRESET_RENAME", "SNAP_DELETE", "SNAP_RENAME",
    "SAMPLE_LOAD", "SAMPLE_PREVIEW_START", "FORMAT_USB", "DLZMOD_UPDATE_APPROVE"]) {
    assert.strictEqual(cmdOk(HANDLERS, cmd, { type: "eq", name: "a", newName: "b", path: "sd:/x.wav" }, PHONE, ROOTS),
      "only on the mixer's own screen", cmd);
  }
  assert.strictEqual(cmdOk(HANDLERS, "PRESET_WRITE", { type: "eq", name: "Mine", data: {} }, PHONE, ROOTS), "");
  assert.strictEqual(cmdOk(HANDLERS, "PRESET_WRITE", { type: "snaps", name: "x", data: { recFile: "/dev/mmcblk1" } }, PHONE, ROOTS),
    "only on the mixer's own screen", "a snapshot file's keys bypass the key check when loaded");
  assert.strictEqual(cmdOk(HANDLERS, "SNAP_SAVE", { name: "Show 2" }, PHONE, ROOTS), "", "phones still save snapshots");
  assert.strictEqual(cmdOk(HANDLERS, "PRESET_WRITE", { type: "snaps", name: "x", data: {} }, SCREEN, ROOTS), "");
  assert.strictEqual(cmdOk(HANDLERS, "SNAP_LOAD", { name: "Show 1" }, PHONE, ROOTS), "");
  assert.strictEqual(cmdOk(HANDLERS, "MEDIA_SWITCH_TRACK", { path: "sd:/DLZ_Creator_XS_Recordings/REC_0001.wav" }, PHONE, ROOTS), "");
  assert.strictEqual(cmdOk(HANDLERS, "MEDIA_SWITCH_TRACK", { path: "/media/sd/../../srv/srv_data.json" }, PHONE, ROOTS),
    "not on the SD card or USB drive");
  assert.strictEqual(cmdOk(HANDLERS, "MEDIA_SWITCH_TRACK", { path: "usb:/a.wav" }, PHONE, ROOTS), "not on the SD card or USB drive",
    "no stick mounted");
});
test("files: a command's name is text: in a list it reaches no handler, from any device", () => {
  const paired = { dlzmodPaired: true };
  const handlers = {};
  const names = vm.runInContext("[...DLZMOD_SCREEN_ONLY, ...DLZMOD_RAW_NAME, 'PRESET_WRITE', 'REC_START']", ctx);
  for (const cmd of names) handlers[cmd] = () => {};
  for (const cmd of names) {
    for (const send of [paired, PHONE, SCREEN]) {
      for (const c of [[cmd], [[cmd]], { toString: () => cmd }]) {
        assert.strictEqual(cmdOk(handlers, c, { type: "eq", name: "a", newName: "b" }, send, ROOTS), "not a command", cmd);
      }
    }
  }
});
test("files: a pad's commands from another device only name a pad", () => {
  const paired = { dlzmodPaired: true };
  const handlers = { SAMPLE_REC_STORE: 1, PAD_CLEAR: 1, SAMPLE_CLEAR: 1 };
  for (const cmd of Object.keys(handlers)) {
    for (const bankKey of ["i.0.", "", "B.0.3.", "B.temp.5."]) {
      assert.strictEqual(cmdOk(handlers, cmd, { bankKey, name: "x" }, SCREEN, ROOTS), "", "the screen: " + bankKey);
    }
    assert.strictEqual(cmdOk(handlers, cmd, { bankKey: "B.0.3.", name: "x" }, paired, ROOTS), "");
    for (const bankKey of ["i.0.", "rec", "B.0.3.x.", "B.0.3.\ni.0.", ["i.0."]]) {
      assert.strictEqual(cmdOk(handlers, cmd, { bankKey, name: "../x" }, paired, ROOTS), "not a pad", String(bankKey));
    }
  }
});
test("hub: a list in a list is not followed; a track that cannot be renamed ends nothing (patch.py)", async () => {
  const src = fs.readFileSync(path.join(INSTALL, "patch.py"), "utf8");
  const loop = /'(if\(Array\.isArray\(e\)\)for\(let a of e\)[^\r\n]*)',\r?\n/.exec(src);
  const rename = /'(l\.promises\.rename\(t\+"track_"[^\r\n]*\.catch[^\r\n]*)',\r?\n/.exec(src);
  assert.ok(loop && rename, "both patches found in patch.py");
  const refused = [], ran = [], said = [];
  const c = vm.createContext({ ran, DLZMOD_keyRefused: (k, why) => refused.push(why), console: { error: (...a) => said.push(a.join(" ")) },
    l: { promises: { rename: () => Promise.reject(new Error("ENOENT")) } } });
  vm.runInContext("async function la(e,t){if('string'==typeof e)e=JSON.parse(e);" + loop[1] + "else ran.push(e.n)}", c);
  await c.la("[".repeat(20000) + "]".repeat(20000), {});
  await c.la([{ n: 1 }, [{ n: 2 }], { n: 3 }], {});
  assert.deepStrictEqual([refused, plain(ran)], [["a list in a list", "a list in a list"], [1, 3]]);
  // the hub as the list calls it, one command after the other; the device is dropped during the second
  const gone = { send: { dlzmodPaired: true } };
  c.after = (e, t) => e.n === 5 && (t.send.dlzmodGone = true);
  vm.runInContext("var hub=la;la=async(e,t)=>{await hub(e,t);after(e,t)}", c);
  ran.length = 0;
  await c.la([{ n: 4 }, { n: 5 }, { n: 6 }, { n: 7 }], gone);
  assert.deepStrictEqual(plain(ran), [4, 5], "a device that is gone: the rest of its list does not run");
  await vm.runInContext("(t,e,a)=>" + rename[1], c)("/m/", 0, "Mic 1/2");
  assert.deepStrictEqual(said, ["dlzmod: track not renamed: ENOENT"]);
});
test("files: known attack inputs are refused, from any device", () => {
  for (const send of [SCREEN, PHONE]) {
    assert.strictEqual(cmdOk(HANDLERS, "PRESET_WRITE", { type: "../../etc/cron.d", name: "x", data: "* * * * * root id" }, send, ROOTS),
      "not a preset folder");
    assert.strictEqual(cmdOk(HANDLERS, "PRESET_READ", { type: "eq", name: "../../srv_data" }, send, ROOTS), "not a plain name");
    assert.strictEqual(cmdOk(HANDLERS, "SNAP_LOAD", { name: "../../srv_data" }, send, ROOTS), "not a plain name");
    assert.strictEqual(cmdOk(HANDLERS, "PRESET_LIST", {}, send, ROOTS), "not a preset folder");
    assert.strictEqual(cmdOk(HANDLERS, "toString", {}, send, ROOTS), "not a command");
    assert.strictEqual(cmdOk(HANDLERS, "__proto__", {}, send, ROOTS), "not a command");
  }
  assert.strictEqual(cmdOk(HANDLERS, "MEDIA_RENAME", { path: "/srv/server.js.orig", newName: "../server.js" }, SCREEN, ROOTS),
    "not a plain name");
  assert.strictEqual(cmdOk(HANDLERS, "MEDIA_RENAME", { path: "sd:/a.wav", newName: ".." }, SCREEN, ROOTS), "not a plain name");
  assert.strictEqual(cmdOk(HANDLERS, "PRESET_RENAME", { type: "eq", name: "a", newName: "..\\..\\x" }, SCREEN, ROOTS), "not a plain name");
});
test("files: data keys: no prototype keys, file paths only from the screen, track names plain", () => {
  for (const k of ["__proto__", "constructor", "prototype"]) assert.ok(!keyOk(k, {}, SCREEN), k);
  for (const k of ["recFile", "sample.rec.file", "sample.prev.file", "player.currentFileName", "b.1.file"]) {
    assert.ok(!keyOk(k, "/etc/shadow", PHONE), k + " from a phone");
    assert.ok(keyOk(k, "/media/sd/x.wav", SCREEN), k + " from the screen");
  }
  assert.ok(!keyOk("i.1.name", "../../srv/server", PHONE) && !keyOk("p.2.name", "a/b", PHONE));
  for (const k of ["v.0.name", "s.name", "m.name"]) assert.ok(!keyOk(k, "../x", PHONE) && keyOk(k, "Pads", PHONE), k);
  for (const v of [["../../x"], [["x"]], { toString: 1 }, null, 5]) assert.ok(!keyOk("i.1.name", v, PHONE), "not text: " + JSON.stringify(v));
  assert.ok(keyOk("i.1.name", "Mic 1/2", SCREEN), "the screen keeps stock's names");
  assert.ok(keyOk("i.1.name", "Vocals...", PHONE) && keyOk("i.1.name", "", PHONE) && keyOk("m.fader", 0.5, PHONE));
  assert.ok(keyOk("settings.rec.toUSB", 0, PHONE) && keyOk("filename", "x", PHONE), "only whole .file / recFile names");
});
test("files: a refused key is taken out of the message stock passes on to dspserver (patch.py's loop)", () => {
  const src = fs.readFileSync(path.join(INSTALL, "patch.py"), "utf8");
  const m = /"(?:DLZMOD_sleepKeys\(e,t\);)?(?:DLZMOD_ctlRemap\(e,t\);)?(?:DLZMOD_linkMirror\(e,t\);)?(?:DLZMOD_hpUsbSwap\(e,t\);)?(for\(const\[a,i\]of Object\.entries\(e\)\)if\(null!=a&&\(DLZMOD_keyAllowed[^"]*)"/.exec(src);
  assert.ok(m, "key loop patch found in patch.py");
  const loop = new vm.Script(m[1] + "stored.push(a)}");
  const run = (e, send) => {
    const c = vm.createContext({ e, t: { send }, stored: [], DLZMOD_keyAllowed: keyOk,
      DLZMOD_knobCatch: (k) => k === "a.0.pan" });
    loop.runInContext(c);
    return c.stored;
  };
  const msg = { "m.fader": 0.5, recFile: "/dev/mmcblk1", "sample.prev.file": "/etc/shadow" };
  assert.deepStrictEqual(plain(run(msg, PHONE)), ["m.fader"]);
  assert.deepStrictEqual(plain(msg), { "m.fader": 0.5 }, "what stock broadcasts afterwards");
  const own = { recFile: "/media/sd/x.wav", "m.fader": 0.2 };
  assert.deepStrictEqual(plain(run(own, SCREEN)), ["recFile", "m.fader"]);
  assert.deepStrictEqual(plain(own), { recFile: "/media/sd/x.wav", "m.fader": 0.2 }, "the screen's keys untouched");
  const knob = { "a.0.pan": 0.6, "m.fader": 0.2 };
  assert.deepStrictEqual(plain(run(knob, SCREEN)), ["m.fader"], "a caught knob key is not stored");
  assert.deepStrictEqual(plain(knob), { "m.fader": 0.2 }, "nor broadcast");
});
test("files: inMedia only inside a mounted medium, never the root itself", () => {
  assert.ok(inMedia("sd:/REC_0001.wav", ROOTS) && inMedia("sd:\\a\\b.wav", ROOTS) && inMedia("/media/sd/a.wav", ROOTS));
  assert.ok(!inMedia("sd:/", ROOTS) && !inMedia("/media/sd", ROOTS) && !inMedia("/media/sdx/a.wav", ROOTS)
    && !inMedia("sd:/../x", ROOTS) && !inMedia("a.wav", ROOTS) && !inMedia("sd:/a\0.wav", ROOTS) && !inMedia(5, ROOTS));
});
test("files: originals and temp files not served over HTTP, the rest passes", () => {
  const ask = (p) => {
    let status = 0, passed = false;
    const res = { status(s) { status = s; return this; }, end() {} };
    noOrig({ path: p }, res, () => (passed = true));
    return passed ? "next" : status;
  };
  assert.strictEqual(ask("/srv_data.json.orig"), 404);
  assert.strictEqual(ask("/server.js%2Eorig"), 404);
  assert.strictEqual(ask("/APP.JS.ORIG/"), 404);
  assert.strictEqual(ask("/srv_data.json.dlzmod-new"), 404);
  assert.strictEqual(ask("/%E0%A4%A"), 400);
  assert.strictEqual(ask("/index.html"), "next");
  assert.strictEqual(ask("/presets/eq/original.json"), "next");
});
test("isLocal: loopback in all its forms, nothing else", () => {
  assert.ok(isLocal("127.0.0.1") && isLocal("::1") && isLocal("::ffff:127.0.0.1") && isLocal("127.0.1.1"));
  assert.ok(!isLocal("192.168.1.20") && !isLocal("::ffff:192.168.1.20") && !isLocal("fe80::1") && !isLocal("")
    && !isLocal(undefined) && !isLocal("10.127.0.1") && !isLocal("::10"));
});
