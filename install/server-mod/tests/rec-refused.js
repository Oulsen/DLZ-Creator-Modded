// Tests for dlzmod-server-recrefused.js: a recording that cannot start says why
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { ctx, test, plain, INSTALL } = require("./harness");

// the hub's keys for one test; getDataKey is the mod's only way to them
const keysRig = (keys) => {
  const saved = ctx.getDataKey;
  ctx.getDataKey = (k) => keys[k];
  return () => (ctx.getDataKey = saved);
};
const busRig = () => {
  const sent = [];
  return { sent, bus: { send: (m) => sent.push(m) } };
};
const msg = (why, medium) => ({ cmd: "DLZMOD_REC_REFUSED", id: 0, data: { why, medium } });

test("recording refused: the medium's state from the hub's keys", () => {
  const get = (v) => (k) => ({ sd: v })[k];
  assert.strictEqual(ctx.DLZMOD_recMedium("sd", get(1)), "");
  assert.strictEqual(ctx.DLZMOD_recMedium("sd", get(0)), "none");
  assert.strictEqual(ctx.DLZMOD_recMedium("sd", get(2)), "unsupported");
  assert.strictEqual(ctx.DLZMOD_recMedium("sd", get(undefined)), "none");
});
test("recording refused: full is less than a minute of recording left, stereo or multitrack", async () => {
  const saved = ctx.DLZMOD_run;
  const calls = [];
  let out = "";
  ctx.DLZMOD_run = async (f, args, input, timeout) => {
    calls.push([f].concat(args, [timeout]));
    return out === null ? { ok: false, out: "", err: "no df" } : { ok: true, out, err: "" };
  };
  const df = (kb) => "Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/x 1000000 1 " + kb + " 1% /m\n";
  try {
    out = df(17000);   // stereo: 60 s are 16875 kB
    assert.strictEqual(await ctx.DLZMOD_recFull("/m", 2), false);
    out = df(16875);
    assert.strictEqual(await ctx.DLZMOD_recFull("/m", 2), true);
    out = df(100000);   // multitrack: 60 s of 14 channels are about 118000 kB
    assert.strictEqual(await ctx.DLZMOD_recFull("/m", 14), true);
    out = df(0);
    assert.strictEqual(await ctx.DLZMOD_recFull("/m", 2), true);
    out = "nonsense";
    assert.strictEqual(await ctx.DLZMOD_recFull("/m", 2), false, "unreadable: stock starts as before");
    out = null;
    assert.strictEqual(await ctx.DLZMOD_recFull("/m", 2), false, "df fails: stock starts as before");
    assert.deepStrictEqual(plain(calls[0]), ["/usr/bin/df", "-k", "/m", 3000]);
  } finally {
    ctx.DLZMOD_run = saved;
  }
});
test("recording refused: a df stuck in the kernel does not hold the start up: stock starts as before", async () => {
  const saved = ctx.DLZMOD_run;
  ctx.DLZMOD_run = () => new Promise(() => {});
  try {
    assert.strictEqual(await ctx.DLZMOD_recFull("/m", 2, 5), false);
  } finally {
    ctx.DLZMOD_run = saved;
  }
});
test("recording refused: a start that hangs is told and given up, the next press starts one", async () => {
  const saved = ctx.DLZMOD_run;
  ctx.DLZMOD_run = async () => ({ ok: true, out: "h\n/dev/x 9 1 999999999 1% /m\n", err: "" });
  const keys = { usb: 1, sd: 1, recState: 0, "settings.rec.toUSB": 1 };
  const undo = keysRig(keys);
  const { sent, bus } = busRig();
  const starts = [];
  let fail;
  const hung = new Promise((resolve, reject) => (fail = reject));
  try {
    const first = ctx.DLZMOD_recStart((s) => (starts.push(s), hung), "/m", bus, 30);
    await ctx.DLZMOD_recStart(async () => assert.fail("a second take"), "/m", bus, 30);
    await new Promise((r) => setTimeout(r, 60));
    assert.deepStrictEqual(plain(sent), [msg("failed", "usb")]);
    keys["settings.rec.toUSB"] = 0;
    let release;
    const second = ctx.DLZMOD_recStart(() => new Promise((r) => (release = r)), "/m", bus, 5000);
    await new Promise((r) => setTimeout(r, 5));
    assert.deepStrictEqual(starts.map((s) => s.gone), [true], "stock's part of it stops when it answers after all");
    // it fails after all: told once, and the running start stays the only one
    fail(new Error("mount: gone"));
    await first;
    await ctx.DLZMOD_recStart(async () => assert.fail("a second take"), "/m", bus);
    keys.recState = 1;
    release();
    await second;
    assert.strictEqual(sent.length, 1);
  } finally {
    undo();
    ctx.DLZMOD_run = saved;
  }
});
test("recording refused: patch.py stops stock's part of a start that was given up, right after its remount", async () => {
  const text = fs.readFileSync(path.join(INSTALL, "patch.py"), "utf8");
  const code = [...text.matchAll(/^ +'(.*)',?\r?$/gm)].map((m) => m[1]);
  const at = code.findIndex((l) => l.startsWith("async function dlzmod_A_stock("));
  const done = [];
  const c = vm.createContext({ O: () => 0, ce: () => "/m", de: async () => done.push("rw"), DLZMOD_roLater: () => done.push("ro"),
    go: () => done.push("take") });
  vm.runInContext(code[at] + code[at + 1] + "go()}", c);
  await c.dlzmod_A_stock({ gone: false });
  await c.dlzmod_A_stock();
  assert.deepStrictEqual(done.splice(0), ["rw", "take", "rw", "take"]);
  await c.dlzmod_A_stock({ gone: true });
  assert.deepStrictEqual(done, ["rw", "ro"], "no take, the medium back to read-only");
});
test("recording refused: a write-protected card is told apart from other start errors", () => {
  assert.strictEqual(ctx.DLZMOD_recStartError({ stderr: "mount: /tmp/mnt/x: cannot remount /dev/y read-write, is write-protected." }), "protected");
  assert.strictEqual(ctx.DLZMOD_recStartError({ message: "Command failed: mount\nIs Write-Protected" }), "protected");
  assert.strictEqual(ctx.DLZMOD_recStartError(new Error("mount: wrong fs type")), "failed");
  assert.strictEqual(ctx.DLZMOD_recStartError(null), "failed");
});
test("recording refused: a bus that is not there or throws does not break the start", () => {
  ctx.DLZMOD_recRefused(null, "none", "sd");
  ctx.DLZMOD_recRefused({ send() {
    throw new Error("closed");
  } }, "none", "sd");
  const { sent, bus } = busRig();
  ctx.DLZMOD_recRefused(bus, "full", "usb");
  assert.deepStrictEqual(plain(sent), [msg("full", "usb")]);
});
test("recording refused: a start with no medium, an unsupported one or a full one is refused and told", async () => {
  const saved = ctx.DLZMOD_run;
  ctx.DLZMOD_run = async () => ({ ok: true, out: "h\n/dev/x 9 1 5 1% /m\n", err: "" });
  try {
    for (const [keys, why, medium] of [
      [{ sd: 0 }, "none", "sd"],
      [{ "settings.rec.toUSB": 1, usb: 2 }, "unsupported", "usb"],
      [{ sd: 1 }, "full", "sd"]]) {
      const undo = keysRig(keys);
      const { sent, bus } = busRig();
      let started = 0;
      try {
        await ctx.DLZMOD_recStart(async () => started++, "/m", bus);
      } finally {
        undo();
      }
      assert.strictEqual(started, 0, "stock's start does not run: " + why);
      assert.deepStrictEqual(plain(sent), [msg(why, medium)]);
    }
  } finally {
    ctx.DLZMOD_run = saved;
  }
});
test("recording refused: a start that works says nothing; one that throws or records nothing is told", async () => {
  const saved = ctx.DLZMOD_run;
  ctx.DLZMOD_run = async () => ({ ok: true, out: "h\n/dev/x 9 1 999999999 1% /m\n", err: "" });
  const run = async (keys, stock) => {
    const undo = keysRig(Object.assign({ sd: 1 }, keys));
    const { sent, bus } = busRig();
    try {
      await ctx.DLZMOD_recStart(stock, "/m", bus);
    } finally {
      undo();
    }
    return plain(sent);
  };
  try {
    assert.deepStrictEqual(await run({ recState: 1 }, async () => {}), [], "recording");
    assert.deepStrictEqual(await run({ recState: 0 }, async () => {
      throw Object.assign(new Error("Command failed"), { stderr: "mount: is write-protected." });
    }), [msg("protected", "sd")], "a throw does not reach the caller: stock's key press has no catch");
    assert.deepStrictEqual(await run({ recState: 0 }, async () => {
      throw new Error("boom");
    }), [msg("failed", "sd")]);
    assert.deepStrictEqual(await run({ recState: 0 }, async () => {}), [msg("name", "sd")], "stock returned, no recording");
  } finally {
    ctx.DLZMOD_run = saved;
  }
});
test("recording refused: a second press while a start is on its way is dropped, the next one after it runs", async () => {
  const saved = ctx.DLZMOD_run;
  let release;
  const slowDf = new Promise((r) => { release = r; });
  ctx.DLZMOD_run = async () => {
    await slowDf;
    return { ok: true, out: "h\n/dev/x 9 1 999999999 1% /m\n", err: "" };
  };
  const undo = keysRig({ sd: 1, recState: 1 });
  const { bus } = busRig();
  let started = 0;
  const stock = async () => { started++; };
  try {
    const first = ctx.DLZMOD_recStart(stock, "/m", bus);
    await ctx.DLZMOD_recStart(stock, "/m", bus);
    release();
    await first;
    assert.strictEqual(started, 1, "one take for two presses");
    await ctx.DLZMOD_recStart(stock, "/m", bus);
    assert.strictEqual(started, 2, "free again once the first start is done");
  } finally {
    undo();
    ctx.DLZMOD_run = saved;
  }
});
test("recording refused: the record key tells only when One Tap Record would start and cannot", () => {
  const press = (keys, e = { val: 1 }) => {
    const { sent, bus } = busRig();
    ctx.DLZMOD_recKey(e, bus, (k) => keys[k]);
    return plain(sent);
  };
  const base = { "settings.rec.onetap": 1, recState: 0, sd: 1 };
  assert.deepStrictEqual(press(base), [], "usable: stock starts it (DLZMOD_recStart looks again)");
  assert.deepStrictEqual(press({ ...base, sd: 0 }), [msg("none", "sd")]);
  assert.deepStrictEqual(press({ ...base, sd: 2 }), [msg("unsupported", "sd")]);
  assert.deepStrictEqual(press({ ...base, recState: 5 }), [msg("full", "sd")]);
  assert.deepStrictEqual(press({ ...base, sd: 0, "settings.rec.toUSB": 1, usb: 1 }), [], "the stick is the destination");
  assert.deepStrictEqual(press({ ...base, sd: 0, "settings.rec.onetap": 0 }), [], "without One Tap the key opens the panel only");
  assert.deepStrictEqual(press({ ...base, sd: 0 }, { val: 0 }), [], "the release");
  assert.deepStrictEqual(press({ ...base, sd: 0, lock: 1 }), [], "locked");
  assert.deepStrictEqual(press({ ...base, sd: 0, recState: 1 }), [], "recording: the key stops or pauses");
  assert.deepStrictEqual(press({ ...base, sd: 0 }, null), []);
});
