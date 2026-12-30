// Tests for dlzmod-server-defaults.js: keys a snapshot or an older state lacks
const assert = require("assert");
const { test, ctx, plain, INSTALL } = require("./harness");

test("eq band 4: a snapshot without it means the band flat, per channel", () => {
  const snap = { "i.0.eq.b1.gain": 2, "m.eq.b1.gain": 1, "s.eq.b1.gain": 0, "s.eq.b4.gain": 6, "i.0.mix": 1, "x.eq.b1.gain": 3 };
  ctx.DLZMOD_snapEq(snap);
  assert.strictEqual(snap["i.0.eq.b4.gain"], 0);
  assert.strictEqual(snap["m.eq.b4.gain"], 0);
  assert.strictEqual(snap["s.eq.b4.gain"], 6, "a snapshot with band 4 keeps it");
  assert.strictEqual(Object.keys(snap).length, 8, "nothing else is added");
});

test("headphones: a snapshot without Hear Solo means stock's solo, on headphone 1 only (#60)", () => {
  const snap = { "a.0.send2usb": 0, "a.1.send2usb": 1, "a.2.send2usb": 0, "a.2.dlzmodSolo": 1 };
  ctx.DLZMOD_snapEq(snap);
  assert.strictEqual(snap["a.0.dlzmodSolo"], 1);
  assert.strictEqual(snap["a.1.dlzmodSolo"], 0);
  assert.strictEqual(snap["a.2.dlzmodSolo"], 1, "a snapshot with it keeps it");
  assert.strictEqual(Object.keys(snap).length, 6, "nothing else is added");
});

test("sources: a snapshot without a strip's own source takes its src, as Mackie's; the pads their pads only (#24)", () => {
  const snap = { "p.0.src": 1, "p.1.src": 0, "p.1.dlzmodSrc": 5, "v.1.src": 2, "i.0.src": 0, "s.pan": 0.5, "i.0.pan": 0.5 };
  ctx.DLZMOD_snapEq(snap);
  assert.strictEqual(snap["p.0.dlzmodSrc"], -1);
  assert.strictEqual(snap["v.1.dlzmodSrc"], -1);
  assert.strictEqual(snap["s.dlzmodSrc"], -1, "the pads: the pads only");
  assert.strictEqual(snap["s.dlzmodPads"], 1, "Keep Pads on");
  assert.strictEqual(snap["p.1.dlzmodSrc"], 5, "a snapshot with it keeps it");
  assert.strictEqual(snap["p.0.src"], 1, "src as it was");
  assert.strictEqual(snap["s.mute"], 0, "the pads not muted (#276)");
  assert.strictEqual(Object.keys(snap).length, 12, "nothing else is added (not for a mic)");
  const kept = { "s.pan": 0.5, "s.dlzmodSrc": 2, "s.mute": 1 };
  ctx.DLZMOD_snapEq(kept);
  assert.strictEqual(kept["s.dlzmodSrc"], 2, "the pads' source in a new snapshot kept");
  assert.strictEqual(kept["s.mute"], 1, "the pads' mute in a new snapshot kept");
});

test("ducking: its settings in Mackie's defaults are stock's ducking (#18)", () => {
  const e = { "settings.rec.autoDucking": 0, "settings.rec.onetap": 0 };
  ctx.DLZMOD_duckDefaults(e);
  assert.strictEqual(e["settings.rec.autoDucking"], 0, "Mackie's keys left as they were");
  assert.strictEqual(e["dlzmod.duck.depth"], 0.6, "-15 dB");
  assert.strictEqual(e["dlzmod.duck.threshold"], 0.5, "-25 dB");
  assert.strictEqual(e["dlzmod.duck.speed"], 1, "stock's times");
  assert.deepStrictEqual([0, 1, 2, 3].map((i) => e[`dlzmod.duck.src.${i}`]), [1, 0, 0, 0], "mic 1 the trigger");
  const on = Object.keys(e).filter((k) => k.startsWith("dlzmod.duck.on."));
  assert.strictEqual(on.length, 10, "both models' strips");
  assert.ok(on.every((k) => e[k] === 1), "every strip ducked (a triggering mic is not, in the graph)");
});

test("snapshots: what goes on at the moment is neither loaded nor saved; settings are", () => {
  const all = { "dlzmod.sleep": 1, "dlzmod.rta": 4, "dlzmod.updateSeen": "v1", "dlzmod.sleepAfter": 10, "m.fader": 0.5 };
  const loaded = { ...all };
  ctx.DLZMOD_snapEq(loaded);
  assert.deepStrictEqual(loaded, { "dlzmod.sleepAfter": 10, "m.fader": 0.5 });
  // Mackie's own code around it: the state is copied, thinned out and written
  const src = require("fs").readFileSync(require("path").join(INSTALL, "patch.py"), "utf8");
  const save = /'(let t=Object\.assign\(\{\},dt\);DLZMOD_snapMoment\(t\);)/.exec(src);
  assert.ok(save, "patched into SNAP_SAVE");
  const out = require("vm").runInNewContext(save[1] + "t", { dt: all, DLZMOD_snapMoment: ctx.DLZMOD_snapMoment });
  assert.deepStrictEqual(plain(out), loaded);
  assert.strictEqual(all["dlzmod.sleep"], 1, "the state itself keeps it");
});
