// Tests for dlzmod-server-restart.js: Restart Now for an approved update. The command never runs here: each
// rig has its own stand-in, and the harness refuses it everywhere else
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { ctx, test, plain, pendingDir, paired, sendTo, remoteTo, tmpDir, HANDLERS, PHONE, ROOTS, SCREEN, SUM_A, SUM_B,
  upMedia } = require("./harness");

const REBOOT = "/bin/systemctl reboot", SYNC = "/usr/bin/sync";
const STORING = "The mixer is still storing something.\nTry again in a few seconds.";

const RESTARTING = "The mixer is restarting.";
const LATER = () => new Promise((done) => setTimeout(done, 100));

// an approved update, a mixer at rest and a card that is read-only; o: keys, fail (a program that fails), mounts,
// on(cmd): called as a program runs; save: stock's state save
const rig = (o = {}) => {
  ctx.DLZMOD_restartOver();   // the test before it left the mixer going down
  const dir = pendingDir();
  if (o.approved !== false) fs.writeFileSync(path.join(dir, "approved"), SUM_A + "\n");
  const mounts = path.join(tmpDir("restart"), "mounts");
  fs.writeFileSync(mounts, o.mounts || "/dev/mmcblk0p2 /tmp/mnt/mmcblk0p2 vfat ro,noatime 0 0\n");
  const r = { dir, sent: [], steps: [], keys: o.keys || {} };
  const run = async (file, args) => {
    const cmd = [file].concat(plain(args)).join(" ");
    r.steps.push(cmd);
    if (o.on) o.on(cmd, r);
    const ok = o.fail !== cmd;
    return { ok, out: "", err: ok ? "" : "Failed to talk to init daemon" };
  };
  ctx.DLZMOD_run = run;   // (the remounts)
  ctx.getDataKey = (k) => r.keys[k];
  Object.assign(ctx.DLZMOD_media(), { lastRw: 0, finalizing: 0, pending: null });
  clearTimeout(ctx.DLZMOD_media().timer);
  ctx.DLZMOD_media().timer = null;
  const save = o.save || (async () => (r.steps.push("save"), true));
  r.press = (send = sendTo(r.sent), args = { sum: SUM_A }) =>
    ctx.DLZMOD_updateRestart(args, send, { dir, run, save, mounts, limit: o.limit || 60, hold: o.hold });
  r.texts = () => r.sent.map((m) => (assert.strictEqual(m.cmd, "DLZMOD_UPDATE_RESTARTING"), m.data.ok || m.data.text));
  return r;
};
const rebooted = (r) => r.steps.filter((c) => c.includes("reboot")).length;

