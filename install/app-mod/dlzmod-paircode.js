// The Web Browser popup, which pairs a device: a code for a phone's camera, or, with Use a PIN Instead, the address and
// the PIN for a computer.
// The code holds the address and a one-time key the server mod makes (dlzmod-server-paircode.js), never the PIN,
// and the two are never on the screen together. Opening it asks for the code; a pairing, the server or any way
// out ends it. While it is open the popup tells the server so; without that the code ends.
// The browser of a paired device that may pair others has it as Pair a Device, with the code alone: no PIN, and the
// mixer's address as that browser itself uses it (dlzmod-server-devices.js).

// popup: the open one, or null. pin: it shows the address and the PIN, not the code. key: of the code on screen,
// "" without one, and rows, its drawing. asked: a code was asked for. over: it ended unused. shown: the PIN is
// readable, until hideTimer. refused: why a device gets no code. before: the server's count of pairings when the
// code or the PIN came up. paired: one came since. drawn: what the popup shows, to draw it again only for a change
var DLZMOD_pairCodeUi = { popup: null, pin: false, key: "", rows: null, asked: false, over: false, shown: false,
  hideTimer: null, refused: "", before: 0, paired: false, drawn: "" };

// left the square with the code or the PIN, CODE wide; right, from RIGHT on, what to do with it; at CHANGE what
// changes the PIN
const DLZMOD_PAIR_CODE_LAYOUT = { W: 780, H: 440, CODE: 287, TOP: 66, RIGHT: 344, CHANGE: 230 };

// what the code opens in the phone's browser. The IP address, not the .local name: not every phone finds that
// one. The key after a #, which a browser keeps to itself
function DLZMOD_pairCodeText(ip, key) {
  return "http://" + ip + "/dlzmod-pair#" + key;
}

function DLZMOD_pairCodeReady(p) {
  return !!(p && p.on && p.ips && p.ips.length);
}

// pin: with the PIN on it, else with a code
function DLZMOD_pairCodePopup(pin = false) {
  const { W, H } = DLZMOD_PAIR_CODE_LAYOUT, ui = DLZMOD_pairCodeUi;
  if (ui.popup) return;
  DLZMOD_pairCodeHide();
  Object.assign(ui, { pin: false, asked: false });
  const timer = setInterval(() => DLZMOD_pairCodePoll(), 2000);
  ui.popup = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup,
    initWidgets: function () {
      DLZMOD_pairCodeButtons(this);
    },
    // a tap outside ends here too, without close() (as the Wi-Fi list)
    onDestroy: function () {
      clearInterval(timer);
      DLZMOD_pairCodeHide();
      ui.popup = null;
      $NET.cmd("DLZMOD_NET", { op: "pairCode", show: false, closed: true });
      PopupWindow.prototype.onDestroy.call(this);
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_pairCodePaint(t);
    },
  });
  DLZMOD_pairCodeView();
  const p = DLZMOD_pairInfo();
  if (pin && p && p.on) DLZMOD_pairCodePin(true);
  else if (!DLZMOD_pairCodeReady(p)) DLZMOD_pairCodePoll();
  else DLZMOD_pairCodeAsk();
}

// after Paired Devices, which is opened from here: with a new code. Not while the mixer sleeps, for nobody to see
function DLZMOD_pairCodeBack() {
  DLZMOD_backTo("network", () => Data.get("dlzmod.sleep") || DLZMOD_pairCodePopup());
}

// what changes the PIN is there only beside the PIN. From outside the buttons: Mackie's widgets ask getState only
// while visible
function DLZMOD_pairCodeView() {
  const { popup, pin } = DLZMOD_pairCodeUi;
  for (const b of [popup.random, popup.ownPin]) if (b) b.setVisible(pin);
}

// neither code nor PIN on the screen
function DLZMOD_pairCodeHide() {
  clearTimeout(DLZMOD_pairCodeUi.hideTimer);
  Object.assign(DLZMOD_pairCodeUi, { key: "", rows: null, over: false, shown: false, refused: "", paired: false,
    drawn: "" });
}

// a new code; it comes with the server's answer
function DLZMOD_pairCodeAsk() {
  DLZMOD_pairCodeHide();
  Object.assign(DLZMOD_pairCodeUi, { pin: false, asked: true });
  $NET.cmd("DLZMOD_NET", { op: "pairCode", show: true });
  DLZMOD_pairCodeView();
  DLZMOD_pairCodeUi.popup.update();
}

// the address and the PIN, readable for 30 s (the screen is often on camera). The code ends first
function DLZMOD_pairCodePin(shown) {
  const ui = DLZMOD_pairCodeUi, p = DLZMOD_pairInfo();
  if (ui.asked) $NET.cmd("DLZMOD_NET", { op: "pairCode", show: false });
  DLZMOD_pairCodeHide();
  Object.assign(ui, { pin: true, asked: false, shown: shown, before: p ? p.pairings : 0 });
  if (shown) ui.hideTimer = setTimeout(() => DLZMOD_pairCodePin(false), 30000);
  // after too many wrong PINs the server pairs nobody until this (DLZMOD_pairResume)
  if (shown && p && p.stopped) $NET.cmd("DLZMOD_NET", { op: "pairShow" });
  DLZMOD_pairCodeView();
  ui.popup.update();
}

