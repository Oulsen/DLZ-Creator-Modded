// Tests for dlzmod-server-link.js: two mics as one stereo pair
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { ctx, plain, test, tick, INSTALL } = require("./harness");

// a hub with a state, its two kinds of connection and what each was sent; say() runs a message
// through the link as la() does and then stores it
function linkHub(state = {}, lite = true) {
  ctx.DLZMOD_linkTold = undefined;
  const data = Object.assign({ "i.0.mix": -10, "i.1.mix": -30, "i.0.mute": 0, "i.1.mute": 0, "i.0.solo": 0,
    "i.1.solo": 0, "dlzmod.link.0": 1, "dlzmod.link.1": 0 }, state);
  const conn = (sio) => {
    const c = { got: [], cast: [], send: (m) => c.got.push(plain(m)), broadcast: (e, m) => c.cast.push(plain(m)) };
    c.send.dlzmodLocal = true;
    c.send.dlzmodSio = sio;
    return c;
  };
  const hub = { data, get: (k) => data[k], fader: conn(true), screen: conn(false) };
  ctx.DLZMOD_ctlFader = hub.fader;
  hub.say = (msg, from) => {
    ctx.DLZMOD_linkMirror(msg, from, hub.get, lite);
    Object.assign(data, msg);
    return plain(msg);
  };
  return hub;
}

test("link: the first mic's knob sets both levels, the second one's does nothing and says so", async () => {
  const hub = linkHub();
  assert.deepStrictEqual(hub.say({ "i.0.mix": -5 }, hub.fader), { "i.0.mix": -5, "i.1.mix": -5 });
  assert.deepStrictEqual(hub.say({ "i.1.mix": -60 }, hub.fader), {}, "taken out: neither stored nor passed on");
  hub.say({ "i.1.mix": -61 }, hub.fader);
  assert.deepStrictEqual(hub.fader.cast, [{ cmd: "DLZMOD_LINK", id: 0, data: { pair: 0 } }], "once for a turn");
  await tick(5);
  assert.deepStrictEqual(hub.fader.got, [], "a level is not echoed to the control surface");
});

test("link: the icon's message at most four times a second", () => {
  const hub = linkHub();
  for (const t of [1000, 1100, 1249, 1250, 1400, 1500]) ctx.DLZMOD_linkTell(hub.fader, 0, () => t);
  assert.strictEqual(hub.fader.cast.length, 3);
});

test("link: mute and solo from either mic's button, and either fader on a screen, go to both", async () => {
  const hub = linkHub();
  assert.deepStrictEqual(hub.say({ "i.1.mute": 1 }, hub.fader), { "i.1.mute": 1, "i.0.mute": 1 });
  assert.deepStrictEqual(hub.say({ "i.0.solo": 1 }, hub.fader), { "i.0.solo": 1, "i.1.solo": 1 });
  assert.deepStrictEqual(hub.say({ "i.1.mix": -3 }, hub.screen), { "i.1.mix": -3, "i.0.mix": -3 });
  assert.deepStrictEqual(hub.say({ "i.0.mix": 1, "i.1.mix": 2 }, hub.screen), { "i.0.mix": 1, "i.1.mix": 1 },
    "both at once: the first mic's");
  await tick(5);
  assert.deepStrictEqual(hub.fader.got, [{ "i.0.mute": 1 }, { "i.1.solo": 1 }], "the other button's LED");
  assert.deepStrictEqual(hub.screen.got, [{ "i.0.mix": -3 }, { "i.1.mix": 1 }], "the sender gets what was added");
});

test("link: gain, pan and the other channels stay their own; not linked, nothing changes", () => {
  const hub = linkHub();
  for (const msg of [{ "i.0.gain": 30 }, { "i.1.pan": 1 }, { "p.0.mix": -5 }, { "i.0.aux.0.mix": -5 }]) {
    assert.deepStrictEqual(hub.say(Object.assign({}, msg), hub.screen), msg);
  }
  const off = linkHub({ "dlzmod.link.0": 0 });
  assert.deepStrictEqual(off.say({ "i.1.mix": -50 }, off.fader), { "i.1.mix": -50 });
  assert.deepStrictEqual(off.say({ "i.0.mute": 1 }, off.fader), { "i.0.mute": 1 });
});

