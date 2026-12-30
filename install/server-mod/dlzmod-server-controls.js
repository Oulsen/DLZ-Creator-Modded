// This part: Knobs / Faders (which level each control drives), the LEDs that follow them, Button
// Brightness, and the mod pages' knobs.
// Which level each channel knob (XS) or fader (full-size), and each knob next to the screen on the
// Overview, controls. faderlink sends a knob or fader move as the level key of the control's stock
// channel (its table, notes/components/faderlink.md "Faders"), over its socket.io connection; the
// screen talks over TCP :89. The knobs next to the screen are the app's (MainMixer's knob list,
// DLZMOD_ctlSideKnobs there): nothing to do here. dlzmod.controls (Settings, Knobs / Faders) holds the
// controls set elsewhere as "stock=level" pairs, e.g. "s=m,m=s", so a backup means the same on both
// models. Per model: every control's stock level (the channel knobs or faders first, then the knobs
// next to the screen: the phones, on the XS also 9/10 and 11/12), and the levels a control can take;
// a value that does not fit the model, or gives one level two controls, counts as stock. The app has
// the same tables (dlzmod.js DLZMOD_ctlControls, ...Channels, ...Knobs, ...Map; test-dlzmod.js checks
// they match on both models).

// Made on first use: a hook may run before this part's lines do (setDataKey, DLZMOD_ctlLeds). The
// last map DLZMOD_ctlMapOf worked out; per mod-page knob, where faderlink's copy stands ({at, was})
var DLZMOD_ctlMapLast;
var DLZMOD_knobCatchState;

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

// Stock refuses LR's solo ("not supported"): LR has none. Samples' mute is not in the list: the mod
// gives the pads a mute on the screen and the hub keeps it (patch.py), so a knob or fader on the pads
// mutes them as well. var, not const: setDataKey (DLZMOD_ctlLeds) may run before this file's
// lines do
var DLZMOD_CTL_NONE = ["m.solo"];
var DLZMOD_CTL_LED = ["mute", "solo", "colorhex"];
// the channel colours by their number (`<ch>.color`, 1-10), as the screen draws them. Stock keeps a
// colorhex only for the inputs, players and Samples; 9/10, 11/12 and LR have the number alone
var DLZMOD_CTL_COLORS = ["#ea1a5b", "#ee3524", "#f0582a", "#f9a42b", "#ffc909", "#9ccc56", "#85cca9", "#21baac",
  "#1ba9d5", "#a276b3"];
var DLZMOD_CTL_AUX = ["#ea1a5b", "#ffc909", "#85cca9", "#a276b3"];

// what a control's LED shows for its chosen channel: that channel's state (none: off; the colour from
// its number, else the grey of a channel without a colour). idle: a linked mic whose control does
// nothing (DLZMOD_linkIdle): its colour strip is dark, mute and solo still work and show
function DLZMOD_ctlLedOf(ch, what, get, idle) {
  if (idle && what === "colorhex") return "#000000";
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
    const { moved, back, olds } = DLZMOD_ctlRemapTake(msg, get, !!lite);
    for (const key of olds) if (!(key in back) && get(key) !== undefined) back[key] = get(key);
    for (const [key, value] of moved) msg[key] = value;
    DLZMOD_ctlFaderSend(back);
  } catch (e) {
    console.error("dlzmod: controls:", e.message);
  }
}

// takes the keys of moved channel knobs or faders out of msg: what goes to the chosen channels
// (moved), what faderlink gets back (back), and the stock channels' levels moved away from (olds)
function DLZMOD_ctlRemapTake(msg, get, lite) {
  const stock = DLZMOD_ctlStock(lite);
  const map = DLZMOD_ctlMap(get("dlzmod.controls"), lite);
  const moved = [], back = {}, olds = [];
  for (const key of Object.keys(msg)) {
    const m = /^(.+)\.(mix|mute|solo)$/.exec(key);
    const n = m ? stock.indexOf(m[1]) : -1;
    // a knob next to the screen on its own level sends that level's key too: not a channel knob's
    if (n < 0 || n >= DLZMOD_ctlKnobs(lite) || map[n] === stock[n]) continue;
    const to = map[n] + "." + m[2];
    if (DLZMOD_CTL_NONE.includes(to)) back[key] = DLZMOD_ctlLedOf(map[n], m[2], get);
    else moved.push([to, msg[key]]);
    if (m[2] === "mix") {
      back[to] = msg[key];
      olds.push(key);
    }
    delete msg[key];
  }
  return { moved, back, olds };
}

