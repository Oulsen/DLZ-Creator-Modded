// Tests for Paired Devices (dlzmod-devices.js), and for the page of a browser that is not paired any more
// (dlzmod-browser.js).
const assert = require("assert");
const { test, reset, settings, onScreen, ctx, enabled, ui, plain, tick, keyboard, pressIn, endQuestion, canvasLog, textsOf,
  scrolling, fakeTimers, withGlobals, screen } = require("./harness");

const PHONE = { id: "a1", name: "iPhone", kind: "iPhone", when: "30 Dec, 14:02", by: "", may: true, connected: true, paired: 0 };
const TABLET = { id: "b2", name: "Kitchen", kind: "Android tablet", when: "30 Dec, 15:10", by: "iPhone", may: false,
  connected: false, paired: 0 };
const OLD = { id: "c3", name: "Device", kind: "Device", when: "", by: "", may: false, connected: false, paired: 0 };
const PAIR = { on: true, pin: "482915", own: false, devices: 3, wait: 0, stopped: false, pairings: 3, code: false,
  ips: ["192.168.1.42"] };
const answer = (list, more) => ctx.DLZMOD_setNetState({ only: "pair", pair: { ...PAIR, ...more, list } });
const devicesUi = ctx.DLZMOD_devicesUi;
// Network / Time on screen, with this list from the server
const at = (list, more) => {
  reset();
  settings();
  const pages = onScreen("network");
  answer(list, more);
  return pages;
};
// the popup's own texts and those of the list in it, with their places
const texts = (popup) => {
  const t = canvasLog();
  popup.paint(t);
  if (popup.area) t.texts.push(...scrolling(popup.area).view().texts);
  return t;
};
const tapRow = (area, i) => {
  area.ondown(100, i * 70 + 20);
  area.onup(100, i * 70 + 20);
};
const sent = () => plain(ui.cmds.at(-1));

