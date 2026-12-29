// This part: OSC (Open Sound Control) over UDP, the network side: reading and writing its packets, the
// socket, which devices may control the mixer, the limits and the state on the card. What a message
// does is in dlzmod-server-osc.js; addresses and rules: notes/mod.md, "Control with OSC".
// UDP has no login and a sender's address can be forged, so: off by default, only devices the owner
// allowed on the mixer's own screen, a fixed list of controls, answers only to allowed devices. It runs
// inside the hub, so nothing here may throw into it: every callback goes through DLZMOD_oscGuard, and
// repeated errors switch OSC off.

// Made by DLZMOD_oscStart; a var: DLZMOD_oscOut looks at it from hooks that run before this line.
// on, port, devices ({ip, port}, port 0: the one it sends from): as on the card. hub: the way into
// server.js. live: what exists only while the socket is open. held: the pads pressed over OSC and not let
// go yet (pad -> {ip, timer}); outlives the socket (DLZMOD_oscPadUp). rec: the recording: what is wanted
// and waits, the last change, the starts left, the card and stick last seen (DLZMOD_oscRecStep).
// asking: unknown senders (address, when). paused: the timer that opens the socket again after a
// flood. stopped: why it is not running, for the page
var DLZMOD_osc;

const DLZMOD_OSC_PORT = 8000;
const DLZMOD_OSC_MAX = { packet: 1536, messages: 64, devices: 5, asking: 2,
  // a second: messages of one device (more are dropped), and packets of all senders together (then a pause)
  device: 1000, all: 1500, pauseMs: 10000,
  // what is no level (mute, solo, pads): one device, and all together. {most: at once, rate: a second}.
  // The full-size's mutes and solos are 17: a scene fits, and the next one right after it
  acts: { most: 40, rate: 20 }, allActs: { most: 80, rate: 40 },
  // recordings started: 30 at once, then one every 2 minutes; one that is refused counts for 6
  starts: { most: 30, rate: 1 / 120, refused: 6 },
  // this many errors in a minute switch it off
  errors: 5 };

function DLZMOD_oscDir() {
  return "/var/lib/dlzmod-osc";
}

function DLZMOD_oscNew() {
  return { on: false, port: DLZMOD_OSC_PORT, devices: [], hub: null, live: null, held: new Map(),
    rec: { want: "", timer: null, at: -Infinity, starts: { at: -Infinity, n: 0 }, medium: {} },
    asking: new Map(), paused: null, stopped: "", errors: [], floodLog: -Infinity };
}

function DLZMOD_oscState() {
  return DLZMOD_osc || (DLZMOD_osc = DLZMOD_oscNew());
}

// ---- packets

// an OSC string at `at`: {text, next}, or null when it does not end inside the packet
function DLZMOD_oscString(buf, at) {
  const end = buf.indexOf(0, at);
  if (end < 0) return null;
  const next = (end + 4) & ~3;
  return next > buf.length ? null : { text: buf.toString("latin1", at, end), next };
}

// the first argument as a number: undefined without one, null for a type no control takes
function DLZMOD_oscArgument(buf, at) {
  if (at >= buf.length) return undefined;
  const tags = DLZMOD_oscString(buf, at);
  if (!tags || tags.text[0] !== ",") return null;
  const size = { i: 4, f: 4, d: 8, T: 0, F: 0 }[tags.text[1]];
  if (tags.text.length === 1) return undefined;
  if (size === undefined || tags.next + size > buf.length) return null;
  const v = { i: () => buf.readInt32BE(tags.next), f: () => buf.readFloatBE(tags.next),
    d: () => buf.readDoubleBE(tags.next), T: () => 1, F: () => 0 }[tags.text[1]]();
  return Number.isFinite(v) ? v : null;
}

// the packet's messages as {path, value}; [] for anything malformed. A bundle's messages count at once,
// its time is ignored; a bundle in a bundle spoils the packet
function DLZMOD_oscRead(buf) {
  if (buf.length < 4 || buf.length > DLZMOD_OSC_MAX.packet || buf.length % 4) return [];
  if (buf[0] !== 0x23) {
    const m = DLZMOD_oscOne(buf);
    return m ? [m] : [];
  }
  const out = [];
  if (buf.length < 16 || buf.toString("latin1", 0, 8) !== "#bundle\0") return [];
  for (let at = 16; at < buf.length;) {
    const size = at + 4 <= buf.length ? buf.readInt32BE(at) : 0;
    if (size < 4 || size % 4 || at + 4 + size > buf.length || out.length >= DLZMOD_OSC_MAX.messages) return [];
    const m = DLZMOD_oscOne(buf.subarray(at + 4, at + 4 + size));
    if (!m) return [];
    out.push(m);
    at += 4 + size;
  }
  return out;
}

