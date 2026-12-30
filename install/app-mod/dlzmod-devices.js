// Paired Devices: which phones and computers may control the mixer, from Pair a Device. Each opens with its name,
// whether it may pair others, and Forget This Device. The server mod keeps them (dlzmod-server-devices.js) and
// sends the list only to the mixer's own screen. Also here: the message about a device that another one paired, and
// the button in the browser of a device that may do so.

// list: the server's last ({id, name, kind, when, by, may, connected, paired}, the newest first); popup: the open
// list, one: the open device, or null; added: what the message says that nobody has closed yet; here: the
// browser's button
var DLZMOD_devicesUi = { list: [], popup: null, one: null, added: [], here: null };

const DLZMOD_DEVICES_POPUP = { W: 760, H: 460, TOP: 66, AREA: 304, ROW: 64, GAP: 6 };

// with a popup of these open, the page's poll asks for the list as well (DLZMOD_pagePoll)
function DLZMOD_devicesOpen() {
  return !!(DLZMOD_devicesUi.popup || DLZMOD_devicesUi.one);
}

function DLZMOD_devicesAsk() {
  $NET.cmd("DLZMOD_NET", { op: "status", only: "pair", list: true });
}

// "Paired by iPhone, 30 Dec, 14:02". No time: paired before the mod kept it, or with a clock that was not set
function DLZMOD_deviceLine(d) {
  if (d.by) return "Paired by " + d.by + (d.when ? ", " + d.when : "");
  return d.when ? "Paired " + d.when : "Paired earlier";
}

function DLZMOD_devicesBack() {
  DLZMOD_backTo("network", DLZMOD_devicesPopup);
}

function DLZMOD_devicesPopup() {
  const { W, H, TOP, AREA } = DLZMOD_DEVICES_POPUP, ui = DLZMOD_devicesUi;
  if (ui.popup) return;
  ui.popup = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup,
    initWidgets: function () {
      const then = (step) => {
        this.close();
        setTimeout(step, 0);   // once the popup has closed
      };
      this.area = DLZMOD_scrollArea(this, {
        anchors: [24, TOP], size: [W - 48, AREA], content: DLZMOD_devicesRows,
        tap: (i) => then(() => DLZMOD_devicePopup(ui.list[i].id)),
      });
      this.forget = DLZMOD_button(this, {
        anchors: [24, null, null, 18], size: [260, 56], text: "Forget All Devices...",
        colors: DLZMOD_buttonColors("delete"), onPress: () => then(DLZMOD_confirmPairForget),
        getState: function () {
          this.enabled = ui.list.length > 0;
        },
      });
      DLZMOD_button(this, {
        anchors: [null, null, 24, 18], size: [168, 56], text: "Close", onPress: () => this.close(),
      });
    },
    // a tap outside ends here too, without close() (as the Wi-Fi list)
    onDestroy: function () {
      ui.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_devicesPaint(this, t);
    },
  });
  DLZMOD_devicesAsk();
}

function DLZMOD_devicesPaint(popup, t) {
  popup.area.rows = null;   // a new list from the server: its rows are made again
  t.drawText("Paired Devices", popup.w / 2 | 0, 36, { color: Color.white, font: Font.font(600, "18pt"), align: "center",
    valign: "middle" });
}

// what the list shows (DLZMOD_scrollArea)
function DLZMOD_devicesRows() {
  const { ROW, GAP } = DLZMOD_DEVICES_POPUP, p = DLZMOD_pairInfo(), list = DLZMOD_devicesUi.list;
  if (list.length) return list.map((d) => ({ h: ROW + GAP, paint: (t, y, w) => DLZMOD_devicesRow(t, d, y, w) }));
  const text = p && !p.on ? "Remote Control is off" : "No devices paired yet";
  return [{ h: ROW, paint: (t, y) => t.drawText(text, 0, y + 24, DLZMOD_note({ font: Font.font(500, "16pt") })) }];
}

function DLZMOD_devicesRow(t, d, y, w) {
  const { ROW } = DLZMOD_DEVICES_POPUP;
  t.fRect(Color.buttonBg, 0, y, w, ROW);
  t.drawText(d.name, 16, y + 21, { color: Color.white, font: Font.font(500, "15pt"), align: "left", valign: "middle" });
  t.drawText(DLZMOD_deviceLine(d), 16, y + 45, DLZMOD_note());
  if (d.connected) t.drawText("Connected now", w - 16, y + 21, DLZMOD_note({ color: Color.main, align: "right" }));
  if (d.may) t.drawText("May pair others", w - 16, y + 45, DLZMOD_note({ align: "right" }));
}

// ---- one device

const DLZMOD_DEVICE_POPUP = { W: 620, H: 370, MAY: 142, BUTTONS: 206 };

// the device as the server last sent it, or null: forgotten meanwhile
function DLZMOD_deviceById(id) {
  return DLZMOD_devicesUi.list.find((d) => d.id === id) || null;
}

