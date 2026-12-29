// The headphone page's switches, and the pad editor's Ducking page with its knobs.

// the pad editor's knobs (DLZMOD_padKnobs): the wait in ms, its timer, the list set and its mode
var DLZMOD_padKnobsState = { delay: 150, timer: null, list: null, sig: null };

// Hear Solo on the headphone page (PageAux, patch.py "headphones: ..."): whether solo replaces this
// headphone's sound (a.N.dlzmodSolo, read by the audio graph; on by default for headphone 1 only, as
// in stock). A switch in the right column, right under the Color button: Send to USB below it needs the
// room for its pair's button. x: the column's left edge as Mackie places its switches there
function DLZMOD_hpSoloSwitch(page, x) {
  return new Switcher(page, {
    anchors: [x + 11, DLZMOD_hpSoloY()], size: [68, 44], margin: 10,
    bgColors: [Color.buttonBg, Color.main], knobMargin: 0,
  });
}

function DLZMOD_hpSoloY() {
  return 261;
}

// its label above it, as Mackie labels Send to USB, with the mod's mark next to the switch
function DLZMOD_hpSoloLabel(page, t) {
  const w = page.dlzmodSolo;
  if (!w) return;
  t.drawText("Hear " + (lang.SOLO || "Solo"), w.geomCenterX(), w.y - 3);
  DLZMOD_stockMark(t, w, w.x - 12);
}

// Send to USB: the pair of USB channels a headphone goes to (a.N.dlzmodUsb, a pair's number: 0 = USB
// 3-4 .. 3 = 9-10; graph-mod/dlzmod-graph.js, DLZMOD_hpUsbOut). A button between Mackie's label and
// switch names it and opens the list of pairs. The server gives a pair to one headphone at a time:
// choosing one that another headphone has swaps the two (dlzmod-server-headphones.js).

// the list of pairs (DLZMOD_hpUsbPopup) while it is open, so a second tap opens no second one
var DLZMOD_hpUsbState = { popup: null };

function DLZMOD_hpCount() {
  return typeof chConfig === "object" && chConfig.aux > 0 ? chConfig.aux : LITE_MODE ? 2 : 4;
}

function DLZMOD_hpUsbName(pair) {
  return lang.USB + " " + (3 + 2 * pair) + "-" + (4 + 2 * pair);
}

// headphone hp's pair; no valid one counts as its default, as in the graph
function DLZMOD_hpUsbPair(hp) {
  const pair = Data.get("a." + hp + ".dlzmodUsb");
  return [0, 1, 2, 3].includes(pair) ? pair : hp;
}

// the headphone that has the pair, -1 when none has it
function DLZMOD_hpUsbHolder(pair) {
  for (let hp = 0; hp < DLZMOD_hpCount(); hp++) if (DLZMOD_hpUsbPair(hp) === pair) return hp;
  return -1;
}

// the pair's button, centred over Mackie's switch (68 wide at x + 11, its touch area from y 367).
// Mackie's label names the pair in its second line: emptied, DLZMOD_hpUsbLabel draws the first one
function DLZMOD_hpUsbButton(page, x) {
  page.swLabel = "";
  return new Button(page, {
    anchors: [x + 11 - 18, 322], size: [104, 38], round: 6, colors: [Color.buttonBgPopup, Color.main50],
    textColor: Color.white, textStyle: { font: Font.font(500, "13pt"), offsetX: -5 }, triggerOnUp: true,
    getState: function () {
      this.text = DLZMOD_hpUsbName(DLZMOD_hpUsbPair(page.aux));
    },
    paintOverlay: function (t) {
      t.fillStyle = "rgba(255,255,255,0.33)";
      t.fillPolygon(this.w - 10, this.h / 2 | 0, 6, 3, 0);
    },
    onPress: () => DLZMOD_hpUsbPopup(page.aux),
  });
}

function DLZMOD_hpUsbSync(page) {
  if (page.dlzmodUsb) page.dlzmodUsb.setVisible(page.sw.visible);
}

// "Send to" above the button, and the mod's mark next to it as next to Hear Solo's switch
function DLZMOD_hpUsbLabel(page, t) {
  const b = page.dlzmodUsb;
  if (!b || !b.visible) return;
  t.drawText(lang.SEND_TO, b.geomCenterX(), b.y - 11);
  DLZMOD_stockMark(t, b, b.x - 12);
}

// the list for headphone hp: one row per pair with the headphone that has it, hp's own lit
function DLZMOD_hpUsbPopup(hp) {
  if (DLZMOD_hpUsbState.popup) return;
  const ROW = 56, TOP = 96, W = 460, PAIRS = 4;
  DLZMOD_hpUsbState.popup = new PopupWindow(app, {
    w: W, h: TOP + PAIRS * ROW + 12, bgColor: Color.bgPopup,
    initWidgets: function () {
      for (let pair = 0; pair < PAIRS; pair++) {
        DLZMOD_hpUsbRow(this, hp, pair, { anchors: [16, TOP + pair * ROW], size: [W - 32, ROW - 6] });
      }
      new Button(this, {
        anchors: [null, 8, 8], size: [48, 48], text: $FA.times, triggerOnUp: true, textColor: Color.white,
        colors: [Color.bgPopup, Color.buttonBg], textStyle: { font: Font.fa("26px") }, onPress: () => this.close(),
      });
    },
    onDestroy: function () {
      DLZMOD_hpUsbState.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
      DLZMOD_repaintSoon();
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      t.drawText("Headphone " + (hp + 1) + " to the computer", W / 2 | 0, 32,
        { color: Color.main, font: Font.font(600, "17pt"), align: "center", valign: "middle" });
      t.drawText("Channels another headphone has are swapped with yours.", W / 2 | 0, 70,
        { color: "#a0a0a0", font: Font.font(500, "12pt"), align: "center", valign: "middle" });
    },
  });
}

