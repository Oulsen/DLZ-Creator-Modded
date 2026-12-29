// Tests for OSC's page (dlzmod-osc.js).
const assert = require("assert");
const { ui, test, reset, ctx, settings, settingsPage, enabled, keyboard, tick, plain, rowsOf, canvasLog, textsOf } = require("./harness");

const O = { on: true, port: 8000, ips: ["192.168.1.5"], devices: [], asking: [], stopped: "" };
const send = (o) => ctx.DLZMOD_setNetState({ only: "osc", osc: Object.assign({}, O, o) });
const osc = (name, fn) => test("OSC page: " + name, async () => {
  reset();
  settings();
  const kbd = keyboard();
  const pg = settingsPage();
  ctx.app.pageSettings = { dlzmod: pg };
  pg.tabs[4].onToggleON();
  pg.pair.osc.onPress();
  try {
    await fn(pg, kbd);
  } finally {
    reset();
  }
});
const words = (w) => {
  const t = canvasLog();
  w.paint(t);
  return textsOf(t);
};
const last = () => ui.cmds.at(-1);

osc("opens from Remote, whose tab stays lit; Back; it asks for its own part alone", (pg) => {
  assert.ok(pg.osc.globalVisible() && !pg.pair.globalVisible());
  assert.deepStrictEqual(plain(pg.tabs.map((t) => t.getVal())), [false, false, false, false, true, false]);
  assert.deepStrictEqual(last(), ["DLZMOD_NET", { op: "status", only: "osc" }]);
  ui.cmds.length = 0;
  ctx.DLZMOD_pagePoll(pg);
  assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "status", only: "osc" }]]);
  pg.osc.back.onPress();
  assert.ok(!pg.osc.globalVisible() && pg.pair.globalVisible());
});
osc("the switch and buttons wait for the server's state and show it", (pg) => {
  assert.deepStrictEqual([enabled(pg.osc.on), enabled(pg.osc.port), enabled(pg.osc.devices)], [false, false, false]);
  send({ on: false });
  assert.deepStrictEqual([enabled(pg.osc.on), pg.osc.on.value, enabled(pg.osc.port)], [true, false, true]);
  pg.osc.on.onToggleON();
  assert.deepStrictEqual(last(), ["DLZMOD_NET", { op: "osc", on: true }]);
  send();
  assert.deepStrictEqual([enabled(pg.osc.on), pg.osc.on.value], [true, true]);
  pg.osc.on.onToggleOFF();
  assert.deepStrictEqual(last(), ["DLZMOD_NET", { op: "osc", on: false }]);
  // the Network part keeps what it had
  ctx.DLZMOD_setNetState({ stick: true, osc: O });
  send({ port: 9000 });
  assert.deepStrictEqual([ctx.DLZMOD_netState().stick, ctx.DLZMOD_netState().osc.port], [true, 9000]);
});
osc("where the app sends to, who asks, who is allowed, and why it stopped", (pg) => {
  send();
  let w = words(pg.osc);
  for (const s of ["192.168.1.5, port 8000", "None yet: move something in the app, it shows here"]) assert.ok(w.includes(s), s);
  assert.ok(w.some((s) => /network you trust/.test(s)));
  send({ devices: [{ ip: "10.0.0.7", port: 0 }], ips: [] });
  w = words(pg.osc);
  for (const s of ["1 device allowed", "the address in Settings, About, port 8000"]) assert.ok(w.includes(s), s);
  send({ devices: [{ ip: "10.0.0.7", port: 0 }], asking: ["10.0.0.9"], stopped: "Port 8000 is in use on the mixer. Pick another port." });
  w = words(pg.osc);
  for (const s of ["10.0.0.9 wants to control the mixer", "Port 8000 is in use on the mixer. Pick another port."]) assert.ok(w.includes(s), s);
});
osc("the list: who asks first; Allow only after a question; opens again after a tap outside", (pg) => {
  send({ asking: ["10.0.0.9"], devices: [{ ip: "10.0.0.7", port: 9000 }] });
  pg.osc.devices.onPress();
  pg.osc.devices.onPress();
  assert.strictEqual(ui.windows.length, 1);
  const list = ui.windows[0];
  const w = words(list);
  for (const s of ["10.0.0.9", "Tap to allow", "10.0.0.7", "Allowed, answers on port 9000"]) assert.ok(w.includes(s), s);
  ui.cmds.length = 0;
  rowsOf(list)[4].onup();
  assert.strictEqual(list.closed, undefined, "an empty row: nothing");
  rowsOf(list)[0].onup();
  assert.ok(list.closed);
  assert.deepStrictEqual([ui.popups[0].opts.title, ui.cmds.length], ["Allow 10.0.0.9?", 0]);
  ui.popups[0].opts.func();
  assert.deepStrictEqual(last(), ["DLZMOD_NET", { op: "oscAllow", ip: "10.0.0.9" }]);
  pg.osc.devices.onPress();
  const n = ui.windows[1].updates;
  send({ asking: ["10.0.0.9", "10.0.0.10"] });
  assert.strictEqual(ui.windows[1].updates, n + 1, "a new sender shows in the open list");
  ui.windows[1].onDestroy();
  pg.osc.devices.onPress();
  assert.strictEqual(ui.windows.length, 3);
});
osc("the list holds every device the server can have", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "../../server-mod/dlzmod-server-oscnet.js"), "utf8");
  const max = /messages: 64, devices: (\d+), asking: (\d+)/.exec(src);
  assert.strictEqual(ctx.DLZMOD_oscRows({ asking: Array(+max[2]).fill(""), devices: Array(+max[1]).fill({}) }).length, 7);
  ctx.DLZMOD_oscList();
  assert.strictEqual(rowsOf(ui.windows.at(-1)).length, 7);
});
osc("an allowed device: its answer port on the keyboard, or Remove", async (pg, kbd) => {
  send({ devices: [{ ip: "10.0.0.7", port: 9000 }] });
  const press = async (text) => {
    pg.osc.devices.onPress();
    rowsOf(ui.windows.at(-1))[0].onup();
    const w = ui.windows.at(-1);
    ui.buttons.find((b) => b.parent === w && b.text === text).onPress();
    assert.ok(w.closed);
    await tick(2);
  };
  await press("Answer Port...");
  assert.deepStrictEqual([ui.inputs.at(-1).text, kbd.maxInput], ["9000", 5]);
  ui.inputs.at(-1).accept("");
  await tick(2);
  assert.deepStrictEqual(last(), ["DLZMOD_NET", { op: "oscAnswer", ip: "10.0.0.7", port: 0 }], "empty: automatic");
  await press("Remove");
  assert.deepStrictEqual(last(), ["DLZMOD_NET", { op: "oscRemove", ip: "10.0.0.7" }]);
  const n = ui.cmds.length;
  await press("Cancel");
  assert.strictEqual(ui.cmds.length, n);
});
osc("the port: a number from 1024 to 65535, else a message", async (pg) => {
  send();
  for (const [text, port] of [["9001", 9001], ["", null], ["80", false], ["70000", false], ["8a00", false]]) {
    ui.cmds.length = ui.popups.length = 0;
    pg.osc.port.onPress();
    assert.strictEqual(ui.inputs.at(-1).text, "8000");
    ui.inputs.at(-1).accept(text);
    await tick(2);
    assert.deepStrictEqual(plain(ui.cmds), port ? [["DLZMOD_NET", { op: "oscPort", port }]] : [], text);
    assert.strictEqual(ui.popups.length, port === false ? 1 : 0, text);
  }
});
