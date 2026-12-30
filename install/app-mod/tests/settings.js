// Tests for the mod's tabs in Settings (dlzmod.js: the tab row; dlzmod-settings.js: what each tab shows).
const assert = require("assert");
const { ctx, test, reset, settings, plain, ui, regs, settingsPage, canvasLog, textsOf, enabled, marksOf,
  withGlobals, onScreen, fakeTimers } = require("./harness");

// Mackie's three names in each language it offers (app.js, langBase; tests/tab-widths.js holds them against
// the dump) and in Russian, which it has but does not offer
const NAMES = {
  en: ["System", "Bluetooth / Disk", "Recording / Routing"],
  fr: ["Système", "Bluetooth / Disque", "Enregistrement / Routage"],
  de: ["System", "Bluetooth/Datenträger", "Aufnahme/Routing"],
  it: ["Sistema", "Bluetooth/Disco", "Registrazione/Routing"],
  es: ["Sistema", "Bluetooth/disco", "Grabación/enrutamiento"],
  pt: ["Sistema", "Bluetooth / Disco", "Gravação / Roteamento"],
  zh: ["系统", "蓝牙/磁盘", "录音/信号路由"],
  ja: ["システム", "Bluetooth/ディスク", "録音/ルーティング"],
  ko: ["시스템", "블루투스 / 디스크", "녹화 / 라우팅"],
  ru: ["Система", "Bluetooth / Disk", "Запись / маршрутизация"],
};
const TAB = { ABOUT: 3, MODDED: 4, CONTROLS: 5, DISPLAY: 6, NETWORK: 7 };
// as they stand on the screen: Mackie's, the mod's, and About, the (i), last
const ORDER = [0, 1, 2, 5, 6, 7, 4, 3];
// Mackie's row of tabs, w px wide, as its Settings page builds it with the mod's names behind its own
const bar = (w, names = NAMES.en) => {
  const banks = names.concat("About", plain(ctx.DLZMOD_tabLabels())).map((text) => ({
    text, x: 0, w: 0, textStyle: {}, on: false, visible: true, widgets: [],
    getVal() {
      return this.on;
    },
    setVisible(v) {
      this.visible = v;
    },
    setGeometry(x, y, width) {
      this.x = x;
      this.w = width;
    },
    paint() {},
  }));
  return { w, banks, widgets: [] };
};
const model = (lite, fn) => withGlobals({ LITE_MODE: lite ? 1 : 0 }, fn);
// edge to edge in the order given, 2 px between, every tab there
const checkRow = (page, order, what) => {
  let x = 0;
  for (const i of order) {
    const b = page.banks[i];
    assert.strictEqual(b.x, x, what + ": tab " + i + " follows the one before it");
    assert.ok(b.w > 0, what + ": tab " + i + " has a width");
    x += b.w + 2;
  }
  assert.strictEqual(x - 2, page.w, what + ": the last one ends at the edge");
};
// a tab has room for its whole text: Mackie's drawText squeezes past w less twice the margin
const fits = (b) => b.w - 2 * b.textStyle.margin >= ctx.DLZMOD_tabTextW(b.text);

