// The clock's server side (Settings, Network / Time): the time zone and the clock (DLZMOD_TIME).

// how the clock was set this start (DLZMOD_clock, read on first use) and whether a change is running
var DLZMOD_timeRun = { clock: null, busy: false };

// Time zone: FAT keeps local times and the kernel converts file times with its own offset (0 until
// the clock script gives it the zone), so recordings would show 1-2 h early on a computer. The zone
// is stored the system's way (/etc/localtime, a link into the mixer's tzdata, and /etc/timezone),
// then `hwclock --systz --utc` gives the kernel its offset now (sd-system/dlzmod-clock: also at every
// start and when summer time starts or ends). Set from the screen and paired devices; anyone may ask
// for the status. Stock: Etc/UTC.
function DLZMOD_tzPaths(o = {}) {
  return { zoneinfo: o.zoneinfo || "/usr/share/zoneinfo", localtime: o.localtime || "/etc/localtime",
    timezone: o.timezone || "/etc/timezone" };
}

// a zone name the mixer has: Region/City (up to three parts, no dots, so it stays inside zoneinfo),
// a tzdata file (starts with TZif); not zoneinfo's other trees (right/: clocks with leap seconds,
// 27 s off; posix/: copies) or its special files
function DLZMOD_tzValid(zone, p = DLZMOD_tzPaths()) {
  const fs = require("fs");
  if (typeof zone !== "string" || zone.length > 64 || !/^[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(zone)) {
    return false;
  }
  if (/^(right|posix)\//.test(zone) || ["Factory", "localtime", "posixrules"].includes(zone)) return false;
  try {
    const fd = fs.openSync(p.zoneinfo + "/" + zone, "r");
    try {
      const b = Buffer.alloc(4);
      return fs.readSync(fd, b, 0, 4, 0) === 4 && b.toString("latin1") === "TZif";
    } finally {
      fs.closeSync(fd);
    }
  } catch (e) {
    return false;
  }
}

// the zone set now: the link's target (what the system uses), else /etc/timezone, else UTC
function DLZMOD_tzCurrent(p = DLZMOD_tzPaths()) {
  const fs = require("fs");
  try {
    const t = fs.readlinkSync(p.localtime);
    const i = t.indexOf("zoneinfo/");
    if (i >= 0 && DLZMOD_tzValid(t.slice(i + 9), p)) return t.slice(i + 9);
  } catch (e) {
    // not a link (stock's own file, or none): /etc/timezone says
  }
  try {
    const z = fs.readFileSync(p.timezone, "utf8").trim();
    if (DLZMOD_tzValid(z, p)) return z;
  } catch (e) {
    // no /etc/timezone either: UTC, as stock
  }
  return "Etc/UTC";
}

// "UTC+01:00" and "14:05" in the zone, from node's own time zone data (not the process's TZ, which
// Mackie's server keeps)
function DLZMOD_tzInfo(zone, now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, timeZoneName: "longOffset", hour: "2-digit",
      minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
    const get = (t) => (parts.find((x) => x.type === t) || {}).value || "";
    const offset = get("timeZoneName").replace(/^GMT/, "UTC").replace(/^UTC\+00:00$/, "UTC");
    return { offset: offset, time: get("hour") + ":" + get("minute") };
  } catch (e) {
    return { offset: "", time: "" };
  }
}

// /etc/localtime as a link, swapped in at once (a power cut leaves the old or the new one)
function DLZMOD_tzLink(target, file) {
  const fs = require("fs");
  const tmp = file + ".dlzmod-new";
  try {
    fs.unlinkSync(tmp);
  } catch (e) {
    // no temp link left from an earlier try: the usual case
  }
  fs.symlinkSync(target, tmp);
  fs.renameSync(tmp, file);
}

async function DLZMOD_tzSet(zone, run, result, p = DLZMOD_tzPaths(), link = DLZMOD_tzLink) {
  const path = require("path");
  if (!DLZMOD_tzValid(zone, p)) return result(false, "Unknown time zone");
  // /etc/timezone first: a failure there changes nothing; the link (what the system uses and the
  // panel shows) last, flushed with its folder
  DLZMOD_writeDurable(p.timezone, zone + "\n", 0o644);
  link(p.zoneinfo + "/" + zone, p.localtime);
  DLZMOD_syncDir(path.dirname(p.localtime));
  const r = await run("/sbin/hwclock", ["--systz", "--utc"]);
  if (!r.ok) console.error("dlzmod: hwclock --systz:", r.err.trim());
  // (failing: the clock script's minute loop gives the kernel a changed offset; an unchanged one it has)
  result(true, "Time zone: " + zone.replace(/_/g, " ") + (r.ok ? "" : "\nRecording times follow it within a minute."));
}

// Clock: without internet the mixer only has the time saved before the last power-off, moved past
// DLZDATA's newest file (sd-system/dlzmod-clock), so the owner sets it by hand or a paired browser
// gives its time. With internet only chrony sets it (a time set by hand would be slewed back). A
// browser only moves it forward, never after a time set by hand this start; by hand it may go back,
// as the forward-only fake-hwclock keeps a clock set too far ahead. Saved at once (dlzmod-clock save).
// Only years in DLZMOD_clockYears: a phone with a wild clock must not throw the mixer into a year it stays in.
function DLZMOD_clockYears() {
  return [2025, 2099];
}

// minutes ahead of UTC in the zone at ms ("GMT+05:30" → 330), NaN for an unknown zone
function DLZMOD_tzOffsetMin(zone, ms) {
  try {
    const name = new Intl.DateTimeFormat("en-GB", { timeZone: zone, timeZoneName: "longOffset" }).formatToParts(ms)
      .find((x) => x.type === "timeZoneName").value;
    const m = /^GMT(?:([+-])(\d\d):(\d\d))?$/.exec(name);
    return !m ? NaN : !m[1] ? 0 : (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +m[3]);
  } catch (e) {
    return NaN;
  }
}

// the date and time in the zone: fields for the picker and "Tue 28 Oct 2026". off: the zone's offset then
function DLZMOD_tzLocal(zone, ms, off = DLZMOD_tzOffsetMin(zone, ms)) {
  if (isNaN(off)) return null;
  const d = new Date(ms + off * 60000);
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(),
    date: days[d.getUTCDay()] + " " + d.getUTCDate() + " " + months[d.getUTCMonth()] + " " + d.getUTCFullYear() };
}

