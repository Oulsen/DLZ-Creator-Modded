// Tests for dlzmod-server-join.js: a split recording downloaded as one WAV (#22)
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ctx, test, plain, recRes, gate, httpReq, pairIn, pairOne, cookie } = require("./harness");
const { DLZMOD_pairSet: pairSet, DLZMOD_recHttp: recHttp } = ctx;

const DIR = "DLZ_Creator_XS_Recordings";
const BASE = "/dlzmod-rec/sd/" + DIR + "/";
const FRAME = 6;   // stereo, 24 bit

// WAVE_FORMAT_EXTENSIBLE, 24 bit, 48 kHz, ch channels
const fmtChunk = (ch = 2, rate = 48000) => {
  const b = Buffer.alloc(40);
  b.writeUInt16LE(0xFFFE, 0);
  b.writeUInt16LE(ch, 2);
  b.writeUInt32LE(rate, 4);
  b.writeUInt32LE(rate * ch * 3, 8);
  b.writeUInt16LE(ch * 3, 12);
  b.writeUInt16LE(24, 14);
  b.writeUInt16LE(22, 16);
  b.writeUInt16LE(24, 18);
  Buffer.from("0100000000001000800000aa00389b71", "hex").copy(b, 24);
  return b;
};
const chunk = (id, body) => {
  const h = Buffer.alloc(8);
  h.write(id, 0, 4, "latin1");
  h.writeUInt32LE(body.length, 4);
  return Buffer.concat([h, body, Buffer.alloc(body.length & 1)]);
};
const LIST = Buffer.concat([Buffer.from("INFO"), chunk("ISFT", Buffer.from("dspserver\0"))]);
// a piece as dspserver closes it: RIFF, fmt, LIST/INFO, data; extra: chunks between LIST and data
const wav = (data, o = {}) => {
  const body = Buffer.concat([Buffer.from("WAVE"), chunk("fmt ", o.fmt || fmtChunk()), chunk("LIST", LIST),
    ...(o.extra || []), chunk("data", data)].filter(Boolean));
  const top = Buffer.alloc(8);
  top.write("RIFF", 0, 4, "latin1");
  top.writeUInt32LE(body.length, 4);
  return Buffer.concat([top, body]);
};
// frames counting up from from: a join in the wrong order or with a gap shows
const audio = (frames, from) => {
  const b = Buffer.alloc(frames * FRAME);
  for (let i = 0; i < b.length; i++) b[i] = (from * FRAME + i) % 251;
  return b;
};
const rig = (pieces, name = "REC_0042_otter") => {
  const sd = fs.mkdtempSync(path.join(os.tmpdir(), "dlzjoin-"));
  fs.mkdirSync(path.join(sd, DIR));
  pieces.forEach((buf, i) => fs.writeFileSync(path.join(sd, DIR, name + "_" + (i + 1) + ".wav"), buf));
  return sd;
};
// the pieces' audio in order, and the whole file's expected data region
const cut = (frames) => {
  let at = 0;
  return frames.map((n) => (at += n, audio(n, at - n)));
};
// the answer to one request: the status, headers, the body as one buffer
const get = (sd, p, o = {}) => {
  ctx.getDataKey = (k) => (o.keys || {})[k];
  const res = recRes();
  const out = [];
  res.write = (b) => (out.push(Buffer.from(b)), true);
  res.once = () => {};
  res.removeListener = () => {};
  res.writableLength = 0;
  res.end = (b) => {
    if (b) out.push(Buffer.from(b));
    res.ended = true;
    res.resolveDone(res);
  };
  res.done = new Promise((r) => (res.resolveDone = r));
  // a real answer closes when it is done; one left open keeps the recording watch's timer running into
  // other tests, which end with no getDataKey for it to ask
  res.done.then(() => setImmediate(() => res.emit("close")));
  const download = res.download;
  res.download = (...a) => (download(...a), res.resolveDone(res));
  res.destroy = () => {
    res.destroyed = true;
    res.emit("close");
    res.resolveDone(res);
  };
  recHttp(() => [sd, "-"])({ path: p, method: o.method || "GET", headers: o.headers || {}, socket: {} }, res, () => {});
  return res.done.then(() => Object.assign(res, { data: Buffer.concat(out) }));
};
const small = (f) => {
  const was = plain(ctx.DLZMOD_JOIN);
  ctx.DLZMOD_JOIN.minPiece = 100;
  try {
    return f();
  } finally {
    Object.assign(ctx.DLZMOD_JOIN, was);
  }
};
const smallAsync = async (f) => {
  const was = plain(ctx.DLZMOD_JOIN);
  ctx.DLZMOD_JOIN.minPiece = 100;
  try {
    return await f();
  } finally {
    Object.assign(ctx.DLZMOD_JOIN, was);
  }
};
const names = (list, stem) => plain(ctx.DLZMOD_joinNames(list.map((x) => (typeof x === "string" ? { name: x, size: 1000 } : x)), stem));

