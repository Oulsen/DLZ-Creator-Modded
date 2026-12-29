// Channel icons (#375): Mackie's icon picker (PopupIconColor) offers 10 icons in one row. Here it gets
// two more rows of icons and a More... button that searches every icon of the font by name. The icons
// are glyphs of Font Awesome 5 Pro, drawn in its Regular style (Font.fa) on the screen and in the browser; a channel
// stores the glyph character itself (<prefix>icon), so a saved preset or snapshot shows it on a mixer
// without the mod too. The names for the search come from the server, which reads them from that font
// (dlzmod-server-icons.js): the mod carries no list of the font's icons, only the few chosen below.

// The icons after Mackie's own 10 in the picker: [name, glyph], at most 21 (two rows of 11, with
// More... as the 33rd button); the name is for this list only. One line each: to change the choice,
// change the line. A glyph that Mackie's own row already has is left out.
var DLZMOD_ICON_EXTRAS = [
  ["microphone", ""],
  ["microphone-stand", ""],
  ["headset", ""],
  ["user-music", ""],
  ["headphones", ""],
  ["speaker", ""],
  ["volume-up", ""],
  ["gamepad-alt", ""],
  ["guitar", ""],
  ["drum", ""],
  ["piano-keyboard", ""],
  ["saxophone", ""],
  ["trumpet", ""],
  ["violin", ""],
  ["music-alt", ""],
  ["record-vinyl", ""],
  ["waveform", ""],
  ["sliders-v", ""],
  ["turntable", ""],
  ["laptop", ""],
  ["desktop", ""],
];

// the picker: 11 buttons a row at Mackie's 60 px, 3 rows (the popup 388 px high), y from the popup's
// centre as Mackie's anchors have it; the colour row moves down to make room
const DLZMOD_ICON_PICKER = { COLS: 11, PITCH: 60, ROW_PITCH: 64, ROW0: -103, COLOR_Y: 148, H: 388, SLOTS: 33 };

// the search popup: a name field, the hint, a grid of COLS x ROWS icons at PITCH (buttons CELL wide)
const DLZMOD_ICON_GRID = { COLS: 11, ROWS: 4, CELL: 58, PITCH: 66, X: 27, TOP: 130, W: 780, H: 476, FIELD_Y: 44 };
const DLZMOD_ICON_HINT = "Browse the icons at fontawesome.com/v5/search (version 5, Regular)";

// the font's icons as the server read them ([name, glyph] by name, null until they came) and why
// not, and the open search popup
var DLZMOD_iconUi = { names: null, why: "", popup: null };

// Mackie's list ([name, glyph]: the default first, then its 10) with the chosen icons after it, as
// many as fit above More...
function DLZMOD_iconFill(list) {
  for (const e of DLZMOD_ICON_EXTRAS) {
    if (list.length >= DLZMOD_ICON_PICKER.SLOTS - 1) break;
    if (!list.some((x) => x[1] === e[1])) list.push(e);
  }
  return list;
}

// the anchors of button i in the picker: Mackie's own for the first row, rows below
function DLZMOD_iconAnchors(i) {
  const P = DLZMOD_ICON_PICKER;
  return [-P.PITCH * (P.COLS - 1) / 2 + P.PITCH * (i % P.COLS) | 0, P.ROW0 + P.ROW_PITCH * Math.floor(i / P.COLS),
    null, null, true, true];
}

function DLZMOD_iconPopupH() {
  return DLZMOD_ICON_PICKER.H;
}

function DLZMOD_iconColorY() {
  return DLZMOD_ICON_PICKER.COLOR_Y;
}

// the More... button, as button number n of the picker
function DLZMOD_iconMore(popup, n) {
  return new E1Button(popup, {
    anchors: DLZMOD_iconAnchors(n), size: [58, 58], text: "More...", round: 5,
    textStyle: { font: Font.font(600, "10pt") },
    onPress: () => DLZMOD_iconMoreOpen(popup),
  });
}

// More...: the picker closes (Mackie's popups take the screen one at a time) and the search opens in
// the same turn, so no frame is drawn without a popup and its dimmed background between the two
function DLZMOD_iconMoreOpen(popup) {
  const prefix = popup.prefix, back = DLZMOD_iconReopen(popup);
  popup.close();
  if (!DLZMOD_iconUi.names) $NET.cmd("DLZMOD_ICONS", {});
  DLZMOD_iconSearch(prefix, "", back);
}

// the picker again, opened as Mackie's Icon / Color button opens it (the selected strip: the picker
// does not keep the one it got): Cancel and a chosen icon in the search go back to it, as a tap in the
// picker leaves the picker open. A tap outside the search still closes it, as with Mackie's own
// popups, and so does a channel selected meanwhile. Right after the search closed, in the same turn (no
// frame without a popup in between)
function DLZMOD_iconReopen(popup) {
  const domain = popup.getDomain(), prefix = popup.prefix;
  return () => {
    const strip = SELECTED();
    if (!strip || strip.prefix !== prefix) return;
    try {
      new PopupIconColor(domain, { strip: strip, prefix: prefix });
    } catch (e) {
      console.error("dlzmod: icon picker:", e);
    }
  };
}