// nothing from the mixer's own screen while the mixer sleeps: the server then ends the code
function DLZMOD_pairCodePoll() {
  if (!DLZMOD_external() && Data.get("dlzmod.sleep")) return;
  $NET.cmd("DLZMOD_NET", { op: "status", only: "pair", code: true });
}

// under the square a new code, or the PIN shown and hidden; right the other way to pair, and for the PIN what
// changes it: a random one (new after each pairing), the owner's own (stays until changed), also without a network;
// then what is already paired, in its own popup. A browser has the code alone
function DLZMOD_pairCodeButtons(popup) {
  const { W, CODE, TOP, RIGHT, CHANGE } = DLZMOD_PAIR_CODE_LAYOUT, ui = DLZMOD_pairCodeUi;
  const half = (W - 24 - RIGHT - 12) / 2;
  const button = (name, place, size, press, text, on) => (popup[name] = DLZMOD_button(popup, {
    anchors: place, size: size, text: text(), onPress: press,
    getState: function () {
      this.enabled = on(DLZMOD_pairInfo());
      this.text = text();
    },
  }));
  button("again", [24, null, null, 18], [CODE, 56], () => (ui.pin ? DLZMOD_pairCodePin(!ui.shown) : DLZMOD_pairCodeAsk()),
    () => (!ui.pin ? DLZMOD_pairCodeAgain() : ui.shown ? "Hide PIN" : "Show PIN"),
    (p) => (ui.pin ? !!(p && p.on) : DLZMOD_pairCodeReady(p)));
  DLZMOD_button(popup, {
    anchors: [null, null, 24, 18], size: [168, 56], text: "Close", onPress: () => popup.close(),
  });
  if (DLZMOD_external()) return;
  const then = (step) => () => {
    popup.close();
    setTimeout(step, 0);   // once this one has closed
  };
  button("random", [RIGHT, CHANGE], [half, 56], then(DLZMOD_randomPin), () => "Random PIN", (p) => !!(p && p.on && p.own));
  button("ownPin", [RIGHT + half + 12, CHANGE], [half, 56], then(DLZMOD_askOwnPin), () => "Own PIN",
    (p) => !!(p && p.on));
  button("other", [RIGHT, TOP + CODE - 56], [W - 24 - RIGHT, 56],
    () => (ui.pin ? DLZMOD_pairCodeAsk() : DLZMOD_pairCodePin(true)),
    () => (ui.pin ? "Scan a Code Instead" : "Use a PIN Instead"),
    (p) => (ui.pin ? DLZMOD_pairCodeReady(p) : !!(p && p.on)));
  button("devices", [RIGHT, null, null, 18], [232, 56], then(DLZMOD_devicesPopup), () => "Paired Devices",
    (p) => !!(p && p.on));
}

// the button that asks for a code: another one while there is one, or while it comes
function DLZMOD_pairCodeAgain() {
  const ui = DLZMOD_pairCodeUi;
  return ui.asked && !ui.paired && !ui.over && !ui.refused ? "New Code" : "Pair a Device";
}

// each answer of the server (DLZMOD_setNetState). s.key: the code just asked for; s.refused: why there is none;
// no s.pair: this browser may not pair others any more
function DLZMOD_pairCodeAnswer(s) {
  const ui = DLZMOD_pairCodeUi, p = s && s.pair;
  if (!ui.popup || !(p || (s && s.remote))) return;
  // the network came up only now
  if (!ui.pin && !ui.asked && DLZMOD_pairCodeReady(p)) return DLZMOD_pairCodeAsk();
  if (s.refused || !p) DLZMOD_pairCodeRefused(s.refused || "");
  else if (s.key && ui.asked) Object.assign(ui, { key: s.key, before: p.pairings });
  else DLZMOD_pairCodeEnded(p);
  DLZMOD_pairCodeDraw(p);
}

// only for a change
function DLZMOD_pairCodeDraw(p) {
  const ui = DLZMOD_pairCodeUi, now = JSON.stringify([ui.key, ui.paired, ui.over, ui.refused, p]);
  if (now === ui.drawn) return;
  ui.drawn = now;
  ui.rows = ui.key && DLZMOD_pairCodeReady(p) ? DLZMOD_qrRows(DLZMOD_pairCodeText(p.ips[0], ui.key)) : null;
  ui.popup.update();
}

function DLZMOD_pairCodeRefused(why) {
  DLZMOD_pairCodeHide();
  DLZMOD_pairCodeUi.refused = why;
}

// after a pairing the code or the PIN goes, after its time the code
function DLZMOD_pairCodeEnded(p) {
  const ui = DLZMOD_pairCodeUi, paired = p.pairings > ui.before;
  if (!(ui.key && !p.code) && !(ui.shown && paired)) return;
  DLZMOD_pairCodeHide();
  Object.assign(ui, { paired: paired, over: !paired });
}

