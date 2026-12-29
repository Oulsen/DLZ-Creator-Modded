// Tests for dlzmod-server-savelogs.js: Save Logs
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { ctx, test, tmpDir, upMedia, plain, sendTo, ls } = require("./harness");

// the state's keys: both media in and readable, unless o says otherwise
const keys = (o = {}) => (k) => (k in o ? o[k] : k === "sd" || k === "usb" ? 1 : undefined);
// the card and a stick as temp folders; the scripts and dmesg as stand-ins
const rig = (o = {}) => {
  const up = upMedia();
  const usb = tmpDir("logstick");
  if (o.usb) fs.appendFileSync(up.mounts, "/dev/sda1 " + usb + " vfat rw,relatime 0 0\n");
  const dir = path.join(tmpDir("logsrun"), "savelogs");
  const calls = [];
  const times = [];
  const run = async (file, args, input, timeout) => {
    calls.push([file].concat(plain(args)));
    times.push(timeout);
    if (o.fails) return { ok: false, out: "", err: "boom" };
    if (file === "/usr/bin/dmesg") return { ok: true, out: "usb 1-1: caf\u00e9\nwpa_psk=hunter2\n", err: "" };
    if (file === "/bin/sh") return { ok: true, out: "snapshot line\n", err: "" };
    fs.mkdirSync(dir, { recursive: true });
    if (o.noBoots) return { ok: true, out: "", err: "" };
    fs.writeFileSync(path.join(dir, "syslog-last-boots.txt"), o.boots || "boot 1 of 1\nPassword: my dog's name\nlast line");
    return { ok: true, out: "", err: "" };
  };
  const sent = [];
  const save = async (opts) => {
    sent.length = 0;
    const real = { log: ctx.console.log, error: ctx.console.error };
    ctx.console.log = ctx.console.error = () => {};
    ctx.getDataKey = keys(o.keys);
    try {
      await ctx.DLZMOD_files({ op: "logs" }, sendTo(sent), () => [o.sd === false ? "-" : up.root, o.usb ? usb : "-"],
        Object.assign({ mounts: up.mounts, run, dir, diag: path.join(usb, "no-marker"), syslog: path.join(usb, "no-syslog") }, opts));
    } finally {
      Object.assign(ctx.console, real);
      ctx.getDataKey = () => undefined;
      clearTimeout(ctx.DLZMOD_media().timer);
    }
    return sent[0].data;
  };
  return Object.assign(up, { usb, dir, calls, times, save });
};
const logsOf = (root) => ls(path.join(root, "dlzmod-logs"));

