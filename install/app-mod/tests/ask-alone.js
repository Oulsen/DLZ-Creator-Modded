// A question from the server (an update, a settings file) and what is open on the screen when it comes
// (DLZMOD_askAlone in dlzmod-settings.js): what closes for it, what it waits for, what comes back.
const assert = require("assert");
const { test, reset, settings, onScreen, ctx, ui, plain, pressIn, fakeTimers, screen, withGlobals, srcStrip, withSrc,
  modText, APP_DIR } = require("./harness");

const CLOCK = { zone: "Etc/UTC", offset: "UTC", time: "12:00", clock: "",
  local: { y: 2026, mo: 12, d: 30, h: 12, mi: 0 } };
const PAIR = { on: true, pin: "482915", own: false, devices: 1, wait: 0, stopped: false, pairings: 3, code: false,
  ips: ["192.168.1.42"] };
const FILE = { name: "a.tar", time: "", medium: "usb", dir: "", made: 1 };
const QUESTIONS = {
  "Install This Update?": () => ctx.DLZMOD_askUpdate({ sum: "a", version: "v0.2.0" }),
  "Load These Settings?": () => ctx.DLZMOD_askSettings({ id: "a", mod: "v0.9.0", made: "" }),
  "New Device": () => ctx.DLZMOD_deviceNote({ name: "Mac", by: "iPhone" }),
};
// every popup of the mod's own: [what opens it, whether the question waits for it]
const POPUPS = {
  "Web Browser": [() => ctx.DLZMOD_pairCodePopup()],
  "Paired Devices": [() => ctx.DLZMOD_devicesPopup()],
  "a paired device": [() => ctx.DLZMOD_devicePopup("a1")],
  OSC: [() => ctx.DLZMOD_oscPopup()],
  "an OSC device": [() => ctx.DLZMOD_oscDevice({ ip: "10.0.0.5", port: 0 })],
  "Wi-Fi Networks": [() => ctx.DLZMOD_wifiList()],
  SSH: [() => ctx.DLZMOD_sshPopup()],
  "Logs and Backup": [() => ctx.DLZMOD_supportPopup()],
  "What's New": [() => ctx.DLZMOD_releaseNotes({ version: "v0.2.0", notes: "x" })],
  "What the Mod Adds": [() => ctx.DLZMOD_addsList()],
  "Time Zone": [() => ctx.DLZMOD_zonePicker()],
  "Load Settings' files": [() => ctx.DLZMOD_filesPopup([FILE])],
  "a headphone's USB channels": [() => ctx.DLZMOD_hpUsbPopup(0)],
  "Channel Source": [() => {
    ctx.SELECTED = () => srcStrip("xs", "p.0.");
    ctx.DLZMOD_srcPopup({ update() {} });
  }],
  "a knob's channel": [() => ctx.DLZMOD_ctlPicker(0)],
  "the clock": [() => ctx.DLZMOD_clockPicker(), true],
  "the PIN pad": [() => ctx.DLZMOD_pinPad("Your own PIN", () => {}), true],
  "the icon search": [() => ctx.DLZMOD_iconSearch("i.0.", "mic"), true],
};

