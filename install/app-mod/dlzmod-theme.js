// The owner's own colours on top of the theme (#21): the background, and an accent colour for the
// faders' knobs, the meters and what is shown selected (tabs, the channel; on the Mod page
// DLZMOD_accent). Index 0 keeps the theme's; the rest are what dlzmod.bgColor / dlzmod.faderColor save, so
// only ever add to the end. All dark backgrounds: the text stays white or Mackie's light grey.
// "Tinted" (no colour here): a dark shade of the accent (DLZMOD_look).
function DLZMOD_bgColors() {
  return [null, ["Tinted", null]];
}

// Mackie's own channel colours (Color.channel), so they sit with the strips' colours as one family;
// lighter with High contrast. Green is the default's already. Red a calmer red than Mackie's clip red
function DLZMOD_faderColors() {
  return [null, ["White", "#f9f9f9", "#ffffff"], ["Yellow", "#ffc909", "#ffd633"], ["Orange", "#f9a42b", "#ffb84d"],
    ["Red", "#e0533f", "#f0705c"], ["Teal", "#21baac", "#40d6c8"], ["Blue", "#1ba9d5", "#45c3ee"],
    ["Purple", "#a276b3", "#bc95cc"]];
}

// Mackie's greys under a tinted background, as palette keys and as colours written into the code:
// buttons, panels, meter tracks, the tab bars (DLZMOD_tint)
function DLZMOD_surfaceKeys() {
  return ["buttonBg", "buttonBgPopup", "buttonBgDark", "menuBg", "bankButtons", "knobOff", "panelValueBg", "vuBg",
    "vuBgEdit", "bgPopup", "stripBorder", "bgSeparator", "subNavButtonSeparator"];
}

function DLZMOD_surfaceLiterals() {
  return ["#303030", "#393939", "#404040", "#252525", "#202020", "#222222", "#333333", "#2a2a2a", "#3a3a3a"];
}

// a grey (#rrggbb, r = g = b) moved toward the hue of a dark background: its tint, a little
// stronger, so the step stays visible on the lighter greys. Anything else: null
function DLZMOD_tint(grey, bg) {
  const rgb = (c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) && [1, 3, 5].map((i) => parseInt(c.substr(i, 2), 16));
  const g = rgb(grey), b = rgb(bg);
  if (!g || !b || g[0] !== g[1] || g[1] !== g[2]) return null;
  const avg = (b[0] + b[1] + b[2]) / 3;
  return "#" + g.map((v, i) => Math.max(0, Math.min(255, Math.round(v + (b[i] - avg) * 1.6)))
    .toString(16).padStart(2, "0")).join("");
}

// a colour at strength a over another (#rrggbb both)
function DLZMOD_mix(hex, under, a) {
  const mix = (i) => {
    const b = parseInt(under.substr(i, 2), 16);
    return Math.round(b + (parseInt(hex.substr(i, 2), 16) - b) * a).toString(16).padStart(2, "0");
  };
  return "#" + mix(1) + mix(3) + mix(5);
}

// a swatch's colour in a theme: the lighter one with High contrast
function DLZMOD_faderTone(c, themeId) {
  return c && (themeId === 1 ? c[2] : c[1]);
}

