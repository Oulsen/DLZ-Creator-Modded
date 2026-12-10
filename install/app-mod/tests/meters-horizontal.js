// Tests for a horizontal strip meter (dlzmod-theme.js).
const assert = require("assert");
const { test, settings, ctx, stripMeter, zones, ticks } = require("./harness");

test("meters: a horizontal strip meter gets the same zones and ticks, along its width", () => {
  settings({ "dlzmod.meterMarks": 1 });
  const t = { fills: [], fillStyle: null, fillRect(x, y, w) {
    this.fills.push([this.fillStyle, x, x + w]);
  } };
  ctx.DLZMOD_vuPaint(stripMeter({ horizontal: true, w: 100, h: 6 }), t, 95, 100);
  assert.deepStrictEqual(zones(t), [["#ffff00", 75, 90], ["#ff0000", 90, 95]]);
  assert.deepStrictEqual(ticks(t), [92, 85, 77, 70, 55, 40]);
});
