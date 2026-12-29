// The welcome after a fresh install, once and only on the mixer's own screen: the time zone, the yellow mark, and
// the list What the Mod Adds, which the Modded tab opens too. The server knows whether it is due (DLZMOD_welcomeDue
// in dlzmod-server-welcome.js) and hears when it was closed.

const DLZMOD_WELCOME_LOOK_MS = 2000;
// say: it still has to be shown, or is open; seen: the server was told, so it is only back from the time zones or
// the list; hiding: it gives way and nobody closed it; zoned, listed: these two buttons were pressed; list: the open
// list; timer: the next look
var DLZMOD_welcomeState = {
  say: false, seen: false, hiding: false, zoned: false, listed: false, list: null, timer: null, hooked: false,
};

// From the server, when the screen has loaded after a fresh install. Not at once: the questions and messages of this
// start come first
function DLZMOD_welcome() {
  const s = DLZMOD_welcomeState;
  if (DLZMOD_external() || s.say || s.seen) return;
  s.say = true;
  if (!s.hooked) {
    s.hooked = true;
    for (const k of ["recState", "lock"]) Data.regWidget(k, () => DLZMOD_welcomeOwn() && DLZMOD_welcomeLook());
  }
  $NET.cmd("DLZMOD_TIME", { op: "status" });
  s.timer = setTimeout(DLZMOD_welcomeLook, DLZMOD_WELCOME_LOOK_MS);
}

// the open welcome, or undefined
function DLZMOD_welcomeOwn() {
  return typeof app !== "undefined" && app && app.mWidgets ? app.mWidgets.find((w) => w.DLZMOD_welcome) : undefined;
}

// As the crash message (a recording, the lock, sleep, Mackie's setup, a failing card), and after that one:
// its timer runs while it has something to tell
function DLZMOD_welcomeMayOpen() {
  return DLZMOD_crashMayOpen() && DLZMOD_crashState.timer === null;
}

// Shows it once nothing is in the way, and takes it away for what goes first: then it comes back later, but not
// when it was closed before. A failure: no welcome
function DLZMOD_welcomeLook() {
  const s = DLZMOD_welcomeState;
  clearTimeout(s.timer);
  s.timer = null;
  if (!s.say) return;
  try {
    const own = DLZMOD_welcomeOwn();
    if (!DLZMOD_welcomeMayOpen()) {
      if (own) DLZMOD_welcomeHide(own);
      s.say = !s.seen;
    } else if (!own || !app.overlayBgColor) {   // the dimming is gone: so is its picture, with a popup that was on top
      DLZMOD_popupKeep("DLZMOD_welcome", DLZMOD_welcomePopup);
    }
  } catch (e) {
    s.say = false;
    console.error("dlzmod: the welcome cannot be shown:", e.message);
  }
  if (s.say) s.timer = setTimeout(DLZMOD_welcomeLook, DLZMOD_WELCOME_LOOK_MS);
}

function DLZMOD_welcomeHide(own) {
  const s = DLZMOD_welcomeState;
  s.hiding = true;
  try {
    own.destroy();
  } finally {
    s.hiding = false;
  }
}

// Closed, whichever way (a button, Home): the server is told once, and it does not come at the next start
function DLZMOD_welcomeClosed() {
  const s = DLZMOD_welcomeState;
  if (s.hiding) return;
  s.say = false;
  if (!s.seen) $NET.cmd("DLZMOD_WELCOME_SEEN");
  s.seen = true;
}

// back from the time zones or the list: only when nothing is in the way right now
function DLZMOD_welcomeBack() {
  setTimeout(() => {
    if (!DLZMOD_welcomeMayOpen() || app.mWidgets.length) return;
    DLZMOD_welcomeState.say = true;
    DLZMOD_welcomeLook();
  }, 0);
}

function DLZMOD_welcomeZone() {
  DLZMOD_welcomeState.zoned = true;
  DLZMOD_zonePicker(DLZMOD_welcomeBack);
}

function DLZMOD_welcomeList() {
  DLZMOD_welcomeState.listed = true;
  DLZMOD_addsList(DLZMOD_welcomeBack);
}

