// Tests for dlzmod-failingcard.js: the message that the SD card is failing. The files the kernel keeps in
// memory are stand-ins in a temp folder; the kernel log is a list of lines, one per read, as /dev/kmsg
// gives them
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ctx, ui, test, fakeTimers, reset, settingsPage } = require("./harness");

const GOOD = "sysfs /sys sysfs rw 0 0\n/dev/mmcblk0p1 / ext4 rw,noatime,errors=remount-ro,commit=10 0 0\n" +
  "/dev/mmcblk0p2 /tmp/mnt/mmcblk0p2 vfat ro,relatime 0 0\n/dev/sda1 /tmp/mnt/sda1 vfat ro 0 0\n";
const READ_ONLY = GOOD.replace("ext4 rw,", "ext4 ro,");
const IO = "blk_update_request: I/O error, dev mmcblk0, sector 447832 op 0x0:(READ) flags 0x0 phys_seg 1 prio class 0";
const RETRY = "sunxi-mmc 1c0f000.mmc: data error, sending stop command";
const CHECKED = "armbian_root: clean, 60000/900000 files, 600000/3700000 blocks\n";
const CHECKED_BAD = "armbian_root contains a file system with errors, check forced.\narmbian_root: 60000/900000 files\n";

// a mixer with a good card; o: what is different. log: [seconds, text, priority] per line. poll(): one look
const rig = (o, fn) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzcard-"));
  const at = (n) => path.join(dir, n);
  const put = (n, text) => (fs.mkdirSync(path.dirname(at(n)), { recursive: true }), fs.writeFileSync(at(n), text));
  const lines = [], opened = [], closed = [];
  const say = (list) => list.forEach(([s, text, prio = 3]) =>
    lines.push(`${prio},7,${Math.round(s * 1e6)},-;${text}\n SUBSYSTEM=x\n`));
  const fail = (code) => {
    throw Object.assign(new Error(code), { code });
  };
  const fake = Object.assign({}, fs, {
    openSync: (f, flags) => {
      if (f !== at("kmsg")) return fs.openSync(f, flags);
      if (o.noLog) fail("EPERM");
      opened.push(flags);
      return 777;
    },
    closeSync: (fd) => (fd === 777 ? closed.push(fd) : fs.closeSync(fd)),
    readSync(fd, buf) {
      assert.strictEqual(fd, 777);
      if (!lines.length) fail("EAGAIN");
      const l = lines.shift();
      if (l === "EPIPE") fail("EPIPE");
      return Buffer.from(l).copy(buf);
    },
    readlinkSync: (f) => (f === at("block") + "/mmcblk0" && !o.noSlot
      ? "../devices/platform/soc/1c0f000.mmc/mmc_host/mmc0/mmc0:aaaa/block/mmcblk0" : fail("ENOENT")),
  });
  put("mounts", GOOD);
  put("uptime", "1000.50 3000.00\n");
  put("run/clock", "321 990\n");
  put("proc/321/comm", "dlzmod-clock\n");
  put("ext4/mmcblk0p1/errors_count", "0\n");
  put("fsck.log", CHECKED);
  for (const [n, text] of Object.entries(o.files || {})) put(n, text);
  say(o.log || []);
  const had = { files: ctx.DLZMOD_failFiles, state: ctx.DLZMOD_failState, console: ctx.console };
  const logged = [], keep = (...a) => logged.push(a.join(" "));
  Object.assign(ctx, { fs: fake, TextDecoder, console: { log: keep, error: keep } });
  ctx.DLZMOD_failFiles = { mounts: at("mounts"), uptime: at("uptime"), proc: at("proc") + "/", block: at("block") + "/",
    ext4: at("ext4") + "/", log: at("kmsg"), saved: at("run/clock"), checked: at("fsck.log"), told: at("run/told") };
  const fresh = () => (ctx.DLZMOD_failState = { timer: null, log: null, retries: [], looked: false });
  fresh();
  ui.popups.length = 0;
  try {
    return fn({ poll: () => ctx.DLZMOD_failPoll(), put, say, lines, opened, closed, logged, fresh,
      said: () => ui.popups.map((p) => p.text.split("\n").join(" ")), state: () => ctx.DLZMOD_failState });
  } finally {
    ctx.DLZMOD_failFiles = had.files;
    ctx.DLZMOD_failState = had.state;
    ctx.console = had.console;
    delete ctx.fs;
    delete ctx.TextDecoder;
    ui.popups.length = 0;
    fs.rmSync(dir, { recursive: true, force: true });
  }
};
const NOW = "The SD card is not working properly. Recording and saving may fail. " +
  "Switch the mixer off and on when it suits you. If this comes back, replace the card.";
