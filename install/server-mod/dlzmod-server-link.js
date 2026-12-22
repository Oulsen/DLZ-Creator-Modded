// This part: Link, two mics as one stereo pair (mics 1+2; on the full-size also 3+4).
// dlzmod.link.<n> = 1 (n: 0 for mics 1+2, 1 for 3+4) makes the pair's level, mute and solo one: every
// data message that sets one of them on one mic gets the other mic's key added before stock stores and
// relays it, so the state, dspserver, the LEDs and every screen see two ordinary changes and the audio
// graph needs none. Gain, EQ, dynamics, pan and the sends stay per mic. Not named under i.N.: a
// channel preset holds all of a channel's own keys and would link whatever mic it is loaded on.

// when the screens last heard that a linked mic's idle knob or fader turned (DLZMOD_linkTell)
var DLZMOD_linkTold;

function DLZMOD_linkPairs(lite) {
  return lite ? [["i.0", "i.1"]] : [["i.0", "i.1"], ["i.2", "i.3"]];
}

// both pairs off in Mackie's defaults (patch.py, both copies, next to a mic's own keys and not to the
// global settings): in the state from the start, saved in snapshots, off after a factory reset
function DLZMOD_linkDefaults(data) {
  data["dlzmod.link.0"] = 0;
  data["dlzmod.link.1"] = 0;
}

// Called with every data message before stock's loop over its keys (after DLZMOD_ctlRemap, so a knob or
// fader set to another channel already carries that channel's key). The sender does not get its own
// message back, so what was added goes to it separately; faderlink has no use for a level.
function DLZMOD_linkMirror(msg, conn, get = globalThis.getDataKey, lite = globalThis.isDLZLite) {
  try {
    if (!msg || typeof msg !== "object") return;
    const knob = DLZMOD_ctlLocalSio(conn);
    const added = {};
    DLZMOD_linkPairs(lite).forEach(([a, b], n) => {
      const key = "dlzmod.link." + n, was = !!get(key);
      if (!(key in msg ? msg[key] : was)) return;
      if (!was) Object.assign(added, DLZMOD_linkStart(msg, a, b, get));
      else Object.assign(added, DLZMOD_linkFollow(msg, a, b, knob && DLZMOD_linkLeads(a, get, lite) ? n : -1, conn, get));
    });
    Object.assign(msg, added);
    if (knob && conn === DLZMOD_ctlFader) for (const k of Object.keys(added)) if (k.endsWith(".mix")) delete added[k];
    if (Object.keys(added).length) DLZMOD_linkBack(conn, added);
  } catch (e) {
    console.error("dlzmod: link:", e.message);
  }
}

// whether any pair is linked: the short way out for the LEDs, which look at every message
function DLZMOD_linkAny(get) {
  return !!(get("dlzmod.link.0") || get("dlzmod.link.1"));
}

// whether ch is the second mic of a linked pair whose first mic has a knob or fader: the one under ch does
// nothing then, and its colour strip is dark (DLZMOD_ctlLedOf)
function DLZMOD_linkIdle(ch, get, lite) {
  return DLZMOD_linkPairs(lite).some(([a, b], n) => b === ch && !!get("dlzmod.link." + n) && DLZMOD_linkLeads(a, get, lite));
}

// whether a knob or fader has the pair's first mic: then the second mic's own does nothing. Without
// one (Knobs / Faders gave it to another channel) the second mic's moves the pair, or nothing would
function DLZMOD_linkLeads(a, get, lite) {
  return DLZMOD_ctlMapOf(get("dlzmod.controls"), !!lite).map.includes(a);
}

// the pair is linked now: the second mic takes the first one's level; a mute or solo on either is on
// both, so linking never opens a muted mic. A mute that a pad holds (stock's .lock) is left to the pad:
// sent on as a press, it would outlast the pad on the other mic. Returns the keys to add
function DLZMOD_linkStart(msg, a, b, get) {
  const now = (k) => (k in msg ? msg[k] : get(k));
  const add = {};
  if (now(a + ".mix") !== undefined) add[b + ".mix"] = now(a + ".mix");
  const held = get(a + ".lock") || get(b + ".lock");
  for (const what of held ? [".solo"] : [".mute", ".solo"]) {
    const on = now(a + what) || now(b + what) ? 1 : 0;
    // only a changed one: stock counts a mute message as a press of the button (la(), Wt.buttons)
    for (const c of [a, b]) if ((now(c + what) ? 1 : 0) !== on) add[c + what] = on;
  }
  return add;
}

