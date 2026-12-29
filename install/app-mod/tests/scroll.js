// Tests for text and rows that scroll inside a popup (dlzmod-scroll.js).
const assert = require("assert");
const { ctx, test, reset, plain, textsOf, scrolling } = require("./harness");

const LINE = 26;
// a popup that can close, with an area in it 400 px wide and 5 lines high
const popup = () => ({ widgets: [], bgColor: "bgPopup", open: true, globalVisible() {
  return this.open;
} });
const textArea = (text, parent = popup()) =>
  scrolling(ctx.DLZMOD_scrollText(parent, { anchors: [32, 70], size: [400, 5 * LINE] }, text));
const lines = (n) => Array.from({ length: n }, (_, i) => "line " + i).join("\n");
const bars = (t) => t.rects.filter((r) => r[3] === 6).map((r) => ({ color: r[0], x: r[1], y: r[2], h: r[4] }));

test("scroll: a drag moves the text with the finger, by pixels, and only a move draws it again", () => {
  reset();
  const a = textArea(lines(20));
  assert.deepStrictEqual(textsOf(a.view()), ["line 0", "line 1", "line 2", "line 3", "line 4"]);
  assert.strictEqual(a.cropped, true, "Mackie's paint clips it to its area");
  a.onmove(10, 20);
  assert.strictEqual(a.at, 0, "no finger down: nothing moves");
  a.ondown(10, 100);
  a.onmove(10, 90);
  assert.strictEqual(a.at, 10, "the finger 10 px up: 10 px further");
  const t = a.view();
  assert.deepStrictEqual(textsOf(t), ["line 0", "line 1", "line 2", "line 3", "line 4", "line 5"],
    "the lines cut at the top and the bottom are both drawn, no other");
  assert.strictEqual(t.texts[0][2], LINE / 2 - 10);
  a.onmove(60, 90);
  assert.strictEqual(a.updates, 1, "a move to the side draws nothing");
  a.onmove(10, 95);
  assert.strictEqual(a.at, 5, "and back down");
  a.onup(10, 95);
  a.onmove(10, 0);
  assert.deepStrictEqual([a.at, a.updates], [5, 2], "the finger is up: it stays");
  a.ondown(10, 50);
  assert.strictEqual(a.at, 5, "a new touch does not jump");
  a.onup(10, 50);
  assert.strictEqual(a.updates, 2, "a tap draws nothing");
});

test("scroll: it stops at both ends, by drag and by wheel", () => {
  reset();
  const a = textArea(lines(20)), end = 15 * LINE;
  a.view();
  a.ondown(10, 100);
  a.onmove(10, 500);
  assert.deepStrictEqual([a.at, a.updates], [0, 0], "not above the first line");
  a.onmove(10, -5000);
  assert.strictEqual(a.at, end, "the last line at the bottom");
  assert.deepStrictEqual(textsOf(a.view()), ["line 15", "line 16", "line 17", "line 18", "line 19"]);
  a.onup(10, -5000);
  a.onwheel(10, 10, -100);
  assert.strictEqual(a.at, end);
  a.onwheel(10, 10, 100);
  assert.strictEqual(a.at, end - 40, "Mackie's delta is positive for up");
  a.onwheel(10, 10, -100);
  assert.strictEqual(a.at, end);
  for (let i = 0; i < 30; i++) a.onwheel(10, 10, 100);
  assert.strictEqual(a.at, 0);
});

test("scroll: the bar shows where it is; all in view: no bar, and nothing moves", () => {
  reset();
  const a = textArea(lines(20));
  const [track, thumb] = bars(a.view());
  assert.deepStrictEqual(track, { color: "buttonBg", x: 394, y: 0, h: 130 });
  assert.deepStrictEqual(thumb, { color: "main", x: 394, y: 0, h: 32 }, "5 of 20 lines: a quarter");
  a.scrollTo(1e6);
  assert.strictEqual(bars(a.view())[1].y, 130 - 32, "at the end it touches the bottom");
  const long = textArea(lines(2000));
  assert.strictEqual(bars(long.view())[1].h, 24, "never too small to see");
  long.scrollTo(1e6);
  assert.strictEqual(bars(long.view())[1].y, 130 - 24);
  for (const text of ["", "one line", lines(5)]) {
    const s = textArea(text);
    assert.deepStrictEqual(bars(s.view()), [], JSON.stringify(text));
    s.ondown(10, 100);
    s.onmove(10, 0);
    s.onup(10, 0);
    s.onwheel(10, 10, -100);
    assert.deepStrictEqual([s.at, s.updates], [0, 0]);
  }
});

test("scroll: a popup that closes under the finger ends the drag", () => {
  reset();
  const parent = popup(), a = textArea(lines(20), parent);
  a.view();
  a.ondown(10, 100);
  a.onmove(10, 90);
  parent.open = false;
  a.onmove(10, 50);
  assert.deepStrictEqual([a.at, a.updates], [10, 1], "gone from the screen: Mackie still sends the moves");
  parent.open = true;
  a.destroy();
  a.onmove(10, 50);
  a.onup(10, 50);
  assert.deepStrictEqual([a.at, a.updates], [10, 1]);
});

test("scroll: a word longer than a line is cut, no line is wider than the room beside the bar", () => {
  reset();
  const address = "https://example.org/" + "a".repeat(120);
  const a = textArea("See " + address + " for more");
  const got = textsOf(a.view());
  assert.ok(got.every((l) => l.length * 8 <= 400 - 20), got.join("|"));
  assert.strictEqual(got[0], "See");
  assert.strictEqual(got.slice(1).join(" "), address.match(/.{1,47}/g).join(" ") + " for more", "nothing is lost");
  ctx.$ENV = { isNode: true };
  try {
    const cut = plain(ctx.DLZMOD_wrap({}, "x".repeat(25) + " y", "f", 100));
    assert.deepStrictEqual(cut, ["x".repeat(10), "x".repeat(10), "xxxxx y"], "on the mixer by length");
  } finally {
    delete ctx.$ENV;
  }
  const narrow = ctx.DLZMOD_wrap({ measureText: () => ({ width: 1e9 }) }, "abc", "f", 100);
  assert.deepStrictEqual(plain(narrow), ["a", "b", "c"], "a width that never fits still ends");
});

test("scroll: drawn rows of any height, asked for once, only the ones in view painted", () => {
  reset();
  let asked = 0;
  const painted = [], row = (name, h) => ({ h, paint: (t, y, w) => painted.push([name, y, w]) });
  const a = scrolling(ctx.DLZMOD_scrollArea(popup(), { anchors: [0, 0], size: [320, 100], content: (t, w) => {
    asked++;
    assert.strictEqual(w, 300);
    return [row("head", 44), row("a", 40), row("b", 40), row("c", 40)];
  } }));
  a.view();
  assert.deepStrictEqual(painted.splice(0), [["head", 0, 300], ["a", 44, 300], ["b", 84, 300]]);
  a.scrollTo(1e6);
  assert.strictEqual(a.at, 64);
  a.view();
  assert.deepStrictEqual(painted, [["a", -20, 300], ["b", 20, 300], ["c", 60, 300]]);
  assert.strictEqual(asked, 1);
});