test("Paired Devices: each with its name, when or by whom it was paired, connected now, may pair others; it asks for the list", () => {
  at([PHONE, TABLET, OLD]);
  try {
    ctx.DLZMOD_devicesPopup();
    assert.deepStrictEqual(sent(), ["DLZMOD_NET", { op: "status", only: "pair", list: true }]);
    const t = texts(devicesUi.popup);
    assert.deepStrictEqual(textsOf(t), ["Paired Devices", "iPhone", "Paired 30 Dec, 14:02", "Connected now",
      "May pair others", "Kitchen", "Paired by iPhone, 30 Dec, 15:10", "Device", "Paired earlier"]);
    assert.strictEqual(t.texts.find((x) => x[0] === "iPhone")[3].color, "white");
    assert.strictEqual(ctx.DLZMOD_deviceLine({ by: "iPhone", when: "" }), "Paired by iPhone");
    // the server's next list
    answer([{ ...PHONE, connected: false }]);
    assert.ok(!textsOf(texts(devicesUi.popup)).some((s) => /Connected|Kitchen/.test(s)));
    ctx.DLZMOD_setNetState({ pair: PAIR });
    assert.ok(textsOf(texts(devicesUi.popup)).includes("iPhone"), "a status without a list leaves it");
    assert.strictEqual(enabled(devicesUi.popup.forget), true);
    answer([]);
    assert.ok(textsOf(texts(devicesUi.popup)).includes("No devices paired yet"));
    assert.strictEqual(enabled(devicesUi.popup.forget), false);
    answer([], { on: false });
    assert.ok(textsOf(texts(devicesUi.popup)).includes("Remote Control is off"));
  } finally {
    reset();
  }
});
test("Paired Devices: sixteen scroll; a tap opens the one under the finger, a drag none; fewer of them: never past the end", async () => {
  const many = Array.from({ length: 16 }, (x, i) => ({ ...PHONE, id: "n" + i, name: "Phone " + i }));
  at(many);
  try {
    ctx.DLZMOD_devicesPopup();
    const popup = devicesUi.popup, area = scrolling(popup.area);
    area.view();
    area.ondown(100, 200);
    area.onmove(100, 200 - 350);
    area.onup(100, 200 - 350);
    assert.deepStrictEqual([area.at, !!popup.closed], [350, false], "a drag scrolls and opens nothing");
    answer(many.slice(0, 5));
    texts(popup);
    assert.strictEqual(area.at, 5 * 70 - 304);
    answer(many);
    texts(popup);
    area.scrollTo(350);
    area.ondown(100, 30);
    area.onmove(100, 34);
    area.onup(100, 34);
    assert.ok(popup.closed, "a finger never keeps quite still");
    await tick(20);
    assert.ok(textsOf(texts(devicesUi.one)).includes("Phone 5"));
  } finally {
    reset();
  }
});
test("Paired Devices: a tap on the line there is without a device does nothing", async () => {
  try {
    for (const more of [{}, { on: false }]) {
      at([], more);
      ctx.DLZMOD_devicesPopup();
      texts(devicesUi.popup);
      tapRow(devicesUi.popup.area, 0);
      await tick(20);
      assert.ok(devicesUi.popup && !devicesUi.popup.closed);
    }
  } finally {
    reset();
  }
});
test("Paired Devices: below the last one a tap opens nothing", () => {
  at([PHONE]);
  try {
    ctx.DLZMOD_devicesPopup();
    texts(devicesUi.popup);
    tapRow(devicesUi.popup.area, 1);
    assert.ok(!devicesUi.popup.closed);
  } finally {
    reset();
  }
});
test("Paired Devices: closing it goes back to Web Browser with a new code and no PIN; one poll goes on", async () => {
  const codeUi = ctx.DLZMOD_pairCodeUi, polls = new Set(), { setInterval, clearInterval } = ctx;
  const codes = () => ui.cmds.filter((c) => c[1].op === "pairCode").map((c) => c[1].show);
  ctx.setInterval = (fn) => (polls.add(fn), fn);
  ctx.clearInterval = (id) => polls.delete(id);
  try {
    for (const out of [() => pressIn(devicesUi.popup, "Close"), () => devicesUi.popup.onDestroy()]) {
      at([PHONE]);
      polls.clear();   // the page's own
      ctx.DLZMOD_pairCodePopup(true);
      codeUi.popup.devices.onPress();
      await tick(20);
      assert.deepStrictEqual([!!devicesUi.popup, codeUi.popup, polls.size], [true, null, 0]);
      out();
      assert.strictEqual(codeUi.popup, null, "once the list has closed");
      await tick(20);
      assert.deepStrictEqual([!!codeUi.popup, devicesUi.popup, polls.size], [true, null, 1]);
      assert.deepStrictEqual([codeUi.pin, codeUi.shown, codeUi.key, codeUi.asked], [false, false, "", true]);
      assert.deepStrictEqual(codes(), [false, true], "the first popup ended its code, the second asked for one");
      codeUi.popup.close();
      await tick(20);
      assert.deepStrictEqual([codeUi.popup, devicesUi.popup, polls.size], [null, null, 0], "and out");
    }
  } finally {
    Object.assign(ctx, { setInterval, clearInterval });
    reset();
  }
});
test("Paired Devices: Web Browser does not come back over what follows, another popup, another page or a sleep", async () => {
  const codeUi = ctx.DLZMOD_pairCodeUi;
  const cases = {
    "a device": () => tapRow(devicesUi.popup.area, 0),
    "Forget All Devices": () => pressIn(devicesUi.popup, "Forget All Devices"),
    "a message": () => (ctx.app.mWidgets = [{}]) && devicesUi.popup.close(),
    "another page": (pages) => {
      devicesUi.popup.close();
      pages.network.visible = false;
    },
    "asleep": () => {
      ctx.Data.data["dlzmod.sleep"] = 1;
      devicesUi.popup.close();
    },
  };
  try {
    for (const [name, close] of Object.entries(cases)) {
      const pages = at([PHONE]);
      ctx.DLZMOD_devicesPopup();
      texts(devicesUi.popup);
      close(pages);
      await tick(20);
      assert.deepStrictEqual([codeUi.popup, devicesUi.popup], [null, null], name);
      assert.ok(!ui.cmds.some((c) => c[1].op === "pairCode"), name + ": no code asked for");
    }
  } finally {
    reset();
  }
});
test("a paired device: may pair others on and off, and back to it; Close goes back to the list", async () => {
  at([PHONE, TABLET]);
  try {
    ctx.DLZMOD_devicePopup("b2");
    let one = devicesUi.one;
    assert.ok(textsOf(texts(one)).includes("May Pair Other Devices"));
    assert.deepStrictEqual([enabled(one.may), one.may.value], [true, false]);
    one.may.onToggleON();
    await tick(20);
    assert.deepStrictEqual(sent(), ["DLZMOD_NET", { op: "deviceMay", id: "b2", on: true }]);
    assert.deepStrictEqual([devicesUi.one, devicesUi.popup, ui.progress.length], [null, null, 1]);
    ctx.DLZMOD_netResult({ ok: true, quiet: true, text: "" });
    answer([PHONE, { ...TABLET, may: true }]);
    await tick(20);
    one = devicesUi.one;
    assert.deepStrictEqual([enabled(one.may), one.may.value, ui.popups.length], [true, true, 0]);
    one.may.onToggleOFF();
    await tick(20);
    assert.deepStrictEqual(sent(), ["DLZMOD_NET", { op: "deviceMay", id: "b2", on: false }]);
    ctx.DLZMOD_netResult({ ok: false, text: "Could not save the change" });
    assert.strictEqual(ui.popups[0].text, "Could not save the change");
    endQuestion(ui.popups[0], true);
    await tick(20);
    pressIn(devicesUi.one, "Close");
    await tick(20);
    assert.deepStrictEqual([devicesUi.one, !!devicesUi.popup], [null, true]);
  } finally {
    reset();
  }
});
test("a paired device: Rename on the keyboard, its name to start with; empty means what it is; cancelled: back to it", async () => {
  at([TABLET]);
  const app = ctx.app, kbd = keyboard();
  Object.assign(ctx.app, app);
  try {
    ctx.DLZMOD_devicePopup("b2");
    pressIn(devicesUi.one, "Rename");
    await tick(20);
    assert.strictEqual(devicesUi.popup, null, "no list under the keyboard");
    assert.deepStrictEqual([ui.inputs[0].text, ui.titles[0], kbd.maxInput],
      ["Kitchen", "Name of this device (empty: Android tablet)", 24]);
    ui.inputs[0].cancel();
    await tick(20);
    assert.ok(devicesUi.one);
    pressIn(devicesUi.one, "Rename");
    await tick(20);
    ui.inputs[1].accept(" Studio ");
    await tick(20);
    assert.deepStrictEqual(sent(), ["DLZMOD_NET", { op: "deviceName", id: "b2", name: "Studio" }]);
    // [accepted, what is sent]: unchanged nothing, what it is as no name
    for (const [d, typed, name] of [[TABLET, "Kitchen"], [PHONE, "iPhone "], [OLD, "Device"], [TABLET, "Android tablet", ""],
      [TABLET, "", ""]]) {
      ctx.DLZMOD_netIdle();
      reset();
      at([d]);
      ctx.DLZMOD_devicePopup(d.id);
      pressIn(devicesUi.one, "Rename");
      await tick(20);
      ui.inputs.at(-1).accept(typed);
      await tick(20);
      const names = plain(ui.cmds.filter((c) => c[1].op === "deviceName").map((c) => c[1].name));
      assert.deepStrictEqual(names, name === undefined ? [] : [name], d.name + ": " + typed);
      if (name === undefined) assert.ok(devicesUi.one, "back to the device");
    }
  } finally {
    reset();
  }
});
test("a paired device: Forget asks in red, with what it does not undo; Cancel goes back to it, the answer to the list", async () => {
  try {
    for (const [d, own, text] of [
      [PHONE, false, "iPhone is disconnected and must be paired again."],
      [PHONE, true, "iPhone is disconnected and must be paired again.\nChange the PIN too if its owner knows it."],
      [{ ...PHONE, paired: 1 }, false, "iPhone is disconnected and must be paired again.\nIt paired another device."],
      [{ ...PHONE, name: "W".repeat(24) }, false, "W".repeat(24) + "\nis disconnected and must be paired again."],
      [{ ...PHONE, paired: 2 }, false, "iPhone is disconnected and must be paired again.\nIt paired 2 other devices."],
    ]) {
      at([d], { own });
      ctx.DLZMOD_devicePopup("a1");
      const forget = pressIn(devicesUi.one, "Forget This Device");
      assert.deepStrictEqual(plain(forget.colors), ["deny", "red"]);
      await tick(20);
      assert.strictEqual(devicesUi.popup, null, "no list under the question");
      const c = ui.popups[0];
      assert.deepStrictEqual([c.opts.title, c.text, plain(c.opts.buttons[0].colors)],
        ["Forget This Device?", text, ["deny", "red"]]);
      endQuestion(c, false);
      await tick(20);
      assert.ok(devicesUi.one, "Cancel");
      assert.ok(!ui.cmds.some((x) => x[1].op === "deviceForget"));
    }
    pressIn(devicesUi.one, "Forget This Device");
    await tick(20);
    endQuestion(ui.popups.at(-1), true);
    assert.deepStrictEqual(sent(), ["DLZMOD_NET", { op: "deviceForget", id: "a1" }]);
    ctx.DLZMOD_netResult({ ok: true, quiet: true, text: "" });
    await tick(20);
    assert.ok(devicesUi.popup && !devicesUi.one);
  } finally {
    reset();
  }
});
test("a paired device: Forget with others it paired: only this one, or those too, both red; OSC has its own list", async () => {
  try {
    for (const [paired, labels] of [[1, ["Only This One", "Both Devices"]], [3, ["Only This One", "All 4 Devices"]]]) {
      for (const i of [0, 1]) {
        at([{ ...PHONE, paired }]);
        ctx.DLZMOD_devicePopup("a1");
        pressIn(devicesUi.one, "Forget This Device");
        await tick(20);
        const c = ui.popups[0], b = c.opts.buttons;
        assert.deepStrictEqual(plain(b.slice(0, 2).map((x) => [x.text, x.colors])), labels.map((l) => [l, ["deny", "red"]]));
        assert.deepStrictEqual([b.length, c.opts.w], [3, 760]);
        if (i) b[1].onPress.call({ parent: { destroy: () => endQuestion(c, false) } });
        else endQuestion(c, true);
        await tick(20);
        assert.deepStrictEqual(sent(), ["DLZMOD_NET", i ? { op: "deviceForget", id: "a1", paired: true } : { op: "deviceForget", id: "a1" }]);
        assert.deepStrictEqual([devicesUi.one, ui.progress.length], [null, 1], "the spinner, not the device again");
        ctx.DLZMOD_netIdle();
      }
    }
    for (const [osc, says] of [[undefined, false], [{ on: false, devices: [{}] }, false], [{ on: true, devices: [] }, false],
      [{ on: true, devices: [{ ip: "10.0.0.2", port: 0 }] }, true]]) {
      reset();
      settings();
      onScreen("network");
      ctx.DLZMOD_setNetState({ pair: PAIR, osc });
      ctx.DLZMOD_deviceForget(PHONE);
      assert.strictEqual(/\nIf it also uses OSC, remove it under Control With OSC\.$/.test(ui.popups[0].text), says, JSON.stringify(osc));
    }
  } finally {
    reset();
  }
});
test("a paired device: with an own PIN the right alone keeps nobody out, and its popup says so", () => {
  try {
    for (const own of [false, true]) {
      at([PHONE], { own });
      ctx.DLZMOD_devicePopup("a1");
      assert.strictEqual(textsOf(texts(devicesUi.one)).includes("Whoever knows your own PIN can pair too"), own);
    }
  } finally {
    reset();
  }
});
test("a paired device forgotten meanwhile: its popup says so, and nothing in it works but Close", () => {
  at([PHONE]);
  try {
    ctx.DLZMOD_devicePopup("a1");
    answer([TABLET]);
    const one = devicesUi.one;
    assert.ok(textsOf(texts(one)).includes("This device is not paired any more"));
    assert.deepStrictEqual([enabled(one.may), enabled(one.rename), enabled(one.forget)], [false, false, false]);
  } finally {
    reset();
  }
});
test("Forget All Devices: at the list, asks in words for a random or your own PIN; back to the list either way", async () => {
  try {
    for (const [own, text] of [[false, /^Paired devices are disconnected and need the new PIN\.$/],
      [true, /need your PIN again\.\nChange the PIN too if others know it\.$/]]) {
      at([PHONE], { own });
      ctx.DLZMOD_devicesPopup();
      const n = ui.cmds.length, w = devicesUi.popup;
      pressIn(w, "Forget All Devices");
      assert.ok(w.closed, "the question takes its place");
      await tick(20);
      assert.match(ui.popups.at(-1).text, text);
      endQuestion(ui.popups.at(-1), false);
      assert.strictEqual(ui.cmds.length, n, "nothing before Forget");
      await tick(20);
      pressIn(devicesUi.popup, "Forget All Devices");
      await tick(20);
      endQuestion(ui.popups.at(-1), true);
      assert.deepStrictEqual(sent(), ["DLZMOD_NET", { op: "pairForget" }]);
      await tick(20);
      assert.strictEqual(devicesUi.popup, null, "not under the spinner");
      ctx.DLZMOD_netResult({ ok: true, text: "All devices are forgotten." });
      endQuestion(ui.popups.at(-1), true);
      await tick(20);
      assert.ok(devicesUi.popup);
    }
  } finally {
    reset();
  }
});
test("a device paired by another one: the screen says so, also when it sleeps; more join until somebody closes it", () => {
  reset();
  settings({ "dlzmod.sleep": 1 });
  const open = [];
  ctx.app = { mWidgets: open };
  const show = (text, o) => {
    const w = Object.assign(Object.create({}), { text }, o);
    w.close = w.destroy = () => {
      open.splice(open.indexOf(w), 1);
      o.onDestroy.call(w);
    };
    open.push(w);
  };
  try {
    withGlobals({ showMessage: show }, () => {
      ctx.DLZMOD_deviceNote(null);
      assert.strictEqual(open.length, 0);
      ctx.DLZMOD_deviceNote({ name: "Android phone", by: "iPhone" });
      assert.deepStrictEqual([open.length, open[0].title, open[0].text], [1, "New Device", "Android phone was paired by iPhone"]);
      ctx.DLZMOD_deviceNote({ name: "Mac", by: "" });
      assert.deepStrictEqual([open.length, open[0].title, open[0].text],
        [1, "New Devices", "Android phone was paired by iPhone\nMac was paired with the PIN"]);
      open[0].close();
      for (let i = 1; i < 7; i++) ctx.DLZMOD_deviceNote({ name: "Mac " + i, by: "iPhone" });
      assert.strictEqual(open[0].text, "2 more, and\n" + [3, 4, 5, 6].map((i) => "Mac " + i + " was paired by iPhone").join("\n"));
      open[0].close();
      assert.deepStrictEqual(plain(devicesUi.added), []);
      const W = "W".repeat(24);
      for (let i = 0; i < 3; i++) ctx.DLZMOD_deviceNote({ name: W, by: W });
      assert.strictEqual(open[0].text, "1 more, and" + ("\n" + W + "\nwas paired by " + W).repeat(2), "long names: a line each");
      open[0].close();
    });
  } finally {
    reset();
  }
});

