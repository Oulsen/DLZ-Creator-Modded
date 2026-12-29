// Tests for Download Settings, Load Settings and the question on the mixer's screen (dlzmod-settingsfile.js).
const assert = require("assert");
const { ctx, ui, test, reset, settings, settingsPage, plain, tick, hrefs } = require("./harness");

const FILE = { name: "dlzmod-settings-xs-2026-12-19-1030.tar", size: 1200000 };
const answer = (status, text, o = {}) => {
  ctx.fetch = (url, opts) => {
    ui.fetches.push({ url, opts });
    if (o.fail) return Promise.reject(new Error("offline"));
    if (o.hold) return new Promise(() => {});
    return Promise.resolve({ ok: status === 200, status, text: () => Promise.resolve(text),
      headers: { get: (k) => (k.toLowerCase() === "content-type" ? o.type || "text/plain; charset=utf-8" : null) } });
  };
};
test("settings file: the Modded tab's two buttons are for a browser only", () => {
  reset();
  settings();
  assert.strictEqual(settingsPage("about").about.dlSettings.visible, false);
  assert.strictEqual(settingsPage("about").about.ldSettings.visible, false);
  ctx.EXTERNAL = true;
  try {
    const pg = settingsPage("about");
    assert.deepStrictEqual([pg.about.dlSettings.visible, pg.about.dlSettings.text], [true, "Download Settings"]);
    assert.deepStrictEqual([pg.about.ldSettings.visible, pg.about.ldSettings.text], [true, "Load Settings..."]);
    assert.ok(pg.about.dlSettings.anchors[0] + pg.about.dlSettings.size[0] < pg.about.ldSettings.anchors[0], "side by side");
  } finally {
    ctx.EXTERNAL = false;
  }
});
test("Download Settings: a busy mixer and no answer get a message, else the .tar downloads", async () => {
  reset();
  for (const [status, text] of [[503, /busy with a recording/], [0, /did not answer/], [500, /did not answer/]]) {
    ui.popups.length = 0;
    ui.links.length = 0;
    ctx.fetch = (url, opts) => (ui.fetches.push({ url, opts: plain(opts) }),
      status ? Promise.resolve({ ok: false, status }) : Promise.reject(new Error("offline")));
    ctx.DLZMOD_downloadSettings();
    await tick(20);
    assert.deepStrictEqual(ui.fetches.at(-1), { url: "/dlzmod-settings.tar", opts: { method: "HEAD", cache: "no-store" } });
    assert.match(ui.popups.at(-1).text, text, String(status));
    assert.strictEqual(ui.popups.at(-1).opts.title, "Download Settings");
    assert.deepStrictEqual(hrefs(), [], "nothing downloaded");
  }
  let header = null;
  ctx.fetch = () => Promise.resolve({ ok: true, status: 200, headers: { get: (k) => (k === "X-DLZMod-Left-Out" ? header : null) } });
  ctx.DLZMOD_downloadSettings();
  await tick(20);
  assert.deepStrictEqual(hrefs(), ["/dlzmod-settings.tar"]);
  assert.strictEqual(ui.toasts.at(-1), "Downloading the settings");
  // files that are not in it are named, not only logged on the mixer
  header = encodeURIComponent(JSON.stringify({ n: 3, names: ["Größe.wav", "Show"] }));
  ctx.DLZMOD_downloadSettings();
  await tick(20);
  assert.strictEqual(hrefs().length, 2, "downloaded all the same");
  assert.match(ui.popups.at(-1).text, /not everything is in:\nGröße\.wav\nShow\nand 1 more\n/);
  assert.match(ctx.DLZMOD_settingsLeftOut("%"), /not everything is in:\nsome files\n/);
  assert.strictEqual(ctx.DLZMOD_settingsLeftOut(null), "");
});
test("Load Settings: the picker takes one .tar; the wrong file gets a message and is not sent", () => {
  reset();
  ctx.DLZMOD_settingsPick();
  assert.strictEqual(ui.pickers.length, 1);
  const p = ui.pickers[0];
  assert.deepStrictEqual([p.type, p.multiple, p.accept, p.hidden], ["file", undefined, ".tar", true]);
  ctx.DLZMOD_settingsPick();
  assert.deepStrictEqual(ui.attached, [ui.pickers[1]], "one picker in the page");
  ui.pickers[1].files = [FILE];
  ui.pickers[1].onchange();
  assert.deepStrictEqual(ui.attached, [], "answered: out of the page");
  assert.match(ui.popups.at(-1).text, /^dlzmod-settings-xs-2026-12-19-1030\.tar \(1\.\d MB\)\nThe mixer's screen then asks to load it\.$/);
  for (const [files, text] of [[[], /^Choose one settings file/], [[FILE, FILE], /^Choose one settings file/],
    [[{ name: "notes.tar", size: 9 }], /^notes\.tar is not a settings file/], [[{ name: "dlzmod-v0.2.0.tar", size: 9 }], /is not a settings file/],
    [[{ name: FILE.name, size: 0 }], /wrong size/], [[{ name: FILE.name, size: 256 * 1024 * 1024 + 1 }], /wrong size/]]) {
    reset();
    answer(200, "");
    ctx.DLZMOD_settingsSend(files);
    assert.strictEqual(ui.popups.length, 1, JSON.stringify(files));
    assert.strictEqual(ui.popups[0].kind, "message");
    assert.match(ui.popups[0].text, text);
    assert.strictEqual(ui.popups[0].opts.title, "Load Settings");
    assert.deepStrictEqual(ui.fetches, []);
  }
});
test("Load Settings: Send sends the file itself and shows the mixer's answer; one at a time", async () => {
  reset();
  answer(200, "The settings file is on the mixer.\nConfirm on the mixer's screen.");
  ctx.DLZMOD_settingsSend([FILE]);
  assert.deepStrictEqual(ui.fetches, [], "nothing before Send");
  ui.popups[0].yes();
  await tick(20);
  assert.strictEqual(ui.toasts.at(-1), "Sending: " + FILE.name);
  const { url, opts } = ui.fetches[0];
  assert.strictEqual(url, "/dlzmod-settings-upload");
  assert.strictEqual(opts.method, "POST");
  assert.strictEqual(opts.body, FILE, "the file, not read into the page");
  assert.match(ui.popups.at(-1).text, /^The settings file is on the mixer\./);
  assert.strictEqual(ctx.DLZMOD_settingsFile.busy, false);
  const gone = "This browser is not paired with the mixer any more,\nor Remote Control is off. Reload this page.";
  for (const [status, text, o, want] of [[400, "This is not a settings file.", {}, "This is not a settings file."],
    [403, "<!DOCTYPE html>", { type: "text/html" }, gone], [500, "", {}, "The mixer refused it (HTTP 500)."],
    [0, "", { fail: true }, "The upload did not get through. Try again."]]) {
    reset();
    answer(status, text, o);
    ctx.DLZMOD_settingsSend([FILE]);
    ui.popups[0].yes();
    await tick(20);
    assert.strictEqual(ui.popups.at(-1).text, want, String(status));
    assert.strictEqual(ctx.DLZMOD_settingsFile.busy, false);
  }
  reset();
  answer(200, "", { hold: true });
  ctx.DLZMOD_settingsSend([FILE]);
  ui.popups[0].yes();
  await tick(20);
  const late = (() => {
    ctx.DLZMOD_settingsFile.busy = false;
    ctx.DLZMOD_settingsSend([FILE]);
    ctx.DLZMOD_settingsFile.busy = true;
    return ui.popups.at(-1);
  })();
  late.yes();
  assert.strictEqual(ui.fetches.length, 1, "nothing sent twice");
  ctx.DLZMOD_settingsPick();
  assert.deepStrictEqual(ui.pickers, [], "no picker while one is sent");
  assert.match(ui.popups.at(-1).text, /^Settings are being sent to the mixer\./);
  ctx.DLZMOD_settingsFile.busy = false;
});
test("Load Settings: the mixer's screen asks with what is in the file, Load and Cancel answer by the file's id", () => {
  reset();
  ctx.app = ctx.app || { mWidgets: [] };
  ctx.DLZMOD_askSettings(null);
  ctx.DLZMOD_askSettings({ mod: "v0.9.0" });
  assert.deepStrictEqual(ui.popups, [], "nothing without the file's id");
  ctx.DLZMOD_askSettings({ id: "abc", mod: "v0.9.0", made: "2026-12-19T10:30", phantom: 2 });
  const p = ui.popups[0];
  assert.strictEqual(p.kind, "confirm");
  assert.strictEqual(p.opts.title, "Load These Settings?");
  assert.strictEqual(p.opts.autoCloseModal, false, "a tap next to it is no answer");
  assert.strictEqual(p.text, "v0.9.0, 2026-12-19\nThey replace the mixer's settings.\nThe sound changes right away.\nPhantom power comes on: 2 inputs");
  assert.deepStrictEqual(plain(p.opts.buttons.map((b) => b.text)), ["Load", "Cancel"]);
  p.yes();
  assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_SETTINGS_LOAD", { id: "abc", load: true }]);
  const busy = ui.progress.at(-1);
  assert.match(busy.text, /Do not switch the mixer off/);
  assert.ok(!busy.closed, "shown until the mixer answers");
  assert.strictEqual(busy.autoCloseModal, false, "not gone by a tap next to it, nor by a page that opens");
  ctx.DLZMOD_settingsResult({ ok: false, text: "The settings could not be loaded." });
  assert.ok(busy.closed);
  assert.strictEqual(ctx.DLZMOD_settingsFile.popup, null);
  const closed = [];
  p.opts.buttons[1].onPress.call({ parent: { destroy: () => closed.push(1) } });
  assert.deepStrictEqual(closed, [1]);
  assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_SETTINGS_LOAD", { id: "abc", load: false }]);
  assert.strictEqual(ctx.DLZMOD_settingsQuestion({ phantom: 1 }), "They replace the mixer's settings.\nThe sound changes right away.\nPhantom power comes on: 1 input");
  assert.strictEqual(ctx.DLZMOD_settingsQuestion({ made: "" }), "They replace the mixer's settings.\nThe sound changes right away.");
});
test("Load Settings: a newer file's question takes the earlier one's place", () => {
  reset();
  const real = ctx.app, gone = [];
  const w = (name, o) => Object.assign({ destroy: () => gone.push(name) }, o);
  ctx.app = { mWidgets: [w("other"), w("question", { DLZMOD_settingsAsk: true })] };
  try {
    ctx.DLZMOD_askSettings({ id: "new" });
  } finally {
    ctx.app = real;
  }
  assert.deepStrictEqual([gone, ui.popups.length, ui.popups[0].opts.DLZMOD_settingsAsk], [["question"], 1, true]);
  assert.deepStrictEqual(ui.cmds.filter((c) => c[0] === "DLZMOD_SETTINGS_LOAD"), [], "no Cancel: it could hit the new file");
});
test("Load Settings: connected again while loading: the popup goes, with a message; else nothing", () => {
  reset();
  ctx.DLZMOD_connected();
  assert.deepStrictEqual(ui.popups, []);
  ctx.DLZMOD_settingsWait();
  ctx.DLZMOD_connected();
  assert.ok(ui.progress.at(-1).closed);
  assert.match(ui.popups[0].text, /^The connection was lost while loading/);
});
test("Load Settings: Load's answer; the Overview after a load, a restart of the screen for another language", () => {
  reset();
  const pages = [], real = { app: ctx.app, page: ctx.E_PAGE, lang: ctx.getSelectedLang, restart: ctx.restartApp };
  let lang = "en", restarts = 0;
  ctx.app = { setPage: (p) => pages.push(p) };
  ctx.E_PAGE = { OVERVIEW: "overview" };
  ctx.getSelectedLang = () => lang;
  ctx.restartApp = () => restarts++;
  try {
    ctx.DLZMOD_settingsResult(null);
    assert.deepStrictEqual(ui.popups, []);
    // a note from the start: only the message
    ctx.DLZMOD_settingsResult({ ok: false, text: "The earlier ones are back." });
    ctx.DLZMOD_settingsWait();
    ctx.DLZMOD_settingsResult({ ok: false, text: "The settings could not be loaded." });
    assert.deepStrictEqual(pages, []);
    ctx.DLZMOD_settingsWait();
    ctx.DLZMOD_settingsResult({ ok: true, text: "The settings are loaded." });
    assert.deepStrictEqual(pages, ["overview"]);
    const [, no, yes] = ui.popups;
    assert.deepStrictEqual([yes.opts.title, yes.opts.textColor, no.opts.textColor], ["Load Settings", "green", "red2"]);
    ctx.DLZMOD_settingsWait();
    lang = "de";
    ctx.DLZMOD_settingsResult({ ok: true, text: "The settings are loaded." });
    assert.deepStrictEqual([restarts, ui.popups.length], [1, 3], "the screen restarts, no message under it");
  } finally {
    Object.assign(ctx, { app: real.app, E_PAGE: real.page, getSelectedLang: real.lang, restartApp: real.restart });
  }
});