function DLZMOD_oscOne(buf) {
  const path = buf[0] === 0x2f ? DLZMOD_oscString(buf, 0) : null;
  return path && { path: path.text, value: DLZMOD_oscArgument(buf, path.next) };
}

function DLZMOD_oscPad(text) {
  const b = Buffer.from(text, "utf8");
  return Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]);
}

// type: "f", "i" or "s"
function DLZMOD_oscWrite(path, type, value) {
  let arg = Buffer.alloc(4);
  if (type === "f") arg.writeFloatBE(value);
  else if (type === "i") arg.writeInt32BE(value);
  else arg = DLZMOD_oscPad(value);
  return Buffer.concat([DLZMOD_oscPad(path), DLZMOD_oscPad("," + type), arg]);
}

// ---- errors

// fn for a socket's or timer's callback: what it throws ends here
function DLZMOD_oscGuard(fn) {
  return (...args) => {
    try {
      return fn(...args);
    } catch (e) {
      return DLZMOD_oscFailed(e);
    }
  };
}

function DLZMOD_oscFailed(e, now = DLZMOD_monoNow()) {
  const s = DLZMOD_oscState();
  if (!s.live) return console.error("dlzmod: osc:", String(e && e.message));
  s.errors = s.errors.filter((t) => now - t < 60000).concat(now);
  const what = String(e && e.message);
  if (s.errors.length < DLZMOD_OSC_MAX.errors) return console.error("dlzmod: osc:", what);
  DLZMOD_oscStop("Stopped after repeated errors. Turn it off and on again.", what);
}

// not running until the switch goes off and on, or the next start
function DLZMOD_oscStop(text, why) {
  DLZMOD_oscClose();
  DLZMOD_oscState().stopped = text;
  console.error("dlzmod: osc stopped:", why);
}

// ---- the state on the card

function DLZMOD_oscPortOk(port) {
  return Number.isInteger(port) && port >= 1024 && port <= 65535;
}

function DLZMOD_oscStateOk(v) {
  const net = require("net");
  if (!v || typeof v.on !== "boolean" || !DLZMOD_oscPortOk(v.port) || !Array.isArray(v.devices)) return false;
  const device = (d) => d && typeof d.ip === "string" && net.isIPv4(d.ip) && (d.port === 0 || DLZMOD_oscPortOk(d.port));
  return v.devices.length <= DLZMOD_OSC_MAX.devices && v.devices.every(device) &&
    new Set(v.devices.map((d) => d.ip)).size === v.devices.length;
}

// {on, port, devices}: off when there is no file (a fresh card) or it is damaged
function DLZMOD_oscLoad(dir = DLZMOD_oscDir()) {
  const fs = require("fs");
  let v = null, why = "damaged";
  try {
    v = JSON.parse(fs.readFileSync(dir + "/state.json", "utf8"));
  } catch (e) {
    why = e.code === "ENOENT" ? "" : e.message;
  }
  if (DLZMOD_oscStateOk(v)) {
    return { on: v.on, port: v.port, devices: v.devices.map((d) => ({ ip: d.ip, port: d.port })) };
  }
  if (why) console.error("dlzmod: osc state not read, OSC off:", why);
  return { on: false, port: DLZMOD_OSC_PORT, devices: [] };
}

// a change of {on, port, devices}: to the card first, into memory after. safer (off, a device removed):
// it holds in memory even when the card cannot take it, and the file goes, so the next start is off.
// "saved", "removed" (the file is gone) or "" (an opening change did not happen; a safer one holds
// until a restart)
function DLZMOD_oscCommit(change, safer, dir = DLZMOD_oscDir()) {
  const fs = require("fs");
  const s = DLZMOD_oscState();
  const next = Object.assign({ on: s.on, port: s.port, devices: s.devices }, change);
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    DLZMOD_writeDurable(dir + "/state.json", JSON.stringify(next) + "\n", 0o600);
    Object.assign(s, next);
    return "saved";
  } catch (e) {
    console.error("dlzmod: osc state not saved:", e.message);
  }
  if (!safer) return "";
  Object.assign(s, next);
  try {
    fs.rmSync(dir + "/state.json", { force: true });
    DLZMOD_syncDir(dir);
    return "removed";
  } catch (e) {
    console.error("dlzmod: osc state not removed:", e.message);
    return "";
  }
}

