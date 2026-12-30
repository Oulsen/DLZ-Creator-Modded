// Remote Control: other devices control the mixer in a web browser, run by the server mod
// (DLZMOD_pair* in dlzmod-server.js). Off by default; on shows a PIN that pairs one device (then a
// new one shows). The state comes with the network status (pair: {on, pin, devices, wait, ips}),
// which the server sends only to this screen; nothing of it is a hub key. Its card on Network / Time
// has the switch, OSC's and what is on; the rest is in a popup, Web Browser (dlzmod-paircode.js), with the code, the
// PIN and what changes it, from which one gets to Paired Devices (dlzmod-devices.js); OSC's rest is in another.

function DLZMOD_pairInfo() {
  return DLZMOD_netState().pair;
}

// where "Control With OSC" is on the card
const DLZMOD_PAIR_OSC = 278;

function DLZMOD_pairCard(parent, x, w) {
  const { TOP, BOTTOM } = DLZMOD_NET_ROWS;
  return DLZMOD_card(parent, x, w, {
    _constructor: function () {
      // ON asks first, OFF switches off right away
      this.on = DLZMOD_stateSwitch(this, w - 24 - 72, 73, () => {
        const p = DLZMOD_pairInfo();
        return [!!(p && p.on), !!p];
      }, () => DLZMOD_confirmPair(), () => {
        DLZMOD_netBusy("Turning Remote Control off…", 30, $FA.lock);
        $NET.cmd("DLZMOD_NET", { op: "pair", on: false });
      });
      this.oscOn = DLZMOD_stateSwitch(this, w - 24 - 72, DLZMOD_PAIR_OSC - 19, () => {
        const o = DLZMOD_oscInfo();
        return [!!(o && o.on), !!o];
      }, () => DLZMOD_oscSend("osc", { on: true }), () => DLZMOD_oscSend("osc", { on: false }));
      // enabled, never hidden: Mackie's widgets only run getState while visible, so a button that
      // hides itself here stays hidden after the switch goes on [device]
      this.pairDevice = DLZMOD_button(this, {
        anchors: [24, TOP], size: [w - 48, 56], text: "Settings", onPress: () => DLZMOD_pairCodePopup(),
        getState: function () {
          const p = DLZMOD_pairInfo();
          this.enabled = !!(p && p.on);
        },
      });
      this.osc = DLZMOD_button(this, {
        anchors: [24, BOTTOM], size: [w - 48, 56], text: "Settings", onPress: () => DLZMOD_oscPopup(),
        getState: function () {
          this.enabled = !!DLZMOD_oscInfo();
        },
      });
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Remote Control");
      const p = DLZMOD_pairInfo(), s = DLZMOD_netState();
      const [text, look] = DLZMOD_pairStatusText(p, s.remote);
      const beside = w - 48 - 72 - 8;   // the switches
      DLZMOD_paintStatus(t, "Web Browser", text, Color.white, beside, look && Color.red2);
      const [osc, asks] = DLZMOD_oscStatusText(DLZMOD_oscInfo());
      DLZMOD_paintStatus(t, "Control With OSC", osc, Color.white, beside, asks && DLZMOD_accent(), DLZMOD_PAIR_OSC);
    },
  });
}

// The Remote Control card in a browser: what it holds, in grey, and no switch that would look on or off. Its first
// button works once the server says that this device may pair others, and says so: Pair a Device, with the code alone
// (DLZMOD_pairCodePopup)
function DLZMOD_pairCardBrowser(parent, x, w) {
  const { TOP, BOTTOM } = DLZMOD_NET_ROWS;
  return DLZMOD_card(parent, x, w, {
    _constructor: function () {
      this.on = DLZMOD_greySwitch(this, w - 24 - 72, 73);
      this.oscOn = DLZMOD_greySwitch(this, w - 24 - 72, DLZMOD_PAIR_OSC - 19);
      this.pairDevice = DLZMOD_button(this, {
        anchors: [24, TOP], size: [w - 48, 56], text: "Settings", onPress: () => DLZMOD_pairCodePopup(),
        getState: function () {
          this.enabled = !!DLZMOD_netState().mayPair;
          this.text = this.enabled ? "Pair a Device" : "Settings";
        },
      });
      this.osc = DLZMOD_greyButton(this, BOTTOM, w, "Settings");
    },
    paint: function (t) {
      const beside = w - 48 - 72 - 8;   // the switches
      const may = !!DLZMOD_netState().mayPair, only = "Only on the\nmixer's own screen";
      DLZMOD_paintPanel(this, t, "Remote Control");
      DLZMOD_paintStatus(t, "Web Browser", may ? "This device may\npair others" : only, Color.white, beside);
      DLZMOD_paintStatus(t, "Control With OSC", may ? only : "", Color.white, beside, null, DLZMOD_PAIR_OSC);
    },
  });
}

