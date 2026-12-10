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

