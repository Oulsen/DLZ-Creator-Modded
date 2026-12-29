// Control with OSC (apps such as TouchOSC, over the network), run by the server mod (DLZMOD_osc* in
// dlzmod-server-oscnet.js). Its state comes with the Network status (osc: {on, port, ips, devices,
// asking, stopped}), which the server sends only to this screen; nothing of it is a hub key.
// First what the page says and does, then how it is drawn: only the second half knows where it is.

// the open list of devices, or null: one at a time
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

// the line under Devices, and whether it needs a look
function DLZMOD_oscDevicesText(o) {
  if (o.on && o.asking.length) return [o.asking[0] + " wants to control the mixer", true];
  const n = o.devices.length;
  if (n) return [n === 1 ? "1 device allowed" : n + " devices allowed", false];
  return [o.on ? "None yet: move something in the app, it shows here" : "None yet", false];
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

function DLZMOD_oscAskPort(title, now, onPort) {
  DLZMOD_askPassword(title, (v) => {
    const port = DLZMOD_oscPortOf(v);
    if (port === null && String(v).trim()) {
      return DLZMOD_netResult({ ok: false, title: "OSC", text: "A port is a number from 1024 to 65535." });
    }
    onPort(port);
  }, 5, now);
}

function DLZMOD_oscChangePort() {
  const o = DLZMOD_oscInfo();
  if (!o) return;
  DLZMOD_oscAskPort("Port the mixer listens on (usually 8000)", String(o.port), (port) => {
    if (port) DLZMOD_oscSend("oscPort", { port: port });
  });
}

// a tapped row (the list has closed)
function DLZMOD_oscPick(d) {
  if (!d.asking) return DLZMOD_oscDevice(d);
  new PopupConfirm(app, {
    title: "Allow " + d.ip + "?",
    text: "It can move faders, mute, play pads,\nand start and stop recordings.\nOnly allow a device you know.",
    buttons: [{ text: "Allow", colors: [Color.deny, Color.red] }, { text: lang.CANCEL }],
    icon: $FA.exclamation,
    func: () => DLZMOD_oscSend("oscAllow", { ip: d.ip }),
  });
}

function DLZMOD_oscAskAnswerPort(d) {
  DLZMOD_oscAskPort("The app's receive port (empty: automatic)", d.port ? String(d.port) : "",
    (port) => DLZMOD_oscSend("oscAnswer", { ip: d.ip, port: port || 0 }));
}

// ---- drawing

// opens from Remote's OSC... button; Back returns there
function DLZMOD_oscPanel(parent, x, y, w, back) {
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      this.on = DLZMOD_oscSwitch(this, w);
      const button = (row, text, onPress) => new E1Button(this, {
        anchors: [w - 24 - 200, row], size: [200, 56], text: text, onPress: onPress,
        getState: function () {
          this.enabled = !!DLZMOD_oscInfo();
        },
      });
      this.port = button(168, "Port...", () => DLZMOD_oscChangePort());
      this.devices = button(239, "Devices...", () => DLZMOD_oscList());
      this.back = new E1Button(this, { anchors: [24, 310], size: [200, 56], text: "Back", onPress: back });
    },
    paint: function (t) {
      return DLZMOD_oscPaint(this, t);
    },
  });
}

// the server's state, as the other switches of the Network and Remote tabs
function DLZMOD_oscSwitch(panel, w) {
  return new Switcher(panel, {
    anchors: [w - 24 - 72, 73], size: [72, 46], margin: 10,
    bgColors: [Color.buttonBg, DLZMOD_accent()], knobMargin: 0,
    getState: function () {
      const o = DLZMOD_oscInfo();
      this.value = !!(o && o.on);
      this.enabled = !!o;
    },
    setVal: function (v) {
      this.value = v;
    },
    onToggleON: () => DLZMOD_oscSend("osc", { on: true }),
    onToggleOFF: () => DLZMOD_oscSend("osc", { on: false }),
  });
}

