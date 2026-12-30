// Tests for Wi-Fi, the mixer name and SSH's states (dlzmod-network.js).
const assert = require("assert");
const { ctx, test, plain, reset, settings, settingsPage, ui, tick, GREY, YELLOW, enabled, keyboard } = require("./harness");

test("Network: the Wi-Fi card's status for each state of the stick", () => {
  for (const [s, want] of [
    [{ remote: true }, ["Only on the mixer's own screen", "", GREY]],
    [{ unknown: true }, ["…", "", GREY]],
    [{ stick: false }, ["No working Wi-Fi stick", "Needs a USB Wi-Fi stick:\nnot all are supported", GREY]],
    [{ stick: true, wifi: "connected", ssid: "Studio", ip: "192.168.1.20" }, ["Studio", "192.168.1.20", "main"]],
    [{ stick: true, wifi: "connected", ssid: "", ip: "192.168.1.20" }, ["Connected", "192.168.1.20", "main"]],
    [{ stick: true, wifi: "connecting" }, ["Connecting…", "", YELLOW]],
    [{ stick: true, wifi: "unavailable" }, ["Wi-Fi stick not ready", "", GREY]],
    [{ stick: true, wifi: "disconnected" }, ["Not connected", "", GREY]],
  ]) assert.deepStrictEqual(plain(ctx.DLZMOD_wifiStatusText(s)), want, JSON.stringify(s));
});
test("SSH: its popup's status, also while a change runs", () => {
  for (const [s, want] of [
    [{ remote: true }, ["…", "Only on the mixer's own screen", GREY]],
    [{ unknown: true }, ["…", "", GREY]],
    [{ ssh: false, sshBusy: "on" }, ["Off", "Turning on…", YELLOW]],
    [{ ssh: true, sshBusy: "off" }, ["On", "Turning off…", YELLOW]],
    [{ ssh: true }, ["On", "For people who know Linux", GREY]],
    [{ ssh: false, sshKeep: true }, ["Off", "Back on at the next start", GREY]],
    [{ ssh: false }, ["Off", "For people who know Linux", GREY]],
  ]) assert.deepStrictEqual(plain(ctx.DLZMOD_sshStatusText(s)), want, JSON.stringify(s));
});
test("SSH: the same as one line for the Modded tab", () => {
  for (const [s, want] of [
    [{ remote: true }, ["…", GREY]],
    [{ unknown: true }, ["…", GREY]],
    [{ ssh: true }, ["SSH is on", GREY]],
    [{ ssh: true, sshKeep: true }, ["SSH is on", GREY]],
    [{ ssh: false }, ["SSH is off", GREY]],
    [{ ssh: false, sshKeep: true }, ["SSH is off. Back on at the next start", GREY]],
    [{ ssh: false, sshBusy: "on" }, ["SSH is off. Turning on…", YELLOW]],
    [{ ssh: true, sshBusy: "off" }, ["SSH is on. Turning off…", YELLOW]],
  ]) assert.deepStrictEqual(plain(ctx.DLZMOD_sshLine(s)), want, JSON.stringify(s));
});
test("Network: which Wi-Fi and SSH controls work in which state", () => {
  reset();
  settings();
  const wifi = settingsPage("network").network.wifi;
  ctx.DLZMOD_sshPopup();
  const ssh = ui.windows[0];
  const base = { stick: true, wifi: "connected", ssh: false, sshKeep: false, sshBusy: "" };
  try {
    // [Wi-Fi Networks, SSH switch, its position, Keep on, SSH Password]
    for (const [s, want] of [
      [base, [true, true, false, false, false]],
      [{ ...base, wifi: "unavailable" }, [false, true, false, false, false]],
      [{ ...base, stick: false }, [false, true, false, false, false]],
      [{ ...base, ssh: true }, [true, true, true, true, true]],
      [{ ...base, sshKeep: true }, [true, true, false, true, false]],
      [{ ...base, ssh: true, sshBusy: "off" }, [true, false, true, false, false]],
      [{ ...base, ssh: true, remote: true }, [true, false, true, false, false]],
    ]) {
      ctx.DLZMOD_setNetState(s);
      assert.deepStrictEqual([enabled(wifi.networks), enabled(ssh.ssh), ssh.ssh.value, enabled(ssh.keepOn),
        enabled(ssh.password)], want, JSON.stringify(s));
    }
  } finally {
    ctx.DLZMOD_setNetState(undefined);
  }
});
test("Mixer Name: the Rename button works on the screen only; the keyboard's text goes to the server as typed", async () => {
  reset();
  settings();
  const rename = settingsPage("network").network.wifi.rename;
  const kbd = keyboard();
  const base = { stick: false, wifi: "", ssh: false, name: "mackie-dlz-creator-xs", nameDefault: "mackie-dlz-creator-xs" };
  try {
    for (const [s, want] of [[base, true], [{ ...base, unknown: true }, false], [{ ...base, remote: true }, false]]) {
      ctx.DLZMOD_setNetState(s);
      assert.strictEqual(enabled(rename), want, JSON.stringify(s));
    }
    assert.strictEqual(rename.text, "Rename...");
    ctx.DLZMOD_setNetState(base);
    ui.cmds.length = 0;
    rename.onPress();
    assert.deepStrictEqual(ui.titles.at(-1), "New mixer name (empty: the original name)");
    assert.strictEqual(ui.inputs.length > 0, true);
    ui.inputs.at(-1).accept("  Studio A ");
    assert.strictEqual(kbd.maxInput, 36, "Mackie's keyboard as it was");
    await tick(5);
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "hostname", name: "Studio A" }]], "the server cleans the name");
    assert.strictEqual(ui.progress.at(-1).text, "Changing the mixer name…");
    ctx.DLZMOD_netResult({ ok: true, text: "The mixer is now called\nstudio-a.local", title: "Mixer Name" });
    assert.strictEqual(ui.popups.at(-1).opts.title, "Mixer Name");
    ui.cmds.length = 0;
    rename.onPress();
    ui.inputs.at(-1).accept("");
    await tick(5);
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "hostname", name: "" }]], "empty: back to the original name");
    ctx.DLZMOD_netIdle();
    ctx.DLZMOD_setNetState({ ...base, remote: true });
    ui.cmds.length = 0;
    ctx.DLZMOD_askMixerName();
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "status" }]], "not on another device: only a status request");
  } finally {
    ctx.DLZMOD_netIdle();
    ctx.DLZMOD_setNetState(undefined);
  }
});
