// Tests for the clock and the time zone on Network / Time (dlzmod-time.js).
const assert = require("assert");
const vm = require("vm");
const { ctx, test, reset, settings, settingsPage, onScreen, canvasLog, textsOf, ui, enabled, plain, GREY, YELLOW, rowsOf } = require("./harness");

// Time (#9): the time zone, kept by the server (DLZMOD_TIME)
const REAL_INTL = vm.runInContext("Intl", ctx);
// a browser that says its zone is z (undefined: one without Intl)
const browserZone = (z) => {
  ctx.Intl = z === undefined ? undefined : { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: z }) }) };
};
// the open list or picker's button with the computer's own, undefined without one
const own = () => ui.windows.at(-1).own;
const saidIn = (popup) => {
  const t = canvasLog();
  popup.paint(t);
  return textsOf(t);
};
test("Time: the zone, its offset and the time there; in a browser the list offers its own zone, on the mixer not", () => {
  reset();
  settings();
  const pg = onScreen("network");
  try {
    ctx.DLZMOD_setTimeState({ zone: "Europe/Amsterdam", offset: "UTC+01:00", time: "14:05" });
    assert.ok(pg.network.updates > 0, "a new status repaints the tab");
    const t = canvasLog();
    pg.network.clock.paint(t);
    assert.ok(textsOf(t).includes("Europe / Amsterdam, UTC+01:00"), textsOf(t).join("|"));
    assert.strictEqual(ctx.DLZMOD_zoneName("America/Argentina/Buenos_Aires"), "America / Argentina / Buenos Aires");
    const n = ui.windows.length;
    pg.network.clock.change.onPress();
    assert.strictEqual(ui.windows.length, n + 1, "Change... opens the list");
    const follows = () => {
      const c = canvasLog();
      ui.windows.at(-1).paint(c);
      return textsOf(c).includes("Recording times follow it,\nsummer time too");
    };
    assert.deepStrictEqual([own(), follows()], [undefined, true], "on the mixer: no computer of its own");
    ui.windows.at(-1).close();
    ctx.EXTERNAL = true;
    const web = settingsPage("network").network;
    const list = (zone) => {
      browserZone(zone);
      web.clock.change.onPress();
      ui.cmds.length = 0;
      return ui.windows.at(-1);
    };
    const w = list("Europe/London");
    assert.strictEqual(own().text, "Use This Computer's Zone");
    assert.deepStrictEqual([enabled(own()), follows()], [true, false], "the button is where the mixer has a line");
    assert.ok(saidIn(w).includes("Europe / London"), "which zone it sets");
    own().onPress();
    assert.ok(w.closed);
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_TIME", { op: "set", zone: "Europe/London" }]]);
    list("Europe/Amsterdam");
    assert.strictEqual(enabled(own()), false, "already that zone");
    ui.windows.at(-1).close();
    list(undefined);
    assert.strictEqual(enabled(own()), false, "a browser that does not say");
    assert.ok(saidIn(ui.windows.at(-1)).includes("Not known here"));
    own().onPress();
    assert.deepStrictEqual(ui.cmds, [], "nothing sent without a zone");
  } finally {
    ctx.app = undefined;
    ctx.EXTERNAL = false;
    ctx.Intl = REAL_INTL;
  }
});
test("Time: the outcome of a change in a Time popup", () => {
  reset();
  ctx.DLZMOD_timeResult({ ok: true, text: "Time zone: Europe/Amsterdam" });
  ctx.DLZMOD_timeResult({ ok: false, text: "Unknown time zone" });
  assert.deepStrictEqual(ui.popups.map((p) => [p.text, p.opts.title, p.opts.textColor]),
    [["Time zone: Europe/Amsterdam", "Time", "green"], ["Unknown time zone", "Time", "red2"]]);
});
// Clock (#13): the date and time and where they came from, set by hand or from a browser
const CLOCK = { zone: "Europe/Amsterdam", offset: "UTC+01:00", time: "23:58",
  local: { y: 2026, mo: 1, d: 31, h: 23, mi: 58, date: "Sat 31 Jan 2026" }, clock: "" };
