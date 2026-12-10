// Tests for the date and time in recording names (dlzmod-media.js).
const assert = require("assert");
const { test, settings, ctx } = require("./harness");

// #14: the date and time switch on Settings, Recording / Routing
test("recording date: a row like the panel's own, its key known before the panel is built, four rows fit", () => {
  settings({});
  assert.deepStrictEqual(Array.from(ctx.DLZMOD_recDateRow()), ["dlzmod.recDate", "Date & Time in Name", 0]);
  assert.strictEqual(ctx.Data.data["dlzmod.recDate"], 0, "Mackie's Data refuses an unknown key");
  settings({ "dlzmod.recDate": 1 });
  ctx.DLZMOD_recDateRow();
  assert.strictEqual(ctx.Data.data["dlzmod.recDate"], 1, "a saved value stays");
  // the toggle buttons above end at 109 + 50; the switches are 44 high in a 392 high panel
  assert.ok(ctx.DLZMOD_recRowY(0) > 159 + 15);
  assert.ok(ctx.DLZMOD_recRowY(3) + 44 <= 392 - 10);
  const t = { calls: [], fRect(...a) { this.calls.push(a); } };
  ctx.DLZMOD_stockMark(t, { geomCenterY: () => 334 });
  assert.deepStrictEqual(t.calls, [["#FFD600", 10, 325, 3, 18]]);
  ctx.DLZMOD_stockMark(t, undefined);
  assert.strictEqual(t.calls.length, 1, "no row: no mark");
  ctx.DLZMOD_stockMark(t, { geomCenterY: () => 104 }, 18);
  assert.deepStrictEqual(t.calls[1], ["#FFD600", 18, 95, 3, 18], "another x (the EQ page's box)");
  // a real fRect sets the fill style; the next stock label (Color) must not draw in yellow
  const c = { fillStyle: "#FFFFFF", fRect(col) { this.fillStyle = col; } };
  ctx.DLZMOD_stockMark(c, { geomCenterY: () => 334 });
  assert.strictEqual(c.fillStyle, "#FFFFFF", "the fill style is put back");
});