test("Settings tabs: every name whole in every language, on both models and in a browser", () => {
  reset();
  for (const [lang, names] of Object.entries(NAMES)) {
    for (const lite of [true, false]) {
      for (const external of [false, true]) {
        model(lite, () => {
          ctx.EXTERNAL = external;
          const page = bar(938, names), what = [lang, lite ? "XS" : "full-size", external ? "browser" : "screen"].join(" ");
          ctx.DLZMOD_layoutTabs(page);
          checkRow(page, ORDER, what);
          for (const i of ORDER) if (i !== TAB.ABOUT) assert.ok(fits(page.banks[i]), what + ": " + page.banks[i].text);
          assert.deepStrictEqual(page.banks.slice(4).map((b) => b.text),
            ["Modded", lite ? "Knobs" : "Faders", "Display", "Network / Time"], what);
          assert.deepStrictEqual(page.banks.slice(0, 3).map((b) => b.text), names, what + ": Mackie's own names stay");
        });
      }
    }
  }
  ctx.EXTERNAL = false;
});
test("Settings tabs: each as wide as its text, the room left over shared alike; About is a narrow (i)", () => {
  reset();
  model(true, () => {
    const page = bar(938);
    ctx.DLZMOD_layoutTabs(page);
    const extra = ORDER.filter((i) => i !== TAB.ABOUT).map((i) => {
      const b = page.banks[i];
      return b.w - ctx.DLZMOD_tabTextW(b.text) - b.textStyle.x - 7;
    });
    assert.ok(extra[0] > 0);
    assert.ok(extra.slice(0, -1).every((e) => e === extra[0]) && extra.at(-1) - extra[0] < 8, "alike: " + extra);
    assert.deepStrictEqual([page.banks[TAB.ABOUT].w, page.banks[TAB.ABOUT].text], [50, ""]);
  });
  ctx.DLZMOD_layoutTabs({ w: 938 });   // before Mackie's tabs are built: nothing
});
test("Settings tabs: too narrow for Network / Time: Network; narrower still: all of them squeezed, none hidden or cut", () => {
  reset();
  model(true, () => {
    for (const [w, text, whole] of [[920, "Network / Time", true], [919, "Network", true], [890, "Network", true],
      [560, "Network", false]]) {
      const page = bar(w, NAMES.fr);
      ctx.DLZMOD_layoutTabs(page);
      checkRow(page, ORDER, w + " px");
      assert.strictEqual(page.banks[TAB.NETWORK].text, text, w + " px");
      assert.strictEqual(ORDER.filter((i) => i !== TAB.ABOUT).every((i) => fits(page.banks[i])), whole, w + " px");
    }
    // back to room enough: the whole name again
    const page = bar(700, NAMES.fr);
    ctx.DLZMOD_layoutTabs(page);
    page.w = 938;
    ctx.DLZMOD_layoutTabs(page);
    assert.strictEqual(page.banks[TAB.NETWORK].text, "Network / Time");
  });
});
test("Settings tabs: a name that is not in the list counts wide, Chinese, Japanese and Korean by its height", () => {
  assert.strictEqual(ctx.DLZMOD_tabTextW("New"), 33);
  assert.strictEqual(ctx.DLZMOD_tabTextW("新しい"), 54);
});
test("Settings tabs: an error in the mod's layout leaves Mackie's equal tabs, all of them", () => {
  reset();
  const plan = ctx.DLZMOD_tabPlan, errs = [], err = ctx.console.error;
  ctx.console.error = (...a) => errs.push(a.join(" "));
  ctx.DLZMOD_tabPlan = () => {
    throw new Error("broken");
  };
  try {
    const page = model(true, () => bar(938));
    ctx.DLZMOD_layoutTabs(page);
    assert.deepStrictEqual(page.banks.map((b) => [b.x, b.w]), page.banks.map((b, i) => [117 * i, 115]));
    assert.match(errs[0], /settings tabs: broken/);
  } finally {
    ctx.DLZMOD_tabPlan = plan;
    ctx.console.error = err;
  }
});
test("Settings tabs: the mod's mark before all of the mod's own, dark on the lit one; none on Mackie's", () => {
  reset();
  settings();
  model(true, () => withGlobals({ $FA: Object.assign({}, ctx.$FA) }, () => {
    const page = bar(938);
    ctx.DLZMOD_layoutTabs(page);
    ctx.DLZMOD_layoutTabs(page);   // a second resize does not add another
    const rects = (i) => {
      const t = canvasLog();
      page.banks[i].paint(t);
      return i === TAB.ABOUT ? [] : t.rects;
    };
    for (const i of ORDER) {
      const own = [TAB.CONTROLS, TAB.DISPLAY, TAB.NETWORK, TAB.MODDED].includes(i);
      if (i !== TAB.ABOUT) assert.deepStrictEqual(rects(i).map((r) => r[0]), own ? ["#FFD600"] : [], "tab " + i);
      if (own) assert.ok(page.banks[i].textStyle.x >= 7 + 3 + 4, "the text after it");
    }
    const t = canvasLog();
    page.banks[TAB.DISPLAY].paint(t);
    assert.strictEqual(marksOf(t).length, 1);
    page.banks[TAB.DISPLAY].on = true;
    assert.deepStrictEqual(rects(TAB.DISPLAY).map((r) => r[0]), ["black"]);
  }));
});
test("Settings tabs: Modded's dot is in the corner above its name", () => {
  reset();
  model(true, () => {
    const page = bar(938);
    ctx.DLZMOD_layoutTabs(page);
    const dot = page.banks[TAB.MODDED].dlzmodDot;
    ctx.DLZMOD_layoutTabs(page);
    assert.strictEqual(page.banks[TAB.MODDED].dlzmodDot, dot, "one, also after a resize");
    // Mackie's name is 18 px high, its middle at 21
    assert.ok(dot.anchors[1] + dot.size[1] <= 13, "above the text");
  });
});
test("mod's tabs: a tap shows its page alone and asks for what it shows", () => {
  reset();
  settings();
  const pages = settingsPage();
  const net = ["DLZMOD_NET", { op: "status" }], time = ["DLZMOD_TIME", { op: "status" }];
  const about = [["DLZMOD_RELEASE", { op: "status" }], net];
  const tap = (page) => {
    pages.list.forEach((w) => w.hide());   // Mackie's setPage
    ui.cmds.length = 0;
    ctx.DLZMOD_showTab({ page, dlzmod: pages });
    return [["display", "network", "about"].filter((k) => pages[k].visible), ui.cmds.slice()];
  };
  assert.deepStrictEqual(tap(TAB.DISPLAY), [["display"], []]);
  assert.deepStrictEqual(tap(TAB.NETWORK), [["network"], [net, time]]);
  assert.deepStrictEqual(tap(TAB.MODDED), [["about"], about]);
  assert.deepStrictEqual(tap(9), [[], []]);
  ctx.DLZMOD_showTab({ page: TAB.DISPLAY });   // Mackie's first setPage, before the mod's pages are there
});
// what a page shows in grey in a browser: each one is off and sends nothing when tapped, and nothing there reads as a
// value of the mixer's
const isGrey = (w, what) => {
  assert.strictEqual(enabled(w), false, what + " is grey");
  assert.ok(!w.onPress && !w.onToggleON && !w.onToggleOFF, what + " does nothing");
};
const textsIn = (card) => {
  const t = canvasLog();
  card.paint(t);
  return textsOf(t);
};
test("mod's tabs: a browser gets Network and Remote Control in grey, and shows no value", () => {
  reset();
  settings();
  ctx.EXTERNAL = true;
  try {
    const pages = settingsPage("network");
    const { wifi, pair } = pages.network, line = /^Only on the[ \n]mixer's own screen$/;
    for (const k of ["networks", "rename"]) isGrey(wifi[k], k);
    for (const k of ["on", "oscOn", "osc"]) isGrey(pair[k], k);
    assert.deepStrictEqual([enabled(pair.pairDevice), pair.pairDevice.text], [false, "Settings"], "grey, with the mixer's name");
    for (const s of [undefined, { remote: true, unknown: true, ssid: "Studio", name: "mixer" }]) {
      ctx.DLZMOD_setNetState(s);
      const net = textsIn(wifi), remote = textsIn(pair);
      assert.deepStrictEqual(net.filter((x) => !line.test(x)), ["Network", "Wi-Fi", "Mixer Name"]);
      assert.deepStrictEqual(remote.filter((x) => !line.test(x)), ["Remote Control", "Web Browser", "Control With OSC"]);
      assert.deepStrictEqual([net.length, remote.length], [4, 4], "one line a card");
    }
    for (const w of [pair.on, pair.oscOn]) assert.strictEqual(w.paintKnob(), undefined, "neither on nor off");
    pages.network.show();
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_NET", { op: "status" }], ["DLZMOD_TIME", { op: "status" }]]);
    pages.network.hide();
    ui.cmds.length = 0;
    pages.about.show();
    assert.deepStrictEqual(ui.cmds, [["DLZMOD_RELEASE", { op: "status" }]], "Modded: nothing about SSH");
  } finally {
    reset();
  }
});
test("mod's tabs: a browser's Pair a Device works once this device may pair others, and the card's lines stay true", () => {
  reset();
  settings();
  ctx.EXTERNAL = true;
  try {
    const { pair } = settingsPage("network").network, own = "Only on the\nmixer's own screen";
    const grey = ["Remote Control", "Web Browser", own, "Control With OSC"];
    for (const [s, works, lines] of [[{ remote: true }, false, grey],
      [{ remote: true, mayPair: true }, true, ["Remote Control", "Web Browser", "This device may\npair others", "Control With OSC", own]],
      [{ remote: true }, false, grey]]) {
      ctx.DLZMOD_setNetState(s);
      assert.deepStrictEqual([enabled(pair.pairDevice), pair.pairDevice.text], [works, works ? "Pair a Device" : "Settings"]);
      assert.deepStrictEqual(textsIn(pair), lines);
      for (const k of ["on", "oscOn", "osc"]) isGrey(pair[k], k);
    }
    ctx.DLZMOD_setNetState({ remote: true, mayPair: true });
    pair.pairDevice.onPress();
    assert.ok(ctx.DLZMOD_pairCodeUi.popup);
    assert.ok(!ui.buttons.some((b) => /PIN|Paired Devices/.test(b.text)), "the code alone");
  } finally {
    reset();
  }
});
test("Network / Time: a short name under each heading, and the popup behind it says what it is", () => {
  reset();
  settings();
  const timers = fakeTimers();
  try {
    const { wifi, pair, clock } = onScreen("network").network;
    ctx.DLZMOD_setNetState({ stick: true, wifi: "connected", ssid: "Studio", ip: "10.0.0.7", pair: { on: true, ips: ["10.0.0.7"] },
      osc: { on: true, port: 8000, ips: [], devices: [], asking: [], stopped: "" } });
    ctx.DLZMOD_setTimeState({ zone: "Etc/UTC", offset: "UTC", time: "12:00",
      local: { y: 2026, mo: 12, d: 30, h: 12, mi: 0, date: "Wed 30 Dec 2026" } });
    for (const [card, headings, b, name, title] of [
      [wifi, ["Wi-Fi", "Studio\n10.0.0.7"], wifi.networks, "Networks", "Wi-Fi Networks"],
      [wifi, ["Mixer Name"], wifi.rename, "Rename"],
      [pair, ["Web Browser"], pair.pairDevice, "Settings", "Web Browser"],
      [pair, ["Control With OSC"], pair.osc, "Settings", "OSC"],
      [clock, ["Wed 30 Dec 2026  12:00"], clock.set, "Change", "Date and Time"],
      [clock, ["Time Zone"], clock.change, "Change", /^Time Zone/]]) {
      for (const h of headings) assert.ok(textsIn(card).includes(h), h);
      assert.strictEqual(b.text, name);
      if (!title) continue;
      b.onPress();
      const w = ui.windows.at(-1), t = canvasLog();
      w.list = w.list || (() => []);
      w.paint(t);
      assert.ok(textsOf(t).some((x) => (title.test ? title.test(x) : x === title)), name + ": " + textsOf(t));
      w.close();
    }
  } finally {
    timers.restore();
    reset();
  }
});
test("mod's tabs: a browser has the mixer's cards, names and buttons, each in the same place", () => {
  const shows = (external) => {
    reset();
    settings();
    ctx.EXTERNAL = external;
    const pages = settingsPage(), at = (w) => [w.text, w.anchors, w.size];
    const { wifi, pair, clock } = pages.network, about = pages.about;
    return plain([wifi, pair, clock, about.left, about.right].map((c) => [c.anchors, c.size])
      .concat([wifi.networks, wifi.rename, pair.pairDevice, pair.osc, clock.set, clock.change, about.ssh, about.support].map(at))
      .concat([pair.on, pair.oscOn].map(at)));
  };
  try {
    assert.deepStrictEqual(shows(true), shows(false));
  } finally {
    ctx.EXTERNAL = false;
  }
});
test("mod's tabs: a page that cannot be built takes only its own tab away", () => {
  reset();
  settings();
  const build = ctx.DLZMOD_networkPage, errs = [], err = ctx.console.error;
  ctx.console.error = (...a) => errs.push(a.join(" "));
  ctx.DLZMOD_networkPage = (parent) => {
    new ctx.Widget(parent, {});
    throw new Error("broken");
  };
  try {
    model(true, () => {
      const page = bar(938);
      page.dlzmod = ctx.DLZMOD_settingsPages(page, 0);
      assert.match(errs[0], /settings, network: broken/);
      assert.strictEqual(page.dlzmod.list.length, 2);
      assert.deepStrictEqual(page.widgets.map((w) => w.visible), [true, false, true], "what it left behind is never drawn");
      ctx.DLZMOD_layoutTabs(page);
      assert.strictEqual(page.banks[TAB.NETWORK].visible, false);
      checkRow(page, ORDER.filter((i) => i !== TAB.NETWORK), "without it");
      page.page = TAB.NETWORK;
      ctx.DLZMOD_showTab(page);
      ctx.app = { pageSettings: page };
      ctx.DLZMOD_setNetState({ stick: true });
      ctx.DLZMOD_setTimeState({ zone: "Etc/UTC" });
      ctx.DLZMOD_pagePoll(page.dlzmod);
      ctx.DLZMOD_repaintSoon();
    });
  } finally {
    ctx.DLZMOD_networkPage = build;
    ctx.console.error = err;
    reset();
  }
});
test("mod's tabs: without the Modded tab an update status, a release state and a USB drive pass quietly", () => {
  // built up to its version buttons: the USB drive's callback is registered by then
  for (const part of ["DLZMOD_moddedPage", "DLZMOD_versionButtons"]) {
    reset();
    settings({ usb: 0 });
    const build = ctx[part], errs = [], err = ctx.console.error;
    ctx.console.error = (...a) => errs.push(a.join(" "));
    ctx[part] = () => {
      throw new Error("broken");
    };
    try {
      const pages = ctx.DLZMOD_settingsPages({ widgets: [] }, 0);
      ctx.app = { pageSettings: { dlzmod: pages } };
      ctx.DLZMOD_releaseState.dots = [];   // of the tests before
      assert.match(errs[0], /settings, about: broken/);
      assert.strictEqual(pages.about, undefined);
      ctx.DLZMOD_setUpdateStatus({ installed: "v0.10.0", local: true });
      assert.strictEqual(ctx.DLZMOD_installed(), "v0.10.0", "the status is kept");
      ctx.DLZMOD_setRelease({ state: "newer", version: "v0.11.0" });
      ctx.DLZMOD_releaseSeen();
      assert.ok(!ui.sets.some(([k]) => k === "dlzmod.updateSeen"), "nobody has seen the new version");
      (regs.usb || []).forEach((f) => f());
    } finally {
      ctx[part] = build;
      ctx.console.error = err;
      ctx.DLZMOD_releaseState.last = null;
      reset();
    }
  }
});
test("Display: header and meter marks follow a change from any screen; the before-fader rows only with Both", () => {
  reset();
  settings();
  const m = settingsPage("display").display.meters;
  assert.strictEqual(m.hideHeader.key, "dlzmod.hideHeader");
  assert.strictEqual(m.hideHeader.onToggleON, ctx.DLZMOD_applyHeader);
  assert.ok(regs["dlzmod.hideHeader"].includes(ctx.DLZMOD_applyHeader), "also when a browser changes it");
  assert.strictEqual(m.meterMarks.key, "dlzmod.meterMarks");
  assert.ok(regs["dlzmod.meterMarks"].includes(ctx.DLZMOD_applyMeterMarks));
  assert.strictEqual(m.meterMode.key, "dlzmod.meterMode");
  assert.deepStrictEqual(plain(m.meterMode.items[0]), ["After Fader", "Both", "Before Fader"]);
  const rows = () => [m.preColor.visible, m.preLevel.visible];
  assert.deepStrictEqual(rows(), [false, false]);
  for (const [mode, vis] of [[1, [true, true]], [2, [false, false]]]) {
    const before = m.updates;
    ctx.Data.data["dlzmod.meterMode"] = mode;
    regs["dlzmod.meterMode"].forEach((f) => f());
    assert.deepStrictEqual(rows(), vis, "mode " + mode);
    assert.ok(m.updates > before, "repainted: hiding alone leaves the rows drawn");
  }
});
test("mod's tabs: Mackie's green for what is on, the mod's colour only on Modded", () => {
  reset();
  settings();
  const pages = settingsPage();
  const on = (s) => plain(s.bgColors)[1];
  assert.deepStrictEqual([pages.display.meters.meterMarks, pages.display.meters.hideHeader, pages.network.pair.on].map(on),
    ["main", "main", "main"]);
  assert.strictEqual(pages.display.meters.meterMode.color, "main");
  assert.strictEqual(on(pages.about.auto), "#FFD600");
});
