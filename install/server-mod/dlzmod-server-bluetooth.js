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