test("link: linking gives the second mic the first one's level and never opens a muted mic", async () => {
  const hub = linkHub({ "dlzmod.link.0": 0, "i.1.mute": 1, "i.0.solo": 1, "i.1.solo": 1 });
  assert.deepStrictEqual(hub.say({ "dlzmod.link.0": 1 }, hub.screen),
    { "dlzmod.link.0": 1, "i.1.mix": -10, "i.0.mute": 1 }, "solo is on both already: not pressed again");
  await tick(5);
  assert.deepStrictEqual(hub.screen.got, [{ "i.1.mix": -10, "i.0.mute": 1 }]);
  assert.deepStrictEqual(hub.say({ "dlzmod.link.0": 1 }, hub.screen), { "dlzmod.link.0": 1 }, "linked already");
  assert.deepStrictEqual(hub.say({ "dlzmod.link.0": 0 }, hub.screen), { "dlzmod.link.0": 0 }, "unlinking moves nothing");
  assert.deepStrictEqual(hub.say({ "i.1.mix": -40 }, hub.fader), { "i.1.mix": -40 }, "its own knob again");
});

test("link: mics 3+4 are a pair on the full-size only", () => {
  const full = linkHub({ "dlzmod.link.0": 0, "dlzmod.link.1": 1, "i.2.mix": 0, "i.3.mix": 0 }, false);
  assert.deepStrictEqual(full.say({ "i.2.mix": -7 }, full.fader), { "i.2.mix": -7, "i.3.mix": -7 });
  assert.deepStrictEqual(full.say({ "i.3.mix": -70 }, full.fader), {});
  assert.deepStrictEqual(full.fader.cast.map((m) => m.data.pair), [1]);
  assert.deepStrictEqual(full.say({ "i.0.mix": -7 }, full.fader), { "i.0.mix": -7 }, "1+2 not linked");
  const xs = linkHub({ "dlzmod.link.0": 0, "dlzmod.link.1": 1 });
  assert.deepStrictEqual(xs.say({ "i.2.mix": -7 }, xs.screen), { "i.2.mix": -7 }, "no such pair on the XS");
});

test("link: with no knob or fader on the first mic, the second one's moves the pair", () => {
  const hub = linkHub({ "dlzmod.controls": "i.0=m" });
  assert.deepStrictEqual(hub.say({ "i.1.mix": -8 }, hub.fader), { "i.1.mix": -8, "i.0.mix": -8 });
  const swapped = linkHub({ "dlzmod.controls": "i.0=i.1,i.1=i.0" });
  assert.deepStrictEqual(swapped.say({ "i.1.mix": -8 }, swapped.fader), {}, "the first mic has a knob elsewhere");
});

test("link: an error or a gone connection leaves stock's message as it is", async () => {
  const msg = { "i.0.mix": -5 };
  ctx.DLZMOD_linkMirror(msg, {}, () => {
    throw new Error("state");
  }, true);
  assert.deepStrictEqual(msg, { "i.0.mix": -5 });
  ctx.DLZMOD_linkMirror(null, {}, () => 1, true);
  ctx.DLZMOD_linkBack(null, { a: 1 });
  ctx.DLZMOD_linkBack({ send: () => {
    throw new Error("closed");
  } }, { a: 1 });
  await tick(5);
});