// The mixer's screen on a tab of the mod's with Mackie's popups as they are there (the harness' screen()), the mod's
// own ones among them. fn gets { open: the popups, titles(), add(fn): what fn opens joins them, wait(): a waiting
// question looks again, flush(): what waits 0 ms runs, timers }
const mixer = (fn) => withSrc("xs", () => {
  reset();
  settings(ctx.Data.data);
  const timers = fakeTimers(), scr = screen(), pages = onScreen("network");
  ctx.setTimeout = (run, ms) => {
    const x = { fn: run, ms };
    timers.timeouts.push(x);
    return x;
  };
  ctx.clearTimeout = (x) => timers.timeouts.includes(x) && timers.timeouts.splice(timers.timeouts.indexOf(x), 1);
  const due = (ms) => timers.timeouts.filter((x) => x.ms === ms)
    .forEach((x) => (timers.timeouts.splice(timers.timeouts.indexOf(x), 1), x.fn()));
  Object.assign(scr.app, ctx.app, { mWidgets: scr.open, navBar: { visible: true } });
  const popup = (o) => scr.popup(o);
  const progress = function (parent, p) {
    return popup(p);
  };
  try {
    withGlobals({ app: scr.app, canvasWebsocketOpen: true, PopupShowProgress: progress,
      showMessage: (text, o) => popup(Object.assign({ text }, o)),
      askConfirm: (text, o, func) => popup(Object.assign({ text, func }, o)),
      PopupConfirm: function (parent, o) {
        return popup(o);
      } }, () => {
      ctx.DLZMOD_setTimeState(CLOCK);
      ctx.DLZMOD_setNetState({ pair: PAIR });
      fn({ open: scr.open, pages, timers, scr, popup, titles: () => scr.open.map((w) => w.title),
        wait: () => due(1000), flush: () => due(0), look: () => due(2000),
        add: (make) => {
          make();
          scr.open.push(ui.windows.at(-1));
          return ui.windows.at(-1);
        } });
    });
  } finally {
    for (const s of [ctx.DLZMOD_iconUi, ctx.DLZMOD_hpUsbState, ctx.DLZMOD_ctlPickerState]) s.popup = null;
    ctx.DLZMOD_srcPopupState.open = null;
    ctx.DLZMOD_releaseState.notes = null;
    ctx.DLZMOD_releaseState.popup = null;
    ctx.DLZMOD_filesUi.list = null;
    ctx.DLZMOD_filesUi.popup = null;
    ctx.DLZMOD_devicesUi.added = [];
    ctx.DLZMOD_settingsFile.popup = null;
    timers.restore();
    reset();
  }
});
const pairCode = () => plain(ui.cmds).filter((c) => c[1] && c[1].op === "pairCode").map((c) => c[1].show);

test("a question from the server: the list below names every popup the mod makes itself", () => {
  const made = modText(APP_DIR).split("new PopupWindow(").length - 1;
  assert.strictEqual(Object.keys(POPUPS).length, made, "a new popup belongs in POPUPS, closed or waited for");
});

test("a question from the server: the mod's popups close, one with something typed or set is waited for", () => {
  for (const [title, ask] of Object.entries(QUESTIONS)) {
    for (const [name, [make, waits]] of Object.entries(POPUPS)) {
      mixer((m) => {
        const w = m.add(make), what = name + ", " + title;
        ask();
        if (waits) {
          m.wait();
          assert.deepStrictEqual([m.open.length, m.open[0] === w, !!w.destroyed], [1, true, false], what);
          w.destroy();
          m.wait();
        }
        m.flush();
        m.wait();
        assert.ok(w.destroyed, what);
        assert.deepStrictEqual(m.titles(), [title], what + ": alone, and nothing comes over it");
      });
    }
  }
});

test("a question from the server: the list opened from What's New closes too, and What's New does not return over it", () => {
  for (const [title, ask] of Object.entries(QUESTIONS)) {
    mixer((m) => {
      onScreen("about");
      const notes = m.add(() => ctx.DLZMOD_releaseNotes({ version: "v0.2.0", notes: "x" }));
      pressIn(notes, "All Features");
      m.open.splice(m.open.indexOf(notes), 1);   // (the stand-in's close leaves it there)
      const list = m.add(() => m.flush());
      assert.ok(list !== notes && ctx.DLZMOD_welcomeState.list === list);
      ask();
      m.flush();
      assert.deepStrictEqual([list.destroyed, m.titles(), ctx.DLZMOD_releaseState.notes], [true, [title], null]);
    });
  }
});

test("a question from the server: the pairing code ends with its popup", () => mixer((m) => {
  m.add(() => ctx.DLZMOD_pairCodePopup());
  assert.deepStrictEqual(pairCode(), [true]);
  QUESTIONS["Load These Settings?"]();
  assert.deepStrictEqual([pairCode(), ctx.DLZMOD_pairCodeUi.popup], [[true, false], null]);
}));

