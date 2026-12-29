// The Network panel: Wi-Fi (a USB stick), SSH, the mixer name and diagnostic logging, run by the
// server mod (DLZMOD_net in dlzmod-server.js). The status comes from the server (DLZMOD_NET_STATE);
// the SSH switch shows it and is no hub key, so nothing about it reaches other clients or srv_data.json.
// An SSH change sent from here counts as running at once (DLZMOD_sshSend), not only from the server's
// next status, until its outcome or the popup's time-out (DLZMOD_netIdle). Another network change's
// spinner drops that mark too; the server's sshBusy brings it back with the next status.

// the server's last network status, the SSH change sent from here ("on", "off" or ""), and the
// spinner popup with its time-out
var DLZMOD_netUi = { status: null, sshSent: "", popup: null, timer: null };

// what shows until the server's first status
function DLZMOD_netUnknown() {
  return { stick: false, wifi: "", ssid: "", signal: 0, ip: "", ssh: false, sshKeep: false, sshBusy: "", unknown: true };
}

function DLZMOD_netState() {
  const s = DLZMOD_netUi.status || DLZMOD_netUnknown();
  return DLZMOD_netUi.sshSent && !s.sshBusy ? Object.assign({}, s, { sshBusy: DLZMOD_netUi.sshSent }) : s;
}

// s.only "pair" or "osc": the Remote Control or OSC part alone (that page's poll), the rest stays as it was
function DLZMOD_setNetState(s) {
  DLZMOD_netUi.status = s && (s.only === "pair" || s.only === "osc")
    ? Object.assign({}, DLZMOD_netUi.status || DLZMOD_netUnknown(), { [s.only]: s[s.only] }) : s;
  if (DLZMOD_oscUi.popup) DLZMOD_oscUi.popup.update();
  const page = DLZMOD_page();
  if (page) {
    page.network.update();
    page.pair.update();
    page.osc.update();
    page.about.syncInstall();   // Diagnostic Logging's button
    page.about.update();
  }
}

// Diagnostic Logging's label, from the server's network status (DLZMOD_diagFile in
// dlzmod-server.js); "…" until the first status
function DLZMOD_diagLabel() {
  const s = DLZMOD_netState();
  return s.unknown || s.remote ? "Diagnostics…" : s.diag ? "Diagnostics: On" : "Diagnostics: Off";
}

// what it logs, where the logs go, and its cost, then on or off; Cancel changes nothing
function DLZMOD_askDiag() {
  const s = DLZMOD_netState();
  if (s.unknown || s.remote) return $NET.cmd("DLZMOD_NET", { op: "status" });
  const on = !!s.diag;
  new PopupConfirm(app, {
    title: "Diagnostic Logging",
    text: on
      ? "Diagnostic logging is on.\nAbout 2 minutes after each start the logs are in\nDLZDATA/dlzmod-logs on the card (or Download Logs\nin Remote Control). Turn it off when you are done."
      : "Logs everything at each start, for finding a fault\n(no sound, dropouts): the system log, the audio\nchips' pins and clocks, power, memory and load.\nUses a little processing; off after 7 days of use.",
    buttons: [{ text: on ? "Turn off" : "Turn on" }, { text: lang.CANCEL }],
    icon: $FA.exclamation,
    func: () => {
      DLZMOD_netBusy(on ? "Turning diagnostic logging off…" : "Turning diagnostic logging on…", 30, $FA.exclamation);
      $NET.cmd("DLZMOD_NET", { op: "diag", on: !on });
    },
  });
}

// Download Logs (a browser): DLZDATA/dlzmod-logs as one .tar (dlzmod-server.js,
// DLZMOD_logsHttp); a HEAD first, so a busy mixer or no logs get a message instead of a broken file
function DLZMOD_downloadLogs() {
  const title = "Download Logs";
  fetch("/dlzmod-logs.tar", { method: "HEAD", cache: "no-store" }).then((r) => {
    if (r.status === 503) return showMessage("The mixer is busy with a recording.\nDownload when it has finished.", { title: title });
    if (r.status === 404) return showMessage("No logs on the mixer's SD card yet.\nThey appear about 2 minutes after a start.", { title: title });
    if (!r.ok) return Promise.reject(new Error("HTTP " + r.status));
    const a = document.createElement("a");
    a.href = "/dlzmod-logs.tar";
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast("Downloading the logs");
  }).catch(() => showMessage("The mixer did not answer. Try again.", { title: title }));
}

