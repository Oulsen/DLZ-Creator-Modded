// Tests for Support, the popup from the Modded tab (dlzmod-support.js): what is in it on the mixer and in a
// browser, that each question takes its place, and that it comes back afterwards.
const assert = require("assert");
const vm = require("vm");
const { test, reset, settings, onScreen, ctx, ui, plain, tick, enabled, endQuestion, pressIn, canvasLog, textsOf } =
  require("./harness");

const BACKUP = { card: true, busy: false, present: true, size: 978 * 1048576, partial: 0, local: true };
const NET = { stick: false, ssh: false, sshKeep: false, sshBusy: "", diag: false };
// the Modded tab on screen, Support opened from it; fn gets the popup
const support = async (o, fn) => {
  reset();
  settings(Object.assign({ sd: 1, usb: 1 }, o.data));
  ctx.EXTERNAL = !!o.external;
  try {
    const pages = onScreen("about");
    ctx.app.mWidgets = [];
    pages.about.support.onPress();
    await fn(ui.windows[0], pages);
  } finally {
    ctx.DLZMOD_filesIdle();
    ctx.DLZMOD_setBackupState(null);
    reset();
  }
};
const names = (popup) => ui.buttons.filter((b) => b.parent === popup && b.visible).map((b) => b.text);
const said = (popup) => {
  const t = canvasLog();
  popup.paint(t);
  return textsOf(t);
};
const isBack = async (what) => {
  await tick(5);
  const p = ctx.DLZMOD_supportUi.popup;
  assert.ok(p && !p.closed, what + ": Support again");
  return p;
};

test("Support: everything in it on the mixer; it asks for what it shows", () => support({}, (popup) => {
  assert.deepStrictEqual(ui.cmds, [["DLZMOD_BACKUP", {}], ["DLZMOD_NET", { op: "status" }]]);
  assert.strictEqual(enabled(popup.widgets.find((w) => w.onToggleON)), false, "Diagnostic Logging: not before its state is known");
  ctx.DLZMOD_setNetState(NET);
  ctx.DLZMOD_setBackupState(BACKUP);
  assert.deepStrictEqual(names(popup), ["Save Logs...", "Set Up...", "Delete...", "Close"]);
  const t = said(popup);
  for (const s of ["Support", "Logs", "Diagnostic Logging", "Remote Login (SSH)", "Installer's Backup",
    "Off. Only for people who know Linux", "1.0 GB on the SD card. Copy it to a computer, keep it private"]) {
    assert.ok(t.includes(s), s + " in " + t.join("|"));
  }
  const n = popup.updates;
  ctx.DLZMOD_setNetState(Object.assign({}, NET, { ssh: true, diag: true }));
  assert.ok(popup.updates > n, "a new state is drawn");
  assert.ok(said(popup).includes("On. Only for people who know Linux"));
  const diag = popup.widgets.find((w) => w.onToggleON);
  assert.deepStrictEqual([enabled(diag), diag.value], [true, true]);
}));
test("Support: a browser gets the logs as a download and whether there is a backup, nothing else", () =>
  support({ external: true }, (popup) => {
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_BACKUP", {}]], "no network status asked");
    ctx.DLZMOD_setBackupState(Object.assign({}, BACKUP, { local: false }));
    assert.deepStrictEqual(names(popup), ["Download Logs", "Close"]);
    assert.strictEqual(popup.widgets.filter((w) => w.onToggleON).length, 0);
    const t = said(popup);
    assert.ok(t.includes("Installer's Backup"));
    assert.ok(!t.some((s) => /SSH|Diagnostic|Remote/.test(s)), t.join("|"));
  }));
