// This part: what OSC messages do in the mixer and what goes back: the addresses, the channels per
// model, and one rule per kind of control. The network side is dlzmod-server-oscnet.js.
// Changes go through server.js's own message function (hub.run), as a paired browser's do, so linked
// mics, LEDs and every screen follow. What comes back is seen in DLZMOD_oscOut, which gets every key
// the hub sends out (from DLZMOD_ctlLeds), whoever changed it.

// a level goes into the mixer at most every apply ms, a change to the devices at most every send ms,
// each time only the latest value. echo: an app that sends back what it was sent must not move the
// fader again (a pad's window is short: two quick taps are no echo). hold: a pad whose release got lost.
// locked: how often a release the System Lock keeps back is tried again. record: the least between two
// changes of the recording (DLZMOD_oscRecStep); starting: how often it looks whether a start is through
const DLZMOD_OSC_MS = { apply: 25, send: 50, echo: 500, padEcho: 100, hold: 30000, locked: 1000, record: 1000,
  starting: 200 };

// address -> channel. A channel's number is the first one printed on it (5 is 5/6)
function DLZMOD_oscStrips(lite) {
  const n = lite ? { 1: "i.0", 2: "i.1", 3: "p.0", 5: "p.1", 9: "v.0", 11: "v.1" }
    : { 1: "i.0", 2: "i.1", 3: "i.2", 4: "i.3", 5: "p.0", 7: "p.1", 9: "p.2" };
  return Object.entries(n).map(([k, ch]) => ["/ch/" + k, ch]).concat([["/pads", "s"], ["/main", "m"]]);
}

// {paths: address -> control, keys: hub key -> its controls, pads: the six pads}
function DLZMOD_oscControls(lite) {
  const list = [];
  const add = (path, kind, key, extra) => list.push(Object.assign({ path, kind, key }, extra));
  for (const [path, ch] of DLZMOD_oscStrips(lite)) {
    add(path + "/fader", "level", ch + ".mix");
    add(path + "/mute", "mute", ch + ".mute", { lock: ch + ".lock" });
    if (ch !== "m") add(path + "/solo", "solo", ch + ".solo");
    if (path.startsWith("/ch/")) add(path + "/name", "name", ch + ".name");
  }
  for (let n = 0; n < (lite ? 2 : 4); n++) add("/phones/" + (n + 1) + "/level", "level", "a." + n + ".mix");
  for (let n = 0; n < 6; n++) add("/pad/" + (n + 1), "pad", "bank", { pad: n });
  add("/pads/stop", "stop");
  add("/record", "record", "recState");
  add("/record/pause", "pause", "recState");
  add("/refresh", "refresh");
  const keys = new Map();
  for (const c of list) if (c.key) keys.set(c.key, (keys.get(c.key) || []).concat(c));
  return { paths: new Map(list.map((c) => [c.path, c])), keys, pads: list.filter((c) => c.kind === "pad") };
}

function DLZMOD_oscGet(key) {
  return globalThis.getDataKey(key);
}

// ---- levels: the hub keeps dB (-200 for off, up to 10), OSC takes the fader's position

function DLZMOD_oscToDb(v) {
  return v <= 0 ? -200 : v >= 1 ? 10 : DLZMOD_oscState().hub.law(v);
}

// Mackie's law only goes up, so its position is found by halving
function DLZMOD_oscToPosition(db) {
  if (db <= -199.9) return 0;
  if (db >= 9.995) return 1;
  const { law } = DLZMOD_oscState().hub;
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (law(mid) < db) lo = mid;
    else hi = mid;
  }
  return hi;
}

// a control's value now, as its address gives it; undefined for one that only takes messages
function DLZMOD_oscValue(c) {
  if (c.kind === "pad") return DLZMOD_oscGet("B." + DLZMOD_oscGet("bank") + "." + c.pad + ".active") ? 1 : 0;
  if (!c.key) return undefined;
  const v = DLZMOD_oscGet(c.key);
  if (c.kind === "level") return typeof v === "number" ? DLZMOD_oscToPosition(v) : undefined;
  if (c.kind === "name") return String(v === undefined ? "" : v).slice(0, 64);
  if (c.kind === "record") return v === 1 || v === 2 ? v : 0;
  if (c.kind === "pause") return v === 2 ? 1 : 0;
  return v ? 1 : 0;
}

