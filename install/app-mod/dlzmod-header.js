// Knobs on the mod's own pages, the mod's keys at the start, Hide header and its message bar.

// A knob panel for a page with the mod's own settings: an entry with stepKey (that setting) has its
// knob on the stand-in key of its place in the list (the server's DLZMOD_KNOB_KEYS), and
// DLZMOD_knobStep moves the setting as faderlink moves a listed key: 1/80 of its range per step.
// Goes through SET_KNOBS as any panel; entries without stepKey stay as they are.
const DLZMOD_KNOB_KEYS = ["a.0.pan", "a.1.pan", "f.0.pan", "f.1.pan"];
// steps: the setting each knob of the panel on screen moves, by its place (null: none yet)
var DLZMOD_knobState = { steps: null };
function DLZMOD_knobs(list) {
  DLZMOD_knobState.steps = [];
  return list.map((e, n) => {
    if (!e || !e.stepKey || !DLZMOD_KNOB_KEYS[n]) return e;
    DLZMOD_knobState.steps[n] = e.stepKey;
    return Object.assign({}, e, { control: Object.assign({}, e.control, { key: DLZMOD_KNOB_KEYS[n] }) });
  });
}

// PageEQ's knobs (patch.py; knob 1 the HP filter, 2-4 frequency, gain and Q of the selected
// band): faderlink's table has no eq.b4.*, so band 4's three go through the stand-ins
function DLZMOD_eqKnobs(list, prefix, band) {
  if (band !== "b4") return DLZMOD_knobs(list);
  const on = { 1: "freq", 2: "gain", 3: "q" };
  return DLZMOD_knobs(list.map((e, n) => (e && on[n] ? Object.assign({}, e, { stepKey: prefix + "eq.b4." + on[n] }) : e)));
}

function DLZMOD_knobStep(t) {
  const key = t && (DLZMOD_knobState.steps || [])[t.knob];
  if (!key || DLZMOD_external()) return;
  const v = Number(Data.get(key));
  if (!Number.isFinite(v)) return;
  Data.set(key, Math.min(1, Math.max(0, v + t.steps * 0.0125)));
}

// A preset saved with three bands (Mackie's, the factory's, an owner's) sets nothing on band 4,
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

// wrapped once, at load: every preset passes Data.apply
{
  const apply = Data.apply;
  if (typeof apply === "function") Data.apply = function (t, e, i = [], s = 1) {
    return apply.call(this, t, s ? DLZMOD_eqOld(e) : e, i, s);
  };
}

// DLZMOD_keys stays plain JSON: install/apply-mod.sh reads it as such into srv_data.json. The
// ducking keys come from the server's own defaults (patch.py) and are added here for the app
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

// messagesHooked: TopBar.showMessage wrapped (DLZMOD_hookMessages); bar: the message bar on screen
// (DLZMOD_messageBar), or null
var DLZMOD_headerState = { messagesHooked: false, bar: null };

// Header (TopBar: status icons, pad indicators, messages). app.setPage shows it on every page switch
// (patched to ask DLZMOD_headerHidden); this applies a change right away. Full-screen pages
// (assistant, keyboard, language, ...) hide the nav bar as well: leave those alone.
function DLZMOD_applyHeader() {
  if (typeof app === "undefined" || !app.topBar || !app.navBar.visible) return;
  if (DLZMOD_headerState.bar) DLZMOD_headerState.bar.destroy();   // its place moves with the header
  app.topBar.setVisible(!DLZMOD_headerHidden());
  app.updateGeometry();
  app.update();
}

// With the header hidden, Mackie's messages still show (showToast: "Saved: ...", "Loaded: ...",
// "Renamed", ..., each right after something the owner did). The header keeps them as in stock
// (shown again within their time: there); while it is hidden, DLZMOD_messageBar shows them as well.
function DLZMOD_hookMessages() {
  if (DLZMOD_headerState.messagesHooked) return;
  DLZMOD_headerState.messagesHooked = true;
  const show = TopBar.prototype.showMessage;
  TopBar.prototype.showMessage = function (text, color = Color.main, time = 3e3) {
    show.call(this, text, color, time);
    if (DLZMOD_headerHidden() && !this.visible && app.navBar.visible) DLZMOD_messageBar(text, color, time);
  };
}

// A bar in the header's look over the tab bar, up to the gear, for the message's time; a new message
// takes its place. It draws on the foreground layer like popups, so nothing moves, but is no modal
// widget: app.setPage, Escape and a tap beside one close those (a snapshot load shows "Loaded: ..." and
// switches page at once). A tap on it reaches the tab below; on a full-screen page it draws nothing. On
// the device a closed overlay stays drawn until what is below draws again, and closing one clears the
// whole foreground layer (DLZMOD_repaintSoon): so the tab bar draws again, and so does an open popup.
function DLZMOD_messageBar(text, color, time) {
  if (DLZMOD_headerState.bar) DLZMOD_headerState.bar.destroy();
  const nav = app.navBar, top = app.topBar;
  const bar = DLZMOD_headerState.bar = new Widget(app, {
    anchors: [nav.globalX(), nav.globalY()],
    size: [nav.w, top.h],
    ignoreEvents: true,
    paint: function (t) {
      if (!nav.visible) return;
      t.fillStyle = top.bgColor;
      t.fillRect(0, 0, this.w, this.h);
      t.fRect(Color.menuSeparator, 0, this.h - 1, this.w, 1);
      t.drawText(text, this.w / 2 | 0, 16, { color: color, font: Font.font(600, "13pt"), align: "center", valign: "middle" });
    },
    onDestroy: function () {
      if (DLZMOD_headerState.bar === this) DLZMOD_headerState.bar = null;
      setTimeout(() => {
        nav.update();
        if (app.mWidgets.length) app.drawAllFg();
      }, 0);
    },
  });
  bar.setOverlay(true, true);   // the foreground layer without joining the modal widgets
  bar.update();
  setTimeout(() => DLZMOD_headerState.bar === bar && bar.destroy(), time);
}

