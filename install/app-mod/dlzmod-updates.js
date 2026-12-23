// The Mod page's Updates side: the update popups, Go Back, the installer's backup, the card check's
// note, Check for Updates, the red dots and Upload Update. The server mod does the work.

// What the server last sent for the Mod page: the update status (DLZMOD_setUpdateStatus) and the
// installer's backup (DLZMOD_setBackupState); null until its first answer
var DLZMOD_updateInfo = { status: null, backup: null };

// Check for Updates: the last release state (DLZMOD_setRelease); the request this page waits for
// (asked: its op, seen: a running state came since, run: the server's run mark when it went, ref: its
// number); Mackie's spinner and its time-out; the What's New popup; the red dots
var DLZMOD_releaseState = {
  last: null, asked: "", seen: false, run: undefined, ref: 0, popup: null, timer: null, notes: null, dots: [],
};

// Upload Update: the file picker in the page, and a send under way
var DLZMOD_uploadState = { input: null, busy: false };

// The drop-in update's result, once after the start that installed it (or refused it), in the style
// of Mackie's firmware popups (green / red text, showMessage); OK tells the server it was seen
// (dlzmod-server.js, DLZMOD_updateNoteSend). n: {ok, version} or {ok: false, report}. After an
// update that went in, What's New shows this version's notes: the running app is the one the update
// brought, so its notes are the installed version's
function DLZMOD_showUpdateNote(n) {
  if (!n) return;
  const text = n.ok
    ? "Updated to " + n.version + "."
    : "The update was not installed.\nSee " + (n.report ? "dlzmod-logs/" + n.report : "dlzmod-logs") + " on the card.";
  const seen = () => $NET.cmd("DLZMOD_UPDATE_NOTE_OK");
  const opts = {
    title: DLZMOD_tabLabel() + " update", textColor: n.ok ? Color.green : Color.red2,
    font: Font.font(500, "17pt"), textDY: 32, func: seen,
  };
  // ("v0.5.0 (dev-fa646fa)": the version before the build)
  const notes = n.ok && String(n.version || "").split(" ")[0] === DLZMOD_version() ? DLZMOD_versionNotes() : "";
  if (notes) {
    opts.buttons = [
      { text: $FA.check, textStyle: { font: Font.fa("36px") }, textColors: [Color.main, Color.white], colors: [Color.confirm, Color.main] },
      { text: "What's New", textStyle: { font: Font.font(600, "16pt") }, onPress: function () {
        this.parent.destroy();
        seen();
        DLZMOD_releaseNotes({ version: n.version, notes: notes });
      } },
    ];
  }
  showMessage(text, opts);
}

// An update file on the card passed the updater's checks and waits for Install (dlzmod-server.js,
// DLZMOD_updatePendingFrom; sent to the mixer's own screen only). Laid out as Mackie's firmware update
// question (askConfirm: current and new version, an arrow on top), Install and Later. Later only
// closes it: the question comes back at the next start and the Mod page keeps an Install button.
function DLZMOD_askUpdate(p) {
  if (!p || !p.sum) return;
  askConfirm("", {
    title: DLZMOD_tabLabel() + " update", font: Font.font(500, "17pt"), textDY: 32,
    paintCustom: function (t) {
      const x = this.w / 2 | 0, y = (this.h / 2 + 35 | 0) - 26;
      t.drawText(lang.CURRENT_VERSION, x, y - 60, { color: Color.white, font: Font.font(500, "18pt"), align: "center", valign: "middle" });
      t.drawText(DLZMOD_installed(), x, y - 20, { color: Color.main, font: Font.font(500, "18pt"), align: "center", valign: "middle" });
      t.drawText(lang.UPDATE_VERSION, x, y + 20, { color: Color.white, font: Font.font(500, "18pt"), align: "center", valign: "middle" });
      t.drawText(p.version, x, y + 60, { color: Color.main, font: Font.font(500, "18pt"), align: "center", valign: "middle" });
      t.drawText($FA.arrow_to_top, x, 92, { font: Font.fa("36px"), color: Color.main, align: "center" });
      if (p.failedBefore) {
        t.drawText("Did not install before. Try again?", x, y + 92, { color: Color.red2, font: Font.font(500, "14pt"), align: "center", valign: "middle" });
      }
    },
    buttons: [
      { text: "Install", textStyle: { font: Font.font(600, "16pt") }, textColors: [Color.main, Color.white], colors: [Color.confirm, Color.main] },
      { text: "Later", textStyle: { font: Font.font(600, "16pt") } },
    ],
  }, () => DLZMOD_approveUpdate(p.sum));
}

