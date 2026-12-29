// The Mod page's panels (Screen, Meters, Colors, the Mod tab's Updates and Backup and Logs) and the
// row, switch and window helpers they share.

// height of the Mod page's panels (see DLZMOD_settingsPage)
function DLZMOD_panelH() {
  return 388;
}

// how the Mod page writes an explanation or a status, readable at arm's length (o: what differs)
function DLZMOD_note(o) {
  return Object.assign({ color: Color.text, font: Font.font(500, "14pt"), align: "left", valign: "middle" }, o);
}

// text row of the Mod page's panels: title, explanation below
function DLZMOD_paintRow(t, x, y, title, sub, max, subColor) {
  t.drawText(title, x, y - 12, { color: Color.white, font: Font.font(500, "16pt"), align: "left", valign: "middle" });
  if (sub) t.drawText(sub, x, y + 14, DLZMOD_note({ color: subColor || Color.text, max: max }));
}

// a button on the mod's own pages and popups: white text as on Mackie's Channel page (E1Button's own is
// grey on grey, hard to read from a distance)
function DLZMOD_button(parent, p) {
  const look = { textColor: Color.white, textStyle: { font: Font.font(600, "15pt") } };
  return new E1Button(parent, Object.assign(look, p));
}

// a button's colours by what it does. "go": the normal next step, Mackie's green; "delete": it deletes or
// replaces something, red as in Mackie's Factory Reset. The rest stays grey
function DLZMOD_buttonColors(look) {
  return look === "go" ? [Color.confirm, Color.main] : [Color.deny, Color.red];
}

// a button of a question (askConfirm, PopupConfirm), named after what it does; look: DLZMOD_buttonColors, or
// none for Cancel and Later. Without onPress Mackie's own: the first runs the question's func, each closes it
function DLZMOD_popupButton(text, look, onPress) {
  const b = { text: text, textColor: Color.white, textStyle: { font: Font.font(600, "16pt") } };
  if (look) b.colors = DLZMOD_buttonColors(look);
  if (onPress) b.onPress = onPress;
  return b;
}

// Mackie's window, a line on top in the Mod page's colour, the title
function DLZMOD_paintPanel(w, t, title, color, font) {
  PAINT_WINDOW_BG.call(w, t);
  t.fRect(DLZMOD_accent(), 0, 0, w.w, 4);
  t.drawText(title, w.w / 2 | 0, 40, { color: color, font: font, align: "center", valign: "middle" });
}

// same switch as Mackie's DEMO MODE, ON in the Mod page's colour, 24 px from the right edge of a panel w wide
function DLZMOD_switch(parent, w, y, key, apply) {
  return new Switcher(parent, {
    anchors: [w - 24 - 72, y], size: [72, 46], margin: 10,
    bgColors: [Color.buttonBg, DLZMOD_accent()], knobMargin: 0, key: key,
    onToggleON: apply, onToggleOFF: apply,
  });
}

// Mackie's segmented control, in the Mod page's colour. applyParams takes an array parameter's first element
// (Mackie writes items:[["",""]]), and only setItems derives w from the items: both given here
function DLZMOD_switchBox(parent, x, y, h, key, items, itemWidth, size) {
  return new SwitchBox(parent, {
    anchors: [x, y], w: items.length * itemWidth, h: h, itemWidth: itemWidth, key: key,
    items: [items], bgColor: Color.buttonBg, color: DLZMOD_accent(),
    alphaOn: 1, textColorOn: "#000000", border: 0, borderOn: 0,
    textStyle: { offsetX: 0, offsetY: 1, font: Font.font(500, size), align: "center", valign: "middle" },
  });
}

