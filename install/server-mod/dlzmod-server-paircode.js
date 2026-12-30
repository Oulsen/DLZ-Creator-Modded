// Pairing by scanning a code: the one-time key in the code (Pair a Device on the mixer's screen), the page a
// scanned code opens, and which of the mixer's addresses the code holds.
// The key: 128 random bits, for one pairing, shown for DLZMOD_PAIR_CODE.LIFE at most and only while the popup
// says it is still open. Here only its hash is kept, in memory; the key itself goes once to the screen that
// asked. The code's address has it after a #: a browser never sends that part to the mixer, so no preview,
// request line or referrer carries it, and only the page's own script hands it over.

const DLZMOD_PAIR_CODE = { LIFE: 180000, SILENCE: 15000 };

// hash: of the one code there is, null without one; until: when it ends; seen: when the popup last asked; by: the
// device whose browser shows it (its token's hash, dlzmod-server-devices.js), "" for the mixer's own screen
var DLZMOD_pairCodeState = { hash: null, until: 0, seen: 0, by: "" };

// when the popup on the mixer's own screen, with the code or the PIN, last said that it is open (every 2 s)
var DLZMOD_pairPopup = { seen: -Infinity };
const DLZMOD_PAIR_POPUP_MS = 5000;

function DLZMOD_pairPopupOpen(now = DLZMOD_monoNow()) {
  return now - DLZMOD_pairPopup.seen < DLZMOD_PAIR_POPUP_MS;
}

function DLZMOD_pairCodeHash(key) {
  const crypto = require("crypto");
  return crypto.createHash("sha256").update(String(key)).digest();
}

// a new key, which ends the one before; "" while Remote Control is off
function DLZMOD_pairCodeNew(now = DLZMOD_monoNow(), by = "") {
  const crypto = require("crypto");
  if (!DLZMOD_pair().on) return "";
  const key = crypto.randomBytes(16).toString("base64url");
  DLZMOD_pairCodeState = { hash: DLZMOD_pairCodeHash(key), until: now + DLZMOD_PAIR_CODE.LIFE, seen: now, by: by };
  return key;
}

// by: only that one's code (as in DLZMOD_pairCodeState)
function DLZMOD_pairCodeEnd(by = DLZMOD_pairCodeState.by) {
  if (by === DLZMOD_pairCodeState.by) DLZMOD_pairCodeState = { hash: null, until: 0, seen: 0, by: "" };
}

// whether a code can pair now. Its time is over, the popup went without a word (the screen restarted, the mixer
// sleeps), or the device that shows it may not pair others any more: it ends here. A pause after wrong PINs only
// holds it up (DLZMOD_pairGuess), or anybody on the network could end every code
function DLZMOD_pairCodeOn(now = DLZMOD_monoNow()) {
  const s = DLZMOD_pairCodeState;
  if (s.hash && now < s.until && now - s.seen < DLZMOD_PAIR_CODE.SILENCE &&
    (!s.by || DLZMOD_deviceMay(s.by))) return true;
  DLZMOD_pairCodeEnd();
  return false;
}

// the popup's poll: it is still open
function DLZMOD_pairCodeSeen(now = DLZMOD_monoNow(), by = "") {
  if (!by) DLZMOD_pairPopup.seen = now;
  if (DLZMOD_pairCodeOn(now) && DLZMOD_pairCodeState.by === by) DLZMOD_pairCodeState.seen = now;
}

// a key sent by another device: as DLZMOD_pairTry, but a wrong one does not count. 128 bits cannot be guessed, and
// a web page elsewhere can make a browser on the network send any number of them, which would stop all pairing
function DLZMOD_pairCodeTry(key, now = DLZMOD_monoNow(), from = "?", kind = "") {
  const crypto = require("crypto");
  const by = DLZMOD_pairCodeOn(now) ? DLZMOD_pairCodeState.by : "";
  const r = DLZMOD_pairGuess(() => DLZMOD_pairCodeOn(now) &&
    crypto.timingSafeEqual(DLZMOD_pairCodeHash(key), DLZMOD_pairCodeState.hash), now, from, { kind: kind, by: by });
  if (r.ok && by) DLZMOD_deviceAdded(DLZMOD_pairHash(r.token), by);
  return r;
}

