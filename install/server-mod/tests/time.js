// Tests for dlzmod-server-time.js: time zone, clock, the date in recording names
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { test, ctx, plain, remoteTo, sendTo, clockReset, clockRun, paired, CLOCK_FILE, NAME } = require("./harness");
const { DLZMOD_recName: recName } = ctx;

// Time zone (#9): a zoneinfo folder of its own, never this PC's /etc
const tzIn = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dlztz-"));
  const zi = path.join(d, "zoneinfo");
  for (const z of ["Europe/Amsterdam", "Europe/London", "America/Argentina/Buenos_Aires", "Etc/UTC"]) {
    fs.mkdirSync(path.dirname(path.join(zi, z)), { recursive: true });
    fs.writeFileSync(path.join(zi, z), "TZif2 and the rest");
  }
  // zoneinfo's other trees and special files: real tzdata files too
  for (const z of ["right/Europe/Amsterdam", "posix/Europe/Amsterdam", "Factory", "posixrules"]) {
    fs.mkdirSync(path.dirname(path.join(zi, z)), { recursive: true });
    fs.writeFileSync(path.join(zi, z), "TZif2 and the rest");
  }
  fs.writeFileSync(path.join(zi, "notazone"), "plain text");
  fs.mkdirSync(path.join(d, "etc"));
  const links = [];
  // the link as a file with its target (symlinks need rights on Windows); readlink reads it back
  const opts = { zoneinfo: zi, localtime: path.join(d, "etc", "localtime"), timezone: path.join(d, "etc", "timezone"),
    link: (target, file) => links.push([target, file]) };
  return { d, zi, opts, links };
};
const tzRun = (ok = true) => {
  const calls = [];
  const run = async (file, args) => {
    // (the status asks chronyc whether the clock is in sync, #13)
    if (file !== "/usr/bin/chronyc") calls.push([file].concat(args));
    return { ok: ok, out: "", err: ok ? "" : "settimeofday() failed" };
  };
  return { run, calls };
};
const timeOf = (sent, cmd) => sent.filter((m) => m.cmd === cmd).map((m) => m.data);

