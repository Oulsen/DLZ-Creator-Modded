// The part of the app mod's tests that every feature file shares (node install/app-mod/test-dlzmod.js runs the
// files in this folder, one per feature). Loads the mod's parts (parts.txt) as one script in a vm context, as they
// run once appended to app.js, with small stand-ins for the Mackie UI globals it uses (Widget and its kinds,
// PopupWindow, TopBar, askConfirm, showMessage, showToast, PopupConfirm, askInput, setKbdTitle, Data, $NET, app,
// Font, Color, $FA, lang, deconvertVU, VU_STRUCT, E_CH_TYPE, VtoMix, modVuByDb, EXTERNAL) and for the browser
// (fetch, document). What the stand-ins record is what the tests look at; what is drawn where stays with the UI
// sandbox's screenshots. The helpers after the registry are the ones more than one feature file uses.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const APP_DIR = path.join(__dirname, "..");
const { modText } = require(path.join(__dirname, "..", "..", "..", "tests", "mod-parts.js"));

const ui = { buttons: [], popups: [], toasts: [], links: [], fetches: [], cmds: [], windows: [], progress: [],
  widgets: [], inputs: [], titles: [], destroyed: [], pickers: [], attached: [], sets: [], headerMsgs: [] };
const regs = {};   // Data.regWidget: key -> callbacks
// Mackie's Widget: the parameters become properties, then _constructor runs
function Widget(parent, p) {
  this.widgets = [];
  Object.assign(this, p);
  this.parent = parent;
  if (!("visible" in this)) this.visible = true;
  this.updates = 0;
  if (parent && parent.widgets) parent.widgets.push(this);
  ui.widgets.push(this);
  if (this._constructor) this._constructor();
}
Object.assign(Widget.prototype, {
  setVisible(v) {
    this.visible = v;
  },
  // Mackie's: a widget that comes on screen gets its onShow
  show() {
    this.visible = true;
    if (this.onShow) this.onShow();
  },
  hide() {
    this.visible = false;
  },
  update() {
    this.updates++;
  },
  globalVisible() {
    return this.visible && (!this.parent || !this.parent.globalVisible || this.parent.globalVisible());
  },
  geomCenterY() {
    return 0;
  },
  // Mackie's: a null keeps that value
  setGeometry(x, y, w, h) {
    if (x !== null) this.x = x;
    if (y !== null) this.y = y;
    if (w !== null) this.w = w;
    if (h !== null) this.h = h;
  },
  // Mackie's: setGeometry with its own x and y
  setSize(w, h) {
    this.setGeometry(this.x, this.y, w, h);
  },
  // Mackie's: left and top place it (right, bottom and centring not used here)
  setAnchors(left, top) {
    this.anchors = [left, top];
    this.x = left;
    this.y = top;
  },
  // the foreground layer; as Mackie's, without a second argument the widget also joins the UI's modal
  // widgets (its parent's mWidgets here), and destroy takes it out again
  setOverlay(v, child) {
    this._overlay = v;
    const d = this.parent;
    if (!child && d && d.mWidgets && !d.mWidgets.includes(this)) d.mWidgets.push(this);
  },
  destroy() {
    this.destroyed = true;
    if (this.onDestroy) this.onDestroy();
    const m = this.parent && this.parent.mWidgets, i = m ? m.indexOf(this) : -1;
    if (i >= 0) m.splice(i, 1);
  },
});
// Mackie's header: its own showMessage puts the message in the bar (ui.headerMsgs)
function TopBar() {}
TopBar.prototype.showMessage = function (text, color, time) {
  ui.headerMsgs.push([text, color, time]);
};
const kind = (extra) => {
  const k = function (parent, p) {
    Widget.call(this, parent, p);
    if (extra) extra(this);
  };
  k.prototype = Object.create(Widget.prototype);
  return k;
};
const PopupWindow = kind((w) => {
  ui.windows.push(w);
  if (w.initWidgets) w.initWidgets();
});
Object.assign(PopupWindow.prototype, {
  close() {
    this.closed = true;
    this.onDestroy();
  },
  onDestroy() {
    ui.destroyed.push(this);
  },
  paint() {},
});
const mackieOnDestroy = PopupWindow.prototype.onDestroy;
const SwitchBox = kind();
SwitchBox.prototype.setItems = function (items) {
  this.items = items;
};
const ctx = vm.createContext({
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {}, console: { log() {}, error() {} }, atob,
  EXTERNAL: false, app: undefined,
  Widget, PopupWindow, SwitchBox, TopBar,
  E1Button: kind((b) => ui.buttons.push(b)),
  ToggleButton: kind(), Switcher: kind(), Button: kind(),
  Util: { hex2rgba: (c, a) => c + "@" + a },
  PopupShowProgress: function (parent, p) {
    Object.assign(this, p);
    // as Mackie's: in the UI's list while it is open
    const open = (parent && parent.mWidgets) || [];
    this.close = () => {
      this.closed = true;
      if (open.includes(this)) open.splice(open.indexOf(this), 1);
    };
    open.push(this);
    ui.progress.push(this);
  },
  PopupConfirm: function (parent, p) {
    ui.popups.push({ kind: "popupConfirm", text: p.text, opts: p });
  },
  getSelectedLang: () => "en",
  restartApp: () => {},
  askInput: (text, accept, cancel, other) => ui.inputs.push({ text, accept, cancel, other }),
  setKbdTitle: (t) => ui.titles.push(t),
  PAINT_WINDOW_BG: () => {},
  askConfirm: (text, opts, yes) => ui.popups.push({ kind: "confirm", text, opts: opts || {}, yes }),
  showMessage: (text, opts) => ui.popups.push({ kind: "message", text, opts: opts || {} }),
  showToast: (text) => ui.toasts.push(text),
  Data: {
    data: {},
    has(k) {
      return k in this.data;
    },
    get(k) {
      return this.data[k];
    },
    regWidget: (k, f) => (regs[k] = regs[k] || []).push(f),
    apply(t, e, i, s) {
      ui.applied.push([t, e, i, s]);
    },
    set(k, v) {
      ui.sets.push([k, v]);
      this.data[k] = v;
    },
  },
  $NET: { cmd: (c, a) => ui.cmds.push([c, plain(a)]) },
  deconvertVU: (c) => c / 100,
  // the fader position as its dB (here: position - 1 in tens of dB), a level moved by dB (here: 1/100 per dB)
  E_CH_TYPE: { INPUT: 0, MASTER: 4, VIRTUAL: 5 },
  VtoMix: (v) => (v - 1) * 10,
  modVuByDb: (v, db) => Math.round((v + db / 100) * 1000) / 1000,
  lang: { CURRENT_VERSION: "Current version", UPDATE_VERSION: "Update version", CANCEL: "Cancel" },
  Font: { font: (w, s) => w + " " + s, fa: (s) => "fa " + s, mi: (s) => "mi " + s },
  Color: { main: "main", confirm: "confirm", deny: "deny", red: "red", blue: "blue", white: "white", green: "green",
    red2: "red2", yellow: "yellow", black: "black", bgDark: "bgDark", menuSeparator: "menuSeparator", buttonBg: "buttonBg", subNavButtonText: "subNavButtonText",
    bgPopup: "bgPopup", text: "text",
    vuGrad: [[0, "#00ff00"], [0.7, "#00ff00"], [0.75, "#ffff00"], [0.9, "#ff0000"]] },
  $FA: { times: "times", lock: "lock", check: "check", arrow_to_top: "arrow_to_top", wifi: "wifi",
    exclamation: "exclamation" },
  fetch: () => Promise.reject(new Error("no fetch set")),
  Blob: function (parts) {
    this.parts = parts;
  },
  document: {
    // a file picker (input) is kept as it was opened; a link as what it downloads; ui.attached: what
    // is in the page
    createElement: (tag) => Object.assign(tag === "input" ? { click() {
      ui.pickers.push(this);
    } } : { click() {
      ui.links.push({ href: this.href, download: this.download });
    } }, { remove() {
      const i = ui.attached.indexOf(this);
      if (i >= 0) ui.attached.splice(i, 1);
    } }),
    body: { appendChild: (el) => ui.attached.push(el) },
  },
});
// Mackie's own initWidgets makes the buttons (the tests read them from the options)
ctx.PopupConfirm.prototype.initWidgets = function () {
  this.ownButtons = true;
};
// the parts joined, as patch.py appends them; the first part's name lets tests/coverage.js tell the
// mods apart
const MOD_FILE = path.join(APP_DIR, "dlzmod.js");
vm.runInContext(modText(APP_DIR), ctx, { filename: MOD_FILE });
const plain = (o) => o && JSON.parse(JSON.stringify(o));   // objects from the vm context
const tick = (ms) => new Promise((r) => setTimeout(r, ms));
// a clean start, also after a test that failed halfway: no spinner or its timer, no open Wi-Fi list, no
// server status, Mackie's own screen
const reset = () => {
  ctx.app = undefined;
  ctx.EXTERNAL = false;
  ctx.VU_STRUCT = undefined;
  ctx.DLZMOD_netIdle();
  ctx.DLZMOD_wifiUi.popup = null;
  ctx.DLZMOD_oscUi.popup = null;
  ctx.DLZMOD_pairCodeUi.popup = null;
  Object.assign(ctx.DLZMOD_devicesUi, { list: [], popup: null, one: null, added: [] });
  ctx.DLZMOD_sshUi.popup = null;
  ctx.DLZMOD_supportUi.popup = null;
  ctx.DLZMOD_setBackupState(null);
  ctx.DLZMOD_timeUi.zonePopup = null;
  ctx.DLZMOD_timeUi.clockPopup = null;
  ctx.DLZMOD_timeUi.status = null;
  Object.assign(ctx.DLZMOD_welcomeState, { say: false, seen: false, zoned: false, listed: false, list: null, timer: null,
    hooked: false });
  ctx.DLZMOD_setNetState(undefined);
  ctx.DLZMOD_setUpdateStatus(null);
  ctx.DLZMOD_uploadState.busy = false;
  ctx.DLZMOD_uploadState.input = null;
  ctx.DLZMOD_headerState.bar = null;
  for (const k of Object.keys(ui)) ui[k].length = 0;
  for (const k of Object.keys(regs)) delete regs[k];
};
// the mod's settings as the hub has them (none saved: Mackie's look)
const settings = (d = {}) => {
  ctx.Data.data = Object.assign({}, d);
};

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const hrefs = () => ui.links.map((l) => l.href);
// a canvas that records each fillRect as [fillStyle, from, to] along a vertical meter 100 px high
const canvas = () => ({ fills: [], fillStyle: null, fillRect(x, y, w, h) {
  this.fills.push([this.fillStyle, 100 - y - h, 100 - y]);
} });
const stripMeter = (o) => Object.assign({ gradArr: ctx.Color.vuGrad, flipped: false, horizontal: false, w: 6, h: 100,
  gradient: true, fillStyle: "gradient" }, o);
