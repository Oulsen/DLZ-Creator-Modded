// This part: who may do what. The mixer's own screen, paired devices and others; the command and key
// checks every client message passes first.
// server.js's socket.io (ua) and TCP (da) connections stamp their send function with dlzmodLocal
// (patch.py): the mixer's own screen connects from loopback. A paired device is never local.
// The network commands (DLZMOD_net) takes changes only from the mixer itself; other devices, paired too,
// only get the status: a paired phone must not set the root password or pair more devices.
// Passwords (Wi-Fi, SSH) never go on a command line (visible in ps), into a hub key (sent to every
// client) or into a log line: the Wi-Fi password goes straight into a root-only NetworkManager
// keyfile, the SSH password into chpasswd's stdin. Stock logs incoming commands only at
// VERBOSITY >= 2, which the mixer does not set. Programs run without a shell (execFile), so a
// network name is never parsed as a command.

// the refused keys' log line (DLZMOD_keyRefused): {at, held}, made on first use
var DLZMOD_keyRefusedLog;

function DLZMOD_isLocal(address) {
  return /^(127\.|::1$|::ffff:127\.)/.test(String(address || ""));
}

// Stock's file commands take paths and names from any client and use them as root without a check,
// so any device on the network could delete, move, write or read any file (and undo the mod's
// patches; notes/system.md, "Access and security"). patch.py runs every command through
// DLZMOD_cmdAllowed and every plain key through DLZMOD_keyAllowed first.
// - deleting and renaming (recordings, presets, snapshots): from the mixer's own screen (the
//   dlzmodLocal stamp) and from paired devices (dlzmodPaired), recordings only inside the
//   recordings folders
// - loading samples from a path, formatting the USB stick, a factory reset and restarting the screen
//   (RESTART_GUI: a few in a row run evolve-app into systemd's start limit, the screen stays dark
//   until a power cycle): only from the mixer's own screen
// - a new Bluetooth name: from the mixer's own screen and from paired devices
// - installing a mod update, restarting for it, going back, deleting the installer's backup, loading uploaded
//   settings, or settings and logs to and from the card or a USB stick: only from the mixer's own screen, always
//   (also not paired devices)
// - for everyone: preset folders only Mackie's own, names only plain names (no folder in them)
// - from other devices: a track to play only from the SD card or the USB stick
const DLZMOD_SCREEN_ONLY = ["MEDIA_DELETE", "MEDIA_RENAME", "PRESET_DELETE", "PRESET_RENAME", "SNAP_DELETE",
  "SNAP_RENAME", "SAMPLE_LOAD", "SAMPLE_PREVIEW_START", "FORMAT_USB", "FACTORY_RESET", "RESET", "RESTART_GUI",
  "DLZMOD_UPDATE_APPROVE", "DLZMOD_UPDATE_RESTART", "DLZMOD_UPDATE_REVERT", "DLZMOD_BACKUP_DELETE", "DLZMOD_BT_NAME_SET",
  "DLZMOD_SETTINGS_LOAD", "DLZMOD_FILES", "DLZMOD_WELCOME_SEEN"];
const DLZMOD_PAIRED_FILES = ["MEDIA_DELETE", "MEDIA_RENAME", "PRESET_DELETE", "PRESET_RENAME", "SNAP_DELETE", "SNAP_RENAME"];
// of the screen's commands, what a paired device may send too
const DLZMOD_PAIRED_TOO = [...DLZMOD_PAIRED_FILES, "DLZMOD_BT_NAME_SET"];
// the theme and its colours, a number each: the highest one its list in app.js has (dlzmod-theme.js)
const DLZMOD_LOOK_KEYS = { "dlzmod.theme": 1, "dlzmod.bgColor": 1, "dlzmod.faderColor": 7 };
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

// why nothing is taken any more from a device whose connection has ended (DLZMOD_remoteAdmit), or ""
function DLZMOD_goneRefusal(send) {
  return send && send.dlzmodGone === true ? "from a device that is gone" : "";
}

// "" = allowed, else the reason it is refused (logged; the client gets false)
function DLZMOD_cmdAllowed(handlers, cmd, args, send, roots) {
  // text only: a list with one name in it finds the same handler (JavaScript turns it into its text),
  // but none of the comparisons below knows it
  if (typeof cmd !== "string" || !Object.prototype.hasOwnProperty.call(handlers, cmd)) return "not a command";
  const a = args && typeof args === "object" ? args : {};
  // the mod's commands name their action in op and put it into texts and log lines; an object without a
  // toString throws there, and node 18 ends on the rejection nobody waits for
  if (cmd.startsWith("DLZMOD_") && a.op !== undefined && typeof a.op !== "string") return "not an action";
  const local = !!(send && send.dlzmodLocal === true);
  const paired = !local && !!(send && send.dlzmodPaired === true);
  return DLZMOD_goneRefusal(send) || DLZMOD_cmdWhoRefusal(cmd, a, local, paired, roots) || DLZMOD_cmdArgsRefusal(cmd, a, local, roots) ||
    DLZMOD_downRefusal(cmd, send);
}

