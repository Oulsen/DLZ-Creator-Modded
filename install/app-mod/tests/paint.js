// Tests for paint saved in a full redraw (dlzmod-paint.js).
const assert = require("assert");
const { test, ctx, plain } = require("./harness");

test("the top sheet's clear: once, then again only after something used the sheet", () => {
  const env = ctx.$ENV;
  const clears = [];
  const ui = { w: 1024, h: 600, fctx: { clearRect: (...a) => clears.push(a) } };
  try {
    ctx.$ENV = { isNode: true };
    ctx.DLZMOD_fgEmpty = false;
    ctx.DLZMOD_fgClear(ui);
    assert.deepStrictEqual(clears, [[0, 0, 1024, 600]], "not known to be empty: cleared");
    ctx.DLZMOD_fgClear(ui);
    assert.strictEqual(clears.length, 1, "known to be empty: left out");
    ctx.DLZMOD_fgEmpty = false;
    ctx.DLZMOD_fgClear(ui);
    assert.strictEqual(clears.length, 2, "used since: cleared");
    ctx.$ENV = { isNode: false };
    ctx.DLZMOD_fgEmpty = false;
    ctx.DLZMOD_fgClear(ui);
    ctx.DLZMOD_fgClear(ui);
    assert.strictEqual(clears.length, 4, "a browser's canvas is not tracked: always cleared");
  } finally {
    ctx.$ENV = env;
    ctx.DLZMOD_fgEmpty = false;
  }
});
test("the update queue: a child is left to a page later in the same tick, painted if it was not", () => {
  const ui = { widgets: [], ctx: "screen" };
  const painted = [];
  const widget = (more) => ({ visible: true, UPDATE_QUEUED: true,
    internalUpdate(t) { this.UPDATE_QUEUED = false; painted.push([this.name, t]); }, ...more });
  const page = widget({ name: "page", parent: ui });
  const box = { parent: page, visible: true };
  const panel = (more = {}) => widget({ name: "panel", parent: box, ...more });
  const skip = (w, q, i = 0, n = q.length) => ctx.DLZMOD_repaintedByParent(w, q, i, n);
  ctx.DLZMOD_leftOut = [];
  let w = panel();
  assert.strictEqual(skip(w, [w, page]), true, "the page comes later in this tick: left out");
  assert.strictEqual(w.UPDATE_QUEUED, true, "its flag stays for the page's repaint to lower");
  w.UPDATE_QUEUED = false;   // the page repainted it
  ctx.DLZMOD_paintLeftOut(ui);
  assert.deepStrictEqual(plain(painted), [], "repainted by the page: not again");
  w = panel();
  assert.strictEqual(skip(w, [w, page]), true);
  ctx.DLZMOD_paintLeftOut(ui);
  assert.deepStrictEqual(plain(painted), [["panel", "screen"]], "the page did not paint it: painted after the loop");
  painted.length = 0;
  ctx.DLZMOD_paintLeftOut(ui);
  assert.deepStrictEqual(plain(painted), [], "only once");
  assert.strictEqual(skip(panel(), [page, panel()], 1), false, "the page came earlier: not waiting");
  assert.strictEqual(skip(panel(), [panel(), page], 0, 1), false, "the page past the loop's end is dropped, not painted");
  assert.strictEqual(skip(panel(), [panel()]), false, "flagged but not in this queue (a group update)");
  box._CACHING = true;
  assert.strictEqual(skip(panel(), [panel(), page]), false, "a cache in between repaints only on a new hash");
  box._CACHING = false;
  assert.strictEqual(skip(panel({ _CACHING: true }), [panel(), page]), false, "its own cache");
  page.visible = false;
  assert.strictEqual(skip(panel(), [panel(), page]), false, "the queue skips a page that is not visible");
  page.visible = true;
  page.hidden = true;
  assert.strictEqual(skip(panel(), [panel(), page]), false, "a hidden page paints nothing");
  page.hidden = false;
  assert.strictEqual(skip(panel({ _overlay: true }), [panel(), page]), false,
    "on the top sheet: the page's redraw would paint it on the screen's layer");
  ctx.DLZMOD_leftOut = [];
});
test("the pad editor's card: filled only in another colour than the page, its path always made", () => {
  const card = () => {
    const calls = [];
    const t = { fRect: (...a) => calls.push(["fRect", ...a]), beginPath: () => calls.push(["beginPath"]),
      roundRect: (...a) => calls.push(["roundRect", ...a]) };
    ctx.DLZMOD_padCard(t, 10, 10, 340, 480, 20);
    return calls;
  };
  const color = ctx.Color, map = ctx.DLZMOD_themeState.map;
  try {
    ctx.Color = { ...color, bg: "#000000", bgOld: "#222222" };
    assert.deepStrictEqual(card(), [["fRect", "#222222", 10, 10, 340, 480, 20]], "Mackie's look: filled");
    ctx.Color = { ...color, bg: "#031311", bgOld: "#031311" };
    assert.deepStrictEqual(card(), [["beginPath"], ["roundRect", 10, 10, 340, 480, 20]],
      "the page's colour: only the path, for the border");
    ctx.DLZMOD_themeState.map = { "#222222": "#000000" };
    ctx.Color = { ...color, bg: "#000000", bgOld: "#222222" };
    assert.strictEqual(card().length, 2, "a look that draws them the same");
  } finally {
    ctx.Color = color;
    ctx.DLZMOD_themeState.map = map;
  }
});
test("a strip's name plate: left out over the strip's own colour, only in a full redraw", () => {
  const need = (strip, c, full) => {
    ctx.DLZMOD_fullRedraw = full;
    const r = ctx.DLZMOD_plateNeeded(strip, c);
    ctx.DLZMOD_fullRedraw = false;
    return r;
  };
  const strip = { bgColor: "#1a1a1a" };
  assert.strictEqual(need(strip, "#1a1a1a", true), false);
  assert.strictEqual(need(strip, "#1a1a1a", false), true, "redrawn on its own it wipes its old contents");
  assert.strictEqual(need(strip, "#aaaaaa", true), true, "another colour: the selected strip's name plate");
  assert.strictEqual(need({ ...strip, _CACHING: true }, "#1a1a1a", true), true, "its own cache");
  const map = ctx.DLZMOD_themeState.map;
  ctx.DLZMOD_themeState.map = { "#1a1a1a": "#223344", "#000003": "#223344" };
  assert.strictEqual(need(strip, "#000003", true), false, "two colours that a look draws the same");
  ctx.DLZMOD_themeState.map = map;
});
test("the Overview's background: not under the strips with a colour of their own", () => {
  const fill = (widgets, more = {}, full = true) => {
    const rects = [], t = { fillRect: (x, y, w, h) => rects.push([x, y, w, h, t.fillStyle]) };
    const mixer = { widgetName: "MainMixer", bgColor: "#000000", w: 871, h: 504, widgets, ...more };
    for (const s of widgets) Object.assign(s, { parent: mixer, y: 0, h: 504, w: 107, ...s });
    ctx.DLZMOD_fullRedraw = full;
    const r = ctx.DLZMOD_ovFill(mixer, t);
    ctx.DLZMOD_fullRedraw = false;
    return r ? plain(rects) : false;
  };
  const strip = (x, bgColor, visible = true, more = {}) => ({ x, bgColor, visible, ...more });
  assert.deepStrictEqual(fill([strip(0, "#000000"), strip(109, "#1A1A1A"), strip(218, "#1A1A1A"), strip(327, "#171E0D"), strip(436, "#000000")]),
    [[0, 0, 109, 504, "#000000"], [216, 0, 2, 504, "#000000"], [325, 0, 2, 504, "#000000"], [434, 0, 437, 504, "#000000"]],
    "the columns left out, the margins and the rest painted");
  assert.deepStrictEqual(fill([strip(109, "#1a1a1a"), strip(0, "#1a1a1a")]), [[107, 0, 2, 504, "#000000"], [216, 0, 655, 504, "#000000"]],
    "in the order of the screen, nothing before a strip at the left edge");
  assert.strictEqual(fill([strip(0, "#000000")]), false, "all in the page's colour: as Mackie's");
  assert.strictEqual(fill([strip(0, "#1a1a1a")], {}, false), false, "redrawn on its own: as Mackie's");
  assert.strictEqual(fill([strip(0, "#1a1a1a")], { dx: 10 }), false, "scrolled: as Mackie's");
  assert.strictEqual(fill([strip(0, "#1a1a1a")], { showScroll: true }), false, "with its scroll bar: as Mackie's");
  assert.strictEqual(fill([strip(0, "#1a1a1a", false)]), false, "a hidden strip paints nothing");
  assert.strictEqual(fill([strip(0, "#1a1a1a")], { _CACHING: true }), false, "in its own cache: as Mackie's");
  assert.strictEqual(fill([strip(0, "#1a1a1a", true, { _CACHING: true })]), false, "a strip in its own cache");
  assert.strictEqual(fill([strip(0, "#1a1a1a", true, { h: 400 })]), false, "shorter than the page: the page shows under it");
  assert.strictEqual(fill([strip(0, "#1a1a1a", true, { y: 4 })]), false, "lower than the page's top");
  assert.deepStrictEqual(fill([strip(0, "#1a1a1a"), strip(50, "#1a1a1a"), strip(764, "#1a1a1a")]), [[157, 0, 607, 504, "#000000"]],
    "overlapping strips, and nothing beyond the last one at the right edge");
  assert.strictEqual(fill([strip(0, "rgba(0,0,0,0.5)")]), false, "see-through: needs the page under it");
  const map = ctx.DLZMOD_themeState.map;
  ctx.DLZMOD_themeState.map = { "#1a1a1a": "#000000" };
  assert.strictEqual(fill([strip(0, "#1a1a1a")]), false, "a look that gives it the page's colour");
  ctx.DLZMOD_themeState.map = map;
});
test("a widget's background: left out only under its page, only in a full redraw", () => {
  const need = (w, full) => {
    ctx.DLZMOD_fullRedraw = full;
    const r = ctx.DLZMOD_bgNeeded(w);
    ctx.DLZMOD_fullRedraw = false;
    return r;
  };
  const list = { bgColor: "#141414" }, other = { bgColor: "#141414" };
  for (const widgetName of ["PageSnapshots", "PageMedia"]) {
    const page = { widgetName, list };
    list.parent = page;
    other.parent = page;
    assert.strictEqual(need(list, true), false);
    assert.strictEqual(need(list, false), true, "redrawn on its own it wipes its old contents");
    assert.strictEqual(need(other, true), true, "not the page's list: the page did not paint under it");
  }
  const fx = { bgColor: "#000000" };
  for (const widgetName of ["PageReverb", "PageDelay", "MainMixer"]) {
    fx.parent = { widgetName, bgColor: "#000000" };
    assert.strictEqual(need(fx, true), false);
    assert.strictEqual(need(fx, false), true);
    fx.parent.bgColor = "#111111";
    assert.strictEqual(need(fx, true), true, "another colour under it");
  }
  const map = ctx.DLZMOD_themeState.map;
  ctx.DLZMOD_themeState.map = { "#000001": "#000000" };
  fx.parent = { widgetName: "MainMixer", bgColor: "#000001" };
  fx.bgColor = "#000000";
  assert.strictEqual(need(fx, true), false, "the Overview's own colour, drawn as the strip's");
  ctx.DLZMOD_themeState.map = { "#000001": "#223344" };
  assert.strictEqual(need(fx, true), true, "the owner's own background: the strip stays");
  ctx.DLZMOD_themeState.map = map;
  assert.strictEqual(need({ parent: { widgetName: "Popup" } }, true), true);
  assert.strictEqual(need({}, true), true, "no parent");
  assert.strictEqual(need({ _CACHING: true, parent: { widgetName: "PageMedia" } }, true), true, "its own cache");
});