function DLZMOD_approveUpdate(sum) {
  $NET.cmd("DLZMOD_UPDATE_APPROVE", { sum: sum });
}

// Install's answer: what to do now (switch off and on), or why not
function DLZMOD_updateApproved(r) {
  if (!r) return;
  showMessage(r.text, {
    title: DLZMOD_tabLabel() + " update", textColor: r.ok ? Color.green : Color.red2,
    font: Font.font(500, "17pt"), textDY: 32,
  });
}

// the version before the last update, to go back to ({sum, version, asked}), or null
// (dlzmod-server.js, DLZMOD_updateRevertFrom)
function DLZMOD_updateRevertable() {
  const r = (DLZMOD_updateInfo.status || {}).revert;
  return r && r.sum ? r : null;
}

// Go Back on the Mod page: asked first (the settings stay); once chosen, the same button takes it back
function DLZMOD_askRevert(r) {
  if (!r) return;
  if (r.asked) return $NET.cmd("DLZMOD_UPDATE_REVERT", { sum: r.sum, cancel: true });
  askConfirm("Go back to " + r.version + "?\nThe mixer's settings stay as they are.\nIt goes back at the next start.", {
    title: DLZMOD_tabLabel() + " update", font: Font.font(500, "17pt"), textDY: 32,
    buttons: [
      { text: "Go Back", textStyle: { font: Font.font(600, "16pt") }, textColors: [Color.main, Color.white], colors: [Color.confirm, Color.main] },
      { text: "Cancel", textStyle: { font: Font.font(600, "16pt") } },
    ],
  }, () => $NET.cmd("DLZMOD_UPDATE_REVERT", { sum: r.sum }));
}

// Go Back's answer: what to do now (switch off and on), or why not
function DLZMOD_updateReverted(r) {
  if (!r) return;
  showMessage(r.text, {
    title: DLZMOD_tabLabel() + " update", textColor: r.ok ? Color.green : Color.red2,
    font: Font.font(500, "17pt"), textDY: 32,
  });
}

// the installer's backup of the internal memory on the card, DLZDATA/dlzmod-backup: {card, busy,
// present, size, partial, local} (dlzmod-server.js, DLZMOD_backupState), asked when the Mod page opens
// and after Delete Backup. {} until the first answer
function DLZMOD_backupState() {
  return DLZMOD_updateInfo.backup || {};
}

function DLZMOD_setBackupState(s) {
  DLZMOD_updateInfo.backup = s && typeof s === "object" ? s : {};
  const page = DLZMOD_page();
  if (page) page.about.syncInstall();
  if (page && page.visible) page.about.update();
}

// the Mod page's Backup row: [text, colour or null for grey]
function DLZMOD_backupRow() {
  const s = DLZMOD_backupState();
  if (s.card === undefined) return ["…", null];
  if (!s.card) return ["The mixer does not see the DLZDATA partition of its SD card", null];
  if (s.busy) return ["Not looked at while the mixer records", null];
  if (s.present) return [DLZMOD_size(s.size) + " in DLZDATA/dlzmod-backup", null];
  if (s.partial) return ["An unfinished backup (" + DLZMOD_size(s.partial) + ") is on the card", null];
  return ["None on the card: installing the mod again makes a new one", null];
}

// Delete Backup...: asked first, with the reminder to copy it to a computer
function DLZMOD_askBackupDelete() {
  const s = DLZMOD_backupState();
  if (!s.local || !(s.present || s.partial)) return;
  askConfirm(s.present
    ? "Delete the backup of the internal memory?\nIt is the internal memory as it was at the\ninstall; only installing again makes a new one.\nCopy it to a computer first, and keep it\nprivate: it holds the mixer's settings."
    : "Delete the unfinished backup?\nIt cannot be used. Installing the mod\nagain makes a new one.", {
    title: "Backup", font: Font.font(500, "17pt"), textDY: 32,
    buttons: [
      { text: "Delete", textStyle: { font: Font.font(600, "16pt") }, textColors: [Color.main, Color.white], colors: [Color.confirm, Color.main] },
      { text: "Cancel", textStyle: { font: Font.font(600, "16pt") } },
    ],
  }, () => $NET.cmd("DLZMOD_BACKUP_DELETE", {}));
}

