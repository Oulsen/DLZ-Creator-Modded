// Control with OSC (apps such as TouchOSC, over the network), run by the server mod (DLZMOD_osc* in
// dlzmod-server-oscnet.js). Its state comes with the Network status (osc: {on, port, ips, devices,
// asking, stopped}), which the server sends only to this screen; nothing of it is a hub key.
// It opens from Remote Control's card on Network / Time. First what it says and does, then how it is drawn.

// the open OSC popup, or null: one at a time
var DLZMOD_oscUi = { popup: null };

function DLZMOD_oscInfo() {
  return DLZMOD_netState().osc;
}

function DLZMOD_oscSend(op, args) {
  $NET.cmd("DLZMOD_NET", Object.assign({ op: op }, args));
}

// where the app sends to, for the owner to type into it
function DLZMOD_oscTarget(o) {
  return (o.ips && o.ips.length ? o.ips.join("  or  ") : "the address in Settings, About") + ", port " + o.port;
}

// OSC's line on Remote Control's card, and whether it needs a look
function DLZMOD_oscStatusText(o) {
  if (!o) return ["…", false];
  if (!o.on) return ["Off", false];
  if (o.asking.length) return [o.asking[0] + " wants to control it", true];
  if (o.stopped) return [o.stopped, true];
  const n = o.devices.length;
  return ["On, " + (n === 1 ? "1 device" : n ? n + " devices" : "no devices yet"), false];
}

// the list's rows: who asks first, then who is allowed
function DLZMOD_oscRows(o) {
  if (!o) return [];
  return o.asking.map((ip) => ({ ip: ip, asking: true })).concat(o.devices);
}

// a port typed on the keyboard, null for anything else
function DLZMOD_oscPortOf(text) {
  const n = /^\d{4,5}$/.test(String(text).trim()) ? +text : 0;
  return n >= 1024 && n <= 65535 ? n : null;
}

function DLZMOD_oscBack() {
  DLZMOD_backTo("network", DLZMOD_oscPopup);
}

function DLZMOD_oscAskPort(title, now, onPort) {
  DLZMOD_askPassword(title, (v) => {
    const port = DLZMOD_oscPortOf(v);
    if (port === null && String(v).trim()) {
      DLZMOD_netUi.back = DLZMOD_oscBack;
      return DLZMOD_netResult({ ok: false, title: "OSC", text: "A port is a number from 1024 to 65535." });
    }
    onPort(port);
    DLZMOD_oscBack();
  }, 5, now, DLZMOD_oscBack);
}

function DLZMOD_oscChangePort() {
  const o = DLZMOD_oscInfo();
  if (!o) return;
  DLZMOD_oscAskPort("Port the mixer listens on (usually 8000)", String(o.port), (port) => {
    if (port) DLZMOD_oscSend("oscPort", { port: port });
  });
}

// a tapped row (the popup has closed)
function DLZMOD_oscPick(d) {
  if (!d.asking) return DLZMOD_oscDevice(d);
  DLZMOD_askOver({
    title: "Allow " + d.ip + "?", w: 640, textColor: Color.red2, font: Font.font(500, "17pt"), textDY: 32,
    text: "It can move faders, mute, play pads,\nand start and stop recordings.\nOnly allow a device you know.",
    buttons: [DLZMOD_popupButton("Allow", "go"), DLZMOD_popupButton(lang.CANCEL)],
    icon: $FA.exclamation,
    func: () => DLZMOD_oscSend("oscAllow", { ip: d.ip }),
  }, DLZMOD_oscBack);
}

function DLZMOD_oscAskAnswerPort(d) {
  DLZMOD_oscAskPort("The app's receive port (empty: automatic)", d.port ? String(d.port) : "",
    (port) => DLZMOD_oscSend("oscAnswer", { ip: d.ip, port: port || 0 }));
}

// ---- drawing

// left the switch and the port, LEFT wide; right the devices from LIST on, in ROWS rows of ROW_H
const DLZMOD_OSC_POPUP = { W: 860, H: 460, LEFT: 380, LIST: 428, TOP: 98, ROWS: 7, ROW_H: 40 };

