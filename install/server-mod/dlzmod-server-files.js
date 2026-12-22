// Recordings and logs over the network, read only, and the recordings list.

// the running downloads (DLZMOD_recWatch) and the one-second look that cuts them off
var DLZMOD_recWatchState = { running: new Set(), timer: null };
// the file-list message that waits (DLZMOD_dirsChanged): the broadcaster, its timer and when it is due
var DLZMOD_dirsState = { bus: null, timer: null, due: 0 };

// GET /dlzmod-rec lists the recordings on the SD card and the USB stick (JSON); GET
// /dlzmod-rec/<sd|usb>/<recordings folder>/<name> downloads one (res.download: Range and ETag, so a
// cut download resumes). Other devices only once paired: DLZMOD_remoteHttp runs first. While the mixer
// records no file is read, so a download cannot cause dropouts: a download gets 503 and running ones
// are cut off (the browser can resume them later). /<name stem>/joined sends a split recording's
// pieces as one WAV (dlzmod-server-join.js). roots: () => [SD card, USB stick] mount points
// ("-" when empty), server.js's ce()
function DLZMOD_recHttp(roots) {
  return (req, res, next) => {
    const p = String(req.path || "");
    if (p === "/dlzmod-logs.tar") return DLZMOD_logsHttp(roots()[0], req, res);
    if (p === "/dlzmod-settings.tar") return DLZMOD_settingsDownload(req, res, roots());
    if (p === "/dlzmod-settings-upload") return DLZMOD_settingsUpload(roots()[0], req, res);
    if (p !== "/dlzmod-rec" && !p.startsWith("/dlzmod-rec/")) return next();
    const end = (status, headers) => {
      res.writeHead(status, Object.assign({ "Cache-Control": "no-store" }, headers));
      res.end();
    };
    if (req.method !== "GET" && req.method !== "HEAD") return end(405, { Allow: "GET, HEAD" });
    const busy = DLZMOD_recNoRead();
    // node 18 ends the whole server on an unhandled rejection
    const failed = (e) => {
      console.error("dlzmod: recordings:", e && e.message);
      if (!res.headersSent) end(500);
      else res.destroy();
    };
    if (p === "/dlzmod-rec") {
      return DLZMOD_recList(roots(), busy).then((list) => {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(list));
      }).catch(failed);
    }
    const j = DLZMOD_joinTarget(p, roots());
    if (j) return DLZMOD_joinHttp(j, busy, req, res, end).catch(failed);
    const f = DLZMOD_recFile(p, roots());
    if (!f) return end(404);
    if (busy) return end(503, { "Retry-After": "30" });
    DLZMOD_recReal(f.dirPath, f.path).then((ok) => {
      // gone while the checks ran: its "close" has passed, DLZMOD_recWatch would keep it for good
      if (req.socket && req.socket.destroyed) return;
      if (!ok) return end(404);
      DLZMOD_recWatch(res);
      res.download(f.path, f.name, { headers: { "Cache-Control": "no-store" } }, (err) => {
        if (!err) return;
        // not found before the answer started; a read error halfway (a pulled stick): end the
        // connection, the browser sees a broken download. A client that went away is no error
        if (!res.headersSent) end(404);
        else res.destroy();
      });
    }).catch(failed);
  };
}

// Download Logs: GET /dlzmod-logs.tar, the SD card's DLZDATA/dlzmod-logs/ as one tar, through
// DLZMOD_recHttp's route, so the same pairing and recording rules apply. Only the folder's plain files,
// each opened without following a link and sent in 64 KB pieces: the boot log copy alone is up to
// ~8 MB with Diagnostic Logging on, and the mixer has ~120 MB free. HEAD answers whether there is
// anything (200) without reading the files. root: the SD card's mount point ("-" when none)
function DLZMOD_logsHttp(root, req, res) {
  const end = (status, headers) => {
    res.writeHead(status, Object.assign({ "Cache-Control": "no-store" }, headers));
    res.end();
  };
  if (req.method !== "GET" && req.method !== "HEAD") return end(405, { Allow: "GET, HEAD" });
  if (DLZMOD_recNoRead()) return end(503, { "Retry-After": "30" });
  if (!root || root === "-") return end(404);
  const dir = root + "/dlzmod-logs";
  DLZMOD_logsList(dir).then(async (files) => {
    if (!files.length) return end(404);
    res.writeHead(200, { "Content-Type": "application/x-tar", "Cache-Control": "no-store",
      "Content-Disposition": "attachment; filename=\"dlzmod-logs-" + DLZMOD_logsStamp(new Date()) + ".tar\"" });
    if (req.method === "HEAD") return res.end();
    for (const f of files) {
      if (res.destroyed) return;
      if ((await DLZMOD_logsSend(res, f.path, "dlzmod-logs/" + f.name)) === false) return;
    }
    res.end(Buffer.alloc(1024));   // tar's end: two empty blocks
  }).catch((e) => {
    console.error("dlzmod: logs download:", e && e.message);
    if (!res.headersSent) end(500);
    else res.destroy();
  });
}