test("Support: the rows and buttons fit the screen and do not overlap", () => support({}, (popup) => {
  const { TOP, ROW_H } = vm.runInContext("DLZMOD_SUPPORT", ctx);
  assert.ok(popup.h <= 520, "the screen is 600 px high");
  const rows = popup.widgets.filter((w) => w.anchors[1] !== null).map((w) => [w.anchors[1], w.anchors[1] + w.size[1]]);
  assert.strictEqual(rows.length, 4);
  rows.forEach(([top, bottom], i) => {
    assert.ok(top > TOP + i * ROW_H && bottom < TOP + (i + 1) * ROW_H, "control " + i + " in its row");
  });
}));
test("Support: Save Logs asks as before, and Support comes back after Cancel, the outcome or a missing medium", async () => {
  await support({}, async (popup) => {
    pressIn(popup, "Save Logs...");
    assert.ok(popup.closed, "the question takes its place");
    await tick(5);
    const q = ui.popups[0];
    assert.strictEqual(q.opts.title, "Save the Logs on the USB Drive?");
    endQuestion(q, false);
    pressIn(await isBack("Cancel"), "Save Logs...");
    await tick(5);
    endQuestion(ui.popups[1], true);
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_FILES", { op: "logs" }]);
    await tick(5);
    assert.strictEqual(ctx.DLZMOD_supportUi.popup, null, "not under the message while it saves");
    ctx.DLZMOD_filesResult({ ok: true, title: "Save Logs", text: "Saved.", left: { n: 1, names: ["x"] } });
    const out = ui.popups.at(-1);
    // its button opens the list of what is missing, in the place of this message
    ctx.app.mWidgets.push({});
    out.opts.buttons[0].onPress.call({ parent: { destroy: () => out.opts.onDestroy.call(out) } });
    await tick(5);
    assert.strictEqual(ctx.DLZMOD_supportUi.popup, null, "the second message first");
    ctx.app.mWidgets.length = 0;
    endQuestion(ui.popups.at(-1), true);
    await isBack("the outcome");
  });
  await support({ data: { sd: 0, usb: 0 } }, async (popup) => {
    pressIn(popup, "Save Logs...");
    await tick(5);
    assert.match(ui.popups[0].text, /^The mixer sees no SD card or USB drive/);
    endQuestion(ui.popups[0], true);
    await isBack("no medium");
  });
});
test("Support: Save Logs from the message about a crash opens no Support afterwards", () => support({}, async (popup) => {
  popup.close();
  ctx.DLZMOD_askSaveLogs();
  endQuestion(ui.popups[0], true);
  ctx.DLZMOD_filesResult({ ok: true, title: "Save Logs", text: "Saved." });
  endQuestion(ui.popups[1], true);
  await tick(5);
  assert.strictEqual(ctx.DLZMOD_supportUi.popup, null);
}));
test("Support: Diagnostic Logging asks on or off as before, runs behind the spinner, and Support comes back", () =>
  support({}, async (popup) => {
    let p = popup;
    for (const [diag, button, text] of [[false, "Turn On", /off by itself after 7 days of use/],
      [true, "Turn Off", /about 2 minutes after a start/]]) {
      ctx.DLZMOD_setNetState(Object.assign({}, NET, { diag }));
      const flip = (w) => w.widgets.find((x) => x.onToggleON)[diag ? "onToggleOFF" : "onToggleON"]();
      flip(p);
      await tick(5);
      let q = ui.popups.at(-1);
      assert.deepStrictEqual([q.opts.title, q.opts.buttons[0].text], [button + " Diagnostic Logging?", button]);
      assert.match(q.text, text);
      const n = ui.cmds.filter((c) => c[1].op === "diag").length;
      endQuestion(q, false);
      p = await isBack("Cancel");
      assert.strictEqual(ui.cmds.filter((c) => c[1].op === "diag").length, n, "Cancel: nothing sent");
      flip(p);
      await tick(5);
      q = ui.popups.at(-1);
      endQuestion(q, true);
      assert.match(ui.progress.at(-1).text, diag ? /off…$/ : /on…$/);
      assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "diag", on: !diag }]);
      ctx.DLZMOD_netResult({ ok: true, text: "done", title: "Diagnostic Logging" });
      assert.strictEqual(ui.popups.at(-1).opts.title, "Diagnostic Logging", "the result under its own title");
      endQuestion(ui.popups.at(-1), true);
      p = await isBack("the outcome");
    }
  }));
