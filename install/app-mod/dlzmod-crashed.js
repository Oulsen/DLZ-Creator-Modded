// A part of the mixer that crashed and runs again says so, in a popup; while a recording runs first in the
// header's message line, and the popup after it (notes/mod.md, "After a crash"). Only on the mixer's own
// screen: its app reads what dlzmod-restart-pace noted in /run, so server.js is not needed and a browser hears
// nothing. Any failure here: no message until a later look works.

// Where to look (the tests put their own files here). list: in dir, "<service> <seconds since power-on>" for
// each start after a crash; told: what was told already, for an app that starts again. Both in RAM: gone with
// the power, so only this start's crashes count
var DLZMOD_crashFiles = { dir: "/run", list: "dlzmod-crashes", told: "/run/dlzmod-crash-told", uptime: "/proc/uptime" };
// watch: on dir (null: not started, false: it cannot be watched); timer: the next look while a message waits;
// say: the popup still to be answered, {unit: the part's first service, often} (null: none); failed: the last look
// did not work; errors: those already in the log
var DLZMOD_crashState = { watch: null, timer: null, say: null, failed: false, errors: [] };
// the next look after one that did not work
const DLZMOD_CRASH_RETRY_MS = 30000;

// The parts, the most important first: one cause can stop several, and one message names one. silent: the
// sound can stay off after it until a power-on (a new faderlink restarts dspserver too)
const DLZMOD_CRASH_PARTS = [
  { units: ["dspserver"], title: "Sound Problem", name: () => "The sound", silent: true },
  { units: ["faderlink"], title: "Controls Problem", many: true, silent: true,
    name: () => (LITE_MODE ? "The knobs and buttons" : "The faders and buttons") },
  { units: ["glesgui", "weston-mackie"], title: "Screen Problem", name: () => "The screen" },
  { units: ["evolve-node", "evolve-app"], title: "Software Problem", name: () => "The mixer's software" },
];
// All in seconds. A message waits until the last crash is this long ago: crashes that belong together are in by
// then, and "No sound?" is not asked while dspserver still sets up the audio chips [guess: ~10 s]
const DLZMOD_CRASH_WAIT = 5, DLZMOD_CRASH_WAIT_SILENT = 15;
// the same part is told at most once in this time; it keeps happening: so many crashes of one service within
// DLZMOD_CRASH_RECENT, told once in that time. An older crash is not told any more
const DLZMOD_CRASH_QUIET = 60, DLZMOD_CRASH_MANY = 3, DLZMOD_CRASH_RECENT = 600;
// the header has room for ~85 characters beside its icons [sandbox]; what does not fit follows as a next line
// (while a recording runs)
const DLZMOD_CRASH_LINE_MS = 8000, DLZMOD_CRASH_LINE_CHARS = 80;

// From DLZMOD_settingsPage, so once the screen is being built (fs: Mackie's, undefined in a browser)
function DLZMOD_crashStart() {
  const s = DLZMOD_crashState, f = DLZMOD_crashFiles;
  if (s.watch !== null || DLZMOD_external() || typeof fs === "undefined" || !fs) return;
  const failed = (e) => console.error("dlzmod: crashes are told only when the app starts:", e.message);
  try {
    s.watch = fs.watch(f.dir, (kind, name) => name === f.list && DLZMOD_crashLook());
    s.watch.on("error", failed);
  } catch (e) {
    s.watch = false;
    failed(e);
  }
  Data.regWidget("recState", DLZMOD_crashLook);   // a recording's end: the popup that waited for it
  s.say = DLZMOD_crashTry(() => DLZMOD_crashTold().popup) || null;
  DLZMOD_crashLook();   // a crash of this app itself, or one its last run did not get to tell
}

