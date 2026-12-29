// This part: a clock that never jumps, finishing recordings without a shell, media back to read-only,
// size and date in the Media page's list.

// the media remounts' queue (DLZMOD_mountQueue): {last}, the promise the next remount waits for. Made
// on first use: a patched remount may run before this part's lines do
var DLZMOD_mountQueueState;

// the media's read-only remount (DLZMOD_roLater) and wavfinalizer runs, through DLZMOD_media: lastRw,
// the last read-write use (DLZMOD_monoNow); timer, the wait before the next look; pending, mount point
// -> its read-only remount still running; failLogged, a failed remount logged in this series;
// finalizing, wavfinalizer runs now. Made on first use, like the queue's
var DLZMOD_mediaState;

function DLZMOD_media() {
  return DLZMOD_mediaState ||
    (DLZMOD_mediaState = { lastRw: 0, timer: null, pending: null, failLogged: false, finalizing: 0 });
}

// ms on Date.now()'s scale, but a clock that never jumps: waits measured with it (a medium's 10 s
// before read-only, the wrong-PIN pause) stay right when the clock is set back (by hand, or chrony
// after a phone's time that was ahead); with Date.now() a medium would stay writable that long
function DLZMOD_monoNow() {
  const p = require("perf_hooks").performance;
  return p.timeOrigin + p.now();
}

// stock runs "wavfinalizer <unfinished> <final>" through a shell, built from file names on the card
// or stick: a name with ";" or "$(...)" would run as root. Same program, same arguments, no shell.
// Each file counts as a read-write use, so DLZMOD_roNow leaves the medium writable between files.
// Counted while it runs: the final file is being written, so no downloads (DLZMOD_recNoRead)
function DLZMOD_wavfinalize(src, dst) {
  const childProcess = require("child_process");
  const s = DLZMOD_media();
  s.lastRw = DLZMOD_monoNow();
  s.finalizing++;
  return new Promise((resolve, reject) => {
    // counted down exactly once, also when execFile throws at once (bad arguments): a count left
    // standing would refuse every download until the next start
    const done = (e, out) => {
      s.lastRw = DLZMOD_monoNow();
      s.finalizing--;
      e ? reject(e) : resolve(out);
    };
    try {
      childProcess.execFile("wavfinalizer", [src, dst], (e, out) => done(e, out));
    } catch (e) {
      done(e);
    }
  });
}

// Media back to read-only once nothing writes. Stock remounts a medium read-write to record, rename,
// delete or finish half-written recordings at the start, and never back (its fe() only logs "back to
// RO1"), so a card with a recordings folder stays writable until switched off: "Volume was not
// properly unmounted", damaged files. Called (patched) at the end of a recording, when the
// sample recorder stops and from fe(). After `delay` ms every writable FAT medium under /tmp/mnt
// (server.js's mounts) is remounted read-only, unless something records, is paused, has a sample
// take still to keep or store, or was remounted read-write (or finalized a file) in the last 10 s (a
// recording starts with the remount and only then shows as recording); then it looks again every
// 10 s. A file still open for writing makes the kernel refuse (EBUSY): also again in 10 s. A new
// call restarts the wait.
function DLZMOD_roLater(delay = 10000) {
  const s = DLZMOD_media();
  clearTimeout(s.timer);
  s.timer = setTimeout(async () => {
    s.timer = null;
    // node 18 ends the whole server on an unhandled rejection
    const done = await DLZMOD_mountQueue(() => DLZMOD_roNow()).catch((e) => {
      console.error("dlzmod: read-only remount:", e.message);
      return false;
    });
    if (!done) DLZMOD_roLater();
  }, delay);
}

// every remount of the media, one after the other: a read-write remount asked for while the
// read-only one runs comes after it, so the medium ends up writable. The next one waits `limit` ms
// at most: a mount that hangs (a pulled stick) must not hold up every later recording start
function DLZMOD_mountQueue(fn, limit = 40000) {
  const s = DLZMOD_mountQueueState || (DLZMOD_mountQueueState = { last: null });
  const run = (s.last || Promise.resolve()).then(() => fn());
  let timer;
  s.last = Promise.race([run.catch(() => {}), new Promise((resolve) => {
    timer = setTimeout(() => {
      console.error("dlzmod: a remount still runs after " + limit / 1000 + " s, the next ones go ahead");
      resolve();
    }, limit);
  })]).then(() => clearTimeout(timer));
  return run;
}