// ---- the socket

// from patch.py, once server.js listens. run: its message function; emit: its broadcast to every client;
// law: Mackie's fader position (0-1) to dB
function DLZMOD_oscStart(run, emit, law) {
  try {
    const s = DLZMOD_oscState();
    const send = Object.assign(() => {}, { dlzmodOsc: true });   // answers to a command: nobody waits for them
    s.hub = { run, law, conn: { send, broadcast: emit } };
    Object.assign(s, DLZMOD_oscLoad());
    if (s.on) DLZMOD_oscOpen().catch(DLZMOD_oscFailed);
  } catch (e) {
    console.error("dlzmod: osc start:", e.message);
  }
}

function DLZMOD_oscSocket() {
  return require("dgram").createSocket("udp4");
}

// "" once it listens, else why not (also s.stopped, for the page)
async function DLZMOD_oscOpen() {
  const s = DLZMOD_oscState();
  DLZMOD_oscClose();
  s.stopped = "";
  s.errors = [];
  s.rec.at = DLZMOD_monoNow();   // a change while it was closed went unseen
  const socket = DLZMOD_oscSocket();
  const live = s.live = DLZMOD_oscLive(socket);
  return new Promise((resolve) => {
    socket.on("error", DLZMOD_oscGuard((e) => {
      if (s.live !== live) return resolve("");
      DLZMOD_oscStop(e.code === "EADDRINUSE" ? "Port " + s.port + " is in use on the mixer. Pick another port."
        : "The network did not take it. Turn it off and on again.", e.message);
      resolve(s.stopped);
    }));
    socket.on("message", DLZMOD_oscGuard((buf, from) => {
      if (s.live === live) DLZMOD_oscPacket(live, buf, from);
    }));
    socket.bind(s.port, "0.0.0.0", DLZMOD_oscGuard(() => {
      resolve("");
      if (s.live !== live) return;
      live.ready = true;
      s.devices.filter((d) => d.port).forEach((d) => DLZMOD_oscPeer(live, d, d.port));
    }));
  });
}

// what an open socket has: the controls (paths, keys, pads), the devices it answers, what waits to go
// into the mixer (pending: control -> {v, from: the devices that sent it}) and out (dirty)
function DLZMOD_oscLive(socket) {
  return Object.assign({ socket, ready: false, peers: new Map(), pending: new Map(), dirty: new Set(),
    applyTimer: null, sendTimer: null, rate: { at: 0, n: 0 }, acts: { at: -Infinity, n: 0 } },
  DLZMOD_oscControls(!!globalThis.isDLZLite));
}

function DLZMOD_oscClose() {
  const s = DLZMOD_oscState(), live = s.live;
  clearTimeout(s.paused);
  s.paused = null;
  if (!live) return;
  // a pad held by a device that is cut off is let go; each on its own, one that fails has its next try
  for (const n of [...s.held.keys()]) {
    try {
      DLZMOD_oscPadUp(n);
    } catch (e) {
      console.error("dlzmod: osc: pad not released:", e.message);
    }
  }
  DLZMOD_oscRecClose();
  s.live = null;
  clearTimeout(live.applyTimer);
  clearTimeout(live.sendTimer);
  for (const p of live.peers.values()) clearTimeout(p.behind);
  try {
    live.socket.close();
  } catch (e) {
    // best effort: a socket that never opened, or is closed already
  }
}

// true while under `most` in this second
function DLZMOD_oscRate(rate, most, now, n = 1) {
  if (now - rate.at >= 1000) Object.assign(rate, { at: now, n: 0 });
  return (rate.n += n) <= most;
}