// the folder's files for the tar, by name: [{name, path}]; none when the folder is missing or a link
async function DLZMOD_logsList(dir) {
  const fsp = require("fs").promises;
  if (!(await DLZMOD_recReal(dir))) return [];
  const out = [];
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    // a tar header holds 100 bytes of name, "dlzmod-logs/" included
    if (e.isFile() && DLZMOD_recShown(e.name) && Buffer.byteLength(e.name) <= 88) out.push({ name: e.name, path: dir + "/" + e.name });
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// one file into the tar: header, content in 64 KB pieces, padding. Never through a link (O_NOFOLLOW),
// only a regular file; otherwise null (left out). The size comes from fstat: these files are replaced
// by renames, never written in place, so the open one keeps it; a shorter read is padded with zeros
// so the archive stays readable. false: the connection is gone or was ended here
async function DLZMOD_logsSend(res, file, name) {
  const fs = require("fs");
  let h;
  try {
    h = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  } catch (e) {
    return null;
  }
  try {
    const st = await h.stat();
    if (!st.isFile()) return null;
    const size = st.size;
    if (!(await DLZMOD_logsWrite(res, DLZMOD_tarHeader(name, size, st.mtimeMs / 1000)))) return false;
    const buf = Buffer.alloc(65536);
    let sent = 0;
    while (sent < size) {
      if (DLZMOD_recNoRead()) {
        res.destroy();
        return false;
      }
      const { bytesRead } = await h.read(buf, 0, Math.min(buf.length, size - sent), sent);
      if (!bytesRead) break;
      // a copy: the socket may still hold it when buf is read into again
      if (!(await DLZMOD_logsWrite(res, Buffer.from(buf.subarray(0, bytesRead))))) return false;
      sent += bytesRead;
    }
    const pad = size - sent + (512 - size % 512) % 512;
    return pad ? DLZMOD_logsWrite(res, Buffer.alloc(pad)) : true;
  } catch (e) {
    console.error("dlzmod: logs download:", file, e.message);
    res.destroy();
    return false;
  } finally {
    await h.close().catch(() => {});
  }
}

// written with the socket's backpressure: true once it took the data, false when it closed first
function DLZMOD_logsWrite(res, buf) {
  return new Promise((resolve) => {
    if (res.destroyed) return resolve(false);
    if (res.write(buf)) return resolve(true);
    const done = (ok) => {
      res.removeListener("drain", onDrain);
      res.removeListener("close", onClose);
      resolve(ok);
    };
    const onDrain = () => done(true);
    const onClose = () => done(false);
    res.once("drain", onDrain);
    res.once("close", onClose);
  });
}

// a ustar header for a plain file (mode 644, owner 0): name up to 100 bytes, size and time in octal
function DLZMOD_tarHeader(name, size, mtime) {
  const h = Buffer.alloc(512);
  const oct = (n, len) => Math.max(0, Math.floor(n)).toString(8).padStart(len - 1, "0") + "\0";
  h.write(name, 0, 100, "utf8");
  h.write(oct(0o644, 8), 100);
  h.write(oct(0, 8), 108);
  h.write(oct(0, 8), 116);
  h.write(oct(size, 12), 124);
  h.write(oct(mtime, 12), 136);
  h.fill(" ", 148, 156);   // the checksum counts its own field as spaces
  h.write("0", 156);
  h.write("ustar\0" + "00", 257);
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return h;
}

// 2026-11-15-0930, the mixer's local time, for the download's name
function DLZMOD_logsStamp(d) {
  const two = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + "-" + two(d.getHours()) + two(d.getMinutes());
}

// nothing is read from the media now: the mixer records (DLZMOD_recBusy) or finishes a recording
// file (DLZMOD_wavfinalize: after a power cut, at the start)
function DLZMOD_recNoRead() {
  return DLZMOD_recBusy(globalThis.getDataKey) || DLZMOD_media().finalizing > 0;
}

// the recordings folder a real folder and (when given) the file in it a real file, neither a link:
// a USB stick may be ext4, and a recordings folder linked to / would serve the system's files. The
// mount point itself is server.js's own
async function DLZMOD_recReal(dirPath, filePath) {
  const fsp = require("fs").promises;
  try {
    if (!(await fsp.lstat(dirPath)).isDirectory()) return false;
    return !filePath || (await fsp.lstat(filePath)).isFile();
  } catch (e) {
    return false;
  }
}

// a name the list shows and a download may open: a plain name, not hidden, not a recording still
// being written (*.wav.unfinished). Not ending in a dot or space: FAT ignores those when looking a
// name up, so "x.wav.unfinished." would open the unfinished file
function DLZMOD_recShown(name) {
  return DLZMOD_plainName(name) && !name.startsWith(".") && !/[. ]$/.test(name) && !/\.unfinished$/i.test(name);
}

// /dlzmod-rec/<sd|usb>/<folder>/<name> (each part URL-encoded on its own) to {dirPath, path, name},
// or null
function DLZMOD_recFile(p, roots) {
  const seg = String(p).split("/");
  if (seg.length !== 5 || seg[0] !== "" || seg[1] !== "dlzmod-rec") return null;
  let medium, dir, name;
  try {
    [medium, dir, name] = seg.slice(2).map(decodeURIComponent);
  } catch (e) {
    return null;
  }
  const i = ["sd", "usb"].indexOf(medium);
  const root = i < 0 ? "" : roots[i];
  if (!root || root === "-" || !DLZMOD_REC_DIRS.includes(dir) || !DLZMOD_recShown(name)) return null;
  return { dirPath: root + "/" + dir, path: root + "/" + dir + "/" + name, name: name };
}

// the recordings of each mounted medium, newest first: {recording, media: [{medium, files: [{dir,
// name, size, time}], joined: [{dir, stem, name, size, pieces, names}]}]}
async function DLZMOD_recList(roots, busy) {
  const out = { recording: !!busy, media: [] };
  for (const [i, medium] of ["sd", "usb"].entries()) {
    const root = roots[i];
    if (!root || root === "-") continue;
    const files = [];
    for (const dir of DLZMOD_REC_DIRS) files.push(...(await DLZMOD_recDirFiles(root, dir)));
    files.sort((a, b) => b.time - a.time || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    // reads the pieces' headers: not while the mixer records
    const joined = [];
    if (!busy) for (const dir of DLZMOD_REC_DIRS) joined.push(...(await DLZMOD_joinList(root, dir, files)));
    out.media.push({ medium: medium, files: files, joined: joined });
  }
  return out;
}

// one recordings folder's shown files: [{dir, name, size, time}]; none when it is no real folder or
// cannot be read
async function DLZMOD_recDirFiles(root, dir) {
  const fsp = require("fs").promises;
  const files = [];
  let names;
  if (!(await DLZMOD_recReal(root + "/" + dir))) return files;
  try {
    names = await fsp.readdir(root + "/" + dir);
  } catch (e) {
    return files;
  }
  for (const name of names) {
    if (!DLZMOD_recShown(name)) continue;
    try {
      const st = await fsp.lstat(root + "/" + dir + "/" + name);
      if (st.isFile()) files.push({ dir: dir, name: name, size: st.size, time: Math.round(st.mtimeMs) });
    } catch (e) {
      // gone since the folder was read (deleted, the stick pulled): not listed
    }
  }
  return files;
}

// every client's file lists again (stock's UPDATE_DIRS) after a recording, a delete or a rename:
// stock sends it only when a medium comes or goes. bus: server.js's broadcaster (null before the
// server runs; the last one given is used). Calls while one waits make one message at the later of
// their times: a delete just after a recording stop must not send before the recording has its final
// name. Monotonic times: the mixer's clock jumps when NTP sets it after a start
function DLZMOD_dirsChanged(bus, delay = 0) {
  const { performance } = require("perf_hooks");
  const s = DLZMOD_dirsState;
  if (bus) s.bus = bus;
  const due = performance.now() + delay;
  if (s.timer && s.due >= due) return;
  clearTimeout(s.timer);
  s.due = due;
  s.timer = setTimeout(() => {
    s.timer = null;
    const b = s.bus;
    try {
      if (b && typeof b.send === "function") b.send({ cmd: "UPDATE_DIRS", id: 0, args: {} });
    } catch (e) {
      console.error("dlzmod: file lists:", e.message);
    }
  }, delay);
}

// running downloads: cut off once the mixer records or finishes a recording (one check a second
// while any runs)
function DLZMOD_recWatch(res) {
  const s = DLZMOD_recWatchState;
  s.running.add(res);
  res.on("close", () => {
    s.running.delete(res);
    if (!s.running.size && s.timer) {
      clearInterval(s.timer);
      s.timer = null;
    }
  });
  if (s.timer) return;
  s.timer = setInterval(() => {
    if (!DLZMOD_recNoRead()) return;
    console.log("dlzmod: recording: " + s.running.size + " download(s) cut off");
    for (const r of [...s.running]) r.destroy();
  }, 1000);
}