// what helps without a network, on the card in two lines beside a switch and in the OSC popup in one
const DLZMOD_NO_NETWORK = "No network: connect a\ncable or Wi-Fi first";

// the two lines under Web Browser, beside its switch, and whether they need a look
function DLZMOD_pairStatusText(p, remote) {
  if (remote) return ["Only on the\nmixer's own screen", false];
  if (!p) return ["…", false];
  if (!p.on) return ["Off, for control from\na phone or computer", false];
  if (p.stopped) return ["Too many wrong PINs:\ntap Settings", true];
  if (!p.ips || !p.ips.length) return [DLZMOD_NO_NETWORK, false];
  return ["http://" + p.ips[0] + "\n" + DLZMOD_pairCount(p), false];   // what to type into the browser
}

function DLZMOD_pairCount(p) {
  return p.devices === 1 ? "1 device paired" : p.devices ? p.devices + " devices paired" : "No devices paired yet";
}

// after a change of the PIN: the popup again, with the PIN
function DLZMOD_pinBack() {
  DLZMOD_backTo("network", () => DLZMOD_pairCodePopup(true));
}

function DLZMOD_randomPin() {
  DLZMOD_netBusy("Making a random PIN…", 30, $FA.lock, DLZMOD_pinBack);
  $NET.cmd("DLZMOD_NET", { op: "pairPin" });   // no message after: the popup shows the new PIN
}

// turning it on asks first, as SSH does, with the whole warning: the card itself has none. The switch goes
// back to the server's state meanwhile
function DLZMOD_confirmPair() {
  DLZMOD_netRepaint();
  new PopupConfirm(app, {
    title: "Turn On Remote Control?", w: 640, textColor: Color.red2, font: Font.font(500, "17pt"), textDY: 32,
    text: "A paired device can change every setting and delete\n" +
      "recordings, presets and snapshots. Only on a network\nyou trust: the connection is not encrypted.",
    buttons: [DLZMOD_popupButton("Turn On", "go"), DLZMOD_popupButton(lang.CANCEL)],
    icon: $FA.exclamation,
    func: () => {
      DLZMOD_netBusy("Turning Remote Control on…", 30, $FA.lock);
      $NET.cmd("DLZMOD_NET", { op: "pair", on: true });
    },
  });
}

// on a PIN pad in the layout of Mackie's System Lock (PopupLock: 3 x 4 keys, the digits above as
// underscores), for 6 digits; the server checks it too (not an obvious one). Set: no message,
// the Web Browser popup shows the new PIN (DLZMOD_netResult, quiet)
function DLZMOD_askOwnPin() {
  DLZMOD_pinPad("Your own PIN", (pin) => {
    DLZMOD_netBusy("Setting your PIN…", 30, $FA.lock, DLZMOD_pinBack);
    $NET.cmd("DLZMOD_NET", { op: "pairPin", pin: pin });
  }, DLZMOD_pinBack);
}

// Mackie's PopupLock layout and behaviour (the back key closes, a 7th digit starts over, the lock
// key works once all digits are in), with its own action; onCancel: closed without an answer. more makes it a
// pad for another number (DLZMOD_oscAskPort):
//   digits: at most; ok(text): whether the lock key takes it
//   start: the digits it opens with, which the first key replaces
//   empty: what no digits mean, shown in their place; without it the digits still missing are underscores
//   note: a line under the digits, for which the keys start at top instead
//   erase: the back key takes a digit away, and a Cancel button closes
//   size: { h } to make room for these
function DLZMOD_pinPad(title, onDone, onCancel, more) {
  const pad = Object.assign({ digits: 6, ok: (v) => v.length === pad.digits, start: "", empty: null, note: "",
    top: 155, erase: false, size: {} }, more);
  let entered = false;
  new PopupWindow(app, {
    w: 350, h: 430, DLZMOD_unfinished: true, value: "", color: Color.main,
    onDestroy: function () {
      PopupWindow.prototype.onDestroy.call(this);
      if (!entered && onCancel) onCancel();
    },
    set: function (value) {
      this.fresh = false;
      this.value = value;
      this.done.enabled = pad.ok(value);
      this.update();
    },
    input: function (d) {
      this.set((this.fresh || this.value.length >= pad.digits ? "" : this.value) + d);
    },
    initWidgets: function () {
      DLZMOD_padKeys(this, pad, (v) => {
        entered = true;
        this.close();
        setTimeout(() => onDone(v), 0);   // once the popup has closed
      });
      if (pad.start) this.set(pad.start);
      this.fresh = true;
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_padPaint(this, t, title, pad);
    },
    ...pad.size,
  });
}