// Wi-Fi status on the Wi-Fi card: two short lines and their colour
function DLZMOD_wifiStatusText(s) {
  if (s.remote) return ["Only on the mixer's", "own screen", "#888888"];
  if (s.unknown) return ["…", "", "#888888"];
  // stick = NetworkManager has a Wi-Fi device, i.e. a stick with a driver; one without stays unseen
  if (!s.stick) return ["No working Wi-Fi stick", "Not every stick is supported", "#888888"];
  if (s.wifi === "connected") return [s.ssid || "Connected", s.ip, Color.main];
  if (s.wifi === "connecting") return ["Connecting…", "", DLZMOD_accent()];
  if (s.wifi === "unavailable") return ["Wi-Fi stick not ready", "", "#888888"];
  return ["Not connected", "", "#888888"];
}

// SSH status under "Remote login" and its colour. Other devices get no SSH state (DLZMOD_net), and a
// change still running (sshBusy) shows as Wi-Fi's "Connecting…" does
function DLZMOD_sshStatusText(s) {
  if (s.remote) return ["Only on the mixer's own screen", "#888888"];
  if (s.unknown) return ["…", "#888888"];
  if (s.sshBusy === "on") return ["Setting up…", DLZMOD_accent()];
  if (s.sshBusy === "off") return ["Switching off…", DLZMOD_accent()];
  if (s.ssh) return ["On", "#888888"];
  return [s.sshKeep ? "Off now, back on at the next start" : "Off", "#888888"];
}

// the SSH controls: not on another device, and not while a change runs
function DLZMOD_sshIdle(s) {
  return !s.remote && !s.sshBusy;
}

// Network page: two cards, Wi-Fi and SSH, in a container without paint of its own, so that
// page.network.update() and globalVisible() cover both
function DLZMOD_networkPanel(parent, x, y, w) {
  const cw = (w - 12) / 2 | 0;
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    opaque: false,
    paint: function () {},
    _constructor: function () {
      this.wifi = DLZMOD_wifiCard(this, 0, cw);
      this.ssh = DLZMOD_sshCard(this, w - cw, cw);
    },
  });
}

function DLZMOD_wifiCard(parent, x, w) {
  return new Widget(parent, {
    anchors: [x, 0],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      this.networks = new E1Button(this, {
        anchors: [0, 150, null, null, true], size: [w - 48, 56], text: "Wi-Fi Networks...",
        onPress: () => DLZMOD_wifiList(),
        getState: function () {
          const s = DLZMOD_netState();
          this.enabled = s.stick && s.wifi !== "unavailable";
        },
      });
      // the mixer's network name, not Wi-Fi's own but on the same network: asks for a new one
      this.rename = new E1Button(this, {
        anchors: [w - 24 - 160, 252], size: [160, 56], text: "Change...",
        onPress: () => DLZMOD_askMixerName(),
        getState: function () {
          const s = DLZMOD_netState();
          this.enabled = !s.remote && !s.unknown;
        },
      });
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Wi-Fi", Color.white, Font.font(500, "20pt"));
      const s = DLZMOD_netState();
      DLZMOD_paintRow(t, 24, this.rename.geomCenterY(), "Mixer Name",
        s.name ? s.name + ".local" : s.remote ? "Only on the mixer's own screen" : "…", this.w - 24 - 160 - 36);
      const max = this.w - 48;
      const [line1, line2, color] = DLZMOD_wifiStatusText(DLZMOD_netState());
      t.drawText(line1, 24, 92, { color: color, font: Font.font(500, "16pt"), align: "left", valign: "middle", max: max });
      if (line2) t.drawText(line2, 24, 118, { color: "#888888", font: Font.font(500, "12pt"), align: "left",
        valign: "middle", max: max });
      t.drawText("Needs a USB Wi-Fi stick: the mixer has no Wi-Fi of its own", this.w / 2 | 0, this.h - 24,
        { color: "#666666", font: Font.font(500, "12pt"), align: "center", max: max });
    },
  });
}

