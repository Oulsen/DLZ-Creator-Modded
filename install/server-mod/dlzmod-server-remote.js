// This part: the originals not served, and Remote Control: pairing, PIN, cookies, the remote page.

// Made on first use: the pairing state (DLZMOD_pair) and the paired socket.io connections, each with its device
// ({hash, send}, DLZMOD_remoteAdmit, for DLZMOD_pairDrop). pairedRequests: their HTTP requests that still run, by
// the response: {hash, req}
var DLZMOD_pairState;
var DLZMOD_pairedSockets;
var DLZMOD_pairedRequests = new Map();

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

// Remote Control. Stock lets anyone on the network control the mixer (both ports,
// no login). Here the mixer itself (the screen, dspserver, faderlink: all on localhost) keeps
// everything; other devices only while "Remote Control" is on (Settings, Network / Time)
// and once paired with the PIN shown there. A pairing gives the browser a random token (cookie,
// HttpOnly); the card keeps only its sha256. A random PIN pairs one device: a new one after each
// pairing. Or the owner's own PIN (6 digits, not an obvious one): it stays until changed, for pairing
// several devices without the screen. Wrong PINs, counted for all devices together: after 5 a pause
// of 60 s, doubling up to 15 min; after 10 pauses in a row (about two hours of guessing) nothing more
// until Show PIN is tapped on the mixer: an own PIN stays the same, so slow guessing would find it in
// the end. Off forgets every device and the own PIN; "Forget all devices"
// forgets the devices (an own PIN stays, a random one is new); both drop paired connections.
// State in /var/lib/dlzmod-remote/state.json (root only; an update keeps it, a fresh card has none,
// so it starts off). The PIN never goes into a hub key or a log line, only to the screen.
// Port 89 listens on loopback only (DLZMOD_listen89): its only client is the screen.
function DLZMOD_pairDir() {
  return "/var/lib/dlzmod-remote";
}

function DLZMOD_pairHash(token) {
  const crypto = require("crypto");
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function DLZMOD_newPin() {
  const crypto = require("crypto");
  return String(crypto.randomInt(0, 1000000)).padStart(6, "0");
}

// this many pauses in a row, then no pairing until Show PIN (DLZMOD_pairResume)
const DLZMOD_PAIR_PAUSES = 10;

// the state, read once per folder (the tests swap DLZMOD_pairDir). In memory only: fails/until, the wrong-PIN
// pause, and pairings, how many with the screen's own code or PIN since the start
function DLZMOD_pair() {
  const fs = require("fs");
  const p = DLZMOD_pairState || (DLZMOD_pairState = {});
  const dir = DLZMOD_pairDir();
  if (p.dir !== dir) {
    let s = {};
    try {
      s = JSON.parse(fs.readFileSync(dir + "/state.json", "utf8")) || {};
    } catch (e) {
      // no file (a fresh card) is off; so is one that cannot be read, which the log says
      if (e.code !== "ENOENT") console.error("dlzmod: pairing state not read, remote control off:", e.message);
    }
    const pin = /^\d{6}$/.test(s.pin) ? s.pin : "";
    p.dir = dir;
    p.on = s.on === true && pin !== "";
    p.pin = p.on ? pin : "";
    p.own = p.on && s.own === true;
    p.tokens = p.on && Array.isArray(s.tokens)
      ? s.tokens.filter((t) => /^[0-9a-f]{64}$/.test(t)).slice(-DLZMOD_DEVICE.MAX) : [];
    p.devices = DLZMOD_devicesOf(p.tokens, s.devices, DLZMOD_deviceFrom);
    p.fails = 0;
    p.pauses = 0;
    p.until = 0;
    p.pairings = 0;
  }
  return p;
}

function DLZMOD_pairSave(dir, s) {
  const fs = require("fs");
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    DLZMOD_writeDurable(dir + "/state.json", JSON.stringify({ on: s.on, pin: s.pin, own: s.own, tokens: s.tokens,
      devices: DLZMOD_devicesSaved(s.devices) }) + "\n", 0o600);
    return true;
  } catch (e) {
    console.error("dlzmod: pairing state not saved:", e.message);
    return false;
  }
}

