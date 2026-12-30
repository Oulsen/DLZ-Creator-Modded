// The welcome after a fresh install and the list What the Mod Adds (../dlzmod-welcome.js): when it comes, when it
// gives way, what its buttons do. The popups are the screen()'s of the harness, the timers run when a test lets them.
const { ctx, ui, test, plain, reset, settings, settingsPage, onScreen, withGlobals, fakeTimers, regs, screen, pressIn, canvasLog,
  textsOf, scrolling } = require("./harness");
const assert = require("assert");

const SEEN = ["DLZMOD_WELCOME_SEEN", null];
const UTC = { zone: "Etc/UTC", offset: "UTC", time: "12:00", local: null, clock: "" };

// The mixer's screen, up and awake. fn gets m: look(): the waiting look runs, own(): the open welcome, set(key, v): a
// hub key changes and its hooks run, seen(): how often the server was told, flush(): what waits 0 ms runs
const mixer = (fn, globals = {}) => {
  reset();
  settings();
  const t = fakeTimers(), scr = screen(), app = Object.assign(scr.app, { navBar: { visible: true } });
  ctx.setTimeout = (run, ms) => {
    const x = { fn: run, ms };
    t.timeouts.push(x);
    return x;
  };
  ctx.clearTimeout = (x) => t.timeouts.includes(x) && t.timeouts.splice(t.timeouts.indexOf(x), 1);
  const due = (ok) => t.timeouts.filter(ok).forEach((x) => (t.timeouts.splice(t.timeouts.indexOf(x), 1), x.fn()));
  const errors = [];
  const m = { app, scr, errors, timers: t,
    look: () => due((x) => x.ms === 2000),
    flush: () => due((x) => x.ms === 0),
    own: () => scr.open.find((w) => w.DLZMOD_welcome),
    set: (k, v) => {
      ctx.Data.data[k] = v;
      (regs[k] || []).forEach((f) => f());
    },
    seen: () => ui.cmds.filter((c) => c[0] === SEEN[0]).length };
  try {
    withGlobals(Object.assign({ LITE_MODE: 1, canvasWebsocketOpen: true, app,
      showMessage: (text, opts) => scr.popup(Object.assign({ text }, opts)),
      askConfirm: (text, opts) => scr.popup(opts),
      console: { log() {}, error: (...a) => errors.push(a.join(" ")) } }, globals), () => fn(m));
  } finally {
    ctx.DLZMOD_failState.say = "";
    ctx.DLZMOD_crashState.timer = null;
    t.restore();
    reset();
  }
};
const green = (w) => plain(w.buttons).filter((b) => b.colors).map((b) => b.text);
const painted = (w, fn) => {
  const t = canvasLog();
  fn.call(w, t);
  return textsOf(t);
};

test("welcome: 2 s after the server asks, with the time zone's state; without the server nothing", () => mixer((m) => {
  settingsPage();
  m.look();
  assert.strictEqual(m.own(), undefined, "the server said nothing: an updated card");
  ui.cmds.length = 0;
  ctx.DLZMOD_welcome();
  assert.deepStrictEqual(ui.cmds, [["DLZMOD_TIME", { op: "status" }]]);
  assert.strictEqual(m.own(), undefined, "not before this start's own messages");
  m.look();
  assert.strictEqual(m.own().title, "Welcome to DLZ Creator Modded");
  assert.deepStrictEqual(plain(m.own().buttons).map((b) => b.text), ["Time Zone", "What the Mod Adds", "Close"]);
  assert.deepStrictEqual(green(m.own()), ["Time Zone"]);
  assert.strictEqual(m.own().autoCloseModal, false, "a page switch or a tap beside it leaves it");
}));

test("welcome: Close tells the server once and it does not come back", () => mixer((m) => {
  ctx.DLZMOD_welcome();
  m.look();
  m.scr.tap("Close");
  assert.strictEqual(m.seen(), 1);
  m.look();
  m.flush();
  ctx.DLZMOD_welcome();   // the server had not heard it yet
  m.look();
  assert.deepStrictEqual([m.scr.open.length, m.seen(), m.timers.timeouts.length], [0, 1, 0]);
}));

test("welcome: Home closes it for good too", () => mixer((m) => {
  ctx.DLZMOD_welcome();
  m.look();
  m.scr.home();
  m.look();
  assert.deepStrictEqual([m.own(), m.seen()], [undefined, 1]);
}));

