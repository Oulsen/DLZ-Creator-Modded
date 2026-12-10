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