test("Clock card: where the time came from; Set Clock..., with the computer's time in it, only without internet", () => {
  reset();
  settings();
  const c = onScreen("network").network.clock;
  try {
    assert.strictEqual(enabled(c.set), false, "no status yet");
    assert.deepStrictEqual(plain(ctx.DLZMOD_clockSourceText({})), ["", ""]);
    const text = (clock) => {
      ctx.DLZMOD_setTimeState(Object.assign({}, CLOCK, { clock: clock }));
      return [plain(ctx.DLZMOD_clockSourceText(ctx.DLZMOD_timeState())), enabled(c.set)];
    };
    assert.deepStrictEqual(text(""), [["Not checked since the start\n(no internet)", YELLOW], true]);
    assert.deepStrictEqual(text("hand"), [["Set by hand", GREY], true]);
    assert.deepStrictEqual(text("device"), [["From a phone or computer", GREY], true]);
    assert.deepStrictEqual(text("internet"), [["Set from the internet", "green"], false]);
    ctx.DLZMOD_setTimeState(CLOCK);
    c.set.onPress();
    assert.strictEqual(own(), undefined, "on the mixer: no computer of its own");
    ui.windows.at(-1).close();
    ctx.EXTERNAL = true;
    const web = settingsPage("network").network;
    assert.strictEqual(enabled(web.clock.set), true);
    web.clock.set.onPress();
    assert.strictEqual(own().text, "Use This Computer's Time");
    const w = ui.windows.at(-1), now = ctx.DLZMOD_ownTime(CLOCK.zone);
    assert.ok(now && saidIn(w).includes(now), "which time it sets: " + saidIn(w).join("|"));
    const drawn = w.updates;
    ctx.DLZMOD_setTimeState(CLOCK);
    assert.ok(w.updates > drawn, "it goes on with every status");
    ui.cmds.length = 0;
    const before = Date.now();
    own().onPress();
    assert.ok(ui.windows.at(-1).closed);
    assert.strictEqual(ui.cmds.length, 1);
    assert.strictEqual(ui.cmds[0][1].op, "clock");
    assert.ok(ui.cmds[0][1].now >= before && ui.cmds[0][1].now <= Date.now(), "the browser's time now");
    ctx.DLZMOD_setTimeState(Object.assign({}, CLOCK, { clock: "internet" }));
    assert.strictEqual(enabled(web.clock.set), false);
  } finally {
    ctx.app = undefined;
    ctx.EXTERNAL = false;
  }
});
test("Clock picker: the computer's time is shown in the mixer's zone, summer time too; none when it cannot say", () => {
  const at = (zone, iso) => ctx.DLZMOD_ownTime(zone, Date.parse(iso));
  assert.strictEqual(at("Europe/Amsterdam", "2026-07-01T22:05:00Z"), "Thu 2 Jul 2026  00:05");
  assert.strictEqual(at("Europe/Amsterdam", "2026-01-01T08:05:00Z"), "Thu 1 Jan 2026  09:05");
  assert.strictEqual(at("Etc/UTC", "2026-12-30T13:00:00Z"), "Wed 30 Dec 2026  13:00");
  assert.strictEqual(at("No/Zone", "2026-12-30T13:00:00Z"), "");
});
test("Clock picker: steps go round, the year stops at the server's limits, a day past the month's end is its last", () => {
  const f = { y: 2026, mo: 1, d: 31, h: 23, mi: 59 };
  const step = (k, d, from = f) => plain(ctx.DLZMOD_clockStep(from, k, d));
  assert.deepStrictEqual(step("mi", 1), Object.assign({}, f, { mi: 0 }), "no carry into the hour");
  assert.deepStrictEqual(step("h", 1), Object.assign({}, f, { h: 0 }));
  assert.deepStrictEqual(step("d", 1), Object.assign({}, f, { d: 1 }));
  assert.deepStrictEqual(step("mo", -1), Object.assign({}, f, { mo: 12 }));
  assert.deepStrictEqual(step("mo", 1), Object.assign({}, f, { mo: 2, d: 28 }), "31 Jan → Feb: the 28th");
  assert.deepStrictEqual(step("y", -1, { y: 2028, mo: 2, d: 29, h: 0, mi: 0 }), { y: 2027, mo: 2, d: 28, h: 0, mi: 0 });
  assert.deepStrictEqual(step("d", -1, { y: 2028, mo: 2, d: 1, h: 0, mi: 0 }).d, 29, "a leap year");
  assert.strictEqual(step("y", -1, Object.assign({}, f, { y: 2025 })).y, 2025);
  assert.strictEqual(step("y", 1, Object.assign({}, f, { y: 2099 })).y, 2099);
  assert.strictEqual(ctx.DLZMOD_dateText(2026, 10, 28), "Wed 28 Oct 2026");
});
test("Clock picker: a held arrow's repeat stops with the popup, whichever way it ends (#345)", () => {
  reset();
  const fs = ctx.setInterval, fc = ctx.clearInterval, started = [], cleared = [];
  ctx.setInterval = (fn) => started.push(fn) && started.length;
  ctx.clearInterval = (h) => cleared.push(h);
  try {
    ctx.DLZMOD_setTimeState(CLOCK);
    ctx.DLZMOD_clockPicker();
    const w = ui.windows.at(-1);
    const arrow = ui.widgets.find((x) => x.parent === w && x.onhold);
    arrow.onhold();
    assert.strictEqual(started.length, 1);
    cleared.length = 0;
    w.onDestroy();   // a tap outside the popup while the arrow is held
    assert.deepStrictEqual(cleared, [1], "the interval is cleared");
  } finally {
    ctx.setInterval = fs;
    ctx.clearInterval = fc;
  }
});
test("Clock picker: opens at the mixer's time, arrows change it, Set sends it; every way out lets it open again", () => {
  reset();
  ctx.DLZMOD_clockPicker();
  assert.strictEqual(ui.windows.length, 0, "no status yet: nothing to start from");
  ctx.DLZMOD_setTimeState(Object.assign({}, CLOCK, { local: Object.assign({}, CLOCK.local, { y: 2023 }) }));
  ctx.DLZMOD_clockPicker();
  const w = ui.windows[0];
  ctx.DLZMOD_clockPicker();
  assert.strictEqual(ui.windows.length, 1, "already open: not twice");
  assert.deepStrictEqual(plain(w.f), { y: 2025, mo: 1, d: 31, h: 23, mi: 58 }, "a saved time before 2025: from 2025");
  const arrows = ui.widgets.filter((x) => x.parent === w && x.onhold);
  assert.strictEqual(arrows.length, 10, "up and down for day, month, year, hour, minute");
  arrows[0].onPress();   // day up
  arrows[3].onPress();   // month down
  arrows[9].onPress();   // minute down
  assert.deepStrictEqual(plain(w.f), { y: 2025, mo: 12, d: 1, h: 23, mi: 57 });
  ui.cmds.length = 0;
  ui.buttons.find((b) => b.parent === w && b.text === "Set Clock").onPress();
  assert.strictEqual(w.closed, true);
  assert.deepStrictEqual(ui.cmds, [["DLZMOD_TIME", { op: "clock", time: { y: 2025, mo: 12, d: 1, h: 23, mi: 57 } }]]);
  ctx.DLZMOD_clockPicker();
  ui.cmds.length = 0;
  ui.buttons.find((b) => b.parent === ui.windows.at(-1) && b.text === "Cancel").onPress();
  assert.deepStrictEqual(ui.cmds, [], "Cancel sends nothing");
  ctx.DLZMOD_clockPicker();
  ui.windows.at(-1).onDestroy();   // a tap outside the popup
  ctx.DLZMOD_clockPicker();
  assert.strictEqual(ui.windows.length, 4, "a tap outside: opens again");
  ui.windows.at(-1).close();
  reset();
  ctx.DLZMOD_setTimeState(Object.assign({}, CLOCK, { local: Object.assign({}, CLOCK.local, { y: 2024, mo: 2, d: 29 }) }));
  ctx.DLZMOD_clockPicker();
  assert.deepStrictEqual(plain(ui.windows[0].f), { y: 2025, mo: 2, d: 28, h: 23, mi: 58 },
    "29 Feb of a saved 2024: 28 Feb 2025, a date the server takes");
  ui.windows[0].close();
});
test("Clock: the screen's frame timer does not stop when the clock is set back (patch.py)", () => {
  // Mackie's timer (app.js, node only): wait 17 ms minus the time since the last frame
  const wait = (now, last) => Math.max(0, 17 - (now - last));
  const D = vm.runInContext("Date", ctx), realNow = D.now;
  let mono = 5000;
  ctx.performance = { timeOrigin: 1e12, now: () => mono };
  try {
    const last = ctx.DLZMOD_frameNow();
    assert.strictEqual(last, 1e12 + 5000);
    D.now = () => realNow() - 91000;   // chrony steps the clock back 91 s
    mono += 10;
    assert.strictEqual(wait(ctx.DLZMOD_frameNow(), last), 7, "the next frame as planned");
    assert.ok(wait(D.now(), realNow()) > 90000, "by the wall clock it waited 91 s [device]");
  } finally {
    D.now = realNow;
    delete ctx.performance;
  }
  const before = Date.now();
  assert.ok(ctx.DLZMOD_frameNow() >= before, "no performance clock: Date.now()");
});
test("Clock: a browser gives its time at every connect, the mixer's own screen does not", () => {
  reset();
  const env = ctx.$ENV, before = Date.now();
  try {
    ctx.$ENV = { isNode: true };
    ctx.DLZMOD_connected();
    assert.deepStrictEqual(ui.cmds, []);
    // Mackie's order: the first connect's INIT is answered before EXTERNAL is set
    ctx.$ENV = { isNode: false };
    ctx.EXTERNAL = false;
    ctx.DLZMOD_connected();
    assert.strictEqual(ui.cmds.length, 1, "the first connect");
    assert.strictEqual(ui.cmds[0][1].op, "sync");
    assert.ok(ui.cmds[0][1].now >= before && ui.cmds[0][1].now <= Date.now());
    ctx.EXTERNAL = true;
    ctx.DLZMOD_connected();
    assert.strictEqual(ui.cmds.length, 2, "a reconnect");
  } finally {
    ctx.$ENV = env;
    ctx.EXTERNAL = false;
  }
});
test("Zone list: sorted by offset, every zone once, UTC on its own; plain cities, no region names", () => {
  const zones = plain(ctx.DLZMOD_zoneList());
  const minutes = (o) => o === "UTC" ? 0 : (o[3] === "-" ? -1 : 1) * (+o.slice(4, 6) * 60 + +o.slice(7, 9));
  assert.ok(zones.length >= 35 && zones.length <= 45, zones.length + " rows");
  zones.forEach((z, i) => {
    assert.match(z.offset, /^UTC([+-]\d\d:\d\d)?$/, z.zone);
    assert.match(z.zone, /^[A-Za-z_]+(\/[A-Za-z_]+){1,2}$/, z.zone);
    assert.ok(!/[\/_]/.test(z.cities), z.cities);
    if (i) assert.ok(minutes(z.offset) >= minutes(zones[i - 1].offset), z.zone + " after " + zones[i - 1].zone);
  });
  assert.strictEqual(new Set(zones.map((z) => z.zone)).size, zones.length, "every zone once");
  assert.deepStrictEqual(zones.filter((z) => z.offset === "UTC").map((z) => z.zone), ["Etc/UTC"]);
  assert.ok(zones.some((z) => z.zone === "Europe/Amsterdam"));
});
test("Zone list: pages of 14, opened on the zone set; a row sets it; < and >; every way out lets it open again", () => {
  reset();
  const all = plain(ctx.DLZMOD_zoneList());
  const pages = Math.ceil(all.length / 14);
  ctx.DLZMOD_setTimeState({ zone: "Europe/Amsterdam", offset: "UTC+01:00", time: "14:05" });
  ctx.DLZMOD_zonePicker();
  const w = ui.windows[0];
  ctx.DLZMOD_zonePicker();
  assert.strictEqual(ui.windows.length, 1, "already open: not twice");
  const at = all.findIndex((z) => z.zone === "Europe/Amsterdam");
  assert.strictEqual(w.page, at / 14 | 0, "opens on the zone set");
  const rows = rowsOf(w);
  assert.strictEqual(rows.length, 14);
  const [prev, next] = ["<", ">"].map((t) => ui.buttons.find((b) => b.parent === w && b.text === t));
  w.show(0);
  prev.getState();
  next.getState();
  assert.deepStrictEqual([prev.enabled, next.enabled], [false, true]);
  assert.deepStrictEqual(plain(w.items()), all.slice(0, 14));
  next.onPress();
  assert.deepStrictEqual(plain(w.items()), all.slice(14, 28));
  w.show(99);
  assert.strictEqual(w.page, pages - 1, "not past the last page");
  next.getState();
  assert.strictEqual(next.enabled, false);
  const last = all.slice((pages - 1) * 14);
  if (last.length < 14) {
    rows[13].onup();
    assert.strictEqual(w.closed, undefined, "an empty place: nothing");
  }
  ui.cmds.length = 0;
  rows[last.length - 1].onup();
  assert.strictEqual(w.closed, true, "a row closes the list");
  assert.deepStrictEqual(ui.cmds, [["DLZMOD_TIME", { op: "set", zone: all.at(-1).zone }]]);
  ctx.DLZMOD_setTimeState({ zone: "Europe/Berlin", offset: "UTC+01:00", time: "14:05" });
  ctx.DLZMOD_zonePicker();
  assert.strictEqual(ui.windows.at(-1).page, 0, "a zone not in the list (set from a browser): the first page");
  ui.windows.at(-1).onDestroy();   // a tap outside the popup destroys it without close()
  ctx.DLZMOD_zonePicker();
  assert.strictEqual(ui.windows.length, 3, "a tap outside: opens again");
  ui.windows.at(-1).close();
});