// Delete Backup's answer: done, or why not (the new state follows)
function DLZMOD_backupResult(r) {
  if (!r) return;
  showMessage(r.text, {
    title: "Backup", textColor: r.ok ? Color.green : Color.red2, font: Font.font(500, "17pt"), textDY: 32,
  });
}

// The card's check before the FPGA loader failed (sd-system/dlzmod-cardcheck): no audio this start.
// Shown at every start while it fails, red as Mackie's failure popups; text from the check itself.
function DLZMOD_showCardNote(text) {
  if (!text) return;
  showMessage(text + "\nThe mixer has no sound now. Take the card out to use it normally.", {
    title: DLZMOD_tabLabel(), textColor: Color.red2, font: Font.font(500, "17pt"), textDY: 32,
  });
}

// {installed: "v0.1.0 (dev-b2f2852)", failed: "Last update not installed: ...", pending: {sum, version,
// approved} or null, local} (dlzmod-server.js, DLZMOD_updateStatusFrom), every start and after Install;
// installed and failed may be ""
function DLZMOD_setUpdateStatus(s) {
  DLZMOD_updateInfo.status = s && typeof s === "object" ? s : {};
  const page = DLZMOD_page();
  if (page) page.about.syncInstall();
  if (page && page.visible) page.about.update();
}

function DLZMOD_updateFailed() {
  return (DLZMOD_updateInfo.status || {}).failed || "";
}

// the update waiting for Install, or null
function DLZMOD_updatePending() {
  const p = (DLZMOD_updateInfo.status || {}).pending;
  return p && p.sum ? p : null;
}

// the same, but null for one that did not install before (until Install is tapped again): it is only
// offered, and leaves the row and the buttons for another update as they are without it
function DLZMOD_updateWaits() {
  const p = DLZMOD_updatePending();
  return p && (p.approved || !p.failedBefore) ? p : null;
}

// the Mod page's Updates row: [text, colour or null for grey]
function DLZMOD_updateRow() {
  return DLZMOD_updateRowCard() || DLZMOD_updateRowRelease();
}

// the row while an update waits on the card or Go Back is chosen; null otherwise
function DLZMOD_updateRowCard() {
  const p = DLZMOD_updateWaits();
  if (p && p.approved) return [p.version + " installs at the next start: switch the mixer off and on", DLZMOD_accent()];
  const back = DLZMOD_updateRevertable();
  if (back && back.asked) return ["Goes back to " + back.version + " at the next start: switch the mixer off and on", DLZMOD_accent()];
  if (p && (DLZMOD_updateInfo.status || {}).local) return ["Update " + p.version + " is on the card", DLZMOD_accent()];
  if (p) return ["Update " + p.version + " is on the card: install it on the mixer's own screen", DLZMOD_accent()];
  return null;
}

// the row from the last check for a release, the last update's failure, or how to get one
function DLZMOD_updateRowRelease() {
  const r = DLZMOD_release();
  if (r.state === "checking") return ["Looking for a new version on GitHub...", null];
  if (r.state === "downloading") return ["Downloading " + (r.version || "the update") + "...", DLZMOD_accent()];
  if (r.state === "copying") return ["Copying " + (r.version || "the update") + " from the USB stick...", DLZMOD_accent()];
  if (DLZMOD_relOffline()) return ["No internet: connect the mixer to a network to check for updates", null];
  if (r.state === "newer") return [r.version + " is available (" + DLZMOD_size(r.size) + ")", DLZMOD_accent()];
  if (r.state === "full") return [r.version + " is out: it needs a full install with the installer image", DLZMOD_accent()];
  const failed = DLZMOD_updateFailed();
  if (failed) return [failed, Color.red2];
  if (r.state === "error") return [r.error.split("\n")[0], Color.red2];
  if (r.state === "current") return ["Up to date: " + r.version + " is the latest release", null];
  if (DLZMOD_external()) return ["Upload the update's .tar and .sig with the button below", null];
  return ["Copy the update's .tar and .sig to DLZDATA/dlzmod-update", null];
}

