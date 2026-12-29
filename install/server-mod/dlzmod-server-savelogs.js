// Save Logs on the mixer's own screen: the logs as they are now in one text file for a bug report, on
// the USB stick when one is in, else the SD card (written by dlzmod-server-mediafiles.js). In it: the
// syslog of the last starts, the kernel's messages, a snapshot of the system, and the card's own logs of
// the install and the updates. Every line goes through DLZMOD_logsMask.

const DLZMOD_LOGS_DIR = "dlzmod-logs";
// bytes taken from the end of the kernel's messages, of each of the card's logs and of a syslog without
// a start in reach, and how many of the card's logs
const DLZMOD_LOGS_LIMITS = { kernel: 300000, own: 1000000, syslog: 4000000, files: 40 };

// a line without what looks like a secret: the value after a password, passphrase, Wi-Fi key, token or
// secret, and the state's "lock" (the System Lock PIN). A quoted value to its end quote, any other
// to the end of the line: a password may hold spaces. The mod logs none of these itself; a second net
function DLZMOD_logsMask(line) {
  return line.replace(
    /((?:psk|passw(?:or)?d|passphrase|secret|token|private[-_ ]?key|api[-_ ]?key|dlzmod_pair|"lock)[\\"']*\s*[=:]\s*)(\\?"(?:[^"\\]|\\.)*"|'[^']*'|.+)/gi,
    "$1***");
}

// text into the file, masked line by line; false: it closed
async function DLZMOD_logsText(out, text) {
  // latin1 both ways: bytes that are no valid UTF-8 come out as they went in
  return DLZMOD_logsWrite(out, Buffer.from(text.split("\n").map(DLZMOD_logsMask).join("\n"), "latin1"));
}

// the last `cap` bytes of a log file into the file, in pieces that end at a line; false: it closed
async function DLZMOD_logsPart(out, path, cap = Infinity) {
  const fs = require("fs");
  let h;
  try {
    h = await fs.promises.open(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  } catch (e) {
    return DLZMOD_logsText(out, "(not there: " + (e.code || "error") + ")\n");
  }
  try {
    const buf = Buffer.alloc(65536);
    let pos = Math.max(0, (await h.stat()).size - cap);
    // not from the middle of a line: the start of a secret's line would be missing
    let skip = pos > 0;
    let rest = "";
    for (;;) {
      const { bytesRead } = await h.read(buf, 0, buf.length, pos);
      if (!bytesRead) break;
      pos += bytesRead;
      rest += buf.toString("latin1", 0, bytesRead);
      if (skip) {
        const first = rest.indexOf("\n") + 1;
        if (!first) continue;
        rest = rest.slice(first);
        skip = false;
      }
      // a file without line ends goes in pieces of 1 MB
      const end = rest.lastIndexOf("\n") + 1 || (rest.length > 1e6 ? rest.length : 0);
      if (end && !(await DLZMOD_logsText(out, rest.slice(0, end)))) return false;
      rest = rest.slice(end);
    }
    return rest && !skip ? DLZMOD_logsText(out, rest + "\n") : true;
  } catch (e) {
    console.error("dlzmod: save logs:", path, e.message);
    return DLZMOD_logsText(out, "(could not be read to its end)\n");
  } finally {
    await h.close().catch(() => {});
  }
}

// the last `cap` characters of a text, from the start of a line
function DLZMOD_logsTail(text, cap) {
  if (text.length <= cap) return text;
  const end = text.slice(-cap);
  return end.slice(end.indexOf("\n") + 1);
}

// the logs that have to be made first: the last starts' syslog into dir (RAM; the script that makes
// the boot log, with its folder set, so its own file and the copy of it on the card stay as they are),
// the kernel's messages and the snapshot. The syslog has the snapshot already with Diagnostic
// Logging on, so that run gets the time of both. Each limited in time; what fails is left out and says so.
// The script makes nothing when the last start is further back than it reads (a mixer that is on for
// days): then the end of the syslog itself and a snapshot of its own. o.syslog: tests
async function DLZMOD_logsCollect(job, dir, run, diag, o = {}) {
  const fs = require("fs");
  await fs.promises.rm(dir, { recursive: true, force: true });
  const limit = job.limit;
  const logging = fs.existsSync(diag);
  const boots = dir + "/syslog-last-boots.txt";
  job.limit = 300000;
  try {
    await run("/usr/bin/env", ["DLZMOD_BOOTLOG_DIR=" + dir, "/usr/local/sbin/dlzmod-bootlog"], undefined, logging ? 260000 : 90000);
    DLZMOD_filesAlive(job);
    const kernel = await run("/usr/bin/dmesg", [], undefined, 10000);
    DLZMOD_filesAlive(job);
    const made = fs.existsSync(boots);
    const snap = logging && made ? null
      : await run("/bin/sh", ["/usr/local/sbin/dlzmod-diagsnap"], undefined, 170000);
    DLZMOD_filesAlive(job);
    return { syslog: made ? { title: "syslog of the last starts", path: boots, cap: Infinity }
      : { title: "end of the syslog (no start in reach)", path: o.syslog || "/var/log/syslog", cap: DLZMOD_LOGS_LIMITS.syslog },
      kernel: DLZMOD_logsTail(kernel.out, DLZMOD_LOGS_LIMITS.kernel) || "(none)",
      snap: snap && (snap.out || "(none)") };
  } finally {
    job.limit = limit;
  }
}

// the card's own logs worth sending along: not the boot log's copies (made anew above) and not a file
// Save Logs made; the last ones by name when there are many. null: a card that cannot be read, which
// must not keep the rest from the stick
async function DLZMOD_logsOwn(sd) {
  if (!sd) return [];
  let all;
  try {
    all = await DLZMOD_logsList(sd.root + "/" + DLZMOD_LOGS_DIR);
  } catch (e) {
    console.error("dlzmod: save logs: the card's own logs:", e.message);
    return null;
  }
  return all.filter((f) => /\.(txt|log)$/i.test(f.name) && !/^(syslog-last-boots|dlzmod-logs-)/.test(f.name))
    .slice(-DLZMOD_LOGS_LIMITS.files);
}

// the whole text into the file; false: it closed
async function DLZMOD_logsFill(out, made, own) {
  const say = (text) => DLZMOD_logsText(out, Buffer.from(text, "utf8").toString("latin1"));
  const head = (title) => say("\n===== " + title + " =====\n");
  await say("DLZ Creator Modded, logs saved " + DLZMOD_logsStamp(new Date()) +
    "\nmod: " + (DLZMOD_settingsModName() || "unknown") + "\nmodel: " + (DLZMOD_settingsModel() === "xs" ? "XS" : "full-size") + "\n");
  await head(made.syslog.title);
  await DLZMOD_logsPart(out, made.syslog.path, made.syslog.cap);
  await head("kernel messages");
  await say(made.kernel + "\n");
  if (made.snap) {
    await head("snapshot of the system");
    await say(made.snap + "\n");
  }
  if (!own) await head(DLZMOD_LOGS_DIR + " on the SD card: cannot be read");
  for (const f of own || []) {
    await head(DLZMOD_LOGS_DIR + "/" + f.name);
    await DLZMOD_logsPart(out, f.path, DLZMOD_LOGS_LIMITS.own);
  }
  return !out.destroyed;
}

// the file's size, about: the texts in memory and what is taken of each log
async function DLZMOD_logsSize(made, own) {
  let sum = 65536 + made.kernel.length + (made.snap || "").length;
  for (const [path, cap] of [[made.syslog.path, made.syslog.cap]].concat((own || []).map((f) => [f.path, DLZMOD_LOGS_LIMITS.own]))) {
    // not there: only a line that says so
    const st = await require("fs").promises.stat(path).catch(() => null);
    if (st) sum += Math.min(st.size, cap);
  }
  return sum;
}

// Save Logs: to the stick when one is in (the owner put it in for this), else the SD card. o.run, o.dir,
// o.diag, o.syslog, o.mounts: tests
async function DLZMOD_logsSave(job, roots, o = {}) {
  const sd = DLZMOD_filesMedium("sd", roots);
  const to = DLZMOD_filesMedium("usb", roots) || sd;
  if (!to) throw DLZMOD_settingsRefuse("There is no SD card or USB drive to save to.");
  const dir = o.dir || "/run/dlzmod-savelogs";
  try {
    const made = await DLZMOD_logsCollect(job, dir, o.run || DLZMOD_run, o.diag || DLZMOD_diagFile(), o);
    const own = await DLZMOD_logsOwn(sd);
    const name = await DLZMOD_filesWrite(job, to, { dir: DLZMOD_LOGS_DIR,
      stem: "dlzmod-logs-" + DLZMOD_settingsModel() + "-" + DLZMOD_logsStamp(new Date()), ext: ".txt",
      size: await DLZMOD_logsSize(made, own), fill: (out) => DLZMOD_logsFill(out, made, own) }, o.mounts);
    const text = await DLZMOD_filesSaved(job, to, "logs", DLZMOD_LOGS_DIR, name, "Passwords and keys are left out,\nnetwork names are in it.");
    return { ok: true, text: text };
  } catch (e) {
    console.error("dlzmod: logs not saved on the " + to.name + ":", e.message);
    return { ok: false, text: DLZMOD_filesError(e, "logs", to) };
  } finally {
    // it is RAM
    await require("fs").promises.rm(dir, { recursive: true, force: true })
      .catch((e) => console.error("dlzmod: save logs: " + dir + " not removed:", e.message));
  }
}
