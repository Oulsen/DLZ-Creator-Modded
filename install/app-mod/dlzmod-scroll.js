// Text and rows that scroll inside a popup: a drag or the wheel moves them, a bar at the right shows that there is
// more. Smooth, as Mackie's own List: a cropped widget is clipped to its area by Mackie's paint loop, in glesgui too.
// After the finger it glides on and slows down, by the class List has for it (Scroller); without that it stops with
// the finger. Drawn again only when it moves; the only timer is Scroller's, while a finger is down or it glides.

// BAR: the scroll bar's width, GAP: between it and the content, THUMB: its shortest thumb, WHEEL: px a notch,
// LINE: a line of text, SLOP: a finger that moved more than this scrolls and picks no row, GLIDE: how far it glides
// for its speed (List's), CATCH: ms after a glide's last step in which a touch still means to stop it, as the screen
// shows a step only later
const DLZMOD_SCROLL = { BAR: 6, GAP: 14, THUMB: 24, WHEEL: 40, LINE: 26, SLOP: 10, GLIDE: 0.18, CATCH: 250 };

// The area, a child of parent. p: Widget parameters (anchors, size) and content(t, w): the rows from top to bottom,
// each { h, paint(t, y, w) } with y its top and w the room beside the bar. Asked for once, at the first paint: only
// there text can be measured (rows set to null: again at the next). tap(i): row i was tapped, for rows that open
// something. at: how far it is scrolled, height: of all rows, drag: where the finger went down, scroller: Mackie's
// Scroller or null, glided: when a glide last moved it
function DLZMOD_scrollArea(parent, p) {
  const area = new Widget(parent, Object.assign({
    cropped: true, bgColor: parent.bgColor, rows: null, height: 0, at: 0, drag: null, scroller: null, glided: 0,
    ondown: function (x, y) {
      // a touch that stops a glide picks no row. Either way round: the clock can be set meanwhile
      const caught = Math.abs(Date.now() - this.glided) < DLZMOD_SCROLL.CATCH;
      this.drag = { y: y, at: this.at, moved: caught };
      DLZMOD_scrollStep(this, "velStart");
    },
    // Mackie sends the finger's moves here also after the popup has closed under it
    onmove: function (x, y) {
      if (!this.drag || !this.globalVisible()) return;
      if (Math.abs(this.drag.y - y) > DLZMOD_SCROLL.SLOP) this.drag.moved = true;
      this.scrollTo(this.drag.at + this.drag.y - y);
    },
    onup: function () {
      const drag = this.drag;
      this.drag = null;
      const seen = this.globalVisible();
      DLZMOD_scrollStep(this, drag && drag.moved && seen ? "velRelease" : "stop");
      if (drag && !drag.moved && this.tap && seen) DLZMOD_scrollTap(this, drag.at + drag.y);
    },
    // Mackie calls these for the widgets in a popup too, whichever way it closes
    onHide: function () {
      this.rest();
    },
    onDestroy: function () {
      this.rest();
    },
    rest: function () {
      this.drag = null;
      DLZMOD_scrollStep(this, "stop");
    },
    // Mackie's delta is positive for up
    onwheel: function (x, y, delta) {
      DLZMOD_scrollStep(this, "stop");
      this.scrollTo(this.at + (delta > 0 ? -DLZMOD_SCROLL.WHEEL : DLZMOD_SCROLL.WHEEL));
    },
    // how far it can scroll, 0 when all is in view
    end: function () {
      return Math.max(0, this.height - this.h);
    },
    scrollTo: function (at) {
      const to = Math.max(0, Math.min(Math.round(at), this.end()));
      if (to === this.at) return;
      this.at = to;
      this.update();
    },
    paint: function (t) {
      DLZMOD_scrollPaint(this, t);
    },
  }, p));
  area.scroller = DLZMOD_scroller(area);
  return area;
}

