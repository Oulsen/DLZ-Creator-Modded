// Tests for Pair a Device (dlzmod-paircode.js): what its popup asks the server, when the code or the PIN shows.
const assert = require("assert");
const { test, reset, settings, onScreen, ctx, enabled, ui, plain, canvasLog, textsOf, fakeTimers } = require("./harness");

const KEY = "AbCdEfGhIjKlMnOpQrStUv";
const PAIR = { on: true, pin: "482915", own: false, devices: 1, wait: 0, stopped: false, pairings: 3, code: false,
  ips: ["192.168.1.42", "10.0.0.7"] };
const answer = (more, key) => ctx.DLZMOD_setNetState(Object.assign({ only: "pair", pair: { ...PAIR, ...more } }, key && { key }));
const shows = () => ui.cmds.filter((c) => c[1].op === "pairCode").map((c) => c[1].show);
const seen = () => {
  const t = canvasLog();
  ctx.DLZMOD_pairCodeUi.popup.paint(t);
  return { words: textsOf(t), code: t.rects.some((r) => r[0] === "#ffffff"), texts: t.texts };
};
// the popup opened, its status in; fn gets it
const withPopup = (fn) => {
  reset();
  settings();
  const timers = fakeTimers();
  try {
    answer({});
    ctx.DLZMOD_pairCodePopup();
    fn(ui.windows[0], timers);
  } finally {
    timers.restore();
    reset();
  }
};

const LINK = "http://192.168.1.42/dlzmod-pair#" + KEY;
const labels = (popup) => ["again", "other", "devices"].map((n) => (popup[n].getState(), popup[n].text));

test("Pair a Device: Remote's button opens it, only while Remote Control is on; it asks for a code; one at a time", () => {
  reset();
  settings();
  const from = onScreen("network").network.pair.pairDevice;
  try {
    for (const pair of [undefined, { ...PAIR, on: false }]) {
      ctx.DLZMOD_setNetState({ pair });
      assert.strictEqual(enabled(from), false);
    }
    ctx.DLZMOD_setNetState({ pair: PAIR });
    assert.strictEqual(enabled(from), true);
    from.onPress();
    from.onPress();
    assert.strictEqual(ui.windows.length, 1);
    assert.deepStrictEqual(shows(), [true]);
  } finally {
    reset();
  }
});
test("Pair a Device: the code alone, large, with what to do; the key only inside the code", () => withPopup((popup) => {
  assert.ok(!seen().code, "not before the server made a key");
  answer({ code: true }, KEY);
  const s = seen();
  assert.ok(s.code && s.words.includes("Pair a Device") && s.words.includes("Scan the code with your phone's camera."));
  assert.ok(!s.words.some((w) => /482|915|•|PIN/.test(w)), "no PIN beside the code");
  assert.ok(!s.words.some((w) => w.includes(KEY)));
  assert.deepStrictEqual(plain(ctx.DLZMOD_pairCodeUi.rows), plain(ctx.DLZMOD_qrRows(LINK)));
  assert.ok(!JSON.stringify(ctx.DLZMOD_netState()).includes(KEY), "not kept with the status");
  assert.deepStrictEqual(labels(popup), ["New Code", "Use a PIN Instead", "Paired Devices"]);
}));
test("Pair a Device: Use a PIN Instead ends the code, then shows the address and the PIN for 30 s; back makes a new code", () =>
  withPopup((popup, timers) => {
    answer({ code: true }, KEY);
    popup.other.onPress();
    assert.deepStrictEqual(shows(), [true, false], "the server ends the code");
    let s = seen();
    assert.ok(!s.code && s.words.includes("482 915"));
    assert.ok(s.words.includes("192.168.1.42") && s.words.includes("or 10.0.0.7"));
    answer({ code: true }, KEY);
    assert.ok(!seen().code, "a late answer shows no code beside the PIN");
    assert.deepStrictEqual(labels(popup), ["Hide PIN", "Scan a Code Instead", "Paired Devices"]);
    const timer = timers.timeouts.at(-1);
    assert.strictEqual(timer.ms, 30000);
    timer.fn();
    s = seen();
    assert.ok(s.words.includes("••• •••") && !s.words.some((w) => /482|915/.test(w)));
    popup.again.onPress();
    assert.ok(seen().words.includes("482 915"), "Show PIN");
    const id = timers.timeouts.length;
    popup.other.onPress();
    assert.ok(timers.cleared.includes(id), "no clock left");
    assert.deepStrictEqual(shows(), [true, false, true]);
    assert.ok(!seen().words.some((w) => /482|915/.test(w)), "the PIN goes before the code comes");
    answer({ code: true }, KEY);
    assert.ok(seen().code);
  }));
