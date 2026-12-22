// Tests for dlzmod-link.js: the Link switch on the mic's Setup page and the chain on its name plate
const assert = require("assert");
const { test, tick, ctx, ui, plain, reset, settings, withGlobals, withRegKey, canvasLog, textsOf, marksOf,
  Widget } = require("./harness");

const mic = (n) => ({ type: 0, subId: n, prefix: `i.${n}.`, updates: 0, update() {
  this.updates++;
} });
const CHAIN = "\uf0c1";
// one mic (or strip) selected on a model, with the state d
const withMic = (strip, lite, d, fn) => {
  reset();
  settings(Object.assign({ "i.0.pan": 0.5, "i.1.pan": 0.5, "i.2.pan": 0.5, "i.3.pan": 0.5 }, d));
  return withGlobals({ LITE_MODE: lite ? 1 : 0, SELECTED: () => strip }, fn);
};

test("link: the pairs are mics 1+2, on the full-size also 3+4, and no other channel", () => {
  const pairs = (lite) => withMic(null, lite, {}, () => [0, 1, 2, 3].map((n) => ctx.DLZMOD_linkPair(mic(n))));
  assert.deepStrictEqual(pairs(false), [0, 0, 1, 1]);
  assert.deepStrictEqual(pairs(true), [0, 0, -1, -1]);
  assert.strictEqual(ctx.DLZMOD_linkPair({ type: 5, subId: 0 }), -1);
  assert.strictEqual(ctx.DLZMOD_linkPair(null), -1);
  assert.deepStrictEqual([0, 1].map((n) => ctx.DLZMOD_linkName(n)), ["1+2", "3+4"]);
});

test("link: the switch shows and sets the selected mic's pair, whichever of the two it is", () => withRegKey(() => {
  withMic(mic(3), false, {}, () => {
    const w = ctx.DLZMOD_linkSwitch(new Widget(null, {}), { anchors: [1, 2], size: [76, 48] });
    assert.deepStrictEqual(plain(w.keys), ["dlzmod.link.0", "dlzmod.link.1"]);
    w.getState();
    assert.strictEqual(w.value, false);
    w.setVal(true);
    assert.deepStrictEqual(ui.sets, [["dlzmod.link.1", 1]]);
    w.getState();
    assert.strictEqual(w.value, true);
  });
  withMic({ type: 5, subId: 0 }, true, {}, () => {
    ctx.DLZMOD_linkSwitch(new Widget(null, {}), {}).setVal(true);
    assert.deepStrictEqual(ui.sets, [], "no pair, nothing set");
  });
}));

test("link: linking asks to pan left and right, only from the centre; unlinking asks for the centre again", () => {
  withMic(mic(0), true, {}, () => {
    ctx.DLZMOD_linkSet(0, true);
    assert.strictEqual(ui.popups.length, 1);
    assert.match(ui.popups[0].text, /Mic 1 left and Mic 2 right/);
    assert.deepStrictEqual(ui.sets, [["dlzmod.link.0", 1]], "the pan only after a yes");
    ui.popups[0].yes();
    assert.deepStrictEqual(ui.sets.slice(1), [["i.0.pan", 0], ["i.1.pan", 1]]);
    ctx.DLZMOD_linkSet(0, false);
    assert.match(ui.popups[1].text, /centre/);
    ui.popups[1].yes();
    assert.deepStrictEqual(ui.sets.slice(-2), [["i.0.pan", 0.5], ["i.1.pan", 0.5]]);
  });
  withMic(mic(0), true, { "i.0.pan": 0.3 }, () => {
    ctx.DLZMOD_linkSet(0, true);
    ctx.DLZMOD_linkSet(0, false);
    assert.strictEqual(ui.popups.length, 0, "a pan of the owner's own is left alone");
  });
});

