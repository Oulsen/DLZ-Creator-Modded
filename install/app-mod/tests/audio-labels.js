// Tests for the Ducking page's labels and marks (dlzmod-audio.js).
const assert = require("assert");
const { test, ctx, plain, canvasLog, withGlobals, textsOf, marksOf } = require("./harness");

test("ducking: the Ducking page's labels, its values in dB and the mod's marks, both models", () => {
  const saved = Object.assign({}, ctx.Data.data);
  const sw = (x, y) => ({ x, y, geomCenterX: () => x + 34, geomCenterY: () => y + 22 });
  try {
    for (const lite of [true, false]) {
      withGlobals({ LITE_MODE: lite ? 1 : 0 }, () => {
        const strips = ctx.DLZMOD_duckStrips();
        const row = (list, y) => list.map((m, n) => sw(96 + 58 * n, y));
        const w = { depth: { x: 16, w: 262 }, threshold: { x: 312, w: 262 }, speed: sw(24, 296),
          trig: row(strips.mics, 366), duck: row(strips.ducked, 436) };
        Object.assign(ctx.Data.data, { "dlzmod.duck.depth": 0.4, "dlzmod.duck.threshold": 0.5 });
        const t = canvasLog();
        ctx.DLZMOD_duckPaint({ w: 590, dlzmodDuck: w }, t);
        const mics = plain(strips.mics.map((m) => m[0])), ducked = plain(strips.ducked.map((m) => m[0]));
        assert.deepStrictEqual(textsOf(t), ["Lowers the other channels while a trigger mic is heard.",
          "Depth", "-20 dB", "Threshold", "-25 dB", "Speed", "Always on", "no pad needed",
          "Trigger", ...mics, "Ducked", ...ducked]);
        assert.deepStrictEqual(ducked, lite ? ["1", "2", "3/4", "5/6", "7/8", "9/10", "11/12"]
          : ["1", "2", "3", "4", "5/6", "7/8", "9/10", "11/12"], "the Overview's labels");
        assert.strictEqual(marksOf(t).length, 6, "Depth, Threshold, Speed, Always on, Trigger, Ducked");
        const none = canvasLog();
        ctx.DLZMOD_duckPaint({ w: 590 }, none);
        assert.deepStrictEqual(none.texts, [], "the widgets not built: stock's page");
      });
    }
  } finally {
    ctx.Data.data = saved;
  }
});