// the theme with the owner's colours put in: the palette keys and drawn colours they replace
function DLZMOD_look(sel = DLZMOD_lookSel()) {
  const th = DLZMOD_theme(sel.theme);
  const base = DLZMOD_applyTheme.stock || Color;
  const colors = Object.assign({}, th.colors), literals = Object.assign({}, th.literals);
  const fader = DLZMOD_faderColors()[sel.fader];
  const tone = DLZMOD_faderTone(fader, th.id);
  let bg = DLZMOD_bgColors()[sel.bg];
  if (bg && !bg[1]) bg = [bg[0], DLZMOD_mix(tone || colors.main || base.main || "#9CCC56", "#000000", 0.1)];
  if (bg) {
    for (const k of ["bg", "bgOld", "bgDark", "bgDark2", "bgList", "stripBg", "stripNameBg", "subNavButtonBg"]) colors[k] = bg[1];
    // the stereo strips' and LR's own darker panels
    for (const k of ["#1a1a1a", "#171e0d", "#191919"]) literals[k] = bg[1];
    // the greys on it in the same hue (a neutral background leaves them as they are)
    for (const k of DLZMOD_surfaceKeys()) {
      const v = DLZMOD_tint(colors[k] || base[k], bg[1]);
      if (v && v !== (colors[k] || base[k]).toLowerCase()) colors[k] = v;
    }
    for (const k of DLZMOD_surfaceLiterals()) {
      const v = DLZMOD_tint(literals[k] || k, bg[1]);
      if (v && v !== (literals[k] || k).toLowerCase()) literals[k] = v;
    }
  }
  let outline = th.outline;
  if (fader) {
    const c = tone, g = colors.vuGrad || base.vuGrad;
    colors.green = colors.vuPeak = c;
    // the warning colours at the top of the meter stay
    colors.vuGrad = g.map(([at, col]) => [at, at < 0.8 ? c : col]);
    for (const k of ["main", "menuBgActive", "subNavButtonBgActive", "bankButtonsActive", "stripNameBgSelected"]) colors[k] = c;
    if (outline) outline = [outline[0], c];
    // panel edges and the lines between areas a soft shade of it (stronger with High contrast)
    const soft = DLZMOD_mix(c, colors.bg || base.bg || "#000000", th.id === 1 ? 0.6 : 0.35);
    for (const k of ["stripBorder", "bgSeparator", "graphBorders"]) colors[k] = soft;
  }
  return { id: th.id, colors, literals, outline, bg: bg && bg[1], fader: fader ? tone : null };
}

// Themes (#21): each changes only the colours of Mackie's palette (Color) it names, the rest stays
// Mackie's. `literals`: colours written into Mackie's code (and ours) outside the palette, swapped
// where every colour is set for drawing (DLZMOD_drawColor); the FX pages' light panels keep theirs
// (#333, #cccccc, #eee, #232323: not listed). `outline`: Mackie's buttons get its border (white, the
// selected one yellow). The id is what dlzmod.theme saves: never reuse one. Pad and knob LEDs are
// not themed (DLZMOD_ledColor).
function DLZMOD_themes() {
  const white = "#ffffff", line = "#8a8a8a", track = "#707070", yellow = "#ffcc00";
  return [
    { id: 0, name: "Normal", colors: {}, literals: {} },
    { id: 1, name: "High", outline: ["#b0b0b0", yellow], literals: {
      // grey text and marks white
      "#888888": white, "#888": white, "#8c8c8c": white, "#999999": white, "#aaaaaa": white, "#bbb": white,
      "#c8c8c8": white, "#d0d0d0": white, "#efefef": white, "#464646": "#bdbdbd",
      // tracks, marks, disabled icons and the pads' dots a light grey; lines lighter
      "#303030": track, "#393939": track, "#404040": track, "#666666": line, "#363635": line,
      // dark panels black; knobs black in a light ring
      "#1a1a1a": "#000000", "#171e0d": "#000000", "#191919": "#000000", "#181818": "#1e1e1e",
      "#111": "#000000", "#090909": "#bdbdbd",
      // the little arrows on lists and the side panel
      "rgba(255,255,255,0.16)": "rgba(255,255,255,0.7)", "rgba(255,255,255,0.30)": "rgba(255,255,255,0.85)",
      "rgba(255,255,255,0.33)": "rgba(255,255,255,0.85)",
    }, colors: {
      // black behind everything, white text, light lines between areas
      bg: "#000000", bgOld: "#000000", bgDark: "#000000", bgDark2: "#000000", bgList: "#000000",
      bgPopup: "#111111", stripBg: "#000000", stripNameBg: "#000000", subNavButtonBg: "#000000",
      white: white, text: white, gray: "#f2f2f2", gray69: "#bdbdbd", stripNameText: white, menuText: white,
      editPageLabels: white, subNavButtonText: white, buttonTextPopup: white, panelText: white, graphMarks: white,
      white15: "rgba(255,255,255,0.4)", white30: "rgba(255,255,255,0.55)", white60: "rgba(255,255,255,0.8)",
      bgSeparator: line, stripBorder: line, graphBorders: line, subNavButtonSeparator: line, menuSeparator: line,
      // buttons a clear step above the black, selected in the mod's yellow (black text on it)
      buttonBg: "#3a3a3a", buttonBgPopup: "#3a3a3a", buttonBgDark: "#2a2a2a", menuBg: "#3a3a3a",
      bankButtons: "#3a3a3a", knobOff: "#4a4a4a", panelValueBg: "#2a2a2a", vuBg: "#2a2a2a", vuBgEdit: "#2a2a2a",
      main: yellow, menuBgActive: yellow, subNavButtonBgActive: yellow, bankButtonsActive: yellow,
      stripNameBgSelected: yellow,
      // meters and warnings: Mackie's colours, a little lighter
      green: "#a6f04d", vuPeak: "#a6f04d", red: "#ff4a3d", clip: "#ff4a3d", yellow: "#ffde2e",
      confirm: "#3d7a2e", deny: "#b3261e",
      vuGrad: [[0, "#a6f04d"], [0.35, "#a6f04d"], [0.6, "#a6f04d"], [0.85, "#ffde2e"], [0.9, "#ffde2e"], [0.95, "#ff4a3d"]],
    } },
  ];
}

