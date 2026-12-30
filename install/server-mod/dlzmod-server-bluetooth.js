// Bluetooth Name: the name phones see, set on Mackie's Bluetooth panel. Stock's faderlink gives the
// Bluetooth module its name once (a fixed one per model: "DLZ | Creator XS" with /root/.dlzlite,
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
  const fs = require("fs");
  return fs.existsSync(p.lite) ? "DLZ | Creator XS" : "DLZ | Creator";
}

// Bluetooth's setting as server.js starts with it: off at power-on, as stock (it comes back on once the
// screen is up), and as it was when server.js alone starts again: stock's marker of a finished start
// (/tmp, so gone at power-on) says which. on: the saved setting
function DLZMOD_btAtStart(on, marker = "/tmp/init-done") {
  return on && require("fs").existsSync(marker) ? on : 0;
}

// printable ASCII (the module's own character set is unknown: nothing it might not show), no space
// at either end, 1 to max characters
function DLZMOD_btValid(n, max) {
  return typeof n === "string" && n.length >= 1 && n.length <= max && /^[\x20-\x7e]+$/.test(n) && n.trim() === n;
}

// the owner's name on the card, "" without one (or one this would not have written)
function DLZMOD_btSaved(p = DLZMOD_btPaths()) {
  const fs = require("fs");
  let n = "";
  try {
    n = fs.readFileSync(p.name, "latin1").replace(/\n$/, "");
  } catch (e) {
    // no file: no own name
  }
  return DLZMOD_btValid(n, DLZMOD_btStock(p).length) ? n : "";
}

// the panel's state. name: "" for the stock name. pending: the module does not have the name the
// panel shows yet (a request, or an own name and no marker, which faderlink sends once Bluetooth is
// on; Mackie's own name on a never-used Bluetooth is not pending). asked: a request newer than this
// start's faderlink, which only the next start takes (dlzmod-faderlink puts back a request it could
// not give before writing its status, so that one is not "asked"). last: "patched", "refused" or "".
// again: pending, and dlzmod-faderlink did not run in this boot (its drop-in came with this start's
// update step, after systemd had loaded faderlink's unit; the next start runs it)
function DLZMOD_btState(p = DLZMOD_btPaths(), may = true) {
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
  } catch (e) {
    // no status: dlzmod-faderlink has not run in this boot
  }
  const ask = mtime(p.ask), status = mtime(p.status);
  const pending = ask >= 0 || (name !== "" && !fs.existsSync(p.marker));
  return { name: name, stock: stock, max: stock.length, pending: pending, asked: ask >= 0 && ask > status,
    again: pending && !fs.existsSync(p.ran), last: last === "patched" || last === "refused" ? last : "",
    remote: !may };
}

// who may change the name: the mixer's own screen and paired devices
function DLZMOD_btMay(send) {
  return !!(send && (send.dlzmodLocal === true || send.dlzmodPaired === true));
}

// the panel asks (DLZMOD_BT_NAME): to anyone (the name is what every phone nearby sees anyway); the
// answer goes to the sender only
function DLZMOD_btName(args, send, p = DLZMOD_btPaths()) {
  try {
    send({ cmd: "DLZMOD_BT_NAME_STATE", id: 0, data: DLZMOD_btState(p, DLZMOD_btMay(send)) });
  } catch (e) {
    console.error("dlzmod: Bluetooth name state:", e.message);
  }
}

// why a typed name cannot be the Bluetooth name, "" when it can (back: the stock name asked for)
function DLZMOD_btNameRefused(n, back, max) {
  if (!back && !/^[\x20-\x7e]+$/.test(n)) return "Not a usable name.\nUse letters, digits, spaces and symbols,\nwithout accents.";
  if (!back && n.length > max) return "At most " + max + " characters\n(as long as the original name).";
  return "";
}

// the answer when the name asked for is already set or asked for, "" when it must be saved
function DLZMOD_btNameSame(p, n, back, stock, later) {
  const fs = require("fs");
  const saved = DLZMOD_btSaved(p);
  const askOpen = fs.existsSync(p.ask), sent = fs.existsSync(p.marker);
  if (back && saved === "" && !askOpen && sent) return "Bluetooth already has its original name:\n" + stock;
  if (!back && saved === n) {
    // a request: the next start; no marker only: the running faderlink sends it at the turn-on
    if (askOpen) return "That name is already set:\n" + n + later;
    return sent ? "That is the name it already has:\n" + n : "That name is already set:\n" + n + "\nPhones see it once Bluetooth is on.";
  }
  return "";
}