function DLZMOD_welcomePopup() {
  const s = DLZMOD_welcomeState;
  const next = !s.zoned ? 0 : !s.listed ? 1 : 2;   // the green one
  const button = (i, label, after) => DLZMOD_popupButton(label, i === next ? "go" : "", function () {
    if (!app.overlayBgColor) return this.parent.onShow();   // tapped while its picture was gone: drawn again
    this.parent.destroy();   // before what comes next: closing it wipes a popup opened on top
    if (after) after();
  });
  showMessage("", {
    DLZMOD_welcome: true, autoCloseModal: false, title: "Welcome to DLZ Creator Modded", w: 760, h: 380,
    buttonWidth: 222,
    paintCustom: DLZMOD_welcomePaint,
    onDestroy: function () {
      PopupWindow.prototype.onDestroy.call(this);
      DLZMOD_welcomeClosed();
    },
    buttons: [button(0, "Time Zone...", DLZMOD_welcomeZone), button(1, "What the Mod Adds", DLZMOD_welcomeList),
      button(2, "Close")],
  });
}

function DLZMOD_welcomePaint(t) {
  const X = 50, max = this.w - 2 * X, z = DLZMOD_timeState(), name = DLZMOD_zoneName(z.zone);
  const head = { color: Color.white, font: Font.font(500, "18pt"), align: "left", valign: "middle", max: max };
  const sub = DLZMOD_note({ font: Font.font(500, "14pt"), max: max });
  t.drawText("Time Zone: " + (name || "…") + (z.offset && z.offset !== name ? ", " + z.offset : ""), X, 104, head);
  t.drawText("Your recordings get this time.", X, 136, sub);
  t.drawText("What the Mod Adds", X, 202, head);
  DLZMOD_yellowMarkLine(t, X, 234, sub);
}

// what the yellow mark means, with the mark itself in front
function DLZMOD_yellowMarkLine(t, x, y, style) {
  t.fRect(DLZMOD_yellow(), x, y - 10, 3, 18);
  t.drawText("The yellow mark means: added by the mod.", x + 12, y, style);
}

// a new status of the clock (DLZMOD_setTimeState): the zone in the open welcome
function DLZMOD_welcomeTime() {
  const own = DLZMOD_welcomeOwn();
  if (own) own.update();
}

// The answer to a new time zone (DLZMOD_timeResult) while the welcome is open. true: no message needed, the welcome
// shows the new zone. A failure has its message, and the welcome comes back after it
function DLZMOD_welcomeTook(r) {
  const own = DLZMOD_welcomeOwn();
  if (!own || r.ok) return !!own;
  DLZMOD_welcomeHide(own);
  return false;
}