test("join: a group is _1 .. _N without a gap, N at least 2, every piece but the last at the size limit", () => {
  small(() => {
    assert.deepStrictEqual(names(["a_1.wav", "a_2.wav"], "a"), ["a_1.wav", "a_2.wav"]);
    assert.deepStrictEqual(names(["a_3.wav", "a_1.wav", "a_2.wav", "b_1.wav"], "a"), ["a_1.wav", "a_2.wav", "a_3.wav"], "in order");
    assert.deepStrictEqual(names(["a_9.wav", "a_10.wav", "a_1.wav", "a_2.wav", "a_3.wav", "a_4.wav", "a_5.wav", "a_6.wav", "a_7.wav",
      "a_8.wav"], "a").length, 10, "_10 after _9, not after _1");
    assert.deepStrictEqual(names([{ name: "a_1.wav", size: 1000 }, { name: "a_2.wav", size: 3 }], "a"), ["a_1.wav", "a_2.wav"],
      "the last may be short");
    for (const [list, why] of [[["a_1.wav"], "one piece"], [["a_2.wav", "a_3.wav"], "no _1"], [["a_1.wav", "a_3.wav"], "a gap"],
      [["a_1.wav", "a_2.wav", "a_4.wav"], "a gap later"], [["a_01.wav", "a_02.wav"], "leading zeros"],
      [["a_0.wav", "a_1.wav"], "_0"], [["a_1.wav", "a_1.WAV", "a_2.wav"], "a number twice"],
      [["a_1.wav", "a_2.wav.unfinished"], "unfinished"], [["a_1.wav", "a_x.wav"], "no number"], [["a_1.wav", "a_2.mp3"], "not wav"],
      [["a_1.wav", "b_2.wav"], "two stems"], [["a_1.wav", "a_2.wav", "a.wav"], "plus the plain name, still a group"]]) {
      const got = names(list, "a");
      if (why.includes("still a group")) assert.ok(got, why);
      else assert.strictEqual(got, null, why);
    }
    // an owner's own foo_1 / foo_2: too small to be pieces of a split
    assert.strictEqual(names([{ name: "foo_1.wav", size: 99 }, { name: "foo_2.wav", size: 5000 }], "foo"), null, "first piece short");
    assert.strictEqual(names([{ name: "foo_1.wav", size: 5000 }, { name: "foo_2.wav", size: 5000 }, { name: "foo_3.wav", size: 99 },
      { name: "foo_4.wav", size: 99 }], "foo"), null, "a middle piece short");
    assert.deepStrictEqual(plain(ctx.DLZMOD_joinStems([{ name: "x_1.wav", size: 1000 }, { name: "x_2.wav", size: 1 },
      { name: "y_1.wav", size: 1 }, { name: "y_2.wav", size: 1 }, { name: "z.wav", size: 1 }])), ["x"]);
  });
  assert.strictEqual(ctx.DLZMOD_JOIN.minPiece, 2e9, "the real floor: a margin under 2 GiB");
  assert.strictEqual(names([{ name: "a_1.wav", size: 2e9 - 1 }, { name: "a_2.wav", size: 5 }], "a"), null);
  assert.ok(names([{ name: "a_1.wav", size: 2e9 }, { name: "a_2.wav", size: 5 }], "a"));
  assert.ok(names([{ name: "a_1.wav", size: 2 ** 31 - 1 }, { name: "a_2.wav", size: 5 }], "a"), "a piece closed just under 2 GiB");
  assert.ok(names([{ name: "a_1.wav", size: 2 ** 31 + 4096 }, { name: "a_2.wav", size: 5 }], "a"), "a little over");
});