function DLZMOD_oscPopup() {
  const L = DLZMOD_OSC_POPUP;
  if (DLZMOD_oscUi.popup) return;
  DLZMOD_oscUi.popup = new PopupWindow(app, {
    w: L.W, h: L.H, bgColor: Color.bgPopup,
    initWidgets: function () {
      this.on = DLZMOD_stateSwitch(this, 24 + L.LEFT - 72, 73, () => {
        const o = DLZMOD_oscInfo();
        return [!!(o && o.on), !!o];
      }, () => DLZMOD_oscSend("osc", { on: true }), () => DLZMOD_oscSend("osc", { on: false }));
      this.port = DLZMOD_button(this, {
        anchors: [24, 250], size: [200, 56], text: "Port...",
        onPress: () => {
          this.close();
          setTimeout(DLZMOD_oscChangePort, 0);   // the keyboard needs the screen to itself
        },
        getState: function () {
          this.enabled = !!DLZMOD_oscInfo();
        },
      });
      for (let i = 0; i < L.ROWS; i++) {
        DLZMOD_touchRow(this, [L.LIST, L.TOP + i * L.ROW_H], [L.W - 24 - L.LIST, L.ROW_H - 4], i,
          (p, j) => p.list()[j]);
      }
      DLZMOD_button(this, {
        anchors: [null, null, 24, 18], size: [180, 50], text: "Close", onPress: () => this.close(),
      });
    },
    list: () => DLZMOD_oscRows(DLZMOD_oscInfo()),
    // a tap outside ends here too, without close() (as the Wi-Fi list)
    onDestroy: function () {
      DLZMOD_oscUi.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
    },
    pick: function (d) {
      this.close();
      setTimeout(() => DLZMOD_oscPick(d), 0);
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_oscPaint(this, t);
    },
  });
}

function DLZMOD_oscPaint(popup, t) {
  const L = DLZMOD_OSC_POPUP, o = DLZMOD_oscInfo();
  t.drawText("OSC", L.W / 2 | 0, 36, { color: Color.white, font: Font.font(600, "18pt"), align: "center",
    valign: "middle" });
  DLZMOD_paintRow(t, 24, popup.on.geomCenterY(), "Control With OSC", "For apps such as TouchOSC, QLab, Companion",
    L.LEFT - 72 - 12);
  t.drawText(o && o.stopped || "Only on a network you trust: another device\ncould pretend to be an allowed one.",
    24, 156, DLZMOD_note({ color: Color.red2, max: L.LEFT, dy: 20 }));
  if (!o) return;
  DLZMOD_paintRow(t, 24, 218, "In the App, Send To", DLZMOD_oscTarget(o), L.LEFT);
  t.drawText("Devices", L.LIST, 80, { color: Color.white, font: Font.font(500, "16pt"), align: "left",
    valign: "middle" });
  DLZMOD_oscListPaint(popup.list(), o.on, t);
}

function DLZMOD_oscListPaint(rows, on, t) {
  const { W, LIST, TOP, ROW_H } = DLZMOD_OSC_POPUP, right = W - 24;
  if (!rows.length) {
    t.drawText(on ? "None yet: move something in the app,\nits device shows here." : "None yet", LIST,
      TOP + (on ? 24 : 14), DLZMOD_note({ max: right - LIST, dy: 20 }));
  }
  rows.forEach((d, i) => {
    const y = TOP + i * ROW_H, cy = y + (ROW_H - 4) / 2 | 0, color = d.asking ? DLZMOD_accent() : Color.white;
    t.fRect(Color.buttonBg, LIST, y, right - LIST, ROW_H - 4);
    t.drawText(d.ip, LIST + 16, cy, { color: color, font: Font.font(500, "15pt"), align: "left", valign: "middle" });
    t.drawText(d.asking ? "Tap to allow" : d.port ? "Allowed, port " + d.port : "Allowed", right - 16, cy,
      DLZMOD_note({ color: d.asking ? color : Color.text, align: "right" }));
  });
}

// an allowed device: its answer port, or remove it
function DLZMOD_oscDevice(d) {
  let next = false;   // the keyboard follows, which opens OSC again itself
  new PopupWindow(app, {
    w: 520, h: 300, bgColor: Color.bgPopup,
    onDestroy: function () {
      PopupWindow.prototype.onDestroy.call(this);
      if (!next) DLZMOD_oscBack();
    },
    initWidgets: function () {
      // the action once the popup has closed: the keyboard needs the screen to itself
      const button = (x, y, text, then, more) => DLZMOD_button(this, Object.assign({
        anchors: [x, y], size: [230, 56], text: text,
        onPress: () => {
          next = !!(more && more.keyboard);
          this.close();
          if (then) setTimeout(then, 0);
        },
      }, more));
      button(24, 150, "Answer Port...", () => DLZMOD_oscAskAnswerPort(d), { keyboard: true });
      button(266, 150, "Remove", () => DLZMOD_oscSend("oscRemove", { ip: d.ip }), { colors: DLZMOD_buttonColors("delete") });
      button(266, 222, lang.CANCEL);
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      const mid = this.w / 2 | 0;
      const note = DLZMOD_note({ align: "center" });
      t.drawText(d.ip, mid, 40, DLZMOD_note({ color: Color.white, font: Font.font(600, "18pt"), align: "center" }));
      t.drawText(d.port ? "The mixer answers on port " + d.port + "."
        : "Answers go back to where its messages come from.", mid, 82, note);
      t.drawText("If the app does not follow the mixer, set its receive port.", mid, 108, note);
    },
  });
}