// a change of {on, pin, own, tokens, devices (left out: as they are)}: to the card first, into memory after, so
// the card never says more than memory (after a restart the card counts; only when a safer change can be neither
// saved nor removed does the card keep the old state, until a restart). safer (off, forget): in memory
// even when the card cannot take it; then the file goes (no file = off at the next start). Returns "saved",
// "removed" (off now, the file is gone) or "" (not saved: an opening change did not happen; a safer
// one holds until a restart only)
function DLZMOD_pairCommit(next, safer) {
  const fs = require("fs");
  const p = DLZMOD_pair(), change = { ...next, devices: DLZMOD_devicesOf(next.tokens, next.devices || p.devices) };
  if (DLZMOD_pairSave(p.dir, change)) return DLZMOD_pairChanged(change, "saved");
  if (!safer) return "";
  try {
    fs.unlinkSync(p.dir + "/state.json");
    DLZMOD_syncDir(p.dir);
  } catch (e) {
    if (e.code !== "ENOENT") {
      console.error("dlzmod: pairing state not removed:", e.message);
      return DLZMOD_pairChanged(change, "");
    }
  }
  return DLZMOD_pairChanged({ on: false, pin: "", own: false, tokens: [], devices: {} }, "removed");
}

// a change into memory: any code ends (DLZMOD_pairCodeNew), and who is not paired any more is dropped at once
function DLZMOD_pairChanged(change, answer) {
  Object.assign(DLZMOD_pair(), change);
  DLZMOD_pairCodeEnd();
  DLZMOD_pairDrop();
  return answer;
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

function DLZMOD_pairFull(p) {
  return p.tokens.length >= DLZMOD_DEVICE.MAX;
}

function DLZMOD_pairStopped(p) {
  return p.pauses >= DLZMOD_PAIR_PAUSES;
}

// Show PIN on the mixer's own screen: somebody is there, pairing goes on
function DLZMOD_pairResume() {
  const p = DLZMOD_pair();
  if (!DLZMOD_pairStopped(p)) return;
  p.fails = 0;
  p.pauses = 0;
  p.until = 0;
  console.log("dlzmod: pairing goes on (Show PIN on the mixer)");
}

// a PIN tried by another device (from: its address, for the log; kind: DLZMOD_deviceKind): DLZMOD_pairGuess's answer
function DLZMOD_pairTry(pin, now = DLZMOD_monoNow(), from = "?", kind = "") {
  const crypto = require("crypto");
  const given = Buffer.from(String(pin || "").trim());
  const r = DLZMOD_pairGuess((p) => given.length === 6 && crypto.timingSafeEqual(given, Buffer.from(p.pin)),
    now, from, { counts: true, kind: kind, by: "" });
  // nobody at the mixer who waits for it: an own PIN lets in whoever knows it
  if (r.ok && !DLZMOD_pairPopupOpen(now)) DLZMOD_deviceAdded(DLZMOD_pairHash(r.token), "");
  return r;
}

// why nobody pairs now, whatever they send: DLZMOD_pairGuess's answer, or null. With all places taken nobody is pushed
// out: a device that may pair others could else drop the owner's
function DLZMOD_pairHeld(p, now) {
  if (!p.on) return { ok: false, off: true, wait: 0 };
  if (DLZMOD_pairStopped(p)) return { ok: false, wait: 0, stopped: true };
  if (now < p.until) return { ok: false, wait: Math.ceil((p.until - now) / 1000) };
  return DLZMOD_pairFull(p) ? { ok: false, wait: 0, full: true } : null;
}

// one try to pair, with a PIN or a scanned code's key: {ok, token} or {ok: false, wait (seconds), off, stopped,
// full}. isRight(p): whether it was right, not asked while DLZMOD_pairHeld. counts: a wrong one counts toward the
// next pause, which holds up both kinds. kind: what the device is; by: the paired device whose code it used
function DLZMOD_pairGuess(isRight, now, from, { counts, kind, by }) {
  const p = DLZMOD_pair(), held = DLZMOD_pairHeld(p, now);
  if (held) return held;
  if (!isRight(p)) {
    if (counts && ++p.fails >= 5) {
      p.fails = 0;
      p.until = now + Math.min(60000 * 2 ** p.pauses, 900000);
      p.pauses++;
      console.error("dlzmod: 5 wrong PINs, the last from " + from + ": pairing " +
        (DLZMOD_pairStopped(p) ? "stopped until Show PIN is tapped on the mixer" : "paused"));
      if (DLZMOD_pairStopped(p)) return { ok: false, wait: 0, stopped: true };
    }
    return { ok: false, wait: now < p.until ? Math.ceil((p.until - now) / 1000) : 0 };
  }
  const token = require("crypto").randomBytes(32).toString("hex"), hash = DLZMOD_pairHash(token);
  const device = Object.assign(DLZMOD_deviceFrom({ kind: kind, by: by,
    byName: by ? DLZMOD_deviceLabel(p.devices[by]) : "" }), { since: DLZMOD_monoNow() });
  // a pairing the card did not take is not given out (it would be gone after a restart). Another device's code
  // leaves a random PIN: it may be on the mixer's screen, and nobody used it
  if (!DLZMOD_pairCommit({ on: true, pin: p.own || by ? p.pin : DLZMOD_newPin(), own: p.own,
    tokens: p.tokens.concat(hash), devices: { ...p.devices, [hash]: device } }, false)) {
    return { ok: false, wait: 0, failed: true };
  }
  p.fails = 0;
  p.pauses = 0;
  if (!by) p.pairings++;
  console.log("dlzmod: a device was paired" + (by ? " with another device's code" : "") + ", from " + from);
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
  }
  return r;
}

