// Sleep mode, Button Brightness and Sleep After.

// the screen's touches (DLZMOD_sleepTouch): whether the last press went on, and when (ms) the last
// wake and the last idle-timer touch went to the server (undefined: never)
var DLZMOD_sleepTouchState = { down: false, woke: undefined, sent: undefined };

// Sleep mode (dlzmod-server.js, DLZMOD_sleepSet): screen and LEDs off, the sound running; dlzmod.sleep
// is the server's word on it. True drops the touch. Asleep, a touch would press what nobody sees: it
// is dropped, and a press asks the server to wake the mixer (at most once a second; the way back when
// the buttons and knobs hang). A release still goes through, so nothing stays held under a finger.
// Awake, the server hears of a touch at most every 10 s, for its idle timer (DLZMOD_SLEEP_TOUCH_MS)
function DLZMOD_sleepTouch(msg) {
  const kind = String(msg).split("_")[0], s = DLZMOD_sleepTouchState;
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  // a move or release goes on only after a press that went on (a touch held when the mixer fell asleep
  // ends); one whose press was dropped (asleep, or a touch that began asleep and goes on awake) is
  // dropped too
  if (kind === "UP") {
    const held = !!s.down;
    s.down = false;
    return !held;
  }
  if (Data.get("dlzmod.sleep")) {
    if (kind === "DOWN" && (s.woke === undefined || Math.abs(now - s.woke) >= 1000)) {
      s.woke = now;
      $NET.cmd("DLZMOD_SLEEP", { wake: 1 });
    }
    return true;
  }
  if (kind === "MOVE") return !s.down;
  if (kind === "DOWN") {
    s.down = true;
    if (s.sent === undefined || Math.abs(now - s.sent) >= 10000) {
      s.sent = now;
      $NET.cmd("DLZMOD_SLEEP", { touch: 1 });
    }
  }
  return false;
}

// the pad editor's seventh Control mode (patch.py): its name, icon (Font Awesome's moon, in the
// mixer's fa-solid font) and text, and the seven buttons' places: stock's six are 96 wide, 98 apart,
// centred; seven of those would not fit the 590 px page
function DLZMOD_sleepLabel() {
  return "Sleep";
}

function DLZMOD_sleepIcon() {
  return "";
}

function DLZMOD_padModeW() {
  return 80;
}

function DLZMOD_padModeX(n) {
  return 82 * (n - 3) | 0;
}

// the pad editor (Mackie's PagePadEdit): its Pad Behavior row (Toggle / Hold) hidden for a Control pad
// set to Sleep, shown again for the other Control modes. The row's label follows its first button
function DLZMOD_sleepBehavior(page) {
  try {
    const p = page.getPrefix();
    if (Data.get(p + "mode") !== E_PAD_MODE.CONTROL) return;
    const sleep = Data.get(p + "ctrl.mode") === "sleep";
    page.bBehavior.forEach((b) => (sleep ? b.hide() : b.show()));
    page.update();
  } catch (e) {
    console.error("dlzmod: sleep:", e.message);
  }
}

function DLZMOD_sleepPadText() {
  return "Press to put the mixer to sleep: the screen and the lights go off, the sound keeps running. " +
    "This pad glows dimly while it sleeps. Any button, pad, knob, fader or a tap on the screen wakes it.";
}

// the brightness panel's rows (stock: three sliders from 65, 125 apart, in a panel 390 high): the
// three stock sliders and Button Brightness (n = 3) 62 apart from 52, then the Sleep After row (n = 4:
// its control's top), with room for a line under it (DLZMOD_sleepMark)
function DLZMOD_brightRow(n) {
  return n < 4 ? 52 + 62 * n : 52 + 62 * 3 + 68;
}

// Button Brightness (dlzmod.button, 0..1: the LEDs' own level, 0 off; the server sends it,
// DLZMOD_buttonLevel there) under Mackie's three sliders, in their style. x: the sliders' margin
function DLZMOD_buttonRow(page, x) {
  DLZMOD_initKeys();
  page.dlzmodButton = new E1HSlider(page, { anchors: [x, DLZMOD_brightRow(3), x, null], color: Color.knobs[3],
    marks: Util.range(0, 1, 0.25), label: "Home, REC, AUTOMIX Brightness", key: "dlzmod.button" });
}

// Settings' knob panel (patch.py): Mackie's three brightness knobs, and the fourth, unused there, on
// Button Brightness in their style, through the stand-in (DLZMOD_knobs)
function DLZMOD_brightKnobs(list) {
  if (!Array.isArray(list) || list.length !== 3) return list;
  DLZMOD_initKeys();
  const key = "dlzmod.button";
  return DLZMOD_knobs(list.concat([{ title: () => lang.BRIGHTNESS, subTitle: () => "Home, REC",
    valueText: (v) => $F.toText($F.VtoPERCENT(v), 0, "%"), value: () => Data.get(key), keys: [key],
    color: () => Color.knobs[3], control: { key, color: Color.knobs[3] }, stepKey: key }]));
}

// Settings, System, the brightness panel (patch.py): Sleep After (dlzmod.sleepAfter, minutes, Off by
// default: asleep, the mute lights are dark too) and Sleep Now, under the sliders. x: the sliders'
// margin. In a browser Sleep Now is Wake Up while the mixer sleeps, however it fell asleep; the mixer's
// own screen is dark then, and any press on it wakes (DLZMOD_sleepTouch)
function DLZMOD_sleepRow(page, x) {
  DLZMOD_initKeys();
  const items = DLZMOD_sleepAfterItems(), y = DLZMOD_brightRow(4);
  page.dlzmodSleep = DLZMOD_switchBox(page, x, y, 46, "dlzmod.sleepAfter", items.map((i) => i[0]), 44, "13pt");
  page.dlzmodSleep.label = "Sleep After (minutes)";
  // the key holds the minutes, not the choice's place (SwitchBox's values)
  page.dlzmodSleep.values = items.map((i) => i[1]);
  const browser = DLZMOD_external(), asleep = () => browser && !!Data.get("dlzmod.sleep");
  const now = page.dlzmodSleepNow = new E1Button(page, {
    anchors: [null, y, x, null], w: 108, h: 46, text: "Sleep Now", textColor: Color.white,
    colors: [Color.buttonBg, DLZMOD_accent()], textColorON: "#000000",
    textStyle: { font: Font.font(500, "13pt") },
    getState: function () {
      this.text = asleep() ? "Wake Up" : "Sleep Now";
    },
    onPress: () => $NET.cmd("DLZMOD_SLEEP", asleep() ? { wake: 1 } : { sleep: 1 }),
  });
  if (browser && now.regKey) now.regKey("dlzmod.sleep");   // a method of Mackie's: not a parameter
}

// the choices: label, minutes
function DLZMOD_sleepAfterItems() {
  return [["Off", 0], ["10", 10], ["15", 15], ["30", 30], ["60", 60]];
}

// the mod's mark at the labels of Button Brightness and Sleep After, and what shows a recording while asleep
function DLZMOD_sleepMark(t, page) {
  if (page.dlzmodSleep) {
    t.drawText("Asleep while recording: the top knob flashes red", 27, page.dlzmodSleep.y + 46 + 18, DLZMOD_note());
  }
  for (const w of [page.dlzmodButton, page.dlzmodSleep]) if (w) DLZMOD_stockMark(t, { geomCenterY: () => w.y - 12 });
}

