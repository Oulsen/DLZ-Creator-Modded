// A recording that dspserver split into pieces, downloaded as one WAV: the pieces are joined while
// they stream, nothing is written on the mixer.

// minPiece: the size every piece but the last has at least, so an owner's own "foo_1.wav" /
// "foo_2.wav" is not taken for a split recording. dspserver closes a piece at about 2 GiB (a little
// over, read from the binary, not yet seen on the mixer): 2e9 holds a piece closed just under 2^31 too. A
// variable so the unit tests can use small files. riffMax: the RIFF size from which the file is RF64
// (a RIFF size of 0xFFFFFFFF means unknown), lowered by the tests to reach RF64 without 4 GiB
var DLZMOD_JOIN = { minPiece: 2e9, riffMax: 0xFFFFFFFF, chunk: 65536 };

// the names of one stem's pieces in order, or null: "<stem>_1.wav" .. "<stem>_N.wav", N >= 2, no
// gap, no number twice, no leading zero. files: [{name, size}] of one folder
function DLZMOD_joinNames(files, stem) {
  const pieces = new Map();
  for (const f of files) {
    const m = /^(.+)_([1-9][0-9]*)\.wav$/i.exec(f.name);
    if (!m || m[1] !== stem) continue;
    const n = Number(m[2]);
    if (pieces.has(n)) return null;
    pieces.set(n, f);
  }
  if (pieces.size < 2) return null;
  const out = [];
  for (let i = 1; i <= pieces.size; i++) {
    const f = pieces.get(i);
    // every piece but the last was closed at the size limit
    if (!f || (i < pieces.size && f.size < DLZMOD_JOIN.minPiece)) return null;
    out.push(f.name);
  }
  return out;
}

// the stems in a folder's files that have a group by name and size: sorted, each once. One pass over the
// files: a date in the name ("..._2026-10-11_1430.wav") makes a stem of every recording
function DLZMOD_joinStems(files) {
  const stems = new Map();
  for (const f of files) {
    const m = /^(.+)_[1-9][0-9]*\.wav$/i.exec(f.name);
    if (!m) continue;
    if (stems.has(m[1])) stems.get(m[1]).push(f);
    else stems.set(m[1], [f]);
  }
  return [...stems.keys()].sort().filter((s) => DLZMOD_joinNames(stems.get(s), s));
}

// one piece's chunks, walked from the top: {fmt, list, dataOff, dataLen}, or null when it is no
// plain RIFF/WAVE with a fmt chunk before its data, or the data runs past the end of the file or
// is not a whole number of frames. list: the LIST chunk (header and body) or null. h: an open file
// handle, size its length
async function DLZMOD_joinInfo(h, size) {
  const rd = async (pos, len) => {
    const b = Buffer.alloc(len);
    const { bytesRead } = await h.read(b, 0, len, pos);
    return bytesRead === len ? b : null;
  };
  const top = await rd(0, 12);
  if (!top || top.toString("latin1", 0, 4) !== "RIFF" || top.toString("latin1", 8, 12) !== "WAVE") return null;
  const found = { fmt: null, list: null };
  for (let n = 0, pos = 12; n < 32 && pos + 8 <= size; n++) {
    const head = await rd(pos, 8);
    if (!head) return null;
    const id = head.toString("latin1", 0, 4), len = head.readUInt32LE(4);
    if (id === "data") return DLZMOD_joinData(found, pos + 8, len, size);
    if ((id === "fmt " || id === "LIST") && !(await DLZMOD_joinKeep(rd, found, head, pos, size))) return null;
    pos += 8 + len + (len & 1);
  }
  return null;
}

// the data chunk of a piece whose fmt came before it: its audio's place, or null when it runs past
// the file or is not a whole number of frames (fmt's block align)
function DLZMOD_joinData(found, off, len, size) {
  const { fmt, list } = found;
  return fmt && len <= size - off && len % fmt.readUInt16LE(12) === 0 ? { fmt, list, dataOff: off, dataLen: len } : null;
}

// a fmt chunk, or the first LIST chunk, read into found; false when the piece cannot be joined: a
// second fmt, one under 16 bytes or with no block align, any over 1 KB (not one of dspserver's)
async function DLZMOD_joinKeep(rd, found, head, pos, size) {
  const id = head.toString("latin1", 0, 4), len = head.readUInt32LE(4);
  if (len > 1024 || pos + 8 + len > size) return false;
  const body = await rd(pos + 8, len);
  if (!body) return false;
  if (id === "fmt ") {
    if (found.fmt || len < 16 || !body.readUInt16LE(12)) return false;
    found.fmt = body;
  } else if (!found.list) {
    found.list = Buffer.concat([head, body, Buffer.alloc(len & 1)]);
  }
  return true;
}