// how well a name fits the typed words (all must fit), lower is better: 0 the whole name, 1 starts with
// every word, 2 every word starts a part of the name (between hyphens), 3 every word is somewhere in it;
// -1 when a word is not in it
function DLZMOD_iconRank(name, words) {
  if (words.join("-") === name) return 0;
  const parts = name.split("-");
  let worst = 1;
  for (const w of words) {
    let r;
    if (name.startsWith(w)) r = 1;
    else if (parts.some((p) => p.startsWith(w))) r = 2;
    else if (name.includes(w)) r = 3;
    else return -1;
    worst = Math.max(worst, r);
  }
  return worst;
}

// the icons whose names fit the query, best first, then by name; every icon when the query is empty
function DLZMOD_iconFind(names, query) {
  const words = String(query === undefined || query === null ? "" : query).toLowerCase().split(/[\s-]+/).filter((w) => w);
  if (!words.length) return names.slice();
  const hits = [];
  for (const n of names) {
    const r = DLZMOD_iconRank(n[0], words);
    if (r >= 0) hits.push([r, n]);
  }
  hits.sort((a, b) => a[0] - b[0] || (a[1][0] < b[1][0] ? -1 : a[1][0] > b[1][0] ? 1 : 0));
  return hits.map((h) => h[1]);
}

// one of the server's entries as [name, glyph]: a plain name and a private-use code point, else null
function DLZMOD_iconEntry(e) {
  if (!Array.isArray(e) || typeof e[0] !== "string" || !/^[a-z0-9-]{1,64}$/.test(e[0])) return null;
  if (!Number.isInteger(e[1]) || e[1] < 0xe000 || e[1] > 0xf8ff) return null;
  return [e[0], String.fromCharCode(e[1])];
}

// the server's answer (DLZMOD_ICONS_LIST): { names: [[name, code point], ...], why }
function DLZMOD_setIconNames(d) {
  const raw = d && Array.isArray(d.names) ? d.names : [];
  const names = raw.map(DLZMOD_iconEntry).filter((e) => e);
  DLZMOD_iconUi.names = names.length ? names : null;
  DLZMOD_iconUi.why = names.length ? "" : (d && typeof d.why === "string" && d.why) || "The icon names could not be read.";
  if (DLZMOD_iconUi.popup) DLZMOD_iconUi.popup.refind();
}

// a tap on an icon of the search sets it for the channel, as a tap in the picker does
function DLZMOD_iconPick(prefix, glyph) {
  Data.set(prefix + "icon", glyph);
}

function DLZMOD_iconRows(count) {
  return Math.ceil(count / DLZMOD_ICON_GRID.COLS);
}

// the first row the grid can show at most: the last row sits at its bottom
function DLZMOD_iconMaxRow(count) {
  return Math.max(0, DLZMOD_iconRows(count) - DLZMOD_ICON_GRID.ROWS);
}

// the icon at a touch (x, y inside the grid) with row first on top: its index in the list, -1 on a gap
// or past the last icon
function DLZMOD_iconCellAt(x, y, row, count) {
  const G = DLZMOD_ICON_GRID;
  const col = Math.floor(x / G.PITCH), r = Math.floor(y / G.PITCH);
  if (x < 0 || y < 0 || col >= G.COLS || r >= G.ROWS || x % G.PITCH >= G.CELL || y % G.PITCH >= G.CELL) return -1;
  const i = (row + r) * G.COLS + col;
  return i < count ? i : -1;
}

// The search popup: the field (a tap opens Mackie's keyboard, a computer's keyboard types into it in
// a browser), the hint and the grid of icons that fit, scrolled by a drag or the wheel
function DLZMOD_iconSearch(prefix, query, back) {
  const G = DLZMOD_ICON_GRID;
  if (DLZMOD_iconUi.popup) DLZMOD_iconUi.popup.close();
  DLZMOD_iconUi.popup = new PopupWindow(app, {
    w: G.W, h: G.H, bgColor: Color.bgPopup, prefix: prefix, query: query, back: back || null, found: [], row: 0,
    initWidgets: function () {
      this.grid = DLZMOD_iconGrid(this);
      this.field = DLZMOD_button(this, {
        anchors: [G.X, G.FIELD_Y], size: [G.COLS * G.PITCH - 8, 50], text: "",
        textStyle: { font: Font.font(500, "14pt") },
        onPress: () => this.retype(),
      });
      DLZMOD_button(this, {
        anchors: [null, null, G.X, 20], size: [210, 50], text: lang.CANCEL,
        onPress: () => this.leave(),
      });
      this.refind();
    },
    // every way out ends here (also a tap outside the popup, which skips onClose)
    onDestroy: function () {
      if (DLZMOD_iconUi.popup === this) DLZMOD_iconUi.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
    },
    refind: function () {
      this.found = DLZMOD_iconUi.names ? DLZMOD_iconFind(DLZMOD_iconUi.names, this.query) : [];
      this.row = 0;
      this.field.text = this.query ? "Search: " + this.query : "Tap to search by name";
      this.update();
    },
    // the keyboard's answer searches again; a cancelled keyboard brings this search back
    retype: function () {
      const p = this.prefix, q = this.query, back = this.back;
      this.close();
      DLZMOD_askPassword("Search the icons by name, for example microphone", (v) => {
        DLZMOD_iconSearch(p, typeof v === "string" ? v.trim() : "", back);
      }, 40, q, () => DLZMOD_iconSearch(p, q, back));
    },
    pick: function (i) {
      DLZMOD_iconPick(this.prefix, this.found[i][1]);
      this.leave();
    },
    // Cancel and a chosen icon: back to the picker it came from
    leave: function () {
      this.close();
      if (this.back) this.back();
    },
    scrollTo: function (row) {
      const r = Math.min(DLZMOD_iconMaxRow(this.found.length), Math.max(0, row));
      if (r === this.row) return;
      this.row = r;
      this.update();
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_iconSearchPaint(this, t);
    },
  });
  return DLZMOD_iconUi.popup;
}

