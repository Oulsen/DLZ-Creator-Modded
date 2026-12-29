// Tests for dlzmod-server-controls.js: Knobs / Faders, the LEDs that follow them
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { ctx, plain, test, tick, noButton, INSTALL } = require("./harness");

// a knob on its stand-in (#238): a hub with K.N.key set, what the screen gets, what faderlink is sent
function knobHub(keys = { "K.0.key": "a.0.pan" }) {
  ctx.DLZMOD_knobCatchState = null;
  const hub = { send: { dlzmodLocal: true }, sent: [], broadcast: (e, m) => hub.sent.push(plain(m)) };
  hub.resets = [];
  hub.get = (k) => keys[k];
  hub.set = (k, v) => hub.resets.push([k, v]);
  hub.turn = (k, v) => ctx.DLZMOD_knobCatch(k, v, hub, hub.get, hub.set);
  hub.steps = () => hub.sent.map((m) => m.data.steps);
  return hub;
}

test("knob stand-in: a change becomes steps for the screen and stays out of the hub", () => {
  const hub = knobHub();
  assert.strictEqual(hub.turn("a.0.pan", 0.5125), true);
  assert.deepStrictEqual(hub.sent, [{ cmd: "DLZMOD_KNOB", id: 0, data: { knob: 0, steps: 1 } }]);
  assert.strictEqual(hub.turn("a.0.pan", 0.5625), true);
  assert.deepStrictEqual(hub.steps(), [1, 4], "from the value before, one click can be several steps");
  assert.strictEqual(hub.turn("a.0.pan", 0.525), true);
  assert.deepStrictEqual(hub.steps(), [1, 4, -3], "back again");
  assert.strictEqual(hub.turn("a.0.pan", 0.525), true);
  assert.strictEqual(hub.sent.length, 3, "no move, no message");
  assert.deepStrictEqual(hub.resets, []);
});

test("knob stand-in: ordinary key when the knob is not on it, not from the mixer or no number", () => {
  const hub = knobHub({ "K.0.key": "a.0.mix", "K.1.key": "a.1.pan" });
  assert.strictEqual(hub.turn("a.0.pan", 0.6), false, "knob 1 is on Mackie's key");
  assert.strictEqual(hub.turn("f.0.pan", 0.6), false, "knob 3 has no stand-in");
  assert.strictEqual(hub.turn("i.0.pan", 0.6), false, "not a stand-in");
  assert.strictEqual(hub.turn("a.1.pan", "0.6"), false);
  hub.send.dlzmodLocal = false;
  assert.strictEqual(hub.turn("a.1.pan", 0.6), false, "another device");
  assert.deepStrictEqual(hub.sent, []);
});

test("knob stand-in: each knob has its own key and place", () => {
  const hub = knobHub({ "K.0.key": "a.0.pan", "K.1.key": "a.1.pan", "K.2.key": "f.0.pan", "K.3.key": "f.1.pan" });
  ["a.0.pan", "a.1.pan", "f.0.pan", "f.1.pan"].forEach((k, n) => hub.turn(k, 0.5 + (n + 1) * 0.0125));
  assert.deepStrictEqual(hub.sent.map((m) => [m.data.knob, m.data.steps]), [[0, 1], [1, 2], [2, 3], [3, 4]]);
  hub.turn("a.0.pan", 0.525);
  assert.deepStrictEqual(plain(hub.sent[4].data), { knob: 0, steps: 1 }, "knob 1 counts from its own value");
});

test("knob stand-in: a page taking the knob puts faderlink's copy on the middle", () => {
  const hub = knobHub({ "K.0.key": "a.0.mix" });
  assert.strictEqual(hub.turn("K.0.key", "a.0.pan"), false, "K.N.key itself goes on");
  assert.deepStrictEqual(hub.resets, [["a.0.pan", 0.5]]);
  assert.strictEqual(hub.turn("K.1.key", "a.0.pan"), false, "another knob's key");
  assert.strictEqual(hub.turn("K.0.key", "i.0.pan"), false);
  assert.strictEqual(hub.resets.length, 1);
  const on = knobHub();
  on.turn("a.0.pan", 0.6);
  on.turn("K.0.key", "a.0.pan");
  assert.deepStrictEqual(on.resets, [], "the same panel set again: nothing moves under a turn");
  assert.strictEqual(on.turn("a.0.pan", 0.6125), true);
  assert.deepStrictEqual(on.steps(), [8, 1]);
});

