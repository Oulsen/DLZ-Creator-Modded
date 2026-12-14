// Tests for the channel icons (dlzmod-icons.js): the picker's extra rows, More... and the search
const assert = require("assert");
const { ui, test, reset, ctx, plain, tick, keyboard } = require("./harness");

// Mackie's own list as the picker builds it: the default first, then its 10 (their glyphs)
const STOCK = [["", ""], ["note", ""], ["user", ""], ["users", ""], ["male", ""],
  ["female", ""], ["player", ""], ["wifi", ""], ["star", ""], ["piano", ""],
  ["eguitar", ""]];
// icon names as the server sends them: [name, code point]
const NAMES = [["microphone", 0xf130], ["microphone-alt", 0xf3c9], ["microphone-stand", 0xf8cb], ["headphones", 0xf025],
  ["headset", 0xf590], ["alt-mic", 0xe001], ["mic-off-flat", 0xe002]];

// a fresh search state; the keys the channel holds
const rig = (data = {}) => {
  reset();
  if (ctx.DLZMOD_iconUi.popup) ctx.DLZMOD_iconUi.popup = null;
  ctx.DLZMOD_iconUi.names = null;
  ctx.DLZMOD_iconUi.why = "";
  ctx.Data.data = Object.assign({}, data);
  ctx.Color.buttonBg = "buttonBg";
  ctx.Color.black = "black";
  ctx.lang.CANCEL = "Cancel";
  pickerDone();
};
// a canvas that records what is drawn
const sheet = () => {
  const c = { rects: [], texts: [] };
  c.fRect = (...a) => c.rects.push(a);
  c.drawText = (...a) => c.texts.push(a);
  return c;
};
const searchPopup = () => ctx.DLZMOD_iconUi.popup;