function DLZMOD_theme(id = Data.data["dlzmod.theme"] ?? 0) {
  return DLZMOD_themes().find((t) => t.id === id) || DLZMOD_themes()[0];
}

// the saved theme and own colours
function DLZMOD_lookSel() {
  return { theme: Data.data["dlzmod.theme"] ?? 0, bg: Data.data["dlzmod.bgColor"] ?? 0,
    fader: Data.data["dlzmod.faderColor"] ?? 0 };
}

// Before startGUI builds the pages (patch.py). Widgets copy their colours when they are made, so a
// look cannot be set by changing the palette afterwards. Instead, once, every palette colour a look
// may change gets a value of its own (DLZMOD_tokens), and where a colour is set for drawing
// (DLZMOD_drawColor) that value becomes the chosen look's colour, or Mackie's: a change of look only
// rebuilds that table and repaints the screen (DLZMOD_themeChanged), no restart.
// A theme that fails is no reason for a screen that does not start: Mackie's look, as a stock start.
function DLZMOD_applyTheme() {
  const f = DLZMOD_applyTheme;
  try {
    if (!f.slots) DLZMOD_tokens();
    DLZMOD_setLook();
  } catch (e) {
    console.log("dlzmod: theme not set: " + e);
    DLZMOD_stockLook();
  }
}

// every look there is: the palette colours any of them changes, the colours written into the code
function DLZMOD_allLooks() {
  const looks = [];
  for (const th of DLZMOD_themes()) {
    for (let bg = 0; bg < DLZMOD_bgColors().length; bg++) {
      for (let fader = 0; fader < DLZMOD_faderColors().length; fader++) looks.push(DLZMOD_look({ theme: th.id, bg, fader }));
    }
  }
  return looks;
}

// a colour one step further in blue (#rrggbb or rgba(r,g,b,a)), d steps; anything else: null
function DLZMOD_nudge(c, d) {
  let m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) {
    const b = parseInt(m[1].substr(4, 2), 16) + d;
    return b < 0 || b > 255 ? null : "#" + m[1].substr(0, 4).toLowerCase() + b.toString(16).padStart(2, "0");
  }
  m = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(c.replace(/\s/g, ""));
  if (!m) return null;
  const b = +m[3] + d;
  return b < 0 || b > 255 ? null : `rgba(${m[1]},${m[2]},${b},${m[4]})`;
}

