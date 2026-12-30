// Tests for the popups, status polls and cards of the mod's tabs (dlzmod-settings.js, dlzmod-panels.js).
const assert = require("assert");
const { test, reset, settings, ctx, ui, tick, enabled, settingsPage, onScreen, pinKey, NETS, PopupWindow, mackieOnDestroy,
  fakeTimers } = require("./harness");

test("popups: the mod's tab on screen repaints right after a popup closes, a hidden one does not", async () => {
  reset();
  settings();
  PopupWindow.prototype.onDestroy = mackieOnDestroy;   // as before the mod's tabs are built
  ctx.DLZMOD_popupHook.done = false;
  const pages = onScreen("network"), pg = pages.network;
  assert.notStrictEqual(PopupWindow.prototype.onDestroy, mackieOnDestroy, "the mod hooks every popup's end");
  try {
    let n = pg.updates;
    const p = new ctx.PopupWindow(undefined, {});
    p.close();
    assert.deepStrictEqual(ui.destroyed, [p], "Mackie's own end still runs");
    assert.strictEqual(pg.updates, n, "the repaint comes after it");
    await tick(5);
    assert.deepStrictEqual([pg.updates, pages.display.updates, pages.about.updates], [n + 1, 0, 0]);
    pg.visible = false;
    n = pg.updates;
    new ctx.PopupWindow(undefined, {}).close();
    await tick(5);
    assert.strictEqual(pg.updates, n, "another page on screen: nothing");
  } finally {
    ctx.app = undefined;
  }
});
test("browser: what only the mixer's own screen may do says so in a browser, and nothing on the mixer", () => {
  reset();
  assert.strictEqual(ctx.DLZMOD_screenOnly(), false);
  assert.deepStrictEqual(ui.popups, []);
  ctx.EXTERNAL = true;
  try {
    assert.strictEqual(ctx.DLZMOD_screenOnly(), true, "stop there");
    assert.strictEqual(ui.popups[0].text, "Only on the mixer's own screen");
  } finally {
    ctx.EXTERNAL = false;
  }
});
test("browser: the line under a grey button on Mackie's cards, not on the mixer", () => {
  const button = { h: 50, geomCenterX: () => 140, geomTop: () => 210 };
  const line = () => {
    const at = [];
    ctx.DLZMOD_screenLine({ drawText: (s, x, y) => at.push([s, x, y]) }, button);
    return at;
  };
  assert.deepStrictEqual(line(), []);
  ctx.EXTERNAL = true;
  try {
    assert.deepStrictEqual(line(), [["Only on the mixer's own screen", 140, 274]]);
  } finally {
    ctx.EXTERNAL = false;
  }
});
// What a paint shows (the texts and their colours; where they go stays with the screenshots)
const painter = () => ({ texts: [], rects: [], drawText(s, x, y, o) {
  this.texts.push([String(s), o && o.color]);
}, fRect(c, x, y, w) {
  this.rects.push([c, w]);
}, setParams() {} });
const shownBy = (w) => {
  const t = painter();
  w.paint(t);
  return t;
};
const words = (t) => t.texts.map((x) => x[0]);
const colourOf = (t, s) => (t.texts.find((x) => x[0] === s) || [])[1];
test("PIN and Devices: the PIN hidden until Show PIN; the addresses, paired devices, PIN kind and the wait after wrong PINs", () => {
  reset();
  settings();
  ctx.DLZMOD_pairDevices();
  const pair = ui.windows[0];
  const P = { on: true, pin: "123456", own: false, devices: 0, wait: 0, ips: ["192.168.1.20", "10.0.0.7"] };
  try {
    for (const [s, text] of [[{}, "Remote Control is off"], [{ pair: { on: false, pin: "123456" } }, "Remote Control is off"]]) {
      ctx.DLZMOD_setNetState(s);
      const w = words(shownBy(pair));
      assert.ok(w.includes(text), text);
      assert.ok(!w.some((x) => /123|•/.test(x)), "no PIN: " + text);
    }
    ctx.DLZMOD_setNetState({ pair: P });
    let t = shownBy(pair);
    assert.ok(words(t).includes("••• •••"), "hidden: the screen is often on camera");
    assert.ok(!words(t).some((x) => x.includes("123")));
    for (const s of ["No devices paired yet", "PIN", "A new one after each pairing"]) {
      assert.ok(words(t).includes(s), s);
    }
    pair.revealPin(true);
    assert.ok(words(shownBy(pair)).includes("123 456"), "Show PIN: in two groups of three");
    pair.revealPin(false);
    ctx.DLZMOD_setNetState({ pair: { ...P, devices: 1, ips: [], own: true, wait: 30 } });
    t = shownBy(pair);
    for (const s of ["1 device paired", "Address in Settings, About", "Your own PIN"]) assert.ok(words(t).includes(s), s);
    assert.strictEqual(colourOf(t, "Too many wrong PINs: wait 30 s"), "red2");
    assert.ok(!words(t).includes("Stays until you change it"), "the wait instead");
    ctx.DLZMOD_setNetState({ pair: { ...P, devices: 3, own: true } });
    t = shownBy(pair);
    for (const s of ["3 devices paired", "Stays until you change it"]) assert.ok(words(t).includes(s), s);
  } finally {
    pair.revealPin(false);
    ctx.DLZMOD_setNetState(undefined);
  }
});
test("Wi-Fi list: Connected, Saved and Not supported tags, a lock except on open networks, bars by signal; scanning, error, none", () => {
  reset();
  ctx.DLZMOD_wifiList();
  const w = ui.windows[0];
  try {
    let t = shownBy(w);
    assert.ok(words(t).includes("Looking for networks…"));
    assert.ok(!words(t).includes("Studio"), "no rows while scanning");
    ctx.DLZMOD_setWifiList({ networks: NETS });
    t = shownBy(w);
    for (const [s, tag] of [["Studio", "Connected"], ["Office", "Saved"], ["Corp", "Not supported"]]) {
      assert.ok(words(t).includes(tag), s + ": " + tag);
    }
    assert.strictEqual(colourOf(t, "Studio"), "main", "the connected one in green");
    assert.strictEqual(words(t).filter((x) => x === "lock").length, 5, "all but Cafe (open)");
    const bars = t.rects.filter((r) => r[1] === 5);
    const lit = [];
    for (let i = 0; i < bars.length; i += 4) lit.push(bars.slice(i, i + 4).filter((b) => b[0] !== "#555555").length);
    assert.deepStrictEqual(lit, [4, 3, 2, 2, 2, 1], "signal 80 60 50 40 30 20");
    assert.deepStrictEqual(bars.slice(0, 4).map((b) => b[0]), ["main", "main", "main", "main"], "the connected one's bars green");
    w.rescan();
    t = shownBy(w);
    assert.ok(words(t).includes("Looking for networks…"));
    assert.ok(!words(t).includes("Studio"), "Scan Again: the old list gone meanwhile");
    ctx.DLZMOD_setWifiList({ networks: [] });
    assert.ok(words(shownBy(w)).includes("No networks found"));
    ctx.DLZMOD_setWifiList({ networks: [], error: "The Wi-Fi stick stopped" });
    t = shownBy(w);
    assert.ok(words(t).includes("The Wi-Fi stick stopped"));
    assert.ok(!words(t).includes("No networks found"));
  } finally {
    w.close();
  }
});
test("Meters card: the subtitle for each mode; the before-fader row only with Both", () => {
  reset();
  for (const [mode, sub] of [[0, "After the fader, the main meter before it"],
    [1, "After the fader, with the level before it dimmed behind"], [2, "Before the fader"]]) {
    settings({ "dlzmod.meterMode": mode });
    const w = words(shownBy(settingsPage("display").display.meters));
    assert.ok(w.includes(sub), "mode " + mode);
    assert.strictEqual(w.includes("Before-Fader Bar"), mode === 1, "mode " + mode);
  }
});
test("Settings and Advanced: SSH's line follows the state, only while its tab is on screen; none in a browser", () => {
  reset();
  settings();
  const said = (pg) => words(shownBy(pg.about.right));
  try {
    const pg = onScreen("about"), right = pg.about.right;
    assert.ok(said(pg).includes("…"), "before the first answer");
    let n = right.updates;
    ctx.DLZMOD_setNetState({ ssh: true, sshKeep: false, sshBusy: "" });
    assert.ok(right.updates > n, "drawn right away");
    assert.ok(said(pg).includes("Advanced") && said(pg).includes("SSH is on"), said(pg).join("|"));
    pg.about.visible = false;
    n = right.updates;
    ctx.DLZMOD_setNetState({ ssh: false, sshKeep: false, sshBusy: "" });
    assert.strictEqual(right.updates, n);
    ctx.EXTERNAL = true;
    const t = said(onScreen("about"));
    assert.ok(t.includes("SSH: only on the mixer's own screen") && !t.some((s) => /SSH is/.test(s)), t.join("|"));
    assert.deepStrictEqual([enabled(ctx.app.pageSettings.dlzmod.about.ssh), enabled(ctx.app.pageSettings.dlzmod.about.support)],
      [false, true], "SSH... is grey, Logs and Backup... works");
  } finally {
    ctx.EXTERNAL = false;
    ctx.DLZMOD_setNetState(undefined);
  }
});
test("SSH: the ssh command only while SSH is on and the mixer has an address", () => {
  reset();
  settings();
  ctx.DLZMOD_sshPopup();
  const ssh = ui.windows[0];
  try {
    for (const [s, shown] of [[{ ssh: true, ip: "192.168.1.20" }, true], [{ ssh: false, ip: "192.168.1.20" }, false],
      [{ ssh: true, ip: "" }, false]]) {
      ctx.DLZMOD_setNetState({ stick: true, wifi: "connected", sshKeep: false, sshBusy: "", ...s });
      assert.strictEqual(words(shownBy(ssh)).includes("ssh root@192.168.1.20"), shown, JSON.stringify(s));
    }
  } finally {
    ctx.DLZMOD_setNetState(undefined);
  }
});
test("PIN pad: the digits so far, underscores for the rest", () => {
  reset();
  ctx.DLZMOD_pinPad("Your own PIN", () => {});
  const pad = ui.windows[0];
  assert.deepStrictEqual(words(shownBy(pad)), ["Your own PIN", "_", "_", "_", "_", "_", "_"]);
  pinKey("4").onPress();
  pinKey("2").onPress();
  assert.deepStrictEqual(words(shownBy(pad)).slice(1), ["4", "2", "_", "_", "_", "_"]);
  pad.close();
});
test("PIN and Devices: a shown PIN hides itself after 30 s; hiding it or closing the popup stops that clock", () => {
  reset();
  settings();
  const f = fakeTimers();
  ctx.DLZMOD_pairDevices();
  const pair = ui.windows[0];
  try {
    pair.revealPin(true);
    const timer = f.timeouts.at(-1);
    assert.strictEqual(timer.ms, 30000);
    timer.fn();
    assert.strictEqual(pair.shown, false);
    pair.revealPin(true);
    const id = f.timeouts.length;
    pair.revealPin(false);
    assert.strictEqual(f.cleared.at(-1), id, "the 30 s clock stopped");
    pair.revealPin(true);
    const next = f.timeouts.length;
    pair.close();
    assert.ok(f.cleared.includes(next), "closed: no clock left");
  } finally {
    f.restore();
  }
});
test("mod's tabs: the status every 3 s, only for the tab on screen and while the mixer is awake", () => {
  reset();
  settings();
  const f = fakeTimers();
  let pg;
  try {
    pg = settingsPage();
  } finally {
    f.restore();
  }
  const poll = f.intervals[0];
  assert.strictEqual(poll.ms, 3000);
  const net = ["DLZMOD_NET", { op: "status" }], time = ["DLZMOD_TIME", { op: "status" }];
  const asked = () => {
    ui.cmds.length = 0;
    poll.fn();
    return ui.cmds.slice();
  };
  for (const [tab, asks] of [["display", []], ["network", [net, time]], ["about", [net]]]) {
    pg.list.forEach((w) => (w.visible = w === pg[tab]));
    assert.deepStrictEqual(asked(), asks, tab);
    ctx.Data.data["dlzmod.sleep"] = 1;
    assert.deepStrictEqual(asked(), [], "asleep, " + tab);
    ctx.EXTERNAL = true;
    assert.deepStrictEqual(asked(), asks.slice(1), "a browser's screen stays on, and asks for the time alone, " + tab);
    ctx.EXTERNAL = false;
    ctx.Data.data["dlzmod.sleep"] = 0;
  }
  // the Modded tab has SSH's line: asked until it is known and while it changes, never in a browser
  const state = (s) => ctx.DLZMOD_setNetState(s && { ssh: false, sshKeep: false, sshBusy: "", ...s });
  try {
    for (const [s, asks] of [[undefined, [net]], [{}, []], [{ sshBusy: "on" }, [net]]]) {
      state(s);
      assert.deepStrictEqual(asked(), asks, JSON.stringify(s));
      ctx.EXTERNAL = true;
      assert.deepStrictEqual(asked(), [], "a browser, " + JSON.stringify(s));
      ctx.EXTERNAL = false;
    }
    state({});
    ctx.DLZMOD_sshPopup();
    assert.deepStrictEqual(asked(), [net], "SSH open");
    ui.windows[0].close();
  } finally {
    state(undefined);
  }
  pg.about.visible = false;
  assert.deepStrictEqual(asked(), [], "another Settings page or screen: nothing");
});