// What the last check for a new release found (dlzmod-server.js, DLZMOD_relPublic: state,
// installed, version, size, summary, notes, error), at every load of the screen and after each step.
// A check or download this page asked for ends with the first state that answers it: one that echoes
// its ref, one after a running state was seen, or one from a server that started again since (its run
// mark changed: no answer to the old request will come). A state already on its way ("Up to date"
// from before) is not it
function DLZMOD_setRelease(s) {
  const st = DLZMOD_releaseState;
  st.last = s && typeof s === "object" ? s : {};
  const r = st.last;
  const asked = st.asked;
  if (asked && DLZMOD_releaseEnds(r)) {
    st.seen = false;
    st.asked = "";
    DLZMOD_relIdle();
    DLZMOD_releaseAnswer(asked, r);
  }
  DLZMOD_releaseSeen();
  DLZMOD_syncDots();
  const page = DLZMOD_page();
  if (page) page.about.syncInstall();
  if (page && page.visible) page.about.update();
}

// whether state r ends the request this page waits for (DLZMOD_setRelease); a running one is noted
function DLZMOD_releaseEnds(r) {
  const st = DLZMOD_releaseState;
  const running = r.state === "checking" || r.state === "downloading" || r.state === "copying";
  if (running) st.seen = true;
  const restarted = st.run !== undefined && r.run !== undefined && r.run !== st.run;
  return !running && (st.seen || r.ref === st.ref || restarted);
}

function DLZMOD_release() {
  return DLZMOD_releaseState.last || {};
}

// a newer release (also one that needs a full install)
function DLZMOD_releaseNew() {
  const r = DLZMOD_release();
  return (r.state === "newer" || r.state === "full") && !!r.version;
}

// the mixer has no way out (dlzmod-server.js, DLZMOD_relOnline): Check and Download greyed out
function DLZMOD_relOffline() {
  return DLZMOD_release().online === false;
}

// Check for Updates... / Download Update... on the Mod page
function DLZMOD_releasePress() {
  if (DLZMOD_release().state === "newer" && !DLZMOD_updateWaits()) return DLZMOD_askRelease(DLZMOD_release());
  DLZMOD_releaseSend("check");
}

function DLZMOD_releaseSend(op) {
  const st = DLZMOD_releaseState;
  st.asked = op;
  st.seen = false;
  st.run = DLZMOD_release().run;   // the server this request goes to
  // from the clock, so a phone's first request (its own count) never carries the screen's number
  st.ref = Math.max((st.ref || 0) + 1, Date.now());
  DLZMOD_relBusy(op);
  $NET.cmd("DLZMOD_RELEASE", { op: op, ref: st.ref });
}

// Mackie's spinner popup while a check or a download asked from this page runs; closed by its answer
// (DLZMOD_setRelease), or after a while without one (the server restarted, the connection dropped)
function DLZMOD_relBusy(op) {
  DLZMOD_relIdle();
  const v = DLZMOD_release().version;
  DLZMOD_releaseState.popup = new PopupShowProgress(app, {
    title: "", icon: $FA.download,
    text: op === "download" ? "Downloading " + (v || "the update") + "…"
      : op === "usb" ? "Copying the update from the USB stick…" : "Checking for updates…",
  });
  DLZMOD_releaseState.timer = setTimeout(() => {
    DLZMOD_releaseState.asked = "";
    DLZMOD_relIdle();
    showMessage("No answer from the mixer.\nTry again.", { title: "Updates" });
  }, (op === "check" ? 60 : 600) * 1000);
}

function DLZMOD_relIdle() {
  const st = DLZMOD_releaseState;
  const p = st.popup;
  clearTimeout(st.timer);
  st.popup = null;
  if (p) p.close();
}

// what this page's check or download came to
function DLZMOD_releaseAnswer(op, r) {
  const title = "Updates";
  if (r.state === "error") return showMessage(r.error, { title: title });
  if (r.state === "full") {
    return showMessage(r.version + " is out, but it needs a full install with the installer image:\n" +
      "see its release notes on GitHub.", { title: title });
  }
  if (r.state === "current") {
    return showMessage("Up to date" + (r.installed ? ": " + r.installed : "") +
      (r.version ? "\nThe latest release is " + r.version + "." : ""), { title: title });
  }
  if (r.state === "none") return showMessage("There is no release on GitHub yet.", { title: title });
  if (op === "check" && r.state === "newer") return DLZMOD_askRelease(r);
  if (r.state === "done") return DLZMOD_releaseDone(op, r, title);
}

