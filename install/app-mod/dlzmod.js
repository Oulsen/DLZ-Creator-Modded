// The app mod's first part: the mod's colour, version and notes, the Settings tabs, the hub keys'
// defaults. install/patch.py appends the parts (parts.txt) to Mackie's /srv/app.js as one script.
// Functions are declarations: hoisted, so patched Mackie code can call them before this script has
// run. A top-level const or let is not usable before its line, so patch.py must not use one
// (tests/hooks.js checks).

// the mod's own colour, where the owner chose none
function DLZMOD_yellow() {
  return "#FFD600";
}

// The Modded tab's colour (the tab, what it shows on, status texts; the mod's other tabs are in Mackie's
// Color.main): the owner's accent colour like Mackie's pages, else the mod's yellow, as the palette value that stands
// for it (DLZMOD_tokens), so it follows a change of look. With a look (the Colors card's swatches):
// that look's colour, its theme's selection colour, or Mackie's green.
function DLZMOD_accent(look) {
  if (look) return look.fader || (look.colors && look.colors.main) || "#9CCC56";
  return DLZMOD_themeState.accent || DLZMOD_yellow();
}

// Filled in from the repo's VERSION file by patch.py
function DLZMOD_version() {
  return "%%DLZMOD_VERSION%%";
}

// what changed in this version, from the CHANGELOG.md the signed package carries (patch.py, grouped
// as the release notes); "" when it has no section for it, or in an unpatched copy
function DLZMOD_versionNotes() {
  const notes = "%%DLZMOD_NOTES%%";
  return notes.indexOf("%%DLZMOD_") === 0 ? "" : notes;
}

// the mod's name, over its messages
function DLZMOD_tabLabel() {
  return "DLZ Creator Modded";
}

// Settings' tabs by Mackie's index: 0 to 3 are Mackie's own, the mod's come after them (patch.py adds
// DLZMOD_tabLabels to Mackie's list), so Mackie's indices stay. They stand in another order (DLZMOD_tabOrder).
const DLZMOD_TAB = { ABOUT: 3, MODDED: 4, CONTROLS: 5, DISPLAY: 6, NETWORK: 7 };

function DLZMOD_tabLabels() {
  return ["Modded", DLZMOD_ctlTabLabel(), "Display", DLZMOD_networkLabels()[0]];
}

// the Network / Time tab's name and its shorter one for a language that leaves too little room. A browser
// changes only the time there
function DLZMOD_networkLabels() {
  return DLZMOD_external() ? ["Time", "Time"] : ["Network / Time", "Network"];
}

// Mackie's, the mod's, and About, the narrow (i), at the end
function DLZMOD_tabOrder() {
  const T = DLZMOD_TAB;
  return [0, 1, 2, T.CONTROLS, T.DISPLAY, T.NETWORK, T.MODDED, T.ABOUT];
}

// How wide each tab's text is, in px in Mackie's tab font (semibold, 18 px), measured with the fonts the mixer
// draws with: app.js cannot measure text there. Mackie's own names in all its languages, and the mod's
// (tests/tab-widths.js checks the list against the dump)
function DLZMOD_tabTextWidths() {
  return {
    "Modded": 67, "Knobs": 51, "Faders": 55, "Display": 60, "Network / Time": 123, "Network": 69, "Time": 40,
    "System": 59, "Bluetooth / Disk": 129, "Recording / Routing": 160,
    "Système": 69, "Bluetooth / Disque": 150, "Enregistrement / Routage": 206,
    "Bluetooth/Datenträger": 181, "Aufnahme/Routing": 152,
    "Sistema": 64, "Bluetooth/Disco": 130, "Registrazione/Routing": 178,
    "Bluetooth/disco": 127, "Grabación/enrutamiento": 197,
    "Bluetooth / Disco": 139, "Gravação / Roteamento": 190,
    "系统": 36, "蓝牙/磁盘": 78, "录音/信号路由": 114,
    "システム": 72, "Bluetooth/ディスク": 157, "録音/ルーティング": 150,
    "시스템": 50, "블루투스 / 디스크": 131, "녹화 / 라우팅": 98,
    "Система": 71, "Запись / маршрутизация": 208,
  };
}

// a text not in the list: on the wide side, a Chinese, Japanese or Korean character as wide as it is high
function DLZMOD_tabTextW(text) {
  const known = DLZMOD_tabTextWidths()[text];
  return known || [...String(text)].reduce((w, c) => w + (c >= "\u2e80" ? 18 : 11), 0);
}

// The text and width of each tab in a bar room px wide, 2 px between them as Mackie's. tabs: {text, short: a
// shorter name for when the bar is too narrow, mark: with the mod's mark in front, fixed: a width of its own}.
// Each as wide as its text, what is left over shared alike. Still too narrow: all of them narrower in
// proportion, and Mackie's drawText squeezes a text to the room it has, so no tab is hidden or cut off.
function DLZMOD_tabPlan(tabs, room) {
  const inner = room - 2 * (tabs.length - 1);
  const need = (t, text) => t.fixed || DLZMOD_tabTextX(t.mark) + DLZMOD_tabTextW(text) + 7;
  const plan = (text) => tabs.map((t) => ({ text: text(t), w: need(t, text(t)) }));
  const sum = (list) => list.reduce((s, t) => s + t.w, 0);
  let list = plan((t) => t.text);
  if (sum(list) > inner) list = plan((t) => t.short || t.text);
  const spare = inner - sum(list);
  const share = spare / (tabs.filter((t) => !t.fixed).length || 1) | 0;
  const scale = inner / sum(list);
  list.forEach((t, i) => {
    if (spare < 0) t.w = t.w * scale | 0;
    else if (!tabs[i].fixed) t.w += share;
  });
  // the last tab without a width of its own takes the rounding remainder
  const last = tabs.map((t) => !t.fixed).lastIndexOf(true);
  if (last >= 0) list[last].w += inner - sum(list);
  return list;
}

