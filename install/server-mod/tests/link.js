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
  assert.ok(src.includes("DLZMOD_ctlRemap(e,t);DLZMOD_linkMirror(e,t);for(const[a,i]of Object.entries(e))"));
});

test("link: off in Mackie's defaults", () => {
  const e = { "i.0.phantom": 0 };
  ctx.DLZMOD_linkDefaults(e);
  assert.deepStrictEqual(e, { "i.0.phantom": 0, "dlzmod.link.0": 0, "dlzmod.link.1": 0 });
});