// a download or a copy from a stick that is over: the mixer's own screen gets the Install question
// from the server; a browser is told where a download is
function DLZMOD_releaseDone(op, r, title) {
  if (op !== "usb" && op !== "download") return;
  if (r.error) return showMessage(r.error, { title: title });
  if (op === "download" && DLZMOD_external()) {
    showMessage(r.version + " is on the mixer's card.\n" +
      "Tap Install on the mixer's screen, then switch the mixer off and on.", { title: title });
  }
}

// From USB Stick... (the mixer's own screen): the server copies the update from the stick
// (dlzmod-server.js, DLZMOD_relUsb). Greyed out without one (hub key usb: 0 none, 1 FAT, 2 another
// file system); the line under the buttons says what it needs (DLZMOD_usbHint)
function DLZMOD_usbReady() {
  return Data.get("usb") === 1;
}

function DLZMOD_usbPress() {
  if (DLZMOD_usbReady()) DLZMOD_releaseSend("usb");
}

// the line under the Mod page's buttons: what a stick needs, nothing once a FAT one is in
function DLZMOD_usbHint() {
  const usb = Data.get("usb");
  if (usb === 1) return "";
  if (usb === 2) return "The mixer cannot read this USB stick: use FAT32 or exFAT";
  return "USB stick: the update in a folder dlzmod-update";
}

// Download's question, laid out as the Install question (DLZMOD_askUpdate): the installed and the new
// version, the size and the first sentence of the release notes; Download, What's New and Later
function DLZMOD_askRelease(r) {
  if (!r || r.state !== "newer") return;
  const style = { textStyle: { font: Font.font(600, "16pt") } };
  askConfirm("", {
    title: DLZMOD_tabLabel() + " update", w: 760, h: 420, font: Font.font(500, "17pt"), textDY: 32,
    paintCustom: function (t) {
      const x = this.w / 2 | 0;
      const big = { font: Font.font(500, "18pt"), align: "center", valign: "middle" };
      t.drawText($FA.arrow_to_top, x, 92, { font: Font.fa("36px"), color: Color.main, align: "center" });
      t.drawText(lang.CURRENT_VERSION, x, 136, Object.assign({ color: Color.white }, big));
      t.drawText(r.installed || "-", x, 168, Object.assign({ color: Color.main }, big));
      t.drawText(lang.UPDATE_VERSION, x, 204, Object.assign({ color: Color.white }, big));
      t.drawText(r.version + "  (" + DLZMOD_size(r.size) + ")", x, 236, Object.assign({ color: Color.main }, big));
      DLZMOD_wrap(t, r.summary || "", Font.font(500, "13pt"), this.w - 80).slice(0, 2).forEach((line, i) =>
        t.drawText(line, x, 274 + i * 24, { color: "#AAAAAA", font: Font.font(500, "13pt"), align: "center", valign: "middle" }));
    },
    buttons: [
      Object.assign({ text: "Download", textColors: [Color.main, Color.white], colors: [Color.confirm, Color.main],
        onPress: function () {
          this.parent.destroy();
          DLZMOD_releaseSend("download");
        } }, style),
      Object.assign({ text: "What's New", onPress: function () {
        this.parent.destroy();
        DLZMOD_releaseNotes(r);
      } }, style),
      Object.assign({ text: "Later", onPress: function () {
        this.parent.destroy();
      } }, style),
    ],
  });
}

// text cut into lines that fit max px in the font (words kept whole; a word longer than a line gets
// a line of its own). On the mixer (glesgui, $ENV.isNode) measureText gives no usable width (one word
// per line [device]): Mackie's own popups wrap by a character count there (Util.wrapText), and so
// does this, at 10 px a character (13pt: about 9 [static, Mackie's 45 characters at 15pt])
function DLZMOD_wrap(t, text, font, max) {
  const byLength = typeof $ENV !== "undefined" && $ENV && $ENV.isNode;
  if (!byLength) t.font = font;
  const fits = byLength ? (s) => s.length <= (max / 10 | 0) : (s) => t.measureText(s).width <= max;
  const out = [];
  for (const para of String(text).split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const next = line ? line + " " + word : word;
      if (!line || fits(next)) {
        line = next;
        continue;
      }
      out.push(line);
      line = word;
    }
    out.push(line);
  }
  return out;
}

