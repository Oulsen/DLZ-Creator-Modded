// Remote Control: other devices control the mixer in a web browser, run by the server mod
// (DLZMOD_pair* in dlzmod-server.js). Off by default; on shows a PIN that pairs one device (then a
// new one shows). The state comes with the network status (pair: {on, pin, devices, wait, ips}),
// which the server sends only to this screen; nothing of it is a hub key. Its card on Network / Time
// has the switch, OSC's and what is on; Pair a Device is a popup (dlzmod-paircode.js), from which one gets to
// PIN and Devices, and OSC's rest is in another.

// the open PIN and Devices popup, or null: one at a time
var DLZMOD_pairUi = { popup: null };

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
        anchors: [24, TOP], size: [w - 48, 56], text: "Pair a Device...", onPress: () => DLZMOD_pairCodePopup(),
        getState: function () {
          const p = DLZMOD_pairInfo();
          this.enabled = !!(p && p.on);
        },
      });
      this.osc = DLZMOD_button(this, {
        anchors: [24, BOTTOM], size: [w - 48, 56], text: "OSC...", onPress: () => DLZMOD_oscPopup(),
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
      DLZMOD_paintStatus(t, !p ? "…" : p.on ? "On" : "Off", text, Color.white, beside, look && Color.red2);
      const [osc, asks] = DLZMOD_oscStatusText(DLZMOD_oscInfo());
      DLZMOD_paintStatus(t, "Control With OSC", osc, Color.white, beside, asks && DLZMOD_accent(), DLZMOD_PAIR_OSC);
    },
  });
}

// The Remote Control card in a browser: what it holds, in grey, and no switch that would look on or off
function DLZMOD_pairCardBrowser(parent, x, w) {
  const { TOP, BOTTOM } = DLZMOD_NET_ROWS;
  return DLZMOD_card(parent, x, w, {
    _constructor: function () {
      this.on = DLZMOD_greySwitch(this, w - 24 - 72, 73);
      this.oscOn = DLZMOD_greySwitch(this, w - 24 - 72, DLZMOD_PAIR_OSC - 19);
      this.pairDevice = DLZMOD_greyButton(this, TOP, w, "Pair a Device...");
      this.osc = DLZMOD_greyButton(this, BOTTOM, w, "OSC...");
    },
    paint: function (t) {
      const beside = w - 48 - 72 - 8;   // the switches
      DLZMOD_paintPanel(this, t, "Remote Control");
      DLZMOD_paintStatus(t, "Web Browser", "Only on the\nmixer's own screen", Color.white, beside);
      DLZMOD_paintStatus(t, "Control With OSC", "", Color.white, beside, null, DLZMOD_PAIR_OSC);
    },
  });
}

// the two lines under On or Off, and whether they need a look
function DLZMOD_pairStatusText(p, remote) {
  if (remote) return ["Only on the\nmixer's own screen", false];
  if (!p) return ["", false];
  if (!p.on) return ["From a web browser on\na phone or computer", false];
  if (p.stopped) return ["Too many wrong PINs:\nopen Pair a Device", true];
  return [DLZMOD_pairAddresses(p)[0] + "\n" + DLZMOD_pairCount(p), false];
}

// what to type into the browser, one for each network the mixer is on
function DLZMOD_pairAddresses(p) {
  return p.ips && p.ips.length ? p.ips.map((ip) => "http://" + ip) : ["Address in Settings, About"];
}

function DLZMOD_pairCount(p) {
  return p.devices === 1 ? "1 device paired" : p.devices ? p.devices + " devices paired" : "No devices paired yet";
}

const DLZMOD_PAIR_POPUP = { W: 760, H: 440, PIN: 224, BUTTONS: 296 };

// PIN and Devices: the address, how many devices are paired, the PIN and what changes them. shown: with the PIN
// on it, else hidden until Show PIN (the screen is often on camera), then for 30 s. A change takes the popup's
// place (DLZMOD_backTo)
function DLZMOD_pairDevices(shown) {
  const { W, H } = DLZMOD_PAIR_POPUP;
  if (DLZMOD_pairUi.popup) return;
  DLZMOD_pairUi.popup = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup, shown: false, hideTimer: null,
    initWidgets: function () {
      DLZMOD_pairButtons(this);
    },
    revealPin: function (on) {
      clearTimeout(this.hideTimer);
      this.shown = !!on;
      if (on) this.hideTimer = setTimeout(() => this.revealPin(false), 30000);
      this.update();
    },
    // a tap outside ends here too, without close() (as the Wi-Fi list)
    onDestroy: function () {
      clearTimeout(this.hideTimer);
      DLZMOD_pairUi.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_pairPaint(this, t);
    },
  });
  if (shown) DLZMOD_pairUi.popup.revealPin(true);
}