// Display: the header
function DLZMOD_screenPanel(parent, x, y, w) {
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      this.hideHeader = DLZMOD_switch(this, w, 73, "dlzmod.hideHeader", DLZMOD_applyHeader);
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Screen", Color.white, Font.font(500, "20pt"));
      t.drawText("Hide Header", 24, this.hideHeader.geomCenterY(),
        { color: Color.white, font: Font.font(500, "16pt"), align: "left", valign: "middle" });
      t.drawText("The bar with the status icons", 24, 136, DLZMOD_note({ max: this.w - 48 }));
      t.drawText("Messages still show", 24, 160, DLZMOD_note({ max: this.w - 48 }));
    },
  });
}

// Colors: the theme, the accent colour and the background, chosen with big swatches. A tap
// saves it, and the whole screen is in the new colours at once (DLZMOD_themeChanged): the screen is
// the preview. Only on the mixer's own screen: a browser sees what is set and follows a change (the
// server refuses these keys from other devices)
function DLZMOD_coloursPanel(parent, x, y, w) {
  const local = !DLZMOD_external();
  const sw = 62, gap = 6, left = 170, swH = 56;
  const keys = { theme: "dlzmod.theme", bg: "dlzmod.bgColor", fader: "dlzmod.faderColor" };
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      const pick = (k, v) => () => {
        if (local && DLZMOD_lookSel()[k] !== v) Data.set(keys[k], v);
      };
      this.themeBtns = DLZMOD_themes().map((th, i) => new Button(this, {
        anchors: [left + i * 214, 40], size: [206, swH], text: th.name, round: 6, triggerOnUp: true, border: 3,
        textStyle: { font: Font.font(600, "15pt"), offsetX: 0, offsetY: 1, align: "center", valign: "middle" },
        onPress: pick("theme", th.id),
      }));
      // the chosen one: a thick white edge and a tick, dark or light against the swatch
      const swatch = (k, i, row) => new Button(this, {
        anchors: [left + i * (sw + gap), row], size: [sw, swH], round: 6, triggerOnUp: true, border: 2,
        onPress: pick(k, i),
        paintOverlay: function (t) {
          if (!this.chosen) return;
          // on a light swatch the white edge needs a dark line inside to show
          if (DLZMOD_light(this.colors[0])) t.sRect("#000000", 2, 5, 5, sw - 10, swH - 10, 3);
          t.drawText("✓", sw / 2, swH / 2 + 1, { color: DLZMOD_light(this.colors[0]) ? "#000000" : "#ffffff",
            font: Font.font(600, "24pt"), align: "center", valign: "middle" });
        },
      });
      this.bgBtns = DLZMOD_bgColors().map((c, i) => swatch("bg", i, 246));
      this.faderBtns = DLZMOD_faderColors().map((c, i) => swatch("fader", i, 138));
      // also a change from the other side (the mixer's, in a browser)
      for (const k of Object.values(keys)) Data.regWidget(k, () => this.sync());
      this.sync();
    },
    sync: function () {
      const sel = DLZMOD_lookSel(), look = DLZMOD_look(sel), on = "#ffffff", off = "#5a5a5a";
      // "Default": the look's own background and colour
      const plain = DLZMOD_look({ theme: sel.theme, bg: 0, fader: 0 });
      this.themeBtns.forEach((b, i) => {
        const chosen = DLZMOD_themes()[i].id === sel.theme;
        b.colors = [chosen ? DLZMOD_accent(look) : Color.buttonBg, DLZMOD_accent(look)];
        b.textColor = b.textColorON = chosen && DLZMOD_light(DLZMOD_accent(look)) ? "#000000" : Color.white;
        b.borderColors = [chosen ? on : off, on];
      });
      const mark = (btns, k, fill) => btns.forEach((b, i) => {
        const c = fill(i);
        b.colors = [c, c];
        b.chosen = i === sel[k];
        b.border = b.chosen ? 5 : 2;
        b.borderColors = b.chosen ? [on, on] : [off, off];
      });
      // "Tinted": the shade the chosen colour gives
      mark(this.bgBtns, "bg", (i) => DLZMOD_look(Object.assign({}, sel, { bg: i })).bg || plain.colors.bg || "#000000");
      mark(this.faderBtns, "fader", (i) => DLZMOD_faderTone(DLZMOD_faderColors()[i], sel.theme) || DLZMOD_accent(plain));
      this.update();
    },
    paint: function (t) {
      PAINT_WINDOW_BG.call(this, t);
      t.fRect(DLZMOD_accent(), 0, 0, this.w, 4);
      const label = { color: Color.white, font: Font.font(500, "16pt"), align: "left", valign: "middle" };
      const small = { color: "#bdbdbd", font: Font.font(500, "11pt"), align: "center", valign: "middle" };
      t.drawText("Contrast", 28, 40 + swH / 2, label);
      t.drawText("Background", 28, 246 + swH / 2, label);
      t.drawText("Color", 28, 138 + swH / 2 - 10, label);
      t.drawText("Faders, meters,", 28, 138 + swH / 2 + 15, DLZMOD_note());
      t.drawText("what is selected", 28, 138 + swH / 2 + 36, DLZMOD_note());
      // a two-word name on two lines
      const names = (list, row) => list.forEach((c, i) => (c ? c[0] : "Default").split(" ").forEach((word, j, all) =>
        t.drawText(word, left + i * (sw + gap) + sw / 2, row + swH + 13 + j * 15 - (all.length - 1) * 2, small)));
      names(DLZMOD_bgColors(), 246);
      names(DLZMOD_faderColors(), 138);
      if (!local) t.drawText("Set on the mixer's screen", w - 28, 328 + 24, DLZMOD_note({ align: "right" }));
    },
  });
}