test("link: the label with the mod's mark on a mic, the switch hidden on other channels (Standard)", () => {
  const w = { visible: true, geomCenterY: () => 100, show() {
    this.visible = true;
  }, hide() {
    this.visible = false;
  } };
  const panel = { dlzmodLink: w };
  withMic(mic(2), false, {}, () => {
    ctx.DLZMOD_linkSync(panel);
    const t = canvasLog();
    ctx.DLZMOD_linkLabel(panel, t, 26);
    assert.deepStrictEqual([textsOf(t), marksOf(t)], [["Link Mic 3+4"], [[14, 100]]]);
  });
  withMic({ type: 5, subId: 0 }, false, {}, () => {
    ctx.DLZMOD_linkSync(panel);
    assert.strictEqual(w.visible, false);
    const t = canvasLog();
    ctx.DLZMOD_linkLabel(panel, t, 26);
    assert.deepStrictEqual([t.texts, t.rects], [[], []]);
  });
  ctx.DLZMOD_linkSync({});
});

test("link: the chain on both mics' name plates, lit up for a moment when the idle knob turns", async () => {
  const strips = [mic(0), mic(1), { type: 5, subId: 0, updates: 0, update: mic(0).update }];
  const selector = { updates: 0, update: mic(0).update }, aux = mic(1);
  const paint = (s) => {
    const t = canvasLog();
    ctx.DLZMOD_linkPaint(s, t, 4, 20, "white");
    return t;
  };
  reset();
  settings({ "dlzmod.link.0": 1 });
  Object.assign(ctx, { LITE_MODE: 1, allStrips: strips, auxStrips: [aux], app: { selector } });
  try {
    assert.deepStrictEqual(strips.map((s) => textsOf(paint(s))), [[CHAIN], [CHAIN], []]);
    assert.deepStrictEqual(paint(strips[0]).rects, []);
    ctx.DLZMOD_linkTurned({ pair: 0 });
    ctx.DLZMOD_linkTurned({ pair: 0 });
    assert.deepStrictEqual([strips.map((s) => s.updates), selector.updates], [[1, 1, 0], 1], "painted once for a turn");
    assert.strictEqual(aux.updates, 1, "the Aux page's own strip too");
    assert.strictEqual(paint(strips[1]).rects[0][0], "#FFD600");
    assert.strictEqual(paint(strips[1]).texts[0][3].color, "black");
    ctx.DLZMOD_linkTurned({ pair: 7 });
    ctx.DLZMOD_linkTurned(null);
    assert.strictEqual(selector.updates, 1, "not a pair: ignored");
    await tick(1000);
    assert.deepStrictEqual([paint(strips[1]).rects, selector.updates], [[], 2], "and off again");
    assert.strictEqual(aux.updates, 2);
    settings({ "dlzmod.link.0": 0 });
    assert.deepStrictEqual(paint(strips[0]).texts, [], "unlinked: stock's name plate");
  } finally {
    clearTimeout(ctx.DLZMOD_linkLit.timer);
    delete ctx.LITE_MODE;
    delete ctx.allStrips;
    delete ctx.auxStrips;
    ctx.app = undefined;
  }
});

test("link: grey level marks on a mic that only follows; white where its own control moves the pair", () => {
  const color = (n, lite, d, more = {}, ext = false) => withMic(null, lite, d, () => {
    ctx.EXTERNAL = ext;
    return ctx.DLZMOD_linkMarkColor({ parent: Object.assign(mic(n), more) });
  });
  const on = { "dlzmod.link.0": 1 };
  ctx.Color.gray69 = "gray69";
  assert.deepStrictEqual([0, 1].map((n) => color(n, true, on)), ["white", "gray69"]);
  assert.deepStrictEqual([0, 1].map((n) => color(n, true, {})), ["white", "white"], "not linked: stock");
  assert.deepStrictEqual([1, 2, 3].map((n) => color(n, false, { "dlzmod.link.1": 1 })), ["white", "white", "gray69"]);
  assert.strictEqual(color(1, true, on, {}, true), "white", "a browser: its fader moves the pair");
  assert.strictEqual(color(1, true, on, { noMarks: true }), "white", "the Aux page: its own levels");
  assert.strictEqual(color(1, true, Object.assign({ "dlzmod.controls": "i.0=m" }, on)), "white", "the first mic has no knob");
  assert.strictEqual(color(1, true, Object.assign({ "dlzmod.controls": "i.1=v.0,v.0=i.1" }, on)), "white",
    "on a knob next to the screen it moves the pair");
  assert.strictEqual(color(1, true, on), "gray69", "back to stock's knobs");
});
