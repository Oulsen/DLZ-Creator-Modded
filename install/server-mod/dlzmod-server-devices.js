// The paired devices one by one (Paired Devices on the mixer's screen): what each is called, when and by whom it
// was paired, whether it is connected, forgetting one, and the right to pair other devices with a code of its own.
// What a device is stands beside the tokens in the pairing state (DLZMOD_pair), by the token's hash; a version of
// the mod that does not know it leaves it out and still knows every token. The screen gets an id made at each start,
// never the hash.

// KINDS: what a device can be, from its browser's User-Agent, which itself is never shown, saved or logged.
// SINCE: a pairing dated before this had a clock that was not set. MAX: paired at once. NAME: its longest name.
// CODES: how many codes a device may ask for within a WINDOW
const DLZMOD_DEVICE = { KINDS: ["iPhone", "iPad", "Android phone", "Android tablet", "Windows computer", "Mac",
  "Linux computer"], SINCE: Date.UTC(2026, 0, 1), MAX: 16, NAME: 24, CODES: 5, WINDOW: 60000 };

// by the token's hash, for devices that asked for a code since the start: {times: when, pairings: how many came of it}
var DLZMOD_deviceAsks = new Map();

// touch: its page says it has a touch screen. An iPad's Safari calls itself a Mac, which has none
function DLZMOD_deviceKind(agent, touch = false) {
  const ua = String(agent || "");
  if (/iPad/.test(ua)) return "iPad";
  if (/iPhone|iPod/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Android phone" : "Android tablet";
  if (/Windows/.test(ua)) return "Windows computer";
  if (/Macintosh/.test(ua)) return touch ? "iPad" : "Mac";
  return /Linux/.test(ua) ? "Linux computer" : "";
}

// a name as the screen can show it, "" for none
function DLZMOD_deviceName(text) {
  return typeof text === "string" ? [...text.replace(/\p{C}/gu, "").trim()].slice(0, DLZMOD_DEVICE.NAME).join("") : "";
}

function DLZMOD_deviceLabel(d) {
  return (d && (d.name || d.kind)) || "Device";
}

// A device from what is known of it, the card's part checked: anything damaged counts as not known. name: the
// owner's own, kind: DLZMOD_DEVICE.KINDS, at: when it was paired, by and byName: the device that paired it, by its
// token's hash and as it was called then, may: whether it may pair others
function DLZMOD_deviceFrom(o) {
  const s = o && typeof o === "object" ? o : {};
  return { id: require("crypto").randomBytes(6).toString("hex"), name: DLZMOD_deviceName(s.name),
    kind: DLZMOD_DEVICE.KINDS.includes(s.kind) ? s.kind : "",
    at: Number.isSafeInteger(s.at) && s.at >= DLZMOD_DEVICE.SINCE ? s.at : 0,
    by: /^[0-9a-f]{64}$/.test(s.by) ? s.by : "", byName: DLZMOD_deviceName(s.byName), may: s.may === true };
}

// one for each token, from devices (by hash) or with nothing known; what has no token goes
function DLZMOD_devicesOf(tokens, devices, make = (d) => d || DLZMOD_deviceFrom()) {
  const known = devices && typeof devices === "object" ? devices : {};
  return Object.fromEntries(tokens.map((t) => [t,
    make(Object.prototype.hasOwnProperty.call(known, t) ? known[t] : null)]));
}

// When it was paired, by the clock as it is now. A phone is often paired before the clock is right, and its page then
// sets it: a pairing made since this start (since, DLZMOD_monoNow) moves along with every change of the clock
function DLZMOD_deviceAt(d) {
  if (d.since === undefined) return d.at;
  const at = Math.round(Date.now() - (DLZMOD_monoNow() - d.since));
  return at >= DLZMOD_DEVICE.SINCE ? at : 0;
}

// the clock was set
function DLZMOD_devicesClock() {
  if (Object.values(DLZMOD_pair().devices).some((d) => d.since !== undefined)) DLZMOD_devicesSoon();
}

// What the mixer learned of its devices by itself goes to the card a little later: once for all that changes together,
// and not while it records or restarts. No DLZMOD_pairCommit, which would end a code that is on the screen
var DLZMOD_devicesTimer = null;
var DLZMOD_DEVICES_SAVE_MS = 10000;
function DLZMOD_devicesSoon() {
  clearTimeout(DLZMOD_devicesTimer);
  DLZMOD_devicesTimer = setTimeout(DLZMOD_devicesSave, DLZMOD_DEVICES_SAVE_MS);
}

function DLZMOD_devicesSave() {
  try {
    if (DLZMOD_recNoRead() || DLZMOD_restartState.running) return DLZMOD_devicesSoon();
    const p = DLZMOD_pair();
    if (p.on) DLZMOD_pairSave(p.dir, p);
  } catch (e) {
    console.error("dlzmod: paired devices not saved:", e.message);
  }
}

// as they go to the card: without the id
function DLZMOD_devicesSaved(devices) {
  return Object.fromEntries(Object.entries(devices || {}).map(([hash, d]) => [hash,
    { name: d.name, kind: d.kind, at: DLZMOD_deviceAt(d), by: d.by, byName: d.byName, may: d.may }]));
}

// The zone's offset at a moment, kept from one answer to the next: the screen asks every 3 s, and DLZMOD_tzOffsetMin
// makes a formatter each time, which is slow on the mixer. Offsets change on a quarter of an hour
var DLZMOD_deviceZone = { name: "", offsets: new Map() };
function DLZMOD_deviceOffset(zone, ms) {
  const z = DLZMOD_deviceZone, quarter = Math.floor(ms / 900000);
  if (z.name !== zone || z.offsets.size > 200) Object.assign(z, { name: zone, offsets: new Map() });
  if (!z.offsets.has(quarter)) z.offsets.set(quarter, DLZMOD_tzOffsetMin(zone, ms));
  return z.offsets.get(quarter);
}

// "30 Dec, 14:02" in the mixer's zone, with the year when it is another one; "" without a time
function DLZMOD_deviceWhen(at, zone, now = Date.now()) {
  const local = (ms) => DLZMOD_tzLocal(zone, ms, DLZMOD_deviceOffset(zone, ms)), l = at ? local(at) : null;
  if (!l) return "";
  const today = local(now), two = (n) => String(n).padStart(2, "0");
  const [, day, month, year] = l.date.split(" ");
  return day + " " + month + (today && today.y === l.y ? "" : " " + year) + ", " + two(l.h) + ":" + two(l.mi);
}

function DLZMOD_deviceConnected(hash) {
  return [...(DLZMOD_pairedSockets || new Map()).values()].some((c) => c.hash === hash);
}

// for Paired Devices on the mixer's screen only, the newest first. paired: how many still here it has paired
function DLZMOD_deviceList(now = Date.now()) {
  const p = DLZMOD_pair(), zone = DLZMOD_tzCurrent();
  return p.tokens.map((hash) => {
    const d = p.devices[hash], by = p.devices[d.by];
    return { id: d.id, name: DLZMOD_deviceLabel(d), kind: d.kind || "Device", when: DLZMOD_deviceWhen(DLZMOD_deviceAt(d), zone, now),
      by: by ? DLZMOD_deviceLabel(by) : d.byName, may: d.may, connected: DLZMOD_deviceConnected(hash),
      paired: p.tokens.filter((t) => p.devices[t].by === hash).length };
  }).reverse();
}

// ---- the mixer's own screen changes one

// deviceForget {paired: also those it paired}, deviceName {name, "": what it is} and deviceMay {on}, each with the
// device's id (DLZMOD_net, from the mixer's own screen). Done: no message, the screen shows it
function DLZMOD_deviceCommand(a, result, reply) {
  const p = DLZMOD_pair(), hash = p.tokens.find((t) => p.devices[t].id === a.id);
  const why = !hash ? "This device is not paired any more"
    : a.op === "deviceForget" ? DLZMOD_deviceForget(hash, a.paired === true)
    : a.op === "deviceName" ? DLZMOD_deviceSet(hash, { name: DLZMOD_deviceName(a.name) })
    : a.op === "deviceMay" ? DLZMOD_deviceSet(hash, { may: a.on === true })
    : "Unknown device action";
  if (why) result(false, why);
  else reply("DLZMOD_NET_RESULT", { ok: true, text: "", quiet: true });
  return reply("DLZMOD_NET_STATE", { only: "pair", pair: DLZMOD_pairStatus(undefined, true) });
}

// its token goes and with it its connections and its code (DLZMOD_pairCommit); a random PIN is new, as with
// Forget All Devices. "" when done, else what to tell
function DLZMOD_deviceForget(hash, paired) {
  const p = DLZMOD_pair(), goes = (t) => t === hash || (paired && p.devices[t].by === hash);
  const r = DLZMOD_pairCommit({ on: true, pin: p.own ? p.pin : DLZMOD_newPin(), own: p.own,
    tokens: p.tokens.filter((t) => !goes(t)) }, true);
  console.log("dlzmod: a paired device was forgotten on the screen" + (paired ? ", and those it paired" : ""));
  return r === "saved" ? "" : r === "removed"
    ? "The device is forgotten.\nThe card could not save it,\nso Remote Control is off."
    : "Forgotten now, but the card could not save it:\nit may come back after a restart.";
}

// its name, or whether it may pair others. Taking the right away holds even when the card cannot save it
function DLZMOD_deviceSet(hash, change) {
  const p = DLZMOD_pair(), closes = change.may === false;
  const r = DLZMOD_pairCommit({ on: true, pin: p.pin, own: p.own, tokens: p.tokens,
    devices: { ...p.devices, [hash]: { ...p.devices[hash], ...change } } }, closes);
  if (r === "saved") return "";
  if (!closes) return "Could not save the change";
  return r === "removed" ? "The card could not save the change,\nso Remote Control is off."
    : "Off now, but the card could not save it:\nit may come back after a restart.";
}

// a paired device's page has a touch screen, which no Mac has: an iPad paired before this was asked for
function DLZMOD_deviceTouch(hash) {
  const d = DLZMOD_pair().devices[hash];
  if (!d || d.kind !== "Mac") return;
  d.kind = "iPad";
  DLZMOD_devicesSoon();
}

// ---- a device pairs another one

// the token's hash of the device a command comes from, "" for anybody else
function DLZMOD_deviceOf(send) {
  return (send && send.dlzmodPaired === true && send.dlzmodDevice) || "";
}

function DLZMOD_deviceMay(hash) {
  const p = DLZMOD_pair();
  return p.on && p.tokens.includes(hash) && p.devices[hash].may;
}

function DLZMOD_deviceAsked(hash) {
  if (!DLZMOD_deviceAsks.has(hash)) DLZMOD_deviceAsks.set(hash, { times: [], pairings: 0 });
  return DLZMOD_deviceAsks.get(hash);
}

// why this device gets no code now, "" when it does. One code at a time on the whole mixer, whoever shows it
function DLZMOD_deviceRefused(hash, now) {
  const p = DLZMOD_pair(), asked = DLZMOD_deviceAsked(hash);
  if (DLZMOD_pairFull(p)) return DLZMOD_DEVICE.MAX + " devices are paired.\nForget one on the mixer first.";
  if (DLZMOD_pairStopped(p) || now < p.until) return "Too many wrong PINs.\nTry again later.";
  if (DLZMOD_pairCodeOn(now) && DLZMOD_pairCodeState.by !== hash) {
    return "Another device is being paired.\nTry again in a moment.";
  }
  asked.times = asked.times.filter((t) => now - t < DLZMOD_DEVICE.WINDOW);
  if (asked.times.length >= DLZMOD_DEVICE.CODES) return "Too many codes.\nTry again in a minute.";
  asked.times.push(now);
  return "";
}

// a new code for this device (show), or its own ended. The key goes to it alone, once. Without the right, taken away
// while its popup was open, the status alone: the popup says it
function DLZMOD_deviceCode(a, send, reply, now = DLZMOD_monoNow()) {
  const hash = DLZMOD_deviceOf(send), more = {};
  if (a.show && DLZMOD_deviceMay(hash)) {
    more.refused = DLZMOD_deviceRefused(hash, now);
    if (!more.refused) more.key = DLZMOD_pairCodeNew(now, hash);
  } else if (!a.show) DLZMOD_pairCodeEnd(hash);
  return reply("DLZMOD_NET_STATE", { ...DLZMOD_deviceStatus({}, send, now), ...more });
}

// The network status for another device: nothing of the network, and with the right to pair others what its popup
// needs, never the PIN, who else is paired or connected, or another address than the one it uses itself
function DLZMOD_deviceStatus(a, send, now = DLZMOD_monoNow()) {
  const none = { stick: false, wifi: "", ssid: "", signal: 0, ip: "", ssh: false, sshKeep: false, unknown: true,
    remote: true };
  const hash = DLZMOD_deviceOf(send);
  if (!hash || !DLZMOD_deviceMay(hash)) return none;
  if (a.code) DLZMOD_pairCodeSeen(now, hash);
  return { ...none, mayPair: true, pair: { on: true, ips: send.dlzmodAddress ? [send.dlzmodAddress] : [],
    pairings: DLZMOD_deviceAsked(hash).pairings, code: DLZMOD_pairCodeOn(now) && DLZMOD_pairCodeState.by === hash } };
}

// The address a phone next to this device can open: the IP it uses, else the mixer's end of its connection (not
// every phone finds a .local name)
function DLZMOD_deviceAddress(socket) {
  const host = String(socket.handshake.headers.host || "").replace(/:80$/, "");
  const ip = /^\d{1,3}(\.\d{1,3}){3}$/;
  if (ip.test(host)) return host;
  const own = String((socket.request && socket.request.socket && socket.request.socket.localAddress) || "")
    .replace(/^::ffff:/, "");
  return ip.test(own) && !DLZMOD_isLocal(own) ? own : host;
}

// a device was paired with this one's code (by), or with the PIN and nobody had it open on the mixer (by ""): the
// owner did not see it happen, so the mixer's screen says so. It can rename the device from there: id and kind, as
// in DLZMOD_deviceList
function DLZMOD_deviceAdded(hash, by) {
  const p = DLZMOD_pair(), d = p.devices[hash] || {};
  if (by) DLZMOD_deviceAsked(by).pairings++;
  try {
    DLZMOD_noteState.screen({ cmd: "DLZMOD_DEVICE_ADDED", id: 0,
      data: { id: d.id, name: DLZMOD_deviceLabel(d), kind: d.kind || "Device",
        by: by ? DLZMOD_deviceLabel(p.devices[by]) : "" } });
  } catch (e) {
    console.error("dlzmod: the screen was not told of a new paired device:", e.message);
  }
}
