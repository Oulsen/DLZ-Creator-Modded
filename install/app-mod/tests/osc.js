// Tests for OSC: its line on Remote Control's card and its popup (dlzmod-osc.js).
const assert = require("assert");
const { ui, test, reset, ctx, settings, onScreen, enabled, keyboard, tick, plain, rowsOf, canvasLog, textsOf,
  pressIn, endQuestion, withGlobals } = require("./harness");

const O = { on: true, port: 8000, ips: ["192.168.1.5"], devices: [], asking: [], stopped: "" };
const send = (o) => ctx.DLZMOD_setNetState({ only: "osc", osc: Object.assign({}, O, o) });
const osc = (name, fn) => test("OSC: " + name, async () => {
  reset();
  settings();
  keyboard();
  const pg = onScreen("network");
  try {
    await fn(pg);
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
const popup = () => ctx.DLZMOD_oscUi.popup;
const open = (pg) => {
  pg.network.pair.osc.onPress();
  return popup();
};

osc("opens over Network / Time, which stays on screen; one at a time; its part of the status every 3 s", (pg) => {
  assert.strictEqual(enabled(pg.network.pair.osc), false, "not before the server's state");
  send();
  assert.strictEqual(enabled(pg.network.pair.osc), true);
  const w = open(pg);
  open(pg);
  assert.strictEqual(ui.windows.length, 1);
  assert.ok(pg.network.globalVisible(), "the tab stays");
  ui.cmds.length = 0;
  ctx.DLZMOD_pagePoll(pg);
  assert.deepStrictEqual(ui.cmds[0], ["DLZMOD_NET", { op: "status", only: "osc" }]);
  pressIn(w, "Close");
  assert.ok(w.closed);
  ui.cmds.length = 0;
  ctx.DLZMOD_pagePoll(pg);
  assert.deepStrictEqual(ui.cmds[0], ["DLZMOD_NET", { op: "status" }]);
  open(pg).onDestroy();   // a tap outside the popup
  open(pg);
  assert.strictEqual(ui.windows.length, 3, "a tap outside: opens again");
});
osc("the card's line: off, who asks, why it stopped, how many are allowed", () => {
  const line = (o) => plain(ctx.DLZMOD_oscStatusText(o && Object.assign({}, O, o)));
  const one = [{ ip: "10.0.0.7", port: 0 }];
  assert.deepStrictEqual([line(null), line({ on: false, devices: one })], [["…", false], ["Off", false]]);
  assert.deepStrictEqual([line({}), line({ devices: one }), line({ devices: one.concat(one) })],
    [["On, no devices yet", false], ["On, 1 device", false], ["On, 2 devices", false]]);
  assert.deepStrictEqual(line({ asking: ["10.0.0.9"], stopped: "Stopped" }), ["10.0.0.9\nwants to control it", true]);
  assert.deepStrictEqual(line({ stopped: "Port 8000 is in use on the mixer. Pick another port." }),
    ["Not running:\ntap Settings", true], "the reason is in the popup");
  assert.deepStrictEqual(line({ ips: [], devices: one }), ["No network: connect a\ncable or Wi-Fi first", false]);
});
osc("its switch on the card waits for the server's state; on and off right away, nothing asked", (pg) => {
  const card = pg.network.pair, sw = card.oscOn;
  assert.strictEqual(enabled(sw), false);
  send({ on: false });
  assert.deepStrictEqual([enabled(sw), sw.value], [true, false]);
  ui.cmds.length = 0;
  ui.popups.length = 0;
  sw.onToggleON();
  assert.deepStrictEqual([ui.cmds, ui.popups.length], [[["DLZMOD_NET", { op: "osc", on: true }]], 0]);
  send();
  assert.deepStrictEqual([enabled(sw), sw.value], [true, true]);
  sw.onToggleOFF();
  assert.deepStrictEqual([last(), ui.popups.length], [["DLZMOD_NET", { op: "osc", on: false }], 0]);
  // the Network part keeps what it had
  ctx.DLZMOD_setNetState({ stick: true, osc: O });
  send({ port: 9000 });
  assert.deepStrictEqual([ctx.DLZMOD_netState().stick, ctx.DLZMOD_netState().osc.port], [true, 9000]);
});
osc("on the card nothing runs under its switch, into the buttons or past its room, on both models", (pg) => {
  const card = pg.network.pair, sw = card.oscOn, top = card.on;
  assert.strictEqual(sw.anchors[0], top.anchors[0], "in line with Remote Control's switch");
  const [y0, y1] = [sw.anchors[1], sw.anchors[1] + sw.size[1]];
  assert.ok(y0 > card.pairDevice.anchors[1] + 56 && y1 < card.osc.anchors[1], "between the two buttons");
  for (const lite of [1, 0]) {
    withGlobals({ LITE_MODE: lite }, () => {
      for (const o of [{ on: false }, {}, { ips: [] }, { asking: ["192.168.100.200"] },
        { stopped: "Port 8000 is in use on the mixer. Pick another port." },
        { devices: Array(5).fill({ ip: "10.0.0.7", port: 0 }) }]) {
        send(o);
        const t = canvasLog();
        card.paint(t);
        const [status, dx, y, style] = t.texts.at(-1), lines = status.split("\n"), title = t.texts.at(-2);
        assert.strictEqual(title[0], "Control With OSC");
        for (const [x, st] of [[dx, style], [title[1], title[3]]]) assert.ok(x + st.max <= sw.anchors[0] - 4, status);
        // at most 8 px a character in Mackie's 13pt: whole, not squeezed
        assert.ok(lines.every((l) => l.length * 8 <= style.max), status);
        assert.ok(y + (lines.length - 1) * 10 + 10 <= card.osc.anchors[1] - 8, status);
      }
    });
  }
});
osc("the popup says on or off and where its switch is; Port waits for the server's state", (pg) => {
  const w = open(pg);
  assert.strictEqual(enabled(w.port), false);
  send({ on: false });
  assert.strictEqual(enabled(w.port), true);
  assert.ok(["Off", "Its switch is next to Control With OSC"].every((s) => words(w).includes(s)), words(w).join("|"));
  assert.ok(!ui.widgets.some((x) => x.parent === w && x.onToggleON), "one switch, on the card");
  send();
  assert.ok(["On", "For apps such as TouchOSC, QLab, Companion"].every((s) => words(w).includes(s)),
    words(w).join("|"));
});
osc("where the app sends to, who is allowed, and why it stopped", (pg) => {
  send();
  const popupWords = words(open(pg));
  for (const s of ["192.168.1.5, port 8000", "None yet: move something in the app,\nits device shows here."]) {
    assert.ok(popupWords.includes(s), s);
  }
  assert.ok(!popupWords.some((s) => /trust|pretend/.test(s)), "the warning is in the question");
  send({ devices: [{ ip: "10.0.0.7", port: 0 }, { ip: "10.0.0.8", port: 9000 }], ips: [], asking: ["10.0.0.9"],
    stopped: "Port 8000 is in use on the mixer. Pick another port." });
  const w = words(popup());
  assert.strictEqual(popup().port.text, "Change Port");
  for (const s of ["10.0.0.7", "Allowed", "Allowed, port 9000", "10.0.0.9", "Tap to allow",
    "No network: connect a cable or Wi-Fi first", "Port 8000 is in use on the mixer. Pick another port."]) {
    assert.ok(w.includes(s), s);
  }
  assert.ok(w.indexOf("10.0.0.9") < w.indexOf("10.0.0.7"), "who asks first");
});
osc("Allow only after a question; the popup makes room for it and comes back, whatever the answer", async (pg) => {
  send({ asking: ["10.0.0.9"], devices: [{ ip: "10.0.0.7", port: 9000 }] });
  for (const yes of [true, false]) {
    const w = open(pg);
    ui.cmds.length = ui.popups.length = 0;
    rowsOf(w)[4].onup();
    assert.strictEqual(w.closed, undefined, "an empty row: nothing");
    rowsOf(w)[0].onup();
    assert.ok(w.closed);
    await tick(40);
    assert.deepStrictEqual([ui.popups[0].opts.title, popup(), ui.cmds.length], ["Allow 10.0.0.9?", null, 0]);
    const { text, textColor } = ui.popups[0].opts;
    assert.ok(/network you trust/.test(text) && /could pretend/.test(text) && text.split("\n").length <= 3, text);
    assert.strictEqual(textColor, "red2");
    endQuestion(ui.popups[0], yes);
    assert.deepStrictEqual(ui.cmds.filter((c) => c[1].op === "oscAllow").length, yes ? 1 : 0);
    await tick(40);
    assert.ok(popup() && !popup().closed, "back");
    popup().close();
  }
});
osc("a new sender shows in the open popup", (pg) => {
  send({ asking: ["10.0.0.9"] });
  const w = open(pg), n = w.updates;
  send({ asking: ["10.0.0.9", "10.0.0.10"] });
  assert.strictEqual(w.updates, n + 1);
});
osc("the popup holds every device the server can have", (pg) => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "../../server-mod/dlzmod-server-oscnet.js"), "utf8");
  const max = /messages: 64, devices: (\d+), asking: (\d+)/.exec(src);
  assert.strictEqual(ctx.DLZMOD_oscRows({ asking: Array(+max[2]).fill(""), devices: Array(+max[1]).fill({}) }).length, 7);
  const rows = rowsOf(open(pg));
  assert.strictEqual(rows.length, 7);
  assert.ok(rows.at(-1).anchors[1] + rows.at(-1).size[1] <= 460 - 18 - 50, "above Close");
});
// taps on the number pad: digits, "<" takes one away, "ok" and "cancel"
const type = async (...keys) => {
  const pad = ui.windows.at(-1), at = ui.buttons.findLastIndex((b) => b.text === "1");
  for (const k of keys) {
    if (k === "cancel") pressIn(pad, "Cancel");
    else ui.buttons[at + (k === "ok" ? 11 : k === "<" ? 9 : k === "0" ? 10 : k - 1)].onPress();
  }
  await tick(40);
  return pad;
};
const pads = () => ui.inputs.length;   // questions on the full keyboard