test("knob stand-in: near an end it goes back to the middle, a change on its way still counts once", () => {
  const hub = knobHub();
  hub.turn("a.0.pan", 0.7625);   // 21 steps: past a quarter
  assert.deepStrictEqual(hub.resets, [["a.0.pan", 0.5]]);
  hub.turn("a.0.pan", 0.775);    // sent before faderlink had the reset
  assert.deepStrictEqual(hub.steps(), [21, 1], "from the old place, not 22 from the middle");
  assert.strictEqual(hub.resets.length, 1, "one reset is on its way");
  hub.turn("a.0.pan", 0.5125);   // the reset arrived
  assert.deepStrictEqual(hub.steps(), [21, 1, 1]);
  hub.turn("a.0.pan", 0.525);
  assert.deepStrictEqual(hub.steps(), [21, 1, 1, 1]);
  const down = knobHub();
  down.turn("a.0.pan", 0.2375);
  assert.deepStrictEqual(down.resets, [["a.0.pan", 0.5]]);
  assert.deepStrictEqual(down.steps(), [-21]);
});

test("knob stand-in: a long turn adds up exactly and never reaches an end", () => {
  const hub = knobHub();
  let copy = 0.5;
  hub.set = (k, v) => (copy = v);
  for (let i = 0; i < 400; i++) {
    copy = Math.min(1, copy + 3 * 0.0125);
    hub.turn("a.0.pan", Number(copy.toFixed(6)));   // faderlink's %f
    assert.ok(copy < 1, "reached the end at turn " + i);
  }
  assert.strictEqual(hub.steps().reduce((a, b) => a + b, 0), 1200);
});

test("knob stand-in: a jump no turn makes moves nothing", () => {
  const hub = knobHub();
  assert.strictEqual(hub.turn("a.0.pan", 0.95), true);
  assert.deepStrictEqual(hub.sent, []);
  assert.deepStrictEqual(hub.resets, [["a.0.pan", 0.5]]);
  hub.turn("a.0.pan", 0.5125);
  assert.deepStrictEqual(hub.steps(), [1]);
});

