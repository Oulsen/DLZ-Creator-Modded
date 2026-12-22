// Link: two mics as one stereo pair (mics 1+2; on the full-size also 3+4).
//
// The switch is on the mic's Setup page (Pro: under +48V; Standard: above Reverb, where the stereo
// strips have Mix-Minus; EZ has no switches), the same one for both mics of the pair. The server does
// the linking (dlzmod-server-link.js): it keeps level, mute and solo the same on both. The page only
// asks about the pan. A linked mic has a chain next to its number, on the Overview and in the Channel
// page's row: on both mics and not between them, as Knobs / Faders can put other strips in between.

// the pair whose icon is lit up because the second mic's knob or fader turned (-1: none), and until when
var DLZMOD_linkLit = { pair: -1, timer: null };
const DLZMOD_LINK_LIT_MS = 900;
const DLZMOD_LINK_ICON = "\uf0c1";
// per pair whether its second mic's knob or fader does nothing while linked, for one Knobs / Faders choice
var DLZMOD_linkIdleKept = { raw: null, idle: [] };

// the strip's pair: 0 for mics 1+2, 1 for 3+4, -1 for any other channel
function DLZMOD_linkPair(strip) {
  if (!strip || strip.type !== E_CH_TYPE.INPUT) return -1;
  const n = Math.floor(strip.subId / 2);
  return n >= 0 && n < (LITE_MODE ? 1 : 2) ? n : -1;
}

function DLZMOD_linkKey(pair) {
  return "dlzmod.link." + pair;
}

function DLZMOD_linkOn(strip) {
  const n = DLZMOD_linkPair(strip);
  return n >= 0 && !!Data.get(DLZMOD_linkKey(n));
}

// "1+2"
function DLZMOD_linkName(pair) {
  return (2 * pair + 1) + "+" + (2 * pair + 2);
}

function DLZMOD_linkSet(pair, on) {
  Data.set(DLZMOD_linkKey(pair), on ? 1 : 0);
  DLZMOD_linkAskPan(pair, on);
}

// Two mics for a stereo recording are panned left and right, two for one voice are not: asked, and
// only when both are still in the centre. Unlinking asks the other way round, so no mic is left on one
// side unnoticed.
function DLZMOD_linkAskPan(pair, on) {
  const a = 2 * pair, keys = [`i.${a}.pan`, `i.${a + 1}.pan`];
  const at = (l, r) => [l, r].every((v, i) => Math.abs(Number(Data.get(keys[i])) - v) < 0.005);
  const pan = (l, r) => () => [l, r].forEach((v, i) => Data.set(keys[i], v));
  const title = "Link Mic " + DLZMOD_linkName(pair);
  if (on && at(0.5, 0.5)) {
    askConfirm(`Pan Mic ${a + 1} left and Mic ${a + 2} right,\nfor a stereo recording?`, { title }, pan(0, 1));
  } else if (!on && at(0, 1)) {
    askConfirm("Put both mics back in the centre?", { title }, pan(0.5, 0.5));
  }
}

// shape: the place and size of the layout's own switches
function DLZMOD_linkSwitch(panel, shape) {
  const w = new Switcher(panel, {
    ...shape, bgColors: [Color.buttonBg, Color.main],
    getState: function () {
      this.value = DLZMOD_linkOn(SELECTED());
    },
    setVal: function (v) {
      this.value = !!v;
      const n = DLZMOD_linkPair(SELECTED());
      if (n >= 0) DLZMOD_linkSet(n, v);
    },
  });
  DLZMOD_linkReg(w);
  return w;
}

// repaints widget w when a pair is linked or unlinked. Mackie's setKey and unRegAllKeys drop it again
function DLZMOD_linkReg(w) {
  if (w && w.regKey) w.regKey([DLZMOD_linkKey(0), DLZMOD_linkKey(1)]);
}

// the Standard layout's panel, shared with the stereo strips: the switch for a mic only
function DLZMOD_linkSync(panel) {
  const w = panel.dlzmodLink;
  if (!w) return;
  if (DLZMOD_linkPair(SELECTED()) >= 0) w.show();
  else w.hide();
}

// from the panel's paint: the switch's label at x and the mod's mark left of it
function DLZMOD_linkLabel(panel, t, x) {
  const w = panel.dlzmodLink, n = DLZMOD_linkPair(SELECTED());
  if (!w || !w.visible || n < 0) return;
  t.drawText("Link Mic " + DLZMOD_linkName(n), x, w.geomCenterY() - 2);
  DLZMOD_stockMark(t, w, x - 12);
}

// the chain on a linked mic's name plate, right of its number (from paintBot; x, y: the number's place)
function DLZMOD_linkPaint(strip, t, x, y, color) {
  if (!DLZMOD_linkOn(strip)) return;
  const lit = DLZMOD_linkLit.pair === DLZMOD_linkPair(strip);
  if (lit) t.fRect(DLZMOD_yellow(), x + 14, y - 9, 22, 18, 4);
  t.drawText(DLZMOD_LINK_ICON, x + 25, y,
    { font: Font.fa("13px"), color: lit ? Color.black : color, align: "center", valign: "middle" });
}

// Whether the strip is a linked second mic that only follows: the first mic has a knob or fader and the
// second one's own (a channel knob or fader, not one next to the screen, which moves the pair) does
// nothing. Never in a browser, where its fader moves the pair. Asked at every paint of a level mark, so
// worked out once per Knobs / Faders choice
function DLZMOD_linkFollows(strip) {
  if (!strip || strip.noMarks || strip.subId % 2 !== 1 || DLZMOD_external() || !DLZMOD_linkOn(strip)) return false;
  const kept = DLZMOD_linkIdleKept, raw = (LITE_MODE ? "x:" : "f:") + (Data.get("dlzmod.controls") || "");
  if (kept.raw !== raw) {
    const map = DLZMOD_ctlMap(), own = map.slice(0, DLZMOD_ctlKnobs());
    kept.raw = raw;
    kept.idle = [0, 1].map((n) => map.includes("i." + 2 * n) && own.includes("i." + (2 * n + 1)));
  }
  return kept.idle[DLZMOD_linkPair(strip)];
}

// the colour of a strip's level marks (the two triangles, from their paint): grey on a mic that only
// follows, so it does not look as if its knob or fader set it
function DLZMOD_linkMarkColor(mark) {
  return DLZMOD_linkFollows(mark.parent) ? Color.gray69 : Color.white;
}

// the second mic's knob or fader turned while its pair is linked (DLZMOD_LINK from the server, a few
// times a second): the icon lights up, so it is clear why nothing moves. Painted when it goes on and off
function DLZMOD_linkTurned(msg) {
  const pair = msg ? msg.pair : -1, lit = DLZMOD_linkLit;
  if (pair !== 0 && pair !== 1) return;
  clearTimeout(lit.timer);
  const old = lit.pair;
  lit.pair = pair;
  if (old !== pair) DLZMOD_linkRepaint();
  lit.timer = setTimeout(() => {
    lit.pair = -1;
    DLZMOD_linkRepaint();
  }, DLZMOD_LINK_LIT_MS);
}

// the Overview's strips and the Aux page's own copies of them, and the Channel page's row
function DLZMOD_linkRepaint() {
  for (const s of allStrips.concat(auxStrips)) if (DLZMOD_linkPair(s) >= 0) s.update();
  if (app.selector) app.selector.update();
}
