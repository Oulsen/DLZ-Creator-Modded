// Tests for dlzmod-server-sleep.js: Sleep mode, and Button Brightness
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { test, sleepRig, ctx, sleepDone, plain, modText, INSTALL } = require("./harness");

test("sleep: faderlink's connection ended before sleep: no sleep (#342)", () => {
  const r = sleepRig();
  const sock = { h: {}, on(ev, f) { this.h[ev] = f; } };
  try {
    ctx.DLZMOD_ctlWatch(sock, r.conn);
    sock.h.disconnect();
    assert.strictEqual(ctx.DLZMOD_ctlFader, null);
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    assert.strictEqual(ctx.DLZMOD_sleepState().on, false, "staying awake");
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    assert.deepStrictEqual(r.bl, []);
  } finally {
    sleepDone();
  }
});

test("sleep: faderlink's connection ends while asleep: the mixer wakes (#342)", () => {
  const r = sleepRig();
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 1);
    ctx.DLZMOD_ctlGone(r.conn, r.get, r.set, 1);
    assert.strictEqual(ctx.DLZMOD_ctlFader, null);
    assert.strictEqual(ctx.DLZMOD_sleepState().on, false);
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "the screen takes touches again");
    assert.deepStrictEqual(r.bl, [4, 0], "the backlight back on");
  } finally {
    sleepDone();
  }
});

test("sleep: an old connection ending after faderlink reconnected changes nothing (#342)", () => {
  const r = sleepRig();
  try {
    const sio = () => {};
    sio.dlzmodLocal = true;
    sio.dlzmodSio = true;
    const fresh = { send: sio };
    ctx.DLZMOD_ctlFader = fresh;
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    ctx.DLZMOD_ctlGone(r.conn, r.get, r.set, 1);
    assert.strictEqual(ctx.DLZMOD_ctlFader, fresh, "the new connection stays");
    assert.strictEqual(ctx.DLZMOD_sleepState().on, true, "still asleep");
    ctx.DLZMOD_ctlGone(fresh, r.get, r.set, 1);
    assert.strictEqual(ctx.DLZMOD_sleepState().on, false);
    ctx.DLZMOD_ctlGone(null);
  } finally {
    sleepDone();
  }
});

// what faderlink holds after all it was sent: a key keeps its last value
const held = (r) => Object.assign({}, ...r.sent);
const lightKeys = (h) => ["settings.brightness.lit", "settings.brightness.button", "settings.brightness.k", "K.0.color",
  "K.0.blink"].map((k) => h[k]);
const LIGHT_OFF = [-2, -2, -2, "#000000", 0];
const LIGHT_ON = [-2, -2, -0.5, "#ff0000", 1];   // DLZMOD_SLEEP_REC over it