// What the Mod Adds: a page per subject, [what, where to find it] (the names on the screen, notes/mod.md, "Welcome").
// At most DLZMOD_ADDS_ROWS a page
const DLZMOD_ADDS_ROWS = 8;
function DLZMOD_addsPages() {
  const controls = DLZMOD_ctlTabLabel(), one = LITE_MODE ? "knob" : "fader";
  return [
    ["Network and Settings", [
      ["Time zone and clock, for recording times", "Settings, Network / Time"],
      ["Control from a phone or computer", "Settings, Network / Time, Remote Control"],
      ["Control from apps such as TouchOSC", "Settings, Network / Time, OSC"],
      ["Wi-Fi with a USB Wi-Fi stick", "Settings, Network / Time"],
      ["Your own Bluetooth name", "Settings, Bluetooth / Disk"],
      ["Save the mixer's settings and load them back", "Settings, Modded"],
      ["Updates, and back to the version before", "Settings, Modded"],
    ]],
    ["Recordings and Pads", [
      ["Date and time in recording names", "Settings, Recording / Routing"],
      ["Size, date and time of each recording", "Media"],
      ["Ducking: which mics, which channels, how much", "Pads, a Control pad, Ducking"],
      ["Your own fade times", "Pads, a Control pad, Fade"],
      ["A pad that puts the mixer to sleep", "Pads, a Control pad, Sleep"],
      ["A real robot voice", "Pads, an Effect pad, Voice FX, Robot"],
      ["White, deep blue and deep purple pads", "Pads, a pad, Color"],
    ]],
    ["Channels and Sound", [
      ["Any stereo source on any stereo channel", "Channel, Setup, Channel Source"],
      ["Two mics as one stereo pair", "Channel, Setup, Link Mic"],
      ["A limiter for the main out", "Channel, LR, Limiter"],
      ["A noise gate for the main out", "Channel, LR, Gate"],
      ["A fourth EQ band, and the sound behind the curve", "Channel, EQ"],
      ["More channel icons, with a search", "Channel, the icon, More..."],
      ["Every headphone mix to the computer", "The headphone's page, Send to"],
      ["Choose which headphones hear solo", "The headphone's page, Hear Solo"],
    ]],
    ["Screen and " + controls, [
      ["Meters before or after the fader, with marks", "Settings, Display"],
      ["High contrast and your own colors", "Settings, Display"],
      ["More room without the header", "Settings, Display"],
      ["What each " + one + " controls", "Settings, " + controls],
      ["Screen and lights off, now or after a while", "Settings, System"],
      ["Home, REC and AUTOMIX buttons dimmer", "Settings, System"],
    ]],
  ];
}

// The list: back is called when it ends, whichever way (the welcome's way back; the Modded tab has none)
function DLZMOD_addsList(back) {
  const s = DLZMOD_welcomeState;
  if (s.list) return;
  const pages = DLZMOD_addsPages();
  s.list = new PopupWindow(app, {
    w: 900, h: 520, bgColor: Color.bgPopup, page: 0,
    initWidgets: function () {
      const turn = (x, text, d) => DLZMOD_button(this, {
        anchors: [x, null, null, 22], size: [140, 50], text: text,
        onPress: () => this.show(this.page + d),
        getState: function () {
          this.enabled = !!pages[this.parent.page + d];
        },
      });
      turn(24, "<", -1);
      turn(176, ">", 1);
      DLZMOD_button(this, {
        anchors: [null, null, 24, 22], size: [180, 50], text: "Close", onPress: () => this.close(),
      });
    },
    onDestroy: function () {
      s.list = null;
      PopupWindow.prototype.onDestroy.call(this);
      if (back) back();
    },
    show: function (page) {
      this.page = Math.max(0, Math.min(page, pages.length - 1));
      this.update();
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_addsPaint(this, t, pages);
    },
  });
}

function DLZMOD_addsPaint(w, t, pages) {
  const X = 32, WHERE = 480, TOP = 112, ROW = 40, [subject, rows] = pages[w.page];
  t.drawText("What the Mod Adds  " + (w.page + 1) + "/" + pages.length, w.w / 2 | 0, 36, { color: Color.white,
    font: Font.font(600, "18pt"), align: "center", valign: "middle" });
  t.drawText(subject, X, 82, { color: Color.main, font: Font.font(600, "16pt"), align: "left", valign: "middle" });
  t.drawText(DLZMOD_external() ? "Where to find it on the mixer's screen" : "Where to find it", WHERE, 82,
    DLZMOD_note());
  rows.forEach(([what, where], i) => {
    const y = TOP + i * ROW + ROW / 2;
    t.drawText(what, X, y, { color: Color.white, font: Font.font(500, "14pt"), align: "left", valign: "middle",
      max: WHERE - X - 16 });
    t.drawText(where, WHERE, y, DLZMOD_note({ font: Font.font(500, "13pt"), max: w.w - WHERE - 24 }));
  });
  DLZMOD_yellowMarkLine(t, 340, w.h - 47, DLZMOD_note({ max: 330 }));
}

// the button on the Modded tab, at x, y and bw wide
function DLZMOD_addsButton(card, x, y, bw) {
  return DLZMOD_button(card, {
    anchors: [x, y], size: [bw, 56], text: "What the Mod Adds", onPress: () => DLZMOD_addsList(),
  });
}