// stock's read-write remounts (patched); remount: the stock call, its result and errors as before.
// Noted when asked and again when done: one that waited in the queue still gets its 10 s
function DLZMOD_rw(remount) {
  const s = DLZMOD_media();
  s.lastRw = DLZMOD_monoNow();
  const run = DLZMOD_mountQueue(remount);
  run.then(() => (s.lastRw = DLZMOD_monoNow()), () => (s.lastRw = DLZMOD_monoNow()));
  return run;
}

// true when no medium is left writable; false: look again later. The remounts get `limit` ms in all
// (under the queue's 40 s, so the queue does not move on during this call); one not finished by then
// counts as not done: a mount stuck in the kernel (a pulled stick) ignores DLZMOD_run's timeout, and
// waiting for it would end the looking again for good. While it is stuck no second one is started
// for the same mount point (each would hang behind it, with its own process and pipes); accepted: a
// new medium mounted at that very point while the old mount still hangs stays writable, as stock
async function DLZMOD_roNow(mounts = "/proc/mounts", limit = 35000) {
  const fs = require("fs");
  const s = DLZMOD_media();
  const get = (k) => globalThis.getDataKey(k);
  if (DLZMOD_monoNow() - s.lastRw < 10000 || DLZMOD_recBusy(get)) return false;
  let rw;
  try {
    rw = DLZMOD_rwMedia(fs.readFileSync(mounts, "utf8"));
  } catch (e) {
    console.error("dlzmod: cannot read " + mounts + ":", e.message);
    return false;
  }
  // all media at once (one stuck medium does not keep the others from their turn), one deadline
  s.pending = s.pending || new Map();
  const runs = rw.map((m) => {
    let p = s.pending.get(m);
    if (!p) {
      const q = DLZMOD_run("/usr/bin/mount", ["-o", "remount,ro", m]);
      s.pending.set(m, q);
      q.then(() => s.pending.get(m) === q && s.pending.delete(m));   // DLZMOD_run never rejects
      p = q;
    }
    return [m, p];
  });
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, err: "the remount has not finished yet" }), limit);
  });
  let done = true;
  for (const [m, p] of runs) {
    const r = await Promise.race([p, late]);
    if (r.ok) {
      console.log("dlzmod: " + m + " read-only again");
    } else {
      done = false;
      // once per series: a writer holding a file open would log every 10 s
      if (!s.failLogged) console.error("dlzmod: " + m + " stays writable for now:", r.err.trim());
      s.failLogged = true;
    }
  }
  clearTimeout(timer);
  if (done) s.failLogged = false;
  return done;
}

// get: server.js's data keys. Recording, paused or saving; the sample recorder recording, or a take
// waiting for keep/discard or being stored: sample.rec.file is set from its start until dspserver
// has stored it (SAMPLE_REC_STORE waits for that) or it is discarded (SAMPLE_REC_RESET). Its state
// stays at keep/discard after a store, so the state alone would keep the medium writable
function DLZMOD_recBusy(get) {
  return !!get("hw_rec") || [1, 2, 3].includes(get("recState")) || get("sample.rec.state") === 1 ||
    !!get("sample.rec.file");
}

// the file systems the mixer takes as media: stock's FAT, and exFAT (the usual format of large cards
// and sticks). The kernel's exfat module loads itself on the first mount (fs-exfat alias); NTFS and
// ext4 stay unsupported. Also the type column of /proc/mounts and lsblk's fstype
function DLZMOD_mediaFs(type) {
  return type === "vfat" || type === "exfat";
}

// mount points of the writable FAT and exFAT media under /tmp/mnt in a /proc/mounts text
function DLZMOD_rwMedia(text) {
  const out = [];
  for (const line of text.split("\n")) {
    const f = line.split(" ");
    if (f.length < 4 || !DLZMOD_mediaFs(f[2]) || !f[3].split(",").includes("rw")) continue;
    const m = f[1].replace(/\\([0-7]{3})/g, (x, o) => String.fromCharCode(parseInt(o, 8)));
    if (m.startsWith("/tmp/mnt/")) out.push(m);
  }
  return out;
}

// Size and date of the Media page's rows (dlzmod-media.js, DLZMOD_mediaRow). Stock's MEDIA_DIR looks
// at every file for its list and answers with the names only; patch.py lets it keep the sizes and
// hands the entries over here, so nothing more is read from the card.

