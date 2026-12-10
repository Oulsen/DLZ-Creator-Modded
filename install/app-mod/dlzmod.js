// DLZ Creator Modded additions to Mackie's /srv/app.js, appended by install/patch.py.
// Functions are declarations: they are hoisted, so the patched Mackie code can call them even when
// the UI is built before this part of the script has run. The top-level var/const/let further down
// (constants, the mod's own state) are for the mod's own functions only: a const or let is not usable
// before its line has run, so a patch in patch.py must not use one (tests/hooks.js checks).

// the mod's own colour, where the owner chose none (#21)
function DLZMOD_yellow() {
  return "#FFD600";
}

// the Mod page's colour: what it shows on or selected (switches, choices, its tabs), its name, the
// line on its panels and status texts. The mod's yellow, or the owner's accent colour like Mackie's
// pages (#21), so the page is one piece with the rest: the palette value that stands for it
// (DLZMOD_tokens), so it follows a change of look. With a look (the Colors tab's swatches): that
// look's colour, its theme's selection colour, or Mackie's green.
function DLZMOD_accent(look) {
  if (look) return look.fader || (look.colors && look.colors.main) || "#9CCC56";
  return DLZMOD_applyTheme.accent || DLZMOD_yellow();
}

// Filled in from the repo's VERSION file by patch.py
function DLZMOD_version() {
  return "%%DLZMOD_VERSION%%";
}

// #224: what changed in this version, from the CHANGELOG.md the signed package carries (patch.py,
// grouped as the release notes); "" when the file had no section for it (or in an unpatched copy)
function DLZMOD_versionNotes() {
  const notes = "%%DLZMOD_NOTES%%";
  return notes.indexOf("%%DLZMOD_") === 0 ? "" : notes;
}

function DLZMOD_tabLabel() {
  return "DLZ Creator Modded";
}

// Settings tab bar: About (short label) and the Mod tab (last) get fixed widths, Mackie's other
// tabs share the rest equally. Same 2 px gaps as the original; the last tab takes the rounding
// remainder.
// #23: the Knobs/Faders tab (index 5, so Mackie's indices and the Mod tab's 4 stay) sits before
// About, and About is an (i) icon to make room.
function DLZMOD_layoutTabs(page) {
  if (!page.banks) return;
  const gap = 2;
  const widths = { 3: 50, 4: 230, 5: 100 };
  const order = [0, 1, 2, 5, 3, 4].filter((i) => page.banks[i]);
  const fixed = order.reduce((s, i) => s + (widths[i] || 0), 0);
  const free = order.filter((i) => !widths[i]).length;
  const each = (page.w - fixed - gap * (order.length - 1)) / free | 0;
  let x = 0;
  order.forEach((i, k) => {
    const b = page.banks[i];
    const w = k === order.length - 1 ? page.w - x : widths[i] || each;
    b.setGeometry(x, null, w, null);
    x += w + gap;
  });
  DLZMOD_infoTab(page.banks[3]);
  // #55: the Mod tab's dot for a new version (DLZMOD_dot)
  if (page.banks[4] && !page.banks[4].dlzmodDot) page.banks[4].dlzmodDot = DLZMOD_dot(page.banks[4]);
}

// About's tab as an (i): a ring with an i, in the tab's text colour
function DLZMOD_infoTab(b) {
  if (!b || b.dlzmodInfo) return;
  b.dlzmodInfo = !0;
  b.text = "";
  const paint = b.paint;
  b.paint = function (t) {
    paint.call(this, t);
    const on = !!(this.getVal && this.getVal());
    const c = on ? Color.black : Color.subNavButtonText;
    const cx = this.w / 2 | 0, cy = 21;
    t.fillStyle = c;
    t.fillCircle(cx, cy, 12);
    t.fillStyle = on ? Color.main : Color.subNavButtonBg;
    t.fillCircle(cx, cy, 10);
    t.drawText("i", cx, cy + 1, { color: c, font: Font.font(600, "16px"), align: "center", valign: "middle" });
  };
}

// Mod settings live in the hub state like Mackie's own keys (saved in srv_data.json; a factory reset
// lays Mackie's defaults over the state and keeps them). app.js refuses keys its Data store does not
// know yet ([NOT IN DATA]), so ours
// are added with their defaults before use; the hub's INIT then brings the saved values. Plain JSON
// (apply-mod.sh's set_mod_defaults reads it). dlzmod.spectrum: the EQ pages' Spectrum switch (#131),
// off at first; dlzmod.rta is no setting: the channel the spectrum measures (DLZMOD_rtaMeasure), none
// at first. dlzmod.lim.*: the limiter on the main out (#59, DLZMOD_limPage), off at first (stock
// sound until the owner switches it on) with its ceiling at -1 dB; in dB and ms in the hub like Mackie's compressor keys (the screen's own 0..1
// values through DLZMOD_limConv). Attack and ratio are fixed (the graph mod's DLZMOD_limiter), here
// for the page's picture.
function DLZMOD_keys() {
  return { "dlzmod.hideHeader": 0, "dlzmod.meterMode": 0, "dlzmod.preColor": 0, "dlzmod.preLevel": 0,
    "dlzmod.meterMarks": 0, "dlzmod.theme": 0, "dlzmod.bgColor": 0, "dlzmod.faderColor": 0, "dlzmod.recDate": 0,
    "dlzmod.spectrum": 0, "dlzmod.rta": 0, "dlzmod.updateAuto": 1, "dlzmod.updateSeen": "",
    "dlzmod.controls": "", "dlzmod.lim.bypass": 1, "dlzmod.lim.thresh": -1, "dlzmod.lim.release": 50, "dlzmod.lim.attack": 1,
    "dlzmod.lim.ratio": 20, "dlzmod.lim.knee": 0, "dlzmod.sleepAfter": 0, "dlzmod.sleep": 0, "dlzmod.button": 0.88 };
}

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

// #131 the sound behind the EQ curve. The graph mod (graph-mod/dlzmod-graph.js) measures the channel
// whose EQ page the mixer's screen shows in half-octave bands and sends them with every VU message as
// "dlzmod.rta" (one byte per band, Mackie's VU scale: 0..1 over 80 dB). The screen says which channel
// that is (hub key dlzmod.rta, DLZMOD_rtaCode; the server takes it from the screen only); a browser
// shows it when its EQ page has the same channel. Shown in the EQ widget's own spectrum data (rtaData),
// drawn with the curve (rtaOverlay off: Mackie's overlay layer is not used) by the mod's
// DLZMOD_rtaPaint instead of Mackie's paintRTA. Averaged like an analyser (DLZMOD_rtaSmooth) and on
// a fixed scale (DLZMOD_RTA_SPAN), with the EQ's own shape on top (DLZMOD_rtaEqShape), so an EQ
// change shows as a dip or rise as deep as the curve's; animated towards each message's picture by a timer of
// its own (DLZMOD_rtaTick).

// the bands' centres in Hz, as the graph mod has them
function DLZMOD_rtaFreqs() {
  return [22.4, 31.5, 45, 63, 90, 125, 180, 250, 355, 500, 710, 1000, 1400, 2000, 2800, 4000, 5600, 8000, 11200, 16000];
}

// a channel's dlzmod.rta value from its key prefix (the graph mod's taps have the same numbers), for
// both models: the XS has no i.2., i.3., p.2., the full-size no v.; 0: none (an FX return, no EQ page
// open)
function DLZMOD_rtaCode(prefix) {
  return ["i.0.", "i.1.", "p.0.", "p.1.", "v.0.", "v.1.", "s.", "m.", "i.2.", "i.3.", "p.2."].indexOf(prefix) + 1;
}

// the spectrum's line and fill in the meters' colour of the look on screen (the theme's or the
// owner's fader colour, #21), so it follows a change of look; stronger with High contrast. Mackie's
// greys (rgba(200,200,200,0.5), rgba(100,100,100,0.15)) were too dim behind the curve.
function DLZMOD_rtaColor() {
  const c = DLZMOD_lookColor("green", "#9CCC56");
  const rgb = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(", ");
  const high = DLZMOD_lookSel().theme === 1;
  return `rgba(${rgb}, ${high ? 1 : 0.85})`;
}

// PageEQ shown or hidden (patch.py; null at startGUI: none open yet). Its channel follows in sync.
function DLZMOD_rtaShown(page, on) {
  if (on) {
    DLZMOD_rtaShown.page = page;
    const eq = page.eq;
    if (eq) {
      eq.rtaOverlay = !1;
      eq.paintRTA = function (t) {
        DLZMOD_rtaPaint(this, t);
      };
      // every redraw of the widget that is not the spectrum's own (a knob turned, a dot dragged, a
      // change from a browser) counts as the animation's frame of that step (DLZMOD_rtaTick)
      if (!eq.dlzmodUpdate) {
        const own = eq.dlzmodUpdate = eq.update;
        eq.update = function () {
          const a = DLZMOD_rtaAnim();
          if (!a.drawing) a.busyAt = DLZMOD_rtaNow();
          return own.apply(this, arguments);
        };
      }
    }
    DLZMOD_rtaHookTouch();
    return;
  }
  if (page && DLZMOD_rtaShown.page !== page) return;
  DLZMOD_rtaShown.page = null;
  DLZMOD_rtaShown.prefix = "";
  DLZMOD_rtaMeasure(0);
  DLZMOD_rtaStop(true);
}

// Every touch on the screen (down, move, up: Mackie's Events.eventPointer*, which the screen's touch
// input and a browser's mouse call by name) counts as the animation's frame of that step, as a redraw
// of the widget does (DLZMOD_rtaTick), so the frame that answers it does not wait behind one of the
// spectrum's. Wrapped once; neither the wrapping (called from PageEQ's
// onShow) nor the wrapper ever throws into Mackie's code.
function DLZMOD_rtaHookTouch() {
  if (DLZMOD_rtaHookTouch.done || typeof Events === "undefined" || !Events) return;
  DLZMOD_rtaHookTouch.done = true;
  for (const name of ["eventPointerDown", "eventPointerMove", "eventPointerUp"]) {
    try {
      const own = Events[name];
      if (typeof own !== "function") continue;
      Events[name] = function () {
        try {
          DLZMOD_rtaAnim().busyAt = DLZMOD_rtaNow();
        } catch (e) {}
        return own.apply(this, arguments);
      };
    } catch (e) {
      console.log("dlzmod: EQ spectrum: touch: " + e);
    }
  }
}

// PageEQ.sync (patch.py): the channel on the page; also called while the page is hidden. With the
// Spectrum switch off: none.
function DLZMOD_rtaSync(page, prefix) {
  if (DLZMOD_rtaShown.page !== page) return;
  DLZMOD_rtaShown.prefix = prefix;
  DLZMOD_rtaMeasure(DLZMOD_rtaOn() ? DLZMOD_rtaCode(prefix) : 0);
}

// The Spectrum switch: one setting for every channel, on each EQ page under Mackie's EQ switch, which
// moves up for it in its box (patch.py: DLZMOD_rtaSwitchY, DLZMOD_rtaSwitch, DLZMOD_rtaLabel). Off:
// nothing measured or drawn, the audio graph's spectrum blocks bypassed. Off by default, on both
// models: its processor load is not known on the full-size, and a key not set yet counts as off.
function DLZMOD_rtaOn() {
  return !!Data.get("dlzmod.spectrum");
}

// the EQ switch's top: higher than Mackie's 55 in its box (14..137), to make room for the Spectrum switch
function DLZMOD_rtaSwitchY() {
  return 22;
}

// the switch, like Mackie's EQ switch in the page's colour
function DLZMOD_rtaSwitch(page) {
  return new Switcher(page, {
    anchors: [116, 80], size: [76, 48], bgColors: [Color.buttonBg, page.color], knobMargin: 2,
    key: "dlzmod.spectrum", onToggleON: DLZMOD_rtaSwitched, onToggleOFF: DLZMOD_rtaSwitched,
  });
}

// its label, as PageEQ.paint writes "EQ" next to the EQ switch, with the mod's mark in front (inside
// the box)
function DLZMOD_rtaLabel(page, t) {
  if (!page.dlzmodSpectrum) return;
  t.drawText("Spectrum", 26, page.dlzmodSpectrum.geomCenterY(),
    { font: Font.font(600, "14pt"), color: Color.editPageLabels, align: "left", valign: "middle" });
  DLZMOD_stockMark(t, page.dlzmodSpectrum, 18);
}

// switched, here or from a browser (DLZMOD_settingsPage registers it): the open page measures again
function DLZMOD_rtaSwitched() {
  const page = DLZMOD_rtaShown.page;
  if (page) DLZMOD_rtaSync(page, DLZMOD_rtaShown.prefix);
}

// the channel the graph mod measures: only the mixer's own screen says
function DLZMOD_rtaMeasure(code) {
  if (!DLZMOD_external() && Data.get("dlzmod.rta") !== code) Data.set("dlzmod.rta", code);
}

// every VU message (parseVuData, patched): the bands onto the open EQ page, when they are its
// channel's. Runs before Mackie's meters in the same call: nothing of it may throw into them.
// With no EQ page open nothing is measured: the key is saved, so a mixer switched off on an EQ page
// starts with it still set.
// now: ms (tests), else the clock.
function DLZMOD_rtaVu(t, now) {
  try {
    const page = DLZMOD_rtaShown.page, s = t && t["dlzmod.rta"];
    if (!page) DLZMOD_rtaMeasure(0);
    if (!page || !page.eq || typeof s !== "string") return;
    const code = DLZMOD_rtaCode(DLZMOD_rtaShown.prefix);
    if (!code || Data.get("dlzmod.rta") !== code) return;
    if (typeof now !== "number") now = DLZMOD_rtaNow();
    const raw = Array.from(atob(s), (c) => c.charCodeAt(0) / 240);
    const levels = DLZMOD_rtaSmooth(raw, code, now);
    const a = DLZMOD_rtaAnim();
    if (a.eq !== page.eq) DLZMOD_rtaStop(true);
    a.eq = page.eq;
    // null: silence (this message's, not the average's: the picture goes as soon as the sound stops)
    const sound = raw.slice(0, DLZMOD_rtaFreqs().length).some((v) => v > 20 / 80);   // above -60 dBFS
    a.target = sound ? DLZMOD_rtaPoints(levels, 128, 0, DLZMOD_RTA_SPAN, false) : null;
    a.at = now;
    // the look's colour each time: a change of look shows at the next message
    page.eq.rtaStrokeColor = DLZMOD_rtaColor();
    if (!a.timer) a.timer = a.later(DLZMOD_rtaTick, 0);
  } catch (e) {
    console.log("dlzmod: EQ spectrum: " + e);
  }
}

function DLZMOD_rtaNow() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

// The animation: the EQ widget's picture (shown) and where it goes (target, from the last message;
// at: when it came), its timer (later: setTimeout, tests replace it), and when the widget last
// redrew for something else (busyAt).
function DLZMOD_rtaAnim() {
  if (!DLZMOD_rtaAnim.s) {
    DLZMOD_rtaAnim.s = { eq: null, target: null, shown: null, drawn: null, at: 0, stepAt: 0, busyAt: -1e9, timer: null,
      drawing: false, later: (f, ms) => setTimeout(f, ms) };
  }
  return DLZMOD_rtaAnim.s;
}

// One step every DLZMOD_RTA_STEP ms while the picture moves: each point part of the way to the target,
// 80 % per 100 ms of real time whatever the step (a late timer moves it further, not slower), so a new
// message glides in instead of jumping. A frame redraws the whole widget (grid, curve, knobs) and goes
// all the way to the panel (glesgui, XWayland, Weston, a page flip), and a touch's frame waits behind
// it, so one is drawn only
// when a point moved a pixel or more since the last one, and none while the screen program is behind
// (DLZMOD_rtaBacklog): app.js does not wait for it, so frames it cannot keep up with pile up in memory
// and the screen lags more and more. A redraw for something else (a knob, a dragged dot) or a touch
// (DLZMOD_rtaHookTouch) within DLZMOD_RTA_BUSY ms, about one frame of the graphics chip, counts as this
// step's frame: it shows the picture too, so a second one right behind it would only make the touch or
// the knob wait. Standing still (no
// point half a pixel off): a slower check. No message for 300 ms (silence, the switch off, another
// channel measured) or a silent one: it sinks to the bottom and goes. now: ms (tests), else the clock.
const DLZMOD_RTA_STEP = 33;   // the app's own tick, the one the meters move on
const DLZMOD_RTA_BUSY = 66;
const DLZMOD_RTA_SPAN = 60;   // the sound's fixed scale, in dB: 0 dBFS at the top, as analysers have

function DLZMOD_rtaTick(now) {
  const a = DLZMOD_rtaAnim();
  a.timer = null;
  try {
    if (typeof now !== "number") now = DLZMOD_rtaNow();
    const eq = a.eq, page = DLZMOD_rtaShown.page;
    if (!eq || !page || page.eq !== eq) return DLZMOD_rtaStop(true);
    const target = now - a.at < 300 ? a.target : null;
    if (!target && !a.shown) return DLZMOD_rtaStop(false);
    const goal = target || a.shown.map(() => 0);
    const from = a.shown || goal.map(() => 0);   // a new picture rises from the bottom
    const px = Math.max(1, (eq.h || 0) - 2);
    const dt = a.stepAt ? Math.min(Math.max(now - a.stepAt, 1), 200) : DLZMOD_RTA_STEP;
    a.stepAt = now;
    const share = 1 - Math.pow(0.2, dt / 100);
    const next = from.map((v, k) => (Math.abs(goal[k] - v) * px < 0.5 ? goal[k] : v + share * (goal[k] - v)));
    const moved = next.some((v, k) => v !== from[k]) || !a.shown;
    const gone = !target && next.every((v) => v * px < 0.5);
    a.shown = gone ? null : next;
    if (gone) a.stepAt = 0;   // the next picture starts afresh, it does not catch up on the pause
    if (moved || gone) eq.rtaData = a.shown;
    const far = gone || !a.drawn || next.some((v, k) => Math.abs(v - (a.drawn[k] || 0)) * px >= 1);
    if (far && (now - a.busyAt >= DLZMOD_RTA_BUSY || gone) && (gone || !DLZMOD_rtaBacklog())) {
      a.drawn = a.shown;
      a.drawing = true;
      try {
        eq.update();
      } finally {
        a.drawing = false;
      }
    }
    if (!gone) a.timer = a.later(DLZMOD_rtaTick, moved ? DLZMOD_RTA_STEP : 200);
  } catch (e) {
    console.log("dlzmod: EQ spectrum: " + e);
  }
}

// the animation stopped; clear: the picture off the widget too (the page closed or another one shown)
function DLZMOD_rtaStop(clear) {
  const a = DLZMOD_rtaAnim();
  if (a.timer) clearTimeout(a.timer);
  a.timer = null;
  if (clear && a.eq) a.eq.rtaData = null;
  if (clear) a.eq = null;
  a.shown = null;
  a.drawn = null;
  a.target = null;
  a.stepAt = 0;
}

// The screen program (glesgui) behind: app.js writes each frame into its pipe without waiting
// (wstream, Mackie's), so what the pipe cannot take waits in app.js's memory. More than 16 KiB
// waiting (a few frames): the spectrum draws no frame of its own until it has caught up. Not on the
// mixer (a browser, the sandbox): never behind.
function DLZMOD_rtaBacklog() {
  try {
    return typeof wstream !== "undefined" && !!wstream && wstream.writableLength > 16384;
  } catch (e) {
    return false;
  }
}

// The band levels averaged like a meter (in dB): up in about 0.1 s, so the picture answers the sound
// quickly, down in about 0.3 s, so it stays calm and a steady EQ change stands out from the music. Starts afresh for another
// channel or after a pause of more than a second (ms: now).
function DLZMOD_rtaSmooth(levels, code, now) {
  const st = DLZMOD_rtaSmooth;
  const dt = (now - (st.at || 0)) / 1000;
  if (st.code !== code || !st.levels || st.levels.length !== levels.length || !(dt >= 0) || dt > 1) {
    st.levels = levels.slice();
  } else {
    const up = 1 - Math.exp(-dt / 0.1), down = 1 - Math.exp(-dt / 0.3);
    st.levels = levels.map((v, i) => st.levels[i] + (v > st.levels[i] ? up : down) * (v - st.levels[i]));
  }
  st.code = code;
  st.at = now;
  return st.levels;
}

// The band levels (0..1 over 80 dB, top = 0 dBFS) as the points DLZMOD_rtaPaint draws: evenly spread
// over the curve's 20 Hz - 20 kHz (a log scale), each the level at its frequency, on a smooth curve
// through the bands (Catmull-Rom in dB, never beyond its two nearest bands; outside them: the outer
// band's). Shown from top - span (bottom) to top (dBFS); null when
// every band is below -60 dBFS (silence: Mackie's code clears the curve), unless quiet is false (the
// caller has judged silence on the message itself: the average still rises after a quiet stretch).
function DLZMOD_rtaPoints(levels, n = 64, top = 0, span = 60, quiet = true) {
  const freqs = DLZMOD_rtaFreqs(), last = freqs.length - 1;
  if (!levels || levels.length < freqs.length) return null;
  const silent = 20 / 80;   // -60 dBFS
  const lo = 1 + (top - span) / 80, hi = 1 + top / 80;
  const show = (v) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  if (quiet && !levels.slice(0, freqs.length).some((v) => v > silent)) return null;
  const at = (j) => levels[Math.max(0, Math.min(last, j))];
  const pts = new Array(n);
  for (let k = 0; k < n; k++) {
    const f = 20 * Math.pow(1000, k / (n - 1));
    const x = Math.max(0, Math.min(last, last * Math.log(f / freqs[0]) / Math.log(freqs[last] / freqs[0])));
    const j = Math.min(last - 1, Math.floor(x)), u = x - j;
    const p0 = at(j - 1), p1 = at(j), p2 = at(j + 1), p3 = at(j + 2);
    const v = p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)));
    pts[k] = show(Math.max(Math.min(p1, p2), Math.min(Math.max(p1, p2), v)));
  }
  return pts;
}

// The EQ on the picture, as a part of its height per point of n. The sound has a fixed scale of its own
// (DLZMOD_RTA_SPAN), the EQ curve its ±gainRange, so a cut in the sound alone would look half as deep
// as the curve's, and the bands' filters are too wide for a narrow one (-15 dB at 4 kHz Q 4 reads -3 dB,
// with 60 bands too; #217). But the EQ does exactly what its curve says: so what the bands saw of the
// curve comes off on the sound's scale, and the curve goes on, on its own: a cut dips as deep and as
// narrow as the curve. A band sees the curve as a power average through its two filters
// (dlzmod-graph.js: high-pass and low-pass a quarter octave from its centre, Q 0.707). From the curve
// Mackie's widget draws (graphPoints: [x, y] pixels, 0 dB in the middle). The widget makes that list
// anew for each redraw, so its contents say whether it changed: worked out again only then. null:
// nothing to add (no curve, the EQ bypassed).
function DLZMOD_rtaEqShape(eq, n) {
  const ps = eq.graphPoints;
  if (eq.bypass || !ps || ps.length < 2 || !(eq.gainRange > 0) || typeof eq.freqToX !== "function") return null;
  const c = DLZMOD_rtaEqShape;
  const same = c.n === n && c.h === eq.h && c.gainRange === eq.gainRange && c.ps && c.ps.length === ps.length
    && ps.every((p, i) => p[0] === c.ps[i][0] && p[1] === c.ps[i][1]);
  if (same) return c.shape;
  const m = 2 * (n - 1) + 1, octaves = Math.log2(1000), mid = Math.round(0.5 * eq.h), db = new Array(m);
  let j = 0;
  for (let i = 0; i < m; i++) {
    const x = eq.freqToX(20 * Math.pow(1000, i / (m - 1)));
    while (j + 2 < ps.length && ps[j + 1][0] < x) j++;
    const [x0, y0] = ps[j], [x1, y1] = ps[j + 1];
    const y = x1 > x0 ? y0 + (y1 - y0) * Math.max(0, Math.min(1, (x - x0) / (x1 - x0))) : y0;
    db[i] = (mid - y) / (0.5 * eq.h / eq.gainRange);
  }
  const reach = Math.ceil((m - 1) / octaves * 3);   // three octaves to each side
  const power = db.map((v) => Math.pow(10, v / 10));
  if (c.m !== m) {
    c.m = m;
    c.weights = [];
    for (let i = -reach; i <= reach; i++) {
      const d = i * octaves / (m - 1);
      c.weights.push(1 / ((1 + Math.pow(2, 4 * (d - 0.25))) * (1 + Math.pow(2, -4 * (d + 0.25)))));
    }
  }
  c.shape = new Array(n);
  for (let k = 0; k < n; k++) {
    const g = 2 * k;
    let sum = 0, weight = 0;
    for (let i = Math.max(0, g - reach); i <= Math.min(m - 1, g + reach); i++) {
      const w = c.weights[i - g + reach];
      sum += w * power[i];
      weight += w;
    }
    c.shape[k] = db[g] / (2 * eq.gainRange) - 10 * Math.log10(sum / weight) / DLZMOD_RTA_SPAN;
  }
  c.ps = ps;
  c.n = n;
  c.h = eq.h;
  c.gainRange = eq.gainRange;
  return c.shape;
}

// EQ.paintRTA on the open page (DLZMOD_rtaShown): the points as a thick line on a path of its own, at
// the points' exact height so that slow movement does not jump a pixel at a time. No filled area: the
// graphics chip took 30 ms a frame for it (#217), the line costs next to nothing. x from the widget's
// own frequency scale (freqToX).
function DLZMOD_rtaPaint(eq, t) {
  const d = eq.rtaData;
  if (!d || !d.length) return;
  const bottom = eq.h - 2;
  const off = Data.get(DLZMOD_rtaShown.prefix + "procBypass");   // a channel that skips its EQ
  const shape = off ? null : DLZMOD_rtaEqShape(eq, d.length);
  // the EQ shapes the sound: where there is hardly any (the bottom tenth, under -54 dBFS), it fades out
  const pts = d.map((v, k) => [eq.freqToX(20 * Math.pow(1000, k / (d.length - 1))),
    bottom * (1 - Math.max(0, Math.min(1, v + (shape ? shape[k] * Math.min(1, v / 0.1) : 0))))]);
  t.lineWidth = 4;
  t.lineJoin = "round";
  t.beginPath();
  t.moveTo(pts[0][0], pts[0][1]);
  if (typeof t.lineToArray === "function") t.lineToArray(pts);
  else pts.forEach((p) => t.lineTo(p[0], p[1]));
  t.strokeStyle = eq.rtaStrokeColor;
  t.stroke();
}

// #238: a knob panel for a page with the mod's own settings: an entry with stepKey (that setting) has
// its knob on the stand-in key of its place in the list (the server's DLZMOD_KNOB_KEYS) and
// DLZMOD_knobStep moves the setting, as faderlink moves a listed key: 1/80 of its range per step.
// Goes through SET_KNOBS as any panel; entries without stepKey stay as they are.
const DLZMOD_KNOB_KEYS = ["a.0.pan", "a.1.pan", "f.0.pan", "f.1.pan"];
function DLZMOD_knobs(list) {
  DLZMOD_knobs.steps = [];
  return list.map((e, n) => {
    if (!e || !e.stepKey || !DLZMOD_KNOB_KEYS[n]) return e;
    DLZMOD_knobs.steps[n] = e.stepKey;
    return Object.assign({}, e, { control: Object.assign({}, e.control, { key: DLZMOD_KNOB_KEYS[n] }) });
  });
}

// #25: PageEQ's knobs (patch.py; knob 1 the HP filter, 2-4 frequency, gain and Q of the selected
// band): faderlink's table has no eq.b4.*, so band 4's three go through the stand-ins
function DLZMOD_eqKnobs(list, prefix, band) {
  if (band !== "b4") return DLZMOD_knobs(list);
  const on = { 1: "freq", 2: "gain", 3: "q" };
  return DLZMOD_knobs(list.map((e, n) => (e && on[n] ? Object.assign({}, e, { stepKey: prefix + "eq.b4." + on[n] }) : e)));
}

function DLZMOD_knobStep(t) {
  const key = t && (DLZMOD_knobs.steps || [])[t.knob];
  if (!key || DLZMOD_external()) return;
  const v = Number(Data.get(key));
  if (!Number.isFinite(v)) return;
  Data.set(key, Math.min(1, Math.max(0, v + t.steps * 0.0125)));
}

// #25: a preset saved with three bands (Mackie's, the factory's, an owner's) sets nothing on band 4,
// so it would stay as the last preset left it: such a preset means the band flat. Both forms: an EQ
// preset's keys (b1.gain), a channel preset's (eq.b1.gain). Only for values on Data.apply's own
// scale (real dB), which is what presets are; they all pass Data.apply, the EQ page's Reset too.
function DLZMOD_eqOld(v) {
  if (!v) return v;
  for (const p of ["", "eq."]) {
    if (p + "b1.gain" in v && !(p + "b4.gain" in v)) return Object.assign({}, v, { [p + "b4.gain"]: 0 });
  }
  return v;
}

