// Tests for Pair a Device (dlzmod-paircode.js): what its popup asks the server, when the code and PIN show.
const assert = require("assert");
const { test, reset, settings, ctx, enabled, ui, plain, canvasLog, textsOf, fakeTimers } = require("./harness");

const KEY = "AbCdEfGhIjKlMnOpQrStUv";
const PAIR = { on: true, pin: "482915", own: false, devices: 1, wait: 0, stopped: false, pairings: 3, code: false,
  ips: ["192.168.1.42", "10.0.0.7"] };
const answer = (more, key) => ctx.DLZMOD_setNetState(Object.assign({ only: "pair", pair: { ...PAIR, ...more } }, key && { key }));
const shows = () => ui.cmds.filter((c) => c[1].op === "pairCode").map((c) => c[1].show);
const seen = () => {
  const t = canvasLog();
  ctx.DLZMOD_pairCodeUi.popup.paint(t);
  return { words: textsOf(t), code: t.rects.some((r) => r[0] === "#ffffff"), texts: t.texts };
};
// the popup opened, its status in; fn gets it
const withPopup = (fn) => {
  reset();
  settings();
  const timers = fakeTimers();
  try {
    answer({});
    ctx.DLZMOD_pairCodePopup();
    fn(ui.windows[0], timers);
  } finally {
    timers.restore();
    reset();
  }
};

test("Pair a Device: opens from PIN and Devices, only while Remote Control is on; one at a time", async () => {
  reset();
  settings();
  const timers = fakeTimers();
  try {
    ctx.DLZMOD_pairDevices();
    const from = ui.windows[0].pairDevice;
    ctx.DLZMOD_setNetState({ pair: { ...PAIR, on: false } });
    assert.strictEqual(enabled(from), false);
    ctx.DLZMOD_setNetState({ pair: PAIR });
    assert.strictEqual(enabled(from), true);
    from.onPress();
    timers.flush();
    ctx.DLZMOD_pairCodePopup();
    assert.deepStrictEqual([ui.windows.length, ui.windows[0].closed], [2, true]);
    assert.deepStrictEqual(shows(), [], "no code before it is asked for");
  } finally {
    timers.restore();
    reset();
  }
});
test("Pair a Device: code and PIN hidden until asked for, the address always there; Hide hides both", () => withPopup((popup) => {
  let s = seen();
  assert.ok(!s.code && s.words.includes("••• •••") && s.words.includes("Code hidden"));
  assert.ok(s.words.includes("192.168.1.42") && s.words.includes("or 10.0.0.7"));
  assert.ok(!s.words.some((w) => /482|915/.test(w)));
  popup.showCode.onPress();
  assert.deepStrictEqual(shows(), [true]);
  assert.ok(!seen().code, "not before the server made a key");
  answer({ code: true }, KEY);
  s = seen();
  assert.ok(s.code && s.words.includes("482 915"));
  assert.ok(!s.words.some((w) => w.includes(KEY)), "the key only inside the code");
  assert.deepStrictEqual(plain(ctx.DLZMOD_pairCodeUi.rows), plain(ctx.DLZMOD_qrRows("http://192.168.1.42/dlzmod-pair#" + KEY)));
  assert.ok(!JSON.stringify(ctx.DLZMOD_netState()).includes(KEY), "not kept with the status");
  popup.showCode.getState();
  assert.strictEqual(popup.showCode.text, "Hide");
  popup.showCode.onPress();
  assert.deepStrictEqual(shows(), [true, false], "the server is told");
  s = seen();
  assert.ok(!s.code && s.words.includes("••• •••"));
  answer({ code: true }, KEY);
  assert.ok(!seen().code, "a late answer after Hide shows nothing");
}));
test("Pair a Device: after a pairing both go and it says Paired; after the time is over only hidden", () => withPopup((popup) => {
  popup.showCode.onPress();
  answer({ code: true }, KEY);
  answer({ code: true });
  assert.ok(seen().code, "still waiting");
  answer({ code: false, pairings: 4, devices: 2, pin: "111222" });
  let s = seen();
  assert.ok(!s.code && s.words.includes("Paired") && s.words.includes("••• •••"));
  popup.showCode.onPress();
  answer({ code: true, pairings: 4 }, KEY);
  assert.ok(seen().code, "the next device");
  answer({ code: false, pairings: 4 });
  s = seen();
  assert.ok(!s.code && !s.words.includes("Paired") && s.words.includes("Code hidden"));
}));
test("Pair a Device: any way out ends the code; while open it says so every 2 s, but not asleep", () => withPopup((popup, timers) => {
  const polls = () => ui.cmds.filter((c) => c[1].op === "status" && c[1].only === "pair" && c[1].code === true).length;
  assert.strictEqual(polls(), 1);
  const [poll] = timers.intervals;
  assert.strictEqual(poll.ms, 2000);
  poll.fn();
  assert.strictEqual(polls(), 2);
  settings({ "dlzmod.sleep": 1 });
  poll.fn();
  assert.strictEqual(polls(), 2, "asleep: the server ends the code");
  popup.showCode.onPress();
  answer({ code: true }, KEY);
  popup.onDestroy();   // a tap outside: without close()
  assert.deepStrictEqual(shows(), [true, false]);
  assert.strictEqual(ctx.DLZMOD_pairCodeUi.key, "");
  assert.strictEqual(ctx.DLZMOD_pairCodeUi.popup, null);
  answer({ code: true }, KEY);
  assert.strictEqual(ctx.DLZMOD_pairCodeUi.key, "", "an answer after it closed");
}));
test("Pair a Device: without a network it says so, with no code; too many wrong PINs in red; drawn again only for a change", () => withPopup((popup) => {
  answer({ ips: [] });
  let s = seen();
  assert.ok(s.words.includes("The mixer is not on a network") && !s.words.includes("••• •••") && !s.code);
  assert.strictEqual(enabled(popup.showCode), false);
  answer({ on: false });
  assert.ok(seen().words.includes("Remote Control is off"));
  assert.strictEqual(enabled(popup.showCode), false);
  answer({ wait: 30 });
  assert.strictEqual(enabled(popup.showCode), true);
  s = seen();
  assert.strictEqual(s.texts.find((x) => x[0] === "Too many wrong PINs: wait 30 s")[3].color, "red2");
  answer({ stopped: true });
  assert.ok(seen().words.includes("Too many wrong PINs: tap Show Code and PIN"));
  const n = popup.updates;
  answer({ stopped: true });
  assert.strictEqual(popup.updates, n);
}));
