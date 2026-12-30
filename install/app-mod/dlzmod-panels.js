// The cards of the Display and Modded tabs, and the card, row, switch and window helpers the mod's tabs share.

// height of the cards on the mod's tabs (see DLZMOD_tabPage)
function DLZMOD_panelH() {
  return 440;
}

// a card on one of the mod's tabs, at x and w wide, the whole height; p: what it holds and paints
function DLZMOD_card(parent, x, w, p) {
  return new Widget(parent, Object.assign({
    anchors: [x, 0], size: [w, DLZMOD_panelH()], bgColor: Color.bgDark,
  }, p));
}

// how the mod's tabs write an explanation or a status, readable at arm's length (o: what differs)
function DLZMOD_note(o) {
  return Object.assign({ color: Color.text, font: Font.font(500, "12pt"), align: "left", valign: "middle" }, o);
}

// text row of a card: title, explanation below
function DLZMOD_paintRow(t, x, y, title, sub, max, subColor) {
  t.drawText(title, x, y - 12, { color: Color.white, font: Font.font(500, "16pt"), align: "left", valign: "middle" });
  if (sub) t.drawText(sub, x, y + 14, DLZMOD_note({ color: subColor || Color.text, max: max }));
}

// a button on the mod's own pages and popups: Mackie's size, with white text as on Mackie's Channel page
// (E1Button's own is grey on grey, hard to read from a distance)
function DLZMOD_button(parent, p) {
  return new E1Button(parent, Object.assign({ textColor: Color.white }, p));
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

// a popup button's press whose own popup follows: the question goes first (closing it afterwards would wipe
// the new one)
function DLZMOD_closeThen(then) {
  return function () {
    this.parent.destroy();
    then();
  };
}

// Mackie's window with the card's title
function DLZMOD_paintPanel(w, t, title) {
  PAINT_WINDOW_BG.call(w, t);
  t.drawText(title, w.w / 2 | 0, 40, { color: Color.white, font: Font.font(500, "20pt"), align: "center",
    valign: "middle" });
}

// same switch as Mackie's DEMO MODE, 24 px from the right edge of a card w wide. color: ON's, Mackie's green
// unless the caller has another (the Modded tab: DLZMOD_accent)
function DLZMOD_switch(parent, w, y, key, apply, color) {
  return new Switcher(parent, {
    anchors: [w - 24 - 72, y], size: [72, 46], margin: 10,
    bgColors: [Color.buttonBg, color || Color.main], knobMargin: 0, key: key,
    onToggleON: apply, onToggleOFF: apply,
  });
}

// The same switch for something the server keeps, which is no hub key: get() gives [on, enabled]. A tap flips
// it only until the next status, so what it starts may still be cancelled
function DLZMOD_stateSwitch(parent, x, y, get, on, off, color) {
  return new Switcher(parent, {
    anchors: [x, y], size: [72, 46], margin: 10,
    bgColors: [Color.buttonBg, color || Color.main], knobMargin: 0,
    getState: function () {
      [this.value, this.enabled] = get();
    },
    setVal: function (v) {
      this.value = v;
    },
    onToggleON: on, onToggleOFF: off,
  });
}

// In a browser, what only the mixer's own screen may do is there in grey, does nothing when tapped and shows no value:
// a button on a card w wide
function DLZMOD_greyButton(parent, y, w, text) {
  return DLZMOD_button(parent, { anchors: [24, y], size: [w - 48, 56], text: text, enabled: false });
}

// and a switch without its knob, neither on nor off
function DLZMOD_greySwitch(parent, x, y) {
  return new Switcher(parent, {
    anchors: [x, y], size: [72, 46], margin: 10, bgColors: [Color.buttonBg, Color.buttonBg], enabled: false,
    disabledAlpha: 0.7,   // Mackie's 0.25 leaves nothing to see without the knob
    getState: function () {},
    paintKnob: function () {},
  });
}

// Mackie's segmented control, in Mackie's green. applyParams takes an array parameter's first element
// (Mackie writes items:[["",""]]), and only setItems derives w from the items: both given here
function DLZMOD_switchBox(parent, x, y, h, key, items, itemWidth, size) {
  return new SwitchBox(parent, {
    anchors: [x, y], w: items.length * itemWidth, h: h, itemWidth: itemWidth, key: key,
    items: [items], bgColor: Color.buttonBg, color: Color.main,
    alphaOn: 1, textColorOn: "#000000", border: 0, borderOn: 0,
    textStyle: { offsetX: 0, offsetY: 1, font: Font.font(500, size), align: "center", valign: "middle" },
  });
}

// Colors: the theme, the accent colour and the background, chosen with big buttons in their own colours. A tap
// saves it, and the whole screen is in the new colours at once (DLZMOD_themeChanged): the screen is
// the preview, in a browser too (the server takes these keys from the mixer's own screen and from paired devices)
function DLZMOD_coloursCard(parent, x, w) {
  const keys = { theme: "dlzmod.theme", bg: "dlzmod.bgColor", fader: "dlzmod.faderColor" };
  const pick = (k, v) => () => {
    if (DLZMOD_lookSel()[k] !== v) Data.set(keys[k], v);
  };
  return DLZMOD_card(parent, x, w, {
    _constructor: function () {
      const L = DLZMOD_COLOURS;
      // Contrast and Background: two named buttons each, right of their label
      const named = (list, k, y, id) => list.map((c, i) => new Button(this, {
        anchors: [w - 24 - (list.length - i) * (130 + L.GAP) + L.GAP, y], size: [130, L.H],
        text: c, round: 6, triggerOnUp: true, border: 3, textColor: Color.white, textColorON: Color.white,
        textStyle: { font: Font.font(600, "14pt"), offsetX: 0, offsetY: 1, align: "center", valign: "middle" },
        onPress: pick(k, id(i)),
      }));
      this.themeBtns = named(DLZMOD_themes().map((th) => th.name), "theme", L.CONTRAST, (i) => DLZMOD_themes()[i].id);
      this.bgBtns = named(DLZMOD_bgColors().map((c) => c ? c[0] : "Default"), "bg", L.BACKGROUND, (i) => i);
      this.faderBtns = DLZMOD_faderColors().map((c, i) => DLZMOD_swatch(this, i, pick("fader", i)));
      // also a change from another screen
      for (const k of Object.values(keys)) Data.regWidget(k, () => this.sync());
      this.sync();
    },
    sync: function () {
      DLZMOD_coloursSync(this);
    },
    paint: function (t) {
      DLZMOD_coloursPaint(this, t);
    },
  });
}

// where the Colors card has its rows: buttons H high; the colours in COLS columns of W, GAP apart
const DLZMOD_COLOURS = { H: 50, CONTRAST: 70, COLOR: 160, ROW: 80, BACKGROUND: 338, COLS: 4, W: 94, GAP: 9 };

function DLZMOD_swatchAt(i) {
  const L = DLZMOD_COLOURS;
  return [24 + (i % L.COLS) * (L.W + L.GAP), L.COLOR + (i / L.COLS | 0) * L.ROW];
}

// one colour to choose; the chosen one has a thick white edge and a tick, dark or light against it
function DLZMOD_swatch(card, i, onPress) {
  const { W, H } = DLZMOD_COLOURS;
  return new Button(card, {
    anchors: DLZMOD_swatchAt(i), size: [W, H], round: 6, triggerOnUp: true, border: 2, onPress: onPress,
    paintOverlay: function (t) {
      if (!this.chosen) return;
      // on a light swatch the white edge needs a dark line inside to show
      if (DLZMOD_light(this.colors[0])) t.sRect("#000000", 2, 5, 5, W - 10, H - 10, 3);
      t.drawText("✓", W / 2, H / 2 + 1, { color: DLZMOD_light(this.colors[0]) ? "#000000" : "#ffffff",
        font: Font.font(600, "24pt"), align: "center", valign: "middle" });
    },
  });
}

function DLZMOD_coloursSync(card) {
  const sel = DLZMOD_lookSel(), look = DLZMOD_look(sel), on = "#ffffff", off = "#5a5a5a";
  // "Default": the look's own background and colour
  const plain = DLZMOD_look({ theme: sel.theme, bg: 0, fader: 0 });
  card.themeBtns.forEach((b, i) => {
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
  mark(card.bgBtns, "bg", (i) => DLZMOD_look(Object.assign({}, sel, { bg: i })).bg || plain.colors.bg || "#000000");
  mark(card.faderBtns, "fader", (i) => DLZMOD_faderTone(DLZMOD_faderColors()[i], sel.theme) || DLZMOD_accent(plain));
  card.update();
}

function DLZMOD_coloursPaint(card, t) {
  const L = DLZMOD_COLOURS;
  DLZMOD_paintPanel(card, t, "Colors");
  const label = { color: Color.white, font: Font.font(500, "16pt"), align: "left", valign: "middle" };
  t.drawText("Contrast", 24, L.CONTRAST + L.H / 2, label);
  t.drawText("Background", 24, L.BACKGROUND + L.H / 2, label);
  t.drawText("Color", 24, L.COLOR - 19, label);
  t.drawText("Faders, meters, what is selected", card.w - 24, L.COLOR - 18, DLZMOD_note({ align: "right" }));
  DLZMOD_faderColors().forEach((c, i) => {
    const [x, y] = DLZMOD_swatchAt(i);
    t.drawText(c ? c[0] : "Default", x + L.W / 2, y + L.H + 14,
      { color: "#bdbdbd", font: Font.font(500, "11pt"), align: "center", valign: "middle" });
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

// Display: the channel meters and the header. The mode is read on every VU message (DLZMOD_vuSet): nothing to
// apply
function DLZMOD_metersCard(parent, x, w) {
  return DLZMOD_card(parent, x, w, {
    _constructor: function () {
      const inner = w - 48, item3 = inner / 3 | 0, item2 = (inner - 16) / 4 | 0;
      this.meterMode = DLZMOD_switchBox(this, 24, 122, 52, "dlzmod.meterMode",
        ["After Fader", "Both", "Before Fader"], item3, "14pt");
      // the "before the fader" bar's look, only with Both (the other modes have no second bar)
      // "Green" is the meters' colour: with an own colour its name
      const preNames = () => {
        const own = DLZMOD_faderColors()[DLZMOD_lookSel().fader];
        return [own ? own[0] : "Green", "Grey"];
      };
      this.preColor = DLZMOD_switchBox(this, 24, 222, 46, "dlzmod.preColor", preNames(), item2, "14pt");
      Data.regWidget("dlzmod.faderColor", () => this.preColor.setItems(preNames()));
      this.preLevel = DLZMOD_switchBox(this, 24 + 2 * item2 + 16, 222, 46, "dlzmod.preLevel",
        ["Strong", "Soft"], item2, "14pt");
      const sync = () => {
        const both = DLZMOD_meterModeNow() === 1;
        this.preColor.setVisible(both);
        this.preLevel.setVisible(both);
        this.update();   // hide() only clears the flag: without a repaint the rows stay drawn
      };
      Data.regWidget("dlzmod.meterMode", sync);
      sync();
      this.meterMarks = DLZMOD_switch(this, w, 296, "dlzmod.meterMarks", DLZMOD_applyMeterMarks);
      this.hideHeader = DLZMOD_switch(this, w, 366, "dlzmod.hideHeader", DLZMOD_applyHeader);
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Meters and Header");
      const max = this.w - 48, mode = DLZMOD_meterModeNow(), beside = this.w - 24 - 120;
      // Mackie's main meter is before the master fader (DLZMOD_vuSet)
      DLZMOD_paintRow(t, 24, 92, "Level Meters", ["After the fader, the main meter before it",
        "After the fader, with the level before it dimmed behind", "Before the fader"][mode] || "", max);
      if (mode === 1) DLZMOD_paintRow(t, 24, 214, "Before-Fader Bar", "", max);
      DLZMOD_paintRow(t, 24, this.meterMarks.geomCenterY(), "Meter Marks", "Yellow and red zones, dB numbers", beside);
      DLZMOD_paintRow(t, 24, this.hideHeader.geomCenterY(), "Hide Header", "The status icons; messages still show",
        beside);
    },
  });
}

// The Modded tab: what is installed and how to update it; the mixer's settings as a file, SSH, and Logs and Backup
function DLZMOD_moddedPage(parent, y) {
  // The buttons are on this container too (page.about.next, .back ...), whichever card shows them
  return DLZMOD_tabPage(parent, y, {
    _constructor: function () {
      const w = DLZMOD_tabPageW(), cw = (w - 12) / 2 | 0;
      this.left = DLZMOD_updatesCard(this, cw);
      this.right = DLZMOD_settingsCard(this, w - cw, cw);
      DLZMOD_updateButtons(this, cw);
      DLZMOD_versionButtons(this, cw);
      DLZMOD_settingsButtons(this, cw);
      this.cw = cw;
      this.syncUpdates();
    },
    onShow: function () {
      $NET.cmd("DLZMOD_RELEASE", { op: "status" });
      if (!DLZMOD_external()) $NET.cmd("DLZMOD_NET", { op: "status" });   // SSH's line
      setTimeout(DLZMOD_releaseSeen, 0);   // once the page is on screen
    },
    syncUpdates: function () {
      DLZMOD_updateSync(this);
    },
  });
}

// where the Updates card has its rows. Go Back is up at the version, away from the large button
const DLZMOD_UPDATES = { VERSION: 96, VERSION_W: 118, STATUS: 156, NEXT: 194, NEXT_H: 72, OTHERS: 282,
  OTHERS_H: 54, HINT: 352, AUTO: 378 };

// the Updates card (left): the version, what the last check found, the next step, the check by itself
function DLZMOD_updatesCard(about, cw) {
  const L = DLZMOD_UPDATES;
  return DLZMOD_card(about, 0, cw, {
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Updates");
      const max = this.w - 48, beside = [about.back, about.notes].filter((b) => b.visible).length;
      DLZMOD_paintRow(t, 24, L.VERSION, "Version", DLZMOD_installed(), max - beside * (L.VERSION_W + 14));
      const s = DLZMOD_updateStatus(about.step), title = Font.font(500, "16pt");
      t.drawText(s.text, 24, L.STATUS - 8, { color: s.color || Color.white, font: title, align: "left", valign: "middle", max: max });
      if (s.sub) t.drawText(s.sub, 24, L.STATUS + 18, DLZMOD_note({ color: s.subColor || Color.text, max: max }));
      const elsewhere = DLZMOD_UPDATE_ELSEWHERE[about.step];
      if (elsewhere) {
        t.drawText(elsewhere, this.w / 2 | 0, L.NEXT + L.NEXT_H / 2, { color: Color.white, font: title, align: "center",
          valign: "middle", max: max });
      }
      const hint = about.usb.visible ? DLZMOD_usbHint()
        : about.back.visible && !DLZMOD_updateLocal() ? DLZMOD_screenText("Go Back") : "";
      if (hint) t.drawText(hint, this.w / 2 | 0, L.HINT, DLZMOD_note({ align: "center", max: max }));
      t.drawText("Automatic Update Check", 24, about.auto.geomCenterY(),
        { color: Color.white, font: title, align: "left", valign: "middle" });
    },
  });
}

// the Updates card's large button, the grey ones under it and the switch, set on the page (about.next, .usb ...).
// Which are there, and where: DLZMOD_updateSync
function DLZMOD_updateButtons(about, cw) {
  const L = DLZMOD_UPDATES, full = cw - 48;
  about.next = DLZMOD_button(about.left, {
    anchors: [24, L.NEXT], size: [full, L.NEXT_H], text: "",
    onPress: () => {
      const press = (DLZMOD_UPDATE_STEPS[about.step] || [])[1];
      if (press) press();
    },
    getState: function () {
      this.enabled = DLZMOD_updateReady(about.step);
      this.colors = this.enabled ? DLZMOD_buttonColors("go") : about.greyColors;
    },
  });
  about.greyColors = about.next.colors;
  for (const k of ["check", "again", "usb", "upload"]) {
    const [text, press] = DLZMOD_UPDATE_STEPS[k];
    about[k] = DLZMOD_button(about.left, { anchors: [24, L.OTHERS], size: [full, L.OTHERS_H], text: text, visible: false,
      onPress: () => press() });
  }
  about.usb.getState = function () {
    this.enabled = DLZMOD_usbReady() && !DLZMOD_relRunning() && !DLZMOD_updateHeld("usb");
  };
  about.upload.getState = function () {
    this.enabled = !DLZMOD_updateHeld("upload");
  };
  // a drive in or out: the next step, From USB Drive... and the line under it; a recording's start and end
  for (const k of ["usb"].concat(DLZMOD_REC_KEYS)) Data.regWidget(k, DLZMOD_moddedSync);
  about.auto = DLZMOD_switch(about.left, cw, L.AUTO, "dlzmod.updateAuto", () => about.update(), DLZMOD_accent());
}

// beside the version: back to the one before the last update (grey in a browser), and the installed one's
// notes again, as after its update, with the way to the list of all features
function DLZMOD_versionButtons(about, cw) {
  const y = DLZMOD_UPDATES.VERSION - 23, w = DLZMOD_UPDATES.VERSION_W;
  about.notes = DLZMOD_button(about.left, {
    anchors: [cw - 24 - w, y], size: [w, 46], text: "What's New",
    onPress: () => DLZMOD_releaseNotes({ version: DLZMOD_version(), notes: DLZMOD_versionNotes() }),
  });
  about.back = DLZMOD_button(about.left, {
    anchors: [cw - 24 - w - (w + 14), y], size: [w, 46], text: "Go Back...",
    onPress: () => DLZMOD_askRevert(DLZMOD_updateRevertable()),
    getState: function () {
      this.enabled = DLZMOD_updateLocal();
    },
  });
}

// the Updates card's buttons for the next step: the large one green while it can be tapped, the others side by side
function DLZMOD_updateSync(about) {
  const step = about.step = DLZMOD_updateStep(), known = DLZMOD_UPDATE_STEPS[step];
  about.next.setVisible(!!known);
  about.next.text = known ? known[0] : "";
  const others = DLZMOD_updateOthers(step), gap = 12;
  for (const k of ["check", "again", "usb", "upload"]) about[k].setVisible(others.includes(k));
  // (three have no room for their whole names)
  const three = others.length > 2, w = (about.cw - 48 - gap * (others.length - 1)) / others.length | 0;
  about.check.text = three ? "Check..." : DLZMOD_UPDATE_STEPS.check[0];
  about.usb.text = three ? "From USB..." : DLZMOD_UPDATE_STEPS.usb[0];
  others.forEach((k, i) => {
    about[k].setSize(w, DLZMOD_UPDATES.OTHERS_H);
    // (anchors: Mackie's layout places a widget by them again later)
    about[k].setAnchors(24 + i * (w + gap), DLZMOD_UPDATES.OTHERS);
  });
  const back = DLZMOD_updateRevertable(), p = DLZMOD_updatePending();
  about.back.setVisible(!!back && (DLZMOD_updateLocal() || DLZMOD_external()) && !(p && p.approved));
  about.back.text = back && back.asked ? "Don't Go Back" : "Go Back...";
}

// where the Settings and Advanced card has its two blocks, a row of text and the buttons under it: the first level
// with Version, the second's buttons with the grey ones beside them
const DLZMOD_SETTINGS = { MIXER: 96, ADVANCED: DLZMOD_UPDATES.OTHERS - 34, BUTTONS: 34 };

// the Settings and Advanced card (right). A browser gets nothing about SSH: grey, not on or off
function DLZMOD_settingsCard(about, x, cw) {
  return DLZMOD_card(about, x, cw, {
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Settings and Advanced");
      const max = this.w - 48, L = DLZMOD_SETTINGS;
      const [line, color] = DLZMOD_external() ? [DLZMOD_screenText("SSH")] : DLZMOD_sshLine(DLZMOD_netState());
      DLZMOD_paintRow(t, 24, L.MIXER, "The Mixer's Settings", "With all presets and pad sounds, as one file", max);
      DLZMOD_paintRow(t, 24, L.ADVANCED, "Advanced", line, max, color);
      // the credit, no explanation: smaller, as it would not fit otherwise
      t.drawText("Unofficial mod · github.com/Oulsen/DLZ-Creator-Modded", this.w / 2 | 0, this.h - 19,
        DLZMOD_note({ align: "center", max: max }));
    },
  });
}

// the Settings and Advanced card's buttons, set on the page (about.ssh; about.support: Logs and Backup;
// the settings' two: .svSettings and .openSettings, in a browser .dlSettings and .ldSettings)
function DLZMOD_settingsButtons(about, cw) {
  const R = about.right, half = (cw - 48 - 12) / 2 | 0, external = DLZMOD_external(), L = DLZMOD_SETTINGS;
  const top = L.MIXER + L.BUTTONS, low = L.ADVANCED + L.BUTTONS;
  const button = (left, text, visible, press) => DLZMOD_button(R, {
    anchors: [left ? 24 : 24 + half + 12, top], size: [half, 56], text: text, visible: visible, onPress: press,
  });
  // the mixer's settings as a file and back: on the screen to and from the SD card or a USB drive
  about.svSettings = button(true, "Save Settings...", !external, () => DLZMOD_askSaveSettings());
  about.openSettings = button(false, "Load Settings...", !external, () => DLZMOD_loadSettingsList());
  // in a browser as a download and an upload (Load only prepares them: the mixer's own screen confirms)
  about.dlSettings = button(true, "Download Settings", external, () => DLZMOD_downloadSettings());
  about.ldSettings = button(false, "Load Settings...", external, () => DLZMOD_settingsPick());
  about.ssh = DLZMOD_button(R, {
    anchors: [24, low], size: [half, 56], text: "SSH...", enabled: !external, onPress: () => DLZMOD_sshPopup(),
  });
  about.support = DLZMOD_button(R, {
    anchors: [24 + half + 12, low], size: [half, 56], text: "Logs and Backup...",
    onPress: () => DLZMOD_supportPopup(),
  });
}