test("New Device: Close counts 15 s down, only while the message can be seen, then it closes; a tap or another device first", () => {
  reset();
  settings();
  const timers = fakeTimers(), scr = screen(), stopped = [];
  const app = Object.assign(scr.app, { navBar: { visible: true } });
  const own = () => scr.open.find((w) => w.DLZMOD_deviceAdded);
  const label = () => {
    const b = own().buttons[0];
    b.getState();
    return b.text;
  };
  const tickOf = (n) => {
    for (let i = 0; i < n; i++) timers.intervals.at(-1).fn();
  };
  const show = (text, o) => Object.assign(scr.popup(Object.assign({ text }, o)), { update() {} });
  try {
    withGlobals({ app, canvasWebsocketOpen: true, showMessage: show, clearInterval: (id) => stopped.push(id) }, () => {
      ctx.DLZMOD_deviceNote({ name: "Mac", by: "iPhone" });
      assert.deepStrictEqual([own().buttons.length, own().buttons[0].text, timers.intervals[0].ms], [1, "Close (15)", 1000]);
      tickOf(3);
      assert.strictEqual(label(), "Close (12)");
      // not while nobody can see it
      ctx.Data.data["dlzmod.sleep"] = 1;
      tickOf(40);
      assert.strictEqual(label(), "Close (12)", "asleep");
      ctx.Data.data["dlzmod.sleep"] = 0;
      app.navBar.visible = false;
      tickOf(40);
      app.navBar.visible = true;
      const over = scr.popup({ title: "over it" });
      tickOf(40);
      assert.strictEqual(label(), "Close (12)", "a full-screen page, another popup");
      over.close();
      assert.strictEqual(app.overlayBgColor, null);
      tickOf(1);
      assert.deepStrictEqual([app.overlayBgColor, own().drawn, label()], ["dim", true, "Close (12)"], "drawn again first");
      ctx.DLZMOD_failState.say = "x";
      tickOf(1);
      ctx.DLZMOD_failState.say = "";
      assert.strictEqual(label(), "Close (11)", "a warning about the SD card waits for it to close");
      ctx.Data.data.lock = "x";
      tickOf(1);
      ctx.Data.data.lock = "";
      assert.strictEqual(label(), "Close (10)", "a locked screen shows it too");
      // one more: shown too, from 15 again
      ctx.DLZMOD_deviceNote({ name: "iPad", by: "iPhone" });
      assert.deepStrictEqual([scr.open.length, own().title, label()], [1, "New Devices", "Close (15)"]);
      assert.deepStrictEqual([timers.intervals.length, stopped.length], [2, 1], "the older one's timer has stopped");
      tickOf(14);
      assert.strictEqual(label(), "Close (1)");
      tickOf(1);
      assert.deepStrictEqual([scr.open.length, stopped.length, plain(devicesUi.added)], [0, 2, []], "closed by itself");
      ctx.DLZMOD_deviceNote({ name: "Mac", by: "" });
      assert.strictEqual(own().title, "New Device", "what was told is not told again");
      scr.tap();
      assert.deepStrictEqual([scr.open.length, stopped.length], [0, 3], "a tap closes it at once");
    });
  } finally {
    ctx.DLZMOD_failState.say = "";
    timers.restore();
    reset();
  }
});

