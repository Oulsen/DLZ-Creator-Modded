// Tests for the Controls page and the Overview's phones strips (dlzmod-controls.js).
const assert = require("assert");
const { test, ctx, ui, canvasLog, textsOf, plain, withRegKey, ctlWith, withGlobals, regs, ctlMap, Widget } = require("./harness");

const HEADSET = String.fromCharCode(0xe310);
test("controls page: a row per control with its channel, its picker on a tap, Back to Default once set",
  () => withRegKey(() => {
  const want = {
    xs: ["1", "2", "3/4", "5/6", "LR", "1", "2", "9/10", "11/12"],
    full: ["1", "2", "3", "4", "5/6", "7/8", "9/10", "LR", "11/12", "1", "2", "3", "4"],
  };
  for (const [lite, raw] of [[true, "s=m"], [false, "s=m,m=s"]]) {
    ctlWith(lite, raw, () => {
      assert.strictEqual(ctx.DLZMOD_ctlTabLabel(), lite ? "Knobs" : "Faders", "the tab's name");
      const [left, right] = ctx.DLZMOD_controlsPage(new Widget(null, {}), 60);
      const k = ctx.DLZMOD_ctlKnobs(), ctls = ctx.DLZMOD_ctlControls();
      const lrows = ui.buttons.filter((b) => b.parent === left), rrows = ui.buttons.filter((b) => b.parent === right);
      const back = rrows.pop();
      assert.strictEqual(lrows.length, k, "a row per channel knob or fader");
      assert.strictEqual(rrows.length, ctls.length - k, "a row per knob next to the screen");
      const rows = lrows.concat(rrows);
      rows.forEach((b) => b.getState());
      assert.deepStrictEqual(rows.map((b) => b.text), want[lite ? "xs" : "full"], "the channel each control has");
      assert.deepStrictEqual(rows.map((b) => b.icon === HEADSET), ctlMap().map((p) => p.startsWith("a.")),
        "the phones' headphone");
      assert.ok([left, right].every((w) => w.keys.includes("dlzmod.controls")), "repainted on a change from anywhere");
      const lt = canvasLog(), rt = canvasLog();
      left.paint(lt);
      right.paint(rt);
      assert.deepStrictEqual(textsOf(lt), plain(ctls.slice(0, k).map((c) => c[0])), "each row's control");
      const side = plain(ctls.slice(k).map((c) => c[0]));
      assert.deepStrictEqual(textsOf(rt).slice(0, 1 + side.length), ["Overview page"].concat(side));
      // the XS's Samples lost its knob to LR: only its fader on the screen; the full-size swapped two
      assert.deepStrictEqual(textsOf(rt).slice(1 + side.length), lite ? ["On the screen only: 7/8"] : []);
      back.getState();
      assert.strictEqual(back.enabled, true);
      back.onPress();
      back.getState();
      assert.deepStrictEqual([ctx.Data.data["dlzmod.controls"], back.enabled], ["", false],
        "stock again, nothing to undo");
      lrows[0].onPress();
      assert.ok(ctx.DLZMOD_ctlPickerState.popup, "a row's tap opens its picker");
      ctx.DLZMOD_ctlPickerState.popup.close();
      assert.strictEqual(ctx.DLZMOD_ctlPickerState.popup, null);
    });
  }
}));
test("controls picker: a free channel set at once, a taken one asks to swap the two, its own closes",
  () => withRegKey(() => {
  const open = (n) => {
    ctx.DLZMOD_ctlPicker(n);
    return ctx.DLZMOD_ctlPickerState.popup;
  };
  try {
    ctlWith(true, "", () => {
      // the XS's channels in the picker's order: 1 2 3/4 5/6 7/8 9/10 11/12 LR, phones 1 and 2
      let p = open(0);
      assert.strictEqual(open(1), p, "one at a time");
      p.pickers.forEach((b) => b.getState());
      const lit = plain(p.pickers.map((b) => b.state)), icons = plain(p.pickers.map((b) => b.icon === HEADSET));
      assert.deepStrictEqual(lit, [true].concat(Array(9).fill(false)), "Knob 1's own lit");
      assert.deepStrictEqual(icons, Array(8).fill(false).concat([true, true]), "the phones' headphone");
      const pick = canvasLog();
      p.paint(pick);
      assert.deepStrictEqual(textsOf(pick), ["Knob 1 controls", "Taken by another control: you can swap the two."]);
      const corner = (i) => {
        const t = canvasLog();
        p.pickers[i].paintOverlay(t);
        return textsOf(t);
      };
      assert.deepStrictEqual([corner(4), corner(7), corner(0)], [["Knob 5"], [], []], "a taken one names its control");
      p.pickers[0].onPress();
      assert.ok(p.closed && !ctx.DLZMOD_ctlPickerState.popup, "its own channel: closed");
      assert.strictEqual(ctx.Data.data["dlzmod.controls"], "", "nothing set");
      open(0).pickers[7].onPress();
      assert.strictEqual(ctx.Data.data["dlzmod.controls"], "i.0=m", "LR is free: set at once");
      assert.strictEqual(ctx.DLZMOD_ctlPickerState.popup, null);
      ctx.Data.data["dlzmod.controls"] = "";
      p = open(0);
      p.pickers[4].onPress();
      assert.ok(!p.closed, "7/8 is Knob 5's: asked first");
      assert.deepStrictEqual(plain(p.swap), { other: 4, prefix: "s", was: "i.0" });
      const shown = () => [p.pickers[0].visible, p.cancel.visible, p.back.visible, p.ok.visible];
      assert.deepStrictEqual(shown(), [false, false, true, true]);
      const swap = canvasLog();
      p.paint(swap);
      assert.deepStrictEqual(textsOf(swap).slice(0, 2),
        ["Swap Knob 1 and Knob 5?", "7/8 is on Knob 5 now: that one gets 1 instead."]);
      assert.deepStrictEqual(textsOf(swap).filter((s) => ["1", "7/8", "Knob 1", "Knob 5"].includes(s)),
        ["Knob 1", "1", "7/8", "Knob 5", "7/8", "1"], "each control's old and new channel");
      p.back.onPress();
      assert.deepStrictEqual(shown().concat(p.swap), [true, true, false, false, null], "back to the list");
      p.pickers[4].onPress();
      p.ok.onPress();
      assert.strictEqual(ctx.Data.data["dlzmod.controls"], "i.0=s,s=i.0", "swapped");
      assert.ok(p.closed);
      // a side knob: the phones by word in the sentence, the headphone drawn in the boxes
      ctx.Data.data["dlzmod.controls"] = "";
      p = open(5);
      p.pickers[4].onPress();
      const ph = canvasLog();
      p.paint(ph);
      assert.strictEqual(textsOf(ph)[1], "7/8 is on Knob 5 now: that one gets Phones 1 instead.");
      assert.strictEqual(textsOf(ph).filter((s) => s === HEADSET).length, 2, "Phones 1's box in each row");
      p.close();   // a tap outside it
      assert.ok(p.closed);
      assert.strictEqual(ctx.Data.data["dlzmod.controls"], "", "cancelled: nothing set");
    });
    ctlWith(false, "", () => {
      const p = open(8);
      assert.strictEqual(p.pickers.length, 13, "the full-size's 13 channels");
      p.pickers.forEach((b) => b.getState());
      assert.strictEqual(p.pickers.map((b) => b.state).indexOf(true), 8, "the master fader on LR");
      p.cancel.onPress();
      assert.ok(p.closed);
    });
  } finally {
    if (ctx.DLZMOD_ctlPickerState.popup) ctx.DLZMOD_ctlPickerState.popup.close();
  }
}));
test("controls: the Overview gets a phones strip per phones mix with its level and number; a failed paint logs",
  () => withRegKey(() => {
  const errs = [], err = ctx.console.error, W = ctx.Widget;
  ctx.console.error = (...a) => errs.push(String(a[0]));
  // Mackie's Widget joins its parent's widgets
  ctx.Widget = function (parent, p) {
    W.call(this, parent, p);
    if (parent && parent.widgets) parent.widgets.push(this);
  };
  ctx.Widget.prototype = W.prototype;
  try {
    for (const lite of [true, false]) {
      const down = [], mic = { prefix: "i.0.", w: 90, ondown: () => down.push("mic"), isSelected: () => true };
      ctlWith(lite, "", () => withGlobals({ SELECTED: () => mic, IS_LOCKED: () => false }, () => {
        const mixer = { widgets: [mic], w: 0, updated: 0, setOrder(o) {
          this.ordered = o;
        }, update() {
          this.updated++;
        } };
        ctx.DLZMOD_ctlPhonesStrips(mixer);
        ctx.DLZMOD_ctlPhonesStrips(mixer);
        const phones = mixer.widgets.filter((w) => w.DLZMOD_phones);
        const want = lite ? ["a.0.", "a.1."] : ["a.0.", "a.1.", "a.2.", "a.3."];
        assert.deepStrictEqual(phones.map((s) => s.prefix), want, "once");
        assert.deepStrictEqual(phones.map((s) => s.w), phones.map(() => 90), "a strip's width");
        assert.deepStrictEqual(phones[1].keys, ["a.1.mix", "a.1.color"]);
        // a tap marks it, Mackie's strip is not shown selected then; a tap on that one ends it
        phones[1].ondown();
        const selected = () => [phones[1].isSelected(), phones[0].isSelected(), mic.isSelected()];
        assert.deepStrictEqual(selected(), [true, false, false]);
        mic.ondown();
        assert.deepStrictEqual([selected(), down], [[false, false, true], ["mic"]]);
        // the controls changed: Knob or Fader 1 on phones 1, its strip first
        ctx.Data.data["dlzmod.controls"] = "i.0=a.0,a.0=i.0";
        regs["dlzmod.controls"].slice(-1)[0]();
        assert.strictEqual(mixer.ordered[0], mixer.widgets.indexOf(phones[0]), "the strips follow the controls");
        // the paint: without Mackie's strip sizes it only logs
        errs.length = 0;
        phones[0].paint(canvasLog());
        assert.deepStrictEqual(errs, ["DLZMOD_ctlPhonesPaint"]);
        withGlobals({ _Dims: { botNameHeight: 80 }, v2mixText: (v) => (v * 10).toFixed(1) + " dB",
          getAuxColor: (a) => ["#aa0000", "#00aa00", "#0000aa", "#aaaa00"][a] }, () => {
          ctx.Data.data["a.0.mix"] = 0.5;
          const t = canvasLog();
          phones[0].paint(t);
          assert.deepStrictEqual(textsOf(t), ["5.0 dB", "1", HEADSET, "Phones"], "its level, number and headphone");
          assert.strictEqual(t.texts[2][3].color, "#aa0000", "in the phones' colour");
          phones[0].ondown();
          const sel = canvasLog();
          phones[0].paint(sel);
          assert.strictEqual(sel.texts[2][3].color, "black", "selected: Mackie's selected colours");
          delete ctx.Data.data["a.0.mix"];
        });
        ctx.DLZMOD_ctlSel = { a: -1, was: null, m: null };
      }));
    }
  } finally {
    ctx.Widget = W;
    ctx.console.error = err;
    ctx.DLZMOD_ctlSel = { a: -1, was: null, m: null };
  }
}));