const TICK = "rgba(0,0,0,0.8)";
const zones = (t) => t.fills.filter((f) => f[0] !== TICK);
const ticks = (t) => t.fills.filter((f) => f[0] === TICK).map((f) => f[1]);
// The mod's tabs in Settings, with the one named (display, network or about) on screen, as after a tap on it
// but without its status requests
const settingsPage = (tab) => {
  const pages = ctx.DLZMOD_settingsPages({ widgets: [] }, 0);
  for (const w of pages.list) w.visible = w === pages[tab];
  return pages;
};
// the same as Mackie's app has them, so that the mod's own code finds them
const onScreen = (tab) => {
  const pages = settingsPage(tab);
  ctx.app = Object.assign(ctx.app || {}, { pageSettings: { dlzmod: pages } });
  return pages;
};
// a tap on a button of a popup or card
const pressIn = (parent, text) => {
  const b = ui.buttons.filter((x) => x.parent === parent && x.text === text).at(-1);
  assert.ok(b, text + " is there");
  b.onPress();
  return b;
};
// Mackie's question ends: run the button's func (yes) or not, then onDestroy, as its close() does
const endQuestion = (popup, yes) => {
  if (yes && popup.opts.func) popup.opts.func();
  if (popup.opts.onDestroy) popup.opts.onDestroy.call(popup);
};
// a key of the PIN pad (Remote Control, Own PIN) by its digit
const pinKey = (d) => ui.buttons.find((b) => b.text === d);
const relPage = (o = {}) => {
  reset();
  settings(o.data || {});
  ctx.EXTERNAL = !!o.external;
  ctx.DLZMOD_releaseState.last = undefined;
  ctx.DLZMOD_releaseState.asked = "";
  ctx.DLZMOD_releaseState.dots = [];
  const pg = settingsPage("about");
  ctx.app = { pageSettings: { dlzmod: pg } };
  return pg;
};
const relDone = () => {
  ctx.app = undefined;
  ctx.EXTERNAL = false;
  ctx.DLZMOD_releaseState.last = undefined;
  ctx.DLZMOD_releaseState.asked = "";
  ctx.DLZMOD_releaseState.dots = [];
  ctx.DLZMOD_setUpdateStatus(null);
};
// the Network and Remote Control status colours (the server's status: DLZMOD_setNetState)
const GREY = "text", YELLOW = "#FFD600";
// Mackie runs getState only while a widget is on screen: a control checked on a hidden panel would hide a
// getState that hides its own widget
const enabled = (b) => {
  assert.ok(b.globalVisible(), (b.text || "a control") + " is on screen");
  if (!b.getState) return b.enabled !== false;
  b.getState();
  return b.enabled;
};
const keyboard = () => {
  const kbd = { maxInput: 36 };
  ctx.app = { pageKbd: { kbd } };
  return kbd;
};
// Wi-Fi Networks popup (the server sorts and answers the scan: DLZMOD_setWifiList)
const NETS = [{ ssid: "Studio", signal: 80, security: "wpa", active: true },
  { ssid: "Office", signal: 60, security: "wpa", known: true }, { ssid: "Cafe", signal: 50, security: "open" },
  { ssid: "Home", signal: 40, security: "wpa" }, { ssid: "Corp", signal: 30, security: "unsupported" },
  { ssid: "Six", signal: 20, security: "wpa" }, { ssid: "Seven", signal: 10, security: "wpa" }];
