// Tests for dlzmod-link.js: the Link switch on the mic's Setup page and the chain on its name plate
const assert = require("assert");
const { test, tick, ctx, ui, plain, reset, settings, withGlobals, withRegKey, canvasLog, textsOf, marksOf,
  Widget } = require("./harness");

const mic = (n) => ({ type: 0, subId: n, prefix: `i.${n}.`, updates: 0, update() {
  this.updates++;
} });
const CHAIN = "\uf0c1";
// a canvas that also keeps the parts painted in (clips) and the moves
const clipLog = () => Object.assign(canvasLog(), { clips: [], moved: [], save() {}, restore() {}, clip() {},
  rect(...r) {
    this.clips.push(r);
  }, translate(...d) {
    this.moved.push(d);
  } });
// one mic (or strip) selected on a model, with the state d
const withMic = (strip, lite, d, fn) => {
  reset();
  settings(Object.assign({}, d));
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
    w.setVal(false);
    assert.deepStrictEqual(ui.sets.slice(1), [["dlzmod.link.1", 0]], "only the link: the pan is left alone");
    assert.strictEqual(ui.popups.length, 0, "nothing asked");
  });
  withMic({ type: 5, subId: 0 }, true, {}, () => {
    ctx.DLZMOD_linkSwitch(new Widget(null, {}), {}).setVal(true);
    assert.deepStrictEqual(ui.sets, [], "no pair, nothing set");
  });
}));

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
    ctx.DLZMOD_linkPaint(s, t, 0, 6, 107, 0, "white");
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

test("link: a badge joins the two strips side by side; each paints its own part, the left one the gap too", () => {
  const strip = (n, x, more) => Object.assign(mic(n), { x, w: 107, h: 480, visible: true, botHeight: 84,
    vu: { x: 36, y: 14, w: 36, h: 380, visible: true }, mixPos: { x: 22, w: 10 }, mixPos2: { x: 74, w: 10 },
    sl: { x: 68, y: 4, w: 38, h: 400, visible: false } }, more);
  const mixer = (...widgets) => {
    widgets.forEach((w) => (w.parent = { widgets, bgColor: "mixer" }));
    return widgets;
  };
  const paint = (s, slider) => {
    const t = clipLog();
    ctx.DLZMOD_linkBridge(s, t, slider);
    return t;
  };
  const chains = (s) => textsOf(paint(s)).length;
  ctx.VotMix = (db) => 1 + db / 100;
  try {
    withMic(null, true, { "dlzmod.link.0": 1 }, () => {
      const [a, b] = mixer(strip(0, 0), strip(1, 109));
      const l = paint(a), r = paint(b);
      assert.deepStrictEqual([l.clips, r.clips], [[[0, 0, 109, 480]], [[0, 0, 107, 480]]]);
      assert.deepStrictEqual([l.texts[0][1], r.texts[0][1]], [108, -1], "the same spot from either strip");
      assert.deepStrictEqual(l.rects.map((x) => [x[1], x[3]]), [[84, 47], [88, 40]], "from mark to mark");
      a.sl.visible = true;
      const f = paint(a, a.sl);
      assert.deepStrictEqual([f.moved, f.clips], [[[-68, -4]], [[68, 4, 38, 400]]], "on the fader's own background");
      settings({ "dlzmod.link.0": 0 });
      assert.deepStrictEqual(paint(a).rects.map((x) => [x[0], x[1], x[3]]), [["mixer", 107, 2], ["mixer", 107, 2]],
        "the gap cleaned once, at the meters and at the plates");
      assert.deepStrictEqual([paint(a).rects, paint(b).rects], [[], []], "then as stock");
    });
    withMic(null, true, { "dlzmod.link.0": 1 }, () => {
      const [a, , c] = mixer(strip(0, 0), strip(4, 109, { type: 5 }), strip(1, 218));
      assert.deepStrictEqual([chains(a), chains(c)], [0, 0], "another strip in between: none");
      const [d] = mixer(strip(0, 0, { noMarks: true }), strip(1, 109, { noMarks: true }));
      assert.strictEqual(chains(d), 0, "the Aux page has its own levels");
      const [e] = mixer(strip(0, 0), strip(1, 109, { vu: { visible: false } }));
      assert.strictEqual(chains(e), 0, "no meters (the full-size's Automix view)");
    });
  } finally {
    delete ctx.VotMix;
  }
});

test("link: one chain on the line between the name plates; the bolt and the dots make room for it", () => {
  const plate = (s, x, row) => {
    const t = clipLog();
    ctx.DLZMOD_linkPaint(s, t, x, 400, 107, row, "white");
    return t;
  };
  const room = (s) => [-1, 1].map((side) => ctx.DLZMOD_linkRoom(s, side));
  // the Channel page's row in this order of channels, its strips painted one after the other
  const row = (...ns) => {
    const ws = ns.map((n) => (n === null ? { type: 5, subId: 0 } : mic(n)));
    return withGlobals({ app: { selector: { strips: ws } } }, () => ws.map((s, i) => plate(s, i * 109, 1).texts.map((x) => x[1])));
  };
  const pair = (gap) => {
    const ws = [0, 1].map((n) => Object.assign(mic(n), { x: n * (107 + gap), w: 107, visible: true, botHeight: 84 }));
    ws.forEach((w) => (w.parent = { widgets: ws }));
    return ws;
  };
  withMic(null, true, { "dlzmod.link.0": 1 }, () => {
    const [a, b] = pair(2), l = plate(a, 0, 0), r = plate(b, 0, 0);
    assert.deepStrictEqual([l.texts[0][1], r.texts[0][1]], [108, -1], "the same spot from either plate");
    assert.deepStrictEqual([l.clips, r.clips], [[[0, 400, 109, 84]], [[-2, 400, 109, 84]]]);
    assert.deepStrictEqual([room(a), room(b)], [[-12, 0], [0, 12]]);
    assert.deepStrictEqual(row(0, 1, null), [[108], [108], []], "the Channel page's row");
    assert.deepStrictEqual(row(null, 1, 0), [[], [217], [217]], "the two changed places: still between them");
    assert.deepStrictEqual(row(0, null, 1), [[29], [], [247]], "another channel in between: each its own, next to the number");
    const [far] = pair(111);
    assert.deepStrictEqual([plate(far, 0, 0).texts[0][1], room(far)], [29, [0, 0]], "apart: next to the number");
    settings({ "dlzmod.link.0": 0 });
    assert.deepStrictEqual([plate(a, 0, 0).texts, room(a)], [[], [0, 0]], "unlinked: stock's name plate");
  });
});
