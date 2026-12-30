// A part of the mixer that crashed and runs again says so (../dlzmod-crashed.js), with real files in a folder of
// its own and timers that only run when a test lets them.
const { ctx, ui, test, tick, reset, settings, settingsPage, withGlobals, fakeTimers, regs,
  screen } = require("./harness");
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

// the message's texts
const SCREEN = "The screen stopped and was started again.";
const SOUND = "The sound stopped and was started again. No sound? Turn the mixer off and on.";
const SCREEN_OFTEN = "The screen keeps stopping. Save the logs for a bug report.";
// switched off while it records, a recording would be cut off
const STOP_FIRST = "No sound? Stop the recording first, then turn the mixer off and on.";
const SOUND_OFTEN = "The sound keeps stopping. No sound? Turn the mixer off and on.";

// A mixer switched on: its own folder as /run, a clock (m.now, seconds since power-on), the page shown. fn gets m:
// crash(service, at): a line as dlzmod-restart-pace writes it, start(): the app starts, look(): what the watch on
// the folder does, at(s): the clock there and the waiting look run, popups(): those shown since the last call,
// said(): the same, each answered with OK, lines(): the header's since the last call, rec(n): recState n
const mixer = (fn, globals = {}) => {
  reset();
  settings();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzmod-crashed-"));
  const files = Object.assign({}, ctx.DLZMOD_crashFiles);
  const f = ctx.DLZMOD_crashFiles;
  Object.assign(f, { dir, told: path.join(dir, "told"), uptime: path.join(dir, "uptime") });
  const list = path.join(dir, f.list), t = fakeTimers(), logs = [], watches = [];
  const scr = screen(), app = Object.assign(scr.app, { navBar: { visible: true } }), shown = [];
  // a timer that is cleared is gone, as a real one
  ctx.setTimeout = (run, ms) => {
    const x = { fn: run, ms };
    t.timeouts.push(x);
    return x;
  };
  ctx.clearTimeout = (x) => t.timeouts.includes(x) && t.timeouts.splice(t.timeouts.indexOf(x), 1);
  const stop = () => {
    t.timeouts.length = app.mWidgets.length = 0;
    Object.assign(ctx.DLZMOD_crashState, { watch: null, timer: null, say: null, failed: false, errors: [] });
  };
  // the watch is a stand-in: what it calls is called by look(); the real one has a test of its own
  const watched = Object.assign({}, fs, { watch: (d, cb) => {
    watches.push([d, cb]);
    return { on() {} };
  } });
  const m = { dir, app, scr, shown, logs, list, watches, told: f.told, timers: t,
    crash: (unit, at) => fs.appendFileSync(list, unit + " " + at + "\n"),
    clock: (s) => fs.writeFileSync(f.uptime, s + ".00 1.00\n"),
    start: () => (stop(), ctx.DLZMOD_crashStart()),
    look: () => watches[watches.length - 1][1]("change", f.list),
    at: (s) => {
      m.clock(s);
      const due = t.timeouts.splice(0);
      for (const x of due) x.fn();
    },
    popups: () => shown.splice(0).map((p) => p.text.split("\n").join(" ")),
    said: () => {
      assert.deepStrictEqual(ui.toasts, [], "no line without a recording");
      if (app.mWidgets.some((w) => w.DLZMOD_crashed)) scr.tap("OK");
      return m.popups();
    },
    // a message's second line is a timer
    lines: () => {
      for (let i; (i = t.timeouts.findIndex((x) => x.ms > 8000)) >= 0;) t.timeouts.splice(i, 1)[0].fn();
      return ui.toasts.splice(0);
    },
    rec: (n) => {
      ctx.Data.data.recState = n;
      (regs.recState || []).slice(-1).forEach((f) => f());
    } };
  const log = (...a) => logs.push(a.join(" "));
  stop();
  m.clock(100);
  try {
    withGlobals(Object.assign({ fs: watched, LITE_MODE: 1, canvasWebsocketOpen: true, app,
      showMessage: (text, opts) => shown.push(scr.popup(Object.assign({ text }, opts))),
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
  const knobs = (name) => [name + " and buttons stopped and were started again. " + tip];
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
  const often = [SOUND_OFTEN + " Save the logs for a bug report."];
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
  assert.deepStrictEqual(m.said(), [SCREEN_OFTEN]);
}));

test("crashed: Weston and the glesgui that ends with it are one crash, not two", () => mixer((m) => {
  for (const at of [100, 200]) for (const u of ["weston-mackie", "glesgui"]) m.crash(u, at);
  m.clock(205);
  m.start();
  assert.deepStrictEqual(m.said(), [SCREEN]);
  for (const u of ["weston-mackie", "glesgui"]) m.crash(u, 300);
  m.clock(305);
  m.look();
  assert.deepStrictEqual(m.said(), [SCREEN_OFTEN]);
}));

test("crashed: waits until it can be seen, and for 10 min at most", () => {
  const blocked = {
    "no glesgui": (m, on) => (ctx.canvasWebsocketOpen = !on),
    "a full-screen page": (m, on) => (m.app.navBar.visible = !on),
    "a popup": (m, on) => (on ? m.scr.popup({}) : m.scr.home()),
    "the SD card's warning, not shown yet": (m, on) => (ctx.DLZMOD_failState.say = on ? "x" : ""),
    asleep: (m, on) => (ctx.Data.data["dlzmod.sleep"] = on),
  };
  for (const [why, set] of Object.entries(blocked)) {
    mixer((m) => {
      m.start();
      set(m, true);
      m.crash("glesgui", 100);
      m.look();
      m.at(699);
      assert.deepStrictEqual([m.said(), m.timers.timeouts.map((x) => x.ms)], [[], [2000]], why);
      assert.ok(!fs.existsSync(m.told), why + ": not taken for told");
      set(m, false);
      m.at(700);
      assert.deepStrictEqual(m.said(), [SCREEN], why);
    });
    mixer((m) => {
      m.start();
      set(m, true);
      m.crash("glesgui", 100);
      m.look();
      m.at(701);
      assert.deepStrictEqual([m.said(), m.timers.timeouts.length], [[], 0], why + ": too old, no more looking");
      set(m, false);
    });
  }
});

test("crashed: the popup: title, icon, colour by weight, Save Logs first and OK, one line per sentence", () => {
  const Color = ctx.Color, main = "confirm";
  for (const [unit, n, title, color, advised] of [
    ["dspserver", 1, "Sound Problem", Color.red2, "OK"], ["faderlink", 1, "Controls Problem", Color.red2, "OK"],
    ["glesgui", 1, "Screen Problem", Color.yellow, "OK"], ["glesgui", 3, "Screen Problem", Color.red2, "Save Logs"],
    ["evolve-node", 1, "Software Problem", Color.yellow, "OK"],
  ]) {
    mixer((m) => {
      for (let i = 0; i < n; i++) m.crash(unit, 80);
      m.start();
      const [p] = m.shown;
      assert.deepStrictEqual([p.title, p.icon, p.textColor, p.autoCloseModal], [title, "exclamation", color, false]);
      assert.deepStrictEqual(p.buttons.map((b) => b.text).join(), "Save Logs,OK");
      const marked = p.buttons.filter((b) => b.colors && b.colors[0] === main);
      assert.deepStrictEqual(marked.map((b) => b.text).join(), advised);
      assert.ok(p.text.split("\n").every((l) => l.length <= 54), "fits the popup");
    });
  }
});

test("crashed: Save Logs closes the popup, then asks as the Mod page's button; OK asks nothing", () => {
  for (const [label, asked] of [["Save Logs", 1], ["OK", 0]]) {
    const open = [];
    mixer((m) => {
      m.crash("glesgui", 90);
      m.start();
      m.scr.tap(label);
      assert.deepStrictEqual([open, m.app.mWidgets.length], [asked ? [0] : [], 0]);
      m.at(105);
      assert.deepStrictEqual([m.popups(), m.timers.timeouts.length], [[SCREEN], 0], "answered: not again");
      m.start();
      assert.deepStrictEqual(m.popups(), [], "nor when the app starts again");
    }, { DLZMOD_askSaveLogs: () => open.push(ctx.app.mWidgets.length) });
  }
});

test("crashed: not answered, the popup comes again: after Home, a tap unseen, a new start", () => mixer((m) => {
  m.crash("glesgui", 90);
  m.start();
  m.at(800);
  assert.deepStrictEqual([m.popups(), m.app.mWidgets.length], [[SCREEN], 1], "one, however long it stays");
  m.scr.home();
  m.at(805);
  assert.deepStrictEqual(m.popups(), [SCREEN], "Home");
  m.scr.popup({});
  m.scr.tap();
  m.at(810);
  assert.deepStrictEqual([m.popups(), m.shown.length], [[], 0], "one on top was answered: the same popup");
  assert.ok(m.app.mWidgets[0].drawn, "drawn again");
  m.scr.popup({});
  m.scr.tap();
  m.scr.tap("Save Logs");
  assert.strictEqual(m.app.mWidgets.length, 0, "tapped before it was drawn again: no question about logs");
  m.at(815);
  assert.deepStrictEqual(m.popups(), [SCREEN]);
  m.start();
  assert.deepStrictEqual(m.popups(), [SCREEN], "a new start");
  assert.deepStrictEqual(m.said(), []);
  m.start();
  assert.deepStrictEqual(m.popups(), []);
}));

test("crashed: closed by Home, it comes again after the SD card's warning, and not asleep", () => mixer((m) => {
  m.crash("glesgui", 90);
  m.start();
  m.scr.home();
  m.popups();
  ctx.Data.data["dlzmod.sleep"] = true;
  m.at(105);
  assert.deepStrictEqual(m.popups(), []);
  ctx.Data.data["dlzmod.sleep"] = false;
  ctx.DLZMOD_failState.say = "x";
  m.at(110);
  ctx.DLZMOD_failState.say = "";
  assert.deepStrictEqual(m.popups(), []);
  m.at(900);
  assert.deepStrictEqual(m.said(), [SCREEN]);
}));

test("crashed: an answer that cannot be noted ends the popup, for this run of the app", () => mixer((m) => {
  m.crash("glesgui", 90);
  m.start();
  fs.writeFileSync(m.told, "{");
  m.scr.tap("OK");
  assert.match(m.logs[1], /comes again when the app restarts/);
  assert.deepStrictEqual([m.popups(), m.app.mWidgets.length, ctx.DLZMOD_crashState.say], [[SCREEN], 0, null]);
}));

test("crashed: a crash while the popup is open takes its place, unless it is about a lesser part", () => mixer((m) => {
  m.crash("glesgui", 90);
  m.start();
  m.crash("dspserver", 200);
  m.at(220);
  assert.deepStrictEqual([m.popups(), m.app.mWidgets.length], [[SCREEN, SOUND], 1]);
  m.crash("glesgui", 300);
  m.at(320);
  assert.deepStrictEqual([m.popups(), m.app.mWidgets.length], [[], 1]);
  m.scr.tap("OK");
  m.at(325);
  assert.deepStrictEqual(m.popups(), []);
}));

test("crashed: on a locked mixer the line, and the popup with its Save Logs once it is unlocked", () => mixer((m) => {
  ctx.Data.data.lock = "x";
  m.crash("dspserver", 85);
  m.start();
  assert.deepStrictEqual([m.lines(), m.popups()], [[SOUND], []]);
  m.at(200);
  assert.deepStrictEqual([m.lines(), m.popups()], [[], []]);
  delete ctx.Data.data.lock;
  m.at(205);
  assert.deepStrictEqual(m.said(), [SOUND]);
}));

test("crashed: a recording's end without a call of the hook (server.js crashed): the popup comes", () => mixer((m) => {
  ctx.Data.data.recState = 1;
  m.crash("evolve-node", 90);
  m.start();
  assert.strictEqual(m.lines().length, 1);
  ctx.Data.data.recState = 0;
  m.at(105);
  assert.strictEqual(m.said().length, 1);
}));

test("crashed: a recording started with the popup open: it stays drawn after a popup on top of it", () => mixer((m) => {
  m.crash("glesgui", 90);
  m.start();
  ctx.Data.data.recState = 1;
  m.scr.popup({});
  m.scr.tap();
  m.at(105);
  assert.deepStrictEqual([m.app.mWidgets.length, m.app.mWidgets[0].drawn], [1, true]);
}));

test("crashed: while a recording runs, is paused or saved: the line, and the popup once it ended", () => {
  for (const state of [1, 2, 3]) {
    mixer((m) => {
      ctx.Data.data.recState = state;
      m.crash("dspserver", 85);
      m.start();
      assert.deepStrictEqual([m.lines(), m.popups()], [["The sound stopped and was started again.", STOP_FIRST], []]);
      m.clock(9000);
      m.rec(2);
      assert.deepStrictEqual([m.lines(), m.popups()], [[], []]);
      m.rec(0);
      assert.deepStrictEqual([m.lines(), m.said()], [[], [SOUND]], "also long after the crash");
      m.rec(1);
      m.rec(0);
      assert.deepStrictEqual([m.lines(), m.popups()], [[], []], "once");
    });
  }
  mixer((m) => {
    ctx.Data.data.recState = 5;
    m.crash("dspserver", 85);
    m.start();
    assert.deepStrictEqual(m.said(), [SOUND], "a full card is no recording");
  });
});

test("crashed: during a recording a text too long for the header follows as a second line; no word of the logs", () => {
  mixer((m) => {
    ctx.Data.data.recState = 1;
    m.crash("faderlink", 85);
    m.start();
    assert.deepStrictEqual(m.lines(), ["The knobs and buttons stopped and were started again.", STOP_FIRST]);
  });
  mixer((m) => {
    ctx.Data.data.recState = 1;
    for (const at of [83, 84, 85]) m.crash("dspserver", at);
    m.start();
    assert.deepStrictEqual(m.lines(), ["The sound keeps stopping.", STOP_FIRST]);
    m.rec(0);
    assert.deepStrictEqual(m.said(), [SOUND_OFTEN + " Save the logs for a bug report."]);
  });
});

test("crashed: several during a recording: a line each, one popup, about the most important, in its last words", () => {
  const during = (crashes, popup) => mixer((m) => {
    ctx.Data.data.recState = 1;
    m.start();
    for (const [unit, at] of crashes) {
      m.crash(unit, at);
      m.clock(at + 15);
      m.look();
      assert.strictEqual(m.lines().length, unit === "dspserver" ? 2 : 1);
    }
    m.start();   // the app itself starts again: the popup still waits
    m.rec(0);
    assert.deepStrictEqual(m.said(), [popup]);
    m.at(1000);
    assert.deepStrictEqual(m.said(), []);
  });
  during([["glesgui", 100], ["dspserver", 200]], SOUND);
  during([["dspserver", 100], ["glesgui", 200]], SOUND);
  during([["glesgui", 100], ["glesgui", 200], ["glesgui", 300]], SCREEN_OFTEN);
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

test("crashed: no popup while the mixer restarts, also when Home closed that message", () => mixer((m) => {
  m.start();
  ctx.DLZMOD_restartUi.popup = {};
  try {
    m.crash("glesgui", 100);
    m.look();
    m.at(110);
    assert.deepStrictEqual(m.said(), []);
  } finally {
    ctx.DLZMOD_restartUi.popup = null;
  }
  m.at(120);
  assert.deepStrictEqual(m.said(), [SCREEN]);
}));

test("crashed: a file it cannot use gives no message, a slow look and one line in the log", () => {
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
      for (let i = 0; i < 3; i++) {
        assert.deepStrictEqual([m.said(), m.timers.timeouts.map((x) => x.ms)], [[], [30000]], why);
        m.timers.timeouts.splice(0).forEach((x) => x.fn());
      }
      assert.strictEqual(m.logs.length, 1, why);
      assert.match(m.logs[0], /cannot be told on the screen/, why);
    });
  }
  mixer((m) => {
    fs.writeFileSync(m.list, "glesgui x\nnews 90\n\nglesgui 9");   // no time, an unknown service, no line end
    m.start();
    assert.deepStrictEqual([m.said(), m.timers.timeouts.length, m.logs], [[], 0, []]);
  });
});

test("crashed: a look that fails once: an open popup stays drawn, a later crash is told", () => mixer((m) => {
  m.start();
  m.crash("glesgui", 90);
  m.look();
  fs.renameSync(m.list, m.list + "x");
  fs.mkdirSync(m.list);
  const over = m.scr.popup({ title: "over it" });
  over.close();
  assert.strictEqual(m.app.overlayBgColor, null);
  m.at(105);
  assert.deepStrictEqual([m.app.overlayBgColor, m.logs.length], ["dim", 2], "the message and the error");
  assert.deepStrictEqual(m.said(), [SCREEN]);
  fs.rmdirSync(m.list);
  fs.renameSync(m.list + "x", m.list);
  fs.appendFileSync(m.list, "evolve-node 130\n");
  m.at(140);
  assert.deepStrictEqual(m.said(), ["The mixer's software stopped and was started again."]);
}));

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
