// Tests for dlzmod-server-mediafiles.js: Save Settings and Load Settings on the mixer's own screen
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { ctx, test, tmpDir, upMedia, longMounts, plain, sendTo, remoteTo, tick, ls, PHONE, SCREEN, ROOTS } = require("./harness");

const DIR = "dlzmod-settings";
const PART = ".dlzmod-save.part";
const WAV = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE"), Buffer.alloc(3000, 1)]);
// the state's keys: both media in and readable, unless o says otherwise
const keys = (o = {}) => (k) => (k in o ? o[k] : k === "sd" || k === "usb" ? 1 : undefined);
// the SD card and a stick as temp folders (their remounts stubbed), and the mixer's own state and presets
const rig = (o = {}) => {
  const up = upMedia();
  const usb = tmpDir("stick");
  if (o.usb !== false) fs.appendFileSync(up.mounts, "/dev/sda1 " + usb + " exfat rw,relatime 0 0\n");
  const srv = tmpDir("srv");
  const paths = { state: path.join(srv, "srv_data.json"), presets: path.join(srv, "presets") };
  fs.mkdirSync(path.join(paths.presets, "eq"), { recursive: true });
  fs.writeFileSync(path.join(paths.presets, "eq", "Vocals.json"), '{"x":1}');
  fs.writeFileSync(path.join(up.root, "Jingle.wav"), WAV);
  fs.writeFileSync(paths.state, JSON.stringify(Object.assign({ lock: "4711", a: 1, "B.0.0.file": up.root + "/Jingle.wav" }, o.state)));
  ctx.isDLZLite = o.lite !== false;
  ctx.getDataKey = keys(o.keys);
  ctx.DLZMOD_media().lastRw = 0;
  const sent = [];
  const roots = () => [up.root, o.usb === false ? "-" : usb];
  const go = async (args, to = sendTo(sent), opts = {}) => {
    sent.length = 0;
    await ctx.DLZMOD_files(args, to, roots, Object.assign({ paths, mounts: up.mounts }, opts));
    clearTimeout(ctx.DLZMOD_media().timer);
    return sent.slice();
  };
  const out = [];
  const real = { log: ctx.console.log, error: ctx.console.error };
  ctx.console.log = ctx.console.error = (...a) => out.push(a.join(" "));
  const done = () => {
    Object.assign(ctx.console, real);
    ctx.isDLZLite = undefined;
    ctx.getDataKey = () => undefined;
    ctx.DLZMOD_settingsState.pending = null;
    assert.ok(!ctx.DLZMOD_updateWrite.running, "the one write is free again");
  };
  return Object.assign(up, { usb, paths, sent, roots, go, out, done,
    mounted: () => up.remounts.filter((c) => c[0] === "/usr/bin/mount").map((c) => c.slice(2).join(" ")) });
};
// run with a rig, put back whatever happens
const withRig = async (o, fn) => {
  const r = rig(o);
  const open = fs.promises.open, rename = fs.promises.rename;
  try {
    await fn(r);
  } finally {
    Object.assign(fs.promises, { open, rename });
    r.done();
  }
};
// the writes to a temp file fail, or are held up, by fn
const onWrite = (match, fn) => {
  const open = fs.promises.open;
  fs.promises.open = async (f, ...a) => {
    const fh = await open(f, ...a);
    if (!String(f).endsWith(match)) return fh;
    const write = fh.write.bind(fh);
    return Object.assign(fh, { write: (...w) => fn(() => write(...w)) });
  };
};
const fail = (code) => () => Promise.reject(Object.assign(new Error(code), { code }));

