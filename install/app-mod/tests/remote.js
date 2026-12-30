// Tests for the PIN pad and what a new PIN shows (dlzmod-remote.js).
const assert = require("assert");
const { ui, test, reset, ctx, tick, settings, onScreen, pinKey } = require("./harness");

test("PIN pad: six digits enable the tick, a seventh starts over, the back key closes without a PIN", async () => {
  reset();
  const got = [];
  ctx.DLZMOD_pinPad("Your own PIN", (v) => got.push(v));
  const pad = ui.windows[0];
  assert.deepStrictEqual(ui.buttons.map((b) => b.text), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", ""]);
  assert.deepStrictEqual([pad.w, pad.h, ui.buttons[0].anchors[1], ui.buttons[11].anchors[1]], [350, 430, -60, 156],
    "in the places of Mackie's");
  assert.strictEqual(pad.done, ui.buttons[11]);
  assert.strictEqual(pad.done.enabled, false);
  for (const d of "12345") pinKey(d).onPress();
  assert.strictEqual(pad.value, "12345");
  assert.strictEqual(pad.done.enabled, false, "five digits: not yet");
  pinKey("0").onPress();
  assert.strictEqual(pad.value, "123450");
  assert.strictEqual(pad.done.enabled, true);
  pinKey("7").onPress();
  assert.strictEqual(pad.value, "7", "a seventh digit starts over");
  assert.strictEqual(pad.done.enabled, false);
  for (const d of "80912") pinKey(d).onPress();
  pad.done.onPress();
  assert.strictEqual(pad.closed, true);
  assert.deepStrictEqual(got, [], "not before the popup has closed");
  await tick(5);
  assert.deepStrictEqual(got, ["780912"]);
  reset();
  ctx.DLZMOD_pinPad("Your own PIN", (v) => got.push(v));
  for (const d of "123456") pinKey(d).onPress();
  ui.buttons[9].onPress();
  assert.strictEqual(ui.windows[0].closed, true);
  await tick(5);
  assert.deepStrictEqual(got, ["780912"], "the back key: no PIN");
});
test("PIN pad: your own PIN goes to the server behind the spinner", async () => {
  reset();
  ctx.DLZMOD_askOwnPin();
  for (const d of "246813") pinKey(d).onPress();
  ui.windows[0].done.onPress();
  await tick(5);
  assert.strictEqual(ui.progress.length, 1);
  assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "pairPin", pin: "246813" }]]);
  ctx.DLZMOD_netIdle();
  assert.strictEqual(ui.progress[0].closed, true);
});
test("PIN pad: closed without a PIN, with the back key or a tap outside, runs what comes back; a PIN entered does not", async () => {
  for (const end of [() => ui.buttons[9].onPress(), () => ui.windows[0].onDestroy()]) {
    reset();
    const back = [];
    ctx.DLZMOD_pinPad("Your own PIN", () => back.push("pin"), () => back.push("back"));
    end();
    await tick(40);
    assert.deepStrictEqual(back, ["back"]);
  }
  reset();
  const back = [];
  ctx.DLZMOD_pinPad("Your own PIN", () => back.push("pin"), () => back.push("back"));
  for (const d of "246813") pinKey(d).onPress();
  ui.windows[0].done.onPress();
  await tick(40);
  assert.deepStrictEqual(back, ["pin"]);
});
test("Remote Control: a PIN set shows in Pair a Device instead of a message; elsewhere nothing; refused, a message", async () => {
  reset();
  settings();
  const pg = onScreen("network"), code = ctx.DLZMOD_pairCodeUi;
  const set = (r) => {
    ctx.DLZMOD_randomPin();
    ctx.DLZMOD_netResult(r);
    return tick(40);
  };
  try {
    ctx.DLZMOD_setNetState({ pair: { on: true, pin: "482915", own: true, pairings: 0, ips: ["192.168.1.42"] } });
    await set({ ok: true, quiet: true, text: "PIN set" });
    assert.deepStrictEqual(ui.popups, []);
    assert.deepStrictEqual([!!code.popup, code.pin, code.shown], [true, true, true], "the new PIN shown");
    code.popup.close();
    await set({ ok: false, text: "Could not save the PIN" });
    assert.deepStrictEqual([ui.popups[0].text, ui.popups[0].opts.textColor], ["Could not save the PIN", "red2"]);
    pg.network.hide();
    await set({ ok: true, quiet: true, text: "PIN set" });
    assert.strictEqual(code.popup, null, "never over another page");
  } finally {
    reset();
  }
});