// a level survives the way through 32-bit floats and dB only roughly
function DLZMOD_oscSame(a, b) {
  return a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 0.0005);
}

// ---- into the mixer

// resolves once the hub is through with it
function DLZMOD_oscRun(msg) {
  const { hub } = DLZMOD_oscState();
  return Promise.resolve(hub.run(msg, hub.conn)).catch(DLZMOD_oscFailed);
}

// one message from an allowed device. An address that is not in the list does nothing: a pattern
// (wildcards) is none
function DLZMOD_oscMessage(live, peer, m, now = DLZMOD_monoNow()) {
  const c = live.paths.get(m.path);
  if (!c || m.value === null || (c.kind === "name" && m.value !== undefined)) return;
  if (c.kind === "refresh") return m.value === 0 ? undefined : DLZMOD_oscFull(live, peer, now);
  if (m.value === undefined && c.kind !== "stop") {
    peer.known.delete(c);   // an address alone asks for its value
    return DLZMOD_oscChanged(live, [c]);
  }
  if (c.kind === "level") return DLZMOD_oscLevel(live, peer, c, m.value, now);
  const on = m.value === undefined || m.value >= 0.5 ? 1 : 0;
  if (DLZMOD_oscEcho(peer, c, on, DLZMOD_OSC_MS.padEcho, now)) return;
  peer.known.set(c, c.kind === "record" ? m.value : on);
  DLZMOD_oscChanged(live, [c]);
  DLZMOD_oscSwitches[c.kind](c, on, m.value, { ip: peer.ip, may: () => DLZMOD_oscMay(live, peer, now) });
}

// what this device was sent a moment ago, back from it, while the mixer has moved on or (a pad) would
// take it for a tap
function DLZMOD_oscEcho(peer, c, v, ms, now) {
  const last = peer.sent.get(c);
  return !!last && now - last.at < ms && DLZMOD_oscSame(last.v, v) &&
    (c.kind === "pad" ? v === 1 : !DLZMOD_oscSame(DLZMOD_oscValue(c), v));
}

// a value past the fader's ends is dropped, not clamped: an app that counts to 100 would be at +10 dB
// from the first step on
function DLZMOD_oscLevel(live, peer, c, v, now) {
  if (v < -0.001 || v > 1.001 || DLZMOD_oscEcho(peer, c, v, DLZMOD_OSC_MS.echo, now)) return;
  peer.known.set(c, v);
  const from = (live.pending.get(c) || { from: new Set() }).from;
  live.pending.set(c, { v, from: from.add(peer) });
  DLZMOD_oscChanged(live, [c]);
  if (!live.applyTimer) DLZMOD_oscApply(live);
}

function DLZMOD_oscApply(live) {
  live.applyTimer = null;
  if (!live.pending.size) return;
  live.applyTimer = setTimeout(DLZMOD_oscGuard(() => DLZMOD_oscApply(live)), DLZMOD_OSC_MS.apply);
  const now = [...live.pending];
  live.pending.clear();
  for (const [c, { v }] of now) {
    if (!DLZMOD_oscSame(DLZMOD_oscValue(c), v)) DLZMOD_oscRun({ [c.key]: DLZMOD_oscToDb(v) });
  }
}

// by: the device {ip, may}. may() takes one from its budget, asked right before something is really done:
// a value that changes nothing costs nothing. Letting a pad go and the recording do not ask: the first
// never fails for a limit, the second has its own (DLZMOD_oscRecStep)
const DLZMOD_oscSwitches = {
  mute: DLZMOD_oscMute,
  solo: DLZMOD_oscMute,
  pad: (c, on, value, by) => (on ? DLZMOD_oscPadDown(c.pad, by) : DLZMOD_oscPadUp(c.pad)),
  // not under stock's mute of everything from the start until the screen is up (9): the stop would end it early
  stop: (c, on, value, by) => {
    const starting = +DLZMOD_oscGet("Bleep.sample.mute") === 9;
    if (on && !starting && !DLZMOD_oscGet("lock") && by.may()) DLZMOD_oscRun({ cmd: "STOP_ACTIVE_PADS", id: 0 });
  },
  // a 2 (paused) sent back changes nothing
  record: (c, on, value) => value < 1.5 && DLZMOD_oscRecord(on ? "record" : "stop"),
  pause: (c, on) => DLZMOD_oscRecord(on ? "pause" : "go on"),
};