// SSH: on asks for a new root password; "Keep on after a restart" can be turned on while it runs,
// and off also for a marker left behind (both are the server's state, DLZMOD_sshPaths in
// dlzmod-server.js: without it SSH is off after a restart). The warning shows before it is turned on.
function DLZMOD_sshCard(parent, x, w) {
  return new Widget(parent, {
    anchors: [x, 0],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      // no hub key: shows the server's state (getState); a tap flips it only until the next
      // status, so ON asks for the password and OFF switches SSH off
      this.ssh = new Switcher(this, {
        anchors: [w - 24 - 72, 73], size: [72, 46], margin: 10,
        bgColors: [Color.buttonBg, DLZMOD_accent()], knobMargin: 0,
        getState: function () {
          const s = DLZMOD_netState();
          this.value = !!s.ssh;
          this.enabled = DLZMOD_sshIdle(s);
        },
        setVal: function (v) {
          this.value = v;
        },
        onToggleON: () => DLZMOD_confirmSsh(),
        onToggleOFF: () => DLZMOD_sshSend(false),
      });
      this.keepOn = new Switcher(this, {
        anchors: [w - 24 - 72, 206], size: [72, 46], margin: 10,
        bgColors: [Color.buttonBg, DLZMOD_accent()], knobMargin: 0,
        getState: function () {
          const s = DLZMOD_netState();
          this.value = !!s.sshKeep;
          this.enabled = DLZMOD_sshIdle(s) && (!!s.ssh || !!s.sshKeep);   // a marker left behind can always go
        },
        setVal: function (v) {
          this.value = v;
        },
        onToggleON: () => DLZMOD_sshKeepSet(true),
        onToggleOFF: () => DLZMOD_sshKeepSet(false),
      });
      this.password = new E1Button(this, {
        anchors: [0, 300, null, null, true], size: [w - 48, 56], text: "SSH Password...",
        onPress: () => DLZMOD_askSshPassword(),
        getState: function () {
          const s = DLZMOD_netState();
          this.enabled = DLZMOD_sshIdle(s) && !!s.ssh;
        },
      });
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "SSH", Color.white, Font.font(500, "20pt"));
      const s = DLZMOD_netState(), max = this.w - 48;
      const [status, color] = DLZMOD_sshStatusText(s);
      DLZMOD_paintRow(t, 24, this.ssh.geomCenterY(), "Remote login", status, this.w - 24 - 120, color);
      const warn = { color: Color.red2, font: Font.font(500, "12pt"), align: "left", valign: "middle", max: max };
      t.drawText("Gives full root access to the mixer over the network.", 24, 140, warn);
      t.drawText("Only on a network you trust; normal use does not need it.", 24, 160, warn);
      t.drawText("Never run apt upgrade or change system files.", 24, 180, warn);
      DLZMOD_paintRow(t, 24, this.keepOn.geomCenterY(), "Keep on after a restart",
        "Otherwise SSH turns off at the next start", this.w - 24 - 120);
      if (s.ssh && s.ip) t.drawText("ssh root@" + s.ip, this.w / 2 | 0, 278, { color: "#888888", font: Font.font(500, "12pt"),
        align: "center", valign: "middle", max: max });
    },
  });
}

// Mixer Name: Mackie's keyboard, then the server turns the text into a hostname label (lower
// case, hyphens; DLZMOD_hostClean) and says which name it set. Empty = the original name.
function DLZMOD_askMixerName() {
  const s = DLZMOD_netState();
  if (s.unknown || s.remote) return $NET.cmd("DLZMOD_NET", { op: "status" });
  DLZMOD_askPassword("New mixer name (empty: the original name)", (v) => {
    // longer than the server's worst case: hostnamectl and avahi's restart, 30 s each (DLZMOD_run)
    DLZMOD_netBusy("Changing the mixer name…", 70, $FA.wifi);
    $NET.cmd("DLZMOD_NET", { op: "hostname", name: typeof v === "string" ? v.trim() : "" });
  });
}

function DLZMOD_sshKeepSet(on) {
  DLZMOD_netBusy(on ? "Keeping SSH on…" : "SSH turns off at the next start…", 30, $FA.lock);
  $NET.cmd("DLZMOD_NET", { op: "sshKeep", on: on });
}

