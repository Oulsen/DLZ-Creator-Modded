// A part of the mixer that crashed and runs again says so (../dlzmod-crashed.js), with real files in a folder of
// its own and timers that only run when a test lets them.
const { ctx, ui, test, tick, reset, settings, settingsPage, withGlobals, fakeTimers } = require("./harness");
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

// the message's texts
const SCREEN = "The screen stopped and was started again.";
const SOUND = "The sound stopped and was started again. No sound? Turn the mixer off and on.";
const SAVE = "Save the logs for a bug report: Settings, DLZ Creator Modded, Mod, Save Logs.";

// A mixer switched on: its own folder as /run, a clock (m.now, seconds since power-on), the page shown. fn gets m:
// crash(service, at): a line as dlzmod-restart-pace writes it, start(): the app starts, look(): what the watch on
// the folder does, at(s): the clock there and the waiting look run, said(): the lines shown since the last call
const mixer = (fn, globals = {}) => {
  reset();
  settings();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzmod-crashed-"));
  const files = Object.assign({}, ctx.DLZMOD_crashFiles);
  const f = ctx.DLZMOD_crashFiles;
  Object.assign(f, { dir, told: path.join(dir, "told"), uptime: path.join(dir, "uptime") });
  const list = path.join(dir, f.list), t = fakeTimers(), logs = [], watches = [];
  const app = { navBar: { visible: true }, mWidgets: [] };
  // a timer that is cleared is gone, as a real one
  ctx.setTimeout = (run, ms) => {
    const x = { fn: run, ms };
    t.timeouts.push(x);
    return x;
  };
  ctx.clearTimeout = (x) => t.timeouts.includes(x) && t.timeouts.splice(t.timeouts.indexOf(x), 1);
  const stop = () => {
    t.timeouts.length = 0;
    ctx.DLZMOD_crashState.watch = ctx.DLZMOD_crashState.timer = null;
  };
  // the watch is a stand-in: what it calls is called by look(); the real one has a test of its own
  const watched = Object.assign({}, fs, { watch: (d, cb) => {
    watches.push([d, cb]);
    return { on() {} };
  } });
  const m = { dir, app, logs, list, watches, told: f.told, timers: t,
    crash: (unit, at) => fs.appendFileSync(list, unit + " " + at + "\n"),
    clock: (s) => fs.writeFileSync(f.uptime, s + ".00 1.00\n"),
    start: () => (stop(), ctx.DLZMOD_crashStart()),
    look: () => watches[watches.length - 1][1]("change", f.list),
    at: (s) => {
      m.clock(s);
      const due = t.timeouts.splice(0);
      for (const x of due) x.fn();
    },
    // the second line of a message is a timer too: run what the message queued
    said: () => {
      for (let i; (i = t.timeouts.findIndex((x) => x.ms > 2000)) >= 0;) t.timeouts.splice(i, 1)[0].fn();
      return ui.toasts.splice(0);
    } };
  const log = (...a) => logs.push(a.join(" "));
  stop();
  m.clock(100);
  try {
    withGlobals(Object.assign({ fs: watched, LITE_MODE: 1, canvasWebsocketOpen: true, app,
      console: { log, error: log } }, globals), () => fn(m));
  } finally {
    stop();
    t.restore();
    Object.assign(f, files);
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

test("crashed: nothing crashed: no message, no file, no timer; the page starts it once", () => mixer((m) => {
  ctx.DLZMOD_crashState.watch = null;
  settingsPage();
  settingsPage();
  assert.deepStrictEqual(m.watches.map((w) => w[0]), [m.dir]);
  assert.deepStrictEqual([m.said(), m.timers.timeouts.length, fs.existsSync(m.told), m.logs], [[], 0, false, []]);
}));

test("crashed: a crash is told once, 5 s after it, also when the app starts again", () => mixer((m) => {
  m.start();
  m.crash("glesgui", 100);
  m.look();
  m.at(104);
  assert.deepStrictEqual(m.said(), [], "the parts that crash along with it are waited for");
  m.at(105);
  assert.deepStrictEqual(m.said(), [SCREEN]);
  m.look();
  m.start();
  m.at(300);
  assert.deepStrictEqual([m.said(), m.timers.timeouts.length], [[], 0]);
  assert.ok(m.logs.includes("dlzmod: told on the screen: " + SCREEN));
}));

test("crashed: a crash of the app itself is told by its next run", () => mixer((m) => {
  m.start();
  m.crash("evolve-app", 100);
  m.start();
  m.at(106);
  assert.deepStrictEqual(m.said(), ["The mixer's software stopped and was started again."]);
}));

test("crashed: each service by its part; after the sound and the knobs the mixer off and on, 15 s later", () => {
  const tip = "No sound? Turn the mixer off and on.";
  const software = "The mixer's software stopped and was started again.";
  const knobs = (name) => [name + " and buttons stopped and were started again.", tip];
  for (const [unit, lite, wait, lines] of [
    ["weston-mackie", 1, 5, [SCREEN]], ["evolve-node", 1, 5, [software]], ["dspserver", 1, 15, [SOUND]],
    ["faderlink", 1, 15, knobs("The knobs")], ["faderlink", 0, 15, knobs("The faders")],
  ]) {
    mixer((m) => {
      m.crash(unit, 100);
      m.start();
      m.at(100 + wait - 1);
      assert.deepStrictEqual(m.said(), [], unit + ": too early");
      m.at(100 + wait);
      assert.deepStrictEqual(m.said(), lines, unit);
    }, { LITE_MODE: lite });
  }
});

test("crashed: several at once give one message, about the most important", () => mixer((m) => {
  for (const u of ["evolve-app", "weston-mackie", "glesgui", "faderlink", "dspserver"]) m.crash(u, 100);
  m.start();
  m.at(115);
  assert.deepStrictEqual(m.said(), [SOUND]);
  m.clock(400);
  m.look();
  assert.deepStrictEqual([m.said(), m.timers.timeouts.length], [[], 0], "the others are not told later");
}));

test("crashed: again within a minute is not told, after it is; another part is", () => mixer((m) => {
  m.start();
  const crash = (unit, at) => {
    m.crash(unit, at);
    m.clock(at);
    m.look();
    m.at(at + 15);
    return m.said();
  };
  assert.deepStrictEqual(crash("glesgui", 100), [SCREEN]);
  assert.deepStrictEqual(crash("glesgui", 170), [], "55 s after the message");
  assert.deepStrictEqual(crash("evolve-node", 171), ["The mixer's software stopped and was started again."]);
  assert.deepStrictEqual(crash("weston-mackie", 800), [SCREEN], "the same part by another service, long after");
  assert.deepStrictEqual(crash("weston-mackie", 880), [SCREEN]);
}));

test("crashed: the third within 10 min says so and to save the logs, once in 10 min", () => mixer((m) => {
  m.start();
  const crash = (at) => {
    m.crash("dspserver", at);
    m.clock(at);
    m.look();
    m.at(at + 15);
    return m.said();
  };
  const often = ["The sound keeps stopping. No sound? Turn the mixer off and on.", SAVE];
  assert.deepStrictEqual([crash(100), crash(300)], [[SOUND], [SOUND]]);
  assert.deepStrictEqual(crash(680), often, "the first is 595 s ago");
  assert.deepStrictEqual([crash(800), crash(1290)], [[], []]);
  assert.deepStrictEqual(crash(1300), often);
  assert.deepStrictEqual(crash(2700), [SOUND], "two older ones do not count");
}));

test("crashed: crashes in quick succession: one message, that it keeps happening", () => mixer((m) => {
  m.start();
  for (const at of [100, 101, 103, 110]) {
    m.crash("glesgui", at);
    m.clock(at);
    m.look();
  }
  assert.strictEqual(m.timers.timeouts.length, 1, "one look waits, not one per crash");
  m.at(114);
  assert.deepStrictEqual(m.said(), []);
  m.at(115);
  assert.deepStrictEqual(m.said(), ["The screen keeps stopping.", SAVE]);
}));

test("crashed: Weston and the glesgui that ends with it are one crash, not two", () => mixer((m) => {
  for (const at of [100, 200]) for (const u of ["weston-mackie", "glesgui"]) m.crash(u, at);
  m.clock(205);
  m.start();
  assert.deepStrictEqual(m.said(), [SCREEN]);
  for (const u of ["weston-mackie", "glesgui"]) m.crash(u, 300);
  m.clock(305);
  m.look();
  assert.deepStrictEqual(m.said(), ["The screen keeps stopping.", SAVE]);
}));

test("crashed: waits until it can be seen, and for 10 min at most", () => {
  const blocked = {
    "no glesgui": (m, on) => (ctx.canvasWebsocketOpen = !on),
    "a full-screen page": (m, on) => (m.app.navBar.visible = !on),
    "a popup": (m, on) => (m.app.mWidgets.length = on ? 1 : 0),
    asleep: (m, on) => (ctx.Data.data["dlzmod.sleep"] = on),
  };
  for (const [why, set] of Object.entries(blocked)) {
    mixer((m) => {
      set(m, true);
      m.crash("glesgui", 100);
      m.start();
      m.at(699);
      assert.deepStrictEqual([m.said(), m.timers.timeouts.map((x) => x.ms)], [[], [2000]], why);
      assert.ok(!fs.existsSync(m.told), why + ": not taken for told");
      set(m, false);
      m.at(700);
      assert.deepStrictEqual(m.said(), [SCREEN], why);
    });
    mixer((m) => {
      set(m, true);
      m.crash("glesgui", 100);
      m.start();
      m.at(701);
      assert.deepStrictEqual([m.said(), m.timers.timeouts.length], [[], 0], why + ": too old, no more looking");
    });
  }
});

test("crashed: only on the mixer's own screen", () => {
  for (const globals of [{ EXTERNAL: true }, { fs: undefined }]) {
    mixer((m) => {
      m.crash("glesgui", 90);
      m.start();
      assert.deepStrictEqual([m.watches.length, m.said(), ctx.DLZMOD_crashState.watch], [0, [], null]);
    }, globals);
  }
});

test("crashed: a file it cannot use gives no message and no second try", () => {
  const breaks = {
    "what was told, not readable": (m) => fs.writeFileSync(m.told, "{"),
    "what was told, not writable": (m) => ctx.DLZMOD_crashFiles.told = path.join(m.dir, "none", "told"),
    "no clock": () => fs.rmSync(ctx.DLZMOD_crashFiles.uptime),
    "the list a folder": (m) => (fs.rmSync(m.list), fs.mkdirSync(m.list)),
  };
  for (const [why, broken] of Object.entries(breaks)) {
    mixer((m) => {
      m.crash("glesgui", 90);
      broken(m);
      m.start();
      assert.deepStrictEqual([m.said(), m.timers.timeouts.length], [[], 0], why);
      assert.match(m.logs.join("\n"), /cannot be told on the screen/, why);
    });
  }
  mixer((m) => {
    fs.writeFileSync(m.list, "glesgui x\nnews 90\n\nglesgui 9");   // no time, an unknown service, no line end
    m.start();
    assert.deepStrictEqual([m.said(), m.timers.timeouts.length, m.logs], [[], 0, []]);
  });
});

test("crashed: a folder that cannot be watched: what is there is told, later crashes are not", () => mixer((m) => {
  ctx.fs = Object.assign({}, fs, { watch() {
    throw new Error("ENOSPC");
  } });
  m.crash("glesgui", 90);
  m.start();
  assert.deepStrictEqual([m.said(), ctx.DLZMOD_crashState.watch], [[SCREEN], false]);
  assert.match(m.logs[0], /only when the app starts: ENOSPC/);
}));

test("crashed: the real watch sees the line, and no other file in the folder", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzmod-crashed-"));
  const look = ctx.DLZMOD_crashLook, files = Object.assign({}, ctx.DLZMOD_crashFiles), had = ctx.fs;
  let looks = 0;
  Object.assign(ctx.DLZMOD_crashFiles, { dir });
  Object.assign(ctx, { fs, DLZMOD_crashLook: () => looks++ });
  ctx.DLZMOD_crashState.watch = null;
  const until = async (n) => {
    for (let i = 0; i < 100 && looks < n; i++) await tick(20);
  };
  try {
    ctx.DLZMOD_crashStart();
    assert.strictEqual(looks, 1, "once at the start");
    fs.writeFileSync(path.join(dir, "dlzmod-restart-glesgui"), "0 1\n");
    await tick(100);
    assert.strictEqual(looks, 1);
    fs.appendFileSync(path.join(dir, "dlzmod-crashes"), "glesgui 1\n");
    await until(2);
    assert.ok(looks > 1, "the line");
  } finally {
    ctx.DLZMOD_crashState.watch.close();
    ctx.DLZMOD_crashState.watch = null;
    Object.assign(ctx, { DLZMOD_crashLook: look, fs: had });
    Object.assign(ctx.DLZMOD_crashFiles, files);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