// The palette's own values for the colours a look may change, the mod's accent and the Overview's
// background (Mackie writes Color.black there, which also colours text). Each: Mackie's colour moved
// in blue until it is no colour of the palette, of a theme's written into the code or of another
// such value, so on screen it is one step from Mackie's at most and always told apart. Built on a
// copy and put in at the end: nothing half done. The knob rings' colours (K.N.color, sent to the
// fader board) are palette values: they go out as Mackie's colour (DLZMOD_ledColor). Mackie's
// colour lists (channels, auxes, samples) are never themed and stay as they are.
function DLZMOD_tokens() {
  const f = DLZMOD_applyTheme;
  if (!f.stock) f.stock = JSON.parse(JSON.stringify(Color));
  const stock = f.stock, looks = DLZMOD_allLooks();
  const taken = new Set();
  const add = (v) => typeof v === "string" && taken.add(v.toLowerCase().replace(/\s/g, ""));
  for (const v of Object.values(stock)) add(v);
  for (const l of looks) Object.keys(l.literals).forEach(add);
  const own = (c) => {
    for (let i = 1; i < 512; i++) {
      const t = DLZMOD_nudge(c, i % 2 ? (i + 1) / 2 : -i / 2);
      if (t && !taken.has(t)) return taken.add(t), t;
    }
    return null;
  };
  const keys = new Set();
  for (const l of looks) Object.keys(l.colors).forEach((k) => keys.add(k));
  const next = {}, slots = [], back = {};
  for (const k of keys) {
    const v = stock[k], t = typeof v === "string" ? own(v) : null;
    if (!t) continue;   // vuGrad: put in place by DLZMOD_setLook; "transparent"
    next[k] = t;
    back[t] = v;
    slots.push([t, (l) => l.colors[k] ?? v]);
  }
  // what Mackie derives from the palette right after it
  const rgba = Util.hex2rgba;
  if (next.main) {
    for (const p of [75, 50, 30, 10]) {
      next["main" + p] = rgba(next.main, p / 100);
      slots.push([next["main" + p], (l) => rgba(l.colors.main ?? stock.main, p / 100)]);
    }
  }
  const accent = own(DLZMOD_yellow()), ovBg = own(stock.black || "#000000");
  slots.push([accent, (l) => l.fader || DLZMOD_yellow()], [ovBg, (l) => l.bg || stock.black || "#000000"]);
  Object.assign(Color, next);
  Object.assign(f, { slots, back, accent, ovBg, taken, slotOf: new Map(slots), sums: 0 });
  // Mackie's colour sums (DLZMOD_sum): some are worked out once, when a page is built
  for (const fn of ["hex2rgba", "brighter"]) {
    const sum = Util[fn];
    if (typeof sum === "function") Util[fn] = function (c, ...rest) {
      return DLZMOD_sum(sum, this, c, rest);
    };
  }
  const set = Data.set;
  Data.set = function (k, v, ...rest) {
    if (typeof k === "string" && k[0] === "K" && /^K\.\d+\.color$/.test(k)) v = DLZMOD_ledColor(v);
    return set.call(this, k, v, ...rest);
  };
  // in a browser Mackie draws on the canvas itself; the mixer's screen gets the drawing through
  // wrapObject's setters (patch.py)
  if (typeof CanvasRenderingContext2D !== "undefined" && !(typeof $CFG !== "undefined" && $CFG.ctxPipeline)) {
    const P = CanvasRenderingContext2D.prototype;
    for (const prop of ["fillStyle", "strokeStyle"]) {
      const d = Object.getOwnPropertyDescriptor(P, prop);
      if (d && d.set) Object.defineProperty(P, prop, { configurable: true, get: d.get,
        set(v) { d.set.call(this, DLZMOD_drawColor(prop, v)); } });
    }
  }
}