// Mackie's full-screen keyboard (askInput) for a password; the title says what it is for. Its
// keyboard takes 36 characters (maxInput, made for names): 64 here (or longest), Mackie's limit back
// after. text: what the field starts with (empty for a password); onCancel: run when the keyboard is
// cancelled or closed without an answer
function DLZMOD_askPassword(title, onValue, longest = 64, text = "", onCancel = null) {
  const pg = app.pageKbd;
  const kbd = pg && pg.kbd;
  const max = kbd ? kbd.maxInput : 0;
  if (kbd) kbd.maxInput = longest;
  let done = false;
  const hide = pg && pg.onHide;
  const reset = () => {
    if (done) return;
    done = true;
    if (kbd) kbd.maxInput = max;
    setKbdTitle("");
    if (pg) pg.onHide = hide;   // the page's own again
    DLZMOD_repaintSoon();   // once the page is back: a cancelled SSH switch shows the server's state again
  };
  // askInput's callbacks cover accept, close and cancel; the keyboard page also ends by being hidden
  // some other way (another page set over it): then the next rename must not show this title or take
  // 64 characters, so its hiding restores them too
  if (pg) {
    pg.onHide = function () {
      reset();
      return hide && hide.apply(this, arguments);
    };
  }
  setKbdTitle(title);
  // the keyboard calls this before it closes its page (accept: onValue, then close → pageBack); a
  // popup opened right away went with the page [device]: run it once the page is back
  // a cancel or close runs onCancel once, after the page is back too; a page hidden some other way
  // does not: something else has the screen then
  let answered = false;
  const cancelled = () => {
    reset();
    if (answered || !onCancel) return;
    answered = true;
    setTimeout(onCancel, 0);
  };
  askInput(text, (v) => {
    answered = true;
    reset();
    setTimeout(() => onValue(v), 0);
  }, cancelled, cancelled);
}

// Switching SSH on asks first, in the style of Mackie's confirmations (the red button as in "Forget
// this network"); the switch goes back to the server's state meanwhile, so Cancel leaves it off
function DLZMOD_confirmSsh() {
  const page = DLZMOD_page();
  if (page) page.network.update();
  new PopupConfirm(app, {
    title: "Remote login (SSH)",
    text: "Anyone with the password gets full control of the mixer.\nChanging or deleting system files can stop it from working.\nOnly for people who know Linux.",
    buttons: [{ text: "Turn on", colors: [Color.deny, Color.red] }, { text: lang.CANCEL }],
    icon: $FA.exclamation,
    func: () => setTimeout(() => DLZMOD_askSshPassword(), 0),   // once the popup has closed
  });
}

function DLZMOD_askSshPassword() {
  DLZMOD_askPassword("New root password for SSH (8 or more characters)", (pw) => {
    if (pw.length < 8) return DLZMOD_netResult({ ok: false, text: "An SSH password has 8 to 64 characters" });
    DLZMOD_sshSend(true, pw);
  });
}

// SSH on or off: the spinner, the card's mark (DLZMOD_netState) and the command
function DLZMOD_sshSend(on, password) {
  if (on) DLZMOD_netBusy("Setting up SSH…\nThe first time takes up to a few minutes.", 240, $FA.lock);
  else DLZMOD_netBusy("Switching SSH off…", 60, $FA.lock);
  DLZMOD_netUi.sshSent = on ? "on" : "off";
  $NET.cmd("DLZMOD_NET", on ? { op: "ssh", on: true, password: password } : { op: "ssh", on: false });
  const page = DLZMOD_page();
  if (page) page.network.update();
}

// Mackie's spinner popup (as showMessageWithSpinner) while a change runs; closed by its outcome,
// or after seconds without one (the server restarted, the connection dropped): the popup is modal
function DLZMOD_netBusy(text, seconds = 90, icon = $FA.wifi) {
  DLZMOD_netIdle();
  DLZMOD_netUi.popup = new PopupShowProgress(app, { title: "", text: text, icon: icon });
  DLZMOD_netUi.timer = setTimeout(() => DLZMOD_netResult({ ok: false, text: "No answer from the mixer.\nTry again." }),
    seconds * 1000);
}

function DLZMOD_netIdle() {
  const p = DLZMOD_netUi.popup;
  clearTimeout(DLZMOD_netUi.timer);
  DLZMOD_netUi.popup = null;
  DLZMOD_netUi.sshSent = "";
  if (p) p.close();
}

// outcome of a network change, in the style of Mackie's popups. quiet (a PIN set): no popup, the
// Remote panel shows the new PIN instead
function DLZMOD_netResult(r) {
  DLZMOD_netIdle();
  const pg = DLZMOD_page();
  if (r.ok && r.quiet && pg && pg.pair.globalVisible()) return pg.pair.revealPin(true);   // else the popup
  showMessage(r.text, { title: r.title || "Network", textColor: r.ok ? Color.green : Color.red2,
    font: Font.font(500, "17pt"), textDY: 32 });
  const page = DLZMOD_page();
  if (page) {
    page.network.update();
    page.pair.update();
    page.osc.update();
  }
}