// the request file first, then the name (or the name removed); throws when the card cannot take them
function DLZMOD_btNameSave(p, n, back) {
  const fs = require("fs"), path = require("path");
  const dir = path.dirname(p.ask);
  const made = !fs.existsSync(dir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o755 });
  if (made) DLZMOD_syncDir(path.dirname(dir));
  DLZMOD_writeDurable(p.ask, "", 0o644);
  if (back) {
    if (DLZMOD_unlinkQuiet(p.name)) DLZMOD_syncDir(path.dirname(p.name));
  } else DLZMOD_writeDurable(p.name, n, 0o644);
}

// a rename from a paired device, at most this often for all of them together: each one writes and syncs two files
const DLZMOD_BT_PAIRED_MS = 10000;
// when the last one was (monotonic ms)
var DLZMOD_btPaired = { at: -Infinity };

// why a paired device's rename is not saved now, "" when it can: a recording comes first, as for all a paired
// device sends to the card, and DLZMOD_BT_PAIRED_MS. The mixer's own screen has neither
function DLZMOD_btPairedHold(send, now = DLZMOD_monoNow()) {
  if (send.dlzmodLocal === true) return "";
  if (DLZMOD_recNoRead()) return "The mixer is busy with a recording.\nTry again when it has finished.";
  if (now - DLZMOD_btPaired.at < DLZMOD_BT_PAIRED_MS) {
    return "The name was changed a moment ago.\nTry again in a few seconds.";
  }
  DLZMOD_btPaired.at = now;
  return "";
}

// a new name: every screen and browser asks for the state again, as the answer says whether that one may rename
// (remote). bus: server.js's broadcaster (the one UPDATE_DIRS goes through)
function DLZMOD_btTell(bus) {
  try {
    if (bus && typeof bus.send === "function") bus.send({ cmd: "DLZMOD_BT_NAME_CHANGED", id: 0, data: {} });
  } catch (e) {
    console.error("dlzmod: Bluetooth name, telling the others:", e.message);
  }
}

// Rename (DLZMOD_BT_NAME_SET {name}): from the mixer's own screen and paired devices (DLZMOD_PAIRED_TOO). Empty
// (or the stock name) = back to the stock name. The request file is written first, then the name (or
// the name removed): a power cut in between leaves the old name asked for again, never a new name
// on the panel that Bluetooth never gets
function DLZMOD_btNameSet(args, send, p = DLZMOD_btPaths(), bus = null) {
  const result = (ok, text) => {
    try {
      send({ cmd: "DLZMOD_BT_NAME_RESULT", id: 0, data: { ok: ok, text: text } });
    } catch (e) {
      // the sender's connection already closed: nobody left to answer
    }
  };
  if (!DLZMOD_btMay(send)) {
    return result(false, "The Bluetooth name can only be changed on the\nmixer's own screen or a paired device.");
  }
  const typed = (args || {}).name;
  if (typeof typed !== "string") return result(false, "Not a usable name.");
  const stock = DLZMOD_btStock(p), n = typed.trim();
  const later = "\nPhones show it from the next start of the mixer,\nonce Bluetooth is on. A phone paired before\nmay show the old name until it pairs again.";
  const back = n === "" || n === stock;
  const refused = DLZMOD_btNameRefused(n, back, stock.length);
  if (refused) return result(false, refused);
  const same = DLZMOD_btNameSame(p, n, back, stock, later);
  if (same) return result(true, same);
  const hold = DLZMOD_btPairedHold(send);
  if (hold) return result(false, hold);
  try {
    DLZMOD_btNameSave(p, n, back);
  } catch (e) {
    console.error("dlzmod: Bluetooth name:", e.message);
    return result(false, "Could not save the name.\nTry again.");
  }
  console.log("dlzmod: Bluetooth name " + (back ? "back to the original" : "set") +
    (send.dlzmodLocal === true ? " on the screen" : " by a paired device") + ", from the next start");
  result(true, (back ? "Back to the original name:\n" + stock : "New Bluetooth name:\n" + n) + later);
  DLZMOD_btTell(bus);
}