// the message about one new device, on this tab of Settings or on another page
const withNote = (tab, fn) => {
  reset();
  settings();
  const timers = fakeTimers(), scr = screen(), stopped = [];
  const app = Object.assign(scr.app, { navBar: { visible: true }, pageKbd: { kbd: { maxInput: 36 } } });
  const show = (text, o) => Object.assign(scr.popup(Object.assign({ text }, o)), { update() {} });
  const progress = function (parent, p) {
    return scr.popup(p);
  };
  const more = { app, canvasWebsocketOpen: true, showMessage: show, PopupShowProgress: progress,
    clearInterval: (id) => stopped.push(id) };
  try {
    withGlobals(more, () => {
      if (tab) app.pageSettings = { dlzmod: onScreen(tab) };
      ctx.app = app;
      ctx.DLZMOD_deviceNote({ id: "b2", name: "Android phone", kind: "Android phone", by: "iPhone" });
      // what waits for the popup or the page before it to be gone, not the spinner's time-out
      const soon = () => timers.timeouts.splice(0).forEach((x) => x.ms || x.fn());
      fn({ scr, soon, stopped, own: () => scr.open.find((w) => w.DLZMOD_deviceAdded) });
    });
  } finally {
    timers.restore();
    reset();
  }
};
const buttonsOf = (w) => plain(w.buttons.map((b) => b.text));