// #23: a level from faderlink goes to the channel its knob (XS) or fader (full-size) is set to
test("controls: patch.py remaps a message before stock's key loop, on socket.io connections only", () => {
  const src = fs.readFileSync(path.join(INSTALL, "patch.py"), "utf8");
  assert.ok(/"DLZMOD_sleepKeys\(e,t\);DLZMOD_ctlRemap\(e,t\);DLZMOD_linkMirror\(e,t\);DLZMOD_hpUsbSwap\(e,t\);for\(const\[a,i\]of Object\.entries\(e\)\)/.test(src), "before the loop");
  assert.ok(src.includes("t.send.dlzmodSio=!0;"), "socket.io connections stamped");
});
test("controls: a knob or fader moves its level to the chosen channel, both models", () => {
  const sio = () => {};
  sio.dlzmodLocal = true;
  sio.dlzmodSio = true;
  const remap = (msg, raw, lite, send = sio) => {
    ctx.DLZMOD_ctlRemap(msg, { send }, (k) => (k === "dlzmod.controls" ? raw : undefined), lite);
    return plain(msg);
  };
  assert.deepStrictEqual(remap({ "s.mix": -10 }, "", 1), { "s.mix": -10 }, "stock: as it came");
  assert.deepStrictEqual(remap({ "s.mix": -10, "i.0.mute": 1 }, "s=m", 1), { "i.0.mute": 1, "m.mix": -10 });
  assert.deepStrictEqual(remap({ "i.0.mix": -5, "s.mix": -20 }, "i.0=s,s=i.0", 1), { "s.mix": -5, "i.0.mix": -20 },
    "a swap in one message: neither overwrites the other");
  assert.deepStrictEqual(remap({ "s.mix": -10 }, "s=m,m=s", 0), { "m.mix": -10 }, "full-size: samples fader on LR");
  assert.deepStrictEqual(remap({ "m.mix": -3 }, "s=m,m=s", 0), { "s.mix": -3 });
  assert.deepStrictEqual(remap({ "v.0.mix": -10 }, "s=v.0", 1), { "v.0.mix": -10 }, "only a control's stock channel");
  assert.deepStrictEqual(remap({ "s.mix": -10 }, "s=v.0", 0), { "s.mix": -10 }, "no virtual strips on the full-size");
  assert.deepStrictEqual(remap({ "s.mix": -10 }, "i.0=s", 1), { "s.mix": -10 }, "two on one: stock");
  // the screen (TCP), a phone, a socket.io connection from elsewhere: as they came
  const screen = () => {};
  screen.dlzmodLocal = true;
  const far = () => {};
  far.dlzmodSio = true;
  for (const send of [screen, far, () => {}]) {
    assert.deepStrictEqual(remap({ "s.mix": -10 }, "s=m", 1, send), { "s.mix": -10 });
  }
  ctx.DLZMOD_ctlRemap(null, { send: sio });
  ctx.DLZMOD_ctlRemap({ "s.mix": 1 }, null);
});

test("controls: mute and solo go with the knob; one the channel does not have does nothing, its LED put back", async () => {
  const sent = [];
  const sio = () => {};
  sio.dlzmodLocal = true;
  sio.dlzmodSio = true;
  const state = { "dlzmod.controls": "s=m,i.0=v.0,v.0=i.0", "m.mute": 1 };
  const get = (k) => state[k];
  ctx.DLZMOD_ctlFader = { send: (m) => sent.push(plain(m)) };
  try {
    const msg = { "i.0.mute": 1, "i.0.solo": 0, "s.solo": 1, "i.1.mute": 0 };
    ctx.DLZMOD_ctlRemap(msg, { send: sio }, get, 1);
    assert.deepStrictEqual(plain(msg), { "i.1.mute": 0, "v.0.mute": 1, "v.0.solo": 0 }, "LR has no solo: dropped");
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(sent, [{ "s.solo": 0 }], "the knob's solo LED back to LR's (none)");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

test("controls: a knob or fader on the pads mutes them, its LED shows their mute (#276)", async () => {
  const sent = [];
  const sio = () => {};
  sio.dlzmodLocal = true;
  sio.dlzmodSio = true;
  const state = { "dlzmod.controls": "i.0=s,s=i.0", "s.mute": 1 };
  const get = (k) => state[k];
  ctx.DLZMOD_ctlFader = { send: (m) => sent.push(plain(m)) };
  try {
    const msg = { "i.0.mute": 0 };
    ctx.DLZMOD_ctlRemap(msg, { send: sio }, get, 0);
    assert.deepStrictEqual(plain(msg), { "s.mute": 0 }, "fader 1 on the pads: their mute");
    assert.strictEqual(ctx.DLZMOD_ctlLedOf("s", "mute", get), 1, "its LED: the pads' mute");
    assert.strictEqual(ctx.DLZMOD_ctlLedOf("m", "solo", get), 0, "LR's solo still none");
    const src = fs.readFileSync(path.join(INSTALL, "patch.py"), "utf8");
    assert.ok(src.includes(`'if("m.solo"!=a){'`), "the hub keeps s.mute, refuses only m.solo");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

test("controls: the LEDs under a knob show its channel, only on faderlink's connection", async () => {
  const sent = [];
  const tick = () => new Promise((r) => setImmediate(r));
  const sio = () => {};
  sio.dlzmodLocal = true;
  sio.dlzmodSio = true;
  const fader = { send: (m) => sent.push(plain(m)) };
  fader.send.dlzmodLocal = true;
  fader.send.dlzmodSio = true;
  const state = { "dlzmod.controls": "s=m", "m.mute": 1, "s.mute": 0, "s.colorhex": "#a276b3", "i.0.mute": 1 };
  const get = (k) => state[k];
  const leds = (msg, conn) => ctx.DLZMOD_ctlLeds(msg, conn, get, 1);
  ctx.DLZMOD_ctlFader = null;
  try {
    leds({ "m.mute": 1 });
    leds({ btStatus: 1, bt: 0 }, { send: () => {} });   // the screen or a phone: not faderlink
    const far = { send: () => {} };
    far.send.dlzmodSio = true;
    leds({ btStatus: 1, bt: 0 }, far);
    await tick();
    assert.strictEqual(ctx.DLZMOD_ctlFader, null, "no faderlink yet: nothing sent");
    leds({ btStatus: 1, bt: 0 }, fader);
    await tick();
    assert.deepStrictEqual(noButton(sent), [{ "s.mute": 1, "s.solo": 0, "s.colorhex": "#c2c2c2" }],
      "faderlink connects: knob 5's LEDs show LR (no solo, no colour of its own)");
    sent.length = 0;
    leds({ "m.mute": 0 });
    leds({ "s.colorhex": "#a276b3" });   // Samples' own change would overwrite it
    leds({ "i.0.mute": 1, recTime: 3 });   // knob 1 on its own channel: stock's message is right
    await tick();
    assert.deepStrictEqual(sent, [{ "s.mute": 1 }, { "s.colorhex": "#c2c2c2" }]);
    sent.length = 0;
    state["dlzmod.controls"] = "";
    leds({ "dlzmod.controls": "" });
    await tick();
    assert.strictEqual(Object.keys(sent[0]).length, 15, "back to stock: every LED its own channel again");
    assert.strictEqual(sent[0]["s.colorhex"], "#a276b3");
    assert.strictEqual(sent[0]["i.0.mute"], 1);
    sent.length = 0;
    leds({ btStatus: 1, bt: 0 }, fader);
    await tick();
    assert.deepStrictEqual(noButton(sent), [], "stock: nothing extra when faderlink connects");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

test("controls: with no knob or fader moved, a message's keys are not looked at; a new choice counts at once (#285)", async () => {
  const sent = [];
  const fader = { send: (m) => sent.push(plain(m)) };
  fader.send.dlzmodLocal = true;
  fader.send.dlzmodSio = true;
  const state = { "dlzmod.controls": "", "m.mute": 1, "s.mute": 0 };
  const get = (k) => state[k];
  // a message that counts how often its keys are listed
  let listed = 0;
  const counted = new Proxy({ "s.mute": 1 }, { ownKeys: (t) => (listed++, Reflect.ownKeys(t)) });
  ctx.DLZMOD_ctlFader = fader;
  try {
    ctx.DLZMOD_ctlLeds(counted, undefined, get, 1);
    state["dlzmod.controls"] = "a.0=a.1,a.1=a.0";   // the knobs next to the screen swapped: no channel knob moved
    ctx.DLZMOD_ctlLeds(counted, undefined, get, 1);
    assert.strictEqual(listed, 0, "no channel knob or fader moved: the keys not listed");
    state["dlzmod.controls"] = "s=m,m=s";   // the XS has no master control: its "m=s" is left out
    ctx.DLZMOD_ctlLeds({ "m.mute": 1 }, undefined, get, 1);
    ctx.DLZMOD_ctlLeds({ "m.mute": 1 }, undefined, get, 0);
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(sent, [{ "s.mute": 1 }, { "s.mute": 1, "m.mute": 0 }], "a choice made since: the LEDs follow at once, both models");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

test("controls: full-size LEDs: the samples and master faders swapped show each other's channel", async () => {
  const sent = [];
  const fader = { send: (m) => sent.push(plain(m)) };
  fader.send.dlzmodLocal = true;
  fader.send.dlzmodSio = true;
  const state = { "dlzmod.controls": "s=m,m=s", "m.mute": 1, "s.solo": 1, "s.colorhex": "#a276b3" };
  const get = (k) => state[k];
  ctx.DLZMOD_ctlFader = null;
  try {
    ctx.DLZMOD_ctlLeds({ btStatus: 1, bt: 0, "dlzmod.controls": "s=m,m=s" }, fader, get, 0);
    await new Promise((r) => setImmediate(r));
    sent.splice(0, sent.length, ...noButton(sent));
    assert.strictEqual(sent.length, 1);
    assert.deepStrictEqual([sent[0]["s.mute"], sent[0]["s.solo"], sent[0]["s.colorhex"]], [1, 0, "#c2c2c2"],
      "the samples fader shows LR: muted, no solo, no colour of its own");
    assert.deepStrictEqual([sent[0]["m.mute"], sent[0]["m.solo"], sent[0]["m.colorhex"]], [0, 1, "#a276b3"],
      "the master fader shows Samples (its LED keys; stock has no m.solo LED to worry about)");
    assert.strictEqual(Object.keys(sent[0]).length, 27, "a change of the choice with the connect: all nine");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

test("controls: before the file's lines ran, or with a failing state, stock's paths go on", () => {
  const had = ctx.DLZMOD_CTL_LED;
  ctx.DLZMOD_CTL_LED = undefined;
  try {
    ctx.DLZMOD_ctlLeds({ "i.0.mute": 1 }, undefined, () => {
      throw new Error("not called");
    }, 1);
  } finally {
    ctx.DLZMOD_CTL_LED = had;
  }
  const errs = [];
  const err = ctx.console.error;
  ctx.console.error = (...a) => errs.push(a.join(" "));
  ctx.DLZMOD_ctlFader = { send() {} };
  try {
    const boom = () => {
      throw new Error("state");
    };
    ctx.DLZMOD_ctlLeds({ "i.0.mute": 1 }, undefined, boom, 1);
    const sio = () => {};
    sio.dlzmodLocal = true;
    sio.dlzmodSio = true;
    ctx.DLZMOD_ctlRemap({ "s.mix": 1 }, { send: sio }, boom, 1);
  } finally {
    ctx.console.error = err;
    ctx.DLZMOD_ctlFader = null;
  }
  assert.strictEqual(errs.length, 2, "both said so: " + errs.join(" | "));
});

test("controls: 9/10, 11/12 and LR light in their colour by number; faderlink's own level copy kept current", async () => {
  const sent = [];
  const tick = () => new Promise((r) => setImmediate(r));
  const fader = { send: (m) => sent.push(plain(m)) };
  fader.send.dlzmodLocal = true;
  fader.send.dlzmodSio = true;
  const state = { "dlzmod.controls": "s=v.0,v.0=s", "v.0.color": 5, "s.mix": -20, "v.0.mix": -30 };
  const get = (k) => state[k];
  ctx.DLZMOD_ctlFader = null;
  try {
    ctx.DLZMOD_ctlLeds({ btStatus: 1, bt: 0 }, fader, get, 1);
    await tick();
    assert.strictEqual(sent[0]["s.colorhex"], "#ffc909", "knob 5 on 9/10: colour 5, as the screen draws it");
    sent.length = 0;
    state["v.0.color"] = 2;
    ctx.DLZMOD_ctlLeds({ "v.0.color": 2 }, undefined, get, 1);
    await tick();
    assert.deepStrictEqual(sent, [{ "s.colorhex": "#ee3524" }], "a new colour for 9/10 follows");
    sent.length = 0;
    const msg = { "s.mix": -5 };
    ctx.DLZMOD_ctlRemap(msg, { send: fader.send }, get, 1);
    assert.deepStrictEqual(plain(msg), { "v.0.mix": -5 });
    await tick();
    assert.deepStrictEqual(sent, [{ "v.0.mix": -5, "s.mix": -20 }],
      "faderlink's copy: 9/10 where the knob put it (a side knob steps from there), Samples its own");
    // two knobs that swapped, both in one message: each level where its knob put it, none put back
    sent.length = 0;
    state["dlzmod.controls"] = "i.0=p.0,p.0=i.0";
    state["i.0.mix"] = -40;
    state["p.0.mix"] = -50;
    const both = { "i.0.mix": -1, "p.0.mix": -2 };
    ctx.DLZMOD_ctlRemap(both, { send: fader.send }, get, 1);
    assert.deepStrictEqual(plain(both), { "p.0.mix": -1, "i.0.mix": -2 });
    await tick();
    assert.deepStrictEqual(sent, [{ "p.0.mix": -1, "i.0.mix": -2 }], "no old level over a moved one");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});

test("controls: a channel knob on a phones mix; a side knob's own key is never taken for a channel knob's", async () => {
  const sent = [];
  const fader = { send: (m) => sent.push(plain(m)) };
  fader.send.dlzmodLocal = true;
  fader.send.dlzmodSio = true;
  const state = { "dlzmod.controls": "s=a.0,a.0=s", "a.0.mute": 1, "a.0.color": 0 };
  const get = (k) => state[k];
  ctx.DLZMOD_ctlFader = null;
  try {
    const msg = { "s.mix": -6, "s.solo": 1 };
    ctx.DLZMOD_ctlRemap(msg, { send: fader.send }, get, 1);
    assert.deepStrictEqual(plain(msg), { "a.0.mix": -6, "a.0.solo": 1 }, "knob 5 on Phones 1: level and solo");
    const side = { "a.1.mix": -3, "v.0.mix": -2 };
    ctx.DLZMOD_ctlRemap(side, { send: fader.send }, get, 1);
    assert.deepStrictEqual(plain(side), { "a.1.mix": -3, "v.0.mix": -2 }, "the side knobs' keys as they came");
    ctx.DLZMOD_ctlLeds({ btStatus: 1, bt: 0 }, fader, get, 1);
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(noButton(sent), [{ "s.mute": 1, "s.solo": 0, "s.colorhex": "#ea1a5b" }],
      "knob 5's lights show Phones 1, in Mackie's own colour for it (no number set); only the channel knobs");
  } finally {
    ctx.DLZMOD_ctlFader = null;
  }
});
