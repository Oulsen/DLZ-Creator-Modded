// Tests for Check for Updates and Download Update (dlzmod-updates.js).
const assert = require("assert");
const { reset, settings, ctx, test, plain, ui, relPage, relDone, tick, canvasLog, textsOf, notesIn } = require("./harness");

// #55: Check for Updates / Download Update (dlzmod-server.js, DLZMOD_release)
const REL = { state: "newer", installed: "v0.5.0", version: "v0.5.1", size: 1200000, summary: "Recordings are merged.",
  notes: "Recordings are merged.\n\n• one", error: "" };
// a state the server sends as the answer to the request just made (it echoes the request's ref)
const relAnswer = (s) => Object.assign({}, s, { ref: ctx.DLZMOD_releaseState.ref });
test("release: Check asks the server; its answer: the question, a message or a short note", () => {
  const pg = relPage();
  try {
    pg.about.next.onPress();
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_RELEASE", { op: "check", ref: ctx.DLZMOD_releaseState.ref }]);
    ctx.DLZMOD_setRelease({ state: "checking" });
    assert.strictEqual(ui.popups.length, 0, "nothing while it checks");
    ctx.DLZMOD_setRelease(REL);
    assert.strictEqual(ui.popups.length, 1, "a new version: Download's question");
    const q = ui.popups[0];
    assert.strictEqual(q.opts.title, "Download This Update?");
    assert.deepStrictEqual(plain(q.opts.buttons.map((b) => b.text)), ["Download", "Later"]);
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
    pg.about.next.onPress();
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
test("release: Download's question holds the release notes, below both versions and above the buttons", () => {
  relPage();
  try {
    const ask = (more) => {
      ctx.DLZMOD_askRelease(Object.assign({}, REL, more));
      return ui.popups.at(-1);
    };
    const q = ask({}), area = notesIn(q), t = canvasLog();
    assert.deepStrictEqual(textsOf(area.view()), ["Recordings are merged.", "• one"]);
    q.opts.paintCustom.call({ w: q.opts.w, h: q.opts.h }, t);
    assert.deepStrictEqual(textsOf(t), ["Current version", "v0.5.0", "Update version", "v0.5.1  (1.2 MB)"]);
    for (const [s, x, y] of t.texts) {
      assert.ok(y > 50 && y + 14 < area.anchors[1] && x > 0 && x < q.opts.w, s + " is between the title and the notes");
    }
    assert.ok(area.anchors[1] + area.h <= q.opts.h - 85, "the notes end above the buttons");
    assert.ok(area.anchors[0] + area.w <= q.opts.w, "and inside the popup");
    assert.deepStrictEqual(textsOf(notesIn(ask({ notes: "" })).view()), ["Recordings are merged."], "else the summary");
    assert.deepStrictEqual(textsOf(notesIn(ask({ notes: "", summary: "" })).view()), ["No release notes."]);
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
test("usb drive: From USB Drive... copies with a drive in, else says how; not in a browser", () => {
  let pg = relPage({ data: { usb: 1 } });
  try {
    assert.ok(pg.about.usb.visible, "on the mixer's own screen");
    ui.cmds.length = 0;
    ui.progress.length = 0;
    ui.popups.length = 0;
    ctx.DLZMOD_usbPress();
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_RELEASE", { op: "usb", ref: ctx.DLZMOD_releaseState.ref }]]);
    assert.strictEqual(ui.progress[0].text, "Copying the update from the USB drive…");
    ctx.DLZMOD_setRelease({ state: "copying", version: "v0.5.1" });
    assert.ok(!ui.progress[0].closed, "still copying: the spinner stays");
    ui.cmds.length = 0;
    ctx.DLZMOD_usbPress();
    pg.about.usb.getState();
    assert.deepStrictEqual([ui.cmds, pg.about.usb.enabled], [[], false], "one copy at a time");
    ctx.DLZMOD_setRelease(relAnswer({ state: "done", version: "v0.5.1", error: "" }));
    assert.ok(ui.progress[0].closed);
    assert.strictEqual(ui.popups.length, 0, "the Install question comes from the server");
    ctx.DLZMOD_usbPress();
    ctx.DLZMOD_setRelease(relAnswer({ state: "error", error: "More than one mod update on the USB drive." }));
    assert.deepStrictEqual(ui.popups.map((p) => p.text), ["More than one mod update on the USB drive."]);
  } finally {
    ctx.DLZMOD_relIdle();
    relDone();
  }
  // no FAT drive: greyed out, nothing sent, no popup; the line under the buttons says what it needs
  for (const [usb, xs, hint] of [
    [0, true, "Put in a USB drive with the update on it"],
    [0, false, "Put in a USB drive with the update on it"],
    [2, true, "USB drive not readable: use FAT32 or exFAT"],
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
test("release: a dot on the Modded tab while a new version is out that the tab has not shown yet", async () => {
  const pg = relPage();
  ctx.DLZMOD_dot({ update() {} });
  try {
    const dots = () => ctx.DLZMOD_releaseState.dots.map((d) => d.visible);
    assert.ok(ctx.DLZMOD_releaseState.dots.length >= 1, "one made");
    assert.ok(dots().every((v) => !v), "none at first");
    pg.about.hide();   // on another tab
    ctx.DLZMOD_setRelease(REL);
    assert.ok(dots().every((v) => v), "a new version: shown");
    pg.about.show();   // the Modded tab shows it
    await tick(2);
    assert.deepStrictEqual(ui.sets.at(-1), ["dlzmod.updateSeen", "v0.5.1"]);
    assert.ok(dots().every((v) => !v), "seen: gone");
    pg.about.hide();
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
  ctx.DLZMOD_dot({ update() {} });
  try {
    ctx.DLZMOD_setRelease(REL);
    assert.ok(ctx.DLZMOD_releaseState.dots.every((d) => !d.visible));
  } finally {
    relDone();
  }
});