// Tells what is there to tell, and looks again as long as something waits: a crash that cannot be told yet, a
// popup to be answered. Also while the popup is held back: after a crash of server.js Mackie's app gets the new
// recState without a call of its hooks; and one that is open already stays drawn
function DLZMOD_crashLook() {
  const s = DLZMOD_crashState;
  clearTimeout(s.timer);
  s.timer = null;
  s.failed = false;
  const waits = DLZMOD_crashTry(DLZMOD_crashTell);
  if (s.say) {
    DLZMOD_crashTry(() =>
      DLZMOD_popupKeep("DLZMOD_crashed", () => DLZMOD_crashMayOpen() && DLZMOD_crashPopup(s.say)));
  }
  const next = waits ? 2000 : s.say ? 5000 : s.failed ? DLZMOD_CRASH_RETRY_MS : 0;
  if (next) s.timer = setTimeout(DLZMOD_crashLook, next);
}

// What step() returns, or null when it throws: in the log once, not at every look
function DLZMOD_crashTry(step) {
  const s = DLZMOD_crashState;
  try {
    return step();
  } catch (e) {
    s.failed = true;
    if (!s.errors.includes(e.message)) {
      s.errors.push(e.message);
      console.error("dlzmod: a crash cannot be told on the screen:", e.message);
    }
    return null;
  }
}

// The next message: noted, its popup to be shown (s.say), and the line in the header while that is held back.
// true: there is one, but it cannot be told yet
function DLZMOD_crashTell() {
  const s = DLZMOD_crashState;
  const now = parseFloat(fs.readFileSync(DLZMOD_crashFiles.uptime, "utf8"));
  const c = DLZMOD_crashNext(DLZMOD_crashList(), DLZMOD_crashTold(), now);
  if (!c) return false;
  if (now - c.last < (c.part.silent ? DLZMOD_CRASH_WAIT_SILENT : DLZMOD_CRASH_WAIT)) return true;
  const own = app.mWidgets.find((w) => w.DLZMOD_crashed);
  if (!DLZMOD_crashFree() || app.mWidgets.some((w) => w !== own)) return true;
  // a popup that still waits gives way, unless it is about a more important part
  const rank = (p) => DLZMOD_CRASH_PARTS.indexOf(p);
  const stays = s.say && rank(DLZMOD_crashPart(s.say)) < rank(c.part);
  const say = stays ? s.say : { unit: c.part.units[0], often: c.often };
  // first: a message that cannot be noted would come again at each start of the app
  fs.writeFileSync(DLZMOD_crashFiles.told, JSON.stringify(Object.assign(c.told, { popup: say })));
  s.say = say;
  if (own && !stays) own.destroy();   // still open with the older message
  const recording = DLZMOD_crashRecording(), text = DLZMOD_crashText(c.part, c.often, recording);
  console.log("dlzmod: told on the screen: " + text.join(" "));
  if (!DLZMOD_crashMayOpen()) DLZMOD_crashLine(text);
  return false;
}

// this start's crashes: [{unit, at}], the oldest first; none before the first one
function DLZMOD_crashList() {
  const file = DLZMOD_crashFiles.dir + "/" + DLZMOD_crashFiles.list;
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").slice(0, -1).map((l) => {
    const [unit, at] = l.split(" ");
    return { unit, at: Number(at) };
  });
}

// what was told: count: so many crashes of the list are dealt with; quiet: until when (seconds since power-on)
// a part, by its first service, is not told again; popup: as DLZMOD_crashState.say. Throws when it cannot be
// read: better no message than twice
function DLZMOD_crashTold() {
  const f = DLZMOD_crashFiles.told;
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : { count: 0, quiet: {} };
}

// The next message, or null: {part, often: it keeps happening, last: when the newest crash was, told: the
// note once this is told}
function DLZMOD_crashNext(list, told, now) {
  const recent = (l) => now - l.at <= DLZMOD_CRASH_RECENT;
  const fresh = list.slice(told.count).filter(recent);
  const part = DLZMOD_CRASH_PARTS.find((p) =>
    fresh.some((l) => p.units.includes(l.unit) && !(l.at <= told.quiet[p.units[0]])));
  if (!part) return null;
  // counted per service: a crash of Weston ends glesgui too, which is one crash of the screen and not two
  const often = part.units.some((u) => list.filter((l) => l.unit === u && recent(l)).length >= DLZMOD_CRASH_MANY);
  const quiet = now + (often ? DLZMOD_CRASH_RECENT : DLZMOD_CRASH_QUIET);
  return { part, often, last: Math.max(...fresh.map((l) => l.at)),
    told: { count: list.length, quiet: Object.assign({}, told.quiet, { [part.units[0]]: quiet }) } };
}