test("welcome: never in a browser", () => mixer((m) => {
  ctx.EXTERNAL = true;
  ctx.DLZMOD_welcome();
  m.look();
  assert.deepStrictEqual([m.own(), m.timers.timeouts.length, ui.cmds], [undefined, 0, []]);
}));

test("welcome: waits for a recording, the lock, sleep, Mackie's setup, a popup, a failing card and a crash", () => {
  const ways = {
    recording: (on) => (ctx.Data.data.recState = on ? 1 : 0),
    "a paused recording": (on) => (ctx.Data.data.recState = on ? 2 : 0),
    "a recording being saved": (on) => (ctx.Data.data.recState = on ? 3 : 0),
    lock: (on) => (ctx.Data.data.lock = on ? "x" : ""),
    sleep: (on) => (ctx.Data.data["dlzmod.sleep"] = on ? 1 : 0),
    "a full-screen page": (on, m) => (m.app.navBar.visible = !on),
    "no picture yet": (on) => (ctx.canvasWebsocketOpen = !on),
    "another popup": (on, m) => (on ? m.scr.popup({ title: "Mackie's" }) : m.scr.open[0].close()),
    "a failing card": (on) => (ctx.DLZMOD_failState.say = on ? "x" : ""),
    "a restart, its message closed by Home": (on) => (ctx.DLZMOD_restartUi.popup = on ? {} : null),
    "a crash to tell": (on) => (ctx.DLZMOD_crashState.timer = on ? {} : null),
  };
  for (const [name, set] of Object.entries(ways)) {
    mixer((m) => {
      set(true, m);
      ctx.DLZMOD_welcome();
      m.look();
      m.look();
      assert.strictEqual(m.own(), undefined, name);
      set(false, m);
      m.look();
      assert.ok(m.own(), name + ": over");
      assert.strictEqual(m.seen(), 0, name);
    });
  }
});

test("welcome: open when a recording starts or the mixer is locked: gone at once, back after it, not closed", () => {
  for (const [key, on] of [["recState", 1], ["lock", "x"]]) {
    mixer((m) => {
      ctx.DLZMOD_welcome();
      m.look();
      m.set(key, on);
      assert.deepStrictEqual([m.own(), m.seen()], [undefined, 0], key);
      m.set(key, 0);
      assert.strictEqual(m.own(), undefined, "not in the same moment");
      m.look();
      assert.ok(m.own(), key + ": back");
    });
  }
});

test("welcome: not held back by a look for crashes that fails", () => mixer((m) => {
  Object.assign(ctx.DLZMOD_crashState, { timer: {}, failed: true });
  try {
    ctx.DLZMOD_welcome();
    m.look();
    assert.ok(m.own());
    ctx.DLZMOD_crashState.say = { unit: "glesgui" };
    m.look();
    assert.strictEqual(m.own(), undefined, "the crash's popup goes first");
  } finally {
    Object.assign(ctx.DLZMOD_crashState, { failed: false, say: null });
  }
}));

test("welcome: gives way to a failing card's and a crash's message", () => {
  for (const wait of [() => (ctx.DLZMOD_failState.say = "x"), () => (ctx.DLZMOD_crashState.timer = {})]) {
    mixer((m) => {
      ctx.DLZMOD_welcome();
      m.look();
      wait();
      m.look();
      assert.deepStrictEqual([m.own(), m.seen()], [undefined, 0]);
    });
  }
});

test("welcome: a popup on top took its picture along: drawn again, a tap meanwhile does not count", () => mixer((m) => {
  ctx.DLZMOD_welcome();
  m.look();
  const own = m.own();
  m.scr.popup({ title: "Mackie's" }).close();
  assert.strictEqual(own.drawn, false);
  m.scr.tap("Close");
  assert.deepStrictEqual([m.own() === own, own.drawn, m.seen()], [true, true, 0]);
  m.scr.popup({ title: "Mackie's" }).close();
  m.look();
  assert.strictEqual(own.drawn, true);
}));