const BEFORE = "The SD card did not work properly the last time the mixer was on. Recordings or settings may be missing. " +
  "If this comes back, replace the card.";
// what one look says
const look = (o) => rig(o, (r) => (r.poll(), r.said()));

test("failing card: a good card says nothing, however often it is looked at", () => {
  rig({}, (r) => {
    for (let i = 0; i < 5; i++) r.poll();
    assert.deepStrictEqual(r.said(), []);
    assert.deepStrictEqual(r.logged, []);
    assert.strictEqual(r.opened.length, 1, "the kernel log is opened once");
    assert.strictEqual(r.opened[0] & fs.constants.O_NONBLOCK, fs.constants.O_NONBLOCK || 0);
  });
});
test("failing card: the system read-only is said once, closed only by its button, then the watching ends", () => {
  rig({ files: { mounts: READ_ONLY } }, (r) => {
    r.poll();
    assert.deepStrictEqual(r.said(), [NOW]);
    assert.strictEqual(ui.popups[0].opts.autoCloseModal, false, "a page switch leaves it");
    assert.strictEqual(ui.popups[0].opts.title, "SD Card");
    assert.ok(ui.popups[0].text.split("\n").every((l) => l.length <= 44), "fits the popup");
    assert.match(r.logged[0], /failing: the system on it is read-only/);
  });
});
test("failing card: DLZDATA or a USB stick read-only is normal, and a PC's system is not looked at", () => {
  assert.deepStrictEqual(look({}), []);
  assert.deepStrictEqual(look({ files: { mounts: "/dev/sdc / ext4 ro 0 0\n" }, log: [[5, IO]] }), []);
  assert.deepStrictEqual(look({ files: { mounts: "" } }), []);
});
test("failing card: errors the kernel gave up on, also from before the screen was there", () => {
  assert.deepStrictEqual(look({ log: [[33, "usb 1-1: new device"], [35, IO]] }), [NOW]);
  assert.deepStrictEqual(look({ log: [[35, "mmcblk0: recovery failed!"]] }), [NOW]);
  assert.deepStrictEqual(look({ log: [[35, "EXT4-fs error (device mmcblk0p1): ext4_find_entry:1535: inode #2"]] }), [NOW]);
  rig({}, (r) => {
    r.poll();
    r.say([[900, IO]]);
    r.poll();
    assert.deepStrictEqual(r.said(), [NOW], "one that comes later");
    assert.match(r.logged[0], /I\/O error, dev mmcblk0/);
    assert.deepStrictEqual(r.closed, [777]);
  });
});
test("failing card: other devices, other partitions, optional commands and other programs' lines do not count", () => {
  const no = (text, prio) => assert.deepStrictEqual(look({ log: [[35, text, prio]] }), [], text);
  no(IO.replace("mmcblk0", "sda"));
  no(IO.replace("mmcblk0", "mmcblk1"));
  no(IO.replace("mmcblk0", "mmcblk0boot0"));
  no(IO.replace("0x0:(READ)", "0x3:(DISCARD)"));
  no("mmcblk1: recovery failed!");
  no("EXT4-fs error (device mmcblk1p1): ext4_lookup");
  no("EXT4-fs (mmcblk0p1): error count since last fsck: 3");
  no("FAT-fs (mmcblk0p2): error, fat_get_cluster: invalid cluster chain (i_pos 0)");
  no("FAT-fs (sda1): Volume was not properly unmounted. Some data may be corrupt. Please run fsck.");
  no(IO, 11);   // written there by a program, not by the kernel
});
test("failing card: transfer errors that passed count when three come within ten minutes", () => {
  assert.deepStrictEqual(look({ log: [[35, RETRY], [35.1, RETRY]] }), [], "two");
  assert.deepStrictEqual(look({ log: [[35, RETRY], [35.1, RETRY], [35.2, RETRY]] }), [NOW], "three at once");
  assert.deepStrictEqual(look({ log: [[35, RETRY], [400, RETRY], [636, RETRY]] }), [], "three over more than ten minutes");
  assert.deepStrictEqual(look({ log: [[35, RETRY], [400, RETRY], [636, RETRY], [800, RETRY]] }), [NOW], "the last three");
  const emmc = RETRY.replace("1c0f000", "1c11000");
  assert.deepStrictEqual(look({ log: [[35, emmc], [35, emmc], [35, emmc]] }), [], "the internal memory's controller");
  assert.deepStrictEqual(look({ noSlot: true, log: [[35, RETRY], [35, RETRY], [35, RETRY]] }), [], "the slot not known");
  assert.deepStrictEqual(look({ noSlot: true, log: [[35, IO]] }), [NOW], "the other lines still count");
});
test("failing card: lines lost from the kernel log are passed over, without the log the other signs stay", () => {
  rig({}, (r) => {
    r.lines.push("EPIPE");
    r.say([[35, IO]]);
    r.poll();
    assert.deepStrictEqual(r.said(), [NOW]);
  });
  rig({ noLog: true }, (r) => {
    r.poll();
    r.poll();
    assert.deepStrictEqual([r.said(), r.logged.length], [[], 1], "said once in the log");
    r.put("mounts", READ_ONLY);
    r.poll();
    assert.deepStrictEqual(r.said(), [NOW]);
  });
});
test("failing card: a save that does not come back, only while dlzmod-clock runs", () => {
  const saved = (s, extra) => look({ files: Object.assign({ "run/clock": "321 " + s + "\n" }, extra) });
  assert.deepStrictEqual(saved(879), [NOW], "121 s ago");
  assert.deepStrictEqual(saved(881), [], "119 s ago: a slow save");
  assert.deepStrictEqual(saved(1100), [], "never in the future");
  assert.deepStrictEqual(saved(100, { "proc/321/comm": "node\n" }), [], "its number taken by another program");
  assert.deepStrictEqual(look({ files: { "run/clock": "322 100\n" } }), [], "ended or stopped");
  assert.deepStrictEqual(look({ files: { "run/clock": "" } }), [], "caught while it is written");
  assert.deepStrictEqual(look({ files: { "run/clock": "321 1" } }), [], "or half written");
});
test("failing card: errors before this start are said once, also when the app starts again", () => {
  rig({ files: { "fsck.log": CHECKED_BAD } }, (r) => {
    r.poll();
    r.poll();
    assert.deepStrictEqual(r.said(), [BEFORE]);
    assert.ok(ui.popups[0].text.split("\n").every((l) => l.length <= 44), "fits the popup");
    r.fresh();
    r.poll();
    assert.deepStrictEqual(r.said(), [BEFORE], "the app started again");
    r.say([[900, IO]]);
    r.poll();
    assert.deepStrictEqual(r.said(), [BEFORE, NOW], "and it fails again");
  });
  assert.deepStrictEqual(look({ files: { "ext4/mmcblk0p1/errors_count": "3\n" } }), [BEFORE], "the count, not set back");
  assert.deepStrictEqual(look({ files: { "fsck.log": CHECKED_BAD, mounts: READ_ONLY } }), [NOW], "now goes first");
  assert.deepStrictEqual(look({ files: { "fsck.log": "x: recovering journal\n" + CHECKED } }), [], "a power cut");
});
test("failing card: the Mod page starts it on the mixer's own screen only, once, and an error in it ends it quietly", () => {
  const t = fakeTimers();
  try {
    rig({}, (r) => {
      const watching = () => t.intervals.filter((i) => i.fn === ctx.DLZMOD_failPoll).length;
      const real = ctx.fs;
      reset();
      delete ctx.fs;
      settingsPage();
      assert.strictEqual(watching(), 0, "no files in a browser");
      ctx.fs = real;
      ctx.EXTERNAL = true;
      settingsPage();
      assert.strictEqual(watching(), 0, "not for a phone");
      ctx.EXTERNAL = false;
      ctx.setInterval = (fn, ms) => t.intervals.push({ fn, ms });
      settingsPage();
      settingsPage();
      assert.strictEqual(watching(), 1);
      ctx.fs.readSync = () => {
        throw new Error("broken");
      };
      r.poll();
      assert.match(r.logged[0], /no longer watching the SD card: broken/);
      assert.deepStrictEqual([r.said(), r.closed], [[], [777]]);
    });
  } finally {
    t.restore();
    reset();
  }
});
