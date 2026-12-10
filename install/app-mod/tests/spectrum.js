// Tests for the sound behind the EQ curve (dlzmod-spectrum.js).
const assert = require("assert");
const { ctx, reset, settings, ui, test, plain } = require("./harness");

// #131 the sound behind the EQ curve
// Mackie's PageEQ as the hooks see it: its EQ widget records the spectrum at each redraw
const eqPage = () => ({ eq: { rtaOverlay: true, h: 202, got: [], update() {
  this.got.push(this.rtaData && this.rtaData.slice());
} } });
// a message, then the animation's frame at the same moment
const rtaAt = (msg, now) => {
  ctx.DLZMOD_rtaVu(msg, now);
  ctx.DLZMOD_rtaTick(now);
};
// a VU message's dlzmod.rta group: one byte per band, Mackie's VU scale (240 = 0 dBFS, 3 per dB)
const rtaMsg = (dbs) => ({ "dlzmod.rta": Buffer.from(dbs.map((db) => Math.round(240 + 3 * db))).toString("base64") });
const rtaReset = () => {
  reset();
  settings({ "dlzmod.rta": 0, "dlzmod.spectrum": 1 });
  ctx.DLZMOD_rtaState.page = null;
  ctx.DLZMOD_rtaState.prefix = "";
  ctx.DLZMOD_rtaStop(true);
  ctx.DLZMOD_rtaState.smooth.code = undefined;
  ctx.DLZMOD_rtaState.smooth.levels = undefined;
  delete ctx.wstream;
  Object.assign(ctx.DLZMOD_rtaAnim(), { busyAt: -1e9, at: 0, later: (f, ms) => (ui.later = ms, 1) });
};
test("EQ spectrum: the channels with an EQ page get the graph mod's numbers, others none", () => {
  const codes = ["i.0.", "i.1.", "p.0.", "p.1.", "v.0.", "v.1.", "s.", "m.", "i.2.", "i.3.", "p.2."].map((p) => ctx.DLZMOD_rtaCode(p));
  assert.deepStrictEqual(codes, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  for (const p of ["f.0.", "f.1.", "", undefined, "i.4.", "p.3."]) assert.strictEqual(ctx.DLZMOD_rtaCode(p), 0, String(p));
});
test("EQ spectrum: the screen's EQ page says which channel to measure, and none when it closes", () => {
  rtaReset();
  const pg = eqPage();
  ctx.DLZMOD_rtaShown(pg, true);
  assert.strictEqual(pg.eq.rtaOverlay, false, "drawn with the curve, not on Mackie's overlay layer");
  ctx.DLZMOD_rtaSync(pg, "p.1.");
  ctx.DLZMOD_rtaSync(pg, "m.");
  ctx.DLZMOD_rtaSync(pg, "m.");
  ctx.DLZMOD_rtaShown(pg, false);
  assert.deepStrictEqual(ui.sets, [["dlzmod.rta", 4], ["dlzmod.rta", 8], ["dlzmod.rta", 0]], "each change once");
  ctx.DLZMOD_rtaSync(pg, "i.0.");
  assert.strictEqual(ui.sets.length, 3, "a hidden page's sync measures nothing");
  ctx.DLZMOD_rtaShown(null, false);
  assert.strictEqual(ui.sets.length, 3, "at startGUI: already none");
  ctx.Data.data["dlzmod.rta"] = 5;
  ctx.DLZMOD_rtaShown(null, false);
  assert.deepStrictEqual(ui.sets[3], ["dlzmod.rta", 0], "at startGUI: the one from before a restart cleared");
});
test("EQ spectrum: another page hidden late does not end the open page's measuring", () => {
  rtaReset();
  const a = eqPage(), b = eqPage();
  ctx.DLZMOD_rtaShown(b, true);
  ctx.DLZMOD_rtaSync(b, "i.1.");
  ctx.DLZMOD_rtaShown(a, false);
  assert.deepStrictEqual(ui.sets, [["dlzmod.rta", 2]]);
});
test("EQ spectrum: a browser shows the screen's channel but never chooses it", () => {
  rtaReset();
  ctx.EXTERNAL = true;
  try {
    const pg = eqPage();
    ctx.DLZMOD_rtaShown(pg, true);
    ctx.DLZMOD_rtaSync(pg, "i.0.");
    ctx.DLZMOD_rtaShown(pg, false);
    assert.deepStrictEqual(ui.sets, []);
    ctx.DLZMOD_rtaShown(pg, true);
    ctx.DLZMOD_rtaSync(pg, "i.0.");
    rtaAt(rtaMsg(Array(20).fill(-20)), 1000);
    assert.strictEqual(pg.eq.got.length, 0, "the screen measures another channel (none)");
    ctx.Data.data["dlzmod.rta"] = 1;
    rtaAt(rtaMsg(Array(20).fill(-20)), 1000);
    assert.strictEqual(pg.eq.got.length, 1, "the same channel as the screen's");
  } finally {
    ctx.EXTERNAL = false;
  }
});
test("EQ spectrum: the bands go onto the open page, not without one, another channel's or a broken message", () => {
  rtaReset();
  const pg = eqPage();
  rtaAt(rtaMsg(Array(20).fill(-20)), 1000);
  ctx.DLZMOD_rtaShown(pg, true);
  ctx.DLZMOD_rtaSync(pg, "s.");
  rtaAt({ "in.post": "AAA=" }, 1000);
  rtaAt({ "dlzmod.rta": "not base64!" }, 1000);
  rtaAt(undefined, 1000);
  assert.strictEqual(pg.eq.got.length, 0);
  rtaAt(rtaMsg(Array(20).fill(-20)), 1000);
  assert.strictEqual(pg.eq.got.length, 1);
  ctx.Data.data["dlzmod.rta"] = 3;   // the hub has another channel (a moment after a switch)
  ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-10)), 1033);
  assert.strictEqual(ctx.DLZMOD_rtaAnim().at, 1000, "not taken");
});
test("EQ spectrum: each message's picture glides in, a step every 33 ms, no frame while it stands still", () => {
  rtaReset();
  const pg = eqPage();
  ctx.DLZMOD_rtaShown(pg, true);
  ctx.DLZMOD_rtaSync(pg, "m.");
  ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-20)), 1000);
  const goal = plain(ctx.DLZMOD_rtaAnim().target);
  ctx.DLZMOD_rtaTick(1000);
  const first = pg.eq.got[0];
  const part = 1 - Math.pow(0.2, 0.33);
  assert.ok(first.every((v, k) => Math.abs(v - part * goal[k]) < 1e-9), "from the bottom, a third of 100 ms's 80 %");
  assert.strictEqual(ui.later, 33, "the next step in 33 ms");
  for (let t = 1033; t < 1890; t += 33) {
    ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-20)), t);
    ctx.DLZMOD_rtaTick(t);
  }
  const n = pg.eq.got.length;
  assert.deepStrictEqual(plain(pg.eq.rtaData), goal, "there, exactly");
  assert.ok(pg.eq.got[n - 1].every((v, k) => Math.abs(v - goal[k]) * 200 < 1), "the last frame within a pixel");
  ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-20)), 1890);
  ctx.DLZMOD_rtaTick(1900);
  assert.strictEqual(pg.eq.got.length, n, "standing still: no frame");
  assert.strictEqual(ui.later, 200, "a slower check");
});
test("EQ spectrum: the glide keeps its speed: two short steps go as far as one long, a late timer catches up", () => {
  const glide = (steps) => {
    rtaReset();
    const pg = eqPage();
    ctx.DLZMOD_rtaShown(pg, true);
    ctx.DLZMOD_rtaSync(pg, "m.");
    for (let t = 1000; t <= 1600; t += 50) rtaAt(rtaMsg(Array(20).fill(-20)), t);
    const a = ctx.DLZMOD_rtaAnim(), from = plain(pg.eq.rtaData);
    a.target = from.map((v) => v + 0.2);
    a.at = 1600;
    let t = 1600;
    for (const ms of steps) ctx.DLZMOD_rtaTick(t += ms);
    return (pg.eq.rtaData[0] - from[0]) / 0.2;
  };
  assert.ok(Math.abs(glide([100]) - 0.8) < 1e-6, "80 % in 100 ms");
  assert.ok(Math.abs(glide([50, 50]) - 0.8) < 1e-6, "the same in two steps");
  assert.ok(Math.abs(glide([200]) - 0.96) < 1e-6, "a late timer goes further");
  assert.ok(Math.abs(glide([250]) - 0.96) < 1e-6, "but no more than 200 ms's worth");
});
test("EQ spectrum: a redraw for a knob or a dragged dot counts as this step's frame, the next step draws again", () => {
  rtaReset();
  const pg = eqPage();
  ctx.DLZMOD_rtaShown(pg, true);
  ctx.DLZMOD_rtaSync(pg, "m.");
  rtaAt(rtaMsg(Array(20).fill(-20)), 1000);
  assert.strictEqual(pg.eq.got.length, 1);
  pg.eq.update();   // Mackie's own redraw: a knob turned
  assert.strictEqual(pg.eq.got.length, 2);
  ctx.DLZMOD_rtaAnim().busyAt = 1010;   // the wrapper takes the clock; here: at 1010
  const before = plain(pg.eq.rtaData);
  ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-20)), 1030);
  ctx.DLZMOD_rtaTick(1033);
  assert.strictEqual(pg.eq.got.length, 2, "no frame of its own");
  assert.notDeepStrictEqual(plain(pg.eq.rtaData), before, "but the picture moved on, for Mackie's next redraw");
  ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-20)), 1060);
  ctx.DLZMOD_rtaTick(1066);
  assert.strictEqual(pg.eq.got.length, 2, "within a frame of the graphics chip: still its frame");
  ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-20)), 1099);
  ctx.DLZMOD_rtaTick(1099);
  assert.strictEqual(pg.eq.got.length, 3, "then frames again");
});
test("EQ spectrum: silence or no message for 300 ms: the picture sinks and goes; a closed page clears it", () => {
  rtaReset();
  const pg = eqPage();
  ctx.DLZMOD_rtaShown(pg, true);
  ctx.DLZMOD_rtaSync(pg, "m.");
  rtaAt(rtaMsg(Array(20).fill(-20)), 1000);
  ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-80)), 1033);
  let t = 1033;
  for (; t < 2000 && pg.eq.got[pg.eq.got.length - 1] !== null; t += 33) ctx.DLZMOD_rtaTick(t);
  const g = pg.eq.got;
  assert.ok(g.length > 3 && g[g.length - 1] === null, "sank, then gone");
  assert.ok(g[g.length - 2].every((v, k) => v <= g[1][k]), "downwards");
  ui.later = undefined;
  ctx.DLZMOD_rtaTick(t);
  assert.strictEqual(ui.later, undefined, "and the timer stops");
  rtaAt(rtaMsg(Array(20).fill(-20)), 3000);
  for (t = 3033; t < 3990; t += 33) ctx.DLZMOD_rtaTick(t);
  assert.strictEqual(pg.eq.got[pg.eq.got.length - 1], null, "no message for 300 ms: gone too");
  rtaAt(rtaMsg(Array(20).fill(-20)), 4000);
  ctx.DLZMOD_rtaShown(pg, false);
  assert.strictEqual(pg.eq.rtaData, null, "the page closed: cleared");
  ctx.DLZMOD_rtaTick(4033);
  assert.strictEqual(pg.eq.rtaData, null);
});
test("EQ spectrum: a start with the measured channel still saved stops measuring, on the screen only", () => {
  rtaReset();
  ctx.Data.data["dlzmod.rta"] = 3;
  ctx.DLZMOD_rtaVu({}, 1000);
  assert.deepStrictEqual(ui.sets, [["dlzmod.rta", 0]], "no EQ page open: nothing measured");
  ui.sets.length = 0;
  ctx.Data.data["dlzmod.rta"] = 3;
  const before = ctx.DLZMOD_external;
  ctx.DLZMOD_external = () => true;
  try {
    ctx.DLZMOD_rtaVu({}, 1000);
  } finally {
    ctx.DLZMOD_external = before;
  }
  assert.deepStrictEqual(ui.sets, [], "a browser leaves the key alone");
});
test("EQ spectrum: the Spectrum switch off measures and shows nothing; on again, the open page measures", () => {
  rtaReset();
  const pg = eqPage();
  ctx.Data.data["dlzmod.spectrum"] = 0;
  ctx.DLZMOD_rtaShown(pg, true);
  ctx.DLZMOD_rtaSync(pg, "v.0.");
  rtaAt(rtaMsg(Array(20).fill(-20)), 1000);
  assert.deepStrictEqual(ui.sets, [], "off: no channel measured");
  assert.strictEqual(pg.eq.got.length, 0, "and nothing drawn");
  ctx.Data.data["dlzmod.spectrum"] = 1;
  ctx.DLZMOD_rtaSwitched();
  assert.deepStrictEqual(ui.sets, [["dlzmod.rta", 5]], "on: the open page's channel");
  rtaAt(rtaMsg(Array(20).fill(-20)), 1100);
  assert.strictEqual(pg.eq.got.length, 1);
  ctx.Data.data["dlzmod.spectrum"] = 0;
  ctx.DLZMOD_rtaSwitched();
  assert.deepStrictEqual(ui.sets[1], ["dlzmod.rta", 0], "off again: none");
  ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-20)), 1300);
  assert.strictEqual(ctx.DLZMOD_rtaAnim().at, 1100, "its messages no longer taken: the picture goes after 300 ms");
  ctx.DLZMOD_rtaShown(pg, false);
  ctx.Data.data["dlzmod.spectrum"] = 1;
  ctx.DLZMOD_rtaSwitched();
  assert.strictEqual(ui.sets.length, 2, "no EQ page open: still none");
});
test("EQ spectrum: off until the owner turns it on, also while the key is not set yet", () => {
  rtaReset();
  assert.strictEqual(ctx.DLZMOD_keys()["dlzmod.spectrum"], 0, "the default");
  for (const v of [undefined, 0]) {
    if (v === undefined) delete ctx.Data.data["dlzmod.spectrum"];
    else ctx.Data.data["dlzmod.spectrum"] = v;
    assert.strictEqual(ctx.DLZMOD_rtaOn(), false, String(v));
  }
  ctx.Data.data["dlzmod.spectrum"] = 1;
  assert.strictEqual(ctx.DLZMOD_rtaOn(), true);
});
test("EQ spectrum: the Spectrum switch on both models' EQ page, the EQ switch moved up for it", () => {
  rtaReset();
  const page = { color: "eq" };
  for (const lite of [undefined, 1]) {   // full-size, XS
    if (lite) ctx.LITE_MODE = lite;
    try {
      const sw = ctx.DLZMOD_rtaSwitch(page);
      assert.strictEqual(sw.key, "dlzmod.spectrum");
      assert.strictEqual(ctx.DLZMOD_rtaSwitchY(), 22);
      const top = 22, bottom = sw.anchors[1] + sw.size[1];
      assert.ok(top >= 14 + 6 && sw.anchors[1] >= top + 48 + 6 && bottom <= 137 - 6, "both in the box (14..137)");
      assert.strictEqual(sw.onToggleON, ctx.DLZMOD_rtaSwitched);
    } finally {
      delete ctx.LITE_MODE;
    }
  }
});
test("EQ spectrum: the fill reaches the bottom on its own path, the line is drawn on a fresh one", () => {
  rtaReset();
  const calls = [];
  const ctx2 = new Proxy({}, { get: (o, k) => (k in o ? o[k] : (...a) => calls.push([k, ...a])),
    set: (o, k, v) => (calls.push(["set " + String(k), v]), true) });
  const pg = eqPage();
  Object.assign(pg.eq, { w: 101, h: 52, freqToX: (f) => Math.round(100 * Math.log10(f / 20) / 3), rtaStrokeColor: "S" });
  ctx.DLZMOD_rtaShown(pg, true);
  pg.eq.rtaData = [0, 0.5, 1];
  pg.eq.paintRTA(ctx2);
  const names = calls.map((c) => c[0]);
  assert.ok(!names.includes("fill"), "no filled area: the graphics chip's dearest part");
  assert.deepStrictEqual(calls[names.indexOf("moveTo")], ["moveTo", 0, 50], "the line starts at the first point");
  assert.deepStrictEqual(plain(calls.find((c) => c[0] === "lineToArray")[1]), [[0, 50], [50, 25], [100, 0]], "points on the widget's own frequency scale");
  assert.ok(calls.some((c) => c[0] === "set strokeStyle" && c[1] === "S") && calls.some((c) => c[0] === "set lineWidth" && c[1] === 4), "thick, in the look's colour");
  pg.eq.rtaData = [0, 0.333, 1];
  calls.length = 0;
  pg.eq.paintRTA(ctx2);
  assert.strictEqual(calls.find((c) => c[0] === "lineToArray")[1][1][1], 50 * 0.667, "at the exact height, no whole pixels");
  pg.eq.rtaData = null;
  calls.length = 0;
  pg.eq.paintRTA(ctx2);
  assert.strictEqual(calls.length, 0, "nothing without data");
});
test("EQ spectrum: up in about 0.1 s, down in about 0.3 s; afresh for another channel or after a pause", () => {
  const S = (lv, code, now) => plain(ctx.DLZMOD_rtaSmooth(lv, code, now));
  S([0.5, 0.5], 1, 1000);
  const up = 1 - Math.exp(-0.1 / 0.1), down = 1 - Math.exp(-0.1 / 0.3);
  const got = S([0.9, 0.1], 1, 1100);
  assert.ok(Math.abs(got[0] - (0.5 + 0.4 * up)) < 1e-9 && Math.abs(got[1] - (0.5 - 0.4 * down)) < 1e-9, "up fast, down slower");
  for (let t = 1200; t <= 4000; t += 100) S([0.9, 0.1], 1, t);
  const there = S([0.9, 0.1], 1, 4100);
  assert.ok(Math.abs(there[0] - 0.9) < 1e-3 && Math.abs(there[1] - 0.1) < 1e-3, "a steady level reached");
  assert.deepStrictEqual(S([0.1, 0.1], 2, 4200), [0.1, 0.1], "another channel: afresh");
  assert.deepStrictEqual(S([0, 0], 2, 5800), [0, 0], "after a pause of over a second: afresh");
});
test("EQ spectrum: a picture after silence glides in, it does not catch up on the pause", () => {
  rtaReset();
  const pg = eqPage();
  ctx.DLZMOD_rtaShown(pg, true);
  ctx.DLZMOD_rtaSync(pg, "m.");
  rtaAt(rtaMsg(Array(20).fill(-20)), 1000);
  let t = 1000;
  for (; t < 3000 && ctx.DLZMOD_rtaAnim().shown; t += 33) ctx.DLZMOD_rtaTick(t);
  assert.strictEqual(ctx.DLZMOD_rtaAnim().shown, null, "gone");
  rtaAt(rtaMsg(Array(20).fill(-20)), t + 2000);
  const goal = plain(ctx.DLZMOD_rtaAnim().target), first = plain(pg.eq.rtaData);
  const part = 1 - Math.pow(0.2, 0.33);
  assert.ok(first.every((v, k) => Math.abs(v - part * goal[k]) < 1e-9), "one step of the way, from the bottom");
});
test("EQ spectrum: the EQ's shape follows the widget's size and range; none where there is no sound", () => {
  rtaReset();
  const ps = [[0, 50], [500, 90], [1000, 50]];
  const eq = { h: 100, gainRange: 15, freqToX: (f) => 1000 * Math.log10(f / 20) / 3, graphPoints: ps };
  const a = plain(ctx.DLZMOD_rtaEqShape(eq, 33));
  assert.notDeepStrictEqual(plain(ctx.DLZMOD_rtaEqShape({ ...eq, gainRange: 30 }, 33)), a, "another range: worked out again");
  assert.notDeepStrictEqual(plain(ctx.DLZMOD_rtaEqShape({ ...eq, h: 200 }, 33)), a, "another height: worked out again");
  const pg = eqPage();
  Object.assign(pg.eq, eq, { h: 102, graphPoints: [[0, 10], [1000, 10]], rtaStrokeColor: "S" });
  ctx.DLZMOD_rtaShown(pg, true);
  ctx.DLZMOD_rtaSync(pg, "m.");
  const heights = () => {
    let got = null;
    pg.eq.paintRTA(new Proxy({}, { get: (o, k) => (k === "lineToArray" ? (p) => (got = p) : () => {}), set: () => true }));
    return plain(got).map((p) => p[1]);
  };
  pg.eq.rtaData = Array(33).fill(0);
  assert.ok(heights().every((y) => y === 100), "a boost where nothing plays: the line stays at the bottom");
});
test("EQ spectrum: a narrow cut shows as deep as the curve, from the curve; not with the EQ or the channel's processing off", () => {
  rtaReset();
  // a curve on a 1000 px wide widget, 200 px high, ±15 dB: -15 dB at 4 kHz, Q 4, in RBJ's peak form
  const toX = (f) => 1000 * Math.log10(f / 20) / 3;
  const gain = (f) => {
    const A = Math.pow(10, -15 / 40), w = 2 * Math.PI * f / 48000, w0 = 2 * Math.PI * 4000 / 48000, al = Math.sin(w0) / 8;
    const c0 = Math.cos(w0), [c1, c2, s1, s2] = [Math.cos(w), Math.cos(2 * w), Math.sin(w), Math.sin(2 * w)];
    const [b0, b2, a0, a2, m] = [1 + al * A, 1 - al * A, 1 + al / A, 1 - al / A, -2 * c0];
    const nr = b0 + m * c1 + b2 * c2, ni = m * s1 + b2 * s2, dr = a0 + m * c1 + a2 * c2, di = m * s1 + a2 * s2;
    return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
  };
  const ps = [];
  for (let x = 0; x <= 1000; x += 2) ps.push([x, 100 - gain(20 * Math.pow(10, 3 * x / 1000)) / 15 * 100]);
  const eq = { h: 200, gainRange: 15, freqToX: toX, graphPoints: ps };
  const shape = plain(ctx.DLZMOD_rtaEqShape(eq, 129));
  const at = Math.round(128 * Math.log(4000 / 20) / Math.log(1000));
  // the curve's half of the height, less what the band already read, about 3 dB of the 60
  assert.ok(Math.abs(shape[at] + 0.5 - 3.2 / 60) < 0.02, "at the cut: half the height, as the curve, got " + shape[at]);
  assert.ok(Math.abs(shape[20]) < 0.003, "far from it: nothing");
  const again = { ...eq, graphPoints: ps.map((p) => p.slice()) };
  assert.strictEqual(ctx.DLZMOD_rtaEqShape(again, 129), ctx.DLZMOD_rtaEqShape(eq, 129), "the same curve in a new list: not worked out again");
  const moved = { ...eq, graphPoints: ps.map((p, i) => (i === 300 ? [p[0], p[1] + 1] : p)) };
  assert.notStrictEqual(ctx.DLZMOD_rtaEqShape(moved, 129), ctx.DLZMOD_rtaEqShape(eq, 129), "a changed curve: again");
  assert.strictEqual(ctx.DLZMOD_rtaEqShape({ ...eq, bypass: true }, 129), null, "EQ off: the sound has no cut");
  const pg = eqPage();
  Object.assign(pg.eq, eq, { rtaStrokeColor: "S", rtaData: Array(129).fill(0.5) });
  ctx.DLZMOD_rtaShown(pg, true);
  ctx.DLZMOD_rtaSync(pg, "m.");
  const heights = () => {
    let got = null;
    pg.eq.paintRTA(new Proxy({}, { get: (o, k) => (k === "lineToArray" ? (p) => (got = p) : () => {}), set: () => true }));
    return plain(got).map((p) => p[1]);
  };
  const on = heights();
  assert.ok(on[at] > on[20] + 30, "the line dips");
  ctx.Data.data["m.procBypass"] = 1;
  const off = heights();
  delete ctx.Data.data["m.procBypass"];
  assert.strictEqual(off[at], off[20], "the channel skips its EQ: flat");
});
test("EQ spectrum: a fixed scale, -60 to 0 dBFS, whatever the music does; a silent message: gone at once", () => {
  rtaReset();
  const pg = eqPage();
  ctx.DLZMOD_rtaShown(pg, true);
  ctx.DLZMOD_rtaSync(pg, "m.");
  ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-30)), 1000);
  const low = plain(ctx.DLZMOD_rtaAnim().target);
  assert.ok(low.every((v) => Math.abs(v - 0.5) < 1e-9), "-30 dBFS: halfway up");
  ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-6)), 2100);   // after a pause of over a second: afresh
  const loud = plain(ctx.DLZMOD_rtaAnim().target);
  assert.ok(loud.every((v) => Math.abs(v - 0.9) < 1e-9), "-6 dBFS: nine tenths up, not at the top");
  ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-70)), 2200);
  assert.strictEqual(ctx.DLZMOD_rtaAnim().target, null, "silent message: gone at once, not after the average");
  const quiet = Array(20).fill(-70);
  for (let t = 2300; t <= 2900; t += 100) ctx.DLZMOD_rtaVu(rtaMsg(quiet), t);
  quiet[5] = -30;
  ctx.DLZMOD_rtaVu(rtaMsg(quiet), 3000);
  assert.ok(ctx.DLZMOD_rtaAnim().target, "sound after a quiet stretch: shown at once, while the average still rises");
});
test("EQ spectrum: a touch counts as this step's frame; Mackie's touch handlers still run", () => {
  rtaReset();
  const calls = [];
  const saved = ctx.Events;
  ctx.Events = { eventPointerDown(...a) { calls.push(["down", this === ctx.Events, ...a]); return "d"; },
    eventPointerMove() { calls.push(["move"]); }, eventPointerUp() { calls.push(["up"]); } };
  ctx.DLZMOD_rtaState.touchHooked = false;
  try {
    const pg = eqPage();
    ctx.DLZMOD_rtaShown(pg, true);
    ctx.DLZMOD_rtaShown(pg, true);   // shown again: wrapped once
    ctx.DLZMOD_rtaSync(pg, "m.");
    const before = ctx.DLZMOD_rtaNow();
    assert.strictEqual(ctx.Events.eventPointerDown(10, 20, 0), "d", "its answer passed on");
    ctx.Events.eventPointerMove(11, 20, 0);
    ctx.Events.eventPointerUp(11, 20, 0);
    assert.deepStrictEqual(plain(calls), [["down", true, 10, 20, 0], ["move"], ["up"]], "each once, on Events, with its arguments");
    assert.ok(ctx.DLZMOD_rtaAnim().busyAt >= before, "the touch's time taken");
    ctx.DLZMOD_rtaAnim().busyAt = 1000;
    rtaAt(rtaMsg(Array(20).fill(-20)), 1010);
    assert.strictEqual(pg.eq.got.length, 0, "right after a touch: no frame of its own");
    rtaAt(rtaMsg(Array(20).fill(-20)), 1070);
    assert.strictEqual(pg.eq.got.length, 1, "a frame later: frames again");
    ctx.DLZMOD_rtaAnim().later = () => { throw new Error("broken"); };
    assert.doesNotThrow(() => ctx.Events.eventPointerDown(1, 1, 0), "the wrapper never throws into Mackie's handler");
  } finally {
    ctx.Events = saved;
    ctx.DLZMOD_rtaState.touchHooked = false;
  }
});
test("EQ spectrum: a move under a pixel draws no frame but stays in the data, and is drawn once it adds up", () => {
  rtaReset();
  const pg = eqPage();
  ctx.DLZMOD_rtaShown(pg, true);
  ctx.DLZMOD_rtaSync(pg, "m.");
  for (let t = 500; t < 2000; t += 100) rtaAt(rtaMsg(Array(20).fill(-20)), t);
  const n = pg.eq.got.length, a = ctx.DLZMOD_rtaAnim();
  a.drawn = a.shown;
  a.target = a.shown.map((v) => v + 0.6 / 200);   // 0.6 px up: under a pixel
  a.at = 2000;
  ctx.DLZMOD_rtaTick(2000);
  assert.strictEqual(pg.eq.got.length, n, "under a pixel since the last frame: none");
  assert.deepStrictEqual(plain(pg.eq.rtaData), plain(a.shown), "but in the data");
  a.target = a.shown.map((v) => v + 2 / 200);
  a.at = 2100;
  ctx.DLZMOD_rtaTick(2100);
  assert.strictEqual(pg.eq.got.length, n + 1, "a pixel or more: drawn");
});
test("EQ spectrum: touch handlers that cannot be wrapped leave the EQ page working", () => {
  rtaReset();
  const saved = ctx.Events;
  ctx.Events = Object.freeze({ eventPointerDown() {}, eventPointerUp: 1 });
  ctx.DLZMOD_rtaState.touchHooked = false;
  try {
    assert.doesNotThrow(() => ctx.DLZMOD_rtaShown(eqPage(), true));
  } finally {
    ctx.Events = saved;
    ctx.DLZMOD_rtaState.touchHooked = false;
  }
});
test("EQ spectrum: while the screen program is behind, no frames of its own, the picture still moves", () => {
  rtaReset();
  const pg = eqPage();
  ctx.DLZMOD_rtaShown(pg, true);
  ctx.DLZMOD_rtaSync(pg, "m.");
  ctx.wstream = { writableLength: 40000 };
  rtaAt(rtaMsg(Array(20).fill(-20)), 1000);
  assert.strictEqual(pg.eq.got.length, 0, "behind: no frame");
  assert.ok(pg.eq.rtaData && pg.eq.rtaData.length === 128, "but the data moved, for Mackie's next redraw");
  assert.strictEqual(ui.later, 33, "and it checks again");
  ctx.wstream.writableLength = 2000;
  ctx.DLZMOD_rtaTick(1050);
  assert.strictEqual(pg.eq.got.length, 1, "caught up: frames again");
  ctx.wstream = null;
  ctx.DLZMOD_rtaTick(1100);
  assert.strictEqual(pg.eq.got.length, 2, "no pipe (a browser): never behind");
});
test("EQ spectrum: a smooth curve through the bands, never beyond its neighbours", () => {
  const P = (dbs, n) => plain(ctx.DLZMOD_rtaPoints(dbs.map((db) => (240 + 3 * db) / 240), n));
  const dbs = [-40, -20, -50, -10, -30, -30, -45, -12, -50, -35, -40, -20, -50, -10, -30, -30, -45, -12, -50, -35];
  const pts = P(dbs, 200);
  const show = (db) => Math.max(0, Math.min(1, (80 + db) / 80 * 80 / 60 - 20 / 60));
  for (let k = 0; k < 200; k++) {
    const f = 20 * Math.pow(1000, k / 199), x = Math.max(0, Math.min(19, 19 * Math.log(f / 22.4) / Math.log(16000 / 22.4))), j = Math.min(18, Math.floor(x));
    const lo = Math.min(show(dbs[j]), show(dbs[j + 1])) - 1e-9, hi = Math.max(show(dbs[j]), show(dbs[j + 1])) + 1e-9;
    assert.ok(pts[k] >= lo && pts[k] <= hi, `point ${k} (${Math.round(f)} Hz) between its bands`);
  }
});
test("EQ spectrum: an error in it never reaches Mackie's meters (same parseVuData call)", () => {
  rtaReset();
  const pg = eqPage();
  pg.eq.update = () => {
    throw new Error("broken widget");
  };
  ctx.DLZMOD_rtaShown(pg, true);
  ctx.DLZMOD_rtaSync(pg, "m.");
  assert.doesNotThrow(() => ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-20))));
  assert.doesNotThrow(() => ctx.DLZMOD_rtaTick(), "nor the animation's timer");
  assert.doesNotThrow(() => ctx.DLZMOD_rtaVu({ "dlzmod.rta": "not base64!" }));
});
test("EQ spectrum: in the meters' colour of the look on screen, stronger with High contrast", () => {
  rtaReset();
  const saved = ctx.DLZMOD_themeState.look;
  try {
    ctx.DLZMOD_themeState.look = undefined;
    assert.strictEqual(ctx.DLZMOD_rtaColor(), "rgba(156, 204, 86, 0.85)", "Mackie's look");
    ctx.DLZMOD_themeState.look = { colors: { green: "#3ab0e0" } };
    const pg = eqPage();
    ctx.DLZMOD_rtaShown(pg, true);
    ctx.DLZMOD_rtaSync(pg, "i.0.");
    ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-20)), 1000);
    assert.strictEqual(pg.eq.rtaStrokeColor, "rgba(58, 176, 224, 0.85)", "the owner's colour");
    settings({ "dlzmod.rta": 1, "dlzmod.theme": 1 });
    ctx.DLZMOD_rtaVu(rtaMsg(Array(20).fill(-20)), 2000);
    assert.strictEqual(pg.eq.rtaStrokeColor, "rgba(58, 176, 224, 1)", "High contrast, at the next message");
  } finally {
    ctx.DLZMOD_themeState.look = saved;
  }
});
test("EQ spectrum: the bands as the curve's points, -60 dBFS at the bottom, nothing for silence", () => {
  const P = (dbs, n) => plain(ctx.DLZMOD_rtaPoints(dbs.map((db) => (240 + 3 * db) / 240), n));
  assert.strictEqual(P(Array(20).fill(-80)), null, "silence");
  assert.strictEqual(P(Array(20).fill(-61)), null, "everything below the bottom");
  assert.strictEqual(ctx.DLZMOD_rtaPoints([0.5, 0.5]), null, "too few bands");
  const flat = P(Array(20).fill(-30));
  assert.strictEqual(flat.length, 64);
  assert.ok(flat.every((v) => Math.abs(v - 0.5) < 1e-9), "-30 dBFS: halfway up, everywhere");
  const top = P(Array(20).fill(6));
  assert.ok(top.every((v) => v === 1), "over 0 dBFS: at the top");
  // one loud band at 1 kHz: the peak where 1 kHz is on the curve's 20 Hz - 20 kHz log scale
  const dbs = Array(20).fill(-60);
  dbs[11] = 0;
  const pts = P(dbs, 101);
  const peak = pts.indexOf(Math.max(...pts));
  const f = 20 * Math.pow(1000, peak / 100);
  assert.ok(f > 900 && f < 1150, "the peak at " + Math.round(f) + " Hz");
  assert.strictEqual(pts[0], 0, "20 Hz: the lowest band's level");
  // the ends take the outer bands
  const ends = P([-12, ...Array(18).fill(-60), -24], 64);
  assert.ok(Math.abs(ends[0] - 0.8) < 1e-9 && Math.abs(ends[63] - 0.6) < 1e-9, JSON.stringify([ends[0], ends[63]]));
});
