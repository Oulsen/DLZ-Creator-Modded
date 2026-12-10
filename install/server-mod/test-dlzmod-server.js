// Tests for the server mod (the parts parts.txt lists): node install/server-mod/test-dlzmod-server.js
// Loads its parts as one script in a vm context, the way they run once appended to server.js.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { modText } = require(path.join(__dirname, "..", "..", "tests", "mod-parts.js"));

// URL is a global of the hub's node as of every script it runs (DLZMOD_relGet needs it)
const ctx = vm.createContext({ require, process, Buffer, URL, setTimeout, clearTimeout, setImmediate, setInterval,
  clearInterval, console: { log() {}, error() {} } });
// the parts joined, as patch.py appends them; the first part's name lets tests/coverage.js tell the
// mods apart
const MOD_FILE = path.join(__dirname, "dlzmod-server.js");
vm.runInContext(modText(__dirname), ctx, { filename: MOD_FILE });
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
const { DLZMOD_pickRecName: pick, DLZMOD_recAnimal: animal, DLZMOD_animals: animals,
  DLZMOD_recName: recName, DLZMOD_updateNoteFrom: noteFrom, DLZMOD_updateStatusFrom: statusFrom,
  DLZMOD_updateNoteSend: noteSend, DLZMOD_updateNoteSeen: noteSeen } = ctx;
const NAME = (n) => new RegExp("^REC_" + n + "_[a-z]{2,10}$");
const files = (o) => (name) => o[name] || "";
const plain = (o) => o && JSON.parse(JSON.stringify(o));   // objects from the vm context
// what faderlink was sent, without #331's button level (sent at every connect too)
const noButton = (sent) => sent.filter((m) => !("settings.brightness.button" in m));

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("empty folder starts at REC_0001", () => {
  assert.strictEqual(pick([], ""), "REC_0001");
});
test("next after the highest number", () => {
  assert.strictEqual(pick(["REC_0001.wav", "REC_0003.wav", "notes.txt"], ""), "REC_0004");
});
test("a name sorting after REC_ does not lower the number (stock picks REC_0003 here)", () => {
  const e = ["REC_0001.wav", "REC_0002.wav", "REC_0003.wav", "REC_0004.wav", "REC_0005.wav", "old_REC_0002.wav"];
  assert.strictEqual(pick(e, ""), "REC_0006");
});
test("lower-case names count (FAT is case-insensitive)", () => {
  assert.strictEqual(pick(["REC_0001.wav", "rec_0004.WAV"], ""), "REC_0005");
});
test("multitrack folders count", () => {
  assert.strictEqual(pick(["REC_0007"], ""), "REC_0008");
});
test("dated names (earlier builds) count", () => {
  assert.strictEqual(pick(["REC_0042_2026-10-09_1432.wav"], ""), "REC_0043");
});
test("after REC_9999 comes REC_10000 (stock throws)", () => {
  assert.strictEqual(pick(["REC_9999.wav"], ""), "REC_10000");
  assert.strictEqual(pick(["REC_10000.wav"], ""), "REC_10001");
});
test("suffix is appended after the number", () => {
  assert.strictEqual(pick(["REC_0041.wav"], "2026-10-09_1432"), "REC_0042_2026-10-09_1432");
  assert.strictEqual(pick(["REC_0041.wav"], "otter"), "REC_0042_otter");
});
test("tagged and animal names count (older cards have random tags)", () => {
  assert.strictEqual(pick(["REC_0003_k7q2.wav"], ""), "REC_0004");
  assert.strictEqual(pick(["REC_0007_otter.wav"], ""), "REC_0008");
});
test("numbers on the other media count", () => {
  assert.strictEqual(pick(["REC_0002_owl.wav"], "yak", ["REC_0009_lynx.wav", "REC_0010_emu"]), "REC_0011_yak");
  assert.strictEqual(pick([], "yak", ["rec_0001_yak.WAV"]), "REC_0002_yak");
  assert.strictEqual(pick(["REC_0004.wav"], "yak", []), "REC_0005_yak");
});
test("animals: lower case a-z, at most 10 letters, no duplicates, 128-160 of them", () => {
  const a = animals();
  assert.ok(a.length >= 128 && a.length <= 160, a.length + " animals");
  assert.strictEqual(new Set(a).size, a.length, "duplicates");
  for (const x of a) assert.match(x, /^[a-z]{2,10}$/);
});
test("animal: no repeat until the whole list is used, then a new round", () => {
  ctx.DLZMOD_recAnimalQueue = null;
  const n = animals().length;
  const round = new Set();
  for (let i = 0; i < n; i++) round.add(animal());
  assert.strictEqual(round.size, n);
  assert.ok(animals().includes(animal()));
  ctx.DLZMOD_recAnimalQueue = null;
});
test("animal: shuffled with the given random source", () => {
  ctx.DLZMOD_recAnimalQueue = null;
  const a = animals();
  // r() = 0 always swaps with the first element: a fixed, checkable order
  const first = animal(() => 0);
  assert.strictEqual(first, a[0]);
  ctx.DLZMOD_recAnimalQueue = null;
});
test("recName creates a missing folder and skips taken names", async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dlzrec-")), "DLZ_Creator_XS_Recordings");
  const first = await recName(dir);
  assert.match(first, NAME("0001"));
  assert.ok(fs.statSync(dir).isDirectory());
  fs.writeFileSync(path.join(dir, first + ".wav"), "");
  assert.match(await recName(dir), NAME("0002"));
});
test("recName counts the other media's folder, skips missing ones and '-'", async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "dlzrec-"));
  const sd = path.join(base, "sd", "DLZ_Creator_XS_Recordings");
  const usb = path.join(base, "usb", "DLZ_Creator_XS_Recordings");
  fs.mkdirSync(usb, { recursive: true });
  fs.writeFileSync(path.join(usb, "REC_0041_owl.wav"), "");
  const others = [sd, usb, path.join(base, "none", "DLZ_Creator_XS_Recordings"), "-/DLZ_Creator_XS_Recordings"];
  const cwd = process.cwd();
  process.chdir(base);
  try {
    assert.match(await recName(sd, others), NAME("0042"));
    assert.ok(!fs.existsSync(path.join(base, "-")), "made a folder for an empty slot");
  } finally {
    process.chdir(cwd);
  }
});
test("recName: a hung other medium delays the start by at most 2 s", async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "dlzrec-"));
  const sd = path.join(base, "sd");
  const hung = path.join(base, "hung");
  const readdir = fs.promises.readdir;
  fs.promises.readdir = (p, ...a) => (p === hung ? new Promise(() => {}) : readdir(p, ...a));
  try {
    const t0 = Date.now();
    assert.match(await recName(sd, [hung]), NAME("0001"));
    const dt = Date.now() - t0;
    assert.ok(dt >= 1900 && dt < 3000, dt + " ms");
  } finally {
    fs.promises.readdir = readdir;
  }
});
test("recName refuses when the folder cannot be read", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dlzrec-")), "not-a-folder");
  fs.writeFileSync(file, "");
  assert.strictEqual(await recName(file), null);
});

// #104: samples the sample recorder keeps
test("sample names: above every RS_ in any case, stock's weak spots", () => {
  const p = (e) => ctx.DLZMOD_pickNumbered("RS", e, "");
  assert.strictEqual(p([]), "RS_0001");
  assert.strictEqual(p(["bank_recorder.wav", "REC_0009_owl.wav"]), "RS_0001", "only RS_ counts");
  // stock: ls -r lists zzz_RS_0001 first, so it took 0001 + 1 and replaced RS_0002
  assert.strictEqual(p(["RS_0001.wav", "RS_0002.wav", "zzz_RS_0001.wav"]), "RS_0003");
  assert.strictEqual(p(["RS_0001.wav", "rs_0005.wav"]), "RS_0006", "lower case counts");
  assert.strictEqual(p(["RS_9999.wav"]), "RS_10000");
});
test("sampleName: the next free name, null when the folder cannot be read", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzrs-")) + "/";
  fs.writeFileSync(path.join(dir, "bank_recorder.wav"), "");
  assert.strictEqual(await ctx.DLZMOD_sampleName(dir), "RS_0001");
  fs.writeFileSync(path.join(dir, "RS_0004.wav"), "");
  assert.strictEqual(await ctx.DLZMOD_sampleName(dir), "RS_0005");
  assert.strictEqual(await ctx.DLZMOD_sampleName(path.join(dir, "missing") + "/"), null);
  assert.strictEqual(await ctx.DLZMOD_sampleName("sd:/Recorded_Samples/"), null, "no medium: server.js leaves sd: in the path");
});

test("update note: nothing installed, or all shown: none", () => {
  assert.strictEqual(noteFrom(files({})), null);
  assert.strictEqual(noteFrom(files({ installed: "v0.1.0 (dev-a)", shown: "v0.1.0 (dev-a)" })), null);
});
test("update note: a new build is announced; a card from before the popup (no shown) too", () => {
  assert.deepStrictEqual(plain(noteFrom(files({ installed: "v0.1.0 (dev-b)", shown: "v0.1.0 (dev-a)" }))),
    { ok: true, version: "v0.1.0 (dev-b)" });
  assert.deepStrictEqual(plain(noteFrom(files({ installed: "v0.1.0 (dev-b)" }))), { ok: true, version: "v0.1.0 (dev-b)" });
});
test("update note: a failure comes first, once per failed file", () => {
  const f = { installed: "v0.1.0 (dev-b)", shown: "v0.1.0 (dev-a)", failed: "abc", "last-report": "update-3.txt" };
  assert.deepStrictEqual(plain(noteFrom(files(f))), { ok: false, report: "update-3.txt" });
  assert.deepStrictEqual(plain(noteFrom(files({ ...f, "shown-failed": "abc" }))), { ok: true, version: "v0.1.0 (dev-b)" });
  assert.strictEqual(noteFrom(files({ ...f, shown: "v0.1.0 (dev-b)", "shown-failed": "abc" })), null);
});
test("update status: the installed build, and the last refusal next to it", () => {
  assert.deepStrictEqual(plain(statusFrom(files({}))), { installed: "", failed: "", pending: null, revert: null, local: false });
  assert.deepStrictEqual(plain(statusFrom(files({ installed: "v0.1.0 (dev-b)" }))), { installed: "v0.1.0 (dev-b)", failed: "", pending: null, revert: null, local: false });
  assert.deepStrictEqual(plain(statusFrom(files({ installed: "v0.1.0", failed: "x", "last-report": "update-2-unknown-version.txt" }))),
    { installed: "v0.1.0", failed: "Last update not installed: see dlzmod-logs/update-2-unknown-version.txt on the card", pending: null, revert: null, local: false });
  assert.deepStrictEqual(plain(statusFrom(files({ installed: "v0.1.0", failed: "x" }))),
    { installed: "v0.1.0", failed: "Last update not installed: see dlzmod-logs on the card", pending: null, revert: null, local: false });
});
test("update note round trip: sent at every screen load until OK, then not again", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzupd-"));
  fs.writeFileSync(path.join(dir, "installed"), "v0.1.0 (dev-b)\n");
  const sent = [];
  noteSend((m) => sent.push(plain(m)), dir);
  assert.deepStrictEqual(sent.map((m) => m.cmd), ["DLZMOD_UPDATE_STATUS", "DLZMOD_UPDATE_NOTE"]);
  assert.ok(sent.every((m) => m.id === 0));
  assert.deepStrictEqual(sent[1].data, { ok: true, version: "v0.1.0 (dev-b)" });
  sent.length = 0;
  noteSend((m) => sent.push(plain(m)), dir);   // switched off before the OK: again
  assert.strictEqual(sent.length, 2);
  noteSeen(dir);
  assert.strictEqual(fs.readFileSync(path.join(dir, "shown"), "utf8"), "v0.1.0 (dev-b)\n");
  assert.ok(!fs.existsSync(path.join(dir, "shown.dlzmod-new")));
  sent.length = 0;
  noteSend((m) => sent.push(plain(m)), dir);
  assert.deepStrictEqual(sent.map((m) => m.cmd), ["DLZMOD_UPDATE_STATUS"]);
});
test("update note: a failure's OK marks it, the next failure shows again", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzupd-"));
  fs.writeFileSync(path.join(dir, "installed"), "v0.1.0 (dev-a)\n");
  fs.writeFileSync(path.join(dir, "shown"), "v0.1.0 (dev-a)\n");
  fs.writeFileSync(path.join(dir, "failed"), "sum1\n");
  fs.writeFileSync(path.join(dir, "last-report"), "update-2.txt\n");
  const notes = () => {
    const sent = [];
    noteSend((m) => sent.push(plain(m)), dir);
    return sent.filter((m) => m.cmd === "DLZMOD_UPDATE_NOTE").map((m) => m.data);
  };
  assert.deepStrictEqual(notes(), [{ ok: false, report: "update-2.txt" }]);
  noteSeen(dir);
  assert.deepStrictEqual(notes(), []);
  fs.writeFileSync(path.join(dir, "failed"), "sum2\n");
  assert.strictEqual(notes().length, 1);
});
test("update note: an OK with nothing new to mark writes nothing (any client can send a burst)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzupd-"));
  fs.writeFileSync(path.join(dir, "installed"), "v0.1.0 (dev-a)\n");
  fs.writeFileSync(path.join(dir, "failed"), "sum1\n");
  noteSeen(dir);
  const old = new Date(2000, 0, 1);
  for (const n of ["shown", "shown-failed"]) fs.utimesSync(path.join(dir, n), old, old);
  for (let i = 0; i < 100; i++) noteSeen(dir);
  for (const n of ["shown", "shown-failed"]) {
    assert.strictEqual(fs.statSync(path.join(dir, n)).mtimeMs, old.getTime(), n + " rewritten");
  }
  fs.writeFileSync(path.join(dir, "installed"), "v0.1.1 (dev-b)\n");
  noteSeen(dir);
  assert.strictEqual(fs.readFileSync(path.join(dir, "shown"), "utf8"), "v0.1.1 (dev-b)\n");
  assert.strictEqual(fs.statSync(path.join(dir, "shown-failed")).mtimeMs, old.getTime());
});
test("card note: the card check's text first, at every screen load, nothing without the file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzupd-"));
  const card = path.join(dir, "dlzmod-cardcheck");
  const cmds = () => {
    const sent = [];
    noteSend((m) => sent.push(plain(m)), dir, card);
    return sent;
  };
  assert.deepStrictEqual(cmds().map((m) => m.cmd), ["DLZMOD_UPDATE_STATUS"]);
  fs.writeFileSync(card, "This card was made for another mixer. Install again with the installer on this mixer.\n");
  for (let i = 0; i < 2; i++) {
    const sent = cmds();
    assert.deepStrictEqual(sent.map((m) => m.cmd), ["DLZMOD_CARD_NOTE", "DLZMOD_UPDATE_STATUS"]);
    assert.strictEqual(sent[0].data, "This card was made for another mixer. Install again with the installer on this mixer.");
    assert.strictEqual(sent[0].id, 0);
  }
});
test("update note: a missing folder sends only an empty status, OK does not throw", () => {
  const dir = path.join(os.tmpdir(), "dlzupd-missing-" + process.pid);
  const sent = [];
  noteSend((m) => sent.push(plain(m)), dir);
  assert.deepStrictEqual(sent.map((m) => [m.cmd, m.data]), [["DLZMOD_UPDATE_STATUS", { installed: "", failed: "", pending: null, revert: null, local: false }]]);
  noteSeen(dir);
  assert.ok(!fs.existsSync(dir));
});
test("update note: a send that throws is caught", () => {
  noteSend(() => {
    throw new Error("socket closed");
  }, os.tmpdir());
});

// #65: an update waits for Install on the mixer's own screen. The updater writes "pending"; Install
// writes "approved" (DLZMOD_updateApprove)
const { DLZMOD_updatePendingFrom: pendingFrom, DLZMOD_updateApprove: approve } = ctx;
const SUM_A = "a".repeat(64), SUM_B = "b".repeat(64);
const onScreen = (sent) => Object.assign((m) => sent.push(plain(m)), { dlzmodLocal: true });
const pendingDir = (sum = SUM_A, version = "v0.2.0 (dev-c0e3084)") => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzupd-"));
  fs.writeFileSync(path.join(dir, "installed"), "v0.1.0\n");
  fs.writeFileSync(path.join(dir, "shown"), "v0.1.0\n");
  fs.writeFileSync(path.join(dir, "pending"), sum + " " + version + "\n");
  return dir;
};
test("update pending: the record and the checked version; anything else is no update", () => {
  assert.deepStrictEqual(plain(pendingFrom(files({ pending: SUM_A + " v0.2.0 (dev-c0e3084)" }))),
    { sum: SUM_A, version: "v0.2.0 (dev-c0e3084)", approved: false });
  assert.deepStrictEqual(plain(pendingFrom(files({ pending: SUM_A + " v0.2.0", approved: SUM_A }))),
    { sum: SUM_A, version: "v0.2.0", approved: true });
  assert.strictEqual(pendingFrom(files({ pending: SUM_A + " v0.2.0", approved: SUM_B })).approved, false);
  for (const bad of ["", SUM_A, SUM_A + " ", "xyz v0.2.0", SUM_A.slice(1) + " v0.2.0", SUM_A.toUpperCase() + " v0.2.0"]) {
    assert.strictEqual(pendingFrom(files({ pending: bad })), null, JSON.stringify(bad));
  }
  assert.strictEqual(plain(statusFrom(files({ pending: SUM_A + " v0.2.0" }), true)).pending.version, "v0.2.0");
});
test("update ask: on the mixer's own screen at every load until Install; other devices only see the status", () => {
  const dir = pendingDir();
  for (let i = 0; i < 2; i++) {   // Later: asked again
    const sent = [];
    noteSend(onScreen(sent), dir);
    assert.deepStrictEqual(sent.map((m) => m.cmd), ["DLZMOD_UPDATE_STATUS", "DLZMOD_UPDATE_ASK", "DLZMOD_RELEASE_STATE"]);
    assert.deepStrictEqual(sent[1].data, { sum: SUM_A, version: "v0.2.0 (dev-c0e3084)", approved: false });
    assert.strictEqual(sent[0].data.local, true);
  }
  const phone = [];
  noteSend((m) => phone.push(plain(m)), dir);
  assert.deepStrictEqual(phone.map((m) => m.cmd), ["DLZMOD_UPDATE_STATUS"]);
  assert.strictEqual(phone[0].data.local, false);
  assert.strictEqual(phone[0].data.pending.version, "v0.2.0 (dev-c0e3084)");
});
test("update approve: from the screen writes this record, flushed; then no more question", () => {
  const dir = pendingDir();
  const sent = [];
  approve({ sum: SUM_A }, onScreen(sent), dir);
  assert.strictEqual(fs.readFileSync(path.join(dir, "approved"), "utf8"), SUM_A + "\n");
  assert.ok(!fs.existsSync(path.join(dir, "approved.dlzmod-new")));
  assert.deepStrictEqual(sent.map((m) => m.cmd), ["DLZMOD_UPDATE_APPROVED", "DLZMOD_UPDATE_STATUS"]);
  assert.strictEqual(sent[0].data.ok, true);
  assert.strictEqual(sent[0].data.text, "Ready to install v0.2.0 (dev-c0e3084).\nSwitch the mixer off and on.");
  assert.strictEqual(sent[1].data.pending.approved, true);
  const again = [];
  noteSend(onScreen(again), dir);
  assert.deepStrictEqual(again.map((m) => m.cmd), ["DLZMOD_UPDATE_STATUS", "DLZMOD_RELEASE_STATE"]);
  // a second Install (the Mod page, a double tap) answers the same and does not write again
  const old = new Date(2000, 0, 1);
  fs.utimesSync(path.join(dir, "approved"), old, old);
  const twice = [];
  approve({ sum: SUM_A }, onScreen(twice), dir);
  assert.strictEqual(twice[0].data.ok, true);
  assert.strictEqual(fs.statSync(path.join(dir, "approved")).mtimeMs, old.getTime());
});
test("update approve: never from another device, nor for a record that is not the waiting one", () => {
  const dir = pendingDir();
  const phone = [];
  approve({ sum: SUM_A }, (m) => phone.push(plain(m)), dir);
  approve({ sum: SUM_A }, Object.assign((m) => phone.push(plain(m)), { dlzmodLocal: "yes" }), dir);
  assert.deepStrictEqual(phone.map((m) => [m.cmd, m.data.ok]), [["DLZMOD_UPDATE_APPROVED", false], ["DLZMOD_UPDATE_APPROVED", false]]);
  assert.match(phone[0].data.text, /mixer's own screen/);
  const sent = [];
  for (const args of [{ sum: SUM_B }, {}, null, { sum: [SUM_A] }, "x"]) approve(args, onScreen(sent), dir);
  assert.ok(sent.every((m) => m.cmd === "DLZMOD_UPDATE_APPROVED" && m.data.ok === false));
  assert.ok(!fs.existsSync(path.join(dir, "approved")));
  // no update waiting (installed since, or the file removed): nothing written
  const none = fs.mkdtempSync(path.join(os.tmpdir(), "dlzupd-"));
  const s2 = [];
  approve({ sum: SUM_A }, onScreen(s2), none);
  assert.strictEqual(s2[0].data.ok, false);
  assert.deepStrictEqual(fs.readdirSync(none), []);
});
test("update approve: a write that fails says so, and a send that throws is caught", () => {
  const dir = pendingDir();
  fs.mkdirSync(path.join(dir, "approved"));   // where the file should go: the rename fails
  const sent = [];
  approve({ sum: SUM_A }, onScreen(sent), dir);
  assert.deepStrictEqual(sent.map((m) => [m.cmd, m.data.ok]), [["DLZMOD_UPDATE_APPROVED", false]]);
  approve({ sum: SUM_A }, Object.assign(() => {
    throw new Error("socket closed");
  }, { dlzmodLocal: true }), pendingDir());
});

// #56: Go Back to the version before the last update. The updater writes "revertable"; Go Back writes
// its sum to "revert" (DLZMOD_updateRevert); the mixer's own screen loading removes "confirm"
const { DLZMOD_updateRevertFrom: revertFrom, DLZMOD_updateRevert: revert, DLZMOD_startReached: reached } = ctx;
const revertDir = (line = SUM_B + " v0.5.0 (dev-1234567)") => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzupd-"));
  fs.writeFileSync(path.join(dir, "installed"), "v0.6.0\n");
  fs.writeFileSync(path.join(dir, "shown"), "v0.6.0\n");
  fs.writeFileSync(path.join(dir, "revertable"), line + "\n");
  return dir;
};
test("update revert: the earlier version and whether Go Back was chosen; '-' or anything else is none", () => {
  assert.deepStrictEqual(plain(revertFrom(files({ revertable: SUM_B + " v0.5.0 (dev-1234567)" }))),
    { sum: SUM_B, version: "v0.5.0 (dev-1234567)", asked: false });
  assert.strictEqual(revertFrom(files({ revertable: SUM_B + " v0.5.0", revert: SUM_B })).asked, true);
  assert.strictEqual(revertFrom(files({ revertable: SUM_B + " v0.5.0", revert: SUM_A })).asked, false);
  for (const bad of ["", SUM_B + " -", SUM_B, "xyz v0.5.0", SUM_B.toUpperCase() + " v0.5.0"]) {
    assert.strictEqual(revertFrom(files({ revertable: bad })), null, JSON.stringify(bad));
  }
  assert.strictEqual(plain(statusFrom(files({ revertable: SUM_B + " v0.5.0" }), true)).revert.version, "v0.5.0");
});
test("update revert: Go Back from the screen writes the sum, flushed; Don't Go Back removes it", () => {
  const dir = revertDir();
  const sent = [];
  revert({ sum: SUM_B }, onScreen(sent), dir);
  assert.strictEqual(fs.readFileSync(path.join(dir, "revert"), "utf8"), SUM_B + "\n");
  assert.ok(!fs.existsSync(path.join(dir, "revert.dlzmod-new")));
  assert.deepStrictEqual(sent.map((m) => m.cmd), ["DLZMOD_UPDATE_REVERTED", "DLZMOD_UPDATE_STATUS"]);
  assert.deepStrictEqual(sent[0].data, { ok: true, text: "Goes back to v0.5.0 (dev-1234567) at the next start.\nSwitch the mixer off and on." });
  assert.strictEqual(sent[1].data.revert.asked, true);
  const back = [];
  revert({ sum: SUM_B, cancel: true }, onScreen(back), dir);
  assert.ok(!fs.existsSync(path.join(dir, "revert")));
  assert.deepStrictEqual(back[0].data, { ok: true, text: "Staying on v0.6.0." });
  assert.strictEqual(back[1].data.revert.asked, false);
});
test("update revert: never from another device, for another sum, without an earlier version, or with an Install waiting", () => {
  const dir = revertDir();
  const phone = [];
  revert({ sum: SUM_B }, (m) => phone.push(plain(m)), dir);
  assert.deepStrictEqual(phone.map((m) => [m.cmd, m.data.ok]), [["DLZMOD_UPDATE_REVERTED", false]]);
  const sent = [];
  for (const args of [{ sum: SUM_A }, {}, null, { sum: [SUM_B] }, "x"]) revert(args, onScreen(sent), dir);
  assert.ok(sent.every((m) => m.cmd === "DLZMOD_UPDATE_REVERTED" && m.data.ok === false));
  assert.ok(!fs.existsSync(path.join(dir, "revert")));
  const same = revertDir(SUM_B + " -");
  const s2 = [];
  revert({ sum: SUM_B }, onScreen(s2), same);
  assert.strictEqual(s2[0].data.ok, false);
  assert.ok(!fs.existsSync(path.join(same, "revert")));
  const waits = revertDir();
  fs.writeFileSync(path.join(waits, "pending"), SUM_A + " v0.6.1\n");
  fs.writeFileSync(path.join(waits, "approved"), SUM_A + "\n");
  const s3 = [];
  revert({ sum: SUM_B }, onScreen(s3), waits);
  assert.deepStrictEqual(s3[0].data, { ok: false, text: "Update v0.6.1 installs at the next start.\nGo back after it, if needed." });
  assert.ok(!fs.existsSync(path.join(waits, "revert")));
});
test("update revert: Install is refused while Go Back is chosen (Go Back would drop it); no installed label", () => {
  const dir = revertDir();
  fs.writeFileSync(path.join(dir, "pending"), SUM_A + " v0.6.1\n");
  fs.writeFileSync(path.join(dir, "revert"), SUM_B + "\n");
  const sent = [];
  approve({ sum: SUM_A }, onScreen(sent), dir);
  assert.deepStrictEqual(sent[0].data,
    { ok: false, text: "Going back to v0.5.0 (dev-1234567) is chosen for the next start.\nChoose Don't Go Back first." });
  assert.ok(!fs.existsSync(path.join(dir, "approved")));
  fs.unlinkSync(path.join(dir, "installed"));
  const back = [];
  revert({ sum: SUM_B, cancel: true }, onScreen(back), dir);
  assert.deepStrictEqual(back[0].data, { ok: true, text: "Staying on this version." });
  const ok = [];
  approve({ sum: SUM_A }, onScreen(ok), dir);
  assert.strictEqual(ok[0].data.ok, true);
});
test("update revert: the mixer's own screen loading ends the count of starts after an update, other devices do not", () => {
  const dir = revertDir();
  fs.writeFileSync(path.join(dir, "confirm"), SUM_A + " 1\n");
  noteSend((m) => {}, dir);
  assert.ok(fs.existsSync(path.join(dir, "confirm")));
  noteSend(onScreen([]), dir);
  assert.ok(!fs.existsSync(path.join(dir, "confirm")));
  reached(dir);   // none there: nothing to do
});

// Network panel. fakeNet: a pretend nmcli/systemctl that records every call (program, args, stdin)
const { DLZMOD_nmSplit: nmSplit, DLZMOD_wifiSecurity: wifiSec, DLZMOD_wifiParseList: parseList,
  DLZMOD_wifiPskOk: pskOk, DLZMOD_sshPasswordOk: sshPwOk, DLZMOD_wifiKeyfile: keyfile,
  DLZMOD_wifiFile: wifiFile, DLZMOD_wifiSaved: wifiSaved, DLZMOD_net: net, DLZMOD_netState: netState,
  DLZMOD_isLocal: isLocal } = ctx;
const SCAN = " :Studio 5G:82:WPA2\n :Studio 5G:61:WPA2\n*:Home\\:Net:74:WPA2 WPA3\n :Cafe:51:\n" +
  " ::30:WPA2\n :Office:40:WPA2 802.1X\n :New:35:WPA3\n";