// the moment a date and time in the zone stands for, NaN for fields out of range. The offset of the
// moment itself (a second look when the first guess was across a change to or from summer time); a
// time skipped at the change (02:30 in spring) comes out an hour later
function DLZMOD_tzEpoch(zone, f) {
  const [y0, y1] = DLZMOD_clockYears();
  const ok = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!f || !ok(f.y, y0, y1) || !ok(f.mo, 1, 12) || !ok(f.h, 0, 23) || !ok(f.mi, 0, 59)) return NaN;
  if (!ok(f.d, 1, new Date(Date.UTC(f.y, f.mo, 0)).getUTCDate())) return NaN;
  const wall = Date.UTC(f.y, f.mo - 1, f.d, f.h, f.mi);
  const first = DLZMOD_tzOffsetMin(zone, wall);
  const off = DLZMOD_tzOffsetMin(zone, wall - first * 60000);
  return wall - (isNaN(off) ? first : off) * 60000;
}

function DLZMOD_clockYearOk(ms) {
  const [y0, y1] = DLZMOD_clockYears();
  const y = Number.isFinite(ms) ? new Date(ms).getUTCFullYear() : NaN;
  return y >= y0 && y <= y1;
}

// how the clock was set this start: "internet" (chrony in sync: stays so), "hand", "device" (a
// paired browser's time) or "" (the saved time). chronyc is asked at most every 10 s (by uptime,
// which a clock change does not move); its CSV's last field is the leap status, "Not synchronised"
// before the first sync. hand and device are kept in DLZMOD_clockFile on /run (a tmpfs), so they
// outlast a restart of the mixer software but not a power-off; internet is asked again
function DLZMOD_clockFile() {
  return "/run/dlzmod-clock-how";
}

function DLZMOD_clock() {
  if (DLZMOD_timeRun.clock) return DLZMOD_timeRun.clock;
  const fs = require("fs");
  let how = "";
  try {
    how = fs.readFileSync(DLZMOD_clockFile(), "utf8").trim();
  } catch (e) {
    // no file: not set by hand or a browser since the power-on
  }
  if (!["hand", "device"].includes(how)) how = "";
  return (DLZMOD_timeRun.clock = { how: how, asked: -Infinity });
}

// (temp file, rename: a crash in between leaves the last one whole; RAM, so no fsync)
function DLZMOD_clockKeep(how) {
  const fs = require("fs");
  const file = DLZMOD_clockFile();
  try {
    fs.writeFileSync(file + ".dlzmod-new", how + "\n");
    fs.renameSync(file + ".dlzmod-new", file);
  } catch (e) {
    console.error("dlzmod: clock source:", e.message);
  }
}

async function DLZMOD_clockSource(run) {
  const c = DLZMOD_clock();
  const t = process.uptime() * 1000;
  if (c.how !== "internet" && t - c.asked >= 10000) {
    c.asked = t;
    const r = await run("/usr/bin/chronyc", ["-c", "tracking"], undefined, 5000);
    const leap = r.ok ? r.out.trim().split("\n").pop().split(",").pop() : "";
    if (leap && leap !== "Not synchronised") {
      c.how = "internet";
      DLZMOD_devicesClock();
    }
  }
  return c.how;
}

async function DLZMOD_clockState(p, run, now) {
  const zone = DLZMOD_tzCurrent(p);
  return Object.assign({ zone: zone }, DLZMOD_tzInfo(zone, new Date(now)),
    { local: DLZMOD_tzLocal(zone, now), clock: await DLZMOD_clockSource(run) });
}

