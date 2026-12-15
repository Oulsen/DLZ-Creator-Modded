// Tests for the Mod page's tabs (dlzmod-settings.js).
const assert = require("assert");
const { ctx, test, reset, settings, plain, ui, regs, settingsPage } = require("./harness");

test("Mod page: Display, Colors, Time, Network, Remote and Mod on the mixer; Display, Colors, Time and Mod in a browser", () => {
  reset();
  settings();
  assert.deepStrictEqual(plain(settingsPage().tabs.map((t) => t.text)),
    ["Display", "Colors", "Time", "Network", "Remote", "Mod"]);
  ctx.EXTERNAL = true;
  try {
    const web = settingsPage();
    assert.deepStrictEqual(plain(web.tabs.map((t) => t.text)), ["Display", "Colors", "Time", "Mod"]);
    web.tabs[3].onToggleON();
    assert.strictEqual(web.sub, 5, "its fourth tab is Mod");
    assert.deepStrictEqual(plain(web.tabs.map((t) => t.getVal())), [false, false, false, true]);
  } finally {
    ctx.EXTERNAL = false;
  }
});
test("Mod page: a tab shows its own panels; Time, Network, Remote and Mod ask for the status; leaving Remote hides the PIN", () => {
  reset();
  settings();
  const pg = settingsPage();
  const shown = () => ["screen", "meters", "colours", "time", "network", "pair", "about"].filter((k) => pg[k].visible);
  assert.deepStrictEqual(shown(), ["screen", "meters"], "Display first");
  assert.deepStrictEqual(ui.cmds, []);
  const net = [["DLZMOD_NET", { op: "status" }]], time = [["DLZMOD_TIME", { op: "status" }]];
  const rel = [["DLZMOD_RELEASE", { op: "status" }]], pair = [["DLZMOD_NET", { op: "status", only: "pair" }]];
  for (const [i, panels, asks] of [[1, ["colours"], []], [2, ["time"], time], [3, ["network"], net], [4, ["pair"], pair],
    [5, ["about"], rel.concat(net, [["DLZMOD_BACKUP", {}]])], [0, ["screen", "meters"], []]]) {
    ui.cmds.length = 0;
    pg.tabs[i].onToggleON();
    assert.deepStrictEqual(shown(), panels, "tab " + i);
    assert.deepStrictEqual(ui.cmds, asks, "tab " + i);
  }
  pg.tabs[4].onToggleON();
  pg.pair.revealPin(true);
  pg.tabs[5].onToggleON();
  assert.strictEqual(pg.pair.shown, false, "leaving Remote: the PIN hidden again");
  pg.pair.revealPin(true);
  ui.cmds.length = 0;
  pg.onShow();
  assert.strictEqual(pg.pair.shown, false, "coming back to the page: hidden");
  assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "status" }], ["DLZMOD_TIME", { op: "status" }],
    ["DLZMOD_RELEASE", { op: "status" }], ["DLZMOD_BACKUP", {}]]);
});
test("Mod page: header and meter marks follow a change from any screen; the before-fader rows only with Both", () => {
  reset();
  settings();
  const pg = settingsPage();
  assert.strictEqual(pg.screen.hideHeader.key, "dlzmod.hideHeader");
  assert.strictEqual(pg.screen.hideHeader.onToggleON, ctx.DLZMOD_applyHeader);
  assert.ok(regs["dlzmod.hideHeader"].includes(ctx.DLZMOD_applyHeader), "also when a browser changes it");
  assert.strictEqual(pg.meters.meterMarks.key, "dlzmod.meterMarks");
  assert.ok(regs["dlzmod.meterMarks"].includes(ctx.DLZMOD_applyMeterMarks));
  assert.strictEqual(pg.meters.meterMode.key, "dlzmod.meterMode");
  const rows = () => [pg.meters.preColor.visible, pg.meters.preLevel.visible];
  assert.deepStrictEqual(rows(), [false, false]);
  for (const [mode, vis] of [[1, [true, true]], [2, [false, false]]]) {
    const before = pg.meters.updates;
    ctx.Data.data["dlzmod.meterMode"] = mode;
    regs["dlzmod.meterMode"].forEach((f) => f());
    assert.deepStrictEqual(rows(), vis, "mode " + mode);
    assert.ok(pg.meters.updates > before, "repainted: hiding alone leaves the rows drawn");
  }
});