test("welcome: Time Zone opens the chooser; the choice is sent and shown, without a message", () => mixer((m) => {
  ctx.DLZMOD_setTimeState(UTC);
  ctx.DLZMOD_welcome();
  m.look();
  assert.ok(painted(m.own(), m.own().paintCustom).includes("Time Zone: UTC"));
  assert.ok(painted(m.own(), m.own().paintCustom).includes("Also later: Settings, Modded, What's New."));
  m.scr.tap("Time Zone");
  assert.deepStrictEqual([m.scr.open.length, m.seen()], [0, 1], "one popup at a time, and answered");
  const picker = ui.windows.at(-1);
  picker.pick(ctx.DLZMOD_zoneList().find((z) => z.zone === "Europe/Amsterdam"));
  assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_TIME", { op: "set", zone: "Europe/Amsterdam" }]);
  m.flush();
  assert.deepStrictEqual(green(m.own()), ["What the Mod Adds"]);
  m.own().update = () => (m.updated = true);
  ctx.DLZMOD_timeResult({ ok: true, text: "x" });
  ctx.DLZMOD_setTimeState({ zone: "Europe/Amsterdam", offset: "UTC+01:00", time: "13:00", local: null, clock: "" });
  assert.deepStrictEqual([m.scr.open.length, m.updated], [1, true]);
  assert.ok(painted(m.own(), m.own().paintCustom).includes("Time Zone: Europe / Amsterdam, UTC+01:00"));
  m.scr.tap("Close");
  assert.strictEqual(m.seen(), 1, "told once");
  ctx.DLZMOD_timeResult({ ok: true, text: "x" });
  assert.strictEqual(m.scr.open.length, 1, "without the welcome the answer is a message as before");
}));

test("welcome: a time zone that could not be set says so, and the welcome comes back after it", () => mixer((m) => {
  ctx.DLZMOD_welcome();
  m.look();
  m.scr.tap("Time Zone");
  ui.windows.at(-1).close();   // Cancel
  m.flush();
  assert.ok(m.own());
  ctx.DLZMOD_timeResult({ ok: false, text: "No" });
  assert.deepStrictEqual(m.scr.open.map((w) => w.text), ["No"]);
  m.scr.tap();
  m.look();
  assert.ok(m.own());
}));

test("welcome: back from the list only when nothing is in the way; it does not wait for its turn", () => mixer((m) => {
  ctx.DLZMOD_welcome();
  m.look();
  m.scr.tap("What the Mod Adds");
  pressIn(ui.windows.at(-1), "Close");
  m.flush();
  assert.deepStrictEqual(green(m.own()), ["Time Zone"]);
  m.scr.tap("What the Mod Adds");
  ctx.Data.data.recState = 1;
  pressIn(ui.windows.at(-1), "Close");
  m.flush();
  assert.strictEqual(m.own(), undefined, "a recording started meanwhile");
  ctx.Data.data.recState = 0;
  m.look();
  assert.strictEqual(m.own(), undefined);
  ctx.DLZMOD_welcomeBack();
  const other = m.scr.popup({ title: "Mackie's" });
  m.flush();
  other.close();
  m.look();
  assert.strictEqual(m.own(), undefined, "another popup came first");
  // the same while it is open again
  ctx.DLZMOD_welcomeBack();
  m.flush();
  m.set("recState", 1);
  m.set("recState", 0);
  m.look();
  assert.deepStrictEqual([m.own(), m.seen()], [undefined, 1]);
}));

test("welcome: a failure means no welcome, with a line in the log, and no more looks", () => mixer((m) => {
  ctx.DLZMOD_welcome();
  m.look();
  assert.deepStrictEqual([m.errors.length, m.timers.timeouts.length], [1, 0]);
  assert.match(m.errors[0], /welcome cannot be shown: broken/);
}, { showMessage: () => {
  throw new Error("broken");
} }));

test("welcome: a question from the server takes the screen from the list and from the zones; no welcome over it", () => {
  for (const name of ["What the Mod Adds", "Time Zone"]) {
    mixer((m) => {
      ctx.DLZMOD_welcome();
      m.look();
      m.scr.tap(name);
      const top = ui.windows.at(-1);
      m.scr.open.push(top);
      ctx.DLZMOD_askUpdate({ sum: "a", version: "v0.2.0" });
      assert.ok(top.destroyed, name);
      m.flush();
      m.look();
      assert.deepStrictEqual([m.own(), m.scr.open.length], [undefined, 1]);
    });
  }
});