const parseHeader = (b) => {
  const out = { top: b.toString("latin1", 0, 4), riff: b.readUInt32LE(4), chunks: [] };
  assert.strictEqual(b.toString("latin1", 8, 12), "WAVE");
  for (let pos = 12; pos + 8 <= b.length;) {
    const id = b.toString("latin1", pos, pos + 4), len = b.readUInt32LE(pos + 4);
    out.chunks.push({ id, len, off: pos + 8 });
    if (id === "data") break;
    pos += 8 + len + (len & 1);
  }
  return out;
};
const listBuf = chunk("LIST", LIST);

test("join: the header is plain RIFF under 4 GiB, with the fmt and LIST chunks and the data offset after them", () => {
  const data = 3 * 1000 * FRAME;
  const h = ctx.DLZMOD_joinHeader(fmtChunk(), listBuf, data);
  const p = parseHeader(h);
  assert.strictEqual(p.top, "RIFF");
  assert.deepStrictEqual(p.chunks.map((c) => c.id), ["fmt ", "LIST", "data"]);
  assert.strictEqual(p.chunks[0].len, 40);
  assert.ok(h.subarray(p.chunks[0].off, p.chunks[0].off + 40).equals(fmtChunk()), "fmt as the pieces have it");
  assert.ok(h.subarray(p.chunks[1].off - 8, p.chunks[1].off + p.chunks[1].len).equals(listBuf.subarray(0, 8 + p.chunks[1].len)));
  assert.strictEqual(p.chunks[2].len, data);
  assert.strictEqual(p.chunks[2].off, h.length, "data's own size field is the header's last 8 bytes");
  assert.strictEqual(p.riff, h.length - 8 + data, "RIFF size: the file less 8");
  // no LIST: a header without it
  assert.deepStrictEqual(parseHeader(ctx.DLZMOD_joinHeader(fmtChunk(), null, data)).chunks.map((c) => c.id), ["fmt ", "data"]);
  // an odd data length (mono, 24 bit): the RIFF size counts the pad byte
  const odd = ctx.DLZMOD_joinHeader(fmtChunk(1), null, 7);
  assert.strictEqual(odd.readUInt32LE(4), odd.length - 8 + 8, "7 bytes and 1 pad");
  // the largest that still fits, and the first that does not
  const room = 0xFFFFFFFF - 1 - (ctx.DLZMOD_joinHeader(fmtChunk(), null, 0).length - 8);
  assert.strictEqual(ctx.DLZMOD_joinHeader(fmtChunk(), null, room - (room % FRAME)).toString("latin1", 0, 4), "RIFF");
  assert.strictEqual(ctx.DLZMOD_joinHeader(fmtChunk(), null, FRAME * Math.ceil(2 ** 32 / FRAME)).toString("latin1", 0, 4), "RF64", "4 GiB of audio");
});

