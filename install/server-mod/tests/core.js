// Tests for dlzmod-server.js itself: the recording names and the sample recorder's names
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { test, ctx, NAME } = require("./harness");
const { DLZMOD_pickRecName: pick, DLZMOD_animals: animals, DLZMOD_recAnimal: animal, DLZMOD_recName: recName } = ctx;

test("empty folder starts at REC_0001", () => {
  assert.strictEqual(pick([], ""), "REC_0001");
});
test("next after the highest number", () => {
  assert.strictEqual(pick(["REC_0001.wav", "REC_0003.wav", "notes.txt"], ""), "REC_0004");
});
test("a name sorting after REC_ does not lower the number (stock picks REC_0003 here)", () => {
  const e = ["REC_0001.wav", "REC_0002.wav", "REC_0003.wav", "REC_0004.wav", "REC_0005.wav", "old_REC_0002.wav"];
  assert.strictEqual(pick(e, ""), "REC_0006");
});
test("lower-case names count (FAT is case-insensitive)", () => {
  assert.strictEqual(pick(["REC_0001.wav", "rec_0004.WAV"], ""), "REC_0005");
});
test("multitrack folders count", () => {
  assert.strictEqual(pick(["REC_0007"], ""), "REC_0008");
});
test("dated names (earlier builds) count", () => {
  assert.strictEqual(pick(["REC_0042_2026-10-09_1432.wav"], ""), "REC_0043");
});
test("after REC_9999 comes REC_10000 (stock throws)", () => {
  assert.strictEqual(pick(["REC_9999.wav"], ""), "REC_10000");
  assert.strictEqual(pick(["REC_10000.wav"], ""), "REC_10001");
});
test("suffix is appended after the number", () => {
  assert.strictEqual(pick(["REC_0041.wav"], "2026-10-09_1432"), "REC_0042_2026-10-09_1432");
  assert.strictEqual(pick(["REC_0041.wav"], "otter"), "REC_0042_otter");
});
test("tagged and animal names count (older cards have random tags)", () => {
  assert.strictEqual(pick(["REC_0003_k7q2.wav"], ""), "REC_0004");
  assert.strictEqual(pick(["REC_0007_otter.wav"], ""), "REC_0008");
});
test("numbers on the other media count", () => {
  assert.strictEqual(pick(["REC_0002_owl.wav"], "yak", ["REC_0009_lynx.wav", "REC_0010_emu"]), "REC_0011_yak");
  assert.strictEqual(pick([], "yak", ["rec_0001_yak.WAV"]), "REC_0002_yak");
  assert.strictEqual(pick(["REC_0004.wav"], "yak", []), "REC_0005_yak");
});
test("animals: lower case a-z, at most 10 letters, no duplicates, 128-160 of them", () => {
  const a = animals();
  assert.ok(a.length >= 128 && a.length <= 160, a.length + " animals");
  assert.strictEqual(new Set(a).size, a.length, "duplicates");
  for (const x of a) assert.match(x, /^[a-z]{2,10}$/);
});
test("animal: no repeat until the whole list is used, then a new round", () => {
  ctx.DLZMOD_recAnimalQueue = null;
  const n = animals().length;
  const round = new Set();
  for (let i = 0; i < n; i++) round.add(animal());
  assert.strictEqual(round.size, n);
  assert.ok(animals().includes(animal()));
  ctx.DLZMOD_recAnimalQueue = null;
});
test("animal: shuffled with the given random source", () => {
  ctx.DLZMOD_recAnimalQueue = null;
  const a = animals();
  // r() = 0 always swaps with the first element: a fixed, checkable order
  const first = animal(() => 0);
  assert.strictEqual(first, a[0]);
  ctx.DLZMOD_recAnimalQueue = null;
});
test("recName creates a missing folder and skips taken names", async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dlzrec-")), "DLZ_Creator_XS_Recordings");
  const first = await recName(dir);
  assert.match(first, NAME("0001"));
  assert.ok(fs.statSync(dir).isDirectory());
  fs.writeFileSync(path.join(dir, first + ".wav"), "");
  assert.match(await recName(dir), NAME("0002"));
});
test("recName counts the other media's folder, skips missing ones and '-'", async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "dlzrec-"));
  const sd = path.join(base, "sd", "DLZ_Creator_XS_Recordings");
  const usb = path.join(base, "usb", "DLZ_Creator_XS_Recordings");
  fs.mkdirSync(usb, { recursive: true });
  fs.writeFileSync(path.join(usb, "REC_0041_owl.wav"), "");
  const others = [sd, usb, path.join(base, "none", "DLZ_Creator_XS_Recordings"), "-/DLZ_Creator_XS_Recordings"];
  const cwd = process.cwd();
  process.chdir(base);
  try {
    assert.match(await recName(sd, others), NAME("0042"));
    assert.ok(!fs.existsSync(path.join(base, "-")), "made a folder for an empty slot");
  } finally {
    process.chdir(cwd);
  }
});
test("recName: a hung other medium delays the start by at most 2 s", async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "dlzrec-"));
  const sd = path.join(base, "sd");
  const hung = path.join(base, "hung");
  const readdir = fs.promises.readdir;
  fs.promises.readdir = (p, ...a) => (p === hung ? new Promise(() => {}) : readdir(p, ...a));
  try {
    const t0 = Date.now();
    assert.match(await recName(sd, [hung]), NAME("0001"));
    const dt = Date.now() - t0;
    assert.ok(dt >= 1900 && dt < 3000, dt + " ms");
  } finally {
    fs.promises.readdir = readdir;
  }
});
test("recName refuses when the folder cannot be read", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dlzrec-")), "not-a-folder");
  fs.writeFileSync(file, "");
  assert.strictEqual(await recName(file), null);
});

// #104: samples the sample recorder keeps
test("sample names: above every RS_ in any case, stock's weak spots", () => {
  const p = (e) => ctx.DLZMOD_pickNumbered("RS", e, "");
  assert.strictEqual(p([]), "RS_0001");
  assert.strictEqual(p(["bank_recorder.wav", "REC_0009_owl.wav"]), "RS_0001", "only RS_ counts");
  // stock: ls -r lists zzz_RS_0001 first, so it took 0001 + 1 and replaced RS_0002
  assert.strictEqual(p(["RS_0001.wav", "RS_0002.wav", "zzz_RS_0001.wav"]), "RS_0003");
  assert.strictEqual(p(["RS_0001.wav", "rs_0005.wav"]), "RS_0006", "lower case counts");
  assert.strictEqual(p(["RS_9999.wav"]), "RS_10000");
});
test("sampleName: the next free name, null when the folder cannot be read", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzrs-")) + "/";
  fs.writeFileSync(path.join(dir, "bank_recorder.wav"), "");
  assert.strictEqual(await ctx.DLZMOD_sampleName(dir), "RS_0001");
  fs.writeFileSync(path.join(dir, "RS_0004.wav"), "");
  assert.strictEqual(await ctx.DLZMOD_sampleName(dir), "RS_0005");
  assert.strictEqual(await ctx.DLZMOD_sampleName(path.join(dir, "missing") + "/"), null);
  assert.strictEqual(await ctx.DLZMOD_sampleName("sd:/Recorded_Samples/"), null, "no medium: server.js leaves sd: in the path");
});