// Whether a popup can be seen now: glesgui draws, no full-screen page (they hide the bars), awake
function DLZMOD_screenSeen() {
  return canvasWebsocketOpen && app.navBar.visible && !Data.get("dlzmod.sleep");
}

// Whether a message can come up now, popups aside: no warning about the SD card waits, which goes first
function DLZMOD_crashFree() {
  return DLZMOD_screenSeen() && !DLZMOD_failState.say;
}

// Whether the popup may open: not over a recording, and not on a locked mixer, where its Save Logs would be a
// way around the lock. The line in the header tells it meanwhile
function DLZMOD_crashMayOpen() {
  return DLZMOD_crashFree() && !DLZMOD_crashRecording() && !Data.get("lock");
}

// a recording that runs, is paused or is being saved (Mackie's E_REC_STATE)
function DLZMOD_crashRecording() {
  return [1, 2, 3].includes(Data.get("recState"));
}

function DLZMOD_crashPart(say) {
  return DLZMOD_CRASH_PARTS.find((p) => p.units[0] === say.unit);
}

// the message's sentences
function DLZMOD_crashText(part, often, recording) {
  const said = part.name() + (often ? (part.many ? " keep" : " keeps") + " stopping."
    : " stopped and " + (part.many ? "were" : "was") + " started again.");
  if (!part.silent) return [said];
  return [said, recording ? "No sound? Stop the recording first, then turn the mixer off and on."
    : "No sound? Turn the mixer off and on."];
}

function DLZMOD_crashLine(text) {
  const all = text.join(" "), lines = all.length <= DLZMOD_CRASH_LINE_CHARS ? [all] : text;
  showToast(lines[0], { color: Color.red, time: DLZMOD_CRASH_LINE_MS });
  // a little later: Mackie's header clears its line when the time is up, whatever is in it then
  if (lines.length > 1) setTimeout(() => DLZMOD_crashLine(lines.slice(1)), DLZMOD_CRASH_LINE_MS + 100);
}

// red as the failing card's when it may not be over: the sound can still be off, or it keeps happening
function DLZMOD_crashPopup(say) {
  const part = DLZMOD_crashPart(say), bad = part.silent || say.often;
  const text = DLZMOD_crashText(part, say.often).concat(say.often ? "Save the logs for a bug report." : []);
  const button = (label, first, after) => DLZMOD_popupButton(label, first ? "go" : "", function () {
    const seen = DLZMOD_crashSeen();
    this.parent.destroy();   // before what comes next: closing it wipes a popup opened on top
    if (seen) after();
  });
  showMessage(text.join("\n"), {
    DLZMOD_crashed: true, autoCloseModal: false, title: part.title, icon: $FA.exclamation, w: 640,
    textColor: bad ? Color.red2 : Color.yellow, font: Font.font(500, "17pt"), textDY: 32,
    buttons: [button("Save Logs", say.often, DLZMOD_askSaveLogs), button("OK", !say.often, () => {})],
  });
}

// A button of the popup: whether it counts. Never throws: the popup closes after it
function DLZMOD_crashSeen() {
  const s = DLZMOD_crashState, f = DLZMOD_crashFiles;
  if (!app.overlayBgColor) return false;   // the dimming, gone with a popup on top: tapped unseen, so it comes again
  s.say = null;
  try {
    fs.writeFileSync(f.told, JSON.stringify(Object.assign(DLZMOD_crashTold(), { popup: null })));
  } catch (e) {
    console.error("dlzmod: the message about a crash comes again when the app restarts:", e.message);
  }
  return true;
}