// What's New: the release notes on pages of their own (the screen has no scrolling text), < and >
// to turn, Download and Close
function DLZMOD_releaseNotes(r) {
  const W = 900, H = 520, TOP = 70, LINE = 26, BOTTOM = 84;
  const per = (H - TOP - BOTTOM) / LINE | 0;
  if (DLZMOD_releaseState.notes) return;
  DLZMOD_releaseState.notes = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup, page: 0, lines: null,
    initWidgets: function () {
      new E1Button(this, {
        anchors: [24, null, null, 22], size: [140, 50], text: "<",
        onPress: () => this.show(this.page - 1),
        getState: function () {
          this.enabled = this.parent.page > 0;
        },
      });
      new E1Button(this, {
        anchors: [176, null, null, 22], size: [140, 50], text: ">",
        onPress: () => this.show(this.page + 1),
        getState: function () {
          this.enabled = this.parent.page < this.parent.pages() - 1;
        },
      });
      new E1Button(this, {
        anchors: [null, null, 212, 22], size: [180, 50], text: "Download",
        visible: r.state === "newer" && !DLZMOD_updateWaits(),
        onPress: () => {
          this.close();
          DLZMOD_releaseSend("download");
        },
      });
      new E1Button(this, {
        anchors: [null, null, 24, 22], size: [180, 50], text: lang.CLOSE || "Close",
        onPress: () => this.close(),
      });
    },
    onDestroy: function () {
      DLZMOD_releaseState.notes = null;
      PopupWindow.prototype.onDestroy.call(this);
      DLZMOD_repaintSoon();
    },
    pages: function () {
      return this.lines ? Math.max(1, Math.ceil(this.lines.length / per)) : 1;
    },
    show: function (page) {
      this.page = Math.max(0, Math.min(page, this.pages() - 1));
      this.update();
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      const font = Font.font(500, "13pt");
      if (!this.lines) this.lines = DLZMOD_wrap(t, r.notes || r.summary || "No release notes.", font, W - 64);
      const n = this.pages();
      t.drawText("What's New in " + r.version + (n > 1 ? "  " + (this.page + 1) + "/" + n : ""), W / 2 | 0, 36,
        { color: Color.white, font: Font.font(600, "18pt"), align: "center", valign: "middle" });
      this.lines.slice(this.page * per, (this.page + 1) * per).forEach((line, i) =>
        t.drawText(line, 32, TOP + i * LINE + LINE / 2, { color: Color.white, font: font, align: "left", valign: "middle" }));
      // the first paint knows the lines: the buttons' states follow
      if (!this.painted) {
        this.painted = true;
        setTimeout(() => this.update(), 0);
      }
    },
  });
}

// A small red dot on the cogwheel, the mod's Settings tab and its Mod sub-tab while a new
// version is out that the Mod page has not shown yet (dlzmod.updateSeen); on the mixer's own screen
// only, never a popup. Opening the Mod page clears it until the next version
function DLZMOD_dot(button) {
  if (!button) return null;   // (a tab not there: no dot, never a broken Settings page)
  const d = new Widget(button, {
    anchors: [null, 6, 6], size: [12, 12], opaque: false, visible: false,
    paint: function (t) {
      t.fillStyle = Color.red2;
      t.fillCircle(6, 6, 6);
    },
  });
  DLZMOD_releaseState.dots.push(d);
  d.setVisible(DLZMOD_dotOn());
  return d;
}

function DLZMOD_dotOn() {
  return !DLZMOD_external() && DLZMOD_releaseNew() && DLZMOD_release().version !== Data.get("dlzmod.updateSeen");
}

function DLZMOD_syncDots() {
  const on = DLZMOD_dotOn();
  for (const d of DLZMOD_releaseState.dots) {
    if (!!d.visible === on) continue;
    d.setVisible(on);
    if (d.parent) d.parent.update();
  }
}

// the Mod page on the mixer's screen shows the new version: its dot goes
function DLZMOD_releaseSeen() {
  const page = DLZMOD_page();
  if (DLZMOD_external() || !DLZMOD_releaseNew() || !page || !page.about.globalVisible()) return;
  const v = DLZMOD_release().version;
  if (Data.get("dlzmod.updateSeen") !== v) Data.set("dlzmod.updateSeen", v);
  DLZMOD_syncDots();
}