const rowsOf = (w) => ui.widgets.filter((x) => x.parent === w && "idx" in x);
// #23: which level each channel knob (CTL_XS) or fader (full-size), and each knob next to the screen,
// controls
const ctlWith = (lite, raw, fn) => {
  const had = ctx.Data.data["dlzmod.controls"];
  ctx.LITE_MODE = lite ? 1 : 0;
  ctx.Data.data["dlzmod.controls"] = raw;
  try {
    return fn();
  } finally {
    delete ctx.LITE_MODE;
    ctx.Data.data["dlzmod.controls"] = had;
  }
};
const ctlMap = () => plain(ctx.DLZMOD_ctlMap());
// #18 ducking: the graph mod's functions in a context of their own
const duckGraph = () => {
  const graphFile = path.join(APP_DIR, "..", "graph-mod", "dlzmod-graph.js");
  const g = vm.createContext({});
  vm.runInContext(fs.readFileSync(graphFile, "utf8"), g, { filename: graphFile });
  return g;
};
// #24 any source on any stereo strip. Mackie's choices per strip (getSources' ids, by src value)
const SRC_STOCK = {
  xs: { "p.0.": ["li34", "sd"], "p.1.": ["li56", "bt"], "v.0.": ["usb12", "usb34", "ndi"], "v.1.": ["usb12", "usb34", "ndi"] },
  full: { "p.0.": ["li56", "usb12", "usb34"], "p.1.": ["li78", "usb12", "usb34"], "p.2.": ["bt", "sd", "ndi"] },
};
const srcStrip = (model, prefix) => ({ type: prefix[0] === "v" ? 5 : 1, prefix,
  getSources: () => SRC_STOCK[model][prefix].map((id) => [id, id, "icon"]) });
