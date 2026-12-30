// Tests for dlzmod-restart.js: Restart Now or Later, the message until the screen goes dark, no restart.
const assert = require("assert");
const { test, reset, ctx, ui, plain, relPage, relDone, fakeTimers } = require("./harness");

const U = { sum: "a".repeat(64), version: "v0.5.1" };
const SWITCH = "Use the switch on the back: off, then on.";
// a press of the question's button (Mackie's buttons without their own press run func and close)
const press = (p, text) => {
  const b = p.opts.buttons.find((x) => x.text === text), parent = { destroy: () => (parent.gone = true) };
  if (b.onPress) b.onPress.call({ parent });
  return parent;
};
const idle = () => {
  ctx.DLZMOD_restartIdle();
  reset();
};

test("restart: Install's answer asks Restart Now, the green one, or Later; Later sends nothing", () => {
  reset();
  ctx.DLZMOD_updateApproved(Object.assign({ ok: true }, U));
  const p = ui.popups[0];
  assert.strictEqual(p.kind, "confirm");
  assert.deepStrictEqual([p.opts.title, p.text],
    ["Restart the Mixer Now?",
      "v0.5.1 is ready to install.\nTurn your speakers down first:\nthe sound stops for about a minute."]);
  assert.deepStrictEqual(Array.from(p.opts.buttons, (b) => [b.text, b.colors && plain(b.colors)]),
    [["Restart Now", ["confirm", "main"]], ["Later", undefined]]);
  press(p, "Later");
  assert.deepStrictEqual([ui.cmds, ui.progress, ui.popups.length], [[], [], 1]);
  ctx.DLZMOD_askRestart(null);
  ctx.DLZMOD_askRestart({ version: "v0.5.1" });
  assert.strictEqual(ui.popups.length, 1, "nothing without the update's record");
});
test("restart: Restart Now asks the mixer once for this update, and says so until the screen goes dark", () => {
  reset();
  try {
    ctx.DLZMOD_askRestart(U);
    const question = press(ui.popups[0], "Restart Now");
    assert.strictEqual(question.gone, true, "the question goes first: closing it later would wipe the message");
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_UPDATE_RESTART", { sum: U.sum }]]);
    const m = ui.progress[0];
    assert.deepStrictEqual([m.title, m.text],
      ["Restarting", "v0.5.1 installs during the start.\nDo not switch the mixer off."]);
    assert.strictEqual(m.autoCloseModal, false, "not gone by a tap next to it, nor by a page that opens");
    ctx.DLZMOD_restartAnswer(null);
    ctx.DLZMOD_restartAnswer({ ok: true, text: "" });
    assert.deepStrictEqual([m.closed, ui.popups.length, ui.progress.length], [undefined, 1, 1], "it stays");
  } finally {
    idle();
  }
});
test("restart: refused or failed: the message goes, the reason in red; nothing is tried again", () => {
  reset();
  try {
    ctx.DLZMOD_restartNow(U);
    const text = "The mixer is busy with a recording.\nTry again when it has finished.";
    ctx.DLZMOD_restartAnswer({ ok: false, text });
    assert.strictEqual(ui.progress[0].closed, true);
    const p = ui.popups[0];
    assert.deepStrictEqual([p.kind, p.text, p.opts.title, p.opts.textColor],
      ["message", text, "Not Restarted", "red2"]);
    assert.strictEqual(ui.cmds.length, 1);
    assert.strictEqual(ctx.DLZMOD_restartUi.timer, null);
  } finally {
    idle();
  }
});
test("restart: a mixer that is still there after 100 s, answered or not, asks for the switch", () => {
  for (const answered of [false, true]) {
    reset();
    const f = fakeTimers();
    try {
      ctx.DLZMOD_restartNow(U);
      if (answered) ctx.DLZMOD_restartAnswer({ ok: true });
      assert.deepStrictEqual(f.timeouts.map((t) => t.ms),
        Array(answered ? 2 : 1).fill(100000), "counted anew from the answer");
      f.timeouts.at(-1).fn();
      assert.strictEqual(ui.progress[0].closed, true);
      assert.deepStrictEqual(ui.popups.map((p) => p.text), ["The mixer did not restart.\n" + SWITCH]);
      assert.strictEqual(ui.cmds.length, 1, "no second try by itself");
    } finally {
      f.restore();
      idle();
    }
  }
});
test("restart: Later leaves Restart Now... as the Updates card's next step; it asks the same", () => {
  const pg = relPage();
  try {
    ctx.DLZMOD_setUpdateStatus({ local: true, pending: Object.assign({ approved: true }, U) });
    assert.strictEqual(pg.about.next.text, "Restart Now...");
    pg.about.next.onPress();
    assert.deepStrictEqual([ui.popups.at(-1).opts.title, ui.cmds.filter((c) => c[0] === "DLZMOD_UPDATE_RESTART")],
      ["Restart the Mixer Now?", []], "asked first");
  } finally {
    relDone();
  }
});
