// Tests for themes and the owner's colours (dlzmod-theme.js).
const assert = require("assert");
const { ctx, settings, test, reset, plain, settingsPage, stripMeter, zones, ui, regs, canvas, canvasLog, textsOf } = require("./harness");

// #21: themes and the owner's colours. Applied as at a start (startGUI, patched), then Mackie's
// palette, the functions the theme wraps and the mod's theme state put back for the other tests.
const MACKIE = { main: "#9CCC56", green: "#9CCC56", yellow: "#ffc909", red: "#ee3524", white: "#f9f9f9",
  black: "#000000", bg: "#000000", text: "#c2c2c2", buttonBg: "#303030", vuBg: "#393939", transparent: "transparent",
  purple: "#854d9e", orange: "#f9a42b", blue: "#64cbe5",
  channel: [null, "#ea1a5b", "#ffcc00"], vuGrad: [[0, "#9CCC56"], [0.85, "#ffc909"], [0.95, "#ee3524"]] };
const withTheme = (sel, fn) => {
  const keep = { Color: ctx.Color, Util: ctx.Util, set: ctx.Data.set, app: ctx.app }, f = ctx.DLZMOD_themeState;
  ctx.Color = JSON.parse(JSON.stringify(MACKIE));
  ctx.Util = Object.assign({}, keep.Util);
  ctx.app = { updates: 0, update() {
    this.updates++;
  } };
  settings({ "dlzmod.theme": sel[0], "dlzmod.bgColor": sel[1], "dlzmod.faderColor": sel[2] });
  const done = () => {
    Object.assign(ctx, { Color: keep.Color, Util: keep.Util, app: keep.app });
    ctx.Data.set = keep.set;
    Object.assign(f, { stock: null, look: null, id: 0, slots: null, back: null, accent: null, ovBg: null, taken: null,
      slotOf: null, sums: 0, map: null, outline: null });
  };
  let r;
  try {
    ctx.DLZMOD_applyTheme();
    r = fn(ctx.Color);
  } catch (e) {
    done();
    throw e;
  }
  if (r && r.then) return r.finally(done);
  done();
  return r;
};
const draw = (v, prop = "fillStyle") => ctx.DLZMOD_drawColor(prop, v);
const look = (sel) => {
  Object.assign(ctx.Data.data, { "dlzmod.theme": sel[0], "dlzmod.bgColor": sel[1], "dlzmod.faderColor": sel[2] });
  ctx.DLZMOD_themeChanged();
};
const button = (o) => Object.assign({ colors: ["#303030", "x"], bodyStyle: "custom", border: 0 }, o);
test("theme: Mackie's look draws every palette colour as Mackie's; no outline; the lists stay Mackie's", () => {
  reset();
  withTheme([0, 0, 0], (c) => {
    for (const k of ["main", "green", "yellow", "red", "white", "bg", "text", "buttonBg", "vuBg"]) {
      assert.notStrictEqual(c[k], MACKIE[k], k + ": a value of its own");
      assert.strictEqual(draw(c[k]), MACKIE[k], k + ": drawn as Mackie's");
    }
    assert.deepStrictEqual([draw(c.main50), draw(ctx.DLZMOD_accent()), draw(ctx.DLZMOD_ovColor("bg", "x"))],
      ["#9CCC56@0.5", ctx.DLZMOD_yellow(), "#000000"], "the derived ones, the Modded tab's yellow, the Overview");
    assert.deepStrictEqual(plain(c.channel), MACKIE.channel);
    assert.deepStrictEqual(plain(c.vuGrad), MACKIE.vuGrad);
    assert.deepStrictEqual([c.black, c.transparent, c.purple], [MACKIE.black, "transparent", MACKIE.purple],
      "what no look changes as it is");
    assert.strictEqual(draw("#888888"), "#888888");
    const b = button();
    ctx.DLZMOD_outline(b);
    assert.strictEqual(b.border, 0, "no outline");
  });
});
test("theme: each palette value is its own, never one of Mackie's or a colour a theme swaps in the code", () => {
  reset();
  withTheme([0, 0, 0], (c) => {
    const f = ctx.DLZMOD_themeState, values = f.slots.map((s) => s[0]);
    assert.strictEqual(new Set(values).size, values.length);
    const mackie = new Set(JSON.stringify(MACKIE).toLowerCase().match(/#[0-9a-f]{6}/g));
    const literals = new Set(ctx.DLZMOD_allLooks().flatMap((l) => Object.keys(l.literals)).map((k) => k.toLowerCase()));
    for (const v of values) assert.ok(!mackie.has(v) && !literals.has(v), v);
    assert.ok(Object.keys(f.back).concat(f.accent, f.ovBg).every((v) => /^#[0-9a-f]{6}$/.test(v)), "#rrggbb, as Mackie's");
  });
});
test("theme: High contrast draws the palette it names, the grey colours written into the code, outlined buttons", () => {
  reset();
  withTheme([1, 0, 0], (c) => {
    assert.deepStrictEqual([draw(c.text), draw(c.white), draw(c.buttonBg), draw(c.main50), draw(c.red)],
      ["#ffffff", "#ffffff", "#3a3a3a", "#ffcc00@0.5", "#ff4a3d"]);
    assert.deepStrictEqual([draw("#888888"), draw("#AAAAAA"), draw("#888888", "strokeStyle")], ["#ffffff", "#ffffff",
      "#ffffff"], "Mackie's grey text white, also in capitals and for lines");
    assert.deepStrictEqual([draw("#cccccc"), draw("#123456"), draw("#888888", "font"), draw(7)], ["#cccccc", "#123456",
      "#888888", 7], "the FX panels, other colours and other properties as they are");
    assert.deepStrictEqual(plain(c.vuGrad).map((s) => s[1]), ["#a6f04d", "#a6f04d", "#a6f04d", "#ffde2e", "#ffde2e",
      "#ff4a3d"], "the meters' stops are the theme's");
    const b = button();
    ctx.DLZMOD_outline(b);
    assert.deepStrictEqual([b.border, plain(b.borderColors)], [2, ["#b0b0b0", "#ffcc00"]]);
    for (const other of [button({ border: 1 }), button({ colors: ["transparent", "x"] }), button({ img0: {} }),
      button({ bodyStyle: "matc" })]) {
      const before = JSON.stringify(other);
      ctx.DLZMOD_outline(other);
      assert.strictEqual(JSON.stringify(other), before, "own border, no body, an image, Mackie's other styles: as is");
    }
  });
});
test("theme: an own background and colour on top of the theme; warnings at the top of the meters stay", () => {
  reset();
  withTheme([1, 1, 5], (c) => {
    assert.strictEqual(draw(c.bg), "#061514", "Tinted: a dark shade of High contrast's teal");
    assert.strictEqual(draw("#1a1a1a"), "#061514", "the stereo strips' own panels too");
    assert.deepStrictEqual([draw(c.green), draw(c.main)], ["#40d6c8", "#40d6c8"], "Teal, High contrast's lighter one");
    assert.deepStrictEqual(plain(c.vuGrad).map((s) => s[1]), ["#40d6c8", "#40d6c8", "#40d6c8", "#ffde2e", "#ffde2e",
      "#ff4a3d"]);
    assert.deepStrictEqual([draw(ctx.DLZMOD_ovColor("bg", "x")), draw(ctx.DLZMOD_knobColor(c.white)),
      ctx.DLZMOD_knobColor(undefined), ctx.DLZMOD_knobColor("#ea1a5b")], ["#061514", "#40d6c8", "#40d6c8", "#ea1a5b"],
    "an aux's own knob colour stays");
    assert.strictEqual(draw(ctx.DLZMOD_accent()), "#40d6c8", "the Modded tab's switches and tabs");
    assert.strictEqual(ctx.DLZMOD_preColor(), "#40d6c8", "the before-fader bar");
    assert.deepStrictEqual([draw(c.buttonBg), draw(c.vuBg)], ["#2b4341", "#1b3331"], "the theme's greys in the background's hue");
    assert.strictEqual(draw("#303030"), "#617977", "grey written into the code too (High contrast's track grey)");
  });
  withTheme([0, 9, 0], (c) => {
    assert.deepStrictEqual([draw(c.bg), draw(c.buttonBg), draw(c.vuBg)], [MACKIE.bg, MACKIE.buttonBg, MACKIE.vuBg],
      "a background the list does not have: the theme's");
    assert.strictEqual(draw("#303030"), "#303030");
  });
});
test("theme: Tinted is a dark shade of the colour, the greys on it in its hue", () => {
  reset();
  withTheme([0, 1, 5], (c) => {
    assert.deepStrictEqual([draw(c.bg), draw(c.buttonBg), draw("#303030")], ["#031311", "#203a36", "#203a36"]);
  });
  withTheme([0, 1, 0], (c) => assert.strictEqual(draw(c.bg), "#101409", "no own colour: the theme's (Mackie's green)"));
  withTheme([0, 0, 5], (c) => assert.strictEqual(draw(c.green), "#21baac", "with Mackie: Mackie's own teal"));
});
test("theme: Red like every colour, meters included; the warning stops at the top stay Mackie's", () => {
  reset();
  withTheme([0, 0, 4], (c) => {
    assert.deepStrictEqual([draw(c.main), draw(c.green), draw(ctx.DLZMOD_accent()), ctx.DLZMOD_preColor()],
      ["#e0533f", "#e0533f", "#e0533f", "#e0533f"]);
    assert.deepStrictEqual(plain(c.vuGrad), [[0, "#e0533f"], [0.85, "#ffc909"], [0.95, "#ee3524"]]);
  });
  settings({ "dlzmod.faderColor": 4 });
  assert.strictEqual(settingsPage("display").display.meters.preColor.items[0][0], "Red", "the meters card names it");
});
test("theme: Yellow (Mackie's own warning yellow) still gets the meters' yellow zone", () => {
  reset();
  withTheme([0, 0, 2], (c) => {
    ctx.Data.data["dlzmod.meterMarks"] = 1;
    const t = canvas();
    ctx.DLZMOD_vuPaint(stripMeter(), t, 96, 100);
    assert.deepStrictEqual(zones(t), [["#ffc909", 85, 95], ["#ee3524", 95, 96]]);
  });
});
test("theme: a colour Mackie sums from the palette when a page is built follows a change", () => {
  reset();
  withTheme([0, 0, 0], (c) => {
    const v = ctx.Util.hex2rgba(c.red, 0.42);
    assert.strictEqual(draw(v), "#ee3524@0.42");
    look([1, 0, 0]);
    assert.strictEqual(draw(v), "#ff4a3d@0.42", "after the change, without a new sum");
    assert.strictEqual(ctx.Util.hex2rgba(c.red, 0.42), v, "the same sum, the same value");
    assert.strictEqual(ctx.Util.hex2rgba("#123456", 0.5), "#123456@0.5", "other colours as they are");
    ui.sets.length = 0;
    ctx.Data.set("K.0.color", v);
    assert.deepStrictEqual(plain(ui.sets), [["K.0.color", "#ee3524@0.42"]], "to the knob rings as Mackie's");
  });
});
test("theme: the knob rings get Mackie's colours, whatever the look", () => {
  reset();
  withTheme([1, 0, 2], (c) => {
    ui.sets.length = 0;
    for (const [k, v] of [["K.0.color", c.main], ["K.1.color", c.yellow], ["K.2.color", "#ea1a5b"], ["x.color", c.main]]) {
      ctx.Data.set(k, v);
    }
    assert.deepStrictEqual(plain(ui.sets), [["K.0.color", "#9CCC56"], ["K.1.color", "#ffc909"], ["K.2.color", "#ea1a5b"],
      ["x.color", c.main]], "an aux keeps its own; other keys as they are");
  });
});
test("theme: a change shows at once on the whole screen, back and forth, without a restart", () => {
  reset();
  withTheme([0, 0, 0], (c) => {
    look([1, 0, 3]);
    assert.deepStrictEqual([draw(c.text), draw(c.main), draw("#888888"), draw(ctx.DLZMOD_accent())],
      ["#ffffff", "#ffb84d", "#ffffff", "#ffb84d"]);
    assert.strictEqual(ctx.app.updates, 1, "the screen repainted");
    const b = button();
    ctx.DLZMOD_outline(b);
    assert.strictEqual(b.border, 2);
    look([0, 0, 0]);
    assert.deepStrictEqual([draw(c.text), draw(c.main), draw("#888888")], [MACKIE.text, MACKIE.main, "#888888"]);
    assert.deepStrictEqual(plain(c.vuGrad), MACKIE.vuGrad, "the meters' stops back too");
    ctx.DLZMOD_outline(b);
    assert.deepStrictEqual([b.border, b.borderColors, b.dlzmodOutline], [0, undefined, null], "the outline taken off");
  });
  settings({ "dlzmod.theme": 1 });
  ctx.DLZMOD_themeChanged();
  assert.strictEqual(ctx.DLZMOD_themeState.map, null, "before a start set a look: nothing");
});
test("theme: a theme that fails leaves Mackie's look, untouched", () => {
  reset();
  const util = ctx.Util;
  ctx.Util = {};   // hex2rgba missing: the palette's values fail halfway
  try {
    withTheme([1, 1, 2], (c) => {
      assert.deepStrictEqual(plain(c), MACKIE);
      assert.strictEqual(draw("#888888"), "#888888");
      look([1, 0, 0]);
      assert.strictEqual(draw("#888888"), "#888888", "and a change does nothing");
    });
  } finally {
    ctx.Util = util;
  }
  withTheme([0, 0, 0], (c) => {
    const themes = ctx.DLZMOD_themes;
    ctx.DLZMOD_themes = () => null;   // a look that fails after the start: Mackie's
    try {
      look([1, 0, 0]);
      assert.deepStrictEqual([draw(c.text), draw("#888888"), ctx.DLZMOD_themeState.outline], [MACKIE.text, "#888888", null]);
    } finally {
      ctx.DLZMOD_themes = themes;
    }
  });
});
test("Colors card: a tap saves that choice at once; the marks follow any change; the same in a browser", () => {
  reset();
  settings();
  const pg = settingsPage("display").display.colours;
  pg.faderBtns[3].onPress();
  assert.deepStrictEqual(plain(ui.sets), [["dlzmod.faderColor", 3]]);
  pg.faderBtns[3].onPress();
  assert.strictEqual(ui.sets.length, 1, "the same again: nothing");
  regs["dlzmod.faderColor"].forEach((cb) => cb());
  assert.deepStrictEqual([pg.faderBtns[3].chosen, pg.faderBtns[3].border, pg.faderBtns[0].chosen], [true, 5, false]);
  ctx.Data.data["dlzmod.theme"] = 1;   // from the other side
  regs["dlzmod.theme"].forEach((cb) => cb());
  assert.deepStrictEqual([pg.themeBtns[1].borderColors[0], pg.themeBtns[0].borderColors[0]], ["#ffffff", "#5a5a5a"]);
  assert.deepStrictEqual([plain(pg.themeBtns.map((b) => b.text)), plain(pg.bgBtns.map((b) => b.text))],
    [["Normal", "High"], ["Default", "Tinted"]]);
  pg.bgBtns[1].onPress();
  pg.themeBtns[0].onPress();
  assert.deepStrictEqual(plain(ui.sets.slice(1)), [["dlzmod.bgColor", 1], ["dlzmod.theme", 0]]);
  assert.strictEqual(pg.apply, undefined, "no Apply");
  const words = (card) => {
    const t = canvasLog();
    card.paint(t);
    return textsOf(t);
  };
  for (const s of ["Colors", "Contrast", "Background", "Default", "White", "Purple"]) assert.ok(words(pg).includes(s), s);
  const mixers = words(pg);
  ctx.EXTERNAL = true;
  try {
    settings();
    ui.sets.length = 0;
    const web = settingsPage("display").display.colours;
    web.faderBtns[3].onPress();
    web.themeBtns[1].onPress();
    web.bgBtns[1].onPress();
    assert.deepStrictEqual(plain(ui.sets), [["dlzmod.faderColor", 3], ["dlzmod.theme", 1], ["dlzmod.bgColor", 1]]);
    assert.deepStrictEqual(words(web), mixers);
  } finally {
    ctx.EXTERNAL = false;
  }
});
test("Meters card: the before-fader colour is named after the own colour, also after a change", () => {
  reset();
  settings({ "dlzmod.faderColor": 5 });
  const m = settingsPage("display").display.meters;
  assert.strictEqual(m.preColor.items[0][0], "Teal");
  ctx.Data.data["dlzmod.faderColor"] = 0;
  regs["dlzmod.faderColor"].forEach((cb) => cb());
  assert.deepStrictEqual(plain(m.preColor.items), ["Green", "Grey"]);
});
