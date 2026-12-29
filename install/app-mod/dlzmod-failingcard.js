// The message that the SD card is failing (notes/mod.md, "A failing card").
// All of it runs in this process, the one that draws the screen, and everything it looks at is kept in
// memory by the kernel (/proc, /sys, the kernel log) or in /run: nothing is read from the card, no
// program is started and server.js is not asked, so it still speaks while the card does not answer.

// Where to look (the tests put their own files here). saved: dlzmod-clock's sign of life, "<pid> <seconds
// since power-on>" after each of its saves to the card; checked: what the check of the card's file
// system said before this start; told: there once this start's message about the last time was shown
var DLZMOD_failFiles = {
  mounts: "/proc/self/mounts", uptime: "/proc/uptime", proc: "/proc/", block: "/sys/block/", ext4: "/sys/fs/ext4/",
  log: "/dev/kmsg", saved: "/run/dlzmod-clock", checked: "/run/initramfs/fsck.log", told: "/run/dlzmod-card-told",
};
const DLZMOD_FAIL_POLL_MS = 5000;
// dlzmod-clock saves every 60 s; a save takes well under a second, and 60 s for one is no slow card
// any more
const DLZMOD_FAIL_SAVE_S = 120;
// Transfer errors the kernel got over by trying again: this many within this time. Good cards had none
// in the kept logs; the one failing card so far had 4 in one second, in the start before it gave up
const DLZMOD_FAIL_RETRIES = 3, DLZMOD_FAIL_RETRIES_S = 600;

// timer: the poll (null: not watching); log: the open kernel log (null: not opened yet, false: cannot be
// read); retries: when the last transfer errors came (s, at most DLZMOD_FAIL_RETRIES); looked: the first
// look, which also asks about the last time, is done
var DLZMOD_failState = { timer: null, log: null, retries: [], looked: false };

// From DLZMOD_settingsPage, so once the screen is being built. Only the mixer's own app has the files
// (fs: Mackie's, undefined in a browser)
function DLZMOD_failStart() {
  const s = DLZMOD_failState;
  if (s.timer !== null || DLZMOD_external() || typeof fs === "undefined" || !fs) return;
  s.timer = setInterval(DLZMOD_failPoll, DLZMOD_FAIL_POLL_MS);
}

function DLZMOD_failStop() {
  const s = DLZMOD_failState;
  clearInterval(s.timer);
  const log = s.log;
  s.log = null;   // before the close: one that fails is not tried again
  if (log) fs.closeSync(log);
}

// One message about now, then the watching ends: a card that fails gives hundreds of errors, and the
// message stays true until the mixer is switched off
function DLZMOD_failPoll() {
  const s = DLZMOD_failState;
  try {
    const why = DLZMOD_failNow();
    if (why) {
      DLZMOD_failStop();
      console.log("dlzmod: the SD card is failing: " + why);
      DLZMOD_failSay("The SD card is not working properly.\nRecording and saving may fail.\n" +
        "Switch the mixer off and on when it suits\nyou. If this comes back, replace the card.");
    } else if (!s.looked && DLZMOD_failBefore()) {
      console.log("dlzmod: the SD card's file system had errors before this start");
      DLZMOD_failSay("The SD card did not work properly the last\ntime the mixer was on. Recordings or\n" +
        "settings may be missing. If this comes\nback, replace the card.");
    }
    s.looked = true;
  } catch (e) {
    DLZMOD_failStop();
    console.error("dlzmod: no longer watching the SD card:", e.message);
  }
}

// Mackie's message popup. Not closed by a page switch, as popups are: it is said once, and a press on
// the mixer's buttons would take it away unread
function DLZMOD_failSay(text) {
  showMessage(text, { title: "SD Card", font: Font.font(500, "17pt"), textDY: 32, autoCloseModal: false });
}

// a file the kernel keeps in memory; "" when it is not there, which is no sign of a failing card
function DLZMOD_failRead(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (e) {
    return "";
  }
}

// The partition the system runs from, by name as the kernel gives it: {part: "mmcblk0p1", disk:
// "mmcblk0", ro}. Taken from the mount and not fixed, so it can never be the internal memory's or a USB
// stick's. null: not a card (the PC)
function DLZMOD_failRoot(mounts) {
  const root = mounts.split("\n").map((l) => l.split(" ")).filter((f) => f[1] === "/").pop();
  const dev = root && /^\/dev\/((mmcblk\d+)p\d+)$/.exec(root[0]);
  return dev ? { part: dev[1], disk: dev[2], ro: root[3].split(",").includes("ro") } : null;
}