// ---- drawing

function DLZMOD_pairCodePaint(t) {
  const { W } = DLZMOD_PAIR_CODE_LAYOUT, ui = DLZMOD_pairCodeUi, p = DLZMOD_pairInfo();
  t.drawText(DLZMOD_external() ? "Pair a Device" : "Web Browser", W / 2 | 0, 36,
    { color: Color.white, font: Font.font(600, "18pt"), align: "center", valign: "middle" });
  if (!p && !DLZMOD_external()) return;
  if (!DLZMOD_pairCodeReady(p) && !(ui.pin && p && p.on)) {
    const lines = !p ? ["This device may not pair others", "The mixer's own screen can allow it"]
      : !p.on ? ["Remote Control is off"]
      : ["The mixer is not on a network", "Connect a network cable or Wi-Fi first"];
    return lines.forEach((line, i) => t.drawText(line, W / 2 | 0, 190 + i * 34,
      DLZMOD_note({ color: i ? Color.text : Color.white, font: Font.font(500, "16pt"), align: "center" })));
  }
  DLZMOD_pairCodeSquare(t, p);
  if (ui.pin) DLZMOD_pairCodePinSteps(t, p);
  else DLZMOD_pairCodeSteps(t);
  const held = DLZMOD_pairCodeHeld(p, ui.pin);
  if (held) DLZMOD_pairCodeLine(t, ui.pin ? 212 : 252, held, { color: Color.red2 });
}

// why nobody can pair now, with the code neither
function DLZMOD_pairCodeHeld(p, pin) {
  if (p.full) return "16 devices are paired. Forget one first.";
  if (p.stopped) return "Too many wrong PINs: tap " + (pin ? "Show PIN" : DLZMOD_pairCodeAgain());
  return p.wait ? "Too many wrong PINs: wait " + p.wait + " s" : "";
}

// a line of the right side, y from the popup's top
function DLZMOD_pairCodeLine(t, y, text, more) {
  const { W, RIGHT } = DLZMOD_PAIR_CODE_LAYOUT;
  t.drawText(text, RIGHT, y, DLZMOD_note(Object.assign({ max: W - 24 - RIGHT }, more)));
}

// the code, the PIN, or what became of them
function DLZMOD_pairCodeSquare(t, p) {
  const { CODE, TOP } = DLZMOD_PAIR_CODE_LAYOUT, ui = DLZMOD_pairCodeUi, mid = 24 + CODE / 2 | 0;
  if (ui.rows) return DLZMOD_qrPaint(t, ui.rows, 24, TOP, CODE);
  t.fRect(Color.bgDark, 24, TOP, CODE, CODE, 8);
  const line = (dy, text, more) => t.drawText(text, mid, TOP + dy, DLZMOD_note(Object.assign({ align: "center",
    max: CODE - 16 }, more)));
  if (ui.paired) {
    t.drawText($FA.check, mid, TOP + 110, { color: Color.main, font: Font.fa("64px"), align: "center",
      valign: "middle" });
    return line(184, "Paired", { color: Color.white, font: Font.font(500, "16pt") });
  }
  if (ui.refused) {
    return ui.refused.split("\n").forEach((text, i) => line(130 + i * 26, text, i ? {} : { color: Color.white }));
  }
  if (!ui.pin) return line(143, ui.over ? "This code has ended" : "…", { font: Font.font(500, "16pt") });
  line(84, p.own ? "Your own PIN" : "PIN", { font: Font.font(500, "16pt") });
  line(143, ui.shown ? p.pin.slice(0, 3) + " " + p.pin.slice(3) : "••• •••",
    { color: Color.main, font: Font.font(600, "40pt") });
  line(202, p.own ? "Stays until you change it" : "A new one after each pairing");
}

function DLZMOD_pairCodeSteps(t) {
  DLZMOD_pairCodeLine(t, 88, "Pair a Device", { color: Color.white, font: Font.font(500, "18pt") });
  ["Scan the code with your phone's camera.", "The phone must be on the same network as the mixer.",
    "The code works once, for 3 minutes."].forEach((line, i) => DLZMOD_pairCodeLine(t, 124 + i * 24, line));
}

function DLZMOD_pairCodePinSteps(t, p) {
  const step = { color: Color.white, font: Font.font(500, "16pt") }, name = DLZMOD_netState().name;
  if (!DLZMOD_pairCodeReady(p)) {
    DLZMOD_pairCodeLine(t, 80, "The mixer is not on a network", step);
    return DLZMOD_pairCodeLine(t, 114, "Connect a network cable or Wi-Fi first");
  }
  DLZMOD_pairCodeLine(t, 80, "Open this address in a web browser", step);
  DLZMOD_pairCodeLine(t, 114, p.ips[0], { color: Color.white, font: Font.font(500, "24pt") });
  const others = p.ips.slice(1).concat(name ? name + ".local" : []);
  if (others.length) DLZMOD_pairCodeLine(t, 146, "or " + others.join("  or  "));
  DLZMOD_pairCodeLine(t, 182, "Then enter the PIN", step);
}