// one pair in the list. Not registered on the keys: Mackie's destroy leaves a widget registered
function DLZMOD_hpUsbRow(popup, hp, pair, place) {
  return new Button(popup, {
    ...place, round: 6, text: DLZMOD_hpUsbName(pair), triggerOnUp: true, textColor: Color.white,
    textStyle: { font: Font.font(500, "14pt") },
    getState: function () {
      this.dlzmodHolder = DLZMOD_hpUsbHolder(pair);
      const own = this.dlzmodHolder === hp;
      this.colors = own ? [Util.hex2rgba(Color.main, 0.5), Color.main50] : [Color.buttonBgPopup, Color.main50];
    },
    paintOverlay: function (t) {
      const y = this.h / 2 | 0, who = this.dlzmodHolder;
      if (who === hp) {
        t.drawText($FA.check, 28, y, { font: Font.fa("20px"), color: Color.white, align: "center", valign: "middle" });
      } else if (who >= 0) {
        t.drawText("Headphone " + (who + 1), this.w - 16, y,
          { font: Font.font(500, "12pt"), color: "#a0a0a0", align: "right", valign: "middle" });
      }
    },
    onPress: () => {
      popup.close();
      if (DLZMOD_hpUsbPair(hp) !== pair) Data.set("a." + hp + ".dlzmodUsb", pair);
    },
  });
}

// Ducking's settings on the pad editor's Ducking page (Pads, a pad in Control mode), where stock only
// says what the mode does. Global keys read by the audio graph (graph-mod/dlzmod-graph.js); the server
// has the same list (dlzmod-server.js DLZMOD_duckKeys). The page also shows stock's own Auto-Ducking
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
  // leaving the pad editor (or its Control page) gives the knobs back. Stock's setMode hides all three
  // sub-pages and then shows one, on every sync: so only when the page is still hidden after that, or
  // the knobs would go back and forth (their stand-ins to the middle, the rings flashing)
  const onHide = page.onHide;
  page.onHide = function () {
    setTimeout(() => {
      if (!(typeof page.globalVisible === "function" ? page.globalVisible() : page.visible)) DLZMOD_padKnobs(null);
    }, 0);
    return typeof onHide === "function" ? onHide.apply(this, arguments) : undefined;
  };
  return w;
}

// The knobs next to the screen on the pad editor's Control page, which stock leaves on the Overview's.
// Ducking: depth and threshold through the stand-ins (faderlink's table has no dlzmod.* keys). Fade:
// the pad's fade-out and fade-in on its own keys (prefix: "B.1.0."), as stock's sample editor does.
// Otherwise the Overview's back, only while the panel still has this list (a page shown since keeps
// its own). Deferred, the last call winning, so the page's frame goes out first: in the same tick the
// knobs' keys and the panel's redraw held the new page back on the mixer [user]
function DLZMOD_padKnobs(mode, prefix) {
  const s = DLZMOD_padKnobsState;
  clearTimeout(s.timer);
  s.timer = setTimeout(() => DLZMOD_padKnobsNow(mode, prefix), s.delay);
}

// (in a browser the panel only shows the knobs)
function DLZMOD_padKnobsNow(mode, prefix) {
  if (typeof app === "undefined" || !app || !app.panel) return;
  const want = DLZMOD_padKnobsWant(mode, prefix);
  const s = DLZMOD_padKnobsState, mine = s.list && app.panel.data === s.list;
  // already set: setting it again would put the stand-ins back to their middle
  if (mine && s.sig === want) return;
  s.list = null;
  s.sig = null;
  if (!want) {
    if (mine && app.mixer) app.mixer.setKnobs();
    return;
  }
  s.list = DLZMOD_knobs(DLZMOD_padKnobsList(want, prefix));
  s.sig = want;
  SET_KNOBS(s.list);
}

// the knobs a Control mode wants: "ducking", "fade <prefix>" or null (the Overview's)
function DLZMOD_padKnobsWant(mode, prefix) {
  const M = typeof E_PAD_CONTROL_MODE === "undefined" ? {} : E_PAD_CONTROL_MODE;
  return mode === undefined || mode === null ? null
    : mode === M.DUCKING ? "ducking" : mode === M.FADE && prefix ? "fade " + prefix : null;
}

// the four knobs' entries for want (DLZMOD_padKnobsWant), 3 and 4 dark
function DLZMOD_padKnobsList(want, prefix) {
  const knob = (key, title, name, text, step) => ({
    title: () => title, subTitle: () => name, valueText: text, value: () => Data.get(key), keys: [key],
    color: () => Color.main, control: { key: key, color: Color.main }, stepKey: step ? key : undefined,
  });
  const duck = lang.DUCKING || "Ducking", fade = lang.FADE || "Fade";
  return want === "ducking" ? [
    knob("dlzmod.duck.depth", duck, "Depth", (v) => DLZMOD_duckDb(v, false) + " dB", true),
    knob("dlzmod.duck.threshold", duck, "Threshold", (v) => DLZMOD_duckDb(v, true) + " dB", true), null, null,
  ] : [
    knob(prefix + "ctrl.fade.out", fade, lang.FADE_OUT || "Fade Out", (v) => (0 | VtoPadFadeOut(v)) + (lang.MS || "ms")),
    knob(prefix + "ctrl.fade.in", fade, lang.FADE_IN || "Fade In", (v) => (0 | VtoPadFadeIn(v)) + (lang.MS || "ms")), null, null,
  ];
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