// stock's own mute bookkeeping (la() and the pads' Mute action): every mute message flips "pressed" for its
// mic, whatever the value, and is stored as sent; a pad holds its mics and opens those only it muted
function muteHub(state) {
  const hub = linkHub(state), pressed = {}, holds = {};
  let list = "";
  const set = (n, v) => (hub.data[`i.${n}.mute`] = v);
  hub.press = (msg, from) => {
    ctx.DLZMOD_linkMirror(msg, from, hub.get, true);
    for (const [k, v] of Object.entries(msg)) {
      const m = /^i\.(\d)\.mute$/.exec(k);
      if (m) pressed[m[1]] = !pressed[m[1]];
      hub.data[k] = v;
    }
  };
  hub.padOn = (sources) => {
    list = ctx.DLZMOD_linkPadMute(sources, hub.get, true);
    for (const d of list) {
      if (!holds[d - 1] && !pressed[d - 1]) set(d - 1, 1);
      holds[d - 1] = (holds[d - 1] || 0) + 1;
      hub.data[`i.${d - 1}.lock`] = 1;
    }
  };
  hub.padOff = () => {
    for (const d of list) {
      if (--holds[d - 1]) continue;
      hub.data[`i.${d - 1}.lock`] = 0;
      if (!pressed[d - 1]) set(d - 1, 0);
    }
  };
  hub.mutes = () => [hub.data["i.0.mute"], hub.data["i.1.mute"]];
  return hub;
}

test("link: linking while a Mute pad is on leaves that mute to the pad, and later pads mute both mics", () => {
  const hub = muteHub({ "dlzmod.link.0": 0 });
  hub.padOn("1");
  hub.press({ "dlzmod.link.0": 1 }, hub.screen);
  assert.deepStrictEqual(hub.mutes(), [1, 0], "no press for the other mic");
  hub.padOff();
  assert.deepStrictEqual(hub.mutes(), [0, 0], "the same again once the pad lets go");
  hub.press({ "i.1.mute": 1 }, hub.fader);
  hub.press({ "i.0.mute": 0 }, hub.fader);
  hub.padOn("1");
  assert.deepStrictEqual(hub.mutes(), [1, 1], "no mic stays open under a Mute pad");
  hub.padOff();
  assert.deepStrictEqual(hub.mutes(), [0, 0]);
});

test("link: both mute buttons pressed at once stay muted, also after a Mute pad", async () => {
  const hub = muteHub();
  hub.press({ "i.0.mute": 1 }, hub.fader);
  hub.press({ "i.1.mute": 1 }, hub.fader);
  assert.deepStrictEqual(hub.mutes(), [1, 1]);
  await tick(5);
  assert.deepStrictEqual(hub.fader.got, [{ "i.1.mute": 1 }, { "i.1.mute": 1 }], "its LED told again, not counted");
  hub.padOn("1");
  hub.padOff();
  assert.deepStrictEqual(hub.mutes(), [1, 1], "muted by hand: the pad does not open them");
});

test("link: a mute puts a pair that got out of step together again", () => {
  const hub = muteHub();
  hub.press({ "i.0.mute": 1 }, hub.fader);
  hub.data["i.1.mute"] = 0;
  assert.deepStrictEqual(hub.say({ "i.0.mute": 1 }, hub.fader), { "i.1.mute": 1 });
  assert.deepStrictEqual(hub.say({ "i.0.mute": 0, "i.1.mute": 1 }, hub.screen), { "i.0.mute": 0, "i.1.mute": 0 },
    "both in one message: the first mic's");
});