test("Pair a Device: after a pairing code or PIN goes and it says Paired; a code whose time is over says so", () => withPopup((popup) => {
  answer({ code: true }, KEY);
  answer({ code: true });
  assert.ok(seen().code, "still waiting");
  answer({ code: false, pairings: 4, devices: 2, pin: "111222" });
  let s = seen();
  assert.ok(!s.code && s.words.includes("Paired"));
  assert.ok(labels(popup).includes("Pair a Device"), "the next one");
  popup.again.onPress();
  assert.ok(labels(popup).includes("New Code"));
  answer({ code: true, pairings: 4 }, KEY);
  assert.ok(seen().code, "the next device");
  answer({ code: false, pairings: 4 });
  s = seen();
  assert.ok(!s.code && !s.words.includes("Paired") && s.words.includes("This code has ended"));
  popup.other.onPress();
  answer({ pairings: 4 });
  assert.ok(seen().words.includes("482 915"), "nobody paired yet");
  answer({ pairings: 5, pin: "333444" });
  s = seen();
  assert.ok(s.words.includes("Paired") && !s.words.some((w) => /333|482/.test(w)), "not the next PIN by itself");
}));
test("Pair a Device: any way out ends the code; while open it says so every 2 s, but not asleep", () => withPopup((popup, timers) => {
  const polls = () => ui.cmds.filter((c) => c[1].op === "status" && c[1].only === "pair" && c[1].code === true).length;
  const [poll] = timers.intervals;
  assert.strictEqual(poll.ms, 2000);
  poll.fn();
  assert.strictEqual(polls(), 1);
  settings({ "dlzmod.sleep": 1 });
  poll.fn();
  assert.strictEqual(polls(), 1, "asleep: the server ends the code");
  answer({ code: true }, KEY);
  popup.onDestroy();   // a tap outside: without close()
  assert.deepStrictEqual(shows(), [true, false]);
  assert.strictEqual(ctx.DLZMOD_pairCodeUi.popup, null);
  answer({ code: true }, KEY);
  assert.strictEqual(ctx.DLZMOD_pairCodeUi.key, "", "an answer after it closed");
}));
test("Pair a Device: Paired Devices takes its place and ends the code; the page then asks for this part alone", () => withPopup((popup, timers) => {
  const pg = onScreen("network");
  const asked = () => {
    ui.cmds.length = 0;
    ctx.DLZMOD_pagePoll(pg);
    return plain(ui.cmds[0]);
  };
  assert.deepStrictEqual(asked(), ["DLZMOD_NET", { op: "status", only: "pair" }]);
  answer({ code: true }, KEY);
  timers.timeouts.length = 0;
  popup.devices.onPress();
  assert.ok(popup.closed);
  assert.deepStrictEqual(shows(), [false]);
  timers.flush();
  assert.ok(ctx.DLZMOD_devicesUi.popup);
}));
test("Pair a Device: no code without a network, and one by itself once there is one; nothing works with Remote Control off", () => {
  reset();
  settings();
  try {
    answer({ ips: [] });
    ctx.DLZMOD_pairCodePopup();
    const popup = ui.windows[0], on = () => ["again", "other", "devices"].map((n) => enabled(popup[n]));
    assert.deepStrictEqual(shows(), []);
    assert.ok(seen().words.includes("The mixer is not on a network"));
    assert.deepStrictEqual(on(), [false, true, true]);
    answer({});
    assert.deepStrictEqual(shows(), [true]);
    answer({ on: false });
    assert.ok(seen().words.includes("Remote Control is off"));
    assert.deepStrictEqual(on(), [false, false, false]);
  } finally {
    reset();
  }
});
test("Pair a Device: 16 devices paired: in red, beside the code and the PIN; closing says that it closed", () => withPopup((popup) => {
  const full = "16 devices are paired. Forget one first.";
  answer({ full: true, wait: 40 }, KEY);
  assert.strictEqual(seen().texts.find((t) => t[0] === full)[3].color, "red2");
  popup.other.onPress();
  assert.ok(seen().words.includes(full));
  assert.strictEqual(ui.cmds.at(-1)[1].closed, undefined, "still open");
  answer({ full: false });
  assert.ok(!seen().words.includes(full));
  popup.close();
  assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "pairCode", show: false, closed: true }]);
}));
test("Pair a Device: without a network the PIN can still be seen and changed, the address follows once there is one", () => {
  reset();
  settings();
  const none = ["The mixer is not on a network", "Connect a network cable or Wi-Fi first"];
  try {
    answer({ ips: [] });
    for (const open of [() => ctx.DLZMOD_pairCodePopup(true), () => {
      ctx.DLZMOD_pairCodePopup();
      ctx.DLZMOD_pairCodeUi.popup.other.onPress();
    }]) {
      answer({ ips: [], own: true });
      open();
      const popup = ctx.DLZMOD_pairCodeUi.popup, works = (n) => popup[n].visible !== false && enabled(popup[n]);
      assert.deepStrictEqual(["again", "random", "ownPin", "other", "devices"].map(works), [true, true, true, false, true]);
      const { words } = seen();
      assert.ok(words.includes("482 915") && none.every((w) => words.includes(w)), words.join());
      answer({ own: true });
      assert.ok(seen().words.includes("192.168.1.42") && !seen().words.includes(none[0]));
      assert.deepStrictEqual(shows(), [], "no code beside the PIN");
      popup.close();
      ui.cmds.length = 0;
    }
  } finally {
    reset();
  }
});
test("Pair a Device: too many wrong PINs in red; Show PIN lets pairing go on; drawn again only for a change", () => withPopup((popup) => {
  const resumes = () => ui.cmds.filter((c) => c[1].op === "pairShow").length;
  answer({ wait: 30 });
  assert.strictEqual(seen().texts.find((x) => x[0] === "Too many wrong PINs: wait 30 s")[3].color, "red2");
  popup.other.onPress();
  assert.strictEqual(resumes(), 0);
  popup.again.onPress();
  answer({ stopped: true });
  assert.ok(seen().words.includes("Too many wrong PINs: tap Show PIN"));
  popup.again.onPress();
  assert.strictEqual(resumes(), 1);
  popup.other.onPress();
  answer({ stopped: true });
  assert.ok(seen().words.includes("Too many wrong PINs: tap New Code"));
  const n = popup.updates;
  answer({ stopped: true });
  assert.strictEqual(popup.updates, n);
}));
test("Pair a Device: what changes the PIN is there only beside the PIN; opened for the PIN no code is asked for", () =>
  withPopup((popup) => {
    const seenPin = () => [popup.random.visible, popup.ownPin.visible];
    assert.deepStrictEqual(seenPin(), [false, false]);
    popup.other.onPress();
    assert.deepStrictEqual(seenPin(), [true, true]);
    popup.other.onPress();
    assert.deepStrictEqual(seenPin(), [false, false]);
    popup.close();
    ui.cmds.length = 0;
    ctx.DLZMOD_pairCodePopup(true);
    assert.deepStrictEqual(shows(), []);
    assert.ok(seen().words.includes("482 915"));
    assert.strictEqual(ctx.DLZMOD_pairCodeUi.popup.random.visible, true);
  }));

