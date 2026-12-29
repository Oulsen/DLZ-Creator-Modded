// Remote Control: other devices control the mixer in a web browser, run by the server mod
// (DLZMOD_pair* in dlzmod-server.js). Off by default; on shows a PIN that pairs one device (then a
// new one shows). The state comes with the Network status (pair: {on, pin, devices, wait, ips}),
// which the server sends only to this screen; nothing of it is a hub key. onOsc: what OSC... opens.
function DLZMOD_pairPanel(parent, x, y, w, onOsc) {
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      this.on = DLZMOD_pairSwitch(this, w);
      this.forget = new E1Button(this, {
        anchors: [24, 310], size: [280, 56], text: "Forget All Devices",
        onPress: () => DLZMOD_confirmPairForget(),
        getState: function () {
          const p = DLZMOD_netState().pair;
          this.enabled = !!(p && p.on);
        },
      });
      DLZMOD_pairPinButtons(this, w);
      this.osc = new E1Button(this, {
        anchors: [316, 310], size: [150, 56], text: "OSC...", onPress: onOsc,
      });
      this.shown = false;
    },
    revealPin: function (on) {
      clearTimeout(this.hideTimer);
      this.shown = !!on;
      if (on) this.hideTimer = setTimeout(() => this.revealPin(false), 30000);
      this.update();
    },
    paint: function (t) {
      return DLZMOD_pairPaint(this, t);
    },
  });
}

// as the SSH switch: the server's state; ON asks first, OFF switches off right away
function DLZMOD_pairSwitch(panel, w) {
  return new Switcher(panel, {
    anchors: [w - 24 - 72, 73], size: [72, 46], margin: 10,
    bgColors: [Color.buttonBg, DLZMOD_accent()], knobMargin: 0,
    getState: function () {
      const p = DLZMOD_netState().pair;
      this.value = !!(p && p.on);
      this.enabled = !!p;
    },
    setVal: function (v) {
      this.value = v;
    },
    onToggleON: () => DLZMOD_confirmPair(),
    onToggleOFF: () => {
      DLZMOD_netBusy("Switching control from other devices off…", 30, $FA.lock);
      $NET.cmd("DLZMOD_NET", { op: "pair", on: false });
    },
  });
}

// Random PIN, Own PIN... and Show PIN, set on the panel in that order
function DLZMOD_pairPinButtons(panel, w) {
  // the owner's own PIN (stays until changed), or back to a random one (new after each pairing)
  panel.random = new E1Button(panel, {
    anchors: [w - 24 - 200 - 12 - 200, 310], size: [200, 56], text: "Random PIN",
    onPress: () => {
      DLZMOD_netBusy("Making a random PIN…", 30, $FA.lock);
      $NET.cmd("DLZMOD_NET", { op: "pairPin" });   // no popup after: the panel shows the new PIN
    },
    getState: function () {
      const p = DLZMOD_netState().pair;
      this.enabled = !!(p && p.on && p.own);
    },
  });
  panel.ownPin = new E1Button(panel, {
    anchors: [w - 24 - 200, 310], size: [200, 56], text: "Own PIN...",
    onPress: () => DLZMOD_askOwnPin(),
    getState: function () {
      const p = DLZMOD_netState().pair;
      this.enabled = !!(p && p.on);
    },
  });
  // the PIN stays hidden (the screen is often on camera) until asked for, then for 30 s. Above
  // Random PIN, same size, centred on the PIN's line
  panel.showPin = new E1Button(panel, {
    anchors: [w - 24 - 200 - 12 - 200, 210], size: [200, 56], text: "Show PIN",
    onPress: () => {
      panel.revealPin(!panel.shown);
      // after too many wrong PINs the server pairs nobody until this (DLZMOD_pairResume)
      const p = DLZMOD_netState().pair;
      if (panel.shown && p && p.stopped) $NET.cmd("DLZMOD_NET", { op: "pairShow" });
    },
    // enabled, never hidden: Mackie's widgets only run getState while visible, so a button that
    // hides itself here stays hidden after the switch goes on [device]
    getState: function () {
      const p = DLZMOD_netState().pair;
      this.enabled = !!(p && p.on);
      this.text = this.parent.shown ? "Hide PIN" : "Show PIN";
    },
  });
}

