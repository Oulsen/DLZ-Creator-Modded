// Tests for text and rows that scroll inside a popup (dlzmod-scroll.js).
const assert = require("assert");
const { ctx, test, reset, plain, textsOf, scrolling, withGlobals } = require("./harness");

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

// Mackie's Scroller as far as an area uses it: it measures the target's own field while a finger is down, and after
// it moves on by half as much with each tick. In fn: run(n) lets n ticks pass, timers holds the running ones, clock.ms
// is the time. fails: the step that throws, or "new"
const gliding = (fn, fails = "") => {
  const timers = new Map(), clock = { ms: 1e6 };
  let ids = 0;
  const may = (step) => {
    if (step === fails) throw new Error("not as expected");
  };
  class Scroller {
    constructor(target) {
      may("new");
      Object.assign(this, { target, trackParamName: "", setFunc: null, maxPosFunc: null, scaleFactor: 0, ticker: null });
    }
    every(step) {
      clearInterval(this.ticker);
      this.ticker = setInterval(step);
    }
    velStart() {
      let last = this.target[this.trackParamName];
      this.speed = 0;
      this.every(() => {
        this.speed = this.target[this.trackParamName] - last;
        last += this.speed;
      });
      may("velStart");
    }
    velRelease() {
      may("velRelease");
      let pos = this.target[this.trackParamName];
      this.every(() => {
        const to = pos + this.speed;
        pos = Math.max(0, Math.min(to, this.maxPosFunc()));
        this.speed = this.speed / 2 | 0;
        if (!this.speed || pos !== to) clearInterval(this.ticker);
        this.setFunc(pos);
      });
    }
    stop() {
      clearInterval(this.ticker);
      may("stop");
    }
  }
  const setInterval = (step) => timers.set(++ids, step) && ids, clearInterval = (id) => timers.delete(id);
  const run = (n) => {
    for (let i = 0; i < n; i++) {
      clock.ms += 33;
      for (const step of [...timers.values()]) step();
    }
  };
  reset();
  withGlobals({ Scroller, setInterval, clearInterval, Date: { now: () => clock.ms } }, () => fn({ run, timers, clock }));
};
// twenty rows of 40 px in 100 px, open: the rows that were tapped
const rowArea = (parent = popup()) => {
  const open = [];
  const a = scrolling(ctx.DLZMOD_scrollArea(parent, { anchors: [0, 0], size: [320, 100], tap: (i) => open.push(i),
    content: () => Array.from({ length: 20 }, () => ({ h: 40, paint() {} })) }));
  a.view();
  return Object.assign(a, { open });
};
// the finger goes px up (down: negative) in 3 steps, and is lifted while it moves
const flick = (a, px, run) => {
  a.ondown(10, 50);
  for (let i = 1; i <= 3; i++) {
    a.onmove(10, 50 - px * i / 3);
    run(1);
  }
  a.onup(10, 50 - px);
};

test("scroll: after the finger it glides on, slows down and stops, one repaint a step, then none and no timer", () =>
  gliding(({ run, timers }) => {
    const a = rowArea();
    flick(a, 60, run);
    assert.deepStrictEqual([a.at, a.updates], [60, 3], "with the finger");
    const steps = [];
    while (timers.size) {
      const at = a.at;
      run(1);
      steps.push(a.at - at);
    }
    assert.deepStrictEqual(steps, [20, 10, 5, 2, 1]);
    assert.strictEqual(a.updates, 3 + steps.length);
    run(50);
    assert.deepStrictEqual([a.at, a.updates, plain(a.open)], [98, 8, []]);
  }));

test("scroll: a finger that rests before it is lifted leaves no glide", () => gliding(({ run, timers }) => {
  const a = rowArea();
  a.ondown(10, 50);
  a.onmove(10, 20);
  run(3);
  a.onup(10, 20);
  run(3);
  assert.deepStrictEqual([a.at, a.updates, timers.size], [30, 1, 0]);
}));