// Stock flips a mic's or player's mute at every mute message, whatever its value, and counts the
// presses; a snapshot changes a mute without counting, and the first message after one can leave it as
// it was. So: only when it differs, and once more when it still does. A mute that a pad holds is the
// pad's: a press now would outlast it
function DLZMOD_oscMute(c, on, value, by) {
  const differs = () => (DLZMOD_oscGet(c.key) ? 1 : 0) !== on;
  if ((c.lock && DLZMOD_oscGet(c.lock)) || !differs() || !by.may()) return;
  for (let i = 0; i < 2 && differs(); i++) DLZMOD_oscRun({ [c.key]: on });
}

function DLZMOD_oscPadRun(n, val) {
  DLZMOD_oscRun({ cmd: "PADPRSD", id: 0, args: { idx: n, val } });
}

// a press while it is down: its release got lost, or the app sends none
function DLZMOD_oscPadDown(n, by) {
  const { held } = DLZMOD_oscState();
  if (DLZMOD_oscGet("lock") || !by.may()) return;
  DLZMOD_oscPadUp(n);
  held.set(n, { ip: by.ip, timer: DLZMOD_oscPadTimer(n, DLZMOD_OSC_MS.hold) });
  DLZMOD_oscPadRun(n, 1);
}

function DLZMOD_oscPadTimer(n, ms) {
  return setTimeout(DLZMOD_oscGuard(() => DLZMOD_oscPadUp(n)), ms);
}

// only a pad OSC holds: a stray 0 would let go one held by hand. Stock drops a release under the
// System Lock too, so the pad stays held until one gets through, also when OSC is closed by then:
// nobody else would let it go. One that fails is tried again too, seldom: each try is a log line
function DLZMOD_oscPadUp(n) {
  const { held } = DLZMOD_oscState(), h = held.get(n);
  if (!h) return;
  const locked = !!DLZMOD_oscGet("lock");
  clearTimeout(h.timer);
  h.timer = DLZMOD_oscPadTimer(n, locked ? DLZMOD_OSC_MS.locked : DLZMOD_OSC_MS.hold);
  if (locked) return;
  DLZMOD_oscPadRun(n, 0);
  clearTimeout(h.timer);
  held.delete(n);
}

// a pad held by this device; for one that is cut off, or whose release may be in a packet not read
function DLZMOD_oscPadsUp(ip) {
  for (const [n, h] of [...DLZMOD_oscState().held]) if (h.ip === ip) DLZMOD_oscPadUp(n);
}

// ---- the recording

// want: "record", "pause", "go on" or "stop"; only the latest counts
function DLZMOD_oscRecord(want) {
  const { rec } = DLZMOD_oscState();
  rec.want = want;
  if (!rec.timer) DLZMOD_oscRecStep();
}

function DLZMOD_oscRecCommand(want, state) {
  const running = state === 1, paused = state === 2;
  if (want === "stop") return running || paused ? "REC_STOP" : "";
  if (want === "pause") return running ? "REC_PAUSE" : "";
  if (paused) return "REC_CONT";
  return want === "record" && (state === 0 || state === 5) ? "REC_START" : "";
}

// Does what is wanted, or waits until it may. Stock's stop says READY first and clears the file's name 50 ms
// later: a start in between would record without one. And while a start is on its way the state still says
// READY: a stop then would find nothing to stop
function DLZMOD_oscRecStep(now = DLZMOD_monoNow()) {
  const { rec } = DLZMOD_oscState();
  rec.timer = null;
  if (!rec.want) return;
  const wait = DLZMOD_recStartRuns() ? DLZMOD_OSC_MS.starting : rec.at + DLZMOD_OSC_MS.record - now;
  if (wait > 0) {
    rec.timer = setTimeout(DLZMOD_oscGuard(() => DLZMOD_oscRecStep()), wait);
    return;
  }
  const cmd = DLZMOD_oscRecCommand(rec.want, DLZMOD_oscGet("recState"));
  rec.want = "";
  if (!cmd || (cmd === "REC_START" && !DLZMOD_oscMayStart(rec, now))) return;
  rec.at = now;
  const done = DLZMOD_oscRun({ cmd, id: 0 });
  if (cmd === "REC_START") done.then(DLZMOD_oscGuard(() => DLZMOD_oscStarted(rec)));
}

