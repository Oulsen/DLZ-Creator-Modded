// Paired Devices: which phones and computers may control the mixer, from the Web Browser popup. Each opens
// with its name, whether it may pair others, and Forget This Device. The server mod keeps them
// (dlzmod-server-devices.js) and sends the list only to the mixer's own screen. Also here: the message about a
// device that another one paired.

// list: the server's last ({id, name, kind, when, by, may, connected, paired}, the newest first); popup: the open
// list, one: the open device, or null; added: the devices the message is about until it closes, left: the seconds
// until it does so by itself, counter: their timer
var DLZMOD_devicesUi = { list: [], popup: null, one: null, added: [], left: 0, counter: null };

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
  let next = false;   // what follows opens the list again itself
  ui.popup = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup,
    initWidgets: function () {
      const then = (step) => {
        next = true;
        this.close();
        setTimeout(step, 0);   // once the popup has closed
      };
      this.area = DLZMOD_scrollArea(this, {
        anchors: [24, TOP], size: [W - 48, AREA], content: DLZMOD_devicesRows,
        // (not the line there is without a device)
        tap: (i) => {
          const d = ui.list[i];
          if (d) then(() => DLZMOD_devicePopup(d.id));
        },
      });
      this.forget = DLZMOD_button(this, {
        anchors: [24, null, null, 18], size: [260, 56], text: "Forget All Devices",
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
      if (!next) DLZMOD_pairCodeBack();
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
  t.drawText(DLZMOD_deviceLine(d), 16, y + 45, DLZMOD_note({ max: w - 32 - (d.may ? 124 : 0) }));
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
      this.rename = button(24, "Rename", DLZMOD_deviceRename);
      this.forget = button(36 + (W - 60) / 2, "Forget This Device", DLZMOD_deviceForget,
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
  const max = W - 24 - 72 - 32;
  DLZMOD_paintRow(t, 24, MAY, "May Pair Other Devices", "It can show a code that pairs one more device", max);
  if ((DLZMOD_pairInfo() || {}).own) {
    t.drawText("Whoever knows your own PIN can pair too", 24, MAY + 36, DLZMOD_note({ max }));
  }
}

// a change for one device, behind the spinner; then the device again, or back(true when it is done)
function DLZMOD_deviceSend(d, text, op, args, back = () => DLZMOD_deviceBack(d)) {
  DLZMOD_netBusy(text, 30, $FA.lock, back);
  $NET.cmd("DLZMOD_NET", Object.assign({ op: op, id: d.id }, args));
}

function DLZMOD_deviceBack(d) {
  DLZMOD_backTo("network", () => DLZMOD_devicePopup(d.id));
}

// what it is does not count as a name of its own: another kind learned later must still show. back: without a new
// name, done(its name, or false): the answer has been read
function DLZMOD_deviceRename(d, back = () => DLZMOD_deviceBack(d), done = back) {
  DLZMOD_askPassword("Name of this device (empty: " + d.kind + ")", (v) => {
    const name = typeof v === "string" ? v.trim() : "";
    if (name === d.name) return back();
    DLZMOD_deviceSend(d, "Changing the name…", "deviceName", { name: name === d.kind ? "" : name },
      (ok) => done(!!ok && (name || d.kind)));
  }, 24, d.name, back);
}

// asks first, and says what forgetting alone does not undo. One that paired others: only this one, or those too
function DLZMOD_deviceForget(d) {
  const own = !!(DLZMOD_pairInfo() || {}).own, osc = DLZMOD_oscInfo() || {};
  let answered = false;
  const forget = (more) => {
    DLZMOD_netBusy("Forgetting the device…", 30, $FA.lock, DLZMOD_devicesBack);
    $NET.cmd("DLZMOD_NET", Object.assign({ op: "deviceForget", id: d.id }, more));
  };
  const both = d.paired === 1 ? "Both Devices" : "All " + (d.paired + 1) + " Devices";
  const all = DLZMOD_popupButton(both, "delete", function () {
    answered = true;
    this.parent.destroy();
    forget({ paired: true });
  });
  DLZMOD_askOver({
    title: "Forget This Device?", w: d.paired ? 760 : 640, font: Font.font(500, "17pt"), textDY: 32,
    text: d.name + (d.name.length > 16 ? "\n" : " ") + "is disconnected and must be paired again." +
      (own ? "\nChange the PIN too if its owner knows it." : "") +
      (osc.on && (osc.devices || []).length ? "\nIf it also uses OSC, remove it under Control With OSC." : "") +
      (d.paired ? "\nIt paired " + (d.paired === 1 ? "another device" : d.paired + " other devices") + "." : ""),
    buttons: [DLZMOD_popupButton(d.paired ? "Only This One" : "Forget", "delete"), ...(d.paired ? [all] : []),
      DLZMOD_popupButton(lang.CANCEL)],
    icon: $FA.lock,
    func: () => forget(),
  }, () => !answered && DLZMOD_deviceBack(d), true);
}

// ---- a device paired by another one, or with the PIN and nobody had it open here (n.by "")

const DLZMOD_DEVICE_NOTE_S = 15;

// The mixer's screen says so once it is free (DLZMOD_askAlone), until a tap or for 15 s in which it can be seen.
// Another one before that joins it, and it starts again. The list has when and by whom for good. n.id, n.kind: as in
// the list
function DLZMOD_deviceNote(n) {
  const ui = DLZMOD_devicesUi;
  if (!n || !n.name) return;
  const long = (n.name + n.by).length >= 24;
  const added = ui.added = ui.added.concat({ id: n.id, kind: n.kind, name: n.name,
    text: n.name + (long ? "\n" : " ") + "was paired " + (n.by ? "by " + n.by : "with the PIN") });
  DLZMOD_askAlone("DLZMOD_deviceAdded", () => {
    ui.left = DLZMOD_DEVICE_NOTE_S;
    ui.added = added;   // the older message, closed for this one, had cleared them
    const label = () => "Close (" + ui.left + ")", close = DLZMOD_popupButton(label());
    close.getState = function () {
      this.text = label();
    };
    const lines = added.map((d) => d.text), shown = lines.slice(lines.some((s) => s.includes("\n")) ? -2 : -4);
    const more = lines.length - shown.length, one = added.length === 1 && added[0].id ? added[0] : null;
    showMessage((more > 0 ? more + " more, and\n" : "") + shown.join("\n"), DLZMOD_messageOver({
      title: added.length > 1 ? "New Devices" : "New Device", w: 640, font: Font.font(500, "17pt"), textDY: 32,
      DLZMOD_deviceAdded: true, buttons: one ? [DLZMOD_deviceNoteRename(one), close] : [close],
    }, () => {
      clearInterval(ui.counter);
      ui.added = [];
    }));
    ui.counter = setInterval(DLZMOD_deviceNoteTick, 1000);
  });
}

// Rename in the message about one device: the keyboard in its place, then its new name in the header, or the message
// why not. No popup of Settings: it can be on any page. Not on a locked mixer, where the keyboard would be a way
// around the lock
function DLZMOD_deviceNoteRename(d) {
  const rename = DLZMOD_popupButton("Rename", "", DLZMOD_closeThen(() =>
    DLZMOD_deviceRename(d, () => {}, (name) => name && showToast("Renamed to " + name))));
  rename.getState = function () {
    this.enabled = !Data.get("lock");
  };
  return rename;
}

// Every second: it counts only while somebody can see it, so not asleep, on a full-screen page or under
// another popup. A warning about the SD card that waits does not stop it: that one opens once this is closed
function DLZMOD_deviceNoteTick() {
  const ui = DLZMOD_devicesUi, own = app.mWidgets.find((w) => w.DLZMOD_deviceAdded);
  if (!own || !DLZMOD_screenSeen() || app.mWidgets.at(-1) !== own) return;
  if (!app.overlayBgColor) return own.onShow();   // gone with a popup that was on top of it: drawn again
  if (--ui.left <= 0) return own.close();
  own.update();
}