test("save settings: the same tar as the download, on the stick, under a new name, and the stick read-only again", () => withRig({}, async (r) => {
  const [m] = await r.go({ op: "save", to: "usb" });
  assert.strictEqual(m.cmd, "DLZMOD_FILES_RESULT");
  assert.deepStrictEqual([m.data.ok, m.data.title, m.data.left], [true, "Save Settings", null], m.data.text);
  const names = ls(path.join(r.usb, DIR));
  assert.strictEqual(names.length, 1);
  assert.match(names[0], /^dlzmod-settings-xs-\d{4}-\d\d-\d\d-\d{4}\.tar$/);
  assert.strictEqual(m.data.text, "The settings are saved on the USB drive,\nin the folder dlzmod-settings:\n" + names[0] + "\nYou can take the USB drive out now.");
  const file = path.join(r.usb, DIR, names[0]);
  const scan = await ctx.DLZMOD_settingsScan(file, "xs");
  assert.deepStrictEqual(plain(scan.state), { a: 1, "B.0.0.file": "dlzmod-pad:Jingle.wav" }, "no lock");
  assert.ok(!fs.readFileSync(file).includes("4711"));
  assert.deepStrictEqual(plain(scan.entries.map((e) => e.name)), ["presets/eq/Vocals.json", "pads/Jingle.wav"]);
  assert.strictEqual(fs.statSync(file).size, await ctx.DLZMOD_settingsTarSize(await ctx.DLZMOD_settingsParts(r.paths, r.roots())), "the size asked for");
  assert.deepStrictEqual(r.mounted(), ["remount,rw " + r.usb, "remount,ro " + r.usb]);
  assert.deepStrictEqual(ls(path.join(r.root, DIR)), [], "nothing on the card");
  // again in the same minute: never over the first one
  const before = fs.readFileSync(file);
  await r.go({ op: "save", to: "usb" });
  await r.go({ op: "save", to: "usb" });
  assert.strictEqual(ls(path.join(r.usb, DIR)).length, 3);
  assert.ok(fs.readFileSync(file).equals(before));
  assert.ok(ls(path.join(r.usb, DIR)).every((n) => ctx.DLZMOD_filesName(n)), "the list takes all of them");
}));
test("save settings: a stick far down a long mount table is found, before and after the write", () => withRig({}, async (r) => {
  const undo = longMounts(r.mounts);
  try {
    const [m] = await r.go({ op: "save", to: "usb" });
    assert.ok(m.data.ok, m.data.text);
  } finally {
    undo();
  }
}));
test("save settings: on the SD card the answer says that it goes with the card; what is left out is named", () => withRig({ lite: false, state: { "B.0.1.file": "/tmp/mnt/gone.wav" } }, async (r) => {
  const [m] = await r.go({ op: "save", to: "sd" });
  assert.strictEqual(m.data.ok, true, m.data.text);
  assert.match(m.data.text, /on the SD card,\n.*\ndlzmod-settings-full-.*\.tar\nIt is lost when the card is written again:\na file on a USB drive stays\.$/);
  assert.deepStrictEqual(m.data.left, { n: 1, names: ["gone.wav"] });
  assert.deepStrictEqual(r.mounted(), ["remount,rw " + r.root], "read-only later, as every write to the card");
  assert.ok(ctx.DLZMOD_media().timer, "the later remount is set");
}));
test("save settings: no room, by df before anything is written and by the write itself", () => withRig({}, async (r) => {
  const run = ctx.DLZMOD_run;
  ctx.DLZMOD_run = async (f, a) => (f === "/usr/bin/df" ? { ok: true, out: "Filesystem\n/dev/sda1 100 99 1000 99% /m\n", err: "" } : run(f, a));
  let [m] = await r.go({ op: "save", to: "usb" });
  assert.deepStrictEqual(m.data, { title: "Save Settings", ok: false, text: "There is not enough room on the USB drive.\nThe settings are not saved." });
  assert.deepStrictEqual([r.mounted(), ls(r.usb)], [[], []], "the stick was not touched");
  ctx.DLZMOD_run = run;
  onWrite(PART, fail("ENOSPC"));
  [m] = await r.go({ op: "save", to: "sd" });
  assert.match(m.data.text, /not enough room on the SD card/);
  assert.deepStrictEqual(ls(path.join(r.root, DIR)), [], "no temp file left");
}));
test("save settings: a stick pulled halfway: a message, no file", () => withRig({}, async (r) => {
  let n = 0;
  onWrite(PART, (write) => (++n > 2 ? fail("EIO")() : write()));
  const [m] = await r.go({ op: "save", to: "usb" });
  assert.deepStrictEqual([m.data.ok, m.data.text], [false, "The settings could not be saved on the USB drive.\nIs it still in, and not write-protected?"]);
  assert.deepStrictEqual(ls(path.join(r.usb, DIR)), []);
}));
test("save settings: a rename or sync that fails, a stick that is gone or write-protected: a message, no file", () => withRig({}, async (r) => {
  const sync = ctx.DLZMOD_syncFile, rename = fs.promises.rename;
  fs.promises.rename = fail("EIO");
  let [m] = await r.go({ op: "save", to: "usb" });
  fs.promises.rename = rename;
  assert.strictEqual(m.data.ok, false);
  assert.deepStrictEqual(ls(path.join(r.usb, DIR)), []);
  ctx.DLZMOD_syncFile = fail("EIO");
  try {
    [m] = await r.go({ op: "save", to: "usb" });
  } finally {
    ctx.DLZMOD_syncFile = sync;
  }
  assert.strictEqual(m.data.ok, false);
  assert.deepStrictEqual(ls(path.join(r.usb, DIR)), [], "not a file that may be half on the stick");
  // the stick gone, its mount point a plain folder: never written to
  fs.writeFileSync(r.mounts, fs.readFileSync(r.mounts, "utf8").replace(/.*exfat.*\n/, ""));
  [m] = await r.go({ op: "save", to: "usb" });
  assert.strictEqual(m.data.ok, false);
  assert.deepStrictEqual(ls(path.join(r.usb, DIR)), []);
  // a remount that is refused (a write-protected stick)
  ctx.DLZMOD_run = async () => ({ ok: false, out: "", err: "mount: write-protected" });
  [m] = await r.go({ op: "save", to: "usb" });
  assert.match(m.data.text, /not write-protected/);
}));
test("save settings: a temp file of a power cut is replaced; a file that does not read back is not kept", () => withRig({}, async (r) => {
  fs.mkdirSync(path.join(r.usb, DIR));
  fs.writeFileSync(path.join(r.usb, DIR, PART), "half");
  fs.writeFileSync(path.join(r.usb, DIR, "mine.txt"), "x");
  assert.strictEqual((await r.go({ op: "save", to: "usb" }))[0].data.ok, true);
  assert.deepStrictEqual(ls(path.join(r.usb, DIR)).filter((n) => !ctx.DLZMOD_filesName(n)), ["mine.txt"], "other files stay");
  const scan = ctx.DLZMOD_settingsScan;
  ctx.DLZMOD_settingsScan = async () => Promise.reject(new Error("cut off"));
  try {
    const [m] = await r.go({ op: "save", to: "sd" });
    assert.match(m.data.text, /^The settings could not be saved on the SD card\.\nTry again\.$/);
  } finally {
    ctx.DLZMOD_settingsScan = scan;
  }
  assert.deepStrictEqual(ls(path.join(r.root, DIR)), []);
}));
test("save settings: a stick that stays writable, or a recording that starts: leave it in", () => withRig({}, async (r) => {
  const run = ctx.DLZMOD_run;
  ctx.DLZMOD_run = async (f, a) => (String(a).includes("remount,ro") ? { ok: false, out: "", err: "busy" } : run(f, a));
  let [m] = await r.go({ op: "save", to: "usb" });
  assert.match(m.data.text, /\.tar\nLeave the USB drive in for now:\nthe mixer still uses it\.$/);
  assert.strictEqual(m.data.ok, true, "the file is there");
  ctx.DLZMOD_run = run;
  // something else made a medium writable: no remount under it
  r.remounts.length = 0;
  const job = { mark: 5, shared: false, beat: 0, stop: "" };
  ctx.DLZMOD_media().lastRw = 9;
  assert.strictEqual(await ctx.DLZMOD_filesReadOnly(job, r.usb), false);
  ctx.DLZMOD_filesTick(job);
  assert.strictEqual(job.shared, true);
  assert.strictEqual(await ctx.DLZMOD_filesReadOnly(job, r.usb), false, "also once the mark is its own again");
  assert.deepStrictEqual(r.remounts, []);
}));
test("save settings: a recording that starts stops it, with no file left", () => withRig({}, async (r) => {
  onWrite(PART, (write) => {
    ctx.getDataKey = keys({ recState: 1 });
    return write();
  });
  const [m] = await r.go({ op: "save", to: "usb" }, undefined, { every: 5 });
  assert.deepStrictEqual([m.data.ok, m.data.text], [false, "The mixer started a recording, so this stopped.\nTry again when it has finished."]);
  assert.deepStrictEqual(ls(path.join(r.usb, DIR)), []);
}));
test("save and load on the mixer: refused off the screen, while recording, two at once, no medium, no such action", () => withRig({ usb: false }, async (r) => {
  const text = async (args, to) => (await r.go(args, to))[0].data.text;
  assert.match(await text({ op: "save", to: "sd" }, remoteTo(r.sent)), /Only on the mixer's own screen/);
  assert.strictEqual(ctx.DLZMOD_cmdAllowed({ DLZMOD_FILES() {} }, "DLZMOD_FILES", { op: "save" }, PHONE, ROOTS), "only on the mixer's own screen");
  assert.strictEqual(ctx.DLZMOD_cmdAllowed({ DLZMOD_FILES() {} }, "DLZMOD_FILES", { op: "save" }, SCREEN, ROOTS), "");
  for (const op of ["list", "save", "pick", "logs"]) {
    ctx.getDataKey = keys({ recState: 2 });
    assert.match(await text({ op }), /busy with a recording/, op);
    ctx.getDataKey = keys();
    ctx.DLZMOD_settingsState.loading = true;
    assert.match(await text({ op }), /busy with another file/, op);
    ctx.DLZMOD_settingsState.loading = false;
    ctx.DLZMOD_updateWrite.running = true;
    assert.match(await text({ op }), /busy with another file/, op);
    assert.ok(ctx.DLZMOD_updateWrite.running, "the other write's mark stays");
    ctx.DLZMOD_updateWrite.running = false;
  }
  assert.strictEqual(await text({ op: "save", to: "usb" }), "The mixer does not see a USB drive.");
  for (const a of [{ op: "constructor" }, {}, null]) assert.strictEqual(await text(a), "That did not work.");
  assert.deepStrictEqual(r.remounts, []);
  assert.strictEqual(ctx.DLZMOD_filesMedium("sd", ["-", "-"]), null);
}));
test("save settings: a stick that hangs: the screen gets an answer, and no other write starts until it ends", () => withRig({}, async (r) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  onWrite(PART, (write) => held.then(write));
  const [m] = await r.go({ op: "save", to: "usb" }, undefined, { every: 5, limit: 60 });
  assert.match(m.data.text, /does not answer\.\nTake the USB drive out/);
  assert.ok(ctx.DLZMOD_updateWrite.running);
  assert.match((await r.go({ op: "save", to: "sd" }))[0].data.text, /busy with another file/);
  release();
  for (let i = 0; i < 200 && ctx.DLZMOD_updateWrite.running; i++) await tick(5);
  clearTimeout(ctx.DLZMOD_media().timer);
  assert.deepStrictEqual(ls(path.join(r.usb, DIR)), [], "and it does not go on after that");
}));
test("save settings: a stick in a format the mixer does not support is not a medium: never made writable", () => withRig({ keys: { usb: 2 } }, async (r) => {
  assert.strictEqual((await r.go({ op: "save", to: "usb" }))[0].data.text, "The mixer does not see a USB drive.");
  fs.writeFileSync(path.join(r.usb, "dlzmod-settings-x.tar"), "x");
  assert.deepStrictEqual(plain((await r.go({ op: "list" }))[0].data), { files: [], error: "" });
  assert.deepStrictEqual([r.remounts, ls(r.usb)], [[], ["dlzmod-settings-x.tar"]]);
}));
test("save settings: a stick pulled between the look at the mounts and the file: nothing goes to the folder left in RAM", () => withRig({}, async (r) => {
  const open = fs.promises.open;
  fs.promises.open = (f, ...a) => {
    if (String(f).endsWith(PART)) fs.writeFileSync(r.mounts, fs.readFileSync(r.mounts, "utf8").replace(/.*exfat.*\n/, ""));
    return open(f, ...a);
  };
  const [m] = await r.go({ op: "save", to: "usb" });
  assert.match(m.data.text, /could not be saved on the USB drive\.\nIs it still in/);
  assert.deepStrictEqual(ls(path.join(r.usb, DIR)), []);
}));
test("save settings: a medium made writable for a recording while the save prepares: the stick stays writable", () => withRig({}, async (r) => {
  const real = ctx.DLZMOD_recReal;
  ctx.DLZMOD_recReal = async (...a) => {
    ctx.DLZMOD_media().lastRw += 1;
    return real(...a);
  };
  try {
    const [m] = await r.go({ op: "save", to: "usb" });
    assert.match(m.data.text, /Leave the USB drive in for now/);
  } finally {
    ctx.DLZMOD_recReal = real;
  }
  assert.deepStrictEqual(r.mounted(), ["remount,rw " + r.usb]);
}));
test("the media's helpers: a late answer, a sink's syncs and its end", async () => {
  assert.strictEqual(await ctx.DLZMOD_filesWithin(Promise.resolve(1), 50, 2), 1);
  assert.strictEqual(await ctx.DLZMOD_filesWithin(new Promise(() => {}), 5, 2), 2);
  let syncs = 0, bytes = 0;
  const fh = { write: async (b, off, n) => (bytes += n, { bytesWritten: n }), sync: async () => syncs++ };
  const job = { beat: 0, stop: "" };
  const out = ctx.DLZMOD_filesSink(fh, job);
  for (let i = 0; i < 5; i++) assert.strictEqual(await ctx.DLZMOD_logsWrite(out, Buffer.alloc(4 * 1024 * 1024)), true);
  assert.deepStrictEqual([syncs, bytes], [2, 20 * 1024 * 1024]);
  assert.ok(job.beat > 0);
  assert.match(ctx.DLZMOD_filesCut(out, job).message, /could not be read/);
  job.stop = "stopped";
  assert.strictEqual(await ctx.DLZMOD_logsWrite(out, Buffer.alloc(1)), false);
  assert.ok(out.destroyed && ctx.DLZMOD_filesCut(out, job).refuse);
  assert.strictEqual(await ctx.DLZMOD_logsWrite(out, Buffer.alloc(1)), false);
  await assert.rejects(ctx.DLZMOD_filesSyncDir(path.join(tmpDir("none"), "x")).then(() => {
    if (process.platform === "win32") throw new Error("Windows opens no folder");
  }));
});