{
  const apply = Data.apply;
  if (typeof apply === "function") Data.apply = function (t, e, i = [], s = 1) {
    return apply.call(this, t, s ? DLZMOD_eqOld(e) : e, i, s);
  };
}

// DLZMOD_keys stays plain JSON: install/apply-mod.sh reads it as such into srv_data.json. #18's
// ducking keys come from the server's own defaults (patch.py), and are added here for the app
function DLZMOD_initKeys() {
  DLZMOD_limConv();
  Object.entries(Object.assign({}, DLZMOD_keys(), DLZMOD_duckKeys())).forEach(([k, v]) => {
    if (Data.has(k)) return;
    const conv = Data.convIn && Data.convIn[k];   // the hub's unit -> the screen's 0..1
    Data.data[k] = conv ? conv(v) : v;
  });
}

function DLZMOD_headerHidden() {
  return !!Data.get("dlzmod.hideHeader");
}

// Header (TopBar: status icons, pad indicators, messages). app.setPage shows it on every page switch
// (patched to ask DLZMOD_headerHidden); this applies a change right away. Full-screen pages
// (assistant, keyboard, language, ...) hide the nav bar as well: leave those alone.
function DLZMOD_applyHeader() {
  if (typeof app === "undefined" || !app.topBar || !app.navBar.visible) return;
  if (DLZMOD_messageBar.bar) DLZMOD_messageBar.bar.destroy();   // its place moves with the header
  app.topBar.setVisible(!DLZMOD_headerHidden());
  app.updateGeometry();
  app.update();
}

// #58: with the header hidden, Mackie's messages still show (showToast: "Saved: ...", "Loaded: ...",
// "Renamed", ..., each right after something the owner did). The header keeps them as in stock
// (shown again within their time: there); while it is hidden, DLZMOD_messageBar shows them as well.
function DLZMOD_hookMessages() {
  if (DLZMOD_hookMessages.done) return;
  DLZMOD_hookMessages.done = !0;
  const show = TopBar.prototype.showMessage;
  TopBar.prototype.showMessage = function (text, color = Color.main, time = 3e3) {
    show.call(this, text, color, time);
    if (DLZMOD_headerHidden() && !this.visible && app.navBar.visible) DLZMOD_messageBar(text, color, time);
  };
}

// A bar in the header's look (its background, separator line and message text) over the tab bar, up
// to the gear, for the message's time; a new message takes its place. It draws on the foreground
// layer, as popups do, so nothing moves, but it is not one of the UI's modal widgets: app.setPage and
// Escape close those (a snapshot load shows "Loaded: ..." and switches page at once), and a tap beside
// them closes them. It takes no taps: a tap on it reaches the tab below. On a full-screen page (no tab
// bar) it draws nothing. On the device a closed overlay stays drawn until what is below draws again,
// and closing one clears the whole foreground layer (DLZMOD_repaintSoon): so the tab bar draws again,
// and so does an open popup.
function DLZMOD_messageBar(text, color, time) {
  if (DLZMOD_messageBar.bar) DLZMOD_messageBar.bar.destroy();
  const nav = app.navBar, top = app.topBar;
  const bar = DLZMOD_messageBar.bar = new Widget(app, {
    anchors: [nav.globalX(), nav.globalY()],
    size: [nav.w, top.h],
    ignoreEvents: !0,
    paint: function (t) {
      if (!nav.visible) return;
      t.fillStyle = top.bgColor;
      t.fillRect(0, 0, this.w, this.h);
      t.fRect(Color.menuSeparator, 0, this.h - 1, this.w, 1);
      t.drawText(text, this.w / 2 | 0, 16, { color: color, font: Font.font(600, "13pt"), align: "center", valign: "middle" });
    },
    onDestroy: function () {
      if (DLZMOD_messageBar.bar === this) DLZMOD_messageBar.bar = null;
      setTimeout(() => {
        nav.update();
        if (app.mWidgets.length) app.drawAllFg();
      }, 0);
    },
  });
  bar.setOverlay(!0, !0);   // the foreground layer without joining the modal widgets
  bar.update();
  setTimeout(() => DLZMOD_messageBar.bar === bar && bar.destroy(), time);
}

// Settings → Bluetooth / Disk: the only SD slot holds the boot card, so its Format button is hidden
// (server.js refuses FORMAT_SD too) and this note sits where the button was (centre 54 px above
// the panel's bottom edge).
function DLZMOD_paintSdNote(t, panel) {
  let cx = panel.w / 2 | 0, y = panel.h - 54;
  t.drawText(DLZMOD_tabLabel(), cx, y - 11,
    { color: DLZMOD_accent(), font: Font.font(600, "13pt"), align: "center", valign: "middle" });
  t.drawText("runs from this card", cx, y + 12,
    { color: "#888888", font: Font.font(500, "12pt"), align: "center", valign: "middle" });
}

// #17 the Bluetooth name, on Mackie's Bluetooth panel (Settings, Bluetooth / Disk; patch.py): the
// name phones see, between the status and the buttons, and Rename... on the left half of the
// buttons' row (Unpair... keeps the right half). The state is the server's (dlzmod-server.js,
// DLZMOD_btState: {name, stock, max, pending, asked, last, remote}), asked when Settings shows on its
// Bluetooth / Disk tab and when that tab is picked; {} until it answers. A rename goes to Bluetooth
// at the next start, once Bluetooth is on.
function DLZMOD_btNameState() {
  return DLZMOD_setBtName.s || {};
}

function DLZMOD_setBtName(s) {
  DLZMOD_setBtName.s = s && typeof s === "object" ? s : {};
  const p = DLZMOD_btNameRow.panel;
  if (p && p.globalVisible()) p.update();
}

function DLZMOD_btNameAsk() {
  $NET.cmd("DLZMOD_BT_NAME", {});
}

// in the panel's constructor; bottom: the buttons' distance from the panel's bottom (Unpair's)
function DLZMOD_btNameRow(panel, bottom) {
  DLZMOD_btNameRow.panel = panel;
  panel.dlzmodRename = new E1Button(panel, {
    anchors: [30, null, null, bottom], size: [105, 50], text: "Rename...",
    onPress: () => DLZMOD_askBtName(),
    getState: function () {
      const s = DLZMOD_btNameState();
      this.enabled = !!s.stock && !s.remote;
    },
  });
}

// the row: "Name" where Mackie writes "Enabled", the name on the right, a note under it while the
// name waits for the next start (or this start's faderlink could not take it), the mod's mark
function DLZMOD_btNamePaint(t, panel) {
  const s = DLZMOD_btNameState(), b = panel.dlzmodRename;
  if (!b) return;
  const x = (panel.w / 2 | 0) - 111, y = b.geomTop() - 32, font = Font.font(500, "14pt");
  DLZMOD_stockMark(t, { geomCenterY: () => y });
  t.drawText("Name", x, y, { color: Color.white, font: font, align: "left", valign: "middle" });
  t.drawText(s.stock ? s.name || s.stock : "…", panel.w - x, y,
    { color: "#999999", font: font, align: "right", valign: "middle", max: panel.w - 2 * x - 60 });
  const [note, color] = DLZMOD_btNameNote(s);
  if (note) t.drawText(note, panel.w / 2 | 0, y + 19, { color: color, font: Font.font(500, "11pt"), align: "center",
    valign: "middle", max: panel.w - 8 });
}

// [text, colour] under the name, or ["", null]: a rename that waits while faderlink's start script
// did not run in this boot first (its drop-in came with this start's update step: one more start),
// then a rename made after this start (also after a refusal), then this start's refusal, then a name
// the module gets once Bluetooth is on
function DLZMOD_btNameNote(s) {
  if (s.again) return ["Restart once more to set the name", DLZMOD_yellow()];
  if (s.asked) return [s.name ? "Phones see it from the next start" : "Original name from the next start", DLZMOD_yellow()];
  if (s.last === "refused") return ["Not given to Bluetooth at this start", Color.red2];
  if (s.pending) return [s.name ? "Phones see it once Bluetooth is on" : "Original name once Bluetooth is on", DLZMOD_yellow()];
  return ["", null];
}

// Rename...: Mackie's keyboard with the name in it, as long as the stock name at most (the frame
// in faderlink has no room for more); empty = the original name. The server checks it again
function DLZMOD_askBtName() {
  const s = DLZMOD_btNameState();
  if (!s.stock || s.remote) return DLZMOD_btNameAsk();
  DLZMOD_askPassword("Bluetooth name (empty: the original name)", (v) => {
    $NET.cmd("DLZMOD_BT_NAME_SET", { name: typeof v === "string" ? v.trim() : "" });
  }, s.max, s.name || s.stock);
}

// a rename's answer, in the style of Mackie's popups; the server's state follows
function DLZMOD_btNameResult(r) {
  if (!r) return;
  showMessage(r.text, { title: "Bluetooth Name", textColor: r.ok ? Color.green : Color.red2,
    font: Font.font(500, "17pt"), textDY: 32 });
  DLZMOD_btNameAsk();
}

// The drop-in update's result, once after the start that installed it (or refused it), in the style
// of Mackie's firmware popups (green / red text, showMessage); OK tells the server it was seen
// (dlzmod-server.js, DLZMOD_updateNoteSend). n: {ok, version} or {ok: false, report}. After an
// update that went in, What's New shows this version's notes (#224): the running app is the one the
// update brought, so its notes are the installed version's
function DLZMOD_showUpdateNote(n) {
  if (!n) return;
  const text = n.ok
    ? "Updated to " + n.version + "."
    : "The update was not installed.\nSee " + (n.report ? "dlzmod-logs/" + n.report : "dlzmod-logs") + " on the card.";
  const seen = () => $NET.cmd("DLZMOD_UPDATE_NOTE_OK");
  const opts = {
    title: DLZMOD_tabLabel() + " update", textColor: n.ok ? Color.green : Color.red2,
    font: Font.font(500, "17pt"), textDY: 32, func: seen,
  };
  // ("v0.5.0 (dev-fa646fa)": the version before the build)
  const notes = n.ok && String(n.version || "").split(" ")[0] === DLZMOD_version() ? DLZMOD_versionNotes() : "";
  if (notes) {
    opts.buttons = [
      { text: $FA.check, textStyle: { font: Font.fa("36px") }, textColors: [Color.main, Color.white], colors: [Color.confirm, Color.main] },
      { text: "What's New", textStyle: { font: Font.font(600, "16pt") }, onPress: function () {
        this.parent.destroy();
        seen();
        DLZMOD_releaseNotes({ version: n.version, notes: notes });
      } },
    ];
  }
  showMessage(text, opts);
}

// #65: an update file on the card passed the updater's checks and waits for Install (dlzmod-server.js,
// DLZMOD_updatePendingFrom; sent to the mixer's own screen only). Laid out as Mackie's firmware update
// question (askConfirm: current and new version, an arrow on top), Install and Later. Later only
// closes it: the question comes back at the next start and the Mod page keeps an Install button.
function DLZMOD_askUpdate(p) {
  if (!p || !p.sum) return;
  askConfirm("", {
    title: DLZMOD_tabLabel() + " update", font: Font.font(500, "17pt"), textDY: 32,
    paintCustom: function (t) {
      const x = this.w / 2 | 0, y = (this.h / 2 + 35 | 0) - 26;
      t.drawText(lang.CURRENT_VERSION, x, y - 60, { color: Color.white, font: Font.font(500, "18pt"), align: "center", valign: "middle" });
      t.drawText(DLZMOD_installed(), x, y - 20, { color: Color.main, font: Font.font(500, "18pt"), align: "center", valign: "middle" });
      t.drawText(lang.UPDATE_VERSION, x, y + 20, { color: Color.white, font: Font.font(500, "18pt"), align: "center", valign: "middle" });
      t.drawText(p.version, x, y + 60, { color: Color.main, font: Font.font(500, "18pt"), align: "center", valign: "middle" });
      t.drawText($FA.arrow_to_top, x, 92, { font: Font.fa("36px"), color: Color.main, align: "center" });
    },
    buttons: [
      { text: "Install", textStyle: { font: Font.font(600, "16pt") }, textColors: [Color.main, Color.white], colors: [Color.confirm, Color.main] },
      { text: "Later", textStyle: { font: Font.font(600, "16pt") } },
    ],
  }, () => DLZMOD_approveUpdate(p.sum));
}

function DLZMOD_approveUpdate(sum) {
  $NET.cmd("DLZMOD_UPDATE_APPROVE", { sum: sum });
}

// Install's answer: what to do now (switch off and on), or why not
function DLZMOD_updateApproved(r) {
  if (!r) return;
  showMessage(r.text, {
    title: DLZMOD_tabLabel() + " update", textColor: r.ok ? Color.green : Color.red2,
    font: Font.font(500, "17pt"), textDY: 32,
  });
}

// #56: the version before the last update, to go back to ({sum, version, asked}), or null
// (dlzmod-server.js, DLZMOD_updateRevertFrom)
function DLZMOD_updateRevertable() {
  const r = (DLZMOD_setUpdateStatus.s || {}).revert;
  return r && r.sum ? r : null;
}

// Go Back on the Mod page: asked first (the settings stay); once chosen, the same button takes it back
function DLZMOD_askRevert(r) {
  if (!r) return;
  if (r.asked) return $NET.cmd("DLZMOD_UPDATE_REVERT", { sum: r.sum, cancel: true });
  askConfirm("Go back to " + r.version + "?\nThe mixer's settings stay as they are.\nIt goes back at the next start.", {
    title: DLZMOD_tabLabel() + " update", font: Font.font(500, "17pt"), textDY: 32,
    buttons: [
      { text: "Go Back", textStyle: { font: Font.font(600, "16pt") }, textColors: [Color.main, Color.white], colors: [Color.confirm, Color.main] },
      { text: "Cancel", textStyle: { font: Font.font(600, "16pt") } },
    ],
  }, () => $NET.cmd("DLZMOD_UPDATE_REVERT", { sum: r.sum }));
}

// Go Back's answer: what to do now (switch off and on), or why not
function DLZMOD_updateReverted(r) {
  if (!r) return;
  showMessage(r.text, {
    title: DLZMOD_tabLabel() + " update", textColor: r.ok ? Color.green : Color.red2,
    font: Font.font(500, "17pt"), textDY: 32,
  });
}

// #57: the installer's backup of the internal memory on the card, DLZDATA/dlzmod-backup: {card, busy,
// present, size, partial, local} (dlzmod-server.js, DLZMOD_backupState), asked when the Mod page opens
// and after Delete Backup. {} until the first answer
function DLZMOD_backupState() {
  return DLZMOD_setBackupState.s || {};
}

function DLZMOD_setBackupState(s) {
  DLZMOD_setBackupState.s = s && typeof s === "object" ? s : {};
  const page = DLZMOD_page();
  if (page) page.about.syncInstall();
  if (page && page.visible) page.about.update();
}

// the Mod page's Backup row: [text, colour or null for grey]
function DLZMOD_backupRow() {
  const s = DLZMOD_backupState();
  if (s.card === undefined) return ["…", null];
  if (!s.card) return ["The mixer does not see the DLZDATA partition of its SD card", null];
  if (s.busy) return ["Not looked at while the mixer records", null];
  if (s.present) return [DLZMOD_size(s.size) + " in DLZDATA/dlzmod-backup", null];
  if (s.partial) return ["An unfinished backup (" + DLZMOD_size(s.partial) + ") is on the card", null];
  return ["None on the card: installing the mod again makes a new one", null];
}

// Delete Backup...: asked first, with the reminder to copy it to a computer
function DLZMOD_askBackupDelete() {
  const s = DLZMOD_backupState();
  if (!s.local || !(s.present || s.partial)) return;
  askConfirm(s.present
    ? "Delete the backup of the internal memory?\nIt is the internal memory as it was at the\ninstall; only installing again makes a new one.\nCopy it to a computer first, and keep it\nprivate: it holds the mixer's settings."
    : "Delete the unfinished backup?\nIt cannot be used. Installing the mod\nagain makes a new one.", {
    title: "Backup", font: Font.font(500, "17pt"), textDY: 32,
    buttons: [
      { text: "Delete", textStyle: { font: Font.font(600, "16pt") }, textColors: [Color.main, Color.white], colors: [Color.confirm, Color.main] },
      { text: "Cancel", textStyle: { font: Font.font(600, "16pt") } },
    ],
  }, () => $NET.cmd("DLZMOD_BACKUP_DELETE", {}));
}

// Delete Backup's answer: done, or why not (the new state follows)
function DLZMOD_backupResult(r) {
  if (!r) return;
  showMessage(r.text, {
    title: "Backup", textColor: r.ok ? Color.green : Color.red2, font: Font.font(500, "17pt"), textDY: 32,
  });
}

// The card's check before the FPGA loader failed (sd-system/dlzmod-cardcheck): no audio this start.
// Shown at every start while it fails, red as Mackie's failure popups; text from the check itself.
function DLZMOD_showCardNote(text) {
  if (!text) return;
  showMessage(text + "\nThe mixer has no sound now. Take the card out to use it normally.", {
    title: DLZMOD_tabLabel(), textColor: Color.red2, font: Font.font(500, "17pt"), textDY: 32,
  });
}

// {installed: "v0.1.0 (dev-b2f2852)", failed: "Last update not installed: ...", pending: {sum, version,
// approved} or null, local} (dlzmod-server.js, DLZMOD_updateStatusFrom), every start and after Install;
// installed and failed may be ""
function DLZMOD_setUpdateStatus(s) {
  DLZMOD_setUpdateStatus.s = s && typeof s === "object" ? s : {};
  const page = DLZMOD_page();
  if (page) page.about.syncInstall();
  if (page && page.visible) page.about.update();
}

function DLZMOD_updateFailed() {
  return (DLZMOD_setUpdateStatus.s || {}).failed || "";
}

// the update waiting for Install, or null
function DLZMOD_updatePending() {
  const p = (DLZMOD_setUpdateStatus.s || {}).pending;
  return p && p.sum ? p : null;
}

// the Mod page's Updates row: [text, colour or null for grey]
function DLZMOD_updateRow() {
  const p = DLZMOD_updatePending();
  if (p && p.approved) return [p.version + " installs at the next start: switch the mixer off and on", DLZMOD_accent()];
  const back = DLZMOD_updateRevertable();
  if (back && back.asked) return ["Goes back to " + back.version + " at the next start: switch the mixer off and on", DLZMOD_accent()];
  if (p && (DLZMOD_setUpdateStatus.s || {}).local) return ["Update " + p.version + " is on the card", DLZMOD_accent()];
  if (p) return ["Update " + p.version + " is on the card: install it on the mixer's own screen", DLZMOD_accent()];
  const r = DLZMOD_release();
  if (r.state === "checking") return ["Looking for a new version on GitHub...", null];
  if (r.state === "downloading") return ["Downloading " + (r.version || "the update") + "...", DLZMOD_accent()];
  if (r.state === "copying") return ["Copying " + (r.version || "the update") + " from the USB stick...", DLZMOD_accent()];
  if (DLZMOD_relOffline()) return ["No internet: connect the mixer to a network to check for updates", null];
  if (r.state === "newer") return [r.version + " is available (" + DLZMOD_size(r.size) + ")", DLZMOD_accent()];
  if (r.state === "full") return [r.version + " is out: it needs a full install with the installer image", DLZMOD_accent()];
  const failed = DLZMOD_updateFailed();
  if (failed) return [failed, Color.red2];
  if (r.state === "error") return [r.error.split("\n")[0], Color.red2];
  if (r.state === "current") return ["Up to date: " + r.version + " is the latest release", null];
  if (DLZMOD_external()) return ["Upload the update's .tar and .sig with the button below", null];
  return ["Copy the update's .tar and .sig to DLZDATA/dlzmod-update", null];
}

// #55: what the last check for a new release found (dlzmod-server.js, DLZMOD_relPublic: state,
// installed, version, size, summary, notes, error), at every load of the screen and after each step.
// A check or download this page asked for gets its answer here once it is over. Only a state that
// answers the request ends it: one the server sent echoes the request's ref, or comes after the
// state was seen running; a state that was already on its way ("Up to date" from before) is not it.
// A state from a server that started again since (its run mark changed) ends it too: the request
// went with the old server, and no answer to it will come
function DLZMOD_setRelease(s) {
  DLZMOD_setRelease.s = s && typeof s === "object" ? s : {};
  const r = DLZMOD_setRelease.s;
  const asked = DLZMOD_setRelease.asked;
  const running = r.state === "checking" || r.state === "downloading" || r.state === "copying";
  if (asked && running) DLZMOD_setRelease.seen = true;
  const restarted = DLZMOD_setRelease.run !== undefined && r.run !== undefined && r.run !== DLZMOD_setRelease.run;
  if (asked && !running && (DLZMOD_setRelease.seen || r.ref === DLZMOD_setRelease.ref || restarted)) {
    DLZMOD_setRelease.seen = false;
    DLZMOD_setRelease.asked = "";
    DLZMOD_relIdle();
    DLZMOD_releaseAnswer(asked, r);
  }
  DLZMOD_releaseSeen();
  DLZMOD_syncDots();
  const page = DLZMOD_page();
  if (page) page.about.syncInstall();
  if (page && page.visible) page.about.update();
}

function DLZMOD_release() {
  return DLZMOD_setRelease.s || {};
}

// a newer release (also one that needs a full install)
function DLZMOD_releaseNew() {
  const r = DLZMOD_release();
  return (r.state === "newer" || r.state === "full") && !!r.version;
}

// the mixer has no way out (dlzmod-server.js, DLZMOD_relOnline): Check and Download greyed out
function DLZMOD_relOffline() {
  return DLZMOD_release().online === false;
}

// Check for Updates... / Download Update... on the Mod page
function DLZMOD_releasePress() {
  if (DLZMOD_release().state === "newer" && !DLZMOD_updatePending()) return DLZMOD_askRelease(DLZMOD_release());
  DLZMOD_releaseSend("check");
}

function DLZMOD_releaseSend(op) {
  DLZMOD_setRelease.asked = op;
  DLZMOD_setRelease.seen = false;
  DLZMOD_setRelease.run = DLZMOD_release().run;   // the server this request goes to
  // from the clock, so a phone's first request (its own count) never carries the screen's number
  DLZMOD_setRelease.ref = Math.max((DLZMOD_setRelease.ref || 0) + 1, Date.now());
  DLZMOD_relBusy(op);
  $NET.cmd("DLZMOD_RELEASE", { op: op, ref: DLZMOD_setRelease.ref });
}

// Mackie's spinner popup while a check or a download asked from this page runs; closed by its answer
// (DLZMOD_setRelease), or after a while without one (the server restarted, the connection dropped)
function DLZMOD_relBusy(op) {
  DLZMOD_relIdle();
  const v = DLZMOD_release().version;
  DLZMOD_relBusy.popup = new PopupShowProgress(app, {
    title: "", icon: $FA.download,
    text: op === "download" ? "Downloading " + (v || "the update") + "…"
      : op === "usb" ? "Copying the update from the USB stick…" : "Checking for updates…",
  });
  DLZMOD_relBusy.timer = setTimeout(() => {
    DLZMOD_setRelease.asked = "";
    DLZMOD_relIdle();
    showMessage("No answer from the mixer.\nTry again.", { title: "Updates" });
  }, (op === "check" ? 60 : 600) * 1000);
}

function DLZMOD_relIdle() {
  const p = DLZMOD_relBusy.popup;
  clearTimeout(DLZMOD_relBusy.timer);
  DLZMOD_relBusy.popup = null;
  if (p) p.close();
}

// what this page's check or download came to
function DLZMOD_releaseAnswer(op, r) {
  const title = "Updates";
  if (r.state === "error") return showMessage(r.error, { title: title });
  if (r.state === "full") {
    return showMessage(r.version + " is out, but it needs a full install with the installer image:\n" +
      "see its release notes on GitHub.", { title: title });
  }
  if (r.state === "current") {
    return showMessage("Up to date" + (r.installed ? ": " + r.installed : "") +
      (r.version ? "\nThe latest release is " + r.version + "." : ""), { title: title });
  }
  if (r.state === "none") return showMessage("There is no release on GitHub yet.", { title: title });
  if (op === "check" && r.state === "newer") return DLZMOD_askRelease(r);
  if (op === "usb" && r.state === "done") {
    // (the Install question comes from the server)
    if (r.error) return showMessage(r.error, { title: title });
    return;
  }
  if (op === "download" && r.state === "done") {
    // the mixer's own screen gets the Install question from the server; a browser is told where it is
    if (r.error) return showMessage(r.error, { title: title });
    if (DLZMOD_external()) {
      showMessage(r.version + " is on the mixer's card.\nTap Install on the mixer's screen, then switch the mixer off and on.",
        { title: title });
    }
  }
}

// #220: From USB Stick... (the mixer's own screen): the server copies the update from a FAT32 stick
// (dlzmod-server.js, DLZMOD_relUsb). Greyed out without one (hub key usb: 0 none, 1 FAT, 2 another
// file system); the line under the buttons says what it needs (DLZMOD_usbHint)
function DLZMOD_usbReady() {
  return Data.get("usb") === 1;
}

function DLZMOD_usbPress() {
  if (DLZMOD_usbReady()) DLZMOD_releaseSend("usb");
}

// the line under the Mod page's buttons: what a stick needs, nothing once a FAT one is in
function DLZMOD_usbHint() {
  const usb = Data.get("usb");
  if (usb === 1) return "";
  if (usb === 2) return "This USB stick is not FAT32: the mixer cannot read it";
  return "USB stick: FAT32, the update in a folder dlzmod-update";
}

// Download's question, laid out as the Install question (DLZMOD_askUpdate): the installed and the new
// version, the size and the first sentence of the release notes; Download, What's New and Later
function DLZMOD_askRelease(r) {
  if (!r || r.state !== "newer") return;
  const style = { textStyle: { font: Font.font(600, "16pt") } };
  askConfirm("", {
    title: DLZMOD_tabLabel() + " update", w: 760, h: 420, font: Font.font(500, "17pt"), textDY: 32,
    paintCustom: function (t) {
      const x = this.w / 2 | 0;
      const big = { font: Font.font(500, "18pt"), align: "center", valign: "middle" };
      t.drawText($FA.arrow_to_top, x, 92, { font: Font.fa("36px"), color: Color.main, align: "center" });
      t.drawText(lang.CURRENT_VERSION, x, 136, Object.assign({ color: Color.white }, big));
      t.drawText(r.installed || "-", x, 168, Object.assign({ color: Color.main }, big));
      t.drawText(lang.UPDATE_VERSION, x, 204, Object.assign({ color: Color.white }, big));
      t.drawText(r.version + "  (" + DLZMOD_size(r.size) + ")", x, 236, Object.assign({ color: Color.main }, big));
      DLZMOD_wrap(t, r.summary || "", Font.font(500, "13pt"), this.w - 80).slice(0, 2).forEach((line, i) =>
        t.drawText(line, x, 274 + i * 24, { color: "#AAAAAA", font: Font.font(500, "13pt"), align: "center", valign: "middle" }));
    },
    buttons: [
      Object.assign({ text: "Download", textColors: [Color.main, Color.white], colors: [Color.confirm, Color.main],
        onPress: function () {
          this.parent.destroy();
          DLZMOD_releaseSend("download");
        } }, style),
      Object.assign({ text: "What's New", onPress: function () {
        this.parent.destroy();
        DLZMOD_releaseNotes(r);
      } }, style),
      Object.assign({ text: "Later", onPress: function () {
        this.parent.destroy();
      } }, style),
    ],
  });
}

// text cut into lines that fit max px in the font (words kept whole; a word longer than a line gets
// a line of its own). On the mixer (glesgui, $ENV.isNode) measureText gives no usable width (one word
// per line [device]): Mackie's own popups wrap by a character count there (Util.wrapText), and so
// does this, at 10 px a character (13pt: about 9 [static, Mackie's 45 characters at 15pt])
function DLZMOD_wrap(t, text, font, max) {
  const byLength = typeof $ENV !== "undefined" && $ENV && $ENV.isNode;
  if (!byLength) t.font = font;
  const fits = byLength ? (s) => s.length <= (max / 10 | 0) : (s) => t.measureText(s).width <= max;
  const out = [];
  for (const para of String(text).split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const next = line ? line + " " + word : word;
      if (!line || fits(next)) {
        line = next;
        continue;
      }
      out.push(line);
      line = word;
    }
    out.push(line);
  }
  return out;
}