// faderlink's connection: the local socket.io one that sends btStatus, which faderlink does when the
// hub gives it settings.bt.enabled, right after it connects; dspserver has no such message
// (notes/components/faderlink.md). The LED keys go to it alone: to dspserver a mute is the sound.
var DLZMOD_ctlFader = null;

// faderlink's connection ending (it crashed, or was stopped) clears DLZMOD_ctlFader, or the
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
// fader; the last one kept (worked out once per choice, not for every message)
function DLZMOD_ctlMapOf(raw, lite) {
  const id = (lite ? "x:" : "f:") + String(raw || ""), c = DLZMOD_ctlMapLast;
  if (c && c.id === id) return c;
  const stock = DLZMOD_ctlStock(lite), map = DLZMOD_ctlMap(raw, lite);
  const moved = stock.slice(0, DLZMOD_ctlKnobs(lite)).some((s, n) => map[n] !== s);
  return (DLZMOD_ctlMapLast = { id, stock, map, moved });
}

// The LEDs under a control (mute, solo, colour) show its chosen channel: faderlink gets that channel's
// state under the control's stock keys, whenever either changes, after a change of dlzmod.controls
// (all of them; back to stock: the stock values again), and when faderlink (re)connects. Called with
// every message stock sends out, inside stock's own paths (setDataKey): an error of ours is caught.
// A faderlink that restarts sends btStatus again and takes the place of the old connection. With no
// channel knob or fader moved, an ordinary message's keys are not looked at.
function DLZMOD_ctlLeds(msg, conn, get = globalThis.getDataKey, lite = globalThis.isDLZLite) {
  try {
    // DLZMOD_CTL_LED still undefined: setDataKey ran before this file's lines did; nothing set yet
    if (!msg || typeof msg !== "object" || !DLZMOD_CTL_LED) return;
    const out = DLZMOD_ctlLedsOut(msg, conn, get, !!lite);
    // asleep, the LEDs stay dark (waking sends them all, as the controls show them)
    if (out && !DLZMOD_sleepState().on) DLZMOD_ctlFaderSend(out);
  } catch (e) {
    console.error("dlzmod: controls:", e.message);
  } finally {
    DLZMOD_buttonOut(msg, conn, get);
    // asleep, what lights an LED goes dark again after it
    DLZMOD_sleepOut(msg, get, lite);
    DLZMOD_oscOut(msg);
  }
}

// the LED keys faderlink gets for msg under the controls' stock keys, or null for none; takes
// faderlink's connection when it (re)connects
function DLZMOD_ctlLedsOut(msg, conn, get, lite) {
  const fader = "btStatus" in msg && DLZMOD_ctlLocalSio(conn);
  // a change of the choice or of a link: every control (back to stock too); faderlink (re)connected:
  // the moved ones and a linked mic's idle one
  const all = "dlzmod.controls" in msg || "dlzmod.link.0" in msg || "dlzmod.link.1" in msg;
  if (!fader && !all && !DLZMOD_ctlFader) return null;
  const { stock, map, moved } = DLZMOD_ctlMapOf(get("dlzmod.controls"), lite);
  const linked = DLZMOD_linkAny(get);
  if (!fader && !all && (!(moved || linked) || !Object.keys(msg).some((k) => /\.(mute|solo|colorhex|color)$/.test(k)))) return null;
  if (fader) DLZMOD_ctlFader = conn;
  if (!DLZMOD_ctlFader) return null;
  const out = {};
  stock.slice(0, DLZMOD_ctlKnobs(lite)).forEach((s, n) => {
    const idle = linked && DLZMOD_linkIdle(map[n], get, lite);
    if (!all && map[n] === s && !idle) return;
    for (const what of DLZMOD_CTL_LED) {
      const own = (c) => c + "." + what in msg || (what === "colorhex" && c + ".color" in msg);
      if (all || fader || own(s) || own(map[n])) out[s + "." + what] = DLZMOD_ctlLedOf(map[n], what, get, idle);
    }
  });
  return out;
}

