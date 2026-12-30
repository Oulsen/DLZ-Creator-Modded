// Network / Time's first card: Wi-Fi (a USB stick) and the mixer name; and from the Modded tab SSH and Diagnostic
// Logging, run by the server mod (DLZMOD_net in dlzmod-server.js). The status comes from the server
// (DLZMOD_NET_STATE); the SSH switch shows it and is no hub key, so nothing about it reaches other clients or
// srv_data.json.
// An SSH change sent from here counts as running at once (DLZMOD_sshSend), not only from the server's
// next status, until its outcome or the popup's time-out (DLZMOD_netIdle). Another network change's
// spinner drops that mark too; the server's sshBusy brings it back with the next status.

// the server's last network status, the SSH change sent from here ("on", "off" or ""), the spinner popup with its
// time-out, and what opens again once its outcome is read (back: the popup it was asked from), or null
var DLZMOD_netUi = { status: null, sshSent: "", popup: null, timer: null, back: null };

// the open SSH popup, or null
var DLZMOD_sshUi = { popup: null };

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
  if (s && s.pair && s.pair.list) DLZMOD_devicesUi.list = s.pair.list;
  DLZMOD_netUi.status = s && (s.only === "pair" || s.only === "osc")
    ? Object.assign({}, DLZMOD_netUi.status || DLZMOD_netUnknown(), { [s.only]: s[s.only] }) : s;
  DLZMOD_netRepaint();
  DLZMOD_pairCodeAnswer(s);
}

// what shows the network status: the Network / Time tab, SSH's line on the Modded tab and the popups with a part of it
function DLZMOD_netRepaint() {
  const page = DLZMOD_page();
  if (page && page.network) page.network.update();
  const about = DLZMOD_modded();
  if (about && about.globalVisible()) about.right.update();
  const devices = DLZMOD_devicesUi;
  for (const popup of [devices.popup, devices.one, DLZMOD_oscUi.popup, DLZMOD_sshUi.popup, DLZMOD_supportUi.popup]) {
    if (popup) popup.update();
  }
}