test("save logs: one text file on the stick, with the card's own logs and no secret; the copy in RAM is gone", async () => {
  const r = rig({ usb: true });
  const own = path.join(r.root, "dlzmod-logs");
  fs.mkdirSync(own);
  fs.writeFileSync(path.join(own, "install-1-v0.9.1.txt"), "installed fine\n");
  fs.writeFileSync(path.join(own, "syslog-last-boots.prev.txt"), "older boots");
  fs.writeFileSync(path.join(own, "dlzmod-logs-xs-2026-01-01-0000.txt"), "saved before");
  fs.writeFileSync(path.join(own, "screen.png"), "picture");
  const d = await r.save();
  const [name] = logsOf(r.usb);
  assert.match(name, /^dlzmod-logs-full-\d{4}-\d\d-\d\d-\d{4}\.txt$/);
  assert.deepStrictEqual(d, { title: "Save Logs", ok: true, text: "The logs are saved on the USB drive,\nin the folder dlzmod-logs:\n" + name + "\nYou can take the USB drive out now." });
  const text = fs.readFileSync(path.join(r.usb, "dlzmod-logs", name), "utf8");
  for (const has of ["model: full-size", "boot 1 of 1\n", "\nlast line\n", "caf\u00e9", "snapshot line", "install-1-v0.9.1.txt =====\ninstalled fine"]) {
    assert.ok(text.includes(has), has + " in " + text);
  }
  for (const no of ["hunter2", "my dog", "older boots", "saved before", "picture"]) assert.ok(!text.includes(no), no);
  assert.strictEqual(logsOf(r.root).length, 4, "nothing new on the card");
  assert.ok(!fs.existsSync(r.dir));
  assert.deepStrictEqual(r.calls[0], ["/usr/bin/env", "DLZMOD_BOOTLOG_DIR=" + r.dir, "/usr/local/sbin/dlzmod-bootlog"]);
});
test("save logs: no stick: the SD card; no snapshot of its own with Diagnostic Logging on; no medium", async () => {
  const r = rig();
  const marker = path.join(tmpDir("diagon"), "on");
  fs.writeFileSync(marker, "");
  const d = await r.save({ diag: marker });
  assert.match(d.text, /saved on the SD card,\n.*\n.*\.txt\nPasswords and keys are left out,\nnetwork names are in it\.$/);
  assert.strictEqual(logsOf(r.root).length, 1);
  assert.ok(!r.calls.some((c) => c[0] === "/bin/sh"));
  assert.ok(r.times[0] >= 180000, "that run takes the snapshot too");
  assert.strictEqual((await rig({ sd: false }).save()).text, "There is no SD card or USB drive to save to.");
});
test("save logs: scripts that fail are said in the file; a medium that fails gives a message and no file", async () => {
  const r = rig({ fails: true });
  assert.strictEqual((await r.save()).ok, true);
  const text = fs.readFileSync(path.join(r.root, "dlzmod-logs", logsOf(r.root)[0]), "utf8");
  assert.match(text, /no start in reach\) =====\n\(not there: ENOENT\)\n[^]*kernel messages =====\n\(none\)\n[^]*snapshot of the system =====\n\(none\)/);
  const r2 = rig({ usb: true });
  ctx.DLZMOD_run = async () => ({ ok: false, out: "", err: "I/O error" });
  assert.match((await r2.save()).text, /^The logs could not be saved on the USB drive\.\nIs it still in/);
  assert.deepStrictEqual(logsOf(r2.usb), []);
  assert.ok(!fs.existsSync(r2.dir));
});
test("save logs: a last start further back than the script reads: the end of the syslog, and the snapshot also with Diagnostic Logging on", async () => {
  const r = rig({ noBoots: true });
  const dir = tmpDir("syslog");
  const marker = path.join(dir, "on"), syslog = path.join(dir, "syslog");
  fs.writeFileSync(marker, "");
  fs.writeFileSync(syslog, "far back\n" + "x".repeat(4000000) + "\npsk=hunter2\nthe fault\n");
  assert.strictEqual((await r.save({ diag: marker, syslog })).ok, true);
  const text = fs.readFileSync(path.join(r.root, "dlzmod-logs", logsOf(r.root)[0]), "utf8");
  assert.match(text, /===== end of the syslog \(no start in reach\) =====\npsk=\*\*\*\nthe fault\n[^]*snapshot line/);
  assert.ok(!text.includes("far back"));
});
test("save logs: a stick in a format the mixer does not support: the SD card, and the stick is not touched", async () => {
  const r = rig({ usb: true, keys: { usb: 2 } });
  assert.match((await r.save()).text, /saved on the SD card/);
  assert.deepStrictEqual([logsOf(r.root).length, ls(r.usb)], [1, []]);
  assert.ok(!r.remounts.some((c) => String(c).includes(r.usb)));
});
test("save logs: the card's own logs cannot be read: the rest still goes to the stick, and the file says so", async () => {
  const r = rig({ usb: true });
  const list = ctx.DLZMOD_logsList;
  ctx.DLZMOD_logsList = async () => Promise.reject(new Error("EIO"));
  try {
    assert.strictEqual((await r.save()).ok, true);
  } finally {
    ctx.DLZMOD_logsList = list;
  }
  const text = fs.readFileSync(path.join(r.usb, "dlzmod-logs", logsOf(r.usb)[0]), "utf8");
  assert.match(text, /boot 1 of 1\n[^]*===== dlzmod-logs on the SD card: cannot be read =====/);
});
test("save logs: a recording that starts while the logs are collected stops it", async () => {
  const r = rig({ usb: true });
  const d = await r.save({ every: 2, run: async () => {
    ctx.getDataKey = keys({ recState: 1 });
    await new Promise((f) => setTimeout(f, 60));
    return { ok: true, out: "", err: "" };
  } });
  assert.match(d.text, /started a recording, so this stopped/);
  assert.deepStrictEqual([logsOf(r.usb), r.remounts], [[], []]);
});
test("save logs: the mask takes what looks like a secret, and leaves the rest", () => {
  const m = ctx.DLZMOD_logsMask;
  for (const [line, want] of [
    ["nm: psk=hunter2 hunter3", "nm: psk=***"], ['x {"password":"a \\"b\\" c","n":1}', 'x {"password":***,"n":1}'],
    ['{"lock":"4711","other":1}', '{"lock":***,"other":1}'], ["passphrase: 'a b' then", "passphrase: *** then"],
    ["Set-Cookie: dlzmod_pair=abc; Path=/", "Set-Cookie: dlzmod_pair=***"], ["GET /?token=abc", "GET /?token=***"],
    ["wifi-password : x", "wifi-password : ***"], ["private key=x", "private key=***"]]) {
    assert.strictEqual(m(line), want);
  }
  const esc = m('log "{\\"password\\":\\"s3cret one\\",\\"a\\":1}"');
  assert.ok(!esc.includes("s3cret") && !esc.includes("one"), esc);
  for (const same of ["key-mgmt=wpa-psk (the mode)", "gpio pin: 12", "Accepted password for root from 192.168.1.2", '"locked":1', "clock: 5 blocking: yes", ""]) {
    assert.strictEqual(m(same), same);
  }
});
test("save logs: long files: the end only, from a whole line, across the pieces it is read in", async () => {
  const f = path.join(tmpDir("long"), "l.txt");
  const read = async (cap) => {
    const parts = [];
    const out = Object.assign(new (require("events"))(), { destroyed: false, write: (b) => (parts.push(Buffer.from(b)), true) });
    assert.strictEqual(await ctx.DLZMOD_logsPart(out, f, cap), true);
    return Buffer.concat(parts).toString("latin1");
  };
  const lines = Array.from({ length: 20000 }, (x, i) => "line " + i).join("\n") + "\n";
  fs.writeFileSync(f, lines);
  assert.strictEqual(await read(), lines);
  assert.strictEqual(await read(17), "line 19999\n");
  fs.writeFileSync(f, "psk=" + "x".repeat(200));
  assert.strictEqual(await read(50), "", "the end of a line whose start is not there");
  fs.writeFileSync(f, "y".repeat(2500000));
  assert.strictEqual(await read(), "y".repeat(2500000) + "\n", "no line ends: in pieces, nothing lost");
  fs.writeFileSync(f, Buffer.from([0x61, 0xff, 0xfe, 0x0a]));
  assert.strictEqual(await read(), "a\u00ff\u00fe\n", "bytes as they are");
  assert.strictEqual(ctx.DLZMOD_logsTail("ab\ncd\nef", 4), "ef");
  assert.strictEqual(ctx.DLZMOD_logsTail("ab", 4), "ab");
});
