// DLZ Creator Modded additions to Mackie's /srv/server.js, appended by install/patch.py.
// Functions are declarations: they are hoisted, so the patched Mackie code can call them before this
// part of the script has run. The top-level var/const/let (constants, the mod's own state) are for the
// mod's own functions only: a const or let is not usable before its line has run, so a patch in
// patch.py must not use one (tests/hooks.js checks).

// Recording names. Stock takes the first REC_NNNN in `ls -r` order plus one and falls back to
// REC_0001 on any shell error, without checking that the name is free; it also throws after
// REC_9999. Here the number is above every REC_<n> entry in the recordings folders of all inserted
// media (SD and USB: two media on one mixer never share a number; files and multitrack folders, any
// case: FAT is case-insensitive). The number alone repeats once a folder is emptied or on another
// mixer, so an animal keeps names apart (REC_0003_otter), optionally with the date and time after it
// (#14, DLZMOD_recStamp). The REC_NNNN prefix stays first so stock firmware still counts these files.

// Pure part, tested by install/server-mod/test-dlzmod-server.js.
// entries: names in the folder the recording goes to; others: names in the recordings folders of
// the other media (only their numbers count); suffix: the animal ("" for none).
function DLZMOD_pickRecName(entries, suffix, others = []) {
  return DLZMOD_pickNumbered("REC", entries, suffix, others);
}

// <kind>_<n> above every <kind>_<n> in entries and others, any case; kind: REC or RS (#104)
function DLZMOD_pickNumbered(kind, entries, suffix, others = []) {
  const lower = kind.toLowerCase() + "_";
  const re = new RegExp("^" + lower + "(\\d{4,})", "i");
  let highest = 0;
  for (const name of entries.concat(others)) {
    const m = re.exec(name);
    if (m) highest = Math.max(highest, Number(m[1]));
  }
  let n = highest + 1;
  // n is above every number in the folder, so this only guards against odd names; no name in the
  // folder starts with the new <kind>_<n>, so the full name (any suffix) is free too
  const taken = (num) => {
    const prefix = lower + String(num).padStart(4, "0");
    return entries.some((e) => e.toLowerCase().startsWith(prefix));
  };
  while (taken(n)) n++;
  const base = kind + "_" + String(n).padStart(4, "0");
  return suffix ? base + "_" + suffix : base;
}

// #104: the base name for a sample the sample recorder keeps (RS_0003), in its folder dir
// (Recorded_Samples on the recording medium; SAMPLE_REC made it and records the take there). Stock
// counts it as it once counted recordings: the first RS_NNNN in `ls -r` order plus one, RS_0001 on
// any error, so a new sample could replace an older one. null when the folder cannot be read: then
// the take is not stored. A pad refers to its sample by path and the name is not shown, so no animal
async function DLZMOD_sampleName(dir) {
  let entries;
  try {
    entries = await require("fs").promises.readdir(dir);
  } catch (e) {
    console.error("dlzmod: cannot read " + dir + ", sample not stored:", e.message);
    return null;
  }
  const name = DLZMOD_pickNumbered("RS", entries, "");
  console.log("dlzmod: sample to " + dir + name);
  return name;
}

// Short, friendly animals, lower case a-z only (FAT-safe, no look-alike or awkward words)
function DLZMOD_animals() {
  return ("aardvark alpaca ant antelope badger beaver bee beetle bison bobcat buffalo butterfly camel " +
    "canary caribou cat cheetah chipmunk cicada cobra condor cougar cow coyote crab crane cricket crow " +
    "deer dingo dolphin donkey dove duck eagle elk emu falcon ferret finch firefly flamingo fox frog " +
    "gazelle gecko gerbil gibbon giraffe gnu goat goose gopher gorilla grouse gull hamster hare hawk " +
    "hedgehog heron hippo horse hyena ibex ibis iguana impala jackal jaguar jay kestrel kiwi koala kudu " +
    "ladybug lark lemming lemur leopard lion lizard llama lobster lynx macaw magpie mallard manatee " +
    "marmot meerkat mink mole mongoose moose moth narwhal newt ocelot octopus okapi orca oriole osprey " +
    "ostrich otter owl panda panther parrot pelican penguin pheasant pigeon platypus pony puffin puma " +
    "quail rabbit raccoon raven reindeer robin salmon sardine seahorse seal shark sheep shrimp skylark " +
    "sloth snail sparrow squid starling stork swallow swan tapir tiger toucan trout tuna turtle viper " +
    "vulture walrus wallaby warthog weasel whale wolf wombat woodpecker wren yak zebra").split(" ");
}

// The next animal: a shuffled round of the whole list, no repeat until it is used up (takes in one
// session always differ); a new round after a restart. rnd(n) gives 0..n-1 (crypto by default).
function DLZMOD_recAnimal(rnd) {
  const s = DLZMOD_recAnimal;
  if (!s.queue || !s.queue.length) {
    const r = rnd || require("crypto").randomInt;
    const a = DLZMOD_animals();
    for (let i = a.length - 1; i > 0; i--) {
      const j = r(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    s.queue = a;
  }
  return s.queue.pop();
}

// #14: the date and time the recording starts in the mixer's zone ("2026-10-11_1430"), when the
// owner turned it on (dlzmod.recDate, the Recording / Routing page) and the clock is right this start
// (internet, by hand or a paired device's time: DLZMOD_clockSource); "" otherwise: the time saved at
// the last power-off (#1) can be days behind, and a wrong date in a name misleads more than none.
// chronyc gets 1 s, then the recording starts without it. opts: on, run, now and the zone's paths
// (tests)
async function DLZMOD_recStamp(opts = {}) {
  try {
    const get = globalThis.getDataKey;
    const on = opts.on !== undefined ? opts.on : typeof get === "function" && get("dlzmod.recDate");
    if (!on) return "";
    let timer;
    const how = await Promise.race([
      DLZMOD_clockSource(opts.run || DLZMOD_run),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(""), 1000);
      }),
    ]);
    clearTimeout(timer);
    if (!["internet", "hand", "device"].includes(how)) return "";
    const l = DLZMOD_tzLocal(DLZMOD_tzCurrent(DLZMOD_tzPaths(opts)), (opts.now || Date.now)());
    if (!l) return "";
    const two = (v) => String(v).padStart(2, "0");
    return l.y + "-" + two(l.mo) + "-" + two(l.d) + "_" + two(l.h) + two(l.mi);
  } catch (e) {
    console.error("dlzmod: recording date:", e.message);
    return "";
  }
}

// Returns the base name (no extension) for a new recording in dir, or null when the folder cannot
// be read: then no recording starts, instead of guessing a name that may overwrite a file. others:
// the recordings folders on all media (server.js's "-" for an empty slot and dir itself are
// skipped); one that cannot be read (no medium, no folder yet) only adds no numbers. opts: for
// DLZMOD_recStamp.
async function DLZMOD_recName(dir, others = [], opts = {}) {
  const fs = require("fs");
  const stamp = await DLZMOD_recStamp(opts);
  let entries;
  try {
    await fs.promises.mkdir(dir, { recursive: true });
    entries = await fs.promises.readdir(dir);
  } catch (e) {
    console.error("dlzmod: cannot read " + dir + ", recording not started:", e.message);
    return null;
  }
  let more = [];
  for (const o of others) {
    if (o === dir || !require("path").isAbsolute(o)) continue;
    // a hung medium (a stick pulled while mounted) must not hold the recording back: 2 s at most
    let timer;
    try {
      more = more.concat(await Promise.race([
        fs.promises.readdir(o),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve([]), 2000);
        }),
      ]));
    } catch (e) {}
    clearTimeout(timer);
  }
  const animal = DLZMOD_recAnimal();
  const name = DLZMOD_pickRecName(entries, stamp ? animal + "_" + stamp : animal, more);
  console.log("dlzmod: recording to " + dir + "/" + name);
  return name;
}

// Update popup (the drop-in update, sd-system/dlzmod-update). Same round trip as Mackie's firmware
// popup: when a screen has loaded (GUI_LOADED, patched) a result it has not shown yet is sent as
// DLZMOD_UPDATE_NOTE; its OK comes back as DLZMOD_UPDATE_NOTE_OK and marks it shown, so a start
// switched off before the OK shows it again. Files in dir (/var/lib/dlzmod-update):
//   installed     "v0.1.0 (dev-b2f2852)", written by the install and every update (apply-mod.sh)
//   shown         what the screen last confirmed (a fresh install writes it: no popup then)
//   failed        sha256 of the update file that failed last (the updater removes it on success)
//   shown-failed  the failure the screen last confirmed
//   last-report   "update-N-v0.1.0-dev-b2f2852.txt", the updater's newest report in DLZDATA/dlzmod-logs
// A failure comes first: it is newer than any install (a success removes "failed").
// Pure part: f(name) is the file's first line or "" when missing.
function DLZMOD_updateNoteFrom(f) {
  const report = f("last-report");
  if (f("failed") && f("failed") !== f("shown-failed")) return { ok: false, report: report };
  if (f("installed") && f("installed") !== f("shown")) return { ok: true, version: f("installed") };
  return null;
}

// for the Mod page, every start: the installed build ("" before the first install wrote it), the
// last refusal ("" when the last update went in) and the update waiting for Install (null: none);
// local: the mixer's own screen, the only one that can install it
function DLZMOD_updateStatusFrom(f, local = false) {
  const report = f("last-report") ? "dlzmod-logs/" + f("last-report") : "dlzmod-logs";
  return {
    installed: f("installed"),
    failed: f("failed") ? "Last update not installed: see " + report + " on the card" : "",
    pending: DLZMOD_updatePendingFrom(f),
    revert: DLZMOD_updateRevertFrom(f),
    local: local,
  };
}

// #56: going back to the version before the last update (sd-system/dlzmod-update, go_back). The
// updater writes "revertable": "<sha256 of its snapshot> <installed label in it>" ("-" for no other
// version); Go Back writes that sha256 to "revert", and the next start puts the snapshot back, the
// settings kept. Pure part: {sum, version, asked} or null
function DLZMOD_updateRevertFrom(f) {
  const m = /^([0-9a-f]{64}) (\S.*)$/.exec(f("revertable"));
  if (!m || m[2] === "-") return null;
  return { sum: m[1], version: m[2], asked: f("revert") === m[1] };
}

// Go Back (args {sum}) or its Cancel (args {sum, cancel: true}), from the mixer's own screen only (also
// in DLZMOD_SCREEN_ONLY), as Install. Not while an update waits to be installed at the next start
function DLZMOD_updateRevert(args, send, dir = "/var/lib/dlzmod-update") {
  const reply = (cmd, data) => {
    try {
      send({ cmd: cmd, id: 0, data: data });
    } catch (e) {}
  };
  const result = (ok, text) => reply("DLZMOD_UPDATE_REVERTED", { ok: ok, text: text });
  const local = !!(send && send.dlzmodLocal === true);
  if (!local) return result(false, "Going back can only be chosen\non the mixer's own screen.");
  const f = DLZMOD_updateFile(dir);
  const r = DLZMOD_updateRevertFrom(f);
  const a = args && typeof args === "object" ? args : {};
  if (!r || a.sum !== r.sum) return result(false, "There is no earlier version to go back to.");
  const p = DLZMOD_updatePendingFrom(f);
  if (!a.cancel && p && p.approved) {
    return result(false, "Update " + p.version + " installs at the next start.\nGo back after it, if needed.");
  }
  try {
    if (a.cancel) {
      if (r.asked) {
        require("fs").unlinkSync(dir + "/revert");
        DLZMOD_syncDir(dir);
      }
    } else if (!r.asked) {
      DLZMOD_writeDurable(dir + "/revert", r.sum + "\n", 0o644);
    }
  } catch (e) {
    console.error("dlzmod: going back not saved:", e.message);
    return result(false, "The choice could not be saved on the card.\nTry again.");
  }
  console.log("dlzmod: going back to " + r.version + (a.cancel ? " cancelled" : " chosen") + " on the screen");
  result(true, a.cancel ? "Staying on " + (f("installed") || "this version") + "." :"Goes back to " + r.version + " at the next start.\nSwitch the mixer off and on.");
  reply("DLZMOD_UPDATE_STATUS", DLZMOD_updateStatusFrom(f, local));
}

// #56: the mixer's own screen loaded, so this start got that far: the updater's count of starts after
// an update that did not ("confirm") is over. Flushed: the mixer may be switched off right after
function DLZMOD_startReached(dir = "/var/lib/dlzmod-update") {
  const fs = require("fs");
  try {
    fs.unlinkSync(dir + "/confirm");
  } catch (e) {
    if (e.code !== "ENOENT") console.error("dlzmod: start after the update not noted:", e.message);
    return;
  }
  console.log("dlzmod: the start after the update reached the screen");
  DLZMOD_syncDir(dir);
}

// #65: an update is installed only after Install on the mixer's own screen. At every start the
// updater checks a package in DLZDATA/dlzmod-update and, without an approval, leaves it and writes
// "pending": "<record> <version>" (record: sha256 of the tar and its .sig together; version as in
// "installed", checked). Install writes that record to "approved" (DLZMOD_updateApprove); the
// updater installs at the next start only when the file is still the same. Pure part: {sum, version,
// approved} or null.
function DLZMOD_updatePendingFrom(f) {
  const m = /^([0-9a-f]{64}) (\S.*)$/.exec(f("pending"));
  return m ? { sum: m[1], version: m[2], approved: f("approved") === m[1] } : null;
}

// Install, from the mixer's own screen only (also in DLZMOD_SCREEN_ONLY): any device on the network
// could otherwise start an update file someone else put on the card. args.sum must be the pending
// record the screen asked about. Flushed to the card (DLZMOD_writeDurable): the next step is
// switching the mixer off. Then off and on by the switch on the back, not a restart from software,
// which often hangs at the next start (#81). The answer and the new status go to this screen.
function DLZMOD_updateApprove(args, send, dir = "/var/lib/dlzmod-update") {
  const reply = (cmd, data) => {
    try {
      send({ cmd: cmd, id: 0, data: data });
    } catch (e) {}
  };
  const result = (ok, text) => reply("DLZMOD_UPDATE_APPROVED", { ok: ok, text: text });
  const local = !!(send && send.dlzmodLocal === true);
  if (!local) return result(false, "Updates can only be installed\non the mixer's own screen.");
  const f = DLZMOD_updateFile(dir);
  const p = DLZMOD_updatePendingFrom(f);
  const a = args && typeof args === "object" ? args : {};
  if (!p || a.sum !== p.sum) return result(false, "This update is no longer waiting on the card.");
  // #56: Go Back runs first at the next start and drops an approval, so not both at once
  const r = DLZMOD_updateRevertFrom(f);
  if (r && r.asked) {
    return result(false, "Going back to " + r.version + " is chosen for the next start.\nChoose Don't Go Back first.");
  }
  try {
    if (!p.approved) DLZMOD_writeDurable(dir + "/approved", p.sum + "\n", 0o644);
  } catch (e) {
    console.error("dlzmod: update approval not saved:", e.message);
    return result(false, "The choice could not be saved on the card.\nTry again.");
  }
  console.log("dlzmod: update " + p.version + " approved on the screen");
  result(true, "Ready to install " + p.version + ".\nSwitch the mixer off and on.");
  reply("DLZMOD_UPDATE_STATUS", DLZMOD_updateStatusFrom(f, local));
}

function DLZMOD_updateFile(dir) {
  const fs = require("fs");
  return (name) => {
    try {
      return fs.readFileSync(dir + "/" + name, "utf8").split("\n")[0].trim();
    } catch (e) {
      return "";
    }
  };
}

// called first thing in GUI_LOADED; send is the loading screen's own channel. Also the card check's
// failure (sd-system/dlzmod-cardcheck, before the FPGA loader): its screen text in /run, every start;
// and the question for an update that waits for Install (DLZMOD_UPDATE_ASK), on the mixer's own
// screen only, every time it loads until Install (Later only closes it)
function DLZMOD_updateNoteSend(send, dir = "/var/lib/dlzmod-update", cardNote = "/run/dlzmod-cardcheck") {
  try {
    const card = DLZMOD_updateFile(require("path").dirname(cardNote))(require("path").basename(cardNote));
    if (card) send({ cmd: "DLZMOD_CARD_NOTE", id: 0, data: card });
  } catch (e) {
    console.error("dlzmod: card note:", e.message);
  }
  try {
    const f = DLZMOD_updateFile(dir);
    const local = !!(send && send.dlzmodLocal === true);
    // the mixer's own screen, for the question right after an upload (#207, DLZMOD_uploadAsk)
    if (local) DLZMOD_updateNoteSend.screen = send;
    if (local) DLZMOD_startReached(dir);
    const status = DLZMOD_updateStatusFrom(f, local);
    send({ cmd: "DLZMOD_UPDATE_STATUS", id: 0, data: status });
    const note = DLZMOD_updateNoteFrom(f);
    if (note) send({ cmd: "DLZMOD_UPDATE_NOTE", id: 0, data: note });
    if (local && status.pending && !status.pending.approved) {
      send({ cmd: "DLZMOD_UPDATE_ASK", id: 0, data: status.pending });
    }
    // #55: what the last check for a new release found (the screen's dot on the cogwheel)
    if (local) send({ cmd: "DLZMOD_RELEASE_STATE", id: 0, data: DLZMOD_relPublic() });
  } catch (e) {
    console.error("dlzmod: update note:", e.message);
  }
}

// #343: the mixer's screen from its connection, not only from GUI_LOADED (stock app.js sends that
// once per run of the screen: after evolve-node alone restarts, the screen reconnects and sends no
// more, so .screen stayed unset). Called from the TCP handler for each connection on port 89
// (patch.py); only loopback ones count (stamped dlzmodLocal; the port listens on loopback only,
// DLZMOD_listen89, and its only Mackie client is the screen). GUI_LOADED still sets it too. Another
// local client (a tool over SSH, the sandbox's pair.js) is the newest while it is open; its close
// hands back to the newest one still open, so the screen is not lost. The screen hears the release
// state right away (as from GUI_LOADED, which a lone restart never sends): the update dot and its
// online state then follow the network again (DLZMOD_relNetTick)
function DLZMOD_screenConnect(send, socket) {
  try {
    if (!(send && send.dlzmodLocal === true)) return false;
    const live = DLZMOD_screenConnect.live || (DLZMOD_screenConnect.live = []);
    live.push(send);
    DLZMOD_updateNoteSend.screen = send;
    if (socket && typeof socket.once === "function") {
      socket.once("close", () => {
        const i = live.indexOf(send);
        if (i >= 0) live.splice(i, 1);
        if (DLZMOD_updateNoteSend.screen === send) DLZMOD_updateNoteSend.screen = live[live.length - 1] || null;
      });
    }
    try {
      send({ cmd: "DLZMOD_RELEASE_STATE", id: 0, data: DLZMOD_relPublic() });
    } catch (e) {}
    return true;
  } catch (e) {
    return false;
  }
}

// the OK: what is there now counts as shown (atomic writes; a failure only means it shows again).
// Flushed to the card right away, file and folder: the mixer is switched off by cutting the power,
// and the card's root is ext4 in writeback mode with commit=10, so a write that is only in the page
// cache is lost when the mixer is switched off soon after the OK (the popup came back
// [device]; after waiting a minute it did not).
function DLZMOD_updateNoteSeen(dir = "/var/lib/dlzmod-update") {
  const fs = require("fs");
  const f = DLZMOD_updateFile(dir);
  const put = (name, value) => {
    const tmp = dir + "/" + name + ".dlzmod-new";
    const fd = fs.openSync(tmp, "w");
    try {
      fs.writeFileSync(fd, value + "\n");   // all of it (writeSync may write less)
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, dir + "/" + name);
  };
  // only what changed: any client can send the OK, and a burst of them must not mean a burst of
  // synced writes on the card
  let renamed = false;
  try {
    if (f("installed") && f("installed") !== f("shown")) {
      put("shown", f("installed"));
      renamed = true;
    }
    if (f("failed") && f("failed") !== f("shown-failed")) {
      put("shown-failed", f("failed"));
      renamed = true;
    }
  } catch (e) {
    console.error("dlzmod: update note not marked shown:", e.message);
  }
  if (!renamed) return;
  // the renames (also the first one when the second put failed): fsync of the folder (Linux; not
  // possible on Windows, where the tests run)
  try {
    const d = fs.openSync(dir, "r");
    try {
      fs.fsyncSync(d);
    } finally {
      fs.closeSync(d);
    }
  } catch (e) {
    if (process.platform !== "win32") console.error("dlzmod: update note folder not flushed:", e.message);
  }
}

// Network panel (Mod tab): Wi-Fi through a USB stick (NetworkManager) and SSH. The screen sends one
// command, DLZMOD_NET {op, ...} (patched into server.js's command table); the answers go back to
// that screen only: DLZMOD_NET_STATE (status), DLZMOD_WIFI_LIST (scan), DLZMOD_NET_RESULT (outcome
// of an action, shown as a popup). Passwords never go on a command line (visible in ps), into a hub
// key (sent to every client) or into a log line: the Wi-Fi password goes straight into a root-only
// NetworkManager keyfile, the SSH password into chpasswd's stdin. (Stock logs incoming commands
// only at VERBOSITY >= 2, which the mixer does not set.) Programs run without a shell (execFile),
// so a network name is never parsed as a command.
// Changes only from the mixer itself, also with pairing (#45): a paired phone must not set the root
// password or pair more devices. server.js's socket.io (ua) and
// TCP (da) connections stamp their send function with dlzmodLocal (patch.py): the device's screen
// connects to 127.0.0.1. Others only get the status.
function DLZMOD_isLocal(address) {
  return /^(127\.|::1$|::ffff:127\.)/.test(String(address || ""));
}

// #47 (notes/system.md, "Access and security"): stock's file commands take paths and names from any client and use them
// as root without a check, so any device on the network could delete, move, write or read any file
// (and undo the mod's patches). patch.py runs every command through DLZMOD_cmdAllowed and every
// plain key through DLZMOD_keyAllowed first.
// - deleting and renaming (recordings, presets, snapshots): from the mixer's own screen (the
//   dlzmodLocal stamp) and from paired devices (dlzmodPaired, #48), recordings only inside the
//   recordings folders
// - loading samples from a path, formatting the USB stick, a factory reset and restarting the screen
//   (RESTART_GUI: a few in a row run evolve-app into systemd's start limit, the screen stays dark
//   until a power cycle): only from the mixer's own screen
// - installing a mod update (#65), going back (#56), deleting the installer's backup (#57) or a new
//   Bluetooth name (#17): only from the mixer's own screen, always (also not paired devices)
// - for everyone: preset folders only Mackie's own, names only plain names (no folder in them)
// - from other devices: a track to play only from the SD card or the USB stick
const DLZMOD_SCREEN_ONLY = ["MEDIA_DELETE", "MEDIA_RENAME", "PRESET_DELETE", "PRESET_RENAME", "SNAP_DELETE",
  "SNAP_RENAME", "SAMPLE_LOAD", "SAMPLE_PREVIEW_START", "FORMAT_USB", "FACTORY_RESET", "RESET", "RESTART_GUI",
  "DLZMOD_UPDATE_APPROVE", "DLZMOD_UPDATE_REVERT", "DLZMOD_BACKUP_DELETE", "DLZMOD_BT_NAME_SET"];
const DLZMOD_PAIRED_FILES = ["MEDIA_DELETE", "MEDIA_RENAME", "PRESET_DELETE", "PRESET_RENAME", "SNAP_DELETE", "SNAP_RENAME"];
// server.js's recordings folders (full-size, XS), on the SD card and the USB stick
const DLZMOD_REC_DIRS = ["DLZ_Creator_Recordings", "DLZ_Creator_XS_Recordings"];
const DLZMOD_PRESET_TYPES = ["ch", "comp", "del", "ds", "eq", "gate", "rev", "snaps"];
const DLZMOD_RAW_NAME = ["PRESET_READ", "PRESET_DELETE", "PRESET_RENAME", "SNAP_LOAD", "SNAP_DELETE", "SNAP_RENAME"];
const DLZMOD_RAW_NEW_NAME = ["PRESET_RENAME", "MEDIA_RENAME"];

// a file name on its own: not empty, no folder separator, no NUL, not "." or ".." ("Vocals..." is fine:
// without a separator dots cannot leave the folder)
function DLZMOD_plainName(n) {
  return typeof n === "string" && n !== "" && !/[\/\\\0]/.test(n) && n !== "." && n !== "..";
}

