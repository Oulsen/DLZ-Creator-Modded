// Tests for phone and laptop browsers: touches, fit to the window, the knob panel (dlzmod-browser.js).
const assert = require("assert");
const vm = require("vm");
const { test, ctx, ui, plain } = require("./harness");

// #52: phones. The numbers of the sandbox's repro: a 915x412 phone, the canvas centred by its transform
test("phones: a touch lands where the finger is, also on a canvas scaled to the window", () => {
  const canvas = (left, top, scale) => ({ offsetLeft: 457, offsetTop: 206, offsetWidth: 1024, offsetHeight: 600,
    getBoundingClientRect: () => ({ left, top, width: 1024 * scale, height: 600 * scale }) });
  // unscaled and centred: the box starts 55 px left of and 94 px above the window
  assert.deepStrictEqual([...ctx.DLZMOD_touchXY({ clientX: 0, clientY: 0, pageX: 0, pageY: 0 }, canvas(-55, -94, 1))],
    [55, 94], "the window's corner is 55,94 into the canvas, not -457,-206 as stock had it");
  // scaled to 412/600 of its size: a finger in the middle of the window is the middle of the canvas
  const s = 412 / 600, el = canvas((915 - 1024 * s) / 2, 0, s);
  const [x, y] = ctx.DLZMOD_touchXY({ clientX: 457.5, clientY: 206 }, el);
  assert.ok(Math.abs(x - 512) < 1e-9 && Math.abs(y - 300) < 1e-9, `the middle: ${x},${y}`);
  const [x2, y2] = ctx.DLZMOD_touchXY({ clientX: el.getBoundingClientRect().left + 10 * s, clientY: 474 * s }, el);
  assert.ok(Math.abs(x2 - 10) < 1e-9 && Math.abs(y2 - 474) < 1e-9, `near the left edge: ${x2},${y2}`);
  assert.deepStrictEqual([...ctx.DLZMOD_touchXY({ pageX: 30, pageY: 40 }, { offsetLeft: 10, offsetTop: 5 })], [20, 35],
    "no box to measure: stock's own sum");
  const e0 = ctx.$ENV;
  try {
    ctx.$ENV = { isNode: true };
    assert.deepStrictEqual([...ctx.DLZMOD_touchXY({ clientX: 0, clientY: 0, pageX: 600, pageY: 400 }, canvas(-55, -94, 1))],
      [143, 194], "the mixer's own screen: stock's sum, whatever the box says");
  } finally {
    ctx.$ENV = e0;
  }
  assert.deepStrictEqual([...ctx.DLZMOD_touchXY({ pageX: 600, pageY: 400 }, canvas(-55, -94, 1))], [143, 194],
    "a touch without clientX/Y: stock's sum");
});
test("phones: the screen scaled down to the window, never up", () => {
  assert.strictEqual(ctx.DLZMOD_fitScale(915, 412), 412 / 600, "a phone in landscape: its height decides");
  assert.strictEqual(ctx.DLZMOD_fitScale(412, 915), 412 / 1024, "upright: its width");
  assert.strictEqual(ctx.DLZMOD_fitScale(1920, 1080), 1, "a laptop: as before");
  assert.strictEqual(ctx.DLZMOD_fitScale(1024, 600), 1);
  assert.strictEqual(ctx.DLZMOD_fitScale(0, 0), 1, "a window not laid out yet: left alone");
});
test("phones: the fit only in a browser's layout, not on the mixer's screen or in the device layout (#INT)", () => {
  const { window: w0, document: d0, $ENV: e0 } = ctx;
  // a fresh page each time (the once-flag down), unless `again`: startGUI running once more
  const run = (hash, isNode, again) => {
    const added = [], props = {}, listeners = [];
    ctx.$ENV = { isNode };
    ctx.window = { innerWidth: 915, innerHeight: 412, location: { hash },
      addEventListener: (ev, fn) => listeners.push([ev, fn]) };
    ctx.document = { createElement: () => ({}), head: { appendChild: (el) => added.push(el) },
      documentElement: { style: { setProperty: (k, v) => { props[k] = v; } } } };
    if (!again) vm.runInContext("DLZMOD_fitDone = !1", ctx);
    ctx.DLZMOD_fitInit();
    return { added, props, listeners };
  };
  try {
    const r = run("", false);
    assert.strictEqual(r.added.length, 1);
    assert.match(r.added[0].textContent, /^canvas\.app\{transform:translate\(-50%,-50%\) scale\(var\(--dlzmod-fit,1\)\)\}/);
    assert.match(r.added[0].textContent, /canvas\.app\.ca-overlay\{left:50%!important;top:50%!important\}$/,
      "the popups' layer centred like the screen, also after the phone is turned");
    assert.strictEqual(r.props["--dlzmod-fit"], String(412 / 600));
    assert.deepStrictEqual(r.listeners.map((l) => l[0]), ["resize"]);
    ctx.window.innerWidth = 1920;
    ctx.window.innerHeight = 1080;
    r.listeners[0][1]();
    assert.strictEqual(r.props["--dlzmod-fit"], "1", "a turned or resized window fits again");
    assert.strictEqual(run("#ext", false).added.length, 1, "#EXT: the browser's layout too");
    for (const [hash, isNode] of [["#INT", false], ["#int", false], ["", true]]) {
      const n = run(hash, isNode);
      assert.deepStrictEqual([n.added, n.props, n.listeners], [[], {}, []], `${hash} ${isNode}: untouched`);
    }
    run("", false);
    const twice = run("", false, true);
    assert.deepStrictEqual([twice.added, twice.listeners], [[], []], "startGUI again: no second rule or listener");
    // a screen whose document has no documentElement.style: logged, the start goes on
    vm.runInContext("DLZMOD_fitDone = !1", ctx);
    ctx.document = { createElement: () => ({}), head: { appendChild() {} }, documentElement: {} };
    ctx.window = { innerWidth: 915, innerHeight: 412, location: { hash: "" }, addEventListener() {} };
    ctx.$ENV = { isNode: false };
    assert.doesNotThrow(() => ctx.DLZMOD_fitInit());
  } finally {
    Object.assign(ctx, { window: w0, document: d0, $ENV: e0 });
  }
});
test("knob panel in a browser: shows the page's knobs and follows their keys, never sets the mixer's knobs (#51)", () => {
  const saved = { app: ctx.app, LITE_MODE: ctx.LITE_MODE, IS_DEMO: ctx.IS_DEMO, E_PAGE: ctx.E_PAGE, EXTERNAL: ctx.EXTERNAL,
    E_PAD_CONTROL_MODE: ctx.E_PAD_CONTROL_MODE };
  const sets = ui.sets.length;
  const p = { regs: [], updates: 0, tour: { v: null, setVisible(v) { this.v = v; } },
    unRegAllKeys() { this.regs = []; }, regKey(k) { this.regs.push(k); }, update() { this.updates++; } };
  const knob = (key) => ({ title: () => key, keys: [key], control: { key, color: "c" } });
  Object.assign(ctx, { app: { curPage: 0, panel: p }, IS_DEMO: () => false, E_PAGE: { OVERVIEW: 0 }, EXTERNAL: true });
  try {
    ctx.LITE_MODE = 0;
    const list = [knob("a.0.mix"), null, knob("a.1.mix"), knob("v.0.mix"), knob("v.1.mix")];
    ctx.DLZMOD_panelShow(p, list);
    assert.strictEqual(p.data, list, "the page's own list");
    assert.deepStrictEqual(p.regs, ["a.0.mix", "a.1.mix", "v.0.mix", "v.1.mix"], "a level that changes on the mixer redraws it");
    p.user = { keys: ["u.key"] };
    ctx.DLZMOD_panelShow(p, [knob("a.0.mix")]);
    assert.deepStrictEqual(p.regs, ["a.0.mix", "u.key"], "four or fewer: the user knob's keys followed too");
    p.updates = 0;
    p.user = {};
    ctx.DLZMOD_panelShow(p, list);
    assert.deepStrictEqual([p.updates, p.tour.v], [1, false], "drawn; the tour button as stock leaves it");
    ctx.DLZMOD_panelShow(p, null);
    assert.deepStrictEqual([plain(p.data), p.regs], [[], []], "no knobs: an empty panel, nothing followed");
    ctx.LITE_MODE = 1;
    const five = [knob("a"), knob("b"), knob("c"), knob("d"), knob("e")];
    ctx.DLZMOD_panelShow(p, five);
    assert.strictEqual(p.data.length, 4, "the XS: four boxes, as stock");
    assert.strictEqual(ui.sets.length, sets, "no K.0-4.* or anything else set on the hub");
    // the pad editor's knobs (#18) go to the panel in a browser too
    const delay = ctx.DLZMOD_padKnobsState.delay, set = ctx.SET_KNOBS;
    let got;
    ctx.SET_KNOBS = (l) => (got = l);
    ctx.E_PAD_CONTROL_MODE = { MUTE: 1, FADE: 4, DUCKING: 5 };
    try {
      ctx.DLZMOD_padKnobsNow(4, "B.1.0.");
      assert.strictEqual(got && got[0].control.key, "B.1.0.ctrl.fade.out", "the Fade page's knobs in a browser");
    } finally {
      Object.assign(ctx, { SET_KNOBS: set });
      ctx.DLZMOD_padKnobsState.delay = delay;
      ctx.DLZMOD_padKnobsState.list = null;
      ctx.DLZMOD_padKnobsState.sig = null;
    }
  } finally {
    Object.assign(ctx, saved);
  }
});