test("sleep: the LEDs dark, the sleep pad keeps its colour and glows, the backlight off", async () => {
  const r = sleepRig();
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    assert.deepStrictEqual(r.bl, [4]);
    assert.strictEqual(r.state["dlzmod.sleep"], 1);
    const d = r.sent[0];
    for (const k of ["lit", "k", "button"]) assert.strictEqual(d["settings.brightness." + k], -2, k + ": off (0 is 60 %)");
    assert.strictEqual(d["settings.brightness.dim"], 0);
    assert.strictEqual(d["settings.brightness.pad"], 0, "the pads at their lowest: the sleep pad's glow");
    assert.strictEqual(d["B.0.0.colorhex"], "#000000");
    assert.strictEqual(d["B.0.2.colorhex"], "#123456", "the sleep pad: its own idle colour");
    assert.strictEqual(d["i.0.mute"], 0, "a lit mute LED off");
    assert.strictEqual(d["i.0.colorhex"], "#000000");
    assert.ok(!("settings.brightness.screen" in d), "the screen's brightness is not touched");
    assert.strictEqual(r.state["settings.brightness.lit"], 0.8, "nothing dark in the state");
  } finally {
    sleepDone();
  }
});
test("sleep: no sleep pad, all pads dark", async () => {
  const r = sleepRig({ sleepPad: false });
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    assert.strictEqual(r.sent[0]["settings.brightness.pad"], -2);
    assert.strictEqual(r.sent[0]["B.0.2.colorhex"], "#000000");
    assert.strictEqual(ctx.DLZMOD_sleepDim("red", 0.3), "#000000", "no colour: black");
    assert.strictEqual(ctx.DLZMOD_sleepDim("#204060", 0.5), "#102030", "a colour scaled");
  } finally {
    sleepDone();
  }
});
test("sleep: waking sends the state's values back, as the controls show them", async () => {
  const r = sleepRig({ "dlzmod.controls": "i.0=v.0,v.0=i.0", "v.0.mute": 0, "v.0.color": 3 });
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    assert.deepStrictEqual(r.bl, [4, 0]);
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    const w = r.sent[1];
    assert.strictEqual(w["settings.brightness.lit"], 0.8);
    assert.strictEqual(w["settings.brightness.pad"], 0.8);
    assert.strictEqual(w["B.0.0.colorhex"], "#123456");
    assert.strictEqual(w["i.0.mute"], 0, "knob 1 shows 9/10's mute");
    assert.strictEqual(w["i.0.colorhex"], "#f0582a", "and its colour");
    assert.ok(!("B.0.0.blink" in w), "a key the state does not have is not sent");
  } finally {
    sleepDone();
  }
});
test("sleep: a sleep pad's press sleeps, its release is dropped; any press then wakes and is dropped", async () => {
  const r = sleepRig();
  try {
    assert.strictEqual(r.cmd("PADPRSD", { idx: 0, val: 1 }), false, "an ordinary pad plays");
    assert.strictEqual(r.cmd("PADPRSD", { idx: 0, val: 0 }), false);
    assert.strictEqual(r.cmd("PADPRSD", { idx: 2, val: 1 }), true, "the sleep pad");
    assert.strictEqual(r.state["dlzmod.sleep"], 1);
    assert.strictEqual(r.cmd("PADPRSD", { idx: 2, val: 0 }), true, "its release");
    assert.strictEqual(r.state["dlzmod.sleep"], 1, "still asleep");
    assert.strictEqual(r.cmd("HWREC", { val: 1 }), true, "Record wakes, does not record");
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    assert.strictEqual(r.cmd("HWREC", { val: 0 }), true, "its release too");
    assert.strictEqual(r.cmd("HWREC", { val: 1 }), false, "awake: Record records");
    assert.strictEqual(r.cmd("VU", {}), false, "not a hand on the mixer");
  } finally {
    sleepDone();
  }
});
test("sleep: the sleep pad does nothing while the System Lock is on, and only from faderlink", async () => {
  const r = sleepRig({ lock: "1234" });
  try {
    assert.strictEqual(r.cmd("PADPRSD", { idx: 2, val: 1 }), false);
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    delete r.state.lock;
    const screen = () => {};
    screen.dlzmodLocal = true;
    assert.strictEqual(ctx.DLZMOD_sleepCmd({ cmd: "PADPRSD", args: { idx: 2, val: 1 } }, { send: screen }, r.get, r.set, 1), false,
      "the screen's TCP connection is no control surface");
  } finally {
    sleepDone();
  }
});
test("sleep: a fader wakes and still moves; a mute that wakes is dropped; Bluetooth's state does nothing", async () => {
  const r = sleepRig();
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    const bt = { btStatus: 1, btPairedName: "phone" };
    ctx.DLZMOD_sleepKeys(bt, r.conn, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 1, "Bluetooth does not wake it");
    const mute = { "i.1.mute": 1 };
    ctx.DLZMOD_sleepKeys(mute, r.conn, r.get, r.set, 1);
    assert.deepStrictEqual(plain(mute), {}, "the mute that woke it is dropped");
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    const fader = { "i.1.mix": 0.5 };
    ctx.DLZMOD_sleepKeys(fader, r.conn, r.get, r.set, 1);
    assert.deepStrictEqual(plain(fader), { "i.1.mix": 0.5 }, "the fader still moves");
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    r.state["K.0.key"] = "a.0.pan";
    ctx.DLZMOD_sleepKeys({ "a.0.pan": 0.6 }, r.conn, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "a side knob's key wakes it");
  } finally {
    sleepDone();
  }
});
test("sleep: while asleep, what stock sends that would light an LED goes dark again", async () => {
  const r = sleepRig();
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    r.sent.length = 0;
    ctx.DLZMOD_ctlLeds({ "B.0.1.colorhex": "#ff0000", "i.0.mute": 1, "settings.brightness.lit": 0.5, "x.y": 1 },
      undefined, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(r.sent, [{ "B.0.1.colorhex": "#000000", "i.0.mute": 0, "settings.brightness.lit": -2 }]);
    r.sent.length = 0;
    ctx.DLZMOD_ctlLeds({ "B.0.2.colorhex": "#00ff00" }, undefined, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(r.sent, [{ "B.0.2.colorhex": "#123456" }], "the sleep pad's colour stays the dim one");
    ctx.DLZMOD_ctlLeds({ btStatus: 1 }, r.conn, r.get, 1);
    await r.flush();
    assert.strictEqual(r.sent[r.sent.length - 1]["B.0.0.colorhex"], "#000000", "faderlink back: all dark again");
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    r.sent.length = 0;
    ctx.DLZMOD_ctlLeds({ "B.0.1.colorhex": "#ff0000" }, undefined, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(r.sent, [], "awake: nothing of ours");
  } finally {
    sleepDone();
  }
});
test("sleep: the idle timer, not while recording; a stale dlzmod.sleep cleared", async () => {
  const r = sleepRig({ "dlzmod.sleepAfter": 10 });
  try {
    const s = ctx.DLZMOD_sleepState();
    const now = s.last;
    assert.strictEqual(ctx.DLZMOD_sleepDue(r.get, now + 9 * 60000), false);
    assert.strictEqual(ctx.DLZMOD_sleepDue(r.get, now + 10 * 60000), true);
    r.state.hw_rec = 1;
    assert.strictEqual(ctx.DLZMOD_sleepDue(r.get, now + 60 * 60000), false, "recording");
    r.state.hw_rec = 0;
    r.state["dlzmod.sleepAfter"] = 0;
    assert.strictEqual(ctx.DLZMOD_sleepDue(r.get, now + 600 * 60000), false, "Off");
    r.state["dlzmod.sleep"] = 1;
    ctx.DLZMOD_sleepTick(r.get, r.set);
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "left at 1 by a switch-off while asleep");
  } finally {
    sleepDone();
  }
});
test("sleep: a knob set to another channel keeps its LED dark while asleep (#23)", async () => {
  const r = sleepRig({ "dlzmod.controls": "i.0=v.0,v.0=i.0", "v.0.mute": 0 });
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    r.sent.length = 0;
    r.state["v.0.mute"] = 1;
    ctx.DLZMOD_ctlLeds({ "v.0.mute": 1 }, undefined, r.get, 1);
    await r.flush();
    assert.ok(!r.sent.some((m) => m["i.0.mute"] === 1), "knob 1's mute LED stays dark: " + JSON.stringify(r.sent));
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    assert.strictEqual(r.sent[r.sent.length - 1]["i.0.mute"], 1, "and shows 9/10's mute on waking");
  } finally {
    sleepDone();
  }
});
test("sleep: a bank changed while asleep, every bank sent dark gets its pad colours back", async () => {
  const r = sleepRig();
  for (let n = 0; n < 6; n++) {
    r.state[`B.1.${n}.mode`] = 0;
    r.state[`B.1.${n}.colorhex`] = "#654321";
  }
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    r.state.bank = 1;
    ctx.DLZMOD_ctlLeds({ bank: 1 }, undefined, r.get, 1);
    await r.flush();
    assert.strictEqual(r.sent[r.sent.length - 1]["B.1.0.colorhex"], "#000000", "the new bank dark too");
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    const w = r.sent[r.sent.length - 1];
    assert.strictEqual(w["B.0.0.colorhex"], "#123456");
    assert.strictEqual(w["B.0.2.colorhex"], "#123456", "the other bank's sleep pad too (it was never dark: harmless)");
    assert.strictEqual(w["B.1.0.colorhex"], "#654321");
  } finally {
    sleepDone();
  }
});
test("sleep: knob rings and blinking LEDs dark, back on waking; keys the state lacks not touched", async () => {
  const r = sleepRig({ "K.0.color": "#ee3524", "K.0.blink": 1, "i.1.blink": 1, "B.0.0.blink": 1 });
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    const d = r.sent[0];
    assert.strictEqual(d["K.0.color"], "#000000");
    assert.strictEqual(d["K.0.blink"], 0);
    assert.strictEqual(d["i.1.blink"], 0);
    assert.strictEqual(d["B.0.0.blink"], 0);
    assert.ok(!("K.1.color" in d) && !("B.0.1.blink" in d), "not in the state: nothing to give back");
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    const w = r.sent[1];
    assert.strictEqual(w["K.0.color"], "#ee3524");
    assert.strictEqual(w["K.0.blink"], 1);
    assert.strictEqual(w["i.1.blink"], 1);
  } finally {
    sleepDone();
  }
});
test("sleep: a sleep pad's own pad.N.pressed does not wake it again; only faderlink wakes it, not dspserver", async () => {
  const r = sleepRig();
  try {
    // the GD32 sends a pad press as PADPRSD and pad.<n>.pressed [device, XS]
    assert.strictEqual(r.cmd("PADPRSD", { idx: 2, val: 1 }), true);
    const echo = { "pad.2.pressed": 1 };
    ctx.DLZMOD_sleepKeys(echo, r.conn, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 1, "still asleep");
    assert.deepStrictEqual(plain(echo), {}, "dropped while asleep");
    const dsp = () => {};
    dsp.dlzmodLocal = true;
    dsp.dlzmodSio = true;
    r.state["K.0.key"] = "i.0.gain";
    ctx.DLZMOD_sleepKeys({ "i.0.gain": 0.4 }, { send: dsp }, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 1, "dspserver's gain after Auto Gain does not wake it");
    assert.strictEqual(r.cmd("PADPRSD", { idx: 0, val: 1 }), true, "another pad's press wakes it");
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    const awake = { "pad.0.pressed": 1 };
    ctx.DLZMOD_sleepKeys(awake, r.conn, r.get, r.set, 1);
    assert.deepStrictEqual(plain(awake), { "pad.0.pressed": 1 }, "awake: passed on as stock");
  } finally {
    sleepDone();
  }
});
test("sleep: a lost release is forgotten at the next press; Sleep After takes only the screen's choices", async () => {
  const r = sleepRig({ "dlzmod.sleepAfter": 0.1 });
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    assert.strictEqual(r.cmd("PADPRSD", { idx: 3, val: 1 }), true, "wakes");
    assert.strictEqual(r.cmd("PADPRSD", { idx: 3, val: 1 }), false, "its release was lost: the next press plays");
    assert.strictEqual(r.cmd("PADPRSD", { idx: 3, val: 0 }), false, "and its release goes through");
    const now = ctx.DLZMOD_sleepState().last;
    assert.strictEqual(ctx.DLZMOD_sleepDue(r.get, now + 60 * 60000), false, "0.1 is no choice");
    r.state["dlzmod.sleepAfter"] = 10;
    assert.strictEqual(ctx.DLZMOD_sleepDue(r.get, now + 10 * 60000), true);
  } finally {
    sleepDone();
  }
});
test("sleep: none without the control surface; a browser's or the screen's change restarts the idle timer", async () => {
  const r = sleepRig();
  try {
    ctx.DLZMOD_ctlFader = null;
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "nothing could wake it");
    assert.deepStrictEqual(r.bl, []);
    ctx.DLZMOD_ctlFader = r.conn;
    const s = ctx.DLZMOD_sleepState();
    const browser = () => {};
    browser.dlzmodPaired = true;
    browser.dlzmodSio = true;
    s.last = 0;
    ctx.DLZMOD_sleepKeys({ "i.0.mix": 0.3 }, { send: browser }, r.get, r.set, 1);
    assert.ok(s.last > 0, "a paired browser");
    const screen = () => {};
    screen.dlzmodLocal = true;
    s.last = 0;
    ctx.DLZMOD_sleepKeys({ "i.0.eq.b1.gain": 2 }, { send: screen }, r.get, r.set, 1);
    assert.ok(s.last > 0, "the screen (TCP)");
    const dsp = () => {};
    dsp.dlzmodLocal = true;
    dsp.dlzmodSio = true;
    s.last = 0;
    ctx.DLZMOD_sleepKeys({ recState: 0 }, { send: dsp }, r.get, r.set, 1);
    assert.strictEqual(s.last, 0, "dspserver is nobody's hand");
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    ctx.DLZMOD_sleepKeys({ "i.0.mix": 0.3 }, { send: browser }, r.get, r.set, 1);
    assert.strictEqual(r.state["dlzmod.sleep"], 1, "a browser does not wake it");
  } finally {
    sleepDone();
  }
});
test("sleep: a sleep pad pressed before faderlink is known stays awake and its press goes on", async () => {
  const r = sleepRig();
  try {
    ctx.DLZMOD_ctlFader = null;
    assert.strictEqual(r.cmd("PADPRSD", { idx: 2, val: 1 }), false, "the press goes on as stock's");
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "awake");
    assert.strictEqual(ctx.DLZMOD_ctlFader, null, "a pad press does not make its connection faderlink's");
    assert.strictEqual(r.cmd("PADPRSD", { idx: 2, val: 0 }), false, "its release goes on too");
  } finally {
    sleepDone();
  }
});
test("sleep: the full-size's nine channel controls go dark (the model's own table, #23)", async () => {
  const r = sleepRig({ "m.mute": 1, "i.3.mute": 1 });
  try {
    const d = ctx.DLZMOD_sleepLeds(r.get, 0);
    for (const k of ["i.3.mute", "p.2.mute", "s.mute", "m.mute"]) assert.strictEqual(d[k], 0, k);
    assert.ok(!("a.0.mute" in d), "the phones have no LED under a fader");
    const w = ctx.DLZMOD_sleepWakeLeds(r.get, 0);
    assert.strictEqual(w["m.mute"], 1);
    assert.strictEqual(w["i.3.mute"], 1);
  } finally {
    sleepDone();
  }
});
test("button brightness: the slider's level is the LEDs' own (0.6 + 0.4 × the GD32 value), 0 off", () => {
  const led = (v) => Math.min(1, Math.max(0, 0.6 + 0.4 * v));   // the GD32's step (faderlink.md)
  for (const v of [0.01, 0.25, 0.5, 0.88, 1]) assert.ok(Math.abs(led(ctx.DLZMOD_buttonLevel(v)) - v) < 1e-3, String(v));
  assert.strictEqual(ctx.DLZMOD_buttonLevel(0), -2, "0: off (below -1.5)");
  assert.strictEqual(ctx.DLZMOD_buttonLevel(0.88), 0.7, "the default is stock's 0.7");
  for (const bad of [undefined, null, "1", NaN, Infinity]) assert.strictEqual(ctx.DLZMOD_buttonLevel(bad), 0.7, String(bad));
  assert.strictEqual(ctx.DLZMOD_buttonLevel(-3), -2);
  assert.strictEqual(ctx.DLZMOD_buttonLevel(7), 1);
  const app = modText(path.join(INSTALL, "app-mod"));
  assert.strictEqual(Number((/"dlzmod\.button": ([\d.]+)/.exec(app) || [])[1]), ctx.DLZMOD_BUTTON_DEFAULT,
    "the screen's default (DLZMOD_keys) is the server's");
});
test("button brightness: while recording or AUTOMIX is on, at least stock's level; asleep off with AUTOMIX on", async () => {
  const r = sleepRig({ "dlzmod.button": 0 });
  const button = () => r.sent.filter((m) => "settings.brightness.button" in m).map((m) => m["settings.brightness.button"]);
  try {
    r.state.hw_amix = 1;
    assert.strictEqual(ctx.DLZMOD_buttonNow(r.get, false), -2, "the AUTOMIX window open, auto mix off: the owner's 0");
    r.state.hw_amix = 0;
    for (const k of ["hw_rec", "amix"]) {
      r.sent.length = 0;
      r.state[k] = 1;
      ctx.DLZMOD_ctlLeds({ [k]: 1 }, undefined, r.get, 1);
      r.state[k] = 0;
      ctx.DLZMOD_ctlLeds({ [k]: 0 }, undefined, r.get, 1);
      await r.flush();
      assert.deepStrictEqual(button(), [0.7, -2], k + ": stock's level while on, the owner's 0 after");
    }
    r.state["dlzmod.button"] = 1;
    r.state.amix = 1;
    assert.strictEqual(ctx.DLZMOD_buttonNow(r.get, false), 1, "a higher own level stays");
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    assert.strictEqual(button().pop(), -2, "asleep with AUTOMIX on: off");
    ctx.DLZMOD_ctlLeds({ amix: 1 }, undefined, r.get, 1);
    await r.flush();
    assert.strictEqual(button().pop(), -2, "AUTOMIX switched on while asleep: off");
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    assert.strictEqual(button().pop(), 1, "awake: the owner's level");
  } finally {
    sleepDone();
  }
});
test("button brightness: faderlink's connect gets the level even when the controls' code stopped early", async () => {
  const r = sleepRig({ "dlzmod.button": 1 });
  const had = ctx.DLZMOD_CTL_LED;
  try {
    ctx.DLZMOD_ctlFader = null;
    ctx.DLZMOD_CTL_LED = undefined;
    ctx.DLZMOD_ctlLeds({ btStatus: 1 }, r.conn, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(r.sent, [{ "settings.brightness.button": 1 }]);
  } finally {
    ctx.DLZMOD_CTL_LED = had;
    sleepDone();
  }
});
test("button brightness: to faderlink alone, on its connect, a change and the stock key; never into the state", async () => {
  const r = sleepRig({ "dlzmod.button": 0.5 });
  const button = () => r.sent.filter((m) => "settings.brightness.button" in m).map((m) => m["settings.brightness.button"]);
  try {
    ctx.DLZMOD_ctlLeds({ btStatus: 1, bt: 0 }, r.conn, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(button(), [-0.25], "faderlink connects");
    r.sent.length = 0;
    r.state["dlzmod.button"] = 0;
    ctx.DLZMOD_ctlLeds({ "dlzmod.button": 0 }, undefined, r.get, 1);
    ctx.DLZMOD_ctlLeds({ "settings.brightness.button": 0.7 }, undefined, r.get, 1);
    ctx.DLZMOD_ctlLeds({ "i.0.mix": 0.4, btStatus: 1 }, { send: () => {} }, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(button(), [-2, -2], "a change and the stock key; btStatus from another connection: nothing");
    assert.strictEqual(r.state["settings.brightness.button"], 0.7, "the state keeps stock's value");
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    r.sent.length = 0;
    r.state["dlzmod.button"] = 1;
    ctx.DLZMOD_ctlLeds({ "dlzmod.button": 1 }, undefined, r.get, 1);
    ctx.DLZMOD_ctlLeds({ btStatus: 1 }, r.conn, r.get, 1);
    await r.flush();
    assert.deepStrictEqual(button(), [-2, -2, -2], "asleep: a change and faderlink back get off, never the owner's 1");
    r.sent.length = 0;
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    await r.flush();
    assert.deepStrictEqual(button(), [1], "waking: the owner's level, not the state's 0.7");
  } finally {
    sleepDone();
  }
});
test("sleep: Sleep Now, a wake and touches from the mixer's own screen; dlzmod.sleep from no client", async () => {
  const r = sleepRig();
  try {
    const screen = () => {};
    screen.dlzmodLocal = true;
    ctx.DLZMOD_sleepState().last = 0;
    ctx.DLZMOD_sleepCommand({ touch: 1 }, screen, r.get, r.set);
    assert.ok(ctx.DLZMOD_sleepState().last > 0, "a touch counts");
    ctx.DLZMOD_sleepCommand({ sleep: 1 }, screen, r.get, r.set);
    assert.strictEqual(r.state["dlzmod.sleep"], 1);
    // #342: a press on the screen wakes it (faderlink may hang with its connection up)
    ctx.DLZMOD_sleepCommand({ wake: 1 }, screen, r.get, r.set);
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "a press on the screen wakes it");
    ctx.DLZMOD_sleepCommand({ wake: 1 }, screen, r.get, r.set);
    assert.strictEqual(r.state["dlzmod.sleep"], 0, "awake: nothing changes");
    ctx.DLZMOD_sleepCommand({ sleep: 1 }, screen, r.get, r.set);
    assert.strictEqual(r.state["dlzmod.sleep"], 1);
    assert.strictEqual(ctx.DLZMOD_keyAllowed("dlzmod.sleep", 0, screen), false);
    const src = fs.readFileSync(path.join(INSTALL, "patch.py"), "utf8");
    for (const hook of ["DLZMOD_sleepCmd(e,t)", "DLZMOD_sleepKeys(e,t)", "DLZMOD_sleepStart()", "DLZMOD_sleepCommand(e,i)"]) {
      assert.ok(src.includes(hook), hook + " hooked in");
    }
  } finally {
    sleepDone();
  }
});
test("sleep: a paired device sleeps and wakes the mixer, its touch does not count; no stamp and OSC do nothing (#454)", () => {
  const r = sleepRig(), mono = ctx.DLZMOD_monoNow;
  let now = 1000;
  // each command comes well after the one before it (the limit has its own test)
  ctx.DLZMOD_monoNow = () => (now += 5000);
  try {
    const paired = Object.assign(() => {}, { dlzmodPaired: true });
    const others = { "no stamp": () => {}, OSC: Object.assign(() => {}, { dlzmodOsc: true }), "no send": undefined };
    const say = (args, send) => {
      ctx.DLZMOD_sleepCommand(args, send, r.get, r.set);
      return r.state["dlzmod.sleep"];
    };
    ctx.DLZMOD_sleepState().last = 0;
    say({ touch: 1 }, paired);
    assert.strictEqual(ctx.DLZMOD_sleepState().last, 0, "a touch is the mixer's own screen's");
    for (const [who, send] of Object.entries(others)) assert.strictEqual(say({ sleep: 1 }, send), 0, who + ": no sleep");
    assert.strictEqual(say({ sleep: 1 }, paired), 1);
    for (const [who, send] of Object.entries(others)) assert.strictEqual(say({ wake: 1 }, send), 1, who + ": no wake");
    // whatever else a paired device does leaves it asleep
    assert.strictEqual(say({ touch: 1 }, paired), 1);
    ctx.DLZMOD_sleepKeys({ "i.0.mix": 0.5, "i.0.mute": 1 }, { send: paired }, r.get, r.set, 1);
    assert.strictEqual(ctx.DLZMOD_sleepCmd({ cmd: "PADPRSD", args: { idx: 0 } }, { send: paired }, r.get, r.set, 1), false);
    assert.strictEqual(r.state["dlzmod.sleep"], 1, "a change or a pad from it");
    assert.strictEqual(say({ wake: 1 }, paired), 0);
    assert.deepStrictEqual(r.bl, [4, 0], "the backlight off, then on");
    ctx.DLZMOD_ctlFader = null;
    assert.strictEqual(say({ sleep: 1 }, paired), 0, "no control surface connected: stays awake");
    assert.deepStrictEqual(r.bl, [4, 0]);
  } finally {
    ctx.DLZMOD_monoNow = mono;
    sleepDone();
  }
});
test("sleep: a paired device changes it at most once a second, the last press still counts; the screen has no limit (#454)", () => {
  const r = sleepRig(), keep = [ctx.DLZMOD_monoNow, ctx.setTimeout, ctx.clearTimeout];
  let now = 1000, late = null;
  ctx.DLZMOD_monoNow = () => now;
  ctx.setTimeout = (fn, ms) => (late = { fn, at: now + ms });
  ctx.clearTimeout = (t) => {
    if (t && t === late) late = null;
  };
  const pass = (ms) => {
    now += ms;
    if (!late || late.at > now) return;
    const f = late.fn;
    late = null;
    f();
  };
  const paired = Object.assign(() => {}, { dlzmodPaired: true }), screen = Object.assign(() => {}, { dlzmodLocal: true });
  const say = (args, send) => ctx.DLZMOD_sleepCommand(args, send, r.get, r.set);
  try {
    say({ sleep: 1 }, paired);
    assert.deepStrictEqual(r.bl, [4], "the first at once");
    pass(300);
    say({ wake: 1 }, paired);
    assert.deepStrictEqual(r.bl, [4], "too soon: waits");
    pass(699);
    assert.deepStrictEqual(r.bl, [4]);
    pass(1);
    assert.deepStrictEqual(r.bl, [4, 0], "Wake Up right after Sleep Now wakes it when the second is up");
    assert.strictEqual(r.state["dlzmod.sleep"], 0);
    // 100 presses in the next second: one change, the last one asked for
    for (let i = 0; i < 100; i++) {
      say(i % 2 ? { sleep: 1 } : { wake: 1 }, paired);
      pass(9);
    }
    assert.deepStrictEqual(r.bl, [4, 0], "a flood changes nothing within the second");
    pass(100);
    assert.deepStrictEqual(r.bl, [4, 0, 4]);
    // the mixer's own screen at once, and it ends what waits
    pass(100);
    say({ wake: 1 }, paired);
    assert.ok(late, "waits");
    say({ wake: 1 }, screen);
    say({ sleep: 1 }, screen);
    assert.deepStrictEqual(r.bl, [4, 0, 4, 0, 4], "the screen: no limit");
    pass(5000);
    assert.deepStrictEqual(r.bl, [4, 0, 4, 0, 4], "the waiting change is over");
    // a pad on the mixer, right after a paired device's change
    say({ wake: 1 }, paired);
    r.cmd("PADPRSD", { idx: 2, val: 1 });
    assert.deepStrictEqual(r.bl, [4, 0, 4, 0, 4, 0, 4], "a sleep pad: no limit");
  } finally {
    [ctx.DLZMOD_monoNow, ctx.setTimeout, ctx.clearTimeout] = keep;
    sleepDone();
  }
});
test("sleep: woken by hand on the mixer, a paired device cannot put it to sleep for a minute, and is told why", () => {
  const said = [], paired = Object.assign((m) => said.push(plain(m)), { dlzmodPaired: true });
  const screen = Object.assign(() => {}, { dlzmodLocal: true }), mono = ctx.DLZMOD_monoNow;
  let now = 1000;
  ctx.DLZMOD_monoNow = () => now;
  const hands = {
    touch: (r) => ctx.DLZMOD_sleepCommand({ wake: 1 }, screen, r.get, r.set),
    "a pad": (r) => r.cmd("PADPRSD", { idx: 0, val: 1 }),
    "a button": (r) => r.cmd("HWREC", {}),
    "a knob": (r) => ctx.DLZMOD_sleepKeys({ "i.0.mix": 0.3 }, r.conn, r.get, r.set, 1),
  };
  try {
    for (const [name, wake] of Object.entries(hands)) {
      const r = sleepRig(), say = (args, send) => {
        ctx.DLZMOD_sleepCommand(args, send, r.get, r.set);
        return r.state["dlzmod.sleep"];
      };
      said.length = 0;
      assert.strictEqual(say({ sleep: 1 }, paired), 1, name);
      now += 5000;
      wake(r);
      assert.strictEqual(r.state["dlzmod.sleep"], 0, name);
      now += 59000;
      assert.strictEqual(say({ sleep: 1 }, paired), 0, name + ": refused");
      assert.deepStrictEqual(said.map((m) => [m.cmd, m.data]), [["DLZMOD_REC_REFUSED", { why: "woken", medium: "" }]]);
      assert.strictEqual(say({ sleep: 1 }, screen), 1, name + ": the mixer's own screen may");
      assert.strictEqual(say({ wake: 1 }, paired), 0, name + ": waking it is no problem");
      now += 1000;
      assert.strictEqual(say({ sleep: 1 }, paired), 1, name + ": a minute later");
      now += 5000;
      say({ wake: 1 }, paired);
      now += 5000;
      assert.strictEqual(say({ sleep: 1 }, paired), 1, name + ": woken from a browser: no minute");
      assert.strictEqual(said.length, 1);
      sleepDone();
    }
  } finally {
    ctx.DLZMOD_monoNow = mono;
    sleepDone();
  }
});
test("sleep: a red light flashes while recording, both models; dark when paused, over, or only AUTOMIX on (#458)", async () => {
  for (const lite of [1, 0]) {
    const r = sleepRig({ hw_rec: 1, amix: 1, "K.0.color": "#ea1a5b", "K.1.color": "#1ba9d5", "K.1.blink": 1 });
    const change = async (msg) => {
      Object.assign(r.state, msg);
      for (const k of Object.keys(msg)) ctx.DLZMOD_ctlLeds({ [k]: msg[k] }, undefined, r.get, lite);
      await r.flush();
      return lightKeys(held(r));
    };
    try {
      const before = plain(r.state);
      ctx.DLZMOD_sleepSet(true, r.get, r.set, lite);
      await r.flush();
      assert.deepStrictEqual(lightKeys(held(r)), LIGHT_ON, "recording");
      const h = held(r);
      assert.deepStrictEqual([h["K.1.color"], h["K.1.blink"], h["i.0.mute"], h["settings.brightness.dim"]],
        ["#000000", 0, 0, 0], "the other rings and the mute LEDs dark");
      assert.deepStrictEqual([h["settings.brightness.pad"], h["B.0.2.colorhex"], h["B.0.0.colorhex"]],
        [0, "#123456", "#000000"], "the sleep pad glows as without a recording");
      // stock clears hw_rec for a pause and at the end (also with the card full), sets it when it goes on
      assert.deepStrictEqual(await change({ recState: 2, hw_rec: 0 }), LIGHT_OFF, "paused, AUTOMIX on");
      assert.deepStrictEqual(await change({ recState: 1, hw_rec: 1 }), LIGHT_ON, "goes on");
      assert.deepStrictEqual(await change({ recState: 5, hw_rec: 0 }), LIGHT_OFF, "the card full");
      delete r.state.recState;
      assert.deepStrictEqual(plain(r.state), { ...before, "dlzmod.sleep": 1, hw_rec: 0 }, "nothing of it in the state");
    } finally {
      sleepDone();
    }
  }
});
test("sleep: the whole set again only when a recording starts or ends, not for every hw_rec (#458)", async () => {
  const r = sleepRig({ hw_rec: 1 });
  // how often the whole set went out for these values of hw_rec, one message each
  const sets = async (...values) => {
    r.sent.length = 0;
    for (const v of values) {
      r.state.hw_rec = v;
      ctx.DLZMOD_ctlLeds({ hw_rec: v }, undefined, r.get, 1);
      await r.flush();
    }
    return r.sent.filter((m) => "settings.brightness.dim" in m).length;
  };
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    assert.strictEqual(await sets(1, 1, 1), 0, "the light is already on");
    assert.strictEqual(await sets(0, 0, 0), 1, "the recording ends once");
    assert.strictEqual(await sets(1, 1), 1, "and starts once");
    // awake, the recording ends: the next sleep starts from that
    ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
    r.state.hw_rec = 0;
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    assert.strictEqual(await sets(0, 0), 0, "a fresh sleep without a recording");
    assert.strictEqual(await sets(1), 1, "a recording starts in it");
    assert.deepStrictEqual(lightKeys(held(r)), LIGHT_ON);
  } finally {
    sleepDone();
  }
});
test("sleep: a recording's light comes back after faderlink reconnects, a bank change and stock's own updates (#458)", async () => {
  const r = sleepRig({ hw_rec: 1 });
  const after = async (msg, conn) => {
    for (const k of Object.keys(msg)) if (k !== "btStatus") r.state[k] = msg[k];
    // what stock itself sends faderlink comes first
    r.sent.push(plain(msg));
    ctx.DLZMOD_ctlLeds(msg, conn, r.get, 1);
    await r.flush();
    return lightKeys(held(r));
  };
  try {
    ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
    await r.flush();
    r.sent.length = 0;   // a faderlink that restarted knows nothing
    assert.deepStrictEqual(await after({ btStatus: 1 }, r.conn), LIGHT_ON, "faderlink back");
    r.sent.length = 0;
    assert.deepStrictEqual(await after({ bank: 0 }), LIGHT_ON, "another bank");
    for (const msg of [{ "K.0.color": "#00ff00" }, { "K.0.blink": 0 }, { "settings.brightness.lit": 0.8 },
      { "settings.brightness.k": 0.8 }, { "settings.brightness.button": 0.7 }, { "dlzmod.button": 1 }]) {
      assert.deepStrictEqual(await after(msg), LIGHT_ON, "stock sends " + JSON.stringify(msg));
    }
  } finally {
    sleepDone();
  }
});
test("sleep: waking gives the side knob's ring back as the state has it, black without a colour; nothing stays red (#458)", async () => {
  const stock = { lit: 0.8, button: 0.7, k: 0.8 };
  const rings = [[{ "K.0.color": "#ea1a5b", "K.0.blink": 1 }, "#ea1a5b", 1],
    [{ "K.0.color": "", "K.0.blink": 0 }, "#000000", 0], [{}, "#000000", 0]];
  for (const [ring, color, blink] of rings) for (const ended of [false, true]) {
    const r = sleepRig({ hw_rec: 1, ...ring });
    try {
      ctx.DLZMOD_sleepSet(true, r.get, r.set, 1);
      r.state.hw_rec = ended ? 0 : 1;
      ctx.DLZMOD_ctlLeds({ hw_rec: r.state.hw_rec }, undefined, r.get, 1);
      ctx.DLZMOD_sleepSet(false, r.get, r.set, 1);
      await r.flush();
      assert.deepStrictEqual(lightKeys(held(r)), [stock.lit, stock.button, stock.k, color, blink],
        JSON.stringify(ring) + (ended ? ", the recording over" : ""));
    } finally {
      sleepDone();
    }
  }
});
