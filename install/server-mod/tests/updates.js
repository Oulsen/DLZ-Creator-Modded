// Tests for dlzmod-server-updates.js: the update popup's round trip, approving an update, Go Back
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { test, files, plain, ctx, SUM_A, SUM_B, pendingDir } = require("./harness");
const { DLZMOD_updateNoteFrom: noteFrom, DLZMOD_updateStatusFrom: statusFrom, DLZMOD_updateNoteSend: noteSend,
  DLZMOD_updateNoteSeen: noteSeen } = ctx;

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
  assert.deepStrictEqual(plain(statusFrom(files({ installed: "v0.1.0", failed: "x" }))),
    { installed: "v0.1.0", failed: "The last update was not installed", pending: null, revert: null, local: false });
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
const onScreen = (sent) => Object.assign((m) => sent.push(plain(m)), { dlzmodLocal: true });
test("update pending: the record and the checked version; anything else is no update", () => {
  assert.deepStrictEqual(plain(pendingFrom(files({ pending: SUM_A + " v0.2.0 (dev-c0e3084)" }))),
    { sum: SUM_A, version: "v0.2.0 (dev-c0e3084)", approved: false, failedBefore: false });
  assert.deepStrictEqual(plain(pendingFrom(files({ pending: SUM_A + " v0.2.0", approved: SUM_A }))),
    { sum: SUM_A, version: "v0.2.0", approved: true, failedBefore: false });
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
    assert.deepStrictEqual(sent[1].data, { sum: SUM_A, version: "v0.2.0 (dev-c0e3084)", approved: false, failedBefore: false });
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
  assert.deepStrictEqual(sent[0].data, { ok: true, sum: SUM_A, version: "v0.2.0 (dev-c0e3084)" }, "for Restart Now");
  assert.strictEqual(sent[1].data.pending.approved, true);
  const again = [];
  noteSend(onScreen(again), dir);
  assert.deepStrictEqual(again.map((m) => m.cmd), ["DLZMOD_UPDATE_STATUS", "DLZMOD_RELEASE_STATE"]);
  // a second Install (the Modded tab, a double tap) answers the same and does not write again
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
test("update approve: not on a locked mixer; the start still counts as reached", () => {
  const had = ctx.getDataKey, dir = pendingDir(), sent = [];
  let lock = "x";
  ctx.getDataKey = (k) => (k === "lock" ? lock : undefined);
  try {
    fs.writeFileSync(path.join(dir, "confirm"), SUM_B + " 1\n");
    noteSend(onScreen(sent), dir);
    assert.ok(!fs.existsSync(path.join(dir, "confirm")), "a locked start is a good one");
    assert.ok(sent.some((m) => m.cmd === "DLZMOD_UPDATE_ASK"));
    sent.length = 0;
    approve({ sum: SUM_A }, onScreen(sent), dir);
    assert.deepStrictEqual(sent.map((m) => [m.cmd, m.data]),
      [["DLZMOD_UPDATE_APPROVED", { ok: false, text: "The mixer is locked.\nUnlock it first." }]]);
    assert.ok(!fs.existsSync(path.join(dir, "approved")));
    lock = "";
    approve({ sum: SUM_A }, onScreen(sent), dir);
    assert.ok(fs.existsSync(path.join(dir, "approved")), "unlocked: as always");
  } finally {
    ctx.getDataKey = had;
  }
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