test("a question from the server: a knob's popup is waited for once it asks whether to swap", () => mixer((m) => {
  const w = m.add(() => ctx.DLZMOD_ctlPicker(0));
  w.pickers[1].onPress();   // another knob has that one
  assert.ok(w.swap);
  QUESTIONS["Install This Update?"]();
  assert.ok(!w.destroyed);
  pressIn(w, "Back");
  m.wait();
  assert.deepStrictEqual([!!w.destroyed, m.titles()], [true, ["Install This Update?"]]);
}));

test("a question from the server: it waits for a question, a message, running work and the keyboard", () => {
  const over = (o) => (m) => {
    const w = m.popup(o);
    return () => w.close();
  };
  const running = (start, end) => (m) => {
    start();
    return () => {
      end();
      while (m.open.length) m.open[0].close();   // the outcome is read
    };
  };
  const ways = {
    "a question": over({ title: "Turn On SSH?" }),
    "a message": over({ title: "Network", text: "Done" }),
    "the failing card's message": over({ DLZMOD_failing: true, autoCloseModal: false }),
    "a crash's message": over({ DLZMOD_crashed: true, autoCloseModal: false }),
    "a network change": running(() => ctx.DLZMOD_netBusy("x"), () => ctx.DLZMOD_netResult({ ok: true, text: "x" })),
    "a network change, its message tapped away": running(() => {
      ctx.DLZMOD_netBusy("x");
      ctx.app.mWidgets.length = 0;
    }, () => ctx.DLZMOD_netIdle()),
    "a download": running(() => ctx.DLZMOD_relBusy("download"), () => ctx.DLZMOD_relIdle()),
    "a restart": running(() => ctx.DLZMOD_restartNow({ sum: "a", version: "v0.2.0" }), () => ctx.DLZMOD_restartIdle()),
    "a restart, its message closed by Home": running(() => {
      ctx.DLZMOD_restartNow({ sum: "a", version: "v0.2.0" });
      ctx.app.mWidgets.length = 0;
    }, () => ctx.DLZMOD_restartIdle()),
    "Save Logs": running(() => ctx.DLZMOD_filesSend("x", { op: "logs" }),
      () => ctx.DLZMOD_filesResult({ ok: true, text: "x" })),
    "settings being loaded": running(() => ctx.DLZMOD_settingsWait(),
      () => ctx.DLZMOD_settingsResult({ ok: false, text: "x" })),
    "the keyboard": () => {
      ctx.app.pageKbd = { visible: true };
      return () => (ctx.app.pageKbd.visible = false);
    },
  };
  for (const [title, ask] of Object.entries(QUESTIONS)) {
    for (const [name, start] of Object.entries(ways)) {
      mixer((m) => {
        const end = start(m), before = m.titles();
        ask();
        m.wait();
        assert.deepStrictEqual(m.titles(), before, name + ": nothing over it");
        end();
        m.flush();
        m.wait();
        assert.deepStrictEqual(m.titles(), [title], name + ": over");
        assert.strictEqual(m.timers.timeouts.filter((x) => x.ms === 1000).length, 0, "no more looks");
      });
    }
  }
});

test("a question from the server: under the System Lock it waits, and comes once the mixer is unlocked", () => {
  for (const [title, ask] of Object.entries(QUESTIONS)) {
    mixer((m) => {
      ctx.Data.data.lock = "x";
      const w = m.add(() => ctx.DLZMOD_supportPopup());
      ask();
      for (let i = 0; i < 3; i++) m.wait();
      assert.deepStrictEqual([m.open.length, !!w.destroyed, ui.cmds.some((c) => /APPROVE|LOAD/.test(c[0]))],
        [1, false, false], title + ": nothing opens or closes");
      ctx.Data.data.lock = "";
      m.wait();
      m.flush();
      assert.deepStrictEqual(m.titles(), [title]);
      assert.strictEqual(m.timers.timeouts.filter((x) => x.ms === 1000).length, 0, "no more looks");
    });
  }
});