// the touch area over the grid: a short touch picks, a drag or the wheel scrolls by rows
function DLZMOD_iconGrid(popup) {
  const G = DLZMOD_ICON_GRID;
  return new Widget(popup, {
    anchors: [G.X, G.TOP], size: [G.COLS * G.PITCH, G.ROWS * G.PITCH], opaque: false,
    paint: function () {},   // touch area only: the popup paints the icons
    ondown: function (x, y) {
      this.down = { x: x, y: y, row: this.parent.row, moved: false };
    },
    onmove: function (x, y) {
      const d = this.down;
      if (!d) return;
      if (Math.abs(y - d.y) > 10) d.moved = true;
      if (d.moved) this.parent.scrollTo(d.row - Math.round((y - d.y) / G.PITCH));
    },
    onup: function (x, y) {
      const d = this.down;
      this.down = null;
      if (!d || d.moved) return;
      const i = DLZMOD_iconCellAt(x, y, this.parent.row, this.parent.found.length);
      if (i >= 0) this.parent.pick(i);
    },
    // Mackie's wheel delta is positive for up, as its own lists take it (vOffset - delta)
    onwheel: function (x, y, delta) {
      this.parent.scrollTo(this.parent.row + (delta > 0 ? -1 : 1));
    },
  });
}

function DLZMOD_iconSearchPaint(p, t) {
  const G = DLZMOD_ICON_GRID;
  t.drawText("More Icons", p.w / 2 | 0, 24, { color: Color.white, font: Font.font(500, "18pt"), align: "center",
    valign: "middle" });
  t.drawText(DLZMOD_ICON_HINT, p.w / 2 | 0, G.TOP - 20, { color: Color.text, font: Font.font(500, "11pt"),
    align: "center", valign: "middle" });
  const msg = DLZMOD_iconUi.names ? (p.found.length ? "" : "No icon with that name")
    : DLZMOD_iconUi.why || "Loading the icon names…";
  if (msg) {
    t.drawText(msg, p.w / 2 | 0, G.TOP + 2 * G.PITCH, { color: Color.text, font: Font.font(500, "14pt"),
      align: "center", valign: "middle" });
    return;
  }
  DLZMOD_iconGridPaint(p, t);
  t.drawText(p.found.length + (p.found.length === 1 ? " icon" : " icons"), G.X, G.H - 45,
    { color: Color.text, font: Font.font(500, "12pt"), align: "left", valign: "middle" });
}

// the icons from the first visible row on, the one the channel has marked, and a scroll bar when the
// grid holds more than it shows
function DLZMOD_iconGridPaint(p, t) {
  const G = DLZMOD_ICON_GRID;
  const cur = Data.get(p.prefix + "icon");
  for (let k = 0; k < G.COLS * G.ROWS; k++) {
    const e = p.found[p.row * G.COLS + k];
    if (!e) break;
    const x = G.X + (k % G.COLS) * G.PITCH, y = G.TOP + Math.floor(k / G.COLS) * G.PITCH, on = e[1] === cur;
    t.fRect(on ? Color.main : Color.buttonBg, x, y, G.CELL, G.CELL, 5);
    t.drawText(e[1], x + G.CELL / 2 | 0, y + G.CELL / 2 | 0, { font: Font.fa("30px"),
      color: on ? Color.black : Color.white, align: "center", valign: "middle" });
  }
  const rows = DLZMOD_iconRows(p.found.length);
  if (rows <= G.ROWS) return;
  const track = G.ROWS * G.PITCH - 8, thumb = Math.max(24, track * G.ROWS / rows | 0);
  const top = G.TOP + (track - thumb) * p.row / (rows - G.ROWS) | 0;
  t.fRect(Color.buttonBg, G.W - 18, G.TOP, 6, track, 3);
  t.fRect(Color.main, G.W - 18, top, 6, thumb, 3);
}