// what it is for and its cost, or where the logs are, then on or off; Cancel changes nothing.
// From Logs and Backup, which comes back after it
function DLZMOD_askDiag() {
  const on = !!DLZMOD_netState().diag;
  DLZMOD_askOver({
    title: on ? "Turn Off Diagnostic Logging?" : "Turn On Diagnostic Logging?", w: 640, font: Font.font(500, "17pt"), textDY: 32,
    text: on
      ? "The logs are ready about 2 minutes after a start.\nSave Logs puts them in one file."
      : "Logs more at every start, to find a fault such as no sound.\nUses a little processing; off by itself after 7 days of use.",
    buttons: [DLZMOD_popupButton(on ? "Turn Off" : "Turn On", "go"), DLZMOD_popupButton(lang.CANCEL)],
    icon: $FA.exclamation,
    func: () => {
      DLZMOD_netBusy(on ? "Turning diagnostic logging off…" : "Turning diagnostic logging on…", 30, $FA.exclamation,
        DLZMOD_supportBack);
      $NET.cmd("DLZMOD_NET", { op: "diag", on: !on });
    },
  }, DLZMOD_supportBack, true);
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

// Wi-Fi's status on the Network card, under its name: one or two short lines and their colour
function DLZMOD_wifiStatusText(s) {
  if (s.remote) return ["Only on the mixer's own screen", Color.text];
  if (s.unknown) return ["…", Color.text];
  // stick = NetworkManager has a Wi-Fi device, i.e. a stick with a driver; one without stays unseen
  if (!s.stick) return ["Needs a USB Wi-Fi stick:\nnot all are supported", Color.text];
  if (s.wifi === "connected") return [[s.ssid || "Connected", s.ip].filter(Boolean).join("\n"), Color.main];
  if (s.wifi === "connecting") return ["Connecting…", DLZMOD_accent()];
  if (s.wifi === "unavailable") return ["Wi-Fi stick not ready", Color.text];
  return ["Not connected", Color.text];
}

// The SSH popup's first row: the state, a line below it and that line's colour. Other devices get no SSH state
// (DLZMOD_net), and a change still running (sshBusy) shows as Wi-Fi's "Connecting…" does
function DLZMOD_sshStatusText(s) {
  if (s.remote) return ["…", "Only on the mixer's own screen", Color.text];
  if (s.unknown) return ["…", "", Color.text];
  if (s.sshBusy === "on") return ["Off", "Turning on…", DLZMOD_accent()];
  if (s.sshBusy === "off") return ["On", "Turning off…", DLZMOD_accent()];
  if (!s.ssh && s.sshKeep) return ["Off", "Back on at the next start", Color.text];
  return [s.ssh ? "On" : "Off", "For people who know Linux", Color.text];
}

// the same as one line for the Modded tab, and its colour; what it is for is in the popup
function DLZMOD_sshLine(s) {
  const [state, more, color] = DLZMOD_sshStatusText(s);
  if (s.remote || s.unknown) return ["…", color];
  return ["SSH is " + state.toLowerCase() + (s.sshBusy || (!s.ssh && s.sshKeep) ? ". " + more : ""), color];
}

// the SSH controls: not on another device, and not while a change runs
function DLZMOD_sshIdle(s) {
  return !s.remote && !s.sshBusy;
}

// where the cards of Network / Time have their two buttons, so they stand in line, and the row above the
// second one
const DLZMOD_NET_ROWS = { TOP: 176, ROW: 322, BOTTOM: 360 };

function DLZMOD_wifiCard(parent, x, w) {
  const { TOP, ROW, BOTTOM } = DLZMOD_NET_ROWS;
  return DLZMOD_card(parent, x, w, {
    _constructor: function () {
      this.networks = DLZMOD_button(this, {
        anchors: [24, TOP], size: [w - 48, 56], text: "Networks",
        onPress: () => DLZMOD_wifiList(),
        getState: function () {
          const s = DLZMOD_netState();
          this.enabled = s.stick && s.wifi !== "unavailable";
        },
      });
      // the mixer's network name, not Wi-Fi's own but on the same network: asks for a new one
      this.rename = DLZMOD_button(this, {
        anchors: [24, BOTTOM], size: [w - 48, 56], text: "Rename",
        onPress: () => DLZMOD_askMixerName(),
        getState: function () {
          const s = DLZMOD_netState();
          this.enabled = !s.remote && !s.unknown;
        },
      });
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Network");
      const s = DLZMOD_netState(), max = this.w - 48;
      const [text, color] = DLZMOD_wifiStatusText(s);
      DLZMOD_paintStatus(t, "Wi-Fi", text, Color.white, max, color);
      const name = s.name ? s.name + ".local" : s.remote ? "Only on the mixer's own screen" : "…";
      DLZMOD_paintRow(t, 24, ROW, "Mixer Name", name, max);
    },
  });
}

// the Network card in a browser: what it holds, in grey, and no status that would look like the mixer's
function DLZMOD_wifiCardBrowser(parent, x, w) {
  const { TOP, ROW, BOTTOM } = DLZMOD_NET_ROWS;
  return DLZMOD_card(parent, x, w, {
    _constructor: function () {
      this.networks = DLZMOD_greyButton(this, TOP, w, "Networks");
      this.rename = DLZMOD_greyButton(this, BOTTOM, w, "Rename");
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Network");
      DLZMOD_paintStatus(t, "Wi-Fi", DLZMOD_screenText(), Color.white, w - 48);
      DLZMOD_paintRow(t, 24, ROW, "Mixer Name", "", w - 48);
    },
  });
}

// a card's status under its title: what it is, in its colour, and one or two lines about it
function DLZMOD_paintStatus(t, line1, line2, color, max, subColor, y = 92) {
  t.drawText(line1, 24, y, { color: color, font: Font.font(500, "16pt"), align: "left", valign: "middle", max: max });
  if (!line2) return;
  const dy = 20, more = line2.split("\n").length - 1;
  t.drawText(line2, 24, y + 26 + more * dy / 2, DLZMOD_note({ color: subColor || Color.text, max: max, dy: dy }));
}

// SSH, a popup from the Modded tab: on warns (DLZMOD_confirmSsh), then asks for a new password;
// "Keep On After a Restart" can be turned on while it runs, and off also for a marker left behind (both are the
// server's state, DLZMOD_sshPaths in dlzmod-server.js: without it SSH is off after a restart). Each change
// takes the popup's place (DLZMOD_backTo).
function DLZMOD_sshPopup() {
  if (DLZMOD_sshUi.popup) return;
  const W = 540, H = 400;
  DLZMOD_sshUi.popup = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup,
    initWidgets: function () {
      const then = (step) => () => {
        this.close();
        setTimeout(step, 0);   // once the popup has closed
      };
      this.ssh = DLZMOD_stateSwitch(this, W - 24 - 72, 73, () => {
        const s = DLZMOD_netState();
        return [!!s.ssh, DLZMOD_sshIdle(s)];
      }, then(DLZMOD_confirmSsh), then(() => DLZMOD_sshSend(false)), DLZMOD_accent());
      this.keepOn = DLZMOD_stateSwitch(this, W - 24 - 72, 158, () => {
        const s = DLZMOD_netState();
        return [!!s.sshKeep, DLZMOD_sshIdle(s) && (!!s.ssh || !!s.sshKeep)];   // a marker left behind can always go
      }, then(() => DLZMOD_sshKeepSet(true)), then(() => DLZMOD_sshKeepSet(false)), DLZMOD_accent());
      this.password = DLZMOD_button(this, {
        anchors: [24, 252], size: [W - 48, 56], text: "SSH Password",
        onPress: then(DLZMOD_askSshPassword),
        getState: function () {
          const s = DLZMOD_netState();
          this.enabled = DLZMOD_sshIdle(s) && !!s.ssh;
        },
      });
      DLZMOD_button(this, {
        anchors: [null, null, 24, 18], size: [180, 50], text: "Close", onPress: () => this.close(),
      });
    },
    onDestroy: function () {
      DLZMOD_sshUi.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_sshPaint(this, t);
    },
  });
  $NET.cmd("DLZMOD_NET", { op: "status" });
}