// a browser of a paired device, as the server answers it (DLZMOD_deviceStatus)
const other = (more) => ctx.DLZMOD_setNetState({ unknown: true, remote: true, mayPair: true,
  pair: { on: true, ips: ["192.168.1.42"], pairings: 0, code: false }, ...more });
test("Pair a Device in a browser that may: the code alone, without PIN or devices; asked for also while the mixer sleeps", () => {
  reset();
  settings({ "dlzmod.sleep": 1 });
  ctx.EXTERNAL = true;
  const timers = fakeTimers();
  try {
    other();
    ctx.DLZMOD_pairCodePopup();
    const popup = ui.windows[0];
    enabled(popup.again);
    assert.deepStrictEqual(ui.buttons.filter((b) => b.parent === popup).map((b) => b.text).sort(), ["Close", "New Code"]);
    assert.deepStrictEqual([seen().words[0], seen().words.includes("Web Browser")], ["Pair a Device", false], "it does only that");
    assert.deepStrictEqual(shows(), [true]);
    timers.intervals[0].fn();
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "status", only: "pair", code: true }]);
    const here = { on: true, ips: ["192.168.1.42"], pairings: 2, code: true };
    other({ key: KEY, pair: here });
    assert.deepStrictEqual(plain(ctx.DLZMOD_pairCodeUi.rows), plain(ctx.DLZMOD_qrRows(LINK)));
    assert.ok(!seen().words.some((w) => /PIN|192|local/.test(w)));
    other({ pair: { ...here, pairings: 3, code: false } });
    assert.ok(seen().words.includes("Paired"));
  } finally {
    timers.restore();
    reset();
  }
});
test("Pair a Device in a browser: why there is no code, until the next one; the right taken away ends it", () => {
  reset();
  settings();
  ctx.EXTERNAL = true;
  const timers = fakeTimers();
  try {
    other();
    ctx.DLZMOD_pairCodePopup();
    other({ refused: "Another device is being paired.\nTry again in a moment." });
    for (let i = 0; i < 2; i++) {
      const w = seen().words;
      assert.ok(w.includes("Another device is being paired.") && w.includes("Try again in a moment."), "poll " + i);
      other();   // the popup's poll: nothing new
    }
    ui.windows[0].again.onPress();
    assert.ok(!seen().words.includes("Another device is being paired."));
    other({ key: KEY, pair: { on: true, ips: ["192.168.1.42"], pairings: 0, code: true } });
    assert.ok(seen().code);
    ctx.DLZMOD_setNetState({ unknown: true, remote: true });
    const s = seen();
    assert.ok(!s.code && s.words.includes("This device may not pair others"));
    assert.strictEqual(enabled(ui.windows[0].again), false);
  } finally {
    timers.restore();
    reset();
  }
});
