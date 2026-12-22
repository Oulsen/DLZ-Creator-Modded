// The app mod's first part: the mod's colour, version and notes, the Settings tabs, the hub keys'
// defaults. install/patch.py appends the parts (parts.txt) to Mackie's /srv/app.js as one script.
// Functions are declarations: hoisted, so patched Mackie code can call them before this script has
// run. A top-level const or let is not usable before its line, so patch.py must not use one
// (tests/hooks.js checks).

// the mod's own colour, where the owner chose none
function DLZMOD_yellow() {
  return "#FFD600";
}

// The Mod page's colour (what it shows on or selected, its name, its panels' line, status texts): the
// owner's accent colour like Mackie's pages, else the mod's yellow, as the palette value that stands
// for it (DLZMOD_tokens), so it follows a change of look. With a look (the Colors tab's swatches):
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

function DLZMOD_tabLabel() {
  return "DLZ Creator Modded";
}

// Settings tab bar: About (an (i) icon, to make room) and the Mod tab (last) get fixed widths,
// Mackie's other tabs share the rest, with Mackie's 2 px gaps; the last tab takes the rounding
// remainder. The Knobs/Faders tab is index 5, so Mackie's indices and the Mod tab's 4 stay; it sits
// before About.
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
  // the Mod tab's dot for a new version (DLZMOD_dot)
  if (page.banks[4] && !page.banks[4].dlzmodDot) page.banks[4].dlzmodDot = DLZMOD_dot(page.banks[4]);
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