// Every start writes to the card, and one that is refused a log line and a message on the screen: seldom
// enough that days of tries do not matter
function DLZMOD_oscMayStart(rec, now) {
  if (DLZMOD_oscTokens(rec.starts, DLZMOD_OSC_MAX.starts, now) < 1) return false;
  rec.starts.n--;
  return true;
}

function DLZMOD_oscStarted(rec) {
  const state = DLZMOD_oscGet("recState");
  // below zero: the next try waits the longer
  if (state !== 1 && state !== 2) rec.starts.n -= DLZMOD_OSC_MAX.starts.refused - 1;
}

// the recording changed, whoever did it. A card or stick put in or taken out, or the other one chosen: a new
// try is worth it (the hub may send these keys again unchanged)
function DLZMOD_oscRecSeen(msg) {
  const { rec } = DLZMOD_oscState();
  if ("recState" in msg) rec.at = DLZMOD_monoNow();
  for (const key of ["sd", "usb", "settings.rec.toUSB"]) {
    if (!(key in msg) || rec.medium[key] === msg[key]) continue;
    rec.medium[key] = msg[key];
    rec.starts = { at: -Infinity, n: 0 };
  }
}

// OSC closes: a stop that still waits is carried out, anything else is not
function DLZMOD_oscRecClose() {
  const { rec } = DLZMOD_oscState();
  if (rec.want === "stop") return;
  clearTimeout(rec.timer);
  Object.assign(rec, { want: "", timer: null });
}

// ---- back to the devices

// every message the hub sends out passes here, often many a second: nothing but a look when OSC is off
function DLZMOD_oscOut(msg) {
  const live = DLZMOD_osc && DLZMOD_osc.live;
  if (!live || !msg || typeof msg !== "object") return;
  try {
    DLZMOD_oscRecSeen(msg);
    for (const key of Object.keys(msg)) {
      const c = live.keys.get(key);
      if (c) DLZMOD_oscChanged(live, c);
      else if (/^B\.\d+\.[0-5]\.active$/.test(key)) DLZMOD_oscChanged(live, [live.pads[+key.split(".")[2]]]);
    }
  } catch (e) {
    DLZMOD_oscFailed(e);
  }
}

function DLZMOD_oscChanged(live, controls) {
  for (const c of controls) live.dirty.add(c);
  if (!live.sendTimer && live.dirty.size) {
    live.sendTimer = setTimeout(DLZMOD_oscGuard(() => DLZMOD_oscFlush(live)), DLZMOD_OSC_MS.send);
  }
}

// everything to one device, once a second at most
function DLZMOD_oscFull(live, peer, now = DLZMOD_monoNow()) {
  if (now - peer.full < 1000) return;
  peer.full = now;
  peer.known.clear();
  DLZMOD_oscChanged(live, live.paths.values());
}

// what changed, to each device that does not have it (its own value counts as had, unless the mixer
// made something else of it). A device whose own level is still on its way in waits: the old one would pull
// the fader back under its finger. The others do not: while one moves a fader there is always one on its way
function DLZMOD_oscFlush(live, now = DLZMOD_monoNow()) {
  live.sendTimer = null;
  for (const c of [...live.dirty]) {
    const v = DLZMOD_oscValue(c), waiting = live.pending.get(c);
    if (!waiting) live.dirty.delete(c);
    if (v === undefined) continue;
    for (const peer of live.peers.values()) {
      if (!waiting || !waiting.from.has(peer)) DLZMOD_oscTell(live, peer, c, v, now);
    }
  }
  DLZMOD_oscChanged(live, []);
}

function DLZMOD_oscTell(live, peer, c, v, now) {
  if (!live.ready || !peer.port || DLZMOD_oscSame(peer.known.get(c), v)) return;
  peer.known.set(c, v);
  peer.sent.set(c, { v, at: now });
  const type = c.kind === "level" ? "f" : c.kind === "name" ? "s" : "i";
  // a device that is off or out of reach is no error: UDP asks for no answer
  live.socket.send(DLZMOD_oscWrite(c.path, type, v), peer.port, peer.ip, () => {});
}