// Util.hex2rgba / Util.brighter of a palette value (DLZMOD_tokens): the sum of the value itself, as
// unique as it, and the table turns it into the same sum of the look's colour, so a colour Mackie
// works out when a page is built (a list's selection colour from Color.main) follows a change too.
// At most 256 such sums (Mackie also sums while drawing, with changing strengths): after that, and
// for any other colour, the sum of the colour on screen
function DLZMOD_sum(sum, self, c, rest) {
  const f = DLZMOD_applyTheme, of = f.slotOf && typeof c === "string" && f.slotOf.get(c);
  const onScreen = () => sum.call(self, DLZMOD_drawColor("fillStyle", c), ...rest);
  if (!of) return onScreen();
  const t = sum.call(self, c, ...rest);
  if (f.slotOf.has(t)) return t;
  if (typeof t !== "string" || f.taken.has(t.toLowerCase().replace(/\s/g, "")) || f.sums >= 256) return onScreen();
  const colour = (l) => sum.call(self, of(l), ...rest);
  f.sums++;
  f.taken.add(t.toLowerCase().replace(/\s/g, ""));
  f.slotOf.set(t, colour);
  f.slots.push([t, colour]);
  if (Object.prototype.hasOwnProperty.call(f.back, c)) f.back[t] = sum.call(self, f.back[c], ...rest);
  if (DLZMOD_drawColor.map) DLZMOD_drawColor.map[t] = colour(f.look || { colors: {} });
  return t;
}

// the saved look on screen: the table from the palette's values to its colours, its outline, the
// meters' colour stops (in place: the meters keep the palette's list and look for it, DLZMOD_vuPaint)
function DLZMOD_setLook() {
  const f = DLZMOD_applyTheme, look = DLZMOD_look();
  const map = {};
  for (const [t, colour] of f.slots || []) map[t] = colour(look);
  // Mackie writes some in capitals ("#AAAAAA"): both spellings
  for (const [k, v] of Object.entries(look.literals)) map[k] = map[k.toUpperCase()] = v;
  const g = Color.vuGrad, stops = look.colors.vuGrad || f.stock.vuGrad;
  if (Array.isArray(g) && Array.isArray(stops)) g.splice(0, g.length, ...JSON.parse(JSON.stringify(stops)));
  f.id = look.id;
  f.look = look;
  DLZMOD_drawColor.map = map;
  DLZMOD_outline.colors = look.outline || null;
}

// Mackie's look: each palette value drawn as Mackie's colour, no outline
function DLZMOD_stockLook() {
  const f = DLZMOD_applyTheme;
  f.look = null;
  f.id = 0;
  const map = {};
  for (const [t, colour] of f.slots || []) map[t] = colour({ colors: {} });
  DLZMOD_drawColor.map = f.slots ? map : null;
  DLZMOD_outline.colors = null;
  const g = typeof Color !== "undefined" && Color.vuGrad, stops = f.stock && f.stock.vuGrad;
  if (Array.isArray(g) && Array.isArray(stops)) g.splice(0, g.length, ...JSON.parse(JSON.stringify(stops)));
}

// the palette colour a value stands for, as Mackie has it (the knob rings, DLZMOD_tokens)
function DLZMOD_ledColor(v) {
  const back = DLZMOD_applyTheme.back || {};
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(back, v) ? back[v] : v;
}

// the Overview's own colours where Mackie writes them into the code (patch.py): its background
// (Color.black, which also colours text on light buttons: its own value, DLZMOD_tokens) and the
// faders' knobs (drawn each time)
function DLZMOD_ovColor(role, c) {
  const f = DLZMOD_applyTheme;
  if (role === "bg") return f.ovBg || c;
  return (f.look && f.look[role]) || c;
}

// a strip fader's knob: the owner's fader colour where Mackie's is white (an aux mix's own colour stays)
function DLZMOD_knobColor(c) {
  return !c || c === Color.white ? DLZMOD_ovColor("fader", Color.white) : c;
}

