// Tests for Mackie's messages while the header is hidden (dlzmod-header.js).
const assert = require("assert");
const { plain, test, reset, settings, ctx, ui, tick, Widget, TopBar, fakeTimers } = require("./harness");

// #58: Mackie's messages (showToast) while the header is hidden. o.shown: the header shown, o.nav false:
// a full-screen page (no tab bar). closeModals as Mackie's (app.setPage and Escape run it): a forEach
// that destroys, so a widget after a destroyed one is skipped
const msgApp = (o = {}) => {
  const nav = new Widget(null, { w: 950, h: 66, globalX: () => 0, globalY: () => 0, visible: o.nav !== false });
  const top = Object.assign(new TopBar(), { visible: !!o.shown, h: 30, bgColor: "black",
    setVisible(v) {
      this.visible = v;
    } });
  return { navBar: nav, topBar: top, mWidgets: [], fg: 0, drawAllFg() {
    this.fg++;
  }, closeModals() {
    this.mWidgets.forEach((w) => w.autoCloseModal !== false && w.destroy());
  }, updateGeometry() {}, update() {} };
};
const barTexts = (bar) => {
  const texts = [];
  Object.assign(bar, { w: 950, h: 30 });   // as Mackie's Widget takes its size
  bar.paint({ fillRect() {}, fRect() {}, drawText: (...x) => texts.push(x) });
  return plain(texts);
};
test("header hidden: a message shows in a bar over the tab bar for its time; a new one takes its place", async () => {
  reset();
  settings({ "dlzmod.hideHeader": 1 });
  ctx.DLZMOD_hookMessages();
  ctx.DLZMOD_hookMessages();   // once, however often the page is built
  const a = msgApp();
  ctx.app = a;
  const f = fakeTimers();
  try {
    a.topBar.showMessage("Saved: Show 1", undefined, 30);
    assert.deepStrictEqual(plain(ui.headerMsgs), [["Saved: Show 1", "main", 30]], "the header keeps it too, once");
    const bar = ctx.DLZMOD_headerState.bar;
    assert.ok(bar._overlay && bar.ignoreEvents, "on the foreground layer; a tap goes to the tab below");
    assert.deepStrictEqual(a.mWidgets, [], "not a modal widget");
    assert.ok(bar.updates > 0, "drawn at once");
    assert.deepStrictEqual(plain([bar.anchors, bar.size]), [[0, 0], [950, 30]], "the tab bar's width, the header's height");
    assert.deepStrictEqual(barTexts(bar), [["Saved: Show 1", 475, 16,
      { color: "main", font: "600 13pt", align: "center", valign: "middle" }]]);
    a.topBar.showMessage("Loaded: Show 2", "red", 30);
    const second = ctx.DLZMOD_headerState.bar;
    assert.ok(bar.destroyed && second !== bar, "replaced");
    assert.ok(f.timeouts.some((t) => t.ms === 30), "the bar waits for its time");
    f.flush();
    assert.ok(second.destroyed && ctx.DLZMOD_headerState.bar === null, "gone after its time");
    assert.strictEqual(a.navBar.updates, 2, "the tab bar draws again after each (the device keeps a closed overlay drawn)");
    assert.strictEqual(a.fg, 0);
    const popup = new Widget(a, {});
    popup.setOverlay(true);
    a.topBar.showMessage("Renamed", undefined, 5);
    f.flush();
    assert.strictEqual(a.fg, 1, "an open popup draws again too");
  } finally {
    f.restore();
    ctx.app = undefined;
  }
});
test("message bar: stays through a page switch, which still closes a popup; gone with the header or a full-screen page", async () => {
  reset();
  settings({ "dlzmod.hideHeader": 1 });
  ctx.DLZMOD_hookMessages();
  const a = msgApp();
  ctx.app = a;
  try {
    // a snapshot load: "Loaded: ..." and at once app.setPage, which first closes the modal widgets
    const popup = new Widget(a, {});
    popup.setOverlay(true);
    a.topBar.showMessage("Loaded: Show 1", undefined, 1000);
    const bar = ctx.DLZMOD_headerState.bar;
    a.closeModals();
    assert.ok(popup.destroyed, "the popup closed, as in stock");
    assert.ok(!bar.destroyed && ctx.DLZMOD_headerState.bar === bar, "the message still shows");
    a.navBar.visible = false;   // a full-screen page: drawn without the bar
    assert.deepStrictEqual(barTexts(bar), []);
    a.navBar.visible = true;
    ctx.DLZMOD_applyHeader();   // Hide header changed (also from a browser): its place moves
    assert.ok(bar.destroyed && ctx.DLZMOD_headerState.bar === null);
    const before = bar.updates;
    a.topBar.showMessage("Saved: Show 1", undefined, 1000);
    const again = ctx.DLZMOD_headerState.bar;
    ctx.DLZMOD_repaintSoon();   // a popup closed: the cleared foreground layer took the bar along
    await tick(10);
    assert.ok(again.updates >= 2 && bar.updates === before, "drawn again");
    again.destroy();
    await tick(10);
  } finally {
    ctx.app = undefined;
  }
});
test("header shown, or a full-screen page: the message stays Mackie's, no bar", () => {
  for (const [hide, o] of [[0, { shown: true }], [1, { nav: false }]]) {
    reset();
    settings({ "dlzmod.hideHeader": hide });
    ctx.DLZMOD_hookMessages();
    const a = msgApp(o);
    ctx.app = a;
    try {
      a.topBar.showMessage("Deleted: Show 1");
      assert.strictEqual(ui.headerMsgs.length, 1, JSON.stringify(o));
      assert.strictEqual(ctx.DLZMOD_headerState.bar, null, JSON.stringify(o));
    } finally {
      ctx.app = undefined;
    }
  }
});
