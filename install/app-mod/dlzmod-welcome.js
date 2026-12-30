// The welcome after a fresh install, once and only on the mixer's own screen: the time zone, the yellow mark, and
// the list What the Mod Adds, which What's New on the Modded tab opens too. The server knows whether it is due (DLZMOD_welcomeDue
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
// its timer runs while it has something to tell, or its look failed, which must not hold the welcome back for good
function DLZMOD_welcomeMayOpen() {
  const crash = DLZMOD_crashState;
  return DLZMOD_crashMayOpen() && (crash.timer === null || (crash.failed && !crash.say));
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

// a question from the server goes first (DLZMOD_askAlone): away as for a recording
function DLZMOD_welcomeGiveWay(own) {
  DLZMOD_welcomeHide(own);
  DLZMOD_welcomeState.say = !DLZMOD_welcomeState.seen;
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
    buttons: [button(0, "Time Zone", DLZMOD_welcomeZone), button(1, "What the Mod Adds", DLZMOD_welcomeList),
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
  t.drawText("Also later: Settings, Modded, What's New.", X, 234, sub);
  DLZMOD_yellowMarkLine(t, X, 264, sub);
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

// What the Mod Adds: the subjects from top to bottom, each with [what, where to find it] (the names on the screen;
// notes/mod.md, "Welcome after a fresh install"). What is not in every Control Mode says so: Easy, Enhanced, Pro
function DLZMOD_addsSubjects() {
  const controls = DLZMOD_ctlTabLabel(), one = LITE_MODE ? "knob" : "fader";
  return [
    ["Network and Time", [
      ["Time zone and clock, for recording times", "Settings, Network / Time"],
      ["Control from a phone or computer: scan a code", "Settings, Network / Time, Web Browser"],
      ["See and forget each paired device", "Settings, Network / Time, Web Browser"],
      ["Control from apps such as TouchOSC", "Settings, Network / Time, Control With OSC"],
      ["Wi-Fi with a USB Wi-Fi stick", "Settings, Network / Time"],
      ["Your own name on the network", "Settings, Network / Time, Mixer Name"],
      ["Your own Bluetooth name", "Settings, Bluetooth / Disk"],
    ]],
    ["Recordings and Pads", [
      ["Date and time in recording names", "Settings, Recording / Routing"],
      ["Size, date and time of each recording", "Media"],
      ["Download recordings to a computer", "Media, on a paired computer"],
      ["Ducking: which mics, which channels, how much", "Pads, a Control pad, Ducking"],
      ["Your own fade times", "Pads, a Control pad, Fade"],
      ["A pad that puts the mixer to sleep", "Pads, a Control pad, Sleep"],
      ["A real robot voice", "Pads, an FX pad, Voice FX, Robot"],
      ["White, deep blue and deep purple pads", "Pads, a pad, Color"],
    ]],
    ["Channels and Sound", [
      ["Any stereo source on any stereo channel", "Channel, Setup, Channel Source (not in Easy)"],
      ["A source on the pads channel too", "Channel, Pads, Setup (not in Easy)"],
      ["A mute button for the pads channel", "Overview, the pads channel"],
      ["Two mics as one stereo pair", "Channel, Setup, Link Mic (not in Easy)"],
      ["A limiter for the main out", "Channel, LR, Limiter (Pro mode)"],
      ["A noise gate for the main out", "Channel, LR, Gate (not in Easy)"],
      ["A fourth EQ band, and the sound behind the curve", "Channel, EQ (Pro mode)"],
      ["More channel icons, with a search", "Channel, the icon, More"],
      ["Every headphone mix to the computer", "The headphone's page, Send to (Pro mode)"],
      ["Choose which headphones hear solo", "The headphone's page, Hear Solo (Pro mode)"],
    ]],
    ["Screen and " + controls, [
      ["Meters before or after the fader, with marks", "Settings, Display"],
      ["High contrast and your own colors", "Settings, Display"],
      ["More room without the header", "Settings, Display"],
      ["What each " + one + " controls", "Settings, " + controls],
      ["Screen and lights off, now or after a while", "Settings, System"],
      ["Home, REC and AUTOMIX buttons dimmer", "Settings, System"],
    ]],
    ["Updates and Advanced", [
      ["Updates, and back to the version before", "Settings, Modded"],
      ["Save the mixer's settings and load them back", "Settings, Modded"],
      ["Logs for a bug report, Diagnostic Logging", "Settings, Modded, Logs and Backup"],
      ["The installer's backup, and deleting it", "Settings, Modded, Logs and Backup"],
      ["SSH, for people who know Linux", "Settings, Modded, SSH"],
    ]],
  ];
}

// X: the list's left edge, WHERE: its second column, from there; TOP, BOTTOM: what is above and below the list;
// HEAD, ROW: the height of a subject and of an entry
const DLZMOD_ADDS = { W: 900, H: 520, X: 32, WHERE: 440, TOP: 100, BOTTOM: 92, HEAD: 50, ROW: 38 };

// the rows for DLZMOD_scrollArea
function DLZMOD_addsRows() {
  const { WHERE, HEAD, ROW } = DLZMOD_ADDS, style = { align: "left", valign: "middle" };
  const head = Object.assign({ color: Color.main, font: Font.font(600, "16pt") }, style);
  const what = Object.assign({ color: Color.white, font: Font.font(500, "14pt"), max: WHERE - 12 }, style);
  return DLZMOD_addsSubjects().flatMap(([subject, entries]) => [
    { h: HEAD, paint: (t, y) => t.drawText(subject, 0, y + HEAD / 2, head) },
    ...entries.map((e) => ({ h: ROW, paint: (t, y, w) => {
      t.drawText(e[0], 0, y + ROW / 2, what);
      t.drawText(e[1], WHERE, y + ROW / 2, DLZMOD_note({ font: Font.font(500, "13pt"), max: w - WHERE }));
    } })),
  ]);
}

// The list: back is called when it ends, whichever way (the welcome's way back, or What's New's)
function DLZMOD_addsList(back) {
  const s = DLZMOD_welcomeState, { W, H, X, TOP, BOTTOM } = DLZMOD_ADDS;
  if (s.list) return;
  s.list = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup,
    initWidgets: function () {
      this.list = DLZMOD_scrollArea(this, { anchors: [X, TOP], size: [W - X - 12, H - TOP - BOTTOM],
        content: DLZMOD_addsRows });
      DLZMOD_button(this, {
        anchors: [null, null, 24, 22], size: [180, 50], text: "Close", onPress: () => this.close(),
      });
    },
    onDestroy: function () {
      s.list = null;
      PopupWindow.prototype.onDestroy.call(this);
      if (back) back();
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_addsPaint(this, t);
    },
  });
}

// what stays in place around the list
function DLZMOD_addsPaint(w, t) {
  const { X, WHERE } = DLZMOD_ADDS;
  t.drawText("What the Mod Adds", w.w / 2 | 0, 36, { color: Color.white, font: Font.font(600, "18pt"), align: "center",
    valign: "middle" });
  t.drawText("Where to find it", X + WHERE, 78, DLZMOD_note());
  DLZMOD_yellowMarkLine(t, X, w.h - 47, DLZMOD_note({ max: 500 }));
}
