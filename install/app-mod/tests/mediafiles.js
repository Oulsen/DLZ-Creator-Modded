// Tests for Save Settings, Load Settings and Save Logs on the mixer's own screen (dlzmod-mediafiles.js).
const assert = require("assert");
const { ctx, ui, test, reset, settings, settingsPage, plain, enabled, rowsOf, canvasLog, textsOf, fakeTimers,
  withGlobals, screen } = require("./harness");

const file = (i, o) => Object.assign({ medium: "usb", dir: "dlzmod-settings", size: 9000, time: "2026-12-" + (10 + i) + " 09:30",
  name: "dlzmod-settings-xs-2026-12-" + (10 + i) + "-0930.tar" }, o);
const FILES = Array.from({ length: 8 }, (x, i) => file(7 - i, i === 1 ? { medium: "sd", dir: "" } : {}));
// both media in, or as given (0 none, 1 usable, 2 not supported), nothing open
const start = (o = {}) => {
  reset();
  ctx.DLZMOD_filesIdle();
  settings(Object.assign({ sd: 1, usb: 1 }, o));
};
const filesCmds = () => ui.cmds.filter((c) => c[0] === "DLZMOD_FILES").map((c) => c[1]);
const press = (popup, text) => {
  const b = popup.opts.buttons.find((x) => x.text === text), closed = [];
  assert.ok(b, text);
  b.onPress.call({ parent: { destroy: () => closed.push(1) } });
  assert.deepStrictEqual(closed, [1], text + " closes the question");
};