function DLZMOD_oscPaint(panel, t) {
  DLZMOD_paintPanel(panel, t, "OSC", Color.white, Font.font(500, "20pt"));
  const o = DLZMOD_oscInfo(), max = panel.w - 24 - 200 - 48;
  DLZMOD_paintRow(t, 24, panel.on.geomCenterY(), "Control with OSC", "For apps such as TouchOSC, QLab and Companion",
    panel.w - 24 - 120);
  const line = { color: Color.red2, font: Font.font(500, "12pt"), align: "left", valign: "middle", max: panel.w - 48 };
  t.drawText(o && o.stopped || "Only on a network you trust: another device could pretend to be an allowed one.",
    24, 140, line);
  if (!o) return;
  DLZMOD_paintRow(t, 24, panel.port.geomCenterY(), "In the app, send to", DLZMOD_oscTarget(o), max);
  const [text, look] = DLZMOD_oscDevicesText(o);
  DLZMOD_paintRow(t, 24, panel.devices.geomCenterY(), "Devices", text, max, look ? DLZMOD_accent() : undefined);
}

const DLZMOD_OSC_LIST = { ROWS: 7, ROW_H: 40, TOP: 62, W: 720 };

function DLZMOD_oscList() {
  const { ROWS, ROW_H, TOP, W } = DLZMOD_OSC_LIST;
  if (DLZMOD_oscUi.popup) return;
  DLZMOD_oscUi.popup = new PopupWindow(app, {
    w: W, h: 430, bgColor: Color.bgPopup,
    initWidgets: function () {
      for (let i = 0; i < ROWS; i++) {
        DLZMOD_touchRow(this, [24, TOP + i * ROW_H], [W - 48, ROW_H - 4], i, (p, j) => p.list()[j]);
      }
      new E1Button(this, {
        anchors: [null, null, 24, 18], size: [210, 50], text: "Close", onPress: () => this.close(),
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
      DLZMOD_oscPick(d);
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_oscListPaint(this, t);
    },
  });
}

function DLZMOD_oscListPaint(popup, t) {
  const { ROW_H, TOP, W } = DLZMOD_OSC_LIST;
  t.drawText("OSC Devices", popup.w / 2 | 0, 34, { color: Color.white, font: Font.font(600, "18pt"), align: "center",
    valign: "middle" });
  const rows = popup.list();
  if (!rows.length) {
    t.drawText("Move something in the app: its device shows here.", popup.w / 2 | 0, TOP + 3 * ROW_H,
      { color: Color.text, font: Font.font(500, "14pt"), align: "center", valign: "middle" });
  }
  rows.forEach((d, i) => {
    const y = TOP + i * ROW_H, cy = y + (ROW_H - 4) / 2 | 0, color = d.asking ? DLZMOD_accent() : Color.white;
    t.fRect(Color.buttonBg, 24, y, W - 48, ROW_H - 4);
    t.drawText(d.ip, 44, cy, { color: color, font: Font.font(500, "15pt"), align: "left", valign: "middle" });
    t.drawText(d.asking ? "Tap to allow" : d.port ? "Allowed, answers on port " + d.port : "Allowed", W - 44, cy,
      { color: d.asking ? color : "#888888", font: Font.font(500, "12pt"), align: "right", valign: "middle" });
  });
}

// an allowed device: its answer port, or remove it
function DLZMOD_oscDevice(d) {
  new PopupWindow(app, {
    w: 520, h: 300, bgColor: Color.bgPopup,
    initWidgets: function () {
      // the action once the popup has closed: the keyboard needs the screen to itself
      const button = (x, y, text, then, more) => new E1Button(this, Object.assign({
        anchors: [x, y], size: [230, 56], text: text,
        onPress: () => {
          this.close();
          if (then) setTimeout(then, 0);
        },
      }, more));
      button(24, 150, "Answer Port...", () => DLZMOD_oscAskAnswerPort(d));
      button(266, 150, "Remove", () => DLZMOD_oscSend("oscRemove", { ip: d.ip }), { colors: [Color.deny, Color.red] });
      button(266, 222, lang.CANCEL);
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      const mid = this.w / 2 | 0;
      const grey = { color: "#888888", font: Font.font(500, "13pt"), align: "center", valign: "middle" };
      t.drawText(d.ip, mid, 40, Object.assign({}, grey, { color: Color.white, font: Font.font(600, "18pt") }));
      t.drawText(d.port ? "The mixer answers on port " + d.port + "."
        : "Answers go back to where its messages come from.", mid, 82, grey);
      t.drawText("If the app does not follow the mixer, set its receive port.", mid, 108, grey);
    },
  });
}