function DLZMOD_pairBack() {
  DLZMOD_backTo("network", DLZMOD_pairDevices);
}

// Show PIN, set on the popup, and the row of changes under it: a random PIN (new after each pairing), the
// owner's own (stays until changed), all devices gone
function DLZMOD_pairButtons(popup) {
  const { W, PIN, BUTTONS } = DLZMOD_PAIR_POPUP, bw = (W - 48 - 24) / 3 | 0;
  const on = (more) => function () {
    const p = DLZMOD_pairInfo();
    this.enabled = !!(p && p.on && (!more || more(p)));
  };
  const change = (i, text, step, more) => DLZMOD_button(popup, {
    anchors: [24 + i * (bw + 12), BUTTONS], size: [bw, 56], text: text, getState: on(more),
    onPress: () => {
      popup.close();
      setTimeout(step, 0);   // once the popup has closed
    },
  });
  popup.random = change(0, "Random PIN", DLZMOD_randomPin, (p) => p.own);
  popup.ownPin = change(1, "Own PIN...", DLZMOD_askOwnPin);
  popup.forget = change(2, "Forget All Devices...", DLZMOD_confirmPairForget);
  popup.showPin = DLZMOD_button(popup, {
    anchors: [W - 24 - bw, PIN - 28], size: [bw, 56], text: "Show PIN",
    onPress: () => {
      popup.revealPin(!popup.shown);
      // after too many wrong PINs the server pairs nobody until this (DLZMOD_pairResume)
      const p = DLZMOD_pairInfo();
      if (popup.shown && p && p.stopped) $NET.cmd("DLZMOD_NET", { op: "pairShow" });
    },
    getState: function () {
      on().call(this);
      this.text = popup.shown ? "Hide PIN" : "Show PIN";
    },
  });
  DLZMOD_button(popup, {
    anchors: [null, null, 24, 18], size: [180, 50], text: "Close", onPress: () => popup.close(),
  });
}

function DLZMOD_pairPaint(popup, t) {
  const { W, PIN } = DLZMOD_PAIR_POPUP, p = DLZMOD_pairInfo();
  t.drawText("PIN and Devices", W / 2 | 0, 36, { color: Color.white, font: Font.font(600, "18pt"), align: "center",
    valign: "middle" });
  if (!p || !p.on) return t.drawText("Remote Control is off", 24, 92, DLZMOD_note());
  DLZMOD_paintRow(t, 24, 92, "Open in a Web Browser", DLZMOD_pairAddresses(p).join("  or  "), W - 48);
  t.drawText(DLZMOD_pairCount(p), 24, 134, DLZMOD_note({ max: W - 48 }));
  t.drawText(p.own ? "Your own PIN" : "PIN", 24, PIN - 38, DLZMOD_note());
  t.drawText(popup.shown ? p.pin.slice(0, 3) + " " + p.pin.slice(3) : "••• •••", 24, PIN,
    { color: Color.main, font: Font.font(600, "34pt"), align: "left", valign: "middle" });
  t.drawText(p.stopped ? "Too many wrong PINs: tap Show PIN" : p.wait ? "Too many wrong PINs: wait " + p.wait + " s"
    : p.own ? "Stays until you change it" : "A new one after each pairing", 24, PIN + 40,
    DLZMOD_note({ color: p.stopped || p.wait ? Color.red2 : Color.text }));
}

function DLZMOD_randomPin() {
  DLZMOD_netBusy("Making a random PIN…", 30, $FA.lock, DLZMOD_pairBack);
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
// PIN and Devices shows the new PIN (DLZMOD_netResult, quiet)
function DLZMOD_askOwnPin() {
  DLZMOD_pinPad("Your own PIN", (pin) => {
    DLZMOD_netBusy("Setting your PIN…", 30, $FA.lock, DLZMOD_pairBack);
    $NET.cmd("DLZMOD_NET", { op: "pairPin", pin: pin });
  }, DLZMOD_pairBack);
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
      DLZMOD_netBusy("Forgetting all devices…", 30, $FA.lock, DLZMOD_pairBack);
      $NET.cmd("DLZMOD_NET", { op: "pairForget" });
    },
  }, DLZMOD_pairBack, true);
}

