// Tests for dlzmod-server-icons.js: the channel icons' names, read from the UI's own font
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const { ctx, plain, test, remoteTo, sendTo, PHONE, SCREEN, ROOTS, HANDLERS } = require("./harness");

const u16 = (...v) => Buffer.from(v.flatMap((x) => [(x >> 8) & 255, x & 255]));
const u32 = (v) => Buffer.from([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);

// a cmap with the Unicode (3,1) format 4 subtable: one segment per code point, but for a run of two
// that goes through the glyph id array
function cmapOf(map, o = {}) {
  const segs = [...map].sort((a, b) => a[0] - b[0]).map(([cp, g]) => ({ first: cp, last: cp, g }));
  const at = segs.findIndex((s, i) => i + 1 < segs.length && segs[i + 1].first === s.first + 1);
  const arr = o.run ? [segs.splice(at, 2)] : [];
  const runSeg = arr.length ? { first: arr[0][0].first, last: arr[0][1].last, ids: [arr[0][0].g, arr[0][1].g] } : null;
  const all = (runSeg ? [runSeg] : []).concat(segs).concat([{ first: 0xffff, last: 0xffff, g: 1 }]);
  const n = all.length;
  const ends = all.map((s) => u16(s.last)), starts = all.map((s) => u16(s.first));
  const deltas = all.map((s) => u16(s.ids ? 0 : (s.g - s.first) & 0xffff));
  // idRangeOffset: from its own entry to the glyph id array that follows all the offsets
  const offs = all.map((s, i) => u16(s.ids ? 2 * (n - i) : 0));
  const body = Buffer.concat([u16(4, 0, 0, 2 * n, 0, 0, 0), ...ends, u16(0), ...starts, ...deltas, ...offs,
    ...(runSeg ? runSeg.ids.map((g) => u16(g)) : [])]);
  body.writeUInt16BE(body.length, 2);
  const sub = o.platform || [3, 1];
  return Buffer.concat([u16(0, 1, sub[0], sub[1]), u32(12), body]);
}

// a post table, format 2: glyph 0 has a standard name, the others their own
function postOf(names, o = {}) {
  // a number is the glyph's standard name by index (14 is "plus"), as a post table refers to them
  const own = names.filter((n) => typeof n === "string").map((n) => Buffer.concat([Buffer.from([n.length]), Buffer.from(n, "latin1")]));
  const head = Buffer.concat([u32(o.version || 0x20000), Buffer.alloc(28), u16(names.length + 1), u16(0),
    ...names.map((n, i) => u16(typeof n === "number" ? n : 258 + names.slice(0, i).filter((x) => typeof x === "string").length)),
    ...own]);
  return head;
}

// a WOFF 1 file of these tables (zlib, or stored when that is not smaller, as the format has it)
function woffOf(tables) {
  const tags = Object.keys(tables).sort();
  let off = 44 + 20 * tags.length;
  const dir = [], data = [];
  for (const tag of tags) {
    const orig = tables[tag], z = zlib.deflateSync(orig);
    const use = z.length < orig.length ? z : orig;
    dir.push(Buffer.concat([Buffer.from(tag, "latin1"), u32(off), u32(use.length), u32(orig.length), u32(0)]));
    data.push(use, Buffer.alloc((4 - use.length % 4) % 4));
    off += use.length + (4 - use.length % 4) % 4;
  }
  const head = Buffer.concat([Buffer.from("wOFF"), u32(0x10000), u32(off), u16(tags.length), u16(0), u32(0), u32(0),
    u32(0), u32(0), u32(0), u32(0), u32(0)]);
  return Buffer.concat([head, ...dir, ...data]);
}

const ICONS = [["microphone", 0xf130], ["headphones", 0xf025], ["cat", 0xf6be], ["alt-mic", 0xe001], [14, 0xf067],
  [146, 0xf534]];
const fontOf = (icons = ICONS, o = {}) => {
  // glyph 1.. in the order given; a glyph on ASCII ("A") and one with a standard name sit between
  const names = icons.map((i) => i[0]).concat(["ascii-a"]);   // a glyph on "A" (U+0041) is no icon
  const map = new Map(icons.map((i, k) => [i[1], k + 1]));
  map.set(0x41, icons.length + 1);
  return woffOf({ cmap: cmapOf(map, o), post: postOf(names), head: Buffer.alloc(54) });
};
const fileOf = (buf) => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dlzicons-")), "font.woff");
  if (buf) fs.writeFileSync(f, buf);
  return f;
};
const fresh = () => {
  ctx.DLZMOD_iconCache = null;
};