test("channel icons: the chosen icons are plain glyphs of the font, none twice, none Mackie's own", () => {
  const extras = plain(ctx.DLZMOD_ICON_EXTRAS);
  assert.ok(extras.length > 0 && extras.length <= 21, "two rows at most: " + extras.length);
  assert.strictEqual(new Set(extras.map((e) => e[1])).size, extras.length, "no glyph twice");
  assert.strictEqual(new Set(extras.map((e) => e[0])).size, extras.length, "no name twice");
  for (const [name, glyph] of extras) {
    assert.ok(/^[a-z0-9-]+$/.test(name), name);
    assert.ok(glyph.length === 1 && glyph >= "" && glyph <= "", name + " is a private-use character");
    assert.ok(!STOCK.some((s) => s[1] === glyph), name + " is one of Mackie's own");
  }
});
test("channel icons: Mackie's 11 buttons stay first and in order, the chosen icons follow, room is left for More...", () => {
  const list = ctx.DLZMOD_iconFill(STOCK.map((s) => s.slice()));
  assert.deepStrictEqual(plain(list.slice(0, 11)), STOCK);
  assert.deepStrictEqual(plain(list.slice(11)), plain(ctx.DLZMOD_ICON_EXTRAS));
  assert.ok(list.length <= 32, "More... is the 33rd");
  // an icon Mackie's row already has is not added twice
  const stock2 = STOCK.concat([ctx.DLZMOD_ICON_EXTRAS[0].slice()]);
  const l2 = ctx.DLZMOD_iconFill(stock2);
  assert.strictEqual(l2.filter((e) => e[1] === ctx.DLZMOD_ICON_EXTRAS[0][1]).length, 1);
});
test("channel icons: a longer list than two rows is cut, More... keeps its place", () => {
  const saved = ctx.DLZMOD_ICON_EXTRAS.slice();
  try {
    for (let i = 0; i < 20; i++) ctx.DLZMOD_ICON_EXTRAS.push(["x" + i, String.fromCharCode(0xf900 + i)]);
    assert.strictEqual(ctx.DLZMOD_iconFill(STOCK.map((s) => s.slice())).length, 32);
  } finally {
    ctx.DLZMOD_ICON_EXTRAS.length = 0;
    ctx.DLZMOD_ICON_EXTRAS.push(...saved);
  }
});
test("channel icons: the first row sits where Mackie's did, the next rows below, and everything fits the popup and the screen", () => {
  const A = (i) => plain(ctx.DLZMOD_iconAnchors(i));
  for (let i = 0; i < 11; i++) assert.deepStrictEqual(A(i).slice(0, 1), [-300 + 60 * i], "row 1, button " + i);
  assert.deepStrictEqual(A(11).slice(0, 1), [-300], "row 2 starts at the left");
  assert.deepStrictEqual(A(32).slice(0, 1), [300], "More... ends row 3");
  assert.deepStrictEqual(A(0).slice(2), [null, null, true, true], "centred on the popup as Mackie's anchors are");
  const H = ctx.DLZMOD_iconPopupH(), mid = H / 2;
  assert.ok(H > 320 && H <= 600, "taller than Mackie's 320, within the 600 px screen: " + H);
  const tops = [0, 11, 22].map((i) => mid + A(i)[1] - 29), colour = mid + ctx.DLZMOD_iconColorY() - 28;
  assert.ok(tops[0] >= 56, "the title \"Icon\" has room above the first row");
  assert.ok(tops[1] - tops[0] >= 58 && tops[2] - tops[1] >= 58, "rows do not overlap");
  assert.ok(colour - (tops[2] + 58) >= 40, "room for the \"Color\" label between the last icon row and the colours");
  assert.ok(colour + 56 <= H, "the colour row is inside the popup");
});
test("channel icons: the picker's More... button is number n, opens the search and asks the server for the names", async () => {
  rig();
  const popup = { prefix: "i.0.", getDomain: () => "domain", close() {
    this.closed = true;
  } };
  const b = ctx.DLZMOD_iconMore(popup, 32);
  assert.strictEqual(b.text, "More...");
  assert.deepStrictEqual(plain(b.anchors), plain(ctx.DLZMOD_iconAnchors(32)));
  b.onPress();
  assert.strictEqual(popup.closed, true, "the picker closes");
  assert.deepStrictEqual(ui.cmds, [["DLZMOD_ICONS", {}]]);
  assert.ok(searchPopup(), "the search opens in the same turn as the picker closes: no frame without a popup");
  assert.strictEqual(searchPopup().prefix, "i.0.");
  assert.strictEqual(typeof searchPopup().back, "function", "the way back to the picker");
  searchPopup().close();
  // the names are here already: not asked again
  ctx.DLZMOD_setIconNames({ names: NAMES });
  ui.cmds.length = 0;
  ctx.DLZMOD_iconMoreOpen(popup);
  assert.deepStrictEqual(ui.cmds, []);
  await tick(5);
  searchPopup().close();
});
test("channel icons: the server's names are taken as plain names and private-use code points only", () => {
  rig();
  ctx.DLZMOD_setIconNames({ names: NAMES.concat([["Bad Name", 0xf100], ["no-code", "x"], ["low", 0x41], ["high", 0x10000],
    ["", 0xf100], [7, 0xf100], null, "x"]) });
  assert.deepStrictEqual(plain(ctx.DLZMOD_iconUi.names.map((n) => n[0])), NAMES.map((n) => n[0]));
  assert.strictEqual(ctx.DLZMOD_iconUi.names[0][1], "");
  assert.strictEqual(ctx.DLZMOD_iconUi.why, "");
  ctx.DLZMOD_setIconNames({ names: [], why: "The icon names could not be read." });
  assert.strictEqual(ctx.DLZMOD_iconUi.names, null);
  assert.strictEqual(ctx.DLZMOD_iconUi.why, "The icon names could not be read.");
  ctx.DLZMOD_setIconNames(undefined);
  assert.strictEqual(ctx.DLZMOD_iconUi.why, "The icon names could not be read.", "no answer worth keeping: the same words");
  ctx.DLZMOD_setIconNames({ names: [], why: 5 });
  assert.strictEqual(ctx.DLZMOD_iconUi.why, "The icon names could not be read.");
});
test("channel icons: the search ranks the whole name, then names that start with the words, then parts, then the rest", () => {
  const names = [["alt-mic", "a"], ["microphone-alt", "b"], ["microphone", "c"], ["headset-microphone", "d"],
    ["mic", "e"], ["micro-chip", "f"], ["mixer", "g"]];
  const find = (q) => plain(ctx.DLZMOD_iconFind(names, q)).map((n) => n[0]);
  assert.deepStrictEqual(find("mic"), ["mic", "micro-chip", "microphone", "microphone-alt", "alt-mic", "headset-microphone"]);
  assert.deepStrictEqual(find("microphone"), ["microphone", "microphone-alt", "headset-microphone"]);
  assert.deepStrictEqual(find("Microphone Alt"), ["microphone-alt"], "case and spaces: every word must fit");
  assert.deepStrictEqual(find("microphone-alt"), ["microphone-alt"], "a hyphen is a space");
  assert.deepStrictEqual(find("phone alt"), ["microphone-alt"], "a word anywhere in the name");
  assert.deepStrictEqual(find("zzz"), []);
  assert.deepStrictEqual(find("  "), names.map((n) => n[0]), "nothing typed: every icon, as they came");
  assert.deepStrictEqual(find(undefined), names.map((n) => n[0]));
  assert.deepStrictEqual(find(null), names.map((n) => n[0]));
  assert.strictEqual(ctx.DLZMOD_iconRank("microphone", ["microphone"]), 0);
  assert.strictEqual(ctx.DLZMOD_iconRank("microphone-alt", ["micro"]), 1);
  assert.strictEqual(ctx.DLZMOD_iconRank("alt-microphone", ["micro"]), 2);
  assert.strictEqual(ctx.DLZMOD_iconRank("alt-microphone", ["crop"]), 3);
  assert.strictEqual(ctx.DLZMOD_iconRank("alt-microphone", ["crop", "zz"]), -1);
});
test("channel icons: the search popup shows every icon first, the field names the search, Cancel closes it", () => {
  rig();
  ctx.DLZMOD_setIconNames({ names: NAMES });
  const p = ctx.DLZMOD_iconSearch("i.1.", "");
  assert.strictEqual(searchPopup(), p);
  assert.strictEqual(p.found.length, NAMES.length);
  assert.strictEqual(p.field.text, "Tap to search by name");
  assert.ok(p.w <= 1024 && p.h <= 600, "fits the 1024 x 600 screen");
  // searching again replaces the open one
  const p2 = ctx.DLZMOD_iconSearch("i.1.", "headset");
  assert.strictEqual(p.closed, true);
  assert.strictEqual(searchPopup(), p2);
  assert.strictEqual(p2.field.text, "Search: headset");
  assert.deepStrictEqual(plain(p2.found.map((n) => n[0])), ["headset"]);
  ui.buttons.find((b) => b.parent === p2 && b.text === "Cancel").onPress();
  assert.strictEqual(p2.closed, true);
  assert.strictEqual(searchPopup(), null, "closed: nothing open");
  // a popup that goes by a tap outside does not clear a newer one
  const p3 = ctx.DLZMOD_iconSearch("i.1.", "");
  const p4 = ctx.DLZMOD_iconSearch("i.1.", "x");
  p3.onDestroy();
  assert.strictEqual(searchPopup(), p4);
  p4.close();
});
test("channel icons: names that arrive while the search is open fill it", () => {
  rig();
  const p = ctx.DLZMOD_iconSearch("i.0.", "head");
  assert.deepStrictEqual(plain(p.found), []);
  const t = sheet();
  ctx.DLZMOD_iconSearchPaint(p, t);
  assert.ok(t.texts.some((x) => x[0] === "Loading the icon names…"), "waiting for the server");
  ctx.DLZMOD_setIconNames({ names: [], why: "The icon names could not be read." });
  const t2 = sheet();
  ctx.DLZMOD_iconSearchPaint(p, t2);
  assert.ok(t2.texts.some((x) => x[0] === "The icon names could not be read."), "the server's why");
  ctx.DLZMOD_setIconNames({ names: NAMES });
  assert.deepStrictEqual(plain(p.found.map((n) => n[0])), ["headphones", "headset"]);
  p.close();
});
test("channel icons: a tap on an icon sets the channel's icon key and closes the search", () => {
  rig({ "i.0.icon": "" });
  ctx.DLZMOD_setIconNames({ names: NAMES });
  const p = ctx.DLZMOD_iconSearch("i.0.", "microphone");
  const g = p.grid;
  // microphone, microphone-alt, microphone-stand: the first cell's middle
  g.ondown(29, 29);
  g.onup(29, 29);
  assert.deepStrictEqual(ui.sets, [["i.0.icon", ""]]);
  assert.strictEqual(p.closed, true);
  // a tap between two cells, and past the last icon, set nothing
  const q = ctx.DLZMOD_iconSearch("i.0.", "microphone");
  ui.sets.length = 0;
  q.grid.ondown(62, 29);
  q.grid.onup(62, 29);
  q.grid.ondown(29 + 66 * 5, 29);
  q.grid.onup(29 + 66 * 5, 29);
  q.grid.onup(29, 29);   // an up without a down
  assert.deepStrictEqual(ui.sets, []);
  assert.strictEqual(q.closed, undefined);
  q.close();
});
// Mackie's picker as the tests see it: what it was opened with; the selected strip (both put back
// after each test: other tests use SELECTED)
const STOCK_SELECTED = ctx.SELECTED;
const pickerDone = () => {
  ctx.SELECTED = STOCK_SELECTED;
  delete ctx.PopupIconColor;
};
const pickerRig = (prefix) => {
  const opened = [];
  ctx.PopupIconColor = function (domain, p) {
    opened.push([domain, p.strip.name, p.prefix]);
  };
  ctx.SELECTED = () => ({ name: "strip of " + prefix, prefix: prefix });
  return opened;
};
test("channel icons: Cancel and a chosen icon go back to the picker, opened as Mackie's button opens it", async () => {
  rig({ "i.3.icon": "" });
  const opened = pickerRig("i.3.");
  ctx.DLZMOD_setIconNames({ names: NAMES });
  const picker = { prefix: "i.3.", getDomain: () => "domain", close() {} };
  ctx.DLZMOD_iconMoreOpen(picker);
  ui.buttons.find((b) => b.parent === searchPopup() && b.text === "Cancel").onPress();
  assert.strictEqual(searchPopup(), null);
  assert.deepStrictEqual(opened, [["domain", "strip of i.3.", "i.3."]], "Cancel: the picker again, in the same turn");
  ctx.DLZMOD_iconMoreOpen(picker);
  await tick(5);
  const p = searchPopup();
  p.grid.ondown(29, 29);
  p.grid.onup(29, 29);
  assert.strictEqual(p.closed, true);
  await tick(5);
  assert.strictEqual(opened.length, 2, "a chosen icon: the picker again, showing it");
  assert.deepStrictEqual(ui.sets.at(-1), ["i.3.icon", NAMES[0] && String.fromCodePoint(NAMES[0][1])]);
  // a search opened without a picker behind it (no way back) just closes
  const q = ctx.DLZMOD_iconSearch("i.3.", "");
  q.leave();
  await tick(5);
  assert.strictEqual(opened.length, 2);
  // another channel selected while the search was open: no picker for the wrong channel
  ctx.DLZMOD_iconMoreOpen(picker);
  await tick(5);
  ctx.SELECTED = () => ({ name: "other", prefix: "i.4." });
  searchPopup().leave();
  await tick(5);
  ctx.SELECTED = () => null;
  ctx.DLZMOD_iconReopen(picker)();
  await tick(5);
  assert.strictEqual(opened.length, 2);
  pickerDone();
});
test("channel icons: a picker that cannot open again is logged, not thrown", async () => {
  rig();
  pickerRig("i.0.");
  ctx.PopupIconColor = function () {
    throw new Error("gone");
  };
  const errs = [], err = ctx.console.error;
  ctx.console.error = (...a) => errs.push(a.join(" "));
  try {
    ctx.DLZMOD_iconReopen({ prefix: "i.0.", getDomain: () => "d" })();
    await tick(5);
  } finally {
    ctx.console.error = err;
    pickerDone();
  }
  assert.ok(errs.some((e) => e.includes("icon picker") && e.includes("gone")), errs.join("|"));
});
test("channel icons: which icon a touch is on, by row, gaps and the end of the list", () => {
  const at = (x, y, row, count) => ctx.DLZMOD_iconCellAt(x, y, row, count);
  assert.strictEqual(at(0, 0, 0, 100), 0);
  assert.strictEqual(at(57, 57, 0, 100), 0);
  assert.strictEqual(at(58, 10, 0, 100), -1, "the gap between two icons");
  assert.strictEqual(at(10, 58, 0, 100), -1);
  assert.strictEqual(at(66, 0, 0, 100), 1);
  assert.strictEqual(at(10, 66, 0, 100), 11);
  assert.strictEqual(at(10, 66, 3, 100), 44, "scrolled by 3 rows");
  assert.strictEqual(at(10, 66 * 3, 0, 100), 33);
  assert.strictEqual(at(10, 66 * 4, 0, 100), -1, "below the 4 rows");
  assert.strictEqual(at(66 * 11, 0, 0, 100), -1, "right of the 11 columns");
  assert.strictEqual(at(-1, 0, 0, 100), -1);
  assert.strictEqual(at(10, -1, 0, 100), -1);
  assert.strictEqual(at(10, 0, 0, 0), -1, "an empty list");
  assert.strictEqual(at(66 * 3, 0, 0, 3), -1, "past the last icon");
  assert.strictEqual(ctx.DLZMOD_iconRows(0), 0);
  assert.strictEqual(ctx.DLZMOD_iconRows(11), 1);
  assert.strictEqual(ctx.DLZMOD_iconRows(12), 2);
  assert.strictEqual(ctx.DLZMOD_iconMaxRow(44), 0);
  assert.strictEqual(ctx.DLZMOD_iconMaxRow(45), 1);
});
test("channel icons: a drag scrolls the grid by rows, the wheel by one, neither past the ends; a drag does not pick", () => {
  rig({});
  const many = [];
  for (let i = 0; i < 100; i++) many.push(["icon-" + String(i).padStart(3, "0"), 0xf000 + i]);
  ctx.DLZMOD_setIconNames({ names: many });
  const p = ctx.DLZMOD_iconSearch("i.0.", "");
  const g = p.grid;
  assert.strictEqual(DLZMOD_rows(p), 10, "100 icons in 10 rows");
  // the finger moves up 2 rows: later rows come into view
  g.ondown(30, 200);
  g.onmove(30, 205);
  assert.strictEqual(p.row, 0, "a small move is not a drag");
  g.onmove(30, 200 - 132);
  assert.strictEqual(p.row, 2);
  g.onmove(30, 200 - 66 * 40);
  assert.strictEqual(p.row, 6, "the last row at the bottom: 10 rows, 4 shown");
  g.onmove(30, 200 + 66 * 40);
  assert.strictEqual(p.row, 0);
  g.onup(30, 200);
  assert.deepStrictEqual(ui.sets, [], "the end of a drag picks nothing");
  g.onmove(30, 10);   // a move without a touch before it
  assert.strictEqual(p.row, 0);
  // the wheel down (a negative delta, as Mackie's lists take it) scrolls down, up scrolls back
  g.onwheel(0, 0, -120);
  g.onwheel(0, 0, -120);
  assert.strictEqual(p.row, 2);
  g.onwheel(0, 0, 120);
  assert.strictEqual(p.row, 1);
  for (let i = 0; i < 20; i++) g.onwheel(0, 0, -120);
  assert.strictEqual(p.row, 6);
  const before = p.updates;
  g.onwheel(0, 0, -120);
  assert.strictEqual(p.updates, before, "at the end: no repaint");
  // a tap after scrolling picks the icon in view
  g.ondown(30, 30);
  g.onup(30, 30);
  assert.deepStrictEqual(ui.sets, [["i.0.icon", String.fromCharCode(0xf000 + 66)]]);
  function DLZMOD_rows(pp) {
    return ctx.DLZMOD_iconRows(pp.found.length);
  }
});
test("channel icons: the field opens Mackie's keyboard with the search so far; its answer searches again", async () => {
  rig();
  const kbd = keyboard();
  ctx.DLZMOD_setIconNames({ names: NAMES });
  const p = ctx.DLZMOD_iconSearch("i.2.", "head");
  p.field.onPress();
  assert.strictEqual(p.closed, true, "the keyboard has the screen to itself");
  assert.strictEqual(kbd.maxInput, 40);
  assert.strictEqual(ui.inputs.length, 1);
  assert.strictEqual(ui.inputs[0].text, "head", "the field starts with the last search");
  assert.deepStrictEqual(ui.titles.at(-1), "Search the icons by name, for example microphone");
  ui.inputs[0].accept("  microphone ");
  await tick(5);
  assert.strictEqual(searchPopup().query, "microphone");
  assert.strictEqual(searchPopup().prefix, "i.2.");
  assert.deepStrictEqual(plain(searchPopup().found.map((n) => n[0])), ["microphone", "microphone-alt", "microphone-stand"]);
  searchPopup().field.onPress();
  ui.inputs[1].accept(undefined);
  await tick(5);
  assert.strictEqual(searchPopup().query, "", "no text: every icon");
  // a cancelled or closed keyboard brings the search back as it was, with its way back to the picker
  const back = () => {};
  ctx.DLZMOD_iconSearch("i.2.", "drum", back).field.onPress();
  ui.inputs[2].cancel();
  await tick(5);
  assert.deepStrictEqual([searchPopup().query, searchPopup().prefix, searchPopup().back], ["drum", "i.2.", back]);
  searchPopup().field.onPress();
  ui.inputs[3].other();
  await tick(5);
  assert.strictEqual(searchPopup().query, "drum");
  // an answer, then the keyboard's close after it: one search, not two
  const before = ui.windows.length;
  searchPopup().field.onPress();
  ui.inputs[4].accept("guitar");
  ui.inputs[4].cancel();
  await tick(5);
  assert.strictEqual(ui.windows.length, before + 1);
  assert.strictEqual(searchPopup().query, "guitar");
  searchPopup().close();
});
test("channel icons: the search paints the title, the hint with the Font Awesome link, the icons and a scroll bar", () => {
  rig({ "i.0.icon": "" });
  const many = NAMES.slice();
  for (let i = 0; i < 100; i++) many.push(["icon-" + i, 0xf200 + i]);
  ctx.DLZMOD_setIconNames({ names: many });
  const p = ctx.DLZMOD_iconSearch("i.0.", "");
  const t = sheet();
  ctx.DLZMOD_iconSearchPaint(p, t);
  const texts = t.texts.map((x) => x[0]);
  assert.ok(texts.includes("More icons"));
  assert.ok(texts.includes("Browse the icons at fontawesome.com/v5/search (version 5, Regular)"));
  assert.ok(texts.includes("107 icons"));
  assert.strictEqual(texts.filter((x) => x.length === 1).length, 44, "4 rows of 11");
  const marked = t.rects.filter((r) => r[0] === "main" && r[3] === 58);
  assert.strictEqual(marked.length, 1, "the channel's own icon is marked");
  assert.strictEqual(t.rects.filter((r) => r[0] === "main" && r[3] === 6).length, 1, "a scroll thumb");
  // all inside the popup
  for (const r of t.rects) assert.ok(r[1] + r[3] <= p.w + 1 && r[2] + (r[4] || 0) <= p.h + 1, JSON.stringify(r));
  // nothing found, and one icon
  const q = ctx.DLZMOD_iconSearch("i.0.", "zzzz");
  const t2 = sheet();
  ctx.DLZMOD_iconSearchPaint(q, t2);
  assert.ok(t2.texts.some((x) => x[0] === "No icon with that name"));
  const r = ctx.DLZMOD_iconSearch("i.0.", "headphones");
  const t3 = sheet();
  ctx.DLZMOD_iconSearchPaint(r, t3);
  assert.ok(t3.texts.some((x) => x[0] === "1 icon"));
  assert.strictEqual(t3.rects.filter((x) => x[3] === 6).length, 0, "no scroll bar for one row");
  r.close();
});
test("channel icons: the key is set the way the picker's own buttons set it", () => {
  rig();
  ctx.DLZMOD_iconPick("p.1.", "");
  assert.deepStrictEqual(ui.sets, [["p.1.icon", ""]]);
});