// "Forget all devices": a random PIN is new as well (it may have been seen); an own PIN stays
// (the owner changes it when it has leaked). DLZMOD_pairCommit's answer
function DLZMOD_pairForget() {
  const p = DLZMOD_pair();
  if (!p.on) return "saved";
  return DLZMOD_pairCommit({ on: true, pin: p.own ? p.pin : DLZMOD_newPin(), own: p.own, tokens: [] }, true);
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
  if (!p.on) return "Turn Remote Control on first";
  if (pin !== "") {
    if (typeof pin !== "string" || !/^\d{6}$/.test(pin)) return "A PIN has 6 digits";
    if (DLZMOD_pinWeak(pin)) return "Too easy to guess.\nPick another PIN.";
  }
  const own = pin !== "";
  return DLZMOD_pairCommit({ on: true, pin: own ? pin : DLZMOD_newPin(), own: own, tokens: p.tokens }, false)
    ? "" : "Could not save the PIN";
}

// the mixer's own addresses, for the owner to type into another device
function DLZMOD_ipv4s() {
  const os = require("os");
  try {
    return DLZMOD_pairAddresses(os.networkInterfaces());
  } catch (e) {
    return [];   // best effort: the addresses are only a hint on the screen, the status goes out without them
  }
}

// for the screen only (DLZMOD_net's status): never sent to another device. code: its own is on; list: with the
// devices (DLZMOD_deviceList), for the popup that shows them
function DLZMOD_pairStatus(now = DLZMOD_monoNow(), list = false) {
  const p = DLZMOD_pair();
  const s = { on: p.on, pin: p.pin, own: p.own, devices: p.tokens.length, wait: now < p.until ? Math.ceil((p.until - now) / 1000) : 0,
    stopped: DLZMOD_pairStopped(p), full: DLZMOD_pairFull(p), pairings: p.pairings,
    code: DLZMOD_pairCodeOn(now) && DLZMOD_pairCodeState.by === "", ips: DLZMOD_ipv4s() };
  return list ? { ...s, list: DLZMOD_deviceList() } : s;
}

