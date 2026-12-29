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

// #374: size and date in the Media page's list
const mediaList = (info, items) => {
  const list = { w: 880, itemHeight: 42, textOffsetX: 24, scrollWidth: 4, items };
  ctx.DLZMOD_mediaKeep(list, { list: items, dlzmodInfo: info });
  return list;
};
const canvas = () => ({ font: "row", texts: [], drawText(...a) {
  this.texts.push(a);
  this.font = a[3].font;
} });

test("media list: size and date on the right of a row, black on the selected one, the row's font put back", () => {
  const list = mediaList({ "a.wav": [412e6, "14 Dec 07:13"], "b.wav": [10, ""] }, ["a.wav", "b.wav", "constructor"]);
  const t = canvas();
  ctx.DLZMOD_mediaRow(list, t, 0, 0, false);
  assert.deepStrictEqual(t.texts.map((x) => x.slice(0, 3)), [["412 MB", 726, 22], ["14 Dec 07:13", 862, 22]]);
  assert.strictEqual(t.font, "row");
  ctx.DLZMOD_mediaRow(list, t, 1, 42, true);
  assert.deepStrictEqual(t.texts.slice(2).map((x) => x.slice(0, 3)), [["10 bytes", 726, 64]], "no date: the size only");
  assert.strictEqual(t.texts[2][3].color, ctx.Color.black);
  ctx.DLZMOD_mediaRow(list, t, 2, 84, false);
  assert.strictEqual(t.texts.length, 3, "a name without info (also one every object has): stock's row");
});

test("media list: the drives' own list and an older server's answer stay stock's", () => {
  const list = mediaList(undefined, ["usb:\\", "sd:\\"]);
  const t = canvas();
  ctx.DLZMOD_mediaRow(list, t, 0, 0, false);
  ctx.DLZMOD_mediaRow({ items: ["x"] }, t, 0, 0, false);
  assert.strictEqual(t.texts.length, 0);
  assert.strictEqual(ctx.DLZMOD_mediaKeep(list, { list: null }), null);
});

test("media list: a long name ends left of the size, one without a size at stock's 48", () => {
  const long = "W".repeat(60);
  const shortened = { shortenMid: (s, n) => (s.length <= n ? s : s.slice(0, n)) };
  const old = { f: ctx.$F, calc: ctx.calcShortenedWidth, app: ctx.app };
  let room = 0;
  ctx.$F = shortened;
  ctx.app = { ctx: { font: "the list's" } };
  ctx.calcShortenedWidth = (fn, font, width, max) => {
    ctx.app.ctx.font = font;   // as Mackie's does
    room = width;
    return Math.min(max, 33);
  };
  try {
    const list = mediaList({ [long]: [1, ""] }, [long]);
    assert.strictEqual(ctx.DLZMOD_mediaName(list, long).length, 33);
    assert.strictEqual(ctx.app.ctx.font, "the list's", "the rows keep the list's font");
    assert.ok(room * 15 / 16 + 24 < 726 - 80, "the name's room ends before a size of 80 px");
    assert.strictEqual(ctx.DLZMOD_mediaName(list, "V".repeat(60)).length, 48);
    assert.strictEqual(ctx.DLZMOD_mediaName(list, ""), "");
  } finally {
    ctx.$F = old.f;
    ctx.calcShortenedWidth = old.calc;
    ctx.app = old.app;
  }
});