// the joined file's header: RIFF/WAVE when the whole file fits under 4 GiB, else RF64 with a ds64
// chunk. fmt and list as the first piece has them; data: the pieces' audio bytes together
function DLZMOD_joinHeader(fmt, list, data) {
  const pad = (b) => (b.length & 1 ? Buffer.concat([b, Buffer.alloc(1)]) : b);
  const chunk = (id, body) => {
    const h = Buffer.alloc(8);
    h.write(id, 0, 4, "latin1");
    h.writeUInt32LE(body.length, 4);
    return Buffer.concat([h, pad(body)]);
  };
  const tail = (dataLen) => {
    const d = Buffer.alloc(8);
    d.write("data", 0, 4, "latin1");
    d.writeUInt32LE(dataLen, 4);
    return Buffer.concat([chunk("fmt ", fmt), list || Buffer.alloc(0), d]);
  };
  const top = (id, riffSize) => {
    const t = Buffer.alloc(12);
    t.write(id, 0, 4, "latin1");
    t.writeUInt32LE(riffSize, 4);
    t.write("WAVE", 8, 4, "latin1");
    return t;
  };
  const after = data + (data & 1);
  const plain = Buffer.concat([top("RIFF", 0), tail(Math.min(data, 0xFFFFFFFF))]);
  if (plain.length - 8 + after < DLZMOD_JOIN.riffMax) {
    plain.writeUInt32LE(plain.length - 8 + after, 4);
    return plain;
  }
  const ds = Buffer.alloc(28);
  const rest = tail(0xFFFFFFFF);
  // the whole file less its first 8 bytes: top (12) and the ds64 chunk (8 + 28) come before the rest
  ds.writeBigUInt64LE(BigInt(12 + 36 + rest.length + after - 8), 0);
  ds.writeBigUInt64LE(BigInt(data), 8);
  ds.writeBigUInt64LE(BigInt(data / fmt.readUInt16LE(12)), 16);
  return Buffer.concat([top("RF64", 0xFFFFFFFF), chunk("ds64", ds), rest]);
}

// the plan of one stem's download, or null: the group by name and size, every piece a clean WAV with
// the same fmt chunk. {header, pad, length, parts: [{path, size, mtime, off, len}], mtime}: the header,
// one zero byte after an odd data length, the whole file's length, where each piece's audio lies.
// files: the folder's [{name, size}]
async function DLZMOD_joinPlan(dirPath, files, stem) {
  const names = DLZMOD_joinNames(files, stem);
  if (!names) return null;
  const fs = require("fs");
  const parts = [];
  let first = null;
  for (const name of names) {
    const file = dirPath + "/" + name;
    let h;
    try {
      h = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      const st = await h.stat();
      const info = st.isFile() ? await DLZMOD_joinInfo(h, st.size) : null;
      if (!info || (first && !first.fmt.equals(info.fmt))) return null;
      first = first || info;
      parts.push({ path: file, size: st.size, mtime: st.mtimeMs, off: info.dataOff, len: info.dataLen });
    } catch (e) {
      return null;
    } finally {
      if (h) await h.close().catch(() => {});
    }
  }
  const data = parts.reduce((s, p) => s + p.len, 0);
  const header = DLZMOD_joinHeader(first.fmt, first.list, data);
  const pad = data & 1;
  return { header, pad, length: header.length + data + pad, parts, mtime: Math.max(...parts.map((p) => p.mtime)) };
}

// the plan's byte ranges that make [start, end] (inclusive), in order: [{buf} | {path, size, off, len}].
// A piece's range is its audio's bytes: off is where in the piece, len how many
function DLZMOD_joinSlices(plan, start, end) {
  const out = [];
  let at = 0;
  const take = (len, make) => {
    const a = Math.max(start, at), b = Math.min(end + 1, at + len);
    if (a < b) out.push(make(a - at, b - a));
    at += len;
  };
  take(plan.header.length, (o, n) => ({ buf: plan.header.subarray(o, o + n) }));
  for (const p of plan.parts) take(p.len, (o, n) => ({ path: p.path, size: p.size, mtime: p.mtime, off: p.off + o, len: n }));
  take(plan.pad, (o, n) => ({ buf: Buffer.alloc(n) }));
  return out;
}

// the validator that lets a browser resume: it changes when a piece does
function DLZMOD_joinTag(plan) {
  const sum = require("crypto").createHash("sha1");
  for (const p of plan.parts) sum.update(p.path + "\0" + p.size + "\0" + p.mtime + "\0");
  sum.update(String(plan.length));
  return "\"j" + sum.digest("hex").slice(0, 20) + "\"";
}

// the Range header as [start, end] inclusive, "all" (none, one the answer ignores: several ranges,
// a different unit, an If-Range that no longer matches), or "bad" (416)
function DLZMOD_joinRange(req, plan) {
  const h = req.headers || {};
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(h.range || "").trim());
  if (!h.range || !m || (m[1] === "" && m[2] === "")) return "all";
  const ir = h["if-range"];
  if (ir && ir !== DLZMOD_joinTag(plan) && ir !== new Date(Math.floor(plan.mtime / 1000) * 1000).toUTCString()) return "all";
  const last = plan.length - 1;
  if (m[1] === "") {
    const n = Number(m[2]);
    return n === 0 ? "bad" : [Math.max(0, plan.length - n), last];
  }
  const a = Number(m[1]), b = m[2] === "" ? last : Math.min(Number(m[2]), last);
  return a > b || a > last ? "bad" : [a, b];
}