// The connections of devices that are not paired any more: a last word first, for the page to go back to the PIN
// page (DLZMOD_unpaired in the app); one that missed it asks when its next handshake is refused (DLZMOD_pairMark)
function DLZMOD_pairDrop() {
  const p = DLZMOD_pair();
  for (const hash of [...DLZMOD_deviceAsks.keys()]) if (!p.tokens.includes(hash)) DLZMOD_deviceAsks.delete(hash);
  for (const [socket, c] of [...(DLZMOD_pairedSockets || new Map())]) {
    if (p.on && p.tokens.includes(c.hash)) continue;
    DLZMOD_pairedSockets.delete(socket);
    try {
      c.send({ cmd: "DLZMOD_UNPAIRED", id: 0, data: true });
    } catch (e) {
      // best effort: without it the page asks by itself
    }
    c.send.dlzmodGone = true;
    try {
      socket.disconnect(true);
    } catch (e) {
      // best effort: a connection that cannot be dropped is closing already
    }
  }
  DLZMOD_pairEndRequests(p);
}

// their downloads and uploads end as when the browser went away. gone: also an upload that has come in whole does
// not reach its place (DLZMOD_uploadRun, DLZMOD_settingsStore)
function DLZMOD_pairEndRequests(p) {
  for (const [res, r] of [...DLZMOD_pairedRequests]) {
    if (p.on && p.tokens.includes(r.hash)) continue;
    DLZMOD_pairedRequests.delete(res);
    r.req.dlzmodGone = true;
    try {
      res.destroy();
    } catch (e) {
      // best effort: a request that cannot be ended has ended already
    }
  }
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
// more on the connection itself; a paired one is stamped dlzmodPaired (DLZMOD_cmdAllowed), with the device it is
// (DLZMOD_deviceOf) and the address for a code of its own, and kept for DLZMOD_pairDrop. Once it has ended, whoever
// ended it, it is stamped dlzmodGone: what is left of a long list it sent does not run. false: dropped, nothing
// of it runs
function DLZMOD_remoteAdmit(socket, send) {
  if (send && send.dlzmodLocal === true) return true;
  const h = (socket && socket.handshake && socket.handshake.headers) || {};
  if (!(DLZMOD_pairValid(h.cookie) && DLZMOD_originOk(h))) {
    try {
      socket.disconnect(true);
    } catch (e) {
      // best effort: false keeps it from running anything either way
    }
    return false;
  }
  const hash = DLZMOD_pairHash(DLZMOD_pairToken(h.cookie)), device = DLZMOD_pair().devices[hash];
  Object.assign(send, { dlzmodPaired: true, dlzmodDevice: hash, dlzmodAddress: DLZMOD_deviceAddress(socket) });
  // one paired before the mod kept this: saved with the next change
  if (!device.kind) device.kind = DLZMOD_deviceKind(h["user-agent"]);
  const live = DLZMOD_pairedSockets || (DLZMOD_pairedSockets = new Map());
  live.set(socket, { hash: hash, send: send });
  socket.on("disconnect", () => {
    send.dlzmodGone = true;
    live.delete(socket);
  });
  return true;
}

// what a paired browser may load: the UI (index.html, app.js and its libraries, fonts and pictures)
// and the recordings (DLZMOD_recHttp) and the logs (DLZMOD_logsHttp, read only, as one tar); the
// settings download and where it may send settings; and where it may send a mod update
// (DLZMOD_updateUpload). Not srv_data.json (the System Lock PIN),
// presets, node_modules, package files, the demo pages
function DLZMOD_remoteFileOk(p) {
  return !/(^|\/)\.\.?(\/|$)/.test(p) && !p.includes("\0") &&
    /^\/(|index\.html|app\.js|style\.css|favicon\.ico|(libs|fonts|img1x)\/.+|dlzmod-rec(\/.+)?|dlzmod-update-upload|dlzmod-logs\.tar|dlzmod-settings\.tar|dlzmod-settings-upload)$/.test(p);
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
    DLZMOD_pairMark(res);
    return DLZMOD_remotePage(res, 403, "Remote Control is off. Turn it on at the mixer: " +
      DLZMOD_remoteTab() + ".");
  }
  return DLZMOD_remotePaired(req, res, next, path);
}

