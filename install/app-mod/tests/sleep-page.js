// Tests for the pad editor's Sleep mode and the Sleep settings (dlzmod-sleep.js).
const assert = require("assert");
const { test, ctx, withGlobals, withRegKey, plain, ui, canvasLog, marksOf, textsOf, kind, Widget } = require("./harness");

test("sleep: the pad editor's seventh mode is named Sleep, with Font Awesome's moon, and says how to wake it", () => {
  assert.strictEqual(ctx.DLZMOD_sleepLabel(), "Sleep");
  assert.strictEqual(ctx.DLZMOD_sleepIcon(), String.fromCharCode(0xf186));
  const text = ctx.DLZMOD_sleepPadText();
  assert.match(text, /the sound keeps running/);
  assert.match(text, /Any button, pad, knob, fader or a tap on the screen wakes it\.$/);
});
test("sleep: Button Brightness and Sleep After under Mackie's sliders, Sleep Now next to it on the screen and in a browser", () => {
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
        const b = page.dlzmodButton, s = page.dlzmodSleep, now = page.dlzmodSleepNow, rowY = ctx.DLZMOD_brightRow(4);
        assert.deepStrictEqual([b.key, b.label, b.color, plain(b.anchors)],
          ["dlzmod.button", "Home, REC, AUTOMIX Brightness", "k3", [30, ctx.DLZMOD_brightRow(3), 30, null]]);
        assert.deepStrictEqual([s.key, s.label, plain(s.items), plain(s.values)],
          ["dlzmod.sleepAfter", "Sleep After (minutes)", [["Off", "10", "15", "30", "60"]], [0, 10, 15, 30, 60]]);
        assert.deepStrictEqual([ctx.Data.data["dlzmod.sleepAfter"], ctx.Data.data["dlzmod.button"]], [0, 0.88],
          "Off, and the buttons' default");
        assert.deepStrictEqual([now.visible, now.text, plain(now.anchors)], [true, "Sleep Now", [null, rowY, 30, null]],
          "Sleep Now: the same place on the screen and in a browser");
        ui.cmds.length = 0;
        now.onPress();
        assert.deepStrictEqual(ui.cmds, [["DLZMOD_SLEEP", { sleep: 1 }]]);
        // the stock sliders and Button Brightness 62 apart, Sleep After and its line under them, in the 390 high panel
        const rows = [0, 1, 2, 3, 4].map(ctx.DLZMOD_brightRow);
        assert.deepStrictEqual(rows.slice(1, 4).map((y, i) => y - rows[i]), [62, 62, 62]);
        assert.ok(rows[4] >= rows[3] + 62 && rows[4] + 46 + 18 <= 390 - 20, "Sleep After fits: " + rows[4]);
        const t = canvasLog();
        ctx.DLZMOD_sleepMark(t, page);
        assert.deepStrictEqual(marksOf(t), [[10, b.y - 12], [10, s.y - 12]], "the mod's mark at both labels");
        assert.deepStrictEqual(textsOf(t), ["Asleep while recording: the top knob flashes red"]);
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
test("sleep: in a browser Sleep Now is Wake Up while the mixer sleeps, both ways; the mixer's screen keeps Sleep Now", () => {
  const saved = Object.assign({}, ctx.Data.data);
  try {
    withRegKey(() => {
      for (const external of [true, false]) {
        ctx.Data.data = {};
        ctx.EXTERNAL = external;
        const page = new Widget(null, {});
        ctx.DLZMOD_sleepRow(page, 30);
        const now = page.dlzmodSleepNow;
        // what the button says and sends with the server's word on it
        const shows = (sleep) => {
          ctx.Data.data["dlzmod.sleep"] = sleep;
          now.getState();
          ui.cmds.length = 0;
          now.onPress();
          return [now.text, ...ui.cmds.map((c) => c[1])];
        };
        const awake = ["Sleep Now", { sleep: 1 }];
        assert.deepStrictEqual(shows(0), awake);
        assert.deepStrictEqual(shows(1), external ? ["Wake Up", { wake: 1 }] : awake, "asleep, external " + external);
        assert.deepStrictEqual(shows(0), awake, "awake again");
        assert.deepStrictEqual(now.keys, external ? ["dlzmod.sleep"] : undefined,
          "repaints by itself when the mixer sleeps or wakes, only in a browser");
      }
    });
  } finally {
    ctx.EXTERNAL = false;
    ctx.Data.data = saved;
  }
});
