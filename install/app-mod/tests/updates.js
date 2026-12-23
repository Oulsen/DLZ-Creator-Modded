// Tests for the update popups, Go Back and the installer's backup (dlzmod-updates.js).
const assert = require("assert");
const { test, reset, ctx, ui, plain, relPage, relDone, settings, settingsPage } = require("./harness");

// Update and card popups (#65 and the card check)
test("update popups: the result after the start, green or red; OK tells the server it was seen", () => {
  reset();
  ctx.DLZMOD_showUpdateNote(null);
  assert.deepStrictEqual(ui.popups, []);
  ctx.DLZMOD_showUpdateNote({ ok: true, version: "v0.2.0" });
  ctx.DLZMOD_showUpdateNote({ ok: false, report: "update-report.txt" });
  ctx.DLZMOD_showUpdateNote({ ok: false });
  const [ok, bad, bare] = ui.popups;
  assert.strictEqual(ok.text, "Updated to v0.2.0.");
  assert.strictEqual(ok.opts.textColor, "green");
  assert.strictEqual(ok.opts.title, "DLZ Creator Modded update");
  assert.strictEqual(bad.text, "The update was not installed.\nSee dlzmod-logs/update-report.txt on the card.");
  assert.strictEqual(bad.opts.textColor, "red2");
  assert.match(bare.text, /\nSee dlzmod-logs on the card\.$/);
  assert.deepStrictEqual(ui.cmds, []);
  ok.opts.func();
  assert.deepStrictEqual(ui.cmds, [["DLZMOD_UPDATE_NOTE_OK", undefined]]);
  assert.strictEqual(ok.opts.buttons, undefined, "no notes stamped in (an unpatched copy): Mackie's one OK");
  assert.strictEqual(ctx.DLZMOD_versionNotes(), "");
});
test("update popups: after an update, What's New shows the notes the app was stamped with (#224)", () => {
  reset();
  const version = ctx.DLZMOD_version, notes = ctx.DLZMOD_versionNotes;
  ctx.DLZMOD_version = () => "v0.5.0";
  ctx.DLZMOD_versionNotes = () => "Mod features\n• See what changed after an update";
  try {
    ctx.DLZMOD_showUpdateNote({ ok: true, version: "v0.5.0 (dev-fa646fa)" });
    ctx.DLZMOD_showUpdateNote({ ok: true, version: "v0.4.0" });
    ctx.DLZMOD_showUpdateNote({ ok: false, report: "update-report.txt" });
    const [ok, other, bad] = ui.popups;
    assert.deepStrictEqual(plain(ok.opts.buttons.map((b) => b.text)), ["check", "What's New"]);
    assert.strictEqual(ok.opts.buttons[0].onPress, undefined, "OK stays Mackie's: it calls func");
    assert.strictEqual(other.opts.buttons, undefined, "another version than the app's: no notes of its own");
    assert.strictEqual(bad.opts.buttons, undefined, "not installed: nothing new");
    const fake = { parent: { destroy() {
      this.gone = true;
    } } };
    ok.opts.buttons[1].onPress.call(fake);
    assert.ok(fake.parent.gone);
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_UPDATE_NOTE_OK", undefined]], "What's New counts as seen too");
    const w = ui.windows.at(-1);
    const lines = [];
    w.paint({ drawText: (s) => lines.push(s), measureText: (s) => ({ width: s.length }) });
    assert.ok(lines.includes("What's New in v0.5.0 (dev-fa646fa)"), lines.join("|"));
    assert.ok(lines.includes("• See what changed after an update"), lines.join("|"));
    assert.ok(!ui.buttons.some((b) => b.parent === w && b.text === "Download" && b.visible !== false), "no Download here");
    w.close();
  } finally {
    ctx.DLZMOD_version = version;
    ctx.DLZMOD_versionNotes = notes;
  }
});
test("Mod page: What's New next to the version opens the installed version's notes; none stamped in: no button", () => {
  const notes = ctx.DLZMOD_versionNotes;
  try {
    let pg = relPage();
    assert.strictEqual(pg.about.notes.visible, false, "an unpatched copy has no notes");
    relDone();
    ctx.DLZMOD_versionNotes = () => "Mod features\n• See what changed after an update";
    pg = relPage();
    assert.notStrictEqual(pg.about.notes.visible, false);
    pg.about.notes.onPress();
    const w = ui.windows.at(-1), lines = [];
    w.paint({ drawText: (s) => lines.push(s), measureText: (s) => ({ width: s.length }) });
    assert.ok(lines.includes("• See what changed after an update"), lines.join("|"));
    assert.ok(lines.some((l) => l.startsWith("What's New in ")), lines.join("|"));
    w.close();
  } finally {
    ctx.DLZMOD_versionNotes = notes;
    relDone();
  }
});
test("notes pages: on the mixer lines are wrapped by length, as Mackie's popups do; in a browser by width", () => {
  const text = "Mod bugs fixed\n• After a restart of the mixer software, the date can drop out of recording names" +
    " and this goes on a bit";
  const useless = { measureText: () => ({ width: 1e9 }) };   // what one word per line on the mixer looked like
  ctx.$ENV = { isNode: true };
  try {
    const lines = ctx.DLZMOD_wrap(useless, text, "500 13pt", 836);
    assert.deepStrictEqual(plain(lines), ["Mod bugs fixed",
      "• After a restart of the mixer software, the date can drop out of recording names",
      "and this goes on a bit"]);
    assert.ok(lines.every((l) => l.length <= 83), "836 px: at most 83 characters a line");
  } finally {
    delete ctx.$ENV;
  }
  const byWidth = ctx.DLZMOD_wrap({ measureText: (s) => ({ width: s.length * 20 }) }, "aa bb cc", "f", 100);
  assert.deepStrictEqual(plain(byWidth), ["aa bb", "cc"]);
});
test("update popups: an update waiting asks Install or Later with both versions; only Install approves it", () => {
  reset();
  ctx.DLZMOD_setUpdateStatus({ installed: "v0.1.0" });
  try {
    ctx.DLZMOD_askUpdate(null);
    ctx.DLZMOD_askUpdate({ version: "v0.2.0" });
    assert.deepStrictEqual(ui.popups, [], "nothing without the file's checksum");
    ctx.DLZMOD_askUpdate({ sum: "abc", version: "v0.2.0" });
    const p = ui.popups[0];
    assert.strictEqual(p.kind, "confirm");
    assert.deepStrictEqual(plain(p.opts.buttons.map((b) => b.text)), ["Install", "Later"]);
    const texts = [];
    p.opts.paintCustom.call({ w: 600, h: 400 }, { drawText: (s) => texts.push(s) });
    assert.deepStrictEqual(texts.slice(0, 4), ["Current version", "v0.1.0", "Update version", "v0.2.0"]);
    assert.strictEqual(texts.length, 5, "nothing about an earlier failure");
    assert.deepStrictEqual(ui.cmds, [], "Later: nothing sent");
    p.yes();
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_UPDATE_APPROVE", { sum: "abc" }]]);
    ctx.DLZMOD_askUpdate({ sum: "abc", version: "v0.2.0", failedBefore: true });
    const again = [];
    ui.popups[1].opts.paintCustom.call({ w: 600, h: 400 }, { drawText: (s) => again.push(s) });
    assert.strictEqual(again[5], "Did not install before. Try again?");
  } finally {
    ctx.DLZMOD_setUpdateStatus(null);
  }
});
test("update popups: Install's answer and the card check's failure, green or red", () => {
  reset();
  ctx.DLZMOD_updateApproved(null);
  ctx.DLZMOD_showCardNote("");
  assert.deepStrictEqual(ui.popups, []);
  ctx.DLZMOD_updateApproved({ ok: true, text: "Switch the mixer off and on." });
  ctx.DLZMOD_updateApproved({ ok: false, text: "The file changed." });
  ctx.DLZMOD_showCardNote("The card has errors.");
  const [yes, no, card] = ui.popups;
  assert.deepStrictEqual([yes.text, yes.opts.textColor], ["Switch the mixer off and on.", "green"]);
  assert.deepStrictEqual([no.text, no.opts.textColor], ["The file changed.", "red2"]);
  assert.strictEqual(card.text, "The card has errors.\nThe mixer has no sound now. Take the card out to use it normally.");
  assert.deepStrictEqual([card.opts.title, card.opts.textColor], ["DLZ Creator Modded", "red2"]);
});
test("update popups: the Mod page's Updates row and Install button follow the server's status", () => {
  reset();
  settings();
  const pg = settingsPage();
  ctx.app = { pageSettings: { dlzmod: pg } };
  try {
    const P = { sum: "abc", version: "v0.2.0" };
    const COPY = "Copy the update's .tar and .sig to DLZDATA/dlzmod-update";
    for (const [s, text, color, install] of [
      [null, COPY, null, false],
      [{ failed: "Last update not installed: bad signature" }, "Last update not installed: bad signature", "red2", false],
      [{ pending: P, local: true }, "Update v0.2.0 is on the card", "#FFD600", true],
      [{ pending: P }, "Update v0.2.0 is on the card: install it on the mixer's own screen", "#FFD600", false],
      [{ pending: Object.assign({ approved: true }, P), local: true },
        "v0.2.0 installs at the next start: switch the mixer off and on", "#FFD600", false],
      [{ pending: { version: "v0.2.0" }, local: true }, COPY, null, false],
    ]) {
      ctx.DLZMOD_setUpdateStatus(s);
      assert.deepStrictEqual(plain(ctx.DLZMOD_updateRow()), [text, color], JSON.stringify(s));
      assert.strictEqual(pg.about.install.visible, install, "Install button: " + JSON.stringify(s));
    }
    ctx.DLZMOD_setUpdateStatus({ pending: P, local: true, installed: "v0.1.0" });
    assert.strictEqual(ctx.DLZMOD_installed(), "v0.1.0");
    pg.about.install.onPress();
    assert.strictEqual(ui.popups.length, 1, "Install asks first");
    ui.popups[0].yes();
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_UPDATE_APPROVE", { sum: "abc" }]);
    ctx.DLZMOD_setUpdateStatus({});
    assert.strictEqual(ctx.DLZMOD_installed(), "%%DLZMOD_VERSION%%", "until the server says: the stamped VERSION");
    assert.strictEqual(pg.about.upload.visible, false, "Upload Update...: not on the mixer's own screen");
  } finally {
    ctx.app = undefined;
    ctx.DLZMOD_setUpdateStatus(null);
  }
});
test("update popups: Go Back (#56) on the mixer's own screen asks first, then takes it back; the row says so", () => {
  reset();
  settings();
  const pg = settingsPage();
  ctx.app = { pageSettings: { dlzmod: pg } };
  try {
    const R = { sum: "def", version: "v0.5.0 (dev-1234567)" };
    for (const [s, visible] of [
      [null, false],
      [{ revert: R }, false],   // another device
      [{ revert: R, local: true }, true],
      [{ revert: { version: "v0.5.0" }, local: true }, false],   // no sum: nothing to go back to
      [{ revert: R, local: true, pending: { sum: "abc", version: "v0.6.1", approved: true } }, false],
    ]) {
      ctx.DLZMOD_setUpdateStatus(s);
      assert.strictEqual(pg.about.back.visible, visible, "Go Back button: " + JSON.stringify(s));
    }
    ctx.DLZMOD_setUpdateStatus({ revert: R, local: true });
    assert.strictEqual(pg.about.back.text, "Go Back...");
    pg.about.back.onPress();
    const p = ui.popups.at(-1);
    assert.strictEqual(p.kind, "confirm");
    assert.match(p.text, /^Go back to v0\.5\.0 \(dev-1234567\)\?\nThe mixer's settings stay as they are\./);
    assert.deepStrictEqual(plain(p.opts.buttons.map((b) => b.text)), ["Go Back", "Cancel"]);
    assert.deepStrictEqual(ui.cmds, [], "Cancel: nothing sent");
    p.yes();
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_UPDATE_REVERT", { sum: "def" }]);
    ctx.DLZMOD_setUpdateStatus({ revert: Object.assign({ asked: true }, R), local: true });
    assert.deepStrictEqual(plain(ctx.DLZMOD_updateRow()),
      ["Goes back to v0.5.0 (dev-1234567) at the next start: switch the mixer off and on", "#FFD600"]);
    assert.strictEqual(pg.about.back.text, "Don't Go Back");
    const n = ui.popups.length;
    pg.about.back.onPress();
    assert.strictEqual(ui.popups.length, n, "Don't Go Back: no question");
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_UPDATE_REVERT", { sum: "def", cancel: true }]);
    ctx.DLZMOD_updateReverted({ ok: true, text: "Switch the mixer off and on." });
    assert.strictEqual(ui.popups.at(-1).opts.textColor, "green");
  } finally {
    ctx.app = undefined;
    ctx.DLZMOD_setUpdateStatus(null);
  }
});
// #57: the installer's backup on the card: its row, Delete Backup... only on the mixer's own screen while
// there is something to delete, asked first with the reminder to copy it, the answer's colour
test("backup (#57): the row says what is on the card; Delete Backup... only on the screen, with a backup", () => {
  reset();
  settings();
  const pg = settingsPage();
  ctx.app = { pageSettings: { dlzmod: pg } };
  try {
    const row = () => plain(ctx.DLZMOD_backupRow())[0];
    assert.strictEqual(row(), "…", "before the first answer");
    assert.strictEqual(pg.about.bk.visible, false);
    const full = { card: true, busy: false, present: true, size: 978 * 1048576, partial: 0, local: true };
    for (const [s, text, visible] of [
      [full, /^1\.0 GB in DLZDATA\/dlzmod-backup$/, true],
      [Object.assign({}, full, { local: false }), /^1\.0 GB in DLZDATA/, false],   // a phone: shown, not deleted
      [{ card: true, present: false, size: 0, partial: 0, local: true }, /^None on the card: installing the mod again/, false],
      [{ card: true, present: false, size: 0, partial: 5e8, local: true }, /^An unfinished backup \(500 MB\)/, true],
      [{ card: false, local: true }, /^The mixer does not see the DLZDATA partition/, false],
      [{ card: true, busy: true, local: true }, /^Not looked at while the mixer records/, false],
    ]) {
      ctx.DLZMOD_setBackupState(s);
      assert.match(row(), text, JSON.stringify(s));
      assert.strictEqual(pg.about.bk.visible, visible, "button: " + JSON.stringify(s));
    }
    ctx.DLZMOD_setBackupState(full);
    pg.about.bk.getState.call(pg.about.bk);
    assert.strictEqual(pg.about.bk.enabled, true);
    const n = ui.popups.length;
    pg.about.bk.onPress();
    const p = ui.popups.at(-1);
    assert.strictEqual(ui.popups.length, n + 1);
    assert.strictEqual(p.kind, "confirm");
    assert.match(p.text, /^Delete the backup of the internal memory\?\nIt is the internal memory as it was at the\ninstall; only installing again/);
    assert.match(p.text, /Copy it to a computer first/);
    assert.match(p.text, /private: it holds the mixer's settings\.$/);
    assert.ok(!/password/i.test(p.text));
    assert.deepStrictEqual(plain(p.opts.buttons.map((b) => b.text)), ["Delete", "Cancel"]);
    assert.deepStrictEqual(ui.cmds, [], "Cancel: nothing sent");
    p.yes();
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_BACKUP_DELETE", {}]);
    // a phone or a state without a backup: no question
    for (const s of [Object.assign({}, full, { local: false }), { card: true, local: true }]) {
      ctx.DLZMOD_setBackupState(s);
      const m = ui.popups.length;
      ctx.DLZMOD_askBackupDelete();
      assert.strictEqual(ui.popups.length, m, JSON.stringify(s));
    }
    ctx.DLZMOD_backupResult({ ok: true, text: "The backup is deleted." });
    assert.strictEqual(ui.popups.at(-1).opts.textColor, "green");
    ctx.DLZMOD_backupResult({ ok: false, text: "The mixer is busy with a recording." });
    assert.strictEqual(ui.popups.at(-1).opts.textColor, "red2");
  } finally {
    ctx.app = undefined;
    ctx.DLZMOD_setBackupState(null);
  }
});