test("time zone: only names the mixer has, as Region/City, never outside zoneinfo", () => {
  const t = tzIn();
  const valid = (z) => ctx.DLZMOD_tzValid(z, ctx.DLZMOD_tzPaths(t.opts));
  assert.ok(valid("Europe/Amsterdam") && valid("America/Argentina/Buenos_Aires") && valid("Etc/UTC"));
  for (const z of ["Europe/Paris", "", "Europe", "notazone", "../zoneinfo/Europe/Amsterdam", "Europe/../Europe/London",
    "/Europe/London", "Europe/London/", "Europe\\London", "Europe/London\0", 42, null, "a/b/c/d",
    "right/Europe/Amsterdam", "posix/Europe/Amsterdam", "Factory", "posixrules"]) {
    assert.strictEqual(valid(z), false, JSON.stringify(z));
  }
});
test("time zone: the one set is the link's, else /etc/timezone's, else UTC (stock)", () => {
  const t = tzIn();
  const cur = () => ctx.DLZMOD_tzCurrent(ctx.DLZMOD_tzPaths(t.opts));
  assert.strictEqual(cur(), "Etc/UTC", "neither");
  fs.writeFileSync(t.opts.timezone, "Europe/London\n");
  assert.strictEqual(cur(), "Europe/London");
  fs.writeFileSync(t.opts.timezone, "Mars/Olympus\n");
  assert.strictEqual(cur(), "Etc/UTC", "a name the mixer does not have");
  if (process.platform !== "win32") {
    fs.symlinkSync(t.zi + "/Europe/Amsterdam", t.opts.localtime);
    assert.strictEqual(cur(), "Europe/Amsterdam", "the link wins");
  }
});
test("time zone: the offset and the time there", () => {
  const winter = new Date("2026-01-15T12:00:00Z"), summer = new Date("2026-07-15T12:00:00Z");
  assert.deepStrictEqual(plain(ctx.DLZMOD_tzInfo("Europe/Amsterdam", winter)), { offset: "UTC+01:00", time: "13:00" });
  assert.deepStrictEqual(plain(ctx.DLZMOD_tzInfo("Europe/Amsterdam", summer)), { offset: "UTC+02:00", time: "14:00" });
  assert.deepStrictEqual(plain(ctx.DLZMOD_tzInfo("Etc/UTC", winter)), { offset: "UTC", time: "12:00" });
  assert.deepStrictEqual(plain(ctx.DLZMOD_tzInfo("America/Argentina/Buenos_Aires", winter)),
    { offset: "UTC-03:00", time: "09:00" });
  assert.deepStrictEqual(plain(ctx.DLZMOD_tzInfo("Mars/Olympus", winter)), { offset: "", time: "" });
});
test("time zone: the status for everyone; a change from the screen or a paired device only", async () => {
  const t = tzIn();
  const r = tzRun();
  const s1 = [];
  await ctx.DLZMOD_time({ op: "status" }, remoteTo(s1), Object.assign({ run: r.run }, t.opts));
  assert.strictEqual(timeOf(s1, "DLZMOD_TIME_STATE")[0].zone, "Etc/UTC");
  await ctx.DLZMOD_time({ op: "set", zone: "Europe/Amsterdam" }, remoteTo(s1), Object.assign({ run: r.run }, t.opts));
  assert.strictEqual(timeOf(s1, "DLZMOD_TIME_RESULT")[0].ok, false, "an unpaired device");
  assert.deepStrictEqual([t.links, r.calls, fs.existsSync(t.opts.timezone)], [[], [], false], "nothing changed");
  for (const send of [sendTo([]), Object.assign(() => {}, { dlzmodPaired: true })]) {
    t.links.length = 0;
    r.calls.length = 0;
    await ctx.DLZMOD_time({ op: "set", zone: "Europe/Amsterdam" }, send, Object.assign({ run: r.run }, t.opts));
    assert.deepStrictEqual(plain(t.links), [[t.zi + "/Europe/Amsterdam", t.opts.localtime]]);
    assert.strictEqual(fs.readFileSync(t.opts.timezone, "utf8"), "Europe/Amsterdam\n");
    assert.deepStrictEqual(r.calls, [["/sbin/hwclock", "--systz", "--utc"]], "the kernel's offset, nothing else");
  }
});
test("time zone: a change says what it did; an unknown zone changes nothing; a failing hwclock: within a minute", async () => {
  const t = tzIn();
  const r = tzRun();
  const s1 = [];
  await ctx.DLZMOD_time({ op: "set", zone: "Europe/London" }, sendTo(s1), Object.assign({ run: r.run }, t.opts));
  assert.deepStrictEqual(timeOf(s1, "DLZMOD_TIME_RESULT"), [{ ok: true, text: "Time zone: Europe/London" }]);
  assert.strictEqual(timeOf(s1, "DLZMOD_TIME_STATE")[0].zone, "Europe/London", "the new status after it");
  const s2 = [];
  t.links.length = 0;
  for (const zone of ["Mars/Olympus", "../../etc/passwd", "notazone", undefined]) {
    await ctx.DLZMOD_time({ op: "set", zone: zone }, sendTo(s2), Object.assign({ run: r.run }, t.opts));
  }
  assert.ok(timeOf(s2, "DLZMOD_TIME_RESULT").every((x) => !x.ok && x.text === "Unknown time zone"));
  assert.deepStrictEqual(t.links, []);
  assert.strictEqual(fs.readFileSync(t.opts.timezone, "utf8"), "Europe/London\n");
  const s3 = [];
  const bad = tzRun(false);
  await ctx.DLZMOD_time({ op: "set", zone: "America/Argentina/Buenos_Aires" }, sendTo(s3),
    Object.assign({ run: bad.run }, t.opts));
  assert.deepStrictEqual(timeOf(s3, "DLZMOD_TIME_RESULT"),
    [{ ok: true, text: "Time zone: America/Argentina/Buenos Aires\nRecording times follow it within a minute." }]);
  const s4 = [];
  await ctx.DLZMOD_time({ op: "reboot" }, sendTo(s4), Object.assign({ run: r.run }, t.opts));
  assert.deepStrictEqual(timeOf(s4, "DLZMOD_TIME_RESULT"), [{ ok: false, text: "Unknown time action" }]);
});
if (process.platform !== "win32") {
  test("time zone: /etc/localtime becomes a link into zoneinfo, swapped in whole", () => {
    const t = tzIn();
    fs.writeFileSync(t.opts.localtime + ".dlzmod-new", "left from a power cut");
    fs.writeFileSync(t.opts.localtime, "stock's file");
    ctx.DLZMOD_tzLink(t.zi + "/Europe/Amsterdam", t.opts.localtime);
    assert.strictEqual(fs.readlinkSync(t.opts.localtime), t.zi + "/Europe/Amsterdam");
    assert.ok(!fs.existsSync(t.opts.localtime + ".dlzmod-new"));
  });
}
const NOW = Date.UTC(2026, 0, 31, 22, 58);   // 23:58 in Amsterdam
const clockOpts = (t, r, now = NOW) => Object.assign({ run: r.run, now: () => now }, t.opts);
const amsterdam = () => {
  const t = tzIn();
  fs.writeFileSync(t.opts.timezone, "Europe/Amsterdam\n");
  return t;
};