// Upload Update... (Mod page, in a browser): the browser's file picker for the update's two files.
// In the page while open (a picker outside it can be dropped by some browsers before it answers); the
// one of an earlier press (cancelled: no answer) goes. Not while one is being sent
function DLZMOD_uploadPick() {
  const s = DLZMOD_uploadState;
  if (DLZMOD_uploadBusy()) return;
  if (s.input) s.input.remove();
  const input = (s.input = document.createElement("input"));
  input.type = "file";
  input.multiple = true;
  input.accept = ".tar,.sig";
  input.hidden = true;
  input.onchange = () => {
    const files = Array.from(input.files || []);
    input.remove();
    s.input = null;
    DLZMOD_uploadFiles(files);
  };
  document.body.appendChild(input);
  input.click();
}

// the chosen files: {tar, sig}, or what is wrong with them (the server checks the same again)
function DLZMOD_uploadCheck(files) {
  const tar = files.filter((f) => /\.tar$/i.test(f.name));
  const sig = files.filter((f) => /\.tar\.sig$/i.test(f.name));
  if (files.length !== 2 || tar.length !== 1 || sig.length !== 1) {
    return "Choose both files of the update together:\nits dlzmod-....tar and its .tar.sig.";
  }
  const t = tar[0];
  const s = sig[0];
  if (!/^dlzmod-[A-Za-z0-9][A-Za-z0-9._+-]{0,80}\.tar$/.test(t.name) || t.name.includes("..")) {
    return t.name + " is not a mod update.\n(A copy the browser renamed, like \"(1)\", is not taken.)";
  }
  if (s.name !== t.name + ".sig") return s.name + " is not the signature of " + t.name + ".";
  if (s.size !== 64) return s.name + " is not a signature file.";
  if (!t.size || t.size > 64 * 1024 * 1024) return t.name + " is not a mod update (wrong size).";
  return { tar: t, sig: s };
}

// sent as one request (dlzmod-server.js, DLZMOD_updateUpload): the signature, then the package. A
// Blob of the two files: the browser sends them from disk, not read into the page first. One at a
// time from this page
function DLZMOD_uploadFiles(files) {
  const s = DLZMOD_uploadState;
  const title = "Upload Update";
  if (DLZMOD_uploadBusy()) return;
  const f = DLZMOD_uploadCheck(files);
  if (typeof f === "string") return showMessage(f, { title: title });
  askConfirm("Send " + f.tar.name + " (" + DLZMOD_size(f.tar.size) + ") to the mixer?\n" +
    "The mixer's screen then asks to install it.", { title: title }, () => {
    if (s.busy) return;
    s.busy = true;
    showToast("Sending: " + f.tar.name);
    fetch("/dlzmod-update-upload", { method: "POST", cache: "no-store", body: new Blob([f.sig, f.tar]),
      headers: { "Content-Type": "application/octet-stream", "X-Dlzmod-Name": f.tar.name } })
      .then((r) => r.text().then((text) => showMessage(DLZMOD_uploadReply(r, text), { title: title })))
      .catch(() => showMessage("The upload did not get through. Try again.", { title: title }))
      .finally(() => (s.busy = false));
  });
}

// an update being sent from this page: says so; true: stop there
function DLZMOD_uploadBusy() {
  if (!DLZMOD_uploadState.busy) return false;
  showMessage("An update is being sent to the mixer.\nWait for its answer.", { title: "Upload Update" });
  return true;
}

// what the mixer answered, for the popup: the upload's own text (text/plain); the pairing gate's
// pages (HTML: no longer paired, control from other devices off) get a sentence instead
function DLZMOD_uploadReply(r, text) {
  const plain = /^text\/plain/i.test((r.headers && r.headers.get("content-type")) || "");
  if (plain && text) return text;
  if (r.ok) return "Sent.";
  if (r.status === 403 || r.status === 421) {
    return "This browser is not paired with the mixer any more,\nor control from other devices is off. Reload this page.";
  }
  return "The mixer refused it (HTTP " + r.status + ").";
}

// the installed build as the update popup names it ("v0.1.0" on a release card, the stamped VERSION
// until the server has sent it)
function DLZMOD_installed() {
  return (DLZMOD_updateInfo.status || {}).installed || DLZMOD_version();
}