// whether a #rrggbb is light (dark text on it)
function DLZMOD_light(c) {
  if (typeof c !== "string" || !/^#[0-9a-f]{6}$/i.test(c)) return false;
  const v = [1, 3, 5].map((i) => parseInt(c.substr(i, 2), 16));
  return 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2] > 150;
}

// the pad colour swatches (the colour popup, PopupSampleEdit): the check on a light one the mod
// added (white, index 10 and up; patch.py PAD_COLORS) dark, Mackie's own ten as they are
function DLZMOD_padSwatches(list) {
  try {
    (list || []).forEach((b, i) => {
      if (i >= 10 && b && DLZMOD_light((b.colors || [])[1])) b.textColorON = "#000000";
    });
  } catch (e) { console.error("dlzmod: pad swatches:", e.message); }
}

function DLZMOD_meterModeNow() {
  return Data.data["dlzmod.meterMode"] ?? 0;
}

// Display: the channel meters. The mode is read on every VU message (DLZMOD_vuSet): nothing to apply
function DLZMOD_metersPanel(parent, x, y, w) {
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      // big touch targets: the whole width inside the 28 px margins
      const inner = w - 56, item3 = inner / 3 | 0, item2 = (inner - 40) / 4 | 0;
      this.meterMode = DLZMOD_switchBox(this, 28, 124, 52, "dlzmod.meterMode", ["Mackie", "Both", "Before Fader"], item3, "15pt");
      // the "before the fader" bar's look, only with Both (the other modes have no second bar)
      // "Green" is the meters' colour: with an own colour its name
      const preNames = () => {
        const own = DLZMOD_faderColors()[DLZMOD_lookSel().fader];
        return [own ? own[0] : "Green", "Grey"];
      };
      this.preColor = DLZMOD_switchBox(this, 28, 244, 46, "dlzmod.preColor", preNames(), item2, "14pt");
      Data.regWidget("dlzmod.faderColor", () => this.preColor.setItems(preNames()));
      this.preLevel = DLZMOD_switchBox(this, 28 + 2 * item2 + 40, 244, 46, "dlzmod.preLevel", ["Strong", "Soft"], item2, "14pt");
      const sync = () => {
        const both = DLZMOD_meterModeNow() === 1;
        this.preColor.setVisible(both);
        this.preLevel.setVisible(both);
        this.update();   // hide() only clears the flag: without a repaint the rows stay drawn
      };
      Data.regWidget("dlzmod.meterMode", sync);
      sync();
      this.meterMarks = DLZMOD_switch(this, w, 312, "dlzmod.meterMarks", DLZMOD_applyMeterMarks);
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Meters", Color.white, Font.font(500, "20pt"));
      const max = this.w - 56;
      const mode = DLZMOD_meterModeNow();
      // Mackie's main meter is before the master fader (DLZMOD_vuSet)
      DLZMOD_paintRow(t, 28, 92, "Level Meters", ["After the fader, the main meter before it",
        "After the fader, with the level before it dimmed behind", "Before the fader"][mode] || "", max);
      if (mode === 1) DLZMOD_paintRow(t, 28, 212, "Before-Fader Bar", "", max);
      DLZMOD_paintRow(t, 28, this.meterMarks.geomCenterY(), "Meter Marks",
        "Yellow and red zones, dB marks and numbers", this.w - 28 - 120);
    },
  });
}