// what is wrong with the card now, for the log; "" when nothing is
function DLZMOD_failNow() {
  const root = DLZMOD_failRoot(DLZMOD_failRead(DLZMOD_failFiles.mounts));
  if (!root) return "";
  if (root.ro) return "the system on it is read-only";
  const line = DLZMOD_failLog(root);
  if (line) return line;
  return DLZMOD_failSaveLate() ? "no save finished for over " + DLZMOD_FAIL_SAVE_S + " s" : "";
}

// The new lines of the kernel log since the last look, all of this start's at the first: the first line
// that means the card is failing, or ""
function DLZMOD_failLog(root) {
  const s = DLZMOD_failState;
  if (s.log === null) s.log = DLZMOD_failLogOpen();
  if (s.log === false) return "";
  // "../devices/platform/soc/1c0f000.mmc/mmc_host/...": the slot's controller, as it signs its lines
  const slot = /\/([^/]+\.mmc)\//.exec(DLZMOD_failLink(DLZMOD_failFiles.block + root.disk));
  const buf = new Uint8Array(8192), text = new TextDecoder();
  // a line per read; at most 2000 at a time (more than the log holds), the rest at the next look
  for (let n = 0; n < 2000; n++) {
    let len = 0;
    try {
      len = fs.readSync(s.log, buf, 0, buf.length, null);
    } catch (e) {
      if (e.code === "EPIPE") continue;   // lines gone before they were read: it goes on with the oldest
      if (e.code !== "EAGAIN") throw e;   // EAGAIN: no more lines
    }
    if (!len) return "";
    for (const line of text.decode(buf.subarray(0, len)).split("\n")) {
      if (DLZMOD_failLine(line, root, slot ? slot[1] : "")) return line.slice(line.indexOf(";") + 1);
    }
  }
  return "";
}

function DLZMOD_failLogOpen() {
  try {
    return fs.openSync(DLZMOD_failFiles.log, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  } catch (e) {
    console.error("dlzmod: the SD card is watched without the kernel log:", e.message);
    return false;
  }
}

function DLZMOD_failLink(link) {
  try {
    return fs.readlinkSync(link);
  } catch (e) {
    return "";   // the transfer errors are then not counted, the other lines are
  }
}

// Whether a line of the kernel log ("<priority>,<number>,<microseconds>,<flags>;<text>") means the card is
// failing: at once for what the kernel gave up on, and for transfer errors that passed when they keep
// coming. A line another program wrote there has a priority of 8 or more
function DLZMOD_failLine(line, root, slot) {
  const m = /^([0-7]),\d+,(\d+),[^;]*;(.*)$/.exec(line);
  if (!m) return false;
  const text = m[3];
  // giving free blocks back (DISCARD) is optional: a card that refuses it loses nothing
  if (text.includes("I/O error, dev " + root.disk + ",")) return !text.includes(":(DISCARD)");
  if (text.includes(root.disk + ": recovery failed!")) return true;
  if (text.includes("EXT4-fs error (device " + root.part + ")")) return true;
  if (!slot || !text.includes("sunxi-mmc " + slot + ": data error")) return false;
  const at = Number(m[2]) / 1e6, last = DLZMOD_failState.retries;
  last.push(at);
  if (last.length > DLZMOD_FAIL_RETRIES) last.shift();
  return last.length === DLZMOD_FAIL_RETRIES && at - last[0] <= DLZMOD_FAIL_RETRIES_S;
}

// Whether writes to the card hang, which gives no error at all: dlzmod-clock, which saves the time to
// the card every minute, runs and has not come back from a save for too long. Both times count from
// power-on, so a changed clock makes no difference
function DLZMOD_failSaveLate() {
  const f = DLZMOD_failFiles;
  const m = /^(\d+) (\d+)\n/.exec(DLZMOD_failRead(f.saved));
  if (!m || DLZMOD_failRead(f.proc + m[1] + "/comm").trim() !== "dlzmod-clock") return false;
  return parseFloat(DLZMOD_failRead(f.uptime)) - Number(m[2]) > DLZMOD_FAIL_SAVE_S;
}

// Whether the card's file system had errors before this start. The check before each start repairs them
// and sets their count back to 0, so mostly its own words (in /run) are what is left; the count is there
// when the check did not run. Once per start, also when the app starts again (told)
function DLZMOD_failBefore() {
  const f = DLZMOD_failFiles;
  const root = DLZMOD_failRoot(DLZMOD_failRead(f.mounts));
  if (!root) return false;
  const count = Number(DLZMOD_failRead(f.ext4 + root.part + "/errors_count"));
  if (!(count > 0) && !DLZMOD_failRead(f.checked).includes("contains a file system with errors")) return false;
  try {
    fs.closeSync(fs.openSync(f.told, "wx"));
    return true;
  } catch (e) {
    return e.code !== "EEXIST";
  }
}