test("link: the colour strip under the second mic's idle control is dark, its mute and solo still show", async () => {
  const hub = linkHub({ "dlzmod.link.0": 0, "i.0.colorhex": "#f0582a", "i.1.colorhex": "#1ba9d5", "i.1.mute": 1 });
  const leds = async (msg, conn, lite = true) => {
    hub.fader.got.length = 0;
    Object.assign(hub.data, msg);
    ctx.DLZMOD_ctlLeds(msg, conn, hub.get, lite);
    await tick(5);
    return Object.assign({}, ...hub.fader.got);
  };
  try {
    const on = await leds({ "dlzmod.link.0": 1 });
    assert.deepStrictEqual([on["i.0.colorhex"], on["i.1.colorhex"], on["i.1.mute"]], ["#f0582a", "#000000", 1]);
    assert.strictEqual((await leds({ "i.1.colorhex": "#85cca9" }))["i.1.colorhex"], "#000000", "a new colour stays dark");
    assert.ok(!("i.0.colorhex" in (await leds({ "i.0.colorhex": "#85cca9" }))), "the first mic's is stock's own");
    assert.strictEqual((await leds({ btStatus: 0 }, hub.fader))["i.1.colorhex"], "#000000", "faderlink back");
    assert.strictEqual(ctx.DLZMOD_sleepWakeLeds(hub.get, true)["i.1.colorhex"], "#000000", "awake again");
    const moved = await leds({ "dlzmod.controls": "i.0=m" });
    assert.strictEqual(moved["i.1.colorhex"], "#85cca9", "the second mic's knob moves the pair: lit");
    hub.data["dlzmod.controls"] = "";
    assert.strictEqual((await leds({ "dlzmod.link.0": 0 }))["i.1.colorhex"], "#85cca9", "unlinked: its colour again");
    assert.deepStrictEqual(await leds({ "i.1.colorhex": "#1ba9d5" }), {}, "nothing linked: stock's own");
    const full = await leds({ "dlzmod.link.1": 1, "i.3.colorhex": "#1ba9d5" }, undefined, false);
    assert.strictEqual(full["i.3.colorhex"], "#000000", "mics 3+4 on the full-size");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

test("link: a pad that mutes one mic of a linked pair mutes both", () => {
  const get = (on) => (k) => on.includes(k);
  const pad = (s, on, lite) => ctx.DLZMOD_linkPadMute(s, get(on), lite);
  assert.strictEqual(pad("1", ["dlzmod.link.0"], true), "12");
  assert.strictEqual(pad("253", ["dlzmod.link.0"], true), "2531");
  assert.strictEqual(pad("12", ["dlzmod.link.0"], true), "12", "both already");
  assert.strictEqual(pad("35", ["dlzmod.link.0"], true), "35", "neither: 3 is a stereo strip on the XS");
  assert.strictEqual(pad("3", ["dlzmod.link.1"], true), "3");
  assert.strictEqual(pad("4", ["dlzmod.link.1"], false), "43");
  assert.strictEqual(pad("1", [], true), "1");
  assert.strictEqual(pad(undefined, ["dlzmod.link.0"], true), undefined);
});

test("link: snapshots: an older one unlinks, one with the link has no levels and gets the first mic's", () => {
  const get = (k) => ({ "i.0.mix": -12, "i.2.mix": -3 })[k];
  const old = { "i.0.phantom": 1, "i.2.phantom": 0 };
  ctx.DLZMOD_linkSnap(old, get, false);
  assert.deepStrictEqual(old, { "i.0.phantom": 1, "i.2.phantom": 0, "dlzmod.link.0": 0, "dlzmod.link.1": 0 });
  const linked = { "i.0.phantom": 1, "dlzmod.link.0": 1, "dlzmod.link.1": 0 };
  ctx.DLZMOD_linkSnap(linked, get, false);
  assert.strictEqual(linked["i.1.mix"], -12);
  assert.ok(!("i.3.mix" in linked), "3+4 not linked");
  const other = { "p.0.src": 1 };
  ctx.DLZMOD_linkSnap(other, get, true);
  assert.deepStrictEqual(other, { "p.0.src": 1 }, "a file without the mics: nothing added");
});

test("link: patch.py mirrors a message after the remap and before stock's key loop", () => {
  const src = fs.readFileSync(path.join(INSTALL, "patch.py"), "utf8");
  assert.ok(src.includes("DLZMOD_ctlRemap(e,t);DLZMOD_linkMirror(e,t);DLZMOD_hpUsbSwap(e,t);for(const[a,i]of Object.entries(e))"));
});

test("link: off in Mackie's defaults", () => {
  const e = { "i.0.phantom": 0 };
  ctx.DLZMOD_linkDefaults(e);
  assert.deepStrictEqual(e, { "i.0.phantom": 0, "dlzmod.link.0": 0, "dlzmod.link.1": 0 });
});