test("What the Mod Adds: the place of each entry is a tab, page or setting that exists, for each model", () => {
  for (const lite of [1, 0]) {
    withGlobals({ LITE_MODE: lite }, () => {
      const rows = plain(ctx.DLZMOD_addsSubjects()).flatMap((s) => s[1]);
      const about = settingsPage("about").about, modded = [about.ssh, about.support].map((b) => b.text);
      const { wifi, pair } = settingsPage("network").network, headings = [wifi, pair].flatMap((card) => {
        const t = canvasLog();
        card.paint(t);
        return textsOf(t);
      });
      const settingsTabs = ["System", "Bluetooth / Disk", "Recording / Routing", ...plain(ctx.DLZMOD_tabLabels())];
      for (const [what, where] of rows) {
        // the list draws them on one line each: ~50 and ~46 characters [sandbox]
        assert.ok(what.length <= 48 && where.length <= 46, what);
        const [page, tab] = where.split(", ");
        assert.ok(["Settings", "Channel", "Pads", "Media", "Overview", "The headphone's page"].includes(page), where);
        if (page === "Settings") assert.ok(settingsTabs.includes(tab), where);
        const [, button] = /^Settings, Modded, (.*)$/.exec(where) || [];
        if (button) assert.ok(modded.includes(button), where);
        const [, heading] = /^Settings, Network \/ Time, (.*)$/.exec(where) || [];
        if (heading) assert.ok(headings.includes(heading), where);
      }
      // Mackie's Easy, Enhanced, Pro [sandbox, both models]: Channel's tabs differ, a headphone's page is only in Pro
      const mode = (part) => rows.filter((r) => r[1].includes(part)).map((r) => (/ \((.*)\)$/.exec(r[1]) || [])[1]);
      for (const p of ["Limiter", "Channel, EQ", "The headphone's page"]) {
        assert.ok(mode(p).length && mode(p).every((x) => x === "Pro mode"), p);
      }
      for (const p of ["LR, Gate", "Link Mic", "Channel Source", "Channel, Pads"]) {
        assert.deepStrictEqual(mode(p), ["not in Easy"], p);
      }
      assert.ok(rows.some((r) => r[1] === "Settings, " + (lite ? "Knobs" : "Faders")), "the model's own controls");
      assert.ok(!rows.some((r) => r[1] === "Settings, " + (lite ? "Faders" : "Knobs")));
    });
  }
});

test("What the Mod Adds: from What's New, on the mixer and in a browser; one list that scrolls, Close goes back", () => {
  for (const external of [false, true]) {
    reset();
    settings();
    ctx.EXTERNAL = external;
    withGlobals({ LITE_MODE: 1 }, () => {
      const about = onScreen("about").about, timers = fakeTimers();
      about.notes.onPress();   // (no notes stamped in here: it opens all the same)
      const news = ui.windows[0], run = () => {
        timers.flush();
        timers.restore();
      };
      assert.deepStrictEqual(ui.buttons.filter((b) => b.parent === news).map((b) => b.text), ["Close", "All Features"]);
      pressIn(news, "All Features");
      assert.ok(news.closed, "one popup at a time");
      run();
      ctx.DLZMOD_addsList();
      assert.strictEqual(ui.windows.length, 2, "open once");
      const w = ui.windows[1], frame = canvasLog();
      w.paint(frame);
      assert.deepStrictEqual(textsOf(frame), ["What the Mod Adds", "Where to find it",
        "The yellow mark means: added by the mod."]);
      assert.ok(frame.rects.some((r) => r[0] === "#FFD600"), "the mark itself");
      assert.deepStrictEqual(ui.buttons.filter((b) => b.parent === w).map((b) => b.text), ["Close"], "no pages");
      const area = scrolling(w.list), all = ctx.DLZMOD_addsSubjects();
      const seen = new Set(textsOf(area.view()));
      assert.ok(seen.has(all[0][0]) && !seen.has(all.at(-1)[0]), "it starts at the top");
      area.ondown(10, 300);
      for (let y = 300; area.at < area.height - area.h; y -= 60) {
        area.onmove(10, y - 60);
        textsOf(area.view()).forEach((x) => seen.add(x));
      }
      for (const [subject, entries] of all) {
        for (const text of [subject, ...entries.flat()]) assert.ok(seen.has(text), text);
      }
      const end = area.view().texts, [last] = end.slice(-1);
      assert.ok(last[0] === all.at(-1)[1].at(-1)[1] && last[2] < area.h, "the last entry whole at the bottom");
      const back = fakeTimers();
      pressIn(w, "Close");
      back.flush();
      back.restore();
      assert.strictEqual(ui.windows.length, 3);
      assert.strictEqual(ctx.DLZMOD_releaseState.notes, ui.windows[2], "What's New again");
      ui.windows[2].close();
    });
    reset();
  }
});