// What's New: the release notes on pages of their own (the screen has no scrolling text), < and >
// to turn, Download and Close
function DLZMOD_releaseNotes(r) {
  const W = 900, H = 520, TOP = 70, LINE = 26, BOTTOM = 84;
  const per = (H - TOP - BOTTOM) / LINE | 0;
  if (DLZMOD_releaseNotes.popup) return;
  DLZMOD_releaseNotes.popup = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup, page: 0, lines: null,
    initWidgets: function () {
      new E1Button(this, {
        anchors: [24, null, null, 22], size: [140, 50], text: "<",
        onPress: () => this.show(this.page - 1),
        getState: function () {
          this.enabled = this.parent.page > 0;
        },
      });
      new E1Button(this, {
        anchors: [176, null, null, 22], size: [140, 50], text: ">",
        onPress: () => this.show(this.page + 1),
        getState: function () {
          this.enabled = this.parent.page < this.parent.pages() - 1;
        },
      });
      new E1Button(this, {
        anchors: [null, null, 212, 22], size: [180, 50], text: "Download",
        visible: r.state === "newer" && !DLZMOD_updatePending(),
        onPress: () => {
          this.close();
          DLZMOD_releaseSend("download");
        },
      });
      new E1Button(this, {
        anchors: [null, null, 24, 22], size: [180, 50], text: lang.CLOSE || "Close",
        onPress: () => this.close(),
      });
    },
    onDestroy: function () {
      DLZMOD_releaseNotes.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
      DLZMOD_repaintSoon();
    },
    pages: function () {
      return this.lines ? Math.max(1, Math.ceil(this.lines.length / per)) : 1;
    },
    show: function (page) {
      this.page = Math.max(0, Math.min(page, this.pages() - 1));
      this.update();
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      const font = Font.font(500, "13pt");
      if (!this.lines) this.lines = DLZMOD_wrap(t, r.notes || r.summary || "No release notes.", font, W - 64);
      const n = this.pages();
      t.drawText("What's New in " + r.version + (n > 1 ? "  " + (this.page + 1) + "/" + n : ""), W / 2 | 0, 36,
        { color: Color.white, font: Font.font(600, "18pt"), align: "center", valign: "middle" });
      this.lines.slice(this.page * per, (this.page + 1) * per).forEach((line, i) =>
        t.drawText(line, 32, TOP + i * LINE + LINE / 2, { color: Color.white, font: font, align: "left", valign: "middle" }));
      // the first paint knows the lines: the buttons' states follow
      if (!this.painted) {
        this.painted = !0;
        setTimeout(() => this.update(), 0);
      }
    },
  });
}

// #55: a small red dot on the cogwheel, the mod's Settings tab and its Mod sub-tab while a new
// version is out that the Mod page has not shown yet (dlzmod.updateSeen); on the mixer's own screen
// only, never a popup. Opening the Mod page clears it until the next version
function DLZMOD_dot(button) {
  if (!button) return null;   // (a tab not there: no dot, never a broken Settings page)
  const d = new Widget(button, {
    anchors: [null, 6, 6], size: [12, 12], opaque: !1, visible: !1,
    paint: function (t) {
      t.fillStyle = Color.red2;
      t.fillCircle(6, 6, 6);
    },
  });
  (DLZMOD_dot.all || (DLZMOD_dot.all = [])).push(d);
  d.setVisible(DLZMOD_dotOn());
  return d;
}

function DLZMOD_dotOn() {
  return !DLZMOD_external() && DLZMOD_releaseNew() && DLZMOD_release().version !== Data.get("dlzmod.updateSeen");
}

function DLZMOD_syncDots() {
  const on = DLZMOD_dotOn();
  for (const d of DLZMOD_dot.all || []) {
    if (!!d.visible === on) continue;
    d.setVisible(on);
    if (d.parent) d.parent.update();
  }
}

// the Mod page on the mixer's screen shows the new version: its dot goes
function DLZMOD_releaseSeen() {
  const page = DLZMOD_page();
  if (DLZMOD_external() || !DLZMOD_releaseNew() || !page || !page.about.globalVisible()) return;
  const v = DLZMOD_release().version;
  if (Data.get("dlzmod.updateSeen") !== v) Data.set("dlzmod.updateSeen", v);
  DLZMOD_syncDots();
}

// #114: Upload Update... (Mod page, in a browser): the browser's file picker for the update's two files.
// In the page while open (a picker outside it can be dropped by some browsers before it answers); the
// one of an earlier press (cancelled: no answer) goes. Not while one is being sent
function DLZMOD_uploadPick() {
  const s = DLZMOD_uploadPick;
  if (DLZMOD_uploadBusy()) return;
  if (s.input) s.input.remove();
  const input = (s.input = document.createElement("input"));
  input.type = "file";
  input.multiple = !0;
  input.accept = ".tar,.sig";
  input.hidden = !0;
  input.onchange = () => {
    const files = Array.from(input.files || []);
    input.remove();
    s.input = null;
    DLZMOD_uploadFiles(files);
  };
  document.body.appendChild(input);
  input.click();
}

// the chosen files: {tar, sig}, or what is wrong with them (the server checks the same again)
function DLZMOD_uploadCheck(files) {
  const tar = files.filter((f) => /\.tar$/i.test(f.name));
  const sig = files.filter((f) => /\.tar\.sig$/i.test(f.name));
  if (files.length !== 2 || tar.length !== 1 || sig.length !== 1) {
    return "Choose both files of the update together:\nits dlzmod-....tar and its .tar.sig.";
  }
  const t = tar[0];
  const s = sig[0];
  if (!/^dlzmod-[A-Za-z0-9][A-Za-z0-9._+-]{0,80}\.tar$/.test(t.name) || t.name.includes("..")) {
    return t.name + " is not a mod update.\n(A copy the browser renamed, like \"(1)\", is not taken.)";
  }
  if (s.name !== t.name + ".sig") return s.name + " is not the signature of " + t.name + ".";
  if (s.size !== 64) return s.name + " is not a signature file.";
  if (!t.size || t.size > 64 * 1024 * 1024) return t.name + " is not a mod update (wrong size).";
  return { tar: t, sig: s };
}

// sent as one request (dlzmod-server.js, DLZMOD_updateUpload): the signature, then the package. A
// Blob of the two files: the browser sends them from disk, not read into the page first. One at a
// time from this page
function DLZMOD_uploadFiles(files) {
  const s = DLZMOD_uploadFiles;
  const title = "Upload Update";
  if (DLZMOD_uploadBusy()) return;
  const f = DLZMOD_uploadCheck(files);
  if (typeof f === "string") return showMessage(f, { title: title });
  askConfirm("Send " + f.tar.name + " (" + DLZMOD_size(f.tar.size) + ") to the mixer?\n" +
    "The mixer's screen then asks to install it.", { title: title }, () => {
    if (s.busy) return;
    s.busy = !0;
    showToast("Sending: " + f.tar.name);
    fetch("/dlzmod-update-upload", { method: "POST", cache: "no-store", body: new Blob([f.sig, f.tar]),
      headers: { "Content-Type": "application/octet-stream", "X-Dlzmod-Name": f.tar.name } })
      .then((r) => r.text().then((text) => showMessage(DLZMOD_uploadReply(r, text), { title: title })))
      .catch(() => showMessage("The upload did not get through. Try again.", { title: title }))
      .finally(() => (s.busy = !1));
  });
}

// an update being sent from this page: says so; true: stop there
function DLZMOD_uploadBusy() {
  if (!DLZMOD_uploadFiles.busy) return !1;
  showMessage("An update is being sent to the mixer.\nWait for its answer.", { title: "Upload Update" });
  return !0;
}

// what the mixer answered, for the popup: the upload's own text (text/plain); the pairing gate's
// pages (HTML: no longer paired, control from other devices off) get a sentence instead
function DLZMOD_uploadReply(r, text) {
  const plain = /^text\/plain/i.test((r.headers && r.headers.get("content-type")) || "");
  if (plain && text) return text;
  if (r.ok) return "Sent.";
  if (r.status === 403 || r.status === 421) {
    return "This browser is not paired with the mixer any more,\nor control from other devices is off. Reload this page.";
  }
  return "The mixer refused it (HTTP " + r.status + ").";
}

// the installed build as the update popup names it ("v0.1.0" on a release card, the stamped VERSION
// until the server has sent it)
function DLZMOD_installed() {
  return (DLZMOD_setUpdateStatus.s || {}).installed || DLZMOD_version();
}

function DLZMOD_page() {
  return typeof app !== "undefined" && app.pageSettings && app.pageSettings.dlzmod;
}

// On the device a closed popup stays on screen until the page below it draws again: on the Mod page,
// which draws nothing until its next status, up to 3 s [device] (notes/modding-guide.md). A repaint
// of the page right after it closes, only while the page is on screen; and of the message bar, which
// the cleared foreground layer took along.
function DLZMOD_repaintSoon() {
  setTimeout(() => {
    const page = DLZMOD_page();
    if (page && page.globalVisible()) page.update();
    if (DLZMOD_messageBar.bar) DLZMOD_messageBar.bar.update();
  }, 0);
}

// every popup ends in onDestroy (a button, close(), a tap outside it): Mackie's own runs first, then
// the repaint
function DLZMOD_hookPopups() {
  if (DLZMOD_hookPopups.done) return;
  DLZMOD_hookPopups.done = !0;
  const destroyed = PopupWindow.prototype.onDestroy;
  PopupWindow.prototype.onDestroy = function () {
    destroyed.call(this);
    DLZMOD_repaintSoon();
  };
}

// Mod page under Settings, after About. Unlike Mackie's pages (829 x 392 with wide margins) it fills
// the Settings area with 12 px margins: on the device the knob panel leaves Settings 938 px, and with
// the header shown 464 px below the tab bar (measured in the sandbox), so 914 x 440. Sub-tabs in the
// style of Settings' own tab bar sit above one of six pages of panels: Display (Screen + Meters),
// Colors, Time, Network, Remote, Mod. Laid out for the header shown; with it hidden Mackie's centring (anchors) splits the
// extra 30 px above and below. glesgui only has Proxima Nova Light/Regular/Semibold: use font weights
// 300-600.
function DLZMOD_settingsPage(parent, y) {
  DLZMOD_initKeys();
  DLZMOD_hookPopups();
  DLZMOD_hookMessages();
  Data.regWidget("dlzmod.hideHeader", DLZMOD_applyHeader);   // also when changed from a browser
  Data.regWidget("dlzmod.meterMarks", DLZMOD_applyMeterMarks);
  for (const k of ["dlzmod.theme", "dlzmod.bgColor", "dlzmod.faderColor"]) Data.regWidget(k, DLZMOD_themeChanged);
  Data.regWidget("dlzmod.spectrum", DLZMOD_rtaSwitched);
  Data.regWidget("dlzmod.updateSeen", DLZMOD_syncDots);
  const top = 44 + 8;   // sub-tabs (44) and a gap, then the panels
  return new Widget(parent, {
    anchors: [0, y, null, null, !0, !0],
    size: [914, top + DLZMOD_panelH()],
    opaque: !1,
    paint: function () {},   // only the tabs and panels, the page's black between them
    _constructor: function () {
      this.sub = 0;
      // in a browser no Network and Remote: only the mixer's own screen changes those (the server
      // refuses them from other devices)
      const names = ["Display", "Colors", "Time", "Network", "Remote", "Mod"];
      const shown = DLZMOD_external() ? [0, 1, 2, 5] : [0, 1, 2, 3, 4, 5];
      this.tabs = shown.map((i, k) => new ToggleButton(this, {
        anchors: [k * 153, 0], w: 149, h: 44, text: names[i], opaque: !1,
        colors: [Color.buttonBg, DLZMOD_accent()], textColor: Color.subNavButtonText, textColorON: Color.black,
        textStyle: { align: "left", valign: "middle", x: 7, y: 23, offsetX: 0, offsetY: 0, font: Font.font(600, "18px") },
        onToggleON: () => this.setSub(i), getVal: () => this.sub === i,
      }));
      DLZMOD_dot(this.tabs[shown.indexOf(5)]);   // #55: a new version out
      this.screen = DLZMOD_screenPanel(this, 0, top, 290);
      this.meters = DLZMOD_metersPanel(this, 290 + 12, top, 914 - 290 - 12);
      this.colours = DLZMOD_coloursPanel(this, 0, top, 914);
      this.time = DLZMOD_timePanel(this, 0, top, 914);
      this.network = DLZMOD_networkPanel(this, 0, top, 914);
      this.pair = DLZMOD_pairPanel(this, 0, top, 914);
      this.about = DLZMOD_aboutPanel(this, 0, top, 914);
      this.groups = [[this.screen, this.meters], [this.colours], [this.time], [this.network], [this.pair],
        [this.about]];
      this.setSub(0);
      // the Network and Remote Control panels' status, every 3 s while one is on screen (the PIN
      // changes after each pairing); the Time panel's (the time now)
      setInterval(() => {
        if (this.network.globalVisible() || this.pair.globalVisible()) $NET.cmd("DLZMOD_NET", { op: "status" });
        if (this.time.globalVisible()) $NET.cmd("DLZMOD_TIME", { op: "status" });
      }, 3000);
    },
    setSub: function (i) {
      this.sub = i;
      if (this.pair) this.pair.revealPin(!1);   // leaving or opening Remote Control hides the PIN
      this.groups.forEach((g, j) => g.forEach((p) => p.setVisible(j === i)));
      if (i === 2) $NET.cmd("DLZMOD_TIME", { op: "status" });
      if (i === 3 || i === 4) $NET.cmd("DLZMOD_NET", { op: "status" });
      if (i === 5) {
        $NET.cmd("DLZMOD_RELEASE", { op: "status" });
        $NET.cmd("DLZMOD_NET", { op: "status" });   // Diagnostic Logging's state (#302)
        $NET.cmd("DLZMOD_BACKUP", {});   // the installer's backup (#57)
        DLZMOD_releaseSeen();
      }
      this.update();
    },
    onShow: function () {
      this.pair.revealPin(!1);
      $NET.cmd("DLZMOD_NET", { op: "status" });
      $NET.cmd("DLZMOD_TIME", { op: "status" });
      $NET.cmd("DLZMOD_RELEASE", { op: "status" });
      if (this.sub === 5) $NET.cmd("DLZMOD_BACKUP", {});
      if (this.sub === 5) setTimeout(DLZMOD_releaseSeen, 0);
    },
  });
}

// #23: which level each channel knob (XS) or fader (full-size), and each knob next to the screen on
// the Overview, controls (Settings, Knobs / Faders; the server moves the channel knobs' levels,
// DLZMOD_ctlRemap in dlzmod-server.js; the Overview's knob list here, DLZMOD_ctlSideKnobs). The
// levels a control can take, as the Overview names them (the channels, then the phones), and the
// controls with the level each has in stock: the channel knobs or faders as printed on the mixer
// (faderlink's table, notes/components/faderlink.md "Faders"), then the knobs next to the screen as
// the Overview sets them (MainMixer's setKnobs: the phones, on the XS also 9/10 and 11/12).
function DLZMOD_ctlChannels() {
  // the phones by number, with a headphone before it (DLZMOD_ctlIcon)
  const ph = (n) => ["a." + n, String(n + 1)];
  return LITE_MODE
    ? [["i.0", "1"], ["i.1", "2"], ["p.0", "3/4"], ["p.1", "5/6"], ["s", "7/8"], ["v.0", "9/10"], ["v.1", "11/12"],
      ["m", "LR"], ph(0), ph(1)]
    : [["i.0", "1"], ["i.1", "2"], ["i.2", "3"], ["i.3", "4"], ["p.0", "5/6"], ["p.1", "7/8"], ["p.2", "9/10"],
      ["s", "11/12"], ["m", "LR"], ph(0), ph(1), ph(2), ph(3)];
}

function DLZMOD_ctlControls() {
  const side = (n, p) => ["Side knob " + n, p];
  return LITE_MODE
    ? [["Knob 1", "i.0"], ["Knob 2", "i.1"], ["Knob 3", "p.0"], ["Knob 4", "p.1"], ["Knob 5", "s"],
      side(1, "a.0"), side(2, "a.1"), side(3, "v.0"), side(4, "v.1")]
    : [["Fader 1", "i.0"], ["Fader 2", "i.1"], ["Fader 3", "i.2"], ["Fader 4", "i.3"], ["Fader 5/6", "p.0"],
      ["Fader 7/8", "p.1"], ["Fader 9/10", "p.2"], ["Fader 11/12", "s"], ["Master fader", "m"],
      side(1, "a.0"), side(2, "a.1"), side(3, "a.2"), side(4, "a.3")];
}

// how many of the controls are channel knobs or faders (the rest are next to the screen)
function DLZMOD_ctlKnobs() {
  return LITE_MODE ? 5 : 9;
}

function DLZMOD_ctlTabLabel() {
  return LITE_MODE ? "Knobs" : "Faders";
}

// The channel each control controls, in the order of DLZMOD_ctlControls. dlzmod.controls holds the
// controls set elsewhere as "stock=channel" pairs ("s=m,m=s"; "" = stock), keyed by the stock channel
// so a backup means the same on both models. As the server reads it (DLZMOD_ctlMap there): a pair
// that does not fit this model is left out, and a value that gives one channel two controls counts
// as stock.
function DLZMOD_ctlMap() {
  const stock = DLZMOD_ctlControls().map((c) => c[1]);
  const chans = DLZMOD_ctlChannels().map((c) => c[0]);
  const map = stock.slice();
  for (const pair of String(Data.get("dlzmod.controls") || "").split(",")) {
    const [from, to] = pair.split("=");
    const n = stock.indexOf(from);
    if (n >= 0 && chans.includes(to)) map[n] = to;
  }
  return new Set(map).size === map.length ? map : stock;
}

function DLZMOD_ctlGet(n) {
  return DLZMOD_ctlMap()[n];
}

// A channel another control has already: the two swap, so no two controls ever fight over one
// level (they send absolute positions: each move would jump it) and no channel loses its control
// by accident.
function DLZMOD_ctlSet(n, prefix) {
  const stock = DLZMOD_ctlControls().map((c) => c[1]);
  const l = DLZMOD_ctlMap();
  const other = l.indexOf(prefix);
  if (other >= 0 && other !== n) l[other] = l[n];
  l[n] = prefix;
  Data.set("dlzmod.controls", l.map((p, i) => (p === stock[i] ? "" : stock[i] + "=" + p)).filter((x) => x).join(","));
}

// XS: a strip whose channel has no knob gets the fader on the screen (stock: the virtual strips and
// LR), one with a knob not (patch.py, the strip's sync). The full-size keeps stock: a fader for every
// channel, none on the screen. Strips seen here are synced again when the choice changes.
// In a browser (#157) every Overview strip has it, with a control on the mixer or not: the virtual
// strips' layout and the same `<channel>.mix` write (DLZMOD_browserFader). Not the Aux page's copies.
function DLZMOD_ctlScreen(strip) {
  if (DLZMOD_external() && strip && strip.sl && !strip.noMarks) return !0;
  const stockScreen = strip.type === E_CH_TYPE.VIRTUAL || (!!LITE_MODE && strip.type === E_CH_TYPE.MASTER);
  const prefix = String(strip.prefix || "").replace(/\.$/, "");
  if (!LITE_MODE || !DLZMOD_ctlChannels().some((c) => c[0] === prefix)) return stockScreen;
  (DLZMOD_ctlScreen.strips || (DLZMOD_ctlScreen.strips = new Set())).add(strip);
  if (!DLZMOD_ctlScreen.hooked) {
    DLZMOD_ctlScreen.hooked = !0;
    Data.regWidget("dlzmod.controls", () => DLZMOD_ctlScreen.strips.forEach((s) => s.sync && s.sync(!0)));
  }
  return !DLZMOD_ctlMap().slice(0, DLZMOD_ctlKnobs()).includes(prefix);
}

// #157: the fader a browser shows for a channel that has a control on the mixer (patch.py, the strip's
// sync). A drag writes what one of Mackie's own faders writes, `Data.set("<channel>.mix", ...)`: the
// key a knob or fader on the mixer moves, so the two follow each other's last move (neither has a
// motor, so the other control stays where it is, as with stock's screen fader and a control). The
// knob takes the channel's colour as the virtual strips' does, LR's stays white as stock's LR.
function DLZMOD_browserFader(strip) {
  if (!DLZMOD_external() || !strip || !strip.sl || strip.noMarks) return;
  strip.sl.colored = strip.type !== E_CH_TYPE.MASTER;
}

// the colour as the Overview has it (Mackie's palette; the phones Mackie's getAuxColor); a light grey
// when none
function DLZMOD_ctlColor(prefix) {
  const aux = /^a\.(\d)$/.exec(prefix);
  if (aux && typeof getAuxColor === "function") return getAuxColor(Number(aux[1])) || "#c2c2c2";
  return (Data.has(prefix + ".color") && Color.channel[Data.get(prefix + ".color")]) || "#c2c2c2";
}

// The Overview's knobs next to the screen (MainMixer's setKnobs, patch.py): one set to another level
// than stock shows and moves that one. Not with the level's own key: a channel knob that stock has on
// that level sends the same key, and the server takes it for that knob's (DLZMOD_ctlRemap). So through
// the stand-ins of #238 (DLZMOD_knobs), and the steps go on the level here, on the mixer's own law
// (Data.get gives the level as the Overview's panel does, 0-1).
function DLZMOD_ctlSideKnobs(list) {
  const ctls = DLZMOD_ctlControls(), k = DLZMOD_ctlKnobs(), map = DLZMOD_ctlMap();
  const chans = DLZMOD_ctlChannels();
  const out = (list || []).slice();
  for (let n = 0; k + n < ctls.length; n++) {
    const p = map[k + n], c = chans.find((x) => x[0] === p);
    if (!out[n] || p === ctls[k + n][1] || !c) continue;
    const key = p + ".mix";
    const col = () => DLZMOD_ctlColor(p);
    const aux = /^a\.(\d)$/.exec(p);
    const sub = p === "m" ? "LR" : aux ? lang.PHONES_ + " " + (Number(aux[1]) + 1) : lang.CHANNEL_ + " " + c[1];
    out[n] = Object.assign({}, out[n], { title: () => "", subTitle: () => sub, value: () => Data.get(key),
      keys: [key], color: col, control: { key: key, color: col() }, stepKey: key });
  }
  return DLZMOD_knobs(out);
}

// #259: the Overview's strips in the order of the channel knobs or faders (the first strip is what
// knob or fader 1 has, ...), then the strips without one in stock order. A channel knob or fader on
// a phones mix gets a phones strip in its place (DLZMOD_ctlPhonesStrips); phones strips without one
// stay hidden. The order goes to Mackie's GenericMixer (its order, as arrange reads it): indexes into
// the mixer's strips.
function DLZMOD_ctlOrder(mixer) {
  const ws = (mixer && mixer.widgets) || [], map = DLZMOD_ctlMap();
  const at = (p) => ws.findIndex((w) => w && String(w.prefix || "") === p + ".");
  const order = [];
  for (let n = 0; n < DLZMOD_ctlKnobs(); n++) {
    const i = at(map[n]);
    if (i >= 0 && !order.includes(i)) order.push(i);
  }
  ws.forEach((w, i) => {
    if (w && !w.DLZMOD_phones && !order.includes(i)) order.push(i);
  });
  return order;
}

// The order applied; more strips than fit (a phones strip on the XS) all get narrower, as Mackie's
// Aux page does with its strips (w, then calcAnchors), so none ends up off the screen. Never throws:
// the Overview stays as it is.
function DLZMOD_ctlArrange(mixer) {
  try {
    const ws = mixer.widgets, m = mixer.margin || 0, order = DLZMOD_ctlOrder(mixer);
    ws.forEach((w) => {
      if (w.DLZMOD_w == null) w.DLZMOD_w = w.w;
    });
    const need = order.reduce((s, i) => s + ws[i].DLZMOD_w + m, -m);
    const fit = mixer.w > 0 && need > mixer.w ? Math.floor((mixer.w + m) / order.length) - m : 0;
    ws.forEach((w, i) => {
      const nw = fit && order.includes(i) ? Math.min(fit, w.DLZMOD_w) : w.DLZMOD_w;
      if (w.w !== nw) {
        w.w = nw;
        w.calcAnchors && w.calcAnchors();
      }
    });
    mixer.setOrder(order);
  } catch (e) {
    console.error("DLZMOD_ctlArrange", e);
  }
}

// The phones strips, added to the Overview's mixer after Mackie's (MainMixer's initStrips,
// patch.py): one for each phones mix, the width of a strip, in the phones' colour, with the level
// as a position (as the strips' own) and in dB, the headphone and its number. No meter: the mixer
// sends none for the phones. Not in allStrips (Mackie's lists stay as they are). A tap selects it and
// a double tap opens its page, as Mackie's strips (DLZMOD_ctlMark).
function DLZMOD_ctlPhonesStrips(mixer) {
  try {
    if (mixer.DLZMOD_phonesDone) return;
    mixer.DLZMOD_phonesDone = !0;
    const n = typeof chConfig === "object" && chConfig.aux > 0 ? chConfig.aux : LITE_MODE ? 2 : 4;
    const w0 = (mixer.widgets[0] && mixer.widgets[0].w) || (LITE_MODE ? _DimsLite.stripWidth : _Dims.stripWidth);
    for (let a = 0; a < n; a++) {
      const key = "a." + a + ".";
      const s = new Widget(mixer, { w: w0, bgColor: Color.stripBg, paint: function (t) {
        DLZMOD_ctlPhonesPaint(this, t, a);
      } });
      s.setAnchors(null, 0, null, 0);
      s.prefix = key;
      s.DLZMOD_phones = !0;
      s.isSelected = () => DLZMOD_ctlMarked() === a;
      s.select = () => {};
      s.ondown = () => IS_LOCKED() || DLZMOD_ctlMark(mixer, a);
      s.ondouble = () => DLZMOD_ctlOpen(key.slice(0, -1));
      s.regKey(key + "mix");
      s.regKey(key + "color");
    }
    // Mackie's strips: not shown selected while a phones strip is, and a tap on one ends that
    for (const w of mixer.widgets) {
      if (w.DLZMOD_phones || typeof w.ondown !== "function") continue;
      const down = w.ondown, own = w.isSelected;
      w.isSelected = function () {
        return DLZMOD_ctlMarked() < 0 && (own ? own.apply(this, arguments) : SELECTED() === this);
      };
      w.ondown = function () {
        DLZMOD_ctlMark(mixer, -1);
        return down.apply(this, arguments);
      };
    }
    mixer.order = DLZMOD_ctlOrder(mixer);
    // a new choice (here or from a browser): the strips, and the knobs next to the screen when the
    // Overview shows (their labels and what a tap on their box opens agree again)
    Data.regWidget("dlzmod.controls", () => {
      DLZMOD_ctlArrange(mixer);
      try {
        if (app.curPage === E_PAGE.OVERVIEW && mixer.setKnobs) mixer.setKnobs();
      } catch (e) {
        console.error("DLZMOD_ctlPhonesStrips", e);
      }
    });
  } catch (e) {
    console.error("DLZMOD_ctlPhonesStrips", e);
  }
}

// The Channel page's row of channels (Mackie's ChSelector, patch.py) in the Overview's order, with
// a channel in each phones strip's place: the first one without a knob or fader (after a swap the
// one that left that knob), so every other place still matches its knob or fader and the Overview,
// and no channel is left out. The row is set again when the choice changes.
function DLZMOD_ctlChOrder(sel, list) {
  try {
    if (!sel.DLZMOD_hooked) {
      sel.DLZMOD_hooked = !0;
      Data.regWidget("dlzmod.controls", () => sel.setStrips(sel.DLZMOD_all || []));
    }
    sel.DLZMOD_all = list.slice();
    const map = DLZMOD_ctlMap(), k = DLZMOD_ctlKnobs();
    const of = (p) => list.find((s) => s && s.prefix === p + ".");
    const knobs = map.slice(0, k).map(of);
    const rest = list.filter((s) => !knobs.includes(s));
    const out = knobs.map((s) => s || rest.shift()).filter((s) => s);
    return out.concat(rest);
  } catch (e) {
    console.error("DLZMOD_ctlChOrder", e);
    return list;
  }
}

// The phones strip shown selected: which (-1 none), the channel selected then, and its mixer;
// another channel selected since (a knob, the Channel page) ends it for good, and the mixer is
// painted again (Mackie repaints only the two channel strips).
var DLZMOD_ctlSel = { a: -1, was: null, m: null };

function DLZMOD_ctlMarked() {
  const sel = DLZMOD_ctlSel;
  if (sel.a < 0) return -1;
  if (typeof SELECTED === "function" && SELECTED() === sel.was) return sel.a;
  DLZMOD_ctlSel = { a: -1, was: null, m: null };
  if (sel.m && sel.m.update) setTimeout(() => sel.m.update(), 0);
  return -1;
}

function DLZMOD_ctlMark(mixer, a) {
  try {
    if (DLZMOD_ctlMarked() === a) return;
    DLZMOD_ctlSel = { a: a, was: SELECTED(), m: mixer };
    // the strips' layout follows their selection (the screen fader's buttons)
    mixer.widgets.forEach((w) => !w.DLZMOD_phones && w.sync && w.sync(!0));
    mixer.update();
  } catch (e) {
    console.error("DLZMOD_ctlMark", e);
  }
}

