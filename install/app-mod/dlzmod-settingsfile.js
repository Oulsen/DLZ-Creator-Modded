// The Modded tab's Download Settings and Load Settings (a browser), and the question and answer for a
// load on the mixer's own screen. The server mod does the work (dlzmod-server-settingsfile.js).

// the file picker in the page, and a send under way; on the mixer's screen the message while Load works
var DLZMOD_settingsFile = { input: null, busy: false, popup: null, timer: null, lang: "" };

// what the mixer says will not be in the download (its X-DLZMod-Left-Out header), as a message; "": all in
function DLZMOD_settingsLeftOut(header) {
  if (!header) return "";
  let l = {};
  try {
    l = JSON.parse(decodeURIComponent(header));
  } catch (e) {
    // a header that cannot be read still says that something is missing
  }
  return "The settings are downloading, but not everything is in:\n" + DLZMOD_settingsLeftNames(l);
}

// what is not in a settings file (l: {n, names: the first few}) and what to do about it
function DLZMOD_settingsLeftNames(l) {
  const names = Array.isArray(l.names) ? l.names : [];
  return (names.length ? names.join("\n") : "some files") +
    (l.n > names.length ? "\nand " + (l.n - names.length) + " more" : "") +
    "\nMissing, damaged, too big, or a name that is too long.\nKeep your own copy of these.";
}

// Download Settings (a browser): the settings as one .tar; a HEAD first, so a busy mixer gets a
// message instead of a broken file, and files that do not fit are named
function DLZMOD_downloadSettings() {
  const title = "Download Settings";
  fetch("/dlzmod-settings.tar", { method: "HEAD", cache: "no-store" }).then((r) => {
    if (r.status === 503) return showMessage("The mixer is busy with a recording.\nDownload when it has finished.", { title: title });
    if (!r.ok) return Promise.reject(new Error("HTTP " + r.status));
    const a = document.createElement("a");
    a.href = "/dlzmod-settings.tar";
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
    const left = DLZMOD_settingsLeftOut(r.headers.get("X-DLZMod-Left-Out"));
    if (left) showMessage(left, { title: title });
    else showToast("Downloading the settings");
  }).catch(() => showMessage("The mixer did not answer. Try again.", { title: title }));
}

// Load Settings... (a browser): the file picker for a settings .tar. In the page while open (a picker
// outside it can be dropped by some browsers before it answers); the one of an earlier press
// (cancelled: no answer) goes. Not while one is being sent
function DLZMOD_settingsPick() {
  const s = DLZMOD_settingsFile;
  if (DLZMOD_settingsBusy()) return;
  if (s.input) s.input.remove();
  const input = (s.input = document.createElement("input"));
  input.type = "file";
  input.accept = ".tar";
  input.hidden = true;
  input.onchange = () => {
    const files = Array.from(input.files || []);
    input.remove();
    s.input = null;
    DLZMOD_settingsSend(files);
  };
  document.body.appendChild(input);
  input.click();
}

// what is wrong with the chosen file (the server checks the same again), or "" when it may be sent
function DLZMOD_settingsCheck(files) {
  if (files.length !== 1) return "Choose one settings file: the .tar that Download Settings made.";
  const f = files[0];
  if (!/^dlzmod-settings-.{1,80}\.tar$/.test(f.name)) return f.name + " is not a settings file\nfrom Download Settings.";
  if (!f.size || f.size > 256 * 1024 * 1024) return f.name + " is not a settings file (wrong size).";
  return "";
}

// the chosen file asked about, then sent as one request (the browser sends it from disk, not read into
// the page first), and the mixer's answer shown. One at a time from this page
function DLZMOD_settingsSend(files) {
  const s = DLZMOD_settingsFile;
  const title = "Load Settings";
  if (DLZMOD_settingsBusy()) return;
  const bad = DLZMOD_settingsCheck(files);
  if (bad) return showMessage(bad, { title: title });
  const f = files[0];
  askConfirm(f.name + " (" + DLZMOD_size(f.size) + ")\nThe mixer's screen then asks to load it.", {
    title: "Send These Settings to the Mixer?", w: 640, buttons: [DLZMOD_popupButton("Send", "go"), DLZMOD_popupButton("Cancel")],
  }, () => {
    if (s.busy) return;
    s.busy = true;
    showToast("Sending: " + f.name);
    fetch("/dlzmod-settings-upload", { method: "POST", cache: "no-store", body: f,
      headers: { "Content-Type": "application/octet-stream" } })
      .then((r) => r.text().then((text) => showMessage(DLZMOD_uploadReply(r, text), { title: title })))
      .catch(() => showMessage("The upload did not get through. Try again.", { title: title }))
      .finally(() => (s.busy = false));
  });
}

