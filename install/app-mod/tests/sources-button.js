// Tests for the source button on the strip's panel (dlzmod-sources.js).
const assert = require("assert");
const { test, withRegKey, ctx, withGlobals, plain, canvasLog, ui, marksOf, withSrc, srcStrip, Widget } = require("./harness");

test("sources: the button shows the strip's source and icon, repaints on any source key, opens the list; the marks",
  () => withRegKey(() => {
  withSrc("xs", () => {
    const keep = { mi: ctx.$MI, icon: ctx.ICON_FONT };
    Object.assign(ctx, { $MI: { wire: "W", usb: "U", sd: "S", bluetooth: "B" }, ICON_FONT: { ndi: "N" } });
    ctx.E_CH_TYPE.SAMPLE = 2;
    try {
      const v0 = srcStrip("xs", "v.0."), pads = { type: 2, prefix: "s.", getIcon: () => "P", getSources: () => [] };
      ctx.SELECTED = () => v0;
      // a virtual channel's default icon follows its source: Bluetooth's, a line input's, NDI's
      assert.deepStrictEqual([5, 0, 6].map((id) => {
        ctx.Data.data["v.0.dlzmodSrc"] = id;
        return ctx.DLZMOD_srcIcon(v0);
      }), ["B", "W", "N"]);
      ctx.$MI = {};
      assert.strictEqual(ctx.DLZMOD_srcIcon(v0), "N", "NDI's own font icon");
      ctx.Data.data["v.0.dlzmodSrc"] = 5;
      assert.strictEqual(ctx.DLZMOD_srcIcon(v0), 0, "no icon: stock's first");
      ctx.$MI = { wire: "W", usb: "U", sd: "S", bluetooth: "B" };
      // NDI's logo is drawn smaller in Mackie's icon font; without that font the Material icons
      const iconFont = (icon) => withGlobals({ getIconFont: (i, px) => i + "@" + px },
        () => ctx.DLZMOD_srcIconFont(icon, 28));
      assert.deepStrictEqual([iconFont("N"), iconFont("B")], ["N@17px", "B@28px"]);
      assert.strictEqual(ctx.DLZMOD_srcIconFont("B", 28), "mi 28px");
      assert.deepStrictEqual(plain(ctx.DLZMOD_srcKeys()), ["p.0.src", "p.0.dlzmodSrc", "p.1.src", "p.1.dlzmodSrc",
        "p.2.src", "p.2.dlzmodSrc", "v.0.src", "v.0.dlzmodSrc", "v.1.src", "v.1.dlzmodSrc",
        "s.dlzmodSrc", "s.dlzmodPads"]);
      const page = new Widget(null, {});
      const b = ctx.DLZMOD_srcButton(page, [10, 34, 10], 50);
      assert.deepStrictEqual(b.keys, plain(ctx.DLZMOD_srcKeys()), "repainted on a change from anywhere");
      b.getState();
      assert.deepStrictEqual([b.text, b.dlzmodIcon], ["Bluetooth", "B"]);
      const t = canvasLog();
      b.paintOverlay(t);
      assert.deepStrictEqual(t.texts.map((x) => [x[0], x[3].font]), [["B", "mi 28px"]], "the icon on the left");
      ctx.SELECTED = () => ({ type: ctx.E_CH_TYPE.INPUT, prefix: "i.0." });
      b.getState();
      assert.strictEqual(b.text, "Bluetooth", "a mic strip: left as it was (the panel is hidden there)");
      ctx.SELECTED = () => v0;
      const n = ui.windows.length;
      b.onPress();
      assert.strictEqual(ui.windows.length, n + 1, "the list");
      ctx.DLZMOD_srcPopupState.open.close();
      assert.strictEqual(ctx.DLZMOD_srcPopupState.open, null);
      // the marks: left of the button; on the pads also Keep Pads (with its label), the trim, Mix-Minus
      const vis = (y) => ({ visible: true, y, geomCenterY: () => y + 20 });
      const panel = { dlzmodSrc: Object.assign(vis(39), { x: 100 }), dlzmodPads: vis(96), trim: vis(200),
        mixMinus: vis(280) };
      const mv = canvasLog();
      ctx.DLZMOD_srcMark(panel, mv);
      assert.deepStrictEqual([marksOf(mv), mv.texts], [[[88, 59]], []], "a stereo strip: the button's mark only");
      ctx.SELECTED = () => pads;
      const mp = canvasLog();
      ctx.DLZMOD_srcMark(panel, mp);
      assert.deepStrictEqual(marksOf(mp), [[88, 59], [88, 116], [88, 185], [88, 300]]);
      assert.deepStrictEqual(mp.texts.map((x) => [x[0], x[1], x[3].color]), [["Keep Pads", 100, "#d0d0d0"]]);
      panel.mixMinus.visible = false;
      panel.dlzmodPads.visible = false;
      const hidden = canvasLog();
      ctx.DLZMOD_srcMark(panel, hidden);
      assert.deepStrictEqual([marksOf(hidden).length, hidden.texts], [2, []], "hidden ones get none");
      panel.dlzmodSrc.visible = false;
      const off = canvasLog();
      ctx.DLZMOD_srcMark(panel, off);
      assert.deepStrictEqual(off.rects, [], "no source button: no marks at all");
      // the pads' Mix-Minus mark of Mackie's panels, on the pads only
      const mm = canvasLog();
      ctx.DLZMOD_srcPadsMark(mm, vis(280), 14);
      ctx.SELECTED = () => v0;
      ctx.DLZMOD_srcPadsMark(mm, vis(280), 14);
      assert.deepStrictEqual(marksOf(mm), [[14, 300]]);
    } finally {
      Object.assign(ctx, { $MI: keep.mi, ICON_FONT: keep.icon });
      if (ctx.DLZMOD_srcPopupState.open) ctx.DLZMOD_srcPopupState.open.close();
    }
  });
}));
