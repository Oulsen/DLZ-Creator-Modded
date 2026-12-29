// Pair a Device: a code for a phone's camera, the address and the PIN for a computer. The code holds the
// address and a one-time key the server mod makes (dlzmod-server-paircode.js), never the PIN. Code and PIN stay
// hidden until asked for (the screen is often on camera), and go together: after a pairing, when the server
// ends the code, or with Hide. While it is open the popup tells the server so; without that the code ends.

// popup: the open one, or null. key: of the code on screen, "" while hidden, and rows, its drawing. asked: Show
// was tapped and Hide was not. before: the server's count of pairings when the code was made. paired: one came
// since. drawn: what the popup shows, to draw it again only for a change
var DLZMOD_pairCodeUi = { popup: null, key: "", rows: null, asked: false, before: 0, paired: false, drawn: "" };

const DLZMOD_PAIR_CODE_LAYOUT = { W: 780, H: 440, CODE: 287, TOP: 66, RIGHT: 344 };

// what the code opens in the phone's browser. The IP address, not the .local name: not every phone finds that
// one. The key after a #, which a browser keeps to itself
function DLZMOD_pairCodeText(ip, key) {
  return "http://" + ip + "/dlzmod-pair#" + key;
}

function DLZMOD_pairCodePopup() {
  const { W, H } = DLZMOD_PAIR_CODE_LAYOUT, ui = DLZMOD_pairCodeUi;
  if (ui.popup) return;
  Object.assign(ui, { key: "", rows: null, asked: false, paired: false, drawn: "" });
  const timer = setInterval(() => DLZMOD_pairCodePoll(), 2000);
  ui.popup = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup,
    initWidgets: function () {
      DLZMOD_pairCodeButtons(this);
    },
    // a tap outside ends here too, without close() (as the Wi-Fi list)
    onDestroy: function () {
      clearInterval(timer);
      Object.assign(ui, { popup: null, key: "", rows: null });
      $NET.cmd("DLZMOD_NET", { op: "pairCode", show: false });
      PopupWindow.prototype.onDestroy.call(this);
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_pairCodePaint(t);
    },
  });
  DLZMOD_pairCodePoll();
}

// the Show and Hide button; the code itself comes with the server's answer
function DLZMOD_pairCodeShow(on) {
  Object.assign(DLZMOD_pairCodeUi, { key: "", rows: null, asked: on, paired: false, drawn: "" });
  $NET.cmd("DLZMOD_NET", { op: "pairCode", show: on });
  DLZMOD_pairCodeUi.popup.update();
}

// nothing while the mixer sleeps: the server then ends the code
function DLZMOD_pairCodePoll() {
  if (!Data.get("dlzmod.sleep")) $NET.cmd("DLZMOD_NET", { op: "status", only: "pair", code: true });
}

function DLZMOD_pairCodeButtons(popup) {
  const { CODE } = DLZMOD_PAIR_CODE_LAYOUT, ui = DLZMOD_pairCodeUi;
  popup.showCode = DLZMOD_button(popup, {
    anchors: [24, null, null, 18], size: [CODE, 56], text: "Show Code and PIN",
    onPress: () => DLZMOD_pairCodeShow(!ui.key),
    getState: function () {
      const p = DLZMOD_netState().pair;
      this.enabled = !!(p && p.on && p.ips && p.ips.length);
      this.text = ui.key ? "Hide" : "Show Code and PIN";
    },
  });
  DLZMOD_button(popup, {
    anchors: [null, null, 24, 18], size: [200, 56], text: "Close", onPress: () => popup.close(),
  });
}

// each answer of the server (DLZMOD_setNetState). s.key: the code just asked for
function DLZMOD_pairCodeAnswer(s) {
  const ui = DLZMOD_pairCodeUi, p = s && s.pair;
  if (!ui.popup || !p) return;
  if (s.key && ui.asked) Object.assign(ui, { key: s.key, before: p.pairings });
  else if (ui.key && !p.code) Object.assign(ui, { key: "", asked: false, paired: p.pairings > ui.before });
  const now = JSON.stringify([ui.key, ui.paired, p]);
  if (now === ui.drawn) return;
  ui.drawn = now;
  ui.rows = ui.key && p.ips.length ? DLZMOD_qrRows(DLZMOD_pairCodeText(p.ips[0], ui.key)) : null;
  ui.popup.update();
}

function DLZMOD_pairCodePaint(t) {
  const { W, CODE, TOP, RIGHT } = DLZMOD_PAIR_CODE_LAYOUT, ui = DLZMOD_pairCodeUi, p = DLZMOD_netState().pair;
  const mid = 24 + CODE / 2 | 0;
  t.drawText("Pair a Device", W / 2 | 0, 36, { color: Color.white, font: Font.font(600, "18pt"), align: "center",
    valign: "middle" });
  if (!p) return;
  if (!p.on || !p.ips.length) {
    const lines = !p.on ? ["Remote Control is off"]
      : ["The mixer is not on a network", "Connect a network cable or Wi-Fi first"];
    return lines.forEach((line, i) => t.drawText(line, W / 2 | 0, 190 + i * 34,
      DLZMOD_note({ color: i ? Color.text : Color.white, font: Font.font(500, "16pt"), align: "center" })));
  }
  if (ui.rows) {
    DLZMOD_qrPaint(t, ui.rows, 24, TOP, CODE);
  } else {
    t.fRect(Color.bgDark, 24, TOP, CODE, CODE, 8);
    if (ui.paired) {
      t.drawText($FA.check, mid, TOP + 110, { color: Color.main, font: Font.fa("64px"), align: "center",
        valign: "middle" });
    }
    t.drawText(ui.paired ? "Paired" : "Code hidden", mid, TOP + (ui.paired ? 184 : 143),
      DLZMOD_note({ color: ui.paired ? Color.white : Color.text, font: Font.font(500, "16pt"), align: "center" }));
  }
  DLZMOD_pairCodeSteps(t, p, W - 24 - RIGHT);
}

// beside the code: what to do on a phone, and the address and the PIN for a computer
function DLZMOD_pairCodeSteps(t, p, max) {
  const { TOP, RIGHT } = DLZMOD_PAIR_CODE_LAYOUT, name = DLZMOD_netState().name;
  DLZMOD_paintRow(t, RIGHT, TOP + 24, "On a Phone", "Scan the code with the camera", max);
  t.fRect(Color.menuSeparator, RIGHT, TOP + 62, max, 1);
  DLZMOD_paintRow(t, RIGHT, TOP + 98, "On a Computer", "Open this address in a web browser, then enter the PIN", max);
  t.drawText(p.ips[0], RIGHT, TOP + 146, { color: Color.white, font: Font.font(500, "24pt"), align: "left",
    valign: "middle", max: max });
  const others = p.ips.slice(1).concat(name ? name + ".local" : []);
  if (others.length) t.drawText("or " + others.join("  or  "), RIGHT, TOP + 178, DLZMOD_note({ max: max }));
  t.drawText(DLZMOD_pairCodeUi.key ? p.pin.slice(0, 3) + " " + p.pin.slice(3) : "••• •••", RIGHT, TOP + 228,
    { color: DLZMOD_accent(), font: Font.font(600, "34pt"), align: "left", valign: "middle" });
  const [text, look] = p.stopped ? ["Too many wrong PINs: tap Show Code and PIN", true]
    : p.wait ? ["Too many wrong PINs: wait " + p.wait + " s", true]
    : ["The device must be on the same network as the mixer", false];
  t.drawText(text, RIGHT, TOP + 274, DLZMOD_note({ color: look ? Color.red2 : Color.text, max: max }));
}
