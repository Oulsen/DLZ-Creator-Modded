// Diagnostic Logging (the Modded tab, the mixer's own screen only: a DLZMOD_NET change): the marker on
// the card that dlzmod-pinlog.service and dlzmod-bootlog look for, so it stays on after a restart,
// until it is turned off or after 7 days of use (DLZMOD_diagWatch). The pin log starts or stops at
// once too; the snapshot and the copy to DLZDATA/dlzmod-logs come with the next start's boot log
// (~2 min in)
function DLZMOD_diagFile() {
  return "/var/lib/dlzmod/diag-on";
}

const DLZMOD_DIAG_DAYS = 7;

// DLZMOD_diagWatch's check, its 10-minute timer and whether the last save failed (logged once). Set
// on first use, not here: the watch starts with the server, which may be before this line has run
var DLZMOD_diagWatchState;

async function DLZMOD_diagSet(on, run, result, file = DLZMOD_diagFile()) {
  const fs = require("fs");
  const path = require("path");
  if (!on) {
    // the marker first: off at the next start even when the pin log cannot be stopped now
    if (DLZMOD_unlinkQuiet(file)) DLZMOD_syncDir(path.dirname(file));
    const stop = await run("/bin/systemctl", ["stop", "--no-block", "dlzmod-pinlog.service"]);
    return result(stop.ok, stop.ok ? "Diagnostic logging is off."
      : "Diagnostic logging is off from the next start;\nthe pin log could not be stopped now.");
  }
  const dir = path.dirname(file);
  const made = !fs.existsSync(dir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o755 });
  if (made) DLZMOD_syncDir(path.dirname(dir));   // a new folder: its entry flushed too
  DLZMOD_writeDurable(file, DLZMOD_diagStamp(0), 0o644);   // the 7 days count from now
  const start = await run("/bin/systemctl", ["start", "--no-block", "dlzmod-pinlog.service"]);
  if (!start.ok) return result(false, "Diagnostic logging is on from the next start;\nthe pin log could not be started now.");
  result(true, "Diagnostic logging is on for " + DLZMOD_DIAG_DAYS + " days of use,\nalso after a restart.\n" +
    "Restart the mixer: about 2 minutes later\nthe logs are in DLZDATA/dlzmod-logs.");
}

// Diagnostic Logging turns itself off after DLZMOD_DIAG_DAYS of use: the pin log adds MBs a day to
// the syslog, which is never rotated, and an owner may forget it. Counted by the kernel's uptime,
// never the wall clock (offline it starts in 2023, then chrony or a set time can step it years
// ahead). The marker holds the boot last counted, its uptime then and the use so far; a check (at
// the server's start and every 10 minutes) adds the uptime since. A marker without a count counts
// from 0. A failed save is logged once, not every 10 minutes: the syslog is what this limits
function DLZMOD_diagSys() {
  const fs = require("fs");
  const os = require("os");
  let boot = "";
  try {
    boot = fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  } catch (e) {
    // no /proc (the PC sandbox): one boot, whose uptime going back adds nothing
  }
  return { boot, up: os.uptime() * 1000 };   // CLOCK_BOOTTIME on Linux, as /proc/uptime
}

function DLZMOD_diagStamp(used, sys = DLZMOD_diagSys()) {
  return JSON.stringify({ boot: sys.boot, up: Math.round(sys.up), used: Math.round(used) }) + "\n";
}

function DLZMOD_diagWatch(file = DLZMOD_diagFile(), run = DLZMOD_run, sys = DLZMOD_diagSys) {
  const s = DLZMOD_diagWatchState || (DLZMOD_diagWatchState = { check: null, timer: null, failed: false });
  s.check = async () => {
    const fs = require("fs");
    const path = require("path");
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch (e) {
      return false;   // off
    }
    let m = {};
    try {
      m = JSON.parse(text) || {};
    } catch (e) {
      // a marker without a count (an empty one, or unreadable): counts from 0
    }
    const now = sys();
    const used = (Number.isFinite(m.used) && m.used > 0 ? m.used : 0) +
      (m.boot === now.boot && Number.isFinite(m.up) ? Math.max(0, now.up - m.up) : now.up);
    if (used < DLZMOD_DIAG_DAYS * 864e5) {
      try {
        DLZMOD_writeDurable(file, DLZMOD_diagStamp(used, now), 0o644);   // read just before, no await in between
        s.failed = false;
      } catch (e) {
        if (!s.failed) console.error("dlzmod: diagnostic logging: the count could not be saved:", e.message);
        s.failed = true;
      }
      return false;
    }
    if (DLZMOD_unlinkQuiet(file)) DLZMOD_syncDir(path.dirname(file));
    console.log("dlzmod: diagnostic logging turned itself off after " + DLZMOD_DIAG_DAYS + " days of use");
    try {
      await run("/bin/systemctl", ["stop", "--no-block", "dlzmod-pinlog.service"]);
    } catch (e) {
      // DLZMOD_run never rejects; the marker is gone, so the pin log stays off from the next start
    }
    return true;
  };
  clearInterval(s.timer);
  s.timer = setInterval(() => s.check().catch((e) => console.error("dlzmod: diagnostic logging:", e.message)), 600000);
  if (s.timer.unref) s.timer.unref();   // never what keeps the process (or a test) running
  return s.check().catch((e) => (console.error("dlzmod: diagnostic logging:", e.message), false));
}