// Mackie's Scroller for this area, set up as in List: it reads the speed from area.at while a finger is down and
// moves the area after it. null: Mackie's app has none
function DLZMOD_scroller(area) {
  if (typeof Scroller === "undefined") return null;
  try {
    const s = new Scroller(area);
    return Object.assign(s, { trackParamName: "at", scaleFactor: DLZMOD_SCROLL.GLIDE, maxPosFunc: () => area.end(),
      setFunc: (at) => {
        if (!area.globalVisible()) return s.stop();
        area.glided = Date.now();
        area.scrollTo(at);
      } });
  } catch (e) {
    console.log("dlzmod: no glide after scrolling: " + e.message);
    return null;
  }
}

// velStart (finger down), velRelease (finger up) or stop. One that fails is the last: from then on it stops with
// the finger
function DLZMOD_scrollStep(area, step) {
  const s = area.scroller;
  if (!s) return;
  try {
    s[step]();
  } catch (e) {
    console.log("dlzmod: no glide after scrolling: " + e.message);
    clearInterval(s.ticker);
    area.scroller = null;
  }
}

// the row at y px from the top of them all; below the last one nothing
function DLZMOD_scrollTap(area, y) {
  let bottom = 0;
  const i = (area.rows || []).findIndex((r) => y < (bottom += r.h));
  if (i >= 0) area.tap(i);
}

function DLZMOD_scrollPaint(area, t) {
  const S = DLZMOD_SCROLL, w = area.w - S.BAR - S.GAP;
  if (!area.rows) {
    area.rows = area.content(t, w);
    area.height = area.rows.reduce((sum, r) => sum + r.h, 0);
    area.at = Math.max(0, Math.min(area.at, area.height - area.h));   // fewer rows than before
  }
  t.fRect(area.bgColor, 0, 0, area.w, area.h);
  let y = 0 - area.at;
  for (const r of area.rows) {
    if (y >= area.h) break;
    if (y + r.h > 0) r.paint(t, y, w);
    y += r.h;
  }
  DLZMOD_scrollBar(t, area.w - S.BAR, 0, area.h, area.h, area.height, area.at);
}

// the bar, h px high: shown of total are in view, from at on (px or rows). All in view: no bar
function DLZMOD_scrollBar(t, x, y, h, shown, total, at) {
  if (total <= shown) return;
  const thumb = Math.max(DLZMOD_SCROLL.THUMB, h * shown / total | 0);
  t.fRect(Color.buttonBg, x, y, DLZMOD_SCROLL.BAR, h, 3);
  t.fRect(Color.main, x, y + (h - thumb) * at / (total - shown) | 0, DLZMOD_SCROLL.BAR, thumb, 3);
}

// the area with plain text in it, cut into lines that fit
function DLZMOD_scrollText(parent, p, text) {
  const font = Font.font(500, "13pt"), style = { color: Color.white, font: font, align: "left", valign: "middle" };
  const H = DLZMOD_SCROLL.LINE;
  return DLZMOD_scrollArea(parent, Object.assign({
    content: (t, w) => DLZMOD_wrap(t, text, font, w).map((line) => ({
      h: H, paint: (c, y) => line && c.drawText(line, 0, y + H / 2, style),
    })),
  }, p));
}

// text cut into lines that fit max px in the font (words kept whole; one longer than a line is cut). On the mixer
// (glesgui, $ENV.isNode) measureText gives no usable width (one word per line [device]): Mackie's own popups wrap
// by a character count there (Util.wrapText), and so does this, at 10 px a character (13pt: about 9 [static,
// Mackie's 45 characters at 15pt])
function DLZMOD_wrap(t, text, font, max) {
  const byLength = typeof $ENV !== "undefined" && $ENV && $ENV.isNode;
  if (!byLength) t.font = font;
  const fits = byLength ? (s) => s.length <= (max / 10 | 0) : (s) => t.measureText(s).width <= max;
  const out = [];
  for (const para of String(text).split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const next = line ? line + " " + word : word;
      if (fits(next)) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      line = DLZMOD_wrapCut(word, fits, out);
    }
    out.push(line);
  }
  return out;
}

// a word on a line of its own: what is too long goes to out in full lines, the rest is returned
function DLZMOD_wrapCut(word, fits, out) {
  let rest = word;
  while (rest.length > 1 && !fits(rest)) {
    let n = rest.length - 1;
    while (n > 1 && !fits(rest.slice(0, n))) n--;
    out.push(rest.slice(0, n));
    rest = rest.slice(n);
  }
  return rest;
}