// with Remote Control on: the PIN form posted, the PIN page until paired, then the
// files a paired browser may load
function DLZMOD_remotePaired(req, res, next, path) {
  if (path === "/dlzmod-pair" && req.method === "POST") return DLZMOD_pairPost(req, res);
  if (path === "/dlzmod-pair") return DLZMOD_pairCodePage(req, res);
  if (!DLZMOD_pairValid(req.headers && req.headers.cookie)) {
    DLZMOD_pairMark(res);
    if (path === "/" || path === "/index.html") return DLZMOD_remotePage(res, 200, "", true);
    return DLZMOD_remotePage(res, 403, "Not paired with this mixer.");
  }
  if (!DLZMOD_remoteFileOk(path)) return DLZMOD_remotePage(res, 404, "");
  DLZMOD_pairedRequests.set(res, { hash: DLZMOD_pairHash(DLZMOD_pairToken(req.headers.cookie)), req: req });
  res.on("close", () => DLZMOD_pairedRequests.delete(res));
  next();
}

// the answer to a browser that is not paired says so: the mixer's page, still open there after its device was
// forgotten, asks for it before it goes back to the PIN page (DLZMOD_pairLost in the app)
function DLZMOD_pairMark(res) {
  res.setHeader("X-Dlzmod-Unpaired", "1");
}

function DLZMOD_remoteTab() {
  return "Settings → Network / Time";
}

// the popup with the code and the PIN on the mixer's screen: the names on the way there
function DLZMOD_webBrowserAt() {
  return DLZMOD_remoteTab().split(" → ").concat("Web Browser");
}

// the PIN form, or a scanned code's key, posted: a cookie and on to the mixer, or the form again with what
// went wrong
function DLZMOD_pairPost(req, res) {
  const url = require("url");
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
    const sent = new url.URLSearchParams(body), key = sent.get("key");
    const from = String((req.socket && req.socket.remoteAddress) || "?").replace(/^::ffff:/, "");
    const kind = DLZMOD_deviceKind(req.headers["user-agent"], sent.get("touch") === "1");
    const r = key === null ? DLZMOD_pairTry(sent.get("pin") || "", DLZMOD_monoNow(), from, kind)
      : DLZMOD_pairCodeTry(key, DLZMOD_monoNow(), from, kind);
    if (r.ok) {
      res.writeHead(303, { Location: "/", "Cache-Control": "no-store",
        "Set-Cookie": "dlzmod_pair=" + r.token + "; Path=/; Max-Age=34560000; HttpOnly; SameSite=Strict" });
      return res.end();
    }
    if (r.off) return DLZMOD_remotePage(res, 403, "Remote Control is off.");
    if (r.stopped) {
      return DLZMOD_remotePage(res, 200, "Too many wrong PINs. On the mixer open " + DLZMOD_webBrowserAt().join(", ") +
        ", then try again.", true);
    }
    if (r.full) {
      return DLZMOD_remotePage(res, 200, DLZMOD_DEVICE.MAX + " devices are paired. Forget one on the mixer first.", true);
    }
    if (r.failed) return DLZMOD_remotePage(res, 503, "The mixer could not save the pairing. Try again.", true);
    DLZMOD_remotePage(res, 200, r.wait ? "Too many wrong PINs. Try again in " + r.wait + " seconds."
      : key === null ? "Wrong PIN, try again."
      : "This code no longer works. Show a new one on the mixer, or enter the PIN.", true);
  });
}