function DLZMOD_oscPacket(live, buf, from, now = DLZMOD_monoNow()) {
  const s = DLZMOD_oscState();
  if (!DLZMOD_oscRate(live.rate, DLZMOD_OSC_MAX.all, now)) return DLZMOD_oscFlood(now);
  const device = s.devices.find((d) => d.ip === from.address);
  if (!device) return DLZMOD_oscAsk(buf, from.address, now);
  const peer = DLZMOD_oscPeer(live, device, from.port, now);
  // over the limit nothing is read any more but a single message: 64 in each packet are too many to read
  if (now - peer.rate.at < 1000 && peer.rate.n >= DLZMOD_OSC_MAX.device) return DLZMOD_oscOver(live, peer, buf, now);
  const list = DLZMOD_oscRead(buf);
  DLZMOD_oscRate(peer.rate, 0, now, Math.max(1, list.length));
  for (const m of list) DLZMOD_oscMessage(live, peer, m, now);
}

// a packet over the limit: only what lets go or stops still counts. A bundle is not opened, and a release
// may be in it: the device's pads are let go
function DLZMOD_oscOver(live, peer, buf, now) {
  DLZMOD_oscBehind(live, peer);
  if (buf[0] === 0x23) return DLZMOD_oscPadsUp(peer.ip);
  const [m] = DLZMOD_oscRead(buf), c = m && live.paths.get(m.path);
  if (c && (c.kind === "pad" || c.kind === "record") && typeof m.value === "number" && m.value < 0.5) {
    DLZMOD_oscMessage(live, peer, m, now);
  }
}

// something of this device was dropped, maybe its last value, and nothing may follow: it gets the mixer's own
function DLZMOD_oscBehind(live, peer) {
  peer.behind = peer.behind || setTimeout(DLZMOD_oscGuard(() => {
    peer.behind = null;
    peer.full = -Infinity;
    DLZMOD_oscFull(live, peer);
  }), 1100);
}

// what is left of a budget now. limit: {most, rate}
function DLZMOD_oscTokens(budget, limit, now) {
  const n = Math.min(limit.most, budget.n + (now - budget.at) / 1000 * limit.rate);
  Object.assign(budget, { at: now, n });
  return n;
}

// one action (no level) of this device: false when its budget or everybody's is used up
function DLZMOD_oscMay(live, peer, now) {
  const own = DLZMOD_oscTokens(peer.acts, DLZMOD_OSC_MAX.acts, now);
  const all = DLZMOD_oscTokens(live.acts, DLZMOD_OSC_MAX.allActs, now);
  if (own < 1 || all < 1) {
    DLZMOD_oscBehind(live, peer);
    return false;
  }
  peer.acts.n--;
  live.acts.n--;
  return true;
}

// the socket closes for a while: nothing else keeps node from being handed every packet
function DLZMOD_oscFlood(now) {
  const s = DLZMOD_oscState();
  DLZMOD_oscClose();
  s.paused = setTimeout(DLZMOD_oscGuard(() => {
    DLZMOD_oscOpen().catch(DLZMOD_oscFailed);
  }), DLZMOD_OSC_MAX.pauseMs);
  if (now - s.floodLog < 600000) return;
  s.floodLog = now;
  console.error("dlzmod: osc: too many packets, paused for", DLZMOD_OSC_MAX.pauseMs / 1000,
    "s (said once in 10 minutes)");
}

// ---- devices

// an unknown sender, for the page's Allow; only what looks like OSC, the newest few
function DLZMOD_oscAsk(buf, ip, now) {
  const { asking } = DLZMOD_oscState();
  if (buf.length < 4 || buf.length > DLZMOD_OSC_MAX.packet || (buf[0] !== 0x2f && buf[0] !== 0x23)) return;
  asking.delete(ip);
  asking.set(ip, now);
  if (asking.size > DLZMOD_OSC_MAX.asking) asking.delete(asking.keys().next().value);
}

// what the mixer knows of an allowed device: where answers go (a fixed port, else the one its last
// packet came from) and what it has (known). It gets everything at its first packet, from a new port
// and after a minute's silence
function DLZMOD_oscPeer(live, device, port, now = DLZMOD_monoNow()) {
  let p = live.peers.get(device.ip);
  if (!p) {
    p = { ip: device.ip, port: 0, at: -Infinity, full: -Infinity, known: new Map(), sent: new Map(),
      rate: { at: 0, n: 0 }, acts: { at: -Infinity, n: 0 }, behind: null };
    live.peers.set(device.ip, p);
  }
  const to = device.port || port;
  const again = p.port !== to || now - p.at > 60000;
  p.port = to;
  p.at = now;
  if (again) DLZMOD_oscFull(live, p, now);
  return p;
}