function fakeNet(o = {}) {
  const calls = [];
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
  return { run, calls, diagFile: o.diagFile || path.join(tmpDir("diag"), "lib", "diag-on"),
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
const noSecret = (calls, secret) => {
  for (const c of calls) assert.ok(!c.args.some((x) => x.includes(secret)), "secret in the arguments of " + c.file);
};

test("nmcli -t fields: escaped colons and backslashes", () => {
  assert.deepStrictEqual([...nmSplit("*:Home\\:Net:74:WPA2")], ["*", "Home:Net", "74", "WPA2"]);
  assert.deepStrictEqual([...nmSplit(" :a\\\\b:1:")], [" ", "a\\b", "1", ""]);
});
test("wifi security from nmcli's column", () => {
  assert.deepStrictEqual(["", "--", "WPA2", "WPA1 WPA2", "WPA2 WPA3", "WPA3", "WEP", "WPA2 802.1X"].map(wifiSec),
    ["open", "open", "wpa-psk", "wpa-psk", "wpa-psk", "sae", "unsupported", "unsupported"]);
});
test("wifi list: one entry per name, connected first, then by signal, hidden left out", () => {
  const l = plain(parseList(SCAN, ["Cafe"]));
  assert.deepStrictEqual(l.map((n) => n.ssid), ["Home:Net", "Studio 5G", "Cafe", "Office", "New"]);
  assert.strictEqual(l[0].active, true);
  assert.strictEqual(l[1].signal, 82);
  assert.strictEqual(l[2].known, true);
  assert.strictEqual(l[2].security, "open");
});
test("wifi list: a name with a line break cannot add rows or fake the connected one", () => {
  // what nmcli -t prints for an access point named "x\n*:Fake:99:WPA2\n" (its ":" escaped), a name
  // with a tab, and the unescaped form for good measure
  const evil = " :x\n*\\:Fake\\:99\\:WPA2\n:74:WPA2\n :Tab\tName:50:WPA2\n *:Fake2:99:WPA2:74:WPA2\n";
  const l = plain(parseList(evil + " :Real:60:WPA2\n"));
  assert.deepStrictEqual(l.map((n) => n.ssid), ["Real"]);
  assert.ok(!l.some((n) => n.active));
});
test("password checks", () => {
  assert.ok(pskOk("12345678") && pskOk("x".repeat(63)) && pskOk("a".repeat(64)) && pskOk(" sp ace \\ \"#;"));
  assert.ok(!pskOk("1234567") && !pskOk("x".repeat(64)) && !pskOk("line\nbreak!") && !pskOk("café-café") && !pskOk(undefined));
  assert.ok(sshPwOk("abcdefgh") && sshPwOk("x".repeat(64)) && !sshPwOk("short") && !sshPwOk("x".repeat(65)) && !sshPwOk("a\nbcdefgh"));
});
test("keyfile: name as bytes, password escaped, open networks without a security part", () => {
  const k = keyfile("Café 5G", "wpa-psk", " a\\b c ", "0123abcd-0000-4000-8000-000000000000");
  assert.ok(k.includes("\nssid=67;97;102;195;169;32;53;71;\n"));
  assert.ok(k.includes("\nkey-mgmt=wpa-psk\npsk=\\sa\\\\b\\sc\\s\n"));
  assert.ok(k.includes("\nuuid=0123abcd-0000-4000-8000-000000000000\n") && k.includes("\nautoconnect=true\n"));
  assert.ok(!keyfile("Cafe", "open", "", "0123abcd-x").includes("wifi-security"));
  assert.ok(!keyfile("Cafe", "open", "", "0123abcd-x").includes("psk"));
});
test("net status: stick, network, address, SSH", async () => {
  const sent = [];
  await net({ op: "status" }, sendTo(sent), fakeNet({ ssh: true }));
  const pair = sent[0].data.pair;
  delete sent[0].data.pair;
  assert.deepStrictEqual(sent, [{ cmd: "DLZMOD_NET_STATE", id: 0, data:
    { stick: true, wifi: "connected", ssid: "Home:Net", signal: 74, ip: "192.168.1.42", ssh: true, sshKeep: false,
      sshBusy: "", diag: false, name: "mackie-dlz-creator-xs", nameDefault: "mackie-dlz-creator-xs" } }]);
  assert.deepStrictEqual(Object.keys(pair).sort(), ["devices", "ips", "on", "own", "pin", "wait"], "the Remote Control panel's status");
  const s2 = plain(await netState(fakeNet({ nostick: true }).run));
  assert.strictEqual(s2.stick, false);
  assert.strictEqual(plain(await netState(fakeNet({ state: "connecting (getting IP configuration)" }).run)).wifi, "connecting");
});
test("net scan: list with saved networks marked; a failed scan says so", async () => {
  const dir = tmpDir("scan");
  fs.writeFileSync(wifiFile("Cafe", dir), "[connection]\nuuid=u-1\n");
  const sent = [];
  await net({ op: "scan" }, sendTo(sent), Object.assign(fakeNet(), { dir }));
  assert.strictEqual(sent[0].cmd, "DLZMOD_WIFI_LIST");
  assert.deepStrictEqual(sent[0].data.networks.filter((n) => n.known).map((n) => n.ssid), ["Cafe"]);
  const s2 = [];
  await net({ op: "scan" }, sendTo(s2), Object.assign(fakeNet({ scanFails: true }), { dir }));
  assert.deepStrictEqual(s2[0].data, { networks: [], error: "No Wi-Fi networks found" });
});
test("net connect: keyfile written root-only, loaded and brought up by uuid; password never in arguments", async () => {
  const dir = tmpDir("conn");
  const f = fakeNet();
  const sent = [];
  await net({ op: "connect", ssid: "Studio 5G", security: "wpa-psk", password: "s3cret pass" }, sendTo(sent), Object.assign(f, { dir }));
  assert.deepStrictEqual(result(sent), [{ ok: true, text: "Connected to Studio 5G" }]);
  const file = wifiFile("Studio 5G", dir);
  const k = fs.readFileSync(file, "utf8");
  assert.ok(k.includes("psk=s3cret\\spass\n"));
  if (process.platform !== "win32") assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
  const uuid = /^uuid=(.+)$/m.exec(k)[1];
  assert.deepStrictEqual(plain(wifiSaved(dir)), { "Studio 5G": uuid });
  assert.ok(f.calls.some((c) => c.args.join(" ") === "connection load " + file));
  assert.ok(f.calls.some((c) => c.args.join(" ") === "--wait 45 connection up uuid " + uuid));
  noSecret(f.calls, "s3cret");
  assert.ok(f.calls.every((c) => !c.input || !c.input.includes("s3cret")));
  assert.strictEqual(sent[sent.length - 1].cmd, "DLZMOD_NET_STATE");
  assert.deepStrictEqual(fs.readdirSync(dir).filter((n) => n.includes("dlzmod-new")), []);
});
test("net connect: a wrong password leaves nothing behind", async () => {
  const dir = tmpDir("wrong");
  const f = fakeNet({ wrong: true });
  const sent = [];
  await net({ op: "connect", ssid: "Home:Net", security: "wpa-psk", password: "wrongpass" }, sendTo(sent), Object.assign(f, { dir }));
  assert.deepStrictEqual(result(sent), [{ ok: false, text: "Could not connect to Home:Net.\nCheck the password." }]);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
  assert.ok(f.calls.some((c) => /^connection delete uuid /.test(c.args.join(" "))));
});
test("net connect: reconnecting replaces the saved network; open networks need no password", async () => {
  const dir = tmpDir("again");
  const opts = Object.assign(fakeNet(), { dir });
  await net({ op: "connect", ssid: "Cafe", security: "open" }, local(() => {}), opts);
  const first = wifiSaved(dir).Cafe;
  await net({ op: "connect", ssid: "Cafe", security: "open", password: "ignored" }, local(() => {}), opts);
  assert.ok(wifiSaved(dir).Cafe && wifiSaved(dir).Cafe !== first);
  assert.strictEqual(fs.readdirSync(dir).length, 1);
  assert.ok(!fs.readFileSync(wifiFile("Cafe", dir), "utf8").includes("ignored"));
});
test("net connect: bad input refused before anything is written or run", async () => {
  const dir = tmpDir("bad");
  for (const a of [{ ssid: "", security: "open" }, { ssid: "x".repeat(33), security: "open" },
    { ssid: "Office", security: "unsupported", password: "12345678" }, { ssid: "New", security: "sae", password: "short" },
    { ssid: "New", security: "wpa-psk\nkey-mgmt=none", password: "12345678" }]) {
    const f = fakeNet();
    const sent = [];
    await net(Object.assign({ op: "connect" }, a), sendTo(sent), Object.assign(f, { dir }));
    assert.strictEqual(result(sent)[0].ok, false, JSON.stringify(a));
    assert.ok(!f.calls.some((c) => c.args.includes("load") || c.args.includes("up")));
  }
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});
test("net connect: refused without a working stick, nothing written", async () => {
  for (const [o, text] of [[{ nostick: true }, "No working Wi-Fi stick in the USB port"],
    [{ state: "unavailable" }, "The Wi-Fi stick is not ready yet"]]) {
    const dir = tmpDir("nostick");
    const f = fakeNet(o);
    const sent = [];
    await net({ op: "connect", ssid: "Cafe", security: "open" }, sendTo(sent), Object.assign(f, { dir }));
    assert.deepStrictEqual(result(sent), [{ ok: false, text }]);
    assert.deepStrictEqual(fs.readdirSync(dir), []);
    assert.ok(!f.calls.some((c) => c.args.includes("load") || c.args.includes("up")));
  }
});
test("net forget: connection deleted and file removed", async () => {
  const dir = tmpDir("forget");
  const opts = Object.assign(fakeNet(), { dir });
  await net({ op: "connect", ssid: "Cafe", security: "open" }, local(() => {}), opts);
  const sent = [];
  await net({ op: "forget", ssid: "Cafe" }, sendTo(sent), opts);
  assert.deepStrictEqual(result(sent), [{ ok: true, text: "Forgot Cafe" }]);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});
// SSH markers in a temporary folder (on the mixer: /run and /var/lib/dlzmod-ssh)
const sshMarks = () => {
  const d = tmpDir("sshmark");
  return { sshOnFlag: d + "/run-ssh-on", sshKeepFile: d + "/lib/keep-on" };
};
test("net ssh on: password only on chpasswd's stdin, flushed, password login allowed, host keys, enable; off disables", async () => {
  const sshdDir = tmpDir("sshd");
  fs.writeFileSync(sshdDir + "/10-dlzmod.conf", "PasswordAuthentication no\n");
  fs.writeFileSync(sshdDir + "/50-other.conf", "x\n");
  const marks = sshMarks();
  const f = Object.assign(fakeNet(), { sshdDir }, marks);
  // the unit's condition needs the run marker when enable --now starts it
  let markedAtEnable = null;
  const run0 = f.run;
  f.run = async (file, args, input, timeout) => {
    if (args.join(" ") === "enable --now ssh") markedAtEnable = fs.existsSync(marks.sshOnFlag);
    return run0(file, args, input, timeout);
  };
  const sent = [];
  await net({ op: "ssh", on: true, password: "root pass 1" }, sendTo(sent), f);
  assert.strictEqual(markedAtEnable, true, "run marker written before enable --now");
  assert.deepStrictEqual(result(sent), [{ ok: true, text: "SSH is on: log in as root with the new password" }]);
  assert.deepStrictEqual(f.calls.filter((c) => !/nmcli|is-active/.test(c.file + c.args.join(" "))).map((c) => [c.file, c.args.join(" ")]),
    [["/usr/sbin/chpasswd", ""], ["/bin/sync", ""], ["/usr/bin/ssh-keygen", "-A"], ["/bin/systemctl", "enable --now ssh"], ["/bin/sync", ""]]);
  assert.strictEqual(f.calls.find((c) => c.file === "/usr/sbin/chpasswd").input, "root:root pass 1\n");
  assert.ok(f.calls.find((c) => c.file === "/usr/bin/ssh-keygen").timeout >= 150000, "ssh-keygen needs minutes on this CPU");
  assert.deepStrictEqual(fs.readdirSync(sshdDir), ["50-other.conf"]);
  assert.ok(fs.existsSync(marks.sshOnFlag), "the run marker lets ssh.service start this boot");
  noSecret(f.calls, "root pass");
  fs.mkdirSync(path.dirname(marks.sshKeepFile));
  fs.writeFileSync(marks.sshKeepFile, "");
  const f2 = Object.assign(fakeNet(), marks);
  const s2 = [];
  await net({ op: "ssh", on: false }, sendTo(s2), f2);
  assert.deepStrictEqual(result(s2), [{ ok: true, text: "SSH is off" }]);
  assert.ok(f2.calls.some((c) => c.args.join(" ") === "disable --now ssh"));
  assert.ok(!fs.existsSync(marks.sshOnFlag) && !fs.existsSync(marks.sshKeepFile), "off drops both markers");
});
test("net ssh off: markers dropped even when systemctl fails, so it stays off at the next start", async () => {
  const marks = sshMarks();
  fs.writeFileSync(marks.sshOnFlag, "");
  fs.mkdirSync(path.dirname(marks.sshKeepFile));
  fs.writeFileSync(marks.sshKeepFile, "");
  const sent = [];
  await net({ op: "ssh", on: false }, sendTo(sent), Object.assign(fakeNet({ fail: "systemctl" }), marks));
  assert.deepStrictEqual(result(sent), [{ ok: false, text: "Could not stop SSH" }]);
  assert.ok(!fs.existsSync(marks.sshOnFlag) && !fs.existsSync(marks.sshKeepFile));
});
test("net ssh on: a failed start takes the run marker back", async () => {
  const marks = sshMarks();
  const f = Object.assign(fakeNet(), marks);
  const run0 = f.run;
  f.run = async (file, args, input, timeout) => args.join(" ") === "enable --now ssh"
    ? { ok: false, out: "", err: "failed" } : run0(file, args, input, timeout);
  const sent = [];
  await net({ op: "ssh", on: true, password: "longenough" }, sendTo(sent), f);
  assert.deepStrictEqual(result(sent), [{ ok: false, text: "Could not start SSH" }]);
  assert.ok(!fs.existsSync(marks.sshOnFlag));
});
test("net ssh: a status while SSH is being set up or switched off says so, and not after it is done", async () => {
  for (const [a, step, busy] of [[{ op: "ssh", on: true, password: "longenough" }, "-A", "on"],
    [{ op: "ssh", on: false }, "disable --now ssh", "off"]]) {
    let release;
    const f = Object.assign(fakeNet(), sshMarks());
    const run0 = f.run;
    f.run = (file, args, input, timeout) => (args.join(" ") === step
      ? new Promise((r) => (release = () => r(run0(file, args, input, timeout)))) : run0(file, args, input, timeout));
    const s1 = [], s2 = [], s3 = [];
    const change = net(a, sendTo(s1), f);
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(release, "the change reached " + step);
    await net({ op: "status" }, sendTo(s2), f);
    assert.strictEqual(s2[0].data.sshBusy, busy, a.on ? "setting up" : "switching off");
    release();
    await change;
    const states = s1.filter((m) => m.cmd === "DLZMOD_NET_STATE");
    assert.strictEqual(states[states.length - 1].data.sshBusy, "", "the state after the change is not busy");
    await net({ op: "status" }, sendTo(s3), f);
    assert.strictEqual(s3[0].data.sshBusy, "");
  }
  const s4 = [];
  await net({ op: "ssh", on: true, password: "short" }, sendTo(s4), Object.assign(fakeNet(), sshMarks()));
  assert.strictEqual(s4.find((m) => m.cmd === "DLZMOD_NET_STATE").data.sshBusy, "", "a refused change leaves nothing busy");
});
test("net ssh keep off: also while SSH is not running (a marker left behind), and fine without one", async () => {
  const marks = sshMarks();
  fs.mkdirSync(path.dirname(marks.sshKeepFile));
  fs.writeFileSync(marks.sshKeepFile, "");
  const sent = [];
  await net({ op: "sshKeep", on: false }, sendTo(sent), Object.assign(fakeNet({ ssh: false }), marks));
  assert.deepStrictEqual(result(sent), [{ ok: true, text: "SSH turns off at the next start" }]);
  assert.ok(!fs.existsSync(marks.sshKeepFile));
  const s2 = [];
  const errors = [];
  const err0 = console.error;
  console.error = (...a) => errors.push(a.join(" "));
  try {
    await net({ op: "sshKeep", on: false }, sendTo(s2), Object.assign(fakeNet({ ssh: false }), sshMarks()));
  } finally {
    console.error = err0;
  }
  assert.strictEqual(result(s2)[0].ok, true);
  assert.deepStrictEqual(errors, [], "no folder flush without a marker");
});
test("net ssh keep on: only while SSH runs, a root-only file on the card, shown in the status; off removes it", async () => {
  const marks = sshMarks();
  const s1 = [];
  await net({ op: "sshKeep", on: true }, sendTo(s1), Object.assign(fakeNet({ ssh: false }), marks));
  assert.deepStrictEqual(result(s1), [{ ok: false, text: "Turn SSH on first" }]);
  assert.ok(!fs.existsSync(marks.sshKeepFile));
  const s2 = [];
  await net({ op: "sshKeep", on: true }, sendTo(s2), Object.assign(fakeNet({ ssh: true }), marks));
  assert.deepStrictEqual(result(s2), [{ ok: true, text: "SSH stays on after a restart" }]);
  assert.ok(fs.existsSync(marks.sshKeepFile));
  if (process.platform !== "win32") assert.strictEqual(fs.statSync(marks.sshKeepFile).mode & 0o777, 0o600);
  assert.strictEqual(s2.filter((m) => m.cmd === "DLZMOD_NET_STATE").pop().data.sshKeep, true);
  const s3 = [];
  await net({ op: "sshKeep", on: false }, sendTo(s3), Object.assign(fakeNet({ ssh: true }), marks));
  assert.deepStrictEqual(result(s3), [{ ok: true, text: "SSH turns off at the next start" }]);
  assert.ok(!fs.existsSync(marks.sshKeepFile));
});
test("net ssh on: short password refused, a failing step stops before SSH starts", async () => {
  const f = fakeNet();
  const sent = [];
  await net({ op: "ssh", on: true, password: "short" }, sendTo(sent), f);
  assert.strictEqual(result(sent)[0].ok, false);
  assert.ok(!f.calls.some((c) => /chpasswd|systemctl$/.test(c.file) && c.args[0] !== "is-active"));
  const f2 = fakeNet({ fail: "chpasswd" });
  const s2 = [];
  await net({ op: "ssh", on: true, password: "longenough" }, sendTo(s2), f2);
  assert.deepStrictEqual(result(s2), [{ ok: false, text: "Could not set the password" }]);
  assert.ok(!f2.calls.some((c) => c.args.join(" ") === "enable --now ssh"));
});
test("net: from another device on the network only the status, nothing changed or run", async () => {
  const dir = tmpDir("remote");
  for (const a of [{ op: "ssh", on: true, password: "takeover1" }, { op: "ssh", on: false }, { op: "sshKeep", on: true },
    { op: "connect", ssid: "Cafe", security: "open" }, { op: "forget", ssid: "Cafe" }, { op: "diag", on: true },
    { op: "diag", on: false }, { op: "hostname", name: "studio" }]) {
    const f = Object.assign(fakeNet(), { dir });
    const sent = [];
    await net(a, remoteTo(sent), f);
    assert.deepStrictEqual(result(sent).map((r) => ({ ok: r.ok, text: r.text })),
      [{ ok: false, text: "Network settings can only be changed\non the mixer's own screen." }], a.op);
    assert.strictEqual(result(sent)[0].title, a.op === "diag" ? "Diagnostic Logging" : a.op === "hostname" ? "Mixer Name" : undefined,
      a.op + ": its own title");
    assert.strictEqual(fs.readFileSync(f.hostsFile, "utf8"), HOSTS_XS, a.op + ": the hosts file stays");
    assert.deepStrictEqual(f.calls, [], a.op + ": something ran");
  }
  const f = fakeNet();
  const s1 = [];
  await net({ op: "scan" }, remoteTo(s1), f);
  assert.deepStrictEqual(s1[0].data, { networks: [], error: "Only on the mixer's own screen" });
  assert.deepStrictEqual(f.calls, []);
  const s2 = [];
  const f2 = fakeNet({ ssh: true });
  await net({ op: "status" }, remoteTo(s2), f2);
  assert.strictEqual(s2[0].cmd, "DLZMOD_NET_STATE");
  assert.deepStrictEqual(plain(s2[0].data), { stick: false, wifi: "", ssid: "", signal: 0, ip: "", ssh: false, sshKeep: false,
    unknown: true, remote: true }, "no network name, address or SSH state for another device");
  assert.deepStrictEqual(f2.calls, [], "status for another device: nothing ran");
  const s3 = [];
  await net({ op: "ssh", on: false }, Object.assign((m) => s3.push(plain(m)), { dlzmodLocal: "yes" }), fakeNet());
  assert.strictEqual(result(s3)[0].ok, false, "only a true stamp counts");
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});
// Mixer Name (#17)
const nameTest = async (typed, o = {}) => {
  const f = fakeNet(o);
  const sent = [];
  await net({ op: "hostname", name: typed }, sendTo(sent), f);
  return { f, sent, res: result(sent), hosts: fs.readFileSync(f.hostsFile, "utf8"),
    prog: f.calls.filter((c) => /hostnamectl|systemctl/.test(c.file) && c.args[0] !== "is-active").map((c) => c.file + " " + c.args.join(" ")) };
};
test("mixer name: what the owner types becomes a hostname label", () => {
  const c = ctx.DLZMOD_hostClean;
  assert.strictEqual(c("Studio A"), "studio-a");
  assert.strictEqual(c("  My_Mixer 2 "), "my-mixer-2");
  assert.strictEqual(c("Caf\u00e9 #1!"), "caf-1");
  assert.strictEqual(c("--a--b--"), "a-b");
  assert.strictEqual(c("x".repeat(80)).length, 63);
  assert.strictEqual(c("a".repeat(62) + "-b"), "a".repeat(62), "no hyphen left at the end after the cut");
  assert.strictEqual(c("!!! ???"), "");
  assert.strictEqual(c("a;rm -rf /"), "arm-rf");
  assert.strictEqual(c(undefined), "");
  for (const n of ["a", "studio-1", "x".repeat(63), "9"]) assert.ok(ctx.DLZMOD_hostValid(n), n);
  for (const n of ["", "-a", "a-", "a b", "A", "x".repeat(64), "a.b", "ä", undefined]) assert.ok(!ctx.DLZMOD_hostValid(n), String(n));
});
test("mixer name: /etc/hosts changes the name only, every other line byte for byte", () => {
  const w = ctx.DLZMOD_hostsRewrite;
  assert.strictEqual(w(HOSTS_XS, "mackie-dlz-creator-xs", "studio"),
    "127.0.0.1   localhost\n127.0.1.1   studio\n::1         localhost studio ip6-localhost ip6-loopback\nfe00::0     ip6-localnet\n");
  const odd = "# my notes mackie-dlz-creator-xs\r\n127.0.0.1\tlocalhost\r\n\r\n10.0.0.5 nas mackie-dlz-creator-xs-old\r\n";
  const r = w(odd, "mackie-dlz-creator-xs", "studio");
  assert.ok(r.startsWith(odd), "comments, CRLF, tabs and other names untouched");
  assert.ok(r.endsWith("127.0.1.1   studio\n"), "a missing 127.0.1.1 line is added");
  assert.strictEqual(w("127.0.0.1 localhost\n127.0.1.1 old-stale\n", "mackie-dlz-creator-xs", "studio"),
    "127.0.0.1 localhost\n127.0.1.1 old-stale studio\n", "a stale 127.0.1.1 line gets the name too");
  assert.strictEqual(w("127.0.0.1 localhost", "x", "studio"), "127.0.0.1 localhost\n127.0.1.1   studio\n", "no final newline");
  assert.strictEqual(w("", "x", "studio"), "127.0.1.1   studio\n");
  const done = HOSTS_XS.replace(/mackie-dlz-creator-xs/g, "studio");
  assert.strictEqual(w(done, "studio", "studio"), done, "already right: unchanged");
  assert.strictEqual(w("127.0.0.1 localhost\n  127.0.1.1 stale # added by me\n", "x", "studio"),
    "127.0.0.1 localhost\n  127.0.1.1 stale studio # added by me\n", "leading space and a comment: the name goes before the comment");
  assert.strictEqual(w("\t127.0.1.1\tmackie-dlz-creator-xs\t# me\r\n", "mackie-dlz-creator-xs", "studio"),
    "\t127.0.1.1\tstudio\t# me\r\n", "an indented line is still the 127.0.1.1 line, no second one");
});
test("mixer name: set from the screen: hosts file, hostnamectl, avahi, in that order", async () => {
  const r = await nameTest("Studio A");
  assert.deepStrictEqual(r.prog, ["/usr/bin/hostnamectl set-hostname studio-a", "/bin/systemctl try-restart avahi-daemon"]);
  assert.ok(r.hosts.includes("127.0.1.1   studio-a\n") && r.hosts.includes("127.0.0.1   localhost\n"));
  assert.strictEqual(r.res.length, 1);
  assert.strictEqual(r.res[0].ok, true);
  assert.ok(r.res[0].text.includes("studio-a.local"), "shows the cleaned name");
  assert.strictEqual(r.res[0].title, "Mixer Name");
  assert.strictEqual(r.sent.filter((m) => m.cmd === "DLZMOD_NET_STATE").length, 1, "the status follows");
  assert.deepStrictEqual(fs.readdirSync(path.dirname(r.f.hostsFile)).sort(), ["dlzlite", "hosts"], "no temp file left");
});
test("mixer name: empty goes back to the stock name of the model", async () => {
  const xs = await nameTest("   ", { host: "studio", hosts: HOSTS_XS.replace(/mackie-dlz-creator-xs/g, "studio") });
  assert.deepStrictEqual(xs.prog[0], "/usr/bin/hostnamectl set-hostname mackie-dlz-creator-xs");
  assert.ok(xs.res[0].text.startsWith("Back to the original name") && xs.res[0].ok);
  const full = await nameTest("", { xs: false, host: "studio" });
  assert.deepStrictEqual(full.prog[0], "/usr/bin/hostnamectl set-hostname mackie-dlz-creator");
  assert.strictEqual(ctx.DLZMOD_hostDefault({ lite: fakeNet({ xs: false }).liteFile }), "mackie-dlz-creator");
});
test("mixer name: unusable or odd input is refused before anything runs", async () => {
  for (const typed of ["!!!", "---", "???", "localhost", 42, null, { x: 1 }]) {
    const r = await nameTest(typed);
    assert.strictEqual(r.res[0].ok, false, JSON.stringify(typed));
    assert.deepStrictEqual(r.prog, [], JSON.stringify(typed));
    assert.strictEqual(r.hosts, HOSTS_XS, JSON.stringify(typed));
  }
  assert.strictEqual((await nameTest("localhost")).res[0].text, "That name cannot be used.");
  for (const typed of ["ip6-localhost", "IP6 Loopback", "ip6-localnet"]) {
    const r = await nameTest(typed);
    assert.strictEqual(r.res[0].text, "That name cannot be used.", typed);
    assert.strictEqual(r.prog.length, 0, typed);
    assert.strictEqual(r.hosts, HOSTS_XS, typed);
  }
  assert.ok(/Not a usable name/.test((await nameTest("!!!")).res[0].text));
});
test("mixer name: a shell-looking entry is only ever a plain label in the arguments", async () => {
  const r = await nameTest("a; reboot $(id) `x`");
  assert.deepStrictEqual(r.prog[0], "/usr/bin/hostnamectl set-hostname a-reboot-id-x");
  assert.ok(!/[;$`]/.test(r.hosts));
});
test("mixer name: the name it already has changes nothing", async () => {
  const r = await nameTest("Mackie-DLZ-Creator-XS");
  assert.deepStrictEqual(r.prog, []);
  assert.strictEqual(r.res[0].ok, true);
  assert.strictEqual(r.hosts, HOSTS_XS);
});
test("mixer name: a failing hostnamectl puts /etc/hosts back and says so", async () => {
  const r = await nameTest("studio", { fail: "hostnamectl" });
  assert.strictEqual(r.res[0].ok, false);
  assert.strictEqual(r.hosts, HOSTS_XS, "old file back");
  assert.deepStrictEqual(r.prog, ["/usr/bin/hostnamectl set-hostname studio"], "avahi not touched");
});
test("mixer name: hostnamectl failing after it set the name keeps the new /etc/hosts", async () => {
  let calls = 0;
  const r = await nameTest("studio", { fail: "hostnamectl", hostname: () => (calls++ === 0 ? "mackie-dlz-creator-xs" : "studio") });
  assert.strictEqual(r.res[0].ok, true);
  assert.ok(r.hosts.includes("127.0.1.1   studio\n"), "hosts follows the running name");
  assert.ok(/pair again/.test(r.res[0].text), "paired browsers are told");
});
test("mixer name: an avahi failure still counts, with a hint", async () => {
  const r = await nameTest("studio", { fail: "systemctl" });
  assert.strictEqual(r.res[0].ok, true);
  assert.ok(/after a restart/.test(r.res[0].text));
});
test("mixer name: no hosts file to write: nothing runs, refused", async () => {
  const f = fakeNet();
  f.hostsFile = path.join(tmpDir("nohosts"), "missing", "hosts");
  const sent = [];
  await net({ op: "hostname", name: "studio" }, sendTo(sent), f);
  assert.strictEqual(result(sent)[0].ok, false);
  assert.deepStrictEqual(f.calls.filter((c) => /hostnamectl/.test(c.file)), []);
});
// #47: stock's file commands, checked before they run
const { DLZMOD_cmdAllowed: cmdOk, DLZMOD_keyAllowed: keyOk, DLZMOD_inMedia: inMedia, DLZMOD_noOrig: noOrig } = ctx;
const HANDLERS = Object.fromEntries(["MEDIA_DELETE", "MEDIA_RENAME", "MEDIA_SWITCH_TRACK", "MEDIA_DIR", "PRESET_WRITE",
  "PRESET_READ", "PRESET_LIST", "PRESET_DELETE", "PRESET_RENAME", "SNAP_SAVE", "SNAP_LOAD", "SNAP_DELETE", "SNAP_RENAME",
  "SAMPLE_LOAD", "SAMPLE_PREVIEW_START", "FORMAT_USB", "REC_START", "DLZMOD_NET", "FACTORY_RESET", "RESET", "RESTART_GUI",
  "DLZMOD_UPDATE_APPROVE"].map((c) => [c, () => {}]));
const ROOTS = ["/media/sd", "-"];
const SCREEN = local(() => {}), PHONE = () => {};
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
    "not on the SD card or USB stick");
  assert.strictEqual(cmdOk(HANDLERS, "MEDIA_SWITCH_TRACK", { path: "usb:/a.wav" }, PHONE, ROOTS), "not on the SD card or USB stick",
    "no stick mounted");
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
  assert.ok(keyOk("i.1.name", "Mic 1/2", SCREEN), "the screen keeps stock's names");
  assert.ok(keyOk("i.1.name", "Vocals...", PHONE) && keyOk("i.1.name", "", PHONE) && keyOk("m.fader", 0.5, PHONE));
  assert.ok(keyOk("settings.rec.toUSB", 0, PHONE) && keyOk("filename", "x", PHONE), "only whole .file / recFile names");
});
test("files: a refused key is taken out of the message stock passes on to dspserver (patch.py's loop)", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "patch.py"), "utf8");
  const m = /"(?:DLZMOD_sleepKeys\(e,t\);)?(?:DLZMOD_ctlRemap\(e,t\);)?(for\(const\[a,i\]of Object\.entries\(e\)\)if\(null!=a&&\(DLZMOD_keyAllowed[^"]*)"/.exec(src);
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
test("net status: 'connected (externally)' counts as connected; a status while one runs is dropped", async () => {
  assert.strictEqual(plain(await netState(fakeNet({ state: "connected (externally)" }).run)).wifi, "connected");
  let release;
  const slow = fakeNet();
  const run = (file, args, input) => (args.join(" ").endsWith("device status")
    ? new Promise((r) => (release = () => r(slow.run(file, args, input)))) : slow.run(file, args, input));
  const s1 = [], s2 = [];
  const first = net({ op: "status" }, sendTo(s1), { run });
  await new Promise((r) => setTimeout(r, 10));
  await net({ op: "status" }, sendTo(s2), { run });
  assert.deepStrictEqual(s2, []);
  release();
  await first;
  assert.strictEqual(s1.length, 1);
  const s3 = [];
  await net({ op: "status" }, sendTo(s3), fakeNet());
  assert.strictEqual(s3.length, 1, "next poll answered again");
});
test("net: one change at a time, unknown actions refused", async () => {
  const dir = tmpDir("busy");
  let release;
  const slow = fakeNet();
  const run = (file, args, input) => (args.includes("up") ? new Promise((r) => (release = () => r({ ok: true, out: "", err: "" }))) : slow.run(file, args, input));
  const s1 = [], s2 = [], s3 = [];
  const first = net({ op: "connect", ssid: "Cafe", security: "open" }, sendTo(s1), { run, dir });
  await new Promise((r) => setTimeout(r, 20));
  await net({ op: "forget", ssid: "Cafe" }, sendTo(s2), { run, dir });
  assert.deepStrictEqual(result(s2), [{ ok: false, text: "Still busy with the last change, try again in a moment" }]);
  release();
  await first;
  assert.strictEqual(result(s1)[0].ok, true);
  await net({ op: "reboot" }, sendTo(s3), { run, dir });
  assert.deepStrictEqual(result(s3), [{ ok: false, text: "Unknown network action" }]);
});

// #45: control from other devices, pairing with a PIN
const { DLZMOD_pair: pairState, DLZMOD_pairSet: pairSet, DLZMOD_pairTry: pairTry, DLZMOD_pairForget: pairForget,
  DLZMOD_pairStatus: pairStatus, DLZMOD_pairValid: pairValid, DLZMOD_allowRequest: allowReq,
  DLZMOD_remoteAdmit: admit, DLZMOD_remoteHttp: remoteHttp } = ctx;
const cookie = (token) => "io=x; dlzmod_pair=" + token;
const HOST = "192.168.1.20";
const handshake = (address, headers = {}) => ({ socket: { remoteAddress: address }, headers: Object.assign({ host: HOST }, headers) });
const allowed = (req) => {
  let r;
  allowReq(req, (err, ok) => (r = ok));
  return r;
};
// a paired device: the PIN from the screen's status, the token from the answer
const pairOne = (now = Date.now()) => pairTry(pairStatus(now).pin, now).token;
const fakeSocket = (address, headers) => {
  const ev = new (require("events"))();
  return Object.assign(ev, { handshake: { address, headers: Object.assign({ host: HOST }, headers) }, dropped: 0,
    disconnect() {
      this.dropped++;
      this.emit("disconnect");
    } });
};
test("pairing: off on a fresh card; the mixer itself always gets in, other devices not", () => {
  pairIn("fresh");
  assert.strictEqual(pairStatus().on, false);
  assert.strictEqual(allowed(handshake("127.0.0.1")), true, "the screen, dspserver, faderlink");
  assert.strictEqual(allowed(handshake("::1")), true);
  assert.strictEqual(allowed(handshake("::ffff:127.0.0.1")), true);
  assert.strictEqual(allowed(handshake("192.168.1.50")), false);
  assert.strictEqual(allowed(handshake("::ffff:192.168.1.50")), false);
  assert.strictEqual(pairTry("000000").ok, false);
  assert.strictEqual(pairTry("000000").off, true);
});
test("pairing: the right PIN gives a token once; the PIN changes after each pairing", () => {
  const dir = pairIn("pin");
  assert.strictEqual(pairSet(true), "saved");
  const pin = pairStatus().pin;
  assert.match(pin, /^\d{6}$/);
  const r = pairTry(" " + pin + " ");
  assert.strictEqual(r.ok, true, "spaces around it are fine");
  assert.match(r.token, /^[0-9a-f]{64}$/);
  assert.ok(pairValid(cookie(r.token)));
  assert.ok(!pairValid(cookie(r.token.replace(/^./, (c) => (c === "a" ? "b" : "a")))), "another token");
  assert.ok(!pairValid("dlzmod_pair=" + r.token.slice(1)) && !pairValid(""), "a short token, no cookie");
  assert.notStrictEqual(pairStatus().pin, pin, "one PIN, one device");
  assert.strictEqual(pairTry(pin).ok, false, "the old PIN no longer pairs");
  assert.strictEqual(pairStatus().devices, 1);
  const saved = fs.readFileSync(path.join(dir, "state.json"), "utf8");
  assert.ok(!saved.includes(r.token), "the card keeps only the token's hash");
  for (const bad of ["", "12345", "1234567", "abcdef", null, undefined, 123456]) assert.strictEqual(pairTry(bad).ok, false, String(bad));
});
test("pairing: 5 wrong PINs pause it for 60 s, doubling, at most 15 min; the right PIN waits too", () => {
  pairIn("pause");
  pairSet(true);
  const t0 = 1000000000;
  const pin = pairStatus(t0).pin;
  const wrong = pin === "000000" ? "111111" : "000000";
  for (let i = 0; i < 4; i++) assert.deepStrictEqual(plain(pairTry(wrong, t0)), { ok: false, wait: 0 });
  assert.deepStrictEqual(plain(pairTry(wrong, t0)), { ok: false, wait: 60 }, "the fifth");
  assert.strictEqual(pairTry(pin, t0 + 59000).ok, false, "the right PIN during the pause");
  assert.strictEqual(pairStatus(t0 + 30000).wait, 30, "the screen shows the pause");
  let t = t0 + 60000;
  const pauses = [];
  for (let round = 0; round < 6; round++) {
    let r;
    for (let i = 0; i < 5; i++) r = pairTry(wrong, t);
    pauses.push(r.wait);
    t += r.wait * 1000;
  }
  assert.deepStrictEqual(pauses, [120, 240, 480, 900, 900, 900]);
  assert.strictEqual(pairTry(pin, t).ok, true, "after the pause");
  for (let i = 0; i < 4; i++) pairTry(wrong, t);
  assert.strictEqual(pairTry(wrong, t).wait, 60, "a pairing starts the count again");
});
test("pairing: kept on the card; a damaged state file means off", () => {
  const dir = pairIn("keep");
  pairSet(true);
  const token = pairOne();
  const pin = pairStatus().pin;
  pairIn("other");
  assert.ok(!pairValid(cookie(token)));
  ctx.DLZMOD_pairDir = () => dir;   // read again from the card, as after a restart
  assert.ok(pairValid(cookie(token)));
  assert.strictEqual(pairStatus().pin, pin);
  for (const broken of ["{", "null", '{"on":true,"pin":"12","tokens":[]}', '{"on":"yes","pin":"123456"}']) {
    const d2 = pairIn("broken");
    fs.writeFileSync(path.join(d2, "state.json"), broken);
    assert.strictEqual(pairStatus().on, false, broken);
  }
  const d3 = pairIn("junk");
  fs.writeFileSync(path.join(d3, "state.json"), JSON.stringify({ on: true, pin: "123456", tokens: ["x", "A".repeat(64), "1".repeat(64)] }));
  assert.strictEqual(pairStatus().devices, 1, "junk entries dropped");
  assert.strictEqual(pairState().tokens[0], "1".repeat(64));
});
test("pairing: off and Forget all devices end every pairing and drop paired connections", () => {
  pairIn("forget");
  pairSet(true);
  const t1 = pairOne(), t2 = pairOne();
  assert.strictEqual(pairStatus().devices, 2);
  const s1 = fakeSocket("192.168.1.50", { cookie: cookie(t1) });
  assert.strictEqual(admit(s1, {}), true);
  const pin = pairStatus().pin;
  assert.strictEqual(pairForget(), "saved");
  assert.strictEqual(s1.dropped, 1, "connection dropped");
  assert.ok(!pairValid(cookie(t1)) && !pairValid(cookie(t2)));
  assert.notStrictEqual(pairStatus().pin, pin, "a new PIN");
  assert.strictEqual(pairStatus().on, true);
  const t3 = pairOne();
  const s2 = fakeSocket("192.168.1.51", { cookie: cookie(t3) });
  admit(s2, {});
  assert.strictEqual(pairSet(false), "saved");
  assert.strictEqual(s2.dropped, 1);
  assert.strictEqual(pairStatus().pin, "");
  assert.strictEqual(allowed(handshake("192.168.1.51", { cookie: cookie(t3) })), false);
  assert.strictEqual(pairSet(true), "saved");
  assert.strictEqual(allowed(handshake("192.168.1.51", { cookie: cookie(t3) })), false, "on again: paired anew");
});
test("pairing: socket.io from other devices only paired and from the mixer's own page", () => {
  pairIn("sio");
  pairSet(true);
  const token = pairOne();
  assert.strictEqual(allowed(handshake("192.168.1.50", { cookie: cookie(token) })), true, "no Origin: not a browser");
  assert.strictEqual(allowed(handshake("192.168.1.50", { cookie: cookie(token), origin: "http://" + HOST })), true);
  assert.strictEqual(allowed(handshake("192.168.1.50", { cookie: cookie(token), origin: "http://evil.example" })), false);
  assert.strictEqual(allowed(handshake("192.168.1.50", { cookie: cookie(token), origin: "null" })), false);
  assert.strictEqual(allowed(handshake("192.168.1.50", { origin: "http://" + HOST })), false, "no cookie");
  // the connection itself, checked once more (ua)
  const screen = { dlzmodLocal: true };
  assert.strictEqual(admit(fakeSocket("127.0.0.1", {}), screen), true);
  assert.strictEqual(screen.dlzmodPaired, undefined, "the screen needs no pairing stamp");
  const bad = fakeSocket("192.168.1.50", {}), badSend = {};
  assert.strictEqual(admit(bad, badSend), false);
  assert.strictEqual(bad.dropped, 1);
  assert.strictEqual(badSend.dlzmodPaired, undefined);
  const evil = fakeSocket("192.168.1.50", { cookie: cookie(token), origin: "http://evil.example" });
  assert.strictEqual(admit(evil, {}), false);
  const good = fakeSocket("192.168.1.50", { cookie: cookie(token) }), goodSend = {};
  assert.strictEqual(admit(good, goodSend), true);
  assert.strictEqual(goodSend.dlzmodPaired, true);
  good.emit("disconnect");
  pairForget();
  assert.strictEqual(good.dropped, 0, "a connection that ended is not kept");
});
test("pairing: an own PIN pairs several devices, stays until changed or switched off; obvious ones refused", async () => {
  const dir = pairIn("own");
  const { DLZMOD_pairSetPin: setPin, DLZMOD_pinWeak: weak } = ctx;
  assert.strictEqual(setPin("482915"), "Turn control from other devices on first");
  pairSet(true);
  for (const w of ["000000", "999999", "123456", "234567", "456789", "012345", "987654", "654321", "543210", "121212", "112233", "696969", "123123", "120120", "100001"]) {
    assert.ok(weak(w), w);
    assert.strictEqual(setPin(w), "Too easy to guess.\nPick another PIN.", w);
  }
  for (const ok of ["482915", "135790", "123457", "120934", "855777"]) assert.ok(!weak(ok), ok);
  for (const bad of ["12345", "1234567", "48291a", " 48291", undefined, 482915]) assert.strictEqual(setPin(bad), "A PIN has 6 digits", String(bad));
  const t1 = pairOne();
  assert.strictEqual(setPin("482915"), "");
  assert.ok(pairValid(cookie(t1)), "setting a PIN keeps the devices paired");
  const st = plain(pairStatus());
  assert.strictEqual(st.pin, "482915");
  assert.strictEqual(st.own, true);
  const t2 = pairTry("482915").token, t3 = pairTry("482915").token;
  assert.ok(t2 && t3 && pairValid(cookie(t2)) && pairValid(cookie(t3)), "the same PIN pairs a second and third device");
  assert.strictEqual(pairStatus().pin, "482915", "an own PIN stays after a pairing");
  ctx.DLZMOD_pairDir = () => dir + "-x";
  ctx.DLZMOD_pairDir = () => dir;   // read again, as after a restart
  assert.strictEqual(pairStatus().own, true);
  assert.strictEqual(pairForget(), "saved");
  assert.ok(!pairValid(cookie(t2)));
  assert.strictEqual(pairStatus().pin, "482915", "Forget keeps an own PIN");
  const s1 = [];
  await net({ op: "pairForget" }, sendTo(s1), fakeNet());
  assert.deepStrictEqual(result(s1), [{ ok: true, text: "All devices are forgotten.\nYour own PIN stays." }]);
  const s2 = [];
  await net({ op: "pairPin" }, sendTo(s2), fakeNet());
  assert.deepStrictEqual(result(s2), [{ ok: true, text: "Back to a random PIN", quiet: true }], "no popup: the panel shows the PIN");
  assert.notStrictEqual(pairStatus().pin, "482915");
  assert.strictEqual(pairStatus().own, false);
  const s3 = [];
  await net({ op: "pairPin", pin: " 482915 " }, sendTo(s3), fakeNet());
  assert.deepStrictEqual(result(s3), [{ ok: true, text: "Your own PIN is set", quiet: true }]);
  const s4 = [];
  await net({ op: "pairPin", pin: "111111" }, Object.assign((m) => s4.push(plain(m)), { dlzmodPaired: true }), fakeNet());
  assert.strictEqual(pairStatus().pin, "482915", "a paired phone cannot change the PIN");
  pairSet(false);
  pairSet(true);
  assert.strictEqual(pairStatus().own, false, "off forgets an own PIN");
  assert.notStrictEqual(pairStatus().pin, "482915");
});
test("pairing: a card that cannot save never ends up more open after a restart than the screen says", async () => {
  const dir = pairIn("nosave");
  const restart = () => {
    ctx.DLZMOD_pairDir = () => dir + "-elsewhere";
    pairState();
    ctx.DLZMOD_pairDir = () => dir;
  };
  // a folder where the temp file goes: every save fails, as on a full or read-only card
  const block = () => fs.mkdirSync(path.join(dir, "state.json.dlzmod-new"));
  const unblock = () => fs.rmdirSync(path.join(dir, "state.json.dlzmod-new"));
  block();
  assert.strictEqual(pairSet(true), "", "on is not saved");
  assert.strictEqual(pairStatus().on, false, "so it stays off");
  unblock();
  pairSet(true);
  const token = pairOne(), pin = pairStatus().pin;
  block();
  assert.deepStrictEqual(plain(pairTry(pin)), { ok: false, wait: 0, failed: true }, "a pairing the card did not take");
  assert.strictEqual(pairStatus().pin, pin, "the PIN stays usable");
  assert.strictEqual(ctx.DLZMOD_pairSetPin("482915"), "Could not save the PIN");
  assert.strictEqual(pairStatus().own, false);
  const sock = fakeSocket("192.168.1.50", { cookie: cookie(token) });
  admit(sock, {});
  assert.strictEqual(pairForget(), "removed", "Forget not saved: the file goes, so off");
  assert.strictEqual(sock.dropped, 1);
  assert.strictEqual(pairStatus().on, false);
  restart();
  assert.ok(!pairValid(cookie(token)) && pairStatus().on === false, "after a restart: off, the device forgotten");
  unblock();
  pairSet(true);
  const t2 = pairOne();
  block();
  assert.strictEqual(pairSet(false), "removed", "off not saved: the file goes");
  restart();
  assert.ok(!pairValid(cookie(t2)) && pairStatus().on === false, "after a restart: off");
  unblock();
  pairSet(true);
  pairOne();
  // neither saved nor removed (the state file cannot go): off holds in memory, and the screen says so
  fs.unlinkSync(path.join(dir, "state.json"));
  fs.mkdirSync(path.join(dir, "state.json", "x"), { recursive: true });
  block();
  assert.strictEqual(pairSet(false), "");
  assert.strictEqual(pairStatus().on, false, "off in memory all the same");
  const s1 = [];
  await net({ op: "pair", on: false }, sendTo(s1), fakeNet());
  assert.deepStrictEqual(result(s1), [{ ok: false,
    text: "Off now, but the card could not save it:\npaired devices may come back after a restart." }]);
});
// express-like request and response for the HTTP gate
const httpReq = (address, p, o = {}) => Object.assign(new (require("events"))(), { socket: { remoteAddress: address }, path: p,
  method: o.method || "GET", headers: Object.assign({ host: HOST }, o.headers || {}), setEncoding() {}, resume() {
    this.resumed = true;
  }, destroy() {
    this.destroyed = true;
  } });
const httpRes = () => ({ status: 0, headers: {}, body: "",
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
test("pairing: HTTP: the mixer itself as stock; other devices: off page, PIN page, then only the UI's files", () => {
  pairIn("http");
  assert.strictEqual(remoteHttp.length, 3, "express takes a 4-parameter function for an error handler");
  assert.strictEqual(gate(httpReq("127.0.0.1", "/srv_data.json")), "next", "the mixer itself: unchanged");
  const off = gate(httpReq("192.168.1.50", "/"));
  assert.strictEqual(off.status, 403);
  assert.match(off.body, /Control from other devices is off/);
  assert.ok(!/<form/.test(off.body), "no PIN form while off");
  pairSet(true);
  const form = gate(httpReq("192.168.1.50", "/"));
  assert.strictEqual(form.status, 200);
  assert.match(form.body, /<form method="post" action="\/dlzmod-pair">/);
  assert.ok(!form.body.includes(pairStatus().pin), "the PIN is never on the page");
  assert.strictEqual(gate(httpReq("192.168.1.50", "/app.js")).status, 403, "not paired: not even the UI");
  assert.strictEqual(gate(httpReq("192.168.1.50", "/srv_data.json")).status, 403);
  const token = pairOne();
  const asPaired = (p) => gate(httpReq("192.168.1.50", p, { headers: { cookie: cookie(token) } }));
  for (const p of ["/", "/index.html", "/app.js", "/style.css", "/favicon.ico", "/libs/socket.io.js",
    "/fonts/fa/fa-solid-900.woff", "/img1x/fx.png", "/dlzmod-logs.tar"]) {
    assert.strictEqual(asPaired(p), "next", p);
  }
  // Download Logs (#302): paired only
  assert.strictEqual(gate(httpReq("192.168.1.51", "/dlzmod-logs.tar")).status, 403, "not paired: no logs");
  for (const p of ["/srv_data.json", "/presets/eq/a.json", "/presets_factory/eq/a.json", "/package.json", "/server.js",
    "/dlzmod-logs.tar/x", "/dlzmod-logs", "/dlzmod-logs/syslog-last-boots.txt",
    "/node_modules/express/package.json", "/emu.html", "/libs/../srv_data.json", "/libs/%2e%2e/srv_data.json",
    "/libs/..%2fsrv_data.json", "/img1x/", "/libs/a%00.js", "/%E0%A4%A"]) {
    const r = asPaired(p);
    assert.ok(r !== "next" && r.status >= 400, p);
  }
});
test("pairing: HTTP: before pairing (also switched off) only the login page's logo and two fonts", () => {
  pairIn("login");
  const files = ["/img1x/DLZ_XS.png", "/img1x/DLZ_Creator.png", "/fonts/proximanova/ProximaNova-Regular.woff",
    "/fonts/proximanova/ProximaNova-Semibold.woff"];
  const other = ["/img1x/fx.png", "/fonts/proximanova/ProximaNova-Bold.woff", "/fonts/proximanova/../../srv_data.json",
    "/img1x/DLZ_XS.png/../../srv_data.json", "/img1x/DLZ_XS.pngx", "/app.js"];
  for (const on of [false, true]) {
    pairSet(on);
    for (const f of files) assert.strictEqual(gate(httpReq("192.168.1.50", f)), "next", f + (on ? " (on)" : " (off)"));
    for (const f of other) assert.notStrictEqual(gate(httpReq("192.168.1.50", f)), "next", f + (on ? " (on)" : " (off)"));
  }
  assert.notStrictEqual(gate(httpReq("192.168.1.50", files[0], { method: "POST" })), "next", "only GET and HEAD");
  const page = gate(httpReq("192.168.1.50", "/"));
  assert.match(page.body, /<img class="l" src="\/img1x\/DLZ_(XS|Creator)\.png"/);
  assert.ok(!/src="(?!\/img1x\/DLZ_)|url\((?!\/fonts\/proximanova\/ProximaNova-(Regular|Semibold)\.woff)/.test(page.body),
    "the page asks for nothing else");
});
test("pairing: HTTP: the PIN form sets an HttpOnly, same-site cookie; wrong PINs and other pages refused", async () => {
  pairIn("post");
  pairSet(true);
  const post = (body, headers) => new Promise((resolve) => {
    const req = httpReq("192.168.1.50", "/dlzmod-pair", { method: "POST", headers });
    const res = httpRes();
    const end = res.end;
    res.end = function (b) {
      end.call(this, b);
      resolve(res);
    };
    remoteHttp(req, res, () => resolve("next"));
    req.emit("data", body);
    req.emit("end");
  });
  const wrong = await post("pin=" + (pairStatus().pin === "000000" ? "111111" : "000000"));
  assert.strictEqual(wrong.status, 200);
  assert.match(wrong.body, /Wrong PIN/);
  assert.strictEqual(wrong.headers["Set-Cookie"], undefined);
  const evil = await post("pin=" + pairStatus().pin, { origin: "http://evil.example" });
  assert.strictEqual(evil.status, 403, "a form on another web page");
  const ok = await post("pin=" + pairStatus().pin, { origin: "http://" + HOST });
  assert.strictEqual(ok.status, 303);
  assert.strictEqual(ok.headers.Location, "/");
  const m = /^dlzmod_pair=([0-9a-f]{64}); Path=\/; Max-Age=\d+; HttpOnly; SameSite=Strict$/.exec(ok.headers["Set-Cookie"]);
  assert.ok(m, ok.headers["Set-Cookie"]);
  assert.ok(pairValid(cookie(m[1])));
  const big = await post("pin=" + "1".repeat(300));
  assert.strictEqual(big.status, 413);
  assert.strictEqual(big.headers.Connection, "close", "the answer goes out, then the connection closes");
  // DNS rebinding: a web page's own name pointed at the mixer, Host and Origin matching each other
  const before = pairStatus().pin;
  const rebound = await post("pin=" + before, { host: "evil.example", origin: "http://evil.example" });
  assert.strictEqual(rebound.status, 421);
  assert.strictEqual(rebound.headers["Set-Cookie"], undefined);
  assert.strictEqual(pairStatus().pin, before, "refused before the PIN is tried");
});
test("pairing: only by the mixer's IP address, its .local name or localhost (DNS rebinding)", () => {
  pairIn("host");
  pairSet(true);
  const token = pairOne();
  const hostOk = ctx.DLZMOD_hostOk;
  for (const h of ["192.168.1.30", "192.168.1.30:80", "[fe80::1]", "[::1]:80", "localhost", "mackie-dlz-creator-xs.local",
    "Mackie-DLZ-Creator-XS.local:80"]) assert.strictEqual(hostOk(h), true, h);
  for (const h of ["evil.example", "192.168.1.30.evil.example", "mixer.lan", "mixer.fritz.box", "mixer", "local",
    "evil.local.example", "192.168.1.30:8080", "", undefined]) assert.strictEqual(hostOk(h), false, String(h));
  const asHost = (host, origin) => ({ cookie: cookie(token), host, origin });
  assert.strictEqual(gate(httpReq("192.168.1.50", "/", { headers: { host: "evil.example" } })).status, 421);
  assert.strictEqual(gate(httpReq("192.168.1.50", "/app.js", { headers: asHost("evil.example") })).status, 421,
    "a paired cookie does not help (and a rebound page has none)");
  assert.strictEqual(gate(httpReq("127.0.0.1", "/", { headers: { host: "evil.example" } })), "next", "the mixer itself: as stock");
  assert.strictEqual(allowed(handshake("192.168.1.50", asHost("evil.example", "http://evil.example"))), false);
  assert.strictEqual(allowed(handshake("192.168.1.50", asHost("mackie-dlz-creator-xs.local", "http://mackie-dlz-creator-xs.local"))),
    true);
  assert.strictEqual(allowed(handshake("192.168.1.50", asHost(undefined, "http://" + HOST))), false, "no Host, but an Origin");
  assert.strictEqual(admit(fakeSocket("192.168.1.50", asHost("evil.example", "http://evil.example")), {}), false);
});
test("pairing: at most 16 devices, the oldest goes first", () => {
  pairIn("cap");
  pairSet(true);
  const tokens = [];
  for (let i = 0; i < 17; i++) tokens.push(pairOne());
  assert.strictEqual(pairValid(cookie(tokens[0])), false, "the first one paired");
  for (const t of tokens.slice(1)) assert.strictEqual(pairValid(cookie(t)), true);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(ctx.DLZMOD_pairDir(), "state.json"), "utf8")).tokens.length, 16);
});
// #48: paired devices delete and rename again, recordings only in the recordings folders
const PAIRED = Object.assign(() => {}, { dlzmodPaired: true });
test("files: a paired device deletes and renames recordings, presets and snapshots", () => {
  for (const [cmd, args] of [["MEDIA_DELETE", { path: "sd:/DLZ_Creator_XS_Recordings/REC_0001_otter.wav" }],
    ["MEDIA_DELETE", { path: "/media/sd/DLZ_Creator_Recordings/REC_0002/track1.wav" }],
    ["MEDIA_RENAME", { path: "sd:\\DLZ_Creator_XS_Recordings\\REC_0003_owl.wav", newName: "Interview.wav" }],
    ["MEDIA_RENAME", { path: "sd:/DLZ_Creator_XS_Recordings/REC_0004", newName: "Band take" }],
    ["PRESET_DELETE", { type: "eq", name: "Mine" }], ["PRESET_RENAME", { type: "rev", name: "Hall", newName: "Big hall" }],
    ["SNAP_DELETE", { name: "Show 1" }], ["SNAP_RENAME", { name: "Show 1", newName: "Show 2" }]]) {
    assert.strictEqual(cmdOk(HANDLERS, cmd, args, PAIRED, ROOTS), "", cmd + " " + JSON.stringify(args));
  }
});
test("pairing: installing a mod update stays on the mixer's own screen (#65), also for a paired device", () => {
  assert.strictEqual(cmdOk(HANDLERS, "DLZMOD_UPDATE_APPROVE", { sum: SUM_A }, PAIRED, ROOTS), "only on the mixer's own screen");
  assert.strictEqual(cmdOk(HANDLERS, "DLZMOD_UPDATE_APPROVE", { sum: SUM_A }, SCREEN, ROOTS), "");
  // and the handler itself, should the command filter ever let it through
  const dir = pendingDir();
  const sent = [];
  approve({ sum: SUM_A }, Object.assign((m) => sent.push(plain(m)), { dlzmodPaired: true }), dir);
  assert.deepStrictEqual(sent.map((m) => [m.cmd, m.data.ok]), [["DLZMOD_UPDATE_APPROVED", false]]);
  assert.ok(!fs.existsSync(path.join(dir, "approved")));
  // a paired device loading the page gets the status, never the question
  const loads = [];
  noteSend(Object.assign((m) => loads.push(plain(m)), { dlzmodPaired: true }), dir);
  assert.deepStrictEqual(loads.map((m) => m.cmd), ["DLZMOD_UPDATE_STATUS"]);
});
test("pairing: factory reset, restarting the screen and the System Lock PIN only from the mixer's screen", () => {
  for (const cmd of ["FACTORY_RESET", "RESET", "RESTART_GUI"]) {
    assert.strictEqual(cmdOk(HANDLERS, cmd, {}, PAIRED, ROOTS), "only on the mixer's own screen", cmd + " from a paired device");
    assert.strictEqual(cmdOk(HANDLERS, cmd, {}, SCREEN, ROOTS), "", cmd + " from the screen");
  }
  for (const v of ["1234", "", 0, null]) {
    assert.ok(!keyOk("lock", v, PAIRED), "a paired device cannot set or remove the lock PIN: " + JSON.stringify(v));
    assert.ok(keyOk("lock", v, SCREEN), "the screen can: " + JSON.stringify(v));
  }
  assert.ok(keyOk("i.0.lock", 1, PAIRED), "a channel's lock (mute groups) is another key");
});
test("theme: the theme and its colours only from the mixer's screen", () => {
  for (const k of ["dlzmod.theme", "dlzmod.bgColor", "dlzmod.faderColor"]) {
    assert.ok(!keyOk(k, 1, PAIRED), k + " from a paired device");
    assert.ok(!keyOk(k, 1, {}), k + " from another device");
    assert.ok(keyOk(k, 1, SCREEN), k + " from the screen");
  }
  assert.ok(keyOk("dlzmod.meterMode", 1, PAIRED), "the other mod settings stay as they were");
});
test("EQ spectrum (#131): the channel it measures only from the mixer's screen", () => {
  assert.ok(!keyOk("dlzmod.rta", 3, PAIRED), "from a paired device");
  assert.ok(!keyOk("dlzmod.rta", 3, {}), "from another device");
  assert.ok(keyOk("dlzmod.rta", 3, SCREEN) && keyOk("dlzmod.rta", 0, SCREEN), "from the screen");
  assert.ok(keyOk("dlzmod.rtaX", 1, PAIRED), "only that key");
});
test("files: a paired device changes nothing outside those folders, and no sample paths or formatting", () => {
  for (const p of ["sd:/notes.txt", "sd:/DLZ_Creator_XS_Recordings", "sd:/DLZ_Creator_XS_Recordings/", "sd:/",
    "sd:/DLZ_Creator_XS_Recordings/../dlzmod-update/x.tar", "sd:/DLZ_Creator_XS_Recordings_old/a.wav",
    "/media/sd/DLZ_Creator_XS_Recordings/../../../srv/server.js", "/srv/srv_data.json", "/etc/shadow",
    "usb:/DLZ_Creator_XS_Recordings/a.wav", "sd:/DLZ_Creator_XS_Recordings/a\0.wav", "", undefined, 7]) {
    assert.strictEqual(cmdOk(HANDLERS, "MEDIA_DELETE", { path: p }, PAIRED, ROOTS), "not in a recordings folder", "delete " + p);
    assert.strictEqual(cmdOk(HANDLERS, "MEDIA_RENAME", { path: p, newName: "x.wav" }, PAIRED, ROOTS), "not in a recordings folder",
      "rename " + p);
  }
  assert.strictEqual(cmdOk(HANDLERS, "MEDIA_RENAME", { path: "sd:/DLZ_Creator_XS_Recordings/a.wav", newName: "../../a.wav" },
    PAIRED, ROOTS), "not a plain name");
  assert.strictEqual(cmdOk(HANDLERS, "PRESET_DELETE", { type: "../..", name: "x" }, PAIRED, ROOTS), "not a preset folder");
  assert.strictEqual(cmdOk(HANDLERS, "SNAP_DELETE", { name: "../../srv_data" }, PAIRED, ROOTS), "not a plain name");
  for (const cmd of ["SAMPLE_LOAD", "SAMPLE_PREVIEW_START", "FORMAT_USB"]) {
    assert.strictEqual(cmdOk(HANDLERS, cmd, { path: "sd:/DLZ_Creator_XS_Recordings/a.wav" }, PAIRED, ROOTS),
      "only on the mixer's own screen", cmd);
  }
  assert.strictEqual(cmdOk(HANDLERS, "MEDIA_DELETE", { path: "sd:/DLZ_Creator_XS_Recordings/a.wav" },
    Object.assign(() => {}, { dlzmodPaired: "yes" }), ROOTS), "only on the mixer's own screen", "only a true stamp counts");
  assert.strictEqual(cmdOk(HANDLERS, "MEDIA_DELETE", { path: "/srv/srv_data.json" },
    Object.assign(() => {}, { dlzmodLocal: true, dlzmodPaired: true }), ROOTS), "", "the screen as stock");
  const usb = ["/media/sd", "/media/usb"];
  assert.strictEqual(cmdOk(HANDLERS, "MEDIA_DELETE", { path: "usb:/DLZ_Creator_XS_Recordings/a.wav" }, PAIRED, usb), "",
    "the stick's recordings");
});
test("pairing: the switch and Forget only from the mixer's screen; the PIN only to the screen", async () => {
  pairIn("net");
  const s1 = [];
  await net({ op: "pair", on: true }, sendTo(s1), fakeNet());
  assert.deepStrictEqual(result(s1), [{ ok: true, text: "Control from other devices is on" }]);
  const st = s1.find((m) => m.cmd === "DLZMOD_NET_STATE").data.pair;
  assert.strictEqual(st.on, true);
  assert.match(st.pin, /^\d{6}$/);
  const token = pairOne();
  const s2 = [];
  const phone = Object.assign((m) => s2.push(plain(m)), { dlzmodPaired: true });
  await net({ op: "pair", on: false }, phone, fakeNet());
  await net({ op: "pairForget" }, phone, fakeNet());
  await net({ op: "status" }, phone, fakeNet());
  assert.ok(pairValid(cookie(token)), "a paired phone cannot switch it off or forget devices");
  assert.ok(!JSON.stringify(s2).includes(pairStatus().pin) && !s2.some((m) => m.data && m.data.pair), "no PIN to a phone");
  const s3 = [];
  await net({ op: "pairForget" }, sendTo(s3), fakeNet());
  assert.deepStrictEqual(result(s3), [{ ok: true, text: "All devices are forgotten.\nThe PIN is new." }]);
  assert.ok(!pairValid(cookie(token)));
  const s4 = [];
  await net({ op: "pair", on: false }, sendTo(s4), fakeNet());
  assert.deepStrictEqual(result(s4), [{ ok: true, text: "Control from other devices is off.\nAll devices are forgotten." }]);
  assert.strictEqual(s4.find((m) => m.cmd === "DLZMOD_NET_STATE").data.pair.on, false);
});

// #98: media back to read-only. A /proc/mounts of its own, fake mount calls and data keys
const MOUNTS = [
  "/dev/mmcblk0p1 / ext4 rw,noatime 0 0",
  "/dev/mmcblk0p2 /tmp/mnt/mmcblk0p2 vfat rw,noatime,flush,fmask=0022 0 0",
  "/dev/sda1 /tmp/mnt/sda1 vfat ro,noatime,flush 0 0",
  "/dev/sdb1 /tmp/mnt/my\\040stick vfat rw,noatime 0 0",
  "/dev/sdc1 /media/other vfat rw 0 0",
  "/dev/sdd1 /tmp/mnt/sdd1 exfat rw 0 0",
].join("\n") + "\n";
const roRig = (keys = {}, fail = () => "") => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dlzro-")), "mounts");
  fs.writeFileSync(file, MOUNTS);
  const calls = [];
  // these tests run last; nothing after them needs the real DLZMOD_run
  ctx.DLZMOD_run = async (f, args) => {
    calls.push([f].concat(args).join(" "));
    const err = fail(args[args.length - 1]);
    return { ok: !err, out: "", err };
  };
  ctx.getDataKey = (k) => keys[k];
  ctx.DLZMOD_media().lastRw = 0;
  ctx.DLZMOD_media().failLogged = false;
  return { file, calls, keys };
};
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

test("read-only: only the writable FAT media under /tmp/mnt", () => {
  assert.deepStrictEqual(plain(ctx.DLZMOD_rwMedia(MOUNTS)), ["/tmp/mnt/mmcblk0p2", "/tmp/mnt/my stick"]);
  assert.deepStrictEqual(plain(ctx.DLZMOD_rwMedia("")), []);
});
test("read-only: not while recording, paused, saving or a sample take is recorded, to keep or being stored", () => {
  const busy = (k) => ctx.DLZMOD_recBusy((x) => k[x]);
  assert.strictEqual(busy({}), false);
  assert.strictEqual(busy({ recState: 0, hw_rec: 0, "sample.rec.state": 0, "sample.rec.file": "" }), false);
  assert.strictEqual(busy({ recState: 4 }), false, "saved");
  assert.strictEqual(busy({ "sample.rec.state": 2, "sample.rec.file": "" }), false, "stored: the state stays at keep/discard");
  for (const k of [{ recState: 1 }, { recState: 2 }, { recState: 3 }, { hw_rec: 1 }, { "sample.rec.state": 1 },
    { "sample.rec.state": 2, "sample.rec.file": "/tmp/mnt/mmcblk0p2/x/bank_recorder.wav" },
    { "sample.rec.state": 2, "sample.rec.file": "/tmp/mnt/mmcblk0p2/x/RS_0001.wav" }]) {
    assert.strictEqual(busy(k), true, JSON.stringify(k));
  }
});
test("read-only: a remount that hangs holds the queue up for the limit only", async () => {
  ctx.DLZMOD_mountQueue(() => new Promise(() => {}), 50);
  const t = Date.now();
  assert.strictEqual(await ctx.DLZMOD_mountQueue(async () => "next"), "next");
  assert.ok(Date.now() - t >= 40, "waited for the limit");
});
test("read-only: a read-write remount counts from when it is done; finalizing a file counts too", async () => {
  let release;
  const block = ctx.DLZMOD_mountQueue(() => new Promise((r) => (release = r)));
  const rw = ctx.DLZMOD_rw(async () => "rw");
  ctx.DLZMOD_media().lastRw = 0;   // as if it had waited longer than 10 s in the queue
  while (!release) await tick(1);   // the queue starts it a few ticks later
  release();
  await block;
  await rw;
  await tick(0);
  assert.ok(ctx.DLZMOD_monoNow() - ctx.DLZMOD_media().lastRw < 1000);
  ctx.DLZMOD_media().lastRw = 0;
  await assert.rejects(ctx.DLZMOD_wavfinalize("/nonexistent/a.wav.unfinished", "/nonexistent/a.wav"));
  assert.ok(ctx.DLZMOD_monoNow() - ctx.DLZMOD_media().lastRw < 1000, "noted after wavfinalizer (here: not found)");
});
test("read-only: every writable medium remounted; nothing left: done", async () => {
  const r = roRig({ recState: 0 });
  assert.strictEqual(await ctx.DLZMOD_roNow(r.file), true);
  assert.deepStrictEqual(r.calls, ["/usr/bin/mount -o remount,ro /tmp/mnt/mmcblk0p2", "/usr/bin/mount -o remount,ro /tmp/mnt/my stick"]);
  fs.writeFileSync(r.file, "/dev/mmcblk0p2 /tmp/mnt/mmcblk0p2 vfat ro,noatime 0 0\n");
  r.calls.length = 0;
  assert.strictEqual(await ctx.DLZMOD_roNow(r.file), true);
  assert.deepStrictEqual(r.calls, []);
});
test("read-only: waits while recording and for 10 s after a read-write remount", async () => {
  const r = roRig({ recState: 1 });
  assert.strictEqual(await ctx.DLZMOD_roNow(r.file), false);
  r.keys.recState = 0;
  ctx.DLZMOD_media().lastRw = ctx.DLZMOD_monoNow() - 5000;
  assert.strictEqual(await ctx.DLZMOD_roNow(r.file), false, "a recording starts with the remount, before it shows as recording");
  assert.deepStrictEqual(r.calls, []);
  ctx.DLZMOD_media().lastRw = ctx.DLZMOD_monoNow() - 11000;
  assert.strictEqual(await ctx.DLZMOD_roNow(r.file), true);
  assert.strictEqual(r.calls.length, 2);
});
test("read-only: the clock set a year back (#13) does not keep a medium writable", async () => {
  const r = roRig({});
  const D = vm.runInContext("Date", ctx), realNow = D.now;
  try {
    ctx.DLZMOD_rw(async () => {});
    await tick(0);
    D.now = () => realNow() - 365 * 86400000;
    ctx.DLZMOD_media().lastRw -= 11000;   // 11 s on, by the clock that does not jump
    assert.strictEqual(await ctx.DLZMOD_roNow(r.file), true);
    assert.strictEqual(r.calls.length, 2, "read-only again");
    assert.strictEqual(ctx.DLZMOD_pairStatus().wait, 0);
  } finally {
    D.now = realNow;
  }
});
test("read-only: a refused remount (file open for writing) is tried again, the others still go", async () => {
  const r = roRig({}, (m) => (m === "/tmp/mnt/mmcblk0p2" ? "mount point busy" : ""));
  assert.strictEqual(await ctx.DLZMOD_roNow(r.file), false);
  assert.strictEqual(r.calls.length, 2);
  assert.strictEqual(ctx.DLZMOD_media().failLogged, true);
  assert.strictEqual(await ctx.DLZMOD_roNow("/nonexistent/mounts"), false, "an unreadable mount list: later");
});
test("read-only: a remount stuck in the kernel (pulled stick) counts as not done after the limit, the others still go", async () => {
  const r = roRig({});
  const run = ctx.DLZMOD_run;
  let stuck = 0;
  ctx.DLZMOD_run = (f, args) => (args[args.length - 1] === "/tmp/mnt/mmcblk0p2" ? (stuck++, new Promise(() => {})) : run(f, args));
  try {
    const t = Date.now();
    assert.strictEqual(await ctx.DLZMOD_roNow(r.file, 50), false, "looked at again later");
    assert.ok(Date.now() - t < 1000, "did not wait for the stuck one");
    assert.deepStrictEqual(r.calls, ["/usr/bin/mount -o remount,ro /tmp/mnt/my stick"]);
    assert.strictEqual(await ctx.DLZMOD_roNow(r.file, 50), false);
    assert.strictEqual(stuck, 1, "no second mount behind the stuck one");
  } finally {
    ctx.DLZMOD_run = run;
    delete ctx.DLZMOD_media().pending;
  }
});
test("read-only: the limit is for the whole call, also with two stuck media (under the queue's 40 s)", async () => {
  const r = roRig({});
  const run = ctx.DLZMOD_run;
  let started = 0;
  ctx.DLZMOD_run = () => (started++, new Promise(() => {}));
  try {
    const t = Date.now();
    const pr = ctx.DLZMOD_roNow(r.file, 200);
    assert.strictEqual(started, 2, "both media started before any wait, side by side");
    assert.strictEqual(await pr, false);
    const took = Date.now() - t;
    assert.ok(took >= 190 && took < 350, "about one limit, not one per medium: " + took + " ms");
  } finally {
    ctx.DLZMOD_run = run;
    delete ctx.DLZMOD_media().pending;
  }
});
test("read-only: a remount that finishes after the limit frees its medium for the next try", async () => {
  const r = roRig({});
  const run = ctx.DLZMOD_run;
  let release, started = 0;
  ctx.DLZMOD_run = (f, args) => (args[args.length - 1] === "/tmp/mnt/mmcblk0p2"
    ? (started++, new Promise((res) => (release = res))) : run(f, args));
  try {
    assert.strictEqual(await ctx.DLZMOD_roNow(r.file, 30), false);
    release({ ok: false, out: "", err: "busy" });
    await tick(0);
    assert.strictEqual(await ctx.DLZMOD_roNow(r.file, 30), false);
    assert.strictEqual(started, 2, "a new remount once the old one has ended");
  } finally {
    ctx.DLZMOD_run = run;
    delete ctx.DLZMOD_media().pending;
  }
});
test("read-only: remounts one after the other; read-write asked during read-only comes after it, errors stay the caller's", async () => {
  const order = [];
  let release;
  const ro = ctx.DLZMOD_mountQueue(() => new Promise((r) => (release = r)).then(() => order.push("ro")));
  const rw = ctx.DLZMOD_rw(async () => order.push("rw"));
  assert.ok(ctx.DLZMOD_monoNow() - ctx.DLZMOD_media().lastRw < 1000, "read-write noted");
  while (!release) await tick(1);
  await tick(10);
  assert.deepStrictEqual(order, [], "read-write waits for the running read-only");
  release();
  await ro;
  await rw;
  assert.deepStrictEqual(order, ["ro", "rw"]);
  await assert.rejects(ctx.DLZMOD_rw(() => Promise.reject(new Error("mount failed"))), /mount failed/);
  assert.strictEqual(await ctx.DLZMOD_mountQueue(async () => "next"), "next", "a failed remount does not block the queue");
});
test("read-only: the timer remounts once idle and looks again while busy", async () => {
  const r = roRig({ recState: 1 });
  const roNow = ctx.DLZMOD_roNow;
  ctx.DLZMOD_roNow = () => roNow(r.file);
  try {
    ctx.DLZMOD_roLater(0);
    await tick(30);
    assert.deepStrictEqual(r.calls, []);
    assert.ok(ctx.DLZMOD_media().timer, "looks again later");
    r.keys.recState = 0;
    ctx.DLZMOD_roLater(0);
    await tick(30);
    assert.strictEqual(r.calls.length, 2);
    assert.strictEqual(ctx.DLZMOD_media().timer, null, "done: no more looking");
  } finally {
    clearTimeout(ctx.DLZMOD_media().timer);
    ctx.DLZMOD_roNow = roNow;
  }
});

// #26: recordings over the network, read only
const { DLZMOD_recShown: recShown, DLZMOD_recFile: recFile, DLZMOD_recList: recList, DLZMOD_recHttp: recHttp } = ctx;
const recMedia = () => {
  const sd = fs.mkdtempSync(path.join(os.tmpdir(), "dlzrec-sd-"));
  const dir = path.join(sd, "DLZ_Creator_XS_Recordings");
  fs.mkdirSync(dir);
  const put = (name, body, age) => {
    fs.writeFileSync(path.join(dir, name), body);
    const t = new Date(Date.UTC(2026, 9, 1) + age * 60000);
    fs.utimesSync(path.join(dir, name), t, t);
  };
  put("REC_0001_otter.wav", "aaaa", 1);
  put("REC_0002_owl.wav", "bbbbbbbb", 3);
  put("Band take.wav", "cc", 2);
  put("REC_0003_yak.wav.unfinished", "dd", 4);
  put(".hidden.wav", "ee", 5);
  fs.mkdirSync(path.join(dir, "REC_0004"));
  fs.writeFileSync(path.join(sd, "notes.txt"), "not a recording");
  return { sd, dir };
};
test("recordings: names shown and opened; recordings in progress, hidden files and FAT's trailing dots not", () => {
  for (const n of ["REC_0001_otter.wav", "Band take.wav", "Vocals...wav", "REC_0002.WAV"]) assert.ok(recShown(n), n);
  for (const n of ["REC_0003.wav.unfinished", "REC_0003.WAV.UNFINISHED", "REC_0003.wav.unfinished.", "REC_0003.wav.unfinished ",
    "a.wav.", ".hidden.wav", "..", ".", "", "a/b.wav", "a\\b.wav", "a\0.wav", undefined, 7]) {
    assert.ok(!recShown(n), JSON.stringify(n));
  }
});
test("recordings: a download path only into a recordings folder on a mounted medium", () => {
  const roots = ["/tmp/mnt/mmcblk0p2", "-"];
  assert.deepStrictEqual(plain(recFile("/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/Band%20take.wav", roots)),
    { dirPath: "/tmp/mnt/mmcblk0p2/DLZ_Creator_XS_Recordings", path: "/tmp/mnt/mmcblk0p2/DLZ_Creator_XS_Recordings/Band take.wav",
      name: "Band take.wav" });
  assert.strictEqual(recFile("/dlzmod-rec/sd/DLZ_Creator_Recordings/REC_0001.wav", roots).path,
    "/tmp/mnt/mmcblk0p2/DLZ_Creator_Recordings/REC_0001.wav", "the full-size's folder too");
  assert.strictEqual(recFile("/dlzmod-rec/usb/DLZ_Creator_XS_Recordings/REC_0001.wav", ["-", "/tmp/mnt/sda1"]).path,
    "/tmp/mnt/sda1/DLZ_Creator_XS_Recordings/REC_0001.wav");
  for (const p of ["/dlzmod-rec/usb/DLZ_Creator_XS_Recordings/REC_0001.wav", "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings",
    "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/", "/dlzmod-rec/sd/dlz_creator_xs_recordings/REC_0001.wav",
    "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/..%2F..%2Fetc%2Fshadow", "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/%2e%2e",
    "/dlzmod-rec/sd/..%2Fdlzmod-update/x.tar", "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/REC_0004/track_1.wav",
    "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/a%00.wav", "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/%E0%A4%A",
    "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/REC_0003.wav.unfinished", "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/x.wav.unfinished.",
    "/dlzmod-rec/hd/DLZ_Creator_XS_Recordings/a.wav", "/dlzmod-rec/constructor/DLZ_Creator_XS_Recordings/a.wav",
    "/dlzmod-rec//DLZ_Creator_XS_Recordings/a.wav", "/x/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/a.wav", "", undefined]) {
    assert.strictEqual(recFile(p, roots), null, String(p));
  }
});
test("recordings: the list has each mounted medium's recordings, newest first, nothing else", async () => {
  const { sd } = recMedia();
  const list = plain(await recList([sd, "-"], false));
  assert.strictEqual(list.recording, false);
  assert.deepStrictEqual(list.media.map((m) => m.medium), ["sd"], "no stick: not listed");
  assert.deepStrictEqual(list.media[0].files.map((f) => [f.dir, f.name, f.size]), [
    ["DLZ_Creator_XS_Recordings", "REC_0002_owl.wav", 8], ["DLZ_Creator_XS_Recordings", "Band take.wav", 2],
    ["DLZ_Creator_XS_Recordings", "REC_0001_otter.wav", 4]]);
  assert.strictEqual(list.media[0].files[0].time, Date.UTC(2026, 9, 1) + 3 * 60000);
  const both = plain(await recList([sd, path.join(sd, "nothing-here")], true));
  assert.strictEqual(both.recording, true);
  assert.deepStrictEqual(both.media.map((m) => [m.medium, m.files.length]), [["sd", 3], ["usb", 0]], "a stick without recordings");
  assert.deepStrictEqual(plain(await recList(["-", "-"], false)), { recording: false, media: [] });
});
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
test("recordings: HTTP: the list, a download, and nothing while the mixer records", async () => {
  const { sd, dir } = recMedia();
  const roots = [sd, "-"];
  assert.strictEqual(recCall({}, roots, "/app.js"), "next", "other paths: on to the rest");
  assert.strictEqual(recCall({}, roots, "/dlzmod-recx"), "next");
  const list = await recCall({}, roots, "/dlzmod-rec");
  assert.strictEqual(list.status, 200);
  assert.match(list.headers["Content-Type"], /^application\/json/);
  assert.strictEqual(list.headers["Cache-Control"], "no-store");
  assert.deepStrictEqual(JSON.parse(list.body).media[0].files.map((f) => f.name), ["REC_0002_owl.wav", "Band take.wav",
    "REC_0001_otter.wav"]);
  const dl = await recCall({}, roots, "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/Band%20take.wav");
  assert.deepStrictEqual([dl.sent.file, dl.sent.name], [sd + "/DLZ_Creator_XS_Recordings/Band take.wav", "Band take.wav"]);
  assert.ok(fs.existsSync(dl.sent.file), "the file itself: " + path.relative(dir, dl.sent.file));
  dl.destroy();
  for (const p of ["/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/REC_0004", "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/gone.wav",
    "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/REC_0003_yak.wav.unfinished", "/dlzmod-rec/usb/DLZ_Creator_XS_Recordings/a.wav",
    "/dlzmod-rec/sd/notes.txt"]) {
    assert.strictEqual((await recCall({}, roots, p)).status, 404, p);
  }
  assert.strictEqual((await recCall({}, roots, "/dlzmod-rec", "POST")).status, 405, "read only");
  assert.strictEqual((await recCall({}, roots, "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/x.wav", "DELETE")).status, 405);
  // recording: the list says so, a download waits
  assert.strictEqual(JSON.parse((await recCall({ recState: 1 }, roots, "/dlzmod-rec")).body).recording, true);
  const busy = await recCall({ hw_rec: 1 }, roots, "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/Band%20take.wav");
  assert.strictEqual(busy.status, 503);
  assert.strictEqual(busy.headers["Retry-After"], "30");
  assert.strictEqual(busy.sent, undefined, "nothing read");
});
test("recordings: a linked recordings folder or file (an ext4 stick) is neither listed nor served", async () => {
  const system = fs.mkdtempSync(path.join(os.tmpdir(), "dlzrec-system-"));
  fs.writeFileSync(path.join(system, "shadow"), "secret");
  const stick = fs.mkdtempSync(path.join(os.tmpdir(), "dlzrec-usb-"));
  // a junction needs no rights on Windows; Linux makes a plain symlink of it
  fs.symlinkSync(system, path.join(stick, "DLZ_Creator_XS_Recordings"), "junction");
  const roots = ["-", stick];
  assert.deepStrictEqual(plain(await recList(roots, false)).media, [{ medium: "usb", files: [] }]);
  assert.strictEqual((await recCall({}, roots, "/dlzmod-rec/usb/DLZ_Creator_XS_Recordings/shadow")).status, 404);
  // a linked file in a real recordings folder (file links need rights on Windows: only where they can be made)
  const { sd, dir } = recMedia();
  let linked = true;
  try {
    fs.symlinkSync(path.join(system, "shadow"), path.join(dir, "notes.wav"), "file");
  } catch (e) {
    linked = false;
  }
  if (linked) {
    assert.ok(!plain(await recList([sd, "-"], false)).media[0].files.some((f) => f.name === "notes.wav"));
    assert.strictEqual((await recCall({}, [sd, "-"], "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/notes.wav")).status, 404);
  }
});
test("recordings: HTTP: a running download is cut off when the mixer starts recording", async () => {
  const { sd } = recMedia();
  const keys = {};
  const dl = await recCall(keys, [sd, "-"], "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/REC_0001_otter.wav");
  assert.ok(dl.sent, "downloading");
  await tick(1100);
  assert.ok(!dl.destroyed, "not while nothing records");
  keys["sample.rec.file"] = "sd:/Recorded_Samples/x.wav";
  await tick(1100);
  assert.ok(dl.destroyed, "cut off");
  assert.strictEqual(ctx.DLZMOD_recWatchState.timer, null, "no download left: no more checking");
  dl.cb(Object.assign(new Error("aborted"), { code: "ECONNABORTED" }));
});
test("recordings: HTTP: nothing read while a recording file is being finished (wavfinalizer)", async () => {
  const { sd } = recMedia();
  ctx.DLZMOD_media().finalizing = 1;
  try {
    assert.strictEqual((await recCall({}, [sd, "-"], "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/Band%20take.wav")).status, 503);
    assert.strictEqual(JSON.parse((await recCall({}, [sd, "-"], "/dlzmod-rec")).body).recording, true);
  } finally {
    ctx.DLZMOD_media().finalizing = 0;
  }
  const after = await recCall({}, [sd, "-"], "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/Band%20take.wav");
  assert.ok(after.sent, "after it: downloads");
  after.destroy();
});
test("recordings: HTTP: a client gone during the checks is not kept; errors end the answer, never the server", async () => {
  const { sd } = recMedia();
  ctx.getDataKey = () => undefined;
  // gone while the folder and file were checked; first a client still there, the same wait: it
  // reaches the download, so the wait is long enough to show the one gone does not
  const get = (socket) => {
    const r = recRes();
    recHttp(() => [sd, "-"])({ path: "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/Band%20take.wav", method: "GET", socket }, r,
      () => {});
    return r;
  };
  const still = get({ destroyed: false });
  const res = get({ destroyed: true });
  await tick(100);
  assert.ok(still.sent, "control: a client still there downloads within the wait");
  still.destroy();
  assert.strictEqual(res.sent, undefined, "no download started");
  assert.ok(!(ctx.DLZMOD_recWatchState.running || new Set()).has(res), "not watched");
  // a read error halfway (headers sent): the connection is ended, not left hanging
  const dl = await recCall({}, [sd, "-"], "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/Band%20take.wav");
  dl.headersSent = true;
  dl.cb(Object.assign(new Error("read error"), { code: "EIO" }));
  assert.ok(dl.destroyed, "ended");
  assert.strictEqual(ctx.DLZMOD_recWatchState.timer, null, "and no longer watched");
  // a throw where none is expected: a 500, no unhandled rejection
  const bad = recRes();
  bad.download = () => {
    throw new Error("boom");
  };
  recHttp(() => [sd, "-"])({ path: "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/Band%20take.wav", method: "GET" }, bad, () => {});
  assert.strictEqual((await bad.done).status, 500);
  bad.destroy();
});
test("recordings: file lists again for every client after a change, one message for close calls, never a throw", async () => {
  const sent = [];
  const bus = { send: (m) => sent.push(plain(m)) };
  ctx.DLZMOD_dirsChanged(bus);
  ctx.DLZMOD_dirsChanged(bus);
  await tick(20);
  assert.deepStrictEqual(sent, [{ cmd: "UPDATE_DIRS", id: 0, args: {} }], "two at once: one message");
  ctx.DLZMOD_dirsChanged(bus, 80);
  await tick(30);
  assert.strictEqual(sent.length, 1, "after a recording: not yet");
  await tick(80);
  assert.strictEqual(sent.length, 2, "then");
  // a delete just after a recording stop: one message, at the recording's later time
  ctx.DLZMOD_dirsChanged(bus, 80);
  ctx.DLZMOD_dirsChanged(bus);
  await tick(30);
  assert.strictEqual(sent.length, 2, "not before the recording has its final name");
  await tick(80);
  assert.strictEqual(sent.length, 3, "one message for both");
  // a failing send: tried, nothing thrown
  let tried = 0;
  ctx.DLZMOD_dirsChanged({ send() {
    tried++;
    throw new Error("socket gone");
  } });
  await tick(20);
  assert.strictEqual(tried, 1, "the send was tried");
  assert.strictEqual(ctx.DLZMOD_dirsState.timer, null, "and its throw stayed inside");
  // a call from before the server ran (no broadcaster), then one with it: the message reaches it
  ctx.DLZMOD_dirsState.bus = undefined;
  const late = [];
  ctx.DLZMOD_dirsChanged(null, 40);
  ctx.DLZMOD_dirsChanged({ send: (m) => late.push(plain(m)) });
  await tick(70);
  assert.deepStrictEqual(late, [{ cmd: "UPDATE_DIRS", id: 0, args: {} }], "the later call's broadcaster");
  // never a broadcaster: nothing sent, nothing thrown
  ctx.DLZMOD_dirsState.bus = undefined;
  ctx.DLZMOD_dirsChanged(null);
  await tick(20);
  assert.strictEqual(ctx.DLZMOD_dirsState.timer, null);
});
test("recordings: wavfinalizer that fails to start leaves no busy count behind", async () => {
  ctx.DLZMOD_media().finalizing = 0;
  // a NUL in a name makes execFile throw at once (ERR_INVALID_ARG_VALUE), before any callback
  await assert.rejects(ctx.DLZMOD_wavfinalize("/tmp/a\0.wav.unfinished", "/tmp/a.wav"));
  assert.strictEqual(ctx.DLZMOD_media().finalizing, 0, "downloads are not refused for good");
  assert.ok(!ctx.DLZMOD_recNoRead(), "not busy");
});
test("recordings: HTTP: a paired device reaches them, others do not", () => {
  pairIn("rec");
  pairSet(true);
  for (const p of ["/dlzmod-rec", "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/REC_0001.wav"]) {
    assert.strictEqual(gate(httpReq("192.168.1.50", p)).status, 403, "not paired: " + p);
  }
  const token = pairOne();
  const asPaired = (p) => gate(httpReq("192.168.1.50", p, { headers: { cookie: cookie(token) } }));
  for (const p of ["/dlzmod-rec", "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/REC_0001.wav",
    "/dlzmod-rec/sd/DLZ_Creator_XS_Recordings/Band%20take.wav"]) {
    assert.strictEqual(asPaired(p), "next", p);
  }
  for (const p of ["/dlzmod-rec/", "/dlzmod-rec/sd/../../srv_data.json", "/dlzmod-rec/sd/%2e%2e/x", "/dlzmod-recx"]) {
    const r = asPaired(p);
    assert.ok(r !== "next" && r.status >= 400, p);
  }
  pairSet(false);
  assert.strictEqual(gate(httpReq("192.168.1.50", "/dlzmod-rec", { headers: { cookie: cookie(token) } })).status, 403, "off");
});

// #114: a mod update sent from a computer (DLZMOD_updateUpload). The SD card's medium in a temp
// folder, its remount stubbed, the mount table a file listing it as a writable FAT medium; up: {root,
// state, mounts, remounts}
const SIG = Buffer.alloc(64, 7);
const PKG = Buffer.from("x".repeat(300));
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
// a request whose body comes in chunks; fail: an error after them (the computer went away); wait: ms
// before the end, or before the chunks in late
const upReq = (chunks, o = {}) => {
  const body = Buffer.concat(chunks.concat(o.late || []));
  const r = require("stream").Readable.from((async function* () {
    for (const c of chunks) yield c;
    if (o.wait) await new Promise((resolve) => setTimeout(resolve, o.wait));
    for (const c of o.late || []) yield c;
    if (o.fail) throw new Error("aborted");
  })(), { objectMode: false });
  return Object.assign(r, { socket: { remoteAddress: o.address || "192.168.1.50" }, path: o.path || "/dlzmod-update-upload",
    method: o.method || "POST", headers: Object.assign({ host: HOST, origin: "http://" + HOST,
      "x-dlzmod-name": "dlzmod-v0.2.0.tar", "content-length": String(o.len === undefined ? body.length : o.len) }, o.headers || {}) });
};
// the answer, or (status 0) none once the upload has stopped: a computer that went away gets none
const upCall = (up, req) => {
  const res = recRes();
  let next = false;
  ctx.DLZMOD_updateUpload(() => up.root, up.state, up.mounts)(req, res, () => (next = true));
  if (next) return "next";
  const idle = (async () => {
    do await tick(5); while (ctx.DLZMOD_updateWrite.running);
    await tick(50);
    return res;
  })();
  return Promise.race([res.done, idle]).then(async (r) => {
    // the handler's last step (running off, read-only later) runs just after the answer
    await tick(20);
    clearTimeout(ctx.DLZMOD_media().timer);
    return r;
  });
};
const ls = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);
test("update upload: the names the drop-in update takes", () => {
  for (const n of ["dlzmod-v0.2.0.tar", "dlzmod-v0.2.0-dev+3.g1a2b3c.tar", "dlzmod-v10.0.1_rc1.tar"]) assert.ok(ctx.DLZMOD_uploadName(n), n);
  for (const n of ["dlzmod-v0.2.0 (1).tar", "dlzmod-v0.2.0.TAR", "DLZMOD-v0.2.0.tar", "dlzmod-.tar", "dlzmod-..tar",
    "dlzmod-a..b.tar", "dlzmod-../x.tar", "dlzmod-a/b.tar", "dlzmod-v0.2.0.tar.sig", "x.tar", "dlzmod-a\0.tar",
    "dlzmod-" + "a".repeat(82) + ".tar", ""]) {
    assert.ok(!ctx.DLZMOD_uploadName(n), JSON.stringify(n));
  }
});
test("update upload: each file synced again under its new name, the signature before the package is renamed", async () => {
  // FAT's rename writes the new entry with size 0 until the file's inode is written back: without
  // these syncs a power cut after the answer left a 0-byte package (tests/upload.sh, case D)
  const up = upMedia();
  const fsp = fs.promises;
  const { rename, open } = fsp;
  const steps = [];
  fsp.rename = async (a, b) => (steps.push("rename " + path.basename(b)), rename(a, b));
  fsp.open = async (f, flags, ...a) => {
    const fh = await open(f, flags, ...a);
    const sync = fh.sync.bind(fh);
    return Object.assign(fh, { sync: () => (steps.push("sync " + path.basename(f)), sync()) });
  };
  try {
    assert.strictEqual((await upCall(up, upReq([SIG, PKG]))).status, 200);
  } finally {
    Object.assign(fsp, { rename, open });
  }
  assert.deepStrictEqual(steps.slice(-4), ["rename dlzmod-v0.2.0.tar.sig", "sync dlzmod-v0.2.0.tar.sig",
    "rename dlzmod-v0.2.0.tar", "sync dlzmod-v0.2.0.tar"]);
  assert.deepStrictEqual(steps.slice(0, 2), ["sync .dlzmod-upload.tar.part", "sync .dlzmod-upload.sig.part"],
    "both temp files synced before anything is replaced");
});
test("update upload: both files in place, older update files replaced, other files and folders left alone", async () => {
  const up = upMedia();
  fs.mkdirSync(up.dir);
  for (const f of ["dlzmod-v0.1.0.tar", "dlzmod-v0.1.0.tar.sig", "dlzmod-v0.1.5.tar.sig", "readme.txt"]) fs.writeFileSync(path.join(up.dir, f), "old");
  fs.mkdirSync(path.join(up.dir, "previous"));
  fs.writeFileSync(path.join(up.dir, ".dlzmod-upload.tar.part"), "left by a power cut");
  // the 64-byte signature split over chunks
  const res = await upCall(up, upReq([SIG.subarray(0, 40), Buffer.concat([SIG.subarray(40), PKG.subarray(0, 100)]), PKG.subarray(100)]));
  assert.strictEqual(res.status, 200, res.body);
  assert.match(res.body, /^dlzmod-v0\.2\.0\.tar is on the mixer's card\.\nTap Install on the mixer's screen, then switch/);
  assert.deepStrictEqual(ls(up.dir), ["dlzmod-v0.2.0.tar", "dlzmod-v0.2.0.tar.sig", "previous", "readme.txt"]);
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.2.0.tar")).equals(PKG), "the package");
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.2.0.tar.sig")).equals(SIG), "its signature");
  assert.deepStrictEqual(up.remounts, [["/usr/bin/mount", "-o", "remount,rw", up.root]], "the medium writable first");
  assert.ok(!ctx.DLZMOD_updateWrite.running, "the next one may come");
  // the folder made when missing; the same name again replaces it
  const up2 = upMedia();
  assert.strictEqual((await upCall(up2, upReq([SIG, PKG]))).status, 200);
  assert.strictEqual((await upCall(up2, upReq([SIG, Buffer.from("new")]))).status, 200);
  assert.deepStrictEqual(ls(up2.dir), ["dlzmod-v0.2.0.tar", "dlzmod-v0.2.0.tar.sig"]);
  assert.strictEqual(fs.readFileSync(path.join(up2.dir, "dlzmod-v0.2.0.tar"), "utf8"), "new");
});
test("update upload: the medium must be in the mount table as a writable FAT one", () => {
  const t = "/dev/mmcblk0p1 / ext4 rw 0 0\n/dev/mmcblk0p2 /tmp/mnt/mmcblk0p2 vfat rw,relatime 0 0\n" +
    "/dev/sda1 /tmp/mnt/my\\040stick vfat rw 0 0\n/dev/sdb1 /tmp/mnt/sdb1 vfat ro,relatime 0 0\ntmpfs /tmp tmpfs rw 0 0\n";
  assert.ok(ctx.DLZMOD_uploadMounted(t, "/tmp/mnt/mmcblk0p2"));
  assert.ok(ctx.DLZMOD_uploadMounted(t, "/tmp/mnt/my stick"), "octal escapes");
  for (const r of ["/tmp/mnt/sdb1", "/tmp", "/", "/tmp/mnt/mmcblk0p", "/tmp/mnt/mmcblk0p2/", "/tmp/mnt/gone", ""]) {
    assert.ok(!ctx.DLZMOD_uploadMounted(t, r), r);
  }
});
test("update upload: refused before anything is written, with a text for the browser", async () => {
  const cases = [
    [{ method: "GET" }, 405, /^$/], [{ method: "PUT" }, 405, /^$/],
    [{ headers: { origin: "http://evil.example" } }, 403, /^Only from the mixer's own page/],
    [{ headers: { "x-dlzmod-name": "dlzmod-v0.2.0 (1).tar" } }, 400, /not a mod update/],
    [{ headers: { "x-dlzmod-name": undefined } }, 400, /not a mod update/],
    [{ len: "" }, 411, /^$/], [{ len: "12abc" }, 411, /^$/], [{ len: "-5" }, 411, /^$/],
    [{ len: 64 }, 413, /too big/], [{ len: 64 + 64 * 1024 * 1024 + 1 }, 413, /too big/],
  ];
  for (const [o, status, text] of cases) {
    const up = upMedia();
    const req = upReq([SIG, PKG], o);
    const res = await upCall(up, req);
    assert.strictEqual(res.status, status, JSON.stringify(o));
    assert.match(res.body, text, JSON.stringify(o));
    assert.strictEqual(res.headers.Connection, "close", "not an upload of the page's: the connection ends");
    assert.deepStrictEqual(up.remounts, [], "the medium not touched: " + JSON.stringify(o));
    assert.deepStrictEqual(ls(up.root), []);
  }
  // a well-formed upload refused: answered once its body has come in (a browser still sending when
  // the connection closes shows a network error), the connection kept
  const drained = (res, req, what) => {
    assert.strictEqual(res.headers.Connection, undefined, what + ": the connection kept");
    assert.ok(req.readableEnded && !req.errored, what + ": the body read to its end first");
  };
  const up = upMedia();
  ctx.getDataKey = (k) => (k === "hw_rec" ? 1 : undefined);
  const recReq = upReq([SIG], { wait: 50, late: [PKG] });
  const rec = await upCall(up, recReq);
  assert.match(rec.body, /busy with a recording/);
  drained(rec, recReq, "recording");
  ctx.getDataKey = () => undefined;
  fs.writeFileSync(path.join(up.state, "inprogress"), "abc\n");
  const inReq = upReq([SIG, PKG]);
  const r = await upCall(up, inReq);
  assert.strictEqual(r.status, 409);
  assert.match(r.body, /last update did not finish/);
  drained(r, inReq, "unfinished try");
  fs.writeFileSync(path.join(up.state, "inprogress"), "");
  ctx.DLZMOD_updateWrite.running = true;
  try {
    const busyReq = upReq([SIG, PKG]);
    const busy = await Promise.race([new Promise((resolve) => {
      const res = recRes();
      ctx.DLZMOD_updateUpload(() => up.root, up.state, up.mounts)(busyReq, res, () => {});
      res.done.then(resolve);
    }), tick(2000)]);
    assert.match(busy.body, /Another update is being sent/);
    drained(busy, busyReq, "another upload");
  } finally {
    ctx.DLZMOD_updateWrite.running = false;
  }
  const noneReq = upReq([SIG, PKG]);
  const none = await upCall(Object.assign(upMedia(), { root: "-" }), noneReq);
  assert.strictEqual(none.status, 503);
  drained(none, noneReq, "no SD medium");
  // a medium not (or not writable) in the mount table: refused after the remount, nothing written
  for (const table of ["", "/dev/mmcblk0p2 " + up.root.replace(/ /g, "\\040") + " vfat ro,relatime 0 0\n"]) {
    const gone = upMedia();
    fs.writeFileSync(gone.mounts, table);
    const g = await upCall(gone, upReq([SIG, PKG]));
    assert.strictEqual(g.status, 500, JSON.stringify(table));
    assert.match(g.body, /could not store the update\. Nothing was kept/);
    assert.strictEqual(gone.remounts.length, 1, "asked to be writable first");
    assert.deepStrictEqual(ls(gone.root), [], "no folder made");
  }
  assert.deepStrictEqual(up.remounts, [], "an empty inprogress is no unfinished try, but nothing was sent yet");
  assert.strictEqual(upCall(up, upReq([SIG, PKG], { path: "/dlzmod-update-uploadx" })), "next", "other paths: on");
  assert.strictEqual(upCall(up, upReq([SIG, PKG], { path: "/dlzmod-rec" })), "next");
  // the mixer itself: no Origin check (its own page has none to give here); an empty inprogress goes ahead
  const local = await upCall(up, upReq([SIG, PKG], { address: "127.0.0.1", headers: { origin: "http://evil.example" } }));
  assert.strictEqual(local.status, 200, local.body);
});
test("update upload: the mixer's screen asks Install right after it (#207), for exactly these two files", async () => {
  const record = (tar, sig) => require("crypto").createHash("sha256").update(Buffer.concat([tar, sig])).digest("hex");
  const sum = record(PKG, SIG);
  ctx.DLZMOD_noteState.screen = null;   // (earlier tests' screens)
  try {
    const up = upMedia();
    // the screen has loaded (GUI_LOADED) and gets the question; a paired device's load is not the screen
    const screen = [];
    ctx.DLZMOD_updateNoteSend(sendTo(screen), up.state, path.join(up.state, "no-card-note"));
    ctx.DLZMOD_updateNoteSend(remoteTo([]), up.state, path.join(up.state, "no-card-note"));
    screen.length = 0;
    // the question about the update files the upload replaces, and an Install for another file
    fs.writeFileSync(path.join(up.state, "pending"), "a".repeat(64) + " v0.1.0\n");
    fs.writeFileSync(path.join(up.state, "approved"), "b".repeat(64) + "\n");
    const res = await upCall(up, upReq([SIG.subarray(0, 10), Buffer.concat([SIG.subarray(10), PKG.subarray(0, 7)]), PKG.subarray(7)],
      { headers: { "x-dlzmod-name": "dlzmod-v0.5.0-dev-fa646fa.tar" } }));
    assert.strictEqual(res.status, 200, res.body);
    assert.strictEqual(res.body, "dlzmod-v0.5.0-dev-fa646fa.tar is on the mixer's card.\n" +
      "Tap Install on the mixer's screen, then switch the mixer off and on.");
    // dlzmod-update: SUM=$(cat "$PKG" "$SIGF" | sha256sum); the version named as the updater names it
    assert.strictEqual(fs.readFileSync(path.join(up.state, "pending"), "utf8"), sum + " v0.5.0 (dev-fa646fa)\n");
    assert.strictEqual(fs.readFileSync(path.join(up.state, "approved"), "utf8"), "b".repeat(64) + "\n", "not approved by the upload");
    const ask = { sum: sum, version: "v0.5.0 (dev-fa646fa)", approved: false };
    assert.deepStrictEqual(screen.map((m) => m.cmd), ["DLZMOD_UPDATE_STATUS", "DLZMOD_UPDATE_ASK"]);
    assert.deepStrictEqual(screen[0].data.pending, ask);
    assert.deepStrictEqual(screen[1].data, ask);
    // an Install tapped on the old question is refused; Install on this one approves exactly these files
    const s = [];
    ctx.DLZMOD_updateApprove({ sum: "a".repeat(64) }, sendTo(s), up.state);
    assert.strictEqual(fs.readFileSync(path.join(up.state, "approved"), "utf8"), "b".repeat(64) + "\n");
    ctx.DLZMOD_updateApprove({ sum: sum }, sendTo(s), up.state);
    assert.strictEqual(fs.readFileSync(path.join(up.state, "approved"), "utf8"), sum + "\n");
    assert.deepStrictEqual(ls(up.state).filter((f) => f !== "mounts"), ["approved", "pending"], "no temp file left");
    // no screen up (or one that went away): the question is saved, the screen asks when it loads
    const none = upMedia();
    ctx.DLZMOD_noteState.screen = () => {
      throw new Error("gone");
    };
    assert.strictEqual((await upCall(none, upReq([SIG, PKG]))).status, 200);
    assert.strictEqual(fs.readFileSync(path.join(none.state, "pending"), "utf8"), sum + " v0.2.0\n");
    const later = [];
    ctx.DLZMOD_updateNoteSend(sendTo(later), none.state, path.join(none.state, "no-card-note"));
    assert.deepStrictEqual(later.find((m) => m.cmd === "DLZMOD_UPDATE_ASK").data, { sum: sum, version: "v0.2.0", approved: false });
    // a state folder that is not there yet is made (a card that never had an update)
    const fresh = upMedia();
    const deeper = path.join(fresh.state, "lib", "dlzmod-update");
    assert.strictEqual((await upCall(Object.assign({}, fresh, { state: deeper }), upReq([SIG, PKG]))).status, 200);
    assert.strictEqual(fs.readFileSync(path.join(deeper, "pending"), "utf8"), sum + " v0.2.0\n");
    // the question cannot be saved (the state folder is a file): the files are in place, the start asks
    const broken = upMedia();
    const stateFile = path.join(broken.state, "not-a-folder");
    fs.writeFileSync(stateFile, "");
    const r2 = await upCall(Object.assign({}, broken, { state: stateFile }), upReq([SIG, PKG]));
    assert.strictEqual(r2.status, 200);
    assert.match(r2.body, /\nSwitch the mixer off and on:\nits screen then asks whether to install it\.$/);
    assert.deepStrictEqual(ls(broken.dir), ["dlzmod-v0.2.0.tar", "dlzmod-v0.2.0.tar.sig"]);
    // these very files failed before: the updater never tries them again, so no question that would
    // install nothing (dlzmod-update: "failed before, not tried again")
    const failedUp = upMedia();
    fs.writeFileSync(path.join(failedUp.state, "failed"), sum + "\n");
    const failedScreen = [];
    ctx.DLZMOD_noteState.screen = local((m) => failedScreen.push(plain(m)));
    const r3 = await upCall(failedUp, upReq([SIG, PKG]));
    assert.strictEqual(r3.status, 200);
    assert.match(r3.body, /\nThis same update failed on this mixer before\nand is not tried again: see dlzmod-logs on the card\.$/);
    assert.ok(!fs.existsSync(path.join(failedUp.state, "pending")));
    assert.deepStrictEqual(failedScreen, []);
    // another file than the one that failed is asked about
    fs.writeFileSync(path.join(failedUp.state, "failed"), "c".repeat(64) + "\n");
    assert.match((await upCall(failedUp, upReq([SIG, PKG]))).body, /Tap Install on the mixer's screen/);
    // an upload that did not finish asks nothing and leaves the question as it was
    const cutUp = upMedia();
    fs.writeFileSync(path.join(cutUp.state, "pending"), "a".repeat(64) + " v0.1.0\n");
    const cutScreen = [];
    ctx.DLZMOD_noteState.screen = local((m) => cutScreen.push(plain(m)));
    assert.strictEqual((await upCall(cutUp, upReq([SIG, PKG.subarray(0, 10)], { len: 64 + PKG.length }))).status, 500);
    assert.strictEqual(fs.readFileSync(path.join(cutUp.state, "pending"), "utf8"), "a".repeat(64) + " v0.1.0\n");
    assert.deepStrictEqual(cutScreen, []);
  } finally {
    ctx.DLZMOD_noteState.screen = null;
  }
});
test("update upload: after evolve-node restarts alone the screen's connection is the screen, no GUI_LOADED (#343)", async () => {
  const { EventEmitter } = require("events");
  const sum = require("crypto").createHash("sha256").update(Buffer.concat([PKG, SIG])).digest("hex");
  ctx.DLZMOD_noteState.screen = null;
  try {
    // a connection that is not from the mixer itself is never the screen
    const phone = [];
    assert.strictEqual(ctx.DLZMOD_screenConnect(remoteTo(phone), new EventEmitter()), false);
    assert.strictEqual(ctx.DLZMOD_noteState.screen, null);
    assert.strictEqual(ctx.DLZMOD_screenConnect(null, null), false);
    // nothing connected yet: the question is saved, the phone is told the screen cannot be asked
    const up = upMedia();
    const none = await upCall(up, upReq([SIG, PKG]));
    assert.strictEqual(none.status, 200, none.body);
    assert.ok(none.body.endsWith("\nThe mixer's screen is not connected right now.\nSwitch the mixer off and on: its screen then asks whether to install it."), none.body);
    assert.ok(!/Tap Install/.test(none.body));
    assert.strictEqual(fs.readFileSync(path.join(up.state, "pending"), "utf8"), sum + " v0.2.0\n");
    // the screen's connection after the restart (no GUI_LOADED): it gets the question
    const screen = [];
    const sock = new EventEmitter();
    assert.strictEqual(ctx.DLZMOD_screenConnect(sendTo(screen), sock), true);
    const up2 = upMedia();
    const res = await upCall(up2, upReq([SIG, PKG]));
    assert.ok(res.body.endsWith("Tap Install on the mixer's screen, then switch the mixer off and on."), res.body);
    // the release state on connect (the update dot), then the question
    assert.deepStrictEqual(screen.map((m) => m.cmd), ["DLZMOD_RELEASE_STATE", "DLZMOD_UPDATE_STATUS", "DLZMOD_UPDATE_ASK"]);
    assert.strictEqual(screen[2].data.sum, sum);
    // another local client for a moment (a tool over SSH): while open it is the newest; its close
    // hands back to the screen, still connected
    const sock2 = new EventEmitter();
    const send2 = sendTo([]);
    ctx.DLZMOD_screenConnect(send2, sock2);
    assert.strictEqual(ctx.DLZMOD_noteState.screen, send2);
    sock2.emit("close");
    assert.ok(ctx.DLZMOD_noteState.screen, "the screen is not lost");
    screen.length = 0;
    assert.strictEqual(ctx.DLZMOD_uploadAsk(up2.state, sum, "dlzmod-v0.2.0.tar"), "asked");
    assert.deepStrictEqual(screen.map((m) => m.cmd), ["DLZMOD_UPDATE_STATUS", "DLZMOD_UPDATE_ASK"], "the question on the screen's own connection");
    // a newer connection is not unset by the older one's close; the last close leaves no screen
    const sock3 = new EventEmitter();
    const send3 = sendTo([]);
    ctx.DLZMOD_screenConnect(send3, sock3);
    sock.emit("close");
    assert.strictEqual(ctx.DLZMOD_noteState.screen, send3, "the older connection's close leaves the newer");
    sock3.emit("close");
    assert.strictEqual(ctx.DLZMOD_noteState.screen, null);
    assert.strictEqual(ctx.DLZMOD_uploadAsk(up2.state, sum, "dlzmod-v0.2.0.tar"), "noscreen");
    // a screen that throws (also on its release state at connect) is dropped and reported the same way
    const sock4 = new EventEmitter();
    assert.strictEqual(ctx.DLZMOD_screenConnect(local(() => {
      throw new Error("gone");
    }), sock4), true);
    assert.strictEqual(ctx.DLZMOD_uploadAsk(up2.state, sum, "dlzmod-v0.2.0.tar"), "noscreen");
    assert.strictEqual(ctx.DLZMOD_noteState.screen, null);
    sock4.emit("close");
    assert.strictEqual(ctx.DLZMOD_screenLive.length, 0, "every closed connection gone from the list");
    // GUI_LOADED still takes the screen as before
    ctx.DLZMOD_updateNoteSend(sendTo([]), up2.state, path.join(up2.state, "no-card-note"));
    assert.ok(ctx.DLZMOD_noteState.screen);
  } finally {
    ctx.DLZMOD_noteState.screen = null;
    ctx.DLZMOD_screenLive = [];
  }
});
test("release: the update dot follows the network after the screen reconnected alone (#343)", async () => {
  ctx.DLZMOD_noteState.screen = null;
  const { EventEmitter } = require("events");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzroute-"));
  const file = path.join(dir, "route");
  const HEAD = "Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n";
  const LAN = "eth0\t0001A8C0\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0\n";
  fs.writeFileSync(file, HEAD + LAN);
  ctx.DLZMOD_relState.routeFile = file;
  try {
    ctx.DLZMOD_relState.told = undefined;
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "", "no screen yet");
    const screen = [];
    // its connection alone tells it the release state (no GUI_LOADED, no release check offline)
    ctx.DLZMOD_screenConnect(sendTo(screen), new EventEmitter());
    assert.strictEqual(relLast(screen).online, false);
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "same");
    fs.writeFileSync(file, HEAD + "eth0\t00000000\t0101A8C0\t0003\t0\t0\t0\t00000000\t0\t0\t0\n");
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "sent");
    assert.strictEqual(relLast(screen).online, true);
  } finally {
    ctx.DLZMOD_noteState.screen = null;
    ctx.DLZMOD_screenLive = [];
    ctx.DLZMOD_relState.routeFile = "";
    ctx.DLZMOD_relState.told = undefined;
  }
});
test("update upload: the version for the question from the package's name, as the updater names it", () => {
  for (const [name, label] of [["dlzmod-v0.5.0.tar", "v0.5.0"], ["dlzmod-v0.5.0-dev-fa646fa.tar", "v0.5.0 (dev-fa646fa)"],
    ["dlzmod-v10.0.1_rc1.tar", "v10.0.1_rc1"], ["dlzmod-test+3.tar", "test+3"], ["dlzmod-" + "a".repeat(80) + ".tar", "a".repeat(60)]]) {
    assert.strictEqual(ctx.DLZMOD_uploadLabel(name), label, name);
  }
});
// #55: Check for Updates / Download Update (DLZMOD_release). GitHub stubbed: DLZMOD_relGet answers
// from a table of addresses (a response: a stream with statusCode and headers); the card's version
// in the state folder
const REL_SIG = Buffer.alloc(64, 9);
const REL_TAR = Buffer.from("t".repeat(500));
const REL_DL = "https://github.com/Oulsen/DLZ-Creator-Modded/releases/download/";
const relJson = (tag, o = {}) => JSON.stringify(Object.assign({ tag_name: tag, draft: false, prerelease: false,
  body: o.body !== undefined ? o.body : "Recordings can now be **merged**. More in the [notes](https://x).\n\n## New\n\n- one\n- two",
  assets: o.assets || [
    { name: "dlz-installer-" + tag + ".img", size: 9, browser_download_url: REL_DL + tag + "/dlz-installer-" + tag + ".img" },
    { name: "dlzmod-" + tag + ".tar", size: REL_TAR.length, browser_download_url: REL_DL + tag + "/dlzmod-" + tag + ".tar" },
    { name: "dlzmod-" + tag + ".tar.sig", size: 64, browser_download_url: REL_DL + tag + "/dlzmod-" + tag + ".tar.sig" },
  ] }, o.extra || {}));
const relRes = (status, body, headers = {}) => Object.assign(require("stream").Readable.from([Buffer.from(body)]),
  { statusCode: status, headers: Object.assign({ "content-length": String(Buffer.from(body).length) }, headers) });
const relStub = (table) => {
  const asked = [];
  ctx.DLZMOD_relGet = async (url) => {
    asked.push(url);
    const v = table[url];
    if (!v) throw new Error("ENOTFOUND " + url);
    return typeof v === "function" ? v() : v;
  };
  return asked;
};
const API = "https://api.github.com/repos/Oulsen/DLZ-Creator-Modded/releases/latest";
const relGitHub = (tag, o = {}) => ({
  [API]: () => relRes(200, relJson(tag, o)),
  [REL_DL + tag + "/dlzmod-" + tag + ".tar.sig"]: () => relRes(200, o.sig || REL_SIG),
  [REL_DL + tag + "/dlzmod-" + tag + ".tar"]: () => relRes(200, o.tar || REL_TAR, o.tarHeaders || {}),
});
const relMedia = (version = "v0.5.0") => {
  const up = upMedia();
  fs.writeFileSync(path.join(up.state, "version"), version + "\n");
  return up;
};
const relCall = async (args, send, up) => {
  await ctx.DLZMOD_release(args, send, { state: up.state, root: () => up.root, mounts: up.mounts });
  await tick(20);
  clearTimeout(ctx.DLZMOD_media().timer);
};
const relReset = () => {
  ctx.DLZMOD_relState.rel = null;
  ctx.DLZMOD_noteState.screen = null;
  ctx.DLZMOD_updateWrite.running = false;
  ctx.DLZMOD_relState.onlineAt = 0;
};
const relTest = (name, fn) => test(name, async () => {
  const get = ctx.DLZMOD_relGet;
  relReset();
  try {
    await fn();
  } finally {
    ctx.DLZMOD_relGet = get;
    relReset();
    delete ctx.getDataKey;
  }
});
const relLast = (sent) => sent.filter((m) => m.cmd === "DLZMOD_RELEASE_STATE").pop().data;
test("release: versions compared by number; a dev build counts as its version", () => {
  const cmp = ctx.DLZMOD_relCmp;
  assert.strictEqual(cmp("v0.5.1", "v0.5.0"), 1);
  assert.strictEqual(cmp("v0.10.0", "v0.9.9"), 1, "numbers, not text");
  assert.strictEqual(cmp("v0.5.0", "v0.5.0 (dev-fa646fa)"), 0);
  assert.strictEqual(cmp("v0.4.9", "v0.5.0"), -1);
  assert.ok(isNaN(cmp("v0.5.1", "")), "no version on the card");
  assert.ok(isNaN(cmp("latest", "v0.5.0")));
});
test("release: the notes as plain text for the screen, the summary their first sentence", () => {
  const t = ctx.DLZMOD_relText("Recordings can now be **merged**, see [the guide](https://x). Second sentence.\n\n" +
    "## What's new\n\n- One `thing`\n* Two\n\n<img src=x> ![pic](y.png)\n\n\n\nEnd");
  assert.strictEqual(t.summary, "Recordings can now be merged, see the guide.");
  assert.strictEqual(t.notes, "Recordings can now be merged, see the guide. Second sentence.\n\nWhat's new\n\n• One thing\n• Two\n\nEnd");
  assert.strictEqual(ctx.DLZMOD_relText("## Only a heading\n\n- a list").summary, "", "no plain paragraph: no summary");
  const long = ctx.DLZMOD_relText("word ".repeat(80)).summary;
  assert.ok(long.length <= 180 && long.endsWith("…"), long);
  assert.ok(ctx.DLZMOD_relText("x".repeat(30000)).notes.length <= 20000);
});
test("release: only HTTPS to GitHub's own hosts", async () => {
  for (const url of ["http://api.github.com/x", "https://evil.example/x", "https://github.com.evil.example/x", "file:///etc/passwd", "nonsense"]) {
    await assert.rejects(ctx.DLZMOD_relGet(url), /GitHub's addresses|not an address/, url);
  }
});
relTest("release: newer, current, a release without update files, none yet, GitHub busy, no answer", async () => {
  const up = relMedia("v0.5.0 (dev-fa646fa)");
  const s = [];
  relStub(relGitHub("v0.5.1"));
  await relCall({ op: "check" }, sendTo(s), up);
  assert.deepStrictEqual(s.map((m) => m.data.state), ["checking", "newer"]);
  assert.deepStrictEqual(relLast(s), { state: "newer", installed: "v0.5.0 (dev-fa646fa)", version: "v0.5.1", size: REL_TAR.length,
    summary: "Recordings can now be merged.", notes: "Recordings can now be merged. More in the notes.\n\nNew\n\n• one\n• two",
    error: "", online: true, run: ctx.DLZMOD_relState.run });
  assert.ok(!("tarUrl" in relLast(s)), "the addresses stay on the mixer");
  assert.ok(typeof relLast(s).run === "number" && relLast(s).run === ctx.DLZMOD_relPublic().run, "one run mark per server");
  relStub(relGitHub("v0.5.0"));
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "newer", "a dev build of v0.5.0 is offered release v0.5.0");
  fs.writeFileSync(path.join(up.state, "installed"), "v0.5.0\n");
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "current", "release v0.5.0 installed");
  relStub(relGitHub("v0.4.0"));
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "current", "an older release is never offered");
  relStub(relGitHub("v0.6.0", { assets: [{ name: "dlz-installer-v0.6.0.img", size: 9, browser_download_url: REL_DL + "v0.6.0/x.img" }] }));
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "full", "only an installer image: a full install");
  // update files that are not the release's own (another address, another size) are not taken
  relStub(relGitHub("v0.6.0", { assets: [
    { name: "dlzmod-v0.6.0.tar", size: 10, browser_download_url: "https://elsewhere.example/dlzmod-v0.6.0.tar" },
    { name: "dlzmod-v0.6.0.tar.sig", size: 64, browser_download_url: REL_DL + "v0.6.0/dlzmod-v0.6.0.tar.sig" }] }));
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "full");
  relStub({ [API]: () => relRes(404, "{}") });
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "none");
  relStub({ [API]: () => relRes(403, "{}") });
  await relCall({ op: "check" }, sendTo(s), up);
  assert.deepStrictEqual([relLast(s).state, relLast(s).error], ["error", "GitHub asks to wait (too many checks from this network)"]);
  relStub({});
  await relCall({ op: "check" }, sendTo(s), up);
  assert.deepStrictEqual([relLast(s).state, relLast(s).error], ["error", "No answer from GitHub. Is the mixer online?"]);
  relStub({ [API]: () => relRes(200, relJson("main")) });
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "error", "a tag that is no version");
});
relTest("release: the page's request number comes back in every state the request causes (#345)", async () => {
  const up = relMedia("v0.5.0");
  relStub(relGitHub("v0.5.1"));
  const s = [];
  await relCall({ op: "check", ref: 7 }, sendTo(s), up);
  assert.deepStrictEqual(s.map((m) => m.data.ref), [7, 7]);
  const t = [];
  await relCall({ op: "check", ref: "x" }, sendTo(t), up);
  assert.ok(t.every((m) => !("ref" in m.data)), "only a number is echoed");
  const u = [];
  await relCall({ op: "check", ref: 8 }, (m) => u.push(m), up);   // not paired: refused, and says so with the ref
  assert.deepStrictEqual(u.map((m) => [m.data.state, m.data.ref]), [["error", 8]]);
});
relTest("release: from the screen and paired devices; the state also goes to the mixer's screen", async () => {
  const up = relMedia();
  relStub(relGitHub("v0.5.1"));
  const screen = [];
  ctx.DLZMOD_updateNoteSend(sendTo(screen), up.state, path.join(up.state, "no-card-note"));
  assert.deepStrictEqual(relLast(screen).state, "", "at load: not checked yet");
  screen.length = 0;
  const phone = [];
  await relCall({ op: "check" }, paired(phone), up);
  assert.strictEqual(relLast(phone).state, "newer");
  assert.strictEqual(relLast(screen).state, "newer", "the screen hears of it too (its dot)");
  const other = [];
  await relCall({ op: "check" }, remoteTo(other), up);
  assert.deepStrictEqual(other.map((m) => m.data.error), ["Only from the mixer's own screen or a paired device."]);
  const st = [];
  await relCall({ op: "status" }, paired(st), up);
  assert.strictEqual(relLast(st).state, "newer");
});
relTest("release: Download Update puts the release's two files on the card, then the screen asks Install", async () => {
  const up = relMedia();
  const asked = relStub(relGitHub("v0.5.1"));
  const screen = [];
  ctx.DLZMOD_noteState.screen = sendTo(screen);
  const s = [];
  await relCall({ op: "download" }, paired(s), up);
  assert.deepStrictEqual(s.map((m) => m.data.state), ["downloading", "done"]);
  assert.strictEqual(relLast(s).error, "");
  assert.deepStrictEqual(asked, [API, REL_DL + "v0.5.1/dlzmod-v0.5.1.tar.sig", REL_DL + "v0.5.1/dlzmod-v0.5.1.tar"],
    "the release checked again, its own addresses");
  assert.deepStrictEqual(ls(up.dir), ["dlzmod-v0.5.1.tar", "dlzmod-v0.5.1.tar.sig"]);
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.5.1.tar")).equals(REL_TAR));
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.5.1.tar.sig")).equals(REL_SIG));
  const sum = require("crypto").createHash("sha256").update(Buffer.concat([REL_TAR, REL_SIG])).digest("hex");
  assert.strictEqual(fs.readFileSync(path.join(up.state, "pending"), "utf8"), sum + " v0.5.1\n");
  assert.deepStrictEqual(screen.find((m) => m.cmd === "DLZMOD_UPDATE_ASK").data, { sum: sum, version: "v0.5.1", approved: false });
  assert.ok(!fs.existsSync(path.join(up.state, "approved")), "Install stays the screen's");
  assert.ok(!ctx.DLZMOD_updateWrite.running);
  assert.deepStrictEqual(up.remounts, [["/usr/bin/mount", "-o", "remount,rw", up.root]]);
});
relTest("release: a download that does not fit leaves nothing; refused while busy", async () => {
  const fails = [
    [{ tarHeaders: { "content-length": "499" } }, "The download did not finish. Nothing was kept."],
    [{ sig: Buffer.alloc(63) }, "The download did not finish. Nothing was kept."],
    [{ sig: Buffer.alloc(65) }, "The download did not finish. Nothing was kept."],
  ];
  for (const [o, text] of fails) {
    const up = relMedia();
    relStub(relGitHub("v0.5.1", o));
    const s = [];
    await relCall({ op: "download" }, sendTo(s), up);
    assert.deepStrictEqual([relLast(s).state, relLast(s).error], ["error", text], JSON.stringify(o));
    assert.deepStrictEqual(ls(up.dir).filter((f) => !f.startsWith(".")), [], "nothing kept");
    assert.ok(!fs.existsSync(path.join(up.state, "pending")));
    assert.ok(!ctx.DLZMOD_updateWrite.running);
  }
  // fewer bytes than announced (the connection went away)
  const short = relMedia();
  relStub(relGitHub("v0.5.1", { tar: REL_TAR.subarray(0, 100), tarHeaders: { "content-length": String(REL_TAR.length) } }));
  const s1 = [];
  await relCall({ op: "download" }, sendTo(s1), short);
  assert.ok(s1.length, "an answer when cut off");
  assert.strictEqual(relLast(s1).error, "The download did not finish. Nothing was kept.");
  assert.deepStrictEqual(ls(short.dir), []);
  // in the meantime the card got the version: nothing downloaded
  const now = relMedia("v0.5.1");
  const asked = relStub(relGitHub("v0.5.1"));
  const s2 = [];
  await relCall({ op: "download" }, sendTo(s2), now);
  assert.ok(s2.length, "an answer when current");
  assert.strictEqual(relLast(s2).state, "current");
  assert.deepStrictEqual(asked, [API]);
  // busy: a recording, an unfinished update, an upload, no SD card
  const busy = relMedia();
  relStub(relGitHub("v0.5.1"));
  const cases = [
    [() => (ctx.getDataKey = (k) => (k === "recState" ? 2 : undefined)), /busy with a recording/],
    [() => fs.writeFileSync(path.join(busy.state, "inprogress"), "abc\n"), /did not finish\.\sSwitch the mixer off and on first/],
    [() => (ctx.DLZMOD_updateWrite.running = true), /being sent to the mixer/],
  ];
  for (const [set, text] of cases) {
    set();
    const s = [];
    await ctx.DLZMOD_release({ op: "download" }, sendTo(s), { state: busy.state, root: () => busy.root, mounts: busy.mounts });
    assert.ok(s.length, "an answer: " + text);
    assert.match(relLast(s).error, text);
    assert.deepStrictEqual(ls(busy.dir), []);
    ctx.getDataKey = () => undefined;
    fs.rmSync(path.join(busy.state, "inprogress"), { force: true });
    ctx.DLZMOD_updateWrite.running = false;
  }
  const s3 = [];
  await ctx.DLZMOD_release({ op: "download" }, sendTo(s3), { state: busy.state, root: () => "-", mounts: busy.mounts });
  assert.match(relLast(s3).error, /does not see its SD card/);
});
relTest("release: the check by itself: on unless turned off, 5 minutes after the internet clock, then every 6 hours", async () => {
  const up = relMedia();
  relStub(relGitHub("v0.5.1"));
  const screen = [];
  ctx.DLZMOD_noteState.screen = sendTo(screen);
  let t = 1000000;
  const tickAt = (run) => ctx.DLZMOD_releaseTick({ now: () => t, run: run.run, state: up.state });
  clockReset();
  assert.strictEqual(await tickAt(clockRun()), "offline", "the clock not from the internet yet");
  clockReset();
  const online = clockRun({ leap: "Normal" });
  assert.strictEqual(await tickAt(online), "soon");
  t += 4 * 60000;
  assert.strictEqual(await tickAt(online), "soon");
  t += 61000;
  assert.strictEqual(await tickAt(online), "checked");
  assert.strictEqual(relLast(screen).state, "newer", "the screen hears of it");
  t += 5 * 3600000;
  assert.strictEqual(await tickAt(online), "later");
  t += 3600000;
  assert.strictEqual(await tickAt(online), "checked", "6 hours on");
  // a failed check: again after 1 hour
  relStub({});
  t += 6 * 3600000;
  assert.strictEqual(await tickAt(online), "checked");
  assert.strictEqual(relLast(screen).state, "error");
  t += 3600000;
  assert.strictEqual(await tickAt(online), "checked");
  // turned off on the Mod page; while recording
  ctx.getDataKey = (k) => (k === "dlzmod.updateAuto" ? 0 : undefined);
  t += 7 * 3600000;
  assert.strictEqual(await tickAt(online), "off");
  ctx.getDataKey = (k) => (k === "recState" ? 2 : k === "dlzmod.updateAuto" ? 1 : undefined);
  assert.strictEqual(await tickAt(online), "busy");
  clockReset();
});
relTest("release: while it downloads it stays \"downloading\"; a second Download or a Check only gets that", async () => {
  const up = relMedia();
  let release;
  const held = new Promise((r) => (release = r));
  // the package comes in only when released
  const table = relGitHub("v0.5.1");
  table[REL_DL + "v0.5.1/dlzmod-v0.5.1.tar"] = () => Object.assign(require("stream").Readable.from((async function* () {
    await held;
    yield REL_TAR;
  })()), { statusCode: 200, headers: { "content-length": String(REL_TAR.length) } });
  const asked = relStub(table);
  const s = [];
  const first = ctx.DLZMOD_release({ op: "download" }, sendTo(s), { state: up.state, root: () => up.root, mounts: up.mounts });
  try {
    await tick(30);
    assert.deepStrictEqual(s.map((m) => m.data.state), ["downloading"]);
    assert.strictEqual(ctx.DLZMOD_rel().state, "downloading", "also after its own re-check of the release");
    const s2 = [];
    await ctx.DLZMOD_release({ op: "download" }, paired(s2), { state: up.state, root: () => up.root, mounts: up.mounts });
    await ctx.DLZMOD_release({ op: "check" }, paired(s2), { state: up.state });
    assert.deepStrictEqual(s2.map((m) => m.data.state), ["downloading", "downloading"]);
    assert.strictEqual(asked.filter((u) => u === API).length, 1, "no second request to GitHub");
  } finally {
    // (the download always ends here: its timers must not outlive the test)
    release();
    await first;
    await tick(20);
    clearTimeout(ctx.DLZMOD_media().timer);
  }
  assert.strictEqual(relLast(s).state, "done");
  assert.deepStrictEqual(ls(up.dir), ["dlzmod-v0.5.1.tar", "dlzmod-v0.5.1.tar.sig"]);
  // on the card, waiting for Install: the check by itself leaves it alone
  const online = clockRun({ leap: "Normal" });
  clockReset();
  ctx.DLZMOD_relState.onlineAt = 1;
  assert.strictEqual(await ctx.DLZMOD_releaseTick({ now: () => 1e9, run: online.run, state: up.state }), "done");
  assert.strictEqual(ctx.DLZMOD_rel().state, "done");
  clockReset();
});
relTest("release: a card that does not say its version is never told \"up to date\"", async () => {
  const up = upMedia();   // no version, no installed
  relStub(relGitHub("v0.5.1"));
  const s = [];
  await relCall({ op: "check" }, sendTo(s), up);
  assert.deepStrictEqual([relLast(s).state, relLast(s).error],
    ["error", "This card does not say which mod version it has.\nCopy the update to the card by hand."]);
});
// #220: a USB stick (read-only FAT in the mount table, as stock mounts it) next to the card
const usbMedia = (o = {}) => {
  const up = relMedia();
  const stick = fs.mkdtempSync(path.join(os.tmpdir(), "dlzup-usb-"));
  fs.appendFileSync(up.mounts, "/dev/sda1 " + stick.replace(/ /g, "\\040") + " " + (o.fs || "vfat") +
    " ro,noatime,flush 0 0\n");
  const put = (dir, name, tar = REL_TAR, sig = REL_SIG) => {
    fs.mkdirSync(path.join(stick, dir), { recursive: true });
    fs.writeFileSync(path.join(stick, dir, name), tar);
    if (sig) fs.writeFileSync(path.join(stick, dir, name + ".sig"), sig);
  };
  return Object.assign(up, { stick, put });
};
const usbCall = async (send, up, usb) => {
  await ctx.DLZMOD_release({ op: "usb" }, send, { state: up.state, root: () => up.root,
    usb: () => (usb !== undefined ? usb : up.stick), mounts: up.mounts });
  await tick(20);
  clearTimeout(ctx.DLZMOD_media().timer);
};
relTest("usb stick: the update's two files from its dlzmod-update folder to the card, then the screen asks Install", async () => {
  const up = usbMedia();
  up.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  fs.writeFileSync(path.join(up.stick, "song.wav"), "x");
  const s = [];
  ctx.DLZMOD_noteState.screen = sendTo(s);
  await usbCall(sendTo(s), up);
  const states = s.filter((m) => m.cmd === "DLZMOD_RELEASE_STATE").map((m) => m.data.state);
  assert.deepStrictEqual([states[0], states.pop()], ["copying", "done"]);
  assert.strictEqual(relLast(s).version, "v0.5.1");
  assert.strictEqual(relLast(s).error, "");
  assert.deepStrictEqual(ls(up.dir), ["dlzmod-v0.5.1.tar", "dlzmod-v0.5.1.tar.sig"]);
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.5.1.tar")).equals(REL_TAR));
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.5.1.tar.sig")).equals(REL_SIG));
  const sum = require("crypto").createHash("sha256").update(REL_TAR).update(REL_SIG).digest("hex");
  assert.strictEqual(fs.readFileSync(path.join(up.state, "pending"), "utf8"), sum + " v0.5.1\n");
  assert.ok(s.some((m) => m.cmd === "DLZMOD_UPDATE_ASK"), "the Install question on the screen");
  // the stick only read: the same files on it, never remounted
  assert.deepStrictEqual(ls(path.join(up.stick, "dlzmod-update")), ["dlzmod-v0.5.1.tar", "dlzmod-v0.5.1.tar.sig"]);
  assert.ok(!up.remounts.some((r) => r.includes(up.stick)), "the stick is not remounted");
  assert.ok(!ctx.DLZMOD_updateWrite.running);
  // also from the stick's top folder; a dev build's name as the updater names it
  const top = usbMedia();
  top.put(".", "dlzmod-v0.5.1-dev-abc1234.tar");
  const s2 = [];
  await usbCall(sendTo(s2), top);
  assert.deepStrictEqual([relLast(s2).state, relLast(s2).version], ["done", "v0.5.1 (dev-abc1234)"]);
  assert.deepStrictEqual(ls(top.dir), ["dlzmod-v0.5.1-dev-abc1234.tar", "dlzmod-v0.5.1-dev-abc1234.tar.sig"]);
});
relTest("release: online from the kernel's default route; the screen hears within a minute when it changes", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzroute-"));
  const file = path.join(dir, "route");
  const HEAD = "Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n";
  const LAN = "eth0\t0001A8C0\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0\n";
  const write = (rows) => fs.writeFileSync(file, HEAD + rows);
  write("wlan0\t00000000\t0101A8C0\t0003\t0\t0\t600\t00000000\t0\t0\t0\n" + LAN);
  assert.strictEqual(ctx.DLZMOD_relOnline(file), true, "a default route that is up");
  write(LAN);
  assert.strictEqual(ctx.DLZMOD_relOnline(file), false, "only the local network");
  write("wlan0\t00000000\t0101A8C0\t0002\t0\t0\t600\t00000000\t0\t0\t0\n");
  assert.strictEqual(ctx.DLZMOD_relOnline(file), false, "a default route that is not up");
  assert.strictEqual(ctx.DLZMOD_relOnline(path.join(dir, "none")), true, "cannot tell: not greyed out");
  // the 5 s look tells the screen when it differs from what a screen was last told, not otherwise
  ctx.DLZMOD_relState.routeFile = file;
  const screen = [];
  ctx.DLZMOD_noteState.screen = sendTo(screen);
  try {
    ctx.DLZMOD_relState.told = undefined;
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "", "nothing told yet");
    // the screen loads while the mixer is offline; the Wi-Fi stick comes back before any look
    write(LAN);
    assert.strictEqual(ctx.DLZMOD_relPublic().online, false);
    write("eth0\t00000000\t0101A8C0\t0003\t0\t0\t0\t00000000\t0\t0\t0\n");
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "sent");
    assert.strictEqual(relLast(screen).online, true);
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "same", "no change: nothing sent");
    assert.strictEqual(screen.length, 1);
    write(LAN);
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "sent", "and gone again");
    assert.strictEqual(relLast(screen).online, false);
    ctx.DLZMOD_noteState.screen = null;
    write("eth0\t00000000\t0101A8C0\t0003\t0\t0\t0\t00000000\t0\t0\t0\n");
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "", "no screen up");
  } finally {
    ctx.DLZMOD_relState.routeFile = "";
    ctx.DLZMOD_relState.told = undefined;
  }
});
test("usb stick, download: the stream stopped early and destroyed does not end the server (no unheard error)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzup-sig-"));
  fs.writeFileSync(path.join(dir, "big.tar"), Buffer.alloc(4 * 1024 * 1024, 1));
  const src = fs.createReadStream(path.join(dir, "big.tar"));
  const body = ctx.DLZMOD_sigThen(REL_SIG, src);
  let n = 0;
  // as DLZMOD_uploadRun reads it, and stops (a recording that starts)
  // eslint-disable-next-line no-unused-vars -- only the number of chunks read matters here
  for await (const c of body.iterator({ destroyOnReturn: false })) if (++n > 3) break;
  // the package's stream ends first (a stick pulled, or destroyed before the body)
  src.destroy();
  await tick(100);
  assert.ok(body.destroyed);
});
relTest("usb stick: the same package in both folders counts once (dlzmod-update's); while a check runs it waits", async () => {
  const up = usbMedia();
  up.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  up.put(".", "dlzmod-v0.5.1.tar", Buffer.from("other"));
  const s = [];
  await usbCall(sendTo(s), up);
  assert.strictEqual(relLast(s).state, "done");
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.5.1.tar")).equals(REL_TAR), "from dlzmod-update/");
  // a check running: only this screen hears why not, the check's state stays
  const busy = usbMedia();
  busy.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  Object.assign(ctx.DLZMOD_rel(), { state: "checking", error: "" });
  const s2 = [];
  await usbCall(sendTo(s2), busy);
  assert.match(relLast(s2).error, /looking for or fetching an update/);
  assert.strictEqual(ctx.DLZMOD_rel().state, "checking");
  assert.deepStrictEqual(ls(busy.dir), []);
});
relTest("usb stick: refused with a text, nothing copied: no stick, not FAT, no update, two, no .sig, links, busy", async () => {
  const last = async (up, usb) => {
    const s = [];
    await usbCall(sendTo(s), up, usb);
    assert.ok(!ctx.DLZMOD_updateWrite.running);
    assert.deepStrictEqual(ls(up.dir), [], "nothing on the card");
    return relLast(s);
  };
  const none = usbMedia();
  assert.match((await last(none, "-")).error, /does not see a USB stick/);
  assert.match((await last(none, none.root)).error, /does not see a USB stick/, "never the card itself");
  assert.match((await last(none)).error, /^No mod update on the USB stick/);
  const ntfs = usbMedia({ fs: "ntfs" });
  ntfs.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  assert.match((await last(ntfs)).error, /not FAT32/);
  // a folder that only looks like a mounted stick (not in the mount table)
  const gone = usbMedia();
  gone.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  fs.writeFileSync(gone.mounts, fs.readFileSync(gone.mounts, "utf8").split("\n").filter((l) => !l.startsWith("/dev/sda1")).join("\n"));
  assert.match((await last(gone)).error, /not FAT32/);
  const two = usbMedia();
  two.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  two.put(".", "dlzmod-v0.5.2.tar");
  assert.match((await last(two)).error, /More than one mod update/);
  const nosig = usbMedia();
  nosig.put("dlzmod-update", "dlzmod-v0.5.1.tar", REL_TAR, null);
  nosig.put("dlzmod-update", "dlzmod-v0.5.2.tar", REL_TAR, Buffer.alloc(10));
  nosig.put("dlzmod-update", "evolveupdate-1800.upd");
  nosig.put("dlzmod-update", "notes.tar");
  assert.match((await last(nosig)).error, /^No mod update/, "no .sig, a short .sig, a .upd, another name");
  const empty = usbMedia();
  empty.put("dlzmod-update", "dlzmod-v0.5.1.tar", Buffer.alloc(0));
  assert.match((await last(empty)).error, /^No mod update/, "an empty package");
  // links are not followed (lstat): skipped when the platform lets the test make one
  const link = usbMedia();
  link.put("elsewhere", "dlzmod-v0.5.1.tar");
  fs.mkdirSync(path.join(link.stick, "dlzmod-update"));
  let linked = true;
  try {
    fs.symlinkSync(path.join(link.stick, "elsewhere", "dlzmod-v0.5.1.tar"), path.join(link.stick, "dlzmod-update", "dlzmod-v0.5.1.tar"));
    fs.copyFileSync(path.join(link.stick, "elsewhere", "dlzmod-v0.5.1.tar.sig"), path.join(link.stick, "dlzmod-update", "dlzmod-v0.5.1.tar.sig"));
    fs.rmSync(path.join(link.stick, "elsewhere"), { recursive: true });
  } catch (e) {
    linked = false;
  }
  if (linked) assert.match((await last(link)).error, /^No mod update/, "a link is not a package");
  // busy: a recording, an unfinished update, an upload; from a paired device
  const busy = usbMedia();
  busy.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  const cases = [
    [() => (ctx.getDataKey = (k) => (k === "recState" ? 2 : undefined)), /busy with a recording/],
    [() => fs.writeFileSync(path.join(busy.state, "inprogress"), "abc\n"), /did not finish\.\sSwitch the mixer off and on first/],
  ];
  for (const [set, text] of cases) {
    set();
    assert.match((await last(busy)).error, text);
    ctx.getDataKey = () => undefined;
    fs.rmSync(path.join(busy.state, "inprogress"), { force: true });
  }
  ctx.DLZMOD_updateWrite.running = true;
  const s = [];
  await usbCall(sendTo(s), busy);
  assert.match(relLast(s).error, /being sent to the mixer/);
  assert.ok(ctx.DLZMOD_updateWrite.running, "the other upload's mark stays");
  ctx.DLZMOD_updateWrite.running = false;
  const p = [];
  await usbCall(paired(p), busy);
  assert.strictEqual(relLast(p).error, "Only on the mixer's own screen.");
  assert.deepStrictEqual(ls(busy.dir), []);
});
test("usb stick: a copy that fails says why: a full card, a cut copy in the copy's words, else that nothing was kept", () => {
  const text = ctx.DLZMOD_relUsbError;
  assert.strictEqual(text(Object.assign(new Error("ENOSPC: nothing written"), { code: "ENOSPC" })), "The SD card is full. Nothing was kept.");
  assert.strictEqual(text(Object.assign(new Error("The upload was cut off. Nothing was kept."), { cut: true })),
    "The copy was cut off. Nothing was kept.");
  assert.strictEqual(text(new Error("EIO: i/o error")), "The copy from the USB stick did not finish. Nothing was kept.");
});
test("update upload: a failure after the old update files are removed leaves no update files at all", async () => {
  const up = upMedia();
  fs.mkdirSync(up.dir);
  for (const f of ["dlzmod-v0.1.0.tar", "dlzmod-v0.1.0.tar.sig", "README.txt"]) fs.writeFileSync(path.join(up.dir, f), "old");
  const fsp = fs.promises;
  const rename = fsp.rename;
  // the package's rename fails (the signature's went through)
  fsp.rename = async (a, b) => (String(b).endsWith(".tar") ? Promise.reject(new Error("EIO: i/o error")) : rename(a, b));
  try {
    const r = await upCall(up, upReq([SIG, PKG]));
    assert.strictEqual(r.status, 500);
    assert.match(r.body, /could not store the update\. Nothing was kept/);
  } finally {
    fsp.rename = rename;
  }
  assert.deepStrictEqual(ls(up.dir), ["README.txt"], "no package, no signature without one, no temp files: the updater sees nothing");
  assert.ok(!ctx.DLZMOD_updateWrite.running);
});
test("update upload: cut off, a failed remount, a full card: nothing of it kept, the old update stays", async () => {
  const old = (up) => {
    fs.mkdirSync(up.dir);
    fs.writeFileSync(path.join(up.dir, "dlzmod-v0.1.0.tar"), "old");
    fs.writeFileSync(path.join(up.dir, "dlzmod-v0.1.0.tar.sig"), "old");
  };
  const kept = ["dlzmod-v0.1.0.tar", "dlzmod-v0.1.0.tar.sig"];
  // the computer went away: no one to answer
  for (const chunks of [[SIG, PKG.subarray(0, 10)], [SIG.subarray(0, 30)]]) {
    const up = upMedia();
    old(up);
    const res = await upCall(up, upReq(chunks, { fail: true, len: 64 + PKG.length }));
    assert.strictEqual(res.status, 0, "no answer");
    assert.deepStrictEqual(ls(up.dir), kept);
    assert.ok(!ctx.DLZMOD_updateWrite.running);
  }
  // fewer bytes than announced
  const short = upMedia();
  old(short);
  const sres = await upCall(short, upReq([SIG, PKG.subarray(0, 10)], { len: 64 + PKG.length }));
  assert.strictEqual(sres.status, 500);
  assert.match(sres.body, /^The upload was cut off\. Nothing was kept\.$/);
  assert.deepStrictEqual(ls(short.dir), kept);
  const up = upMedia();
  old(up);
  ctx.DLZMOD_run = async () => ({ ok: false, out: "", err: "mount: busy\n" });
  const res = await upCall(up, upReq([SIG, PKG]));
  assert.strictEqual(res.status, 500);
  assert.match(res.body, /could not store the update\. Nothing was kept/);
  assert.deepStrictEqual(ls(up.dir), kept);
  // the card's writes: the package's file handle's write replaced (the signature's still writes, so
  // only a stop at the package's error passes)
  const open = fs.promises.open;
  const withWrite = async (write, fn) => {
    fs.promises.open = async (f, ...a) => {
      const fh = await open(f, ...a);
      if (!String(f).endsWith(".tar.part")) return fh;
      const real = fh.write.bind(fh);
      return Object.assign(fh, { write: (...w) => write(real, ...w) });
    };
    try {
      return await fn();
    } finally {
      fs.promises.open = open;
    }
  };
  const enospc = () => Promise.reject(Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }));
  // the card full: an error, or a write of nothing
  for (const write of [enospc, async () => ({ bytesWritten: 0 })]) {
    const full = upMedia();
    old(full);
    const r = await withWrite(write, () => upCall(full, upReq([SIG, PKG])));
    assert.strictEqual(r.status, 507);
    assert.match(r.body, /SD card is full\. Nothing was kept/);
    assert.deepStrictEqual(ls(full.dir), kept);
  }
  // a write that says it wrote what it did not: the size check before anything is replaced
  const liar = upMedia();
  old(liar);
  const l = await withWrite(async (real, buf, off, n) => ({ bytesWritten: n }), () => upCall(liar, upReq([SIG, PKG])));
  assert.strictEqual(l.status, 500);
  assert.match(l.body, /could not store the update\. Nothing was kept/);
  assert.deepStrictEqual(ls(liar.dir), kept);
  // short writes (a nearly full card writes less without an error): written to the end all the same
  const bits = upMedia();
  const b = await withWrite((real, buf, off, n) => real(buf, off, Math.min(n, 7)), () => upCall(bits, upReq([SIG, PKG])));
  assert.strictEqual(b.status, 200, b.body);
  assert.ok(fs.readFileSync(path.join(bits.dir, "dlzmod-v0.2.0.tar")).equals(PKG));
});
test("update upload: a recording that starts stops the writing; the rest of the body is thrown away, then the text", async () => {
  const up = upMedia();
  // the late part well after the watch's first look (1 s after the start; later under qemu)
  const req = upReq([SIG, PKG.subarray(0, 10)], { wait: 3000, late: [PKG.subarray(10)] });
  const p = upCall(up, req);
  await tick(100);
  ctx.getDataKey = (k) => (k === "recState" ? 2 : undefined);
  const res = await p;
  ctx.getDataKey = () => undefined;
  assert.strictEqual(res.status, 500);
  assert.match(res.body, /started a recording, so the upload stopped/);
  assert.ok(req.readableEnded && !req.errored, "not cut off: the browser gets the text");
  assert.strictEqual(res.headers.Connection, undefined);
  assert.deepStrictEqual(ls(up.dir), []);
});
test("update upload: a paired device reaches it, others do not", () => {
  pairIn("upload");
  pairSet(true);
  const post = (headers) => gate(httpReq("192.168.1.50", "/dlzmod-update-upload", { method: "POST", headers }));
  assert.strictEqual(post({}).status, 403, "not paired");
  const token = pairOne();
  assert.strictEqual(post({ cookie: cookie(token) }), "next");
  for (const p of ["/dlzmod-update-upload/x", "/dlzmod-update", "/dlzmod-update-upload/../srv_data.json"]) {
    const r = gate(httpReq("192.168.1.50", p, { method: "POST", headers: { cookie: cookie(token) } }));
    assert.ok(r !== "next" && r.status >= 400, p);
  }
  pairSet(false);
  assert.strictEqual(post({ cookie: cookie(token) }).status, 403, "off");
});

test("eq band 4: a snapshot without it means the band flat, per channel", () => {
  const snap = { "i.0.eq.b1.gain": 2, "m.eq.b1.gain": 1, "s.eq.b1.gain": 0, "s.eq.b4.gain": 6, "i.0.mix": 1, "x.eq.b1.gain": 3 };
  ctx.DLZMOD_snapEq(snap);
  assert.strictEqual(snap["i.0.eq.b4.gain"], 0);
  assert.strictEqual(snap["m.eq.b4.gain"], 0);
  assert.strictEqual(snap["s.eq.b4.gain"], 6, "a snapshot with band 4 keeps it");
  assert.strictEqual(Object.keys(snap).length, 8, "nothing else is added");
});

test("headphones: a snapshot without Hear Solo means stock's solo, on headphone 1 only (#60)", () => {
  const snap = { "a.0.send2usb": 0, "a.1.send2usb": 1, "a.2.send2usb": 0, "a.2.dlzmodSolo": 1 };
  ctx.DLZMOD_snapEq(snap);
  assert.strictEqual(snap["a.0.dlzmodSolo"], 1);
  assert.strictEqual(snap["a.1.dlzmodSolo"], 0);
  assert.strictEqual(snap["a.2.dlzmodSolo"], 1, "a snapshot with it keeps it");
  assert.strictEqual(Object.keys(snap).length, 6, "nothing else is added");
});

test("sources: a snapshot without a strip's own source takes its src, as Mackie's; the pads their pads only (#24)", () => {
  const snap = { "p.0.src": 1, "p.1.src": 0, "p.1.dlzmodSrc": 5, "v.1.src": 2, "i.0.src": 0, "s.pan": 0.5, "i.0.pan": 0.5 };
  ctx.DLZMOD_snapEq(snap);
  assert.strictEqual(snap["p.0.dlzmodSrc"], -1);
  assert.strictEqual(snap["v.1.dlzmodSrc"], -1);
  assert.strictEqual(snap["s.dlzmodSrc"], -1, "the pads: the pads only");
  assert.strictEqual(snap["s.dlzmodPads"], 1, "Keep Pads on");
  assert.strictEqual(snap["p.1.dlzmodSrc"], 5, "a snapshot with it keeps it");
  assert.strictEqual(snap["p.0.src"], 1, "src as it was");
  assert.strictEqual(snap["s.mute"], 0, "the pads not muted (#276)");
  assert.strictEqual(Object.keys(snap).length, 12, "nothing else is added (not for a mic)");
  const kept = { "s.pan": 0.5, "s.dlzmodSrc": 2, "s.mute": 1 };
  ctx.DLZMOD_snapEq(kept);
  assert.strictEqual(kept["s.dlzmodSrc"], 2, "the pads' source in a new snapshot kept");
  assert.strictEqual(kept["s.mute"], 1, "the pads' mute in a new snapshot kept");
});

test("ducking: its settings in Mackie's defaults are stock's ducking (#18)", () => {
  const e = { "settings.rec.autoDucking": 0, "settings.rec.onetap": 0 };
  ctx.DLZMOD_duckDefaults(e);
  assert.strictEqual(e["settings.rec.autoDucking"], 0, "Mackie's keys left as they were");
  assert.strictEqual(e["dlzmod.duck.depth"], 0.6, "-15 dB");
  assert.strictEqual(e["dlzmod.duck.threshold"], 0.5, "-25 dB");
  assert.strictEqual(e["dlzmod.duck.speed"], 1, "stock's times");
  assert.deepStrictEqual([0, 1, 2, 3].map((i) => e[`dlzmod.duck.src.${i}`]), [1, 0, 0, 0], "mic 1 the trigger");
  const on = Object.keys(e).filter((k) => k.startsWith("dlzmod.duck.on."));
  assert.strictEqual(on.length, 10, "both models' strips");
  assert.ok(on.every((k) => e[k] === 1), "every strip ducked (a triggering mic is not, in the graph)");
});

// #136: the boot log copied to the SD card once a start has finished (DLZMOD_bootlogCopy). Same rig
// as the upload: the medium a temp folder, its remount stubbed; the timer never fires, tick() is
// called by hand. Each test starts as a fresh start: the file seen and its tries are forgotten
// (#187: Windows can give the next test's file the same mtime, which then counted as copied)
const bootRig = () => {
  ctx.DLZMOD_bootlogState.file = undefined;
  ctx.DLZMOD_bootlogState.tries = 0;
  const up = upMedia();
  const src = path.join(up.state, "syslog-last-boots.txt");
  const uptime = path.join(up.state, "uptime");
  fs.writeFileSync(uptime, "150.20 300.10\n");
  ctx.DLZMOD_bootlogCopy(() => up.root, src, up.mounts, 1e9, uptime);
  clearInterval(ctx.DLZMOD_bootlogState.timer);
  const tick = async () => {
    await ctx.DLZMOD_bootlogState.tick();
    clearTimeout(ctx.DLZMOD_media().timer);
  };
  return Object.assign(up, { src, uptime, tick, logs: path.join(up.root, "dlzmod-logs") });
};
const setMtime = (f, s) => fs.utimesSync(f, s, s);
test("boot log: nothing to copy, nothing remounted", async () => {
  const b = bootRig();
  await b.tick();
  assert.deepStrictEqual(b.remounts, []);
  assert.deepStrictEqual(ls(b.logs), []);
});
test("boot log: copied once, through a read-write remount; the next file moves the old one to .prev", async () => {
  const b = bootRig();
  fs.writeFileSync(b.src, "start 1\n");
  await b.tick();
  assert.deepStrictEqual(ls(b.logs), ["syslog-last-boots.txt"]);
  assert.strictEqual(fs.readFileSync(path.join(b.logs, "syslog-last-boots.txt"), "utf8"), "start 1\n");
  assert.deepStrictEqual(b.remounts.map((x) => x.slice(1).join(" ")), ["-o remount,rw " + b.root]);
  await b.tick();
  assert.strictEqual(b.remounts.length, 1, "the same file once");
  fs.writeFileSync(b.src, "start 2\n");
  setMtime(b.src, Date.now() / 1000 + 5);
  await b.tick();
  assert.deepStrictEqual(ls(b.logs), ["syslog-last-boots.prev.txt", "syslog-last-boots.txt"]);
  assert.strictEqual(fs.readFileSync(path.join(b.logs, "syslog-last-boots.txt"), "utf8"), "start 2\n");
  assert.strictEqual(fs.readFileSync(path.join(b.logs, "syslog-last-boots.prev.txt"), "utf8"), "start 1\n");
});
test("boot log: not in the first 90 s after power-on (an early file from the start that installs the update)", async () => {
  const b = bootRig();
  fs.writeFileSync(b.uptime, "25.03 60.00\n");
  fs.writeFileSync(b.src, "early\n");
  await b.tick();
  assert.deepStrictEqual(b.remounts, []);
  fs.writeFileSync(b.uptime, "garbage\n");
  await b.tick();
  assert.deepStrictEqual(b.remounts, [], "an unreadable uptime: not yet");
  fs.writeFileSync(b.uptime, "90.00 60.00\n");
  await b.tick();
  assert.deepStrictEqual(ls(b.logs), ["syslog-last-boots.txt"]);
});
test("boot log: a temp file left by a power cut is replaced", async () => {
  const b = bootRig();
  fs.mkdirSync(b.logs);
  fs.writeFileSync(path.join(b.logs, ".syslog-last-boots.txt.part"), "half");
  fs.writeFileSync(b.src, "whole\n");
  await b.tick();
  assert.deepStrictEqual(ls(b.logs), ["syslog-last-boots.txt"]);
});
test("boot log: not while recording, an upload runs or there is no SD card; then it goes", async () => {
  const b = bootRig();
  fs.writeFileSync(b.src, "x\n");
  ctx.getDataKey = (k) => (k === "recState" ? 1 : undefined);
  await b.tick();
  ctx.getDataKey = () => undefined;
  ctx.DLZMOD_updateWrite.running = true;
  await b.tick();
  ctx.DLZMOD_updateWrite.running = false;
  const root = b.root;
  b.root = "-";
  ctx.DLZMOD_bootlogCopy(() => b.root, b.src, b.mounts, 1e9, b.uptime);
  clearInterval(ctx.DLZMOD_bootlogState.timer);
  await b.tick();
  assert.deepStrictEqual(b.remounts, [], "waited");
  b.root = root;
  await b.tick();
  assert.deepStrictEqual(ls(b.logs), ["syslog-last-boots.txt"]);
});
test("boot log: a medium that stays read-only: 3 tries, then left until a new file", async () => {
  const b = bootRig();
  fs.writeFileSync(b.mounts, "/dev/mmcblk0p2 " + b.root + " vfat ro,relatime 0 0\n");
  fs.writeFileSync(b.src, "x\n");
  for (let i = 0; i < 5; i++) await b.tick();
  assert.strictEqual(b.remounts.length, 3);
  assert.deepStrictEqual(ls(b.logs), []);
  setMtime(b.src, Date.now() / 1000 + 10);
  await b.tick();
  assert.strictEqual(b.remounts.length, 4, "a new file is tried again");
});
test("boot log: a failed remount is no crash and writes nothing", async () => {
  const b = bootRig();
  ctx.DLZMOD_run = async (f, args) => (b.remounts.push(args), { ok: false, out: "", err: "mount: busy" });
  fs.writeFileSync(b.src, "x\n");
  await b.tick();
  assert.strictEqual(b.remounts.length, 1);
  assert.deepStrictEqual(ls(b.logs), []);
  assert.ok(!ctx.DLZMOD_bootlogState.running);
});
test("boot log: a write that fails (a full card) leaves no temp file and keeps the last copy", async () => {
  const b = bootRig();
  fs.mkdirSync(b.logs);
  fs.writeFileSync(path.join(b.logs, "syslog-last-boots.txt"), "last\n");
  fs.writeFileSync(b.src, "new\n");
  const writeAll = ctx.DLZMOD_writeAll;
  ctx.DLZMOD_writeAll = async () => {
    throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
  };
  try {
    await b.tick();
  } finally {
    ctx.DLZMOD_writeAll = writeAll;
  }
  assert.deepStrictEqual(ls(b.logs), ["syslog-last-boots.txt"]);
  assert.strictEqual(fs.readFileSync(path.join(b.logs, "syslog-last-boots.txt"), "utf8"), "last\n");
  assert.ok(!ctx.DLZMOD_bootlogState.running);
});

// #57: the installer's backup on the card (DLZMOD_backup, DLZMOD_backupDelete). Same rig as the boot log
// copy: DLZDATA a temp folder, its remount stubbed
const bkRig = (files) => {
  const up = upMedia();
  const dir = path.join(up.root, "dlzmod-backup");
  if (files) {
    fs.mkdirSync(dir);
    for (const [n, size] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), Buffer.alloc(size, 1));
  }
  clearTimeout(ctx.DLZMOD_media().timer);
  const sent = [];
  const screen = Object.assign((m) => sent.push(plain(m)), { dlzmodLocal: true });
  const phone = Object.assign((m) => sent.push(plain(m)), {});
  const del = async (to) => {
    sent.length = 0;
    await ctx.DLZMOD_backupDelete({}, to || screen, () => up.root, up.mounts);
    clearTimeout(ctx.DLZMOD_media().timer);
    return sent.slice();
  };
  const state = async (to) => {
    sent.length = 0;
    await ctx.DLZMOD_backup({}, to || screen, () => up.root);
    return sent[0];
  };
  return Object.assign(up, { dir, sent, screen, phone, del, state });
};
const BK = { "emmc-user.img.zst": 1000, "README.txt": 20 };
test("backup: the state says whether the image is on the card and its size, to anyone who asks", async () => {
  const b = bkRig(BK);
  const s = await b.state();
  assert.strictEqual(s.cmd, "DLZMOD_BACKUP_STATE");
  assert.deepStrictEqual(s.data, { card: true, busy: false, present: true, size: 1000, partial: 0, local: true });
  assert.strictEqual((await b.state(b.phone)).data.local, false, "a phone sees it, as not local");
  assert.strictEqual((await b.state(b.phone)).data.size, 1000);
  assert.deepStrictEqual(b.remounts, [], "looking remounts nothing");
});
test("backup: no image, a leftover .part, no folder, no card, a recording", async () => {
  assert.deepStrictEqual((await bkRig().state()).data, { card: true, busy: false, present: false, size: 0, partial: 0, local: true });
  assert.deepStrictEqual((await bkRig({ "README.txt": 5 }).state()).data.present, false, "a README alone is no backup");
  const p = await bkRig({ "emmc-user.img.zst.part": 700 }).state();
  assert.strictEqual(p.data.present, false);
  assert.strictEqual(p.data.partial, 700);
  const b = bkRig(BK);
  const sentNoCard = [];
  await ctx.DLZMOD_backup({}, (m) => sentNoCard.push(plain(m)), () => "-");
  assert.deepStrictEqual(sentNoCard[0].data, { card: false, busy: false, present: false, size: 0, partial: 0, local: false });
  ctx.getDataKey = (k) => (k === "recState" ? 1 : undefined);
  const r = (await b.state()).data;
  ctx.getDataKey = () => undefined;
  assert.strictEqual(r.busy, true);
  assert.strictEqual(r.present, false, "not looked at while recording");
});
test("backup: a folder or a link under the image's name is not the backup", async () => {
  const b = bkRig();
  fs.mkdirSync(path.join(b.dir, "emmc-user.img.zst"), { recursive: true });
  assert.strictEqual((await b.state()).data.present, false);
  const out = await b.del();
  assert.strictEqual(out[0].data.ok, false);
  assert.ok(fs.existsSync(path.join(b.dir, "emmc-user.img.zst")), "left alone");
});
test("backup: delete removes the image, its README and a .part, and the empty folder; nothing else", async () => {
  const b = bkRig({ "emmc-user.img.zst": 1000, "emmc-user.img.zst.part": 50, "README.txt": 20 });
  fs.writeFileSync(path.join(b.root, "keep.txt"), "x");
  fs.mkdirSync(path.join(b.root, "dlzmod-update"));
  fs.writeFileSync(path.join(b.root, "dlzmod-update", "u.tar"), "x");
  const out = await b.del();
  assert.deepStrictEqual(out.map((m) => m.cmd), ["DLZMOD_BACKUP_RESULT", "DLZMOD_BACKUP_STATE"]);
  assert.strictEqual(out[0].data.ok, true);
  assert.strictEqual(out[0].data.text, "The backup is deleted.\nInstalling the mod again makes a new one.");
  assert.strictEqual(out[1].data.present, false);
  assert.ok(!fs.existsSync(b.dir), "the folder went: it was empty");
  assert.deepStrictEqual(ls(b.root), ["dlzmod-update", "keep.txt"], "the rest of the card untouched");
  assert.deepStrictEqual(ls(path.join(b.root, "dlzmod-update")), ["u.tar"]);
  assert.deepStrictEqual(b.remounts.map((x) => x.slice(1).join(" ")), ["-o remount,rw " + b.root]);
});
test("backup: other files in the folder stay, and so does the folder", async () => {
  const b = bkRig({ "emmc-user.img.zst": 1000, "README.txt": 20, "notes-of-mine.txt": 3 });
  fs.mkdirSync(path.join(b.dir, "sub"));
  fs.writeFileSync(path.join(b.dir, "sub", "x"), "x");
  const out = await b.del();
  assert.strictEqual(out[0].data.ok, true);
  assert.deepStrictEqual(ls(b.dir), ["notes-of-mine.txt", "sub"]);
  assert.deepStrictEqual(ls(path.join(b.dir, "sub")), ["x"]);
});
test("backup: an unfinished .part alone can be deleted too", async () => {
  const b = bkRig({ "emmc-user.img.zst.part": 50 });
  assert.strictEqual((await b.del())[0].data.ok, true);
  assert.deepStrictEqual(ls(b.root), []);
});
test("backup: nothing to delete is said, and nothing is remounted", async () => {
  const b = bkRig();
  const out = await b.del();
  assert.deepStrictEqual([out[0].data.ok, out[0].data.text], [false, "There is no backup on the card."]);
  assert.deepStrictEqual(b.remounts, []);
});
test("backup: delete only from the mixer's own screen", async () => {
  const b = bkRig(BK);
  for (const to of [b.phone, Object.assign(() => {}, { dlzmodLocal: "yes" }), Object.assign(() => {}, { dlzmodPaired: true })]) {
    const out = [];
    await ctx.DLZMOD_backupDelete({}, Object.assign((m) => out.push(plain(m)), { dlzmodPaired: to.dlzmodPaired, dlzmodLocal: to.dlzmodLocal }),
      () => b.root, b.mounts);
    assert.strictEqual(out[0].data.ok, false);
    assert.match(out[0].data.text, /only be deleted\non the mixer's own screen/);
  }
  assert.ok(fs.existsSync(path.join(b.dir, "emmc-user.img.zst")));
  assert.deepStrictEqual(b.remounts, []);
  // the command table: the screen only, the state for everyone
  const H = { DLZMOD_BACKUP: () => {}, DLZMOD_BACKUP_DELETE: () => {} };
  assert.strictEqual(cmdOk(H, "DLZMOD_BACKUP_DELETE", {}, PHONE, ROOTS), "only on the mixer's own screen");
  assert.strictEqual(cmdOk(H, "DLZMOD_BACKUP_DELETE", {}, Object.assign(() => {}, { dlzmodPaired: true }), ROOTS), "only on the mixer's own screen");
  assert.strictEqual(cmdOk(H, "DLZMOD_BACKUP_DELETE", {}, SCREEN, ROOTS), "");
  assert.strictEqual(cmdOk(H, "DLZMOD_BACKUP", {}, PHONE, ROOTS), "");
});
test("backup: not while recording or an update is sent; not without DLZDATA; no client name is used", async () => {
  const b = bkRig(BK);
  ctx.getDataKey = (k) => (k === "recState" ? 1 : undefined);
  let out = await b.del();
  ctx.getDataKey = () => undefined;
  assert.match(out[0].data.text, /busy with a recording\.\nDelete the backup when it has finished\./);
  ctx.DLZMOD_updateWrite.running = true;
  out = await b.del();
  ctx.DLZMOD_updateWrite.running = false;
  assert.match(out[0].data.text, /update is being sent to the mixer\./);
  const none = [];
  await ctx.DLZMOD_backupDelete({ name: "../../x", path: "/etc" }, Object.assign((m) => none.push(plain(m)), { dlzmodLocal: true }), () => "-", b.mounts);
  clearTimeout(ctx.DLZMOD_media().timer);
  assert.match(none[0].data.text, /does not see the DLZDATA\npartition/);
  assert.deepStrictEqual(b.remounts, []);
  assert.ok(fs.existsSync(path.join(b.dir, "emmc-user.img.zst")), "all kept");
  assert.ok(!ctx.DLZMOD_backupDeleteState.running);
});
test("backup: a failed remount or a medium that stays read-only deletes nothing and says so", async () => {
  const b = bkRig(BK);
  ctx.DLZMOD_run = async () => ({ ok: false, out: "", err: "mount: busy" });
  let out = await b.del();
  assert.strictEqual(out[0].data.ok, false);
  assert.match(out[0].data.text, /could not be deleted/);
  ctx.DLZMOD_run = async () => ({ ok: true, out: "", err: "" });
  fs.writeFileSync(b.mounts, "/dev/mmcblk0p2 " + b.root + " vfat ro,relatime 0 0\n");
  out = await b.del();
  assert.strictEqual(out[0].data.ok, false);
  assert.deepStrictEqual(ls(b.dir), ["README.txt", "emmc-user.img.zst"]);
  assert.ok(!ctx.DLZMOD_backupDeleteState.running);
});
test("backup: a second delete while one runs is refused", async () => {
  const b = bkRig(BK);
  ctx.DLZMOD_backupDeleteState.running = true;
  const out = await b.del();
  ctx.DLZMOD_backupDeleteState.running = false;
  assert.match(out[0].data.text, /being deleted/);
  assert.ok(fs.existsSync(path.join(b.dir, "emmc-user.img.zst")));
});
test("backup: patch.py registers the commands and answers, deleting in the screen-only list", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "patch.py"), "utf8");
  for (const hook of ["DLZMOD_BACKUP(e,t,a,i){DLZMOD_backup(e,i,", "DLZMOD_BACKUP_DELETE(e,t,a,i){DLZMOD_backupDelete(e,i,",
    "DLZMOD_setBackupState(t)", "DLZMOD_backupResult(t)"]) {
    assert.ok(src.includes(hook), hook);
  }
  const only = vm.runInContext("DLZMOD_SCREEN_ONLY", ctx);
  assert.ok(only.includes("DLZMOD_BACKUP_DELETE"));
  assert.ok(!only.includes("DLZMOD_BACKUP"));
});

// Time zone (#9): a zoneinfo folder of its own, never this PC's /etc
const tzIn = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dlztz-"));
  const zi = path.join(d, "zoneinfo");
  for (const z of ["Europe/Amsterdam", "Europe/London", "America/Argentina/Buenos_Aires", "Etc/UTC"]) {
    fs.mkdirSync(path.dirname(path.join(zi, z)), { recursive: true });
    fs.writeFileSync(path.join(zi, z), "TZif2 and the rest");
  }
  // zoneinfo's other trees and special files: real tzdata files too
  for (const z of ["right/Europe/Amsterdam", "posix/Europe/Amsterdam", "Factory", "posixrules"]) {
    fs.mkdirSync(path.dirname(path.join(zi, z)), { recursive: true });
    fs.writeFileSync(path.join(zi, z), "TZif2 and the rest");
  }
  fs.writeFileSync(path.join(zi, "notazone"), "plain text");
  fs.mkdirSync(path.join(d, "etc"));
  const links = [];
  // the link as a file with its target (symlinks need rights on Windows); readlink reads it back
  const opts = { zoneinfo: zi, localtime: path.join(d, "etc", "localtime"), timezone: path.join(d, "etc", "timezone"),
    link: (target, file) => links.push([target, file]) };
  return { d, zi, opts, links };
};
const tzRun = (ok = true) => {
  const calls = [];
  const run = async (file, args) => {
    // (the status asks chronyc whether the clock is in sync, #13)
    if (file !== "/usr/bin/chronyc") calls.push([file].concat(args));
    return { ok: ok, out: "", err: ok ? "" : "settimeofday() failed" };
  };
  return { run, calls };
};
const timeOf = (sent, cmd) => sent.filter((m) => m.cmd === cmd).map((m) => m.data);

test("time zone: only names the mixer has, as Region/City, never outside zoneinfo", () => {
  const t = tzIn();
  const valid = (z) => ctx.DLZMOD_tzValid(z, ctx.DLZMOD_tzPaths(t.opts));
  assert.ok(valid("Europe/Amsterdam") && valid("America/Argentina/Buenos_Aires") && valid("Etc/UTC"));
  for (const z of ["Europe/Paris", "", "Europe", "notazone", "../zoneinfo/Europe/Amsterdam", "Europe/../Europe/London",
    "/Europe/London", "Europe/London/", "Europe\\London", "Europe/London\0", 42, null, "a/b/c/d",
    "right/Europe/Amsterdam", "posix/Europe/Amsterdam", "Factory", "posixrules"]) {
    assert.strictEqual(valid(z), false, JSON.stringify(z));
  }
});
test("time zone: the one set is the link's, else /etc/timezone's, else UTC (stock)", () => {
  const t = tzIn();
  const cur = () => ctx.DLZMOD_tzCurrent(ctx.DLZMOD_tzPaths(t.opts));
  assert.strictEqual(cur(), "Etc/UTC", "neither");
  fs.writeFileSync(t.opts.timezone, "Europe/London\n");
  assert.strictEqual(cur(), "Europe/London");
  fs.writeFileSync(t.opts.timezone, "Mars/Olympus\n");
  assert.strictEqual(cur(), "Etc/UTC", "a name the mixer does not have");
  if (process.platform !== "win32") {
    fs.symlinkSync(t.zi + "/Europe/Amsterdam", t.opts.localtime);
    assert.strictEqual(cur(), "Europe/Amsterdam", "the link wins");
  }
});
test("time zone: the offset and the time there", () => {
  const winter = new Date("2026-01-15T12:00:00Z"), summer = new Date("2026-07-15T12:00:00Z");
  assert.deepStrictEqual(plain(ctx.DLZMOD_tzInfo("Europe/Amsterdam", winter)), { offset: "UTC+01:00", time: "13:00" });
  assert.deepStrictEqual(plain(ctx.DLZMOD_tzInfo("Europe/Amsterdam", summer)), { offset: "UTC+02:00", time: "14:00" });
  assert.deepStrictEqual(plain(ctx.DLZMOD_tzInfo("Etc/UTC", winter)), { offset: "UTC", time: "12:00" });
  assert.deepStrictEqual(plain(ctx.DLZMOD_tzInfo("America/Argentina/Buenos_Aires", winter)),
    { offset: "UTC-03:00", time: "09:00" });
  assert.deepStrictEqual(plain(ctx.DLZMOD_tzInfo("Mars/Olympus", winter)), { offset: "", time: "" });
});
test("time zone: the status for everyone; a change from the screen or a paired device only", async () => {
  const t = tzIn();
  const r = tzRun();
  const s1 = [];
  await ctx.DLZMOD_time({ op: "status" }, remoteTo(s1), Object.assign({ run: r.run }, t.opts));
  assert.strictEqual(timeOf(s1, "DLZMOD_TIME_STATE")[0].zone, "Etc/UTC");
  await ctx.DLZMOD_time({ op: "set", zone: "Europe/Amsterdam" }, remoteTo(s1), Object.assign({ run: r.run }, t.opts));
  assert.strictEqual(timeOf(s1, "DLZMOD_TIME_RESULT")[0].ok, false, "an unpaired device");
  assert.deepStrictEqual([t.links, r.calls, fs.existsSync(t.opts.timezone)], [[], [], false], "nothing changed");
  for (const send of [sendTo([]), Object.assign(() => {}, { dlzmodPaired: true })]) {
    t.links.length = 0;
    r.calls.length = 0;
    await ctx.DLZMOD_time({ op: "set", zone: "Europe/Amsterdam" }, send, Object.assign({ run: r.run }, t.opts));
    assert.deepStrictEqual(plain(t.links), [[t.zi + "/Europe/Amsterdam", t.opts.localtime]]);
    assert.strictEqual(fs.readFileSync(t.opts.timezone, "utf8"), "Europe/Amsterdam\n");
    assert.deepStrictEqual(r.calls, [["/sbin/hwclock", "--systz", "--utc"]], "the kernel's offset, nothing else");
  }
});
test("time zone: a change says what it did; an unknown zone changes nothing; a failing hwclock: within a minute", async () => {
  const t = tzIn();
  const r = tzRun();
  const s1 = [];
  await ctx.DLZMOD_time({ op: "set", zone: "Europe/London" }, sendTo(s1), Object.assign({ run: r.run }, t.opts));
  assert.deepStrictEqual(timeOf(s1, "DLZMOD_TIME_RESULT"), [{ ok: true, text: "Time zone: Europe/London" }]);
  assert.strictEqual(timeOf(s1, "DLZMOD_TIME_STATE")[0].zone, "Europe/London", "the new status after it");
  const s2 = [];
  t.links.length = 0;
  for (const zone of ["Mars/Olympus", "../../etc/passwd", "notazone", undefined]) {
    await ctx.DLZMOD_time({ op: "set", zone: zone }, sendTo(s2), Object.assign({ run: r.run }, t.opts));
  }
  assert.ok(timeOf(s2, "DLZMOD_TIME_RESULT").every((x) => !x.ok && x.text === "Unknown time zone"));
  assert.deepStrictEqual(t.links, []);
  assert.strictEqual(fs.readFileSync(t.opts.timezone, "utf8"), "Europe/London\n");
  const s3 = [];
  const bad = tzRun(false);
  await ctx.DLZMOD_time({ op: "set", zone: "America/Argentina/Buenos_Aires" }, sendTo(s3),
    Object.assign({ run: bad.run }, t.opts));
  assert.deepStrictEqual(timeOf(s3, "DLZMOD_TIME_RESULT"),
    [{ ok: true, text: "Time zone: America/Argentina/Buenos Aires\nRecording times follow it within a minute." }]);
  const s4 = [];
  await ctx.DLZMOD_time({ op: "reboot" }, sendTo(s4), Object.assign({ run: r.run }, t.opts));
  assert.deepStrictEqual(timeOf(s4, "DLZMOD_TIME_RESULT"), [{ ok: false, text: "Unknown time action" }]);
});
if (process.platform !== "win32") {
  test("time zone: /etc/localtime becomes a link into zoneinfo, swapped in whole", () => {
    const t = tzIn();
    fs.writeFileSync(t.opts.localtime + ".dlzmod-new", "left from a power cut");
    fs.writeFileSync(t.opts.localtime, "stock's file");
    ctx.DLZMOD_tzLink(t.zi + "/Europe/Amsterdam", t.opts.localtime);
    assert.strictEqual(fs.readlinkSync(t.opts.localtime), t.zi + "/Europe/Amsterdam");
    assert.ok(!fs.existsSync(t.opts.localtime + ".dlzmod-new"));
  });
}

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
const NOW = Date.UTC(2026, 0, 31, 22, 58);   // 23:58 in Amsterdam
const clockOpts = (t, r, now = NOW) => Object.assign({ run: r.run, now: () => now }, t.opts);
const paired = (sent) => Object.assign((m) => sent.push(plain(m)), { dlzmodPaired: true });
const clockReset = () => {
  ctx.DLZMOD_timeRun.clock = null;
  ctx.DLZMOD_timeRun.busy = false;
  fs.rmSync(CLOCK_FILE, { force: true });
};
const amsterdam = () => {
  const t = tzIn();
  fs.writeFileSync(t.opts.timezone, "Europe/Amsterdam\n");
  return t;
};

test("clock: offsets and local times in a zone, both ways, across summer time", () => {
  assert.strictEqual(ctx.DLZMOD_tzOffsetMin("Europe/Amsterdam", Date.UTC(2026, 0, 1)), 60);
  assert.strictEqual(ctx.DLZMOD_tzOffsetMin("Europe/Amsterdam", Date.UTC(2026, 6, 1)), 120);
  assert.strictEqual(ctx.DLZMOD_tzOffsetMin("Asia/Kolkata", Date.UTC(2026, 0, 1)), 330);
  assert.strictEqual(ctx.DLZMOD_tzOffsetMin("America/St_Johns", Date.UTC(2026, 0, 1)), -210);
  assert.strictEqual(ctx.DLZMOD_tzOffsetMin("Etc/UTC", Date.UTC(2026, 0, 1)), 0);
  assert.ok(isNaN(ctx.DLZMOD_tzOffsetMin("Mars/Olympus", 0)));
  assert.deepStrictEqual(plain(ctx.DLZMOD_tzLocal("Europe/Amsterdam", NOW)),
    { y: 2026, mo: 1, d: 31, h: 23, mi: 58, date: "Sat 31 Jan 2026" });
  assert.strictEqual(ctx.DLZMOD_tzLocal("Mars/Olympus", NOW), null);
  const at = (zone, y, mo, d, h, mi) => ctx.DLZMOD_tzEpoch(zone, { y, mo, d, h, mi });
  assert.strictEqual(at("Europe/Amsterdam", 2026, 1, 31, 23, 58), NOW);
  assert.strictEqual(at("Europe/Amsterdam", 2026, 7, 1, 12, 0), Date.UTC(2026, 6, 1, 10, 0), "summer: +2");
  assert.strictEqual(at("America/New_York", 2026, 3, 8, 1, 59), Date.UTC(2026, 2, 8, 6, 59), "just before the change");
  assert.strictEqual(at("America/New_York", 2026, 3, 8, 3, 0), Date.UTC(2026, 2, 8, 7, 0), "just after it");
  assert.strictEqual(at("Europe/Amsterdam", 2026, 3, 29, 2, 30), Date.UTC(2026, 2, 29, 1, 30),
    "a time skipped in spring: an hour later (03:30 summer time)");
  assert.strictEqual(at("Europe/Amsterdam", 2028, 2, 29, 12, 0), Date.UTC(2028, 1, 29, 11, 0), "a leap day");
  for (const f of [[2027, 2, 29, 12, 0], [2026, 13, 1, 0, 0], [2026, 4, 31, 0, 0], [2026, 1, 1, 24, 0],
    [2026, 1, 1, 0, 60], [2024, 12, 31, 23, 59], [2100, 1, 1, 0, 0], [2026.5, 1, 1, 0, 0], ["2026", 1, 1, 0, 0]]) {
    assert.ok(isNaN(at("Europe/Amsterdam", ...f)), JSON.stringify(f));
  }
  assert.ok(isNaN(ctx.DLZMOD_tzEpoch("Europe/Amsterdam", undefined)));
  assert.ok(isNaN(at("Mars/Olympus", 2026, 1, 1, 0, 0)));
});
test("clock: in sync with the internet once chronyc says so, then not asked again; asked at most every 10 s", async () => {
  clockReset();
  const r = clockRun();
  assert.strictEqual(await ctx.DLZMOD_clockSource(r.run), "");
  assert.strictEqual(await ctx.DLZMOD_clockSource(r.run), "", "10 s not over: the last answer");
  assert.strictEqual(r.calls.length, 1);
  assert.deepStrictEqual(r.calls[0], ["/usr/bin/chronyc", "-c", "tracking"]);
  ctx.DLZMOD_clock().asked -= 10000;
  const synced = clockRun({ leap: "Normal" });
  assert.strictEqual(await ctx.DLZMOD_clockSource(synced.run), "internet");
  ctx.DLZMOD_clock().asked -= 10000;
  assert.strictEqual(await ctx.DLZMOD_clockSource(r.run), "internet", "stays so");
  assert.strictEqual(r.calls.length, 1, "and chronyc is not asked again");
  clockReset();
  const broken = async () => ({ ok: false, out: "", err: "506 Cannot talk to daemon" });
  assert.strictEqual(await ctx.DLZMOD_clockSource(broken), "", "no chronyd: not in sync");
  clockReset();
  assert.strictEqual(await ctx.DLZMOD_clockSource(clockRun({ leap: "Insert second" }).run), "internet");
});
test("clock: the status has the date and time in the zone and where they came from", async () => {
  clockReset();
  const t = amsterdam();
  const s = [];
  await ctx.DLZMOD_time({ op: "status" }, remoteTo(s), clockOpts(t, clockRun()));
  assert.deepStrictEqual(timeOf(s, "DLZMOD_TIME_STATE"), [{ zone: "Europe/Amsterdam", offset: "UTC+01:00", time: "23:58",
    local: { y: 2026, mo: 1, d: 31, h: 23, mi: 58, date: "Sat 31 Jan 2026" }, clock: "" }]);
});
test("clock by hand: in the mixer's zone, saved at once; also back; from the screen or a paired device only", async () => {
  const t = amsterdam();
  for (const send of [sendTo, paired]) {
    clockReset();
    const r = clockRun();
    const s = [];
    await ctx.DLZMOD_time({ op: "clock", time: { y: 2025, mo: 7, d: 1, h: 12, mi: 30 } }, send(s), clockOpts(t, r));
    assert.deepStrictEqual(r.sets(), [["/usr/bin/date", "-u", "-s", "@" + Date.UTC(2025, 6, 1, 10, 30) / 1000 + ".000"],
      ["/usr/local/sbin/dlzmod-clock", "save"]], "back half a year, in summer time");
    assert.deepStrictEqual(timeOf(s, "DLZMOD_TIME_RESULT"), [{ ok: true, text: "Clock set: Tue 1 Jul 2025  12:30" }]);
    assert.strictEqual(timeOf(s, "DLZMOD_TIME_STATE")[0].clock, "hand", "the new status after it");
  }
  clockReset();
  const r = clockRun();
  const s = [];
  await ctx.DLZMOD_time({ op: "clock", now: NOW + 3600000 }, remoteTo(s), clockOpts(t, r));
  assert.deepStrictEqual(timeOf(s, "DLZMOD_TIME_RESULT"),
    [{ ok: false, text: "The time can only be changed on the\nmixer's own screen or a paired device." }]);
  assert.deepStrictEqual(r.sets(), [], "an unpaired device: nothing run");
  const s2 = [];
  await ctx.DLZMOD_time({ op: "clock", now: Date.UTC(2026, 9, 28, 14, 35, 8, 250) }, paired(s2), clockOpts(t, r));
  assert.deepStrictEqual(r.sets()[0], ["/usr/bin/date", "-u", "-s", "@" + Date.UTC(2026, 9, 28, 14, 35, 8) / 1000 + ".250"],
    "a browser's own time, to the millisecond");
  assert.deepStrictEqual(timeOf(s2, "DLZMOD_TIME_RESULT"), [{ ok: true, text: "Clock set: Wed 28 Oct 2026  15:35" }]);
});
test("clock by hand: refused with internet, outside the years, for a wrong date; failures say so", async () => {
  const t = amsterdam();
  clockReset();
  const synced = clockRun({ leap: "Normal" });
  const s = [];
  await ctx.DLZMOD_time({ op: "clock", time: { y: 2026, mo: 1, d: 1, h: 0, mi: 0 } }, sendTo(s), clockOpts(t, synced));
  assert.deepStrictEqual(timeOf(s, "DLZMOD_TIME_RESULT"),
    [{ ok: false, text: "The clock is set from the internet:\nit is right and cannot be changed." }]);
  assert.deepStrictEqual(synced.sets(), []);
  clockReset();
  const r = clockRun();
  const s2 = [];
  for (const a of [{ time: { y: 2024, mo: 12, d: 31, h: 23, mi: 59 } }, { time: { y: 2026, mo: 2, d: 30, h: 0, mi: 0 } },
    { now: Date.UTC(2100, 0, 1) }, { now: "soon" }, { now: null }, {}]) {
    await ctx.DLZMOD_time(Object.assign({ op: "clock" }, a), sendTo(s2), clockOpts(t, r));
  }
  assert.ok(timeOf(s2, "DLZMOD_TIME_RESULT").every((x) => !x.ok && x.text === "Not a date the mixer takes (2025 to 2099)"));
  assert.strictEqual(timeOf(s2, "DLZMOD_TIME_RESULT").length, 6);
  assert.deepStrictEqual(r.sets(), []);
  const s3 = [];
  const noDate = clockRun({ date: false });
  await ctx.DLZMOD_time({ op: "clock", now: NOW }, sendTo(s3), clockOpts(t, noDate));
  assert.deepStrictEqual(timeOf(s3, "DLZMOD_TIME_RESULT"), [{ ok: false, text: "The clock could not be set" }]);
  assert.deepStrictEqual(noDate.sets().length, 1, "no save after a failed set");
  assert.strictEqual(ctx.DLZMOD_clock().how, "", "nor a new source");
  const s4 = [];
  await ctx.DLZMOD_time({ op: "clock", now: NOW }, sendTo(s4), clockOpts(t, clockRun({ save: false })));
  assert.deepStrictEqual(timeOf(s4, "DLZMOD_TIME_RESULT"),
    [{ ok: true, text: "Clock set: Sat 31 Jan 2026  23:58\nIt is saved within a minute." }]);
});
test("clock from a browser at connect: paired only, forward only (over 5 s), sane years, not after internet or by hand", async () => {
  const t = amsterdam();
  const sync = async (send, now, r, at = NOW) => {
    const s = [];
    await ctx.DLZMOD_time({ op: "sync", now: now }, send(s), clockOpts(t, r, at));
    assert.deepStrictEqual(s, [], "no answer");
  };
  clockReset();
  const r = clockRun();
  await sync(sendTo, NOW + 3600000, r);
  await sync(remoteTo, NOW + 3600000, r);
  await sync(paired, NOW + 5000, r);
  await sync(paired, NOW - 3600000, r);
  await sync(paired, Date.UTC(2100, 0, 1), r);
  await sync(paired, "later", r);
  assert.deepStrictEqual(r.sets(), [], "the screen, an unpaired device, 5 s, back, 2100, no number: nothing");
  await sync(paired, NOW + 3600000, r);
  assert.deepStrictEqual(r.sets(), [["/usr/bin/date", "-u", "-s", "@" + (NOW + 3600000) / 1000 + ".000"],
    ["/usr/local/sbin/dlzmod-clock", "save"]]);
  assert.strictEqual(ctx.DLZMOD_clock().how, "device");
  await sync(paired, NOW + 7200000, r, NOW + 3600000);
  assert.strictEqual(r.sets().length, 4, "another device further ahead: forward again");
  ctx.DLZMOD_clock().how = "hand";
  await sync(paired, NOW + 9000000, r, NOW + 7200000);
  assert.strictEqual(r.sets().length, 4, "a time set by hand stays");
  clockReset();
  const synced = clockRun({ leap: "Normal" });
  await sync(paired, NOW + 3600000, synced);
  assert.deepStrictEqual(synced.sets(), [], "in sync with the internet");
});

test("clock: a browser's time and a time set by hand meanwhile do not both run (busy while chronyc is asked)", async () => {
  const t = amsterdam();
  clockReset();
  let answer;
  const r = clockRun();
  const slow = async (file, args) => {
    if (file === "/usr/bin/chronyc") await new Promise((res) => (answer = res));
    return r.run(file, args);
  };
  const pending = ctx.DLZMOD_time({ op: "sync", now: NOW + 3600000 }, paired([]), clockOpts(t, { run: slow }));
  const s = [];
  await ctx.DLZMOD_time({ op: "clock", time: { y: 2026, mo: 1, d: 1, h: 0, mi: 0 } }, sendTo(s), clockOpts(t, r));
  assert.deepStrictEqual(timeOf(s, "DLZMOD_TIME_RESULT"),
    [{ ok: false, text: "Still busy with the last change, try again in a moment" }]);
  answer();
  await pending;
  assert.deepStrictEqual(r.sets().map((c) => c[0]), ["/usr/bin/date", "/usr/local/sbin/dlzmod-clock"], "one set, the browser's");
  assert.strictEqual(ctx.DLZMOD_timeRun.busy, false);
  clockReset();
  ctx.DLZMOD_clock().how = "hand";
  await ctx.DLZMOD_time({ op: "sync", now: NOW + 3600000 }, paired([]), clockOpts(t, r));
  assert.strictEqual(ctx.DLZMOD_timeRun.busy, false, "a refused sync lets go too");
});
test("clock: hand and device outlast a restart of the mixer software (#208); internet is asked again", async () => {
  const t = amsterdam();
  const restart = () => {
    ctx.DLZMOD_timeRun.clock = null;   // a new server process: only the file is left
    ctx.DLZMOD_timeRun.busy = false;
  };
  clockReset();
  await ctx.DLZMOD_time({ op: "clock", time: { y: 2026, mo: 1, d: 1, h: 0, mi: 0 } }, sendTo([]), clockOpts(t, clockRun()));
  assert.strictEqual(fs.readFileSync(CLOCK_FILE, "utf8"), "hand\n");
  restart();
  const r = clockRun();
  assert.strictEqual(await ctx.DLZMOD_clockSource(r.run), "hand", "by hand, after the restart");
  await ctx.DLZMOD_time({ op: "sync", now: NOW + 3600000 }, paired([]), clockOpts(t, r));
  assert.deepStrictEqual(r.sets(), [], "a browser's time still does not move it");
  ctx.DLZMOD_clock().asked = process.uptime() * 1000;
  assert.strictEqual(await ctx.DLZMOD_recStamp(Object.assign({ on: 1, run: r.run, now: () => NOW }, t.opts)), "2026-01-31_2358", "and the date in names");
  clockReset();
  await ctx.DLZMOD_time({ op: "sync", now: NOW + 3600000 }, paired([]), clockOpts(t, clockRun()));
  restart();
  assert.strictEqual(await ctx.DLZMOD_clockSource(clockRun().run), "device", "a browser's time, after the restart");
  ctx.DLZMOD_clock().asked -= 10000;
  assert.strictEqual(await ctx.DLZMOD_clockSource(clockRun({ leap: "Normal" }).run), "internet");
  restart();
  assert.strictEqual(await ctx.DLZMOD_clockSource(clockRun().run), "device", "internet is not kept: asked again");
  for (const junk of ["internet\n", "", "hand device", "x"]) {
    fs.writeFileSync(CLOCK_FILE, junk);
    restart();
    assert.strictEqual(await ctx.DLZMOD_clockSource(clockRun().run), "", JSON.stringify(junk) + ": not set");
  }
  clockReset();
  assert.strictEqual(await ctx.DLZMOD_clockSource(clockRun().run), "", "no file (a power-off): not set");
  ctx.DLZMOD_clockFile = () => path.join(CLOCK_FILE, "no-such-dir", "f");
  try {
    clockReset();
    const s = [];
    await ctx.DLZMOD_time({ op: "clock", time: { y: 2026, mo: 1, d: 1, h: 0, mi: 0 } }, sendTo(s), clockOpts(t, clockRun()));
    assert.strictEqual(timeOf(s, "DLZMOD_TIME_RESULT")[0].ok, true, "a file that cannot be written: the clock is set all the same");
  } finally {
    ctx.DLZMOD_clockFile = () => CLOCK_FILE;
    clockReset();
  }
});
test("clock by hand: the picker's years are the zone's (1 Jan 2025 00:30 in Amsterdam is 2024 in UTC)", async () => {
  const t = amsterdam();
  clockReset();
  const r = clockRun();
  const s = [];
  await ctx.DLZMOD_time({ op: "clock", time: { y: 2025, mo: 1, d: 1, h: 0, mi: 30 } }, sendTo(s), clockOpts(t, r));
  assert.deepStrictEqual(r.sets()[0], ["/usr/bin/date", "-u", "-s", "@" + Date.UTC(2024, 11, 31, 23, 30) / 1000 + ".000"]);
  assert.strictEqual(timeOf(s, "DLZMOD_TIME_RESULT")[0].ok, true);
});

// #14: date and time in recording names
const stampOpts = (how, o = {}) => {
  clockReset();
  ctx.DLZMOD_clock().how = how;
  ctx.DLZMOD_clock().asked = process.uptime() * 1000;   // chronyc not asked again within 10 s
  return Object.assign({ on: 1, run: clockRun().run, now: () => NOW }, amsterdam().opts, o);
};
// the clock's state and the hub's getDataKey left as found, also after a failed assertion
const stampTest = (name, fn) => test(name, async () => {
  try {
    await fn();
  } finally {
    delete ctx.getDataKey;
    clockReset();
  }
});
stampTest("recording date: in the mixer's zone, only when on and the clock was set this start", async () => {
  for (const how of ["internet", "hand", "device"]) {
    assert.strictEqual(await ctx.DLZMOD_recStamp(stampOpts(how)), "2026-01-31_2358", how);
  }
  assert.strictEqual(await ctx.DLZMOD_recStamp(stampOpts("")), "", "the saved time: no date");
  assert.strictEqual(await ctx.DLZMOD_recStamp(stampOpts("internet", { on: 0 })), "", "off");
  assert.strictEqual(await ctx.DLZMOD_recStamp(stampOpts("hand", { now: () => Date.UTC(2026, 6, 4, 7, 5) })),
    "2026-07-04_0905", "summer time, two digits");
  clockReset();
  assert.strictEqual(await ctx.DLZMOD_recStamp(Object.assign({ on: 1, run: clockRun({ leap: "Normal" }).run,
    now: () => NOW }, amsterdam().opts)), "2026-01-31_2358", "chronyc asked: in sync");
});
stampTest("recording date: off when the setting was never made, from the setting when it was", async () => {
  const o = stampOpts("hand");
  delete o.on;
  assert.strictEqual(await ctx.DLZMOD_recStamp(o), "", "no getDataKey (never set)");
  ctx.getDataKey = (k) => (k === "dlzmod.recDate" ? 1 : undefined);
  assert.strictEqual(await ctx.DLZMOD_recStamp(o), "2026-01-31_2358");
});
// (the upper bound well below chronyc's own 5 s, with room for a busy test machine)
stampTest("recording date: a hung chronyc delays the start by at most 1 s, then no date", async () => {
  clockReset();
  const t0 = Date.now();
  const hung = () => new Promise(() => {});
  assert.strictEqual(await ctx.DLZMOD_recStamp(Object.assign({ on: 1, run: hung, now: () => NOW }, amsterdam().opts)), "");
  const dt = Date.now() - t0;
  assert.ok(dt >= 900 && dt < 3000, dt + " ms");
});
stampTest("recName: the date after the animal, the number still first", async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dlzrec-")), "DLZ_Creator_XS_Recordings");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "REC_0011_owl_2026-01-30_1015.wav"), "");
  assert.match(await recName(dir, [], stampOpts("internet")), /^REC_0012_[a-z]{2,10}_2026-01-31_2358$/);
  assert.match(await recName(dir, [], stampOpts("")), NAME("0012"));
});

// a knob on its stand-in (#238): a hub with K.N.key set, what the screen gets, what faderlink is sent
function knobHub(keys = { "K.0.key": "a.0.pan" }) {
  ctx.DLZMOD_knobCatchState = null;
  const hub = { send: { dlzmodLocal: true }, sent: [], broadcast: (e, m) => hub.sent.push(plain(m)) };
  hub.resets = [];
  hub.get = (k) => keys[k];
  hub.set = (k, v) => hub.resets.push([k, v]);
  hub.turn = (k, v) => ctx.DLZMOD_knobCatch(k, v, hub, hub.get, hub.set);
  hub.steps = () => hub.sent.map((m) => m.data.steps);
  return hub;
}

test("knob stand-in: a change becomes steps for the screen and stays out of the hub", () => {
  const hub = knobHub();
  assert.strictEqual(hub.turn("a.0.pan", 0.5125), true);
  assert.deepStrictEqual(hub.sent, [{ cmd: "DLZMOD_KNOB", id: 0, data: { knob: 0, steps: 1 } }]);
  assert.strictEqual(hub.turn("a.0.pan", 0.5625), true);
  assert.deepStrictEqual(hub.steps(), [1, 4], "from the value before, one click can be several steps");
  assert.strictEqual(hub.turn("a.0.pan", 0.525), true);
  assert.deepStrictEqual(hub.steps(), [1, 4, -3], "back again");
  assert.strictEqual(hub.turn("a.0.pan", 0.525), true);
  assert.strictEqual(hub.sent.length, 3, "no move, no message");
  assert.deepStrictEqual(hub.resets, []);
});

test("knob stand-in: ordinary key when the knob is not on it, not from the mixer or no number", () => {
  const hub = knobHub({ "K.0.key": "a.0.mix", "K.1.key": "a.1.pan" });
  assert.strictEqual(hub.turn("a.0.pan", 0.6), false, "knob 1 is on Mackie's key");
  assert.strictEqual(hub.turn("f.0.pan", 0.6), false, "knob 3 has no stand-in");
  assert.strictEqual(hub.turn("i.0.pan", 0.6), false, "not a stand-in");
  assert.strictEqual(hub.turn("a.1.pan", "0.6"), false);
  hub.send.dlzmodLocal = false;
  assert.strictEqual(hub.turn("a.1.pan", 0.6), false, "another device");
  assert.deepStrictEqual(hub.sent, []);
});

test("knob stand-in: each knob has its own key and place", () => {
  const hub = knobHub({ "K.0.key": "a.0.pan", "K.1.key": "a.1.pan", "K.2.key": "f.0.pan", "K.3.key": "f.1.pan" });
  ["a.0.pan", "a.1.pan", "f.0.pan", "f.1.pan"].forEach((k, n) => hub.turn(k, 0.5 + (n + 1) * 0.0125));
  assert.deepStrictEqual(hub.sent.map((m) => [m.data.knob, m.data.steps]), [[0, 1], [1, 2], [2, 3], [3, 4]]);
  hub.turn("a.0.pan", 0.525);
  assert.deepStrictEqual(plain(hub.sent[4].data), { knob: 0, steps: 1 }, "knob 1 counts from its own value");
});

test("knob stand-in: a page taking the knob puts faderlink's copy on the middle", () => {
  const hub = knobHub({ "K.0.key": "a.0.mix" });
  assert.strictEqual(hub.turn("K.0.key", "a.0.pan"), false, "K.N.key itself goes on");
  assert.deepStrictEqual(hub.resets, [["a.0.pan", 0.5]]);
  assert.strictEqual(hub.turn("K.1.key", "a.0.pan"), false, "another knob's key");
  assert.strictEqual(hub.turn("K.0.key", "i.0.pan"), false);
  assert.strictEqual(hub.resets.length, 1);
  const on = knobHub();
  on.turn("a.0.pan", 0.6);
  on.turn("K.0.key", "a.0.pan");
  assert.deepStrictEqual(on.resets, [], "the same panel set again: nothing moves under a turn");
  assert.strictEqual(on.turn("a.0.pan", 0.6125), true);
  assert.deepStrictEqual(on.steps(), [8, 1]);
});

test("knob stand-in: near an end it goes back to the middle, a change on its way still counts once", () => {
  const hub = knobHub();
  hub.turn("a.0.pan", 0.7625);   // 21 steps: past a quarter
  assert.deepStrictEqual(hub.resets, [["a.0.pan", 0.5]]);
  hub.turn("a.0.pan", 0.775);    // sent before faderlink had the reset
  assert.deepStrictEqual(hub.steps(), [21, 1], "from the old place, not 22 from the middle");
  assert.strictEqual(hub.resets.length, 1, "one reset is on its way");
  hub.turn("a.0.pan", 0.5125);   // the reset arrived
  assert.deepStrictEqual(hub.steps(), [21, 1, 1]);
  hub.turn("a.0.pan", 0.525);
  assert.deepStrictEqual(hub.steps(), [21, 1, 1, 1]);
  const down = knobHub();
  down.turn("a.0.pan", 0.2375);
  assert.deepStrictEqual(down.resets, [["a.0.pan", 0.5]]);
  assert.deepStrictEqual(down.steps(), [-21]);
});

test("knob stand-in: a long turn adds up exactly and never reaches an end", () => {
  const hub = knobHub();
  let copy = 0.5;
  hub.set = (k, v) => (copy = v);
  for (let i = 0; i < 400; i++) {
    copy = Math.min(1, copy + 3 * 0.0125);
    hub.turn("a.0.pan", Number(copy.toFixed(6)));   // faderlink's %f
    assert.ok(copy < 1, "reached the end at turn " + i);
  }
  assert.strictEqual(hub.steps().reduce((a, b) => a + b, 0), 1200);
});

test("knob stand-in: a jump no turn makes moves nothing", () => {
  const hub = knobHub();
  assert.strictEqual(hub.turn("a.0.pan", 0.95), true);
  assert.deepStrictEqual(hub.sent, []);
  assert.deepStrictEqual(hub.resets, [["a.0.pan", 0.5]]);
  hub.turn("a.0.pan", 0.5125);
  assert.deepStrictEqual(hub.steps(), [1]);
});

// #23: a level from faderlink goes to the channel its knob (XS) or fader (full-size) is set to
test("controls: patch.py remaps a message before stock's key loop, on socket.io connections only", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "patch.py"), "utf8");
  assert.ok(/"DLZMOD_sleepKeys\(e,t\);DLZMOD_ctlRemap\(e,t\);for\(const\[a,i\]of Object\.entries\(e\)\)/.test(src), "before the loop");
  assert.ok(src.includes("t.send.dlzmodSio=!0;"), "socket.io connections stamped");
});
test("controls: a knob or fader moves its level to the chosen channel, both models", () => {
  const sio = () => {};
  sio.dlzmodLocal = true;
  sio.dlzmodSio = true;
  const remap = (msg, raw, lite, send = sio) => {
    ctx.DLZMOD_ctlRemap(msg, { send }, (k) => (k === "dlzmod.controls" ? raw : undefined), lite);
    return plain(msg);
  };
  assert.deepStrictEqual(remap({ "s.mix": -10 }, "", 1), { "s.mix": -10 }, "stock: as it came");
  assert.deepStrictEqual(remap({ "s.mix": -10, "i.0.mute": 1 }, "s=m", 1), { "i.0.mute": 1, "m.mix": -10 });
  assert.deepStrictEqual(remap({ "i.0.mix": -5, "s.mix": -20 }, "i.0=s,s=i.0", 1), { "s.mix": -5, "i.0.mix": -20 },
    "a swap in one message: neither overwrites the other");
  assert.deepStrictEqual(remap({ "s.mix": -10 }, "s=m,m=s", 0), { "m.mix": -10 }, "full-size: samples fader on LR");
  assert.deepStrictEqual(remap({ "m.mix": -3 }, "s=m,m=s", 0), { "s.mix": -3 });
  assert.deepStrictEqual(remap({ "v.0.mix": -10 }, "s=v.0", 1), { "v.0.mix": -10 }, "only a control's stock channel");
  assert.deepStrictEqual(remap({ "s.mix": -10 }, "s=v.0", 0), { "s.mix": -10 }, "no virtual strips on the full-size");
  assert.deepStrictEqual(remap({ "s.mix": -10 }, "i.0=s", 1), { "s.mix": -10 }, "two on one: stock");
  // the screen (TCP), a phone, a socket.io connection from elsewhere: as they came
  const screen = () => {};
  screen.dlzmodLocal = true;
  const far = () => {};
  far.dlzmodSio = true;
  for (const send of [screen, far, () => {}]) {
    assert.deepStrictEqual(remap({ "s.mix": -10 }, "s=m", 1, send), { "s.mix": -10 });
  }
  ctx.DLZMOD_ctlRemap(null, { send: sio });
  ctx.DLZMOD_ctlRemap({ "s.mix": 1 }, null);
});

test("controls: mute and solo go with the knob; one the channel does not have does nothing, its LED put back", async () => {
  const sent = [];
  const sio = () => {};
  sio.dlzmodLocal = true;
  sio.dlzmodSio = true;
  const state = { "dlzmod.controls": "s=m,i.0=v.0,v.0=i.0", "m.mute": 1 };
  const get = (k) => state[k];
  ctx.DLZMOD_ctlFader = { send: (m) => sent.push(plain(m)) };
  try {
    const msg = { "i.0.mute": 1, "i.0.solo": 0, "s.solo": 1, "i.1.mute": 0 };
    ctx.DLZMOD_ctlRemap(msg, { send: sio }, get, 1);
    assert.deepStrictEqual(plain(msg), { "i.1.mute": 0, "v.0.mute": 1, "v.0.solo": 0 }, "LR has no solo: dropped");
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(sent, [{ "s.solo": 0 }], "the knob's solo LED back to LR's (none)");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

test("controls: a knob or fader on the pads mutes them, its LED shows their mute (#276)", async () => {
  const sent = [];
  const sio = () => {};
  sio.dlzmodLocal = true;
  sio.dlzmodSio = true;
  const state = { "dlzmod.controls": "i.0=s,s=i.0", "s.mute": 1 };
  const get = (k) => state[k];
  ctx.DLZMOD_ctlFader = { send: (m) => sent.push(plain(m)) };
  try {
    const msg = { "i.0.mute": 0 };
    ctx.DLZMOD_ctlRemap(msg, { send: sio }, get, 0);
    assert.deepStrictEqual(plain(msg), { "s.mute": 0 }, "fader 1 on the pads: their mute");
    assert.strictEqual(ctx.DLZMOD_ctlLedOf("s", "mute", get), 1, "its LED: the pads' mute");
    assert.strictEqual(ctx.DLZMOD_ctlLedOf("m", "solo", get), 0, "LR's solo still none");
    const src = fs.readFileSync(path.join(__dirname, "..", "patch.py"), "utf8");
    assert.ok(src.includes(`'if("m.solo"!=a){'`), "the hub keeps s.mute, refuses only m.solo");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

test("controls: the LEDs under a knob show its channel, only on faderlink's connection", async () => {
  const sent = [];
  const tick = () => new Promise((r) => setImmediate(r));
  const sio = () => {};
  sio.dlzmodLocal = true;
  sio.dlzmodSio = true;
  const fader = { send: (m) => sent.push(plain(m)) };
  fader.send.dlzmodLocal = true;
  fader.send.dlzmodSio = true;
  const state = { "dlzmod.controls": "s=m", "m.mute": 1, "s.mute": 0, "s.colorhex": "#a276b3", "i.0.mute": 1 };
  const get = (k) => state[k];
  const leds = (msg, conn) => ctx.DLZMOD_ctlLeds(msg, conn, get, 1);
  ctx.DLZMOD_ctlFader = null;
  try {
    leds({ "m.mute": 1 });
    leds({ btStatus: 1, bt: 0 }, { send: () => {} });   // the screen or a phone: not faderlink
    const far = { send: () => {} };
    far.send.dlzmodSio = true;
    leds({ btStatus: 1, bt: 0 }, far);
    await tick();
    assert.strictEqual(ctx.DLZMOD_ctlFader, null, "no faderlink yet: nothing sent");
    leds({ btStatus: 1, bt: 0 }, fader);
    await tick();
    assert.deepStrictEqual(noButton(sent), [{ "s.mute": 1, "s.solo": 0, "s.colorhex": "#c2c2c2" }],
      "faderlink connects: knob 5's LEDs show LR (no solo, no colour of its own)");
    sent.length = 0;
    leds({ "m.mute": 0 });
    leds({ "s.colorhex": "#a276b3" });   // Samples' own change would overwrite it
    leds({ "i.0.mute": 1, recTime: 3 });   // knob 1 on its own channel: stock's message is right
    await tick();
    assert.deepStrictEqual(sent, [{ "s.mute": 1 }, { "s.colorhex": "#c2c2c2" }]);
    sent.length = 0;
    state["dlzmod.controls"] = "";
    leds({ "dlzmod.controls": "" });
    await tick();
    assert.strictEqual(Object.keys(sent[0]).length, 15, "back to stock: every LED its own channel again");
    assert.strictEqual(sent[0]["s.colorhex"], "#a276b3");
    assert.strictEqual(sent[0]["i.0.mute"], 1);
    sent.length = 0;
    leds({ btStatus: 1, bt: 0 }, fader);
    await tick();
    assert.deepStrictEqual(noButton(sent), [], "stock: nothing extra when faderlink connects");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

test("controls: with no knob or fader moved, a message's keys are not looked at; a new choice counts at once (#285)", async () => {
  const sent = [];
  const fader = { send: (m) => sent.push(plain(m)) };
  fader.send.dlzmodLocal = true;
  fader.send.dlzmodSio = true;
  const state = { "dlzmod.controls": "", "m.mute": 1, "s.mute": 0 };
  const get = (k) => state[k];
  // a message that counts how often its keys are listed
  let listed = 0;
  const counted = new Proxy({ "s.mute": 1 }, { ownKeys: (t) => (listed++, Reflect.ownKeys(t)) });
  ctx.DLZMOD_ctlFader = fader;
  try {
    ctx.DLZMOD_ctlLeds(counted, undefined, get, 1);
    state["dlzmod.controls"] = "a.0=a.1,a.1=a.0";   // the knobs next to the screen swapped: no channel knob moved
    ctx.DLZMOD_ctlLeds(counted, undefined, get, 1);
    assert.strictEqual(listed, 0, "no channel knob or fader moved: the keys not listed");
    state["dlzmod.controls"] = "s=m,m=s";   // the XS has no master control: its "m=s" is left out
    ctx.DLZMOD_ctlLeds({ "m.mute": 1 }, undefined, get, 1);
    ctx.DLZMOD_ctlLeds({ "m.mute": 1 }, undefined, get, 0);
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(sent, [{ "s.mute": 1 }, { "s.mute": 1, "m.mute": 0 }], "a choice made since: the LEDs follow at once, both models");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

test("controls: full-size LEDs: the samples and master faders swapped show each other's channel", async () => {
  const sent = [];
  const fader = { send: (m) => sent.push(plain(m)) };
  fader.send.dlzmodLocal = true;
  fader.send.dlzmodSio = true;
  const state = { "dlzmod.controls": "s=m,m=s", "m.mute": 1, "s.solo": 1, "s.colorhex": "#a276b3" };
  const get = (k) => state[k];
  ctx.DLZMOD_ctlFader = null;
  try {
    ctx.DLZMOD_ctlLeds({ btStatus: 1, bt: 0, "dlzmod.controls": "s=m,m=s" }, fader, get, 0);
    await new Promise((r) => setImmediate(r));
    sent.splice(0, sent.length, ...noButton(sent));
    assert.strictEqual(sent.length, 1);
    assert.deepStrictEqual([sent[0]["s.mute"], sent[0]["s.solo"], sent[0]["s.colorhex"]], [1, 0, "#c2c2c2"],
      "the samples fader shows LR: muted, no solo, no colour of its own");
    assert.deepStrictEqual([sent[0]["m.mute"], sent[0]["m.solo"], sent[0]["m.colorhex"]], [0, 1, "#a276b3"],
      "the master fader shows Samples (its LED keys; stock has no m.solo LED to worry about)");
    assert.strictEqual(Object.keys(sent[0]).length, 27, "a change of the choice with the connect: all nine");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

test("controls: before the file's lines ran, or with a failing state, stock's paths go on", () => {
  const had = ctx.DLZMOD_CTL_LED;
  ctx.DLZMOD_CTL_LED = undefined;
  try {
    ctx.DLZMOD_ctlLeds({ "i.0.mute": 1 }, undefined, () => {
      throw new Error("not called");
    }, 1);
  } finally {
    ctx.DLZMOD_CTL_LED = had;
  }
  const errs = [];
  const err = ctx.console.error;
  ctx.console.error = (...a) => errs.push(a.join(" "));
  ctx.DLZMOD_ctlFader = { send() {} };
  try {
    const boom = () => {
      throw new Error("state");
    };
    ctx.DLZMOD_ctlLeds({ "i.0.mute": 1 }, undefined, boom, 1);
    const sio = () => {};
    sio.dlzmodLocal = true;
    sio.dlzmodSio = true;
    ctx.DLZMOD_ctlRemap({ "s.mix": 1 }, { send: sio }, boom, 1);
  } finally {
    ctx.console.error = err;
    ctx.DLZMOD_ctlFader = null;
  }
  assert.strictEqual(errs.length, 2, "both said so: " + errs.join(" | "));
});

test("controls: 9/10, 11/12 and LR light in their colour by number; faderlink's own level copy kept current", async () => {
  const sent = [];
  const tick = () => new Promise((r) => setImmediate(r));
  const fader = { send: (m) => sent.push(plain(m)) };
  fader.send.dlzmodLocal = true;
  fader.send.dlzmodSio = true;
  const state = { "dlzmod.controls": "s=v.0,v.0=s", "v.0.color": 5, "s.mix": -20, "v.0.mix": -30 };
  const get = (k) => state[k];
  ctx.DLZMOD_ctlFader = null;
  try {
    ctx.DLZMOD_ctlLeds({ btStatus: 1, bt: 0 }, fader, get, 1);
    await tick();
    assert.strictEqual(sent[0]["s.colorhex"], "#ffc909", "knob 5 on 9/10: colour 5, as the screen draws it");
    sent.length = 0;
    state["v.0.color"] = 2;
    ctx.DLZMOD_ctlLeds({ "v.0.color": 2 }, undefined, get, 1);
    await tick();
    assert.deepStrictEqual(sent, [{ "s.colorhex": "#ee3524" }], "a new colour for 9/10 follows");
    sent.length = 0;
    const msg = { "s.mix": -5 };
    ctx.DLZMOD_ctlRemap(msg, { send: fader.send }, get, 1);
    assert.deepStrictEqual(plain(msg), { "v.0.mix": -5 });
    await tick();
    assert.deepStrictEqual(sent, [{ "v.0.mix": -5, "s.mix": -20 }],
      "faderlink's copy: 9/10 where the knob put it (a side knob steps from there), Samples its own");
    // two knobs that swapped, both in one message: each level where its knob put it, none put back
    sent.length = 0;
    state["dlzmod.controls"] = "i.0=p.0,p.0=i.0";
    state["i.0.mix"] = -40;
    state["p.0.mix"] = -50;
    const both = { "i.0.mix": -1, "p.0.mix": -2 };
    ctx.DLZMOD_ctlRemap(both, { send: fader.send }, get, 1);
    assert.deepStrictEqual(plain(both), { "p.0.mix": -1, "i.0.mix": -2 });
    await tick();
    assert.deepStrictEqual(sent, [{ "p.0.mix": -1, "i.0.mix": -2 }], "no old level over a moved one");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

test("controls: a channel knob on a phones mix; a side knob's own key is never taken for a channel knob's", async () => {
  const sent = [];
  const fader = { send: (m) => sent.push(plain(m)) };
  fader.send.dlzmodLocal = true;
  fader.send.dlzmodSio = true;
  const state = { "dlzmod.controls": "s=a.0,a.0=s", "a.0.mute": 1, "a.0.color": 0 };
  const get = (k) => state[k];
  ctx.DLZMOD_ctlFader = null;
  try {
    const msg = { "s.mix": -6, "s.solo": 1 };
    ctx.DLZMOD_ctlRemap(msg, { send: fader.send }, get, 1);
    assert.deepStrictEqual(plain(msg), { "a.0.mix": -6, "a.0.solo": 1 }, "knob 5 on Phones 1: level and solo");
    const side = { "a.1.mix": -3, "v.0.mix": -2 };
    ctx.DLZMOD_ctlRemap(side, { send: fader.send }, get, 1);
    assert.deepStrictEqual(plain(side), { "a.1.mix": -3, "v.0.mix": -2 }, "the side knobs' keys as they came");
    ctx.DLZMOD_ctlLeds({ btStatus: 1, bt: 0 }, fader, get, 1);
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(noButton(sent), [{ "s.mute": 1, "s.solo": 0, "s.colorhex": "#ea1a5b" }],
      "knob 5's lights show Phones 1, in Mackie's own colour for it (no number set); only the channel knobs");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

// #302: Diagnostic Logging's switch (the mixer's own screen) and Download Logs (a browser)
// the boot and its uptime for Diagnostic Logging's count, as /proc gives them on the mixer (not on Windows)
const diagSys = { boot: "boot-a", up: 120000 };
ctx.DLZMOD_diagSys = () => Object.assign({}, diagSys);
test("diag: on writes the marker and starts the pin log, off removes it and stops it; the status says which", async () => {
  const f = fakeNet();
  const sent = [];
  await net({ op: "diag", on: true }, sendTo(sent), f);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(f.diagFile, "utf8")), { boot: "boot-a", up: 120000, used: 0 },
    "the marker, for the next starts: counted from now");
  assert.deepStrictEqual(result(sent).map((r) => [r.ok, r.title]), [[true, "Diagnostic Logging"]]);
  assert.match(result(sent)[0].text, /for 7 days[^]*DLZDATA\/dlzmod-logs/);
  assert.ok(f.calls.some((c) => c.args.join(" ") === "start --no-block dlzmod-pinlog.service"), "the pin log now too");
  assert.strictEqual(sent.find((m) => m.cmd === "DLZMOD_NET_STATE").data.diag, true);
  const s2 = [];
  await net({ op: "diag", on: false }, sendTo(s2), f);
  assert.ok(!fs.existsSync(f.diagFile));
  assert.deepStrictEqual(result(s2).map((r) => [r.ok, r.text]), [[true, "Diagnostic logging is off."]]);
  assert.ok(f.calls.some((c) => c.args.join(" ") === "stop --no-block dlzmod-pinlog.service"));
  assert.strictEqual(s2.find((m) => m.cmd === "DLZMOD_NET_STATE").data.diag, false);
  // systemctl failing: the marker still follows the switch, and the answer says the pin log did not
  const s3 = [];
  await net({ op: "diag", on: true }, sendTo(s3), Object.assign(fakeNet({ fail: "systemctl" }), { diagFile: f.diagFile }));
  assert.ok(fs.existsSync(f.diagFile), "on from the next start");
  assert.deepStrictEqual(result(s3).map((r) => [r.ok, r.title]), [[false, "Diagnostic Logging"]]);
  assert.match(result(s3)[0].text, /from the next start[^]*could not be started now/);
  const s4 = [];
  await net({ op: "diag", on: false }, sendTo(s4), Object.assign(fakeNet({ fail: "systemctl" }), { diagFile: f.diagFile }));
  assert.ok(!fs.existsSync(f.diagFile), "off from the next start");
  assert.deepStrictEqual(result(s4).map((r) => r.ok), [false]);
  assert.match(result(s4)[0].text, /could not be stopped now/);
  // the card cannot save it (its folder is a file here): the answer under its own title, plainly
  const blocked = path.join(tmpDir("diagro"), "file");
  fs.writeFileSync(blocked, "");
  const s5 = [];
  await net({ op: "diag", on: true }, sendTo(s5), Object.assign(fakeNet(), { diagFile: path.join(blocked, "diag-on") }));
  assert.deepStrictEqual(result(s5).map((r) => [r.ok, r.title]), [[false, "Diagnostic Logging"]]);
  assert.match(result(s5)[0].text, /could not be changed/);
});
test("diag: turns itself off after 7 days of use, by uptime, whatever the clock does (#317)", async () => {
  const file = path.join(tmpDir("diagwatch"), "diag-on");
  const calls = [];
  const run = async (f, args) => (calls.push(args.join(" ")), { ok: true, out: "", err: "" });
  let sys = { boot: "b1", up: 60000 };
  const at = () => sys;
  const used = () => JSON.parse(fs.readFileSync(file, "utf8")).used;
  const cDate = vm.runInContext("Date", ctx);   // the server mod's own Date
  const realNow = cDate.now;
  try {
    fs.writeFileSync(file, ctx.DLZMOD_diagStamp(0, sys));
    // the clock steps three years ahead (offline since 2023, then online): only uptime counts
    cDate.now = () => realNow() + 3 * 365 * 864e5;
    sys = { boot: "b1", up: 60000 + 36e5 };
    assert.strictEqual(await ctx.DLZMOD_diagWatch(file, run, at), false, "an hour on, three years by the clock: still on");
    assert.strictEqual(used(), 36e5, "an hour counted");
    assert.ok(ctx.DLZMOD_diagWatchState.timer, "the check every 10 minutes");
    // and back again: nothing taken off, nothing added
    cDate.now = () => realNow() - 30 * 864e5;
    sys = { boot: "b1", up: 60000 + 2 * 36e5 };
    assert.strictEqual(await ctx.DLZMOD_diagWatchState.check(), false);
    assert.strictEqual(used(), 2 * 36e5, "the clock going back changes nothing");
    // a power-off for days, then a new start: its uptime up to the first check counts, not the days off
    sys = { boot: "b2", up: 120000 };
    assert.strictEqual(await ctx.DLZMOD_diagWatchState.check(), false);
    assert.strictEqual(used(), 2 * 36e5 + 120000, "the new start's uptime");
    // an uptime that seems to go back in the same boot adds nothing
    sys = { boot: "b2", up: 1000 };
    assert.strictEqual(await ctx.DLZMOD_diagWatchState.check(), false);
    assert.strictEqual(used(), 2 * 36e5 + 120000);
    // a marker from v0.6.x (empty) or one that cannot be read counts from 0, plus this start
    fs.writeFileSync(file, "");
    sys = { boot: "b3", up: 300000 };
    assert.strictEqual(await ctx.DLZMOD_diagWatchState.check(), false);
    assert.strictEqual(used(), 300000, "an old marker: this start only");
    fs.writeFileSync(file, "{not json");
    assert.strictEqual(await ctx.DLZMOD_diagWatchState.check(), false);
    assert.strictEqual(used(), 300000);
    // 7 days of use, over many starts: off, the marker removed and the pin log stopped
    fs.writeFileSync(file, ctx.DLZMOD_diagStamp(7 * 864e5 - 60000, { boot: "b3", up: 300000 }));
    sys = { boot: "b3", up: 300000 + 59000 };
    assert.strictEqual(await ctx.DLZMOD_diagWatchState.check(), false, "a second short: still on");
    assert.deepStrictEqual(calls, []);
    sys = { boot: "b3", up: 300000 + 60000 };
    assert.strictEqual(await ctx.DLZMOD_diagWatchState.check(), true, "7 days of use: off");
    assert.ok(!fs.existsSync(file), "the marker removed");
    assert.deepStrictEqual(calls, ["stop --no-block dlzmod-pinlog.service"], "the pin log stopped");
    assert.strictEqual(await ctx.DLZMOD_diagWatchState.check(), false, "off: nothing more to do");
    assert.ok(!fs.existsSync(file), "not written back");
    assert.strictEqual(calls.length, 1);
    // short starts still end it: each adds its uptime up to the first check
    fs.writeFileSync(file, ctx.DLZMOD_diagStamp(7 * 864e5 - 200000, { boot: "b3", up: 1 }));
    sys = { boot: "b4", up: 120000 };
    assert.strictEqual(await ctx.DLZMOD_diagWatchState.check(), false);
    sys = { boot: "b5", up: 120000 };
    assert.strictEqual(await ctx.DLZMOD_diagWatchState.check(), true, "two 2-minute starts later: off");
  } finally {
    cDate.now = realNow;
    clearInterval(ctx.DLZMOD_diagWatchState.timer);
  }
});
const logsCard = () => {
  const sd = fs.mkdtempSync(path.join(os.tmpdir(), "dlzlogs-sd-"));
  const dir = path.join(sd, "dlzmod-logs");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "syslog-last-boots.txt"), "boot 1\n".repeat(200));
  fs.writeFileSync(path.join(dir, "install-1-v0.6.0.txt"), "installed\n");
  fs.writeFileSync(path.join(dir, "screen-1.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 255]));
  fs.writeFileSync(path.join(dir, ".syslog-last-boots.txt.part"), "half");
  fs.mkdirSync(path.join(dir, "sub"));
  return { sd, dir };
};
// a response that collects what is written, for the tar
const logsRes = () => {
  const res = recRes();
  res.chunks = [];
  res.write = (b) => (res.chunks.push(Buffer.from(b)), true);
  const end0 = res.end;
  res.end = (b) => {
    if (b) res.chunks.push(Buffer.from(b));
    return end0();
  };
  return res;
};
const logsCall = (keys, roots, method = "GET") => {
  ctx.getDataKey = (k) => keys[k];
  const res = logsRes();
  recHttp(() => roots)({ path: "/dlzmod-logs.tar", method }, res, () => assert.fail("not passed on"));
  return res.done;
};
// a ustar archive's files: [name, content]; checks each header's checksum
const untar = (buf) => {
  const out = [];
  for (let o = 0; o + 512 <= buf.length;) {
    const h = buf.subarray(o, o + 512);
    if (h.every((b) => b === 0)) break;
    const sum = parseInt(h.subarray(148, 156).toString().replace(/\0.*$/s, "").trim(), 8);
    let calc = 0;
    for (let i = 0; i < 512; i++) calc += i >= 148 && i < 156 ? 32 : h[i];
    assert.strictEqual(sum, calc, "header checksum");
    assert.strictEqual(h.subarray(257, 263).toString(), "ustar\0");
    const name = h.subarray(0, 100).toString().replace(/\0.*$/s, "");
    const size = parseInt(h.subarray(124, 136).toString(), 8);
    out.push([name, buf.subarray(o + 512, o + 512 + size)]);
    o += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
};
test("logs download: DLZDATA/dlzmod-logs as one tar, the plain files only, in name order", async () => {
  const { sd, dir } = logsCard();
  const r = await logsCall({}, [sd, "-"]);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers["Content-Type"], "application/x-tar");
  assert.match(r.headers["Content-Disposition"], /^attachment; filename="dlzmod-logs-\d{4}-\d\d-\d\d-\d{4}\.tar"$/);
  const tar = Buffer.concat(r.chunks);
  assert.strictEqual(tar.length % 512, 0);
  const files = untar(tar);
  assert.deepStrictEqual(files.map((f) => f[0]), ["dlzmod-logs/install-1-v0.6.0.txt", "dlzmod-logs/screen-1.png",
    "dlzmod-logs/syslog-last-boots.txt"], "no hidden part file, no folder");
  for (const [name, data] of files) assert.ok(data.equals(fs.readFileSync(path.join(dir, path.basename(name)))), name);
  // a real tar reads it too, where there is one
  const t = require("child_process").spawnSync("tar", ["-tvf", "-"], { input: tar });
  if (!t.error) assert.strictEqual(t.status, 0, String(t.stderr));
  const head = await logsCall({}, [sd, "-"], "HEAD");
  assert.deepStrictEqual([head.status, head.chunks.length], [200, 0], "HEAD: there is something, nothing read");
});
test("logs download: nothing while the mixer records, without a card or logs, and read only", async () => {
  const { sd, dir } = logsCard();
  const busy = await logsCall({ recState: 1 }, [sd, "-"]);
  assert.deepStrictEqual([busy.status, busy.headers["Retry-After"], busy.chunks.length], [503, "30", 0]);
  assert.strictEqual((await logsCall({}, ["-", "-"])).status, 404, "no card");
  assert.strictEqual((await logsCall({}, [fs.mkdtempSync(path.join(os.tmpdir(), "dlzlogs-empty-")), "-"])).status, 404, "no folder");
  for (const m of ["POST", "DELETE", "PUT"]) assert.strictEqual((await logsCall({}, [sd, "-"], m)).status, 405, m);
  fs.rmSync(dir, { recursive: true });
  fs.mkdirSync(dir);
  assert.strictEqual((await logsCall({}, [sd, "-"])).status, 404, "an empty folder");
});
test("logs download: a linked folder or file is not followed", async () => {
  const { sd, dir } = logsCard();
  const secret = fs.mkdtempSync(path.join(os.tmpdir(), "dlzlogs-secret-"));
  fs.writeFileSync(path.join(secret, "shadow"), "secret");
  try {
    fs.symlinkSync(path.join(secret, "shadow"), path.join(dir, "linked.txt"));
  } catch (e) {
    return;   // no links on this file system (Windows without the right): nothing to check
  }
  const names = untar(Buffer.concat((await logsCall({}, [sd, "-"])).chunks)).map((f) => f[0]);
  assert.ok(!names.includes("dlzmod-logs/linked.txt"), names.join());
  const sd2 = fs.mkdtempSync(path.join(os.tmpdir(), "dlzlogs-sd2-"));
  fs.symlinkSync(secret, path.join(sd2, "dlzmod-logs"));
  assert.strictEqual((await logsCall({}, [sd2, "-"])).status, 404, "a linked folder");
});
test("logs download: a large file goes in 64 KB pieces, whole; a recording that starts halfway ends it", async () => {
  const { sd, dir } = logsCard();
  const big = Buffer.alloc(200 * 1024 + 77);
  for (let i = 0; i < big.length; i++) big[i] = (i * 7 + 3) & 255;
  fs.writeFileSync(path.join(dir, "syslog-last-boots.txt"), big);
  const r = await logsCall({}, [sd, "-"]);
  assert.ok(Math.max(...r.chunks.map((c) => c.length)) <= 65536, "never a whole file in one piece");
  const tar = Buffer.concat(r.chunks);
  assert.strictEqual(tar.length % 512, 0);
  const got = untar(tar).find((f) => f[0] === "dlzmod-logs/syslog-last-boots.txt");
  assert.ok(got && got[1].equals(big), "the large file intact");
  // the mixer starts recording after the first pieces went out: no more reading, the connection ends
  const keys = {};
  ctx.getDataKey = (k) => keys[k];
  const res = logsRes();
  const write0 = res.write;
  res.write = (b) => {
    if (res.chunks.length === 3) keys.recState = 1;
    return write0(b);
  };
  recHttp(() => [sd, "-"])({ path: "/dlzmod-logs.tar", method: "GET" }, res, () => assert.fail("not passed on"));
  await new Promise((resolve) => (res.once("close", resolve), setTimeout(resolve, 2000)));
  assert.ok(res.destroyed, "cut off");
  assert.ok(Buffer.concat(res.chunks).length < big.length, "not the whole file once recording");
});
test("logs download: other paths go on as before", async () => {
  assert.strictEqual(recCall({}, ["-", "-"], "/dlzmod-logs.tarx"), "next");
  assert.strictEqual(recCall({}, ["-", "-"], "/dlzmod-logs"), "next");
});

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

test("sleep: faderlink's connection ended before sleep: no sleep (#342)", () => {
  const r = sleepRig();
  const sock = { h: {}, on(ev, f) { this.h[ev] = f; } };
  try {
    ctx.DLZMOD_ctlWatch(sock, r.conn);
    sock.h.disconnect();
    assert.strictEqual(ctx.DLZMOD_ctlFader, null);
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    assert.strictEqual(ctx.DLZMOD_sleepState().on, false, "staying awake");
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    assert.deepStrictEqual(r.bl, []);
  } finally {
    sleepDone();
  }
});

test("sleep: faderlink's connection ends while asleep: the mixer wakes (#342)", () => {
  const r = sleepRig();
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 1);
    ctx.DLZMOD_ctlGone(r.conn, r.get, r.set, 1);
    assert.strictEqual(ctx.DLZMOD_ctlFader, null);
    assert.strictEqual(ctx.DLZMOD_sleepState().on, false);
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "the screen takes touches again");
    assert.deepStrictEqual(r.bl, [4, 0], "the backlight back on");
  } finally {
    sleepDone();
  }
});

test("sleep: an old connection ending after faderlink reconnected changes nothing (#342)", () => {
  const r = sleepRig();
  try {
    const sio = () => {};
    sio.dlzmodLocal = true;
    sio.dlzmodSio = true;
    const fresh = { send: sio };
    ctx.DLZMOD_ctlFader = fresh;
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    ctx.DLZMOD_ctlGone(r.conn, r.get, r.set, 1);
    assert.strictEqual(ctx.DLZMOD_ctlFader, fresh, "the new connection stays");
    assert.strictEqual(ctx.DLZMOD_sleepState().on, true, "still asleep");
    ctx.DLZMOD_ctlGone(fresh, r.get, r.set, 1);
    assert.strictEqual(ctx.DLZMOD_sleepState().on, false);
    ctx.DLZMOD_ctlGone(null);
  } finally {
    sleepDone();
  }
});

test("sleep: the LEDs dark, the sleep pad keeps its colour and glows, the backlight off", async () => {
  const r = sleepRig();
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    assert.deepStrictEqual(r.bl, [4]);
    assert.strictEqual(r.state["dlzmod.sleep"], 1);
    const d = r.sent[0];
    for (const k of ["lit", "k", "button"]) assert.strictEqual(d["settings.brightness." + k], -2, k + ": off (0 is 60 %)");
    assert.strictEqual(d["settings.brightness.dim"], 0);
    assert.strictEqual(d["settings.brightness.pad"], 0, "the pads at their lowest: the sleep pad's glow");
    assert.strictEqual(d["B.0.0.colorhex"], "#000000");
    assert.strictEqual(d["B.0.2.colorhex"], "#123456", "the sleep pad: its own idle colour");
    assert.strictEqual(d["i.0.mute"], 0, "a lit mute LED off");
    assert.strictEqual(d["i.0.colorhex"], "#000000");
    assert.ok(!("settings.brightness.screen" in d), "the screen's brightness is not touched");
    assert.strictEqual(r.state["settings.brightness.lit"], 0.8, "nothing dark in the state");
  } finally {
    sleepDone();
  }
});
test("sleep: no sleep pad, all pads dark", async () => {
  const r = sleepRig({ sleepPad: false });
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    assert.strictEqual(r.sent[0]["settings.brightness.pad"], -2);
    assert.strictEqual(r.sent[0]["B.0.2.colorhex"], "#000000");
    assert.strictEqual(ctx.DLZMOD_sleepDim("red", 0.3), "#000000", "no colour: black");
    assert.strictEqual(ctx.DLZMOD_sleepDim("#204060", 0.5), "#102030", "a colour scaled");
  } finally {
    sleepDone();
  }
});
test("sleep: waking sends the state's values back, as the controls show them", async () => {
  const r = sleepRig({ "dlzmod.controls": "i.0=v.0,v.0=i.0", "v.0.mute": 0, "v.0.color": 3 });
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    assert.deepStrictEqual(r.bl, [4, 0]);
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    const w = r.sent[1];
    assert.strictEqual(w["settings.brightness.lit"], 0.8);
    assert.strictEqual(w["settings.brightness.pad"], 0.8);
    assert.strictEqual(w["B.0.0.colorhex"], "#123456");
    assert.strictEqual(w["i.0.mute"], 0, "knob 1 shows 9/10's mute");
    assert.strictEqual(w["i.0.colorhex"], "#f0582a", "and its colour");
    assert.ok(!("B.0.0.blink" in w), "a key the state does not have is not sent");
  } finally {
    sleepDone();
  }
});
test("sleep: a sleep pad's press sleeps, its release is dropped; any press then wakes and is dropped", async () => {
  const r = sleepRig();
  try {
    assert.strictEqual(r.cmd("PADPRSD", { idx: 0, val: 1 }), false, "an ordinary pad plays");
    assert.strictEqual(r.cmd("PADPRSD", { idx: 0, val: 0 }), false);
    assert.strictEqual(r.cmd("PADPRSD", { idx: 2, val: 1 }), true, "the sleep pad");
    assert.strictEqual(r.state["dlzmod.sleep"], 1);
    assert.strictEqual(r.cmd("PADPRSD", { idx: 2, val: 0 }), true, "its release");
    assert.strictEqual(r.state["dlzmod.sleep"], 1, "still asleep");
    assert.strictEqual(r.cmd("HWREC", { val: 1 }), true, "Record wakes, does not record");
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    assert.strictEqual(r.cmd("HWREC", { val: 0 }), true, "its release too");
    assert.strictEqual(r.cmd("HWREC", { val: 1 }), false, "awake: Record records");
    assert.strictEqual(r.cmd("VU", {}), false, "not a hand on the mixer");
  } finally {
    sleepDone();
  }
});
test("sleep: the sleep pad does nothing while the System Lock is on, and only from faderlink", async () => {
  const r = sleepRig({ lock: "1234" });
  try {
    assert.strictEqual(r.cmd("PADPRSD", { idx: 2, val: 1 }), false);
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    delete r.state.lock;
    const screen = () => {};
    screen.dlzmodLocal = true;
    assert.strictEqual(ctx.DLZMOD_sleepCmd({ cmd: "PADPRSD", args: { idx: 2, val: 1 } }, { send: screen }, r.get, r.set, 1), false,
      "the screen's TCP connection is no control surface");
  } finally {
    sleepDone();
  }
});
test("sleep: a fader wakes and still moves; a mute that wakes is dropped; Bluetooth's state does nothing", async () => {
  const r = sleepRig();
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    const bt = { btStatus: 1, btPairedName: "phone" };
    ctx.DLZMOD_sleepKeys(bt, r.conn, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 1, "Bluetooth does not wake it");
    const mute = { "i.1.mute": 1 };
    ctx.DLZMOD_sleepKeys(mute, r.conn, r.get, r.set, 1);
    assert.deepStrictEqual(plain(mute), {}, "the mute that woke it is dropped");
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    const fader = { "i.1.mix": 0.5 };
    ctx.DLZMOD_sleepKeys(fader, r.conn, r.get, r.set, 1);
    assert.deepStrictEqual(plain(fader), { "i.1.mix": 0.5 }, "the fader still moves");
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    r.state["K.0.key"] = "a.0.pan";
    ctx.DLZMOD_sleepKeys({ "a.0.pan": 0.6 }, r.conn, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "a side knob's key wakes it");
  } finally {
    sleepDone();
  }
});
test("sleep: while asleep, what stock sends that would light an LED goes dark again", async () => {
  const r = sleepRig();
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    r.sent.length = 0;
    ctx.DLZMOD_ctlLeds({ "B.0.1.colorhex": "#ff0000", "i.0.mute": 1, "settings.brightness.lit": 0.5, "x.y": 1 },
      undefined, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(r.sent, [{ "B.0.1.colorhex": "#000000", "i.0.mute": 0, "settings.brightness.lit": -2 }]);
    r.sent.length = 0;
    ctx.DLZMOD_ctlLeds({ "B.0.2.colorhex": "#00ff00" }, undefined, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(r.sent, [{ "B.0.2.colorhex": "#123456" }], "the sleep pad's colour stays the dim one");
    ctx.DLZMOD_ctlLeds({ btStatus: 1 }, r.conn, r.get, 1);
    await r.flush();
    assert.strictEqual(r.sent[r.sent.length - 1]["B.0.0.colorhex"], "#000000", "faderlink back: all dark again");
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    r.sent.length = 0;
    ctx.DLZMOD_ctlLeds({ "B.0.1.colorhex": "#ff0000" }, undefined, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(r.sent, [], "awake: nothing of ours");
  } finally {
    sleepDone();
  }
});
test("sleep: the idle timer, not while recording; a stale dlzmod.sleep cleared", async () => {
  const r = sleepRig({ "dlzmod.sleepAfter": 10 });
  try {
    const s = ctx.DLZMOD_sleepState();
    const now = s.last;
    assert.strictEqual(ctx.DLZMOD_sleepDue(r.get, now + 9 * 60000), false);
    assert.strictEqual(ctx.DLZMOD_sleepDue(r.get, now + 10 * 60000), true);
    r.state.hw_rec = 1;
    assert.strictEqual(ctx.DLZMOD_sleepDue(r.get, now + 60 * 60000), false, "recording");
    r.state.hw_rec = 0;
    r.state["dlzmod.sleepAfter"] = 0;
    assert.strictEqual(ctx.DLZMOD_sleepDue(r.get, now + 600 * 60000), false, "Off");
    r.state["dlzmod.sleep"] = 1;
    ctx.DLZMOD_sleepTick(r.get, r.set);
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "left at 1 by a switch-off while asleep");
  } finally {
    sleepDone();
  }
});
test("sleep: a knob set to another channel keeps its LED dark while asleep (#23)", async () => {
  const r = sleepRig({ "dlzmod.controls": "i.0=v.0,v.0=i.0", "v.0.mute": 0 });
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    r.sent.length = 0;
    r.state["v.0.mute"] = 1;
    ctx.DLZMOD_ctlLeds({ "v.0.mute": 1 }, undefined, r.get, 1);
    await r.flush();
    assert.ok(!r.sent.some((m) => m["i.0.mute"] === 1), "knob 1's mute LED stays dark: " + JSON.stringify(r.sent));
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    assert.strictEqual(r.sent[r.sent.length - 1]["i.0.mute"], 1, "and shows 9/10's mute on waking");
  } finally {
    sleepDone();
  }
});
test("sleep: a bank changed while asleep, every bank sent dark gets its pad colours back", async () => {
  const r = sleepRig();
  for (let n = 0; n < 6; n++) {
    r.state[`B.1.${n}.mode`] = 0;
    r.state[`B.1.${n}.colorhex`] = "#654321";
  }
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    r.state.bank = 1;
    ctx.DLZMOD_ctlLeds({ bank: 1 }, undefined, r.get, 1);
    await r.flush();
    assert.strictEqual(r.sent[r.sent.length - 1]["B.1.0.colorhex"], "#000000", "the new bank dark too");
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    const w = r.sent[r.sent.length - 1];
    assert.strictEqual(w["B.0.0.colorhex"], "#123456");
    assert.strictEqual(w["B.0.2.colorhex"], "#123456", "the other bank's sleep pad too (it was never dark: harmless)");
    assert.strictEqual(w["B.1.0.colorhex"], "#654321");
  } finally {
    sleepDone();
  }
});
test("sleep: knob rings and blinking LEDs dark, back on waking; keys the state lacks not touched", async () => {
  const r = sleepRig({ "K.0.color": "#ee3524", "K.0.blink": 1, "i.1.blink": 1, "B.0.0.blink": 1 });
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    const d = r.sent[0];
    assert.strictEqual(d["K.0.color"], "#000000");
    assert.strictEqual(d["K.0.blink"], 0);
    assert.strictEqual(d["i.1.blink"], 0);
    assert.strictEqual(d["B.0.0.blink"], 0);
    assert.ok(!("K.1.color" in d) && !("B.0.1.blink" in d), "not in the state: nothing to give back");
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    const w = r.sent[1];
    assert.strictEqual(w["K.0.color"], "#ee3524");
    assert.strictEqual(w["K.0.blink"], 1);
    assert.strictEqual(w["i.1.blink"], 1);
  } finally {
    sleepDone();
  }
});
test("sleep: a sleep pad's own pad.N.pressed does not wake it again; only faderlink wakes it, not dspserver", async () => {
  const r = sleepRig();
  try {
    // the GD32 sends a pad press as PADPRSD and pad.<n>.pressed [device, XS]
    assert.strictEqual(r.cmd("PADPRSD", { idx: 2, val: 1 }), true);
    const echo = { "pad.2.pressed": 1 };
    ctx.DLZMOD_sleepKeys(echo, r.conn, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 1, "still asleep");
    assert.deepStrictEqual(plain(echo), {}, "dropped while asleep");
    const dsp = () => {};
    dsp.dlzmodLocal = true;
    dsp.dlzmodSio = true;
    r.state["K.0.key"] = "i.0.gain";
    ctx.DLZMOD_sleepKeys({ "i.0.gain": 0.4 }, { send: dsp }, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 1, "dspserver's gain after Auto Gain does not wake it");
    assert.strictEqual(r.cmd("PADPRSD", { idx: 0, val: 1 }), true, "another pad's press wakes it");
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    const awake = { "pad.0.pressed": 1 };
    ctx.DLZMOD_sleepKeys(awake, r.conn, r.get, r.set, 1);
    assert.deepStrictEqual(plain(awake), { "pad.0.pressed": 1 }, "awake: passed on as stock");
  } finally {
    sleepDone();
  }
});
test("sleep: a lost release is forgotten at the next press; Sleep After takes only the screen's choices", async () => {
  const r = sleepRig({ "dlzmod.sleepAfter": 0.1 });
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    assert.strictEqual(r.cmd("PADPRSD", { idx: 3, val: 1 }), true, "wakes");
    assert.strictEqual(r.cmd("PADPRSD", { idx: 3, val: 1 }), false, "its release was lost: the next press plays");
    assert.strictEqual(r.cmd("PADPRSD", { idx: 3, val: 0 }), false, "and its release goes through");
    const now = ctx.DLZMOD_sleepState().last;
    assert.strictEqual(ctx.DLZMOD_sleepDue(r.get, now + 60 * 60000), false, "0.1 is no choice");
    r.state["dlzmod.sleepAfter"] = 10;
    assert.strictEqual(ctx.DLZMOD_sleepDue(r.get, now + 10 * 60000), true);
  } finally {
    sleepDone();
  }
});
test("sleep: none without the control surface; a browser's or the screen's change restarts the idle timer", async () => {
  const r = sleepRig();
  try {
    ctx.DLZMOD_ctlFader = null;
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "nothing could wake it");
    assert.deepStrictEqual(r.bl, []);
    ctx.DLZMOD_ctlFader = r.conn;
    const s = ctx.DLZMOD_sleepState();
    const browser = () => {};
    browser.dlzmodPaired = true;
    browser.dlzmodSio = true;
    s.last = 0;
    ctx.DLZMOD_sleepKeys({ "i.0.mix": 0.3 }, { send: browser }, r.get, r.set, 1);
    assert.ok(s.last > 0, "a paired browser");
    const screen = () => {};
    screen.dlzmodLocal = true;
    s.last = 0;
    ctx.DLZMOD_sleepKeys({ "i.0.eq.b1.gain": 2 }, { send: screen }, r.get, r.set, 1);
    assert.ok(s.last > 0, "the screen (TCP)");
    const dsp = () => {};
    dsp.dlzmodLocal = true;
    dsp.dlzmodSio = true;
    s.last = 0;
    ctx.DLZMOD_sleepKeys({ recState: 0 }, { send: dsp }, r.get, r.set, 1);
    assert.strictEqual(s.last, 0, "dspserver is nobody's hand");
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    ctx.DLZMOD_sleepKeys({ "i.0.mix": 0.3 }, { send: browser }, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 1, "a browser does not wake it");
  } finally {
    sleepDone();
  }
});
test("sleep: a sleep pad pressed before faderlink is known stays awake and its press goes on", async () => {
  const r = sleepRig();
  try {
    ctx.DLZMOD_ctlFader = null;
    assert.strictEqual(r.cmd("PADPRSD", { idx: 2, val: 1 }), false, "the press goes on as stock's");
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "awake");
    assert.strictEqual(ctx.DLZMOD_ctlFader, null, "a pad press does not make its connection faderlink's");
    assert.strictEqual(r.cmd("PADPRSD", { idx: 2, val: 0 }), false, "its release goes on too");
  } finally {
    sleepDone();
  }
});
test("sleep: the full-size's nine channel controls go dark (the model's own table, #23)", async () => {
  const r = sleepRig({ "m.mute": 1, "i.3.mute": 1 });
  try {
    const d = ctx.DLZMOD_sleepLeds(r.get, 0);
    for (const k of ["i.3.mute", "p.2.mute", "s.mute", "m.mute"]) assert.strictEqual(d[k], 0, k);
    assert.ok(!("a.0.mute" in d), "the phones have no LED under a fader");
    const w = ctx.DLZMOD_sleepWakeLeds(r.get, 0);
    assert.strictEqual(w["m.mute"], 1);
    assert.strictEqual(w["i.3.mute"], 1);
  } finally {
    sleepDone();
  }
});
test("button brightness: the slider's level is the LEDs' own (0.6 + 0.4 × the GD32 value), 0 off", () => {
  const led = (v) => Math.min(1, Math.max(0, 0.6 + 0.4 * v));   // the GD32's step (faderlink.md)
  for (const v of [0.01, 0.25, 0.5, 0.88, 1]) assert.ok(Math.abs(led(ctx.DLZMOD_buttonLevel(v)) - v) < 1e-3, String(v));
  assert.strictEqual(ctx.DLZMOD_buttonLevel(0), -2, "0: off (below -1.5)");
  assert.strictEqual(ctx.DLZMOD_buttonLevel(0.88), 0.7, "the default is stock's 0.7");
  for (const bad of [undefined, null, "1", NaN, Infinity]) assert.strictEqual(ctx.DLZMOD_buttonLevel(bad), 0.7, String(bad));
  assert.strictEqual(ctx.DLZMOD_buttonLevel(-3), -2);
  assert.strictEqual(ctx.DLZMOD_buttonLevel(7), 1);
  const app = modText(path.join(__dirname, "..", "app-mod"));
  assert.strictEqual(Number((/"dlzmod\.button": ([\d.]+)/.exec(app) || [])[1]), ctx.DLZMOD_BUTTON_DEFAULT,
    "the screen's default (DLZMOD_keys) is the server's");
});
test("button brightness: while recording or AUTOMIX is on, at least stock's level, asleep too; back after", async () => {
  const r = sleepRig({ "dlzmod.button": 0 });
  const button = () => r.sent.filter((m) => "settings.brightness.button" in m).map((m) => m["settings.brightness.button"]);
  try {
    r.state.hw_amix = 1;
    assert.strictEqual(ctx.DLZMOD_buttonNow(r.get, false), -2, "the AUTOMIX window open, auto mix off: the owner's 0");
    r.state.hw_amix = 0;
    for (const k of ["hw_rec", "amix"]) {
      r.sent.length = 0;
      r.state[k] = 1;
      ctx.DLZMOD_ctlLeds({ [k]: 1 }, undefined, r.get, 1);
      r.state[k] = 0;
      ctx.DLZMOD_ctlLeds({ [k]: 0 }, undefined, r.get, 1);
      await r.flush();
      assert.deepStrictEqual(button(), [0.7, -2], k + ": stock's level while on, the owner's 0 after");
    }
    r.state["dlzmod.button"] = 1;
    r.state.hw_rec = 1;
    assert.strictEqual(ctx.DLZMOD_buttonNow(r.get, false), 1, "a higher own level stays");
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    assert.strictEqual(button().pop(), 0.7, "asleep while recording: REC still shows");
    r.state.hw_rec = 0;
    ctx.DLZMOD_ctlLeds({ hw_rec: 0 }, undefined, r.get, 1);
    await r.flush();
    assert.strictEqual(button().pop(), -2, "asleep, the recording over: off");
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    assert.strictEqual(button().pop(), 1, "awake: the owner's level");
  } finally {
    sleepDone();
  }
});
test("button brightness: faderlink's connect gets the level even when the controls' code stopped early", async () => {
  const r = sleepRig({ "dlzmod.button": 1 });
  const had = ctx.DLZMOD_CTL_LED;
  try {
    ctx.DLZMOD_ctlFader = null;
    ctx.DLZMOD_CTL_LED = undefined;
    ctx.DLZMOD_ctlLeds({ btStatus: 1 }, r.conn, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(r.sent, [{ "settings.brightness.button": 1 }]);
  } finally {
    ctx.DLZMOD_CTL_LED = had;
    sleepDone();
  }
});
test("button brightness: to faderlink alone, on its connect, a change and the stock key; never into the state", async () => {
  const r = sleepRig({ "dlzmod.button": 0.5 });
  const button = () => r.sent.filter((m) => "settings.brightness.button" in m).map((m) => m["settings.brightness.button"]);
  try {
    ctx.DLZMOD_ctlLeds({ btStatus: 1, bt: 0 }, r.conn, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(button(), [-0.25], "faderlink connects");
    r.sent.length = 0;
    r.state["dlzmod.button"] = 0;
    ctx.DLZMOD_ctlLeds({ "dlzmod.button": 0 }, undefined, r.get, 1);
    ctx.DLZMOD_ctlLeds({ "settings.brightness.button": 0.7 }, undefined, r.get, 1);
    ctx.DLZMOD_ctlLeds({ "i.0.mix": 0.4, btStatus: 1 }, { send: () => {} }, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(button(), [-2, -2], "a change and the stock key; btStatus from another connection: nothing");
    assert.strictEqual(r.state["settings.brightness.button"], 0.7, "the state keeps stock's value");
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    r.sent.length = 0;
    r.state["dlzmod.button"] = 1;
    ctx.DLZMOD_ctlLeds({ "dlzmod.button": 1 }, undefined, r.get, 1);
    ctx.DLZMOD_ctlLeds({ btStatus: 1 }, r.conn, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(button(), [-2, -2, -2], "asleep: a change and faderlink back get off, never the owner's 1");
    r.sent.length = 0;
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    assert.deepStrictEqual(button(), [1], "waking: the owner's level, not the state's 0.7");
  } finally {
    sleepDone();
  }
});
test("sleep: Sleep Now and touches only from the mixer's own screen; dlzmod.sleep from no client", async () => {
  const r = sleepRig();
  try {
    const screen = () => {};
    screen.dlzmodLocal = true;
    ctx.DLZMOD_sleepCommand({ sleep: 1 }, () => {}, r.get, r.set);
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "another device");
    ctx.DLZMOD_sleepState().last = 0;
    ctx.DLZMOD_sleepCommand({ touch: 1 }, screen, r.get, r.set);
    assert.ok(ctx.DLZMOD_sleepState().last > 0, "a touch counts");
    ctx.DLZMOD_sleepCommand({ sleep: 1 }, screen, r.get, r.set);
    assert.strictEqual(r.state["dlzmod.sleep"], 1);
    // #342: a press on the screen wakes it (faderlink may hang with its connection up), from no other device
    ctx.DLZMOD_sleepCommand({ wake: 1 }, () => {}, r.get, r.set);
    assert.strictEqual(r.state["dlzmod.sleep"], 1, "another device cannot wake it");
    ctx.DLZMOD_sleepCommand({ wake: 1 }, screen, r.get, r.set);
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "a press on the screen wakes it");
    ctx.DLZMOD_sleepCommand({ wake: 1 }, screen, r.get, r.set);
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "awake: nothing changes");
    ctx.DLZMOD_sleepCommand({ sleep: 1 }, screen, r.get, r.set);
    assert.strictEqual(r.state["dlzmod.sleep"], 1);
    assert.strictEqual(ctx.DLZMOD_keyAllowed("dlzmod.sleep", 0, screen), false);
    const src = fs.readFileSync(path.join(__dirname, "..", "patch.py"), "utf8");
    for (const hook of ["DLZMOD_sleepCmd(e,t)", "DLZMOD_sleepKeys(e,t)", "DLZMOD_sleepStart()", "DLZMOD_sleepCommand(e,i)"]) {
      assert.ok(src.includes(hook), hook + " hooked in");
    }
  } finally {
    sleepDone();
  }
});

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
  const set = (name, to = SCREEN) => {
    const out = [];
    ctx.DLZMOD_btNameSet({ name: name }, Object.assign((m) => out.push(plain(m)), { dlzmodLocal: to.dlzmodLocal, dlzmodPaired: to.dlzmodPaired }), paths);
    return out;
  };
  const state = (to = SCREEN) => {
    const out = [];
    ctx.DLZMOD_btName({}, Object.assign((m) => out.push(plain(m)), { dlzmodLocal: to.dlzmodLocal }), paths);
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
test("bluetooth name: only from the mixer's own screen (also not paired devices)", () => {
  const b = btRig();
  for (const to of [PHONE, Object.assign(() => {}, { dlzmodPaired: true }), Object.assign(() => {}, { dlzmodLocal: "yes" })]) {
    const out = b.set("Studio", to);
    assert.strictEqual(out[0].cmd, "DLZMOD_BT_NAME_RESULT");
    assert.strictEqual(out[0].data.ok, false);
    assert.match(out[0].data.text, /only be changed\non the mixer's own screen/);
  }
  assert.ok(!b.has("btName") && !b.has("btAsk") && b.has("btMarker"), "nothing written, the marker kept");
  const H = { DLZMOD_BT_NAME: () => {}, DLZMOD_BT_NAME_SET: () => {} };
  assert.strictEqual(cmdOk(H, "DLZMOD_BT_NAME_SET", { name: "x" }, PHONE, ROOTS), "only on the mixer's own screen");
  assert.strictEqual(cmdOk(H, "DLZMOD_BT_NAME_SET", { name: "x" }, Object.assign(() => {}, { dlzmodPaired: true }), ROOTS),
    "only on the mixer's own screen");
  assert.strictEqual(cmdOk(H, "DLZMOD_BT_NAME_SET", { name: "x" }, SCREEN, ROOTS), "");
  assert.strictEqual(cmdOk(H, "DLZMOD_BT_NAME", {}, PHONE, ROOTS), "");
  // another device sees the name, marked remote
  const s = b.state(PHONE);
  assert.strictEqual(s.cmd, "DLZMOD_BT_NAME_STATE");
  assert.deepStrictEqual(s.data, { name: "", stock: "DLZ | Creator XS", max: 16, pending: false, asked: false, again: false, last: "", remote: true });
});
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
test("bluetooth name: patch.py registers the commands and answers, the rename in the screen-only list", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "patch.py"), "utf8");
  for (const hook of ["DLZMOD_BT_NAME(e,t,a,i){DLZMOD_btName(e,i)}", "DLZMOD_BT_NAME_SET(e,t,a,i){DLZMOD_btNameSet(e,i)}",
    "DLZMOD_setBtName(t)", "DLZMOD_btNameResult(t)", "DLZMOD_btNameRow(this,i)", "DLZMOD_btNamePaint(t,this)", "DLZMOD_btNameAsk()"]) {
    assert.ok(src.includes(hook), hook);
  }
  const only = vm.runInContext("DLZMOD_SCREEN_ONLY", ctx);
  assert.ok(only.includes("DLZMOD_BT_NAME_SET"));
  assert.ok(!only.includes("DLZMOD_BT_NAME"));
  // the paths the card's scripts use (sd-system/dlzmod-faderlink, dlzmod-btname)
  const p = ctx.DLZMOD_btPaths();
  const wrapper = fs.readFileSync(path.join(__dirname, "..", "sd-system", "dlzmod-faderlink"), "utf8");
  const patcher = fs.readFileSync(path.join(__dirname, "..", "sd-system", "dlzmod-btname"), "utf8");
  for (const f of [p.name, p.ask, p.marker, path.dirname(p.status)]) assert.ok(wrapper.includes(f), "wrapper: " + f);
  assert.strictEqual(path.dirname(p.ran), path.dirname(p.status));
  assert.ok(wrapper.includes('/usr/bin/touch "$DIR/' + path.basename(p.ran) + '"'), "wrapper: " + p.ran);
  assert.ok(patcher.includes(p.name) && patcher.includes(p.lite), "patcher: the name and the model marker");
  assert.ok(patcher.includes('"' + "DLZ | Creator XS" + '"') && patcher.includes('"' + "DLZ | Creator" + '"'), "patcher: the stock names");
});

// the state save (#355): a rig with fake streams (finish when the test says so) and a fake exec
const saveRig = (opts = {}) => {
  const r = { dirty: true, streams: [], cmds: [], moved: [], failMv: 0, failStream: false };
  const io = {
    dirty: () => r.dirty, setDirty: (b) => { r.dirty = b; }, json: () => JSON.stringify({ a: 1 }, null, 2), path: "/x/srv_data.json",
    create: (p) => {
      const s = new (require("events"))();
      s.path = p; s.text = "";
      s.write = (t) => { s.text += t; };
      s.end = () => { if (!opts.hold) setImmediate(() => s.emit(r.failStream ? "error" : "finish", new Error("EIO"))); };
      r.streams.push(s);
      return s;
    },
    exec: async (c) => {
      r.cmds.push(c);
      if (c.startsWith("mv ") && r.failMv > 0) { r.failMv--; throw new Error("mv: cannot stat"); }
    },
  };
  return { r, io };
};
const saveCtx = () => { ctx.dlzmodSave = undefined; globalThis.dlzmodSave = undefined; };
test("save: a clean state is not written; a forced save is", async () => {
  saveCtx();
  const { r, io } = saveRig();
  r.dirty = false;
  assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
  assert.strictEqual(r.streams.length, 0);
  assert.strictEqual(await ctx.DLZMOD_save(true, io), true);
  assert.strictEqual(r.streams.length, 1);
});
test("save: the same file and commands as stock (.tmp, mv, sync -d), the dirty flag cleared", async () => {
  saveCtx();
  const { r, io } = saveRig();
  assert.strictEqual(await ctx.DLZMOD_save(false, io), true);
  assert.strictEqual(r.streams[0].path, "/x/srv_data.json.tmp");
  assert.strictEqual(r.streams[0].text, JSON.stringify({ a: 1 }, null, 2));
  assert.deepStrictEqual(plain(r.cmds), ["mv /x/srv_data.json.tmp /x/srv_data.json", "sync -d /x/srv_data.json"]);
  assert.strictEqual(r.dirty, false);
});
test("save: a slow write opens no second stream; the skipped save leaves the flag, the next one saves", async () => {
  saveCtx();
  const { r, io } = saveRig({ hold: true });
  const first = ctx.DLZMOD_save(false, io);
  await new Promise((res) => setImmediate(res));
  r.dirty = true;                       // changed while the first is still writing
  assert.strictEqual(await ctx.DLZMOD_save(false, io), false, "skipped");
  assert.strictEqual(await ctx.DLZMOD_save(true, io), false, "a forced one is skipped too");
  assert.strictEqual(r.streams.length, 1, "no second write stream");
  assert.strictEqual(r.dirty, true, "dirty stays set");
  assert.strictEqual(r.cmds.length, 0, "no mv before the write finished");
  r.streams[0].emit("finish");
  assert.strictEqual(await first, true);
  io.create = ((orig) => (p) => { const s = orig(p); setImmediate(() => s.emit("finish")); return s; })(io.create);
  assert.strictEqual(await ctx.DLZMOD_save(false, io), true, "the next tick saves");
  assert.strictEqual(r.streams.length, 2);
  assert.strictEqual(r.dirty, false);
});
test("save: overlapping saves never run mv twice on one .tmp (the second waits for the first's mv)", async () => {
  saveCtx();
  const { r, io } = saveRig();
  let release;
  const gate = new Promise((res) => { release = res; });
  const exec = io.exec;
  io.exec = async (c) => { await gate; return exec(c); };
  const first = ctx.DLZMOD_save(false, io);
  await new Promise((res) => setTimeout(res, 20));     // the write is done, the mv is pending
  assert.strictEqual(r.streams.length, 1);
  r.dirty = true;
  assert.strictEqual(await ctx.DLZMOD_save(false, io), false, "skipped while the mv is pending");
  assert.strictEqual(r.streams.length, 1, ".tmp not truncated");
  release();
  assert.strictEqual(await first, true);
  assert.strictEqual(r.cmds.filter((c) => c.startsWith("mv ")).length, 1);
});
test("save: a save that never settles is reported once after 30 s, saves still wait, and again after it recovers and hangs again", async () => {
  saveCtx();
  const logs = [];
  const real = ctx.console;
  ctx.console = { log() {}, error: (...a) => logs.push(a.join(" ")) };
  try {
    const { r, io } = saveRig();
    let t = 1000;
    io.now = () => t;
    let release;
    const exec = io.exec;
    io.exec = async (c) => { if (c.startsWith("sync")) await new Promise((res) => { release = res; }); return exec(c); };
    const first = ctx.DLZMOD_save(false, io);
    await new Promise((res) => setTimeout(res, 20));
    r.dirty = true;
    t += 29000;
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(logs.length, 0, "not yet");
    t += 2000;
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(logs.length, 1, "once");
    assert.ok(/has not finished for 31 s, later saves wait/.test(logs[0]), logs[0]);
    assert.strictEqual(r.streams.length, 1, "no second write while it hangs");
    release();
    assert.strictEqual(await first, true);
    r.dirty = true;
    const second = ctx.DLZMOD_save(false, io);
    await new Promise((res) => setTimeout(res, 20));
    t += 40000;
    await ctx.DLZMOD_save(false, io);
    assert.strictEqual(logs.length, 2, "again after it recovered and hung again");
    release();
    await second;
  } finally {
    ctx.console = real;
  }
});
test("save: a failing mv is logged once, does not throw, leaves the flag set; the next save works", async () => {
  saveCtx();
  const logs = [];
  const real = ctx.console;
  ctx.console = { log() {}, error: (...a) => logs.push(a.join(" ")) };
  try {
    const { r, io } = saveRig();
    r.failMv = 2;
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(r.dirty, true, "dirty stays set");
    assert.strictEqual(r.cmds.length, 1, "no sync after a failed mv");
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(logs.length, 1, "one log for a run of failures");
    assert.ok(/cannot stat/.test(logs[0]));
    assert.strictEqual(await ctx.DLZMOD_save(false, io), true, "retried and saved");
    assert.strictEqual(r.dirty, false);
    assert.strictEqual(plain(r.cmds).filter((c) => c.startsWith("sync")).length, 1);
  } finally {
    ctx.console = real;
  }
});
test("save: a failing write stream (ENOSPC, EIO) is caught, not an uncaught 'error' event", async () => {
  saveCtx();
  const real = ctx.console;
  ctx.console = { log() {}, error() {} };
  try {
    const { r, io } = saveRig();
    r.failStream = true;
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(r.dirty, true);
    assert.strictEqual(r.cmds.length, 0, "no mv of a half-written file");
    r.failStream = false;
    assert.strictEqual(await ctx.DLZMOD_save(false, io), true, "the next save works after the failure");
  } finally {
    ctx.console = real;
  }
});
test("save: a failing sync leaves the flag set; patch.py hooks the save", async () => {
  saveCtx();
  const real = ctx.console;
  ctx.console = { log() {}, error() {} };
  try {
    const { r, io } = saveRig();
    const exec = io.exec;
    io.exec = async (c) => { if (c.startsWith("sync")) throw new Error("sync failed"); return exec(c); };
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(r.dirty, true);
  } finally {
    ctx.console = real;
  }
  const src = fs.readFileSync(path.join(__dirname, "..", "patch.py"), "utf8");
  assert.ok(src.includes("return DLZMOD_save(e,{dirty:()=>mt"), "DLZMOD_save hooked in");
});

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

test("time zone: a link that cannot be made throws, leaves nothing (the Time tab says it did not work)", () => {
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

test("sleep: at the server's start the screen lit, the idle check at once and every period; a throw logs", async () => {
  const r = sleepRig(), keep = ctx.DLZMOD_sleepTick, errs = [];
  let n = 0;
  ctx.DLZMOD_sleepTick = () => {
    if (++n === 2) throw new Error("hub not ready");
  };
  const undo = logsTo(errs);
  try {
    ctx.DLZMOD_sleepStart(10);
    assert.deepStrictEqual(r.bl, [0], "lit: a server that ended while asleep left it dark");
    assert.strictEqual(n, 1, "checked at once");
    await tick(80);
    assert.ok(n >= 3, "every period, also after a check that threw: " + n);
    assert.deepStrictEqual(errs, ["dlzmod: sleep: hub not ready"]);
    ctx.DLZMOD_sleepStart(60000);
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

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log("ok   " + name);
    } catch (e) {
      failed++;
      console.log("FAIL " + name + "\n     " + e.message.split("\n").join("\n     "));
    }
  }
  console.log(`${tests.length - failed}/${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