function DLZMOD_pairPaint(panel, t) {
  DLZMOD_paintPanel(panel, t, "Remote Control", Color.white, Font.font(500, "20pt"));
  const s = DLZMOD_netState(), p = s.pair, max = panel.w - 48;
  DLZMOD_paintRow(t, 24, panel.on.geomCenterY(), "Control from other devices",
    "A computer on the same network, in a web browser", panel.w - 24 - 120);
  const warn = { color: Color.red2, font: Font.font(500, "12pt"), align: "left", valign: "middle", max: max };
  t.drawText("A paired device can change every setting and delete recordings, presets and snapshots.", 24, 140, warn);
  t.drawText("Only on a network you trust: the connection is not encrypted.", 24, 160, warn);
  const grey = { color: "#888888", font: Font.font(500, "14pt"), align: "left", valign: "middle", max: max };
  if (s.remote) return t.drawText("Only on the mixer's own screen", 24, 220, grey);
  if (!p) return t.drawText("…", 24, 220, grey);
  if (!p.on) return t.drawText("Off: only this screen and the mixer's own controls work.", 24, 220, grey);
  const addr = p.ips && p.ips.length ? p.ips.map((ip) => "http://" + ip).join("  or  ")
    : "the address in Settings, About";
  DLZMOD_paintRow(t, 24, 222, "Open in a web browser", addr, panel.w - 24 - 200 - 12 - 200 - 48);
  t.drawText(p.devices === 1 ? "1 device paired" : p.devices ? p.devices + " devices paired" : "No devices paired yet",
    24, 272, grey);
  DLZMOD_pairPinPaint(panel, t, p);
}

// the PIN, hidden unless asked for, its kind, and the wait after wrong PINs
function DLZMOD_pairPinPaint(panel, t, p) {
  t.drawText(p.own ? "Your own PIN" : "PIN", panel.w - 24, 200,
    { color: "#888888", font: Font.font(500, "12pt"), align: "right", valign: "middle" });
  t.drawText(panel.shown ? p.pin.slice(0, 3) + " " + p.pin.slice(3) : "••• •••", panel.w - 24, 238,
    { color: DLZMOD_accent(), font: Font.font(600, "34pt"), align: "right", valign: "middle" });
  t.drawText(p.stopped ? "Too many wrong PINs: tap Show PIN" : p.wait ? "Too many wrong PINs: wait " + p.wait + " s"
    : p.own ? "Stays until you change it" : "A new one after each pairing", panel.w - 24, 276,
    { color: p.stopped || p.wait ? Color.red2 : "#888888", font: Font.font(500, "12pt"), align: "right", valign: "middle" });
}

// turning it on asks first, as SSH does; the switch goes back to the server's state meanwhile
function DLZMOD_confirmPair() {
  const page = DLZMOD_page();
  if (page) page.pair.update();
  new PopupConfirm(app, {
    title: "Control from other devices",
    text: "Computers on this network can control the mixer\nin a web browser after entering the PIN shown here.\nOnly on a network you trust.",
    buttons: [{ text: "Turn on", colors: [Color.deny, Color.red] }, { text: lang.CANCEL }],
    icon: $FA.exclamation,
    func: () => {
      DLZMOD_netBusy("Switching control from other devices on…", 30, $FA.lock);
      $NET.cmd("DLZMOD_NET", { op: "pair", on: true });
    },
  });
}

// on a PIN pad in the layout of Mackie's System Lock (PopupLock: 3 x 4 keys, the digits above as
// underscores), for 6 digits; the server checks it too (not an obvious one). Set: no popup, the
// panel shows the new PIN (DLZMOD_netResult, quiet)
function DLZMOD_askOwnPin() {
  DLZMOD_pinPad("Your own PIN", (pin) => {
    DLZMOD_netBusy("Setting your PIN…", 30, $FA.lock);
    $NET.cmd("DLZMOD_NET", { op: "pairPin", pin: pin });
  });
}