// a change on one mic of a linked pair: the same for the other (both in one message: the first mic's
// counts). idle: the pair's number when the second mic's knob or fader has nothing to do, else -1; its
// level is then taken out of msg. Returns the keys to add
function DLZMOD_linkFollow(msg, a, b, idle, conn, get) {
  const add = DLZMOD_linkMute(msg, a, b, conn, get);
  for (const what of [".mix", ".solo"]) {
    if (a + what in msg) add[b + what] = msg[a + what];
    else if (b + what in msg) {
      if (what === ".mix" && idle >= 0) {
        delete msg[b + what];
        DLZMOD_linkTell(conn, idle);
      } else add[a + what] = msg[b + what];
    }
  }
  return add;
}

// A mute on a linked pair: only to a mic it changes. Stock counts every mute message as a press of that
// mic's button, whatever its value (la(), Wt.buttons), and a Mute pad goes by that count: one press too
// many, and a later pad leaves the mic open. So a mute the mic already has is taken out of msg, and the
// sender gets it back alone, for its LED. Returns the keys to add
function DLZMOD_linkMute(msg, a, b, conn, get) {
  const keys = [a + ".mute", b + ".mute"], add = {}, same = {};
  const from = keys.find((k) => k in msg);
  if (!from) return add;
  const value = msg[from], on = value ? 1 : 0;
  for (const k of keys) {
    if ((get(k) ? 1 : 0) !== on) {
      if (k !== from) add[k] = value;
    } else if (k in msg) {
      same[k] = on;
      delete msg[k];
    }
  }
  if (Object.keys(same).length) DLZMOD_linkBack(conn, same);
  return add;
}

// the screens light up the pair's link icon: at most four times a second, a turn is many messages
function DLZMOD_linkTell(conn, pair, now = DLZMOD_monoNow) {
  const t = now();
  if (DLZMOD_linkTold !== undefined && t - DLZMOD_linkTold < 250) return;
  DLZMOD_linkTold = t;
  conn.broadcast("message", { cmd: "DLZMOD_LINK", id: 0, data: { pair } });
}

// to the sender, after stock's own answers to the same message
function DLZMOD_linkBack(conn, keys) {
  if (!conn || typeof conn.send !== "function") return;
  setImmediate(() => {
    try {
      conn.send(keys);
    } catch (e) {
      console.error("dlzmod: link:", e.message);
    }
  });
}

// A pad's Mute action on one mic of a linked pair mutes both. sources: the pad's list, one digit per
// channel (stock's order: the mics are 1 to 4 on both models). Stock keeps the list it muted for the
// release, so the added mic is released with it, also when the pair is unlinked meanwhile.
function DLZMOD_linkPadMute(sources, get = globalThis.getDataKey, lite = globalThis.isDLZLite) {
  if (typeof sources !== "string") return sources;
  let out = sources;
  DLZMOD_linkPairs(lite).forEach((pair, n) => {
    const a = String(2 * n + 1), b = String(2 * n + 2);
    if (!get("dlzmod.link." + n) || out.includes(a) === out.includes(b)) return;
    out += out.includes(a) ? b : a;
  });
  return out;
}

// A snapshot from before the link (found by the mic's +48V key) means not linked. Snapshots hold no
// levels, so one that links the pair gives the second mic the first one's level of now.
function DLZMOD_linkSnap(snap, get = globalThis.getDataKey, lite = globalThis.isDLZLite) {
  DLZMOD_linkPairs(lite).forEach(([a, b], n) => {
    const key = "dlzmod.link." + n;
    if (!(key in snap) && a + ".phantom" in snap) snap[key] = 0;
    if (snap[key] && get(a + ".mix") !== undefined) snap[b + ".mix"] = get(a + ".mix");
  });
}