test("Settings and Advanced: Save and Load Settings are on the mixer's own screen only, nothing overlaps", () => {
  start();
  const a = settingsPage("about").about;
  const box = (b) => [b.anchors[0], b.anchors[1], b.anchors[0] + b.size[0], b.anchors[1] + b.size[1]];
  const all = [a.svSettings, a.openSettings, a.ssh, a.support];
  assert.deepStrictEqual(all.map((b) => b.visible), [true, true, true, true]);
  assert.deepStrictEqual(all.map((b) => b.text),
    ["Save Settings", "Load Settings", "SSH", "Logs and Backup"]);
  assert.strictEqual(ui.buttons.filter((b) => b.parent === a.right && b.visible).length, 4, "nothing else on the card");
  assert.strictEqual(a.ssh.anchors[1], a.check.anchors[1], "level with the Updates card's grey buttons");
  assert.deepStrictEqual([a.ssh.anchors[0], a.support.anchors[0]], [a.svSettings.anchors[0], a.openSettings.anchors[0]],
    "in line with the two above");
  const boxes = all.map(box);
  boxes.forEach((p, i) => boxes.slice(i + 1).forEach((q) =>
    assert.ok(p[2] <= q[0] || q[2] <= p[0] || p[3] <= q[1] || q[3] <= p[1], p + " / " + q)));
  a.svSettings.onPress();
  assert.deepStrictEqual(ui.popups.map((p) => p.opts.title), ["Where to Save the Settings?"]);
  a.openSettings.onPress();
  assert.deepStrictEqual(filesCmds(), [{ op: "list" }]);
  ctx.DLZMOD_filesIdle();
  ctx.EXTERNAL = true;
  try {
    const b = settingsPage("about").about;
    assert.deepStrictEqual([b.svSettings, b.openSettings, b.ssh, b.support].map((x) => x.visible),
      [false, false, true, true]);
    assert.deepStrictEqual([b.dlSettings, b.ldSettings, b.ssh, b.support].map(box), boxes, "each where the mixer has its own");
  } finally {
    ctx.EXTERNAL = false;
  }
});
test("Save Settings: only what is in the mixer can be picked; with nothing in it says so", () => {
  for (const [data, names] of [[{}, ["USB Drive", "SD Card", "Cancel"]], [{ usb: 0 }, ["SD Card", "Cancel"]], [{ sd: 0 }, ["USB Drive", "Cancel"]],
    [{ usb: 2 }, ["SD Card", "Cancel"]]]) {
    start(data);
    ctx.DLZMOD_askSaveSettings();
    assert.deepStrictEqual(plain(ui.popups[0].opts.buttons.map((b) => b.text)), names);
    assert.match(ui.popups[0].text, /SD card is lost when the card is written again/);
    assert.match(ui.popups[0].text, /Not in it: Wi-Fi, the lock PIN, paired devices, OSC\.$/);
  }
  for (const [data, text] of [[{ sd: 0, usb: 0 }, /^The mixer sees no SD card or USB drive/], [{ sd: 0, usb: 2 }, /Use FAT32 or exFAT\.$/]]) {
    for (const [title, open] of [["Save Settings", ctx.DLZMOD_askSaveSettings], ["Load Settings", ctx.DLZMOD_loadSettingsList],
      ["Save Logs", ctx.DLZMOD_askSaveLogs]]) {
      start(data);
      open();
      assert.deepStrictEqual([ui.popups.length, ui.popups[0].kind, ui.popups[0].opts.title], [1, "message", title]);
      assert.match(ui.popups[0].text, text);
      assert.deepStrictEqual(filesCmds(), []);
    }
  }
});
test("Save Settings: the pick is sent behind a message that stays; the answer closes it, then what is left out", () => {
  start();
  ctx.DLZMOD_askSaveSettings();
  press(ui.popups[0], "Cancel");
  assert.deepStrictEqual([filesCmds(), ui.progress.length], [[], 0]);
  press(ui.popups[0], "USB Drive");
  assert.deepStrictEqual(filesCmds(), [{ op: "save", to: "usb" }]);
  const busy = ui.progress[0];
  assert.match(busy.text, /Do not switch the mixer off\nor take the USB drive out/);
  assert.strictEqual(busy.autoCloseModal, false);
  ctx.DLZMOD_filesResult({ ok: true, title: "Save Settings", text: "saved", left: null });
  assert.ok(busy.closed);
  assert.deepStrictEqual([ui.popups.at(-1).text, ui.popups.at(-1).opts.textColor, ui.popups.at(-1).opts.buttons], ["saved", "green", undefined]);
  press(ui.popups[0], "SD Card");
  assert.deepStrictEqual(filesCmds().at(-1), { op: "save", to: "sd" });
  assert.doesNotMatch(ui.progress.at(-1).text, /USB drive/);
  ctx.DLZMOD_filesResult({ ok: true, title: "Save Settings", text: "saved", left: { n: 3, names: ["a.wav", "b"] } });
  const n = ui.popups.length;
  press(ui.popups.at(-1), "check");
  assert.strictEqual(ui.popups.length, n + 1, "after OK");
  assert.match(ui.popups.at(-1).text, /^Not everything is in the file:\na\.wav\nb\nand 1 more\nMissing, damaged/);
  ctx.DLZMOD_filesResult({ ok: false, title: "Save Settings", text: "no room" });
  assert.strictEqual(ui.popups.at(-1).opts.textColor, "red2");
  ctx.DLZMOD_filesResult(null);
  assert.strictEqual(ui.popups.at(-1).text, "no room", "nothing without an answer");
});
test("Save Logs: says where they go, and sends on Save", () => {
  start();
  ctx.DLZMOD_askSaveLogs();
  assert.strictEqual(ui.popups[0].opts.title, "Save the Logs on the USB Drive?");
  assert.match(ui.popups[0].text, /it can take a few minutes\.\nPasswords and keys are left out, network names are in it\.$/);
  assert.deepStrictEqual(filesCmds(), []);
  ui.popups[0].opts.func();
  assert.deepStrictEqual(filesCmds(), [{ op: "logs" }]);
  assert.match(ui.progress[0].text, /Leave the USB drive in/);
  start({ usb: 0 });
  ctx.DLZMOD_askSaveLogs();
  assert.strictEqual(ui.popups[0].opts.title, "Save the Logs on the SD Card?");
  assert.match(ui.popups[0].text, /With a USB drive in, it goes there\.$/);
  ctx.DLZMOD_filesIdle();
});
test("Load Settings: the list in pages, a tap sends that file; an empty list, an error, an answer too late", () => {
  start();
  ctx.$F = { shortenMid: (n, max) => (n.length <= max ? n : n.slice(0, max)) };   // Mackie's, near enough
  ctx.DLZMOD_filesListed({ files: FILES, error: "" });
  assert.strictEqual(ui.windows.length, 0, "nobody asked");
  ctx.DLZMOD_loadSettingsList();
  ctx.DLZMOD_filesListed({ files: FILES, error: "" });
  assert.ok(ui.progress[0].closed);
  const w = ui.windows[0], rows = rowsOf(w);
  const look = () => {
    const t = canvasLog();
    w.paint(t);
    return textsOf(t);
  };
  assert.strictEqual(rows.length, 6);
  assert.deepStrictEqual(look().slice(0, 7), ["Load Settings  1/2", FILES[0].name, FILES[0].time, "USB Drive", FILES[1].name, FILES[1].time, "SD Card"]);
  assert.strictEqual(look().length, 1 + 6 * 3);
  const next = ui.buttons.find((b) => b.parent === w && b.text === ">");
  assert.strictEqual(enabled(next), true);
  next.onPress();
  assert.strictEqual(look()[0], "Load Settings  2/2");
  assert.strictEqual(look().length, 1 + 2 * 3);
  assert.strictEqual(enabled(next), false);
  rows[5].onup();
  assert.strictEqual(w.closed, undefined, "an empty row: nothing");
  rows[1].onup();
  assert.ok(w.closed);
  assert.deepStrictEqual(filesCmds().at(-1), { op: "pick", medium: "usb", dir: "dlzmod-settings", name: FILES[7].name });
  assert.strictEqual(ctx.DLZMOD_filesUi.list, null);
  for (const [l, text] of [[{ files: [], error: "" }, /^No settings files found/], [{ files: [], error: "The USB drive cannot be read." }, /^The USB drive cannot be read\.$/], [{}, /^No settings/]]) {
    start();
    ctx.DLZMOD_loadSettingsList();
    ctx.DLZMOD_filesListed(l);
    assert.match(ui.popups[0].text, text);
    assert.strictEqual(ui.windows.length, 0);
  }
  // one page: no page number; a medium that could not be read is still said with the other's files
  start();
  ctx.DLZMOD_loadSettingsList();
  ctx.DLZMOD_filesListed({ files: FILES.slice(0, 2), error: "The USB drive cannot be read." });
  const t = canvasLog();
  ui.windows[0].paint(t);
  assert.deepStrictEqual([textsOf(t)[0], textsOf(t).at(-1)], ["Load Settings", "The USB drive cannot be read."]);
  const row = canvasLog();
  ctx.DLZMOD_filesRowPaint(row, FILES[1], 10);
  assert.deepStrictEqual(textsOf(row), [FILES[1].name, FILES[1].time, "SD Card"]);
  const long = canvasLog();
  ctx.DLZMOD_filesRowPaint(long, file(1, { name: "dlzmod-settings-" + "x".repeat(70) + ".tar" }), 10);
  assert.strictEqual(textsOf(long)[0].length, 42, "a long name is shortened, not squeezed");
  ctx.DLZMOD_filesIdle();
  assert.ok(ui.windows[0].closed);
});
test("Load Settings: the mixer's question about a picked file closes the message about it", () => {
  start();
  ctx.app = { mWidgets: [] };
  ctx.DLZMOD_filesSend("Reading the settings file.", { op: "pick" });
  ctx.DLZMOD_askSettings({ id: "y" });
  assert.ok(ui.progress[0].closed);
  assert.strictEqual(ctx.DLZMOD_filesUi.popup, null);
});
test("Load Settings: the question after Home closed the message leaves a popup opened since as it is", () => {
  start();
  const scr = screen(), timers = fakeTimers();
  try {
    withGlobals({ app: scr.app, PopupShowProgress: function (parent, p) {
      return scr.popup(p);
    } }, () => {
      ctx.DLZMOD_filesSend("Reading the settings file.", { op: "pick" });
      ctx.DLZMOD_filesUi.pick = true;
      scr.home();
      const other = scr.popup({ title: "Another" });
      ctx.DLZMOD_askSettings({ id: "y" });
      assert.deepStrictEqual([scr.open.length, other.drawn, scr.app.overlayBgColor], [1, true, "dim"]);
      assert.strictEqual(ctx.DLZMOD_filesUi.popup, null);
    });
  } finally {
    timers.restore();
    ctx.DLZMOD_askWaits = {};
  }
});
test("settings and logs: no answer, or connected again: the message goes with a word; else nothing", () => {
  start();
  ctx.DLZMOD_connected();
  ctx.DLZMOD_filesLost();
  assert.deepStrictEqual(ui.popups, []);
  ctx.DLZMOD_filesSend("Saving", { op: "logs" });
  ctx.DLZMOD_connected();
  assert.ok(ui.progress[0].closed);
  assert.match(ui.popups[0].text, /^The connection was lost meanwhile/);
  const f = fakeTimers();
  try {
    ctx.DLZMOD_filesSend("Saving", { op: "logs" });
    assert.strictEqual(f.timeouts[0].ms, 900000);
    f.flush();
  } finally {
    f.restore();
  }
  assert.ok(ui.progress[1].closed);
  assert.match(ui.popups[1].text, /^No answer from the mixer/);
});