// A level's page, as stock opens it: a phones strip's double tap, a tap on a box of the knobs next
// to the screen. Phones: Mackie's Aux page for that mix (the box's own tap in stock; a second tap
// from there goes back to the Overview); a channel: selected, and its Channel page (a strip's
// double tap). Pro mode and unlocked only, as stock's box tap.
function DLZMOD_ctlOpen(p) {
  try {
    if ((typeof UI_IS_PRO === "function" && !UI_IS_PRO()) || IS_LOCKED() || Data.get("lock")) return;
    const aux = /^a\.(\d)$/.exec(p);
    if (aux) {
      const n = Number(aux[1]);
      if (app.curPage === E_PAGE.AUX && app.pageAux.aux === n) return void app.setPage(E_PAGE.OVERVIEW);
      app.pageAux.setAux(n);
      app.pageAux.sync();
      if (app.curPage !== E_PAGE.AUX) app.setPage(E_PAGE.AUX);
      app.panel && app.panel.update && app.panel.update();
      return;
    }
    const strip = allStrips.find((s) => s.prefix === p + ".");
    if (strip) {
      SELECT(strip);
      app.navBar.btns[1].onPress();
    }
  } catch (e) {
    console.error("DLZMOD_ctlOpen", e);
  }
}

// The boxes of the knobs next to the screen (Mackie's RightPanel, patch.py): a tap on box n opens
// the page of the level its knob has (true), a channel's too (stock: nothing for the XS's 9/10 and
// 11/12); a box on its stock phones mix keeps stock's tap (false).
function DLZMOD_ctlSideTap(n) {
  const k = DLZMOD_ctlKnobs(), ctls = DLZMOD_ctlControls(), map = DLZMOD_ctlMap();
  if (!(n >= 0) || k + n >= ctls.length || (map[k + n] === ctls[k + n][1] && DLZMOD_ctlPhones(map[k + n]))) return false;
  DLZMOD_ctlOpen(map[k + n]);
  return true;
}

// the box that has phones mix n now (the Aux page marks it); none has it (a channel knob or fader
// has it): a place far above the panel, so the mark is drawn nowhere
function DLZMOD_ctlSideSlot(n) {
  const i = DLZMOD_ctlMap().slice(DLZMOD_ctlKnobs()).indexOf("a." + n);
  return i >= 0 ? i : -99;
}

// never throws: a paint that fails leaves the rest of the Overview painting
function DLZMOD_ctlPhonesPaint(s, t, a) {
  try {
    DLZMOD_ctlPhonesDraw(s, t, a);
  } catch (e) {
    console.error("DLZMOD_ctlPhonesPaint", e);
  }
}

function DLZMOD_ctlPhonesDraw(s, t, a) {
  const bh = _Dims.botNameHeight, w = s.w, top = s.h - bh;
  const col = (typeof getAuxColor === "function" && getAuxColor(a)) || Color.gray;
  const v = Math.min(Math.max(Number(Data.get("a." + a + ".mix")) || 0, 0), 1);
  t.fRect(Color.stripBg, 0, 0, w, s.h);
  t.fRect(col, 0, 1, w, 2);
  // the level: a track with the position, as the strips' (mixPos), the dB under it
  const tw = 24, tx = (w - tw) / 2 | 0, ty = 14, th = top - ty - 48;
  t.fRect(Color.vuBg || "#3a3a3a", tx, ty, tw, th);
  const y = ty + (th - 2) * (1 - v) | 0;
  if (v > 0) t.fRect(col, tx, y, tw, ty + th - y);
  t.fillStyle = Color.white;
  t.fillPolygon(tx - 8, y + 1, 6, 3, 0);
  t.drawText(v2mixText(v), w / 2 | 0, top - 24,
    { color: Color.white, font: Font.font(500, "13pt"), align: "center", valign: "middle" });
  // the name area, as the strips' (paintBot): number top left, the headphone in the middle; selected
  // in Mackie's selected colours
  const sel = DLZMOD_ctlMarked() === a, txt = sel ? Color.black : Color.stripNameText;
  t.fRect(sel ? Color.stripNameBgSelected : Color.stripBg, 0, top, w, bh);
  t.fRect(Color.menuSeparator, 0, top, w, 2);
  if (!sel) {
    t.strokeStyle = Color.stripBorder;
    t.lineWidth = 1;
    t.beginPath();
    t.rect(.5, top + 2.5, w - 1, bh - 3);
    t.stroke();
  }
  t.drawText(String(a + 1), 4, s.h - 70,
    { color: txt, font: Font.font(500, "13pt"), align: "left", valign: "middle" });
  t.drawText(String.fromCharCode(0xe310), w / 2 | 0, s.h - 37,
    { color: sel ? Color.black : col, font: Font.mi("40px"), align: "center", valign: "middle" });
  t.drawText("Phones", w / 2 | 0, s.h - 10,
    { color: sel ? Color.black : Color.white, font: Font.font(600, "10pt"), align: "center", valign: "middle" });
}

// the channel's text: its number and the name the owner gave it, as on the Overview (only the
// number when it has none)
function DLZMOD_ctlName(c, max) {
  const name = String((Data.has(c[0] + ".name") && Data.get(c[0] + ".name")) || "");
  return name ? c[1] + "  " + (max && name.length > max ? name.slice(0, max - 1).trimEnd() + ".." : name) : c[1];
}

// The phones get a headphone before their number, in the text's own colour: MaterialIcons' "headset"
// (U+E310), a font Mackie's app loads (Font.mi). Mackie's own sign (lang.PHONES_) is a colour emoji,
// which a selected button, black on green, would leave white. On buttons through E1Button's own icon
// (Mackie places it by the text's width, which the mixer's renderer gives there); elsewhere by the
// number of characters, as Mackie wraps its popups on the mixer (no measureText there).
function DLZMOD_ctlPhones(p) {
  return /^a\./.test(p);
}

function DLZMOD_ctlIcon(p) {
  return DLZMOD_ctlPhones(p) ? String.fromCharCode(0xe310) : null;
}

function DLZMOD_ctlIconParams() {
  return { iconFont: Font.mi("22px"), iconX: null, iconY: null, iconAlign: "center" };
}

// a level's text centred on cx, cy, with the headphone for the phones (about 0.55 em a character)
function DLZMOD_ctlDraw(t, p, text, font, px, cx, cy, color) {
  const icon = DLZMOD_ctlIcon(p);
  const x = icon ? cx + 12 : cx;
  t.drawText(text, x, cy, { color: color, font: font, align: "center", valign: "middle" });
  if (icon) t.drawText(icon, x - String(text).length * px * 0.55 / 2 - 14, cy - 1,
    { color: color, font: Font.mi("22px"), align: "center", valign: "middle" });
}

// The Knobs/Faders page under Settings: two of Mackie's windows. Left the channel knobs or faders,
// right the knobs next to the screen (on the Overview), each a row with a chooser in the style of
// Language and a bar in its level's colour, as the XS's LED bars; under them what has no control
// (XS: only its fader on the screen) or, the full-size swapped, that the strips keep their order, and
// a button back to stock.
function DLZMOD_controlsPage(parent, y) {
  DLZMOD_initKeys();
  const ctls = DLZMOD_ctlControls(), k = DLZMOD_ctlKnobs();
  const win = { bgColor: Color.bgDark, paint: PAINT_WINDOW_BG };
  // rows n = from .. to-1 of ctls, the chooser from x cx to 30 from the edge
  const rows = (w, from, to, top, rowH, cx) => {
    for (let n = from; n < to; n++) {
      new E1Button(w, {
        anchors: [cx, top + (n - from) * rowH], size: [w.w - cx - 30, rowH - 8], text: "",
        colors: [Color.buttonBg, Color.red2], textColorON: Color.white,
        textStyle: { font: Font.font(500, rowH < 50 ? "13pt" : "15pt") },
        ...DLZMOD_ctlIconParams(),
        regKey: ["dlzmod.controls"],
        paintOverlay: function (t) {
          t.fillStyle = "rgba(255,255,255,0.30)";
          t.fillPolygon(this.w - 14, this.h / 2 | 0, 6, 3, 0);
        },
        getState: function () {
          const p = DLZMOD_ctlGet(n);
          this.text = DLZMOD_ctlName(DLZMOD_ctlChannels().find((ch) => ch[0] === p), 13);
          this.icon = DLZMOD_ctlIcon(p);
        },
        onPress: () => DLZMOD_ctlPicker(n),
      });
    }
  };
  const labels = (t, from, to, top, rowH) => {
    for (let n = from; n < to; n++) {
      const cy = top + (n - from) * rowH + (rowH - 8) / 2 | 0;
      t.drawText(ctls[n][0], 30, cy - 4, { color: Color.white, font: Font.font(500, rowH < 50 ? "14pt" : "16pt"),
        align: "left", valign: "middle" });
      t.fRect(DLZMOD_ctlColor(DLZMOD_ctlGet(n)), 30, cy + (rowH < 50 ? 9 : 13), 40, 4);
    }
  };
  const lRow = k > 5 ? 41 : 64, lTop = k > 5 ? 14 : 34;
  const left = new Widget(parent, {
    anchors: [0, y, null, null, !0, !0], size: [430, 392], ...win,
    _constructor: function () {
      this.regKey(["dlzmod.controls"]);
      rows(this, 0, k, lTop, lRow, 170);
    },
    paint: function (t) {
      PAINT_WINDOW_BG.call(this, t);
      labels(t, 0, k, lTop, lRow);
    },
  });
  const rRow = 52, rTop = 66;
  const right = new Widget(parent, {
    anchors: [0, y, null, null, !0, !0], size: [390, 392], ...win,
    _constructor: function () {
      this.regKey(["dlzmod.controls"]);
      rows(this, k, ctls.length, rTop, rRow, 170);
      new E1Button(this, {
        anchors: [30, null, 30, 24], size: [null, 50], text: "Back to Default",
        textStyle: { font: Font.font(500, "14pt") }, colors: [Color.buttonBg, Color.main],
        onPress: () => Data.set("dlzmod.controls", ""),
        getState: function () {
          this.enabled = !!Data.get("dlzmod.controls");
        },
      });
    },
    paint: function (t) {
      PAINT_WINDOW_BG.call(this, t);
      t.drawText("Overview page", this.w / 2 | 0, 34,
        { color: Color.white, font: Font.font(600, "16pt"), align: "center", valign: "middle" });
      labels(t, k, ctls.length, rTop, rRow);
      // what has no control (on the XS one level, LR in stock: only its fader on the screen); the
      // strips on the Overview follow the controls (DLZMOD_ctlOrder)
      const map = DLZMOD_ctlMap();
      const none = DLZMOD_ctlChannels().filter((c) => !map.includes(c[0]))
        .map((c) => (DLZMOD_ctlPhones(c[0]) ? "Phones " : "") + c[1]);
      const note = none.length ? "On the screen only: " + none.join(", ") : "";
      if (note) t.drawText(note, this.w / 2 | 0, rTop + (ctls.length - k) * rRow + 8,
        { color: "#888888", font: Font.font(500, "12pt"), align: "center", valign: "middle" });
    },
  });
  return [left, right];
}

// One Mackie popup with two views, so going back and forth repaints nothing behind it:
// - pick: the channels as buttons like the Overview's strips (number and name, the channel's colour
//   along the bottom), the one the control has now in Mackie's green (a Mackie page, not the Mod
//   page), a taken one with its control's name in the corner. A free channel is set at once; a taken
//   one goes to
// - swap: what each of the two controls will control, old and new; Swap, or Back to pick.
function DLZMOD_ctlPicker(n) {
  if (DLZMOD_ctlPicker.popup) return;
  const ctls = DLZMOD_ctlControls();
  const chans = DLZMOD_ctlChannels();
  const ch = (p) => chans.find((c) => c[0] === p);
  const holder = (p) => ctls.findIndex((x, k) => DLZMOD_ctlGet(k) === p);
  const COLS = 3, BW = 260, BH = 64, GAP = 10, TOP = 70;
  const rows = Math.ceil(chans.length / COLS);
  const W = COLS * BW + (COLS - 1) * GAP + 48, H = TOP + rows * (BH + GAP) + 84;
  DLZMOD_ctlPicker.popup = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup, swap: null,
    initWidgets: function () {
      this.pickers = chans.map((c, i) => new E1Button(this, {
        anchors: [24 + (i % COLS) * (BW + GAP), TOP + (i / COLS | 0) * (BH + GAP)], size: [BW, BH],
        text: DLZMOD_ctlName(c), textStyle: { font: Font.font(500, "15pt") },
        icon: DLZMOD_ctlIcon(c[0]), ...DLZMOD_ctlIconParams(),
        colors: [Color.buttonBg, Color.main], textColorON: Color.black,
        getState: function () {
          this.state = holder(c[0]) === n;
        },
        paintOverlay: function (t) {
          t.fRect(DLZMOD_ctlColor(c[0]), 0, this.h - 5, this.w, 5);
          const k = holder(c[0]);
          if (k >= 0 && k !== n) t.drawText(ctls[k][0], this.w - 10, 15, { color: "#888888",
            font: Font.font(500, "11pt"), align: "right", valign: "middle" });
        },
        onPress: () => {
          const k = holder(c[0]);
          if (k === n) return this.close();
          if (k < 0) {
            DLZMOD_ctlSet(n, c[0]);
            return this.close();
          }
          this.view({ other: k, prefix: c[0], was: DLZMOD_ctlGet(n) });
        },
      }));
      this.cancel = new E1Button(this, {
        anchors: [null, null, 24, 20], size: [180, 50], text: lang.CANCEL,
        onPress: () => this.close(),
      });
      this.back = new E1Button(this, {
        anchors: [24, null, null, 20], size: [180, 50], text: "Back",
        onPress: () => this.view(null),
      });
      this.ok = new E1Button(this, {
        anchors: [null, null, 24, 20], size: [180, 50], text: "Swap",
        colors: [Color.main, Color.main], textColor: Color.black, textColorON: Color.black,
        onPress: () => {
          DLZMOD_ctlSet(n, this.swap.prefix);
          this.close();
        },
      });
      this.view(null);
    },
    view: function (swap) {
      this.swap = swap;
      this.pickers.forEach((b) => b.setVisible(!swap));
      this.cancel.setVisible(!swap);
      this.back.setVisible(!!swap);
      this.ok.setVisible(!!swap);
      this.update();
    },
    onDestroy: function () {
      DLZMOD_ctlPicker.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
      DLZMOD_repaintSoon();
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      const sw = this.swap;
      if (!sw) {
        t.drawText(ctls[n][0] + " controls", this.w / 2 | 0, 36, { color: Color.white,
          font: Font.font(600, "18pt"), align: "center", valign: "middle" });
        t.drawText("Taken by another control: you can swap the two.", 24, this.h - 45,
          { color: "#888888", font: Font.font(500, "12pt"), align: "left", valign: "middle" });
        return;
      }
      t.drawText("Swap " + ctls[n][0] + " and " + ctls[sw.other][0] + "?", this.w / 2 | 0, 36, { color: Color.white,
        font: Font.font(600, "18pt"), align: "center", valign: "middle" });
      // in the sentence the phones by word (grey text: no room for a drawn headphone)
      const word = (p) => (/^a\./.test(p) ? "Phones " : "") + ch(p)[1];
      t.drawText(word(sw.prefix) + " is on " + ctls[sw.other][0] + " now: that one gets " + word(sw.was) +
        " instead.", this.w / 2 | 0, 74, { color: "#888888", font: Font.font(500, "13pt"), align: "center", valign: "middle" });
      [[ctls[n][0], sw.was, sw.prefix], [ctls[sw.other][0], sw.prefix, sw.was]].forEach(([name, from, to], i) => {
        const y = 112 + i * 72;
        t.drawText(name, 60, y + 27, { color: Color.white, font: Font.font(600, "16pt"), align: "left", valign: "middle" });
        // both dark with the channel's colour along the bottom; the new one framed in it, white text
        const box = (p, x, on) => {
          const col = DLZMOD_ctlColor(p);
          t.fRect(on ? col : Color.buttonBg, x, y, 240, 54);
          t.fRect(Color.buttonBg, x + 2, y + 2, 236, 50);
          t.fRect(col, x, y + 49, 240, 5);
          DLZMOD_ctlDraw(t, p, DLZMOD_ctlName(ch(p), 12), Font.font(500, "14pt"), 19, x + 120, y + 25,
            on ? Color.white : "#888888");
        };
        box(from, 230, !1);
        t.drawText("→", 510, y + 27, { color: Color.white, font: Font.font(600, "20pt"), align: "center", valign: "middle" });
        box(to, 550, !0);
      });
    },
  });
}

// height of the Mod page's panels (see DLZMOD_settingsPage)
function DLZMOD_panelH() {
  return 388;
}

// text row of the Mod page's panels: title, grey line below
function DLZMOD_paintRow(t, x, y, title, sub, max, subColor) {
  t.drawText(title, x, y - 12, { color: Color.white, font: Font.font(500, "16pt"), align: "left", valign: "middle" });
  if (sub) t.drawText(sub, x, y + 14, { color: subColor || "#888888", font: Font.font(500, "12pt"), align: "left",
    valign: "middle", max: max });
}

// Mackie's window, a line on top in the Mod page's colour, the title
function DLZMOD_paintPanel(w, t, title, color, font) {
  PAINT_WINDOW_BG.call(w, t);
  t.fRect(DLZMOD_accent(), 0, 0, w.w, 4);
  t.drawText(title, w.w / 2 | 0, 40, { color: color, font: font, align: "center", valign: "middle" });
}

// same switch as Mackie's DEMO MODE, ON in the Mod page's colour, 24 px from the right edge of a panel w wide
function DLZMOD_switch(parent, w, y, key, apply) {
  return new Switcher(parent, {
    anchors: [w - 24 - 72, y], size: [72, 46], margin: 10,
    bgColors: [Color.buttonBg, DLZMOD_accent()], knobMargin: 0, key: key,
    onToggleON: apply, onToggleOFF: apply,
  });
}

// Mackie's segmented control, in the Mod page's colour. applyParams takes an array parameter's first element
// (Mackie writes items:[["",""]]), and only setItems derives w from the items: both given here
function DLZMOD_switchBox(parent, x, y, h, key, items, itemWidth, size) {
  return new SwitchBox(parent, {
    anchors: [x, y], w: items.length * itemWidth, h: h, itemWidth: itemWidth, key: key,
    items: [items], bgColor: Color.buttonBg, color: DLZMOD_accent(),
    alphaOn: 1, textColorOn: "#000000", border: 0, borderOn: 0,
    textStyle: { offsetX: 0, offsetY: 1, font: Font.font(500, size), align: "center", valign: "middle" },
  });
}

// Display: the header
function DLZMOD_screenPanel(parent, x, y, w) {
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      this.hideHeader = DLZMOD_switch(this, w, 73, "dlzmod.hideHeader", DLZMOD_applyHeader);
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Screen", Color.white, Font.font(500, "20pt"));
      const grey = { color: "#888888", font: Font.font(500, "12pt"), align: "left", valign: "middle", max: this.w - 48 };
      t.drawText("Hide header", 24, this.hideHeader.geomCenterY(),
        { color: Color.white, font: Font.font(500, "16pt"), align: "left", valign: "middle" });
      t.drawText("Status icons at the top of the screen", 24, 136, grey);
      t.drawText("Messages still show for a moment", 24, 156, grey);
    },
  });
}

// Colors (#21): the theme, the accent colour and the background, chosen with big swatches. A tap
// saves it, and the whole screen is in the new colours at once (DLZMOD_themeChanged): the screen is
// the preview. Only on the mixer's own screen: a browser sees what is set and follows a change (the
// server refuses these keys from other devices)
function DLZMOD_coloursPanel(parent, x, y, w) {
  const local = !DLZMOD_external();
  const sw = 62, gap = 6, left = 170, swH = 56;
  const keys = { theme: "dlzmod.theme", bg: "dlzmod.bgColor", fader: "dlzmod.faderColor" };
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      const pick = (k, v) => () => {
        if (local && DLZMOD_lookSel()[k] !== v) Data.set(keys[k], v);
      };
      this.themeBtns = DLZMOD_themes().map((th, i) => new Button(this, {
        anchors: [left + i * 214, 40], size: [206, swH], text: th.name, round: 6, triggerOnUp: !0, border: 3,
        textStyle: { font: Font.font(600, "15pt"), offsetX: 0, offsetY: 1, align: "center", valign: "middle" },
        onPress: pick("theme", th.id),
      }));
      // the chosen one: a thick white edge and a tick, dark or light against the swatch
      const swatch = (k, i, row) => new Button(this, {
        anchors: [left + i * (sw + gap), row], size: [sw, swH], round: 6, triggerOnUp: !0, border: 2,
        onPress: pick(k, i),
        paintOverlay: function (t) {
          if (!this.chosen) return;
          // on a light swatch the white edge needs a dark line inside to show
          if (DLZMOD_light(this.colors[0])) t.sRect("#000000", 2, 5, 5, sw - 10, swH - 10, 3);
          t.drawText("✓", sw / 2, swH / 2 + 1, { color: DLZMOD_light(this.colors[0]) ? "#000000" : "#ffffff",
            font: Font.font(600, "24pt"), align: "center", valign: "middle" });
        },
      });
      this.bgBtns = DLZMOD_bgColors().map((c, i) => swatch("bg", i, 246));
      this.faderBtns = DLZMOD_faderColors().map((c, i) => swatch("fader", i, 138));
      // also a change from the other side (the mixer's, in a browser)
      for (const k of Object.values(keys)) Data.regWidget(k, () => this.sync());
      this.sync();
    },
    sync: function () {
      const sel = DLZMOD_lookSel(), look = DLZMOD_look(sel), on = "#ffffff", off = "#5a5a5a";
      // "Default": the look's own background and colour
      const plain = DLZMOD_look({ theme: sel.theme, bg: 0, fader: 0 });
      this.themeBtns.forEach((b, i) => {
        const chosen = DLZMOD_themes()[i].id === sel.theme;
        b.colors = [chosen ? DLZMOD_accent(look) : Color.buttonBg, DLZMOD_accent(look)];
        b.textColor = b.textColorON = chosen && DLZMOD_light(DLZMOD_accent(look)) ? "#000000" : Color.white;
        b.borderColors = [chosen ? on : off, on];
      });
      const mark = (btns, k, fill) => btns.forEach((b, i) => {
        const c = fill(i);
        b.colors = [c, c];
        b.chosen = i === sel[k];
        b.border = b.chosen ? 5 : 2;
        b.borderColors = b.chosen ? [on, on] : [off, off];
      });
      // "Tinted": the shade the chosen colour gives
      mark(this.bgBtns, "bg", (i) => DLZMOD_look(Object.assign({}, sel, { bg: i })).bg || plain.colors.bg || "#000000");
      mark(this.faderBtns, "fader", (i) => DLZMOD_faderTone(DLZMOD_faderColors()[i], sel.theme) || DLZMOD_accent(plain));
      this.update();
    },
    paint: function (t) {
      PAINT_WINDOW_BG.call(this, t);
      t.fRect(DLZMOD_accent(), 0, 0, this.w, 4);
      const label = { color: Color.white, font: Font.font(500, "16pt"), align: "left", valign: "middle" };
      const small = { color: "#bdbdbd", font: Font.font(500, "11pt"), align: "center", valign: "middle" };
      t.drawText("Contrast", 28, 40 + swH / 2, label);
      t.drawText("Background", 28, 246 + swH / 2, label);
      t.drawText("Color", 28, 138 + swH / 2 - 10, label);
      t.drawText("Faders, meters,", 28, 138 + swH / 2 + 14, Object.assign({}, small, { align: "left" }));
      t.drawText("what is selected", 28, 138 + swH / 2 + 32, Object.assign({}, small, { align: "left" }));
      // a two-word name on two lines
      const names = (list, row) => list.forEach((c, i) => (c ? c[0] : "Default").split(" ").forEach((word, j, all) =>
        t.drawText(word, left + i * (sw + gap) + sw / 2, row + swH + 13 + j * 15 - (all.length - 1) * 2, small)));
      names(DLZMOD_bgColors(), 246);
      names(DLZMOD_faderColors(), 138);
      if (!local) t.drawText("Set on the mixer's screen", w - 28, 328 + 24, { color: "#bdbdbd", font: Font.font(500, "12pt"),
        align: "right", valign: "middle" });
    },
  });
}

// whether a #rrggbb is light (dark text on it)
function DLZMOD_light(c) {
  if (typeof c !== "string" || !/^#[0-9a-f]{6}$/i.test(c)) return false;
  const v = [1, 3, 5].map((i) => parseInt(c.substr(i, 2), 16));
  return 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2] > 150;
}

// #333 the pad colour swatches (the colour popup, PopupSampleEdit): the check on a light one the mod
// added (white, index 10 and up; patch.py PAD_COLORS) dark, Mackie's own ten as they are
function DLZMOD_padSwatches(list) {
  try {
    (list || []).forEach((b, i) => {
      if (i >= 10 && b && DLZMOD_light((b.colors || [])[1])) b.textColorON = "#000000";
    });
  } catch (e) { console.error("dlzmod: pad swatches:", e.message); }
}

function DLZMOD_meterModeNow() {
  return Data.data["dlzmod.meterMode"] ?? 0;
}

// Display: the channel meters. The mode is read on every VU message (DLZMOD_vuSet): nothing to apply
function DLZMOD_metersPanel(parent, x, y, w) {
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      // big touch targets: the whole width inside the 28 px margins
      const inner = w - 56, item3 = inner / 3 | 0, item2 = (inner - 40) / 4 | 0;
      this.meterMode = DLZMOD_switchBox(this, 28, 124, 52, "dlzmod.meterMode", ["Mackie", "Both", "Before fader"], item3, "15pt");
      // the "before the fader" bar's look, only with Both (the other modes have no second bar)
      // "Green" is the meters' colour: with an own colour (#21) its name
      const preNames = () => {
        const own = DLZMOD_faderColors()[DLZMOD_lookSel().fader];
        return [own ? own[0] : "Green", "Grey"];
      };
      this.preColor = DLZMOD_switchBox(this, 28, 244, 46, "dlzmod.preColor", preNames(), item2, "14pt");
      Data.regWidget("dlzmod.faderColor", () => this.preColor.setItems(preNames()));
      this.preLevel = DLZMOD_switchBox(this, 28 + 2 * item2 + 40, 244, 46, "dlzmod.preLevel", ["Strong", "Soft"], item2, "14pt");
      const sync = () => {
        const both = DLZMOD_meterModeNow() === 1;
        this.preColor.setVisible(both);
        this.preLevel.setVisible(both);
        this.update();   // hide() only clears the flag: without a repaint the rows stay drawn
      };
      Data.regWidget("dlzmod.meterMode", sync);
      sync();
      this.meterMarks = DLZMOD_switch(this, w, 312, "dlzmod.meterMarks", DLZMOD_applyMeterMarks);
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Meters", Color.white, Font.font(500, "20pt"));
      const max = this.w - 56;
      const mode = DLZMOD_meterModeNow();
      // Mackie's main meter is before the master fader (DLZMOD_vuSet)
      DLZMOD_paintRow(t, 28, 92, "Level meters", ["As Mackie shows them: after the fader, the main meter before",
        "After the fader, with the level before the fader dimmed behind", "Before the fader"][mode] || "", max);
      if (mode === 1) DLZMOD_paintRow(t, 28, 212, "Before-fader bar", "Its colour and strength", max);
      DLZMOD_paintRow(t, 28, this.meterMarks.geomCenterY(), "Meter marks",
        "Yellow and red zones, dB marks and numbers", this.w - 28 - 120);
    },
  });
}

