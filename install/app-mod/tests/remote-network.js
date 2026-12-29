// Tests for Remote Control and Remote Login (SSH) (dlzmod-remote.js, dlzmod-network.js).
const assert = require("assert");
const { test, reset, settings, onScreen, pressIn, endQuestion, ctx, enabled, ui, tick, keyboard, plain } = require("./harness");

// PIN and Devices, opened as Pair a Device's button does
const devices = (pg) => {
  if (!ctx.DLZMOD_pairUi.popup) ctx.DLZMOD_pairDevices();
  return ctx.DLZMOD_pairUi.popup;
};
test("Remote Control: which controls work in which state; Show PIN says Hide PIN while shown", () => {
  reset();
  settings();
  const pg = onScreen("network");
  const card = pg.network.pair, pair = devices(pg);
  try {
    // [switch, its position, Pair a Device, Forget All Devices, Random PIN, Own PIN, Show PIN]
    for (const [p, want] of [
      [undefined, [false, false, false, false, false, false, false]],
      [{ on: false }, [true, false, false, false, false, false, false]],
      [{ on: true, own: false }, [true, true, true, true, false, true, true]],
      [{ on: true, own: true }, [true, true, true, true, true, true, true]],
    ]) {
      ctx.DLZMOD_setNetState({ pair: p });
      assert.deepStrictEqual([enabled(card.on), card.on.value, enabled(card.pairDevice), enabled(pair.forget),
        enabled(pair.random), enabled(pair.ownPin), enabled(pair.showPin)], want, JSON.stringify(p));
    }
    assert.strictEqual(pair.showPin.text, "Show PIN");
    pair.showPin.onPress();
    pair.showPin.getState();
    assert.deepStrictEqual([pair.shown, pair.showPin.text], [true, "Hide PIN"]);
    pair.showPin.onPress();
    assert.strictEqual(pair.shown, false);
    // the PIN is hidden again each time the popup opens; one at a time
    pair.showPin.onPress();
    assert.strictEqual(devices(pg), pair);
    pressIn(pair, "Close");
    assert.strictEqual(devices(pg).shown, false);
    ctx.DLZMOD_pairUi.popup.onDestroy();   // a tap outside the popup
    assert.strictEqual(ctx.DLZMOD_pairUi.popup, null);
  } finally {
    reset();
  }
});
test("Remote Control: with PIN and Devices open its part of the status alone every 3 s", () => {
  reset();
  settings();
  const pg = onScreen("network");
  try {
    devices(pg);
    ui.cmds.length = 0;
    ctx.DLZMOD_pagePoll(pg);
    assert.deepStrictEqual(ui.cmds[0], ["DLZMOD_NET", { op: "status", only: "pair" }]);
  } finally {
    reset();
  }
});
test("Remote Control: Show PIN lets pairing go on after too many wrong PINs, and only then says so to the server", () => {
  reset();
  settings();
  const pair = devices(onScreen("network")), shows = () => ui.cmds.filter((c) => c[1] && c[1].op === "pairShow").length;
  try {
    ctx.DLZMOD_setNetState({ pair: { on: true, own: true, pin: "246813", stopped: false } });
    pair.showPin.onPress();
    assert.strictEqual(shows(), 0);
    pair.showPin.onPress();
    ctx.DLZMOD_setNetState({ pair: { on: true, own: true, pin: "246813", stopped: true } });
    pair.showPin.onPress();
    assert.deepStrictEqual([pair.shown, shows()], [true, 1]);
    pair.showPin.onPress();
    assert.strictEqual(shows(), 1, "not when hiding it");
  } finally {
    reset();
  }
});
test("Remote Control: the card says how to open it, how many are paired, or that pairing stopped", () => {
  const P = { on: true, devices: 0, ips: ["192.168.1.20", "10.0.0.7"] };
  const text = (p, remote) => plain(ctx.DLZMOD_pairStatusText(p, remote));
  assert.deepStrictEqual(text(undefined, true), ["Only on the\nmixer's own screen", false]);
  assert.deepStrictEqual(text(undefined), ["", false]);
  assert.deepStrictEqual(text({ on: false }), ["From a web browser on\na phone or computer", false]);
  assert.deepStrictEqual(text(P), ["http://192.168.1.20\nNo devices paired yet", false]);
  assert.deepStrictEqual(text({ ...P, ips: [], devices: 2 }), ["Address in Settings, About\n2 devices paired", false]);
  assert.deepStrictEqual(text({ ...P, stopped: true }), ["Too many wrong PINs:\nopen Pair a Device", true]);
});
test("Remote Control: its poll's answer changes its own part alone, also before the first whole status", () => {
  try {
    ctx.DLZMOD_setNetState(undefined);
    ctx.DLZMOD_setNetState({ only: "pair", pair: { on: true, pin: "482915" } });
    assert.deepStrictEqual([ctx.DLZMOD_netState().pair.pin, ctx.DLZMOD_netState().unknown], ["482915", true]);
    ctx.DLZMOD_setNetState({ stick: true, wifi: "connected", ssid: "Home", ssh: true, pair: { on: true, pin: "482915" } });
    ctx.DLZMOD_setNetState({ only: "pair", pair: { on: true, pin: "730164" } });
    assert.deepStrictEqual(plain(ctx.DLZMOD_netState()),
      { stick: true, wifi: "connected", ssid: "Home", ssh: true, pair: { on: true, pin: "730164" } });
  } finally {
    ctx.DLZMOD_setNetState(undefined);
  }
});
test("Network: an SSH change counts as running at once, until its outcome; another change drops the mark, the server's brings it back", async () => {
  reset();
  settings();
  onScreen("about");
  ctx.DLZMOD_sshPopup();
  assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "status" }]], "the popup asks for the state");
  ui.cmds.length = 0;
  const first = ui.windows[0];
  const s = { stick: true, wifi: "connected", ssh: true, sshKeep: false, sshBusy: "" };
  ctx.DLZMOD_setNetState(s);
  try {
    first.ssh.onToggleOFF();
    assert.ok(first.closed, "the spinner takes its place");
    await tick(40);
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "ssh", on: false }]]);
    assert.strictEqual(ctx.DLZMOD_netState().sshBusy, "off");
    assert.strictEqual(ui.progress[0].text, "Turning Remote Login off…");
    ctx.DLZMOD_sshPopup();
    assert.strictEqual(enabled(ui.windows.at(-1).ssh), false, "locked meanwhile");
    ui.windows.at(-1).close();
    ui.cmds.length = 1;
    ctx.DLZMOD_netResult({ ok: true, text: "Remote Login is off" });
    assert.strictEqual(ui.progress[0].closed, true);
    assert.strictEqual(ctx.DLZMOD_netState().sshBusy, "");
    assert.deepStrictEqual([ui.popups[0].text, ui.popups[0].opts.textColor], ["Remote Login is off", "green"]);
    endQuestion(ui.popups[0], true);
    await tick(40);
    assert.ok(ctx.DLZMOD_sshUi.popup, "Remote Login comes back after the outcome");
    ctx.DLZMOD_sshSend(true, "correct horse");
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "ssh", on: true, password: "correct horse" }]);
    assert.strictEqual(ctx.DLZMOD_netState().sshBusy, "on");
    ctx.DLZMOD_netBusy("Connecting to Studio…", 150);
    assert.strictEqual(ui.progress[1].closed, true, "one spinner at a time");
    assert.strictEqual(ctx.DLZMOD_netState().sshBusy, "", "another change's spinner drops the mark");
    ctx.DLZMOD_setNetState({ ...s, sshBusy: "on" });
    assert.strictEqual(ctx.DLZMOD_netState().sshBusy, "on", "the server's status brings it back");
  } finally {
    ctx.DLZMOD_netIdle();
    ctx.DLZMOD_setNetState(undefined);
  }
});
test("Network: a spinner without an outcome gives up with No answer; an outcome stops the clock", async () => {
  reset();
  ctx.DLZMOD_netBusy("Forgetting Studio…", 0.02);
  await tick(60);
  assert.strictEqual(ui.progress[0].closed, true);
  assert.deepStrictEqual([ui.popups[0].text, ui.popups[0].opts.textColor], ["No answer from the mixer.\nTry again.", "red2"]);
  ctx.DLZMOD_netBusy("Forgetting Studio…", 0.02);
  ctx.DLZMOD_netResult({ ok: true, text: "Forgotten" });
  await tick(60);
  assert.deepStrictEqual(ui.popups.map((p) => p.text), ["No answer from the mixer.\nTry again.", "Forgotten"]);
});
test("Network: the keyboard left some other way still gets Mackie's limit and title back (#345)", () => {
  reset();
  const own = () => {
    pg.hidden = true;
  };
  const pg = { kbd: { maxInput: 36 }, onHide: own };
  ctx.app = { pageKbd: pg };
  try {
    ctx.DLZMOD_askPassword("Wi-Fi password", () => {});
    assert.strictEqual(pg.kbd.maxInput, 64);
    pg.onHide();   // the page is hidden without accept, close or cancel
    assert.strictEqual(pg.hidden, true, "the page's own onHide still runs");
    assert.deepStrictEqual([pg.kbd.maxInput, ui.titles.at(-1)], [36, ""]);
    assert.strictEqual(pg.onHide, own, "no leftover hook");
    // accept first, the hide after it: restored once, no harm twice
    ctx.DLZMOD_askPassword("x", () => {});
    ui.inputs.at(-1).accept("12345678");
    pg.onHide();
    assert.strictEqual(pg.kbd.maxInput, 36);
  } finally {
    ctx.app = undefined;
  }
});
test("Network: SSH on asks first, then a password of 8 or more on Mackie's keyboard (64 allowed, Mackie's limit back after)", async () => {
  reset();
  const kbd = keyboard();
  try {
    ctx.DLZMOD_confirmSsh();
    const c = ui.popups[0];
    assert.deepStrictEqual([c.kind, c.opts.title], ["popupConfirm", "Turn On Remote Login (SSH)?"]);
    assert.deepStrictEqual(plain(c.opts.buttons.map((b) => b.text)), ["Turn On", "Cancel"]);
    // the whole warning is here: the card does not repeat it
    for (const s of [/full control of the mixer/, /Only on a network you trust/, /Never update Linux or change its files/]) {
      assert.match(c.text, s);
    }
    assert.strictEqual(c.opts.textColor, "red2");
    assert.deepStrictEqual(ui.inputs, [], "nothing before Turn On");
    c.opts.func();
    await tick(40);
    assert.strictEqual(ui.inputs.length, 1, "once the popup has closed: the keyboard");
    assert.strictEqual(kbd.maxInput, 64);
    assert.deepStrictEqual(ui.titles, ["New password for Remote Login (8 or more characters)"]);
    ui.inputs[0].accept("1234567");
    assert.deepStrictEqual([kbd.maxInput, ui.titles.at(-1)], [36, ""], "Mackie's keyboard as it was");
    await tick(40);
    assert.deepStrictEqual(ui.cmds, []);
    assert.deepStrictEqual([ui.popups.at(-1).text, ui.popups.at(-1).opts.textColor], ["The password needs 8 to 64 characters", "red2"]);
    ctx.DLZMOD_askSshPassword();
    ui.inputs[1].accept("12345678");
    await tick(40);
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "ssh", on: true, password: "12345678" }]]);
    ctx.DLZMOD_netIdle();
    ctx.DLZMOD_askSshPassword();
    ui.inputs[2].cancel();
    await tick(40);
    assert.strictEqual(kbd.maxInput, 36, "cancelled: Mackie's limit back too");
    assert.strictEqual(ui.cmds.length, 1);
  } finally {
    ctx.app = undefined;
    ctx.DLZMOD_netIdle();
  }
});
test("Network: SSH on, cancelled at the warning, at the keyboard or with a short password: Remote Login comes back", async () => {
  reset();
  settings();
  keyboard();
  onScreen("about");
  const back = async (what) => {
    await tick(40);
    assert.ok(ctx.DLZMOD_sshUi.popup, what);
    ctx.DLZMOD_sshUi.popup.close();
  };
  try {
    ctx.DLZMOD_sshPopup();
    ui.windows[0].ssh.onToggleON();
    await tick(40);
    assert.strictEqual(ctx.DLZMOD_sshUi.popup, null, "never two popups at once");
    endQuestion(ui.popups[0], false);
    await back("the warning cancelled");
    ctx.DLZMOD_confirmSsh();
    endQuestion(ui.popups[1], true);
    await tick(40);
    assert.strictEqual(ctx.DLZMOD_sshUi.popup, null, "Turn On: the keyboard first");
    ui.inputs[0].cancel();
    await back("the keyboard cancelled");
    ctx.DLZMOD_askSshPassword();
    ui.inputs[1].accept("short");
    await tick(40);
    endQuestion(ui.popups.at(-1), true);
    await back("a short password");
  } finally {
    reset();
  }
});
test("Remote Control: on asks first, off at once; Forget All asks, in words for a random or your own PIN; Random PIN at once", async () => {
  reset();
  settings();
  const pg = onScreen("network"), card = pg.network.pair;
  try {
    ctx.DLZMOD_setNetState({ pair: { on: false } });
    card.on.onToggleON();
    const c = ui.popups[0];
    assert.deepStrictEqual([c.kind, c.opts.title], ["popupConfirm", "Turn On Remote Control?"]);
    // the whole warning is here: the card does not repeat it
    for (const s of [/change every setting and delete\nrecordings, presets and snapshots/, /Only on a network\nyou trust/, /not encrypted/]) {
      assert.match(c.text, s);
    }
    assert.strictEqual(c.opts.textColor, "red2");
    assert.deepStrictEqual(ui.cmds, [], "nothing before Turn On");
    c.opts.func();
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "pair", on: true }]]);
    assert.strictEqual(ui.progress.length, 1);
    ctx.DLZMOD_netIdle();
    card.on.onToggleOFF();
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "pair", on: false }]);
    ctx.DLZMOD_netIdle();
    for (const [own, text] of [[false, /^Paired devices are disconnected and need the new PIN\.$/],
      [true, /need your PIN again\.\nChange the PIN too if others know it\.$/]]) {
      ctx.DLZMOD_setNetState({ pair: { on: true, own } });
      const n = ui.cmds.length, w = devices(pg);
      pressIn(w, "Forget All Devices...");
      assert.ok(w.closed, "the question takes its place");
      await tick(40);
      assert.match(ui.popups.at(-1).text, text);
      endQuestion(ui.popups.at(-1), false);
      await tick(40);
      assert.strictEqual(ui.cmds.length, n, "nothing before Forget");
      assert.ok(ctx.DLZMOD_pairUi.popup, "cancelled: PIN and Devices again");
      pressIn(ctx.DLZMOD_pairUi.popup, "Forget All Devices...");
      await tick(40);
      endQuestion(ui.popups.at(-1), true);
      assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "pairForget" }]);
      await tick(40);
      assert.strictEqual(ctx.DLZMOD_pairUi.popup, null, "not under the spinner");
      ctx.DLZMOD_netResult({ ok: true, text: "All devices are forgotten." });
      endQuestion(ui.popups.at(-1), true);
      await tick(40);
      assert.ok(ctx.DLZMOD_pairUi.popup, "after the outcome: PIN and Devices again");
      ctx.DLZMOD_pairUi.popup.close();
    }
    pressIn(devices(pg), "Random PIN");
    await tick(40);
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "pairPin" }]);
    ctx.DLZMOD_netIdle();
    pressIn(devices(pg), "Own PIN...");
    await tick(40);
    ui.windows.at(-1).close();
    await tick(40);
    assert.ok(ctx.DLZMOD_pairUi.popup, "the PIN pad closed: PIN and Devices again");
  } finally {
    reset();
  }
});