// whether the browser has a touch screen, sent along by both forms (DLZMOD_deviceKind)
function DLZMOD_pairTouchField() {
  return "<input type=\"hidden\" name=\"touch\"><script>document.currentScript.previousSibling.value=" +
    "navigator.maxTouchPoints>1?1:0</script>";
}

// runs in the browser (its source goes into the PIN page): the sixth digit sends the PIN. The same PIN
// never twice: Enter pressed out of habit would try a random PIN again that the first try has just used
// up, and show "Wrong PIN" on a device that is paired. Another PIN, or coming back to the page, frees it.
function DLZMOD_pinAutoSend(doc, win) {
  const form = doc.querySelector("form");
  const pin = form.querySelector("input");
  const button = form.querySelector("button");
  let sent = "";
  const setSent = (value) => {
    sent = value;
    button.disabled = value !== "";
    button.textContent = button.disabled ? "Pairing..." : "Pair";
  };
  pin.addEventListener("input", () => {
    if (sent !== "" && pin.value === sent) return;
    const complete = /^[0-9]{6}$/.test(pin.value);
    setSent(complete ? pin.value : "");
    if (complete) form.submit();
  });
  form.addEventListener("submit", (e) => {
    if (sent !== "") return e.preventDefault();
    setSent(pin.value);
  });
  // persisted: back to a page the browser kept. The first pageshow can come after the PIN was sent (a
  // slow logo), and must not free it; it does wake a button that a reload brought back disabled
  win.addEventListener("pageshow", (e) => setSent(e.persisted ? "" : sent));
}

// the mod's own small page for other devices, in Mackie's look (Settings' panels: black, thin #333
// border, Proxima Nova, Mackie green; the model's logo from About), with the mod's marker at the
// bottom as in the SD card panel: a message, and the PIN form when form is set. Before pairing it
// loads only DLZMOD_loginFileOk's files. more: HTML after the form. Never inside another page of somebody
// else's. A code scanned while any of them is open: DLZMOD_pairScanAgain
function DLZMOD_remotePage(res, status, text, form, more) {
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
    "button:disabled{color:#c2c2c2;background:#333}" +
    ".f{margin:28px 0 0;font-size:13px;color:#888}.f span{color:#FFD600;font-weight:600}" +
    // a computer: in the middle of the window; a phone keeps it at the top, where the keyboard leaves it
    "@media(min-width:600px) and (min-height:500px){body{min-height:100vh;display:flex;align-items:center}" +
    ".c{flex:1}}</style></head><body><div class=\"c\">" +
    "<img class=\"l\" src=\"/img1x/" + logo + ".png\" alt=\"DLZ Creator\"><h1>Remote Control</h1>" +
    (text ? "<p class=\"m\">" + esc(text) + "</p>" : "") +
    (form ? "<div id=\"pin\"><p>Enter the PIN from the mixer:<br><b>" +
      DLZMOD_webBrowserAt().concat("Use a PIN Instead")
        .map((s) => "<span class=\"n\">" + esc(s) + "</span>").join(" → ") +
      "</b></p>" +
      "<form method=\"post\" action=\"/dlzmod-pair\"><input name=\"pin\" type=\"text\" inputmode=\"numeric\" " +
      "autocomplete=\"one-time-code\" maxlength=\"6\" pattern=\"[0-9]{6}\" placeholder=\"······\" required autofocus>" +
      "<button>Pair</button>" + DLZMOD_pairTouchField() + "</form><script>(" + DLZMOD_pinAutoSend + ")(document, window)</script></div>" : "") +
    (more || "") + "<script>(" + DLZMOD_pairScanAgain + ")(window)</script>" +
    "<p class=\"f\"><span>DLZ Creator Modded</span></p></div></body></html>";
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
    "X-Frame-Options": "DENY" });
  res.end(html);
}