// Mackie's PopupLock layout and behaviour (the back key closes, a 7th digit starts over, the lock
// key works once all digits are in), for n digits and its own action
function DLZMOD_pinPad(title, onDone, n = 6) {
  new PopupWindow(app, {
    w: 350, h: 430, value: "", color: Color.main,
    input: function (d) {
      if (this.value.length >= n) this.value = "";
      this.value += d;
      this.done.enabled = this.value.length === n;
      this.update();
    },
    initWidgets: function () {
      const keys = [];
      for (let i = 0; i < 9; i++) keys.push(["" + (i + 1), () => this.input(i + 1)]);
      keys.push(["", () => this.close(), { paintOverlay: function (t) {
        t.drawText($MI.arrow_back, this.w / 2 | 0, this.h / 2 | 0, { color: Color.white30, font: Font.mi("28px"),
          align: "center", valign: "middle" });
      } }]);
      keys.push(["0", () => this.input(0)]);
      keys.push(["", () => {
        const v = this.value;
        this.close();
        setTimeout(() => onDone(v), 0);   // once the popup has closed
      }, { enabled: false, colors: [Color.confirm, Color.main], paintOverlay: function (t) {
        t.drawText($FA.check, this.w / 2 | 0, this.h / 2 | 0, { color: this.state ? Color.white : Color.main,
          font: Font.fa("28px"), align: "center", valign: "middle" });
      } }]);
      keys.forEach((k, i) => {
        const b = new E1Button(this, Object.assign({
          anchors: [76 * (i % 3 - 1), 72 * (i / 3 | 0) - 60, , , true, true],
          size: [66, 60], text: k[0], font: Font.font(600, "15pt"), textColor: Color.white, onPress: k[1],
        }, k[2] || {}));
        if (i === 11) this.done = b;
      });
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      const c = this.w / 2 | 0, step = 34;
      t.drawText(title, c, 26, { color: "#C2C2C2", font: Font.font(600, "16pt"), align: "center", valign: "middle" });
      t.fRect(Color.bgDark, c - 120, 55, 240, 50, 8);
      t.setParams({ color: this.color, font: Font.font(600, "24pt") });
      (this.value + "_".repeat(n - this.value.length)).split("").forEach((ch, i) => {
        t.drawText(ch, c + step * (i - (n - 1) / 2), 80);
      });
    },
  });
}

// in a browser (Mackie's EXTERNAL: not the mixer's own screen; set before startGUI builds the
// pages, so widgets can be left out when they are made)
function DLZMOD_external() {
  return typeof EXTERNAL !== "undefined" && !!EXTERNAL;
}

// what the server only takes from the screen and the browser still offers (unlocking a locked
// mixer, patch.py) says so instead of acting as if it worked; true: stop there. System Lock, Factory
// Reset and the Network and Remote tabs are not shown in a browser at all
function DLZMOD_screenOnly() {
  if (!DLZMOD_external()) return false;
  showMessage("Only on the mixer's own screen", { title: DLZMOD_tabLabel(), font: Font.font(500, "17pt"), textDY: 32 });
  return true;
}

function DLZMOD_confirmPairForget() {
  const own = !!(DLZMOD_netState().pair || {}).own;
  new PopupConfirm(app, {
    title: "Forget all devices",
    text: own ? "Every paired device is disconnected and needs your PIN again.\nChange the PIN too if others know it."
      : "Every paired device is disconnected and needs the new PIN again.",
    buttons: [{ text: "Forget", colors: [Color.deny, Color.red] }, { text: lang.CANCEL }],
    icon: $FA.lock,
    func: () => {
      DLZMOD_netBusy("Forgetting all devices…", 30, $FA.lock);
      $NET.cmd("DLZMOD_NET", { op: "pairForget" });
    },
  });
}