// path (as stock takes it: "sd:" / "usb:" prefixes, "\" as separator) inside one of the media roots
// (mount points, "-" when nothing is mounted), and not the root itself; with subs: inside one of
// those folders on a medium, and not the folder itself
function DLZMOD_inMedia(p, roots, subs) {
  if (typeof p !== "string" || p.includes("\0")) return false;
  const path = require("path");
  let f = p.replace(/\\/g, "/");
  const m = /^(sd|usb):\/*/.exec(f);
  if (m) {
    const root = roots[m[1] === "sd" ? 0 : 1];
    if (!root || root === "-") return false;
    f = root + "/" + f.slice(m[0].length);
  }
  f = path.resolve("/", f);
  return roots.some((r) => {
    if (!r || r === "-") return false;
    return (subs || [""]).some((s) => {
      const rel = path.relative(path.resolve(r, s), f);
      return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
    });
  });
}

// "" = allowed, else the reason it is refused (logged; the client gets false)
function DLZMOD_cmdAllowed(handlers, cmd, args, send, roots) {
  if (!Object.prototype.hasOwnProperty.call(handlers, cmd)) return "not a command";
  const a = args && typeof args === "object" ? args : {};
  const local = !!(send && send.dlzmodLocal === true);
  const paired = !local && !!(send && send.dlzmodPaired === true);
  if (!local && DLZMOD_SCREEN_ONLY.includes(cmd) && !(paired && DLZMOD_PAIRED_FILES.includes(cmd))) {
    return "only on the mixer's own screen";
  }
  if (paired && /^MEDIA_(DELETE|RENAME)$/.test(cmd) && !DLZMOD_inMedia(a.path, roots, DLZMOD_REC_DIRS)) {
    return "not in a recordings folder";
  }
  if (/^PRESET_/.test(cmd) && !DLZMOD_PRESET_TYPES.includes(a.type)) return "not a preset folder";
  // a snapshot file's keys are set by the server itself when it is loaded (SNAP_LOAD), past
  // DLZMOD_keyAllowed: other devices save snapshots with SNAP_SAVE (the server's own state), they
  // do not write the file directly
  if (!local && cmd === "PRESET_WRITE" && a.type === "snaps") return "only on the mixer's own screen";
  // names stock uses as they come (saving and a snapshot's new name go through its own cleanup, st())
  if (DLZMOD_RAW_NAME.includes(cmd) && !DLZMOD_plainName(a.name)) return "not a plain name";
  if (DLZMOD_RAW_NEW_NAME.includes(cmd) && !DLZMOD_plainName(a.newName)) return "not a plain name";
  if (!local && cmd === "MEDIA_SWITCH_TRACK" && !DLZMOD_inMedia(a.path, roots)) return "not on the SD card or USB stick";
  return "";
}

// plain key/value messages (stock stores and relays every key): no prototype keys; keys with a file
// path dspserver opens or records to only from the screen; the System Lock PIN (`lock`: setting,
// changing or removing it) only from the screen (#45: other devices still receive it, Mackie's web
// UI needs it for its own lock screen); the theme and its colours (#21) only from the screen (the
// mixer's own look; a browser shows it and follows a change); the channel the EQ spectrum measures
// (#131, dlzmod.rta: the screen's EQ page) only from the screen; track names (multitrack file names)
// from other devices plain
function DLZMOD_keyAllowed(key, value, send) {
  const local = !!(send && send.dlzmodLocal === true);
  if (key === "__proto__" || key === "constructor" || key === "prototype") return DLZMOD_keyRefused(key, "reserved name");
  // #20: whether the mixer sleeps is the server's to say (DLZMOD_sleepSet), from no client
  if (key === "dlzmod.sleep") return DLZMOD_keyRefused(key, "the server's own");
  if (!local && /(^|\.)(file|recFile|currentFileName)$/i.test(key)) return DLZMOD_keyRefused(key, "a file name from another device");
  if (!local && (key === "lock" || /^dlzmod\.(theme|bgColor|faderColor|rta)$/.test(key))) {
    return DLZMOD_keyRefused(key, "only from the mixer's own screen");
  }
  // from other devices only: the screen keeps stock's names ("Mic 1/2" typed on the mixer stays as is)
  if (!local && /^[ip]\.[^.]+\.name$/.test(key) && typeof value === "string" && value !== "" && !DLZMOD_plainName(value)) {
    return DLZMOD_keyRefused(key, "a name that is not a plain file name");
  }
  return true;
}

// A refused key is dropped; one line says which and why, never its value. A phone can send many:
// one line every 12 seconds, the refusals between only counted into the next line. Monotonic: a clock
// set back (the Time tab, a first sync) must not silence it.
function DLZMOD_keyRefused(key, why, now = DLZMOD_monoNow) {
  const l = DLZMOD_keyRefused.log || (DLZMOD_keyRefused.log = { at: 0, held: 0 });
  const t = now();
  if (t - l.at < 12000) {
    l.held++;
    return false;
  }
  l.at = t;
  console.log("dlzmod: key refused: " + String(key).slice(0, 60).replace(/[^ -~]/g, "?") + " (" + why + ")" +
    (l.held ? ", " + l.held + " more since the last line" : ""));
  l.held = 0;
  return false;
}

// #23: which level each channel knob (XS) or fader (full-size), and each knob next to the screen on
// the Overview, controls. faderlink sends a knob or fader move as the level key of the control's stock
// channel (its table, notes/components/faderlink.md "Faders"), over its socket.io connection; the
// screen talks over TCP :89. The knobs next to the screen are the app's (MainMixer's knob list,
// DLZMOD_ctlSideKnobs there): nothing to do here. dlzmod.controls (Settings, Knobs / Faders) holds the
// controls set elsewhere as "stock=level" pairs, e.g. "s=m,m=s", so a backup means the same on both
// models. Per model: every control's stock level (the channel knobs or faders first, then the knobs
// next to the screen: the phones, on the XS also 9/10 and 11/12), and the levels a control can take;
// a value that does not fit the model, or gives one level two controls, counts as stock. The app has
// the same tables (dlzmod.js DLZMOD_ctlControls, ...Channels, ...Knobs, ...Map; test-dlzmod.js checks
// they match on both models, #285).
function DLZMOD_ctlStock(lite) {
  return lite ? ["i.0", "i.1", "p.0", "p.1", "s", "a.0", "a.1", "v.0", "v.1"]
    : ["i.0", "i.1", "i.2", "i.3", "p.0", "p.1", "p.2", "s", "m", "a.0", "a.1", "a.2", "a.3"];
}

// how many of them are faderlink's channel knobs or faders
function DLZMOD_ctlKnobs(lite) {
  return lite ? 5 : 9;
}

function DLZMOD_ctlChannels(lite) {
  return lite ? ["i.0", "i.1", "p.0", "p.1", "s", "v.0", "v.1", "m", "a.0", "a.1"] : DLZMOD_ctlStock(!1);
}

// the channel each control controls, in the order of DLZMOD_ctlStock
function DLZMOD_ctlMap(raw, lite) {
  const stock = DLZMOD_ctlStock(lite), chans = DLZMOD_ctlChannels(lite);
  const map = stock.slice();
  for (const pair of String(raw || "").split(",")) {
    const [from, to] = pair.split("=");
    const n = stock.indexOf(from);
    if (n >= 0 && chans.includes(to)) map[n] = to;
  }
  return new Set(map).size === map.length ? map : stock;
}

function DLZMOD_ctlLocalSio(conn) {
  const send = conn && conn.send;
  return !!(send && send.dlzmodLocal === true && send.dlzmodSio === true);
}

// Stock refuses LR's solo ("not supported"): LR has none. It refused Samples' mute too, but the mod
// gives the pads a mute on the screen (#276) and the hub keeps it (patch.py), so a knob or fader on
// the pads mutes them as well. var, not const: setDataKey (DLZMOD_ctlLeds) may run before this file's
// lines do
var DLZMOD_CTL_NONE = ["m.solo"];
var DLZMOD_CTL_LED = ["mute", "solo", "colorhex"];
// the channel colours by their number (`<ch>.color`, 1-10), as the screen draws them. Stock keeps a
// colorhex only for the inputs, players and Samples; 9/10, 11/12 and LR have the number alone
var DLZMOD_CTL_COLORS = ["#ea1a5b", "#ee3524", "#f0582a", "#f9a42b", "#ffc909", "#9ccc56", "#85cca9", "#21baac",
  "#1ba9d5", "#a276b3"];
var DLZMOD_CTL_AUX = ["#ea1a5b", "#ffc909", "#85cca9", "#a276b3"];

// what a control's LED shows for its chosen channel: that channel's state (none: off; the colour from
// its number, else the grey of a channel without a colour)
function DLZMOD_ctlLedOf(ch, what, get) {
  const v = get(ch + "." + what);
  if (what === "colorhex" && v === undefined) {
    // the phones without a colour number: Mackie's own for each (app.js, getAuxColor)
    const aux = /^a\.(\d)$/.exec(ch);
    return DLZMOD_CTL_COLORS[Number(get(ch + ".color")) - 1] || (aux && DLZMOD_CTL_AUX[aux[1]]) || "#c2c2c2";
  }
  return v === undefined || DLZMOD_CTL_NONE.includes(ch + "." + what) ? (what === "colorhex" ? "#c2c2c2" : 0) : v;
}

// A level, mute or solo from faderlink goes to the channel its control is set to. Only from a local
// socket.io connection (faderlink; dspserver sends none of these) and only keys of a control's stock
// channel. A button sends the new state, the opposite of its LED, and the LED shows the chosen channel
// (DLZMOD_ctlLeds), so the value is right for any channel. A button for what the chosen channel does
// not have (LR's solo) does nothing, and its LED is put back. All renames first, then the new keys, so
// two controls that swapped do not overwrite each other. faderlink keeps its own copy of the levels,
// which a side knob (K.N) steps from: it gets the moved level under the chosen channel's key, and the
// stock channel's own level back, or that knob's next click jumps to the old value (a level moved in
// the same message, two knobs that swapped, wins over its old value).
function DLZMOD_ctlRemap(msg, conn, get = globalThis.getDataKey, lite = globalThis.isDLZLite) {
  try {
    if (!msg || typeof msg !== "object" || !DLZMOD_ctlLocalSio(conn)) return;
    const stock = DLZMOD_ctlStock(!!lite);
    const map = DLZMOD_ctlMap(get("dlzmod.controls"), !!lite);
    const moved = [], back = {}, olds = [];
    for (const key of Object.keys(msg)) {
      const m = /^(.+)\.(mix|mute|solo)$/.exec(key);
      const n = m ? stock.indexOf(m[1]) : -1;
      // a knob next to the screen on its own level sends that level's key too: not a channel knob's
      if (n < 0 || n >= DLZMOD_ctlKnobs(!!lite) || map[n] === stock[n]) continue;
      const to = map[n] + "." + m[2];
      if (DLZMOD_CTL_NONE.includes(to)) back[key] = DLZMOD_ctlLedOf(map[n], m[2], get);
      else moved.push([to, msg[key]]);
      if (m[2] === "mix") {
        back[to] = msg[key];
        olds.push(key);
      }
      delete msg[key];
    }
    for (const key of olds) if (!(key in back) && get(key) !== undefined) back[key] = get(key);
    for (const [key, value] of moved) msg[key] = value;
    DLZMOD_ctlFaderSend(back);
  } catch (e) {
    console.error("dlzmod: controls:", e.message);
  }
}

// faderlink's connection: the local socket.io one that sends btStatus, which faderlink does when the
// hub gives it settings.bt.enabled, right after it connects; dspserver has no such message
// (notes/components/faderlink.md). The LED keys go to it alone: to dspserver a mute is the sound.
var DLZMOD_ctlFader = null;

// #342: faderlink's connection ending (it crashed, or was stopped) clears DLZMOD_ctlFader, or the
// mixer could go to sleep with nothing left to wake it. Only when it is still the current one: a
// restarted faderlink has taken the old one's place already. Asleep, the mixer wakes. A faderlink
// that hangs with its connection up is not seen here: a press on the screen wakes the mixer then
// (DLZMOD_sleepCommand). Called for every socket.io connection (patch.py); only the current one matters.
function DLZMOD_ctlWatch(socket, conn) {
  try {
    if (!socket || typeof socket.on !== "function") return;
    socket.on("disconnect", () => DLZMOD_ctlGone(conn));
  } catch (e) {
    console.error("dlzmod: controls:", e.message);
  }
}

function DLZMOD_ctlGone(conn, get = globalThis.getDataKey, set = globalThis.setDataKey, lite = globalThis.isDLZLite) {
  try {
    if (!conn || conn !== DLZMOD_ctlFader) return;
    DLZMOD_ctlFader = null;
    console.log("dlzmod: controls: faderlink disconnected");
    if (DLZMOD_sleepState().on) DLZMOD_sleepSet(false, get, set, lite);
  } catch (e) {
    console.error("dlzmod: controls:", e.message);
  }
}

// after what stock sends, so the LED keys win over the stock channel's own
function DLZMOD_ctlFaderSend(msg, fader = DLZMOD_ctlFader) {
  if (!fader || !Object.keys(msg).length) return;
  setImmediate(() => {
    try {
      fader.send(msg);
    } catch (e) {
      console.error("dlzmod: controls:", e.message);
    }
  });
}

// The controls' map for a dlzmod.controls value and model, and whether it moves any channel knob or
// fader; the last one kept (#285: worked out once per choice, not for every message)
function DLZMOD_ctlMapOf(raw, lite) {
  const id = (lite ? "x:" : "f:") + String(raw || ""), c = DLZMOD_ctlMapOf.last;
  if (c && c.id === id) return c;
  const stock = DLZMOD_ctlStock(lite), map = DLZMOD_ctlMap(raw, lite);
  return (DLZMOD_ctlMapOf.last = { id, stock, map, moved: stock.slice(0, DLZMOD_ctlKnobs(lite)).some((s, n) => map[n] !== s) });
}

// The LEDs under a control (mute, solo, colour) show its chosen channel: faderlink gets that channel's
// state under the control's stock keys, whenever either changes, after a change of dlzmod.controls
// (all of them; back to stock: the stock values again), and when faderlink (re)connects. Called with
// every message stock sends out, inside stock's own paths (setDataKey): an error of ours is caught.
// A faderlink that restarts sends btStatus again and takes the place of the old connection. With no
// channel knob or fader moved, an ordinary message's keys are not looked at (#285).
function DLZMOD_ctlLeds(msg, conn, get = globalThis.getDataKey, lite = globalThis.isDLZLite) {
  try {
    // DLZMOD_CTL_LED still undefined: setDataKey ran before this file's lines did; nothing set yet
    if (!msg || typeof msg !== "object" || !DLZMOD_CTL_LED) return;
    const fader = "btStatus" in msg && DLZMOD_ctlLocalSio(conn);
    // a change of the choice: every control (back to stock too); faderlink (re)connected: the moved ones
    const all = "dlzmod.controls" in msg;
    if (!fader && !all && !DLZMOD_ctlFader) return;
    const { stock, map, moved } = DLZMOD_ctlMapOf(get("dlzmod.controls"), !!lite);
    if (!fader && !all && (!moved || !Object.keys(msg).some((k) => /\.(mute|solo|colorhex|color)$/.test(k)))) return;
    if (fader) DLZMOD_ctlFader = conn;
    if (!DLZMOD_ctlFader) return;
    const out = {};
    stock.slice(0, DLZMOD_ctlKnobs(!!lite)).forEach((s, n) => {
      if (!all && map[n] === s) return;
      for (const what of DLZMOD_CTL_LED) {
        const own = (c) => c + "." + what in msg || (what === "colorhex" && c + ".color" in msg);
        if (all || fader || own(s) || own(map[n])) out[s + "." + what] = DLZMOD_ctlLedOf(map[n], what, get);
      }
    });
    // #20: asleep, the LEDs stay dark (waking sends them all, as the controls show them)
    if (!DLZMOD_sleepState().on) DLZMOD_ctlFaderSend(out);
  } catch (e) {
    console.error("dlzmod: controls:", e.message);
  } finally {
    DLZMOD_buttonOut(msg, conn, get);
    // #20: asleep, what lights an LED goes dark again after it
    DLZMOD_sleepOut(msg, get, lite);
  }
}

// #331 Button Brightness: Home, REC and AUTOMIX follow settings.brightness.button, which stock never
// changes (0.7: 88 %) and has no slider for. The GD32 turns it into 0.6 + 0.4 × value, clamped to
// 0..1, and below -1.5 into off (notes/components/faderlink.md), so -1.5 + 2.5 × v gives v × 100 %:
// dlzmod.button (0..1, the screen's slider) is the LEDs' own level, 0 off. Sent to faderlink alone,
// never into the state's settings.brightness.button: an older mod or stock, with no slider to undo
// it, finds stock's 0.7 there. Sent when faderlink (re)connects (after the hub's own value), when
// dlzmod.button changes and when anything sets the stock key; asleep, waking sends it.
// The one key sets all three, REC's red and AUTOMIX's colour too [device, XS]: while recording or
// AUTOMIX is on (DLZMOD_BUTTON_ACTIVE), at least stock's level, asleep as well, so a dark slider or
// sleep never hides them; Home rises with them (no key tells it apart). AUTOMIX on is amix (the
// window's toggle); hw_amix is only its window being open [device, XS]: not counted.
var DLZMOD_BUTTON_DEFAULT = 0.88;
var DLZMOD_BUTTON_ACTIVE = ["hw_rec", "amix"];

function DLZMOD_buttonLevel(v) {
  const x = typeof v === "number" && isFinite(v) ? Math.min(1, Math.max(0, v)) : DLZMOD_BUTTON_DEFAULT;
  return x <= 0 ? DLZMOD_SLEEP_OFF : Math.round((2.5 * x - 1.5) * 1000) / 1000;
}

// what faderlink gets now: the owner's level (asleep: off), at least stock's while REC or AUTOMIX is on
function DLZMOD_buttonNow(get, asleep) {
  const level = asleep ? DLZMOD_SLEEP_OFF : DLZMOD_buttonLevel(get("dlzmod.button"));
  return DLZMOD_BUTTON_ACTIVE.some((k) => get(k)) ? Math.max(level, DLZMOD_buttonLevel(DLZMOD_BUTTON_DEFAULT)) : level;
}

function DLZMOD_buttonOut(msg, conn, get = globalThis.getDataKey) {
  try {
    if (!msg || typeof msg !== "object") return;
    // faderlink's own connect counts even when DLZMOD_ctlLeds stopped before taking the connection
    const fader = "btStatus" in msg && DLZMOD_ctlLocalSio(conn) ? conn : null;
    const to = fader || DLZMOD_ctlFader;
    const keys = ["dlzmod.button", "settings.brightness.button"].concat(DLZMOD_BUTTON_ACTIVE);
    if (to && (fader || keys.some((k) => k in msg))) {
      DLZMOD_ctlFaderSend({ "settings.brightness.button": DLZMOD_buttonNow(get, DLZMOD_sleepState().on) }, to);
    }
  } catch (e) {
    console.error("dlzmod: button brightness:", e.message);
  }
}

// #238: a knob only drives keys in faderlink's own table, so a mod page points knob N at
// DLZMOD_KNOB_KEYS[N] (listed there, on both models, used by neither audio graph; faderlink.md, "Knob
// stand-ins"). Its changes are caught here: they stay out of the state, the broadcast and the save,
// and the screen gets the steps (DLZMOD_knobStep), where the mod key's law is known. Counted in
// DLZMOD_KNOB_STEPs, as faderlink counts: one click can be several. Only from the mixer itself and
// only while the knob is on the key; otherwise it is an ordinary key.
// faderlink keeps its own copy, so it is put back on the middle when a page takes the knob and
// before it nears an end. A change sent before that arrives after it, still from the old place:
// each value counts from whichever place it is nearer. A jump no turn makes (faderlink restarted)
// moves nothing.
const DLZMOD_KNOB_KEYS = ["a.0.pan", "a.1.pan", "f.0.pan", "f.1.pan"];
const DLZMOD_KNOB_STEP = 0.0125;
function DLZMOD_knobCatch(key, value, hub, get = globalThis.getDataKey, set = globalThis.setDataKey) {
  const s = (DLZMOD_knobCatch.state = DLZMOD_knobCatch.state || DLZMOD_KNOB_KEYS.map(() => ({ at: 0.5, was: null })));
  const taken = /^K\.([0-3])\.key$/.exec(key);
  if (taken) {
    const n = +taken[1];
    if (value === DLZMOD_KNOB_KEYS[n] && get(key) !== value) {
      s[n] = { at: 0.5, was: null };
      set(value, 0.5);
    }
    return false;
  }
  const n = DLZMOD_KNOB_KEYS.indexOf(key);
  if (n < 0 || !(hub && hub.send && hub.send.dlzmodLocal === true) || !Number.isFinite(value)) return false;
  if (get("K." + n + ".key") !== key) return false;
  const k = s[n];
  const late = k.was !== null && Math.abs(value - k.was) < Math.abs(value - k.at);
  if (!late) k.was = null;
  const from = late ? "was" : "at";
  const steps = Math.round((value - k[from]) / DLZMOD_KNOB_STEP);
  if (Math.abs(steps) > 24) {
    s[n] = { at: 0.5, was: null };
    set(key, 0.5);
    return true;
  }
  k[from] += steps * DLZMOD_KNOB_STEP;
  if (steps) hub.broadcast("message", { cmd: "DLZMOD_KNOB", id: 0, data: { knob: n, steps } });
  if (k.was === null && Math.abs(k.at - 0.5) > 0.25) {
    k.was = k.at;
    k.at = 0.5;
    set(key, 0.5);
  }
  return true;
}

// #20 Sleep mode: the screen and the LEDs off, the sound and everything else running. The screen's
// backlight off at the driver (bl_power 4: fully dark, notes/hardware.md; the brightness slider's
// lowest level is not); the LEDs off with keys sent to faderlink alone (DLZMOD_ctlFaderSend), never
// into the state: a switch-off while asleep saves nothing dark. The GD32 turns lit, button, k and pad
// 0..1 into 60..100 % and anything below -1.5 into off, dim 0 into off (notes/components/faderlink.md):
// those get -2 and 0, and the states and colours go off or black too. A pad set to Sleep (a pad's
// Control mode, ctrl.mode "sleep") stays lit, dimly (its idle colour, the pads at their lowest), to show where to press.
// Home, REC and AUTOMIX keep a faint red glow no key turns off (the LED hardware, faderlink.md).
// Asleep: any button, pad, knob or fader wakes the mixer; a button or pad press that wakes does
// nothing else, a knob or fader keeps working. A touch wakes it too and does nothing else (the screen
// drops it and sends {wake: 1}, dlzmod.js).
// dlzmod.sleep (0/1) says it to the screens; only this server sets it. dlzmod.sleepAfter: minutes
// without a hand on the mixer before it sleeps by itself (0: never), not while it records.
var DLZMOD_SLEEP_BL = "/sys/class/backlight/backlight/bl_power";
var DLZMOD_SLEEP_OFF = -2;    // lit, button, k, pad: off (at 0 the GD32 still lights them at 60 %)
var DLZMOD_SLEEP_GLOW = 1;    // the sleep pad keeps its idle colour (stock's already dimmed one), at the pads' lowest brightness (0)
var DLZMOD_SLEEP_CMDS = ["PADPRSD", "HWREC", "ALT", "BMSG"];
var DLZMOD_SLEEP_TOUCH_MS = 10000;   // the screen reports touches at most this often (dlzmod.js)

// on: asleep; last: the last hand on the mixer (monotonic ms); eat: presses whose release is dropped
// too; banks: the pad banks sent dark (a bank changed while asleep: each gets its colours back)
function DLZMOD_sleepState() {
  return (DLZMOD_sleepState.s = DLZMOD_sleepState.s || { on: false, last: DLZMOD_monoNow(), eat: {}, banks: [], timer: null });
}

// the pads of a bank (the bank shown: the ones with LEDs): B.<bank>.<n>. as long as the state has them
function DLZMOD_sleepPads(get, bank = get("bank")) {
  const out = [];
  for (let n = 0; n < 16 && get(`B.${bank}.${n}.mode`) !== undefined; n++) out.push(`B.${bank}.${n}.`);
  return out;
}

function DLZMOD_sleepPadIs(prefix, get) {
  return get(prefix + "mode") === 1 && get(prefix + "ctrl.mode") === "sleep";
}

// a #rrggbb colour times f (the sleep pad's glow, DLZMOD_SLEEP_GLOW); anything else: black
function DLZMOD_sleepDim(hex, f) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return "#000000";
  const n = parseInt(m[1], 16);
  return "#" + [16, 8, 0].map((s) => Math.round(((n >> s) & 255) * f).toString(16).padStart(2, "0")).join("");
}

// what faderlink gets to go dark: lit, button, k and pad off (-2), dim 0, the pads black (a sleep
// pad its idle colour, with the pads at their lowest brightness), the channel LEDs (mute, solo,
// colour, under the controls' stock keys) off, the knob rings black, nothing blinking. Colour and
// blink keys only when the state has them, so waking can give each back (settings.brightness.strip:
// stock never sends it, so it has no value to go back to; the channels' colour strips go dark black)
function DLZMOD_sleepLeds(get, lite) {
  const pads = DLZMOD_sleepPads(get), glow = pads.some((p) => DLZMOD_sleepPadIs(p, get));
  const off = DLZMOD_SLEEP_OFF;
  const out = { "settings.brightness.lit": off, "settings.brightness.dim": 0, "settings.brightness.k": off,
    "settings.brightness.button": DLZMOD_buttonNow(get, true), "settings.brightness.pad": glow ? 0 : off };
  const known = (key, v) => {
    if (get(key) !== undefined) out[key] = v;
  };
  for (const p of pads) {
    out[p + "colorhex"] = DLZMOD_sleepPadIs(p, get) ? DLZMOD_sleepDim(get(p + "colorhex"), DLZMOD_SLEEP_GLOW) : "#000000";
    known(p + "blink", 0);
  }
  for (const s of DLZMOD_ctlStock(!!lite).slice(0, DLZMOD_ctlKnobs(!!lite))) {
    out[s + ".mute"] = 0;
    out[s + ".solo"] = 0;
    out[s + ".colorhex"] = "#000000";
    known(s + ".blink", 0);
  }
  for (let n = 0; n < 5; n++) {
    known("K." + n + ".color", "#000000");
    known("K." + n + ".blink", 0);
  }
  return out;
}

// the same keys back as the state has them (the channel LEDs as the controls show them, #23), and
// the pads of every other bank sent dark while asleep
function DLZMOD_sleepWakeLeds(get, lite, banks = []) {
  const out = DLZMOD_sleepLeds(get, lite), { stock, map } = DLZMOD_ctlMapOf(get("dlzmod.controls"), !!lite);
  for (const bank of banks) {
    for (const p of DLZMOD_sleepPads(get, bank)) for (const k of ["colorhex", "blink"]) out[p + k] = 0;
  }
  for (const key of Object.keys(out)) {
    const m = /^(.+)\.(mute|solo|colorhex)$/.exec(key), n = m ? stock.indexOf(m[1]) : -1;
    if (n >= 0 && n < DLZMOD_ctlKnobs(!!lite)) out[key] = DLZMOD_ctlLedOf(map[n], m[2], get);
    else if (get(key) !== undefined) out[key] = get(key);
    else delete out[key];
  }
  // #331: the buttons at the owner's level, not the state's stock one
  out["settings.brightness.button"] = DLZMOD_buttonNow(get, false);
  return out;
}

function DLZMOD_sleepBacklight(off, write = require("fs").writeFileSync) {
  try {
    write(DLZMOD_SLEEP_BL, off ? "4" : "0");
  } catch (e) {
    console.error("dlzmod: sleep: backlight:", e.message);
  }
}

// on: true to sleep, false to wake. Nothing when it already is so. No sleep without faderlink
// connected: the control surface is the mixer's usual way back. A faderlink that disconnects later
// clears DLZMOD_ctlFader (DLZMOD_ctlGone) and wakes the mixer; a touch wakes it as well
function DLZMOD_sleepSet(on, get = globalThis.getDataKey, set = globalThis.setDataKey, lite = globalThis.isDLZLite,
  write) {
  const s = DLZMOD_sleepState();
  s.last = DLZMOD_monoNow();
  if (s.on === !!on) return;
  if (on && !DLZMOD_ctlFader) return console.error("dlzmod: sleep: no control surface connected, staying awake");
  s.on = !!on;
  console.log("dlzmod: sleep:", s.on ? "asleep" : "awake");
  DLZMOD_sleepBacklight(s.on, write);
  if (s.on) {
    s.banks = [get("bank")];
    DLZMOD_ctlFaderSend(DLZMOD_sleepLeds(get, lite));
  } else {
    DLZMOD_ctlFaderSend(DLZMOD_sleepWakeLeds(get, lite, s.banks));
    s.banks = [];
  }
  set("dlzmod.sleep", s.on ? 1 : 0);
}

// Asleep, whatever stock sends faderlink that would light an LED is sent dark again after it (called
// at the end of DLZMOD_ctlLeds, which sees every message stock sends out); faderlink (re)connected:
// all of it
function DLZMOD_sleepOut(msg, get = globalThis.getDataKey, lite = globalThis.isDLZLite) {
  try {
    const s = DLZMOD_sleepState();
    if (!msg || typeof msg !== "object" || !s.on || !DLZMOD_ctlFader) return;
    const dark = DLZMOD_sleepLeds(get, lite);
    if ("bank" in msg && !s.banks.includes(get("bank"))) s.banks.push(get("bank"));
    if ("btStatus" in msg || "bank" in msg) return DLZMOD_ctlFaderSend(dark);
    const out = {};
    for (const key of Object.keys(msg)) if (key in dark) out[key] = dark[key];
    DLZMOD_ctlFaderSend(out);
  } catch (e) {
    console.error("dlzmod: sleep:", e.message);
  }
}

// A command from the control surface (faderlink: the local socket.io connection): true = drop it.
// Awake: a press of a sleep pad puts the mixer to sleep, anything else counts as a hand on the mixer.
// Asleep: a press wakes it and is dropped. A press's release goes the same way as the press.
function DLZMOD_sleepCmd(m, conn, get = globalThis.getDataKey, set = globalThis.setDataKey, lite = globalThis.isDLZLite) {
  try {
    if (!m || !DLZMOD_SLEEP_CMDS.includes(m.cmd) || !DLZMOD_ctlLocalSio(conn)) return false;
    const s = DLZMOD_sleepState(), a = m.args && typeof m.args === "object" ? m.args : {};
    const id = m.cmd + ":" + (a.idx !== undefined ? a.idx : "");
    const press = a.val === undefined || a.val === 1;
    if (!press) {
      if (!s.eat[id]) return false;
      delete s.eat[id];
      return true;
    }
    if (s.on) {
      if (a.val === 1) s.eat[id] = true;
      DLZMOD_sleepSet(false, get, set, lite);
      return true;
    }
    // awake, a press of its own: a release still waited for was lost (faderlink restarted)
    delete s.eat[id];
    s.last = DLZMOD_monoNow();
    if (m.cmd === "PADPRSD" && !get("lock") && DLZMOD_sleepPadIs("B." + get("bank") + "." + a.idx + ".", get)) {
      DLZMOD_sleepSet(true, get, set, lite);
      // stayed awake (faderlink not known yet: the moment between its connect and its btStatus): the
      // press goes on as stock's instead of vanishing
      if (!s.on) return false;
      s.eat[id] = true;
      return true;
    }
  } catch (e) {
    console.error("dlzmod: sleep:", e.message);
  }
  return false;
}

// Keys from the control surface: a level or a knob's key counts as a hand on the mixer and wakes it,
// and goes on; a button (mute, solo, lock) that wakes it is taken out (its LED comes back with the
// rest on waking). Only those keys, and only from faderlink (DLZMOD_ctlFader): it also sends
// Bluetooth's state, and dspserver, also local, writes keys a knob may point at (a gain after Auto
// Gain); neither is a hand on the mixer. A pad sends pad.<n>.pressed next to its PADPRSD (both
// models' GD32 firmware): the command wakes and sleeps (DLZMOD_sleepCmd), so the key never does (a
// sleep pad's own key would wake the mixer it just put to sleep [device, XS]); asleep it is dropped
function DLZMOD_sleepButtonKey(key) {
  return key === "lock" || /\.(mute|solo)$/.test(key);
}

function DLZMOD_sleepPadKey(key) {
  return /^pad\./.test(key);
}

function DLZMOD_sleepInputKey(key, get) {
  if (DLZMOD_sleepButtonKey(key) || /\.mix$/.test(key)) return true;
  for (let n = 0; n < 5; n++) if (get("K." + n + ".key") === key) return true;
  return false;
}

function DLZMOD_sleepKeys(msg, conn, get = globalThis.getDataKey, set = globalThis.setDataKey, lite = globalThis.isDLZLite) {
  try {
    if (!msg || typeof msg !== "object" || !conn) return;
    const s = DLZMOD_sleepState();
    // a change from the screen or another device (a paired browser) is someone using the mixer too:
    // the idle timer starts again (it does not wake it: Sleep Now is the screen's, waking the hardware's)
    if (conn !== DLZMOD_ctlFader) {
      if (!s.on && !DLZMOD_ctlLocalSio(conn) && Object.keys(msg).length) s.last = DLZMOD_monoNow();
      return;
    }
    if (s.on) for (const key of Object.keys(msg)) if (DLZMOD_sleepPadKey(key)) delete msg[key];
    const keys = Object.keys(msg).filter((k) => DLZMOD_sleepInputKey(k, get));
    if (!keys.length) return;
    if (!s.on) {
      s.last = DLZMOD_monoNow();
      return;
    }
    for (const key of keys) if (DLZMOD_sleepButtonKey(key)) delete msg[key];
    DLZMOD_sleepSet(false, get, set, lite);
  } catch (e) {
    console.error("dlzmod: sleep:", e.message);
  }
}

// DLZMOD_SLEEP from a screen: {sleep: 1} (Sleep Now) from the mixer's own screen; {touch: 1}: a hand
// on its screen (the screen sends it at most every DLZMOD_SLEEP_TOUCH_MS while awake); {wake: 1}: a
// press on it while asleep (#342: the way back when the buttons and knobs hang with faderlink's
// connection still up)
function DLZMOD_sleepCommand(args, send, get = globalThis.getDataKey, set = globalThis.setDataKey) {
  if (!(send && send.dlzmodLocal === true) || !args || typeof args !== "object") return;
  if (args.sleep === 1) DLZMOD_sleepSet(true, get, set);
  else if (args.wake === 1) DLZMOD_sleepSet(false, get, set);
  else if (args.touch === 1 && !DLZMOD_sleepState().on) DLZMOD_sleepState().last = DLZMOD_monoNow();
}

// the idle timer's check: due to sleep (dlzmod.sleepAfter minutes without a hand on the mixer, not
// while it records). Only the screen's choices count (dlzmod.js, DLZMOD_sleepAfterItems): a device or
// a backup with 0.1 must not put the mixer back to sleep 10 s after every wake
var DLZMOD_SLEEP_AFTER = [10, 15, 30, 60];
function DLZMOD_sleepDue(get, now = DLZMOD_monoNow()) {
  const s = DLZMOD_sleepState(), min = get("dlzmod.sleepAfter");
  return !s.on && DLZMOD_SLEEP_AFTER.includes(min) && now - s.last >= min * 60000 && !DLZMOD_recBusy(get);
}

// the idle timer's tick: a dlzmod.sleep left at 1 while awake (saved by a switch-off while asleep,
// srv_data.json) back to 0, or the screen would drop every touch; then sleep when due
function DLZMOD_sleepTick(get = globalThis.getDataKey, set = globalThis.setDataKey) {
  if (!DLZMOD_sleepState().on && get("dlzmod.sleep")) set("dlzmod.sleep", 0);
  if (DLZMOD_sleepDue(get)) DLZMOD_sleepSet(true, get, set);
}

// once, when the server starts: the backlight on (a server that ended while asleep left it off),
// the tick at once and every 10 s
function DLZMOD_sleepStart(every = 10000) {
  const s = DLZMOD_sleepState();
  DLZMOD_sleepBacklight(false);
  const tick = () => {
    try {
      DLZMOD_sleepTick();
    } catch (e) {
      console.error("dlzmod: sleep:", e.message);
    }
  };
  tick();
  clearInterval(s.timer);
  s.timer = setInterval(tick, every);
}

// #25: a snapshot saved with three bands has no band 4 keys, and loading sets only the keys it has:
// the band would stay as it is. Such a snapshot means the band flat. Its values are the state's own
// (dB), per channel on its own: a file may be cut short.
// #60: the same for Hear Solo (a.N.dlzmodSolo): a headphone in a snapshot without it means stock's
// solo, on headphone 1 only.
// #24: the same for a stereo strip's own source (<strip>.dlzmodSrc): a strip in a snapshot without
// it takes the snapshot's src, as Mackie's (-1); the pads their pads only, Keep Pads on (found by
// s.pan: Mackie's SNAP_SAVE leaves every *.mix out of a snapshot), and not muted (#276: stock's hub
// never kept a mute of the pads from the screen).
function DLZMOD_snapEq(snap) {
  for (const k of Object.keys(snap)) {
    const m = /^((?:[ipv]\.\d+\.|[sm]\.)eq\.)b1\.gain$/.exec(k);
    if (m && !(m[1] + "b4.gain" in snap)) snap[m[1] + "b4.gain"] = 0;
    const a = /^a\.(\d+)\.send2usb$/.exec(k);
    if (a && !(`a.${a[1]}.dlzmodSolo` in snap)) snap[`a.${a[1]}.dlzmodSolo`] = a[1] === "0" ? 1 : 0;
    const s = /^([pv]\.\d+\.)src$/.exec(k) || /^(s\.)pan$/.exec(k);
    if (s && !(s[1] + "dlzmodSrc" in snap)) snap[s[1] + "dlzmodSrc"] = -1;
    if (k === "s.pan" && !("s.dlzmodPads" in snap)) snap["s.dlzmodPads"] = 1;
    if (k === "s.pan" && !("s.mute" in snap)) snap["s.mute"] = 0;
  }
}

// #18 ducking: its settings (the pad editor's Ducking page; graph-mod/dlzmod-graph.js reads them),
// global like settings.rec.autoDucking: put into Mackie's defaults next to that key (patch.py), so
// they are in the state from the start (a graph binding with a key not set would never apply, and
// the strips would never duck), out of snapshots, and set back by a factory reset. Stock's values:
// mic 1 the trigger at -25 dB (threshold 0.5), every strip ducked by -15 dB (depth 0.6) at stock's
// speed (1). Both models' strips: the keys of a strip a model has not are never read.
// app-mod/dlzmod.js has the same list (DLZMOD_duckKeys; test-dlzmod.js checks they match, #285)
function DLZMOD_duckKeys() {
  const k = { "dlzmod.duck.depth": 0.6, "dlzmod.duck.threshold": 0.5, "dlzmod.duck.speed": 1 };
  for (let i = 0; i < 4; i++) k[`dlzmod.duck.src.${i}`] = i === 0 ? 1 : 0;
  for (const s of ["i.0", "i.1", "i.2", "i.3", "p.0", "p.1", "p.2", "v.0", "v.1", "s"]) k[`dlzmod.duck.on.${s}`] = 1;
  return k;
}

function DLZMOD_duckDefaults(data) {
  Object.assign(data, DLZMOD_duckKeys());
}

// ms on Date.now()'s scale, but a clock that never jumps: waits measured with it (a medium's 10 s
// before read-only, the wrong-PIN pause) stay right when the clock is set back (by hand, #13, or
// chrony after a phone's time that was ahead); with Date.now() a medium stayed writable that long
function DLZMOD_monoNow() {
  const p = require("perf_hooks").performance;
  return p.timeOrigin + p.now();
}

// stock runs "wavfinalizer <unfinished> <final>" through a shell, built from file names on the card
// or stick: a name with ";" or "$(...)" would run as root. Same program, same arguments, no shell.
// #98: each file counts as a read-write use, so DLZMOD_roNow leaves the medium writable between files.
// #26: counted while it runs: the final file is being written, so no downloads (DLZMOD_recNoRead)
function DLZMOD_wavfinalize(src, dst) {
  DLZMOD_roLater.lastRw = DLZMOD_monoNow();
  DLZMOD_wavfinalize.running = (DLZMOD_wavfinalize.running || 0) + 1;
  return new Promise((resolve, reject) => {
    // counted down exactly once, also when execFile throws at once (bad arguments): a count left
    // standing would refuse every download until the next start
    const done = (e, out) => {
      DLZMOD_roLater.lastRw = DLZMOD_monoNow();
      DLZMOD_wavfinalize.running--;
      e ? reject(e) : resolve(out);
    };
    try {
      require("child_process").execFile("wavfinalizer", [src, dst], (e, out) => done(e, out));
    } catch (e) {
      done(e);
    }
  });
}

// #98: media back to read-only once nothing writes. Stock remounts a medium read-write to record,
// rename, delete or finish half-written recordings at the start, and never back (its fe() only logs
// "back to RO1"), so a card with a recordings folder stayed writable until switched off: "Volume was
// not properly unmounted", damaged files. Called (patched) at the end of a recording, when the
// sample recorder stops and from fe(). After `delay` ms every writable FAT medium under /tmp/mnt
// (server.js's mounts) is remounted read-only, unless something records, is paused, has a sample
// take still to keep or store, or was remounted read-write (or finalized a file) in the last 10 s (a
// recording starts with the remount and only then shows as recording); then it looks again every
// 10 s. A file still open for writing makes the kernel refuse (EBUSY): also again in 10 s. A new
// call restarts the wait.
function DLZMOD_roLater(delay = 10000) {
  const s = DLZMOD_roLater;
  clearTimeout(s.timer);
  s.timer = setTimeout(async () => {
    s.timer = null;
    // node 18 ends the whole server on an unhandled rejection
    const done = await DLZMOD_mountQueue(() => DLZMOD_roNow()).catch((e) => {
      console.error("dlzmod: read-only remount:", e.message);
      return false;
    });
    if (!done) DLZMOD_roLater();
  }, delay);
}

// every remount of the media, one after the other: a read-write remount asked for while the
// read-only one runs comes after it, so the medium ends up writable. The next one waits `limit` ms
// at most: a mount that hangs (a pulled stick) must not hold up every later recording start
function DLZMOD_mountQueue(fn, limit = 40000) {
  const s = DLZMOD_mountQueue;
  const run = (s.last || Promise.resolve()).then(() => fn());
  let timer;
  s.last = Promise.race([run.catch(() => {}), new Promise((resolve) => {
    timer = setTimeout(() => {
      console.error("dlzmod: a remount still runs after " + limit / 1000 + " s, the next ones go ahead");
      resolve();
    }, limit);
  })]).then(() => clearTimeout(timer));
  return run;
}

// stock's read-write remounts (patched); remount: the stock call, its result and errors as before.
// Noted when asked and again when done: one that waited in the queue still gets its 10 s
function DLZMOD_rw(remount) {
  const s = DLZMOD_roLater;
  s.lastRw = DLZMOD_monoNow();
  const run = DLZMOD_mountQueue(remount);
  run.then(() => (s.lastRw = DLZMOD_monoNow()), () => (s.lastRw = DLZMOD_monoNow()));
  return run;
}

// true when no medium is left writable; false: look again later. The remounts get `limit` ms in all
// (under the queue's 40 s, so the queue does not move on during this call); one not finished by then
// counts as not done: a mount stuck in the kernel (a pulled stick) ignores DLZMOD_run's timeout, and
// waiting for it would end the looking again for good. While it is stuck no second one is started
// for the same mount point (each would hang behind it, with its own process and pipes); accepted: a
// new medium mounted at that very point while the old mount still hangs stays writable, as stock
async function DLZMOD_roNow(mounts = "/proc/mounts", limit = 35000) {
  const s = DLZMOD_roLater;
  const get = (k) => globalThis.getDataKey(k);
  if (DLZMOD_monoNow() - (s.lastRw || 0) < 10000 || DLZMOD_recBusy(get)) return false;
  let rw;
  try {
    rw = DLZMOD_rwMedia(require("fs").readFileSync(mounts, "utf8"));
  } catch (e) {
    console.error("dlzmod: cannot read " + mounts + ":", e.message);
    return false;
  }
  // all media at once (one stuck medium does not keep the others from their turn), one deadline
  s.pending = s.pending || new Map();
  const runs = rw.map((m) => {
    let p = s.pending.get(m);
    if (!p) {
      const q = DLZMOD_run("/usr/bin/mount", ["-o", "remount,ro", m]);
      s.pending.set(m, q);
      q.then(() => s.pending.get(m) === q && s.pending.delete(m));   // DLZMOD_run never rejects
      p = q;
    }
    return [m, p];
  });
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, err: "the remount has not finished yet" }), limit);
  });
  let done = true;
  for (const [m, p] of runs) {
    const r = await Promise.race([p, late]);
    if (r.ok) {
      console.log("dlzmod: " + m + " read-only again");
    } else {
      done = false;
      // once per series: a writer holding a file open would log every 10 s
      if (!s.failLogged) console.error("dlzmod: " + m + " stays writable for now:", r.err.trim());
      s.failLogged = true;
    }
  }
  clearTimeout(timer);
  if (done) s.failLogged = false;
  return done;
}

// get: server.js's data keys. Recording, paused or saving; the sample recorder recording, or a take
// waiting for keep/discard or being stored: sample.rec.file is set from its start until dspserver
// has stored it (SAMPLE_REC_STORE waits for that) or it is discarded (SAMPLE_REC_RESET). Its state
// stays at keep/discard after a store, so the state alone would keep the medium writable
function DLZMOD_recBusy(get) {
  return !!get("hw_rec") || [1, 2, 3].includes(get("recState")) || get("sample.rec.state") === 1 ||
    !!get("sample.rec.file");
}

// mount points of the writable FAT media under /tmp/mnt in a /proc/mounts text
function DLZMOD_rwMedia(text) {
  const out = [];
  for (const line of text.split("\n")) {
    const f = line.split(" ");
    if (f.length < 4 || f[2] !== "vfat" || !f[3].split(",").includes("rw")) continue;
    const m = f[1].replace(/\\([0-7]{3})/g, (x, o) => String.fromCharCode(parseInt(o, 8)));
    if (m.startsWith("/tmp/mnt/")) out.push(m);
  }
  return out;
}

// express middleware in front of the static /srv: the originals kept next to the patched files
// (*.orig: Mackie's server.js and app.js, srv_data.json from install day) and atomic-write temp
// files are not served
function DLZMOD_noOrig(req, res, next) {
  let p = String(req.path || "");
  try {
    p = decodeURIComponent(p);
  } catch (e) {
    return res.status(400).end();
  }
  if (/\.(orig|dlzmod-new)[\/\\]*$/i.test(p)) return res.status(404).end();
  next();
}

// Control from other devices (#45). Stock lets anyone on the network control the mixer (both ports,
// no login). Here the mixer itself (the screen, dspserver, faderlink: all on localhost) keeps
// everything; other devices only while "Control from other devices" is on (Mod page, Remote Control)
// and once paired with the PIN shown there. A pairing gives the browser a random token (cookie,
// HttpOnly); the card keeps only its sha256. A random PIN pairs one device: a new one after each
// pairing. Or the owner's own PIN (6 digits, not an obvious one): it stays until changed, for pairing
// several devices without the screen. Wrong PINs, counted for all devices together: after 5 a pause
// of 60 s, doubling up to 15 min. Off forgets every device and the own PIN; "Forget all devices"
// forgets the devices (an own PIN stays, a random one is new); both drop paired connections.
// State in /var/lib/dlzmod-remote/state.json (root only; an update keeps it, a fresh card has none,
// so it starts off). The PIN never goes into a hub key or a log line, only to the screen.
// Port 89 listens on loopback only (DLZMOD_listen89): its only client is the screen.
function DLZMOD_pairDir() {
  return "/var/lib/dlzmod-remote";
}

function DLZMOD_pairHash(token) {
  return require("crypto").createHash("sha256").update(String(token)).digest("hex");
}

function DLZMOD_newPin() {
  return String(require("crypto").randomInt(0, 1000000)).padStart(6, "0");
}

// the state, read once per folder (the tests swap DLZMOD_pairDir); fails/until: the wrong-PIN pause, in memory
function DLZMOD_pair() {
  const p = DLZMOD_pair;
  const dir = DLZMOD_pairDir();
  if (p.dir !== dir) {
    let s = {};
    try {
      s = JSON.parse(require("fs").readFileSync(dir + "/state.json", "utf8")) || {};
    } catch (e) {}
    const pin = /^\d{6}$/.test(s.pin) ? s.pin : "";
    p.dir = dir;
    p.on = s.on === true && pin !== "";
    p.pin = p.on ? pin : "";
    p.own = p.on && s.own === true;
    p.tokens = p.on && Array.isArray(s.tokens) ? s.tokens.filter((t) => /^[0-9a-f]{64}$/.test(t)).slice(-16) : [];
    p.fails = 0;
    p.pauses = 0;
    p.until = 0;
  }
  return p;
}

function DLZMOD_pairSave(dir, s) {
  try {
    require("fs").mkdirSync(dir, { recursive: true, mode: 0o700 });
    DLZMOD_writeDurable(dir + "/state.json", JSON.stringify({ on: s.on, pin: s.pin, own: s.own, tokens: s.tokens }) + "\n", 0o600);
    return true;
  } catch (e) {
    console.error("dlzmod: pairing state not saved:", e.message);
    return false;
  }
}

// a change of {on, pin, own, tokens}: to the card first, into memory after, so the card never says
// more than memory (after a restart the card counts; only when a safer change can be neither saved
// nor removed does the card keep the old state, until a restart). safer (off, forget): in memory even when the
// card cannot take it; then the file goes (no file = off at the next start). Returns "saved",
// "removed" (off now, the file is gone) or "" (not saved: an opening change did not happen; a safer
// one holds until a restart only)
function DLZMOD_pairCommit(next, safer) {
  const p = DLZMOD_pair();
  if (DLZMOD_pairSave(p.dir, next)) {
    Object.assign(p, next);
    return "saved";
  }
  if (!safer) return "";
  try {
    require("fs").unlinkSync(p.dir + "/state.json");
    DLZMOD_syncDir(p.dir);
    Object.assign(p, { on: false, pin: "", own: false, tokens: [] });
    return "removed";
  } catch (e) {
    if (e.code === "ENOENT") {
      Object.assign(p, { on: false, pin: "", own: false, tokens: [] });
      return "removed";
    }
    console.error("dlzmod: pairing state not removed:", e.message);
    Object.assign(p, next);
    return "";
  }
}

// the token from a Cookie header ("" without one)
function DLZMOD_pairToken(cookie) {
  for (const part of String(cookie || "").split(";")) {
    const m = /^\s*dlzmod_pair=([0-9a-f]{64})\s*$/.exec(part);
    if (m) return m[1];
  }
  return "";
}

function DLZMOD_pairValid(cookie) {
  const p = DLZMOD_pair();
  const token = DLZMOD_pairToken(cookie);
  return p.on && token !== "" && p.tokens.includes(DLZMOD_pairHash(token));
}

// the name a browser used for the mixer: an IP address, a .local name or localhost. A web page
// elsewhere can point a name of its own at the mixer (DNS rebinding); Host and Origin then both carry
// that name and match each other
function DLZMOD_hostOk(host) {
  const h = String(host || "").toLowerCase().replace(/:80$/, "");
  return /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\]|localhost|([a-z0-9-]+\.)+local)$/.test(h);
}

// a browser names the page a request comes from: only the mixer's own pages (a web page elsewhere,
// open in a browser on the network, must not drive the mixer), by a name of the mixer's own
// (DLZMOD_hostOk). No Origin: not a browser
function DLZMOD_originOk(headers) {
  const h = headers || {};
  if (!DLZMOD_hostOk(h.host)) return false;
  if (!h.origin) return true;
  return h.origin === "http://" + h.host;
}

// a PIN tried by another device: {ok, token} or {ok: false, wait (seconds), off}
function DLZMOD_pairTry(pin, now = DLZMOD_monoNow()) {
  const p = DLZMOD_pair();
  if (!p.on) return { ok: false, off: true, wait: 0 };
  if (now < p.until) return { ok: false, wait: Math.ceil((p.until - now) / 1000) };
  const crypto = require("crypto");
  const given = Buffer.from(String(pin || "").trim());
  const good = given.length === 6 && crypto.timingSafeEqual(given, Buffer.from(p.pin));
  if (!good) {
    if (++p.fails >= 5) {
      p.fails = 0;
      p.until = now + Math.min(60000 * 2 ** p.pauses, 900000);
      p.pauses++;
      console.error("dlzmod: 5 wrong PINs, pairing paused");
    }
    return { ok: false, wait: now < p.until ? Math.ceil((p.until - now) / 1000) : 0 };
  }
  const token = crypto.randomBytes(32).toString("hex");
  // a pairing the card did not take is not given out (it would be gone after a restart)
  if (!DLZMOD_pairCommit({ on: true, pin: p.own ? p.pin : DLZMOD_newPin(), own: p.own,
    tokens: p.tokens.concat(DLZMOD_pairHash(token)).slice(-16) }, false)) return { ok: false, wait: 0, failed: true };
  p.fails = 0;
  p.pauses = 0;
  console.log("dlzmod: a device was paired");
  return { ok: true, token: token };
}

// on: a new random PIN, no devices yet; off: PIN (an own one too) and devices gone; off drops paired
// connections right away. DLZMOD_pairCommit's answer
function DLZMOD_pairSet(on) {
  const p = DLZMOD_pair();
  const r = DLZMOD_pairCommit(on ? { on: true, pin: DLZMOD_newPin(), own: false, tokens: [] }
    : { on: false, pin: "", own: false, tokens: [] }, !on);
  if (r || !on) {
    p.fails = 0;
    p.pauses = 0;
    p.until = 0;
    DLZMOD_pairDrop();
  }
  return r;
}

// "Forget all devices": a random PIN is new as well (it may have been seen); an own PIN stays
// (the owner changes it when it has leaked). Paired connections drop. DLZMOD_pairCommit's answer
function DLZMOD_pairForget() {
  const p = DLZMOD_pair();
  if (!p.on) return "saved";
  const r = DLZMOD_pairCommit({ on: true, pin: p.own ? p.pin : DLZMOD_newPin(), own: p.own, tokens: [] }, true);
  DLZMOD_pairDrop();
  return r;
}

// an own PIN the first guesses would find: at most two different digits (000000, 121212, 112211),
// a straight run up or down (123456, 987654, 012345), a repeated block (123123, 120120) or three
// doubled digits (112233)
function DLZMOD_pinWeak(pin) {
  if (new Set(pin).size <= 2) return true;
  if (/^(\d{3})\1$/.test(pin) || /^(\d)\1(\d)\2(\d)\3$/.test(pin)) return true;
  const d = [...pin].map(Number);
  const steps = new Set(d.slice(1).map((v, i) => v - d[i]));
  return steps.size === 1 && (steps.has(1) || steps.has(-1));
}

// the owner's own PIN (only while on; the devices stay paired), or "" for a random one again.
// "" = done, else why not
function DLZMOD_pairSetPin(pin) {
  const p = DLZMOD_pair();
  if (!p.on) return "Turn control from other devices on first";
  if (pin !== "") {
    if (typeof pin !== "string" || !/^\d{6}$/.test(pin)) return "A PIN has 6 digits";
    if (DLZMOD_pinWeak(pin)) return "Too easy to guess.\nPick another PIN.";
  }
  const own = pin !== "";
  return DLZMOD_pairCommit({ on: true, pin: own ? pin : DLZMOD_newPin(), own: own, tokens: p.tokens }, false)
    ? "" : "Could not save the PIN";
}

// for the screen only (DLZMOD_net's status): never sent to another device
function DLZMOD_pairStatus(now = DLZMOD_monoNow()) {
  const p = DLZMOD_pair();
  const ips = [];
  try {
    for (const list of Object.values(require("os").networkInterfaces())) {
      for (const a of list || []) if (a.family === "IPv4" && !a.internal) ips.push(a.address);
    }
  } catch (e) {}
  return { on: p.on, pin: p.pin, own: p.own, devices: p.tokens.length, wait: now < p.until ? Math.ceil((p.until - now) / 1000) : 0,
    ips: ips };
}

// paired socket.io connections, dropped when the switch goes off or the devices are forgotten
function DLZMOD_pairDrop() {
  const set = DLZMOD_remoteAdmit.sockets;
  if (!set) return;
  for (const s of [...set]) {
    try {
      s.disconnect(true);
    } catch (e) {}
  }
  set.clear();
}

// socket.io's allowRequest (patch.py): the handshake of every new connection, before it exists.
// The mixer itself always; another device only paired, from the mixer's own page
function DLZMOD_allowRequest(req, cb) {
  const h = (req && req.headers) || {};
  if (DLZMOD_isLocal(req && req.socket && req.socket.remoteAddress)) return cb(null, true);
  if (DLZMOD_pairValid(h.cookie) && DLZMOD_originOk(h)) return cb(null, true);
  cb("not paired", false);
}

// server.js's socket.io connection (ua, patch.py), after the dlzmodLocal stamp: the same check once
// more on the connection itself; a paired one is stamped dlzmodPaired (DLZMOD_cmdAllowed) and kept
// for DLZMOD_pairDrop. false: dropped, nothing of it runs
function DLZMOD_remoteAdmit(socket, send) {
  if (send && send.dlzmodLocal === true) return true;
  const h = (socket && socket.handshake && socket.handshake.headers) || {};
  if (!(DLZMOD_pairValid(h.cookie) && DLZMOD_originOk(h))) {
    try {
      socket.disconnect(true);
    } catch (e) {}
    return false;
  }
  send.dlzmodPaired = true;
  const set = DLZMOD_remoteAdmit.sockets || (DLZMOD_remoteAdmit.sockets = new Set());
  set.add(socket);
  socket.on("disconnect", () => set.delete(socket));
  return true;
}

// what a paired browser may load: the UI (index.html, app.js and its libraries, fonts and pictures)
// and the recordings (DLZMOD_recHttp, #26) and the logs (DLZMOD_logsHttp, #302, read only, as one
// tar); and where it may send a mod update (DLZMOD_updateUpload,
// #114). Not srv_data.json (the System Lock PIN), presets, node_modules, package files, the demo pages
function DLZMOD_remoteFileOk(p) {
  return !/(^|\/)\.\.?(\/|$)/.test(p) && !p.includes("\0") &&
    /^\/(|index\.html|app\.js|style\.css|favicon\.ico|(libs|fonts|img1x)\/.+|dlzmod-rec(\/.+)?|dlzmod-update-upload|dlzmod-logs\.tar)$/.test(p);
}

// what the PIN and switch-off pages load before any pairing: Mackie's logo and the two font weights
// they use (stock files from the firmware, nothing of the mixer's state)
function DLZMOD_loginFileOk(p) {
  return /^\/(img1x\/DLZ_(XS|Creator)\.png|fonts\/proximanova\/ProximaNova-(Regular|Semibold)\.woff)$/.test(p);
}

// express middleware in front of everything (patch.py, after DLZMOD_noOrig): the mixer itself as
// stock; another device gets the switch-off page, the PIN page or, paired, the UI's own files. Three
// parameters: express takes a function with four for an error handler
function DLZMOD_remoteHttp(req, res, next) {
  if (DLZMOD_isLocal(req.socket && req.socket.remoteAddress)) return next();
  if (!DLZMOD_hostOk(req.headers && req.headers.host)) {
    return DLZMOD_remotePage(res, 421, "Open the mixer by its IP address or its .local name.");
  }
  const p = DLZMOD_pair();
  let path = String(req.path || "");
  try {
    path = decodeURIComponent(path);
  } catch (e) {
    return DLZMOD_remotePage(res, 400, "");
  }
  if (DLZMOD_loginFileOk(path) && (req.method === "GET" || req.method === "HEAD")) return next();
  if (!p.on) {
    return DLZMOD_remotePage(res, 403, "Control from other devices is off. Turn it on at the mixer: " +
      DLZMOD_remoteTab() + ".");
  }
  if (path === "/dlzmod-pair" && req.method === "POST") return DLZMOD_pairPost(req, res);
  if (!DLZMOD_pairValid(req.headers && req.headers.cookie)) {
    if (path === "/" || path === "/index.html") return DLZMOD_remotePage(res, 200, "", true);
    return DLZMOD_remotePage(res, 403, "Not paired with this mixer.");
  }
  if (!DLZMOD_remoteFileOk(path)) return DLZMOD_remotePage(res, 404, "");
  next();
}

function DLZMOD_remoteTab() {
  return "Settings → DLZ Creator Modded → Remote";
}

// the PIN form posted: a cookie and on to the mixer, or the form again with what went wrong
function DLZMOD_pairPost(req, res) {
  if (!DLZMOD_originOk(req.headers)) return DLZMOD_remotePage(res, 403, "");
  let body = "";
  let tooBig = false;
  req.setEncoding("utf8");
  req.on("data", (c) => {
    body += c;
    if (body.length > 200 && !tooBig) {
      tooBig = true;
      // the answer first, then the connection closes (destroying the request would cut the answer off)
      req.removeAllListeners("data");
      req.resume();
      res.setHeader("Connection", "close");
      DLZMOD_remotePage(res, 413, "");
    }
  });
  req.on("end", () => {
    if (tooBig) return;
    const r = DLZMOD_pairTry(new (require("url").URLSearchParams)(body).get("pin") || "");
    if (r.ok) {
      res.writeHead(303, { Location: "/", "Cache-Control": "no-store",
        "Set-Cookie": "dlzmod_pair=" + r.token + "; Path=/; Max-Age=34560000; HttpOnly; SameSite=Strict" });
      return res.end();
    }
    if (r.off) return DLZMOD_remotePage(res, 403, "Control from other devices is off.");
    if (r.failed) return DLZMOD_remotePage(res, 503, "The mixer could not save the pairing. Try again.", true);
    DLZMOD_remotePage(res, 200, r.wait ? "Too many wrong PINs. Try again in " + r.wait + " seconds." : "Wrong PIN, try again.", true);
  });
}

// the mod's own small page for other devices, in Mackie's look (Settings' panels: black, thin #333
// border, Proxima Nova, Mackie green; the model's logo from About), with the mod's marker at the
// bottom as in the SD card panel: a message, and the PIN form when form is set. Before pairing it
// loads only DLZMOD_loginFileOk's files
function DLZMOD_remotePage(res, status, text, form) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const logo = globalThis.isDLZLite ? "DLZ_XS" : "DLZ_Creator";
  const font = (w, f) => "@font-face{font-family:PN;font-weight:" + w + ";src:url(/fonts/proximanova/ProximaNova-" + f +
    ".woff)}";
  const html = "<!DOCTYPE html><html><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>DLZ Creator</title><style>" +
    font(400, "Regular") + font(600, "Semibold") +
    "*{box-sizing:border-box}body{background:#000;color:#c2c2c2;font:17px/1.4 PN,sans-serif;margin:0;" +
    "padding:32px 16px}.c{max-width:420px;margin:0 auto;border:1.5px solid #333;border-radius:6px;" +
    "padding:32px 24px 20px;text-align:center}.l{display:block;width:100%;max-width:280px;margin:0 auto 10px}" +
    "h1{color:#f9f9f9;font-weight:400;font-size:22px;margin:0 0 24px}p{margin:0 0 20px}" +
    ".m{color:#db6f64;font-weight:600}b{color:#f9f9f9;font-weight:600}.n{white-space:nowrap}" +
    "input{display:block;width:100%;font:600 36px/1 PN,sans-serif;letter-spacing:10px;text-align:center;" +
    "color:#f9f9f9;background:#141414;border:1.5px solid #333;border-radius:6px;padding:14px 0 14px 10px;" +
    "margin:0 0 16px}input:focus{outline:none;border-color:#9CCC56}button{width:100%;font:600 19px PN,sans-serif;" +
    "color:#000;background:#9CCC56;border:0;border-radius:6px;padding:14px}button:active{background:#86b347}" +
    ".f{margin:28px 0 0;font-size:13px;color:#888}.f span{color:#FFD600;font-weight:600}" +
    // a computer: in the middle of the window; a phone keeps it at the top, where the keyboard leaves it
    "@media(min-width:600px) and (min-height:500px){body{min-height:100vh;display:flex;align-items:center}" +
    ".c{flex:1}}</style></head><body><div class=\"c\">" +
    "<img class=\"l\" src=\"/img1x/" + logo + ".png\" alt=\"DLZ Creator\"><h1>Remote Control</h1>" +
    (text ? "<p class=\"m\">" + esc(text) + "</p>" : "") +
    (form ? "<p>Enter the PIN from the mixer:<br><b>" +
      DLZMOD_remoteTab().split(" → ").map((s) => "<span class=\"n\">" + esc(s) + "</span>").join(" → ") +
      "</b><br>then tap Show PIN.</p>" +
      "<form method=\"post\" action=\"/dlzmod-pair\"><input name=\"pin\" type=\"text\" inputmode=\"numeric\" " +
      "autocomplete=\"one-time-code\" maxlength=\"6\" pattern=\"[0-9]{6}\" placeholder=\"······\" required autofocus>" +
      "<button>Pair</button></form>" : "") +
    "<p class=\"f\"><span>DLZ Creator Modded</span></p></div></body></html>";
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(html);
}

// Recordings over the network (#26), read only: GET /dlzmod-rec lists the recordings on the SD card
// and the USB stick (JSON), GET /dlzmod-rec/<sd|usb>/<recordings folder>/<name> downloads one
// (express's res.download: Range and ETag, so a cut download resumes). Other devices only paired:
// DLZMOD_remoteHttp runs first. While the mixer records no file is read, so a download cannot cause
// dropouts: the list says so, a download gets 503 and running ones are cut off (the browser marks them
// failed; they can be resumed from its downloads once the recording has finished). roots: () => [SD
// card, USB stick] mount points ("-" when empty), server.js's ce()
function DLZMOD_recHttp(roots) {
  return (req, res, next) => {
    const p = String(req.path || "");
    if (p === "/dlzmod-logs.tar") return DLZMOD_logsHttp(roots()[0], req, res);
    if (p !== "/dlzmod-rec" && !p.startsWith("/dlzmod-rec/")) return next();
    const end = (status, headers) => {
      res.writeHead(status, Object.assign({ "Cache-Control": "no-store" }, headers));
      res.end();
    };
    if (req.method !== "GET" && req.method !== "HEAD") return end(405, { Allow: "GET, HEAD" });
    const busy = DLZMOD_recNoRead();
    // node 18 ends the whole server on an unhandled rejection
    const failed = (e) => {
      console.error("dlzmod: recordings:", e && e.message);
      if (!res.headersSent) end(500);
      else res.destroy();
    };
    if (p === "/dlzmod-rec") {
      return DLZMOD_recList(roots(), busy).then((list) => {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(list));
      }).catch(failed);
    }
    const f = DLZMOD_recFile(p, roots());
    if (!f) return end(404);
    if (busy) return end(503, { "Retry-After": "30" });
    DLZMOD_recReal(f.dirPath, f.path).then((ok) => {
      // gone while the checks ran: its "close" has passed, DLZMOD_recWatch would keep it for good
      if (req.socket && req.socket.destroyed) return;
      if (!ok) return end(404);
      DLZMOD_recWatch(res);
      res.download(f.path, f.name, { headers: { "Cache-Control": "no-store" } }, (err) => {
        if (!err) return;
        // not found before the answer started; a read error halfway (a pulled stick): end the
        // connection, the browser sees a broken download. A client that went away is no error
        if (!res.headersSent) end(404);
        else res.destroy();
      });
    }).catch(failed);
  };
}

// Download Logs (#302, Remote Control's Mod tab): the SD card's DLZDATA/dlzmod-logs/ (the boot log
// copies, install logs, screenshots) as one tar, GET /dlzmod-logs.tar, through DLZMOD_recHttp's
// route, so as for the recordings other devices only once paired (DLZMOD_remoteHttp runs first) and
// nothing is read while the mixer records (503; a recording that starts during the download cuts it
// off). Read only: the folder's plain files (no links, hidden or unfinished ones, as the recordings
// list), each opened without following a link and sent in 64 KB pieces (the boot log copy alone is
// up to ~8 MB while Diagnostic Logging is on; the mixer has ~120 MB free). HEAD answers whether there is anything (200) without reading the files. root: the SD card's mount
// point ("-" when none)
function DLZMOD_logsHttp(root, req, res) {
  const end = (status, headers) => {
    res.writeHead(status, Object.assign({ "Cache-Control": "no-store" }, headers));
    res.end();
  };
  if (req.method !== "GET" && req.method !== "HEAD") return end(405, { Allow: "GET, HEAD" });
  if (DLZMOD_recNoRead()) return end(503, { "Retry-After": "30" });
  if (!root || root === "-") return end(404);
  const dir = root + "/dlzmod-logs";
  DLZMOD_logsList(dir).then(async (files) => {
    if (!files.length) return end(404);
    res.writeHead(200, { "Content-Type": "application/x-tar", "Cache-Control": "no-store",
      "Content-Disposition": "attachment; filename=\"dlzmod-logs-" + DLZMOD_logsStamp(new Date()) + ".tar\"" });
    if (req.method === "HEAD") return res.end();
    for (const f of files) {
      if (res.destroyed) return;
      if ((await DLZMOD_logsSend(res, f.path, "dlzmod-logs/" + f.name)) === false) return;
    }
    res.end(Buffer.alloc(1024));   // tar's end: two empty blocks
  }).catch((e) => {
    console.error("dlzmod: logs download:", e && e.message);
    if (!res.headersSent) end(500);
    else res.destroy();
  });
}

// the folder's files for the tar, by name: [{name, path}]; none when the folder is missing or a link
async function DLZMOD_logsList(dir) {
  if (!(await DLZMOD_recReal(dir))) return [];
  const fsp = require("fs").promises;
  const out = [];
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    // a tar header holds 100 bytes of name, "dlzmod-logs/" included
    if (e.isFile() && DLZMOD_recShown(e.name) && Buffer.byteLength(e.name) <= 88) out.push({ name: e.name, path: dir + "/" + e.name });
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// one file into the tar: its header, its content in 64 KB pieces, the padding. Never through a link
// (O_NOFOLLOW), only a regular file; one that is gone or something else: null, left out. Its size
// from fstat: the files here are replaced by renames, never written in place, so the open one keeps
// it; a shorter read is padded with zeros, so the archive stays readable. false: the connection is
// gone (closed, or ended here: a recording started, a read error once the header was out)
async function DLZMOD_logsSend(res, file, name) {
  const fs = require("fs");
  let h;
  try {
    h = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  } catch (e) {
    return null;
  }
  try {
    const st = await h.stat();
    if (!st.isFile()) return null;
    const size = st.size;
    if (!(await DLZMOD_logsWrite(res, DLZMOD_tarHeader(name, size, st.mtimeMs / 1000)))) return false;
    const buf = Buffer.alloc(65536);
    let sent = 0;
    while (sent < size) {
      if (DLZMOD_recNoRead()) {
        res.destroy();
        return false;
      }
      const { bytesRead } = await h.read(buf, 0, Math.min(buf.length, size - sent), sent);
      if (!bytesRead) break;
      // a copy: the socket may still hold it when buf is read into again
      if (!(await DLZMOD_logsWrite(res, Buffer.from(buf.subarray(0, bytesRead))))) return false;
      sent += bytesRead;
    }
    const pad = size - sent + (512 - size % 512) % 512;
    return pad ? DLZMOD_logsWrite(res, Buffer.alloc(pad)) : true;
  } catch (e) {
    console.error("dlzmod: logs download:", file, e.message);
    res.destroy();
    return false;
  } finally {
    await h.close().catch(() => {});
  }
}

// written with the socket's backpressure: true once it took the data, false when it closed first
function DLZMOD_logsWrite(res, buf) {
  return new Promise((resolve) => {
    if (res.destroyed) return resolve(false);
    if (res.write(buf)) return resolve(true);
    const done = (ok) => {
      res.removeListener("drain", onDrain);
      res.removeListener("close", onClose);
      resolve(ok);
    };
    const onDrain = () => done(true);
    const onClose = () => done(false);
    res.once("drain", onDrain);
    res.once("close", onClose);
  });
}

// a ustar header for a plain file (mode 644, owner 0): name up to 100 bytes, size and time in octal
function DLZMOD_tarHeader(name, size, mtime) {
  const h = Buffer.alloc(512);
  const oct = (n, len) => Math.max(0, Math.floor(n)).toString(8).padStart(len - 1, "0") + "\0";
  h.write(name, 0, 100, "utf8");
  h.write(oct(0o644, 8), 100);
  h.write(oct(0, 8), 108);
  h.write(oct(0, 8), 116);
  h.write(oct(size, 12), 124);
  h.write(oct(mtime, 12), 136);
  h.fill(" ", 148, 156);   // the checksum counts its own field as spaces
  h.write("0", 156);
  h.write("ustar\0" + "00", 257);
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return h;
}

// 2026-11-15-0930, the mixer's local time, for the download's name
function DLZMOD_logsStamp(d) {
  const two = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + "-" + two(d.getHours()) + two(d.getMinutes());
}

// nothing is read from the media now: the mixer records (DLZMOD_recBusy) or finishes a recording
// file (DLZMOD_wavfinalize: after a power cut, at the start)
function DLZMOD_recNoRead() {
  return DLZMOD_recBusy(globalThis.getDataKey) || (DLZMOD_wavfinalize.running || 0) > 0;
}

// the recordings folder a real folder and (when given) the file in it a real file, neither a link:
// a USB stick may be ext4, and a recordings folder linked to / would serve the system's files. The
// mount point itself is server.js's own
async function DLZMOD_recReal(dirPath, filePath) {
  const fsp = require("fs").promises;
  try {
    if (!(await fsp.lstat(dirPath)).isDirectory()) return false;
    return !filePath || (await fsp.lstat(filePath)).isFile();
  } catch (e) {
    return false;
  }
}

// a name the list shows and a download may open: a plain name, not hidden, not a recording still
// being written (*.wav.unfinished). Not ending in a dot or space: FAT ignores those when looking a
// name up, so "x.wav.unfinished." would open the unfinished file
function DLZMOD_recShown(name) {
  return DLZMOD_plainName(name) && !name.startsWith(".") && !/[. ]$/.test(name) && !/\.unfinished$/i.test(name);
}

// /dlzmod-rec/<sd|usb>/<folder>/<name> (each part URL-encoded on its own) to {dirPath, path, name},
// or null
function DLZMOD_recFile(p, roots) {
  const seg = String(p).split("/");
  if (seg.length !== 5 || seg[0] !== "" || seg[1] !== "dlzmod-rec") return null;
  let medium, dir, name;
  try {
    [medium, dir, name] = seg.slice(2).map(decodeURIComponent);
  } catch (e) {
    return null;
  }
  const i = ["sd", "usb"].indexOf(medium);
  const root = i < 0 ? "" : roots[i];
  if (!root || root === "-" || !DLZMOD_REC_DIRS.includes(dir) || !DLZMOD_recShown(name)) return null;
  return { dirPath: root + "/" + dir, path: root + "/" + dir + "/" + name, name: name };
}

// the recordings of each mounted medium, newest first: {recording, media: [{medium, files: [{dir,
// name, size, time}]}]}
async function DLZMOD_recList(roots, busy) {
  const fsp = require("fs").promises;
  const out = { recording: !!busy, media: [] };
  for (const [i, medium] of ["sd", "usb"].entries()) {
    const root = roots[i];
    if (!root || root === "-") continue;
    const files = [];
    for (const dir of DLZMOD_REC_DIRS) {
      let names;
      if (!(await DLZMOD_recReal(root + "/" + dir))) continue;
      try {
        names = await fsp.readdir(root + "/" + dir);
      } catch (e) {
        continue;
      }
      for (const name of names) {
        if (!DLZMOD_recShown(name)) continue;
        try {
          const st = await fsp.lstat(root + "/" + dir + "/" + name);
          if (st.isFile()) files.push({ dir: dir, name: name, size: st.size, time: Math.round(st.mtimeMs) });
        } catch (e) {}
      }
    }
    files.sort((a, b) => b.time - a.time || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    out.media.push({ medium: medium, files: files });
  }
  return out;
}

// #26: every client's file lists again (stock's UPDATE_DIRS: the Media page and the sample browser
// reload when shown), after a recording, a delete or a rename (patch.py). Stock sends it only when a
// medium comes or goes, so a browser kept showing a recordings folder as it was. bus: server.js's
// broadcaster (ee, null before the server runs). Calls while one waits make one message, at the
// later of their times: a delete just after a recording stop must not send before the recording has
// its final name. The message goes to the last broadcaster given (one from before the server ran is
// null). Times on the monotonic clock: the mixer's clock jumps when NTP sets it after a start
function DLZMOD_dirsChanged(bus, delay = 0) {
  const s = DLZMOD_dirsChanged;
  if (bus) s.bus = bus;
  const due = require("perf_hooks").performance.now() + delay;
  if (s.timer && s.due >= due) return;
  clearTimeout(s.timer);
  s.due = due;
  s.timer = setTimeout(() => {
    s.timer = null;
    const b = s.bus;
    try {
      if (b && typeof b.send === "function") b.send({ cmd: "UPDATE_DIRS", id: 0, args: {} });
    } catch (e) {
      console.error("dlzmod: file lists:", e.message);
    }
  }, delay);
}

// running downloads: cut off once the mixer records or finishes a recording (one check a second
// while any runs)
function DLZMOD_recWatch(res) {
  const s = DLZMOD_recWatch;
  s.running = s.running || new Set();
  s.running.add(res);
  res.on("close", () => {
    s.running.delete(res);
    if (!s.running.size && s.timer) {
      clearInterval(s.timer);
      s.timer = null;
    }
  });
  if (s.timer) return;
  s.timer = setInterval(() => {
    if (!DLZMOD_recNoRead()) return;
    console.log("dlzmod: recording: " + s.running.size + " download(s) cut off");
    for (const r of [...s.running]) r.destroy();
  }, 1000);
}

// #114: a mod update from a computer (the Mod page's Upload Update..., in a browser): POST
// /dlzmod-update-upload, the body the update's 64-byte signature and then its package, the package's
// name in X-Dlzmod-Name. It only puts the two files into DLZDATA/dlzmod-update/ (the boot card's
// medium, server.js's "sd"), where the drop-in update finds them at the next start: its own checks
// (signature, version) still decide, and Install stays on the mixer's own screen (#65), which asks
// right after the upload (#207, DLZMOD_uploadAsk). Other devices
// only paired (DLZMOD_remoteHttp runs first) and from the mixer's own page (DLZMOD_originOk). Streamed
// to the card (about 120 MB free RAM) under hidden temp names the update does not look at; only once
// complete and synced are the update files there replaced: the old ones removed, the signature
// renamed, then the package. A cut-off upload or a power cut never leaves a package to be taken for
// an update (a temp file a power cut leaves is removed by the next upload). Not while the mixer
// records (a recording that starts stops the writing), not while an update's try is unfinished, one
// at a time; the medium goes back to read-only after it (DLZMOD_roLater). The answer: a text for the
// browser to show; a refusal of a well-formed request comes after the rest of the body (thrown away
// as it comes): a browser that is still sending when the connection closes shows a network error
// instead. root: () => the SD card's mount point ("-" when empty), server.js's ce("sd"); state: the
// drop-in update's state folder; mounts: the kernel's mount table
const DLZMOD_UPLOAD_MAX = 64 * 1024 * 1024;   // dlzmod-update's MAX_PKG

function DLZMOD_updateUpload(root, state = "/var/lib/dlzmod-update", mounts = "/proc/mounts") {
  return (req, res, next) => {
    if (String(req.path || "") !== "/dlzmod-update-upload") return next();
    const s = DLZMOD_updateUpload;
    // not an upload of the page's (method, origin, name, size): answered at once, the connection closes
    // (a browser still sending may show a network error instead of the text: the page checks name and
    // size itself first, so these are for other clients)
    const bad = (status, text) => {
      req.resume();
      DLZMOD_uploadAnswer(res, status, text, true);
    };
    const refuse = (status, text) => DLZMOD_uploadDrain(req, () => DLZMOD_uploadAnswer(res, status, text));
    if (req.method !== "POST") return bad(405, "");
    const h = req.headers || {};
    if (!DLZMOD_isLocal(req.socket && req.socket.remoteAddress) && !DLZMOD_originOk(h)) {
      return bad(403, "Only from the mixer's own page: open the mixer by its IP address or its .local name.");
    }
    const name = String(h["x-dlzmod-name"] || "");
    if (!DLZMOD_uploadName(name)) {
      return bad(400, "This is not a mod update: choose its dlzmod-....tar and .tar.sig.");
    }
    const len = /^[0-9]{1,9}$/.test(String(h["content-length"] || "")) ? Number(h["content-length"]) : -1;
    if (len < 0) return bad(411, "");
    if (len <= 64 || len > 64 + DLZMOD_UPLOAD_MAX) return bad(413, "This file is too big for a mod update.");
    if (s.running) return refuse(409, "Another update is being sent to the mixer. Try again when it has finished.");
    if (DLZMOD_recNoRead()) return refuse(503, "The mixer is busy with a recording.\nSend the update when it has finished.");
    let unfinished = "";
    try {
      unfinished = require("fs").readFileSync(state + "/inprogress", "utf8").trim();
    } catch (e) {}
    if (unfinished) return refuse(409, "The last update did not finish.\nSwitch the mixer off and on first.");
    const r = root();
    if (!r || r === "-") return refuse(503, "The mixer does not see its SD card's DLZDATA partition.");
    s.running = true;
    DLZMOD_uploadRun(req, r + "/dlzmod-update", name, len, mounts).then(
      (sum) => {
        console.log("dlzmod: update upload: " + name + " in place");
        const asked = DLZMOD_uploadAsk(state, sum, name);
        DLZMOD_uploadAnswer(res, 200, name + " is on the mixer's card.\n" + (asked === "asked"
          ? "Tap Install on the mixer's screen, then switch the mixer off and on."
          : DLZMOD_ASK_TEXT[asked]));
      },
      (e) => {
        console.error("dlzmod: update upload:", e.message);
        refuse(e.code === "ENOSPC" ? 507 : 500, e.code === "ENOSPC"
          ? "The SD card is full. Nothing was kept." : e.cut ? e.message : "The mixer could not store the update. Nothing was kept.");
      }).catch((e) => console.error("dlzmod: update upload:", e.message)).finally(() => {
      // node 18 ends the whole server on an unhandled rejection: nothing above may throw past here
      s.running = false;
      DLZMOD_roLater();
    });
  };
}

// #207: the mixer's own screen asks Install right after an upload, as it does for a drop-in at the
// start after it, so Install and one switch off and on install it (before: a start to find the
// files, then Install, then a second start). Once both files are in place and synced, "pending" gets
// the updater's record of exactly those two files (sha256 of the tar and then its .sig) and their
// version from the file's name (the updater's own checks, signature and version, come at the start
// after Install: a refused file gets its red popup then, as a copied one); the question goes to the
// mixer's screen if one is up (DLZMOD_updateNoteSend.screen), else it comes when the screen loads.
// The pending it replaces was about the files the upload replaced. Install stays the screen's
// (DLZMOD_updateApprove). Flushed (DLZMOD_writeDurable): the switch may come right after. "asked";
// "failed": these very files failed before, which the updater never tries again (its "failed"
// record), so no question that would install nothing; "noscreen": saved, but the mixer's screen is
// not connected (or went away): it asks when it loads (#343); "": not saved, the start after the switch asks
// as before
function DLZMOD_uploadAsk(state, sum, name) {
  try {
    if (!/^[0-9a-f]{64}$/.test(String(sum))) throw new Error("no record of the upload");
    if (DLZMOD_updateFile(state)("failed") === sum) return "failed";
    require("fs").mkdirSync(state, { recursive: true });
    DLZMOD_writeDurable(state + "/pending", sum + " " + DLZMOD_uploadLabel(name) + "\n", 0o644);
  } catch (e) {
    console.error("dlzmod: update upload: the question not saved:", e.message);
    return "";
  }
  const screen = DLZMOD_updateNoteSend.screen;
  if (!screen) return "noscreen";
  try {
    const status = DLZMOD_updateStatusFrom(DLZMOD_updateFile(state), true);
    screen({ cmd: "DLZMOD_UPDATE_STATUS", id: 0, data: status });
    if (status.pending && !status.pending.approved) screen({ cmd: "DLZMOD_UPDATE_ASK", id: 0, data: status.pending });
  } catch (e) {
    // (a screen that went away: the next one asks when it loads)
    console.error("dlzmod: update upload: the question not sent:", e.message);
    if (DLZMOD_updateNoteSend.screen === screen) DLZMOD_updateNoteSend.screen = null;
    return "noscreen";
  }
  return "asked";
}

// the answer for a phone or computer when DLZMOD_uploadAsk could not ask ("asked" has the caller's
// own text): "failed", "noscreen", and "" (the question was not saved)
const DLZMOD_ASK_TEXT = {
  failed: "This same update failed on this mixer before\nand is not tried again: see dlzmod-logs on the card.",
  noscreen: "The mixer's screen is not connected right now.\nSwitch the mixer off and on: its screen then asks whether to install it.",
  "": "Switch the mixer off and on:\nits screen then asks whether to install it.",
};

// the version as the updater names it ("v0.5.0 (dev-fa646fa)", a release "v0.5.0"), from the
// package's name (dlzmod-v0.5.0-dev-fa646fa.tar); other names as they are, without dlzmod- and .tar
function DLZMOD_uploadLabel(name) {
  const stem = String(name).replace(/^dlzmod-/, "").replace(/\.tar$/, "");
  const m = /^(v[0-9]+\.[0-9]+\.[0-9]+)-(dev-[0-9a-f]+)$/.exec(stem);
  return (m ? m[1] + " (" + m[2] + ")" : stem).replace(/[^A-Za-z0-9._+() -]/g, "").slice(0, 60) || "a new version";
}

// #55: Check for Updates on the Mod page, and by itself (DLZMOD_releaseTick): the latest release on
// GitHub (the API's /releases/latest: never a draft, a pre-release or main), offered only when newer
// than the card's version. Only that request goes out (no serial, device ID or usage data; the
// User-Agent is the project's name, which GitHub's API requires). Download Update... fetches that
// release's dlzmod-vX.Y.Z.tar and .tar.sig and writes them the way an upload does (DLZMOD_uploadRun:
// temp files, sync, renames, read-only again; not while recording, while an upload runs or while an
// update's try is unfinished), then the screen asks Install (DLZMOD_uploadAsk, #207): the updater's
// own checks (signature, version) decide at the start after it, as for every update. HTTPS only, to
// GitHub's hosts only (DLZMOD_relHosts), also after redirects; sizes as the release lists them. From
// the mixer's own screen and paired devices; answers to the sender and the mixer's screen. The state
// is in memory only: nothing of a check is written to the card
const DLZMOD_REL_API = "https://api.github.com/repos/Oulsen/DLZ-Creator-Modded/releases/latest";
const DLZMOD_REL_DOWNLOAD = "https://github.com/Oulsen/DLZ-Creator-Modded/releases/download/";

function DLZMOD_relHosts() {
  return ["api.github.com", "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"];
}

// what the Mod page shows: state "" (not checked), "checking", "error", "none" (no release yet),
// "current", "newer", "full" (newer, but only an installer image: a full install), "downloading",
// "copying" (from a USB stick, #220), "done" (on the card, the screen asks Install); installed,
// version, size, summary, notes, error
function DLZMOD_rel() {
  return DLZMOD_rel.s || (DLZMOD_rel.s = { state: "", installed: "", version: "", size: 0, summary: "", notes: "", error: "" });
}

// a check, a download or a copy from a USB stick under way
function DLZMOD_relRunning(r) {
  return r.state === "checking" || r.state === "downloading" || r.state === "copying";
}

// online: whether the mixer has a way out (a default route, from the kernel's routing table: no
// shell), so the Mod page can grey out Check for Updates without one; true when it cannot tell.
// run: this server's own mark, the same in every state it sends: a page whose check or download is
// still open knows from a new mark that the server started again and that request is gone (#345)
function DLZMOD_relPublic() {
  const r = DLZMOD_rel();
  return { state: r.state, installed: r.installed, version: r.version, size: r.size, summary: r.summary,
    notes: r.notes, error: r.error, online: (DLZMOD_relPublic.online = DLZMOD_relOnline()),
    run: DLZMOD_relPublic.run || (DLZMOD_relPublic.run = Date.now()) };
}

// a default route that is up (Destination 0 and the RTF_UP flag) in /proc/net/route
function DLZMOD_relOnline(file = DLZMOD_relOnline.file || "/proc/net/route") {
  let text;
  try {
    text = require("fs").readFileSync(file, "utf8");
  } catch (e) {
    return true;
  }
  return String(text).split("\n").slice(1).some((line) => {
    const f = line.trim().split(/\s+/);
    return f.length >= 4 && f[1] === "00000000" && (parseInt(f[3], 16) & 1) === 1;
  });
}

// https GET to GitHub's hosts only, redirects followed (at most 5, each checked the same); resolves
// with the response (a stream: statusCode, headers). A socket quiet for `timeout` ms ends it with an
// error, also while a body comes in
function DLZMOD_relGet(url, o = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(url);
    } catch (e) {
      return reject(new Error("not an address: " + url));
    }
    if (u.protocol !== "https:" || !DLZMOD_relHosts().includes(u.hostname)) {
      return reject(new Error("not one of GitHub's addresses: " + u.hostname));
    }
    const req = require("https").get(u, { headers: { "User-Agent": "DLZ-Creator-Modded", Accept: o.accept || "*/*" },
      timeout: o.timeout || 20000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if ((o.hops || 0) >= 5) return reject(new Error("too many redirects"));
        let next;
        try {
          next = new URL(res.headers.location, u).href;
        } catch (e) {
          return reject(new Error("a redirect to no address"));
        }
        return resolve(DLZMOD_relGet(next, Object.assign({}, o, { hops: (o.hops || 0) + 1 })));
      }
      resolve(res);
    });
    req.on("timeout", () => req.destroy(new Error("GitHub did not answer")));
    req.on("error", reject);
  });
}