test("join: the header is RF64 with a ds64 chunk from 4 GiB, its sizes and sample count right", () => {
  const data = 18 * 2 ** 30 + FRAME * 5;
  const h = ctx.DLZMOD_joinHeader(fmtChunk(), listBuf, data);
  assert.strictEqual(h.toString("latin1", 0, 4), "RF64");
  assert.strictEqual(h.readUInt32LE(4), 0xFFFFFFFF);
  const p = parseHeader(h);
  assert.deepStrictEqual(p.chunks.map((c) => c.id), ["ds64", "fmt ", "LIST", "data"], "ds64 first");
  assert.strictEqual(p.chunks[0].len, 28);
  const ds = p.chunks[0].off;
  assert.strictEqual(h.readBigUInt64LE(ds), BigInt(h.length + data - 8), "riffSize");
  assert.strictEqual(h.readBigUInt64LE(ds + 8), BigInt(data), "dataSize");
  assert.strictEqual(h.readBigUInt64LE(ds + 16), BigInt(data / FRAME), "sampleCount");
  assert.strictEqual(h.readUInt32LE(ds + 24), 0, "no table");
  assert.strictEqual(p.chunks[3].len, 0xFFFFFFFF, "the data chunk's own size says: see ds64");
  assert.strictEqual(p.chunks[3].off, h.length, "the audio starts right after the header");
  assert.ok(h.subarray(p.chunks[1].off, p.chunks[1].off + 40).equals(fmtChunk()));
  // 14 channels as the fmt chunk says
  const wide = ctx.DLZMOD_joinHeader(fmtChunk(14), null, 14 * 3 * 2 ** 28);
  assert.strictEqual(wide.readBigUInt64LE(parseHeader(wide).chunks[0].off + 16), BigInt(2 ** 28));
});

test("join: a piece's chunks are walked, not assumed: LIST anywhere, extra chunks, a bad or odd header makes it unusable", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzjoin-info-"));
  const info = async (buf) => {
    const f = path.join(dir, "p.wav");
    fs.writeFileSync(f, buf);
    const h = await fs.promises.open(f, "r");
    try {
      return await ctx.DLZMOD_joinInfo(h, buf.length);
    } finally {
      await h.close();
    }
  };
  const a = audio(10, 0);
  const ok = await info(wav(a));
  assert.deepStrictEqual([ok.dataLen, wav(a).subarray(ok.dataOff).equals(a)], [60, true]);
  assert.ok(ok.fmt.equals(fmtChunk()) && ok.list, "fmt and LIST kept");
  const junk = chunk("bext", Buffer.alloc(13));
  const withJunk = await info(wav(a, { extra: [junk] }));
  assert.strictEqual(wav(a, { extra: [junk] }).subarray(withJunk.dataOff, withJunk.dataOff + 60).equals(a), true, "past an odd chunk's pad");
  // a file with trailing chunks after data: only the data counts
  const trailing = Buffer.concat([wav(a), chunk("cue ", Buffer.alloc(4))]);
  assert.strictEqual((await info(trailing)).dataLen, 60);
  const bad = {
    "not RIFF": Buffer.concat([Buffer.from("RIFX"), wav(a).subarray(4)]),
    "not WAVE": Buffer.concat([wav(a).subarray(0, 8), Buffer.from("AVI "), wav(a).subarray(12)]),
    "too short": wav(a).subarray(0, 11),
    "data cut short": wav(a).subarray(0, wav(a).length - 1),
    "data before fmt": Buffer.concat([wav(a).subarray(0, 12), chunk("data", a)]),
    "no data chunk": wav(a).subarray(0, wav(a).length - 68),
    "fmt too small": wav(a, { fmt: Buffer.alloc(12) }),
    "block align 0": wav(a, { fmt: Object.assign(fmtChunk(), {}).fill(0, 12, 14) }),
    "not whole frames": wav(Buffer.alloc(61)),
    "data size over the file": (() => {
      const b = wav(a);
      b.writeUInt32LE(0xFFFFFFFF, b.length - 60 - 4);
      return b;
    })(),
    "endless chunk walk": Buffer.concat([wav(a).subarray(0, 12), ...Array.from({ length: 60 }, () => chunk("junk", Buffer.alloc(0))), wav(a).subarray(12)]),
  };
  for (const [why, buf] of Object.entries(bad)) assert.strictEqual(await info(buf), null, why);
});