// Mod: what is installed and how to update it; Install for an update waiting on the card (#65), on
// the mixer's own screen only; Upload Update... in its place in a browser (#114)
function DLZMOD_aboutPanel(parent, x, y, w) {
  // two cards like the Network page: Updates (left), the installer's backup and the logs (right).
  // The buttons stay on this container (page.about.check, .install ...), whichever card shows them
  const cw = (w - 12) / 2 | 0;
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    opaque: !1,
    paint: function () {},
    _constructor: function () {
      const about = this;
      this.left = new Widget(this, {
        anchors: [0, 0], size: [cw, DLZMOD_panelH()], bgColor: Color.bgDark,
        paint: function (t) {
          DLZMOD_paintPanel(this, t, "Updates", Color.white, Font.font(500, "20pt"));
          const max = this.w - 48;
          DLZMOD_paintRow(t, 24, 96, "Version", DLZMOD_installed(), max - (about.notes.visible ? 162 : 0));
          t.drawText("Automatic Update Check", 24, about.auto.geomCenterY(),
            { color: Color.white, font: Font.font(500, "16pt"), align: "left", valign: "middle" });
          const [text, color] = DLZMOD_updateRow();
          t.drawText(text, 24, 198, { color: color || "#888888", font: Font.font(500, "12pt"), align: "left",
            valign: "middle", max: max });
          if (about.usb.visible) {
            t.drawText(DLZMOD_usbHint(), this.w / 2 | 0, this.h - 24,
              { color: "#666666", font: Font.font(500, "12pt"), align: "center", max: max });
          }
        },
      });
      this.right = new Widget(this, {
        anchors: [w - cw, 0], size: [cw, DLZMOD_panelH()], bgColor: Color.bgDark,
        paint: function (t) {
          DLZMOD_paintPanel(this, t, "Backup and Logs", Color.white, Font.font(500, "20pt"));
          const max = this.w - 48;
          // #57: the installer's backup on the card
          const [bkText, bkColor] = DLZMOD_backupRow();
          DLZMOD_paintRow(t, 24, 96, "Backup of the internal memory", bkText, max, bkColor);
          if (DLZMOD_backupState().present) {
            t.drawText("Copy it to a computer and keep it private", 24, 136,
              { color: "#888888", font: Font.font(500, "12pt"), align: "left", valign: "middle", max: max });
          }
          DLZMOD_paintRow(t, 24, 248, DLZMOD_external() ? "Logs" : "Diagnostic Logging",
            DLZMOD_external() ? "The card's logs, for a bug report" : "Logs every start in detail, for a fault",
            max);
          t.drawText("Unofficial mod · github.com/Oulsen/DLZ-Creator-Modded", this.w / 2 | 0, this.h - 24,
            { color: "#666666", font: Font.font(500, "12pt"), align: "center", max: max });
        },
      });
      const L = this.left, R = this.right, full = cw - 48;
      // #55: Check for Updates... (Download Update... once a new version is found); below it Install
      // Update... (the mixer's own screen) or Upload Update... (a browser), the check by itself
      this.check = new E1Button(L, {
        anchors: [24, 222], size: [full, 56], text: "Check for Updates...",
        onPress: () => DLZMOD_releasePress(),
        getState: function () {
          this.enabled = !DLZMOD_relOffline();
        },
      });
      this.install = new E1Button(L, {
        anchors: [24, 290], size: [full, 56], text: "Install Update...",
        onPress: () => DLZMOD_askUpdate(DLZMOD_updatePending()),
      });
      // #220: From USB Stick... (the mixer's own screen; not while an update waits for Install)
      this.usb = new E1Button(L, {
        anchors: [24, 290], size: [full, 56], text: "From USB Stick...",
        visible: !DLZMOD_external(), onPress: () => DLZMOD_usbPress(),
        getState: function () {
          this.enabled = DLZMOD_usbReady();
        },
      });
      // a stick in or out: the button and the line under it
      Data.regWidget("usb", () => this.update());
      this.upload = new E1Button(L, {
        anchors: [24, 290], size: [full, 56], text: "Upload Update...",
        visible: DLZMOD_external(), onPress: () => DLZMOD_uploadPick(),
      });
      this.auto = DLZMOD_switch(L, cw, 128, "dlzmod.updateAuto", () => this.update());
      // #224: the installed version's notes again, as after its update (none stamped in: no button)
      this.notes = new E1Button(L, {
        anchors: [cw - 24 - 150, 73], size: [150, 46], text: "What's New",
        visible: !!DLZMOD_versionNotes(),
        onPress: () => DLZMOD_releaseNotes({ version: DLZMOD_version(), notes: DLZMOD_versionNotes() }),
      });
      // #56: back to the version before the last update (the mixer's own screen), next to the button
      // under Check for Updates
      this.back = new E1Button(L, {
        anchors: [24, 290], size: [full, 56], text: "Go Back...",
        onPress: () => DLZMOD_askRevert(DLZMOD_updateRevertable()),
      });
      // #57: Delete Backup..., only on the mixer's own screen and while there is a backup to delete
      this.bk = new E1Button(R, {
        anchors: [24, 152], size: [full, 56], text: "Delete Backup...", visible: false,
        onPress: () => DLZMOD_askBackupDelete(),
        getState: function () {
          this.enabled = !DLZMOD_backupState().busy;
        },
      });
      // #302: Diagnostic Logging on or off (the mixer's own screen; the server takes it from there
      // only), its state on the button; in a browser the logs to download instead
      this.diag = new E1Button(R, {
        anchors: [24, 280], size: [full, 56], text: DLZMOD_diagLabel(),
        visible: !DLZMOD_external(), onPress: () => DLZMOD_askDiag(),
      });
      this.logs = new E1Button(R, {
        anchors: [24, 280], size: [full, 56], text: "Download Logs...",
        visible: DLZMOD_external(), onPress: () => DLZMOD_downloadLogs(),
      });
      this.syncInstall();
    },
    syncInstall: function () {
      const bk = DLZMOD_backupState();
      this.bk.setVisible(!!bk.local && !!bk.card && (!!bk.present || !!bk.partial));
      const p = DLZMOD_updatePending();
      this.install.setVisible(!!p && !p.approved && !!(DLZMOD_setUpdateStatus.s || {}).local);
      const back = DLZMOD_updateRevertable();
      this.back.setVisible(!!back && !!(DLZMOD_setUpdateStatus.s || {}).local && !(p && p.approved));
      const backText = back && back.asked ? "Don't Go Back" : "Go Back...";
      if (this.back.text !== backText) {
        this.back.text = backText;
        this.back.update();
      }
      this.usb.setVisible(!DLZMOD_external() && !p);
      const r = DLZMOD_release();
      const text = r.state === "newer" && !p ? "Download Update..." : "Check for Updates...";
      if (this.check.text !== text) {
        this.check.text = text;
        this.check.update();
      }
      const diagText = DLZMOD_diagLabel();
      if (this.diag.text !== diagText) {
        this.diag.text = diagText;
        this.diag.update();
      }
      // the row under Check for Updates: Install, From USB Stick or Upload Update, and Go Back next to
      // it when there is a version to go back to; one alone takes the whole width
      const full = cw - 48, gap = 12;
      const shown = [this.install, this.usb, this.upload, this.back].filter((b) => b.visible);
      const bw = shown.length > 1 ? (full - gap * (shown.length - 1)) / shown.length | 0 : full;
      let bx = 24;
      // (anchors: Mackie's layout places a widget by them again later)
      for (const b of shown) {
        b.setSize(bw, 56);
        b.setAnchors(bx, 290);
        bx += bw + gap;
      }
    },
  });
}

// Time (#9): the time zone recordings get their times in. A computer shows a FAT card's file times
// as they are, as its own local time, so a mixer on UTC (stock) gave them 1-2 h early in the
// Netherlands. The server mod keeps the zone (DLZMOD_time in dlzmod-server.js) and sends it with its
// offset and the time there now; nothing of it is a hub key. Picked from a short list sorted by
// offset (DLZMOD_zonePicker); a browser also offers its own zone. The server takes a change from the
// mixer's own screen and from paired devices, and says so to others.
function DLZMOD_timeState() {
  return DLZMOD_timeState.s || { zone: "", offset: "", time: "", local: null, clock: "" };
}

function DLZMOD_setTimeState(s) {
  DLZMOD_timeState.s = s;
  const page = DLZMOD_page();
  if (page) page.time.update();
}

function DLZMOD_timeResult(r) {
  showMessage(r.text, { title: "Time", textColor: r.ok ? Color.green : Color.red2, font: Font.font(500, "17pt"),
    textDY: 32 });
  const page = DLZMOD_page();
  if (page) page.time.update();
}

// "America/Argentina/Buenos_Aires" as "America / Argentina / Buenos Aires"; stock's Etc/UTC as UTC
function DLZMOD_zoneName(z) {
  if (z === "Etc/UTC") return "UTC";
  return String(z || "").replace(/_/g, " ").split("/").join(" / ");
}

// the browser's own zone ("" when the browser does not say)
function DLZMOD_ownZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch (e) {
    return "";
  }
}

function DLZMOD_setZone(zone) {
  if (zone) $NET.cmd("DLZMOD_TIME", { op: "set", zone: zone });
}

// Time page: two cards, the time zone and the clock, in a container without paint of its own (as
// the Network page), so that page.time.update() and globalVisible() cover both
function DLZMOD_timePanel(parent, x, y, w) {
  const cw = (w - 12) / 2 | 0;
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    opaque: !1,
    paint: function () {},
    _constructor: function () {
      this.zone = DLZMOD_zoneCard(this, 0, cw);
      this.clock = DLZMOD_clockCard(this, w - cw, cw);
    },
  });
}

function DLZMOD_zoneCard(parent, x, w) {
  const external = DLZMOD_external();
  return new Widget(parent, {
    anchors: [x, 0],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      this.own = new E1Button(this, {
        anchors: [0, 210, null, null, !0], size: [w - 48, 56], text: "Use This Computer's Zone", visible: external,
        onPress: () => DLZMOD_setZone(DLZMOD_ownZone()),
        getState: function () {
          const z = DLZMOD_ownZone();
          this.enabled = !!z && z !== DLZMOD_timeState().zone;
        },
      });
      this.change = new E1Button(this, {
        anchors: [0, 280, null, null, !0], size: [w - 48, 56], text: "Change...", onPress: () => DLZMOD_zonePicker(),
      });
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Time Zone", Color.white, Font.font(500, "20pt"));
      const s = DLZMOD_timeState(), max = this.w - 48;
      t.drawText(s.zone ? DLZMOD_zoneName(s.zone) : "…", 24, 92, { color: Color.white, font: Font.font(500, "16pt"),
        align: "left", valign: "middle", max: max });
      if (s.offset && s.offset !== DLZMOD_zoneName(s.zone)) t.drawText(s.offset, 24, 118, { color: "#888888", font: Font.font(500, "12pt"), align: "left",
        valign: "middle", max: max });
      if (external) DLZMOD_paintRow(t, 24, 178, "This computer", DLZMOD_zoneName(DLZMOD_ownZone()) || "Unknown", max);
      t.drawText("Recording times follow it, summer time too", this.w / 2 | 0, this.h - 24,
        { color: "#666666", font: Font.font(500, "12pt"), align: "center", max: max });
    },
  });
}

// Clock (#13): the mixer's date and time and where they came from this start (the server's
// DLZMOD_clockSource). Without internet it is set here: by hand (DLZMOD_clockPicker), or in a browser
// to the computer's own time; a browser also gives its time when it connects (DLZMOD_connected,
// forward only). With internet the server refuses both, so the buttons are off.
function DLZMOD_clockCard(parent, x, w) {
  const external = DLZMOD_external();
  const free = () => DLZMOD_timeState().clock !== "internet" && !!DLZMOD_timeState().local;
  return new Widget(parent, {
    anchors: [x, 0],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      this.own = new E1Button(this, {
        anchors: [0, 210, null, null, !0], size: [w - 48, 56], text: "Use This Computer's Time", visible: external,
        onPress: () => $NET.cmd("DLZMOD_TIME", { op: "clock", now: Date.now() }),
        getState: function () {
          this.enabled = free();
        },
      });
      this.set = new E1Button(this, {
        anchors: [0, 280, null, null, !0], size: [w - 48, 56], text: "Set...", onPress: () => DLZMOD_clockPicker(),
        getState: function () {
          this.enabled = free();
        },
      });
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Clock", Color.white, Font.font(500, "20pt"));
      const s = DLZMOD_timeState(), max = this.w - 48;
      t.drawText(s.local ? s.local.date + "  " + s.time : "…", 24, 92, { color: Color.white,
        font: Font.font(500, "16pt"), align: "left", valign: "middle", max: max });
      const [text, color] = DLZMOD_clockSourceText(s);
      if (text) t.drawText(text, 24, 118, { color: color, font: Font.font(500, "12pt"), align: "left", valign: "middle",
        max: max });
      if (external) DLZMOD_paintRow(t, 24, 178, "This computer", DLZMOD_ownTime(), max);
      t.drawText("With internet the mixer sets its clock itself", this.w / 2 | 0, this.h - 24,
        { color: "#666666", font: Font.font(500, "12pt"), align: "center", max: max });
    },
  });
}

function DLZMOD_clockSourceText(s) {
  if (!s.local) return ["", ""];
  return {
    internet: ["Set from the internet", Color.green],
    hand: ["Set by hand", "#888888"],
    device: ["From a phone or computer", "#888888"],
  }[s.clock] || ["Not checked since the start (no internet)", DLZMOD_yellow()];
}

// the browser's own date and time, as the card shows the mixer's
function DLZMOD_ownTime(d = new Date()) {
  return DLZMOD_dateText(d.getFullYear(), d.getMonth() + 1, d.getDate()) + "  " +
    String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

// "Tue 28 Oct 2026", as the server writes it (DLZMOD_tzLocal)
function DLZMOD_dateText(y, mo, d) {
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return day + " " + d + " " + DLZMOD_monthNames()[mo - 1] + " " + y;
}

function DLZMOD_monthNames() {
  return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
}

// days in a month (mo 1-12)
function DLZMOD_monthDays(y, mo) {
  return new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

// the years the server takes (DLZMOD_clockYears in dlzmod-server.js)
function DLZMOD_clockYears() {
  return [2025, 2099];
}

// a picker field one step up or down: month, day, hour and minute go round (as Mackie's unused
// PageTime does), the year stops at the server's limits; a day past the month's end becomes its last
function DLZMOD_clockStep(f, k, d) {
  const [y0, y1] = DLZMOD_clockYears();
  const n = Object.assign({}, f);
  const round = (v, lo, hi) => (v - lo + d + (hi - lo + 1)) % (hi - lo + 1) + lo;
  if (k === "y") n.y = Math.max(y0, Math.min(y1, n.y + d));
  if (k === "mo") n.mo = round(n.mo, 1, 12);
  if (k === "d") n.d = round(n.d, 1, DLZMOD_monthDays(n.y, n.mo));
  if (k === "h") n.h = round(n.h, 0, 23);
  if (k === "mi") n.mi = round(n.mi, 0, 59);
  n.d = Math.min(n.d, DLZMOD_monthDays(n.y, n.mo));
  return n;
}

// The date and time in a Mackie popup (modal): five columns (day, month, year, hour, minute) with
// arrows above and below that repeat while held, as Mackie's PageTime; opened at the mixer's time in
// its time zone. Set sends it to the server, which may also go back (a clock set too far ahead).
function DLZMOD_clockPicker() {
  const W = 900, H = 500, COL = 150, MID = 200;
  const s = DLZMOD_timeState();
  if (DLZMOD_clockPicker.popup || !s.local) return;
  const [y0, y1] = DLZMOD_clockYears();
  const keys = ["d", "mo", "y", "h", "mi"];
  // column centres, a gap between the date and the time
  const cx = (i) => W / 2 + (i - 2) * COL + (i < 3 ? -20 : 20) | 0;
  const arrow = (popup, i, dir) => new Button(popup, {
    anchors: [cx(i) - 65, dir > 0 ? MID - 135 : MID + 55], size: [130, 80], colors: [Color.buttonBg, "#333333"],
    round: 6,
    paintOverlay: function (t) {
      t.fillStyle = Color.white;
      t.fillPolygon(this.w / 2 | 0, this.h / 2 | 0, 14, 3, Math.PI / 2 * (dir > 0 ? 3 : 1));
    },
    onPress: () => popup.step(keys[i], dir),
    // the repeat lives on the popup, so ending the popup (a tap outside it too) can stop it
    onhold: function () {
      clearInterval(popup.hh);
      popup.hh = setInterval(() => this.onPress(), 120);
    },
    onUp: function () {
      clearInterval(popup.hh);
    },
  });
  DLZMOD_clockPicker.popup = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup,
    // (a step of 0 also takes 29 Feb of a saved 2024 to 28 Feb 2025)
    f: DLZMOD_clockStep({ y: Math.max(y0, Math.min(y1, s.local.y)), mo: s.local.mo, d: s.local.d, h: s.local.h,
      mi: s.local.mi }, "y", 0),
    initWidgets: function () {
      keys.forEach((k, i) => {
        arrow(this, i, 1);
        arrow(this, i, -1);
      });
      new E1Button(this, {
        anchors: [24, null, null, 22], size: [260, 50], text: "Set",
        onPress: () => {
          const f = this.f;
          this.close();
          $NET.cmd("DLZMOD_TIME", { op: "clock", time: f });
        },
      });
      new E1Button(this, {
        anchors: [null, null, 24, 22], size: [180, 50], text: lang.CANCEL,
        onPress: () => this.close(),
      });
    },
    // every way out ends here, a tap outside the popup too (see DLZMOD_wifiList)
    onDestroy: function () {
      clearInterval(this.hh);
      DLZMOD_clockPicker.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
      DLZMOD_repaintSoon();
    },
    step: function (k, d) {
      this.f = DLZMOD_clockStep(this.f, k, d);
      this.update();
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      const f = this.f, two = (v) => String(v).padStart(2, "0");
      const big = { color: Color.white, font: Font.font(500, "25pt"), align: "center", valign: "middle" };
      t.drawText("Date and Time", this.w / 2 | 0, 36, { color: Color.white, font: Font.font(600, "18pt"),
        align: "center", valign: "middle" });
      [f.d, DLZMOD_monthNames()[f.mo - 1], f.y, two(f.h), two(f.mi)].forEach((v, i) => t.drawText(String(v), cx(i), MID,
        big));
      t.drawText(":", (cx(3) + cx(4)) / 2 | 0, MID, big);
      t.drawText(DLZMOD_dateText(f.y, f.mo, f.d) + "  " + two(f.h) + ":" + two(f.mi) + "  (" +
        DLZMOD_zoneName(DLZMOD_timeState().zone) + ")", this.w / 2 | 0, 368, { color: "#888888",
        font: Font.font(500, "13pt"), align: "center", valign: "middle", max: W - 48 });
    },
  });
}

// ms on Date.now()'s scale, but a clock that never jumps, for the screen's frame timer (patch.py):
// with Date.now() a clock set back 91 s stopped the screen for 91 s [device]. Date.now() where there
// is no performance clock
function DLZMOD_frameNow() {
  const p = typeof performance !== "undefined" ? performance : null;
  return p && p.timeOrigin ? p.timeOrigin + p.now() : Date.now();
}

// at every (re)connect (patch.py, after the hub's INIT): a browser gives the mixer its time; the
// server takes it only without internet, only forward and not after a time set by hand
function DLZMOD_connected() {
  if (DLZMOD_external()) $NET.cmd("DLZMOD_TIME", { op: "sync", now: Date.now() });
}

// The zones to pick from on the mixer, the way Windows lists them: one row per set of clock rules,
// sorted by the offset in winter (standard time), with well-known cities; a zone, not a bare offset,
// so summer time follows. A browser can set any other zone the mixer has (Use This Computer's Zone). Each name
// must exist in the mixer's tzdata and match its offset (tests/patches.sh checks both against the dump).
function DLZMOD_zoneList() {
  return [
    ["UTC-10:00", "Hawaii", "Pacific/Honolulu"],
    ["UTC-09:00", "Alaska", "America/Anchorage"],
    ["UTC-08:00", "Los Angeles, Vancouver (Pacific Time)", "America/Los_Angeles"],
    ["UTC-07:00", "Denver, Calgary (Mountain Time)", "America/Denver"],
    ["UTC-07:00", "Arizona", "America/Phoenix"],
    ["UTC-06:00", "Chicago, Winnipeg (Central Time)", "America/Chicago"],
    ["UTC-06:00", "Mexico City", "America/Mexico_City"],
    ["UTC-05:00", "New York, Toronto (Eastern Time)", "America/New_York"],
    ["UTC-05:00", "Bogota, Lima", "America/Bogota"],
    ["UTC-04:00", "Halifax (Atlantic Time)", "America/Halifax"],
    ["UTC-04:00", "Santiago", "America/Santiago"],
    ["UTC-03:30", "Newfoundland", "America/St_Johns"],
    ["UTC-03:00", "Sao Paulo, Brasilia", "America/Sao_Paulo"],
    ["UTC-03:00", "Buenos Aires", "America/Argentina/Buenos_Aires"],
    ["UTC-01:00", "Azores", "Atlantic/Azores"],
    ["UTC", "UTC (world time)", "Etc/UTC"],
    ["UTC+00:00", "London, Dublin, Lisbon", "Europe/London"],
    ["UTC+01:00", "Amsterdam, Berlin, Paris, Rome, Madrid", "Europe/Amsterdam"],
    ["UTC+01:00", "Lagos", "Africa/Lagos"],
    ["UTC+02:00", "Athens, Helsinki, Kyiv, Bucharest", "Europe/Athens"],
    ["UTC+02:00", "Cairo", "Africa/Cairo"],
    ["UTC+02:00", "Johannesburg", "Africa/Johannesburg"],
    ["UTC+02:00", "Jerusalem", "Asia/Jerusalem"],
    ["UTC+03:00", "Istanbul", "Europe/Istanbul"],
    ["UTC+03:00", "Moscow", "Europe/Moscow"],
    ["UTC+03:00", "Riyadh, Kuwait", "Asia/Riyadh"],
    ["UTC+03:00", "Nairobi", "Africa/Nairobi"],
    ["UTC+03:30", "Tehran", "Asia/Tehran"],
    ["UTC+04:00", "Dubai, Abu Dhabi", "Asia/Dubai"],
    ["UTC+05:00", "Karachi", "Asia/Karachi"],
    ["UTC+05:30", "Mumbai, New Delhi, Kolkata", "Asia/Kolkata"],
    ["UTC+05:45", "Kathmandu", "Asia/Kathmandu"],
    ["UTC+06:00", "Dhaka", "Asia/Dhaka"],
    ["UTC+07:00", "Bangkok, Hanoi, Jakarta", "Asia/Bangkok"],
    ["UTC+08:00", "Beijing, Hong Kong, Singapore", "Asia/Shanghai"],
    ["UTC+08:00", "Perth", "Australia/Perth"],
    ["UTC+09:00", "Tokyo, Seoul", "Asia/Tokyo"],
    ["UTC+09:30", "Adelaide", "Australia/Adelaide"],
    ["UTC+09:30", "Darwin", "Australia/Darwin"],
    ["UTC+10:00", "Sydney, Melbourne, Canberra", "Australia/Sydney"],
    ["UTC+10:00", "Brisbane", "Australia/Brisbane"],
    ["UTC+12:00", "Auckland, Wellington", "Pacific/Auckland"],
  ].map(([offset, cities, zone]) => ({ offset: offset, cities: cities, zone: zone }));
}

// The list in a Mackie popup (modal), in pages of 14 that read down each column, opened on the page
// of the zone set now (in the Mod page's colour). A tap on a row closes it and sets that zone.
function DLZMOD_zonePicker() {
  const COLS = 2, ROWS = 7, ROW_H = 48, TOP = 66, W = 900, H = 500, PER = COLS * ROWS;
  const colW = (W - 48) / COLS | 0;
  const zones = DLZMOD_zoneList();
  const pages = Math.ceil(zones.length / PER);
  if (DLZMOD_zonePicker.popup) return;
  const at = zones.findIndex((z) => z.zone === DLZMOD_timeState().zone);
  DLZMOD_zonePicker.popup = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup, page: at < 0 ? 0 : at / PER | 0,
    initWidgets: function () {
      for (let i = 0; i < PER; i++) {
        new Widget(this, {
          anchors: [24 + (i / ROWS | 0) * colW, TOP + (i % ROWS) * ROW_H], size: [colW - 6, ROW_H - 6], opaque: !1,
          idx: i,
          paint: function () {},   // touch area only: the popup paints the rows
          onup: function () {
            const z = this.parent.items()[this.idx];
            if (z) this.parent.pick(z);
          },
        });
      }
      new E1Button(this, {
        anchors: [24, null, null, 22], size: [180, 50], text: "<",
        onPress: () => this.show(this.page - 1),
        getState: function () {
          this.enabled = this.parent.page > 0;
        },
      });
      new E1Button(this, {
        anchors: [228, null, null, 22], size: [180, 50], text: ">",
        onPress: () => this.show(this.page + 1),
        getState: function () {
          this.enabled = this.parent.page < pages - 1;
        },
      });
      new E1Button(this, {
        anchors: [null, null, 24, 22], size: [180, 50], text: lang.CANCEL,
        onPress: () => this.close(),
      });
    },
    // every way out ends here, a tap outside the popup too (see DLZMOD_wifiList)
    onDestroy: function () {
      DLZMOD_zonePicker.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
      DLZMOD_repaintSoon();
    },
    show: function (page) {
      this.page = Math.max(0, Math.min(page, pages - 1));
      this.update();
    },
    items: function () {
      return zones.slice(this.page * PER, (this.page + 1) * PER);
    },
    pick: function (z) {
      this.close();
      DLZMOD_setZone(z.zone);
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      t.drawText("Time Zone  " + (this.page + 1) + "/" + pages, this.w / 2 | 0, 36, { color: Color.white,
        font: Font.font(600, "18pt"), align: "center", valign: "middle" });
      const cur = DLZMOD_timeState().zone;
      this.items().forEach((z, i) => {
        const x = 24 + (i / ROWS | 0) * colW, y = TOP + (i % ROWS) * ROW_H, cy = y + (ROW_H - 6) / 2 | 0;
        const on = z.zone === cur;
        t.fRect(on ? DLZMOD_accent() : Color.buttonBg, x, y, colW - 6, ROW_H - 6);
        t.drawText(z.offset, x + 12, cy, { color: on ? Color.black : "#888888", font: Font.font(500, "12pt"),
          align: "left", valign: "middle" });
        t.drawText(z.cities, x + 112, cy, { color: on ? Color.black : Color.white, font: Font.font(500, "13pt"),
          align: "left", valign: "middle", max: colW - 130 });
      });
    },
  });
}

// Network panel: Wi-Fi (a USB stick) and SSH, both run by the server mod (DLZMOD_net in
// dlzmod-server.js). The status comes from the server (DLZMOD_NET_STATE); the SSH switch shows it
// and is no hub key, so nothing about it is sent to other clients or saved in srv_data.json.
// An SSH change sent from here counts as running at once (DLZMOD_sshSend), not only from the server's
// next status, until its outcome or the popup's time-out (DLZMOD_netIdle). Another network change's
// spinner drops that mark too; the server's sshBusy brings it back with the next status.
function DLZMOD_netState() {
  const s = DLZMOD_netState.s || { stick: false, wifi: "", ssid: "", signal: 0, ip: "", ssh: false, sshKeep: false,
    sshBusy: "", unknown: true };
  return DLZMOD_sshSend.busy && !s.sshBusy ? Object.assign({}, s, { sshBusy: DLZMOD_sshSend.busy }) : s;
}

function DLZMOD_setNetState(s) {
  DLZMOD_netState.s = s;
  const page = DLZMOD_page();
  if (page) {
    page.network.update();
    page.pair.update();
    page.about.syncInstall();   // Diagnostic Logging's button (#302)
    page.about.update();
  }
}

// #302: Diagnostic Logging, from the server's network status (DLZMOD_diagFile in dlzmod-server.js);
// "…" until the first status
function DLZMOD_diagLabel() {
  const s = DLZMOD_netState();
  return s.unknown || s.remote ? "Diagnostics…" : s.diag ? "Diagnostics: On" : "Diagnostics: Off";
}

// what it logs, where the logs go, and its cost, then on or off; Cancel changes nothing
function DLZMOD_askDiag() {
  const s = DLZMOD_netState();
  if (s.unknown || s.remote) return $NET.cmd("DLZMOD_NET", { op: "status" });
  const on = !!s.diag;
  new PopupConfirm(app, {
    title: "Diagnostic Logging",
    text: on
      ? "Diagnostic logging is on.\nAbout 2 minutes after each start the logs are in\nDLZDATA/dlzmod-logs on the card (or Download Logs\nin Remote Control). Turn it off when you are done."
      : "Logs everything at each start, for finding a fault\n(no sound, dropouts): the system log, the audio\nchips' pins and clocks, power, memory and load.\nUses a little processing; off after 7 days of use.",
    buttons: [{ text: on ? "Turn off" : "Turn on" }, { text: lang.CANCEL }],
    icon: $FA.exclamation,
    func: () => {
      DLZMOD_netBusy(on ? "Turning diagnostic logging off…" : "Turning diagnostic logging on…", 30, $FA.exclamation);
      $NET.cmd("DLZMOD_NET", { op: "diag", on: !on });
    },
  });
}

// Download Logs (#302, a browser): DLZDATA/dlzmod-logs as one .tar (dlzmod-server.js,
// DLZMOD_logsHttp); a HEAD first, so a busy mixer or no logs get a message instead of a broken file
function DLZMOD_downloadLogs() {
  const title = "Download Logs";
  fetch("/dlzmod-logs.tar", { method: "HEAD", cache: "no-store" }).then((r) => {
    if (r.status === 503) return showMessage("The mixer is busy with a recording.\nDownload when it has finished.", { title: title });
    if (r.status === 404) return showMessage("No logs on the mixer's SD card yet.\nThey appear about 2 minutes after a start.", { title: title });
    if (!r.ok) return Promise.reject(new Error("HTTP " + r.status));
    const a = document.createElement("a");
    a.href = "/dlzmod-logs.tar";
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast("Downloading the logs");
  }).catch(() => showMessage("The mixer did not answer. Try again.", { title: title }));
}