// Mod: what is installed and how to update it; Install for an update waiting on the card, on the
// mixer's own screen only; Upload Update... in its place in a browser
function DLZMOD_aboutPanel(parent, x, y, w) {
  // two cards like the Network page: Updates (left), the installer's backup and the logs (right).
  // The buttons stay on this container (page.about.check, .install ...), whichever card shows them
  const cw = (w - 12) / 2 | 0;
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    opaque: false,
    paint: function () {},
    _constructor: function () {
      this.left = DLZMOD_aboutUpdatesCard(this, cw);
      this.right = DLZMOD_aboutLogsCard(this, w, cw);
      DLZMOD_aboutUpdateButtons(this, cw);
      DLZMOD_aboutLogButtons(this, cw);
      this.syncInstall();
    },
    syncInstall: function () {
      const bk = DLZMOD_backupState();
      this.bk.setVisible(!!bk.local && !!bk.card && (!!bk.present || !!bk.partial));
      const p = DLZMOD_updatePending();
      DLZMOD_aboutSyncInstallBack(this, p);
      const waits = DLZMOD_updateWaits();
      this.usb.setVisible(!DLZMOD_external() && !waits);
      const r = DLZMOD_release();
      DLZMOD_aboutSetText(this.check, r.state === "newer" && !waits ? "Download Update..." : "Check for Updates...");
      DLZMOD_aboutSetText(this.diag, DLZMOD_diagLabel());
      DLZMOD_aboutButtonRow(this, cw);
    },
  });
}

// the Updates card (left): the version, the check by itself, what the last check found
function DLZMOD_aboutUpdatesCard(about, cw) {
  return new Widget(about, {
    anchors: [0, 0], size: [cw, DLZMOD_panelH()], bgColor: Color.bgDark,
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Updates", Color.white, Font.font(500, "20pt"));
      const max = this.w - 48;
      DLZMOD_paintRow(t, 24, 96, "Version", DLZMOD_installed(), max - (about.notes.visible ? 162 : 0));
      t.drawText("Automatic Update Check", 24, about.auto.geomCenterY(),
        { color: Color.white, font: Font.font(500, "16pt"), align: "left", valign: "middle" });
      const [text, color] = DLZMOD_updateRow();
      t.drawText(text, 24, 198, DLZMOD_note({ color: color || Color.text, max: max }));
      if (about.usb.visible) {
        t.drawText(DLZMOD_usbHint(), this.w / 2 | 0, this.h - 21, DLZMOD_note({ align: "center", max: max }));
      }
    },
  });
}