// a response's whole body, at most max bytes (more: an error, the rest not read)
async function DLZMOD_relBody(res, max) {
  const parts = [];
  let n = 0;
  for await (const c of res) {
    n += c.length;
    if (n > max) {
      res.destroy();
      throw new Error("more than " + max + " bytes");
    }
    parts.push(c);
  }
  return Buffer.concat(parts);
}

// "v0.5.1" > "v0.5.0 (dev-...)": 1, equal 0, older -1; NaN when either is no version
function DLZMOD_relCmp(a, b) {
  const p = (v) => /^v([0-9]+)\.([0-9]+)\.([0-9]+)/.exec(String(v || ""));
  const x = p(a);
  const y = p(b);
  if (!x || !y) return NaN;
  for (let i = 1; i <= 3; i++) if (+x[i] !== +y[i]) return +x[i] > +y[i] ? 1 : -1;
  return 0;
}

// the release notes (Markdown) as plain text for the mixer's screen: headings and list items kept as
// lines, links as their text, emphasis, code marks, images and HTML left out; at most 20000 characters.
// summary: the first sentence of the first plain paragraph, at most 180 characters
function DLZMOD_relText(md) {
  const lines = String(md || "").slice(0, 20000).replace(/\r\n?/g, "\n").split("\n").map((l) => l
    .replace(/<[^>]*>/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/^\s*#+\s*/, "")
    .replace(/^(\s*)[-*+]\s+/, "$1• ")
    .replace(/\s+$/, ""));
  const notes = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const raw = String(md || "").replace(/\r\n?/g, "\n").split(/\n\s*\n/);
  let summary = "";
  for (let i = 0; i < raw.length && !summary; i++) {
    const para = raw[i].trim();
    if (!para || /^(#|[-*+]\s|\||<|!\[)/.test(para)) continue;
    summary = DLZMOD_relText1(para);
  }
  const dot = summary.search(/[.!?](\s|$)/);
  if (dot >= 0) summary = summary.slice(0, dot + 1);
  if (summary.length > 180) summary = summary.slice(0, 179).replace(/\s+\S*$/, "") + "…";
  return { notes: notes, summary: summary };
}

function DLZMOD_relText1(para) {
  return para.replace(/\s*\n\s*/g, " ").replace(/<[^>]*>/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "").trim();
}

// the latest release and how it stands to the card's version (state dir: the card's "version" file)
async function DLZMOD_relFetch(state) {
  const res = await DLZMOD_relGet(DLZMOD_REL_API, { accept: "application/vnd.github+json" });
  if (res.statusCode === 404) {
    res.resume();
    return { state: "none" };
  }
  if (res.statusCode === 403 || res.statusCode === 429) {
    res.resume();
    throw Object.assign(new Error("GitHub asks to wait (too many checks from this network)"), { show: true });
  }
  if (res.statusCode !== 200) {
    res.resume();
    throw new Error("GitHub answered " + res.statusCode);
  }
  const j = JSON.parse((await DLZMOD_relBody(res, 2 * 1024 * 1024)).toString("utf8"));
  const tag = String((j && j.tag_name) || "");
  if (!/^v[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$/.test(tag)) throw new Error("the latest release has no version: " + tag.slice(0, 40));
  // "v0.5.0", or the build ("v0.5.0 (dev-fa646fa)"): a card on a dev build of a version is offered
  // that version's release (notes/updates.md)
  const f = DLZMOD_updateFile(state);
  const installed = f("installed") || f("version");
  // (no version on the card: nothing is offered as newer or "up to date")
  if (isNaN(DLZMOD_relCmp(installed, installed))) {
    throw Object.assign(new Error("This card does not say which mod version it has.\nCopy the update to the card by hand."), { show: true });
  }
  const asset = (name) => (Array.isArray(j.assets) ? j.assets : []).find((x) => x && x.name === name &&
    x.browser_download_url === DLZMOD_REL_DOWNLOAD + tag + "/" + name);
  const tar = asset("dlzmod-" + tag + ".tar");
  const sig = asset("dlzmod-" + tag + ".tar.sig");
  const text = DLZMOD_relText(j.body);
  const r = { version: tag, installed: installed, summary: text.summary, notes: text.notes,
    size: tar ? Number(tar.size) || 0 : 0 };
  const cmp = DLZMOD_relCmp(tag, installed);
  if (!(cmp > 0 || (cmp === 0 && /\(dev-/.test(installed)))) return Object.assign(r, { state: "current" });
  if (!tar || !sig || sig.size !== 64 || !(r.size > 0 && r.size <= DLZMOD_UPLOAD_MAX)) return Object.assign(r, { state: "full" });
  return Object.assign(r, { state: "newer", tarUrl: tar.browser_download_url, sigUrl: sig.browser_download_url });
}

// a check (op "check", or the automatic one), its result in DLZMOD_rel; tell: who to answer
async function DLZMOD_relCheck(state, tell, now = DLZMOD_monoNow) {
  const r = DLZMOD_rel();
  // (an upload or download running: its state stays)
  if (DLZMOD_relRunning(r) || DLZMOD_updateUpload.running) return tell();
  r.state = "checking";
  r.error = "";
  tell();
  try {
    const got = await DLZMOD_relFetch(state);
    Object.assign(r, { installed: "", version: "", size: 0, summary: "", notes: "", tarUrl: "", sigUrl: "" }, got);
    if (got.state === "newer" || got.state === "full") console.log("dlzmod: update check: " + got.version + " is out");
  } catch (e) {
    console.error("dlzmod: update check:", e.message);
    r.state = "error";
    r.error = e.show ? e.message : "No answer from GitHub. Is the mixer online?";
  }
  r.at = now();
  tell();
}

// Download Update...: the release checked again (its addresses never come from a client), its two
// files to the card, then the question on the screen
async function DLZMOD_relDownload(root, state, mounts, tell) {
  const r = DLZMOD_rel();
  const fail = (text) => {
    r.state = "error";
    r.error = text;
    tell();
  };
  if (DLZMOD_relRunning(r)) return tell();
  if (DLZMOD_updateUpload.running) return fail("An update is being sent to the mixer.\nTry again when it has finished.");
  if (DLZMOD_recNoRead()) return fail("The mixer is busy with a recording.\nDownload the update when it has finished.");
  if (DLZMOD_updateFile(state)("inprogress")) return fail("The last update did not finish.\nSwitch the mixer off and on first.");
  const sd = root ? root() : "-";
  if (!sd || sd === "-") return fail("The mixer does not see its SD card's DLZDATA partition.");
  r.state = "downloading";
  r.error = "";
  tell();
  DLZMOD_updateUpload.running = true;
  let sigRes = null;
  let tarRes = null;
  let body = null;
  try {
    const got = await DLZMOD_relFetch(state);
    // (still downloading: a second Download or a Check meanwhile only gets this state)
    Object.assign(r, got, { state: got.state === "newer" ? "downloading" : got.state });
    if (got.state !== "newer") return tell();
    sigRes = await DLZMOD_relGet(got.sigUrl);
    if (sigRes.statusCode !== 200) throw new Error("the signature: GitHub answered " + sigRes.statusCode);
    const sig = await DLZMOD_relBody(sigRes, 64);
    if (sig.length !== 64) throw new Error("the signature is not 64 bytes");
    tarRes = await DLZMOD_relGet(got.tarUrl, { timeout: 30000 });
    if (tarRes.statusCode !== 200) throw new Error("the package: GitHub answered " + tarRes.statusCode);
    const len = Number(tarRes.headers["content-length"]);
    if (len !== got.size) throw new Error("the package is not the size the release lists");
    body = DLZMOD_sigThen(sig, tarRes);
    const name = "dlzmod-" + got.version + ".tar";
    const sum = await DLZMOD_uploadRun(body, sd + "/dlzmod-update", name, 64 + len, mounts);
    console.log("dlzmod: update download: " + name + " in place");
    const asked = DLZMOD_uploadAsk(state, sum, name);
    r.state = "done";
    r.error = asked === "asked" ? "" : DLZMOD_ASK_TEXT[asked];
    tell();
  } catch (e) {
    console.error("dlzmod: update download:", e.message);
    fail(e.code === "ENOSPC" ? "The SD card is full. Nothing was kept."
      : /recording/.test(e.message) && e.cut ? e.message.replace("upload", "download")
        : "The download did not finish. Nothing was kept.");
  } finally {
    if (body) body.destroy();
    if (sigRes) sigRes.destroy();
    if (tarRes) tarRes.destroy();
    DLZMOD_updateUpload.running = false;
    DLZMOD_roLater();
  }
}

// the signature and then the package as one stream, the way an upload sends them (DLZMOD_uploadRun).
// Its error is caught here: DLZMOD_uploadRun stops reading early (a recording that starts) and the
// caller then destroys the package's stream, which ends this one with an error; with no one
// listening that error would end the whole server (node 18)
function DLZMOD_sigThen(sig, src) {
  const body = require("stream").Readable.from((async function* () {
    yield sig;
    for await (const c of src) yield c;
  })());
  body.on("error", () => {});
  return body;
}

// #220: From USB Stick... on the Mod page (the mixer's own screen): the update's two files from a FAT
// USB stick (its dlzmod-update folder, or its top folder) to the card, the way a download goes
// (DLZMOD_uploadRun), then the screen asks Install (DLZMOD_uploadAsk). The stick is only read: stock
// mounts it read-only and the copy never remounts it. Exactly one package with its 64-byte .sig, plain
// files (no links), as the drop-in update names them; never a .upd (stock's firmware search, which
// the mod turns off: patch.py "firmware: never offer an update file"). The updater's own checks
// decide at the start after Install, as for every update. usb: () => the stick's mount point, "-"
// when none (server.js's ce("usb"))
async function DLZMOD_relUsb(root, usb, state, mounts, tell) {
  const fsp = require("fs").promises;
  const r = DLZMOD_rel();
  const fail = (text) => {
    r.state = "error";
    r.error = text;
    tell();
  };
  if (DLZMOD_relRunning(r)) return tell();
  if (DLZMOD_updateUpload.running) return fail("An update is being sent to the mixer.\nTry again when it has finished.");
  if (DLZMOD_recNoRead()) return fail("The mixer is busy with a recording.\nCopy the update when it has finished.");
  if (DLZMOD_updateFile(state)("inprogress")) return fail("The last update did not finish.\nSwitch the mixer off and on first.");
  const sd = root ? root() : "-";
  if (!sd || sd === "-") return fail("The mixer does not see its SD card's DLZDATA partition.");
  const stick = usb ? usb() : "-";
  if (!stick || stick === "-" || stick === sd) return fail("The mixer does not see a USB stick.");
  DLZMOD_updateUpload.running = true;
  Object.assign(r, { state: "copying", error: "", version: "", size: 0, summary: "", notes: "", tarUrl: "", sigUrl: "" });
  let tarIn = null;
  let body = null;
  try {
    if (!DLZMOD_uploadMounted(await fsp.readFile(mounts, "utf8"), stick, true)) {
      return fail("The USB stick is not FAT32: the mixer cannot read it.");
    }
    const found = [];
    for (const dir of [stick + "/dlzmod-update", stick]) {
      let names = [];
      try {
        if (await DLZMOD_recReal(dir)) names = await fsp.readdir(dir);
      } catch (e) {}
      for (const name of names) {
        if (!DLZMOD_uploadName(name)) continue;
        try {
          const st = await fsp.lstat(dir + "/" + name);
          const sg = await fsp.lstat(dir + "/" + name + ".sig");
          if (st.isFile() && st.size > 0 && sg.isFile() && sg.size === 64 && !found.some((x) => x.name === name)) {
            found.push({ dir: dir, name: name, size: st.size });
          }
        } catch (e) {}
      }
    }
    if (!found.length) {
      return fail("No mod update on the USB stick.\nPut the update's .tar and .tar.sig\nin a folder dlzmod-update on it.");
    }
    if (found.length > 1) return fail("More than one mod update on the USB stick.\nKeep only the one to install.");
    const f = found[0];
    if (f.size > DLZMOD_UPLOAD_MAX) return fail("This file is too big for a mod update.");
    r.version = DLZMOD_uploadLabel(f.name);
    r.size = f.size;
    tell();
    const sig = await fsp.readFile(f.dir + "/" + f.name + ".sig");
    if (sig.length !== 64) throw new Error("the signature is not 64 bytes");
    tarIn = require("fs").createReadStream(f.dir + "/" + f.name);
    body = DLZMOD_sigThen(sig, tarIn);
    const sum = await DLZMOD_uploadRun(body, sd + "/dlzmod-update", f.name, 64 + f.size, mounts);
    console.log("dlzmod: update from the USB stick: " + f.name + " in place");
    const asked = DLZMOD_uploadAsk(state, sum, f.name);
    r.state = "done";
    r.error = asked === "asked" ? "" : DLZMOD_ASK_TEXT[asked];
    tell();
  } catch (e) {
    console.error("dlzmod: update from the USB stick:", e.message);
    fail(e.code === "ENOSPC" ? "The SD card is full. Nothing was kept."
      : e.cut ? e.message.replace("upload", "copy")
        : "The copy from the USB stick did not finish. Nothing was kept.");
  } finally {
    if (body) body.destroy();
    if (tarIn) tarIn.destroy();
    DLZMOD_updateUpload.running = false;
    DLZMOD_roLater();
  }
}

// the command from the Mod page: status, check, download; from the mixer's own screen and paired
// devices; the state to the sender and to the mixer's screen (its dot on the cogwheel)
async function DLZMOD_release(args, send, opts = {}) {
  const state = opts.state || "/var/lib/dlzmod-update";
  const a = args && typeof args === "object" ? args : {};
  const local = !!(send && send.dlzmodLocal === true);
  const paired = !local && !!(send && send.dlzmodPaired === true);
  // the page's request number comes back in every state this request causes, so the page knows which
  // state answers its check and not one already on its way (#345)
  const ref = typeof a.ref === "number" && isFinite(a.ref) ? a.ref : undefined;
  const msg = (data) => ({ cmd: "DLZMOD_RELEASE_STATE", id: 0, data: ref === undefined ? data : Object.assign({}, data, { ref: ref }) });
  const tell = () => {
    const data = DLZMOD_relPublic();
    for (const to of new Set([local || paired ? send : null, DLZMOD_updateNoteSend.screen])) {
      if (!to) continue;
      try {
        to(msg(data));
      } catch (e) {}
    }
  };
  try {
    if (!local && !paired) {
      try {
        send(msg(Object.assign(DLZMOD_relPublic(), { state: "error", error: "Only from the mixer's own screen or a paired device." })));
      } catch (e) {}
      return;
    }
    if (a.op === "check") return await DLZMOD_relCheck(state, tell);
    if (a.op === "download") {
      return await DLZMOD_relDownload(opts.root || DLZMOD_releaseWatch.root, state, opts.mounts || "/proc/mounts", tell);
    }
    if (a.op === "usb") {
      // (the stick is in the mixer: its own screen only; while a check or download runs, its state
      // stays and only this screen hears why not)
      if (!local || DLZMOD_relRunning(DLZMOD_rel())) {
        try {
          send(msg(Object.assign(DLZMOD_relPublic(), { state: "error", error: local
            ? "The mixer is looking for or fetching an update.\nTry again when it has finished."
            : "Only on the mixer's own screen." })));
        } catch (e) {}
        return;
      }
      return await DLZMOD_relUsb(opts.root || DLZMOD_releaseWatch.root, opts.usb || DLZMOD_releaseWatch.usb, state,
        opts.mounts || "/proc/mounts", tell);
    }
    send(msg(DLZMOD_relPublic()));
  } catch (e) {
    console.error("dlzmod: release " + a.op + ":", e.message);
    const r = DLZMOD_rel();
    if (DLZMOD_relRunning(r)) r.state = "error";
    try {
      send(msg(Object.assign(DLZMOD_relPublic(), { state: "error", error: "That did not work (" + String(a.op).slice(0, 20) + ")" })));
    } catch (e2) {}
  }
}

// the check by itself (dlzmod.updateAuto, on unless turned off on the Mod page): 5 minutes after the
// clock first came from the internet this start, then every 6 hours (1 hour after a failed one); not
// while recording or while an update is sent or checked. Looked at once a minute (by DLZMOD_monoNow,
// which a clock change does not move). root: () => the SD card's mount point, kept for Download
function DLZMOD_releaseWatch(root, every = 60000, usb) {
  const s = DLZMOD_releaseWatch;
  s.root = root;
  if (usb) s.usb = usb;
  if (s.timer) return;
  s.timer = setInterval(() => DLZMOD_releaseTick().catch((e) => console.error("dlzmod: update check:", e.message)), every);
  if (s.timer.unref) s.timer.unref();
  s.netTimer = setInterval(DLZMOD_relNetTick, 5000);
  if (s.netTimer.unref) s.netTimer.unref();
}

// the network came or went (a Wi-Fi stick, a cable): the mixer's screen hears it within 5 s, when
// it differs from what a screen was last told (DLZMOD_relPublic.online), so also a change before the
// first look. Only reads the kernel's routing table. "sent", "same" or "" (nothing told yet / no screen)
function DLZMOD_relNetTick() {
  const told = DLZMOD_relPublic.online;
  const screen = DLZMOD_updateNoteSend.screen;
  if (told === undefined || !screen || DLZMOD_relOnline() === told) return told === undefined || !screen ? "" : "same";
  try {
    screen({ cmd: "DLZMOD_RELEASE_STATE", id: 0, data: DLZMOD_relPublic() });
  } catch (e) {}
  return "sent";
}

async function DLZMOD_releaseTick(o = {}) {
  const s = DLZMOD_releaseWatch;
  const now = (o.now || DLZMOD_monoNow)();
  const get = globalThis.getDataKey;
  const auto = typeof get === "function" ? get("dlzmod.updateAuto") : undefined;
  if (auto === 0 || auto === false) return "off";
  const r = DLZMOD_rel();
  // ("done": the update is on the card, waiting for Install and the switch; not offered again)
  if (r.state === "done") return "done";
  if (DLZMOD_relRunning(r) || DLZMOD_updateUpload.running || DLZMOD_recNoRead()) return "busy";
  if (await DLZMOD_clockSource(o.run || DLZMOD_run) !== "internet") return "offline";
  if (!s.online) s.online = now;
  if (now - s.online < 5 * 60000) return "soon";
  if (r.at && now - r.at < (r.state === "error" ? 3600000 : 6 * 3600000)) return "later";
  await DLZMOD_relCheck(o.state || "/var/lib/dlzmod-update", () => {
    const screen = DLZMOD_updateNoteSend.screen;
    if (screen) {
      try {
        screen({ cmd: "DLZMOD_RELEASE_STATE", id: 0, data: DLZMOD_relPublic() });
      } catch (e) {}
    }
  }, o.now || DLZMOD_monoNow);
  return "checked";
}

// the name the drop-in update looks for (dlzmod-*.tar), a plain one the browser would send
function DLZMOD_uploadName(name) {
  return /^dlzmod-[A-Za-z0-9][A-Za-z0-9._+-]{0,80}\.tar$/.test(name) && !name.includes("..");
}

// fn once the request's body has come in to its end, the rest thrown away as it comes; never when
// the computer went away (no one to answer)
function DLZMOD_uploadDrain(req, fn) {
  if (req.readableEnded || req.complete) return fn();
  if (req.destroyed) return;
  req.on("error", () => {});
  req.once("end", fn);
  req.resume();
}

// all of buf, however many writes the kernel takes for it (a nearly full card can write less
// without an error)
async function DLZMOD_writeAll(fh, buf) {
  for (let off = 0; off < buf.length;) {
    const { bytesWritten } = await fh.write(buf, off, buf.length - off);
    if (!(bytesWritten > 0)) throw Object.assign(new Error("ENOSPC: nothing written"), { code: "ENOSPC" });
    off += bytesWritten;
  }
}

// a file's data and folder entry (its inode) to the card (opened for writing, not written: Windows,
// where the unit tests also run, syncs only such a handle)
async function DLZMOD_syncFile(file) {
  const fh = await require("fs").promises.open(file, "r+");
  try {
    await fh.sync();
  } finally {
    await fh.close();
  }
}

// root is a FAT medium mounted read-write (anyRw: also read-only) in the kernel's mount table (text):
// never a folder that only looks like one (a medium gone, its mount point left on /tmp's tmpfs, which
// is RAM)
function DLZMOD_uploadMounted(text, root, anyRw) {
  return String(text).split("\n").some((line) => {
    const f = line.split(" ");
    return f.length >= 4 && f[2] === "vfat" && (anyRw || f[3].split(",").includes("rw")) &&
      f[1].replace(/\\([0-7]{3})/g, (x, o) => String.fromCharCode(parseInt(o, 8))) === root;
  });
}

// close: the connection ends after the answer (a body not read to its end)
function DLZMOD_uploadAnswer(res, status, text, close) {
  if (res.headersSent || res.destroyed) return;
  const h = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" };
  if (close) h.Connection = "close";
  if (status === 405) h.Allow = "POST";
  res.writeHead(status, h);
  res.end(text);
}

// the medium writable, the body to the temp files, then the update files replaced (DLZMOD_updateUpload).
// Rejects with the reason; nothing of this upload is left then (an error after the old update files
// are removed leaves none). An error with .cut set has a text for the browser
async function DLZMOD_uploadRun(req, dir, name, len, mounts) {
  const fs = require("fs");
  const fsp = fs.promises;
  const root = require("path").dirname(dir);
  const tar = dir + "/.dlzmod-upload.tar.part";
  const sig = dir + "/.dlzmod-upload.sig.part";
  const cut = (text) => Object.assign(new Error(text), { cut: true });
  let fh = null;
  let watch = null;
  let placed = false;
  let sigPlaced = false;
  try {
    await DLZMOD_rw(() => DLZMOD_run("/usr/bin/mount", ["-o", "remount,rw", root]).then((x) =>
      x.ok ? x : Promise.reject(new Error("remount: " + x.err.trim()))));
    if (!DLZMOD_uploadMounted(await fsp.readFile(mounts, "utf8"), root)) {
      throw new Error(root + " is not a writable FAT medium");
    }
    await fsp.mkdir(dir, { recursive: true });
    if (!(await DLZMOD_recReal(dir))) throw new Error(dir + " is not a folder");
    await fsp.rm(tar, { force: true });
    await fsp.rm(sig, { force: true });
    // a recording that starts stops the writing (card time goes to the recording; the rest of the
    // body is then thrown away, so the browser gets the text); the read-only remount waits while the
    // file is written (DLZMOD_roNow)
    let recording = false;
    watch = setInterval(() => {
      DLZMOD_roLater.lastRw = DLZMOD_monoNow();
      if (DLZMOD_recNoRead()) recording = true;
    }, 1000);
    fh = await fsp.open(tar, "w");
    const head = [];
    let got = 0;
    let headLen = 0;
    let writeErr = null;
    // the updater's record of the two files (sha256 of the tar and then its .sig), for the approval
    const sum = require("crypto").createHash("sha256");
    try {
      // a break leaves the request as it is (DLZMOD_uploadDrain reads the rest)
      for await (const c of req.iterator({ destroyOnReturn: false })) {
        if (recording) break;
        got += c.length;
        if (got > len) break;
        let rest = c;
        if (headLen < 64) {
          const part = c.subarray(0, 64 - headLen);
          head.push(part);
          headLen += part.length;
          rest = c.subarray(part.length);
        }
        if (rest.length) {
          await DLZMOD_writeAll(fh, rest).catch((e) => Promise.reject((writeErr = e)));
          sum.update(rest);
        }
      }
    } catch (e) {
      // the card (a full one) throws on; the computer that went away: below
      if (writeErr) throw writeErr;
    }
    if (recording) throw cut("The mixer started a recording, so the upload stopped. Nothing was kept.");
    if (got !== len) throw cut("The upload was cut off. Nothing was kept.");
    await fh.sync();
    if ((await fh.stat()).size !== len - 64) throw new Error("the package on the card is not the size sent");
    await fh.close();
    fh = null;
    // the watch runs on (its "recently writable" mark) until the end: a read-only remount between
    // removing the old update files and the renames would leave none
    // the signature in its own synced temp file, then the update files replaced: never two packages
    // (the update refuses both), a package only with its complete signature
    const sh = await fsp.open(sig, "w");
    try {
      await DLZMOD_writeAll(sh, Buffer.concat(head));
      await sh.sync();
    } finally {
      await sh.close();
    }
    for (const f of await fsp.readdir(dir)) {
      if (!/^dlzmod-.*\.tar(\.sig)?$/.test(f)) continue;
      const st = await fsp.lstat(dir + "/" + f);
      if (st.isFile()) await fsp.unlink(dir + "/" + f);
    }
    // each synced again under its new name: FAT's rename writes the new folder entry with no first
    // cluster and size 0, the real ones only when the kernel writes the file's inode back (up to
    // ~30 s later; the folder's sync does not) [PC: tests/upload.sh, a power cut after the answer
    // left a 0-byte package]
    await fsp.rename(sig, dir + "/" + name + ".sig");
    sigPlaced = true;
    await DLZMOD_syncFile(dir + "/" + name + ".sig");
    await fsp.rename(tar, dir + "/" + name);
    placed = true;
    await DLZMOD_syncFile(dir + "/" + name);
    DLZMOD_syncDir(dir);
    return sum.update(Buffer.concat(head)).digest("hex");
  } catch (e) {
    if (fh) await fh.close().catch(() => {});
    if (!placed) {
      await fsp.rm(tar, { force: true }).catch(() => {});
      await fsp.rm(sig, { force: true }).catch(() => {});
      if (sigPlaced) await fsp.rm(dir + "/" + name + ".sig", { force: true }).catch(() => {});
    }
    throw e;
  } finally {
    if (watch) clearInterval(watch);
  }
}

// #136: the last starts' syslog (dlzmod-bootlog puts it in /run once the report of this start is in
// the log, ~2.5 min after power-on) copied to the SD card's dlzmod-logs/, written like the update
// upload: through the queue of remounts (no second mount of DLZDATA), not while the mixer records or
// an upload runs, temp file and fsync before the renames, read-only again after it (DLZMOD_roLater).
// dlzmod-bootlog used to mount DLZDATA itself ~10 s into the start, where starts hang (#81): a start
// that froze then left a broken FAT chain. Looked for every `every` ms; each new file once, at most 3
// tries (a card the kernel set read-only for its errors refuses every one). Never in the first 90 s
// after power-on (the report waits that long anyway): the start that installs this as an update still
// runs the old early dlzmod-bootlog job (the updater does not reload systemd), which now only writes
// to /run. root: () => the SD card's mount point ("-" when empty), server.js's ce("sd")
function DLZMOD_bootlogCopy(root, src = "/run/dlzmod-bootlog/syslog-last-boots.txt", mounts = "/proc/mounts", every = 15000,
  uptime = "/proc/uptime") {
  const s = DLZMOD_bootlogCopy;
  // started with the server like this copy (no hook of its own in server.js): Diagnostic Logging's
  // 7 days (#302)
  if (src === "/run/dlzmod-bootlog/syslog-last-boots.txt") DLZMOD_diagWatch();
  clearInterval(s.timer);
  s.timer = setInterval(() => s.tick(), every);
  s.tick = async () => {
    if (s.running) return;
    s.running = true;
    try {
      const fs = require("fs");
      let mtime;
      try {
        if (!(parseFloat(fs.readFileSync(uptime, "utf8")) >= 90)) return;
        mtime = fs.statSync(src).mtimeMs;
      } catch (e) {
        return;   // not there yet
      }
      if (mtime !== s.file) {
        s.file = mtime;
        s.tries = 0;
      }
      if (s.tries >= 3) return;
      const r = root();
      if (!r || r === "-" || DLZMOD_recNoRead() || DLZMOD_updateUpload.running) return;
      s.tries++;
      try {
        await DLZMOD_bootlogWrite(src, r + "/dlzmod-logs", r, mounts);
        s.tries = 3;
        console.log("dlzmod: boot log copied to " + r + "/dlzmod-logs");
      } catch (e) {
        console.error("dlzmod: boot log copy:", e.message);
      } finally {
        DLZMOD_roLater();
      }
    } catch (e) {
      // node 18 ends the whole server on an unhandled rejection
      console.error("dlzmod: boot log copy:", e.message);
    } finally {
      s.running = false;
    }
  };
}

// the remount and the writing in one turn of the queue, so no read-only remount comes in between (a
// recording that starts meanwhile gets its read-write remount after it: ~1 s). A power cut leaves the
// old pair, or the .prev with the temp file next to it (removed by the next copy)
async function DLZMOD_bootlogWrite(src, dir, root, mounts) {
  const fsp = require("fs").promises;
  const name = dir + "/syslog-last-boots";
  const part = dir + "/.syslog-last-boots.txt.part";
  const data = await fsp.readFile(src);
  await DLZMOD_rw(async () => {
    const x = await DLZMOD_run("/usr/bin/mount", ["-o", "remount,rw", root]);
    if (!x.ok) throw new Error("remount: " + x.err.trim());
    if (!DLZMOD_uploadMounted(await fsp.readFile(mounts, "utf8"), root)) {
      throw new Error(root + " is not a writable FAT medium");
    }
    await fsp.mkdir(dir, { recursive: true });
    if (!(await DLZMOD_recReal(dir))) throw new Error(dir + " is not a folder");
    await fsp.rm(part, { force: true });
    const fh = await fsp.open(part, "w");
    try {
      await DLZMOD_writeAll(fh, data);
      await fh.sync();
    } catch (e) {
      // a full card: no orphan of the log's size left behind
      await fh.close().catch(() => {});
      await fsp.rm(part, { force: true }).catch(() => {});
      throw e;
    } finally {
      await fh.close().catch(() => {});
    }
    // each file synced under its new name: over an existing .prev, FAT's rename frees the old file's
    // clusters but writes the reused folder entry only with the renamed file's own inode, which a
    // sync of the folder does not write; a power cut before that left .prev pointing at free
    // clusters [PC test: tests/bootlog-copy.sh]
    const prev = await fsp.rename(name + ".txt", name + ".prev.txt").then(() => true, (e) => {
      if (e.code !== "ENOENT") throw e;
      return false;
    });
    if (prev) await DLZMOD_syncFile(name + ".prev.txt");
    await fsp.rename(part, name + ".txt");
    await DLZMOD_syncFile(name + ".txt");
    DLZMOD_syncDir(dir);
  });
}

// #57: the installer's backup of the internal memory on the card (notes/installer.md, "eMMC backup"):
// DLZDATA/dlzmod-backup holds the image, its README and, only while an install runs or after one
// that was cut, the image's .part. These exact names are all that is ever looked at or removed: no
// name comes from a client, nothing outside that one folder, nothing recursive. The image is the internal
// memory as it was at the install (never changed since), made again only by installing again.
const DLZMOD_BACKUP_DIR = "dlzmod-backup";
const DLZMOD_BACKUP_IMAGE = "emmc-user.img.zst";
const DLZMOD_BACKUP_FILES = [DLZMOD_BACKUP_IMAGE, DLZMOD_BACKUP_IMAGE + ".part", "README.txt"];

// what the Mod page shows: {card, busy, present, size, partial, local}. card: DLZDATA is seen; busy: the
// mixer records, so the card is left alone; present/size: the finished image (a stat, the file is
// never read); partial: size of a leftover .part, 0 when none. Links and folders under these names
// do not count as the backup
async function DLZMOD_backupState(root, local) {
  const s = { card: false, busy: false, present: false, size: 0, partial: 0, local: !!local };
  const r = root();
  if (!r || r === "-") return s;
  s.card = true;
  if (DLZMOD_recNoRead()) {
    s.busy = true;
    return s;
  }
  const fsp = require("fs").promises;
  const stat = async (name) => {
    try {
      const st = await fsp.lstat(r + "/" + DLZMOD_BACKUP_DIR + "/" + name);
      return st.isFile() ? st.size : -1;
    } catch (e) {
      return -1;
    }
  };
  const img = await stat(DLZMOD_BACKUP_IMAGE);
  const part = await stat(DLZMOD_BACKUP_IMAGE + ".part");
  s.present = img >= 0;
  s.size = img >= 0 ? img : 0;
  s.partial = part > 0 ? part : 0;
  return s;
}

// the Mod page asks (DLZMOD_BACKUP): the state, to anyone who asks; the answer goes to the sender only
async function DLZMOD_backup(args, send, root) {
  try {
    const local = !!(send && send.dlzmodLocal === true);
    send({ cmd: "DLZMOD_BACKUP_STATE", id: 0, data: await DLZMOD_backupState(root, local) });
  } catch (e) {
    console.error("dlzmod: backup state:", e.message);
  }
}

// Delete Backup (DLZMOD_BACKUP_DELETE, also in DLZMOD_SCREEN_ONLY): from the mixer's own screen only,
// not while it records or an update is sent. DLZDATA is read-only: written through the queue of
// remounts like the boot log copy, read-only again afterwards (DLZMOD_roLater)
async function DLZMOD_backupDelete(args, send, root, mounts = "/proc/mounts") {
  const reply = (cmd, data) => {
    try {
      send({ cmd: cmd, id: 0, data: data });
    } catch (e) {}
  };
  const result = (ok, text) => reply("DLZMOD_BACKUP_RESULT", { ok: ok, text: text });
  const local = !!(send && send.dlzmodLocal === true);
  if (!local) return result(false, "The backup can only be deleted\non the mixer's own screen.");
  const s = DLZMOD_backupDelete;
  if (s.running) return result(false, "The backup is being deleted.\nTry again in a moment.");
  if (DLZMOD_updateUpload.running) return result(false, "An update is being sent to the mixer.\nTry again when it has finished.");
  if (DLZMOD_recNoRead()) return result(false, "The mixer is busy with a recording.\nDelete the backup when it has finished.");
  const r = root();
  if (!r || r === "-") return result(false, "The mixer does not see the DLZDATA\npartition of its SD card.");
  s.running = true;
  try {
    const was = await DLZMOD_backupState(root, true);
    if (!was.present && !was.partial) {
      result(false, "There is no backup on the card.");
    } else {
      const n = await DLZMOD_backupRemove(r, mounts);
      console.log("dlzmod: backup deleted on the screen (" + n + " files)");
      result(true, "The backup is deleted.\nInstalling the mod again makes a new one.");
    }
  } catch (e) {
    console.error("dlzmod: backup delete:", e.message);
    result(false, e.refused || "The backup could not be deleted.\nTry again.");
  } finally {
    s.running = false;
    DLZMOD_roLater();
  }
  await DLZMOD_backup(args, send, root);
}

// the remount and the removing in one turn of the queue (no read-only remount in between). Each of
// the three names, inside <root>/dlzmod-backup only and only when it is a plain file; then the
// folder, only if nothing else is in it (rmdir refuses otherwise), so something the owner put there
// stays. Returns how many files went
async function DLZMOD_backupRemove(root, mounts) {
  const fsp = require("fs").promises;
  const dir = root + "/" + DLZMOD_BACKUP_DIR;
  let n = 0;
  await DLZMOD_rw(async () => {
    const x = await DLZMOD_run("/usr/bin/mount", ["-o", "remount,rw", root]);
    if (!x.ok) throw new Error("remount: " + x.err.trim());
    if (!DLZMOD_uploadMounted(await fsp.readFile(mounts, "utf8"), root)) {
      throw new Error(root + " is not a writable FAT medium");
    }
    // a recording that started while the remount waited its turn
    if (DLZMOD_recNoRead()) {
      throw Object.assign(new Error("recording"), { refused: "The mixer is busy with a recording.\nDelete the backup when it has finished." });
    }
    if (!(await DLZMOD_recReal(dir))) throw new Error(dir + " is not a folder");
    for (const name of DLZMOD_BACKUP_FILES) {
      const f = dir + "/" + name;
      let st;
      try {
        st = await fsp.lstat(f);
      } catch (e) {
        if (e.code === "ENOENT") continue;
        throw e;
      }
      if (!st.isFile()) continue;
      await fsp.unlink(f);
      n++;
    }
    await fsp.rmdir(dir).catch(() => {});
    DLZMOD_syncDir(root);
  });
  return n;
}

// port 89 (the screen's connection) on loopback only, IPv4 and IPv6: app.js connects to
// "localhost", which Node 18 resolves to ::1 first when the mixer has an IPv6 address. Stock
// listened on every interface. Without IPv6 the ::1 listener only logs
function DLZMOD_listen89(server, onConnection) {
  server.listen(89, "127.0.0.1");
  const v6 = require("net").createServer();
  v6.on("connection", onConnection);
  v6.on("error", (e) => console.error("dlzmod: port 89 on ::1:", e.message));
  v6.listen(89, "::1");
}

function DLZMOD_nmDir() {
  return "/etc/NetworkManager/system-connections";
}

// nmcli -t: fields split on ":", a ":" or "\" inside a value is escaped with "\"
function DLZMOD_nmSplit(line) {
  const out = [];
  let cur = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "\\" && i + 1 < line.length) cur += line[++i];
    else if (c === ":") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

// NetworkManager's SECURITY column: "open", "wpa-psk" (also WPA2/WPA3 mixed), "sae" (WPA3 only) or
// "unsupported" (WEP, enterprise logins)
function DLZMOD_wifiSecurity(sec) {
  const s = (sec || "").trim();
  if (!s || s === "--") return "open";
  if (/802\.1X|WEP/.test(s)) return "unsupported";
  if (/WPA[12]/.test(s)) return "wpa-psk";
  if (/WPA3/.test(s)) return "sae";
  return "unsupported";
}

// `nmcli -t -f IN-USE,SSID,SIGNAL,SECURITY device wifi list`: one entry per name (its strongest
// access point), the connected one first, then by signal; hidden networks (no name) left out.
// known: names with a saved connection.
function DLZMOD_wifiParseList(text, known = []) {
  const by = new Map();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    // a name with a line break in it (an access point can send one: nmcli escapes only ":" and "\")
    // splits into lines that never have 4 fields, its own ":" being escaped: such rows are dropped,
    // as are names with other control characters
    const fields = DLZMOD_nmSplit(line);
    const [inUse, ssid, signal, security] = fields;
    if (fields.length !== 4 || !/^[ *]?$/.test(inUse) || !/^\d{1,3}$/.test(signal)) continue;
    if (!ssid || /[\x00-\x1f\x7f]/.test(ssid)) continue;
    const n = { ssid: ssid, signal: Number(signal) || 0, security: DLZMOD_wifiSecurity(security),
      active: inUse === "*", known: known.includes(ssid) };
    const old = by.get(ssid);
    if (!old || n.signal > old.signal) by.set(ssid, Object.assign(n, { active: n.active || !!(old && old.active) }));
    else if (n.active) old.active = true;
  }
  return [...by.values()].sort((a, b) => b.active - a.active || b.signal - a.signal || (a.ssid < b.ssid ? -1 : 1));
}

// WPA passphrase: 8-63 printable ASCII characters, or 64 hex digits
function DLZMOD_wifiPskOk(psk) {
  return typeof psk === "string" && (/^[\x20-\x7e]{8,63}$/.test(psk) || /^[0-9a-fA-F]{64}$/.test(psk));
}

// root password for SSH: 8-64 printable ASCII characters (what Mackie's keyboard can type)
function DLZMOD_sshPasswordOk(pw) {
  return typeof pw === "string" && /^[\x20-\x7e]{8,64}$/.test(pw);
}

// file for a saved network: the name in hex (any bytes, nothing to escape in a path)
function DLZMOD_wifiFile(ssid, dir = DLZMOD_nmDir()) {
  return dir + "/dlzmod-wifi-" + Buffer.from(ssid, "utf8").toString("hex") + ".nmconnection";
}

// NetworkManager keyfile. The name as a byte list (keyfile's form for any SSID, nothing to escape);
// the password with GKeyFile escapes (backslash, and every space: leading and trailing ones would
// be trimmed). security: "open", "wpa-psk" or "sae".
function DLZMOD_wifiKeyfile(ssid, security, psk, uuid) {
  const esc = (v) => v.replace(/\\/g, "\\\\").replace(/ /g, "\\s");
  const lines = [
    "[connection]",
    "id=dlzmod-wifi-" + uuid.slice(0, 8),
    "uuid=" + uuid,
    "type=wifi",
    "autoconnect=true",
    "",
    "[wifi]",
    "mode=infrastructure",
    "ssid=" + [...Buffer.from(ssid, "utf8")].join(";") + ";",
    "",
  ];
  if (security !== "open") lines.push("[wifi-security]", "key-mgmt=" + security, "psk=" + esc(psk), "");
  lines.push("[ipv4]", "method=auto", "", "[ipv6]", "addr-gen-mode=stable-privacy", "method=auto", "");
  return lines.join("\n");
}

// runs a program without a shell; input goes to its stdin. Never rejects: {ok, out, err}.
// evolve-node runs at nice -20 (and at real-time priority, SCHED_FIFO 20, on a card the #140 drop-in
// has not reached) and children inherit it: they run as normal processes (chrt -o 0, and nice -n 20
// on top of the inherited -20 gives nice 0), so ssh-keygen cannot hold up the screen or audio.
function DLZMOD_run(file, args, input, timeout = 30000) {
  return new Promise((resolve) => {
    try {
      const p = require("child_process").execFile("/usr/bin/chrt",
        ["-o", "0", "/usr/bin/nice", "-n", "20", file].concat(args), { timeout: timeout },
        (e, out, err) => resolve({ ok: !e, out: String(out || ""), err: String(err || (e && e.message) || "") }));
      p.stdin.on("error", () => {});   // a child that exits before reading: no crash of the hub
      p.stdin.end(input === undefined ? "" : input);
    } catch (e) {
      resolve({ ok: false, out: "", err: e.message });
    }
  });
}

// a file on the card's root that must survive a power cut right after (see DLZMOD_updateNoteSeen):
// temp file, fsync, rename, fsync of the folder
function DLZMOD_writeDurable(file, data, mode) {
  const fs = require("fs");
  const tmp = file + ".dlzmod-new";
  const fd = fs.openSync(tmp, "w", mode);
  try {
    fs.fchmodSync(fd, mode);
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
  DLZMOD_syncDir(require("path").dirname(file));
}

function DLZMOD_syncDir(dir) {
  const fs = require("fs");
  try {
    const d = fs.openSync(dir, "r");
    try {
      fs.fsyncSync(d);
    } finally {
      fs.closeSync(d);
    }
  } catch (e) {
    if (process.platform !== "win32") console.error("dlzmod: folder not flushed:", dir, e.message);
  }
}

// saved networks: name -> uuid, from our keyfiles
function DLZMOD_wifiSaved(dir = DLZMOD_nmDir()) {
  const fs = require("fs");
  const saved = {};
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch (e) {}
  for (const f of names) {
    const m = /^dlzmod-wifi-([0-9a-f]+)\.nmconnection$/.exec(f);
    if (!m) continue;
    try {
      const u = /^uuid=(.+)$/m.exec(fs.readFileSync(dir + "/" + f, "utf8"));
      if (u) saved[Buffer.from(m[1], "hex").toString("utf8")] = u[1].trim();
    } catch (e) {}
  }
  return saved;
}

// status for the Network panel: stick present, Wi-Fi state, network name, address, SSH on, and an SSH
// change still running ("on"/"off", DLZMOD_net), so the card still says so when the screen lost its own
// mark (a reload, another network change)
async function DLZMOD_netState(run = DLZMOD_run, paths = DLZMOD_sshPaths(), diag = DLZMOD_diagFile(), host = DLZMOD_hostPaths()) {
  const st = { stick: false, wifi: "", ssid: "", signal: 0, ip: "", ssh: false, sshKeep: false,
    sshBusy: DLZMOD_net.sshBusy || "", diag: require("fs").existsSync(diag), name: host.get(), nameDefault: DLZMOD_hostDefault(host) };
  const dev = await run("/usr/bin/nmcli", ["-t", "-f", "DEVICE,TYPE,STATE", "device", "status"]);
  let wdev = "";
  for (const line of dev.out.split("\n")) {
    const [d, type, state] = DLZMOD_nmSplit(line);
    if (type !== "wifi" || wdev) continue;
    wdev = d;
    st.stick = true;
    // also "connected (externally)", "connected (local only)", "connected (site only)"
    st.wifi = /^connecting/.test(state) ? "connecting" : /^connected/.test(state) ? "connected"
      : state === "unavailable" || state === "unmanaged" ? "unavailable" : "disconnected";
  }
  if (st.wifi === "connected") {
    const list = await run("/usr/bin/nmcli", ["-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list", "--rescan", "no"]);
    const a = DLZMOD_wifiParseList(list.out).find((n) => n.active);
    if (a) Object.assign(st, { ssid: a.ssid, signal: a.signal });
    const ip = await run("/usr/bin/nmcli", ["-g", "IP4.ADDRESS", "device", "show", wdev]);
    st.ip = (ip.out.split("\n")[0].split(" | ")[0] || "").replace(/\/\d+$/, "").trim();
  }
  st.ssh = (await run("/bin/systemctl", ["is-active", "ssh"])).out.trim() === "active";
  st.sshKeep = require("fs").existsSync(paths.keep);
  return st;
}

// the command from the screen. One change at a time; status and scans may run alongside; a status
// asked for while one is still running (a slow NetworkManager, the 3 s poll) is dropped.
async function DLZMOD_net(args, send, opts = {}) {
  const run = opts.run || DLZMOD_run;
  const dir = opts.dir || DLZMOD_nmDir();
  const paths = DLZMOD_sshPaths(opts);
  const diag = opts.diagFile || DLZMOD_diagFile();
  const host = DLZMOD_hostPaths(opts);
  const reply = (cmd, data) => {
    try {
      send({ cmd: cmd, id: 0, data: data });
    } catch (e) {}
  };
  // Diagnostic Logging's answers under its own title (#302), its failures included
  const title = (args || {}).op === "diag" ? "Diagnostic Logging" : (args || {}).op === "hostname" ? "Mixer Name" : undefined;
  const result = (ok, text) => reply("DLZMOD_NET_RESULT", { ok: ok, text: text, title: title });
  // the screen's status, with the Remote Control panel's (PIN included: only ever to the screen)
  const state = async () => Object.assign(await DLZMOD_netState(run, paths, diag, host), { pair: DLZMOD_pairStatus() });
  const a = args || {};
  try {
    // another device on the network: no network name, address or SSH state, and nothing run (its
    // polls would otherwise crowd out the screen's, one status at a time)
    if (a.op === "status" && !(send && send.dlzmodLocal === true)) {
      return reply("DLZMOD_NET_STATE", { stick: false, wifi: "", ssid: "", signal: 0, ip: "", ssh: false, sshKeep: false,
        unknown: true, remote: true });
    }
    if (a.op === "status") {
      if (DLZMOD_net.status) return;
      DLZMOD_net.status = true;
      try {
        return reply("DLZMOD_NET_STATE", await state());
      } finally {
        DLZMOD_net.status = false;
      }
    }
    if (!(send && send.dlzmodLocal === true)) {
      if (a.op === "scan") return reply("DLZMOD_WIFI_LIST", { networks: [], error: "Only on the mixer's own screen" });
      return result(false, "Network settings can only be changed\non the mixer's own screen.");
    }
    if (a.op === "scan") {
      const r = await run("/usr/bin/nmcli", ["-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list",
        "--rescan", "yes"], undefined, 25000);
      return reply("DLZMOD_WIFI_LIST", r.ok
        ? { networks: DLZMOD_wifiParseList(r.out, Object.keys(DLZMOD_wifiSaved(dir))) }
        : { networks: [], error: "No Wi-Fi networks found" });
    }
    if (DLZMOD_net.busy) return result(false, "Still busy with the last change, try again in a moment");
    DLZMOD_net.busy = true;
    try {
      if (a.op === "connect") await DLZMOD_wifiConnect(a, run, dir, result);
      else if (a.op === "forget") await DLZMOD_wifiForget(String(a.ssid || ""), run, dir, result);
      else if (a.op === "ssh") {
        DLZMOD_net.sshBusy = a.on ? "on" : "off";
        await DLZMOD_sshSet(a, run, result, opts.sshdDir, paths);
      } else if (a.op === "sshKeep") await DLZMOD_sshKeep(a, run, result, paths);
      else if (a.op === "diag") await DLZMOD_diagSet(!!a.on, run, result, diag);
      else if (a.op === "hostname") await DLZMOD_hostSet(a.name, run, result, host);
      else if (a.op === "pair" && a.on) {
        const r = DLZMOD_pairSet(true);
        result(!!r, r ? "Control from other devices is on" : "Could not save the setting");
      } else if (a.op === "pair") {
        const r = DLZMOD_pairSet(false);
        result(!!r, r ? "Control from other devices is off.\nAll devices are forgotten."
          : "Off now, but the card could not save it:\npaired devices may come back after a restart.");
      } else if (a.op === "pairForget") {
        const r = DLZMOD_pairForget();
        result(r === "saved", r === "removed"
          ? "All devices are forgotten.\nThe card could not save the setting, so control\nfrom other devices is off."
          : !r ? "Forgotten now, but the card could not save it:\nthey may come back after a restart."
          : DLZMOD_pair().own ? "All devices are forgotten.\nYour own PIN stays." : "All devices are forgotten.\nThe PIN is new.");
      } else if (a.op === "pairPin") {
        const pin = typeof a.pin === "string" ? a.pin.trim() : "";
        const why = DLZMOD_pairSetPin(pin);
        // done: no popup on the screen (quiet), its Remote panel shows the new PIN
        if (why) result(false, why);
        else reply("DLZMOD_NET_RESULT", { ok: true, text: pin ? "Your own PIN is set" : "Back to a random PIN", quiet: true });
      } else result(false, "Unknown network action");
    } finally {
      DLZMOD_net.busy = false;
      DLZMOD_net.sshBusy = "";
    }
    reply("DLZMOD_NET_STATE", await state());
  } catch (e) {
    console.error("dlzmod: network " + a.op + ":", e.message);
    result(false, a.op === "diag" ? "Diagnostic logging could not be changed\n(the card could not save it)." : "That did not work (" + a.op + ")");
  }
}

// Mixer Name (#17): the network name (hostname), so <name>.local and the router's device list show
// it. Only from the mixer's own screen, like every DLZMOD_NET change (DLZMOD_net refuses the rest).
// Stock's first start (faderlink) sets the hostname once and writes /root/.sethostname; the mod never
// touches that marker, so the name is never set back. Files written: /etc/hosts (here) and
// /etc/hostname (hostnamectl). The default is the stock name per model: /root/.dlzlite is what tells
// an XS from the full-size (read only, never written).
function DLZMOD_hostPaths(o = {}) {
  return { hosts: o.hostsFile || "/etc/hosts", lite: o.liteFile || "/root/.dlzlite",
    get: o.hostname || (() => require("os").hostname()) };
}

function DLZMOD_hostDefault(p = DLZMOD_hostPaths()) {
  return require("fs").existsSync(p.lite) ? "mackie-dlz-creator-xs" : "mackie-dlz-creator";
}

// what the owner typed turned into a hostname label: lower case, spaces and underscores to hyphens,
// everything else but letters, digits and hyphens dropped, no hyphen at either end, at most 63
// characters. "" when nothing is left.
function DLZMOD_hostClean(input) {
  let n = String(input === undefined || input === null ? "" : input).slice(0, 256).toLowerCase()
    .replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-{2,}/g, "-").replace(/^-+/, "");
  n = n.slice(0, 63).replace(/-+$/, "");
  return n;
}

function DLZMOD_hostValid(n) {
  return typeof n === "string" && /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(n);
}

// /etc/hosts with the hostname changed: only the tokens that were the old name (Debian's
// "127.0.1.1 <name>" line, and the ::1 line faderlink's own edit also renamed) and the 127.0.1.1 line
// itself change; every other line stays byte for byte (the localhost lines matter: faderlink connects
// to ws://localhost:80). No 127.0.1.1 line: one is added.
function DLZMOD_hostsRewrite(text, oldName, name) {
  const lines = String(text).split("\n");
  let found = false;
  for (let i = 0; i < lines.length; i++) {
    const body = lines[i].replace(/\r$/, "");
    if (/^\s*(#|$)/.test(body)) continue;
    // leading space, the entry, and a trailing comment apart: names go into the entry only (as
    // DLZMOD_hostsNames reads it), never after a "#"
    const m = /^(\s*)([^#]*?)(\s*(#.*)?)$/.exec(body);
    const parts = m[2].split(/(\s+)/);   // address, space, name, space, name ...
    let changed = false;
    const loop = /^127\.0\.1\.1$/.test(parts[0]);
    for (let k = 2; k < parts.length; k += 2) {
      if (oldName && DLZMOD_hostValid(oldName) && oldName !== "localhost" && parts[k].toLowerCase() === oldName) {
        parts[k] = name;
        changed = true;
      }
    }
    if (loop) {
      found = true;
      if (!parts.slice(2).some((x, j) => j % 2 === 0 && x === name)) {
        parts.push(" ", name);
        changed = true;
      }
    }
    if (changed) lines[i] = m[1] + parts.join("") + m[3] + lines[i].slice(body.length);
  }
  let out = lines.join("\n");
  if (!found) out += (out === "" || out.endsWith("\n") ? "" : "\n") + "127.0.1.1   " + name + "\n";
  return out;
}

// every name /etc/hosts gives an address, lower case (comments and the addresses left out)
function DLZMOD_hostsNames(text) {
  const out = [];
  for (const line of String(text).split("\n")) {
    const words = line.replace(/#.*/, "").trim().split(/\s+/);
    for (const w of words.slice(1)) if (w) out.push(w.toLowerCase());
  }
  return out;
}

// name = what the owner typed; empty = back to the stock name. The new name is checked before any
// file or program is touched, and only the checked label ever reaches a file or an argument list.
// Order: /etc/hosts first (a failure there changes nothing), then hostnamectl (writes /etc/hostname
// and sets the running name; when it fails and the running name did not change, /etc/hosts goes
// back), then avahi: avahi-daemon takes its name at its start, so it is restarted if it runs
// (try-restart: never started by a rename; mDNS only; the dump has no avahi-set-host-name).
// NetworkManager needs nothing: its DHCP client sends the system's name when it asks for a lease.
// A browser paired at the old .local name has its cookie for that name only: it pairs again.
async function DLZMOD_hostSet(typed, run, result, p = DLZMOD_hostPaths()) {
  const fs = require("fs");
  if (typeof typed !== "string") return result(false, "Not a usable name.\nUse letters, digits and hyphens.");
  const raw = typed;
  const name = raw.trim() === "" ? DLZMOD_hostDefault(p) : DLZMOD_hostClean(raw);
  if (!DLZMOD_hostValid(name)) return result(false, "Not a usable name.\nUse letters, digits and hyphens.");
  if (name === "localhost") return result(false, "That name cannot be used.");
  const old = String(p.get() || "").trim().toLowerCase();
  const back = raw.trim() === "";
  const said = (extra) => (back ? "Back to the original name:\n" : "The mixer is now called\n") + name + ".local" + (extra || "");
  if (name === old) return result(true, said("\nThat is the name it already has."));
  let before;
  try {
    before = fs.readFileSync(p.hosts, "utf8");
  } catch (e) {
    console.error("dlzmod: hostname, /etc/hosts:", e.message);
    return result(false, "Could not change the name.");
  }
  // a name /etc/hosts already has for something else (ip6-localhost, a computer on the network): the
  // next change would rename that entry along with it
  if (DLZMOD_hostsNames(before).includes(name)) return result(false, "That name cannot be used.");
  try {
    DLZMOD_writeDurable(p.hosts, DLZMOD_hostsRewrite(before, old, name), fs.statSync(p.hosts).mode & 0o777);
  } catch (e) {
    console.error("dlzmod: hostname, /etc/hosts:", e.message);
    return result(false, "Could not change the name.");
  }
  const set = await run("/usr/bin/hostnamectl", ["set-hostname", name]);
  if (!set.ok) {
    console.error("dlzmod: hostnamectl:", set.err.split("\n")[0]);
    // it can fail after the name was set (a D-Bus timeout to hostnamed): /etc/hosts then stays new
    let now = "";
    try {
      now = String(p.get() || "").trim().toLowerCase();
    } catch (e) {}
    if (now !== name) {
      try {
        DLZMOD_writeDurable(p.hosts, before, fs.statSync(p.hosts).mode & 0o777);
      } catch (e) {}
      return result(false, "Could not change the name.");
    }
  }
  const paired = "\nBrowsers paired at the old name pair again.";
  const mdns = await run("/bin/systemctl", ["try-restart", "avahi-daemon"]);
  if (!mdns.ok) return result(true, said("\nOther devices may see it only after a restart." + paired));
  result(true, said("\nThe router may show it after the next reconnect." + paired));
}

// Bluetooth Name (#17): the name phones see, set on Mackie's Bluetooth panel. Stock's faderlink gives
// the Bluetooth module its name once (a fixed one per model: "DLZ | Creator XS" with /root/.dlzlite,
// else "DLZ | Creator"), the first time Bluetooth is on, then writes /root/.bt-name-set-v2; the
// module keeps it. The owner's name goes to /var/lib/dlzmod/bt-name; bt-name-new asks the card's
// faderlink start (sd-system/dlzmod-faderlink) to take the marker away and start once a copy of
// faderlink with that name (sd-system/dlzmod-btname), so the name changes at the next start. The
// marker is never removed here: a running faderlink reads it each time Bluetooth is turned on and
// would send its own name. /root/.dlzlite is only read. At most as long as the stock name (16
// characters on the XS, 13 on the full-size: the frame in faderlink has no room for more).
function DLZMOD_btPaths(o = {}) {
  return {
    name: o.btName || "/var/lib/dlzmod/bt-name",
    ask: o.btAsk || "/var/lib/dlzmod/bt-name-new",
    marker: o.btMarker || "/root/.bt-name-set-v2",
    lite: o.liteFile || "/root/.dlzlite",
    status: o.btStatus || "/run/dlzmod-faderlink/status",
    ran: o.btRan || "/run/dlzmod-faderlink/ran",
  };
}

function DLZMOD_btStock(p = DLZMOD_btPaths()) {
  return require("fs").existsSync(p.lite) ? "DLZ | Creator XS" : "DLZ | Creator";
}

// printable ASCII (the module's own character set is unknown: nothing it might not show), no space
// at either end, 1 to max characters
function DLZMOD_btValid(n, max) {
  return typeof n === "string" && n.length >= 1 && n.length <= max && /^[\x20-\x7e]+$/.test(n) && n.trim() === n;
}

// the owner's name on the card, "" without one (or one this would not have written)
function DLZMOD_btSaved(p = DLZMOD_btPaths()) {
  let n = "";
  try {
    n = require("fs").readFileSync(p.name, "latin1").replace(/\n$/, "");
  } catch (e) {}
  return DLZMOD_btValid(n, DLZMOD_btStock(p).length) ? n : "";
}

// the panel's state: name ("" = the stock name), stock, max, pending (the module does not have the
// name the panel shows yet: a request, or an own name and no marker: faderlink sends it only once
// Bluetooth is on; with no own name and nothing asked, no note, also on a mixer whose Bluetooth was
// never on, where Mackie's name simply comes at the first turn-on), asked (a request newer than this start's faderlink:
// a rename made after it, which only the next start takes), last (this start's faderlink:
// "patched", "refused" or ""), again (pending, and dlzmod-faderlink did not run in this boot: its
// drop-in came with this start's update step, after systemd had loaded faderlink's unit; the next
// start runs it), remote. dlzmod-faderlink puts the request back when it could not give
// the name (a refused copy, a second start in one boot) and writes its status after that, so such a
// request is not "asked"
function DLZMOD_btState(p = DLZMOD_btPaths(), local = true) {
  const fs = require("fs");
  const stock = DLZMOD_btStock(p), name = DLZMOD_btSaved(p);
  const mtime = (f) => {
    try {
      return fs.statSync(f).mtimeMs;
    } catch (e) {
      return -1;
    }
  };
  let last = "";
  try {
    last = fs.readFileSync(p.status, "utf8").trim();
  } catch (e) {}
  const ask = mtime(p.ask), status = mtime(p.status);
  const pending = ask >= 0 || (name !== "" && !fs.existsSync(p.marker));
  return { name: name, stock: stock, max: stock.length, pending: pending, asked: ask >= 0 && ask > status,
    again: pending && !fs.existsSync(p.ran), last: last === "patched" || last === "refused" ? last : "",
    remote: !local };
}

// the panel asks (DLZMOD_BT_NAME): to anyone (the name is what every phone nearby sees anyway); the
// answer goes to the sender only
function DLZMOD_btName(args, send, p = DLZMOD_btPaths()) {
  try {
    send({ cmd: "DLZMOD_BT_NAME_STATE", id: 0, data: DLZMOD_btState(p, !!(send && send.dlzmodLocal === true)) });
  } catch (e) {
    console.error("dlzmod: Bluetooth name state:", e.message);
  }
}

// Rename (DLZMOD_BT_NAME_SET {name}, in DLZMOD_SCREEN_ONLY): from the mixer's own screen only. Empty
// (or the stock name) = back to the stock name. The request file is written first, then the name (or
// the name removed): a power cut in between leaves the old name asked for again, never a new name
// on the panel that Bluetooth never gets
function DLZMOD_btNameSet(args, send, p = DLZMOD_btPaths()) {
  const fs = require("fs"), path = require("path");
  const result = (ok, text) => {
    try {
      send({ cmd: "DLZMOD_BT_NAME_RESULT", id: 0, data: { ok: ok, text: text } });
    } catch (e) {}
  };
  const local = !!(send && send.dlzmodLocal === true);
  if (!local) return result(false, "The Bluetooth name can only be changed\non the mixer's own screen.");
  const typed = (args || {}).name;
  if (typeof typed !== "string") return result(false, "Not a usable name.");
  const stock = DLZMOD_btStock(p), max = stock.length, n = typed.trim();
  const later = "\nPhones show it from the next start of the mixer,\nonce Bluetooth is on. A phone paired before\nmay show the old name until it pairs again.";
  const back = n === "" || n === stock;
  if (!back && !/^[\x20-\x7e]+$/.test(n)) return result(false, "Not a usable name.\nUse letters, digits, spaces and symbols,\nwithout accents.");
  if (!back && n.length > max) return result(false, "At most " + max + " characters\n(as long as the original name).");
  const saved = DLZMOD_btSaved(p);
  const askOpen = fs.existsSync(p.ask), sent = fs.existsSync(p.marker);
  if (back && saved === "" && !askOpen && sent) return result(true, "Bluetooth already has its original name:\n" + stock);
  if (!back && saved === n) {
    // a request: the next start; no marker only: the running faderlink sends it at the turn-on
    if (askOpen) return result(true, "That name is already set:\n" + n + later);
    return result(true, sent ? "That is the name it already has:\n" + n : "That name is already set:\n" + n + "\nPhones see it once Bluetooth is on.");
  }
  try {
    const dir = path.dirname(p.ask);
    const made = !fs.existsSync(dir);
    fs.mkdirSync(dir, { recursive: true, mode: 0o755 });
    if (made) DLZMOD_syncDir(path.dirname(dir));
    DLZMOD_writeDurable(p.ask, "", 0o644);
    if (back) {
      if (DLZMOD_unlinkQuiet(p.name)) DLZMOD_syncDir(path.dirname(p.name));
    } else DLZMOD_writeDurable(p.name, n, 0o644);
  } catch (e) {
    console.error("dlzmod: Bluetooth name:", e.message);
    return result(false, "Could not save the name.\nTry again.");
  }
  console.log("dlzmod: Bluetooth name " + (back ? "back to the original" : "set") + " on the screen, from the next start");
  result(true, (back ? "Back to the original name:\n" + stock : "New Bluetooth name:\n" + n) + later);
}

async function DLZMOD_wifiForgetQuiet(ssid, run, dir) {
  const uuid = DLZMOD_wifiSaved(dir)[ssid];
  if (uuid) await run("/usr/bin/nmcli", ["connection", "delete", "uuid", uuid]);
  try {
    require("fs").unlinkSync(DLZMOD_wifiFile(ssid, dir));
  } catch (e) {}
  DLZMOD_syncDir(dir);
}

async function DLZMOD_wifiConnect(a, run, dir, result) {
  const ssid = String(a.ssid || "");
  const security = String(a.security || "");
  const psk = security === "open" ? "" : a.password;
  if (!ssid || Buffer.byteLength(ssid) > 32) return result(false, "Not a valid network name");
  if (!["open", "wpa-psk", "sae"].includes(security)) return result(false, "This kind of Wi-Fi login is not supported");
  if (security !== "open" && !DLZMOD_wifiPskOk(psk)) return result(false, "A Wi-Fi password has 8 to 63 characters");
  // only with a working stick (a Wi-Fi device in NetworkManager): nothing is saved without one
  const st = await DLZMOD_netState(run);
  if (!st.stick) return result(false, "No working Wi-Fi stick in the USB port");
  if (st.wifi === "unavailable") return result(false, "The Wi-Fi stick is not ready yet");
  await DLZMOD_wifiForgetQuiet(ssid, run, dir);
  const uuid = require("crypto").randomUUID();
  const file = DLZMOD_wifiFile(ssid, dir);
  DLZMOD_writeDurable(file, DLZMOD_wifiKeyfile(ssid, security, psk, uuid), 0o600);
  await run("/usr/bin/nmcli", ["connection", "load", file]);
  const up = await run("/usr/bin/nmcli", ["--wait", "45", "connection", "up", "uuid", uuid], undefined, 60000);
  if (up.ok) return result(true, "Connected to " + ssid);
  // a wrong password must not stay behind and retry at every start
  await DLZMOD_wifiForgetQuiet(ssid, run, dir);
  console.error("dlzmod: wifi connect failed:", up.err.split("\n")[0]);
  result(false, /secrets|802-11-wireless-security|psk/i.test(up.err)
    ? "Could not connect to " + ssid + ".\nCheck the password." : "Could not connect to " + ssid + ".");
}

async function DLZMOD_wifiForget(ssid, run, dir, result) {
  if (!ssid) return result(false, "Not a valid network name");
  await DLZMOD_wifiForgetQuiet(ssid, run, dir);
  result(true, "Forgot " + ssid);
}

// SSH: on needs a new root password (replaces the factory one) and allows logging in with it (a
// developer card's sd.env may have turned password login off: that file goes); host keys are made
// here (the card ships without Mackie's, which every mixer shares; ssh.service.d/dlzmod.conf makes
// them too). RSA on this CPU can take a minute. Off stops and disables it, and drops both markers
// (DLZMOD_sshPaths) first, so it stays off at the next start even if systemctl fails.
async function DLZMOD_sshSet(a, run, result, sshdDir = "/etc/ssh/sshd_config.d", paths = DLZMOD_sshPaths()) {
  if (a.on) {
    if (!DLZMOD_sshPasswordOk(a.password)) return result(false, "An SSH password has 8 to 64 characters");
    const pw = await run("/usr/sbin/chpasswd", [], "root:" + a.password + "\n");
    if (!pw.ok) return result(false, "Could not set the password");
    await run("/bin/sync", []);
    try {
      require("fs").unlinkSync(sshdDir + "/10-dlzmod.conf");
      DLZMOD_syncDir(sshdDir);
    } catch (e) {}
    const keys = await run("/usr/bin/ssh-keygen", ["-A"], undefined, 180000);
    if (!keys.ok) return result(false, "Could not make the SSH host keys");
    try {
      require("fs").writeFileSync(paths.on, "");
    } catch (e) {
      return result(false, "Could not start SSH");
    }
    const on = await run("/bin/systemctl", ["enable", "--now", "ssh"]);
    await run("/bin/sync", []);
    if (on.ok) return result(true, "SSH is on: log in as root with the new password");
    DLZMOD_unlinkQuiet(paths.on);
    return result(false, "Could not start SSH");
  }
  DLZMOD_sshUnmark(paths);
  const off = await run("/bin/systemctl", ["disable", "--now", "ssh"]);
  await run("/bin/sync", []);
  result(off.ok, off.ok ? "SSH is off" : "Could not stop SSH");
}

// SSH only starts while one of two markers exists (ssh.service.d/dlzmod.conf, ConditionPathExists=|):
// `on` in /run, written when it is turned on and gone after a restart, so SSH is off again after
// every start; and `keep` on the card, when the owner chose "Keep on after a restart". Both are
// written only here, i.e. only from the mixer's own screen; neither is a hub key, which any device
// on the network could set.
function DLZMOD_sshPaths(o = {}) {
  return { on: o.sshOnFlag || "/run/dlzmod-ssh-on", keep: o.sshKeepFile || "/var/lib/dlzmod-ssh/keep-on" };
}

function DLZMOD_unlinkQuiet(f) {
  try {
    require("fs").unlinkSync(f);
    return true;
  } catch (e) {
    return false;
  }
}

// the keep marker removed and flushed (only when there was one: its folder may not exist)
function DLZMOD_sshUnkeep(paths) {
  if (DLZMOD_unlinkQuiet(paths.keep)) DLZMOD_syncDir(require("path").dirname(paths.keep));
}

function DLZMOD_sshUnmark(paths) {
  DLZMOD_sshUnkeep(paths);
  DLZMOD_unlinkQuiet(paths.on);
}

// "Keep on after a restart": on only while SSH runs; off at any time, also for a marker left behind
// while SSH is not running (it would start SSH at the next start). Off with SSH: DLZMOD_sshSet.
async function DLZMOD_sshKeep(a, run, result, paths = DLZMOD_sshPaths()) {
  const fs = require("fs");
  if (!a.on) {
    DLZMOD_sshUnkeep(paths);
    return result(true, "SSH turns off at the next start");
  }
  if ((await run("/bin/systemctl", ["is-active", "ssh"])).out.trim() !== "active") return result(false, "Turn SSH on first");
  fs.mkdirSync(require("path").dirname(paths.keep), { recursive: true, mode: 0o700 });
  DLZMOD_writeDurable(paths.keep, "", 0o600);
  result(true, "SSH stays on after a restart");
}

// Diagnostic Logging (#302, the Mod tab, the mixer's own screen only: a DLZMOD_NET change): the
// marker on the card that dlzmod-pinlog.service and dlzmod-bootlog look for, so it stays on after a
// restart, until it is turned off or after 7 days of use (DLZMOD_diagWatch). The pin log starts or
// stops at once too; the snapshot and the copy to DLZDATA/dlzmod-logs come with the next start's
// boot log (~2 min in)
function DLZMOD_diagFile() {
  return "/var/lib/dlzmod/diag-on";
}

const DLZMOD_DIAG_DAYS = 7;

async function DLZMOD_diagSet(on, run, result, file = DLZMOD_diagFile()) {
  const path = require("path");
  if (!on) {
    // the marker first: off at the next start even when the pin log cannot be stopped now
    if (DLZMOD_unlinkQuiet(file)) DLZMOD_syncDir(path.dirname(file));
    const stop = await run("/bin/systemctl", ["stop", "--no-block", "dlzmod-pinlog.service"]);
    return result(stop.ok, stop.ok ? "Diagnostic logging is off."
      : "Diagnostic logging is off from the next start;\nthe pin log could not be stopped now.");
  }
  const dir = path.dirname(file);
  const made = !require("fs").existsSync(dir);
  require("fs").mkdirSync(dir, { recursive: true, mode: 0o755 });
  if (made) DLZMOD_syncDir(path.dirname(dir));   // a new folder: its entry flushed too
  DLZMOD_writeDurable(file, DLZMOD_diagStamp(0), 0o644);   // the 7 days count from now
  const start = await run("/bin/systemctl", ["start", "--no-block", "dlzmod-pinlog.service"]);
  if (!start.ok) return result(false, "Diagnostic logging is on from the next start;\nthe pin log could not be started now.");
  result(true, "Diagnostic logging is on for " + DLZMOD_DIAG_DAYS + " days of use,\nalso after a restart.\n" +
    "Restart the mixer: about 2 minutes later\nthe logs are in DLZDATA/dlzmod-logs.");
}

// Diagnostic Logging turns itself off after DLZMOD_DIAG_DAYS of use: the pin log adds MBs a day to
// the syslog, which is never rotated (logrotate is off), and an owner may forget it. Counted in time
// switched on, by the kernel's uptime (/proc/uptime, which no clock change moves), never by the wall
// clock: offline the clock starts in 2023 and chrony (or a time set by hand or from a browser) can
// step it years ahead at once (#317). The marker holds the boot it was last counted in, that boot's
// uptime then and the use so far; each check adds the uptime since (all of it in a new boot) and
// saves the marker again. Checked at the server's start (from DLZMOD_bootlogCopy) and every 10
// minutes, so a power-off loses at most that much of a start; a marker without a count (turned on
// before v0.7.0, or unreadable) counts from 0. It always ends, on a card it can write (as removing
// the marker needs): every start adds at least its uptime up to the server's start. A save that fails
// is logged once, not every 10 minutes (the syslog is what this limits)
function DLZMOD_diagSys() {
  let boot = "";   // no /proc (the PC sandbox): one boot, whose uptime going back adds nothing
  try {
    boot = require("fs").readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  } catch (e) {}
  return { boot, up: require("os").uptime() * 1000 };   // CLOCK_BOOTTIME on Linux, as /proc/uptime
}

function DLZMOD_diagStamp(used, sys = DLZMOD_diagSys()) {
  return JSON.stringify({ boot: sys.boot, up: Math.round(sys.up), used: Math.round(used) }) + "\n";
}

function DLZMOD_diagWatch(file = DLZMOD_diagFile(), run = DLZMOD_run, sys = DLZMOD_diagSys) {
  const s = DLZMOD_diagWatch;
  s.check = async () => {
    const fs = require("fs");
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch (e) {
      return false;   // off
    }
    let m = {};
    try {
      m = JSON.parse(text) || {};
    } catch (e) {}
    const now = sys();
    const used = (Number.isFinite(m.used) && m.used > 0 ? m.used : 0) +
      (m.boot === now.boot && Number.isFinite(m.up) ? Math.max(0, now.up - m.up) : now.up);
    if (used < DLZMOD_DIAG_DAYS * 864e5) {
      try {
        DLZMOD_writeDurable(file, DLZMOD_diagStamp(used, now), 0o644);   // read just before, no await in between
        s.failed = false;
      } catch (e) {
        if (!s.failed) console.error("dlzmod: diagnostic logging: the count could not be saved:", e.message);
        s.failed = true;
      }
      return false;
    }
    if (DLZMOD_unlinkQuiet(file)) DLZMOD_syncDir(require("path").dirname(file));
    console.log("dlzmod: diagnostic logging turned itself off after " + DLZMOD_DIAG_DAYS + " days of use");
    try {
      await run("/bin/systemctl", ["stop", "--no-block", "dlzmod-pinlog.service"]);
    } catch (e) {}
    return true;
  };
  clearInterval(s.timer);
  s.timer = setInterval(() => s.check().catch((e) => console.error("dlzmod: diagnostic logging:", e.message)), 600000);
  if (s.timer.unref) s.timer.unref();   // never what keeps the process (or a test) running
  return s.check().catch((e) => (console.error("dlzmod: diagnostic logging:", e.message), false));
}

// Time zone (#9), the Mod page's Time tab: FAT keeps local times and the kernel converts file times
// with its own offset (0 until the clock script gives it the zone), so recordings showed 1-2 h early
// on a computer. The zone is stored the system's way (/etc/localtime, a link into the mixer's
// tzdata, and /etc/timezone), then `hwclock --systz --utc` gives the kernel its offset now
// (sd-system/dlzmod-clock: also at every start and when summer time starts or ends). From the
// mixer's own screen and from paired devices (a browser offers its own zone); anyone may ask for the
// status (the answer goes to the one who asked). Stock: Etc/UTC.
function DLZMOD_tzPaths(o = {}) {
  return { zoneinfo: o.zoneinfo || "/usr/share/zoneinfo", localtime: o.localtime || "/etc/localtime",
    timezone: o.timezone || "/etc/timezone" };
}

// a zone name the mixer has: Region/City (up to three parts, no dots, so it stays inside zoneinfo),
// a tzdata file (starts with TZif); not zoneinfo's other trees (right/: clocks with leap seconds,
// 27 s off; posix/: copies) or its special files
function DLZMOD_tzValid(zone, p = DLZMOD_tzPaths()) {
  if (typeof zone !== "string" || zone.length > 64 || !/^[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(zone)) {
    return false;
  }
  if (/^(right|posix)\//.test(zone) || ["Factory", "localtime", "posixrules"].includes(zone)) return false;
  const fs = require("fs");
  try {
    const fd = fs.openSync(p.zoneinfo + "/" + zone, "r");
    try {
      const b = Buffer.alloc(4);
      return fs.readSync(fd, b, 0, 4, 0) === 4 && b.toString("latin1") === "TZif";
    } finally {
      fs.closeSync(fd);
    }
  } catch (e) {
    return false;
  }
}

// the zone set now: the link's target (what the system uses), else /etc/timezone, else UTC
function DLZMOD_tzCurrent(p = DLZMOD_tzPaths()) {
  const fs = require("fs");
  try {
    const t = fs.readlinkSync(p.localtime);
    const i = t.indexOf("zoneinfo/");
    if (i >= 0 && DLZMOD_tzValid(t.slice(i + 9), p)) return t.slice(i + 9);
  } catch (e) {}
  try {
    const z = fs.readFileSync(p.timezone, "utf8").trim();
    if (DLZMOD_tzValid(z, p)) return z;
  } catch (e) {}
  return "Etc/UTC";
}

// "UTC+01:00" and "14:05" in the zone, from node's own time zone data (not the process's TZ, which
// Mackie's server keeps)
function DLZMOD_tzInfo(zone, now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, timeZoneName: "longOffset", hour: "2-digit",
      minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
    const get = (t) => (parts.find((x) => x.type === t) || {}).value || "";
    const offset = get("timeZoneName").replace(/^GMT/, "UTC").replace(/^UTC\+00:00$/, "UTC");
    return { offset: offset, time: get("hour") + ":" + get("minute") };
  } catch (e) {
    return { offset: "", time: "" };
  }
}

// /etc/localtime as a link, swapped in at once (a power cut leaves the old or the new one)
function DLZMOD_tzLink(target, file) {
  const fs = require("fs");
  const tmp = file + ".dlzmod-new";
  try {
    fs.unlinkSync(tmp);
  } catch (e) {}
  fs.symlinkSync(target, tmp);
  fs.renameSync(tmp, file);
}

async function DLZMOD_tzSet(zone, run, result, p = DLZMOD_tzPaths(), link = DLZMOD_tzLink) {
  if (!DLZMOD_tzValid(zone, p)) return result(false, "Unknown time zone");
  // /etc/timezone first: a failure there changes nothing; the link (what the system uses and the
  // panel shows) last, flushed with its folder
  DLZMOD_writeDurable(p.timezone, zone + "\n", 0o644);
  link(p.zoneinfo + "/" + zone, p.localtime);
  DLZMOD_syncDir(require("path").dirname(p.localtime));
  const r = await run("/sbin/hwclock", ["--systz", "--utc"]);
  if (!r.ok) console.error("dlzmod: hwclock --systz:", r.err.trim());
  // (failing: the clock script's minute loop gives the kernel a changed offset; an unchanged one it has)
  result(true, "Time zone: " + zone.replace(/_/g, " ") + (r.ok ? "" : "\nRecording times follow it within a minute."));
}

// Clock (#13), the Time tab too. Without internet the mixer only has the time saved before the last
// power-off, moved past DLZDATA's newest file (sd-system/dlzmod-clock, #1): the owner sets it by hand,
// or a paired browser gives its time when it connects. With internet chrony sets it some 20-40 s
// into the start and nothing else may (a time set by hand would only be slewed back). The browser's
// time only moves the clock forward and not after a time set by hand this start; by hand it may go
// back, so a clock set too far ahead (which the forward-only fake-hwclock keeps) can be corrected.
// Either way the time is saved at once (dlzmod-clock save), so it survives a power-off. Only years in
// DLZMOD_clockYears: a phone with a wild clock must not throw the mixer into a year it stays in.
function DLZMOD_clockYears() {
  return [2025, 2099];
}

// minutes ahead of UTC in the zone at ms ("GMT+05:30" → 330), NaN for an unknown zone
function DLZMOD_tzOffsetMin(zone, ms) {
  try {
    const name = new Intl.DateTimeFormat("en-GB", { timeZone: zone, timeZoneName: "longOffset" }).formatToParts(ms)
      .find((x) => x.type === "timeZoneName").value;
    const m = /^GMT(?:([+-])(\d\d):(\d\d))?$/.exec(name);
    return !m ? NaN : !m[1] ? 0 : (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +m[3]);
  } catch (e) {
    return NaN;
  }
}

// the date and time in the zone: fields for the picker and "Tue 28 Oct 2026"
function DLZMOD_tzLocal(zone, ms) {
  const off = DLZMOD_tzOffsetMin(zone, ms);
  if (isNaN(off)) return null;
  const d = new Date(ms + off * 60000);
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(),
    date: days[d.getUTCDay()] + " " + d.getUTCDate() + " " + months[d.getUTCMonth()] + " " + d.getUTCFullYear() };
}

// the moment a date and time in the zone stands for, NaN for fields out of range. The offset of the
// moment itself (a second look when the first guess was across a change to or from summer time); a
// time skipped at the change (02:30 in spring) comes out an hour later
function DLZMOD_tzEpoch(zone, f) {
  const [y0, y1] = DLZMOD_clockYears();
  const ok = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!f || !ok(f.y, y0, y1) || !ok(f.mo, 1, 12) || !ok(f.h, 0, 23) || !ok(f.mi, 0, 59)) return NaN;
  if (!ok(f.d, 1, new Date(Date.UTC(f.y, f.mo, 0)).getUTCDate())) return NaN;
  const wall = Date.UTC(f.y, f.mo - 1, f.d, f.h, f.mi);
  const first = DLZMOD_tzOffsetMin(zone, wall);
  const off = DLZMOD_tzOffsetMin(zone, wall - first * 60000);
  return wall - (isNaN(off) ? first : off) * 60000;
}

function DLZMOD_clockYearOk(ms) {
  const [y0, y1] = DLZMOD_clockYears();
  const y = Number.isFinite(ms) ? new Date(ms).getUTCFullYear() : NaN;
  return y >= y0 && y <= y1;
}

// how the clock was set this start: "internet" (chrony in sync: stays so), "hand", "device" (a
// paired browser's time) or "" (the saved time). chronyc is asked at most every 10 s (uptime, which a
// clock change does not move); its CSV's last field is the leap status, "Not synchronised" before
// the first sync. hand and device are kept in DLZMOD_clockFile (#208): /run is a tmpfs, so they
// outlast a restart of the mixer software, not a power-off ("this start"); internet is asked again
function DLZMOD_clockFile() {
  return "/run/dlzmod-clock-how";
}

function DLZMOD_clock() {
  if (DLZMOD_time.clock) return DLZMOD_time.clock;
  let how = "";
  try {
    how = require("fs").readFileSync(DLZMOD_clockFile(), "utf8").trim();
  } catch (e) {}
  if (!["hand", "device"].includes(how)) how = "";
  return (DLZMOD_time.clock = { how: how, asked: -Infinity });
}

// (temp file, rename: a crash in between leaves the last one whole; RAM, so no fsync)
function DLZMOD_clockKeep(how) {
  const fs = require("fs");
  const file = DLZMOD_clockFile();
  try {
    fs.writeFileSync(file + ".dlzmod-new", how + "\n");
    fs.renameSync(file + ".dlzmod-new", file);
  } catch (e) {
    console.error("dlzmod: clock source:", e.message);
  }
}

async function DLZMOD_clockSource(run) {
  const c = DLZMOD_clock();
  const t = process.uptime() * 1000;
  if (c.how !== "internet" && t - c.asked >= 10000) {
    c.asked = t;
    const r = await run("/usr/bin/chronyc", ["-c", "tracking"], undefined, 5000);
    const leap = r.ok ? r.out.trim().split("\n").pop().split(",").pop() : "";
    if (leap && leap !== "Not synchronised") c.how = "internet";
  }
  return c.how;
}

async function DLZMOD_clockState(p, run, now) {
  const zone = DLZMOD_tzCurrent(p);
  return Object.assign({ zone: zone }, DLZMOD_tzInfo(zone, new Date(now)),
    { local: DLZMOD_tzLocal(zone, now), clock: await DLZMOD_clockSource(run) });
}

// date -u -s, then the clock script saves it (its minute loop would within a minute: so a failing
// save only says so); the RTC is not written (the kernel does that only after a sync with internet)
async function DLZMOD_clockSet(ms, how, run, result, zone) {
  const r = await run("/usr/bin/date", ["-u", "-s", "@" + (ms / 1000).toFixed(3)]);
  if (!r.ok) {
    console.error("dlzmod: date -s:", r.err.trim());
    return result(false, "The clock could not be set");
  }
  DLZMOD_clock().how = how;
  DLZMOD_clockKeep(how);
  const s = await run("/usr/local/sbin/dlzmod-clock", ["save"]);
  if (!s.ok) console.error("dlzmod: dlzmod-clock save:", (s.err || s.out).trim());
  const l = DLZMOD_tzLocal(zone, ms) || DLZMOD_tzLocal("Etc/UTC", ms);
  const hm = String(l.h).padStart(2, "0") + ":" + String(l.mi).padStart(2, "0");
  console.log("dlzmod: clock set (" + how + ") to " + new Date(ms).toISOString());
  if (result) result(true, "Clock set: " + l.date + "  " + hm + (s.ok ? "" : "\nIt is saved within a minute."));
}

// the command from the Time tab: status (everyone), set (the zone) and clock (by hand) from the
// screen and paired devices, sync (a paired browser's time when it connects, no answer)
async function DLZMOD_time(args, send, opts = {}) {
  const run = opts.run || DLZMOD_run;
  const now = opts.now || Date.now;
  const p = DLZMOD_tzPaths(opts);
  const reply = (cmd, data) => {
    try {
      send({ cmd: cmd, id: 0, data: data });
    } catch (e) {}
  };
  const result = (ok, text) => reply("DLZMOD_TIME_RESULT", { ok: ok, text: text });
  const a = args || {};
  const local = !!(send && send.dlzmodLocal === true);
  const paired = !local && !!(send && send.dlzmodPaired === true);
  try {
    if (a.op === "status") return reply("DLZMOD_TIME_STATE", await DLZMOD_clockState(p, run, now()));
    if (!["set", "clock", "sync"].includes(a.op)) return result(false, "Unknown time action");
    if (a.op === "sync") {
      // (the mixer's own screen has the mixer's own clock)
      if (!paired || DLZMOD_time.busy) return;
      const t = Number(a.now);
      if (!DLZMOD_clockYearOk(t) || !(t > now() + 5000)) return;
      // busy before chronyc is asked: a time set by hand meanwhile must not be overwritten
      DLZMOD_time.busy = true;
      try {
        if (["internet", "hand"].includes(await DLZMOD_clockSource(run))) return;
        await DLZMOD_clockSet(t, "device", run, null, DLZMOD_tzCurrent(p));
      } finally {
        DLZMOD_time.busy = false;
      }
      return;
    }
    if (!local && !paired) {
      return result(false, "The time can only be changed on the\nmixer's own screen or a paired device.");
    }
    if (DLZMOD_time.busy) return result(false, "Still busy with the last change, try again in a moment");
    DLZMOD_time.busy = true;
    try {
      if (a.op === "set") {
        await DLZMOD_tzSet(String(a.zone || ""), run, result, p, opts.link);
      } else if (await DLZMOD_clockSource(run) === "internet") {
        result(false, "The clock is set from the internet:\nit is right and cannot be changed.");
      } else {
        const zone = DLZMOD_tzCurrent(p);
        // the browser's own time, or a date and time in the mixer's zone (the picker)
        // (the picker's years are the zone's: 1 Jan 2025 00:30 in Amsterdam is still 2024 in UTC)
        const t = a.now !== undefined ? Number(a.now) : DLZMOD_tzEpoch(zone, a.time);
        if (a.now !== undefined ? !DLZMOD_clockYearOk(t) : isNaN(t)) {
          const [y0, y1] = DLZMOD_clockYears();
          result(false, "Not a date the mixer takes (" + y0 + " to " + y1 + ")");
        } else {
          await DLZMOD_clockSet(t, "hand", run, result, zone);
        }
      }
    } finally {
      DLZMOD_time.busy = false;
    }
    reply("DLZMOD_TIME_STATE", await DLZMOD_clockState(p, run, now()));
  } catch (e) {
    console.error("dlzmod: time " + a.op + ":", e.message);
    result(false, "That did not work (" + a.op + ")");
  }
}

// The state save (#355). Stock's save (the 3 s timer; once at the start when the data was created)
// writes srv_data.json.tmp with a write stream and, on its finish, runs mv and sync -d without
// awaiting them: a rejected mv was an unhandled rejection (node exits), and a save taking over 3 s
// let the next one truncate the .tmp while the first's mv was pending (a partial file moved into
// place, then "cannot stat"). Here one save runs at a time: a save due meanwhile is skipped and the
// dirty flag stays set, so the next tick saves. mv and sync are awaited; a failure is logged (once
// per run of failures) and leaves the dirty flag set, so the next tick retries. The .tmp is only
// opened again once the previous save's mv is done. A save busy for over 30 s is logged once (the
// later ones wait: a second write would truncate the .tmp under the first's pending mv). Same file, same JSON, same mv and sync -d.
// io: dirty() / setDirty(b): stock's flag; json(): the text to write; path: srv_data.json; exec(cmd):
// stock's promisified exec; create(path): fs.createWriteStream. A function-local state on globalThis:
// the startup save can run before this part of the script has run (a top-level const would not be set).
async function DLZMOD_save(force, io) {
  const st = (globalThis.dlzmodSave = globalThis.dlzmodSave || { busy: false, failed: false });
  const now = io.now ? io.now() : Date.now();
  if (st.busy) {
    if (force) io.setDirty(true);
    // a save that never settles (sync -d on a stalled card) blocks the later ones: say so, once
    if (now - st.since > 30000 && !st.warned) {
      st.warned = true;
      console.error("dlzmod: [SAVE JSON DATA] a save has not finished for " + Math.round((now - st.since) / 1000) + " s, later saves wait");
    }
    return false;
  }
  if (!io.dirty() && !force) return false;
  st.busy = true;
  st.since = now;
  st.warned = false;
  try {
    const text = io.json();
    io.setDirty(false);
    await new Promise((resolve, reject) => {
      const stream = io.create(io.path + ".tmp");
      stream.on("error", reject);
      stream.on("finish", resolve);
      stream.write(text);
      stream.end();
    });
    await io.exec("mv " + io.path + ".tmp " + io.path);
    await io.exec("sync -d " + io.path);
    st.failed = false;
    return true;
  } catch (e) {
    io.setDirty(true);
    if (!st.failed) console.error("dlzmod: [SAVE JSON DATA] failed, retrying at the next save:", e && e.message);
    st.failed = true;
    return false;
  } finally {
    st.busy = false;
  }
}
