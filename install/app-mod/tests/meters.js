// Tests for the strip meters' zones and marks (dlzmod-theme.js).
const assert = require("assert");
const { test, settings, ctx, stripMeter, canvas, zones, ticks } = require("./harness");

// Meters: what each strip meter is given (DLZMOD_vuSet) and which zones and marks it gets (DLZMOD_vuPaint)
const meter = (o = {}) => Object.assign({ vals: null, clips: 0, autoClip: true, clipThreshold: 0.9,
  setValue(a, b) {
    this.vals = [a, b];
  },
  clip() {
    this.clips++;
  } }, o);
const GAIN = String.fromCharCode(0, 40, 95);   // gain pickups: 0.4 at 1, 0.95 at 2 (deconvertVU stand-in: / 100)
test("meters: an error in the mod's meter code falls back to Mackie's own and is logged once (#345)", () => {
  settings();
  const lines = [];
  const log = ctx.console.log;
  ctx.console.log = (...a) => lines.push(a.join(" "));
  ctx.DLZMOD_meterState.failed = {};
  try {
    const bad = meter();
    ctx.DLZMOD_meterModeNow = () => {
      throw new Error("boom");
    };
    ctx.DLZMOD_vuSet(bad, GAIN, 1, 0.3, 0.6);
    ctx.DLZMOD_vuSet(bad, GAIN, 1, 0.5, 0.7);
    assert.deepStrictEqual(bad.vals, [0.5, 0.7], "Mackie's own setValue(post, pre)");
    assert.strictEqual(lines.length, 1, "logged once");
    const m = meter({ gradArr: ctx.Color.vuGrad, h: 100, w: 6 });
    ctx.DLZMOD_meterMarks = () => {
      throw new Error("boom");
    };
    ctx.DLZMOD_vuPaint(m, {}, 50, 100);   // no throw into Mackie's paint
    assert.strictEqual(lines.length, 2);
  } finally {
    ctx.console.log = log;
    ctx.DLZMOD_meterState.failed = {};
    delete ctx.DLZMOD_meterModeNow;
    delete ctx.DLZMOD_meterMarks;
  }
});
test("meters: Mackie (the default) shows after the fader and leaves Mackie's own second bar alone", () => {
  settings();
  const m = meter();
  ctx.DLZMOD_vuSet(m, GAIN, 1, 0.3, 0.6);
  assert.deepStrictEqual(m.vals, [0.3, 0.6]);
  assert.strictEqual(m.havePre, undefined);
  const own = meter({ havePre: true });
  ctx.DLZMOD_vuSet(own, GAIN, 1, 0.3, 0.6);
  assert.strictEqual(own.havePre, true, "a second bar Mackie set stays");
});
test("meters: Both: after the fader bright, before the fader dimmed behind; the clip follows the level before the fader", () => {
  settings({ "dlzmod.meterMode": 1 });
  const m = meter();
  ctx.DLZMOD_vuSet(m, GAIN, 1, 0.3, 0.6);
  assert.deepStrictEqual(m.vals, [0.3, 0.4], "after the fader, then the gain pickup (not Mackie's pre)");
  assert.strictEqual(m.havePre, true);
  assert.strictEqual(m.fillStylePre, ctx.DLZMOD_dim("#9CCC56", 0.5), "green, strong");
  assert.strictEqual(m.clips, 0);
  ctx.DLZMOD_vuSet(m, GAIN, 2, 0.3, 0.6);
  assert.strictEqual(m.clips, 1, "0.95 before the fader clips, though after it is low");
  ctx.Data.data["dlzmod.preColor"] = 1;
  ctx.Data.data["dlzmod.preLevel"] = 1;
  ctx.DLZMOD_vuSet(m, GAIN, 1, 0.3, 0.6);
  assert.strictEqual(m.fillStylePre, ctx.DLZMOD_dim("#D0D0D0", 0.25), "a new look from the next message on");
  ctx.Data.data["dlzmod.meterMode"] = 0;
  ctx.DLZMOD_vuSet(m, GAIN, 1, 0.3, 0.6);
  assert.strictEqual(m.havePre, false, "back to Mackie: our second bar goes");
  assert.deepStrictEqual(m.vals, [0.3, 0.6]);
  settings({ "dlzmod.meterMode": 1 });
  for (const [gain, idx] of [[null, 1], ["", 0], [GAIN, 3]]) {
    const s = meter();
    ctx.DLZMOD_vuSet(s, gain, idx, 0.3, 0.6);
    assert.deepStrictEqual(s.vals, [0.3, 0.6], "no gain pickup: as Mackie " + JSON.stringify([gain, idx]));
    assert.ok(!s.havePre);
  }
});
test("meters: Before fader shows the level before the fader, one bar; a strip without a gain pickup after it", () => {
  settings({ "dlzmod.meterMode": 2 });
  const m = meter();
  ctx.DLZMOD_vuSet(m, GAIN, 1, 0.3, 0.6);
  assert.deepStrictEqual(m.vals, [0.4, 0.6]);
  assert.ok(!m.havePre, "one bar");
  ctx.DLZMOD_vuSet(m, null, 1, 0.3, 0.6);
  assert.deepStrictEqual(m.vals, [0.3, 0.6]);
});
test("meters: the main meter is before the master fader as Mackie shows it; Both adds the level after the fader", () => {
  const strip = (type, mix, mute = 0) => ({ type, getValue: (k) => ({ mix, mute })[k] });
  const main = strip(4, 0.5);   // fader at -5 dB on the stand-in VtoMix's scale
  for (const mode of [0, 2]) {
    settings({ "dlzmod.meterMode": mode });
    const m = meter();
    ctx.DLZMOD_vuSet(m, "", 0, 0.8, 0.6, main);
    assert.deepStrictEqual(m.vals, [0.8, 0.6], "mode " + mode + ": Mackie's level, before the fader");
    assert.ok(!m.havePre, "mode " + mode + ": one bar");
  }
  settings({ "dlzmod.meterMode": 1 });
  const m = meter();
  ctx.DLZMOD_vuSet(m, "", 1, 0.8, 0.6, main);
  assert.deepStrictEqual(m.vals, [0.75, 0.8], "bright: 5 dB lower after the fader; dimmed: before it");
  assert.strictEqual(m.havePre, true);
  ctx.DLZMOD_vuSet(m, "", 1, 0.95, 0.6, strip(4, 0));
  assert.deepStrictEqual(m.vals, [0.85, 0.95], "fader at -10 dB (stand-in), level above the clip threshold");
  assert.strictEqual(m.clips, 1, "the clip follows the level before the fader");
  ctx.DLZMOD_vuSet(m, "", 1, 0.8, 0.6, strip(4, 1, 1));
  assert.deepStrictEqual(m.vals, [0, 0.8], "muted: nothing after the fader");
  ctx.DLZMOD_vuSet(m, "", 1, 0.8, 0.6, strip(4, undefined));
  assert.deepStrictEqual(m.vals, [0.8, 0.6], "fader position not known yet: as Mackie");
  assert.strictEqual(m.havePre, false);
  const ch = meter();
  ctx.DLZMOD_vuSet(ch, "", 0, 0.3, 0.6, strip(0, 0.5));
  assert.deepStrictEqual(ch.vals, [0.3, 0.6], "another strip without a gain pickup stays as Mackie");
});
test("meters: the before-the-fader bar's colour and strength, mixed over the meter background", () => {
  for (const [c, l, color, alpha] of [[0, 0, "#9CCC56", 0.5], [0, 1, "#9CCC56", 0.15], [1, 0, "#D0D0D0", 0.6],
    [1, 1, "#D0D0D0", 0.25], [7, 0, "#9CCC56", 0.5]]) {
    settings({ "dlzmod.preColor": c, "dlzmod.preLevel": l });
    assert.strictEqual(ctx.DLZMOD_preColor(), color, c + "/" + l);
    assert.strictEqual(ctx.DLZMOD_preAlpha(), alpha, c + "/" + l);
  }
  assert.strictEqual(ctx.DLZMOD_dim("#9CCC56", 0), "#393939", "nothing: the background");
  assert.strictEqual(ctx.DLZMOD_dim("#9CCC56", 1), "#9ccc56", "full: the colour");
  assert.strictEqual(ctx.DLZMOD_dim("#D0D0D0", 0.5), "#858585", "halfway");
});
test("meters: marks on: yellow and red zones at Mackie's colour stops, dB ticks; dimmed zones on the before-the-fader bar", () => {
  settings({ "dlzmod.meterMarks": 1 });
  const m = stripMeter();
  let t = canvas();
  ctx.DLZMOD_vuPaint(m, t, 95, 100);
  assert.deepStrictEqual(zones(t), [["#ffff00", 75, 90], ["#ff0000", 90, 95]]);
  assert.deepStrictEqual(ticks(t), [92, 85, 77, 70, 55, 40], "-6 .. -48 dB, 80 dB for the full length");
  assert.strictEqual(m.gradient, false, "Mackie's gradient off: one solid green on the mixer and in a browser");
  assert.strictEqual(m.fillStyle, "green");
  t = canvas();
  ctx.DLZMOD_vuPaint(m, t, 60, 100);
  assert.deepStrictEqual(zones(t), [], "below yellow: plain green");
  t = canvas();
  ctx.DLZMOD_vuPaint(m, t, 80, 100);
  assert.deepStrictEqual(zones(t), [["#ffff00", 75, 80]]);
  settings({ "dlzmod.meterMarks": 1, "dlzmod.meterMode": 1 });
  t = canvas();
  ctx.DLZMOD_vuPaint(stripMeter({ dlzmodPre: true, value2: 0.95 }), t, 80, 100);
  assert.deepStrictEqual(zones(t), [["#ffff00", 75, 80], [ctx.DLZMOD_dim("#ffff00", 0.5), 80, 90],
    [ctx.DLZMOD_dim("#ff0000", 0.5), 90, 95]]);
});
test("meters: marks off: Mackie's plain meters; other meters (master, flipped, short) never touched", () => {
  settings();
  const m = stripMeter();
  const t = canvas();
  ctx.DLZMOD_vuPaint(m, t, 95, 100);
  assert.deepStrictEqual(t.fills, [], "no zones, no ticks");
  assert.strictEqual(m.gradient, false, "the gradient still goes: the mixer never draws it");
  settings({ "dlzmod.meterMarks": 1 });
  for (const [o, s, e] of [[{ gradArr: [[0, "#ffffff"]] }, 95, 100], [{ flipped: true }, 95, 100], [{}, 30, 39]]) {
    const other = stripMeter(o);
    const t2 = canvas();
    ctx.DLZMOD_vuPaint(other, t2, s, e);
    assert.deepStrictEqual(t2.fills, [], JSON.stringify([o, e]));
    assert.strictEqual(other.gradient, true);
  }
});
test("meters: the dB numbers beside LR only, drawn by its fader, leaving out those under the knob", () => {
  settings({ "dlzmod.meterMarks": 1 });
  let painted = 0, updates = 0;
  const sl = { x: 0, y: 0, h: 300, value: 1, paint() {
    painted++;
  }, update() {
    updates++;
  } };
  const vu = stripMeter({ x: 10, y: 0, w: 6, h: 300 });
  const vu2 = stripMeter({ x: 20, y: 0, w: 6, h: 300 });
  ctx.VU_STRUCT = { m: { strips: [{ sl, vu, vu2 }] } };
  try {
    ctx.DLZMOD_vuPaint(vu, canvas(), 0, 300);
    assert.strictEqual(updates, 0, "LR's left bar: no numbers");
    ctx.DLZMOD_vuPaint(vu2, canvas(), 0, 300);
    ctx.DLZMOD_vuPaint(vu2, canvas(), 0, 300);
    assert.strictEqual(updates, 1, "the fader's paint taken over once, then repainted");
    const texts = [];
    const c = { drawText: (s, x) => texts.push([s, x]) };
    sl.paint(c);
    assert.strictEqual(painted, 1, "the fader's own paint first");
    assert.deepStrictEqual(texts.map((x) => x[0]), ["12", "18", "24", "36", "48"], "the knob at the top covers 0 and 6");
    assert.ok(texts.every((x) => x[1] === 28), "right of the right bar");
    texts.length = 0;
    sl.value = 0;
    sl.paint(c);
    assert.deepStrictEqual(texts.map((x) => x[0]), ["0", "6", "12", "18", "24", "36", "48"], "the knob at the bottom");
    texts.length = 0;
    settings();
    sl.paint(c);
    assert.deepStrictEqual(texts, [], "marks off: none");
    ctx.DLZMOD_applyMeterMarks();
    assert.strictEqual(updates, 2, "a change repaints the fader at once");
  } finally {
    ctx.VU_STRUCT = undefined;
  }
});
