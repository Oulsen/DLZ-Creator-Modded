// Tests for the pad editor's Sleep mode and the Sleep settings (dlzmod-sleep.js).
const assert = require("assert");
const { test, ctx, withGlobals, plain, ui, canvasLog, marksOf, kind, Widget } = require("./harness");

test("sleep: the pad editor's seventh mode is named Sleep, with Font Awesome's moon, and says how to wake it", () => {
  assert.strictEqual(ctx.DLZMOD_sleepLabel(), "Sleep");
  assert.strictEqual(ctx.DLZMOD_sleepIcon(), String.fromCharCode(0xf186));
  const text = ctx.DLZMOD_sleepPadText();
  assert.match(text, /the sound keeps running/);
  assert.match(text, /Any button, pad, knob, fader or a tap on the screen wakes it\.$/);
});
test("sleep: Button Brightness and Sleep After under Mackie's sliders, Sleep Now only on the mixer's screen", () => {
  const range = ctx.Util.range, knobs = ctx.Color.knobs, saved = Object.assign({}, ctx.Data.data);
  ctx.Util.range = (from, to, step) => [from, to, step];
  ctx.Color.knobs = ["k0", "k1", "k2", "k3"];
  try {
    withGlobals({ E1HSlider: kind() }, () => {
      for (const external of [false, true]) {
        ctx.Data.data = {};
        ctx.EXTERNAL = external;
        const page = new Widget(null, {});
        ctx.DLZMOD_buttonRow(page, 30);
        ctx.DLZMOD_sleepRow(page, 30);
        const b = page.dlzmodButton, s = page.dlzmodSleep, now = page.dlzmodSleepNow;
        assert.deepStrictEqual([b.key, b.label, b.color, plain(b.anchors)],
          ["dlzmod.button", "Home, REC, AUTOMIX Brightness", "k3", [30, ctx.DLZMOD_brightRow(3), 30, null]]);
        assert.deepStrictEqual([s.key, s.label, plain(s.items), plain(s.values)],
          ["dlzmod.sleepAfter", "Sleep After (minutes)", [["Off", "10", "15", "30", "60"]], [0, 10, 15, 30, 60]]);
        assert.deepStrictEqual([ctx.Data.data["dlzmod.sleepAfter"], ctx.Data.data["dlzmod.button"]], [0, 0.88],
          "Off, and the buttons' default");
        assert.strictEqual(now.visible, !external, "Sleep Now: the server takes it from the mixer's screen alone");
        ui.cmds.length = 0;
        now.onPress();
        assert.deepStrictEqual(ui.cmds, [["DLZMOD_SLEEP", { sleep: 1 }]]);
        // the stock sliders and Button Brightness 66 apart, Sleep After under them, all in the ~370 high panel
        const rows = [0, 1, 2, 3, 4].map(ctx.DLZMOD_brightRow);
        assert.deepStrictEqual(rows.slice(1, 4).map((y, i) => y - rows[i]), [66, 66, 66]);
        assert.ok(rows[4] >= rows[3] + 66 && rows[4] + 46 <= 370, "Sleep After fits: " + rows[4]);
        const t = canvasLog();
        ctx.DLZMOD_sleepMark(t, page);
        assert.deepStrictEqual(marksOf(t), [[10, b.y - 12], [10, s.y - 12]], "the mod's mark at both labels");
        const none = canvasLog();
        ctx.DLZMOD_sleepMark(none, {});
        assert.deepStrictEqual(none.rects, [], "rows not built: no marks");
      }
    });
  } finally {
    ctx.EXTERNAL = false;
    ctx.Util.range = range;
    ctx.Color.knobs = knobs;
    ctx.Data.data = saved;
  }
});
