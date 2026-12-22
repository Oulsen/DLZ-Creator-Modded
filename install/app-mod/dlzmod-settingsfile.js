// The Mod page's Download Settings and Load Settings (a browser), and the question and answer for a
// load on the mixer's own screen. The server mod does the work (dlzmod-server-settingsfile.js).

// the file picker in the page, and a send under way; on the mixer's screen the message while Load works
var DLZMOD_settingsFile = { input: null, busy: false, popup: null, timer: null };

// what the mixer says will not be in the download (its X-DLZMod-Left-Out header), as a message; "": all in
function DLZMOD_settingsLeftOut(header) {
  if (!header) return "";
  let l = {};
  try {
    l = JSON.parse(decodeURIComponent(header));
  } catch (e) {
    // a header that cannot be read still says that something is missing
  }
  const names = Array.isArray(l.names) ? l.names : [];
  return "The settings are downloading, but not everything is in:\n" + (names.length ? names.join("\n") : "some files") +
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
  askConfirm("Send " + f.name + " (" + DLZMOD_size(f.size) + ") to the mixer?\n" +
    "The mixer's screen then asks to load it.", { title: title }, () => {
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

// the lines of the question about an uploaded file (the server's summary): where it is from, how
// many of each, and as many names as fit a line (a longer one would be squeezed together)
function DLZMOD_settingsLines(s) {
  const c = Object.assign({ snaps: 0, eq: 0, gate: 0, rev: 0, pads: 0 }, s.counts);
  const lines = ["From " + (s.mod || "an unknown version") + (s.made ? ", made " + String(s.made).replace("T", " ") : "") + ".",
    "Snapshots " + c.snaps + ", EQ " + c.eq + ", Gate " + c.gate + ", Reverb " + c.rev + ", Pad sounds " + c.pads];
  const all = Array.isArray(s.names) ? s.names : [];
  let n = Math.min(all.length, 1);
  while (n < all.length && all.slice(0, n + 1).join(", ").length <= 36) n++;
  const more = all.length - n + (s.more > 0 ? s.more : 0);
  if (n) lines.push(all.slice(0, n).join(", ") + (more ? " and " + more + " more" : ""));
  if (s.phantom > 0) lines.push("Phantom power (48 V) on: " + s.phantom + (s.phantom === 1 ? " input" : " inputs"));
  return lines;
}

// A settings file was uploaded and checked (dlzmod-server-settingsfile.js; sent to the mixer's own
// screen only): Load or Cancel. Load only prepares the settings: they take effect at the next start, and
// what is changed on the mixer meanwhile is lost
function DLZMOD_askSettings(s) {
  if (!s || !s.id) return;
  const cancel = function () {
    this.parent.destroy();
    $NET.cmd("DLZMOD_SETTINGS_LOAD", { id: s.id, load: false });
  };
  askConfirm("Load these settings?\n" + DLZMOD_settingsLines(s).join("\n") +
    "\nSettings changed from now until the mixer is\nswitched off are lost. Load, then switch it off and on.", {
    title: "Load Settings", font: Font.font(500, "17pt"), textDY: 32,
    buttons: [
      { text: "Load", textStyle: { font: Font.font(600, "16pt") }, textColors: [Color.main, Color.white], colors: [Color.confirm, Color.main] },
      { text: "Cancel", textStyle: { font: Font.font(600, "16pt") }, onPress: cancel },
    ],
  }, () => {
    DLZMOD_settingsWait();
    $NET.cmd("DLZMOD_SETTINGS_LOAD", { id: s.id, load: true });
  });
}

// while the mixer prepares a load (many pad sounds take minutes): switched off now, nothing would be
// loaded. Closed by its answer, or after ten minutes without one: the popup is modal
function DLZMOD_settingsWait() {
  const s = DLZMOD_settingsFile;
  DLZMOD_settingsWaited();
  s.popup = new PopupShowProgress(app, { title: "", icon: $FA.download, text: "Preparing the settings.\nDo not switch the mixer off yet." });
  s.timer = setTimeout(() => DLZMOD_settingsResult({ ok: false, text: "No answer from the mixer.\nTry again." }), 600000);
}

function DLZMOD_settingsWaited() {
  const s = DLZMOD_settingsFile;
  clearTimeout(s.timer);
  if (s.popup) s.popup.close();
  s.popup = null;
}

// Load's answer: what to do now (switch off and on), or why not
function DLZMOD_settingsResult(r) {
  if (!r) return;
  DLZMOD_settingsWaited();
  showMessage(r.text, {
    title: "Load Settings", textColor: r.ok ? Color.green : Color.red2, font: Font.font(500, "17pt"), textDY: 32,
  });
}
