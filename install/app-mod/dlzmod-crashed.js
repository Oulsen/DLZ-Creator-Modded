// A part of the mixer that crashed and runs again says so, in the header's message line (notes/mod.md, "After a
// crash"). Only on the mixer's own screen: its app reads what dlzmod-restart-pace noted in /run, so server.js
// is not needed and a browser hears nothing. Any failure here: no message.

// Where to look (the tests put their own files here). list: in dir, "<service> <seconds since power-on>" for
// each start after a crash; told: what was told already, for an app that starts again. Both in RAM: gone with
// the power, so only this start's crashes count
var DLZMOD_crashFiles = { dir: "/run", list: "dlzmod-crashes", told: "/run/dlzmod-crash-told", uptime: "/proc/uptime" };
// watch: on dir (null: not started, false: it cannot be watched); timer: the next look while a message waits
var DLZMOD_crashState = { watch: null, timer: null };

// The parts, the most important first: one cause can stop several, and one message names one. silent: the
// sound can stay off after it until a power-on (a new faderlink restarts dspserver too)
const DLZMOD_CRASH_PARTS = [
  { units: ["dspserver"], name: () => "The sound", silent: true },
  { units: ["faderlink"], name: () => (LITE_MODE ? "The knobs and buttons" : "The faders and buttons"),
    many: true, silent: true },
  { units: ["glesgui", "weston-mackie"], name: () => "The screen" },
  { units: ["evolve-node", "evolve-app"], name: () => "The mixer's software" },
];
// All in seconds. A message waits until the last crash is this long ago: crashes that belong together are in by
// then, and "No sound?" is not asked while dspserver still sets up the audio chips [guess: ~10 s]
const DLZMOD_CRASH_WAIT = 5, DLZMOD_CRASH_WAIT_SILENT = 15;
// the same part is told at most once in this time; it keeps happening: so many crashes of one service within
// DLZMOD_CRASH_RECENT, told once in that time. An older crash is not told any more
const DLZMOD_CRASH_QUIET = 60, DLZMOD_CRASH_MANY = 3, DLZMOD_CRASH_RECENT = 600;
// the header has room for ~85 characters beside its icons [sandbox]; what does not fit follows as a next line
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
  DLZMOD_crashLook();   // a crash of this app itself, or one its last run did not get to tell
}

// Tells what is there to tell, now or once it can be seen: then it looks again every 2 s, until the crash is
// too old
function DLZMOD_crashLook() {
  const s = DLZMOD_crashState;
  clearTimeout(s.timer);
  s.timer = null;
  try {
    const now = parseFloat(fs.readFileSync(DLZMOD_crashFiles.uptime, "utf8"));
    const c = DLZMOD_crashNext(DLZMOD_crashList(), DLZMOD_crashTold(), now);
    if (!c) return;
    if (now - c.last < (c.part.silent ? DLZMOD_CRASH_WAIT_SILENT : DLZMOD_CRASH_WAIT) || !DLZMOD_crashVisible()) {
      s.timer = setTimeout(DLZMOD_crashLook, 2000);
      return;
    }
    // first: a message that cannot be noted would come again at each start of the app
    fs.writeFileSync(DLZMOD_crashFiles.told, JSON.stringify(c.told));
    const lines = DLZMOD_crashText(c.part, c.often);
    console.log("dlzmod: told on the screen: " + lines.join(" "));
    DLZMOD_crashSay(lines);
  } catch (e) {
    console.error("dlzmod: a crash cannot be told on the screen:", e.message);
  }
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
// a part, by its first service, is not told again. Throws when it cannot be read: better no message than twice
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

// Whether a message in the header can be seen now: glesgui draws, no full-screen page (they hide the bars), no
// popup (it dims the header), awake
function DLZMOD_crashVisible() {
  return canvasWebsocketOpen && app.navBar.visible && !app.mWidgets.length && !Data.get("dlzmod.sleep");
}

// the message, as the lines it is shown in
function DLZMOD_crashText(part, often) {
  const said = part.name() + (often ? (part.many ? " keep" : " keeps") + " stopping."
    : " stopped and " + (part.many ? "were" : "was") + " started again.");
  const all = [said];
  if (part.silent) all.push("No sound? Turn the mixer off and on.");
  if (often) all.push("Save the logs for a bug report: Settings, DLZ Creator Modded, Mod, Save Logs.");
  return all.reduce((lines, text) => {
    const joined = lines.length ? lines[lines.length - 1] + " " + text : text;
    return joined.length <= DLZMOD_CRASH_LINE_CHARS ? lines.slice(0, -1).concat(joined) : lines.concat(text);
  }, []);
}

function DLZMOD_crashSay(lines) {
  showToast(lines[0], { color: Color.red, time: DLZMOD_CRASH_LINE_MS });
  // a little later: Mackie's header clears its line when the time is up, whatever is in it then
  if (lines.length > 1) setTimeout(() => DLZMOD_crashSay(lines.slice(1)), DLZMOD_CRASH_LINE_MS + 100);
}