osc("an allowed device: its answer port on the number pad, or Remove; the popup comes back", async (pg) => {
  send({ devices: [{ ip: "10.0.0.7", port: 9000 }] });
  const press = async (text) => {
    if (!popup()) open(pg);
    rowsOf(popup())[0].onup();
    await tick(40);
    const w = ui.windows.at(-1);
    pressIn(w, text);
    assert.ok(w.closed);
    await tick(40);
  };
  await press("Change Answer Port");
  const pad = ui.windows.at(-1);
  assert.deepStrictEqual([pads(), pad.value, popup()], [0, "9000", null]);
  await type("<", "<", "<", "<");
  assert.deepStrictEqual([pad.value, pad.done.enabled], ["", true]);
  assert.ok(words(pad).includes("Automatic") && words(pad).includes("1024 to 65535, empty: automatic"));
  await type("ok");
  assert.deepStrictEqual(last(), ["DLZMOD_NET", { op: "oscAnswer", ip: "10.0.0.7", port: 0 }], "empty: automatic");
  assert.ok(popup());
  await press("Change Answer Port");
  await type("9", "0", "0", "1", "ok");
  assert.deepStrictEqual(last(), ["DLZMOD_NET", { op: "oscAnswer", ip: "10.0.0.7", port: 9001 }]);
  await press("Remove");
  assert.deepStrictEqual(last(), ["DLZMOD_NET", { op: "oscRemove", ip: "10.0.0.7" }]);
  assert.ok(popup());
  const n = ui.cmds.length;
  await press("Cancel");
  assert.strictEqual(ui.cmds.length, n);
  assert.ok(popup());
  send({ devices: [{ ip: "10.0.0.7", port: 0 }] });
  await press("Change Answer Port");
  assert.ok(words(ui.windows.at(-1)).includes("Automatic"), "none set yet");
});
osc("the port: on the number pad, from the present one; OK only from 1024 to 65535, no message", async (pg) => {
  send();
  open(pg).port.onPress();
  await tick(40);
  const pad = ui.windows.at(-1);
  assert.deepStrictEqual([pads(), pad.value, pad.done.enabled], [0, "8000", true]);
  assert.ok(words(pad).includes("1024 to 65535, usually 8000"));
  assert.ok(!words(pad).includes("_"), "a port may have four digits");
  await type("9");
  assert.strictEqual(pad.value, "9", "the first digit replaces the present port");
  for (const [text, ok] of [["", false], ["80", false], ["1023", false], ["1024", true], ["8001", true], ["65535", true],
    ["65536", false], ["00800", false]]) {
    while (pad.value) await type("<");
    await type(...text);
    assert.deepStrictEqual([pad.value, pad.done.enabled], [text, ok], text);
  }
  await type("7");
  assert.strictEqual(pad.value, "7", "a sixth digit starts over");
  ui.cmds.length = 0;
  await type("0", "0", "1", "ok");
  assert.deepStrictEqual(plain(ui.cmds.filter((c) => c[1].op === "oscPort")), [["DLZMOD_NET", { op: "oscPort", port: 7001 }]]);
  assert.strictEqual(ui.popups.length, 0);
  assert.ok(popup(), "OSC again");
});
osc("the port: Cancel and a tap outside change nothing and go back to OSC", async (pg) => {
  send();
  for (const end of [() => type("9", "0", "0", "0", "cancel"), () => ui.windows.at(-1).onDestroy()]) {
    open(pg).port.onPress();
    await tick(40);
    ui.cmds.length = 0;
    await end();
    await tick(40);
    assert.ok(!ui.cmds.some((c) => c[1].op === "oscPort"));
    assert.ok(popup());
    popup().close();
  }
});
osc("why the server did not do it takes the popup's place, and the popup comes back once it is read", async (pg) => {
  for (const text of ["5 devices at most.\nRemove one first.",
    "That device is not heard any more.\nSend something from it again.", "The card could not save it.",
    "Port 8000 is in use on the mixer. Pick another port."]) {
    send({ asking: ["10.0.0.9"] });
    const w = open(pg);
    ui.popups.length = 0;
    ctx.DLZMOD_netResult({ ok: false, title: "OSC", text });
    assert.deepStrictEqual([!!w.closed, popup() === null, ui.popups.map((p) => p.text)], [true, true, [text]], text);
    await tick(40);
    assert.strictEqual(popup(), null, "not before it is read");
    endQuestion(ui.popups[0], false);
    await tick(40);
    assert.ok(popup() && popup() !== w, "back");
    popup().close();
  }
});
osc("the popup does not come back over another page", async (pg) => {
  send();
  open(pg).port.onPress();
  await tick(40);
  pg.network.hide();
  await type("cancel");
  assert.strictEqual(popup(), null);
});