const joinPlan = async (sd, stem = "REC_0042_otter") => {
  const files = await ctx.DLZMOD_recDirFiles(sd, DIR);
  return ctx.DLZMOD_joinPlan(sd + "/" + DIR, files, stem);
};
test("join: the plan's slices follow the file order and the Range offsets cut them exactly", async () => {
  await smallAsync(async () => {
    const [a, b, c] = cut([40, 25, 7]);
    const sd = rig([wav(a), wav(b), wav(c)]);
    const plan = await joinPlan(sd);
    const whole = Buffer.concat([plan.header, a, b, c]);
    assert.strictEqual(plan.length, whole.length);
    assert.deepStrictEqual(plain(plan.parts.map((p) => p.len)), [240, 150, 42]);
    assert.deepStrictEqual(plain(ctx.DLZMOD_joinSlices(plan, 0, plan.length - 1).map((s) => (s.buf ? "header" : path.basename(s.path)))),
      ["header", "REC_0042_otter_1.wav", "REC_0042_otter_2.wav", "REC_0042_otter_3.wav"], "in order");
    const read = (s) => (s.buf ? Buffer.from(s.buf) : fs.readFileSync(s.path).subarray(s.off, s.off + s.len));
    const bytes = (x, y) => Buffer.concat(ctx.DLZMOD_joinSlices(plan, x, y).map(read));
    for (const [x, y] of [[0, plan.length - 1], [0, 0], [plan.length - 1, plan.length - 1], [5, plan.header.length + 3],
      [plan.header.length - 1, plan.header.length], [plan.header.length + 239, plan.header.length + 240],
      [plan.header.length + 389, plan.header.length + 390], [plan.header.length + 100, plan.length - 2]]) {
      assert.ok(bytes(x, y).equals(whole.subarray(x, y + 1)), x + "-" + y);
    }
    assert.deepStrictEqual(plain(ctx.DLZMOD_joinSlices(plan, plan.header.length, plan.header.length + 239).map((s) => [path.basename(s.path), s.len])),
      [["REC_0042_otter_1.wav", 240]], "exactly the first piece's audio, no header slice");
    const first = ctx.DLZMOD_joinSlices(plan, plan.header.length, plan.header.length)[0];
    assert.strictEqual(first.off, plan.parts[0].off, "the piece's own data offset, not 0");
  });
});

test("join: a download joins the pieces into one WAV: Content-Length exact, header, audio in order, nothing else", async () => {
  await smallAsync(async () => {
    const [a, b, c] = cut([40, 25, 7]);
    const sd = rig([wav(a), wav(b), wav(c)]);
    const before = fs.readdirSync(path.join(sd, DIR)).sort();
    const r = await get(sd, BASE + "REC_0042_otter/joined");
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.headers["Content-Length"], r.data.length, "exact");
    assert.strictEqual(r.headers["Content-Type"], "audio/wav");
    assert.match(r.headers["Content-Disposition"], /^attachment; filename="REC_0042_otter\.wav"; filename\*=UTF-8''REC_0042_otter\.wav$/);
    assert.strictEqual(r.headers["Accept-Ranges"], "bytes");
    assert.strictEqual(r.headers["Cache-Control"], "no-store");
    const p = parseHeader(r.data);
    assert.strictEqual(p.top, "RIFF");
    assert.strictEqual(p.riff, r.data.length - 8);
    assert.ok(r.data.subarray(p.chunks.at(-1).off).equals(Buffer.concat([a, b, c])), "the audio, one piece after the other");
    assert.deepStrictEqual(fs.readdirSync(path.join(sd, DIR)).sort(), before, "nothing written");
    assert.ok(fs.readFileSync(path.join(sd, DIR, "REC_0042_otter_2.wav")).equals(wav(b)), "the pieces as they were");
    fs.writeFileSync(path.join(os.tmpdir(), "dlzjoin-riff.wav"), r.data);
  });
});

