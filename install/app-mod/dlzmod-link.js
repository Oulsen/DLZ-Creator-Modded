// Link: two mics as one stereo pair (mics 1+2; on the full-size also 3+4).
//
// The switch is on the mic's Setup page (Pro: under +48V; Standard: above Reverb, where the stereo
// strips have Mix-Minus; EZ has no switches), the same one for both mics of the pair. The server does
// the linking (dlzmod-server-link.js): it keeps level, mute and solo the same on both, and the pan
// stays each mic's own. A chain on the line between the two name plates shows the link (Overview, Aux
// and the Channel page's row), and on the Overview a badge joins the meters. With another strip in
// between (Knobs / Faders) each mic has a small chain next to its number instead.

// the pair whose icon is lit up because the second mic's knob or fader turned (-1: none), and until when
var DLZMOD_linkLit = { pair: -1, timer: null };
const DLZMOD_LINK_LIT_MS = 900;
const DLZMOD_LINK_ICON = "\uf0c1";
// the chain between two name plates: its height on the plate, that of the +48V bolt
const DLZMOD_LINK_PLATE_Y = 46;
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
      if (n >= 0) Data.set(DLZMOD_linkKey(n), v ? 1 : 0);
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

// Whether the strip is the left one of its pair in the Channel page's row; null when another channel is in
// between (the row follows Knobs / Faders, DLZMOD_ctlChOrder)
function DLZMOD_linkRowLeft(strip) {
  const row = (app.selector && app.selector.strips) || [], pair = DLZMOD_linkPair(strip);
  const at = row.indexOf(strip), other = row.findIndex((s) => s !== strip && DLZMOD_linkPair(s) === pair);
  return at >= 0 && other >= 0 && Math.abs(at - other) === 1 ? at < other : null;
}

// The chain on a linked mic's name plate (paintBot: x, y, w its place, row: in the Channel page's row).
// Side by side one chain sits on the line between the two plates,
// where each paints its own part and the gap; else each mic has a small one next to its number
function DLZMOD_linkPaint(strip, t, x, y, w, row, color) {
  strip.DLZMOD_linkAt = 0;
  if (!DLZMOD_linkOn(strip)) return;
  const lit = DLZMOD_linkLit.pair === DLZMOD_linkPair(strip), sides = row ? null : DLZMOD_linkSides(strip);
  const rowLeft = row ? DLZMOD_linkRowLeft(strip) : null;
  if (row ? rowLeft === null : !sides) {
    if (lit) t.fRect(DLZMOD_yellow(), x + 18, y + 5, 22, 18, 4);
    t.drawText(DLZMOD_LINK_ICON, x + 29, y + 14,
      { font: Font.fa("13px"), color: lit ? Color.black : color, align: "center", valign: "middle" });
    return;
  }
  const own = row ? rowLeft : strip === sides.left, gap = row ? 2 : sides.gap;
  const mid = own ? x + w + gap / 2 : x - gap / 2, at = y + DLZMOD_LINK_PLATE_Y;
  strip.DLZMOD_linkAt = own ? -1 : 1;
  t.save();
  t.beginPath();
  t.rect(own ? x : x - gap, y, w + gap, strip.botHeight);
  t.clip();
  // the dark edge: a selected plate can have the chain's own colour
  t.fRect(Color.black, mid - 13, at - 10, 26, 20, 7);
  t.fRect(lit ? DLZMOD_yellow() : Color.main, mid - 12, at - 9, 24, 18, 6);
  t.drawText(DLZMOD_LINK_ICON, mid, at, { font: Font.fa("13px"), color: Color.black, align: "center", valign: "middle" });
  t.restore();
}

// room for that chain: how far the left plate's +48V bolt (side -1) and the right plate's reverb and
// delay dots (side 1) move aside
function DLZMOD_linkRoom(strip, side) {
  return strip.DLZMOD_linkAt === side ? side * 12 : 0;
}

// the other mic's strip when the two are side by side in the same mixer, as {left, right, gap}, else null
function DLZMOD_linkSides(strip) {
  if (!strip.parent || DLZMOD_linkPair(strip) < 0) return null;
  const other = strip.parent.widgets.find((w) => w.type === strip.type && w.subId === (strip.subId ^ 1));
  if (!other || !other.visible) return null;
  const [left, right] = strip.x < other.x ? [strip, other] : [other, strip];
  const gap = right.x - left.x - left.w;
  return gap >= 0 && gap <= 6 ? { left, right, gap } : null;
}

// The gap next to the left strip is the mixer's: what the badge (at y) and the chain between the name
// plates left there goes before the strip paints them again, or not (unlinked)
function DLZMOD_linkGap(left, t, gap, y, on) {
  if (left.DLZMOD_bridged) {
    t.fRect(left.parent.bgColor, left.w, y - 14, gap, 28);
    t.fRect(left.parent.bgColor, left.w, left.h - left.botHeight + DLZMOD_LINK_PLATE_Y - 10, gap, 20);
  }
  left.DLZMOD_bridged = on;
}

// The badge that joins a linked pair's strips on the Overview: a bar from meter to meter and a chain on
// the line between them, at a height without level marks (between -20 and -40 dB). Each strip paints its
// own part, the left one also the gap, so either can be repainted alone. slider: called for the strip's
// fader on the screen, which has a background of its own; the badge goes on that, under the fader's knob
function DLZMOD_linkBridge(strip, t, slider) {
  const at = DLZMOD_linkSides(strip);
  if (!at) return;
  const { left, right, gap } = at, own = strip === left, on = DLZMOD_linkOn(strip);
  const y = strip.vu.y + strip.vu.h * (1 - (VotMix(-20) + VotMix(-40)) / 2) | 0;
  if (own && !slider) DLZMOD_linkGap(strip, t, gap, y, on);
  if (!on || strip.noMarks || !left.vu.visible || !right.vu.visible) return;
  const x0 = own ? 0 : -left.w - gap, mid = x0 + left.w + gap / 2;
  const fader = left.sl.visible, half = fader ? 15 : 20;
  const from = x0 + (fader ? left.vu.x + left.vu.w : left.mixPos2.x + left.mixPos2.w);
  const to = x0 + left.w + gap + right.mixPos.x;
  const lit = DLZMOD_linkLit.pair === DLZMOD_linkPair(strip), color = lit ? DLZMOD_yellow() : Color.main;
  t.save();
  if (slider) t.translate(-slider.x, -slider.y);
  t.beginPath();
  if (slider) t.rect(slider.x, slider.y, slider.w, slider.h);
  else t.rect(0, 0, strip.w + (own ? gap : 0), strip.h);
  t.clip();
  t.fRect(color, from, y - 2, to - from, 4);
  t.fRect(color, mid - half, y - 14, 2 * half, 28, 8);
  t.drawText(DLZMOD_LINK_ICON, mid, y, { font: Font.fa("18px"), color: Color.black, align: "center", valign: "middle" });
  t.restore();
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