test("restart: the approved update: the settings saved, the card flushed, then one ordinary restart", async () => {
  const r = rig();
  await r.press();
  assert.deepStrictEqual(r.steps, ["save", SYNC, REBOOT], "in this order, no -f, nothing else");
  assert.deepStrictEqual(r.texts(), [true]);
  const approved = fs.readFileSync(path.join(r.dir, "approved"), "utf8");
  assert.strictEqual(approved, SUM_A + "\n", "the approval stays for the start");
});
test("restart: the screen that asks has loaded, so the count of starts without it is over", async () => {
  const r = rig();
  fs.writeFileSync(path.join(r.dir, "confirm"), SUM_B + " 1\n");
  ctx.DLZMOD_updateNoteSend(sendTo([]), r.dir, path.join(r.dir, "none"));
  await r.press();
  assert.strictEqual(rebooted(r), 1);
  assert.ok(!fs.existsSync(path.join(r.dir, "confirm")), "the next start counts from the new install only");
});
test("restart: a writable card goes read-only first; one still in use is waited for, then refused", async () => {
  const RW = "/dev/mmcblk0p2 /tmp/mnt/mmcblk0p2 vfat rw,noatime 0 0\n";
  const RO = "/usr/bin/mount -o remount,ro /tmp/mnt/mmcblk0p2";
  const r = rig({ mounts: RW });
  await r.press();
  assert.deepStrictEqual(r.steps, [RO, "save", SYNC, REBOOT]);
  const open = rig({ mounts: RW, fail: RO });
  await open.press();
  assert.deepStrictEqual(open.texts(),
    ["The mixer still writes to the SD card or\nUSB drive. Try again in a few seconds."]);
  assert.deepStrictEqual([...new Set(open.steps)], [RO], "neither saved nor restarted");
});
test("restart: right after an update came in it waits until the card is read-only again, not refused", async () => {
  const r = rig({ limit: 1000 });
  const media = ctx.DLZMOD_media();
  media.timer = setTimeout(() => (media.timer = null), 300);   // DLZMOD_roLater's (10 s on the mixer)
  const p = r.press();
  await new Promise((done) => setTimeout(done, 100));
  assert.deepStrictEqual([r.steps, r.sent], [[], []], "still waiting");
  await p;
  assert.deepStrictEqual([rebooted(r), r.texts()], [1, [true]]);
});
test("restart: only the mixer's own screen: no browser, paired or not, and no OSC, whatever they send", async () => {
  ctx.DLZMOD_osc = undefined;
  const osc = Object.assign(() => {}, { dlzmodOsc: true });
  const allowed = (send) => ctx.DLZMOD_cmdAllowed(HANDLERS, "DLZMOD_UPDATE_RESTART", { sum: SUM_A }, send, ROOTS);
  for (const send of [PHONE, paired([]), osc, undefined]) {
    assert.strictEqual(allowed(send), "only on the mixer's own screen");
  }
  assert.strictEqual(allowed(SCREEN), "");
  // and the command itself, should the filter ever let one through
  const r = rig();
  const odd = Object.assign(remoteTo(r.sent), { dlzmodLocal: "yes" });
  for (const send of [remoteTo(r.sent), paired(r.sent), odd]) await r.press(send);
  await r.press(osc);
  assert.deepStrictEqual(r.texts(), Array(3).fill("The mixer can only be restarted\non its own screen."));
  assert.deepStrictEqual(r.steps, []);
});
test("restart: not on a locked mixer; once unlocked it restarts", async () => {
  const r = rig({ keys: { lock: "x" } });
  await r.press();
  assert.deepStrictEqual([r.texts(), r.steps], [["The mixer is locked.\nUnlock it first."], []]);
  r.keys.lock = "";
  await r.press();
  assert.strictEqual(rebooted(r), 1, "nothing is left held");
});
test("restart: no general restart: only with an approved update, and only for that one", async () => {
  const none = rig({ approved: false });
  await none.press();
  const other = rig();
  for (const args of [{ sum: SUM_B }, {}, null, "x", { sum: [SUM_A] }]) await other.press(sendTo(other.sent), args);
  assert.deepStrictEqual([[...new Set(other.texts())], other.steps],
    [["This update is no longer waiting on the card."], []],
    "another one came in between the question and the tap");
  const gone = rig();
  fs.rmSync(path.join(gone.dir, "pending"));
  await gone.press();
  for (const r of [none, gone]) {
    assert.deepStrictEqual([...new Set(r.texts())], ["There is no update to install."]);
    assert.deepStrictEqual(r.steps, []);
  }
});