// a colour set for drawing (fillStyle, strokeStyle) as the look on screen has it
function DLZMOD_drawColor(prop, v) {
  const lit = DLZMOD_drawColor.map;
  if (!lit || typeof v !== "string" || (prop !== "fillStyle" && prop !== "strokeStyle")) return v;
  return Object.prototype.hasOwnProperty.call(lit, v) ? lit[v] : v;
}

// Button.paintBody (patch.py): with a theme's outline, a filled button without a border of its own
// gets one (Mackie's border: off colour, on colour); another look takes it off again
function DLZMOD_outline(b) {
  const c = DLZMOD_outline.colors;
  if (b.dlzmodOutline) {
    if (c) {
      b.borderColors = c;
      return;
    }
    b.border = b.dlzmodOutline.border;
    b.borderColors = b.dlzmodOutline.colors;
    b.dlzmodOutline = null;
    return;
  }
  if (!c || b.border || b.bodyStyle !== "custom" || b.img0) return;
  const fill = b.colors && b.colors[0];
  if (!fill || fill === "transparent" || fill === Color.transparent) return;
  b.dlzmodOutline = { border: b.border, colors: b.borderColors };
  b.border = 2;
  b.borderColors = c;
}

// dlzmod.theme or an own colour changed (on this screen, or on the mixer's while this is a browser):
// the whole screen in the new colours, at once
function DLZMOD_themeChanged() {
  if (!DLZMOD_applyTheme.slots) return;   // before the start set its look: that start takes it
  try {
    DLZMOD_setLook();
  } catch (e) {
    console.log("dlzmod: theme not set: " + e);
    DLZMOD_stockLook();
  }
  if (typeof app !== "undefined" && app && app.update) app.update();
}

// "Meter marks" (Mod page): the mod's yellow and red zones, dB tick marks and the dB numbers beside
// LR; off = Mackie's plain meters. The meters repaint on every VU message; the LR fader, which draws
// the numbers, is repainted on a change.
function DLZMOD_meterMarks() {
  return (Data.data["dlzmod.meterMarks"] ?? 0) !== 0;
}

function DLZMOD_applyMeterMarks() {
  const lr = typeof VU_STRUCT !== "undefined" && VU_STRUCT.m && VU_STRUCT.m.strips && VU_STRUCT.m.strips[0];
  if (lr && lr.sl) lr.sl.update();
}

// "Both": the "before the fader" bar's look (Mod page): colour green or grey, strong or soft over the
// meter background. Green is the strip's own Color.green (a theme's or the owner's fader colour, #21).
// Strengths per colour, compared in the
// sandbox: green still shows on the empty track at 15 % and blurs into the bright bar above 50 %;
// grey vanishes into the track below 25 % and stays apart from the green bar at 60 %.
function DLZMOD_preColor() {
  const green = DLZMOD_lookColor("green", "#9CCC56");
  return [green, "#D0D0D0"][Data.data["dlzmod.preColor"] | 0] || green;
}

// a palette colour of the look on screen (a #rrggbb), else Mackie's
function DLZMOD_lookColor(k, c) {
  const look = DLZMOD_applyTheme.look;
  const v = look && look.colors[k];
  return typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : c;
}

function DLZMOD_preAlpha() {
  const grey = (Data.data["dlzmod.preColor"] | 0) === 1;
  return (Data.data["dlzmod.preLevel"] | 0) === 1 ? (grey ? 0.25 : 0.15) : (grey ? 0.6 : 0.5);
}