// where a tab's text starts: Mackie's 7 px, after the mark on the mod's tabs
function DLZMOD_tabTextX(mark) {
  return mark ? 15 : 7;
}

// Settings' tab bar (patch.py, on every resize). A failure leaves Mackie's equal tabs, all of them there
function DLZMOD_layoutTabs(page) {
  if (!page.banks) return;
  try {
    DLZMOD_arrangeTabs(page);
  } catch (e) {
    console.error("dlzmod: settings tabs:", e.message);
    const n = page.banks.length, w = (page.w - 2 * (n - 1)) / n | 0;
    page.banks.forEach((b, i) => b.setGeometry((w + 2) * i, null, w, null));
  }
}

function DLZMOD_arrangeTabs(page) {
  const T = DLZMOD_TAB, banks = page.banks;
  const marked = [T.CONTROLS, T.DISPLAY, T.NETWORK, T.MODDED];
  // (a tab whose page could not be built is hidden: DLZMOD_settingsPages)
  const order = DLZMOD_tabOrder().filter((i) => banks[i] && banks[i].visible !== false);
  const plan = DLZMOD_tabPlan(order.map((i) => {
    const [text, short] = i === T.NETWORK ? DLZMOD_networkLabels() : [banks[i].text];
    return { text: text, short: short, mark: marked.includes(i), fixed: i === T.ABOUT ? 50 : 0 };
  }), page.w);
  let x = 0;
  order.forEach((i, k) => {
    const b = banks[i], { text, w } = plan[k];
    b.setGeometry(x, null, w, null);
    x += w + 2;
    if (i === T.ABOUT) return DLZMOD_infoTab(b);
    b.text = text;
    // Mackie's button squeezes a text wider than its width less twice this margin: 3 px stay free on the right
    const left = DLZMOD_tabTextX(marked.includes(i));
    Object.assign(b.textStyle, { x: left, margin: (left + 3) / 2 });
    if (marked.includes(i)) DLZMOD_markTab(b);
  });
  // Modded's dot for a new version (DLZMOD_dot), in the corner above its text
  const modded = banks[T.MODDED];
  if (modded && !modded.dlzmodDot) modded.dlzmodDot = DLZMOD_dot(modded, 10, 3);
}

// the mod's mark in front of a tab's name (DLZMOD_stockMark's on a setting), dark on the lit tab
function DLZMOD_markTab(b) {
  if (b.dlzmodMark) return;
  b.dlzmodMark = true;
  const paint = b.paint;
  b.paint = function (t) {
    paint.call(this, t);
    t.fRect(this.getVal && this.getVal() ? Color.black : DLZMOD_yellow(), 7, 12, 3, 18);
  };
}

// About's tab as an (i): a ring with an i, in the tab's text colour
function DLZMOD_infoTab(b) {
  if (!b || b.dlzmodInfo) return;
  b.dlzmodInfo = true;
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

// The mod's settings and their defaults, in the hub state like Mackie's keys (srv_data.json; a factory
// reset keeps them). app.js refuses keys its Data store does not know ([NOT IN DATA]), so they are added
// before use (DLZMOD_initKeys) and the hub's INIT brings the saved values. Plain JSON: apply-mod.sh reads
// it. dlzmod.rta is no setting but the channel the spectrum measures. dlzmod.lim.*: the limiter, off
// (stock sound) until the owner switches it on, in dB and ms like Mackie's compressor keys
// (DLZMOD_limConv); attack and ratio are fixed in the graph mod, here for the page's picture.
function DLZMOD_keys() {
  return { "dlzmod.hideHeader": 0, "dlzmod.meterMode": 0, "dlzmod.preColor": 0, "dlzmod.preLevel": 0,
    "dlzmod.meterMarks": 0, "dlzmod.theme": 0, "dlzmod.bgColor": 0, "dlzmod.faderColor": 0, "dlzmod.recDate": 0,
    "dlzmod.spectrum": 0, "dlzmod.rta": 0, "dlzmod.updateAuto": 1, "dlzmod.updateSeen": "",
    "dlzmod.controls": "", "dlzmod.lim.bypass": 1, "dlzmod.lim.thresh": -1, "dlzmod.lim.release": 50, "dlzmod.lim.attack": 1,
    "dlzmod.lim.ratio": 20, "dlzmod.lim.knee": 0, "dlzmod.sleepAfter": 0, "dlzmod.sleep": 0, "dlzmod.button": 0.88,
    "dlzmod.link.0": 0, "dlzmod.link.1": 0 };
}

