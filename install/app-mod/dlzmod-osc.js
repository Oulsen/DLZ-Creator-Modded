// Control with OSC (apps such as TouchOSC, over the network), run by the server mod (DLZMOD_osc* in
// dlzmod-server-oscnet.js). Its state comes with the Network status (osc: {on, port, ips, devices,
// asking, stopped}), which the server sends only to this screen; nothing of it is a hub key.
// Remote Control's card on Network / Time has its switch and opens its popup. First what it
// says and does, then how it is drawn.

// the open OSC popup, or null: one at a time
var DLZMOD_oscUi = { popup: null };

function DLZMOD_oscInfo() {
  return DLZMOD_netState().osc;
}

function DLZMOD_oscSend(op, args) {
  $NET.cmd("DLZMOD_NET", Object.assign({ op: op }, args));
}

// where the app sends to, for the owner to type into it; without a network, what helps
function DLZMOD_oscTarget(o) {
  if (!o.ips || !o.ips.length) return DLZMOD_NO_NETWORK.replace("\n", " ");
  return o.ips.join("  or  ") + ", port " + o.port;
}

// OSC's status on Remote Control's card, one or two short lines beside the switch, and whether it needs a look.
// Why it stopped is in the popup
function DLZMOD_oscStatusText(o) {
  if (!o) return ["…", false];
  if (!o.on) return ["Off", false];
  if (o.asking.length) return [o.asking[0] + "\nwants to control it", true];
  if (o.stopped) return ["Not running:\ntap Settings", true];
  if (!o.ips || !o.ips.length) return [DLZMOD_NO_NETWORK, false];
  const n = o.devices.length;
  return ["On, " + (n === 1 ? "1 device" : n ? n + " devices" : "no devices yet"), false];
}

// the list's rows: who asks first, then who is allowed
function DLZMOD_oscRows(o) {
  if (!o) return [];
  return o.asking.map((ip) => ({ ip: ip, asking: true })).concat(o.devices);
}

// whether these digits are a port the server takes (DLZMOD_oscPortOk there)
function DLZMOD_oscPortOk(text) {
  return /^\d{4,5}$/.test(text) && +text >= 1024 && +text <= 65535;
}

function DLZMOD_oscBack() {
  DLZMOD_backTo("network", DLZMOD_oscPopup);
}

// a port on the number pad, from now (0: none) on. The range is on the pad, whose lock key takes nothing else.
// automatic: no digits are an answer too, port 0
function DLZMOD_oscAskPort(title, now, automatic, onPort) {
  DLZMOD_pinPad(title, (v) => {
    onPort(+v);
    DLZMOD_oscBack();
  }, DLZMOD_oscBack, {
    digits: 5, ok: (v) => (v === "" ? automatic : DLZMOD_oscPortOk(v)), start: now ? String(now) : "",
    empty: automatic ? "Automatic" : "", note: "1024 to 65535" + (automatic ? ", empty: automatic" : ", usually 8000"),
    top: 171, erase: true, size: { h: 500 },
  });
}

function DLZMOD_oscChangePort() {
  const o = DLZMOD_oscInfo();
  if (!o) return;
  DLZMOD_oscAskPort("Port the mixer listens on", o.port, false, (port) => DLZMOD_oscSend("oscPort", { port: port }));
}

// a tapped row (the popup has closed)
function DLZMOD_oscPick(d) {
  if (!d.asking) return DLZMOD_oscDevice(d);
  DLZMOD_askOver({
    title: "Allow " + d.ip + "?", w: 640, textColor: Color.red2, font: Font.font(500, "17pt"), textDY: 32,
    text: "It can move faders, mute, play pads and record.\n" +
      "Only allow a device you know, on a network you trust:\nanother device could pretend to be this one.",
    buttons: [DLZMOD_popupButton("Allow", "go"), DLZMOD_popupButton(lang.CANCEL)],
    icon: $FA.exclamation,
    func: () => DLZMOD_oscSend("oscAllow", { ip: d.ip }),
  }, DLZMOD_oscBack);
}

function DLZMOD_oscAskAnswerPort(d) {
  DLZMOD_oscAskPort("The app's receive port", d.port, true,
    (port) => DLZMOD_oscSend("oscAnswer", { ip: d.ip, port: port }));
}

// ---- drawing

// left the state and the port, LEFT wide; right the devices from LIST on, in ROWS rows of ROW_H
const DLZMOD_OSC_POPUP = { W: 860, H: 460, LEFT: 380, LIST: 428, TOP: 98, ROWS: 7, ROW_H: 40 };

function DLZMOD_oscPopup() {
  const L = DLZMOD_OSC_POPUP;
  if (DLZMOD_oscUi.popup) return;
  DLZMOD_oscUi.popup = new PopupWindow(app, {
    w: L.W, h: L.H, bgColor: Color.bgPopup,
    initWidgets: function () {
      this.port = DLZMOD_button(this, {
        anchors: [24, 196], size: [200, 56], text: "Change Port",
        onPress: () => {
          this.close();
          setTimeout(DLZMOD_oscChangePort, 0);   // once the popup has closed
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
  DLZMOD_paintRow(t, 24, 96, !o ? "…" : o.on ? "On" : "Off", o && !o.on ? "Its switch is next to Control With OSC"
    : "For apps such as TouchOSC, QLab, Companion", L.LEFT);
  if (!o) return;
  if (o.stopped) t.drawText(o.stopped, 24, 280, DLZMOD_note({ color: Color.red2, max: L.LEFT, dy: 20 }));
  DLZMOD_paintRow(t, 24, 158, "In the App, Send To", DLZMOD_oscTarget(o), L.LEFT);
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
  let next = false;   // the number pad follows, which opens OSC again itself
  new PopupWindow(app, {
    w: 520, h: 300, bgColor: Color.bgPopup,
    onDestroy: function () {
      PopupWindow.prototype.onDestroy.call(this);
      if (!next) DLZMOD_oscBack();
    },
    initWidgets: function () {
      // the action once the popup has closed
      const button = (x, y, text, then, more) => DLZMOD_button(this, Object.assign({
        anchors: [x, y], size: [230, 56], text: text,
        onPress: () => {
          next = !!(more && more.pad);
          this.close();
          if (then) setTimeout(then, 0);
        },
      }, more));
      button(24, 150, "Change Answer Port", () => DLZMOD_oscAskAnswerPort(d), { pad: true });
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