const withSrc = (model, fn) => {
  const keep = { lite: ctx.LITE_MODE, type: ctx.E_CH_TYPE, sel: ctx.SELECTED, data: ctx.Data.data, sets: ui.sets.length };
  Object.assign(ctx, { LITE_MODE: model === "xs" ? 1 : 0, E_CH_TYPE: Object.assign({ PLAYER: 1 }, keep.type),
    lang: Object.assign({ LINE_IN: "Line In", USB: "USB", DISK: "Disk", BLUETOOTH: "Bluetooth", NETWORK: "Network",
      CHANNEL_SOURCE: "Channel Source" }, ctx.lang), $MI: Object.assign({}, ctx.$MI), ICON_FONT: Object.assign({}, ctx.ICON_FONT) });
  ctx.Data.data = {};
  for (const p of Object.keys(SRC_STOCK[model])) Object.assign(ctx.Data.data, { [p + "src"]: 0, [p + "dlzmodSrc"]: -1 });
  try {
    return fn();
  } finally {
    Object.assign(ctx, { LITE_MODE: keep.lite, E_CH_TYPE: keep.type, SELECTED: keep.sel });
    ctx.Data.data = keep.data;
    ui.sets.length = keep.sets;
  }
};
// Mackie's paints on the pages the mod adds to, and the pages built from patch.py's hooks: a canvas
// that keeps each text with its place and options and each filled box, and the mod's marks among them
const canvasLog = () => ({ texts: [], rects: [], fillStyle: "#ffffff", drawText(s, x, y, o) {
  this.texts.push([String(s), x, y, o || {}]);
}, fRect(c, x, y, w, h) {
  this.rects.push([c, x, y, w, h]);
}, fillPolygon() {}, beginPath() {}, rect() {}, stroke() {}, setParams() {} });
const textsOf = (t) => t.texts.map((x) => x[0]);
// a scrolling area (dlzmod-scroll.js) as Mackie's app has it, with its size; view(): what it draws now
const scrolling = (area) => {
  [area.w, area.h] = area.size;
  area.view = () => {
    const t = Object.assign(canvasLog(), { measureText: (s) => ({ width: s.length * 8 }) });
    area.paint(t);
    return t;
  };
  return area;
};
// the notes in a question or message of Mackie's, as its constructor makes them
const notesIn = (popup) => {
  const w = { widgets: [], bgColor: "bgPopup", globalVisible: () => true };
  popup.opts.initWidgets.call(w);
  assert.ok(w.ownButtons, "Mackie's buttons are made too");
  return scrolling(w.notes);
};
// the mod's marks (DLZMOD_stockMark) as [x, the centre's y]
const marksOf = (t) => t.rects.filter((r) => r[0] === "#FFD600" && r[3] === 3).map((r) => [r[1], r[2] + 9]);
// globals of Mackie's app set for one test and put back after it
const withGlobals = (vals, fn) => {
  const had = {};
  for (const k of Object.keys(vals)) had[k] = Object.prototype.hasOwnProperty.call(ctx, k) ? [ctx[k]] : null;
  Object.assign(ctx, vals);
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(had)) {
      if (v) ctx[k] = v[0];
      else delete ctx[k];
    }
  }
};
// Mackie's regKey, a method of its widgets: the keys a widget repaints on, kept here
const withRegKey = (fn) => {
  Widget.prototype.regKey = function (k) {
    (this.keys = this.keys || []).push(...[].concat(k));
  };
  try {
    return fn();
  } finally {
    delete Widget.prototype.regKey;
  }
};

