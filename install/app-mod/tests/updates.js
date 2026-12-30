// Tests for the update popups and Go Back (dlzmod-updates.js).
const assert = require("assert");
const { test, reset, ctx, ui, plain, relPage, relDone, settings, settingsPage, canvasLog, textsOf, scrolling,
  notesIn } = require("./harness");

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
  assert.strictEqual(ok.opts.initWidgets, undefined, "no notes stamped in (an unpatched copy): Mackie's small message");
  assert.strictEqual(ctx.DLZMOD_versionNotes(), "");
});
test("update popups: after an update, the message holds the notes the app was stamped with (#224)", () => {
  reset();
  const version = ctx.DLZMOD_version, notes = ctx.DLZMOD_versionNotes;
  ctx.DLZMOD_version = () => "v0.5.0";
  ctx.DLZMOD_versionNotes = () => "Mod features\n• See what changed after an update";
  try {
    ctx.DLZMOD_showUpdateNote({ ok: true, version: "v0.5.0 (dev-fa646fa)" });
    ctx.DLZMOD_showUpdateNote({ ok: true, version: "v0.4.0" });
    ctx.DLZMOD_showUpdateNote({ ok: false, report: "update-report.txt" });
    const [ok, other, bad] = ui.popups;
    assert.deepStrictEqual(textsOf(notesIn(ok).view()), ["Mod features", "• See what changed after an update"]);
    assert.strictEqual(ok.text, "Updated to v0.5.0 (dev-fa646fa).");
    assert.strictEqual(ok.opts.buttons, undefined, "Mackie's one OK, no What's New button");
    const text = ok.opts.h / 2 + ok.opts.textY, area = notesIn(ok);
    assert.ok(text > 50 && text + 16 < area.anchors[1], "its text is between the title and the notes: " + text);
    assert.ok(area.anchors[1] + area.h <= ok.opts.h - 85, "the notes end above the button");
    assert.strictEqual(other.opts.initWidgets, undefined, "another version than the app's: no notes of its own");
    assert.strictEqual(bad.opts.initWidgets, undefined, "not installed: nothing new");
    ok.opts.func();
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_UPDATE_NOTE_OK", undefined]]);
  } finally {
    ctx.DLZMOD_version = version;
    ctx.DLZMOD_versionNotes = notes;
  }
});
test("Modded: What's New next to the version opens the installed version's notes; none stamped in: it says so", () => {
  const notes = ctx.DLZMOD_versionNotes;
  try {
    let pg = relPage();
    pg.about.notes.onPress();   // an unpatched copy has no notes
    assert.deepStrictEqual(textsOf(scrolling(ui.windows.at(-1).notes).view()), ["No release notes."]);
    ui.windows.at(-1).close();
    relDone();
    ctx.DLZMOD_versionNotes = () => "Mod features\n• See what changed after an update";
    pg = relPage();
    pg.about.notes.onPress();
    const w = ui.windows.at(-1), t = canvasLog();
    assert.deepStrictEqual(textsOf(scrolling(w.notes).view()), ["Mod features", "• See what changed after an update"]);
    w.paint(t);
    assert.deepStrictEqual(textsOf(t), ["What's New in " + ctx.DLZMOD_version()], "no page numbers");
    assert.deepStrictEqual(ui.buttons.filter((b) => b.parent === w).map((b) => b.text), ["Close", "All Features..."],
      "no < and >");
    pg.about.notes.onPress();
    assert.strictEqual(ui.windows.at(-1), w, "one at a time");
    w.close();
    pg.about.notes.onPress();
    assert.notStrictEqual(ui.windows.at(-1), w, "closed: it opens again");
    ui.windows.at(-1).close();
  } finally {
    ctx.DLZMOD_versionNotes = notes;
    relDone();
  }
});
test("notes: on the mixer lines are wrapped by length, as Mackie's popups do; in a browser by width", () => {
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
test("update popups: Install asks first, then approves that file; the version is the server's, else the stamped one", () => {
  reset();
  settings();
  const pg = settingsPage("about");
  ctx.app = { pageSettings: { dlzmod: pg } };
  try {
    ctx.DLZMOD_setUpdateStatus({ pending: { sum: "abc", version: "v0.2.0" }, local: true, installed: "v0.1.0" });
    assert.strictEqual(ctx.DLZMOD_installed(), "v0.1.0");
    pg.about.next.onPress();
    assert.strictEqual(ui.popups.length, 1, "Install asks first");
    ui.popups[0].yes();
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_UPDATE_APPROVE", { sum: "abc" }]);
    ctx.DLZMOD_setUpdateStatus({});
    assert.strictEqual(ctx.DLZMOD_installed(), "%%DLZMOD_VERSION%%", "until the server says: the stamped VERSION");
  } finally {
    ctx.app = undefined;
    ctx.DLZMOD_setUpdateStatus(null);
  }
});
test("update popups: Go Back (#56) on the mixer's own screen asks first, then takes it back; the status says so", () => {
  reset();
  settings();
  const pg = settingsPage("about");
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
    assert.strictEqual(p.opts.title, "Go Back to v0.5.0 (dev-1234567)?");
    assert.match(p.text, /^The mixer's settings stay as they are\./);
    assert.deepStrictEqual(plain(p.opts.buttons.map((b) => b.text)), ["Go Back", "Cancel"]);
    assert.deepStrictEqual(ui.cmds, [], "Cancel: nothing sent");
    p.yes();
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_UPDATE_REVERT", { sum: "def" }]);
    ctx.DLZMOD_setUpdateStatus({ revert: Object.assign({ asked: true }, R), local: true });
    assert.strictEqual(ctx.DLZMOD_updateStatus(pg.about.step).text, "v0.5.0 (dev-1234567) comes back at the next start");
    assert.strictEqual(pg.about.next.visible, false, "the next step is the switch");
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
