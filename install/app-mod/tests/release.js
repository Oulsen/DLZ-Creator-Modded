// Tests for Check for Updates and Download Update (dlzmod-updates.js).
const assert = require("assert");
const { reset, settings, ctx, settingsPage, test, plain, ui, relPage, relDone } = require("./harness");

// #55: Check for Updates / Download Update (dlzmod-server.js, DLZMOD_release)
const REL = { state: "newer", installed: "v0.5.0", version: "v0.5.1", size: 1200000, summary: "Recordings are merged.",
  notes: "Recordings are merged.\n\n• one", error: "" };
// a state the server sends as the answer to the request just made (it echoes the request's ref)
const relAnswer = (s) => Object.assign({}, s, { ref: ctx.DLZMOD_releaseState.ref });
test("release: the Updates row and the left button follow what the check found", () => {
  const pg = relPage();
  try {
    const COPY = "Copy the update's .tar and .sig to DLZDATA/dlzmod-update";
    for (const [s, text, color, button] of [
      [{}, COPY, null, "Check for Updates..."],
      [{ state: "checking" }, "Looking for a new version on GitHub...", null, "Check for Updates..."],
      [REL, "v0.5.1 is available (1.2 MB)", "#FFD600", "Download Update..."],
      [Object.assign({}, REL, { state: "downloading" }), "Downloading v0.5.1...", "#FFD600", "Check for Updates..."],
      [Object.assign({}, REL, { state: "full" }), "v0.5.1 is out: it needs a full install with the installer image", "#FFD600",
        "Check for Updates..."],
      [{ state: "current", version: "v0.5.0" }, "Up to date: v0.5.0 is the latest release", null, "Check for Updates..."],
      [{ state: "error", error: "No answer from GitHub. Is the mixer online?" }, "No answer from GitHub. Is the mixer online?", "red2",
        "Check for Updates..."],
    ]) {
      ctx.DLZMOD_setRelease(s);
      assert.deepStrictEqual(plain(ctx.DLZMOD_updateRow()), [text, color], JSON.stringify(s));
      assert.strictEqual(pg.about.check.text, button, JSON.stringify(s));
    }
    // an update already on the card comes first, and Download gives way to it
    ctx.DLZMOD_setRelease(REL);
    ctx.DLZMOD_setUpdateStatus({ pending: { sum: "abc", version: "v0.5.1" }, local: true });
    assert.deepStrictEqual(plain(ctx.DLZMOD_updateRow()), ["Update v0.5.1 is on the card", "#FFD600"]);
    assert.strictEqual(pg.about.check.text, "Check for Updates...");
    // the row under Check for Updates: Install alone takes the Updates card's width (451 - 48)
    assert.deepStrictEqual([pg.about.install.x, pg.about.install.w, pg.about.usb.visible], [24, 403, false]);
    ctx.DLZMOD_setUpdateStatus({});
    // no update waiting: From USB Stick (#220) in its place
    assert.deepStrictEqual([pg.about.usb.x, pg.about.usb.w, pg.about.install.visible], [24, 403, false]);
    assert.ok(pg.about.auto, "the switch for the check by itself");
    assert.strictEqual(pg.about.auto.key, "dlzmod.updateAuto");
  } finally {
    relDone();
  }
});
test("release: Check asks the server; its answer: the question, a message or a short note", () => {
  const pg = relPage();
  try {
    pg.about.check.onPress();
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_RELEASE", { op: "check", ref: ctx.DLZMOD_releaseState.ref }]);
    ctx.DLZMOD_setRelease({ state: "checking" });
    assert.strictEqual(ui.popups.length, 0, "nothing while it checks");
    ctx.DLZMOD_setRelease(REL);
    assert.strictEqual(ui.popups.length, 1, "a new version: Download's question");
    const q = ui.popups[0];
    assert.strictEqual(q.opts.title, "DLZ Creator Modded update");
    assert.deepStrictEqual(plain(q.opts.buttons.map((b) => b.text)), ["Download", "What's New", "Later"]);
    // Download on the question
    const fake = { parent: { destroy() {
      this.gone = true;
    } } };
    q.opts.buttons[0].onPress.call(fake);
    assert.ok(fake.parent.gone);
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_RELEASE", { op: "download", ref: ctx.DLZMOD_releaseState.ref }]);
    ctx.DLZMOD_setRelease(Object.assign({}, REL, { state: "downloading" }));
    ctx.DLZMOD_setRelease(Object.assign({}, REL, { state: "done" }));
    assert.strictEqual(ui.popups.length, 1, "on the mixer's screen the server asks Install itself");
    // the button on a found version opens the question without a new check
    ctx.DLZMOD_setRelease(REL);
    ui.cmds.length = 0;
    pg.about.check.onPress();
    assert.strictEqual(ui.popups.length, 2);
    assert.deepStrictEqual(ui.cmds, []);
    // other answers to a check
    for (const [s, kind, text] of [
      [{ state: "current", installed: "v0.5.0", version: "v0.5.0" }, "message", "Up to date: v0.5.0\nThe latest release is v0.5.0."],
      [{ state: "current", installed: "", version: "v0.4.0" }, "message", "Up to date\nThe latest release is v0.4.0."],
      [{ state: "none" }, "message", "There is no release on GitHub yet."],
      [{ state: "error", error: "GitHub asks to wait (too many checks from this network)" }, "message",
        "GitHub asks to wait (too many checks from this network)"],
      [Object.assign({}, REL, { state: "full" }), "message",
        "v0.5.1 is out, but it needs a full install with the installer image:\nsee its release notes on GitHub."],
    ]) {
      ui.popups.length = 0;
      ui.toasts.length = 0;
      ctx.DLZMOD_setRelease({});
      ctx.DLZMOD_releaseSend("check");
      ctx.DLZMOD_setRelease(relAnswer(s));
      if (kind === "toast") assert.deepStrictEqual(ui.toasts, [text], JSON.stringify(s));
      else assert.deepStrictEqual(ui.popups.map((p) => p.text), [text], JSON.stringify(s));
    }
    // the check by itself (nobody asked): no popup, only the row
    ui.popups.length = 0;
    ctx.DLZMOD_setRelease(REL);
    assert.strictEqual(ui.popups.length, 0);
  } finally {
    relDone();
  }
});
test("release: a spinner while this page's check or download runs, closed by its answer", () => {
  relPage();
  try {
    ui.progress.length = 0;
    ui.popups.length = 0;
    ctx.DLZMOD_setRelease({});
    ctx.DLZMOD_releaseSend("check");
    assert.strictEqual(ui.progress.length, 1);
    assert.strictEqual(ui.progress[0].text, "Checking for updates…");
    ctx.DLZMOD_setRelease({ state: "checking" });
    assert.ok(!ui.progress[0].closed, "still checking: the spinner stays");
    ctx.DLZMOD_setRelease(REL);
    assert.ok(ui.progress[0].closed);
    assert.strictEqual(ui.popups.length, 1, "the answer: the question");
    ctx.DLZMOD_releaseSend("download");
    assert.strictEqual(ui.progress[1].text, "Downloading v0.5.1…");
    ctx.DLZMOD_setRelease(relAnswer(Object.assign({}, REL, { state: "done" })));
    assert.ok(ui.progress[1].closed);
  } finally {
    ctx.DLZMOD_relIdle();
    relDone();
  }
});
test("release: only the answer to this page's check ends it, not a state already on its way (#345)", () => {
  relPage();
  try {
    ui.popups.length = 0;
    ctx.DLZMOD_setRelease({ state: "current", installed: "v0.5.0", version: "v0.5.0" });
    ctx.DLZMOD_releaseSend("check");
    // an old "Up to date" arrives (e.g. after the page's reconnect): the check goes on
    ctx.DLZMOD_setRelease({ state: "current", installed: "v0.5.0", version: "v0.5.0", ref: ctx.DLZMOD_releaseState.ref - 1 });
    ctx.DLZMOD_setRelease({ state: "current", installed: "v0.5.0", version: "v0.5.0" });
    assert.strictEqual(ctx.DLZMOD_releaseState.asked, "check");
    assert.ok(!ui.progress.at(-1).closed, "the spinner stays");
    assert.strictEqual(ui.popups.length, 0);
    // the answer that echoes the ref ends it, and the download is offered
    ctx.DLZMOD_setRelease(relAnswer(REL));
    assert.strictEqual(ctx.DLZMOD_releaseState.asked, "");
    assert.ok(ui.progress.at(-1).closed);
    assert.strictEqual(ui.popups.length, 1, "Download's question");
    // a state after it was seen running (a check someone else started) ends it too
    ctx.DLZMOD_releaseSend("check");
    ctx.DLZMOD_setRelease({ state: "checking" });
    ctx.DLZMOD_setRelease({ state: "none" });
    assert.strictEqual(ctx.DLZMOD_releaseState.asked, "");
    // the server started again while a download ran: its first state (no ref, a new run mark) ends it
    ctx.DLZMOD_setRelease({ state: "newer", version: "v0.5.1", run: 100 });
    ctx.DLZMOD_releaseSend("download");
    ctx.DLZMOD_setRelease({ state: "newer", version: "v0.5.1", run: 100 });
    assert.strictEqual(ctx.DLZMOD_releaseState.asked, "download", "the same server's old state: still waiting");
    ctx.DLZMOD_setRelease({ state: "none", run: 200 });
    assert.strictEqual(ctx.DLZMOD_releaseState.asked, "", "a new server's state ends it");
    assert.ok(ui.progress.at(-1).closed, "no spinner left up until its timeout");
  } finally {
    ctx.DLZMOD_relIdle();
    relDone();
  }
});
test("usb stick: From USB Stick... copies with a stick in, else says how; not in a browser, not while an update waits", () => {
  let pg = relPage({ data: { usb: 1 } });
  try {
    assert.ok(pg.about.usb.visible, "on the mixer's own screen");
    ui.cmds.length = 0;
    ui.progress.length = 0;
    ui.popups.length = 0;
    ctx.DLZMOD_usbPress();
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_RELEASE", { op: "usb", ref: ctx.DLZMOD_releaseState.ref }]]);
    assert.strictEqual(ui.progress[0].text, "Copying the update from the USB stick…");
    ctx.DLZMOD_setRelease({ state: "copying", version: "v0.5.1" });
    assert.ok(!ui.progress[0].closed, "still copying: the spinner stays");
    assert.strictEqual(ctx.DLZMOD_updateRow()[0], "Copying v0.5.1 from the USB stick...");
    ctx.DLZMOD_setRelease(relAnswer({ state: "done", version: "v0.5.1", error: "" }));
    assert.ok(ui.progress[0].closed);
    assert.strictEqual(ui.popups.length, 0, "the Install question comes from the server");
    ctx.DLZMOD_usbPress();
    ctx.DLZMOD_setRelease(relAnswer({ state: "error", error: "More than one mod update on the USB stick." }));
    assert.deepStrictEqual(ui.popups.map((p) => p.text), ["More than one mod update on the USB stick."]);
    // an update waiting for Install: Install in its place
    ctx.DLZMOD_setUpdateStatus({ local: true, pending: { sum: "a".repeat(64), version: "v0.5.1" } });
    assert.ok(!pg.about.usb.visible && pg.about.install.visible);
    // one that did not install before is only offered: another update can still be fetched, and the row
    // keeps the failure and its report
    const failed = "Last update not installed: see dlzmod-logs/update-3.txt on the card";
    const again = { sum: "a".repeat(64), version: "v0.5.1", failedBefore: true };
    const back = { sum: "b".repeat(64), version: "v0.4.0" };
    ctx.DLZMOD_setRelease({ state: "" });
    ctx.DLZMOD_setUpdateStatus({ local: true, failed: failed, pending: again });
    assert.ok(pg.about.usb.visible && pg.about.install.visible && !pg.about.back.visible);
    assert.deepStrictEqual([pg.about.install.text, pg.about.usb.text], ["Install Update...", "From USB Stick..."]);
    assert.deepStrictEqual(plain(ctx.DLZMOD_updateRow()), [failed, "red2"]);
    ctx.DLZMOD_setRelease(Object.assign({}, REL, { version: "v0.5.2" }));
    assert.strictEqual(pg.about.check.text, "Download Update...");
    // with Go Back three buttons share the row (451 - 48 px): short names
    ctx.DLZMOD_setUpdateStatus({ local: true, failed: failed, pending: again, revert: back });
    assert.deepStrictEqual([pg.about.install, pg.about.usb, pg.about.back].map((b) => [b.text, b.x, b.w]),
      [["Install...", 24, 126], ["From USB...", 162, 126], ["Go Back...", 300, 126]]);
    // Install tapped again: it waits like any other
    ctx.DLZMOD_setUpdateStatus({ local: true, failed: failed, pending: Object.assign({ approved: true }, again), revert: back });
    assert.ok(!pg.about.usb.visible && !pg.about.install.visible);
    assert.match(ctx.DLZMOD_updateRow()[0], /^v0\.5\.1 installs at the next start/);
    ctx.DLZMOD_setUpdateStatus({});
    assert.strictEqual(pg.about.usb.text, "From USB Stick...");
  } finally {
    ctx.DLZMOD_relIdle();
    relDone();
  }
  // no FAT stick: greyed out, nothing sent, no popup; the line under the buttons says what it needs
  for (const [usb, xs, hint] of [
    [0, true, "USB stick: the update in a folder dlzmod-update"],
    [0, false, "USB stick: the update in a folder dlzmod-update"],
    [2, true, "The mixer cannot read this USB stick: use FAT32 or exFAT"],
    [1, true, ""],
    [1, false, ""],
  ]) {
    const p = relPage({ data: { usb: usb } });
    if (xs) ctx.LITE_MODE = 1;
    try {
      p.about.usb.getState();
      assert.strictEqual(p.about.usb.enabled, usb === 1);
      assert.strictEqual(ctx.DLZMOD_usbHint(), hint);
      if (usb !== 1) {
        ui.cmds.length = 0;
        ui.popups.length = 0;
        ctx.DLZMOD_usbPress();
        assert.deepStrictEqual([ui.cmds, ui.popups.length], [[], 0], "nothing sent, no popup");
      }
    } finally {
      delete ctx.LITE_MODE;
      relDone();
    }
  }
  pg = relPage({ external: true, data: { usb: 1 } });
  try {
    assert.ok(!pg.about.usb.visible, "a browser has Upload Update... instead");
  } finally {
    relDone();
  }
});
test("release: without internet Check for Updates is greyed out and the Updates row says why", () => {
  const pg = relPage();
  try {
    ctx.DLZMOD_setRelease({ state: "", online: false });
    pg.about.check.getState();
    assert.strictEqual(pg.about.check.enabled, false);
    assert.deepStrictEqual(plain(ctx.DLZMOD_updateRow()), ["No internet: connect the mixer to a network to check for updates", null]);
    assert.ok(pg.about.usb.visible, "From USB Stick... still there");
    ctx.DLZMOD_setRelease(Object.assign({}, REL, { online: false }));
    pg.about.check.getState();
    assert.strictEqual(pg.about.check.enabled, false, "no Download either");
    ctx.DLZMOD_setRelease({ state: "", online: true });
    pg.about.check.getState();
    assert.strictEqual(pg.about.check.enabled, true);
    ctx.DLZMOD_setRelease({ state: "" });
    pg.about.check.getState();
    assert.strictEqual(pg.about.check.enabled, true, "an older server that does not say: not greyed out");
  } finally {
    relDone();
  }
});
test("release: in a browser the download's end says where Install is", () => {
  relPage({ external: true });
  try {
    ctx.DLZMOD_releaseSend("download");
    ctx.DLZMOD_setRelease(relAnswer(Object.assign({}, REL, { state: "done" })));
    assert.deepStrictEqual(ui.popups.map((p) => p.text),
      ["v0.5.1 is on the mixer's card.\nTap Install on the mixer's screen, then switch the mixer off and on."]);
    ui.popups.length = 0;
    ctx.DLZMOD_releaseSend("download");
    ctx.DLZMOD_setRelease(relAnswer(Object.assign({}, REL, { state: "done", error: "This same update failed on this mixer before" })));
    assert.deepStrictEqual(ui.popups.map((p) => p.text), ["This same update failed on this mixer before"]);
  } finally {
    relDone();
  }
});
test("release: a dot on the Mod tab while a new version is out that the Mod page has not shown yet", () => {
  const pg = relPage();
  try {
    const dots = () => ctx.DLZMOD_releaseState.dots.map((d) => d.visible);
    assert.ok(ctx.DLZMOD_releaseState.dots.length >= 1, "the Mod sub-tab has one");
    assert.ok(dots().every((v) => !v), "none at first");
    pg.tabs[0].onToggleON();   // on another sub-tab
    ctx.DLZMOD_setRelease(REL);
    assert.ok(dots().every((v) => v), "a new version: shown");
    pg.tabs[5].onToggleON();   // the Mod page shows it
    assert.deepStrictEqual(ui.sets.at(-1), ["dlzmod.updateSeen", "v0.5.1"]);
    assert.ok(dots().every((v) => !v), "seen: gone");
    pg.tabs[0].onToggleON();
    ctx.DLZMOD_setRelease(REL);
    assert.ok(dots().every((v) => !v), "the same version: stays gone");
    ctx.DLZMOD_setRelease(Object.assign({}, REL, { version: "v0.5.2" }));
    assert.ok(dots().every((v) => v), "the next one: back");
    ctx.DLZMOD_setRelease({ state: "current", version: "v0.5.2" });
    assert.ok(dots().every((v) => !v), "installed: gone");
  } finally {
    relDone();
  }
  // a browser has no dots
  relPage({ external: true });
  try {
    ctx.DLZMOD_setRelease(REL);
    assert.ok(ctx.DLZMOD_releaseState.dots.every((d) => !d.visible));
  } finally {
    relDone();
  }
});