test("clock: offsets and local times in a zone, both ways, across summer time", () => {
  assert.strictEqual(ctx.DLZMOD_tzOffsetMin("Europe/Amsterdam", Date.UTC(2026, 0, 1)), 60);
  assert.strictEqual(ctx.DLZMOD_tzOffsetMin("Europe/Amsterdam", Date.UTC(2026, 6, 1)), 120);
  assert.strictEqual(ctx.DLZMOD_tzOffsetMin("Asia/Kolkata", Date.UTC(2026, 0, 1)), 330);
  assert.strictEqual(ctx.DLZMOD_tzOffsetMin("America/St_Johns", Date.UTC(2026, 0, 1)), -210);
  assert.strictEqual(ctx.DLZMOD_tzOffsetMin("Etc/UTC", Date.UTC(2026, 0, 1)), 0);
  assert.ok(isNaN(ctx.DLZMOD_tzOffsetMin("Mars/Olympus", 0)));
  assert.deepStrictEqual(plain(ctx.DLZMOD_tzLocal("Europe/Amsterdam", NOW)),
    { y: 2026, mo: 1, d: 31, h: 23, mi: 58, date: "Sat 31 Jan 2026" });
  assert.strictEqual(ctx.DLZMOD_tzLocal("Mars/Olympus", NOW), null);
  const at = (zone, y, mo, d, h, mi) => ctx.DLZMOD_tzEpoch(zone, { y, mo, d, h, mi });
  assert.strictEqual(at("Europe/Amsterdam", 2026, 1, 31, 23, 58), NOW);
  assert.strictEqual(at("Europe/Amsterdam", 2026, 7, 1, 12, 0), Date.UTC(2026, 6, 1, 10, 0), "summer: +2");
  assert.strictEqual(at("America/New_York", 2026, 3, 8, 1, 59), Date.UTC(2026, 2, 8, 6, 59), "just before the change");
  assert.strictEqual(at("America/New_York", 2026, 3, 8, 3, 0), Date.UTC(2026, 2, 8, 7, 0), "just after it");
  assert.strictEqual(at("Europe/Amsterdam", 2026, 3, 29, 2, 30), Date.UTC(2026, 2, 29, 1, 30),
    "a time skipped in spring: an hour later (03:30 summer time)");
  assert.strictEqual(at("Europe/Amsterdam", 2028, 2, 29, 12, 0), Date.UTC(2028, 1, 29, 11, 0), "a leap day");
  for (const f of [[2027, 2, 29, 12, 0], [2026, 13, 1, 0, 0], [2026, 4, 31, 0, 0], [2026, 1, 1, 24, 0],
    [2026, 1, 1, 0, 60], [2024, 12, 31, 23, 59], [2100, 1, 1, 0, 0], [2026.5, 1, 1, 0, 0], ["2026", 1, 1, 0, 0]]) {
    assert.ok(isNaN(at("Europe/Amsterdam", ...f)), JSON.stringify(f));
  }
  assert.ok(isNaN(ctx.DLZMOD_tzEpoch("Europe/Amsterdam", undefined)));
  assert.ok(isNaN(at("Mars/Olympus", 2026, 1, 1, 0, 0)));
});
test("clock: in sync with the internet once chronyc says so, then not asked again; asked at most every 10 s", async () => {
  clockReset();
  const r = clockRun();
  assert.strictEqual(await ctx.DLZMOD_clockSource(r.run), "");
  assert.strictEqual(await ctx.DLZMOD_clockSource(r.run), "", "10 s not over: the last answer");
  assert.strictEqual(r.calls.length, 1);
  assert.deepStrictEqual(r.calls[0], ["/usr/bin/chronyc", "-c", "tracking"]);
  ctx.DLZMOD_clock().asked -= 10000;
  const synced = clockRun({ leap: "Normal" });
  assert.strictEqual(await ctx.DLZMOD_clockSource(synced.run), "internet");
  ctx.DLZMOD_clock().asked -= 10000;
  assert.strictEqual(await ctx.DLZMOD_clockSource(r.run), "internet", "stays so");
  assert.strictEqual(r.calls.length, 1, "and chronyc is not asked again");
  clockReset();
  const broken = async () => ({ ok: false, out: "", err: "506 Cannot talk to daemon" });
  assert.strictEqual(await ctx.DLZMOD_clockSource(broken), "", "no chronyd: not in sync");
  clockReset();
  assert.strictEqual(await ctx.DLZMOD_clockSource(clockRun({ leap: "Insert second" }).run), "internet");
});
test("clock: the status has the date and time in the zone and where they came from", async () => {
  clockReset();
  const t = amsterdam();
  const s = [];
  await ctx.DLZMOD_time({ op: "status" }, remoteTo(s), clockOpts(t, clockRun()));
  assert.deepStrictEqual(timeOf(s, "DLZMOD_TIME_STATE"), [{ zone: "Europe/Amsterdam", offset: "UTC+01:00", time: "23:58",
    local: { y: 2026, mo: 1, d: 31, h: 23, mi: 58, date: "Sat 31 Jan 2026" }, clock: "" }]);
});
test("clock by hand: in the mixer's zone, saved at once; also back; from the screen or a paired device only", async () => {
  const t = amsterdam();
  for (const send of [sendTo, paired]) {
    clockReset();
    const r = clockRun();
    const s = [];
    await ctx.DLZMOD_time({ op: "clock", time: { y: 2025, mo: 7, d: 1, h: 12, mi: 30 } }, send(s), clockOpts(t, r));
    assert.deepStrictEqual(r.sets(), [["/usr/bin/date", "-u", "-s", "@" + Date.UTC(2025, 6, 1, 10, 30) / 1000 + ".000"],
      ["/usr/local/sbin/dlzmod-clock", "save"]], "back half a year, in summer time");
    assert.deepStrictEqual(timeOf(s, "DLZMOD_TIME_RESULT"), [{ ok: true, text: "Clock set: Tue 1 Jul 2025  12:30" }]);
    assert.strictEqual(timeOf(s, "DLZMOD_TIME_STATE")[0].clock, "hand", "the new status after it");
  }
  clockReset();
  const r = clockRun();
  const s = [];
  await ctx.DLZMOD_time({ op: "clock", now: NOW + 3600000 }, remoteTo(s), clockOpts(t, r));
  assert.deepStrictEqual(timeOf(s, "DLZMOD_TIME_RESULT"),
    [{ ok: false, text: "The time can only be changed on the\nmixer's own screen or a paired device." }]);
  assert.deepStrictEqual(r.sets(), [], "an unpaired device: nothing run");
  const s2 = [];
  await ctx.DLZMOD_time({ op: "clock", now: Date.UTC(2026, 9, 28, 14, 35, 8, 250) }, paired(s2), clockOpts(t, r));
  assert.deepStrictEqual(r.sets()[0], ["/usr/bin/date", "-u", "-s", "@" + Date.UTC(2026, 9, 28, 14, 35, 8) / 1000 + ".250"],
    "a browser's own time, to the millisecond");
  assert.deepStrictEqual(timeOf(s2, "DLZMOD_TIME_RESULT"), [{ ok: true, text: "Clock set: Wed 28 Oct 2026  15:35" }]);
});
test("clock by hand: refused with internet, outside the years, for a wrong date; failures say so", async () => {
  const t = amsterdam();
  clockReset();
  const synced = clockRun({ leap: "Normal" });
  const s = [];
  await ctx.DLZMOD_time({ op: "clock", time: { y: 2026, mo: 1, d: 1, h: 0, mi: 0 } }, sendTo(s), clockOpts(t, synced));
  assert.deepStrictEqual(timeOf(s, "DLZMOD_TIME_RESULT"),
    [{ ok: false, text: "The clock is set from the internet:\nit is right and cannot be changed." }]);
  assert.deepStrictEqual(synced.sets(), []);
  clockReset();
  const r = clockRun();
  const s2 = [];
  for (const a of [{ time: { y: 2024, mo: 12, d: 31, h: 23, mi: 59 } }, { time: { y: 2026, mo: 2, d: 30, h: 0, mi: 0 } },
    { now: Date.UTC(2100, 0, 1) }, { now: "soon" }, { now: null }, {}]) {
    await ctx.DLZMOD_time(Object.assign({ op: "clock" }, a), sendTo(s2), clockOpts(t, r));
  }
  assert.ok(timeOf(s2, "DLZMOD_TIME_RESULT").every((x) => !x.ok && x.text === "Not a date the mixer takes (2025 to 2099)"));
  assert.strictEqual(timeOf(s2, "DLZMOD_TIME_RESULT").length, 6);
  assert.deepStrictEqual(r.sets(), []);
  const s3 = [];
  const noDate = clockRun({ date: false });
  await ctx.DLZMOD_time({ op: "clock", now: NOW }, sendTo(s3), clockOpts(t, noDate));
  assert.deepStrictEqual(timeOf(s3, "DLZMOD_TIME_RESULT"), [{ ok: false, text: "The clock could not be set" }]);
  assert.deepStrictEqual(noDate.sets().length, 1, "no save after a failed set");
  assert.strictEqual(ctx.DLZMOD_clock().how, "", "nor a new source");
  const s4 = [];
  await ctx.DLZMOD_time({ op: "clock", now: NOW }, sendTo(s4), clockOpts(t, clockRun({ save: false })));
  assert.deepStrictEqual(timeOf(s4, "DLZMOD_TIME_RESULT"),
    [{ ok: true, text: "Clock set: Sat 31 Jan 2026  23:58\nIt is saved within a minute." }]);
});
test("clock from a browser at connect: paired only, forward only (over 5 s), sane years, not after internet or by hand", async () => {
  const t = amsterdam();
  const sync = async (send, now, r, at = NOW) => {
    const s = [];
    await ctx.DLZMOD_time({ op: "sync", now: now }, send(s), clockOpts(t, r, at));
    assert.deepStrictEqual(s, [], "no answer");
  };
  clockReset();
  const r = clockRun();
  await sync(sendTo, NOW + 3600000, r);
  await sync(remoteTo, NOW + 3600000, r);
  await sync(paired, NOW + 5000, r);
  await sync(paired, NOW - 3600000, r);
  await sync(paired, Date.UTC(2100, 0, 1), r);
  await sync(paired, "later", r);
  assert.deepStrictEqual(r.sets(), [], "the screen, an unpaired device, 5 s, back, 2100, no number: nothing");
  await sync(paired, NOW + 3600000, r);
  assert.deepStrictEqual(r.sets(), [["/usr/bin/date", "-u", "-s", "@" + (NOW + 3600000) / 1000 + ".000"],
    ["/usr/local/sbin/dlzmod-clock", "save"]]);
  assert.strictEqual(ctx.DLZMOD_clock().how, "device");
  await sync(paired, NOW + 7200000, r, NOW + 3600000);
  assert.strictEqual(r.sets().length, 4, "another device further ahead: forward again");
  ctx.DLZMOD_clock().how = "hand";
  await sync(paired, NOW + 9000000, r, NOW + 7200000);
  assert.strictEqual(r.sets().length, 4, "a time set by hand stays");
  clockReset();
  const synced = clockRun({ leap: "Normal" });
  await sync(paired, NOW + 3600000, synced);
  assert.deepStrictEqual(synced.sets(), [], "in sync with the internet");
});