// the Backup and Logs card (right)
function DLZMOD_aboutLogsCard(about, w, cw) {
  return new Widget(about, {
    anchors: [w - cw, 0], size: [cw, DLZMOD_panelH()], bgColor: Color.bgDark,
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Backup and Logs", Color.white, Font.font(500, "20pt"));
      const max = this.w - 48;
      // the installer's backup on the card
      const [bkText, bkColor] = DLZMOD_backupRow();
      DLZMOD_paintRow(t, 24, 96, "Installer's Backup", bkText, max - (about.bk.visible ? 142 : 0), bkColor);
      if (DLZMOD_backupState().present) {
        t.drawText("Copy it to a computer and keep it private", 24, 134, DLZMOD_note({ max: max }));
      }
      DLZMOD_paintRow(t, 24, 248, "Logs", "For a bug report", max);
      // the credit, no explanation: smaller, as it would not fit otherwise
      t.drawText("Unofficial mod · github.com/Oulsen/DLZ-Creator-Modded", this.w / 2 | 0, this.h - 24,
        DLZMOD_note({ font: Font.font(500, "12pt"), align: "center", max: max }));
    },
  });
}

// the Updates card's buttons and switch, set on the panel (about.check, .install ...)
function DLZMOD_aboutUpdateButtons(about, cw) {
  const L = about.left, full = cw - 48;
  // Check for Updates... (Download Update... once a new version is found); below it Install
  // Update... (the mixer's own screen) or Upload Update... (a browser), the check by itself
  about.check = DLZMOD_button(L, {
    anchors: [24, 222], size: [full, 56], text: "Check for Updates...",
    onPress: () => DLZMOD_releasePress(),
    getState: function () {
      this.enabled = !DLZMOD_relOffline();
    },
  });
  about.install = DLZMOD_button(L, {
    anchors: [24, 290], size: [full, 56], text: "Install Update...",
    onPress: () => DLZMOD_askUpdate(DLZMOD_updatePending()),
  });
  // From USB Drive... (the mixer's own screen; not while an update waits for Install)
  about.usb = DLZMOD_button(L, {
    anchors: [24, 290], size: [full, 56], text: "From USB Drive...",
    visible: !DLZMOD_external(), onPress: () => DLZMOD_usbPress(),
    getState: function () {
      this.enabled = DLZMOD_usbReady();
    },
  });
  // a drive in or out: the button and the line under it
  Data.regWidget("usb", () => about.update());
  about.upload = DLZMOD_button(L, {
    anchors: [24, 290], size: [full, 56], text: "Upload Update...",
    visible: DLZMOD_external(), onPress: () => DLZMOD_uploadPick(),
  });
  about.auto = DLZMOD_switch(L, cw, 128, "dlzmod.updateAuto", () => about.update());
  // the installed version's notes again, as after its update (none stamped in: no button)
  about.notes = DLZMOD_button(L, {
    anchors: [cw - 24 - 150, 73], size: [150, 46], text: "What's New",
    visible: !!DLZMOD_versionNotes(),
    onPress: () => DLZMOD_releaseNotes({ version: DLZMOD_version(), notes: DLZMOD_versionNotes() }),
  });
  // back to the version before the last update (the mixer's own screen), next to the button
  // under Check for Updates
  about.back = DLZMOD_button(L, {
    anchors: [24, 290], size: [full, 56], text: "Go Back...",
    onPress: () => DLZMOD_askRevert(DLZMOD_updateRevertable()),
  });
}

