// Tests for the Mod page's popups, tabs and panels (dlzmod-settings.js, dlzmod-panels.js).
const assert = require("assert");
const { test, reset, settings, ctx, ui, tick, settingsPage, pinKey, NETS, PopupWindow, mackieOnDestroy,
  fakeTimers } = require("./harness");

test("popups: the Mod page repaints right after a popup closes, only while it is on screen", async () => {
  reset();
  settings();
  PopupWindow.prototype.onDestroy = mackieOnDestroy;   // as before the first Mod page
  ctx.DLZMOD_popupHook.done = false;
  const pg = settingsPage();
  assert.notStrictEqual(PopupWindow.prototype.onDestroy, mackieOnDestroy, "the Mod page hooks every popup's end");
  ctx.app = { pageSettings: { dlzmod: pg } };
  try {
    let n = pg.updates;
    const p = new ctx.PopupWindow(undefined, {});
    p.close();
    assert.deepStrictEqual(ui.destroyed, [p], "Mackie's own end still runs");
    assert.strictEqual(pg.updates, n, "the repaint comes after it");
    await tick(5);
    assert.strictEqual(pg.updates, n + 1);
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
test("Settings tabs: Knobs/Faders, the (i) of About and the Mod tab fixed, Mackie's tabs share the rest alike, edge to edge", () => {
  const geo = {};
  const banks = Array.from({ length: 6 }, (_, i) => ({ text: "t" + i, setGeometry: (x, y, w) => {
    geo[i] = [x, w];
  } }));
  ctx.DLZMOD_layoutTabs({ w: 938, banks });
  const order = [0, 1, 2, 5, 3, 4];
  const w = (i) => geo[i][1];
  assert.strictEqual(w(5), 100, "Knobs / Faders");
  assert.strictEqual(w(3), 50, "About as an (i)");
  assert.strictEqual(banks[3].text, "", "About's tab without its word");
  assert.ok(Math.abs(w(4) - 230) <= 5, "the Mod tab last, 230 and the rounding: " + w(4));
  assert.strictEqual(new Set([w(0), w(1), w(2)]).size, 1, "Mackie's tabs alike");
  for (let k = 1; k < order.length; k++) {
    assert.strictEqual(geo[order[k]][0], geo[order[k - 1]][0] + w(order[k - 1]) + 2, "2 px gaps");
  }
  assert.strictEqual(geo[4][0] + w(4), 938, "the last one ends at the edge");
  ctx.DLZMOD_layoutTabs({ w: 938 });   // before Mackie's tabs are built: nothing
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
test("Remote Control panel: the PIN hidden until Show PIN; the addresses, paired devices, PIN kind and the wait after wrong PINs", () => {
  reset();
  settings();
  const pair = settingsPage().pair;
  const P = { on: true, pin: "123456", own: false, devices: 0, wait: 0, ips: ["192.168.1.20", "10.0.0.7"] };
  try {
    for (const [s, text] of [[{ remote: true, pair: P }, "Only on the mixer's own screen"], [{}, "…"],
      [{ pair: { on: false } }, "Off: only this screen and the mixer's own controls work."]]) {
      ctx.DLZMOD_setNetState(s);
      const w = words(shownBy(pair));
      assert.ok(w.includes(text), text);
      assert.ok(!w.some((x) => /123|•/.test(x)), "no PIN: " + text);
    }
    ctx.DLZMOD_setNetState({ pair: P });
    let t = shownBy(pair);
    assert.ok(words(t).includes("••• •••"), "hidden: the screen is often on camera");
    assert.ok(!words(t).some((x) => x.includes("123")));
    for (const s of ["http://192.168.1.20  or  http://10.0.0.7", "No devices paired yet", "PIN", "A new one after each pairing"]) {
      assert.ok(words(t).includes(s), s);
    }
    pair.revealPin(true);
    assert.ok(words(shownBy(pair)).includes("123 456"), "Show PIN: in two groups of three");
    pair.revealPin(false);
    ctx.DLZMOD_setNetState({ pair: { ...P, devices: 1, ips: [], own: true, wait: 30 } });
    t = shownBy(pair);
    for (const s of ["1 device paired", "the address in Settings, About", "Your own PIN"]) assert.ok(words(t).includes(s), s);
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
test("Meters panel: the subtitle for each mode; the before-fader row only with Both", () => {
  reset();
  for (const [mode, sub] of [[0, "As Mackie shows them: after the fader, the main meter before"],
    [1, "After the fader, with the level before the fader dimmed behind"], [2, "Before the fader"]]) {
    settings({ "dlzmod.meterMode": mode });
    const w = words(shownBy(settingsPage().meters));
    assert.ok(w.includes(sub), "mode " + mode);
    assert.strictEqual(w.includes("Before-fader bar"), mode === 1, "mode " + mode);
  }
});
test("SSH card: the ssh command only while SSH is on and the mixer has an address", () => {
  reset();
  settings();
  const ssh = settingsPage().network.ssh;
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
test("Remote Control panel: a shown PIN hides itself after 30 s; hiding it earlier stops that clock", () => {
  reset();
  settings();
  const pair = settingsPage().pair;
  const f = fakeTimers();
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
  } finally {
    f.restore();
  }
});
test("Mod page: the Network and Remote status every 3 s, only while one of them is on screen and the mixer is awake; the Time panel's too", () => {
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
  const net = [["DLZMOD_NET", { op: "status" }]], time = [["DLZMOD_TIME", { op: "status" }]];
  const pair = [["DLZMOD_NET", { op: "status", only: "pair" }]];
  for (const [tab, asks] of [[0, []], [1, []], [2, time], [3, net], [4, pair], [5, []]]) {
    pg.tabs[tab].onToggleON();
    ui.cmds.length = 0;
    poll.fn();
    assert.deepStrictEqual(ui.cmds, asks, "tab " + tab);
    ctx.Data.data["dlzmod.sleep"] = 1;
    ui.cmds.length = 0;
    poll.fn();
    assert.deepStrictEqual(ui.cmds, [], "asleep, tab " + tab);
    const external = ctx.EXTERNAL;
    ctx.EXTERNAL = true;
    poll.fn();
    ctx.EXTERNAL = external;
    assert.deepStrictEqual(ui.cmds, asks, "a browser's screen stays on, tab " + tab);
    ctx.Data.data["dlzmod.sleep"] = 0;
  }
  pg.tabs[3].onToggleON();
  pg.visible = false;
  ui.cmds.length = 0;
  poll.fn();
  assert.deepStrictEqual(ui.cmds, [], "another Settings page or screen: nothing");
});