test("clock: a browser's time and a time set by hand meanwhile do not both run (busy while chronyc is asked)", async () => {
  const t = amsterdam();
  clockReset();
  let answer;
  const r = clockRun();
  const slow = async (file, args) => {
    if (file === "/usr/bin/chronyc") await new Promise((res) => (answer = res));
    return r.run(file, args);
  };
  const pending = ctx.DLZMOD_time({ op: "sync", now: NOW + 3600000 }, paired([]), clockOpts(t, { run: slow }));
  const s = [];
  await ctx.DLZMOD_time({ op: "clock", time: { y: 2026, mo: 1, d: 1, h: 0, mi: 0 } }, sendTo(s), clockOpts(t, r));
  assert.deepStrictEqual(timeOf(s, "DLZMOD_TIME_RESULT"),
    [{ ok: false, text: "Still busy with the last change, try again in a moment" }]);
  answer();
  await pending;
  assert.deepStrictEqual(r.sets().map((c) => c[0]), ["/usr/bin/date", "/usr/local/sbin/dlzmod-clock"], "one set, the browser's");
  assert.strictEqual(ctx.DLZMOD_timeRun.busy, false);
  clockReset();
  ctx.DLZMOD_clock().how = "hand";
  await ctx.DLZMOD_time({ op: "sync", now: NOW + 3600000 }, paired([]), clockOpts(t, r));
  assert.strictEqual(ctx.DLZMOD_timeRun.busy, false, "a refused sync lets go too");
});
test("clock: a sync whose date fails is one line in the log and no answer", async () => {
  const t = amsterdam(), sent = [], lines = [], error = ctx.console.error;
  clockReset();
  ctx.console.error = (...a) => lines.push(a.join(" "));
  try {
    await ctx.DLZMOD_time({ op: "sync", now: NOW + 3600000 }, paired(sent), clockOpts(t, clockRun({ date: false })));
  } finally {
    ctx.console.error = error;
  }
  assert.deepStrictEqual(sent, []);
  assert.deepStrictEqual(lines, ["dlzmod: date -s: date: cannot set date"]);
  assert.strictEqual(ctx.DLZMOD_timeRun.busy, false);
  assert.strictEqual(ctx.DLZMOD_clock().how, "");
});
test("clock: hand and device outlast a restart of the mixer software (#208); internet is asked again", async () => {
  const t = amsterdam();
  const restart = () => {
    ctx.DLZMOD_timeRun.clock = null;   // a new server process: only the file is left
    ctx.DLZMOD_timeRun.busy = false;
  };
  clockReset();
  await ctx.DLZMOD_time({ op: "clock", time: { y: 2026, mo: 1, d: 1, h: 0, mi: 0 } }, sendTo([]), clockOpts(t, clockRun()));
  assert.strictEqual(fs.readFileSync(CLOCK_FILE, "utf8"), "hand\n");
  restart();
  const r = clockRun();
  assert.strictEqual(await ctx.DLZMOD_clockSource(r.run), "hand", "by hand, after the restart");
  await ctx.DLZMOD_time({ op: "sync", now: NOW + 3600000 }, paired([]), clockOpts(t, r));
  assert.deepStrictEqual(r.sets(), [], "a browser's time still does not move it");
  ctx.DLZMOD_clock().asked = process.uptime() * 1000;
  assert.strictEqual(await ctx.DLZMOD_recStamp(Object.assign({ on: 1, run: r.run, now: () => NOW }, t.opts)), "2026-01-31_2358", "and the date in names");
  clockReset();
  await ctx.DLZMOD_time({ op: "sync", now: NOW + 3600000 }, paired([]), clockOpts(t, clockRun()));
  restart();
  assert.strictEqual(await ctx.DLZMOD_clockSource(clockRun().run), "device", "a browser's time, after the restart");
  ctx.DLZMOD_clock().asked -= 10000;
  assert.strictEqual(await ctx.DLZMOD_clockSource(clockRun({ leap: "Normal" }).run), "internet");
  restart();
  assert.strictEqual(await ctx.DLZMOD_clockSource(clockRun().run), "device", "internet is not kept: asked again");
  for (const junk of ["internet\n", "", "hand device", "x"]) {
    fs.writeFileSync(CLOCK_FILE, junk);
    restart();
    assert.strictEqual(await ctx.DLZMOD_clockSource(clockRun().run), "", JSON.stringify(junk) + ": not set");
  }
  clockReset();
  assert.strictEqual(await ctx.DLZMOD_clockSource(clockRun().run), "", "no file (a power-off): not set");
  ctx.DLZMOD_clockFile = () => path.join(CLOCK_FILE, "no-such-dir", "f");
  try {
    clockReset();
    const s = [];
    await ctx.DLZMOD_time({ op: "clock", time: { y: 2026, mo: 1, d: 1, h: 0, mi: 0 } }, sendTo(s), clockOpts(t, clockRun()));
    assert.strictEqual(timeOf(s, "DLZMOD_TIME_RESULT")[0].ok, true, "a file that cannot be written: the clock is set all the same");
  } finally {
    ctx.DLZMOD_clockFile = () => CLOCK_FILE;
    clockReset();
  }
});
test("clock by hand: the picker's years are the zone's (1 Jan 2025 00:30 in Amsterdam is 2024 in UTC)", async () => {
  const t = amsterdam();
  clockReset();
  const r = clockRun();
  const s = [];
  await ctx.DLZMOD_time({ op: "clock", time: { y: 2025, mo: 1, d: 1, h: 0, mi: 30 } }, sendTo(s), clockOpts(t, r));
  assert.deepStrictEqual(r.sets()[0], ["/usr/bin/date", "-u", "-s", "@" + Date.UTC(2024, 11, 31, 23, 30) / 1000 + ".000"]);
  assert.strictEqual(timeOf(s, "DLZMOD_TIME_RESULT")[0].ok, true);
});