test("New Device: Rename beside Close opens the keyboard and no timer runs on; the new name goes to the mixer, then says so", () => {
  for (const tab of ["", "network"]) {
    withNote(tab, ({ scr, soon, stopped, own }) => {
      assert.deepStrictEqual(buttonsOf(own()), ["Rename", "Close (15)"]);
      assert.strictEqual(own().buttons[0].colors, undefined, "not red");
      scr.tap("Rename");
      assert.deepStrictEqual([scr.open.length, stopped.length, plain(devicesUi.added)], [0, 1, []]);
      assert.deepStrictEqual([ui.titles[0], ui.inputs[0].text], ["Name of this device (empty: Android phone)", "Android phone"]);
      ui.inputs[0].accept(" Studio ");
      soon();
      assert.deepStrictEqual(sent(), ["DLZMOD_NET", { op: "deviceName", id: "b2", name: "Studio" }]);
      assert.strictEqual(scr.open[0].text, "Changing the name…");
      assert.deepStrictEqual(ui.toasts, []);
      ctx.DLZMOD_netResult({ ok: true, quiet: true, text: "" });
      soon();
      assert.deepStrictEqual([ui.toasts, scr.open.length, devicesUi.one], [["Renamed to Studio"], 0, null], "no popup of Settings");
    });
  }
});
test("New Device: a rename cancelled or left as it is does nothing; one the mixer refuses says why and opens nothing", () => {
  const answers = { cancel: (i) => i.cancel(), same: (i) => i.accept("Android phone"), refused: (i) => i.accept("Studio") };
  for (const [how, give] of Object.entries(answers)) {
    withNote("network", ({ scr, soon }) => {
      scr.tap("Rename");
      const asked = ui.cmds.length;
      give(ui.inputs[0]);
      soon();
      if (how === "refused") {
        ctx.DLZMOD_netResult({ ok: false, text: "This device is not paired any more" });
        assert.deepStrictEqual(scr.open.map((w) => w.text), ["This device is not paired any more"]);
        scr.open[0].close();
      } else assert.strictEqual(ui.cmds.length, asked, how);
      soon();
      assert.deepStrictEqual([scr.open.length, ui.toasts, devicesUi.one, devicesUi.popup], [0, [], null, null], how);
    });
  }
});
test("New Device: no Rename for several devices or from an older server, grey on a locked mixer", () => withNote("", ({ scr, own }) => {
  const rename = own().buttons[0], may = () => (rename.getState(), rename.enabled);
  assert.strictEqual(may(), true);
  ctx.Data.data.lock = "x";
  assert.strictEqual(may(), false);
  ctx.Data.data.lock = "";
  ctx.DLZMOD_deviceNote({ id: "c3", name: "Mac", kind: "Mac", by: "" });
  assert.deepStrictEqual([own().title, buttonsOf(own())], ["New Devices", ["Close (15)"]]);
  own().close();
  ctx.DLZMOD_deviceNote({ name: "Mac", by: "" });
  assert.deepStrictEqual([scr.open.length, buttonsOf(own())], [1, ["Close (15)"]]);
}));