function DLZMOD_devicePopup(id) {
  const { W, H, MAY, BUTTONS } = DLZMOD_DEVICE_POPUP, ui = DLZMOD_devicesUi;
  if (ui.one) return;
  let next = false;   // what follows opens the list again itself
  ui.one = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup,
    initWidgets: function () {
      const then = (step) => () => {
        const d = DLZMOD_deviceById(id);
        next = !!d;
        this.close();
        if (d) setTimeout(() => step(d), 0);   // once the popup has closed
      };
      const may = (on) => then((d) => DLZMOD_deviceSend(d, on ? "Allowing it…" : "Taking it back…", "deviceMay", { on: on }));
      this.may = DLZMOD_stateSwitch(this, W - 24 - 72, MAY - 23, () => {
        const d = DLZMOD_deviceById(id);
        return [!!(d && d.may), !!d];
      }, may(true), may(false));
      const button = (x, text, step, more) => DLZMOD_button(this, Object.assign({
        anchors: [x, BUTTONS], size: [(W - 60) / 2, 56], text: text, onPress: then(step),
        getState: function () {
          this.enabled = !!DLZMOD_deviceById(id);
        },
      }, more));
      this.rename = button(24, "Rename...", DLZMOD_deviceRename);
      this.forget = button(36 + (W - 60) / 2, "Forget This Device...", DLZMOD_deviceForget,
        { colors: DLZMOD_buttonColors("delete") });
      DLZMOD_button(this, {
        anchors: [null, null, 24, 18], size: [168, 56], text: "Close", onPress: () => this.close(),
      });
    },
    onDestroy: function () {
      ui.one = null;
      PopupWindow.prototype.onDestroy.call(this);
      if (!next) DLZMOD_devicesBack();
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_devicePaint(t, DLZMOD_deviceById(id));
    },
  });
}

function DLZMOD_devicePaint(t, d) {
  const { W, MAY } = DLZMOD_DEVICE_POPUP, mid = W / 2 | 0;
  t.drawText(d ? d.name : "This device is not paired any more", mid, 40,
    { color: Color.white, font: Font.font(600, "18pt"), align: "center", valign: "middle", max: W - 48 });
  if (d) {
    t.drawText(DLZMOD_deviceLine(d) + (d.connected ? ". Connected now" : ""), mid, 76,
      DLZMOD_note({ align: "center", max: W - 48 }));
  }
  DLZMOD_paintRow(t, 24, MAY, "May Pair Other Devices", "It can show a code that pairs one more device",
    W - 24 - 72 - 32);
}

// a change for one device, behind the spinner; then the device again
function DLZMOD_deviceSend(d, text, op, args) {
  DLZMOD_netBusy(text, 30, $FA.lock, () => DLZMOD_deviceBack(d));
  $NET.cmd("DLZMOD_NET", Object.assign({ op: op, id: d.id }, args));
}

function DLZMOD_deviceBack(d) {
  DLZMOD_backTo("network", () => DLZMOD_devicePopup(d.id));
}

function DLZMOD_deviceRename(d) {
  DLZMOD_askPassword("Name of this device (empty: " + d.kind + ")",
    (v) => DLZMOD_deviceSend(d, "Changing the name…", "deviceName", { name: typeof v === "string" ? v.trim() : "" }),
    24, d.name, () => DLZMOD_deviceBack(d));
}

// asks first, and says what forgetting alone does not undo
function DLZMOD_deviceForget(d) {
  const own = !!(DLZMOD_pairInfo() || {}).own;
  DLZMOD_askOver({
    title: "Forget This Device?", w: 640, font: Font.font(500, "17pt"), textDY: 32,
    text: d.name + " is disconnected and must be paired again." +
      (own ? "\nChange the PIN too if its owner knows it." : "") +
      (d.paired ? "\n" + (d.paired === 1 ? "The device" : "The " + d.paired + " devices") + " it paired stay" +
        (d.paired === 1 ? "s" : "") + " paired." : ""),
    buttons: [DLZMOD_popupButton("Forget", "delete"), DLZMOD_popupButton(lang.CANCEL)],
    icon: $FA.lock,
    func: () => {
      DLZMOD_netBusy("Forgetting the device…", 30, $FA.lock, DLZMOD_devicesBack);
      $NET.cmd("DLZMOD_NET", { op: "deviceForget", id: d.id });
    },
  }, () => DLZMOD_deviceBack(d), true);
}

// ---- a device paired by another one

// The mixer's screen says so once it is free (DLZMOD_askAlone); it stays until somebody closes it, also when the
// mixer slept meanwhile. Another one before that joins it
function DLZMOD_deviceNote(n) {
  const ui = DLZMOD_devicesUi, SHOWN = 4;
  if (!n || !n.name) return;
  const added = ui.added = ui.added.concat(n.name + " was paired by " + n.by);
  DLZMOD_askAlone("DLZMOD_deviceAdded", () => {
    ui.added = added;   // the older message, closed for this one, had cleared them
    const more = added.length - SHOWN;
    showMessage((more > 0 ? more + " more, and\n" : "") + added.slice(-SHOWN).join("\n"), DLZMOD_messageOver({
      title: added.length > 1 ? "New Devices" : "New Device", w: 640, font: Font.font(500, "17pt"), textDY: 32,
      DLZMOD_deviceAdded: true,
    }, () => (ui.added = [])));
  });
}

// ---- in the browser of a device that may pair others

// its button, wherever the page puts it (place: anchors and size); hidden until the server says that it may. The
// popup is the screen's own, with the code alone (DLZMOD_pairCodePopup)
function DLZMOD_pairHere(parent, place) {
  const b = DLZMOD_button(parent, Object.assign({ text: "Pair a Device...", onPress: () => DLZMOD_pairCodePopup() }, place));
  b.setVisible(false);
  DLZMOD_devicesUi.here = b;
  return b;
}

// with each status (DLZMOD_netRepaint): from outside the button, as Mackie's widgets ask getState only while visible
function DLZMOD_pairHereShow() {
  const b = DLZMOD_devicesUi.here, may = !!DLZMOD_netState().mayPair;
  if (b && b.visible !== may) b.setVisible(may);
}