// Wi-Fi status on the Wi-Fi card: two short lines and their colour
function DLZMOD_wifiStatusText(s) {
  if (s.remote) return ["Only on the mixer's", "own screen", "#888888"];
  if (s.unknown) return ["…", "", "#888888"];
  // stick = NetworkManager has a Wi-Fi device, i.e. a stick with a driver; one without stays unseen
  if (!s.stick) return ["No working Wi-Fi stick", "Not every stick is supported", "#888888"];
  if (s.wifi === "connected") return [s.ssid || "Connected", s.ip, Color.main];
  if (s.wifi === "connecting") return ["Connecting…", "", DLZMOD_accent()];
  if (s.wifi === "unavailable") return ["Wi-Fi stick not ready", "", "#888888"];
  return ["Not connected", "", "#888888"];
}

// SSH status under "Remote login" and its colour. Other devices get no SSH state (DLZMOD_net), and a
// change still running (sshBusy) shows as Wi-Fi's "Connecting…" does
function DLZMOD_sshStatusText(s) {
  if (s.remote) return ["Only on the mixer's own screen", "#888888"];
  if (s.unknown) return ["…", "#888888"];
  if (s.sshBusy === "on") return ["Setting up…", DLZMOD_accent()];
  if (s.sshBusy === "off") return ["Switching off…", DLZMOD_accent()];
  if (s.ssh) return ["On", "#888888"];
  return [s.sshKeep ? "Off now, back on at the next start" : "Off", "#888888"];
}

// the SSH controls: not on another device, and not while a change runs
function DLZMOD_sshIdle(s) {
  return !s.remote && !s.sshBusy;
}

// Network page: two cards, Wi-Fi and SSH, in a container without paint of its own, so that
// page.network.update() and globalVisible() cover both
function DLZMOD_networkPanel(parent, x, y, w) {
  const cw = (w - 12) / 2 | 0;
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    opaque: !1,
    paint: function () {},
    _constructor: function () {
      this.wifi = DLZMOD_wifiCard(this, 0, cw);
      this.ssh = DLZMOD_sshCard(this, w - cw, cw);
    },
  });
}

function DLZMOD_wifiCard(parent, x, w) {
  return new Widget(parent, {
    anchors: [x, 0],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      this.networks = new E1Button(this, {
        anchors: [0, 150, null, null, !0], size: [w - 48, 56], text: "Wi-Fi Networks...",
        onPress: () => DLZMOD_wifiList(),
        getState: function () {
          const s = DLZMOD_netState();
          this.enabled = s.stick && s.wifi !== "unavailable";
        },
      });
      // the mixer's network name (#17), not Wi-Fi's own but on the same network: asks for a new one
      this.rename = new E1Button(this, {
        anchors: [w - 24 - 160, 252], size: [160, 56], text: "Change...",
        onPress: () => DLZMOD_askMixerName(),
        getState: function () {
          const s = DLZMOD_netState();
          this.enabled = !s.remote && !s.unknown;
        },
      });
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Wi-Fi", Color.white, Font.font(500, "20pt"));
      const s = DLZMOD_netState();
      DLZMOD_paintRow(t, 24, this.rename.geomCenterY(), "Mixer Name",
        s.name ? s.name + ".local" : s.remote ? "Only on the mixer's own screen" : "…", this.w - 24 - 160 - 36);
      const max = this.w - 48;
      const [line1, line2, color] = DLZMOD_wifiStatusText(DLZMOD_netState());
      t.drawText(line1, 24, 92, { color: color, font: Font.font(500, "16pt"), align: "left", valign: "middle", max: max });
      if (line2) t.drawText(line2, 24, 118, { color: "#888888", font: Font.font(500, "12pt"), align: "left",
        valign: "middle", max: max });
      t.drawText("Needs a USB Wi-Fi stick: the mixer has no Wi-Fi of its own", this.w / 2 | 0, this.h - 24,
        { color: "#666666", font: Font.font(500, "12pt"), align: "center", max: max });
    },
  });
}

// SSH: on asks for a new root password; "Keep on after a restart" can be turned on while it runs,
// and off also for a marker left behind (both are the server's state, DLZMOD_sshPaths in
// dlzmod-server.js: without it SSH is off after a restart). The warning shows before it is turned on.
function DLZMOD_sshCard(parent, x, w) {
  return new Widget(parent, {
    anchors: [x, 0],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      // no hub key: shows the server's state (getState); a tap flips it only until the next
      // status, so ON asks for the password and OFF switches SSH off
      this.ssh = new Switcher(this, {
        anchors: [w - 24 - 72, 73], size: [72, 46], margin: 10,
        bgColors: [Color.buttonBg, DLZMOD_accent()], knobMargin: 0,
        getState: function () {
          const s = DLZMOD_netState();
          this.value = !!s.ssh;
          this.enabled = DLZMOD_sshIdle(s);
        },
        setVal: function (v) {
          this.value = v;
        },
        onToggleON: () => DLZMOD_confirmSsh(),
        onToggleOFF: () => DLZMOD_sshSend(!1),
      });
      this.keepOn = new Switcher(this, {
        anchors: [w - 24 - 72, 206], size: [72, 46], margin: 10,
        bgColors: [Color.buttonBg, DLZMOD_accent()], knobMargin: 0,
        getState: function () {
          const s = DLZMOD_netState();
          this.value = !!s.sshKeep;
          this.enabled = DLZMOD_sshIdle(s) && (!!s.ssh || !!s.sshKeep);   // a marker left behind can always go
        },
        setVal: function (v) {
          this.value = v;
        },
        onToggleON: () => DLZMOD_sshKeepSet(!0),
        onToggleOFF: () => DLZMOD_sshKeepSet(!1),
      });
      this.password = new E1Button(this, {
        anchors: [0, 300, null, null, !0], size: [w - 48, 56], text: "SSH Password...",
        onPress: () => DLZMOD_askSshPassword(),
        getState: function () {
          const s = DLZMOD_netState();
          this.enabled = DLZMOD_sshIdle(s) && !!s.ssh;
        },
      });
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "SSH", Color.white, Font.font(500, "20pt"));
      const s = DLZMOD_netState(), max = this.w - 48;
      const [status, color] = DLZMOD_sshStatusText(s);
      DLZMOD_paintRow(t, 24, this.ssh.geomCenterY(), "Remote login", status, this.w - 24 - 120, color);
      const warn = { color: Color.red2, font: Font.font(500, "12pt"), align: "left", valign: "middle", max: max };
      t.drawText("Gives full root access to the mixer over the network.", 24, 140, warn);
      t.drawText("Only on a network you trust; normal use does not need it.", 24, 160, warn);
      t.drawText("Never run apt upgrade or change system files.", 24, 180, warn);
      DLZMOD_paintRow(t, 24, this.keepOn.geomCenterY(), "Keep on after a restart",
        "Otherwise SSH turns off at the next start", this.w - 24 - 120);
      if (s.ssh && s.ip) t.drawText("ssh root@" + s.ip, this.w / 2 | 0, 278, { color: "#888888", font: Font.font(500, "12pt"),
        align: "center", valign: "middle", max: max });
    },
  });
}

// Mixer Name (#17): Mackie's keyboard, then the server turns the text into a hostname label (lower
// case, hyphens; DLZMOD_hostClean) and says which name it set. Empty = the original name.
function DLZMOD_askMixerName() {
  const s = DLZMOD_netState();
  if (s.unknown || s.remote) return $NET.cmd("DLZMOD_NET", { op: "status" });
  DLZMOD_askPassword("New mixer name (empty: the original name)", (v) => {
    // longer than the server's worst case: hostnamectl and avahi's restart, 30 s each (DLZMOD_run)
    DLZMOD_netBusy("Changing the mixer name…", 70, $FA.wifi);
    $NET.cmd("DLZMOD_NET", { op: "hostname", name: typeof v === "string" ? v.trim() : "" });
  });
}

function DLZMOD_sshKeepSet(on) {
  DLZMOD_netBusy(on ? "Keeping SSH on…" : "SSH turns off at the next start…", 30, $FA.lock);
  $NET.cmd("DLZMOD_NET", { op: "sshKeep", on: on });
}

// Mackie's full-screen keyboard (askInput) for a password; the title says what it is for. Its
// keyboard takes 36 characters (maxInput, made for names): 64 here (or longest), Mackie's limit back
// after. text: what the field starts with (empty for a password)
function DLZMOD_askPassword(title, onValue, longest = 64, text = "") {
  const pg = app.pageKbd;
  const kbd = pg && pg.kbd;
  const max = kbd ? kbd.maxInput : 0;
  if (kbd) kbd.maxInput = longest;
  let done = false;
  const hide = pg && pg.onHide;
  const reset = () => {
    if (done) return;
    done = true;
    if (kbd) kbd.maxInput = max;
    setKbdTitle("");
    if (pg) pg.onHide = hide;   // the page's own again
    DLZMOD_repaintSoon();   // once the page is back: a cancelled SSH switch shows the server's state again
  };
  // askInput's callbacks cover accept, close and cancel; the keyboard page also ends by being hidden
  // some other way (another page set over it): then the next rename must not show this title or take
  // 64 characters, so its hiding restores them too
  if (pg) {
    pg.onHide = function () {
      reset();
      return hide && hide.apply(this, arguments);
    };
  }
  setKbdTitle(title);
  // the keyboard calls this before it closes its page (accept: onValue, then close → pageBack); a
  // popup opened right away went with the page [device]: run it once the page is back
  askInput(text, (v) => {
    reset();
    setTimeout(() => onValue(v), 0);
  }, reset, reset);
}

// Switching SSH on asks first, in the style of Mackie's confirmations (the red button as in "Forget
// this network"); the switch goes back to the server's state meanwhile, so Cancel leaves it off
function DLZMOD_confirmSsh() {
  const page = DLZMOD_page();
  if (page) page.network.update();
  new PopupConfirm(app, {
    title: "Remote login (SSH)",
    text: "Anyone with the password gets full control of the mixer.\nChanging or deleting system files can stop it from working.\nOnly for people who know Linux.",
    buttons: [{ text: "Turn on", colors: [Color.deny, Color.red] }, { text: lang.CANCEL }],
    icon: $FA.exclamation,
    func: () => setTimeout(() => DLZMOD_askSshPassword(), 0),   // once the popup has closed
  });
}

function DLZMOD_askSshPassword() {
  DLZMOD_askPassword("New root password for SSH (8 or more characters)", (pw) => {
    if (pw.length < 8) return DLZMOD_netResult({ ok: !1, text: "An SSH password has 8 to 64 characters" });
    DLZMOD_sshSend(!0, pw);
  });
}

// SSH on or off: the spinner, the card's mark (DLZMOD_netState) and the command
function DLZMOD_sshSend(on, password) {
  if (on) DLZMOD_netBusy("Setting up SSH…\nThe first time takes up to a few minutes.", 240, $FA.lock);
  else DLZMOD_netBusy("Switching SSH off…", 60, $FA.lock);
  DLZMOD_sshSend.busy = on ? "on" : "off";
  $NET.cmd("DLZMOD_NET", on ? { op: "ssh", on: !0, password: password } : { op: "ssh", on: !1 });
  const page = DLZMOD_page();
  if (page) page.network.update();
}

// Mackie's spinner popup (as showMessageWithSpinner) while a change runs; closed by its outcome,
// or after seconds without one (the server restarted, the connection dropped): the popup is modal
function DLZMOD_netBusy(text, seconds = 90, icon = $FA.wifi) {
  DLZMOD_netIdle();
  DLZMOD_netBusy.popup = new PopupShowProgress(app, { title: "", text: text, icon: icon });
  DLZMOD_netBusy.timer = setTimeout(() => DLZMOD_netResult({ ok: !1, text: "No answer from the mixer.\nTry again." }),
    seconds * 1000);
}

function DLZMOD_netIdle() {
  const p = DLZMOD_netBusy.popup;
  clearTimeout(DLZMOD_netBusy.timer);
  DLZMOD_netBusy.popup = null;
  DLZMOD_sshSend.busy = "";
  if (p) p.close();
}

// outcome of a network change, in the style of Mackie's popups. quiet (a PIN set): no popup, the
// Remote panel shows the new PIN instead
function DLZMOD_netResult(r) {
  DLZMOD_netIdle();
  const pg = DLZMOD_page();
  if (r.ok && r.quiet && pg && pg.pair.globalVisible()) return pg.pair.revealPin(!0);   // else the popup
  showMessage(r.text, { title: r.title || "Network", textColor: r.ok ? Color.green : Color.red2,
    font: Font.font(500, "17pt"), textDY: 32 });
  const page = DLZMOD_page();
  if (page) {
    page.network.update();
    page.pair.update();
  }
}

// Remote Control (#45): a computer's web browser (phones and tablets: Mackie's web UI does not fit
// them and misses touches yet, #52), run by the server mod
// (DLZMOD_pair* in dlzmod-server.js). Off by default; on shows a PIN that pairs one device (then a
// new one shows). The state comes with the Network status (pair: {on, pin, devices, wait, ips}),
// which the server sends only to this screen; nothing of it is a hub key.
function DLZMOD_pairPanel(parent, x, y, w) {
  return new Widget(parent, {
    anchors: [x, y],
    size: [w, DLZMOD_panelH()],
    bgColor: Color.bgDark,
    _constructor: function () {
      // as the SSH switch: the server's state; ON asks first, OFF switches off right away
      this.on = new Switcher(this, {
        anchors: [w - 24 - 72, 73], size: [72, 46], margin: 10,
        bgColors: [Color.buttonBg, DLZMOD_accent()], knobMargin: 0,
        getState: function () {
          const p = DLZMOD_netState().pair;
          this.value = !!(p && p.on);
          this.enabled = !!p;
        },
        setVal: function (v) {
          this.value = v;
        },
        onToggleON: () => DLZMOD_confirmPair(),
        onToggleOFF: () => {
          DLZMOD_netBusy("Switching control from other devices off…", 30, $FA.lock);
          $NET.cmd("DLZMOD_NET", { op: "pair", on: !1 });
        },
      });
      this.forget = new E1Button(this, {
        anchors: [24, 310], size: [280, 56], text: "Forget All Devices",
        onPress: () => DLZMOD_confirmPairForget(),
        getState: function () {
          const p = DLZMOD_netState().pair;
          this.enabled = !!(p && p.on);
        },
      });
      // the owner's own PIN (stays until changed), or back to a random one (new after each pairing)
      this.random = new E1Button(this, {
        anchors: [w - 24 - 200 - 12 - 200, 310], size: [200, 56], text: "Random PIN",
        onPress: () => {
          DLZMOD_netBusy("Making a random PIN…", 30, $FA.lock);
          $NET.cmd("DLZMOD_NET", { op: "pairPin" });   // no popup after: the panel shows the new PIN
        },
        getState: function () {
          const p = DLZMOD_netState().pair;
          this.enabled = !!(p && p.on && p.own);
        },
      });
      this.ownPin = new E1Button(this, {
        anchors: [w - 24 - 200, 310], size: [200, 56], text: "Own PIN...",
        onPress: () => DLZMOD_askOwnPin(),
        getState: function () {
          const p = DLZMOD_netState().pair;
          this.enabled = !!(p && p.on);
        },
      });
      // the PIN stays hidden (the screen is often on camera) until asked for, then for 30 s. Above
      // Random PIN, same size, centred on the PIN's line
      this.showPin = new E1Button(this, {
        anchors: [w - 24 - 200 - 12 - 200, 210], size: [200, 56], text: "Show PIN",
        onPress: () => this.revealPin(!this.shown),
        // enabled, never hidden: Mackie's widgets only run getState while visible, so a button that
        // hides itself here stays hidden after the switch goes on [device]
        getState: function () {
          const p = DLZMOD_netState().pair;
          this.enabled = !!(p && p.on);
          this.text = this.parent.shown ? "Hide PIN" : "Show PIN";
        },
      });
      this.shown = !1;
    },
    revealPin: function (on) {
      clearTimeout(this.hideTimer);
      this.shown = !!on;
      if (on) this.hideTimer = setTimeout(() => this.revealPin(!1), 30000);
      this.update();
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Remote Control", Color.white, Font.font(500, "20pt"));
      const s = DLZMOD_netState(), p = s.pair, max = this.w - 48;
      DLZMOD_paintRow(t, 24, this.on.geomCenterY(), "Control from other devices",
        "A computer on the same network, in a web browser", this.w - 24 - 120);
      const warn = { color: Color.red2, font: Font.font(500, "12pt"), align: "left", valign: "middle", max: max };
      t.drawText("A paired device can change every setting and delete recordings, presets and snapshots.", 24, 140, warn);
      t.drawText("Only on a network you trust: the connection is not encrypted.", 24, 160, warn);
      const grey = { color: "#888888", font: Font.font(500, "14pt"), align: "left", valign: "middle", max: max };
      if (s.remote) return t.drawText("Only on the mixer's own screen", 24, 220, grey);
      if (!p) return t.drawText("…", 24, 220, grey);
      if (!p.on) return t.drawText("Off: only this screen and the mixer's own controls work.", 24, 220, grey);
      const addr = p.ips && p.ips.length ? p.ips.map((ip) => "http://" + ip).join("  or  ") : "the address in Settings, About";
      DLZMOD_paintRow(t, 24, 222, "Open in a web browser", addr, this.w - 24 - 200 - 12 - 200 - 48);
      t.drawText(p.devices === 1 ? "1 device paired" : p.devices ? p.devices + " devices paired" : "No devices paired yet",
        24, 272, grey);
      t.drawText(p.own ? "Your own PIN" : "PIN", this.w - 24, 200,
        { color: "#888888", font: Font.font(500, "12pt"), align: "right", valign: "middle" });
      t.drawText(this.shown ? p.pin.slice(0, 3) + " " + p.pin.slice(3) : "••• •••", this.w - 24, 238,
        { color: DLZMOD_accent(), font: Font.font(600, "34pt"), align: "right", valign: "middle" });
      t.drawText(p.wait ? "Too many wrong PINs: wait " + p.wait + " s"
        : p.own ? "Stays until you change it" : "A new one after each pairing", this.w - 24, 276,
        { color: p.wait ? Color.red2 : "#888888", font: Font.font(500, "12pt"), align: "right", valign: "middle" });
    },
  });
}

// turning it on asks first, as SSH does; the switch goes back to the server's state meanwhile
function DLZMOD_confirmPair() {
  const page = DLZMOD_page();
  if (page) page.pair.update();
  new PopupConfirm(app, {
    title: "Control from other devices",
    text: "Computers on this network can control the mixer\nin a web browser after entering the PIN shown here.\nOnly on a network you trust.",
    buttons: [{ text: "Turn on", colors: [Color.deny, Color.red] }, { text: lang.CANCEL }],
    icon: $FA.exclamation,
    func: () => {
      DLZMOD_netBusy("Switching control from other devices on…", 30, $FA.lock);
      $NET.cmd("DLZMOD_NET", { op: "pair", on: !0 });
    },
  });
}

// on a PIN pad in the layout of Mackie's System Lock (PopupLock: 3 x 4 keys, the digits above as
// underscores), for 6 digits; the server checks it too (not an obvious one). Set: no popup, the
// panel shows the new PIN (DLZMOD_netResult, quiet)
function DLZMOD_askOwnPin() {
  DLZMOD_pinPad("Your own PIN", (pin) => {
    DLZMOD_netBusy("Setting your PIN…", 30, $FA.lock);
    $NET.cmd("DLZMOD_NET", { op: "pairPin", pin: pin });
  });
}

// Mackie's PopupLock layout and behaviour (the back key closes, a 7th digit starts over, the lock
// key works once all digits are in), for n digits and its own action
function DLZMOD_pinPad(title, onDone, n = 6) {
  new PopupWindow(app, {
    w: 350, h: 430, value: "", color: Color.main,
    input: function (d) {
      if (this.value.length >= n) this.value = "";
      this.value += d;
      this.done.enabled = this.value.length === n;
      this.update();
    },
    initWidgets: function () {
      const keys = [];
      for (let i = 0; i < 9; i++) keys.push(["" + (i + 1), () => this.input(i + 1)]);
      keys.push(["", () => this.close(), { paintOverlay: function (t) {
        t.drawText($MI.arrow_back, this.w / 2 | 0, this.h / 2 | 0, { color: Color.white30, font: Font.mi("28px"),
          align: "center", valign: "middle" });
      } }]);
      keys.push(["0", () => this.input(0)]);
      keys.push(["", () => {
        const v = this.value;
        this.close();
        setTimeout(() => onDone(v), 0);   // once the popup has closed
      }, { enabled: !1, colors: [Color.confirm, Color.main], paintOverlay: function (t) {
        t.drawText($FA.check, this.w / 2 | 0, this.h / 2 | 0, { color: this.state ? Color.white : Color.main,
          font: Font.fa("28px"), align: "center", valign: "middle" });
      } }]);
      keys.forEach((k, i) => {
        const b = new E1Button(this, Object.assign({ anchors: [76 * (i % 3 - 1), 72 * (i / 3 | 0) - 60, , , !0, !0],
          size: [66, 60], text: k[0], font: Font.font(600, "15pt"), textColor: Color.white, onPress: k[1] }, k[2] || {}));
        if (i === 11) this.done = b;
      });
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      const c = this.w / 2 | 0, step = 34;
      t.drawText(title, c, 26, { color: "#C2C2C2", font: Font.font(600, "16pt"), align: "center", valign: "middle" });
      t.fRect(Color.bgDark, c - 120, 55, 240, 50, 8);
      t.setParams({ color: this.color, font: Font.font(600, "24pt") });
      (this.value + "_".repeat(n - this.value.length)).split("").forEach((ch, i) => {
        t.drawText(ch, c + step * (i - (n - 1) / 2), 80);
      });
    },
  });
}

// in a browser (Mackie's EXTERNAL: not the mixer's own screen; set before startGUI builds the
// pages, so widgets can be left out when they are made)
function DLZMOD_external() {
  return typeof EXTERNAL !== "undefined" && !!EXTERNAL;
}

// what the server only takes from the screen and the browser still offers (unlocking a locked
// mixer, patch.py) says so instead of acting as if it worked; true: stop there. System Lock, Factory
// Reset and the Network and Remote tabs are not shown in a browser at all
function DLZMOD_screenOnly() {
  if (!DLZMOD_external()) return !1;
  showMessage("Only on the mixer's own screen", { title: DLZMOD_tabLabel(), font: Font.font(500, "17pt"), textDY: 32 });
  return !0;
}

function DLZMOD_confirmPairForget() {
  const own = !!(DLZMOD_netState().pair || {}).own;
  new PopupConfirm(app, {
    title: "Forget all devices",
    text: own ? "Every paired device is disconnected and needs your PIN again.\nChange the PIN too if others know it."
      : "Every paired device is disconnected and needs the new PIN again.",
    buttons: [{ text: "Forget", colors: [Color.deny, Color.red] }, { text: lang.CANCEL }],
    icon: $FA.lock,
    func: () => {
      DLZMOD_netBusy("Forgetting all devices…", 30, $FA.lock);
      $NET.cmd("DLZMOD_NET", { op: "pairForget" });
    },
  });
}

// Wi-Fi network list: a Mackie popup (modal: the page behind it takes no touches), up to 6
// networks, connected first, then by signal (the server sorts). A tap closes it and connects
// (password on Mackie's keyboard when the network has one), or offers to forget a saved one.
function DLZMOD_setWifiList(l) {
  const p = DLZMOD_wifiList.popup;
  if (p) p.setList(l);
}

function DLZMOD_wifiList() {
  const ROWS = 6, ROW_H = 44, TOP = 66, W = 720;
  if (DLZMOD_wifiList.popup) return;
  DLZMOD_wifiList.popup = new PopupWindow(app, {
    w: W, h: 430, bgColor: Color.bgPopup, list: [], scanning: !1, error: "",
    initWidgets: function () {
      for (let i = 0; i < ROWS; i++) {
        new Widget(this, {
          anchors: [24, TOP + i * ROW_H], size: [W - 48, ROW_H - 4], opaque: !1, idx: i,
          paint: function () {},   // touch area only: the popup paints the rows
          onup: function () {
            const n = this.parent.list[this.idx];
            if (n && !this.parent.scanning) this.parent.pick(n);
          },
        });
      }
      this.scan = new E1Button(this, {
        anchors: [24, null, null, 22], size: [210, 50], text: "Scan Again",
        onPress: () => this.rescan(),
        getState: function () {
          this.enabled = !this.parent.scanning;
        },
      });
      new E1Button(this, {
        anchors: [null, null, 24, 22], size: [210, 50], text: lang.CANCEL,
        onPress: () => this.close(),
      });
      this.rescan();
    },
    // every way out ends here: close() (Cancel, a pick) destroys it, and so does a tap outside the
    // popup, which skips onClose (the marker then stayed set and the button did nothing until a
    // restart [device]); PopupWindow's own onDestroy resets the overlay's background
    onDestroy: function () {
      DLZMOD_wifiList.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
      $NET.cmd("DLZMOD_NET", { op: "status" });
    },
    rescan: function () {
      this.scanning = !0;
      this.error = "";
      this.update();
      $NET.cmd("DLZMOD_NET", { op: "scan" });
    },
    setList: function (l) {
      this.scanning = !1;
      this.list = (l && l.networks || []).slice(0, ROWS);
      this.error = l && l.error || "";
      this.update();
    },
    pick: function (n) {
      this.close();   // the keyboard and the other popups need the screen to themselves
      if (n.security === "unsupported") {
        return DLZMOD_netResult({ ok: !1, text: n.ssid + " uses a login this mixer\ndoes not support (WEP or company login)." });
      }
      if (n.active || n.known) {
        return new PopupConfirm(app, {
          title: n.ssid, text: n.active ? "Connected. Forget this network?" : "Saved. Forget this network?",
          buttons: [{ text: "Forget", colors: [Color.deny, Color.red] }, { text: lang.CANCEL }],
          icon: $FA.wifi,
          func: () => {
            DLZMOD_netBusy("Forgetting " + n.ssid + "…", 60);
            $NET.cmd("DLZMOD_NET", { op: "forget", ssid: n.ssid });
          },
        });
      }
      const connect = (pw) => {
        DLZMOD_netBusy("Connecting to " + n.ssid + "…", 150);
        $NET.cmd("DLZMOD_NET", { op: "connect", ssid: n.ssid, security: n.security, password: pw });
      };
      if (n.security === "open") return connect("");
      DLZMOD_askPassword("Wi-Fi password for " + n.ssid, (pw) => {
        if (pw.length < 8) return DLZMOD_netResult({ ok: !1, text: "A Wi-Fi password has 8 to 63 characters" });
        connect(pw);
      });
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      t.drawText("Wi-Fi Networks", this.w / 2 | 0, 36, { color: Color.white, font: Font.font(600, "18pt"),
        align: "center", valign: "middle" });
      const msg = this.scanning ? "Looking for networks…" : this.error || (this.list.length ? "" : "No networks found");
      if (msg) t.drawText(msg, this.w / 2 | 0, TOP + 2 * ROW_H, { color: Color.text, font: Font.font(500, "14pt"),
        align: "center", valign: "middle" });
      if (this.scanning) return;
      this.list.forEach((n, i) => {
        const y = TOP + i * ROW_H, cy = y + (ROW_H - 4) / 2 | 0, right = this.w - 24;
        t.fRect(Color.buttonBg, 24, y, W - 48, ROW_H - 4);
        // signal: four bars, lit by strength
        for (let b = 0; b < 4; b++) {
          const h = 6 + b * 6;
          t.fRect(n.signal > b * 25 ? (n.active ? Color.main : Color.white) : "#555555", 40 + b * 8, cy + 12 - h, 5, h);
        }
        t.drawText(n.ssid, 90, cy, { color: n.active ? Color.main : Color.white, font: Font.font(500, "15pt"),
          align: "left", valign: "middle", max: W - 300 });
        const tag = n.active ? "Connected" : n.known ? "Saved" : n.security === "unsupported" ? "Not supported" : "";
        if (tag) t.drawText(tag, right - 44, cy, { color: n.active ? Color.main : "#888888", font: Font.font(500, "12pt"),
          align: "right", valign: "middle" });
        if (n.security !== "open") t.drawText($FA.lock, right - 20, cy, { color: "#888888", font: Font.fa("16px"),
          align: "center", valign: "middle" });
      });
    },
  });
}

// #60: the headphone page (PageAux, patch.py "headphones: ..."). Hear Solo: whether solo replaces this
// headphone's sound (a.N.dlzmodSolo, read by the audio graph; on for headphone 1 by default, as
// stock, where only headphone 1 heard solo); a switch in the right column, between the Color button
// and Send to USB. x: the column's left edge as Mackie places its switches there
function DLZMOD_hpSoloSwitch(page, x) {
  return new Switcher(page, {
    anchors: [x + 11, DLZMOD_hpSoloY()], size: [68, 44], margin: 10,
    bgColors: [Color.buttonBg, Color.main], knobMargin: 0,
  });
}

function DLZMOD_hpSoloY() {
  return 287;
}

// its label above it, as Mackie labels Send to USB, with the mod's mark next to the switch
function DLZMOD_hpSoloLabel(page, t) {
  const w = page.dlzmodSolo;
  if (!w) return;
  t.drawText("Hear\n" + (lang.SOLO || "Solo"), w.geomCenterX(), w.y - 10 - 2, { dy: 18 });
  DLZMOD_stockMark(t, w, w.x - 12);
}