// a browser's page: where it goes, and the mixer's answers to its question
const page = async (answers, run) => {
  reset();
  settings();
  const went = [], asked = [], on = {};
  ctx.EXTERNAL = true;
  ctx.$NET.wsock = { on: (n, f) => (on[n] = [].concat(on[n] || [], f)) };
  Object.assign(ctx.DLZMOD_pairWatchState, { socket: null, asking: false });
  const fetch0 = ctx.fetch;
  ctx.fetch = (url, o) => {
    asked.push([url, o.method, o.cache]);
    const a = answers.shift();
    return a === undefined ? Promise.reject(new Error("no answer")) : Promise.resolve({ headers: { get: (h) => a[h] || null } });
  };
  ctx.window = { location: { replace: (u) => went.push(u) } };
  ctx.AbortController = AbortController;
  try {
    await run({ went, asked, on });
  } finally {
    ctx.fetch = fetch0;
    for (const k of ["window", "AbortController"]) delete ctx[k];
    delete ctx.$NET.wsock;
    reset();
  }
};
test("forgotten: the server's last word takes the browser's page to the PIN page, never the mixer's own screen", () =>
  page([], ({ went }) => {
    ctx.DLZMOD_unpaired();
    assert.deepStrictEqual(went, ["/"]);
    ctx.EXTERNAL = false;
    ctx.DLZMOD_unpaired();
    assert.strictEqual(went.length, 1);
  }));