test("join: from the RIFF limit the same download is RF64, field by field", async () => {
  await smallAsync(async () => {
    const [a, b] = cut([40, 25]);
    const sd = rig([wav(a), wav(b)]);
    ctx.DLZMOD_JOIN.riffMax = 100;
    try {
      const r = await get(sd, BASE + "REC_0042_otter/joined");
      assert.strictEqual(r.headers["Content-Length"], r.data.length);
      const h = r.data, p = parseHeader(h);
      assert.strictEqual(h.toString("latin1", 0, 4), "RF64");
      assert.deepStrictEqual(p.chunks.map((c) => c.id), ["ds64", "fmt ", "LIST", "data"]);
      assert.strictEqual(h.readBigUInt64LE(p.chunks[0].off), BigInt(h.length - 8));
      assert.strictEqual(h.readBigUInt64LE(p.chunks[0].off + 8), 390n);
      assert.strictEqual(h.readBigUInt64LE(p.chunks[0].off + 16), 65n);
      assert.strictEqual(p.chunks[3].len, 0xFFFFFFFF);
      assert.ok(h.subarray(p.chunks[3].off).equals(Buffer.concat([a, b])));
      fs.writeFileSync(path.join(os.tmpdir(), "dlzjoin-rf64.wav"), h);
    } finally {
      ctx.DLZMOD_JOIN.riffMax = 0xFFFFFFFF;
    }
  });
});

test("join: Range requests give exactly those bytes; a bad range is 416; If-Range that no longer matches gives all", async () => {
  await smallAsync(async () => {
    const [a, b] = cut([40, 25]);
    const sd = rig([wav(a), wav(b)]);
    const full = await get(sd, BASE + "REC_0042_otter/joined");
    const L = full.data.length, tag = full.headers.ETag;
    assert.ok(tag && full.headers["Last-Modified"]);
    const range = (r, extra = {}) => get(sd, BASE + "REC_0042_otter/joined", { headers: Object.assign({ range: r }, extra) });
    for (const [r, x, y] of [["bytes=10-99", 10, 99], ["bytes=100-", 100, L - 1], ["bytes=-50", L - 50, L - 1], ["bytes=0-0", 0, 0],
      ["bytes=" + (L - 1) + "-", L - 1, L - 1], ["bytes=5-" + (L + 1000), 5, L - 1], ["bytes=-" + (L + 5), 0, L - 1]]) {
      const got = await range(r);
      assert.strictEqual(got.status, 206, r);
      assert.strictEqual(got.headers["Content-Range"], "bytes " + x + "-" + y + "/" + L, r);
      assert.strictEqual(got.headers["Content-Length"], y - x + 1);
      assert.ok(got.data.equals(full.data.subarray(x, y + 1)), r);
    }
    for (const r of ["bytes=" + L + "-", "bytes=50-10", "bytes=-0"]) {
      const got = await range(r);
      assert.strictEqual(got.status, 416, r);
      assert.strictEqual(got.headers["Content-Range"], "bytes */" + L);
    }
    for (const r of ["bytes=0-1,5-6", "items=1-2", "bytes=-", "garbage"]) assert.strictEqual((await range(r)).status, 200, r + " ignored");
    assert.strictEqual((await range("bytes=10-19", { "if-range": tag })).status, 206, "the validator still matches: the part");
    assert.strictEqual((await range("bytes=10-19", { "if-range": "\"other\"" })).status, 200, "a changed file: all of it");
    const head = await get(sd, BASE + "REC_0042_otter/joined", { method: "HEAD" });
    assert.strictEqual(head.status, 200);
    assert.strictEqual(head.headers["Content-Length"], L);
    assert.strictEqual(head.data.length, 0, "no body");
  });
});