// the Backup and Logs card's buttons, set on the panel (about.bk, .diag, .saveLogs, .logs, and the
// settings' two: .svSettings and .openSettings, in a browser .dlSettings and .ldSettings)
function DLZMOD_aboutLogButtons(about, cw) {
  const R = about.right, full = cw - 48, half = (full - 12) / 2 | 0, diagW = 230;
  // Delete the backup, next to its row, only on the mixer's own screen and while there is a backup to delete
  about.bk = DLZMOD_button(R, {
    anchors: [cw - 24 - 130, 73], size: [130, 46], text: "Delete...", visible: false,
    onPress: () => DLZMOD_askBackupDelete(),
    getState: function () {
      this.enabled = !DLZMOD_backupState().busy;
    },
  });
  // Diagnostic Logging on or off, its state on the button, and Save Logs (the mixer's own screen; the
  // server takes both from there only); in a browser the logs to download instead
  about.diag = DLZMOD_button(R, {
    anchors: [24, 280], size: [diagW, 56], text: DLZMOD_diagLabel(),
    visible: !DLZMOD_external(), onPress: () => DLZMOD_askDiag(),
  });
  about.saveLogs = DLZMOD_button(R, {
    anchors: [24 + diagW + 12, 280], size: [full - diagW - 12, 56], text: "Save Logs...",
    visible: !DLZMOD_external(), onPress: () => DLZMOD_askSaveLogs(),
  });
  about.logs = DLZMOD_button(R, {
    anchors: [24, 280], size: [full, 56], text: "Download Logs",
    visible: DLZMOD_external(), onPress: () => DLZMOD_downloadLogs(),
  });
  // the mixer's settings as a file and back: on the screen to and from the SD card or a USB drive
  about.svSettings = DLZMOD_button(R, {
    anchors: [24, 152], size: [half, 56], text: "Save Settings...",
    visible: !DLZMOD_external(), onPress: () => DLZMOD_askSaveSettings(),
  });
  about.openSettings = DLZMOD_button(R, {
    anchors: [24 + half + 12, 152], size: [half, 56], text: "Load Settings...",
    visible: !DLZMOD_external(), onPress: () => DLZMOD_loadSettingsList(),
  });
  // in a browser as a download and an upload (Load only prepares them: the mixer's own screen confirms)
  about.dlSettings = DLZMOD_button(R, {
    anchors: [24, 152], size: [half, 56], text: "Download Settings",
    visible: DLZMOD_external(), onPress: () => DLZMOD_downloadSettings(),
  });
  about.ldSettings = DLZMOD_button(R, {
    anchors: [24 + half + 12, 152], size: [half, 56], text: "Load Settings...",
    visible: DLZMOD_external(), onPress: () => DLZMOD_settingsPick(),
  });
}

// Install Update... and Go Back...: shown or not (p: the update waiting for Install), Go Back's text
function DLZMOD_aboutSyncInstallBack(about, p) {
  about.install.setVisible(!!p && !p.approved && !!(DLZMOD_updateInfo.status || {}).local);
  const back = DLZMOD_updateRevertable();
  about.back.setVisible(!!back && !!(DLZMOD_updateInfo.status || {}).local && !(p && p.approved));
  DLZMOD_aboutSetText(about.back, back && back.asked ? "Don't Go Back" : "Go Back...");
}

// a button's text, repainted only when it changes
function DLZMOD_aboutSetText(b, text) {
  if (b.text !== text) {
    b.text = text;
    b.update();
  }
}

// the row under Check for Updates: Install, From USB Drive or Upload Update, and Go Back next to
// it when there is a version to go back to; one alone takes the whole width
function DLZMOD_aboutButtonRow(about, cw) {
  const full = cw - 48, gap = 12;
  const shown = [about.install, about.usb, about.upload, about.back].filter((b) => b.visible);
  // (three only next to an update that did not install before: short names, or they would not fit)
  const three = shown.length > 2;
  DLZMOD_aboutSetText(about.install, three ? "Install..." : "Install Update...");
  DLZMOD_aboutSetText(about.usb, three ? "From USB..." : "From USB Drive...");
  const bw = shown.length > 1 ? (full - gap * (shown.length - 1)) / shown.length | 0 : full;
  // ("Don't Go Back" has no shorter name: it gets smaller as one of three)
  about.back.textStyle.font = Font.font(600, three && about.back.text.length > 10 ? "13pt" : "15pt");
  let bx = 24;
  // (anchors: Mackie's layout places a widget by them again later)
  for (const b of shown) {
    b.setSize(bw, 56);
    b.setAnchors(bx, 290);
    bx += bw + gap;
  }
}
