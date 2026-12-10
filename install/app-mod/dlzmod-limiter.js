// The limiter on the main out (the graph mod's DLZMOD_limiter). On the master, the channel page's
// De-Esser tab (the master has no de-esser, so Mackie greys the tab out) is the Limiter tab: Mackie's
// compressor page with the limiter's keys, its ratio fixed (its handle neither drawn nor moved), no
// knee, gain or presets. Ceiling (the threshold) and release on the knobs; the attack is fixed.

// warned: the missing key conversions are logged once (DLZMOD_limConv); cls: the page's class, made
// once Mackie's PageComp exists (DLZMOD_limClass)
var DLZMOD_limState = { warned: false, cls: null };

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
    if (!DLZMOD_limState.warned) console.log("dlzmod: limiter: no key conversions in this app.js");
    DLZMOD_limState.warned = true;
    return;
  }
  const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  // Data.merge (every INIT) runs each input conversion over the hub's state, also for a key it does
  // not have (a state saved without the limiter): such a value, or one that is no number, counts as the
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
// is selected: the master's gate is the mod's, a channel's is stock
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
  if (DLZMOD_limState.cls) return DLZMOD_limState.cls;
  DLZMOD_limState.cls = class extends PageComp {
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

    // faderlink's table has no dlzmod.* keys (Q29): both knobs go through the stand-ins (DLZMOD_knobs)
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
  return DLZMOD_limState.cls;
}