test("join: a group that is no group is 404, its pieces stay downloadable on their own", async () => {
  await smallAsync(async () => {
    const [a, b, c] = cut([40, 25, 7]);
    const cases = {
      "another fmt in a piece": [wav(a), wav(b, { fmt: fmtChunk(2, 44100) }), wav(c)],
      "another channel count": [wav(a), wav(b, { fmt: fmtChunk(1) }), wav(c)],
      "a piece with a broken header": [wav(a), Buffer.concat([Buffer.from("junkjunk"), wav(b)]), wav(c)],
      "data past the end": [wav(a), wav(b).subarray(0, 100), wav(c)],
      "a piece too small to be a split": [wav(a).subarray(0, 60 - 0), wav(b)],
    };
    for (const [why, pieces] of Object.entries(cases)) {
      const sd = rig(pieces);
      assert.strictEqual((await get(sd, BASE + "REC_0042_otter/joined")).status, 404, why);
      const one = await get(sd, BASE + "REC_0042_otter_1.wav");
      assert.ok(one.sent && one.sent.name === "REC_0042_otter_1.wav", why + ": the piece itself");
      const list = JSON.parse((await get(sd, "/dlzmod-rec")).data);
      assert.deepStrictEqual(plain(list.media[0].joined), [], why + ": not offered");
    }
    // a gap, a stem that is not there, a piece that is a link, a piece still being written
    const sd = rig([wav(a), wav(b), wav(c)]);
    fs.renameSync(path.join(sd, DIR, "REC_0042_otter_2.wav"), path.join(sd, DIR, "REC_0042_otter_4.wav"));
    assert.strictEqual((await get(sd, BASE + "REC_0042_otter/joined")).status, 404, "a gap");
    assert.strictEqual((await get(sd, BASE + "nothing/joined")).status, 404);
    fs.renameSync(path.join(sd, DIR, "REC_0042_otter_4.wav"), path.join(sd, DIR, "REC_0042_otter_2.wav.unfinished"));
    assert.strictEqual((await get(sd, BASE + "REC_0042_otter/joined")).status, 404, "the last still unfinished");
    // every piece must be a plain file, not a link (a stick may be ext4)
    const lk = rig([wav(a), wav(b)]);
    const real = path.join(lk, "outside.wav");
    fs.renameSync(path.join(lk, DIR, "REC_0042_otter_2.wav"), real);
    let linked = true;
    try {
      fs.symlinkSync(real, path.join(lk, DIR, "REC_0042_otter_2.wav"), "file");
    } catch (e) {
      linked = false;
    }
    if (linked) assert.strictEqual((await get(lk, BASE + "REC_0042_otter/joined")).status, 404, "a linked piece");
  });
  // the real limit: two small pieces of an owner's own are no group
  const sd = rig([wav(audio(10, 0)), wav(audio(10, 10))], "foo");
  assert.strictEqual((await get(sd, BASE + "foo/joined")).status, 404);
  assert.deepStrictEqual(plain(JSON.parse((await get(sd, "/dlzmod-rec")).data).media[0].joined), []);
});

test("join: the list offers each split recording once, with its pieces and the joined size; none while the mixer records", async () => {
  await smallAsync(async () => {
    const [a, b] = cut([40, 25]);
    const sd = rig([wav(a), wav(b)]);
    fs.writeFileSync(path.join(sd, DIR, "Band take.wav"), wav(audio(5, 0)));
    const list = JSON.parse((await get(sd, "/dlzmod-rec")).data);
    const plan = await joinPlan(sd);
    assert.deepStrictEqual(plain(list.media[0].joined), [{ dir: DIR, stem: "REC_0042_otter", name: "REC_0042_otter.wav", size: plan.length,
      pieces: 2, names: ["REC_0042_otter_1.wav", "REC_0042_otter_2.wav"] }]);
    assert.strictEqual(list.media[0].files.length, 3, "the pieces stay listed");
    const busy = JSON.parse((await get(sd, "/dlzmod-rec", { keys: { hw_rec: 1 } })).data);
    assert.deepStrictEqual(plain(busy.media[0].joined), [], "no piece is read while recording");
  });
});

test("join: 503 while the mixer records, cut off when it starts, no piece opened", async () => {
  await smallAsync(async () => {
    const sd = rig([wav(audio(40, 0)), wav(audio(25, 40))]);
    const busy = await get(sd, BASE + "REC_0042_otter/joined", { keys: { hw_rec: 1 } });
    assert.strictEqual(busy.status, 503);
    assert.strictEqual(busy.headers["Retry-After"], "30");
    assert.strictEqual(busy.data.length, 0);
    // a recording starts halfway: the connection ends, the rest is not sent
    const keys = {};
    ctx.DLZMOD_JOIN.chunk = 16;
    try {
      ctx.getDataKey = (k) => keys[k];
      const res = recRes();
      const out = [];
      res.write = (b) => {
        out.push(Buffer.from(b));
        if (out.length === 3) keys.hw_rec = 1;
        return true;
      };
      res.once = () => {};
      res.removeListener = () => {};
      res.end = () => {
        res.ended = true;
      };
      const done = new Promise((r) => res.on("close", r));
      recHttp(() => [sd, "-"])({ path: BASE + "REC_0042_otter/joined", method: "GET", headers: {}, socket: {} }, res, () => {});
      await done;
      assert.ok(res.destroyed && !res.ended, "cut off, not finished as a good answer");
      assert.ok(Buffer.concat(out).length < res.headers["Content-Length"]);
    } finally {
      ctx.DLZMOD_JOIN.chunk = 65536;
    }
    assert.ok(![...ctx.DLZMOD_recWatchState.running].some((r) => r.destroyed), "no longer watched");
  });
});