// Meters. The hub sends every pickup of a strip in each VU message; Mackie's strip meters show
// "post" (after the fader) and their second value is "pre" (before the gain), unused: the strips have
// no havePre. "dlzmod.meterMode" (Mod page): 0 = Mackie; 1 = Both: Mackie's own dim second bar
// (havePre) behind, fed with "gain" (after the gain, before the fader), the clip block also follows
// it (clipping is about the input); 2 = only before the fader. Strips without a gain pickup stay as
// Mackie, except the main meter: its "post" is taken before the master fader (mixergraph), so
// Mackie's bar and Before fader already show that level, and Both computes the bright bar behind the
// fader the way Mackie's own aux meters do (modVuByDb with the fader in dB, 0 when muted); as Mackie
// until the fader's position is known (VtoMix(undefined) is NaN).
// Replaces m.setValue(post, pre) in parseVuData (patched), for vu and vu2; strip = parseVuData's e.
// An error here (every VU message would repeat it) falls back to Mackie's own call, logged once.
function DLZMOD_vuSet(m, gain, idx, post, pre, strip) {
  try {
    DLZMOD_vuSetMod(m, gain, idx, post, pre, strip);
  } catch (e) {
    DLZMOD_vuFailed("meter levels", e);
    m.setValue(post, pre);
  }
}

// one log line per kind of failure, not one per VU message
function DLZMOD_vuFailed(what, e) {
  const seen = DLZMOD_vuFailed.seen || (DLZMOD_vuFailed.seen = {});
  if (seen[what]) return;
  seen[what] = true;
  console.log("dlzmod: " + what + ": " + e);
}

function DLZMOD_vuSetMod(m, gain, idx, post, pre, strip) {
  const mode = DLZMOD_meterModeNow();
  let g = gain && idx < gain.length ? deconvertVU(gain.charCodeAt(idx) || 0) : null;
  const mix = g === null && mode === 1 && strip && strip.type === E_CH_TYPE.MASTER ? strip.getValue("mix") : null;
  if (typeof mix === "number") {
    g = post;
    post = strip.getValue("mute") ? 0 : modVuByDb(post, VtoMix(mix));
  }
  const both = mode === 1 && g !== null;
  const fill = both ? DLZMOD_dim(DLZMOD_preColor(), DLZMOD_preAlpha()) : null;
  if (both !== !!m.dlzmodPre || (both && m.fillStylePre !== fill)) {   // only ever undo our own havePre
    m.dlzmodPre = both;
    m.havePre = both;
    if (both) m.fillStylePre = fill;
  }
  if (both) {
    m.setValue(post, g);
    if (m.autoClip && g >= m.clipThreshold) m.clip();
  } else {
    m.setValue(mode === 2 && g !== null ? g : post, pre);
  }
}

// a colour at strength a over Mackie's meter background (#393939): the "before the fader" bar
function DLZMOD_dim(hex, a) {
  const c = DLZMOD_dim.cache || (DLZMOD_dim.cache = {});
  const k = hex + a + DLZMOD_lookColor("vuBg", "");
  if (!c[k]) c[k] = DLZMOD_mix(hex, DLZMOD_lookColor("vuBg", "#393939"), a);
  return c[k];
}

// Called from VUMeter.paint (patched) right after the bar: s = bar length, e = full length (px).
// Strip meters (Mackie's channel palette Color.vuGrad) get solid yellow and red zones over the bar
// at Mackie's own colour stops (on the device the gradient is off and the bar is plain green), and
// dB notches. Values are dB-linear, 80 dB for the full length (modVuByDb: 1/80 per dB), top = 0 dB
// [guess until measured with a test tone, #38].
// An error leaves Mackie's bar as it was drawn (logged once).
function DLZMOD_vuPaint(m, t, s, e) {
  try {
    DLZMOD_vuPaintMod(m, t, s, e);
  } catch (err) {
    DLZMOD_vuFailed("meter zones", err);
  }
}