test("a question from the server: asked while the lock's own popup is open: after the unlock", () => mixer((m) => {
  const lock = m.popup({ title: "System Lock" });
  QUESTIONS["Install This Update?"]();
  QUESTIONS["Load These Settings?"]();
  ctx.Data.data.lock = "x";
  lock.close();
  m.wait();
  assert.deepStrictEqual(m.titles(), []);
  ctx.Data.data.lock = "";
  m.wait();
  assert.deepStrictEqual(m.titles(), ["Install This Update?"]);
  m.open[0].close();
  m.wait();
  assert.deepStrictEqual(m.titles(), ["Load These Settings?"], "both, one after the other");
}));

test("a question from the server: two at once come one after the other; the same kind again: only the newest", () => {
  mixer((m) => {
    QUESTIONS["Install This Update?"]();
    QUESTIONS["Load These Settings?"]();
    ctx.DLZMOD_askSettings({ id: "b", mod: "v0.10.0", made: "" });
    assert.deepStrictEqual(m.titles(), ["Install This Update?"]);
    ctx.DLZMOD_askUpdate({ sum: "b", version: "v0.3.0" });
    assert.deepStrictEqual(m.titles(), ["Install This Update?"], "the newer file's takes its place");
    m.scr.tap();
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_UPDATE_APPROVE", { sum: "b" }]);
    m.wait();
    ctx.DLZMOD_askSettings({ id: "c", mod: "v0.10.0", made: "" });
    assert.deepStrictEqual(m.titles(), ["Load These Settings?"]);
    m.scr.tap("Cancel");
    assert.deepStrictEqual(plain(ui.cmds.filter((c) => c[0] === "DLZMOD_SETTINGS_LOAD")),
      [["DLZMOD_SETTINGS_LOAD", { id: "c", load: false }]], "no Cancel for the older ones: it could hit the new file");
    m.wait();
    assert.deepStrictEqual(m.titles(), []);
  });
});

test("work that ends: its message, already tapped away, does not wipe what is open now", () => {
  const works = {
    "a network change": [() => ctx.DLZMOD_netBusy("x"), () => ctx.DLZMOD_netIdle(), () => ctx.DLZMOD_netUi],
    "a download": [() => ctx.DLZMOD_relBusy("download"), () => ctx.DLZMOD_relIdle(), () => ctx.DLZMOD_releaseState],
    "Save Logs": [() => ctx.DLZMOD_filesSend("x", { op: "a" }), () => ctx.DLZMOD_filesIdle(), () => ctx.DLZMOD_filesUi],
    "a restart": [() => ctx.DLZMOD_restartNow({ sum: "a", version: "v0.2.0" }), () => ctx.DLZMOD_restartIdle(),
      () => ctx.DLZMOD_restartUi],
  };
  for (const [name, [start, end, state]] of Object.entries(works)) {
    mixer((m) => {
      start();
      m.open[0].destroy();   // a tap next to it, or Home
      const other = m.popup({ title: "Another" });
      end();
      assert.deepStrictEqual([m.open.length, m.open[0] === other, other.drawn, m.scr.app.overlayBgColor],
        [1, true, true, "dim"], name + ": the other popup as it was");
      assert.strictEqual(state().popup, null, name + ": over");
      other.close();
      start();
      end();
      assert.strictEqual(m.open.length, 0, name + ": still open, so closed");
    });
  }
});

test("a question from the server: the open welcome gives way and comes back after the answer", () => {
  for (const [title, ask] of Object.entries(QUESTIONS)) {
    mixer((m) => {
      ctx.DLZMOD_welcome();
      m.look();
      assert.ok(m.open[0].DLZMOD_welcome);
      ask();
      m.look();
      assert.deepStrictEqual([m.titles(), ui.cmds.some((c) => c[0] === "DLZMOD_WELCOME_SEEN")], [[title], false]);
      m.open[0].close();
      m.look();
      assert.ok(m.open[0].DLZMOD_welcome, "back");
      // opened again after one of its buttons: gone for good, as for a recording
      m.scr.tap("What the Mod Adds");
      pressIn(ui.windows.at(-1), "Close");
      m.flush();
      assert.ok(m.open[0].DLZMOD_welcome);
      ask();
      m.open[0].close();
      m.look();
      assert.deepStrictEqual(m.titles(), []);
    });
  }
});