// Timers: a controllable setTimeout / setInterval for one test. flush() runs what is queued, the shortest wait
// first, and what that queues in turn: a wait of any length passes at once, so no real clock races the timers
// (a timer set inside a timer starts late when the loop stalled, and then lands after a test's own wait)
const fakeTimers = () => {
  const real = [ctx.setTimeout, ctx.clearTimeout, ctx.setInterval];
  const f = { timeouts: [], cleared: [], intervals: [] };
  ctx.setTimeout = (fn, ms) => f.timeouts.push({ fn, ms });
  ctx.clearTimeout = (id) => f.cleared.push(id);
  ctx.setInterval = (fn, ms) => f.intervals.push({ fn, ms });
  f.flush = () => {
    while (f.timeouts.length) {
      f.timeouts.sort((a, b) => a.ms - b.ms);
      f.timeouts.shift().fn();
    }
  };
  f.restore = () => ([ctx.setTimeout, ctx.clearTimeout, ctx.setInterval] = real);
  return f;
};

// The UI's open popups as Mackie's app keeps them, the last opened on top. tap: a finger where they all have
// their button. It goes to one widget only, the top popup's button (the popup's own ondown is not called),
// which runs func and closes that popup. Closing one wipes the dimming and what is drawn of the others;
// onShow draws all. tap(label): on that button of the top popup's own ones.
// home: the Home command
const screen = () => {
  const open = [], app = { mWidgets: open, overlayBgColor: null };
  const drawAll = (drawn) => {
    open.forEach((w) => (w.drawn = drawn));
    app.overlayBgColor = drawn ? "dim" : null;
  };
  const popup = (o) => {
    const w = Object.assign({ autoCloseModal: true, func() {} }, o, { onShow: () => drawAll(true) });
    w.close = w.destroy = () => {
      open.splice(open.indexOf(w), 1);
      drawAll(false);
      if (w.onDestroy) w.onDestroy();
    };
    open.push(w);
    w.onShow();
    return w;
  };
  const tap = (label) => {
    const top = open[open.length - 1];
    if (label) return top.buttons.find((b) => b.text === label).onPress.call({ parent: top });
    top.func();
    top.close();
  };
  return { app, open, popup, tap, home: () => open.slice().forEach((w) => w.close()) };
};

module.exports = {
  tests, ctx, ui, regs, plain, tick, reset, settings, test, APP_DIR, Widget, TopBar, kind, PopupWindow,
  mackieOnDestroy, modText, hrefs, canvas, stripMeter, TICK, zones, ticks, settingsPage, onScreen, pressIn, endQuestion,
  pinKey, relPage, relDone,
  GREY, YELLOW, enabled, keyboard, NETS, rowsOf, ctlWith, ctlMap, duckGraph, SRC_STOCK, srcStrip, withSrc,
  canvasLog, textsOf, scrolling, notesIn, marksOf, withGlobals, withRegKey, fakeTimers, screen,
};
