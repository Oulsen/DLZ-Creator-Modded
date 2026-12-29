// Tests for Remote Control and the Network panel's SSH (dlzmod-remote.js, dlzmod-network.js).
const assert = require("assert");
const { test, reset, settings, settingsPage, ctx, enabled, ui, tick, keyboard, plain } = require("./harness");

test("Remote Control: which controls work in which state; Show PIN says Hide PIN while shown", () => {
  reset();
  settings();
  const pg = settingsPage();
  pg.tabs[4].onToggleON();
  const pair = pg.pair;
  try {
    // [switch, its position, Forget All Devices, Random PIN, Own PIN, Show PIN]
    for (const [p, want] of [
      [undefined, [false, false, false, false, false, false]],
      [{ on: false }, [true, false, false, false, false, false]],
      [{ on: true, own: false }, [true, true, true, false, true, true]],
      [{ on: true, own: true }, [true, true, true, true, true, true]],
    ]) {
      ctx.DLZMOD_setNetState({ pair: p });
      assert.deepStrictEqual([enabled(pair.on), pair.on.value, enabled(pair.forget), enabled(pair.random),
        enabled(pair.ownPin), enabled(pair.showPin)], want, JSON.stringify(p));
    }
    assert.strictEqual(pair.showPin.text, "Show PIN");
    pair.showPin.onPress();
    pair.showPin.getState();
    assert.deepStrictEqual([pair.shown, pair.showPin.text], [true, "Hide PIN"]);
    pair.showPin.onPress();
    assert.strictEqual(pair.shown, false);
  } finally {
    pair.revealPin(false);
    ctx.DLZMOD_setNetState(undefined);
  }
});
test("Remote Control: Show PIN lets pairing go on after too many wrong PINs, and only then says so to the server", () => {
  reset();
  settings();
  const pg = settingsPage();
  pg.tabs[4].onToggleON();
  const pair = pg.pair, shows = () => ui.cmds.filter((c) => c[1] && c[1].op === "pairShow").length;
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
    pair.revealPin(false);
    ctx.DLZMOD_setNetState(undefined);
  }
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
test("Network: an SSH change counts as running at once, until its outcome; another change drops the mark, the server's brings it back", () => {
  reset();
  settings();
  const pg = settingsPage();
  pg.tabs[3].onToggleON();
  ui.cmds.length = 0;   // the tab's status request
  const ssh = pg.network.ssh;
  const s = { stick: true, wifi: "connected", ssh: true, sshKeep: false, sshBusy: "" };
  ctx.DLZMOD_setNetState(s);
  try {
    ssh.ssh.onToggleOFF();
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "ssh", on: false }]]);
    assert.strictEqual(ctx.DLZMOD_netState().sshBusy, "off");
    assert.strictEqual(ui.progress[0].text, "Turning Remote Login off…");
    assert.strictEqual(enabled(ssh.ssh), false, "locked meanwhile");
    ctx.DLZMOD_netResult({ ok: true, text: "Remote Login is off" });
    assert.strictEqual(ui.progress[0].closed, true);
    assert.strictEqual(ctx.DLZMOD_netState().sshBusy, "");
    assert.deepStrictEqual([ui.popups[0].text, ui.popups[0].opts.textColor], ["Remote Login is off", "green"]);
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
    await tick(5);
    assert.strictEqual(ui.inputs.length, 1, "once the popup has closed: the keyboard");
    assert.strictEqual(kbd.maxInput, 64);
    assert.deepStrictEqual(ui.titles, ["New password for Remote Login (8 or more characters)"]);
    ui.inputs[0].accept("1234567");
    assert.deepStrictEqual([kbd.maxInput, ui.titles.at(-1)], [36, ""], "Mackie's keyboard as it was");
    await tick(5);
    assert.deepStrictEqual(ui.cmds, []);
    assert.deepStrictEqual([ui.popups.at(-1).text, ui.popups.at(-1).opts.textColor], ["The password needs 8 to 64 characters", "red2"]);
    ctx.DLZMOD_askSshPassword();
    ui.inputs[1].accept("12345678");
    await tick(5);
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "ssh", on: true, password: "12345678" }]]);
    ctx.DLZMOD_netIdle();
    ctx.DLZMOD_askSshPassword();
    ui.inputs[2].cancel();
    await tick(5);
    assert.strictEqual(kbd.maxInput, 36, "cancelled: Mackie's limit back too");
    assert.strictEqual(ui.cmds.length, 1);
  } finally {
    ctx.app = undefined;
    ctx.DLZMOD_netIdle();
  }
});
test("Remote Control: on asks first, off at once; Forget All asks, in words for a random or your own PIN; Random PIN at once", () => {
  reset();
  settings();
  const pair = settingsPage().pair;
  try {
    ctx.DLZMOD_setNetState({ pair: { on: false } });
    pair.on.onToggleON();
    const c = ui.popups[0];
    assert.deepStrictEqual([c.kind, c.opts.title], ["popupConfirm", "Turn On Remote Control?"]);
    // the whole warning is here: the panel does not repeat it
    for (const s of [/change every setting and delete\nrecordings, presets and snapshots/, /Only on a network\nyou trust/, /not encrypted/]) {
      assert.match(c.text, s);
    }
    assert.strictEqual(c.opts.textColor, "red2");
    assert.deepStrictEqual(ui.cmds, [], "nothing before Turn On");
    c.opts.func();
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "pair", on: true }]]);
    assert.strictEqual(ui.progress.length, 1);
    ctx.DLZMOD_netIdle();
    pair.on.onToggleOFF();
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "pair", on: false }]);
    ctx.DLZMOD_netIdle();
    for (const [own, text] of [[false, /^Paired devices are disconnected and need the new PIN\.$/],
      [true, /need your PIN again\.\nChange the PIN too if others know it\.$/]]) {
      ctx.DLZMOD_setNetState({ pair: { on: true, own } });
      const n = ui.cmds.length;
      pair.forget.onPress();
      assert.match(ui.popups.at(-1).text, text);
      assert.strictEqual(ui.cmds.length, n, "nothing before Forget");
      ui.popups.at(-1).opts.func();
      assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "pairForget" }]);
      ctx.DLZMOD_netIdle();
    }
    pair.random.onPress();
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "pairPin" }]);
  } finally {
    ctx.DLZMOD_netIdle();
    ctx.DLZMOD_setNetState(undefined);
  }
});
