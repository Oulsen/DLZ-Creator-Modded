// Tests for Sleep mode, Button Brightness and Sleep After (dlzmod-sleep.js).
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { test, ctx, ui, plain, APP_DIR } = require("./harness");

test("sleep: asleep, a press only asks to wake (once a second) and a release goes through; awake, the server hears of a touch every 10 s", () => {
  let mono = 1000;
  ctx.performance = { now: () => mono };
  const keep = ctx.Data.data["dlzmod.sleep"];
  ui.cmds.length = 0;
  ctx.DLZMOD_sleepTouchState.sent = undefined;
  ctx.DLZMOD_sleepTouchState.woke = undefined;
  ctx.DLZMOD_sleepTouchState.down = false;
  try {
    ctx.Data.data["dlzmod.sleep"] = 1;
    assert.strictEqual(ctx.DLZMOD_sleepTouch("DOWN_10_10"), true);
    assert.strictEqual(ctx.DLZMOD_sleepTouch("MOVE_12_10"), true);
    assert.strictEqual(ctx.DLZMOD_sleepTouch("UP_12_10"), true, "a release without its press is dropped");
    assert.strictEqual(ctx.DLZMOD_sleepTouch("DOWN_10_10"), true, "a second press within a second");
    assert.strictEqual(ctx.DLZMOD_sleepTouch("UP_10_10"), true);
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_SLEEP", { wake: 1 }]], "asleep: a press asks to wake, once");
    mono += 1000;
    assert.strictEqual(ctx.DLZMOD_sleepTouch("DOWN_10_10"), true, "still asleep: dropped, asks again");
    assert.strictEqual(ctx.DLZMOD_sleepTouch("UP_10_10"), true);
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_SLEEP", { wake: 1 }], ["DLZMOD_SLEEP", { wake: 1 }]]);
    ui.cmds.length = 0;
    ctx.Data.data["dlzmod.sleep"] = 0;
    assert.strictEqual(ctx.DLZMOD_sleepTouch("DOWN_10_10"), false);
    // held when the mixer falls asleep: its release still goes on, nothing stays held
    ctx.Data.data["dlzmod.sleep"] = 1;
    assert.strictEqual(ctx.DLZMOD_sleepTouch("UP_10_10"), false, "nothing stays held");
    // begun asleep, going on awake: its moves and its release are dropped too
    assert.strictEqual(ctx.DLZMOD_sleepTouch("DOWN_10_10"), true);
    ctx.Data.data["dlzmod.sleep"] = 0;
    assert.strictEqual(ctx.DLZMOD_sleepTouch("MOVE_14_10"), true);
    assert.strictEqual(ctx.DLZMOD_sleepTouch("UP_14_10"), true);
    // an ordinary touch awake goes on whole
    assert.strictEqual(ctx.DLZMOD_sleepTouch("DOWN_10_10"), false);
    assert.strictEqual(ctx.DLZMOD_sleepTouch("MOVE_14_10"), false);
    assert.strictEqual(ctx.DLZMOD_sleepTouch("UP_14_10"), false);
    mono += 4000;
    ctx.DLZMOD_sleepTouch("DOWN_10_10");
    ctx.DLZMOD_sleepTouch("MOVE_10_10");
    mono += 6000;
    ctx.DLZMOD_sleepTouch("DOWN_10_10");
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_SLEEP", { touch: 1 }], ["DLZMOD_SLEEP", { touch: 1 }]]);
  } finally {
    ctx.Data.data["dlzmod.sleep"] = keep;
    delete ctx.performance;
    ui.cmds.length = 0;
  }
});
test("button brightness: Settings' fourth knob on dlzmod.button, through the stand-in (#331)", () => {
  const knobs0 = ctx.Color.knobs;
  ctx.Color.knobs = knobs0 || ["#a", "#b", "#c", "#d"];
  try {
    const list = ["screen", "lit", "dim"].map((k) => ({ control: { key: "settings.brightness." + k } }));
    const knobs = ctx.DLZMOD_brightKnobs(list);
    assert.strictEqual(knobs.length, 4);
    assert.deepStrictEqual(knobs.slice(0, 3).map((e) => e.control.key), list.map((e) => e.control.key), "Mackie's three as they were");
    assert.strictEqual(knobs[3].control.key, "f.1.pan", "knob 4 on its stand-in");
    assert.strictEqual(ctx.DLZMOD_knobState.steps[3], "dlzmod.button", "which moves Button Brightness");
    const other = [{ control: { key: "x" } }];
    assert.strictEqual(ctx.DLZMOD_brightKnobs(other), other, "another list untouched");
  } finally {
    ctx.Color.knobs = knobs0;
  }
});
test("sleep: the pad editor hides Pad Behavior for a sleep pad, shows it for the other Control modes", () => {
  const keep = ctx.E_PAD_MODE, d = ctx.Data.data;
  ctx.E_PAD_MODE = { SAMPLE: 0, CONTROL: 1, FX: 2 };
  const b = () => ({ shown: true, hide() { this.shown = false; }, show() { this.shown = true; } });
  const page = { bBehavior: [b(), b()], getPrefix: () => "B.0.1.", update() {} };
  try {
    d["B.0.1.mode"] = 1;
    d["B.0.1.ctrl.mode"] = "sleep";
    ctx.DLZMOD_sleepBehavior(page);
    assert.deepStrictEqual(page.bBehavior.map((x) => x.shown), [false, false]);
    d["B.0.1.ctrl.mode"] = "mute";
    ctx.DLZMOD_sleepBehavior(page);
    assert.deepStrictEqual(page.bBehavior.map((x) => x.shown), [true, true]);
    d["B.0.1.mode"] = 0;
    page.bBehavior.forEach((x) => x.hide());
    ctx.DLZMOD_sleepBehavior(page);
    assert.deepStrictEqual(page.bBehavior.map((x) => x.shown), [false, false], "a Sample pad: stock's own choice");
  } finally {
    ctx.E_PAD_MODE = keep;
    delete d["B.0.1.mode"];
    delete d["B.0.1.ctrl.mode"];
  }
});
test("sleep: the pad editor's seven Control modes fit its page; Sleep After stores minutes", () => {
  const w = ctx.DLZMOD_padModeW(), xs = [0, 1, 2, 3, 4, 5, 6].map(ctx.DLZMOD_padModeX);
  // centred anchors: each button from x - w/2 to x + w/2 around the page's middle (590 px wide)
  assert.ok(xs[6] - xs[0] + w <= 586, "seven in the page");
  for (let n = 1; n < 7; n++) assert.ok(xs[n] - xs[n - 1] > w, "a gap between buttons");
  assert.deepStrictEqual(plain(ctx.DLZMOD_sleepAfterItems().map((i) => i[1])), [0, 10, 15, 30, 60]);
  const src = fs.readFileSync(path.join(APP_DIR, "..", "patch.py"), "utf8");
  assert.ok(src.includes('E_PAD_CONTROL_MODE.DUCKING,\\"sleep\\"]'), "the mode's key is the server's (DLZMOD_sleepPadIs)");
  assert.ok(src.includes("if(DLZMOD_sleepTouch(e))return;"), "touches go through DLZMOD_sleepTouch");
});
