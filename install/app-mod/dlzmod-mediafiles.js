// Save Settings, Load Settings and Save Logs on the mixer's own screen (the Mod tab's Backup and Logs
// card): where to, the list of settings files, and the outcome. The server mod does the work
// (dlzmod-server-mediafiles.js); a picked file is then asked about as an uploaded one
// (DLZMOD_askSettings).

// the message while the mixer works, with its time-out; the open list
var DLZMOD_filesUi = { popup: null, timer: null, list: null };

const DLZMOD_FILES_LAYOUT = { ROWS: 6, ROW_H: 48, TOP: 66, W: 860, H: 440 };

// the media a file can go to or come from now: [{id, name}], the stick first
function DLZMOD_filesMedia() {
  return [{ id: "usb", name: "USB Stick" }, { id: "sd", name: "SD Card" }].filter((m) => Data.get(m.id) === 1);
}

// nothing to save to or load from: says so, and why for a stick the mixer cannot read; true: stop there
function DLZMOD_filesNone(title) {
  if (DLZMOD_filesMedia().length) return false;
  showMessage(Data.get("usb") === 2 ? "The mixer cannot read this USB stick:\nuse FAT32 or exFAT."
    : "The mixer sees no SD card or USB stick.\nPut in a USB stick and try again.", { title: title });
  return true;
}

// Save Settings...: where to, only what is in the mixer. DLZMOD_filesAsk, here and at Save Logs: the
// question about a settings file closes this one (DLZMOD_askSettings)
function DLZMOD_askSaveSettings() {
  const title = "Save Settings";
  if (DLZMOD_filesNone(title)) return;
  const style = { textStyle: { font: Font.font(600, "16pt") } };
  const media = DLZMOD_filesMedia().map((m) => Object.assign({ text: m.name, textColors: [Color.main, Color.white],
    colors: [Color.confirm, Color.main], onPress: function () {
      this.parent.destroy();
      DLZMOD_filesSend("Saving the settings.\nDo not switch the mixer off" + (m.id === "usb" ? "\nor take the stick out." : "."),
        { op: "save", to: m.id });
    } }, style));
  askConfirm("Save all settings, presets and pad sounds\nas one file. Where to?\n" +
    "A file on the SD card is lost when the card\nis written again; one on a USB stick stays.\n" +
    "Not in it: Wi-Fi, the lock PIN, paired devices.", {
    DLZMOD_filesAsk: true, title: title, w: 760, font: Font.font(500, "16pt"), textDY: 30,
    buttons: media.concat(Object.assign({ text: "Cancel", onPress: function () {
      this.parent.destroy();
    } }, style)),
  });
}

// Load Settings...: the files on the card and the stick (DLZMOD_filesListed)
function DLZMOD_loadSettingsList() {
  if (DLZMOD_filesNone("Load Settings")) return;
  DLZMOD_filesSend("Looking for settings files.", { op: "list" }, 60);
}

// Save Logs...: where they go and what is not in them, then the save
function DLZMOD_askSaveLogs() {
  const title = "Save Logs";
  if (DLZMOD_filesNone(title)) return;
  const usb = DLZMOD_filesMedia()[0].id === "usb";
  askConfirm("Save the logs as one file, for a bug report,\non the " + (usb ? "USB stick" : "SD card") +
    "?\nIt can take a few minutes.\nPasswords and keys are left out,\nnetwork names are in it." +
    (usb ? "" : "\nWith a USB stick in, they go there."), {
    DLZMOD_filesAsk: true, title: title, font: Font.font(500, "16pt"), textDY: 30,
    buttons: [
      { text: "Save", textStyle: { font: Font.font(600, "16pt") }, textColors: [Color.main, Color.white], colors: [Color.confirm, Color.main] },
      { text: "Cancel", textStyle: { font: Font.font(600, "16pt") } },
    ],
  }, () => DLZMOD_filesSend("Saving the logs.\nThis can take a few minutes." + (usb ? "\nLeave the stick in." : ""), { op: "logs" }));
}

// a request to the server behind a message that stays until its answer, or `seconds` without one (longer
// than the server's own limits). A tap next to it does not close it
function DLZMOD_filesSend(text, args, seconds = 900) {
  DLZMOD_filesIdle();
  const s = DLZMOD_filesUi;
  s.popup = new PopupShowProgress(app, { autoCloseModal: false, title: "", icon: $FA.save, text: text });
  s.timer = setTimeout(() => DLZMOD_filesResult({ ok: false, text: "No answer from the mixer.\nTry again." }), seconds * 1000);
  $NET.cmd("DLZMOD_FILES", args);
}

// the message and the list closed: an answer, or a question that needs the screen to itself
function DLZMOD_filesIdle() {
  const s = DLZMOD_filesUi;
  clearTimeout(s.timer);
  if (s.popup) s.popup.close();
  s.popup = null;
  if (s.list) s.list.close();
}