test("forgotten while it slept: a refused connection asks the mixer, and only its clear answer ends the page", () =>
  page([undefined, {}, { "X-Dlzmod-Unpaired": "1" }], async ({ went, asked, on }) => {
    // at the first connect the page does not know yet that it is a browser's
    ctx.EXTERNAL = false;
    ctx.DLZMOD_connected();
    ctx.EXTERNAL = true;
    ctx.DLZMOD_connected();
    assert.strictEqual(on.connect_error.length, 1, "once for a connection");
    const refused = on.connect_error[0];
    refused();
    await refused();   // the mixer is off: no answer yet to the first
    await tick(5);
    assert.deepStrictEqual([went, asked], [[], [["/", "HEAD", "no-store"]]], "one question at a time");
    await refused();
    assert.deepStrictEqual(went, [], "paired: the connection comes back by itself");
    await refused();
    assert.deepStrictEqual([went, asked.length], [["/"], 3]);
  }));
test("forgotten: a page that the mixer closed without a word asks once; one that lost its connection waits", () =>
  page([{ "X-Dlzmod-Unpaired": "1" }], async ({ went, asked, on }) => {
    ctx.DLZMOD_connected();
    on.disconnect[0]("transport close");
    assert.strictEqual(asked.length, 0);
    await on.disconnect[0]("io server disconnect");
    assert.deepStrictEqual([went, asked.length], [["/"], 1]);
  }));