function DLZMOD_vuPaintMod(m, t, s, e) {
  if (m.gradArr !== Color.vuGrad || m.flipped || e < 40) return;
  // the device never draws Mackie's gradient (VU_GRADIENT); a browser would, under our zones
  // (createGradient puts it into fillStyle). From the next frame on both draw the strip's own solid
  // green (Strip passes fillStyle: Color.green) with the same zones
  if (m.gradient) {
    m.gradient = false;
    m.fillStyle = Color.green;
  }
  if (!DLZMOD_meterMarks()) return;   // Mackie's plain look (Mod page "Meter marks" off)
  const g = m.gradArr;
  // the first stop that is not green in Mackie's own list: an own colour can be Mackie's yellow
  const own = (DLZMOD_applyTheme.stock && DLZMOD_applyTheme.stock.vuGrad) || g;
  const yellow = g[own.findIndex((c) => c[1] !== own[0][1])];
  const red = g[g.length - 1];
  const rect = (from, to) => m.horizontal ? t.fillRect(from, 0, to - from, m.h) : t.fillRect(0, m.h - to, m.w, to - from);
  // zones on the bright bar (0..s) and, dimmed, on the part of the "before the fader" bar above it
  const s2 = m.dlzmodPre ? Math.min(e, e * m.value2 | 0) : 0;
  for (const [stop, colour] of [[yellow, yellow && yellow[1]], [red, red[1]]]) {
    if (!stop) continue;
    const from = e * stop[0] | 0;
    const end = stop === red ? e : e * red[0] | 0;
    if (Math.min(s, end) > from) {
      t.fillStyle = colour;
      rect(from, Math.min(s, end));
    }
    if (Math.min(s2, end) > Math.max(from, s)) {
      t.fillStyle = DLZMOD_dim(colour, DLZMOD_preAlpha());
      rect(Math.max(from, s), Math.min(s2, end));
    }
  }
  // dB scale: tick marks on every channel meter; the numbers only beside the LR meter (one readable
  // scale without crowding every strip), in the gap right of its right bar: left of the meter
  // Mackie's fader marks fill the strip up to its edge
  const marks = [0, -6, -12, -18, -24, -36, -48];   // inside: only hoisted declarations at top level
  t.fillStyle = "rgba(0,0,0,0.8)";
  for (const db of marks) {
    if (db === 0) continue;   // the top edge
    const p = e * (1 + db / 80) | 0;
    rect(p, p + 1);
  }
  const lr = typeof VU_STRUCT !== "undefined" && VU_STRUCT.m && VU_STRUCT.m.strips && VU_STRUCT.m.strips[0];
  const sl = lr && lr.sl;
  if (sl && m === (lr.vu2 || lr.vu) && !m.horizontal && !sl.dlzmodScale) {
    sl.dlzmodScale = true;
    const paint = sl.paint;
    sl.paint = function (c) {
      const r = paint.apply(this, arguments);
      DLZMOD_paintDbScale(c, this, m);
      return r;
    };
    sl.update();
  }
}

// The dB numbers, beside the LR meter only (one readable scale without crowding every strip), in the
// gap right of its right bar: left of the meter Mackie's fader marks fill the strip, and the gap
// belongs to the LR fader (an opaque Slider in the strip's colour, from the meter's edge on), so the
// fader draws them: its paint is wrapped once, for this one fader (DLZMOD_vuPaint). Drawn on the
// fader's own clean background they stay sharp (drawn by the meter, outside its area, they piled up)
// and come back when the knob has passed. No minus sign (everything below the top is negative), at
// the meter's tick marks, on whole pixels; t is in the fader's coordinates.
function DLZMOD_paintDbScale(t, sl, m) {
  if (!DLZMOD_meterMarks()) return;
  // drawn after the fader's own paint, so on top of its knob: leave out a number the knob covers
  // (knob centre: 18 px from the ends of the travel, measured in the sandbox; value 0..1 = bottom..top)
  const knobY = 18 + (1 - (sl.value || 0)) * (sl.h - 36);
  for (const db of [0, -6, -12, -18, -24, -36, -48]) {
    const y = Math.round(m.y - sl.y + Math.max(7, m.h - m.h * (1 + db / 80)));
    if (Math.abs(y - knobY) < (sl.knobRadius || 11) + 7) continue;
    t.drawText(String(-db), m.x + m.w + 2 - sl.x, y, { color: "#c8c8c8", font: Font.font(600, "8pt"), align: "left", valign: "middle" });
  }
}