// Button Brightness: Home, REC and AUTOMIX follow settings.brightness.button, which stock never
// changes (0.7: 88 %) and has no slider for. The GD32 turns it into 0.6 + 0.4 × value, clamped to
// 0..1, and below -1.5 into off (notes/components/faderlink.md), so -1.5 + 2.5 × v gives v × 100 %:
// dlzmod.button (0..1, the screen's slider) is the LEDs' own level, 0 off. Sent to faderlink alone,
// never into the state's settings.brightness.button: an older mod or stock, with no slider to undo
// it, finds stock's 0.7 there. Sent when faderlink (re)connects (after the hub's own value), when
// dlzmod.button changes and when anything sets the stock key; asleep, waking sends it.
// The one key sets all three, REC's red and AUTOMIX's colour too [device, XS]: while recording or
// AUTOMIX is on (DLZMOD_BUTTON_ACTIVE), at least stock's level, so a dark slider never hides them; Home
// rises with them (no key tells it apart). AUTOMIX on is amix (the window's toggle); hw_amix is only its
// window being open [device, XS]: not counted. Asleep: off, but for a recording's light (DLZMOD_SLEEP_LIGHTS).
var DLZMOD_BUTTON_DEFAULT = 0.88;
var DLZMOD_BUTTON_ACTIVE = ["hw_rec", "amix"];

function DLZMOD_buttonLevel(v) {
  const x = typeof v === "number" && isFinite(v) ? Math.min(1, Math.max(0, v)) : DLZMOD_BUTTON_DEFAULT;
  return x <= 0 ? DLZMOD_SLEEP_OFF : Math.round((2.5 * x - 1.5) * 1000) / 1000;
}

// what faderlink gets now: the owner's level, at least stock's while REC or AUTOMIX is on; asleep, sleep's
function DLZMOD_buttonNow(get, asleep) {
  if (asleep) return DLZMOD_sleepRecLight(get)["settings.brightness.button"] || DLZMOD_SLEEP_OFF;
  const level = DLZMOD_buttonLevel(get("dlzmod.button"));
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

// The mod pages' knobs: a knob only drives keys in faderlink's own table, so a mod page points knob N at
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
  const s = (DLZMOD_knobCatchState = DLZMOD_knobCatchState || DLZMOD_KNOB_KEYS.map(() => ({ at: 0.5, was: null })));
  const taken = /^K\.([0-3])\.key$/.exec(key);
  if (taken) return DLZMOD_knobTaken(s, +taken[1], key, value, get, set);
  const n = DLZMOD_KNOB_KEYS.indexOf(key);
  if (n < 0 || !(hub && hub.send && hub.send.dlzmodLocal === true) || !Number.isFinite(value)) return false;
  if (get("K." + n + ".key") !== key) return false;
  return DLZMOD_knobTurn(s, n, key, value, hub, set);
}

// a mod page takes knob n (K.n.key set to its key): faderlink's copy starts in the middle
function DLZMOD_knobTaken(s, n, key, value, get, set) {
  if (value === DLZMOD_KNOB_KEYS[n] && get(key) !== value) {
    s[n] = { at: 0.5, was: null };
    set(value, 0.5);
  }
  return false;
}

// knob n turned: the steps go to the screens; faderlink's copy goes back to the middle before an end
function DLZMOD_knobTurn(s, n, key, value, hub, set) {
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