// the 3 x 4 keys of DLZMOD_pinPad; done: the lock key was tapped
function DLZMOD_padKeys(popup, pad, done) {
  // looked up when drawn, not when made
  const glyph = (icon, font, color) => function (t) {
    t.drawText(icon(), this.w / 2 | 0, this.h / 2 | 0, { color: color(this), font: font(), align: "center",
      valign: "middle" });
  };
  const keys = [];
  for (let i = 0; i < 9; i++) keys.push(["" + (i + 1), () => popup.input(i + 1)]);
  const back = pad.erase ? () => "\ue14a" : () => $MI.arrow_back;   // Material's backspace
  keys.push(["", pad.erase ? () => popup.set(popup.value.slice(0, -1)) : () => popup.close(),
    { paintOverlay: glyph(back, () => Font.mi("28px"), () => Color.white30) }]);
  keys.push(["0", () => popup.input(0)]);
  keys.push(["", () => done(popup.value), { enabled: pad.ok(""), colors: [Color.confirm, Color.main],
    paintOverlay: glyph(() => $FA.check, () => Font.fa("28px"), (key) => (key.state ? Color.white : Color.main)) }]);
  keys.forEach((k, i) => {
    const b = new E1Button(popup, Object.assign({
      anchors: [76 * (i % 3 - 1), 72 * (i / 3 | 0) + pad.top - popup.h / 2, , , true, true],
      size: [66, 60], text: k[0], font: Font.font(600, "15pt"), textColor: Color.white, onPress: k[1],
    }, k[2] || {}));
    if (i === 11) popup.done = b;
  });
  if (pad.erase) {
    DLZMOD_button(popup, {
      anchors: [66, null, null, 18], size: [218, 48], text: lang.CANCEL, onPress: () => popup.close(),
    });
  }
}

function DLZMOD_padPaint(popup, t, title, pad) {
  const c = popup.w / 2 | 0, step = 34;
  t.drawText(title, c, 26, { color: "#C2C2C2", font: Font.font(600, "16pt"), align: "center", valign: "middle" });
  t.fRect(Color.bgDark, c - 120, 55, 240, 50, 8);
  if (pad.note) t.drawText(pad.note, c, 122, DLZMOD_note({ align: "center" }));
  if (pad.empty !== null && !popup.value) {
    return t.drawText(pad.empty, c, 80, DLZMOD_note({ font: Font.font(500, "16pt"), align: "center" }));
  }
  t.setParams({ color: popup.color, font: Font.font(600, "24pt") });
  const shown = pad.empty !== null ? popup.value : popup.value + "_".repeat(pad.digits - popup.value.length);
  shown.split("").forEach((ch, i) => {
    t.drawText(ch, c + step * (i - (shown.length - 1) / 2), 80);
  });
}

// in a browser (Mackie's EXTERNAL: not the mixer's own screen; set before startGUI builds the
// pages, so widgets can be left out when they are made)
function DLZMOD_external() {
  return typeof EXTERNAL !== "undefined" && !!EXTERNAL;
}

// the line beside what a browser shows in grey, because the server only takes it from the mixer's own screen; what:
// the name of the grey one, where others next to it work
function DLZMOD_screenText(what) {
  return what ? what + ": only on the mixer's own screen" : "Only on the mixer's own screen";
}

// the same under a grey button on a card of Mackie's (System Lock, Factory Reset, Format USB Drive: patch.py)
function DLZMOD_screenLine(t, button) {
  if (!DLZMOD_external()) return;
  t.drawText(DLZMOD_screenText(), button.geomCenterX(), button.geomTop() + button.h + 14,
    DLZMOD_note({ font: Font.font(500, "11pt"), align: "center" }));
}

// what the server only takes from the screen and is not grey in a browser (unlocking a locked mixer, patch.py) says
// so instead of acting as if it worked; true: stop there
function DLZMOD_screenOnly() {
  if (!DLZMOD_external()) return false;
  showMessage(DLZMOD_screenText(), { title: DLZMOD_tabLabel(), font: Font.font(500, "17pt"), textDY: 32 });
  return true;
}

function DLZMOD_confirmPairForget() {
  const own = !!(DLZMOD_netState().pair || {}).own;
  DLZMOD_askOver({
    title: "Forget All Devices?", w: 640, font: Font.font(500, "17pt"), textDY: 32,
    text: own ? "Paired devices are disconnected and need your PIN again.\nChange the PIN too if others know it."
      : "Paired devices are disconnected and need the new PIN.",
    buttons: [DLZMOD_popupButton("Forget", "delete"), DLZMOD_popupButton(lang.CANCEL)],
    icon: $FA.lock,
    func: () => {
      DLZMOD_netBusy("Forgetting all devices…", 30, $FA.lock, DLZMOD_devicesBack);
      $NET.cmd("DLZMOD_NET", { op: "pairForget" });
    },
  }, DLZMOD_devicesBack, true);
}