// date -u -s, then the clock script saves it (its minute loop would within a minute: so a failing
// save only says so); the RTC is not written (the kernel does that only after a sync with internet)
async function DLZMOD_clockSet(ms, how, run, result, zone) {
  const r = await run("/usr/bin/date", ["-u", "-s", "@" + (ms / 1000).toFixed(3)]);
  if (!r.ok) {
    console.error("dlzmod: date -s:", r.err.trim());
    if (result) result(false, "The clock could not be set");   // (a sync has no answer)
    return;
  }
  DLZMOD_clock().how = how;
  DLZMOD_devicesClock();
  DLZMOD_clockKeep(how);
  const s = await run("/usr/local/sbin/dlzmod-clock", ["save"]);
  if (!s.ok) console.error("dlzmod: dlzmod-clock save:", (s.err || s.out).trim());
  const l = DLZMOD_tzLocal(zone, ms) || DLZMOD_tzLocal("Etc/UTC", ms);
  const hm = String(l.h).padStart(2, "0") + ":" + String(l.mi).padStart(2, "0");
  console.log("dlzmod: clock set (" + how + ") to " + new Date(ms).toISOString());
  if (result) result(true, "Clock set: " + l.date + "  " + hm + (s.ok ? "" : "\nIt is saved within a minute."));
}

// a paired browser's time when it connects (no answer): forward only, at least 5 s, never over the
// internet's time or one set by hand this start. Busy before chronyc is asked: a time set by hand
// meanwhile must not be overwritten
async function DLZMOD_timeSync(a, run, p, now) {
  const t = Number(a.now);
  if (!DLZMOD_clockYearOk(t) || !(t > now() + 5000)) return;
  DLZMOD_timeRun.busy = true;
  try {
    if (["internet", "hand"].includes(await DLZMOD_clockSource(run))) return;
    await DLZMOD_clockSet(t, "device", run, null, DLZMOD_tzCurrent(p));
  } finally {
    DLZMOD_timeRun.busy = false;
  }
}

// the clock set by hand: the browser's own time (a.now), or a date and time in the mixer's zone from
// the picker, whose years are the zone's (1 Jan 2025 00:30 in Amsterdam is still 2024 in UTC)
async function DLZMOD_timeByHand(a, run, result, p) {
  if (await DLZMOD_clockSource(run) === "internet") {
    return result(false, "The clock is set from the internet:\nit is right and cannot be changed.");
  }
  const zone = DLZMOD_tzCurrent(p);
  const t = a.now !== undefined ? Number(a.now) : DLZMOD_tzEpoch(zone, a.time);
  if (a.now !== undefined ? !DLZMOD_clockYearOk(t) : isNaN(t)) {
    const [y0, y1] = DLZMOD_clockYears();
    return result(false, "Not a date the mixer takes (" + y0 + " to " + y1 + ")");
  }
  await DLZMOD_clockSet(t, "hand", run, result, zone);
}

// a change from the screen or a paired device: the zone (set) or the clock by hand (clock)
async function DLZMOD_timeChange(a, run, result, p, link) {
  if (a.op === "set") await DLZMOD_tzSet(String(a.zone || ""), run, result, p, link);
  else await DLZMOD_timeByHand(a, run, result, p);
}

// who sent a command: the mixer's own screen (local) or a paired device
function DLZMOD_timeFrom(send) {
  const local = !!(send && send.dlzmodLocal === true);
  return { local: local, paired: !local && !!(send && send.dlzmodPaired === true) };
}

// the command from the Network / Time tab: status (everyone), set (the zone) and clock (by hand) from the
// screen and paired devices, sync (a paired browser's time when it connects, no answer)
async function DLZMOD_time(args, send, opts = {}) {
  const run = opts.run || DLZMOD_run;
  const now = opts.now || Date.now;
  const p = DLZMOD_tzPaths(opts);
  const reply = (cmd, data) => {
    try {
      send({ cmd: cmd, id: 0, data: data });
    } catch (e) {
      // the sender's connection already closed: nobody left to answer
    }
  };
  const result = (ok, text) => reply("DLZMOD_TIME_RESULT", { ok: ok, text: text });
  const a = args || {};
  const { local, paired } = DLZMOD_timeFrom(send);
  try {
    if (a.op === "status") return reply("DLZMOD_TIME_STATE", await DLZMOD_clockState(p, run, now()));
    if (!["set", "clock", "sync"].includes(a.op)) return result(false, "Unknown time action");
    if (a.op === "sync") {
      // (the mixer's own screen has the mixer's own clock)
      if (paired && !DLZMOD_timeRun.busy) await DLZMOD_timeSync(a, run, p, now);
      return;
    }
    if (!local && !paired) {
      return result(false, "The time can only be changed on the\nmixer's own screen or a paired device.");
    }
    if (DLZMOD_timeRun.busy) return result(false, "Still busy with the last change, try again in a moment");
    DLZMOD_timeRun.busy = true;
    try {
      await DLZMOD_timeChange(a, run, result, p, opts.link);
    } finally {
      DLZMOD_timeRun.busy = false;
    }
    reply("DLZMOD_TIME_STATE", await DLZMOD_clockState(p, run, now()));
  } catch (e) {
    console.error("dlzmod: time " + a.op + ":", e.message);
    result(false, "That did not work (" + a.op + ")");
  }
}