function DLZMOD_sshPaint(popup, t) {
  const s = DLZMOD_netState(), beside = popup.w - 24 - 120;
  t.drawText("SSH", popup.w / 2 | 0, 36, { color: Color.white, font: Font.font(600, "18pt"),
    align: "center", valign: "middle" });
  const [state, sub, color] = DLZMOD_sshStatusText(s);
  DLZMOD_paintRow(t, 24, popup.ssh.geomCenterY(), state, sub, beside, color);
  DLZMOD_paintRow(t, 24, popup.keepOn.geomCenterY(), "Keep On After a Restart", "Otherwise off at the next start",
    beside);
  if (s.ssh && s.ip) t.drawText("ssh root@" + s.ip, 24, popup.h - 43, DLZMOD_note({ max: popup.w - 24 - 230 }));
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
  DLZMOD_netBusy(on ? "Keeping SSH on…" : "SSH turns off at the next start…", 30, $FA.lock,
    DLZMOD_sshBack);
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

function DLZMOD_sshBack() {
  DLZMOD_backTo("about", DLZMOD_sshPopup);
}

// Turning SSH on asks first, with the whole warning: the popup itself has none
function DLZMOD_confirmSsh() {
  DLZMOD_askOver({
    title: "Turn On SSH?", w: 640, textColor: Color.red2, font: Font.font(500, "17pt"), textDY: 32,
    text: "Anyone with the password gets full control of the mixer.\n" +
      "Only on a network you trust; normal use does not need it.\n" +
      "Never update Linux or change its files: the mixer can break.",
    buttons: [DLZMOD_popupButton("Turn On", "go"), DLZMOD_popupButton(lang.CANCEL)],
    icon: $FA.exclamation,
    func: () => setTimeout(() => DLZMOD_askSshPassword(), 0),   // once the popup has closed
  }, DLZMOD_sshBack, true);
}

function DLZMOD_askSshPassword() {
  DLZMOD_askPassword("New password for SSH (8 or more characters)", (pw) => {
    if (pw.length < 8) {
      DLZMOD_netUi.back = DLZMOD_sshBack;
      return DLZMOD_netResult({ ok: false, title: "SSH", text: "The password needs 8 to 64 characters" });
    }
    DLZMOD_sshSend(true, pw);
  }, 64, "", DLZMOD_sshBack);
}

// SSH on or off: the spinner, the mark (DLZMOD_netState) and the command
function DLZMOD_sshSend(on, password) {
  const text = on ? "Turning SSH on…\nThe first time takes up to a few minutes." : "Turning SSH off…";
  DLZMOD_netBusy(text, on ? 240 : 60, $FA.lock, DLZMOD_sshBack);
  DLZMOD_netUi.sshSent = on ? "on" : "off";
  $NET.cmd("DLZMOD_NET", on ? { op: "ssh", on: true, password: password } : { op: "ssh", on: false });
}

// Mackie's spinner popup (as showMessageWithSpinner) while a change runs; closed by its outcome,
// or after seconds without one (the server restarted, the connection dropped): the popup is modal.
// back: run once the outcome is read (DLZMOD_netUi), with true when there was only its end to see
function DLZMOD_netBusy(text, seconds = 90, icon = $FA.wifi, back = null) {
  DLZMOD_netIdle();
  DLZMOD_netUi.back = back;
  DLZMOD_netUi.popup = new PopupShowProgress(app, { title: "", text: text, icon: icon });
  DLZMOD_netUi.timer = setTimeout(() => DLZMOD_netResult({ ok: false, text: "No answer from the mixer.\nTry again." }),
    seconds * 1000);
}

function DLZMOD_netIdle() {
  const p = DLZMOD_netUi.popup;
  clearTimeout(DLZMOD_netUi.timer);
  DLZMOD_netUi.popup = null;
  DLZMOD_netUi.sshSent = "";
  DLZMOD_netUi.back = null;
  DLZMOD_closeOwn(p);
}

// outcome of a network change, in the style of Mackie's popups. quiet (a PIN set, a paired device changed): no
// message, the popup it was asked from shows it. OSC's popup is open again before its answer comes (no spinner):
// the message takes its place, as its next update would be drawn over the message
function DLZMOD_netResult(r) {
  const back = DLZMOD_netUi.back, osc = DLZMOD_oscUi.popup;
  DLZMOD_netIdle();
  if (r.ok && r.quiet) return back && back(true);
  if (osc) osc.close();
  showMessage(r.text, DLZMOD_messageOver({ title: r.title || "Network", textColor: r.ok ? Color.green : Color.red2,
    font: Font.font(500, "17pt"), textDY: 32 }, back || (osc && DLZMOD_oscBack)));
  DLZMOD_netRepaint();
}
