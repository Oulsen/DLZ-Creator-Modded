// Text and rows that scroll inside a popup: a drag or the wheel moves them, a bar at the right shows that there is
// more. Smooth, as Mackie's own List: a cropped widget is clipped to its area by Mackie's paint loop, in glesgui too.
// Drawn again only when a drag or the wheel moves it, and it stops with the finger: it has no timer.

// BAR: the scroll bar's width, GAP: between it and the content, THUMB: its shortest thumb, WHEEL: px a notch,
// LINE: a line of text, SLOP: a finger that moved more than this scrolls and picks no row
const DLZMOD_SCROLL = { BAR: 6, GAP: 14, THUMB: 24, WHEEL: 40, LINE: 26, SLOP: 10 };

// The area, a child of parent. p: Widget parameters (anchors, size) and content(t, w): the rows from top to bottom,
// each { h, paint(t, y, w) } with y its top and w the room beside the bar. Asked for once, at the first paint: only
// there text can be measured (rows set to null: again at the next). tap(i): row i was tapped, for rows that open
// something. at: how far it is scrolled, height: of all rows, drag: where the finger went down
function DLZMOD_scrollArea(parent, p) {
  return new Widget(parent, Object.assign({
    cropped: true, bgColor: parent.bgColor, rows: null, height: 0, at: 0, drag: null,
    ondown: function (x, y) {
      this.drag = { y: y, at: this.at, moved: false };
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
      if (drag && !drag.moved && this.tap && this.globalVisible()) DLZMOD_scrollTap(this, drag.at + drag.y);
    },
    onDestroy: function () {
      this.drag = null;
    },
    // Mackie's delta is positive for up
    onwheel: function (x, y, delta) {
      this.scrollTo(this.at + (delta > 0 ? -DLZMOD_SCROLL.WHEEL : DLZMOD_SCROLL.WHEEL));
    },
    scrollTo: function (at) {
      const to = Math.max(0, Math.min(Math.round(at), this.height - this.h));
      if (to === this.at) return;
      this.at = to;
      this.update();
    },
    paint: function (t) {
      DLZMOD_scrollPaint(this, t);
    },
  }, p));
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