// a recording in tracks is a folder: the sum of what stock's own walk found in it
function DLZMOD_mediaSum(tree) {
  return tree.reduce((sum, f) => sum + (f.isdir ? DLZMOD_mediaSum(f.children || []) : f.size || 0), 0);
}

// the mod's first release, 15 Oct 2026. A clock that was never set runs on from the day the mixer left
// the factory, so an earlier date can look real and be wrong; one the mod's owner set is later
function DLZMOD_mediaSince() {
  return Date.UTC(2026, 9, 15);
}

// "14 Dec 07:13", another year "14 Dec 2026", in the mixer's zone; "" for a date that cannot be
// trusted. offset: DLZMOD_mediaOffsets
function DLZMOD_mediaDate(ms, now, offset) {
  if (!DLZMOD_clockYearOk(ms) || ms < DLZMOD_mediaSince()) return "";
  const off = offset(ms);
  if (isNaN(off)) return "";
  const d = new Date(ms + off * 60000);
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  const two = (v) => String(v).padStart(2, "0");
  const year = new Date(now + offset(now) * 60000).getUTCFullYear();
  return d.getUTCDate() + " " + month + " " +
    (d.getUTCFullYear() === year ? two(d.getUTCHours()) + ":" + two(d.getUTCMinutes()) : d.getUTCFullYear());
}

// the zone's offset at a moment, for a whole folder: DLZMOD_tzOffsetMin makes a formatter each time,
// too slow for hundreds of files on the mixer. Four weeks with the same offset at both ends share it;
// the weeks of a change to or from summer time are looked up one by one
function DLZMOD_mediaOffsets(zone) {
  const span = 28 * 86400000;
  const seen = new Map();
  return (ms) => {
    const from = Math.floor(ms / span) * span;
    if (!seen.has(from)) {
      const a = DLZMOD_tzOffsetMin(zone, from);
      seen.set(from, a === DLZMOD_tzOffsetMin(zone, from + span) ? a : null);
    }
    const off = seen.get(from);
    return off === null ? DLZMOD_tzOffsetMin(zone, ms) : off;
  };
}

// true when the file is on a FAT medium. FAT keeps local times, and the kernel turns all of them into
// UTC with the offset of today: only today's offset gives the written time back, also for a file from
// the other half of the year
function DLZMOD_mediaOnFat(file, mounts) {
  let at = "", type = "";
  for (const line of require("fs").readFileSync(mounts, "utf8").split("\n")) {
    const f = line.split(" ");
    if (f.length < 4) continue;
    const m = f[1].replace(/\\([0-7]{3})/g, (x, o) => String.fromCharCode(parseInt(o, 8)));
    if (m.length >= at.length && file.startsWith(m === "/" ? m : m + "/")) [at, type] = [m, f[2]];
  }
  return type === "vfat";
}

// patched into MEDIA_DIR's answer: { name: [bytes, date text] }; entries: stock's own (name, path,
// isdir, time, size), all in one folder. An error of ours leaves stock's list as it is. opts: now,
// mounts and the zone's paths (tests)
function DLZMOD_mediaInfo(entries, opts = {}) {
  try {
    if (!entries.length) return {};
    const now = (opts.now || Date.now)();
    const zoned = DLZMOD_mediaOffsets(DLZMOD_tzCurrent(DLZMOD_tzPaths(opts)));
    const today = zoned(now);
    const offset = DLZMOD_mediaOnFat(entries[0].path, opts.mounts || "/proc/mounts") ? () => today : zoned;
    return Object.fromEntries(entries.map((e) => [e.name, [e.size, DLZMOD_mediaDate(+e.time, now, offset)]]));
  } catch (e) {
    console.error("dlzmod: media sizes and dates:", e.message);
    return {};
  }
}

// the names stock's helper returns, and their info for the answer built from them. A WeakMap: the
// helper's array goes through stock's code unchanged
var DLZMOD_mediaLists;

function DLZMOD_mediaNames(entries, names, opts) {
  if (!DLZMOD_mediaLists) DLZMOD_mediaLists = new WeakMap();
  DLZMOD_mediaLists.set(names, DLZMOD_mediaInfo(entries, opts));
  return names;
}

function DLZMOD_mediaAnswer(answer) {
  const info = DLZMOD_mediaLists && DLZMOD_mediaLists.get(answer.list);
  return info ? Object.assign(answer, { dlzmodInfo: info }) : answer;
}