// Send to USB: each headphone on its own pair (graph-mod/dlzmod-graph.js, DLZMOD_hpUsbOut)
function DLZMOD_hpUsbLabel(hp) {
  return lang.SEND_TO + "\n" + lang.USB + " " + (3 + 2 * hp) + "-" + (4 + 2 * hp);
}

// #18 ducking: its settings on the pad editor's Ducking page (Pads, a pad in Control mode), where
// stock only says what the mode does. Global keys (dlzmod-server.js DLZMOD_duckKeys, the same list),
// read by the audio graph (graph-mod/dlzmod-graph.js): how deep, from what level and how fast the
// strips duck, which mics trigger it and which strips duck, and stock's own "Auto-Ducking" setting
// (settings.rec.autoDucking, never shown by stock): ducking on without a pad.
function DLZMOD_duckKeys() {
  const k = { "dlzmod.duck.depth": 0.6, "dlzmod.duck.threshold": 0.5, "dlzmod.duck.speed": 1 };
  for (let i = 0; i < 4; i++) k[`dlzmod.duck.src.${i}`] = i === 0 ? 1 : 0;
  for (const s of ["i.0", "i.1", "i.2", "i.3", "p.0", "p.1", "p.2", "v.0", "v.1", "s"]) k[`dlzmod.duck.on.${s}`] = 1;
  return k;
}

// the slider values in dB, as the graph has them (DLZMOD_duckDepth, DLZMOD_duckThreshold)
function DLZMOD_duckDb(v, threshold) {
  return Math.round(threshold ? -45 + 40 * v : -30 + 25 * v);
}

// this model's strips: [label, key]. The mics trigger; every strip can be ducked (stock: all but
// mic 1). Labelled as the Overview's strips: the samples are 7/8 on the XS, 11/12 on the full-size
function DLZMOD_duckStrips(lite = typeof LITE_MODE !== "undefined" && LITE_MODE) {
  const mics = lite ? ["1", "2"] : ["1", "2", "3", "4"];
  const rest = lite ? [["3/4", "p.0"], ["5/6", "p.1"], ["7/8", "s"], ["9/10", "v.0"], ["11/12", "v.1"]]
    : [["5/6", "p.0"], ["7/8", "p.1"], ["9/10", "p.2"], ["11/12", "s"]];
  return { mics: mics.map((n, i) => [n, i]), ducked: mics.map((n, i) => [n, "i." + i]).concat(rest) };
}

// the page's layout (its own coordinates, 590 wide; the mode buttons end at 155)
function DLZMOD_duckLayout() {
  return { text: 178, slider: 218, row2: 296, trig: 366, duck: 436, rowX: 96, pitch: 58 };
}

// the widgets, built hidden with the page (patch.py: after Fade's); DLZMOD_duckShow shows them
function DLZMOD_duckWidgets(page) {
  DLZMOD_initKeys();
  const L = DLZMOD_duckLayout(), strips = DLZMOD_duckStrips();
  const hidden = { visible: false };
  const slider = (x, key) => new E1HSlider(page, Object.assign({ w: 262, anchors: [x, L.slider], color: Color.main,
    bgColor: page.bgColor, marks: Util.range(0, 1, 0.1), key: key }, hidden));
  // Mackie's switch of the Mute Group page (68 x 44, its lane 48 x 24)
  const sw = (x, y, key, extra) => new E1Switcher(page, Object.assign({ anchors: [x, y], key: key }, hidden, extra));
  const w = {
    depth: slider(16, "dlzmod.duck.depth"),
    threshold: slider(312, "dlzmod.duck.threshold"),
    speed: new SwitchBox(page, Object.assign({
      anchors: [24, L.row2], w: 3 * 86, h: 44, itemWidth: 86, key: "dlzmod.duck.speed",
      items: [["Slow", "Normal", "Fast"]], bgColor: Color.buttonBg, color: Color.main,
      alphaOn: 1, textColorOn: Color.white, border: 0, borderOn: 0,
      textStyle: { offsetX: 0, offsetY: 1, font: Font.font(500, "13pt"), align: "center", valign: "middle" },
    }, hidden)),
    always: new E1Switcher(page, Object.assign({ anchors: [590 - 24 - 68, L.row2], key: "settings.rec.autoDucking" }, hidden)),
    trig: strips.mics.map(([, i], n) => sw(L.rowX + L.pitch * n, L.trig, `dlzmod.duck.src.${i}`)),
    duck: strips.ducked.map(([, k], n) => sw(L.rowX + L.pitch * n, L.duck, `dlzmod.duck.on.${k}`, {
      // a mic that triggers is never ducked itself (the graph): its switch greyed out meanwhile
      getState: function () {
        this.value = this.getVal();
        this.enabled = !(k.startsWith("i.") && Data.get(`dlzmod.duck.src.${k.slice(2)}`));
      },
    })),
  };
  // the values and the greyed-out switches follow a change, also one made in a browser
  for (const k of Object.keys(DLZMOD_duckKeys()).concat("settings.rec.autoDucking")) {
    Data.regWidget(k, () => page.visible && w.depth.visible && page.update());
  }
  // leaving the pad editor (or its Control page) gives the knobs back. Stock's setMode hides the
  // editor's three sub-pages and then shows one, on every sync of the editor: only when the page is
  // still out of sight once that is done, or the knobs would go back and forth (their stand-ins to
  // the middle, the rings flashing)
  const onHide = page.onHide;
  page.onHide = function () {
    setTimeout(() => {
      if (!(typeof page.globalVisible === "function" ? page.globalVisible() : page.visible)) DLZMOD_padKnobs(null);
    }, 0);
    return typeof onHide === "function" ? onHide.apply(this, arguments) : undefined;
  };
  return w;
}

// the knobs next to the screen on the pad editor's Control page, which stock leaves on the
// Overview's (app.mixer.setKnobs, the editor's onShow). Ducking (#18): knob 1 the depth, knob 2 the
// threshold, through the stand-ins of #238 (faderlink's table has no dlzmod.* keys). Fade: knob 1
// the pad's fade-out time, knob 2 its fade-in time, on the pad's own keys (B.x.y.ctrl.fade.*, in
// faderlink's table), as stock's sample editor puts its fades on the knobs. 3 and 4 dark. Any other
// mode, or the page gone: the Overview's back, but only while the panel still has this list, so a
// page shown meanwhile keeps its own. prefix = the pad's keys ("B.1.0.").
// A moment after the call (DLZMOD_padKnobs.delay ms), so the page's own frame goes out first: done in
// the same tick, the knobs' keys and the panel's redraw held the new page back on the mixer, the
// rings changing well before the screen [user]. The last call within that moment counts
function DLZMOD_padKnobs(mode, prefix) {
  const s = DLZMOD_padKnobs;
  clearTimeout(s.timer);
  s.timer = setTimeout(() => DLZMOD_padKnobsNow(mode, prefix), s.delay);
}
DLZMOD_padKnobs.delay = 150;

// (in a browser the panel only shows them, #51)
function DLZMOD_padKnobsNow(mode, prefix) {
  if (typeof app === "undefined" || !app || !app.panel) return;
  const M = typeof E_PAD_CONTROL_MODE === "undefined" ? {} : E_PAD_CONTROL_MODE;
  const want = mode === undefined || mode === null ? null
    : mode === M.DUCKING ? "ducking" : mode === M.FADE && prefix ? "fade " + prefix : null;
  const s = DLZMOD_padKnobs, mine = s.list && app.panel.data === s.list;
  // already set: setting it again would put the stand-ins back to their middle
  if (mine && s.sig === want) return;
  s.list = null;
  s.sig = null;
  if (!want) {
    if (mine && app.mixer) app.mixer.setKnobs();
    return;
  }
  const knob = (key, title, name, text, step) => ({
    title: () => title, subTitle: () => name, valueText: text, value: () => Data.get(key), keys: [key],
    color: () => Color.main, control: { key: key, color: Color.main }, stepKey: step ? key : undefined,
  });
  const duck = lang.DUCKING || "Ducking", fade = lang.FADE || "Fade";
  s.list = DLZMOD_knobs(want === "ducking" ? [
    knob("dlzmod.duck.depth", duck, "Depth", (v) => DLZMOD_duckDb(v, false) + " dB", true),
    knob("dlzmod.duck.threshold", duck, "Threshold", (v) => DLZMOD_duckDb(v, true) + " dB", true), null, null,
  ] : [
    knob(prefix + "ctrl.fade.out", fade, lang.FADE_OUT || "Fade Out", (v) => (0 | VtoPadFadeOut(v)) + (lang.MS || "ms")),
    knob(prefix + "ctrl.fade.in", fade, lang.FADE_IN || "Fade In", (v) => (0 | VtoPadFadeIn(v)) + (lang.MS || "ms")), null, null,
  ]);
  s.sig = want;
  SET_KNOBS(s.list);
}

function DLZMOD_duckAll(w) {
  return [w.depth, w.threshold, w.speed, w.always, ...w.trig, ...w.duck];
}

// the page's sync (patch.py), with every mode (mode, the pad's prefix): the ducking widgets on the
// Ducking page only, and the knobs of the mode
function DLZMOD_duckShow(page, mode, prefix) {
  const w = page.dlzmodDuck;
  if (!w) return;
  const on = typeof E_PAD_CONTROL_MODE !== "undefined" && mode === E_PAD_CONTROL_MODE.DUCKING;
  DLZMOD_duckAll(w).forEach((x) => (on ? x.show() : x.hide()));
  DLZMOD_padKnobs(mode, prefix);
}

// the page's paint on the Ducking page, in place of stock's text: the labels, the values, the mod's
// marks (ground rule 9). Fonts and colours as the Fade page's labels
function DLZMOD_duckPaint(page, t) {
  const w = page.dlzmodDuck;
  if (!w) return;
  const L = DLZMOD_duckLayout(), strips = DLZMOD_duckStrips();
  const label = { font: Font.font(500, "14pt"), color: Color.text, align: "left", valign: "middle" };
  const value = Object.assign({}, label, { align: "right" });
  const small = { font: Font.font(500, "12pt"), color: Color.gray69, align: "center", valign: "middle" };
  const mark = (x, y) => DLZMOD_stockMark(t, { geomCenterY: () => y }, x);
  t.drawText("Lowers the other channels while a trigger mic is heard.", page.w / 2 | 0, L.text,
    { font: Font.font(500, "13pt"), color: Color.white, align: "center", valign: "middle" });
  const top = L.slider - 14;
  [[w.depth, "Depth", DLZMOD_duckDb(Data.get("dlzmod.duck.depth"), false)],
    [w.threshold, "Threshold", DLZMOD_duckDb(Data.get("dlzmod.duck.threshold"), true)]].forEach(([s, name, db]) => {
    t.drawText(name, s.x + 11, top, label);
    t.drawText(db + " dB", s.x + s.w - 11, top, value);
    mark(s.x, top);
  });
  const row2 = w.speed.geomCenterY();
  t.drawText("Speed", 24, w.speed.y - 14, label);
  mark(12, w.speed.y - 14);
  t.drawText("Always on", 312, row2 - 10, label);
  t.drawText("no pad needed", 312, row2 + 12, Object.assign({}, small, { align: "left" }));
  mark(300, row2);
  [[w.trig, "Trigger", strips.mics], [w.duck, "Ducked", strips.ducked]].forEach(([row, name, list]) => {
    const y = row[0].geomCenterY();
    t.drawText(name, 24, y, label);
    mark(12, y);
    row.forEach((s, n) => t.drawText(list[n][0], s.geomCenterX(), s.y - 2, small));
  });
}

// #26: recordings to a computer (dlzmod-server.js, DLZMOD_recHttp). A download button on the Media
// page, left of Sort (patch.py; style: the page's own button style), only in a browser
// (DLZMOD_external, known before the pages are built: never on the mixer's own screen), enabled in a
// recordings folder only (the server serves nothing else), like stock's Rename and Delete. The path
// label (520 wide around x 29) then ends left of it: Mackie shortens a longer path with " .. ".
// A selected recording downloads on its own; nothing (or a folder) selected asks to download all
// the folder's recordings
function DLZMOD_mediaDownloadButton(page, style) {
  const external = DLZMOD_external();
  if (external && page.lPath) page.lPath.setSize(424, 40);
  return new E1Button(page, Object.assign({}, style, {
    // Font Awesome's "download" (in Mackie's font, not in its $FA list)
    anchors: [264, -214, null, null, !0, !0], text: "\uf019", visible: external, regKey: ["player.path"],
    getState: function () {
      this.enabled = !!DLZMOD_recFolder(page.getPath());
    },
    onPress: () => DLZMOD_download(page),
  }));
}

// #14: date and time in recording names (dlzmod-server.js, DLZMOD_recStamp), a switch on Settings,
// Recording / Routing, in the form of the panel's own rows: key, label, the reset button's value.
// Settings builds that panel before the Mod page, so the keys are added here already
function DLZMOD_recDateRow() {
  DLZMOD_initKeys();
  return ["dlzmod.recDate", "Date & Time in Name", 0];
}

// the panel's switch rows (stock: 64 px apart from 190, three of them): four, 52 apart from 178, the
// last ending 14 px above the panel's bottom (392)
function DLZMOD_recRowY(i) {
  return 178 + 52 * i;
}

// #20 Sleep mode (dlzmod-server.js, DLZMOD_sleepSet): the screen and the LEDs off, the sound running.
// dlzmod.sleep is the server's word on it. Asleep, the screen drops touches: its backlight is off,
// and a touch would press what nobody sees; a press asks the server to wake the mixer (#342: the
// way back when the buttons and knobs hang), at most once a second, and only the next touch acts.
// A release still goes through, so nothing stays held when the mixer falls asleep under a finger.
// Awake, the server hears of a touch at most every 10 s, for the idle timer (DLZMOD_SLEEP_TOUCH_MS
// there)
function DLZMOD_sleepTouch(msg) {
  const kind = String(msg).split("_")[0], s = DLZMOD_sleepTouch;
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  // a move or release goes on only after a press that went on (a touch held when the mixer fell asleep
  // ends); one whose press was dropped (asleep, or a touch that began asleep and goes on awake) is
  // dropped too
  if (kind === "UP") {
    const held = !!s.down;
    s.down = false;
    return !held;
  }
  if (Data.get("dlzmod.sleep")) {
    if (kind === "DOWN" && (s.woke === undefined || Math.abs(now - s.woke) >= 1000)) {
      s.woke = now;
      $NET.cmd("DLZMOD_SLEEP", { wake: 1 });
    }
    return true;
  }
  if (kind === "MOVE") return !s.down;
  if (kind === "DOWN") {
    s.down = true;
    if (s.sent === undefined || Math.abs(now - s.sent) >= 10000) {
      s.sent = now;
      $NET.cmd("DLZMOD_SLEEP", { touch: 1 });
    }
  }
  return false;
}

// the pad editor's seventh Control mode (patch.py): its name, icon (Font Awesome's moon, in the
// mixer's fa-solid font) and text, and the seven buttons' places: stock's six are 96 wide, 98 apart,
// centred; seven of those would not fit the 590 px page
function DLZMOD_sleepLabel() {
  return "Sleep";
}

function DLZMOD_sleepIcon() {
  return "";
}

function DLZMOD_padModeW() {
  return 80;
}

function DLZMOD_padModeX(n) {
  return 82 * (n - 3) | 0;
}

// the pad editor (Mackie's PagePadEdit): its Pad Behavior row (Toggle / Hold) hidden for a Control pad
// set to Sleep, shown again for the other Control modes. The row's label follows its first button
function DLZMOD_sleepBehavior(page) {
  try {
    const p = page.getPrefix();
    if (Data.get(p + "mode") !== E_PAD_MODE.CONTROL) return;
    const sleep = Data.get(p + "ctrl.mode") === "sleep";
    page.bBehavior.forEach((b) => (sleep ? b.hide() : b.show()));
    page.update();
  } catch (e) {
    console.error("dlzmod: sleep:", e.message);
  }
}

function DLZMOD_sleepPadText() {
  return "Press to put the mixer to sleep: the screen and the lights go off, the sound keeps running. " +
    "This pad glows dimly while it sleeps. Any button, pad, knob, fader or a tap on the screen wakes it.";
}

// the brightness panel's rows (stock: three sliders from 65, 125 apart, in a panel ~370 high): the
// three stock sliders and Button Brightness (n = 3) 66 apart from 52, then the Sleep After row (n = 4:
// its control's top)
function DLZMOD_brightRow(n) {
  return n < 4 ? 52 + 66 * n : 52 + 66 * 3 + 70;
}

// #331 Button Brightness (dlzmod.button, 0..1: the LEDs' own level, 0 off; the server sends it,
// DLZMOD_buttonLevel there) under Mackie's three sliders, in their style. x: the sliders' margin
function DLZMOD_buttonRow(page, x) {
  DLZMOD_initKeys();
  page.dlzmodButton = new E1HSlider(page, { anchors: [x, DLZMOD_brightRow(3), x, null], color: Color.knobs[3],
    marks: Util.range(0, 1, 0.25), label: "Home, REC, AUTOMIX Brightness", key: "dlzmod.button" });
}

// Settings' knob panel (patch.py): Mackie's three brightness knobs, and the fourth, unused there, on
// Button Brightness in their style, through the stand-in (DLZMOD_knobs)
function DLZMOD_brightKnobs(list) {
  if (!Array.isArray(list) || list.length !== 3) return list;
  DLZMOD_initKeys();
  const key = "dlzmod.button";
  return DLZMOD_knobs(list.concat([{ title: () => lang.BRIGHTNESS, subTitle: () => "Home, REC",
    valueText: (v) => $F.toText($F.VtoPERCENT(v), 0, "%"), value: () => Data.get(key), keys: [key],
    color: () => Color.knobs[3], control: { key, color: Color.knobs[3] }, stepKey: key }]));
}

// Settings, System, the brightness panel (patch.py): Sleep After (dlzmod.sleepAfter, minutes, Off by
// default: asleep, the mute lights are dark too) and Sleep Now, under the sliders. x: the sliders'
// margin. Sleep Now only on the mixer's own screen (the server takes it from there alone)
function DLZMOD_sleepRow(page, x) {
  DLZMOD_initKeys();
  const items = DLZMOD_sleepAfterItems(), y = DLZMOD_brightRow(4);
  page.dlzmodSleep = DLZMOD_switchBox(page, x, y, 46, "dlzmod.sleepAfter", items.map((i) => i[0]), 44, "13pt");
  page.dlzmodSleep.label = "Sleep After (minutes)";
  // the key holds the minutes, not the choice's place (SwitchBox's values)
  page.dlzmodSleep.values = items.map((i) => i[1]);
  page.dlzmodSleepNow = new E1Button(page, {
    anchors: [null, y, x, null], w: 108, h: 46, text: "Sleep Now", textColor: Color.white, visible: !DLZMOD_external(),
    colors: [Color.buttonBg, DLZMOD_accent()], textColorON: "#000000",
    textStyle: { font: Font.font(500, "13pt") },
    onPress: () => $NET.cmd("DLZMOD_SLEEP", { sleep: 1 }),
  });
}

// the choices: label, minutes
function DLZMOD_sleepAfterItems() {
  return [["Off", 0], ["10", 10], ["15", 15], ["30", 30], ["60", 60]];
}

// the mod's mark at the labels of Button Brightness and Sleep After
function DLZMOD_sleepMark(t, page) {
  for (const w of [page.dlzmodButton, page.dlzmodSleep]) if (w) DLZMOD_stockMark(t, { geomCenterY: () => w.y - 12 });
}

// #193: the player's title line (dspserver's "artist - title", the file name when there is no title)
// without the artist dspserver writes into every recording of its own; other files keep their artist
function DLZMOD_trackName(name) {
  const own = "DLZ|Creator - ";
  return typeof name === "string" && name.startsWith(own) ? name.slice(own.length) : name;
}

// the mod's mark on a setting in a stock screen (ground rule 9, for bug reports and support): a short
// bar in the mod's yellow left of the setting's label (at x), at the height of its control w
function DLZMOD_stockMark(t, w, x = 10) {
  if (!w) return;
  // fRect leaves its colour as the fill style, and Mackie's next label (Color, #60) draws in it
  const fill = t.fillStyle;
  t.fRect(DLZMOD_yellow(), x, w.geomCenterY() - 9, 3, 18);
  t.fillStyle = fill;
}

// the Media page's path ("sd:\DLZ_Creator_XS_Recordings") to {medium, dir} when it is a recordings
// folder (dlzmod-server.js, DLZMOD_REC_DIRS), else null
function DLZMOD_recFolder(path) {
  const m = /^(sd|usb):\\(DLZ_Creator_Recordings|DLZ_Creator_XS_Recordings)$/.exec(path || "");
  return m ? { medium: m[1], dir: m[2] } : null;
}

// the server's list first: it knows whether the mixer records and leaves out recordings still being
// written, and gives the sizes for the question
function DLZMOD_download(page) {
  const f = DLZMOD_recFolder(page.getPath());
  if (!f) return;
  const sel = page.list.selected();
  const title = "Download";
  fetch("/dlzmod-rec", { cache: "no-store" })
    .then((r) => r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status)))
    .then((list) => {
      if (list.recording) {
        return showMessage("The mixer is busy with a recording.\nDownload when it has finished.", { title: title });
      }
      const m = list.media.find((x) => x.medium === f.medium);
      const files = m ? m.files.filter((x) => x.dir === f.dir) : [];
      const all = () => DLZMOD_downloadFiles(f, files);
      const allText = (files.length === 1 ? "1 recording" : "all " + files.length + " recordings") +
        " (" + DLZMOD_size(files.reduce((s, x) => s + x.size, 0)) + ")";
      const several = "Your browser may ask to allow several downloads.";
      // a selected recording: that one or all of them (Mackie's list cannot be unselected)
      if (sel && !sel.endsWith("\\")) {
        const one = files.find((x) => x.name === sel);
        if (!one) return showMessage(sel + "\ncannot be downloaded.", { title: title });
        const just = () => (DLZMOD_downloadFiles(f, [one]), showToast("Downloading: " + sel));
        if (files.length === 1) return just();
        const style = { textStyle: { font: Font.font(600, "16pt") }, textColors: [Color.main, Color.white],
          colors: [Color.confirm, Color.main] };
        // three buttons of Mackie's fixed width: a wider popup
        return askConfirm("Download " + sel + "\nor " + allText + "?\n" + several, { title: title, w: 760, buttons: [
          Object.assign({ text: "This one", onPress: function () { this.parent.destroy(), just(); } }, style),
          // All in Mackie's blue, darkened like its confirm green, so the two stand apart
          Object.assign({}, style, { text: "All " + files.length, textColors: [Color.blue, Color.white],
            colors: ["#1B455A", Color.blue], onPress: function () { this.parent.destroy(), all(); } }),
          { text: $FA.times, textStyle: { font: Font.fa("36px") }, textColors: [Color.white, Color.white],
            colors: [Color.deny, Color.red], onPress: function () { this.parent.destroy(); } },
        ] });
      }
      if (!files.length) return showMessage("No recordings to download here.", { title: title });
      askConfirm("Download " + allText + "?\n" + several, { title: title }, all);
    })
    .catch(() => showMessage("The mixer did not answer. Try again.", { title: title }));
}

// each file to the browser's downloads (it runs a few at a time, each can resume on its own)
function DLZMOD_downloadFiles(f, files) {
  files.forEach((x, i) => setTimeout(() => {
    const a = document.createElement("a");
    a.href = "/dlzmod-rec/" + f.medium + "/" + encodeURIComponent(f.dir) + "/" + encodeURIComponent(x.name);
    a.download = x.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }, i * 400));
}

// one decimal below 10, the unit the number rounds to: 9.96 MB is "10 MB", 999.6 MB "1.0 GB"
function DLZMOD_size(bytes) {
  if (bytes < 1e3) return bytes + " bytes";
  const units = ["KB", "MB", "GB", "TB"];
  const fmt = (v) => (Number(v.toFixed(1)) >= 10 ? v.toFixed(0) : v.toFixed(1));
  let v = bytes / 1e3, i = 0;
  while (i < units.length - 1 && Number(fmt(v)) >= 1000) {
    v /= 1e3;
    i++;
  }
  return fmt(v) + " " + units[i];
}

// #196: a layer of paint over the whole screen is ~20 ms of GPU, and glesgui has no cheaper way to
// paint, a clear included. In a full redraw (UI._drawAll) every pixel gets painted, so the clear goes
// (patch.py). So do backgrounds a widget would paint over its page's same colour: the file lists of
// Snapshots and Media, the FX panels, the Overview's strips. Redrawn on its own, a widget's background
// is what wipes its old contents, so it stays.
var DLZMOD_fullRedraw = false;

// #243: the top sheet (fctx) has a framebuffer of its own in glesgui, so clearing it paints one full
// layer in a pass of its own, on every full redraw, while the pages leave the sheet empty. True only
// after a whole-sheet clear with no fctx command since (patch.py lowers it on each one, and on
// connecting to glesgui: a new glesgui's sheet was never cleared). Only on the mixer: a browser's
// canvas calls do not pass through wrapObject.
var DLZMOD_fgEmpty = false;

function DLZMOD_fgClear(ui) {
  if (DLZMOD_fgEmpty) return;
  ui.fctx.clearRect(0, 0, ui.w, ui.h);
  DLZMOD_fgEmpty = !!$ENV.isNode;
}

function DLZMOD_bgNeeded(w) {
  if (!DLZMOD_fullRedraw || w._CACHING) return true;
  const p = w.parent;
  if (!p) return true;
  switch (p.widgetName) {
    case "PageSnapshots":
    case "PageMedia":
      // both pages paint list.bgColor under their list (and a margin around it), so no compare here
      return p.list !== w;
    case "PageReverb":
    case "PageDelay":
    case "MainMixer":
      // the Overview's background is a colour of its own (DLZMOD_ovColor): what counts is what gets drawn
      return DLZMOD_drawColor("fillStyle", p.bgColor) !== DLZMOD_drawColor("fillStyle", w.bgColor);
    default:
      return true;
  }
}

// #274: a widget queued before its page in the same tick is painted twice: alone, then again by the
// page's redraw, which repaints every child (the pad editor's mode panel, 48 % of the screen, on each
// mode tap). Mackie's queue only stops a child queued after its page. True when a parent waits later
// in this tick's queue (q, between index i and the loop's end n; not one queued past n or in a group
// update) and nothing cached sits in between. The child keeps its flag: the page's repaint lowers it,
// so one still raised after the loop was not painted, and DLZMOD_paintLeftOut paints it (a page
// hidden meanwhile, a cache, anything that stopped the page).
var DLZMOD_leftOut = [];

function DLZMOD_repaintedByParent(w, q, i, n) {
  if (w._CACHING || w._overlay) return false;
  for (let p = w.parent; p; p = p.parent) {   // up to the UI, which is never queued or cached
    if (p._CACHING) return false;
    const at = p.UPDATE_QUEUED ? q.indexOf(p, i + 1) : -1;
    if (at > i && at < n && p.visible && !p.hidden) {
      DLZMOD_leftOut.push(w);
      return true;
    }
  }
  return false;
}

function DLZMOD_paintLeftOut(ui) {
  const left = DLZMOD_leftOut;
  DLZMOD_leftOut = [];
  for (const w of left) if (w.UPDATE_QUEUED && w.visible) w.internalUpdate(ui.ctx);
}

// #274: the pad editor's card: Mackie's look paints it #222222 on black; the mod's themes give it the
// page's colour, over which the fill paints nothing new. The path stays for the border's stroke.
function DLZMOD_padCard(t, x, y, w, h, r) {
  if (DLZMOD_drawColor("fillStyle", Color.bgOld) !== DLZMOD_drawColor("fillStyle", Color.bg)) {
    t.fRect(Color.bgOld, x, y, w, h, r);
  } else {
    t.beginPath();
    t.roundRect(x, y, w, h, r);
  }
}

// #245: a strip's name plate in the strip's own colour: in a full redraw that colour is already under
// it, whether the strip painted it or its page did. Redrawn on its own the strip paints both anyway. Not
// so the mix bars and the fader's panel in that same colour: they hide the marks and the colour band
// the strip draws first (1411 pixels differ without them).
function DLZMOD_plateNeeded(strip, c) {
  return !DLZMOD_fullRedraw || !!strip._CACHING
    || DLZMOD_drawColor("fillStyle", c) !== DLZMOD_drawColor("fillStyle", strip.bgColor);
}