// each thing that runs, as [what, on, off, the text]
const REC = "The mixer is busy with a recording.\nTry again when it has finished.";
const FILE = "The mixer is busy with another file.\nTry again when it has finished.";
const ENDS = "\nTry again when it has finished, or use\nthe switch on the back: off, then on.";
// a download that a paired device's browser has asked for and does not end
const downloadBy = (name) => {
  const res = {}, { DLZMOD_pair: pair } = ctx;
  return [() => {
    ctx.DLZMOD_pair = () => ({ devices: { h: { name } } });
    ctx.DLZMOD_pairedRequests.set(res, { hash: "h", req: {} });
    ctx.DLZMOD_recWatchState.running.add(res);
  }, () => {
    ctx.DLZMOD_pair = pair;
    ctx.DLZMOD_pairedRequests.delete(res);
    ctx.DLZMOD_recWatchState.running.delete(res);
  }];
};
const flag = (get, k) => [() => (get()[k] = true), () => (get()[k] = false)];
const BUSY = [
  ...[{ recState: 1 }, { recState: 2 }, { recState: 3 }, { hw_rec: 1 }, { "sample.rec.state": 1 },
    { "sample.rec.state": 2, "sample.rec.file": "/tmp/mnt/mmcblk0p2/x/RS_0001.wav" }]
    .map((keys) => ["recording: " + JSON.stringify(keys), () => {}, () => {}, REC, keys]),
  ["a recording starting, by the screen, the record key or OSC: its state shows only later",
    ...(() => {
      let end;
      return [() => {
        ctx.DLZMOD_run = async () => ({ ok: true, out: "", err: "" });
        const get = ctx.getDataKey;
        ctx.getDataKey = (k) => (k === "sd" ? 1 : get(k));
        ctx.DLZMOD_recStart(() => new Promise((resolve) => (end = resolve)), "/m", null);
        return new Promise((resolve) => setImmediate(resolve));
      }, async () => {
        while (!end && ctx.DLZMOD_recStartRuns()) await new Promise((resolve) => setImmediate(resolve));
        if (end) end();
        while (ctx.DLZMOD_recStartRuns()) await new Promise((resolve) => setImmediate(resolve));
      }];
    })(), REC],
  ["a recording file being finished",
    () => ctx.DLZMOD_media().finalizing++, () => ctx.DLZMOD_media().finalizing--, REC],
  ["an update or settings file written, sent or copied", ...flag(() => ctx.DLZMOD_updateWrite, "running"), FILE],
  ["settings being loaded", ...flag(() => ctx.DLZMOD_settingsState, "loading"), FILE],
  ["the backup being deleted", ...flag(() => ctx.DLZMOD_backupDeleteState, "running"), FILE],
  ["the start-up log being copied", ...flag(() => ctx.DLZMOD_bootlogState, "running"), FILE],
  ["a recording being downloaded",
    () => ctx.DLZMOD_recWatchState.running.add("x"), () => ctx.DLZMOD_recWatchState.running.clear(),
    "A recording is being downloaded." + ENDS],
  ["a recording being downloaded by a phone", ...downloadBy("iPhone"), "iPhone is downloading a recording." + ENDS],
  ["one by a phone with a long name", ...downloadBy("Anna's old Android phone"),
    "Anna's old Android phone\nis downloading a recording." + ENDS],
  ["a network change", ...flag(() => ctx.DLZMOD_netRun, "busy"), STORING],
  ["a new time or time zone", ...flag(() => ctx.DLZMOD_timeRun, "busy"), STORING],
];
test("restart: refused while anything records, writes or stores, with the reason", async () => {
  for (const [what, on, off, text, keys] of BUSY) {
    const r = rig({ keys });
    on();
    try {
      await r.press();
    } finally {
      await off();
    }
    assert.deepStrictEqual([r.texts(), r.steps], [[text], []], what);
  }
});
test("restart: what starts between the tap and the restart stops it, at the last look too", async () => {
  for (const [what, on, off, text, keys] of BUSY) {
    if (what.startsWith("an update")) continue;   // Restart Now holds that one itself (below)
    const r = rig({ on: (cmd, rr) => cmd === SYNC && (on(), Object.assign(rr.keys, keys)) });
    try {
      await r.press();
    } finally {
      await off();
    }
    assert.deepStrictEqual([r.texts(), rebooted(r)], [[text], 0], what);
  }
  // the recording's own first step, before it shows as one
  const r = rig({ on: (cmd) => cmd === SYNC && (ctx.DLZMOD_media().lastRw = ctx.DLZMOD_monoNow()) });
  await r.press();
  ctx.DLZMOD_media().lastRw = 0;
  assert.deepStrictEqual([r.texts(), rebooted(r)], [[STORING], 0]);
});
test("restart: no upload, copy or second restart starts while it is under way", async () => {
  const seen = [];
  const r = rig({ on: (cmd, rr) => {
    if (cmd !== SYNC) return;
    seen.push(ctx.DLZMOD_updateWrite.running, ctx.DLZMOD_filesBusy());
    rr.press();
  } });
  await r.press();
  assert.deepStrictEqual(seen, [true, RESTARTING]);
  assert.deepStrictEqual([rebooted(r), r.texts()], [1, [true]], "the second tap: nothing of its own");
});
test("restart: a snapshot, preset, format or file command refuses it until it ends, also in an error", async () => {
  const storing = (cmd) => {
    let end;
    const answer = ctx.DLZMOD_cmdNoted(cmd, new Promise((resolve, reject) => (end = { resolve, reject })));
    return { answer, end };
  };
  for (const cmd of ["SNAP_SAVE", "SNAP_LOAD", "PRESET_WRITE", "MEDIA_RENAME", "SAMPLE_REC_STORE", "REC_START",
    "FORMAT_USB", "FACTORY_RESET"]) {
    const r = rig(), c = storing(cmd);
    await r.press();
    assert.deepStrictEqual([r.texts(), r.steps], [[STORING], []], cmd);
    if (cmd === "SNAP_SAVE") {
      c.end.reject(new Error("ENOSPC"));
      await assert.rejects(c.answer, /ENOSPC/, "stock still gets the error");
    } else {
      c.end.resolve("done");
      assert.strictEqual(await c.answer, "done", "stock's own answer");
    }
    await r.press();
    assert.strictEqual(rebooted(r), 1, cmd + " over");
  }
  const r = rig();
  storing("MEDIA_PLAY");
  assert.strictEqual(ctx.DLZMOD_cmdNoted("SNAP_SAVE", undefined), undefined, "an answer that is no promise");
  await r.press();
  assert.strictEqual(rebooted(r), 1, "playing is not storing");
});
test("restart: a command that never ends (a pad sound that does not open) counts for two minutes", async () => {
  const r = rig(), storing = ctx.DLZMOD_restartState.storing;
  ctx.DLZMOD_cmdNoted("SAMPLE_LOAD", new Promise(() => {}));
  await r.press();
  for (const mark of storing.keys()) storing.set(mark, ctx.DLZMOD_monoNow() - 121000);
  await r.press();
  assert.deepStrictEqual([r.texts(), storing.size], [[STORING, true], 0]);
});
test("restart: settings that cannot be saved, or a card that does not answer: no restart", async () => {
  let tries = 0;
  const late = rig({ limit: 1000, save: async () => ++tries > 1 });
  await late.press();
  assert.deepStrictEqual([tries, rebooted(late)], [2, 1], "a save already under way is waited for");
  for (const save of [async () => false, () => new Promise(() => {})]) {
    const r = rig({ save });
    await r.press();
    assert.deepStrictEqual([r.texts(), r.steps],
      [["The mixer's settings could not be saved.\nTry again in a few seconds."], []]);
  }
  const r = rig({ fail: SYNC });
  await r.press();
  assert.deepStrictEqual(r.texts(),
    ["The SD card or USB drive does not answer.\nTake the USB drive out and try again."]);
  assert.strictEqual(rebooted(r), 0);
});
test("restart: a command that fails asks for the switch, once; the next tap may try again", async () => {
  const r = rig({ fail: REBOOT });
  await r.press();
  assert.deepStrictEqual(r.texts(), ["The mixer could not restart.\nUse the switch on the back: off, then on."]);
  await new Promise((done) => setTimeout(done, 100));
  assert.strictEqual(rebooted(r), 1, "no retry by itself");
  assert.deepStrictEqual([ctx.DLZMOD_restartState.running, ctx.DLZMOD_updateWrite.running], [false, false]);
  assert.deepStrictEqual(await recStarts(r), Object.keys(REC_WAYS), "everything records again at once");
  await r.press(Object.assign(() => {
    throw new Error("socket closed");
  }, { dlzmodLocal: true }));
  assert.strictEqual(rebooted(r), 2, "an answer nobody takes ends nothing");
});
// every way to start a recording: [the command or key, what it starts from]. OSC sends the same commands
const REC_WAYS = {
  "REC on the screen or OSC": { cmd: "REC_START" },
  "the record key": { cmd: "HWREC", args: { val: 1 } },
  "going on with a paused one": { cmd: "REC_CONT" },
  "the pad recorder": { cmd: "SAMPLE_REC" },
  "a key set by a client": { key: "recState", value: 1 },
  "the pad recorder's key": { key: "sample.rec.state", value: 1 },
};
// which of them start one now, as the hub takes them: the command check, then REC_START's and the record
// key's own start (patch.py)
const recStarts = async (r, send = remoteTo([])) => {
  const started = [], all = Object.assign({}, HANDLERS);
  for (const w of Object.values(REC_WAYS)) if (w.cmd) all[w.cmd] = () => {};
  r.told = [];
  Object.assign(r.keys, { sd: 1, recState: 0 });
  for (const [name, w] of Object.entries(REC_WAYS)) {
    const refused = w.key ? !ctx.DLZMOD_keyAllowed(w.key, w.value, send)
      : ctx.DLZMOD_cmdAllowed(all, w.cmd, w.args, send, ROOTS);
    if (refused) continue;
    if (w.cmd !== "REC_START" && w.cmd !== "HWREC") {
      started.push(name);
      continue;
    }
    await ctx.DLZMOD_recStart(async () => {
      started.push(name);
      r.keys.recState = 1;
    }, "/m", { send: (m) => r.told.push(m.data.why) });
    r.keys.recState = 0;
  }
  return started;
};
test("restart: from the last look on until the mixer is down nothing starts to record, whoever asks", async () => {
  const seen = [];
  const r = rig({ on: (cmd, rr) => cmd === REBOOT && seen.push(recStarts(rr)) });
  assert.deepStrictEqual(await recStarts(r), Object.keys(REC_WAYS), "before");
  await r.press();
  assert.deepStrictEqual(await Promise.all(seen), [[]], "while the command runs");
  const osc = Object.assign(() => {}, { dlzmodOsc: true });
  for (const send of [SCREEN, PHONE, paired([]), osc]) {
    assert.deepStrictEqual([await recStarts(r, send), r.told], [[], ["restarting"]],
      "after it: Mackie's programs run on");
  }
  const pad = ctx.DLZMOD_cmdAllowed({ PADPRSD() {} }, "PADPRSD", { idx: 0, val: 1 }, SCREEN, ROOTS);
  assert.strictEqual(pad, "", "a pad plays");
  assert.strictEqual(ctx.DLZMOD_keyAllowed("i.0.mix", -5, SCREEN), true, "a fader moves");
  assert.strictEqual(ctx.DLZMOD_keyAllowed("recState", 0, SCREEN), true, "a recording's end");
});
test("restart: meanwhile no snapshot, preset, format or file either; a browser is told", async () => {
  const r = rig();
  await r.press();
  for (const cmd of ["SNAP_SAVE", "SNAP_LOAD", "SNAP_DELETE", "PRESET_WRITE", "MEDIA_RENAME", "SAMPLE_REC_STORE",
    "FORMAT_USB", "FACTORY_RESET", "SAMPLE_REC", "DLZMOD_UPDATE_REVERT"]) {
    assert.strictEqual(ctx.DLZMOD_downRefusal(cmd, SCREEN), "the mixer is restarting", cmd);
  }
  const phone = [], all = Object.assign({ SNAP_SAVE() {} }, HANDLERS);
  const why = ctx.DLZMOD_cmdAllowed(all, "SNAP_SAVE", { name: "x" }, remoteTo(phone), ROOTS);
  assert.strictEqual(why, "the mixer is restarting");
  assert.deepStrictEqual(phone.map((m) => [m.cmd, m.data.why]), [["DLZMOD_REC_REFUSED", "restarting"]]);
  // an upload, a download, a copy, settings: the one write to the card stays taken, and says why
  assert.strictEqual(ctx.DLZMOD_updateWrite.running, true);
  assert.deepStrictEqual(plain(ctx.DLZMOD_uploadRefusal(r.dir)), [409, RESTARTING]);
  assert.strictEqual(ctx.DLZMOD_relRefusal(r.dir, "Copy"), RESTARTING);
  assert.strictEqual(ctx.DLZMOD_filesBusy(), RESTARTING);
  await r.press();
  assert.strictEqual(rebooted(r), 1, "no second restart");
});
test("restart: no restart came: after as long as the screen waits everything is allowed again", async () => {
  const holds = require("vm").runInContext("DLZMOD_RESTART_HOLD_MS", ctx);
  assert.strictEqual(holds, 100000, "as DLZMOD_RESTART_MS in the app");
  const r = rig({ hold: 50 });
  await r.press();
  assert.strictEqual(ctx.DLZMOD_restartState.down, true);
  await LATER();
  const s = ctx.DLZMOD_restartState;
  assert.deepStrictEqual([s.running, s.down, ctx.DLZMOD_updateWrite.running],
    [false, false, false]);
  assert.deepStrictEqual(await recStarts(r), Object.keys(REC_WAYS));
  await r.press();
  assert.strictEqual(rebooted(r), 2, "the next tap may try again");
});
test("restart: refused at the last look: recording is allowed again at once", async () => {
  const r = rig({ on: (cmd, rr) => cmd === SYNC && (rr.keys.recState = 1) });
  await r.press();
  assert.deepStrictEqual([r.texts(), ctx.DLZMOD_updateWrite.running], [[REC], false]);
  assert.deepStrictEqual(await recStarts(r), Object.keys(REC_WAYS));
});
test("restart: patch.py hands it stock's forced save and notes every command's run", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "..", "patch.py"), "utf8");
  assert.ok(src.includes("DLZMOD_UPDATE_RESTART(e,t,a,i){DLZMOD_updateRestart(e,i,{save:()=>Et(!0)})},"));
  assert.ok(src.includes('"s=await DLZMOD_cmdNoted(a,pa[a](i,n,e,t.send));"'));
});
test("tests never restart this PC: the harness refuses such a program", async () => {
  const { REAL } = require("./harness"), cp = require("child_process");
  for (const args of [["/bin/systemctl", ["reboot"]], ["/usr/sbin/poweroff", []]]) {
    assert.throws(() => cp.execFile(...args, () => {}), /never restart/);
    const r = await REAL.run(...args);
    assert.deepStrictEqual([r.ok, /never restart/.test(r.err)], [false, true]);
  }
  ctx.DLZMOD_restartOver();
  upMedia();   // (its own stand-in for DLZMOD_run again)
});