// a device's pads let go and its answers stopped
function DLZMOD_oscForget(live, ip) {
  DLZMOD_oscPadsUp(ip);
  const p = live.peers.get(ip);
  if (p) clearTimeout(p.behind);
  live.peers.delete(ip);
}

// address and state of OSC for the page, on the mixer's own screen only
function DLZMOD_oscStatus(now = DLZMOD_monoNow()) {
  const s = DLZMOD_oscState();
  for (const [ip, at] of s.asking) if (now - at > 600000) s.asking.delete(ip);
  return { on: s.on, port: s.port, ips: DLZMOD_ipv4s(), devices: s.devices.map((d) => ({ ip: d.ip, port: d.port })),
    asking: [...s.asking.keys()].reverse(), stopped: s.paused ? "Too many messages: paused for a moment." : s.stopped };
}

// the page's changes (DLZMOD_net, from the mixer's own screen only); each says what went wrong, or ""
async function DLZMOD_oscCommand(a, result, reply) {
  const run = { osc: DLZMOD_oscSwitch, oscPort: DLZMOD_oscSetPort, oscAllow: DLZMOD_oscAllow,
    oscRemove: DLZMOD_oscRemove, oscAnswer: DLZMOD_oscAnswer };
  const said = Object.prototype.hasOwnProperty.call(run, a.op) ? await run[a.op](a) : "Unknown network action";
  reply("DLZMOD_NET_STATE", { only: "osc", osc: DLZMOD_oscStatus() });
  if (said) result(false, said);
}

const DLZMOD_OSC_UNSAVED = "The card could not save it.";

async function DLZMOD_oscSwitch(a) {
  const s = DLZMOD_oscState();
  if (a.on === true) return DLZMOD_oscCommit({ on: true }, false) ? DLZMOD_oscOpen() : DLZMOD_OSC_UNSAVED;
  DLZMOD_oscClose();
  s.asking.clear();
  s.stopped = "";
  return DLZMOD_oscCommit({ on: false }, true) ? ""
    : "Off now, but the card could not save it:\nit may be on after a restart.";
}

async function DLZMOD_oscSetPort(a) {
  if (!DLZMOD_oscPortOk(a.port)) return "A port is a number from 1024 to 65535.";
  if (!DLZMOD_oscCommit({ port: a.port }, false)) return DLZMOD_OSC_UNSAVED;
  return DLZMOD_oscState().on ? DLZMOD_oscOpen() : "";
}

function DLZMOD_oscAllow(a) {
  const s = DLZMOD_oscState();
  if (s.devices.some((d) => d.ip === a.ip)) return "";
  if (!s.asking.has(a.ip)) return "That device is not heard any more.\nSend something from it again.";
  if (s.devices.length >= DLZMOD_OSC_MAX.devices) {
    return DLZMOD_OSC_MAX.devices + " devices at most.\nRemove one first.";
  }
  if (!DLZMOD_oscCommit({ devices: s.devices.concat({ ip: a.ip, port: 0 }) }, false)) return DLZMOD_OSC_UNSAVED;
  s.asking.delete(a.ip);
  console.log("dlzmod: osc: a device was allowed, " + s.devices.length + " now");
  return "";
}

function DLZMOD_oscRemove(a) {
  const s = DLZMOD_oscState();
  if (s.live) DLZMOD_oscForget(s.live, a.ip);
  const r = DLZMOD_oscCommit({ devices: s.devices.filter((d) => d.ip !== a.ip) }, true);
  if (r === "saved") return "";
  return r ? "Removed, but the card could not save it:\nOSC is off after a restart."
    : "Removed now, but the card could not save it:\nit may be back after a restart.";
}

function DLZMOD_oscAnswer(a) {
  const s = DLZMOD_oscState();
  if (a.port !== 0 && !DLZMOD_oscPortOk(a.port)) return "A port is a number from 1024 to 65535.";
  const devices = s.devices.map((d) => (d.ip === a.ip ? { ip: d.ip, port: a.port } : d));
  if (!DLZMOD_oscCommit({ devices }, false)) return DLZMOD_OSC_UNSAVED;
  if (s.live) {
    DLZMOD_oscForget(s.live, a.ip);
    if (a.port && s.live.ready) devices.filter((d) => d.ip === a.ip).forEach((d) => DLZMOD_oscPeer(s.live, d, d.port));
  }
  return "";
}