test("scroll: a touch that stops a glide opens no row, also just after its last step; a tap at rest does", () =>
  gliding(({ run, timers, clock }) => {
    const a = rowArea(), tap = (shake = 0) => {
      a.ondown(10, 50);
      if (shake) a.onmove(10, 50 + shake);
      run(1);
      a.onup(10, 50 + shake);
    };
    flick(a, 60, run);
    run(1);
    assert.strictEqual(a.at, 80);
    tap();
    assert.deepStrictEqual([a.at, plain(a.open), timers.size], [80, [], 1], "it stops");
    run(5);
    assert.deepStrictEqual([a.at, timers.size], [80, 0], "and stays");
    flick(a, 60, run);
    run(20);
    clock.ms += 1000;
    flick(a, 60, run);
    while (timers.size) run(1);
    const end = a.at;
    tap();
    assert.deepStrictEqual(plain(a.open), [], "the screen still showed it moving");
    clock.ms -= 5000;   // the clock is set
    tap();
    assert.deepStrictEqual(plain(a.open), [(end + 50) / 40 | 0]);
    const drawn = a.updates;
    clock.ms += 10000;
    tap(8);
    run(5);
    assert.deepStrictEqual([a.open.length, a.updates, timers.size], [2, drawn + 1, 0], "a finger never keeps quite still");
  }));

test("scroll: a glide ends at the top and at the bottom", () => gliding(({ run, timers }) => {
  const a = rowArea(), end = 20 * 40 - 100;
  a.scrollTo(end - 70);
  flick(a, 60, run);
  run(1);
  assert.deepStrictEqual([a.at, timers.size], [end, 0]);
  a.scrollTo(70);
  flick(a, -60, run);
  run(1);
  assert.deepStrictEqual([a.at, timers.size], [0, 0]);
}));

test("scroll: no timer outlives a popup that closes or hides, with the finger down or in a glide", () => {
  const gone = { "onDestroy": (a) => a.destroy(), "onHide": (a) => a.onHide() };
  for (const [how, end] of Object.entries(gone)) {
    gliding(({ run, timers }) => {
      for (const glides of [false, true]) {
        const parent = popup(), a = rowArea(parent);
        if (glides) flick(a, 60, run);
        else a.ondown(10, 50);
        assert.strictEqual(timers.size, 1);
        const drawn = a.updates;
        end(a);
        assert.strictEqual(timers.size, 0, how);
        parent.open = false;
        a.onmove(10, 0);
        a.onup(10, 0);
        run(5);
        assert.deepStrictEqual([a.updates, timers.size, plain(a.open)], [drawn, 0, []], how);
      }
    });
  }
  // gone from the screen without a word to the area
  gliding(({ run, timers }) => {
    const parent = popup(), a = rowArea(parent);
    flick(a, 60, run);
    parent.open = false;
    run(1);
    assert.deepStrictEqual([a.at, timers.size], [60, 0]);
    parent.open = true;
    a.ondown(10, 50);
    a.onmove(10, 0);
    parent.open = false;
    a.onup(10, 0);
    assert.strictEqual(timers.size, 0, "lifted after it closed");
  });
});

test("scroll: what fits does not glide; the wheel ends a glide and moves as ever", () =>
  gliding(({ run, timers }) => {
    const small = textArea("one line");
    small.view();
    flick(small, 60, run);
    run(1);
    assert.deepStrictEqual([small.at, small.updates, timers.size], [0, 0, 0]);
    const a = rowArea();
    flick(a, 60, run);
    a.onwheel(10, 10, -100);
    assert.deepStrictEqual([a.at, timers.size], [100, 0]);
  }));

test("scroll: without Mackie's Scroller, or with one that fails, it stops with the finger and rows still open", () => {
  for (const fails of ["new", "velStart", "velRelease", "stop", "missing"]) {
    gliding(({ run, timers }) => {
      if (fails === "missing") delete ctx.Scroller;
      const a = rowArea();
      flick(a, 60, run);
      run(5);
      if (fails === "stop") a.onwheel(10, 10, 100);
      else assert.deepStrictEqual([a.at, timers.size], [60, 0], fails);
      a.scrollTo(80);
      a.ondown(10, 30);
      a.onup(10, 30);
      a.destroy();
      assert.deepStrictEqual([timers.size, a.scroller], [0, null], fails);
      if (fails !== "stop") assert.deepStrictEqual(plain(a.open), [2], fails);
    }, fails);
  }
});