test("Support: Remote Login opens in its place, and closing that brings Support back", () => support({}, async (popup) => {
  pressIn(popup, "Set Up...");
  assert.ok(popup.closed);
  await tick(5);
  const ssh = ctx.DLZMOD_sshUi.popup;
  assert.ok(ssh);
  assert.strictEqual(ctx.DLZMOD_supportUi.popup, null, "one popup at a time");
  pressIn(ssh, "Close");
  await isBack("closed");
}));
test("Support: a question from the server takes the screen, from Support and from Remote Login", async () => {
  for (const ask of [() => ctx.DLZMOD_askUpdate({ sum: "a", version: "v0.2.0" }),
    () => ctx.DLZMOD_askSettings({ id: "a", mod: "v0.9.0", made: "" })]) {
    for (const open of [() => {}, (popup) => (popup.close(), ctx.DLZMOD_sshPopup())]) {
      await support({}, async (popup) => {
        open(popup);
        const top = ui.windows.at(-1);
        ask();
        assert.ok(top.closed);
        ctx.app.mWidgets.push({});   // the question
        await tick(5);
        assert.deepStrictEqual([ctx.DLZMOD_supportUi.popup, ctx.DLZMOD_sshUi.popup], [null, null], "nothing under or over it");
      });
    }
  }
});
test("Support: the backup's row and Delete..., asked first with the reminder to copy it; Support comes back (#57)", () =>
  support({}, async (popup) => {
    const row = () => ctx.DLZMOD_backupText();
    assert.strictEqual(row(), "…", "before the first answer");
    assert.strictEqual(popup.bk.visible, false);
    for (const [s, text, visible] of [
      [BACKUP, /^1\.0 GB on the SD card\. Copy it to a computer, keep it private$/, true],
      [Object.assign({}, BACKUP, { local: false }), /^1\.0 GB on the SD card/, false],
      [{ card: true, present: false, size: 0, partial: 0, local: true }, /^None on the card: only a new install makes one$/, false],
      [{ card: true, present: false, size: 0, partial: 5e8, local: true }, /^Unfinished \(500 MB\)$/, true],
      [{ card: false, local: true }, /^The mixer cannot read the card's files$/, false],
      [{ card: true, busy: true, local: true }, /^Shown when the recording has finished$/, false],
    ]) {
      ctx.DLZMOD_setBackupState(s);
      assert.match(row(), text, JSON.stringify(s));
      assert.strictEqual(popup.bk.visible, visible, "button: " + JSON.stringify(s));
    }
    ctx.DLZMOD_setBackupState(BACKUP);
    assert.strictEqual(enabled(popup.bk), true);
    assert.deepStrictEqual(plain(popup.bk.colors), ["deny", "red"]);
    ui.cmds.length = 0;
    pressIn(popup, "Delete...");
    await tick(5);
    const q = ui.popups[0];
    assert.strictEqual(q.opts.title, "Delete the Installer's Backup?");
    assert.match(q.text, /^Only a new install can make it again\./);
    assert.match(q.text, /Copy it to a computer first and keep it private:\nthe folder dlzmod-backup on the SD card\.$/);
    assert.ok(!/password/i.test(q.text));
    endQuestion(q, false);
    assert.deepStrictEqual(ui.cmds, [], "Cancel: nothing sent");
    pressIn(await isBack("Cancel"), "Delete...");
    await tick(5);
    endQuestion(ui.popups[1], true);
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_BACKUP_DELETE", {}]);
    await tick(5);
    assert.strictEqual(ctx.DLZMOD_supportUi.popup, null, "the answer first");
    for (const [ok, color] of [[true, "green"], [false, "red2"]]) {
      ctx.DLZMOD_backupResult({ ok, text: "x" });
      assert.strictEqual(ui.popups.at(-1).opts.textColor, color);
    }
    endQuestion(ui.popups.at(-1), true);
    await isBack("the answer");
    // a phone or a state without a backup: no question
    for (const s of [Object.assign({}, BACKUP, { local: false }), { card: true, local: true }]) {
      ctx.DLZMOD_setBackupState(s);
      const n = ui.popups.length;
      ctx.DLZMOD_askBackupDelete();
      assert.strictEqual(ui.popups.length, n, JSON.stringify(s));
    }
  }));
test("Support: it does not come back once the Modded tab is gone from the screen", () => support({}, async (popup, pages) => {
  pressIn(popup, "Save Logs...");
  await tick(5);
  pages.about.visible = false;
  endQuestion(ui.popups[0], false);
  await tick(5);
  assert.strictEqual(ctx.DLZMOD_supportUi.popup, null);
}));