// GET /dlzmod-rec/<sd|usb>/<recordings folder>/<stem>/joined: the pieces of <stem> as one WAV named
// <stem>.wav. Same rules as a single file (DLZMOD_recHttp): 503 while the mixer records, cut off
// when it starts. t: {root, dir, stem} from DLZMOD_joinTarget
async function DLZMOD_joinHttp(t, busy, req, res, end) {
  if (busy) return end(503, { "Retry-After": "30" });
  const dirPath = t.root + "/" + t.dir;
  const files = (await DLZMOD_recReal(dirPath)) ? await DLZMOD_recDirFiles(t.root, t.dir) : [];
  const plan = await DLZMOD_joinPlan(dirPath, files, t.stem);
  // gone while the checks ran: its "close" has passed, DLZMOD_recWatch would keep it for good
  if (req.socket && req.socket.destroyed) return;
  if (!plan) return end(404);
  const range = DLZMOD_joinRange(req, plan);
  if (range === "bad") return end(416, { "Content-Range": "bytes */" + plan.length });
  const [a, b] = range === "all" ? [0, plan.length - 1] : range;
  const name = t.stem + ".wav";
  res.writeHead(range === "all" ? 200 : 206, Object.assign({
    "Content-Type": "audio/wav", "Content-Length": b - a + 1, "Accept-Ranges": "bytes", "Cache-Control": "no-store",
    "ETag": DLZMOD_joinTag(plan), "Last-Modified": new Date(plan.mtime).toUTCString(),
    "Content-Disposition": "attachment; filename=\"" + name.replace(/[^\x20-\x7e]|["\\]/g, "_") + "\"; filename*=UTF-8''" +
      encodeURIComponent(name).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()),
  }, range === "all" ? {} : { "Content-Range": "bytes " + a + "-" + b + "/" + plan.length }));
  if (req.method === "HEAD") return res.end();
  DLZMOD_recWatch(res);
  await DLZMOD_joinSend(res, DLZMOD_joinSlices(plan, a, b));
}

// the slices to the socket in DLZMOD_JOIN.chunk pieces, with its backpressure. A piece that changed
// since the plan, a read that falls short or a recording that started ends the connection: the
// browser sees a broken download, never a wrong file
async function DLZMOD_joinSend(res, slices) {
  const fs = require("fs");
  for (const s of slices) {
    if (s.buf) {
      if (!(await DLZMOD_logsWrite(res, s.buf))) return;
      continue;
    }
    let h;
    try {
      h = await fs.promises.open(s.path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      const st = await h.stat();
      if (!st.isFile() || st.size !== s.size || st.mtimeMs !== s.mtime) throw new Error("changed: " + s.path);
      const buf = Buffer.alloc(Math.min(DLZMOD_JOIN.chunk, s.len));
      for (let done = 0; done < s.len; ) {
        if (DLZMOD_recNoRead() || res.destroyed) return res.destroy();
        const { bytesRead } = await h.read(buf, 0, Math.min(buf.length, s.len - done), s.off + done);
        if (!bytesRead) throw new Error("short read: " + s.path);
        // a copy: the socket may still hold it when buf is read into again
        if (!(await DLZMOD_logsWrite(res, Buffer.from(buf.subarray(0, bytesRead))))) return;
        done += bytesRead;
      }
    } catch (e) {
      console.error("dlzmod: joined download:", e.message);
      return res.destroy();
    } finally {
      if (h) await h.close().catch(() => {});
    }
  }
  res.end();
}

// /dlzmod-rec/<sd|usb>/<folder>/<stem>/joined (each part URL-encoded on its own) to {root, dir,
// stem}, or null; the stem as a piece's name needs it
function DLZMOD_joinTarget(p, roots) {
  const seg = String(p).split("/");
  if (seg.length !== 6 || seg[0] !== "" || seg[1] !== "dlzmod-rec" || seg[5] !== "joined") return null;
  let medium, dir, stem;
  try {
    [medium, dir, stem] = seg.slice(2, 5).map(decodeURIComponent);
  } catch (e) {
    return null;
  }
  const i = ["sd", "usb"].indexOf(medium);
  const root = i < 0 ? "" : roots[i];
  if (!root || root === "-" || !DLZMOD_REC_DIRS.includes(dir) || !stem || !DLZMOD_recShown(stem + "_1.wav")) return null;
  return { root, dir, stem };
}

// a medium's joinable recordings for the list: [{dir, stem, name, size, pieces, names}], size the
// joined file's length, names the pieces'. Reads the pieces' headers, so not while the mixer records
async function DLZMOD_joinList(root, dir, files) {
  const out = [];
  const here = files.filter((f) => f.dir === dir);
  for (const stem of DLZMOD_joinStems(here)) {
    const plan = await DLZMOD_joinPlan(root + "/" + dir, here, stem);
    if (plan) out.push({ dir, stem, name: stem + ".wav", size: plan.length, pieces: plan.parts.length, names: DLZMOD_joinNames(here, stem) });
  }
  return out;
}
