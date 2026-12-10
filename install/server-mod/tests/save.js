// Tests for dlzmod-server-save.js: the state save
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { ctx, test, plain, gate, INSTALL } = require("./harness");

// the state save (#355): a rig with fake streams (finish when the test says so) and a fake exec
const saveRig = (opts = {}) => {
  const r = { dirty: true, streams: [], cmds: [], moved: [], failMv: 0, failStream: false };
  const io = {
    dirty: () => r.dirty, setDirty: (b) => { r.dirty = b; }, json: () => JSON.stringify({ a: 1 }, null, 2), path: "/x/srv_data.json",
    create: (p) => {
      const s = new (require("events"))();
      s.path = p; s.text = "";
      s.write = (t) => { s.text += t; };
      s.end = () => { if (!opts.hold) setImmediate(() => s.emit(r.failStream ? "error" : "finish", new Error("EIO"))); };
      r.streams.push(s);
      return s;
    },
    exec: async (c) => {
      r.cmds.push(c);
      if (c.startsWith("mv ") && r.failMv > 0) { r.failMv--; throw new Error("mv: cannot stat"); }
    },
  };
  return { r, io };
};
const saveCtx = () => { ctx.dlzmodSave = undefined; globalThis.dlzmodSave = undefined; };
test("save: a clean state is not written; a forced save is", async () => {
  saveCtx();
  const { r, io } = saveRig();
  r.dirty = false;
  assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
  assert.strictEqual(r.streams.length, 0);
  assert.strictEqual(await ctx.DLZMOD_save(true, io), true);
  assert.strictEqual(r.streams.length, 1);
});
test("save: the same file and commands as stock (.tmp, mv, sync -d), the dirty flag cleared", async () => {
  saveCtx();
  const { r, io } = saveRig();
  assert.strictEqual(await ctx.DLZMOD_save(false, io), true);
  assert.strictEqual(r.streams[0].path, "/x/srv_data.json.tmp");
  assert.strictEqual(r.streams[0].text, JSON.stringify({ a: 1 }, null, 2));
  assert.deepStrictEqual(plain(r.cmds), ["mv /x/srv_data.json.tmp /x/srv_data.json", "sync -d /x/srv_data.json"]);
  assert.strictEqual(r.dirty, false);
});
test("save: a slow write opens no second stream; the skipped save leaves the flag, the next one saves", async () => {
  saveCtx();
  const { r, io } = saveRig({ hold: true });
  const first = ctx.DLZMOD_save(false, io);
  await new Promise((res) => setImmediate(res));
  r.dirty = true;                       // changed while the first is still writing
  assert.strictEqual(await ctx.DLZMOD_save(false, io), false, "skipped");
  assert.strictEqual(await ctx.DLZMOD_save(true, io), false, "a forced one is skipped too");
  assert.strictEqual(r.streams.length, 1, "no second write stream");
  assert.strictEqual(r.dirty, true, "dirty stays set");
  assert.strictEqual(r.cmds.length, 0, "no mv before the write finished");
  r.streams[0].emit("finish");
  assert.strictEqual(await first, true);
  io.create = ((orig) => (p) => { const s = orig(p); setImmediate(() => s.emit("finish")); return s; })(io.create);
  assert.strictEqual(await ctx.DLZMOD_save(false, io), true, "the next tick saves");
  assert.strictEqual(r.streams.length, 2);
  assert.strictEqual(r.dirty, false);
});
test("save: overlapping saves never run mv twice on one .tmp (the second waits for the first's mv)", async () => {
  saveCtx();
  const { r, io } = saveRig();
  let release;
  const gate = new Promise((res) => { release = res; });
  const exec = io.exec;
  io.exec = async (c) => { await gate; return exec(c); };
  const first = ctx.DLZMOD_save(false, io);
  await new Promise((res) => setTimeout(res, 20));     // the write is done, the mv is pending
  assert.strictEqual(r.streams.length, 1);
  r.dirty = true;
  assert.strictEqual(await ctx.DLZMOD_save(false, io), false, "skipped while the mv is pending");
  assert.strictEqual(r.streams.length, 1, ".tmp not truncated");
  release();
  assert.strictEqual(await first, true);
  assert.strictEqual(r.cmds.filter((c) => c.startsWith("mv ")).length, 1);
});
test("save: a save that never settles is reported once after 30 s, saves still wait, and again after it recovers and hangs again", async () => {
  saveCtx();
  const logs = [];
  const real = ctx.console;
  ctx.console = { log() {}, error: (...a) => logs.push(a.join(" ")) };
  try {
    const { r, io } = saveRig();
    let t = 1000;
    io.now = () => t;
    let release;
    const exec = io.exec;
    io.exec = async (c) => { if (c.startsWith("sync")) await new Promise((res) => { release = res; }); return exec(c); };
    const first = ctx.DLZMOD_save(false, io);
    await new Promise((res) => setTimeout(res, 20));
    r.dirty = true;
    t += 29000;
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(logs.length, 0, "not yet");
    t += 2000;
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(logs.length, 1, "once");
    assert.ok(/has not finished for 31 s, later saves wait/.test(logs[0]), logs[0]);
    assert.strictEqual(r.streams.length, 1, "no second write while it hangs");
    release();
    assert.strictEqual(await first, true);
    r.dirty = true;
    const second = ctx.DLZMOD_save(false, io);
    await new Promise((res) => setTimeout(res, 20));
    t += 40000;
    await ctx.DLZMOD_save(false, io);
    assert.strictEqual(logs.length, 2, "again after it recovered and hung again");
    release();
    await second;
  } finally {
    ctx.console = real;
  }
});
test("save: a failing mv is logged once, does not throw, leaves the flag set; the next save works", async () => {
  saveCtx();
  const logs = [];
  const real = ctx.console;
  ctx.console = { log() {}, error: (...a) => logs.push(a.join(" ")) };
  try {
    const { r, io } = saveRig();
    r.failMv = 2;
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(r.dirty, true, "dirty stays set");
    assert.strictEqual(r.cmds.length, 1, "no sync after a failed mv");
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(logs.length, 1, "one log for a run of failures");
    assert.ok(/cannot stat/.test(logs[0]));
    assert.strictEqual(await ctx.DLZMOD_save(false, io), true, "retried and saved");
    assert.strictEqual(r.dirty, false);
    assert.strictEqual(plain(r.cmds).filter((c) => c.startsWith("sync")).length, 1);
  } finally {
    ctx.console = real;
  }
});
test("save: a failing write stream (ENOSPC, EIO) is caught, not an uncaught 'error' event", async () => {
  saveCtx();
  const real = ctx.console;
  ctx.console = { log() {}, error() {} };
  try {
    const { r, io } = saveRig();
    r.failStream = true;
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(r.dirty, true);
    assert.strictEqual(r.cmds.length, 0, "no mv of a half-written file");
    r.failStream = false;
    assert.strictEqual(await ctx.DLZMOD_save(false, io), true, "the next save works after the failure");
  } finally {
    ctx.console = real;
  }
});
test("save: a failing sync leaves the flag set; patch.py hooks the save", async () => {
  saveCtx();
  const real = ctx.console;
  ctx.console = { log() {}, error() {} };
  try {
    const { r, io } = saveRig();
    const exec = io.exec;
    io.exec = async (c) => { if (c.startsWith("sync")) throw new Error("sync failed"); return exec(c); };
    assert.strictEqual(await ctx.DLZMOD_save(false, io), false);
    assert.strictEqual(r.dirty, true);
  } finally {
    ctx.console = real;
  }
  const src = fs.readFileSync(path.join(INSTALL, "patch.py"), "utf8");
  assert.ok(src.includes("return DLZMOD_save(e,{dirty:()=>mt"), "DLZMOD_save hooked in");
});