// ---- Load Settings
const saved = async (r, to, name) => {
  await r.go({ op: "save", to });
  const dir = path.join(to === "usb" ? r.usb : r.root, DIR);
  const made = ls(dir).pop();
  if (name) fs.renameSync(path.join(dir, made), path.join(dir, name));
  return name || made;
};
test("load settings: the list has both media, newest first by the time in the name, and only settings files", () => withRig({}, async (r) => {
  const put = (root, name, size = 2000) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), Buffer.alloc(size));
  };
  put(r.root, DIR + "/dlzmod-settings-xs-2026-12-20-0900.tar");
  put(r.root, DIR + "/settings.tar");
  put(r.root, DIR + "/.dlzmod-save.part");
  put(r.usb, DIR + "/dlzmod-settings-xs-2026-12-21-1030.tar");
  put(r.usb, "dlzmod-settings-full-2026-11-01-0000 (1).tar");
  put(r.usb, "dlzmod-settings-\u00fc & 'x' $(id).tar");
  put(r.usb, "._dlzmod-settings-xs-2026-12-21-1030.tar");
  put(r.usb, "dlzmod-v0.9.1.tar");
  fs.mkdirSync(path.join(r.usb, "dlzmod-settings-folder.tar"));
  const old = new Date(2020, 0, 2, 3, 4);
  fs.utimesSync(path.join(r.usb, "dlzmod-settings-\u00fc & 'x' $(id).tar"), old, old);
  const [m] = await r.go({ op: "list" });
  assert.strictEqual(m.cmd, "DLZMOD_FILES_LIST");
  assert.strictEqual(m.data.error, "");
  assert.deepStrictEqual(m.data.files.map((f) => [f.medium, f.dir, f.name, f.time]), [
    ["usb", DIR, "dlzmod-settings-xs-2026-12-21-1030.tar", "2026-12-21 10:30"],
    ["sd", DIR, "dlzmod-settings-xs-2026-12-20-0900.tar", "2026-12-20 09:00"],
    ["usb", "", "dlzmod-settings-full-2026-11-01-0000 (1).tar", "2026-11-01 00:00"],
    ["usb", "", "dlzmod-settings-\u00fc & 'x' $(id).tar", "2020-01-02 03:04"]]);
  assert.deepStrictEqual(r.remounts, [], "looking writes nothing");
  // very many: the newest ones
  for (let i = 0; i < 300; i++) put(r.root, "dlzmod-settings-xs-2025-01-01-" + String(1000 + i) + ".tar", 10);
  const many = (await r.go({ op: "list" }))[0].data.files;
  assert.strictEqual(many.length, 60);
  assert.strictEqual(many[0].time, "2026-12-21 10:30");
}));
test("load settings: a medium that cannot be read or hangs is named, the other one's files show; it is looked at once", () => withRig({}, async (r) => {
  await saved(r, "sd");
  const find = ctx.DLZMOD_filesFind;
  let looks = 0;
  try {
    ctx.DLZMOD_filesFind = (medium, root) => (medium === "usb" ? (looks++, new Promise(() => {})) : find(medium, root));
    for (let i = 0; i < 3; i++) {
      const d = (await r.go({ op: "list" }, undefined, { wait: 20 }))[0].data;
      assert.deepStrictEqual([d.files.length, d.error], [1, "The USB drive cannot be read."]);
    }
    assert.strictEqual(looks, 1, "a hung look is not started again");
    delete ctx.DLZMOD_filesState.looks.usb;
    ctx.DLZMOD_filesFind = async () => Promise.reject(new Error("EIO"));
    assert.strictEqual((await r.go({ op: "list" }))[0].data.error, "The USB drive cannot be read.\nThe SD card cannot be read.");
  } finally {
    ctx.DLZMOD_filesFind = find;
  }
  assert.strictEqual((await r.go({ op: "list" }))[0].data.error, "", "and looked at anew once it ended");
}));
test("load settings: a picked file is copied, checked and asked about as an upload; Cancel and Load leave it alone", () => withRig({}, async (r) => {
  const name = await saved(r, "usb");
  const own = path.join(r.usb, DIR, name), bytes = fs.readFileSync(own);
  r.remounts.length = 0;
  const pick = { op: "pick", medium: "usb", dir: DIR, name };
  const sent = await r.go(pick);
  assert.deepStrictEqual(sent.map((m) => m.cmd), ["DLZMOD_SETTINGS_ASK"]);
  assert.strictEqual(ctx.DLZMOD_settingsState.pending.id, sent[0].data.id);
  assert.ok(fs.readFileSync(path.join(r.root, DIR, "settings.tar")).equals(bytes), "a copy on the card");
  assert.deepStrictEqual(r.mounted(), ["remount,rw " + r.root], "the stick is only read");
  await ctx.DLZMOD_settingsLoad({ id: sent[0].data.id, load: false }, sendTo([]), () => r.root, { mounts: r.mounts, live: {} });
  assert.deepStrictEqual(ls(path.join(r.root, DIR)), [], "Cancel removes the copy");
  assert.ok(fs.readFileSync(own).equals(bytes));
  // Load, with the stick pulled right after the question
  const id = (await r.go(pick))[0].data.id;
  fs.renameSync(r.usb, r.usb + "-out");
  const boot = path.join(tmpDir("boot"), "id"), stage = tmpDir("stage"), data = { a: 0 }, answers = [];
  fs.writeFileSync(boot, "boot-1\n");
  await ctx.DLZMOD_settingsLoad({ id, load: true }, sendTo(answers), () => r.root, { mounts: r.mounts, model: "xs",
    paths: Object.assign({ stage, boot }, r.paths), set: (k, v) => (data[k] = v), names: {}, run: async () => ({ ok: true, out: "", err: "" }),
    live: { state: () => data, seed() {}, pad() {}, save: async () => true } });
  clearTimeout(ctx.DLZMOD_media().timer);
  assert.strictEqual(answers.pop().data.ok, true);
  assert.strictEqual(data.a, 1);
  assert.ok(fs.readFileSync(own.replace(r.usb, r.usb + "-out")).equals(bytes));
}));
test("load settings: a file on the SD card itself stays too, next to the copy", () => withRig({ usb: false }, async (r) => {
  const name = await saved(r, "sd");
  const [m] = await r.go({ op: "pick", medium: "sd", dir: DIR, name });
  assert.strictEqual(m.cmd, "DLZMOD_SETTINGS_ASK");
  await ctx.DLZMOD_settingsDrop(r.root, { mounts: r.mounts });
  assert.deepStrictEqual(ls(path.join(r.root, DIR)), [name]);
}));
test("load settings: a bad file, one of the other model, a wrong size, a link or a name that is no file: refused, and left as it is", () => withRig({}, async (r) => {
  const dir = path.join(r.usb, DIR);
  const good = await saved(r, "usb");
  const go = async (name, o = {}) => (await r.go(Object.assign({ op: "pick", medium: "usb", dir: DIR, name }, o)))[0].data;
  const bytes = fs.readFileSync(path.join(dir, good));
  const bad = "dlzmod-settings-bad.tar", small = "dlzmod-settings-small.tar", cut = "dlzmod-settings-cut.tar";
  fs.writeFileSync(path.join(dir, bad), Buffer.alloc(3000, 9));
  fs.writeFileSync(path.join(dir, small), "x");
  fs.writeFileSync(path.join(dir, cut), bytes.subarray(0, 1200));
  assert.match((await go(bad)).text, /checksum is wrong/);
  assert.match((await go(small)).text, /wrong size/);
  assert.match((await go(cut)).text, /cut off/);
  ctx.isDLZLite = false;
  assert.match((await go(good)).text, /from a DLZ Creator XS\.\nThey only load on a full-size/);
  ctx.isDLZLite = true;
  for (const [name, o] of [["dlzmod-settings-gone.tar"], ["../../x"], [good, { dir: ".." }], [good, { dir: "" }], [good, { medium: "disk" }],
    [undefined], ["dlzmod-settings-a/b.tar"]]) {
    assert.match((await go(name, o)).text, /^This file is not there any more/, String(name));
  }
  assert.ok(fs.readFileSync(path.join(dir, good)).equals(bytes));
  assert.deepStrictEqual(ls(dir), [bad, cut, good, small].sort(), "every file still there");
  assert.deepStrictEqual(ls(path.join(r.root, DIR)), [], "no copy kept");
  assert.strictEqual(ctx.DLZMOD_settingsState.pending, null);
}));
test("load settings: a stick pulled while it is read, a full card, a recording, a screen that is gone", () => withRig({}, async (r) => {
  const name = await saved(r, "usb");
  const pick = { op: "pick", medium: "usb", dir: DIR, name };
  const text = async (to) => (await r.go(pick, to))[0].data.text;
  const create = fs.createReadStream;
  fs.createReadStream = () => require("stream").Readable.from((async function* () {
    yield Buffer.alloc(600);
    throw Object.assign(new Error("EIO"), { code: "EIO" });
  })());
  assert.strictEqual(await text(), "The file could not be read to its end.\nIs the USB drive still in?");
  fs.createReadStream = create;
  const open = fs.promises.open;
  onWrite(".upload.tar.part", fail("ENOSPC"));
  assert.match(await text(), /^The SD card is full/);
  fs.promises.open = open;
  const run = ctx.DLZMOD_run;
  ctx.DLZMOD_run = async (f, a) => (f === "/usr/bin/df" ? { ok: true, out: "x\n/dev/a 9 9 10 9% /m\n", err: "" } : run(f, a));
  assert.match(await text(), /^The SD card is full/);
  ctx.DLZMOD_run = run;
  assert.deepStrictEqual(ls(path.join(r.root, DIR)), []);
  assert.strictEqual(ctx.DLZMOD_filesPickError({ cut: true, message: "started a recording" }, {}), "The mixer started a recording, so this stopped.\nTry again when it has finished.");
  assert.strictEqual(ctx.DLZMOD_filesPickError(new Error("x"), {}), "The mixer could not load this file. Try again.");
}));
test("load settings: a recording that starts while the file is copied is the reason given, not the stick", () => withRig({}, async (r) => {
  const name = await saved(r, "usb");
  const create = fs.createReadStream;
  // the job sees it first: the store then only sees a file that ends too early
  fs.createReadStream = () => require("stream").Readable.from((async function* () {
    yield Buffer.alloc(600);
    ctx.getDataKey = keys({ recState: 1 });
    await tick(60);
    yield Buffer.alloc(600);
  })());
  try {
    const [m] = await r.go({ op: "pick", medium: "usb", dir: DIR, name }, undefined, { every: 5 });
    assert.strictEqual(m.data.text, "The mixer started a recording, so this stopped.\nTry again when it has finished.");
  } finally {
    fs.createReadStream = create;
  }
  assert.deepStrictEqual(ls(path.join(r.root, DIR)), []);
}));
test("load settings: a stick that hangs in a read: the card's copy is closed and removed, and no other write starts until it ends", () => withRig({}, async (r) => {
  const name = await saved(r, "usb");
  const create = fs.createReadStream;
  let release;
  fs.createReadStream = () => new (require("stream").Readable)({ read() {}, destroy(e, cb) {
    release = () => cb(e);
  } });
  const later = ctx.DLZMOD_roLater;
  let asked = 0;
  ctx.DLZMOD_roLater = () => asked++;
  try {
    const [m] = await r.go({ op: "pick", medium: "usb", dir: DIR, name }, undefined, { every: 5, limit: 60 });
    assert.match(m.data.text, /does not answer\.\nTake the USB drive out/);
    assert.strictEqual(asked, 1, "the card read-only without waiting for the stick");
    for (let i = 0; i < 200 && !release; i++) await tick(5);
    assert.deepStrictEqual(ls(path.join(r.root, DIR)), []);
    const marked = ctx.DLZMOD_media().lastRw;
    await tick(1100);
    assert.strictEqual(ctx.DLZMOD_media().lastRw, marked, "nothing says any more that the card is in use");
    assert.ok(ctx.DLZMOD_updateWrite.running);
  } finally {
    fs.createReadStream = create;
    if (release) release();
    for (let i = 0; i < 200 && ctx.DLZMOD_updateWrite.running; i++) await tick(5);
    ctx.DLZMOD_roLater = later;
  }
}));
test("load settings: the copy on the card is synced on the way, not only at its end", async () => {
  let syncs = 0;
  const fh = { write: async (b, off, n) => ({ bytesWritten: n }), sync: async () => syncs++ };
  const body = require("stream").Readable.from(Array.from({ length: 5 }, () => Buffer.alloc(4 * 1024 * 1024)));
  assert.strictEqual(await ctx.DLZMOD_settingsReceive(body, fh, 20 * 1024 * 1024, { on: false }), 20 * 1024 * 1024);
  assert.strictEqual(syncs, 2);
});
test("load settings: the screen gone before the question: no copy stays on the card", () => withRig({}, async (r) => {
  const name = await saved(r, "usb");
  const gone = Object.assign(() => {
    throw new Error("closed");
  }, { dlzmodLocal: true });
  await r.go({ op: "pick", medium: "usb", dir: DIR, name }, gone);
  assert.deepStrictEqual(ls(path.join(r.root, DIR)), []);
  assert.strictEqual(ctx.DLZMOD_settingsState.pending, null);
  assert.ok(fs.existsSync(path.join(r.usb, DIR, name)));
}));