// #14: date and time in recording names
const stampOpts = (how, o = {}) => {
  clockReset();
  ctx.DLZMOD_clock().how = how;
  ctx.DLZMOD_clock().asked = process.uptime() * 1000;   // chronyc not asked again within 10 s
  return Object.assign({ on: 1, run: clockRun().run, now: () => NOW }, amsterdam().opts, o);
};
// the clock's state and the hub's getDataKey left as found, also after a failed assertion
const stampTest = (name, fn) => test(name, async () => {
  try {
    await fn();
  } finally {
    delete ctx.getDataKey;
    clockReset();
  }
});
stampTest("recording date: in the mixer's zone, only when on and the clock was set this start", async () => {
  for (const how of ["internet", "hand", "device"]) {
    assert.strictEqual(await ctx.DLZMOD_recStamp(stampOpts(how)), "2026-01-31_2358", how);
  }
  assert.strictEqual(await ctx.DLZMOD_recStamp(stampOpts("")), "", "the saved time: no date");
  assert.strictEqual(await ctx.DLZMOD_recStamp(stampOpts("internet", { on: 0 })), "", "off");
  assert.strictEqual(await ctx.DLZMOD_recStamp(stampOpts("hand", { now: () => Date.UTC(2026, 6, 4, 7, 5) })),
    "2026-07-04_0905", "summer time, two digits");
  clockReset();
  assert.strictEqual(await ctx.DLZMOD_recStamp(Object.assign({ on: 1, run: clockRun({ leap: "Normal" }).run,
    now: () => NOW }, amsterdam().opts)), "2026-01-31_2358", "chronyc asked: in sync");
});
stampTest("recording date: off when the setting was never made, from the setting when it was", async () => {
  const o = stampOpts("hand");
  delete o.on;
  assert.strictEqual(await ctx.DLZMOD_recStamp(o), "", "no getDataKey (never set)");
  ctx.getDataKey = (k) => (k === "dlzmod.recDate" ? 1 : undefined);
  assert.strictEqual(await ctx.DLZMOD_recStamp(o), "2026-01-31_2358");
});
// (the upper bound well below chronyc's own 5 s, with room for a busy test machine)
stampTest("recording date: a hung chronyc delays the start by at most 1 s, then no date", async () => {
  clockReset();
  const t0 = Date.now();
  const hung = () => new Promise(() => {});
  assert.strictEqual(await ctx.DLZMOD_recStamp(Object.assign({ on: 1, run: hung, now: () => NOW }, amsterdam().opts)), "");
  const dt = Date.now() - t0;
  assert.ok(dt >= 900 && dt < 3000, dt + " ms");
});
stampTest("recName: the date after the animal, the number still first", async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dlzrec-")), "DLZ_Creator_XS_Recordings");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "REC_0011_owl_2026-01-30_1015.wav"), "");
  assert.match(await recName(dir, [], stampOpts("internet")), /^REC_0012_[a-z]{2,10}_2026-01-31_2358$/);
  assert.match(await recName(dir, [], stampOpts("")), NAME("0012"));
});