test("a browser says at each connect that it has a touch screen, one without says nothing", () => {
  const nav = Object.getOwnPropertyDescriptor(ctx, "navigator");
  try {
    for (const [points, sends] of [[5, 1], [1, 0], [0, 0], [undefined, 0]]) {
      reset();
      settings();
      ctx.navigator = { maxTouchPoints: points };
      ctx.DLZMOD_connected();
      assert.strictEqual(ui.cmds.filter((c) => c[1].op === "deviceTouch").length, sends, String(points));
    }
  } finally {
    if (nav) Object.defineProperty(ctx, "navigator", nav);
    else delete ctx.navigator;
    reset();
  }
});
test("forgotten: a mixer that never answers is asked again after 5 s; the mixer's own screen never asks", () =>
  page([], async ({ on }) => {
    ctx.DLZMOD_connected();
    const timers = fakeTimers();
    let stopped = false;
    try {
      ctx.fetch = (url, o) => new Promise((resolve, reject) => o.signal.addEventListener("abort", () => {
        stopped = true;
        reject(new Error("stopped"));
      }));
      const asked = on.connect_error[0]();
      assert.strictEqual(timers.timeouts[0].ms, 5000);
      timers.flush();
      await asked;
      assert.deepStrictEqual([stopped, ctx.DLZMOD_pairWatchState.asking], [true, false]);
    } finally {
      timers.restore();
    }
    ctx.EXTERNAL = false;
    ctx.fetch = () => assert.fail("asked");
    await on.connect_error[0]();
  }));
