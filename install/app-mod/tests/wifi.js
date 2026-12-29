// Tests for the Wi-Fi network list (dlzmod-wifi.js).
const assert = require("assert");
const { ui, test, reset, ctx, enabled, plain, keyboard, tick, rowsOf, NETS } = require("./harness");

test("Wi-Fi list: opens once and scans; up to 6 networks; rows and Scan Again wait for a scan; every way out lets it open again", () => {
  reset();
  ctx.DLZMOD_wifiList();
  const w = ui.windows[0];
  assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "scan" }]]);
  ctx.DLZMOD_wifiList();
  assert.strictEqual(ui.windows.length, 1, "already open: not twice");
  const scan = ui.buttons.find((b) => b.text === "Scan Again");
  assert.strictEqual(enabled(scan), false, "while scanning");
  const rows = rowsOf(w);
  assert.strictEqual(rows.length, 6);
  ctx.DLZMOD_setWifiList({ networks: NETS });
  assert.deepStrictEqual(plain(w.list.map((n) => n.ssid)), ["Studio", "Office", "Cafe", "Home", "Corp", "Six"]);
  assert.strictEqual(enabled(scan), true);
  scan.onPress();
  assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "scan" }]);
  rows[2].onup();
  assert.strictEqual(w.closed, undefined, "a tap during a scan: nothing");
  ctx.DLZMOD_setWifiList({ networks: [], error: "The Wi-Fi stick stopped" });
  assert.deepStrictEqual([w.list.length, w.error], [0, "The Wi-Fi stick stopped"]);
  rows[0].onup();
  assert.strictEqual(w.closed, undefined, "an empty row: nothing");
  ui.buttons.find((b) => b.parent === w && b.text === "Cancel").onPress();
  assert.strictEqual(w.closed, true);
  assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "status" }], "the card's status again");
  ctx.DLZMOD_wifiList();
  assert.strictEqual(ui.windows.length, 2, "Cancel: opens again");
  ui.windows[1].onDestroy();   // a tap outside the popup destroys it without close()
  ctx.DLZMOD_wifiList();
  assert.strictEqual(ui.windows.length, 3, "a tap outside: opens again");
  ui.windows[2].close();
});
test("Wi-Fi list: a tap closes it and connects, asks for the password, offers to forget, or says the login is not supported", async () => {
  reset();
  const kbd = keyboard();
  const tapNet = (ssid) => {
    ctx.DLZMOD_wifiList();
    const w = ui.windows.at(-1);
    ctx.DLZMOD_setWifiList({ networks: NETS });
    ui.cmds.length = 0;
    rowsOf(w)[w.list.findIndex((n) => n.ssid === ssid)].onup();
    assert.strictEqual(w.closed, true, ssid + ": the list closes first");
    assert.deepStrictEqual(ui.cmds[0], ["DLZMOD_NET", { op: "status" }]);
  };
  try {
    tapNet("Cafe");
    assert.deepStrictEqual(ui.cmds[1], ["DLZMOD_NET", { op: "connect", ssid: "Cafe", security: "open", password: "" }]);
    assert.strictEqual(ui.progress.at(-1).text, "Connecting to Cafe…");
    ctx.DLZMOD_netIdle();
    tapNet("Corp");
    assert.match(ui.popups.at(-1).text, /^Corp uses a login this mixer\ndoes not support/);
    assert.strictEqual(ui.cmds.length, 1);
    for (const [ssid, text] of [["Studio", "Studio\nThe mixer is connected to it now."], ["Office", "Office\nIt is saved on the mixer."]]) {
      tapNet(ssid);
      assert.deepStrictEqual([ui.popups.at(-1).kind, ui.popups.at(-1).text], ["popupConfirm", text]);
      assert.strictEqual(ui.cmds.length, 1, "nothing before Forget");
      ui.popups.at(-1).opts.func();
      assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "forget", ssid }]);
      ctx.DLZMOD_netIdle();
    }
    tapNet("Home");
    assert.deepStrictEqual([ui.titles.at(-1), kbd.maxInput], ["Wi-Fi password for Home", 64]);
    ui.inputs.at(-1).accept("1234567");
    await tick(5);
    assert.strictEqual(ui.popups.at(-1).text, "A Wi-Fi password has 8 to 63 characters");
    assert.strictEqual(ui.cmds.length, 1);
    tapNet("Home");
    ui.inputs.at(-1).accept("12345678");
    await tick(5);
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "connect", ssid: "Home", security: "wpa", password: "12345678" }]);
  } finally {
    ctx.app = undefined;
    ctx.DLZMOD_netIdle();
  }
});