// by who sends it: the mixer's own screen's commands, and which of them a paired device may send
function DLZMOD_cmdWhoRefusal(cmd, a, local, paired, roots) {
  if (!local && DLZMOD_SCREEN_ONLY.includes(cmd) && !(paired && DLZMOD_PAIRED_TOO.includes(cmd))) {
    return "only on the mixer's own screen";
  }
  if (paired && /^MEDIA_(DELETE|RENAME)$/.test(cmd) && !DLZMOD_inMedia(a.path, roots, DLZMOD_REC_DIRS)) {
    return "not in a recordings folder";
  }
  return "";
}

// by what it names: preset folders, plain names, a track on the media
function DLZMOD_cmdArgsRefusal(cmd, a, local, roots) {
  if (/^PRESET_/.test(cmd) && !DLZMOD_PRESET_TYPES.includes(a.type)) return "not a preset folder";
  // a snapshot file's keys are set by the server itself when it is loaded (SNAP_LOAD), past
  // DLZMOD_keyAllowed: other devices save snapshots with SNAP_SAVE (the server's own state), they
  // do not write the file directly
  if (!local && cmd === "PRESET_WRITE" && a.type === "snaps") return "only on the mixer's own screen";
  // names stock uses as they come (saving and a snapshot's new name go through its own cleanup, st())
  if (DLZMOD_RAW_NAME.includes(cmd) && !DLZMOD_plainName(a.name)) return "not a plain name";
  if (DLZMOD_RAW_NEW_NAME.includes(cmd) && !DLZMOD_plainName(a.newName)) return "not a plain name";
  if (!local && !DLZMOD_padKeyOk(cmd, a.bankKey)) return "not a pad";
  if (!local && cmd === "MEDIA_SWITCH_TRACK" && !DLZMOD_inMedia(a.path, roots)) return "not on the SD card or USB drive";
  return "";
}

// stock sets <bankKey>name, file and ok itself (setDataKey), past DLZMOD_keyAllowed: only a pad's
function DLZMOD_padKeyOk(cmd, bankKey) {
  return !/^(SAMPLE|PAD)_/.test(cmd) || !bankKey || /^B\.\w+\.\d+\.$/.test(bankKey);
}

// plain key/value messages (stock stores and relays every key): no prototype keys; keys with a file
// path dspserver opens or records to only from the screen; the System Lock PIN (`lock`: setting,
// changing or removing it) only from the screen (other devices still receive it: Mackie's web UI
// needs it for its own lock screen); the theme and its colours from the screen and from paired devices, from
// those only as a number the lists have (every screen draws with it); the channel the EQ spectrum
// measures (dlzmod.rta: the screen's EQ page) only from the screen; track names (multitrack file names) from other devices
// plain
function DLZMOD_keyAllowed(key, value, send) {
  const local = !!(send && send.dlzmodLocal === true);
  const why = DLZMOD_goneRefusal(send) || DLZMOD_keyRefusal(key, value, local) ||
    (local ? "" : DLZMOD_lookRefusal(key, value, !!(send && send.dlzmodPaired === true)));
  return why ? DLZMOD_keyRefused(key, why) : true;
}

// a channel's name: part of its track's file name in a multitrack recording (stock's track list: mics,
// stereo channels, the pads, the virtual channels and the main mix)
function DLZMOD_isTrackName(key) {
  return /^(?:[ipv]\.[^.]+|[sm])\.name$/.test(key);
}

// "" = allowed, else why the key is refused
function DLZMOD_keyRefusal(key, value, local) {
  if (key === "__proto__" || key === "constructor" || key === "prototype") return "reserved name";
  // whether the mixer sleeps is the server's to say (DLZMOD_sleepSet), from no client
  if (key === "dlzmod.sleep") return "the server's own";
  if (DLZMOD_downKey(key, value)) return "the mixer is restarting";
  if (!local && /(^|\.)(file|recFile|currentFileName)$/i.test(key)) return "a file name from another device";
  if (!local && (key === "lock" || key === "dlzmod.rta")) {
    return "only from the mixer's own screen";
  }
  // from other devices only: the screen keeps stock's names ("Mic 1/2" typed on the mixer stays as is)
  if (!local && DLZMOD_isTrackName(key) && value !== "" && !DLZMOD_plainName(value)) {
    return "a name that is not a plain file name";
  }
  return "";
}

// the theme and its colours from another device: "" = allowed (or another key), else why not
function DLZMOD_lookRefusal(key, value, paired) {
  if (!Object.prototype.hasOwnProperty.call(DLZMOD_LOOK_KEYS, key)) return "";
  if (!paired) return "only from the mixer's own screen or a paired device";
  return Number.isInteger(value) && value >= 0 && value <= DLZMOD_LOOK_KEYS[key] ? "" : "not a theme or colour";
}

// A refused key is dropped; one line says which and why, never its value. A phone can send many:
// one line every 12 seconds, the refusals between only counted into the next line. Monotonic: a clock
// set back (the Network / Time tab, a first sync) must not silence it.
function DLZMOD_keyRefused(key, why, now = DLZMOD_monoNow) {
  const l = DLZMOD_keyRefusedLog || (DLZMOD_keyRefusedLog = { at: 0, held: 0 });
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