// a file being sent from this page: says so; true: stop there
function DLZMOD_settingsBusy() {
  if (!DLZMOD_settingsFile.busy) return false;
  showMessage("Settings are being sent to the mixer.\nWait for the answer.", { title: "Load Settings" });
  return true;
}

// what the question says about an uploaded file (the server's summary), short enough to be read
function DLZMOD_settingsQuestion(s) {
  const from = [s.mod, String(s.made || "").slice(0, 10)].filter(Boolean).join(", ");
  return (from ? from + "\n" : "") + "They replace the mixer's settings.\nThe sound changes right away." +
    (s.phantom > 0 ? "\nPhantom power comes on: " + s.phantom + (s.phantom === 1 ? " input" : " inputs") : "");
}

// A settings file was uploaded, or picked on this screen, and checked (dlzmod-server-settingsfile.js; sent
// to the mixer's own screen only): Load or Cancel. A tap next to it does not close it (Mackie's default):
// the browser has said to answer here, and the file waits for that. A newer file's question takes the
// place of an earlier one, and of Save Settings' and Save Logs': a tap goes to every popup under it, and
// would answer both
function DLZMOD_askSettings(s) {
  if (!s || !s.id) return;
  DLZMOD_supportLeave();
  DLZMOD_filesIdle();
  const cancel = function () {
    this.parent.destroy();
    $NET.cmd("DLZMOD_SETTINGS_LOAD", { id: s.id, load: false });
  };
  (app.mWidgets || []).filter((w) => w.DLZMOD_settingsAsk || w.DLZMOD_filesAsk).forEach((w) => w.destroy());
  askConfirm(DLZMOD_settingsQuestion(s), {
    DLZMOD_settingsAsk: true, autoCloseModal: false, title: "Load These Settings?", icon: $FA.exclamation, textColor: Color.red2,
    font: Font.font(500, "17pt"), textDY: 32,
    buttons: [DLZMOD_popupButton("Load", "delete"), DLZMOD_popupButton("Cancel", "", cancel)],
  }, () => {
    DLZMOD_settingsWait();
    $NET.cmd("DLZMOD_SETTINGS_LOAD", { id: s.id, load: true });
  });
}

// while the mixer loads (many pad sounds take minutes): switched off now, part of it would be missing.
// Closed by its answer, or after ten minutes without one, not by a tap next to it or a page that opens
function DLZMOD_settingsWait() {
  const s = DLZMOD_settingsFile;
  DLZMOD_settingsWaited();
  s.lang = getSelectedLang();
  s.popup = new PopupShowProgress(app, { autoCloseModal: false, title: "", icon: $FA.save, text: "Loading the settings.\nDo not switch the mixer off." });
  s.timer = setTimeout(() => DLZMOD_settingsResult({ ok: false, text: "No answer from the mixer.\nTry again." }), 600000);
}

function DLZMOD_settingsWaited() {
  const s = DLZMOD_settingsFile;
  clearTimeout(s.timer);
  if (s.popup) s.popup.close();
  s.popup = null;
}

// the screen is connected again (DLZMOD_connected): a load that was running has no answer to come, the
// server most likely restarted, and its popup would keep every tap from the page under it
function DLZMOD_settingsLost() {
  if (!DLZMOD_settingsFile.popup) return;
  DLZMOD_settingsResult({ ok: false, text: "The connection was lost while loading.\nLoad the settings again." });
}

// Load's answer. Another language: Mackie's own restart of the screen, as after choosing one. The
// Overview, as the open page may not exist in the loaded layout (Easy, Enhanced, Pro)
function DLZMOD_settingsResult(r) {
  if (!r) return;
  const loaded = r.ok && DLZMOD_settingsFile.popup;
  DLZMOD_settingsWaited();
  if (loaded && getSelectedLang() !== DLZMOD_settingsFile.lang) return restartApp();
  if (loaded) app.setPage(E_PAGE.OVERVIEW);
  showMessage(r.text, {
    title: "Load Settings", textColor: r.ok ? Color.green : Color.red2, font: Font.font(500, "17pt"), textDY: 32,
  });
}
