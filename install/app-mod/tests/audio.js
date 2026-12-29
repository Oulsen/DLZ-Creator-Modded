// Tests for the headphone page's switches and the pads' Ducking page (dlzmod-audio.js).
const assert = require("assert");
const path = require("path");
const vm = require("vm");
const fs = require("fs");
const { test, ctx, ui, APP_DIR, plain, regs, tick, duckGraph, modText, kind, fakeTimers, settings, reset, canvasLog,
  marksOf, textsOf } = require("./harness");

test("headphones: the USB pairs named as the graph sends them, headphone N on pair N without a choice (#418)", () => {
  const before = { SEND_TO: ctx.lang.SEND_TO, USB: ctx.lang.USB };
  Object.assign(ctx.lang, { SEND_TO: "Send to", USB: "USB" });
  try {
    const graphFile = path.join(APP_DIR, "..", "graph-mod", "dlzmod-graph.js");
    const g = vm.createContext({});
    vm.runInContext(fs.readFileSync(graphFile, "utf8"), g, { filename: graphFile });
    const name = (hp, pair) => `USB ${g.DLZMOD_hpUsbOut(hp, 0, pair) + 1}-${g.DLZMOD_hpUsbOut(hp, 1, pair) + 1}`;
    for (const hp of [0, 1, 2, 3]) {
      for (const pair of [0, 1, 2, 3, undefined, null, 4, -1, 0.5, "1"]) {
        settings({ [`a.${hp}.dlzmodUsb`]: pair });
        assert.strictEqual(ctx.DLZMOD_hpUsbName(ctx.DLZMOD_hpUsbPair(hp)), name(hp, pair), `headphone ${hp + 1}, ${pair}`);
      }
    }
    settings();
    assert.deepStrictEqual([0, 1, 2, 3].map((hp) => ctx.DLZMOD_hpUsbName(ctx.DLZMOD_hpUsbPair(hp))),
      ["USB 3-4", "USB 5-6", "USB 7-8", "USB 9-10"], "headphone 1 as stock");
  } finally {
    settings();
    Object.assign(ctx.lang, before);
  }
});
// the headphone page's column on one model: x as Mackie counts it (815, the XS 824), the two switches
// and the button with their geometry, and what the mod's two labels paint
const hpColumn = (lite) => {
  const page = { aux: 1, sw: { visible: true }, swLabel: "Send to\nUSB 3-4" }, x = lite ? 824 : 815;
  const place = (w) => {
    const [ax, ay] = plain(w.anchors), [aw, ah] = plain(w.size);
    return Object.assign(w, { x: ax, y: ay, w: aw, h: ah, geomCenterX: () => ax + aw / 2, geomCenterY: () => ay + ah / 2 });
  };
  page.dlzmodSolo = place(ctx.DLZMOD_hpSoloSwitch(page, x));
  page.dlzmodUsb = place(ctx.DLZMOD_hpUsbButton(page, x));
  const t = canvasLog();
  ctx.DLZMOD_hpSoloLabel(page, t);
  ctx.DLZMOD_hpUsbLabel(page, t);
  return { page, x, t };
};
test("headphones: the pair's button carries the mod's mark; nothing in the column overlaps, on both models (#418)", () => {
  const before = { SEND_TO: ctx.lang.SEND_TO, SOLO: ctx.lang.SOLO };
  Object.assign(ctx.lang, { SEND_TO: "Send to", SOLO: "Solo" });
  try {
    for (const lite of [true, false]) {
      const { page, x, t } = hpColumn(lite), model = lite ? "XS" : "full-size";
      const solo = page.dlzmodSolo, usb = page.dlzmodUsb;
      assert.deepStrictEqual(marksOf(t), [[solo.x - 12, 283], [usb.x - 12, 341]], model + ": both marked, left of each");
      assert.deepStrictEqual(textsOf(t), ["Hear Solo", "Send to"]);
      assert.strictEqual(page.swLabel, "", "Mackie's own label with the fixed channels is gone");
      // boxes [what, left, top, right, bottom]: a text line is 16 high, about 9 a character; a switch is
      // drawn 10 inside its box; Mackie's Color button, Send to USB's switch and Send to NDI's label
      const line = (s, cx, cy) => [s, cx - s.length * 4.5, cy - 8, cx + s.length * 4.5, cy + 8];
      const lane = (what, sx, y) => [what, sx + 10, y + 10, sx + 58, y + 34];
      const boxes = [["Color", x + 18, 192, x + 68, 242], lane("Hear Solo's switch", solo.x, solo.y),
        ["the pair's button", usb.x, usb.y, usb.x + usb.w, usb.y + usb.h], lane("Send to USB's switch", x + 11, 367),
        line("Send to", x + 45, 426), ...t.texts.map((s) => line(s[0], s[1], s[2])),
        ...marksOf(t).map(([mx, my], i) => ["mark " + i, mx, my - 9, mx + 3, my + 9])];
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
        const apart = a[3] <= b[1] || b[3] <= a[1] || a[4] <= b[2] || b[4] <= a[2];
        assert.ok(apart, `${model}: ${a} and ${b}`);
      }));
      // the faders' area ends at 775 (XS 800), the page at 938
      for (const b of boxes) assert.ok(b[1] > (lite ? 800 : 775) && b[3] < 938, `${model}: ${b} in the column`);
      assert.ok(usb.y + usb.h <= 367 && solo.y + solo.size[1] <= usb.y, model + ": no touch area over another");
      page.sw.visible = false;
      ctx.DLZMOD_hpUsbSync(page);
      const rec = canvasLog();
      ctx.DLZMOD_hpUsbLabel(page, rec);
      assert.deepStrictEqual([usb.visible, rec.texts, rec.rects], [false, [], []], "record to computer: gone with the switch");
      page.sw.visible = true;
      ctx.DLZMOD_hpUsbSync(page);
      assert.strictEqual(usb.visible, true);
    }
    ctx.DLZMOD_hpUsbSync({ sw: {} });
    ctx.DLZMOD_hpUsbLabel({}, null);
  } finally {
    Object.assign(ctx.lang, before);
  }
});
test("headphones: the list of pairs says who has each, a tap sends the choice alone (#418)", () => {
  const before = ctx.lang.USB, ndc = ctx.chConfig;
  ctx.lang.USB = "USB";
  const open = (hp) => {
    const n = ui.widgets.length;
    ctx.DLZMOD_hpUsbPopup(hp);
    const w = ctx.DLZMOD_hpUsbState.popup;
    return { w, rows: ui.widgets.slice(n).filter((b) => b.parent === w && /^USB /.test(b.text || "")) };
  };
  const shown = (rows) => rows.map((b) => {
    b.getState();
    const t = canvasLog();
    Object.assign(b, { w: 428, h: 50 }).paintOverlay(t);
    return [b.text, textsOf(t).join(), b.colors[0] === "main@0.5"];
  });
  try {
    for (const n of [2, 4]) {
      reset();
      ctx.chConfig = { aux: n };
      settings({ "a.0.dlzmodUsb": 1, "a.1.dlzmodUsb": 0, "a.2.dlzmodUsb": 2, "a.3.dlzmodUsb": 3 });
      const b = ctx.DLZMOD_hpUsbButton({ aux: 1 }, 824);
      b.getState();
      assert.strictEqual(b.text, "USB 3-4", "the button names the chosen pair");
      b.onPress();
      assert.strictEqual(ui.windows.length, 1);
      b.onPress();
      assert.strictEqual(ui.windows.length, 1, "a second tap opens no second list");
      ctx.DLZMOD_hpUsbState.popup.close();
      const { w, rows } = open(1);
      assert.deepStrictEqual(shown(rows), [["USB 3-4", "check", true], ["USB 5-6", "Headphone 1", false],
        ["USB 7-8", n === 4 ? "Headphone 3" : "", false], ["USB 9-10", n === 4 ? "Headphone 4" : "", false]]);
      const t = canvasLog();
      w.paint(t);
      assert.strictEqual(textsOf(t)[0], "Headphone 2 to the computer");
      const last = rows[3], [, top] = plain(last.anchors);
      assert.ok(top + last.size[1] < w.h && w.h < 464, "the rows fit the popup, the popup the screen");
      rows[1].onPress();
      assert.deepStrictEqual(ui.sets, [["a.1.dlzmodUsb", 1]], "the server swaps the other one");
      assert.strictEqual(ctx.DLZMOD_hpUsbState.popup, null, "closed");
      open(1).rows[1].onPress();
      assert.strictEqual(ui.sets.length, 1, "its own pair: closes, nothing sent");
    }
  } finally {
    if (ctx.DLZMOD_hpUsbState.popup) ctx.DLZMOD_hpUsbState.popup.close();
    if (ndc === undefined) delete ctx.chConfig;
    else ctx.chConfig = ndc;
    ctx.lang.USB = before;
    settings();
    reset();
  }
});
test("headphones: the Hear Solo switch in the right column, between Color and Send to USB (#60)", () => {
  const w = ctx.DLZMOD_hpSoloSwitch({}, 815);
  const [x, y] = plain(w.anchors);
  assert.strictEqual(x, 826, "Mackie's switches' column (x + 11)");
  // Mackie's Color box ends at 192 + 50 + 5; Send to USB's two-line label starts ~30 above its 367
  assert.ok(y - 11 >= 247 && y + 44 <= 322, "room for its label above, clear of the pair's button: " + y);
});
test("ducking: the same settings and defaults as the server's, all known to the app (#18)", () => {
  const srv = modText(path.join(APP_DIR, "..", "server-mod"));
  const fn = /function DLZMOD_duckKeys\(\) \{[\s\S]*?\n\}/.exec(srv);
  assert.ok(fn, "DLZMOD_duckKeys in the server mod");
  const s = vm.createContext({});
  vm.runInContext(fn[0], s);
  const keys = plain(ctx.DLZMOD_duckKeys());
  assert.deepStrictEqual(keys, plain(s.DLZMOD_duckKeys()));
  const saved = Object.assign({}, ctx.Data.data);
  try {
    ctx.Data.data = {};
    ctx.DLZMOD_initKeys();
    for (const [k, v] of Object.entries(keys)) assert.strictEqual(ctx.Data.data[k], v, "known to the app: " + k);
  } finally {
    ctx.Data.data = saved;
  }
  assert.strictEqual(keys["dlzmod.duck.src.0"], 1, "mic 1 triggers, as stock");
  assert.deepStrictEqual([1, 2, 3].map((i) => keys[`dlzmod.duck.src.${i}`]), [0, 0, 0], "the other mics do not");
});
test("ducking: the page shows the graph's dB, stock's at the defaults (#18)", () => {
  const g = duckGraph(), keys = plain(ctx.DLZMOD_duckKeys());
  for (const v of [0, 0.1, 0.25, 0.5, 0.6, 0.77, 1]) {
    assert.strictEqual(ctx.DLZMOD_duckDb(v, false), Math.round(g.DLZMOD_duckDepth(v)), "depth at " + v);
    assert.strictEqual(ctx.DLZMOD_duckDb(v, true), Math.round(g.DLZMOD_duckThreshold(v)), "threshold at " + v);
  }
  assert.ok(Math.abs(g.DLZMOD_duckDepth(keys["dlzmod.duck.depth"]) + 15) < 1e-9, "stock's -15 dB");
  assert.ok(Math.abs(g.DLZMOD_duckThreshold(keys["dlzmod.duck.threshold"]) + 25) < 1e-9, "stock's -25 dB");
  assert.strictEqual(keys["dlzmod.duck.speed"], 1, "stock's speed");
  // a value set from elsewhere (a browser): held to the range, not a number = stock's
  assert.deepStrictEqual([g.DLZMOD_duckDepth(2), g.DLZMOD_duckDepth(-1), g.DLZMOD_duckThreshold("x")], [-5, -30, -25]);
  assert.deepStrictEqual([0, 1, 2].map((n) => g.DLZMOD_duckTime(1, n, [500, 500, 250][n])), [500, 500, 250],
    "speed 1 passes each block's stock time");
  for (const n of [0, 1, 2]) {
    assert.ok(g.DLZMOD_duckTime(0, n, 500) > g.DLZMOD_duckTime(2, n, 500), "slow is slower than fast: " + n);
  }
});
test("ducking: each model's strips, their switches on the settings' keys (#18)", () => {
  const keys = plain(ctx.DLZMOD_duckKeys());
  const xs = plain(ctx.DLZMOD_duckStrips(true)), full = plain(ctx.DLZMOD_duckStrips(false));
  assert.deepStrictEqual(xs.mics.map((m) => m[0]), ["1", "2"]);
  assert.deepStrictEqual(full.mics.map((m) => m[0]), ["1", "2", "3", "4"]);
  assert.deepStrictEqual(xs.ducked.map((d) => d[0]), ["1", "2", "3/4", "5/6", "7/8", "9/10", "11/12"]);
  assert.deepStrictEqual(full.ducked.map((d) => d[0]), ["1", "2", "3", "4", "5/6", "7/8", "9/10", "11/12"]);
  for (const m of [xs, full]) {
    m.mics.forEach(([, i]) => assert.ok(`dlzmod.duck.src.${i}` in keys, "trigger " + i));
    m.ducked.forEach(([, k]) => assert.ok(`dlzmod.duck.on.${k}` in keys, "ducked " + k));
  }
  // the full-size's 8 switches (68 wide) fit the page's 590
  const L = ctx.DLZMOD_duckLayout();
  assert.ok(L.rowX + L.pitch * 7 + 68 <= 590, "8 switches fit");
});
test("ducking: the widgets show on the Ducking page only; a triggering mic's Ducked switch is greyed out; leaving gives the knobs back (#18)", async () => {
  const before = { E1Switcher: ctx.E1Switcher, E1HSlider: ctx.E1HSlider, range: ctx.Util.range, lite: ctx.LITE_MODE,
    app: ctx.app, set: ctx.SET_KNOBS };
  const sw = kind();
  Object.assign(sw.prototype, {
    getVal() {
      return !!ctx.Data.get(this.key);
    },
    show() {
      this.visible = true;
    },
    hide() {
      this.visible = false;
    },
  });
  Object.assign(ctx, { E1Switcher: sw, E1HSlider: sw, LITE_MODE: true, E_PAD_CONTROL_MODE: { FADE: 4, DUCKING: 5 } });
  ctx.Util.range = () => [];
  const sbShow = ctx.SwitchBox.prototype.show, sbHide = ctx.SwitchBox.prototype.hide;
  ctx.SwitchBox.prototype.show = sw.prototype.show;
  ctx.SwitchBox.prototype.hide = sw.prototype.hide;
  const switcherProto = ctx.Switcher.prototype;
  const swShow = switcherProto.show, swHide = switcherProto.hide;
  switcherProto.show = sw.prototype.show;
  switcherProto.hide = sw.prototype.hide;
  const saved = Object.assign({}, ctx.Data.data);
  try {
    Object.assign(ctx.Data.data, plain(ctx.DLZMOD_duckKeys()));
    // the pad editor (its visible) and its Control page; the panel and the Overview's knobs
    const editor = { visible: true }, calls = [];
    const page = { bgColor: "bg", visible: true, updates: 0, update() {
      this.updates++;
    }, globalVisible() {
      return this.visible && editor.visible;
    } };
    const app = { panel: { data: null }, mixer: { setKnobs: () => calls.push("overview") } };
    Object.assign(ctx, { app, SET_KNOBS: (l) => (calls.push("set"), (app.panel.data = l)) });
    ctx.DLZMOD_padKnobsState.delay = 0;
    const w = ctx.DLZMOD_duckWidgets(page);
    page.dlzmodDuck = w;
    const all = ctx.DLZMOD_duckAll(w);
    assert.strictEqual(w.trig.length, 2, "the XS's 2 mics");
    assert.strictEqual(w.duck.length, 7, "the XS's 7 strips");
    assert.ok(all.every((x) => !x.visible), "built hidden");
    ctx.DLZMOD_duckShow(page, 5, "B.1.0.");
    assert.ok(all.every((x) => x.visible), "shown on the Ducking page");
    w.duck[0].getState();
    w.duck[1].getState();
    assert.deepStrictEqual([w.duck[0].enabled, w.duck[1].enabled], [false, true], "mic 1 triggers: greyed out");
    ctx.Data.data["dlzmod.duck.src.1"] = 1;
    w.duck[1].getState();
    w.duck[2].getState();
    assert.deepStrictEqual([w.duck[1].enabled, w.duck[2].enabled], [false, true], "mic 2 too, a player never");
    const n = page.updates;
    regs["dlzmod.duck.src.1"].forEach((f) => f());
    assert.strictEqual(page.updates, n + 1, "a change repaints the open page");
    ctx.DLZMOD_duckShow(page, 4, "B.1.0.");
    assert.ok(all.every((x) => !x.visible), "hidden on the other modes");
    regs["dlzmod.duck.src.1"].forEach((f) => f());
    assert.strictEqual(page.updates, n + 1, "and then no repaint");
    // stock's setMode: the page hidden and shown again in one go, on every sync of the editor
    ctx.DLZMOD_duckShow(page, 5, "B.1.0.");
    await tick(5);
    calls.length = 0;
    page.visible = false;
    page.onHide();
    page.visible = true;
    ctx.DLZMOD_duckShow(page, 5, "B.1.0.");
    await tick(30);
    assert.deepStrictEqual(calls, [], "hidden and shown again: the knobs stay, not set again");
    // the editor left (its page stays visible itself, the editor is not)
    editor.visible = false;
    const f = fakeTimers();
    try {
      page.onHide();
      assert.deepStrictEqual(calls, [], "not before the stock code is done");
      f.flush();
    } finally {
      f.restore();
    }
    assert.deepStrictEqual(calls, ["overview"], "then the Overview's knobs back");
  } finally {
    ctx.Data.data = saved;
    Object.assign(ctx, { E1Switcher: before.E1Switcher, E1HSlider: before.E1HSlider, LITE_MODE: before.lite,
      app: before.app, SET_KNOBS: before.set });
    ctx.DLZMOD_padKnobsState.delay = 150;
    delete ctx.E_PAD_CONTROL_MODE;
    ctx.Util.range = before.range;
    ctx.SwitchBox.prototype.show = sbShow;
    ctx.SwitchBox.prototype.hide = sbHide;
    switcherProto.show = swShow;
    switcherProto.hide = swHide;
  }
});
test("pad editor: the knobs on the Ducking page (depth, threshold) and the Fade page (the pad's times), the Overview's otherwise (#18)", async () => {
  const before = { app: ctx.app, set: ctx.SET_KNOBS };
  const saved = Object.assign({}, ctx.Data.data);
  const calls = [], delay = ctx.DLZMOD_padKnobsState.delay;
  ctx.DLZMOD_padKnobsState.delay = 0;
  const app = { panel: { data: null }, mixer: { setKnobs: () => calls.push("overview") } };
  Object.assign(ctx, { app, SET_KNOBS: (l) => (calls.push("set"), (app.panel.data = l)),
    E_PAD_CONTROL_MODE: { MUTE: 1, FADE: 4, DUCKING: 5 }, VtoPadFadeOut: (v) => v * 1000 + 0.4,
    VtoPadFadeIn: (v) => v * 2000 });
  try {
    Object.assign(ctx.Data.data, plain(ctx.DLZMOD_duckKeys()));
    ctx.DLZMOD_padKnobs(5, "B.1.0."); await tick(5);
    let list = app.panel.data;
    assert.deepStrictEqual(plain(list.map((e) => e && e.control.key)), ["a.0.pan", "a.1.pan", null, null], "ducking: the stand-ins");
    assert.deepStrictEqual([list[0].valueText(0.6), list[1].valueText(0.5)], ["-15 dB", "-25 dB"], "shown in dB");
    ctx.DLZMOD_padKnobs(5, "B.1.0."); await tick(5);
    assert.deepStrictEqual(calls, ["set"], "set once, not again on every sync");
    ctx.DLZMOD_knobStep({ knob: 0, steps: 8 });
    ctx.DLZMOD_knobStep({ knob: 1, steps: -4 });
    assert.ok(Math.abs(ctx.Data.data["dlzmod.duck.depth"] - 0.7) < 1e-9, "knob 1: the depth");
    assert.ok(Math.abs(ctx.Data.data["dlzmod.duck.threshold"] - 0.45) < 1e-9, "knob 2: the threshold");
    ctx.DLZMOD_padKnobs(4, "B.1.0."); await tick(5);
    list = app.panel.data;
    assert.deepStrictEqual(plain(list.map((e) => e && e.control.key)), ["B.1.0.ctrl.fade.out", "B.1.0.ctrl.fade.in", null, null],
      "fade: the pad's own keys, which faderlink knows");
    assert.ok(list.every((e) => !e || !e.stepKey), "no stand-ins");
    ctx.Data.data["B.1.0.ctrl.fade.out"] = 0.5;
    ctx.DLZMOD_knobStep({ knob: 0, steps: 8 });
    assert.strictEqual(ctx.Data.data["B.1.0.ctrl.fade.out"], 0.5, "the ducking steps no longer apply");
    assert.strictEqual(list[0].valueText(0.5), "500ms", "in ms, as the page shows it");
    ctx.DLZMOD_padKnobs(4, "B.1.1."); await tick(5);
    assert.strictEqual(app.panel.data[0].control.key, "B.1.1.ctrl.fade.out", "another pad: its keys");
    ctx.DLZMOD_padKnobs(1, "B.1.1."); await tick(5);
    assert.deepStrictEqual(calls, ["set", "set", "set", "overview"], "another mode: the pad editor's own knobs back");
    ctx.DLZMOD_padKnobs(5, "B.1.1."); await tick(5);
    app.panel.data = ["another page's"];
    ctx.DLZMOD_padKnobs(null); await tick(5);
    assert.deepStrictEqual(calls.slice(4), ["set"], "a page that set its own knobs meanwhile keeps them");
    // a moment later, so the page's own frame goes out first; of quick calls the last counts
    ctx.DLZMOD_padKnobsState.delay = 30;
    calls.length = 0;
    app.panel.data = null;
    ctx.DLZMOD_padKnobs(5, "B.1.0.");
    ctx.DLZMOD_padKnobs(4, "B.1.0.");
    assert.deepStrictEqual(calls, [], "not in the same tick as the page");
    await tick(60);
    assert.deepStrictEqual(calls, ["set"], "once, then");
    assert.strictEqual(app.panel.data[0].control.key, "B.1.0.ctrl.fade.out", "the last mode's");
  } finally {
    ctx.Data.data = saved;
    Object.assign(ctx, { app: before.app, SET_KNOBS: before.set });
    for (const k of ["E_PAD_CONTROL_MODE", "VtoPadFadeOut", "VtoPadFadeIn"]) delete ctx[k];
    ctx.DLZMOD_padKnobsState.delay = delay;
  }
});
