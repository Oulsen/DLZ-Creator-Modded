// Tests for the mod's marks and labels on Mackie's pages.
const assert = require("assert");
const { test, canvasLog, ctx, marksOf, textsOf } = require("./harness");

test("marks and labels on Mackie's pages: Spectrum, the SD card's note, Hear Solo, the Bluetooth name", () => {
  const spectrum = canvasLog();
  ctx.DLZMOD_rtaLabel({ dlzmodSpectrum: { geomCenterY: () => 104 } }, spectrum);
  assert.deepStrictEqual(spectrum.texts.map((x) => x.slice(0, 3)), [["Spectrum", 26, 104]]);
  assert.deepStrictEqual(marksOf(spectrum), [[18, 104]], "the mark inside the EQ page's box");
  const noSwitch = canvasLog();
  ctx.DLZMOD_rtaLabel({}, noSwitch);
  assert.deepStrictEqual([noSwitch.texts, noSwitch.rects], [[], []], "no switch: nothing");
  // the Bluetooth / Disk tab: where the SD card's Format button was
  const sd = canvasLog();
  ctx.DLZMOD_paintSdNote(sd, { w: 600, h: 400 });
  assert.deepStrictEqual(sd.texts.map((x) => x.slice(0, 3)),
    [["DLZ Creator Modded", 300, 335], ["runs from this card", 300, 358]]);
  assert.strictEqual(sd.texts[0][3].color, ctx.DLZMOD_accent(), "the mod's name in its colour");
  // the headphone page's Hear Solo label above its switch, the mark left of it
  const solo = canvasLog();
  const sw = { x: 826, y: 287, geomCenterX: () => 860, geomCenterY: () => 309 };
  ctx.DLZMOD_hpSoloLabel({ dlzmodSolo: sw }, solo);
  assert.deepStrictEqual(solo.texts.map((x) => x.slice(0, 3)), [["Hear\nSolo", 860, 275]]);
  assert.deepStrictEqual(marksOf(solo), [[814, 309]]);
  const noSolo = canvasLog();
  ctx.DLZMOD_hpSoloLabel({}, noSolo);
  assert.deepStrictEqual(noSolo.texts, []);
  // the Bluetooth name: "…" until the server answers, the name (or stock's), the note under it
  const panel = { w: 600, dlzmodRename: { geomTop: () => 300 } };
  const bt = (s) => {
    ctx.DLZMOD_setBtName(s);
    const t = canvasLog();
    ctx.DLZMOD_btNamePaint(t, panel);
    return t;
  };
  try {
    const asked = bt({});
    assert.deepStrictEqual(textsOf(asked), ["Name", "…"]);
    assert.deepStrictEqual(marksOf(asked), [[10, 268]]);
    assert.deepStrictEqual(textsOf(bt({ stock: "DLZ Creator XS", name: "" })), ["Name", "DLZ Creator XS"]);
    const renamed = bt({ stock: "DLZ Creator XS", name: "Studio", asked: 1 });
    assert.deepStrictEqual(textsOf(renamed), ["Name", "Studio", "Phones see it from the next start"]);
    assert.strictEqual(renamed.texts[2][3].color, "#FFD600");
    const noRow = canvasLog();
    ctx.DLZMOD_btNamePaint(noRow, { w: 600 });
    assert.deepStrictEqual(noRow.texts, [], "no Rename... button: nothing");
  } finally {
    ctx.DLZMOD_setBtName(null);
  }
});
