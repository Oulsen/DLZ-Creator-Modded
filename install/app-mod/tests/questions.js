// Tests for the look of the mod's buttons and questions (dlzmod-panels.js): red for what deletes or replaces, as
// Mackie's Factory Reset, green for the normal next step, white text on all of them.
const assert = require("assert");
const { ctx, ui, test, reset, settings, settingsPage, plain, modText, APP_DIR } = require("./harness");

const GO = ["confirm", "main"], RED = ["deny", "red"];
const REL = { state: "newer", installed: "v0.5.0", version: "v0.5.1", size: 1200000 };
const BACKUP = { card: true, busy: false, present: true, size: 1e9, partial: 0, local: true };
const net = (s, ask) => () => {
  ctx.DLZMOD_setNetState(s);
  ask();
};
const backup = (s) => () => {
  ctx.DLZMOD_setBackupState(Object.assign({}, BACKUP, s));
  ctx.DLZMOD_askBackupDelete();
};
const NAME = "dlzmod-v0.2.0.tar";
// every question of the mod: [what opens it, its title, the text of its first button, that button's colours]
const QUESTIONS = [
  [backup({}), "Delete the Installer's Backup?", "Delete", RED],
  [backup({ present: false, partial: 5e8 }), "Delete the Unfinished Backup?", "Delete", RED],
  [() => ctx.DLZMOD_askSettings({ id: "a", mod: "v0.9.0", made: "" }), "Load These Settings?", "Load", RED],
  [net({ pair: { on: true, own: true } }, () => ctx.DLZMOD_confirmPairForget()), "Forget All Devices?", "Forget", RED],
  [() => ctx.DLZMOD_wifiPick({ ssid: "Studio", active: true }), "Forget This Network?", "Forget", RED],
  [() => ctx.DLZMOD_confirmPair(), "Turn On Remote Control?", "Turn On", GO],
  [() => ctx.DLZMOD_confirmSsh(), "Turn On SSH?", "Turn On", GO],
  [net({ diag: false }, () => ctx.DLZMOD_askDiag()), "Turn On Diagnostic Logging?", "Turn On", GO],
  [net({ diag: true }, () => ctx.DLZMOD_askDiag()), "Turn Off Diagnostic Logging?", "Turn Off", GO],
  [() => ctx.DLZMOD_askUpdate({ sum: "a", version: "v0.2.0" }), "Install This Update?", "Install", GO],
  [() => ctx.DLZMOD_askRelease(REL), "Download This Update?", "Download", GO],
  [() => ctx.DLZMOD_askRevert({ sum: "a", version: "v0.4.0" }), "Go Back to v0.4.0?", "Go Back", GO],
  [() => ctx.DLZMOD_uploadFiles([{ name: NAME, size: 9 }, { name: NAME + ".sig", size: 64 }]), "Send This Update to the Mixer?", "Send", GO],
  [() => ctx.DLZMOD_settingsSend([{ name: "dlzmod-settings-xs-a.tar", size: 9 }]), "Send These Settings to the Mixer?", "Send", GO],
  [() => ctx.DLZMOD_askSaveSettings(), "Where to Save the Settings?", "USB Drive", GO],
  [() => ctx.DLZMOD_askSaveLogs(), "Save the Logs on the USB Drive?", "Save", GO],
];
// of the mod's names only what is busy ends in dots: these buttons, grey meanwhile, and the spinners' texts
const DOTS = /(\.\.\.|…)$/, BUSY = ["Checking...", "Downloading...", "Copying..."];
test("questions: red for what deletes or replaces, green for the next step, the way out grey; white text", () => {
  for (const [open, title, text, colors] of QUESTIONS) {
    reset();
    settings({ sd: 1, usb: 1 });
    ctx.app = { mWidgets: [] };
    try {
      open();
      assert.strictEqual(ui.popups.length, 1, title);
      const { opts } = ui.popups[0], b = opts.buttons;
      assert.deepStrictEqual([opts.title, b[0].text, plain(b[0].colors)], [title, text, colors]);
      assert.match(b.at(-1).text, /^(Cancel|Later)$/, title);
      for (const x of b) assert.doesNotMatch(x.text, DOTS, title);
      assert.strictEqual(b.at(-1).colors, undefined, title + ": the way out is grey");
      for (const x of b) {
        assert.deepStrictEqual([x.textColor, x.textColors, x.textStyle.font], ["white", undefined, "600 16pt"], title + ": " + x.text);
      }
    } finally {
      ctx.DLZMOD_setBackupState(null);
      reset();
    }
  }
});
test("buttons: on the mod's tabs and popups white, in the size of Mackie's own", () => {
  for (const external of [false, true]) {
    reset();
    settings();
    ctx.EXTERNAL = external;
    try {
      settingsPage();
      ctx.DLZMOD_pairCodePopup();
      ctx.DLZMOD_devicesPopup();
      ctx.DLZMOD_oscPopup();
      ctx.DLZMOD_sshPopup();
      const named = ui.buttons.filter((b) => b.text);
      assert.ok(named.length > 15, "the buttons: " + named.length);
      for (const b of named) {
        assert.strictEqual(b.textColor, "white", b.text);
        assert.ok(!(b.textStyle && b.textStyle.font), "no size of its own: " + b.text);
      }
    } finally {
      reset();
    }
  }
});
test("buttons: no name ends in dots, but for what is busy", () => {
  const code = modText(APP_DIR).replace(/^\s*\/\/.*$/gm, "");
  const dotted = [...code.matchAll(/"([^"\n]*\.\.\.)"/g)].map((m) => m[1]).filter((s) => /^[A-Z]/.test(s));
  assert.deepStrictEqual(dotted.sort(), BUSY.slice().sort(), "in the mod's own texts");
  for (const external of [false, true]) {
    reset();
    settings();
    ctx.EXTERNAL = external;
    try {
      settingsPage();
      for (const open of ["pairCodePopup", "devicesPopup", "oscPopup", "sshPopup", "supportPopup"]) ctx["DLZMOD_" + open]();
      ctx.DLZMOD_oscDevice({ ip: "10.0.0.5", port: 0 });
      ctx.DLZMOD_releaseNotes({ version: "v0.2.0", notes: "x" });
      ctx.DLZMOD_devicesUi.list = [{ id: "a1", name: "Mac", kind: "Mac" }];
      ctx.DLZMOD_devicePopup("a1");
      const named = ui.buttons.filter((b) => b.text);
      assert.ok(named.length > 25, "the buttons: " + named.length);
      for (const b of named) assert.doesNotMatch(b.text, DOTS);
    } finally {
      ctx.DLZMOD_releaseState.notes = null;
      ctx.DLZMOD_devicesUi.list = [];
      reset();
    }
  }
});
test("buttons: what a caller sets itself stays, also its colours by what the button does", () => {
  reset();
  const b = ctx.DLZMOD_button({}, { text: "Set Clock", colors: ctx.DLZMOD_buttonColors("go"), textColor: "black" });
  assert.deepStrictEqual([b.text, plain(b.colors), b.textColor], ["Set Clock", GO, "black"]);
  assert.deepStrictEqual(plain(ctx.DLZMOD_buttonColors("delete")), RED);
  const press = () => {};
  assert.strictEqual(ctx.DLZMOD_popupButton("Later", "", press).onPress, press);
  assert.strictEqual("onPress" in ctx.DLZMOD_popupButton("Later"), false, "none of its own: Mackie's popup only fills in a missing one");
  assert.deepStrictEqual(plain(ctx.DLZMOD_note({ max: 5 })),
    { color: "text", font: "500 12pt", align: "left", valign: "middle", max: 5 });
});