test("join: a piece that changes under a running download ends the connection, never a wrong file", async () => {
  await smallAsync(async () => {
    const sd = rig([wav(audio(40, 0)), wav(audio(25, 40))]);
    const res = recRes();
    const out = [];
    ctx.getDataKey = () => undefined;
    res.write = (b) => {
      out.push(Buffer.from(b));
      // after the header: the second piece grows
      if (out.length === 1) fs.appendFileSync(path.join(sd, DIR, "REC_0042_otter_2.wav"), "x");
      return true;
    };
    res.once = () => {};
    res.removeListener = () => {};
    res.end = () => {
      res.ended = true;
    };
    const done = new Promise((r) => res.on("close", r));
    // the first piece's audio is sent whole (the first write is the header); the second is then opened
    ctx.DLZMOD_JOIN.chunk = 1 << 20;
    recHttp(() => [sd, "-"])({ path: BASE + "REC_0042_otter/joined", method: "GET", headers: {}, socket: {} }, res, () => {});
    await done;
    ctx.DLZMOD_JOIN.chunk = 65536;
    assert.ok(res.destroyed && !res.ended);
  });
});

test("join: only a paired device reaches the joined download; the path takes no tricks", () => {
  pairIn("join");
  pairSet(true);
  const p = "/dlzmod-rec/sd/" + DIR + "/REC_0042_otter/joined";
  assert.strictEqual(gate(httpReq("192.168.1.50", p)).status, 403, "not paired");
  const token = pairOne();
  assert.strictEqual(gate(httpReq("192.168.1.50", p, { headers: { cookie: cookie(token) } })), "next");
  const target = (x) => plain(ctx.DLZMOD_joinTarget(x, ["/m/sd", "/m/usb"]));
  assert.deepStrictEqual(target(p), { root: "/m/sd", dir: DIR, stem: "REC_0042_otter" });
  assert.deepStrictEqual(target("/dlzmod-rec/usb/" + DIR + "/a%20b/joined").stem, "a b");
  for (const x of ["/dlzmod-rec/sd/" + DIR + "/%2e%2e/joined", "/dlzmod-rec/sd/" + DIR + "/a%2Fb/joined", "/dlzmod-rec/sd/" + DIR + "/a/b",
    "/dlzmod-rec/sd/other/a/joined", "/dlzmod-rec/hd/" + DIR + "/a/joined", "/dlzmod-rec/sd/" + DIR + "/a/joined/x", "/dlzmod-rec/sd/" + DIR + "/%00/joined",
    "/dlzmod-rec/sd/" + DIR + "/%E0%A4%A/joined",
    "/dlzmod-rec/sd/" + DIR + "//joined", "/dlzmod-rec/sd/" + DIR + "/.a/joined"]) {
    assert.strictEqual(ctx.DLZMOD_joinTarget(x, ["/m/sd", "/m/usb"]), null, x);
  }
  assert.strictEqual(ctx.DLZMOD_joinTarget(p, ["-", "-"]), null, "no medium mounted");
  pairSet(false);
});
test("join: no download of these tests is left open", async () => {
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(ctx.DLZMOD_recWatchState.running.size, 0);
  assert.strictEqual(ctx.DLZMOD_recWatchState.timer, null, "the watch's timer stopped with the last one");
});
