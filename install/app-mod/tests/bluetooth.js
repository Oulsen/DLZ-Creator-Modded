// Tests for the Bluetooth name (dlzmod-bluetooth.js).
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { ctx, test, reset, APP_DIR, ui, tick, plain, enabled, keyboard } = require("./harness");

// #17 the Bluetooth name on Mackie's Bluetooth panel: a stand-in for the panel (280 x 392, Unpair's
// bottom margin 30), the server's state through DLZMOD_setBtName
const btPanel = () => {
  const panel = new ctx.Widget(null, { w: 280, h: 392 });
  ctx.DLZMOD_btNameRow(panel, 30);
  return panel;
};
const XS_STATE = { name: "", stock: "DLZ | Creator XS", max: 16, pending: false, asked: false, again: false, last: "", remote: false };
test("Bluetooth name: Rename... on the left half of the buttons' row, off for a device that may not", () => {
  reset();
  const panel = btPanel(), b = panel.dlzmodRename;
  try {
    assert.strictEqual(b.text, "Rename...");
    assert.deepStrictEqual([...b.anchors], [30, null, null, 30], "left half, Unpair's bottom");
    assert.deepStrictEqual([...b.size], [105, 50], "Unpair's height, half its width");
    for (const [s, want] of [[undefined, false], [XS_STATE, true], [{ ...XS_STATE, remote: true }, false],
      [{ ...XS_STATE, pending: true, name: "Studio" }, true]]) {
      ctx.DLZMOD_setBtName(s);
      assert.strictEqual(enabled(b), want, JSON.stringify(s));
    }
    const src = fs.readFileSync(path.join(APP_DIR, "..", "patch.py"), "utf8");
    assert.ok(src.includes('this.unpair=new E1Button(this,{anchors:[null,null,30,i],text:lang.UNPAIR+"...",size:[105,50],'),
      "Unpair on the right half, same row");
  } finally {
    ctx.DLZMOD_setBtName(undefined);
  }
});
test("Bluetooth name: the keyboard starts with the name, takes at most the model's longest, sends it as typed", async () => {
  reset();
  const panel = btPanel(), b = panel.dlzmodRename;
  const kbd = keyboard();
  try {
    for (const [s, title, text, max] of [
      [XS_STATE, "Bluetooth name (empty: the original name)", "DLZ | Creator XS", 16],
      [{ ...XS_STATE, name: "Studio" }, "Bluetooth name (empty: the original name)", "Studio", 16],
      [{ ...XS_STATE, stock: "DLZ | Creator", max: 13 }, "Bluetooth name (empty: the original name)", "DLZ | Creator", 13],
    ]) {
      ctx.DLZMOD_setBtName(s);
      ui.cmds.length = 0;
      b.onPress();
      assert.strictEqual(ui.titles.at(-1), title);
      assert.strictEqual(ui.inputs.at(-1).text, text);
      assert.strictEqual(kbd.maxInput, max, "as long as the stock name");
      ui.inputs.at(-1).accept("  New Name ");
      assert.strictEqual(kbd.maxInput, 36, "Mackie's keyboard as it was");
      await tick(5);
      assert.deepStrictEqual(ui.cmds, [["DLZMOD_BT_NAME_SET", { name: "New Name" }]]);
    }
    ui.cmds.length = 0;
    b.onPress();
    ui.inputs.at(-1).accept("");
    await tick(5);
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_BT_NAME_SET", { name: "" }]], "empty: back to the original name");
    // another device, or no state yet: only the state asked for
    for (const s of [{ ...XS_STATE, remote: true }, undefined]) {
      ctx.DLZMOD_setBtName(s);
      ui.cmds.length = 0;
      ctx.DLZMOD_askBtName();
      assert.deepStrictEqual(ui.cmds, [["DLZMOD_BT_NAME", {}]], JSON.stringify(s));
    }
  } finally {
    ctx.DLZMOD_setBtName(undefined);
  }
});
test("Bluetooth name: renamed elsewhere, it is asked again only while the panel shows; an open keyboard stays", () => {
  reset();
  const panel = btPanel(), kbd = keyboard();
  try {
    ctx.DLZMOD_setBtName(XS_STATE);
    ctx.DLZMOD_btNameChanged();
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_BT_NAME", {}]]);
    ctx.DLZMOD_setBtName({ ...XS_STATE, name: "Elsewhere" });
    panel.dlzmodRename.onPress();
    assert.strictEqual(ui.inputs.at(-1).text, "Elsewhere", "Rename... starts with the new name");
    // the keyboard is a page of its own: Settings, and the panel in it, are hidden under it
    panel.visible = false;
    const inputs = ui.inputs.length, max = kbd.maxInput;
    ui.cmds.length = 0;
    ctx.DLZMOD_btNameChanged();
    assert.deepStrictEqual([ui.cmds, ui.inputs.length, kbd.maxInput], [[], inputs, max]);
  } finally {
    ctx.DLZMOD_setBtName(undefined);
    ctx.DLZMOD_btNameUi.panel = null;
  }
  ctx.DLZMOD_btNameChanged();   // before Settings is built
});
test("Bluetooth name: the note under the name, the answer's popup, the state asked again", () => {
  reset();
  const note = (s) => ctx.DLZMOD_btNameNote(s);
  assert.deepStrictEqual(plain(note(XS_STATE)), ["", null]);
  // a request newer than this start: the next start
  assert.strictEqual(note({ ...XS_STATE, name: "Studio", pending: true, asked: true })[0], "Phones see it from the next start");
  assert.strictEqual(note({ ...XS_STATE, pending: true, asked: true })[0], "Original name from the next start");
  // no marker yet (also a request put back by a refused start): the running faderlink at the turn-on
  assert.strictEqual(note({ ...XS_STATE, name: "Studio", pending: true })[0], "Phones see it once Bluetooth is on");
  assert.strictEqual(note({ ...XS_STATE, pending: true })[0], "Original name once Bluetooth is on");
  assert.deepStrictEqual(plain(note({ ...XS_STATE, name: "Studio", pending: true, last: "refused" })),
    ["Not given to Bluetooth at this start", "red2"]);
  // a rename after a refusal: that one waits for the next start, the refusal is history
  assert.strictEqual(note({ ...XS_STATE, name: "Other", pending: true, asked: true, last: "refused" })[0],
    "Phones see it from the next start");
  assert.strictEqual(note({ ...XS_STATE, pending: true, asked: true, last: "refused" })[0], "Original name from the next start");
  // the start script did not run in this boot (its drop-in came with this start's update): one more
  // start, before every other note; the script ran: the usual note; nothing waits: none
  for (const s of [{ name: "Studio", pending: true, again: true }, { name: "Studio", pending: true, asked: true, again: true },
    { pending: true, asked: true, again: true }]) {
    assert.deepStrictEqual(plain(note({ ...XS_STATE, ...s })), ["Restart once more to set the name", "#FFD600"], JSON.stringify(s));
  }
  assert.strictEqual(note({ ...XS_STATE, name: "Studio", pending: true, asked: true, again: false })[0], "Phones see it from the next start");
  assert.deepStrictEqual(plain(note({ ...XS_STATE, name: "Studio", again: false })), ["", null]);
  ctx.DLZMOD_btNameResult({ ok: true, text: "New Bluetooth name:\nStudio" });
  assert.strictEqual(ui.popups.at(-1).opts.title, "Bluetooth Name");
  assert.strictEqual(ui.popups.at(-1).opts.textColor, "green");
  assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_BT_NAME", {}]);
  ctx.DLZMOD_btNameResult({ ok: false, text: "At most 16 characters" });
  assert.strictEqual(ui.popups.at(-1).opts.textColor, "red2");
  ui.cmds.length = 0;
  ctx.DLZMOD_btNameAsk();
  assert.deepStrictEqual(ui.cmds, [["DLZMOD_BT_NAME", {}]]);
  const src = fs.readFileSync(path.join(APP_DIR, "..", "patch.py"), "utf8");
  assert.ok(src.includes("case 1:this.bt.show(),this.sd.show(),this.usb.show(),DLZMOD_btNameAsk();break;"), "asked when the tab is picked");
  assert.ok(src.includes("onShow(){this.sync(),this.setKnobs(),1===this.page&&DLZMOD_btNameAsk()}"),
    "asked when Settings shows on that tab (no setPage then)");
});