// the screen is connected again (DLZMOD_connected): the server most likely restarted, and no answer comes
function DLZMOD_filesLost() {
  if (!DLZMOD_filesUi.popup) return;
  DLZMOD_filesResult({ ok: false, text: "The connection was lost meanwhile.\nTry again." });
}

// the outcome: where the file is, or why there is none; then what is not in it (left: {n, names}), in the
// words of Download Settings
function DLZMOD_filesResult(r) {
  if (!r) return;
  DLZMOD_filesIdle();
  const opts = { title: r.title || "", textColor: r.ok ? Color.green : Color.red2, w: 640,
    font: Font.font(500, "17pt"), textDY: 32 };
  if (r.left) {
    opts.buttons = [{ text: $FA.check, textStyle: { font: Font.fa("36px") }, textColors: [Color.main, Color.white],
      colors: [Color.confirm, Color.main], onPress: function () {
        this.parent.destroy();
        showMessage("Not everything is in the file:\n" + DLZMOD_settingsLeftNames(r.left),
          { title: r.title || "", w: 640, h: 440, font: Font.font(500, "15pt") });
      } }];
  }
  showMessage(r.text, opts);
}

// the files the server found (l: {files, error}): the list, or a message when there are none
function DLZMOD_filesListed(l) {
  // an answer that comes after the time-out: no list out of nowhere
  if (!l || !DLZMOD_filesUi.popup) return;
  DLZMOD_filesIdle();
  const files = Array.isArray(l.files) ? l.files : [];
  if (files.length) return DLZMOD_filesPopup(files, l.error);
  showMessage(l.error || "No settings files found.\nThe mixer looks in the folder dlzmod-settings\n" +
    "and outside all folders, on the SD card\nand on a USB stick.",
    { title: "Load Settings", font: Font.font(500, "16pt") });
}

// The list in a Mackie popup (modal), newest first, in pages; error: the medium that could not be read, said
// between the buttons. A tap on a row closes it; the mixer then checks that file and asks
function DLZMOD_filesPopup(files, error) {
  const { ROWS, ROW_H, TOP, W, H } = DLZMOD_FILES_LAYOUT;
  const pages = Math.ceil(files.length / ROWS);
  DLZMOD_filesUi.list = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup, page: 0,
    initWidgets: function () {
      for (let i = 0; i < ROWS; i++) {
        DLZMOD_touchRow(this, [24, TOP + i * ROW_H], [W - 48, ROW_H - 6], i, (p, j) => p.items()[j]);
      }
      DLZMOD_zonePageButtons(this, pages);
    },
    // every way out ends here, a tap outside the popup too (see DLZMOD_wifiList)
    onDestroy: function () {
      DLZMOD_filesUi.list = null;
      PopupWindow.prototype.onDestroy.call(this);
    },
    show: function (page) {
      this.page = Math.max(0, Math.min(page, pages - 1));
      this.update();
    },
    items: function () {
      return files.slice(this.page * ROWS, (this.page + 1) * ROWS);
    },
    pick: function (f) {
      this.close();
      DLZMOD_filesSend("Reading the settings file.", { op: "pick", medium: f.medium, dir: f.dir, name: f.name });
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      t.drawText("Load Settings" + (pages > 1 ? "  " + (this.page + 1) + "/" + pages : ""), W / 2 | 0, 36,
        { color: Color.white, font: Font.font(600, "18pt"), align: "center", valign: "middle" });
      this.items().forEach((f, i) => DLZMOD_filesRowPaint(t, f, TOP + i * ROW_H));
      if (error) {
        t.drawText(error, 532, H - 47,
          { color: Color.red2, font: Font.font(500, "12pt"), align: "center", valign: "middle", max: 236 });
      }
    },
  });
}

// one file's row at y: its name, when it was made, where it is
function DLZMOD_filesRowPaint(t, f, y) {
  const { ROW_H, W } = DLZMOD_FILES_LAYOUT;
  const cy = y + (ROW_H - 6) / 2 | 0;
  t.fRect(Color.buttonBg, 24, y, W - 48, ROW_H - 6);
  t.drawText($F.shortenMid(f.name, 42), 40, cy, { color: Color.white, font: Font.font(500, "14pt"), align: "left", valign: "middle", max: 440 });
  t.drawText(f.time, 500, cy, { color: "#bdbdbd", font: Font.font(500, "13pt"), align: "left", valign: "middle", max: 190 });
  t.drawText(f.medium === "usb" ? "USB Stick" : "SD Card", W - 40, cy,
    { color: "#bdbdbd", font: Font.font(500, "13pt"), align: "right", valign: "middle" });
}