// a new code (show), or its own ended, from the mixer's own screen (DLZMOD_net; a paired device's:
// DLZMOD_deviceCode). closed: its popup went. It takes the place of a device's code. Somebody is there: pairing goes
// on after too many wrong PINs, as with Show PIN
function DLZMOD_pairCodeCommand(a, reply) {
  const answer = { only: "pair" };
  DLZMOD_pairPopup.seen = a.closed ? -Infinity : DLZMOD_monoNow();
  if (a.show) {
    DLZMOD_pairResume();
    answer.key = DLZMOD_pairCodeNew();
  } else DLZMOD_pairCodeEnd("");
  answer.pair = DLZMOD_pairStatus();
  return reply("DLZMOD_NET_STATE", answer);
}

// The mixer's addresses, the one a phone is most likely to reach first (the code holds that one): Wi-Fi, where
// phones are, then the cable; last what only a computer on the other end of a cable reaches (169.254: no router
// gave an address; usb: the mixer as a computer's network card). list: os.networkInterfaces()'s
function DLZMOD_pairAddresses(list) {
  const rank = (name, address) => (/^169\.254\./.test(address) || /^usb/.test(name) ? 2 : /^wl/.test(name) ? 0 : 1);
  const found = [];
  for (const [name, addresses] of Object.entries(list)) {
    for (const a of addresses || []) {
      if (a.family === "IPv4" && !a.internal) found.push({ ip: a.address, rank: rank(name, a.address) });
    }
  }
  return found.sort((a, b) => a.rank - b.rank).map((a) => a.ip);
}

// GET /dlzmod-pair, what a scanned code opens. Opening it pairs nothing: the page's script sends the key, as
// the PIN form sends a PIN. A device that is paired already goes straight on; the empty # keeps its browser
// from taking the key along to the next address
function DLZMOD_pairCodePage(req, res) {
  if (DLZMOD_pairValid(req.headers && req.headers.cookie)) {
    res.writeHead(303, { Location: "/#", "Cache-Control": "no-store" });
    return res.end();
  }
  DLZMOD_remotePage(res, 200, "", true, "<p id=\"wait\" hidden>Pairing...</p>" +
    "<form id=\"scan\" method=\"post\" action=\"/dlzmod-pair\" hidden><input type=\"hidden\" name=\"key\">" +
    DLZMOD_pairTouchField() + "</form><script>(" + DLZMOD_pairCodeSend + ")(document, window)</script>");
}

// runs in the browser (its source goes into the page above): takes the key out of the address first, then sends
// it once the page is really in front of somebody, not for a preview or a page loaded ahead, nor inside a page
// of somebody else's. Without a key the PIN form stays
function DLZMOD_pairCodeSend(doc, win) {
  const key = win.location.hash.slice(1);
  if (!key || win.top !== win.self) return;
  win.history.replaceState(null, "", win.location.pathname);
  doc.getElementById("pin").hidden = true;
  doc.getElementById("wait").hidden = false;
  const form = doc.getElementById("scan");
  form.querySelector("input").value = key;
  let sent = false;
  const send = () => {
    if (sent || doc.prerendering || doc.visibilityState !== "visible") return;
    sent = true;
    form.submit();
  };
  doc.addEventListener("visibilitychange", send);
  doc.addEventListener("prerenderingchange", send);
  // back to a page the browser kept: on to the mixer, or to its PIN page
  win.addEventListener("pageshow", (e) => {
    if (e.persisted) win.location.replace("/");
  });
  send();
}

// runs in the browser, on every page of the mod's own: a code scanned in a tab that already shows one of them only
// changes the part after the #, which loads nothing. So the code's page is loaded for it, in place of the entry
// with the key; the "again" makes it another address, else this too would load nothing
function DLZMOD_pairScanAgain(win) {
  win.addEventListener("hashchange", () => {
    if (win.location.hash.length > 1) win.location.replace("/dlzmod-pair?again" + win.location.hash);
  });
}
