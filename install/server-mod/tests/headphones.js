// Tests for dlzmod-server-headphones.js: the USB pair of each headphone's computer send
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { ctx, plain, test, tick, INSTALL } = require("./harness");

const key = (hp) => `a.${hp}.dlzmodUsb`;
const state = (pairs) => Object.fromEntries(pairs.map((p, hp) => [key(hp), p]));
// a hub as la() runs it: the message through the swap, then stored; got: what the sender is sent back
function hub(pairs, lite) {
  const data = state(pairs), got = [];
  const conn = { send: (m) => got.push(plain(m)) };
  return { data, got, pairs: () => pairs.map((_, hp) => data[key(hp)]), say(msg) {
    ctx.DLZMOD_hpUsbSwap(msg, conn, (k) => data[k], lite);
    Object.assign(data, msg);
    return plain(msg);
  } };
}
const unique = (l) => l.every((p) => Number.isInteger(p) && p >= 0 && p <= 3) && new Set(l).size === l.length;

test("headphone USB channels: a pair another headphone has swaps the two, in one message (#418)", async () => {
  const h = hub([0, 1], true);
  assert.deepStrictEqual(h.say({ [key(1)]: 0 }), { [key(1)]: 0, [key(0)]: 1 });
  await tick(5);
  assert.deepStrictEqual(h.got, [{ [key(0)]: 1 }], "the sender hears of the other one");
  assert.deepStrictEqual(h.say({ [key(1)]: 3 }), { [key(1)]: 3 }, "a free pair: nobody else moves");
  assert.deepStrictEqual(h.say({ [key(0)]: 3 }), { [key(0)]: 3, [key(1)]: 1 });
  const full = hub([0, 1, 2, 3], false);
  full.say({ [key(3)]: 0 });
  assert.deepStrictEqual(full.pairs(), [3, 1, 2, 0], "full-size: only the two");
});

test("headphone USB channels: an invalid value changes nothing, other keys are left alone (#418)", async () => {
  for (const bad of [4, -1, 1.5, "0", null, true, NaN, [0], {}]) {
    const h = hub([1, 0], true);
    h.say({ [key(0)]: bad });
    assert.deepStrictEqual(h.pairs(), [1, 0], String(bad));
    await tick(2);
    assert.deepStrictEqual(h.got, [{ [key(0)]: 1 }], "the sender put right");
  }
  const h = hub([1, 0], true);
  assert.deepStrictEqual(h.say({ "a.0.send2usb": 1 }), { "a.0.send2usb": 1 });
  assert.deepStrictEqual(h.say({ [key(0)]: 1 }), { [key(0)]: 1 }, "its own pair again");
  await tick(2);
  assert.deepStrictEqual(h.got, []);
  for (const msg of [null, undefined, "x", 3]) ctx.DLZMOD_hpUsbSwap(msg, null, () => 0, true);
});

test("headphone USB channels: no run of choices ends with two headphones on one pair (#418)", () => {
  for (const n of [2, 4]) {
    const h = hub([0, 1, 2, 3].slice(0, n), n === 2);
    for (let i = 0; i < 400; i++) {
      const msg = { [key(i % n)]: (i * 7 + (i >> 2)) % 5 };
      if (i % 3 === 0) msg[key((i + 1) % n)] = (i * 3) % 4;
      h.say(msg);
      assert.ok(unique(h.pairs()), n + ": " + h.pairs());
    }
  }
});

test("headphone USB channels: a snapshot or settings file brings its pairs, one from before keeps the owner's (#418)", () => {
  const load = (snap, now, lite) => {
    ctx.DLZMOD_hpUsbSnap(snap, (k) => state(now)[k], lite);
    return plain(snap);
  };
  assert.deepStrictEqual(load({ "a.0.send2usb": 1 }, [1, 0], true), { "a.0.send2usb": 1 }, "nothing added");
  assert.deepStrictEqual(load(state([3, 0]), [0, 1], true), state([3, 0]));
  assert.deepStrictEqual(load(state([1, 1]), [0, 1], true), state([1, 0]), "double: the first keeps it");
  assert.deepStrictEqual(load({ [key(1)]: 0 }, [0, 1], true), state([1, 0]), "one missing: the file's counts first");
  assert.deepStrictEqual(load(state(["x", 9]), [2, 0], true), state([2, 0]), "invalid: the pairs of now");
  assert.deepStrictEqual(load(state([2, 2, null, 2]), [0, 1, 2, 3], false), state([2, 1, 0, 3]));
});

test("headphone USB channels: the saved state is put right at a start, and the start never fails on it (#418)", () => {
  const start = (data, lite) => {
    ctx.DLZMOD_hpUsbStart(data, lite);
    return plain(data);
  };
  assert.deepStrictEqual(start(state([3, 1]), true), state([3, 1]), "a valid choice is kept");
  assert.deepStrictEqual(start({}, false), state([0, 1, 2, 3]), "none: the defaults");
  assert.deepStrictEqual(start(state([1, 1]), true), state([1, 0]));
  assert.deepStrictEqual(start(state([null, 0, "3", 0]), false), state([1, 0, 2, 3]));
  const error = ctx.console.error, said = [];
  ctx.console.error = (...a) => said.push(a.join(" "));
  try {
    ctx.DLZMOD_hpUsbStart(null, true);
    ctx.DLZMOD_hpUsbSwap({ [key(0)]: 1 }, null, () => {
      throw new Error("no state");
    }, true);
  } finally {
    ctx.console.error = error;
  }
  assert.strictEqual(said.length, 2, "logged: " + said);
});

test("headphone USB channels: patch.py runs them for a message, a snapshot and the start, headphone N on pair N at first (#418)", () => {
  const src = fs.readFileSync(path.join(INSTALL, "patch.py"), "utf8");
  for (const hook of ["DLZMOD_hpUsbSwap(e,t);for(const[a,i]of Object.entries(e))",
    "DLZMOD_hpUsbSnap(t);for(const[e,a]of Object.entries(t))", "Object.assign(dt,a),DLZMOD_hpUsbStart(dt),dt.version=e",
    't[i+"dlzmodUsb"]=e}for(let e=0;e<chConfig.fx', 'e[a+"dlzmodUsb"]=t}for(let t=0;t<s.fx', 'e[a+"dlzmodUsb"]=t}for(let t=0;t<n.fx']) {
    assert.strictEqual(src.split(hook).length, 2, hook);
  }
});