// #245: the Overview's background in a full redraw, without the columns of the strips with a colour
// of their own (on an XS in Mackie's look the stereo strips and LR, a quarter of a layer): each of
// these paints its whole height right after this. Between and beside them the page still paints:
// the strips' margins. False: nothing to leave out, the page paints as Mackie's does. Not under a
// see-through colour, which needs what is under it.
function DLZMOD_ovFill(mixer, t) {
  if (!DLZMOD_fullRedraw || mixer._CACHING || mixer.dx || mixer.showScroll) return false;
  const own = mixer.widgets.filter((s) => s.visible && !s._CACHING && s.y === 0 && s.h >= mixer.h
    && DLZMOD_bgNeeded(s) && /^#[0-9a-f]{6}$/i.test(DLZMOD_drawColor("fillStyle", s.bgColor)))
    .sort((a, b) => a.x - b.x);
  if (!own.length) return false;
  t.fillStyle = mixer.bgColor;
  let x = 0;
  for (const s of own) {
    if (s.x > x) t.fillRect(x, 0, s.x - x, mixer.h);
    x = Math.max(x, s.x + s.w);
  }
  if (x < mixer.w) t.fillRect(x, 0, mixer.w - x, mixer.h);
  return true;
}

// #24 any source on any stereo strip: the Setup page's Channel Source is one button (as Preset above
// it) that opens the list of all 7 (6 without NDI), in place of Mackie's 2-3 buttons per strip, on
// Mackie's Pro and Standard layouts (EZ shows no sources; patch.py "sources: ..."). A strip's source: <strip>.dlzmodSrc 0..6 (the pool id,
// graph-mod/dlzmod-graph.js DLZMOD_srcPool, same order) or -1, "as Mackie's src says". A choice the
// strip has in stock is set as Mackie's src (and dlzmodSrc -1), only another one as dlzmodSrc, so a
// version without #24 or a snapshot from before it still finds a valid src. Any stock code that sets
// src (the setup assistant) gives the strip that stock source (DLZMOD_srcSetHook). The pads channel
// ("s.", which has no source in stock) gets the same button: Pads only (s.dlzmodSrc -1, the default)
// or the pads with one of the 7 mixed in (the graph's DLZMOD_padSrc). Mackie's player panel shows
// for it with the button, Keep Pads (s.dlzmodPads: off = the source alone), and a Trim and Mix-Minus
// of their own (s.trim, s.mixminus: stock's pads channel has neither; the trim also on the knob next
// to the screen, through a stand-in: DLZMOD_srcTrimKnobs).

// the pool, in the graph's order: [id as Mackie's getSources has it, label, icon]
function DLZMOD_srcList() {
  const line = LITE_MODE ? ["li34", "li56"] : ["li56", "li78"];
  const lineName = LITE_MODE ? ["3/4", "5/6"] : ["5/6", "7/8"];
  return [
    [line[0], lang.LINE_IN + " " + lineName[0], $MI.wire],
    [line[1], lang.LINE_IN + " " + lineName[1], $MI.wire],
    ["usb12", `${lang.USB} 1/2`, $MI.usb],
    ["usb34", `${lang.USB} 3/4`, $MI.usb],
    ["sd", lang.DISK, $MI.sd],
    ["bt", lang.BLUETOOTH, $MI.bluetooth],
    ["ndi", lang.NETWORK, ICON_FONT.ndi],
  ];
}

// the pool ids the list shows: NDI only where Mackie offers it (HAVE_NDI)
function DLZMOD_srcShown() {
  const ids = [0, 1, 2, 3, 4, 5];
  if (typeof HAVE_NDI === "undefined" || HAVE_NDI) ids.push(6);
  return ids;
}

function DLZMOD_srcStrip(strip) {
  return !!strip && (strip.type === E_CH_TYPE.PLAYER || strip.type === E_CH_TYPE.VIRTUAL || DLZMOD_srcPads(strip));
}

function DLZMOD_srcPads(strip) {
  return !!strip && strip.type === E_CH_TYPE.SAMPLE;
}

// the pads' row: [label, icon] of "the pads only" (-1), the channel's own icon
function DLZMOD_srcPadsOnly(strip) {
  return ["Pads only", strip.getIcon ? strip.getIcon() : ""];
}

// what the list (row) and the button show for a pool id (-1 on the pads: the pads only); the pads'
// button names the pads too while Keep Pads is on
function DLZMOD_srcLabel(strip, id, row) {
  if (id < 0) return DLZMOD_srcPadsOnly(strip);
  const s = DLZMOD_srcList()[id];
  const both = !row && DLZMOD_srcPads(strip) && Data.get(strip.prefix + "dlzmodPads") !== 0;
  return [both ? "Pads + " + s[1] : s[1], s[2]];
}

// the strip's stock choices as pool ids, in the order of its src values
function DLZMOD_srcStock(strip) {
  const ids = DLZMOD_srcList().map((s) => s[0]);
  return strip.getSources().map((s) => ids.indexOf(s[0]));
}

// the strip's pool id now: dlzmodSrc when it holds one, else its src through its stock choices (an
// unknown src counts as its first, as the graph does); the pads: their source, -1 for none
function DLZMOD_srcOf(strip) {
  const mod = Number(Data.get(strip.prefix + "dlzmodSrc"));
  if (mod >= 0 && mod < DLZMOD_srcList().length) return Math.floor(mod);
  if (DLZMOD_srcPads(strip)) return -1;
  const stock = DLZMOD_srcStock(strip);
  const v = stock[Data.get(strip.prefix + "src")];
  return v >= 0 ? v : Math.max(0, stock[0]);
}

function DLZMOD_srcChoose(strip, id) {
  if (DLZMOD_srcPads(strip)) return void Data.set(strip.prefix + "dlzmodSrc", id);
  const v = DLZMOD_srcStock(strip).indexOf(id);
  if (v >= 0) Data.set(strip.prefix + "src", v);
  else Data.set(strip.prefix + "dlzmodSrc", id);
}

// Mackie's src set by any code: the strip follows it (dlzmodSrc back to -1)
function DLZMOD_srcSetHook(k) {
  if (typeof k !== "string" || (k[0] !== "p" && k[0] !== "v") || !/^[pv]\.\d+\.src$/.test(k)) return;
  const mod = k.slice(0, -3) + "dlzmodSrc";
  if (Data.has(mod) && Data.get(mod) !== -1) Data.set(mod, -1);
}

{
  const set = Data.set;
  if (typeof set === "function") Data.set = function (k, ...rest) {
    const r = set.call(this, k, ...rest);
    DLZMOD_srcSetHook(k);
    return r;
  };
}

// mix-minus is for a remote source (Bluetooth, USB, NDI): greyed out on a local one, as stock does
// for its line inputs and the media player, and on the pads without a source
function DLZMOD_srcBlocked(strip) {
  const id = DLZMOD_srcOf(strip);
  return id < 0 || [0, 1, 4].includes(id);
}

// a virtual channel's default icon follows its source (stock: by its src)
function DLZMOD_srcIcon(strip) {
  return DLZMOD_srcList()[DLZMOD_srcOf(strip)][2] || 0;
}

function DLZMOD_srcIconFont(icon, px) {
  return typeof getIconFont === "function" ? getIconFont(icon, icon === ICON_FONT.ndi ? Math.round(px * 0.6) + "px" : px + "px")
    : Font.mi(px + "px");
}

// every strip's two source keys, so the button repaints on a change from anywhere
function DLZMOD_srcKeys() {
  const keys = [];
  for (const [p, n] of [["p", 3], ["v", 2]]) {
    for (let i = 0; i < n; i++) keys.push(`${p}.${i}.src`, `${p}.${i}.dlzmodSrc`);
  }
  return keys.concat("s.dlzmodSrc", "s.dlzmodPads");
}

// the source panel's sync (Pro's player panel, Standard's input2): the button, the trim and its meter
// (on the pads the source's level after the trim: the graph's smp.gain); on the pads Keep Pads under
// the button
function DLZMOD_srcSync(panel, strip) {
  if (panel.dlzmodSrc) panel.dlzmodSrc.update();
  const pads = DLZMOD_srcPads(strip);
  for (const w of [panel.trim, panel.vuTrim]) if (w) w.show();
  if (panel.vuTrim && panel.vuTrim.reset) panel.vuTrim.reset();
  const k = panel.dlzmodPads;
  if (k) {
    if (pads) {
      if (k.setKey) k.setKey("s.dlzmodPads");
      if (k.regKey) k.regKey("s.dlzmodSrc");   // Mackie's setKey unregisters every key first
      k.show();
    } else k.hide();
  }
}

// Keep Pads: on (the default) the pads with their source, off the source alone; only with a source
function DLZMOD_srcPadsSwitch(panel, anchors) {
  const w = new Switcher(panel, {
    anchors, size: [76, 48], bgColors: [Color.buttonBg, Color.blue], knobMargin: 2, visible: !1,
    getState: function () {
      this.value = this.getVal ? this.getVal() : Data.get("s.dlzmodPads");
      this.enabled = DLZMOD_srcOf(SELECTED()) >= 0;
    },
  });
  // Mackie's regKey is a method: a parameter of that name would replace it
  if (w.regKey) w.regKey(["s.dlzmodSrc", "s.dlzmodPads"]);
  return w;
}

function DLZMOD_srcLabelStyle() {
  return { color: "#d0d0d0", font: Font.font(500, "12pt"), align: "left", valign: "middle" };
}

// from the panel's paint: the mod's mark left of the source button (DLZMOD_stockMark), and on the
// pads Keep Pads' label and the marks of what stock's pads channel has not (Keep Pads, Trim, Mix-Minus)
function DLZMOD_srcMark(panel, t) {
  const b = panel.dlzmodSrc;
  if (!b || !b.visible) return;
  const x = b.x - 12;
  DLZMOD_stockMark(t, b, x);
  if (!DLZMOD_srcPads(SELECTED())) return;
  const k = panel.dlzmodPads;
  if (k && k.visible) {
    t.drawText("Keep Pads", b.x, k.geomCenterY(), DLZMOD_srcLabelStyle());
    DLZMOD_stockMark(t, k, x);
  }
  if (panel.trim && panel.trim.visible) DLZMOD_stockMark(t, { geomCenterY: () => panel.trim.y - 15 }, x);
  DLZMOD_srcPadsMark(t, panel.mixMinus, x);
}

// the mark on the pads' Mix-Minus (a switch of Mackie's panels), at x
function DLZMOD_srcPadsMark(t, w, x) {
  if (w && w.visible && DLZMOD_srcPads(SELECTED())) DLZMOD_stockMark(t, w, x);
}

// a knob list with Mackie's Trim entry first (knob 1, players and virtual channels): on the pads, which
// stock gives none, the pads' trim, through the stand-in (faderlink's table has no s.trim)
function DLZMOD_srcTrimKnobs(list, strip) {
  if (!DLZMOD_srcPads(strip) || !list) return list;
  const out = list.slice(), key = strip.prefix + "trim", title = (out[1] && out[1].title) || (() => "");
  out[0] = { title, subTitle: () => lang.TRIM, valueText: typeof v2trimText === "function" ? v2trimText : undefined,
    value: () => Data.get(key), keys: [key], color: () => Color.blue, control: { key, color: Color.blue }, stepKey: key };
  return DLZMOD_knobs(out);
}

// the page's button: the source's icon on the left, its name, the arrow of Mackie's Preset button
function DLZMOD_srcButton(page, anchors, h) {
  const b = new Button(page, {
    anchors, size: [0, h], round: 6, colors: [Color.buttonBg, Color.blue2], triggerOnUp: !0,
    textColor: Color.white, textStyle: { font: Font.font(500, "13pt"), margin: 3, dy: 19 },
    getState: function () {
      const strip = SELECTED();
      if (!DLZMOD_srcStrip(strip)) return;
      [this.text, this.dlzmodIcon] = DLZMOD_srcLabel(strip, DLZMOD_srcOf(strip));
    },
    paintOverlay: function (t) {
      t.fillStyle = "rgba(255,255,255,0.33)";
      t.fillPolygon(this.w - 10, this.h / 2 | 0, 6, 3, 0);
      if (this.dlzmodIcon) t.drawText(this.dlzmodIcon, 30, this.h / 2 | 0,
        { font: DLZMOD_srcIconFont(this.dlzmodIcon, 28), color: Color.white, align: "center", valign: "middle" });
    },
    onPress: () => DLZMOD_srcPopup(page),
  });
  if (b.regKey) b.regKey(DLZMOD_srcKeys());   // a method of Mackie's: not a parameter
  return b;
}

// the list: one row per source, the strip's own lit, a tap sets it and closes
function DLZMOD_srcPopup(page) {
  const strip = SELECTED();
  if (!DLZMOD_srcStrip(strip) || DLZMOD_srcPopup.open) return;
  const ids = (DLZMOD_srcPads(strip) ? [-1] : []).concat(DLZMOD_srcShown()), ROW = 52, TOP = 64, W = 460;
  DLZMOD_srcPopup.open = new PopupWindow(app, {
    w: W, h: TOP + ids.length * ROW + 14, bgColor: Color.bgPopup,
    initWidgets: function () {
      const now = DLZMOD_srcOf(strip);
      ids.forEach((id, n) => {
        const s = [id].concat(DLZMOD_srcLabel(strip, id, !0));
        new Button(this, {
          anchors: [16, TOP + n * ROW], size: [W - 32, ROW - 6], round: 6, text: s[1], triggerOnUp: !0,
          colors: id === now ? [Util.hex2rgba(Color.main, 0.5), Color.main50] : [Color.buttonBgPopup, Color.main50],
          textColor: Color.white, textStyle: { font: Font.font(500, "14pt") },
          paintOverlay: function (t) {
            t.drawText(s[2], 34, this.h / 2 | 0, { font: DLZMOD_srcIconFont(s[2], 28), color: Color.white, align: "center", valign: "middle" });
          },
          onPress: () => {
            this.close();
            DLZMOD_srcChoose(strip, id);
            page.update();
          },
        });
      });
      new Button(this, {
        anchors: [null, 8, 8], size: [48, 48], text: $FA.times, triggerOnUp: !0, colors: [Color.bgPopup, Color.buttonBg],
        textColor: Color.white, textStyle: { font: Font.fa("26px") }, onPress: () => this.close(),
      });
    },
    onDestroy: function () {
      DLZMOD_srcPopup.open = null;
      PopupWindow.prototype.onDestroy.call(this);
      DLZMOD_repaintSoon();
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      t.drawText(lang.CHANNEL_SOURCE, W / 2 | 0, 32, { color: Color.main, font: Font.font(600, "17pt"), align: "center", valign: "middle" });
    },
  });
}

// The pads channel's mute on the screen: on both models the pads have only a solo button (the XS a
// knob, the full-size a fader), and no mute. As Mackie's LR on the XS (patch.py "pads: ..."): a mute
// button in the Overview's strip, shown while the strip is selected there, its meter and fader marks
// raised to make room. Not on the Aux page's copy of the strip (noMarks). An XS pads strip without a
// knob (#23) has the screen fader's layout, which shows the button as well (DLZMOD_ctlScreen).
// Keep this name: going back from a later version looks for it to tell whether the version gone back to
// has the button (dlzmod-update, pads_unmute, #284).
function DLZMOD_padsMute(strip) {
  if (strip.type !== E_CH_TYPE.SAMPLE || strip.bMute || strip.noMarks) return;
  strip.bMute = new E1ToggleButton(strip, {
    anchors: [1, null, null, strip.botHeight + 5, !0], size: [48, 38], colors: [Color.stripBg, Color.red],
    borderColors: [Color.red, Color.red], textColors: [Color.red, Color.black], border: 1.5, text: ICON_FONT.mute,
    font: Font.svg("19px"), textStyle: { offsetY: 0 }, postfix: "mute", visible: !1,
  });
}

// its layout, from the strip's sync: selected on the Overview, room for the button (Mackie's 61 px as
// for LR), else stock's (the meters 25 px above the name, the fader marks 21)
function DLZMOD_padsMuteLayout(strip) {
  if (strip.type !== E_CH_TYPE.SAMPLE || !strip.bMute || strip.noMarks) return;
  if (LITE_MODE && DLZMOD_ctlScreen(strip)) return;
  const on = strip.isSelected() && app.curPage === E_PAGE.OVERVIEW, e = on ? 61 : 25, b = strip.botHeight;
  for (const w of [strip.vu, strip.vu2]) if (w) w.anchors.bottom = b + e;
  for (const w of [strip.mixPos, strip.mixPos2]) if (w) w.anchors.bottom = b + e - 4;
  // a browser's fader (#157) clears the button too, as Mackie's does on LR and the virtual strips;
  // unselected it stays where the full-size's other faders are (E1Slider's own bottom, b + 18)
  if (strip.sl && strip.sl.visible) strip.sl.anchors.bottom = b + (LITE_MODE ? 8 : 18) + (e - 25);
  strip.updateGeometry();
  on ? strip.bMute.show() : strip.bMute.hide();
}

// Mackie syncs the newly and the last selected strip on the Overview on the XS only (their layout
// follows the selection there); the pads' mute button needs it on the full-size too
function DLZMOD_padsSel(a, b) {
  return [a, b].some((s) => s && s.type === E_CH_TYPE.SAMPLE && !!s.bMute);
}

// #59 the limiter on the main out (the graph mod's DLZMOD_limiter). On the master, the channel page's
// De-Esser tab (the master has no de-esser, so Mackie greys the tab out) is the Limiter tab: Mackie's
// compressor page with the limiter's keys, its ratio fixed (its handle neither drawn nor moved), no
// knee, gain or presets. Ceiling (the threshold) and release on the knobs; the attack is fixed.
function DLZMOD_limName() {
  return "Limiter";
}

// The screen's 0..1 values to the hub's dB and ms, as Mackie's own compressor keys (createData's
// conversions, clamped to 0..1 like there). The hub's INIT converts only the keys that have a
// conversion by then (Data.merge), and INIT comes before startGUI: so this runs when the file loads
// (the call after this function), after Mackie's own Data.setConv, which replaces all conversions
// [device: registered at Settings' build, the saved 50 ms release showed as 2^50 ms]
function DLZMOD_limConv() {
  if (typeof Data === "undefined") return;
  if (typeof Data.setKeyConv !== "function" || typeof VtoCompThresh !== "function") {
    // the limiter's keys would keep the hub's dB and ms on the screen's 0..1 scale
    if (!DLZMOD_limConv.warned) console.log("dlzmod: limiter: no key conversions in this app.js");
    DLZMOD_limConv.warned = true;
    return;
  }
  const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  // Data.merge (every INIT) runs each input conversion over the hub's state, also for a key it does
  // not have (a state from before #59): such a value, or one that is no number, counts as the
  // default, never as NaN (which would also count as present to DLZMOD_initKeys)
  const defaults = DLZMOD_keys();
  [["thresh", VtoCompThresh, VotCompThresh], ["release", VtoCompRelease, VotCompRelease],
    ["attack", VtoCompAttack, VotCompAttack], ["ratio", VtoCompRatio, VotCompRatio]].forEach(([k, to, from]) => {
    const key = "dlzmod.lim." + k;
    const hub = (v) => (v === null || v === "" || !Number.isFinite(Number(v)) ? defaults[key] : Number(v));
    Data.setKeyConv(key, (v) => to(clamp(v)), (v) => clamp(from(hub(v))));
  });
}
DLZMOD_limConv();

// the mod's mark left of the gate switch w (Gate page, Advanced Controls; patch.py) while the master
// is selected: its gate is the mod's (#59), a channel's is stock
function DLZMOD_gateMark(t, w) {
  const s = typeof SELECTED === "function" ? SELECTED() : null;
  if (s && typeof E_CH_TYPE !== "undefined" && s.type === E_CH_TYPE.MASTER) DLZMOD_stockMark(t, w);
}

// a strip that shows the Limiter page on the De-Esser tab: the master, once the page is built
function DLZMOD_limHas(strip) {
  return !!strip && typeof E_CH_TYPE !== "undefined" && strip.type === E_CH_TYPE.MASTER &&
    typeof app !== "undefined" && !!app && !!app.dlzmodLim;
}

// whether the De-Esser tab leads anywhere for this strip (Mackie: only with a de-esser)
function DLZMOD_limHasTab(strip) {
  return !!strip && (strip.haveDS() || DLZMOD_limHas(strip));
}

// the channel page's De-Esser tab: its text and colour for the selected strip, and whether it is
// enabled (patch.py: in place of Mackie's haveDS)
function DLZMOD_limTab(tab, strip) {
  const lim = DLZMOD_limHas(strip);
  if (tab) {
    if (!tab.dlzmodOrig) tab.dlzmodOrig = { text: tab.text, color: tab.colors && tab.colors[1] };
    tab.text = lim ? DLZMOD_limName() : tab.dlzmodOrig.text;
    if (tab.colors) tab.colors[1] = lim ? Color.comp : tab.dlzmodOrig.color;
    if (tab.update) tab.update();
  }
  return DLZMOD_limHasTab(strip);
}

// the page the De-Esser tab shows (app.setPage), for the selected strip or the one given
function DLZMOD_limOrDs(app, strip) {
  if (strip === undefined) strip = typeof SELECTED === "function" ? SELECTED() : null;
  return DLZMOD_limHas(strip) ? app.dlzmodLim : app.pageDs;
}

// another channel picked while the De-Esser tab is open (patch.py): Setup when the tab leads nowhere
// for it (as stock), the tab again only when its page has to change (master <-> a mic), so a mic to
// mic switch stays as stock: no setPage, no extra step in the page history
function DLZMOD_limReselect(app, strip) {
  if (!DLZMOD_limHasTab(strip)) return app.setPage(E_PAGE.SETUP);
  const page = DLZMOD_limOrDs(app, strip);
  if (page && !page.visible) app.setPage(E_PAGE.DS);
}

// the meters in, gain reduction and out (VU group dlzmod.lim), as Mackie fills its compressor page's
function DLZMOD_limVu(t) {
  try {
    const page = typeof app !== "undefined" && app && app.dlzmodLim, s = t && t["dlzmod.lim"];
    if (!page || !page.visible || typeof s !== "string") return;
    const b = atob(s), gr = b.charCodeAt(1);
    page.vuin.setValue(deconvertVU(b.charCodeAt(0) || 0));
    page.vugr.setValue(isNaN(gr) ? 0 : deconvertVUgr(gr));
    page.vuout.setValue(deconvertVU(b.charCodeAt(2) || 0));
  } catch (e) {
    console.log("dlzmod: limiter meters: " + e);
  }
}

// The page, built once next to Mackie's (patch.py); null when Mackie's compressor page is missing
function DLZMOD_limPage(parent, params) {
  if (typeof PageComp !== "function") return null;
  try {
    return new (DLZMOD_limClass())(parent, params);
  } catch (e) {
    console.log("dlzmod: limiter page: " + e);
    return null;
  }
}

function DLZMOD_limClass() {
  if (DLZMOD_limClass.cls) return DLZMOD_limClass.cls;
  DLZMOD_limClass.cls = class extends PageComp {
    initWidgets() {
      super.initWidgets();
      this.widgetName = "DLZMOD_PageLimiter";
      [this.knee, this.preset, this.slGain].forEach((w) => w && w.hide());
      if (this.slGain) this.slGain.label = "";   // Mackie's paint writes its label even when it is hidden
      const comp = this.comp, move = comp.onmove, knob = comp.paintKnob;
      comp.midKey = "lim.";
      comp.noGain = true;   // no make-up gain (and no dlzmod.lim.gain key): neither drawn nor read
      comp.onmove = function () {
        if (this.mode !== 1) return move.apply(this, arguments);   // 1: the ratio's handle
      };
      comp.paintKnob = function (t, x, y, sel, color, label) {
        if (label !== this.lbls[1]) return knob.apply(this, arguments);
      };
    }

    sync(t) {
      this.comp.setPrefix("dlzmod.");
      this.ahr.setPrefix("dlzmod.lim.");
      this.onoff.setKey("dlzmod.lim.bypass");
      this.setKnobs();
      [this.vuin, this.vugr, this.vuout].forEach((v) => v.reset());
      if (t) this.update();
    }

    // faderlink's table has no dlzmod.* keys (Q29): both knobs go through the stand-ins of #238
    setKnobs() {
      const knob = (sub, key, text) => ({ title: DLZMOD_limName, subTitle: () => sub, valueText: text,
        value: () => Data.get(key), keys: [key], color: () => Color.comp, control: { key, color: Color.comp },
        stepKey: key });
      SET_KNOBS(DLZMOD_knobs([knob("Ceiling", "dlzmod.lim.thresh", (v) => $F.toText(VtoCompThresh(v), 1, lang.DB)),
        knob(lang.RELEASE, "dlzmod.lim.release", (v) => $F.toTime(VtoCompRelease(v), 0))]));
    }

    showPresets() {}

    // Mackie's compressor page, its switch named Limiter and no preset label; in the preset's box
    // what the limiter does
    paint(t) {
      const keep = [lang.COMP, lang.PRESET];
      lang.COMP = DLZMOD_limName();
      lang.PRESET = "";
      try {
        super.paint(t);
      } finally {
        [lang.COMP, lang.PRESET] = keep;
      }
      DLZMOD_stockMark(t, this.onoff);
      ["Keeps the main out", "below the ceiling.", "", "Headphones, USB", "and recordings", "are not limited."]
        .forEach((line, i) => t.drawText(line, 26, 185 + 22 * i,
          { font: Font.font(500, "11pt"), color: "#8C8C8C", align: "left", valign: "middle" }));
    }
  };
  return DLZMOD_limClass.cls;
}

// #52: a phone or laptop (not the mixer's screen). Stock centres the 1024x600 canvas with a CSS
// transform and read a touch as pageX - offsetLeft, which ignores it: every touch landed half a
// canvas up and left of the finger. The touch's place in the canvas's box on the screen, in the
// canvas's own pixels, as a mouse click already gets it (offsetX/Y), also with the fit below. The
// mixer's own screen (glesgui), or a touch without the browser's measures: stock's sum, exactly
function DLZMOD_touchXY(touch, el) {
  if ((typeof $ENV !== "undefined" && $ENV && $ENV.isNode) || !el || typeof el.getBoundingClientRect !== "function"
    || typeof touch.clientX !== "number" || typeof touch.clientY !== "number") {
    return [touch.pageX - el.offsetLeft, touch.pageY - el.offsetTop];
  }
  const r = el.getBoundingClientRect();
  return [(touch.clientX - r.left) * (r.width ? el.offsetWidth / r.width : 1),
    (touch.clientY - r.top) * (r.height ? el.offsetHeight / r.height : 1)];
}

// the browser's layout scaled down to a window smaller than 1024x600, so a phone (landscape fits
// best) or a small laptop window shows the whole screen instead of cutting it off; never up, so a
// big enough window sees it as before
function DLZMOD_fitScale(w, h) {
  return w > 0 && h > 0 ? Math.min(1, w / 1024, h / 600) : 1;
}

// only in the browser's layout: the mixer's own screen (glesgui) and the device layout (#INT, the
// UI sandbox) as before. From startGUI (patch.py), not at load: $ENV.isNode is only known after
// CAGUI_INIT's $ENV.check(), and at load it is false on the mixer too. Once, however often startGUI
// runs; never in the way of the start. app.js reads the hash once at start, as here. `canvas.app`:
// more specific than index.html's own .app rule, wherever this one lands. The popups' layer (the
// overlay canvas, `ca-overlay`) gets the window's centre in pixels once, when it is made: after a
// phone is turned or a window resized it stayed there, off the screen (stock too), so it is centred
// like the screen itself (`!important`: over that inline left/top)
let DLZMOD_fitDone = !1;
function DLZMOD_fitInit() {
  if (DLZMOD_fitDone) return;
  DLZMOD_fitDone = !0;
  try {
    if (typeof window === "undefined" || typeof document === "undefined" || !document.head) return;
    if (typeof $ENV === "undefined" || !$ENV || $ENV.isNode) return;
    if (String(window.location && window.location.hash || "").toUpperCase() === "#INT") return;
    const style = document.createElement("style");
    style.textContent = "canvas.app{transform:translate(-50%,-50%) scale(var(--dlzmod-fit,1))}"
      + "canvas.app.ca-overlay{left:50%!important;top:50%!important}";
    document.head.appendChild(style);
    const fit = () => document.documentElement.style.setProperty("--dlzmod-fit",
      String(DLZMOD_fitScale(window.innerWidth, window.innerHeight)));
    fit();
    window.addEventListener("resize", fit);
  } catch (e) {
    console.log("dlzmod: fit to the window: " + e);
  }
}

// #51: the knob panel in a browser (patch.py): what stock's setData does there, without its K.0-4.*
// writes, which would point the mixer's knobs at the browser's page. Names and levels come from the
// page's own list and follow the mixer live through the keys registered here
function DLZMOD_panelShow(p, list) {
  if (typeof LITE_MODE !== "undefined" && LITE_MODE && list && list.length > 4) list.splice(4, list.length - 4);
  p.data = list || [];
  p.unRegAllKeys();
  p.data.forEach((e) => e && e.keys && e.keys.forEach((k) => p.regKey(k)));
  // the fifth box (the user knob), followed as stock's recallUser does, without its K.4 write
  if (p.data.length < 5 && p.user && p.user.keys) p.user.keys.forEach((k) => p.regKey(k));
  if (p.tour) p.tour.setVisible(IS_DEMO() && !LITE_MODE && app.curPage === E_PAGE.OVERVIEW);
  p.update();
}