test("icon names: a WOFF's names come with their code points, by name, private use only", () => {
  const list = plain(ctx.DLZMOD_iconList(fontOf()));
  assert.deepStrictEqual(list, [["alt-mic", 0xe001], ["cat", 0xf6be], ["headphones", 0xf025], ["infinity", 0xf534],
    ["microphone", 0xf130], ["plus", 0xf067]]);   // plus and infinity: standard names by index
});
test("icon names: a run of code points that goes through the glyph id array is read too", () => {
  const icons = [["bell", 0xf100], ["comment", 0xf101], ["film", 0xf200]];
  const list = plain(ctx.DLZMOD_iconList(fontOf(icons, { run: true })));
  assert.deepStrictEqual(list, [["bell", 0xf100], ["comment", 0xf101], ["film", 0xf200]]);
});
test("icon names: a table that is stored, not deflated, reads as well", () => {
  const tiny = woffOf({ cmap: cmapOf(new Map([[0xf000, 1]])), post: postOf(["a"]) });
  assert.deepStrictEqual(plain(ctx.DLZMOD_iconList(tiny)), [["a", 0xf000]]);
});
test("icon names: what is not a usable font is refused, each with its own reason", () => {
  const bad = (buf, re) => assert.throws(() => ctx.DLZMOD_iconList(buf), re);
  bad(Buffer.from("not a font at all, not even close to one, no"), /not a WOFF 1/);
  bad(Buffer.from("wOFF"), /not a WOFF 1/);
  const head = (n) => Buffer.concat([Buffer.from("wOFF"), u32(0x10000), u32(0), u16(n), Buffer.alloc(30)]);
  bad(head(200), /table directory/);
  const lie = Buffer.concat([head(1), Buffer.from("cmap"), u32(100000), u32(50), u32(50), u32(0)]);
  bad(lie, /bad table/);
  bad(woffOf({ head: Buffer.alloc(54) }), /no cmap or post/);
  bad(woffOf({ cmap: cmapOf(new Map([[0xf000, 1]]), { platform: [1, 0] }), post: postOf(["a"]) }), /no Unicode cmap/);
  bad(woffOf({ cmap: cmapOf(new Map([[0xf000, 1]])), post: postOf(["a"], { version: 0x30000 }) }), /no glyph names/);
  const zero = Buffer.concat([Buffer.from("wOFF"), u32(0x10000), u32(0), u16(1), Buffer.alloc(30),
    Buffer.from("cmap"), u32(44 + 20), u32(3), u32(9), u32(0), Buffer.from("abc")]);
  assert.throws(() => ctx.DLZMOD_iconList(zero));   // zlib refuses the bytes
});
test("icon names: read once, kept for the start, and a font that cannot be read leaves no names and says so", () => {
  fresh();
  const file = fileOf(fontOf());
  const p = { woff: file };
  const first = plain(ctx.DLZMOD_iconNames(p));
  assert.strictEqual(first.names.length, 6);
  assert.strictEqual(first.why, undefined);
  fs.unlinkSync(file);
  assert.deepStrictEqual(plain(ctx.DLZMOD_iconNames(p)), first, "from the cache: the file is not read again");
  fresh();
  const gone = plain(ctx.DLZMOD_iconNames(p));
  assert.deepStrictEqual(gone, { names: [], why: "The icon names could not be read." });
  assert.strictEqual(ctx.DLZMOD_iconCache, null, "a failed read is not kept: the next ask tries again");
  assert.deepStrictEqual(plain(ctx.DLZMOD_iconNames({ woff: fileOf(Buffer.from("garbage garbage garbage garbage garbage garbage")) })).names, []);
  assert.deepStrictEqual(plain(ctx.DLZMOD_iconNames({ woff: fileOf(fontOf([])) })).names, [], "a font without icons");
  const big = fileOf(Buffer.alloc(3 << 20));
  assert.deepStrictEqual(plain(ctx.DLZMOD_iconNames({ woff: big })).names, [], "a file far larger than the font");
  fresh();
});
test("icon names: the font's own path is the UI's Solid font", () => {
  assert.strictEqual(ctx.DLZMOD_iconPaths().woff, "/srv/fonts/fa/fa-solid-900.woff");
  assert.strictEqual(ctx.DLZMOD_iconPaths({ woff: "/x.woff" }).woff, "/x.woff");
});
test("icon names: DLZMOD_ICONS answers the sender with the list, and a failing connection does not throw", () => {
  fresh();
  const sent = [];
  ctx.DLZMOD_icons({}, remoteTo(sent), { woff: fileOf(fontOf()) });
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].cmd, "DLZMOD_ICONS_LIST");
  assert.strictEqual(sent[0].data.names.length, 6);
  assert.deepStrictEqual(sent[0].data.names[0], ["alt-mic", 0xe001]);
  assert.doesNotThrow(() => ctx.DLZMOD_icons({}, () => {
    throw new Error("closed");
  }, { woff: fileOf(fontOf()) }));
  fresh();
});
test("icon names: any client may ask, the screen, a phone and a browser alike", () => {
  const handlers = Object.assign({ DLZMOD_ICONS: () => {} }, HANDLERS);
  for (const who of [sendTo([]), remoteTo([]), Object.assign(remoteTo([]), { dlzmodPaired: true })]) {
    assert.strictEqual(ctx.DLZMOD_cmdAllowed(handlers, "DLZMOD_ICONS", {}, who, ROOTS), "");
  }
  assert.ok(PHONE !== undefined && SCREEN !== undefined);
});
