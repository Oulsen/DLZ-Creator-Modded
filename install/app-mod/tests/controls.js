// Tests for Knobs / Faders: which level each control moves (dlzmod-controls.js).
const assert = require("assert");
const vm = require("vm");
const path = require("path");
const { ctx, plain, test, APP_DIR, regs, ctlWith, ctlMap, modText } = require("./harness");

const CTL_XS = ["i.0", "i.1", "p.0", "p.1", "s", "a.0", "a.1", "v.0", "v.1"];
const CTL_FULL = ["i.0", "i.1", "i.2", "i.3", "p.0", "p.1", "p.2", "s", "m", "a.0", "a.1", "a.2", "a.3"];
// #285: the server mod keeps its own copy of the controls tables and the ducking keys
// (dlzmod-server.js); both must read dlzmod.controls and default the ducking alike. Loaded here as
// test-dlzmod-server.js loads it, so a load that fails fails this test only
test("controls and ducking: the server mod's copies match the app's, both models", () => {
  const srv = vm.createContext({ require, process, Buffer, setTimeout, clearTimeout, setImmediate, setInterval, clearInterval,
    console: { log() {}, error() {} } });
  const srvDir = path.join(APP_DIR, "..", "server-mod");
  vm.runInContext(modText(srvDir), srv, { filename: path.join(srvDir, "dlzmod-server.js") });
  const raws = ["", undefined, "s=m,m=s", "i.0=p.0,p.0=i.0", "a.0=v.0,v.0=a.0", "i.2=m,m=i.2", "a.3=a.2,a.2=a.3",
    "i.0=p.0", "s=s", "x=y", "m=a.0,a.0=m", "v.1=i.0,i.0=v.1,p.1=a.1,a.1=p.1", "garbage,=,s="];
  for (const lite of [true, false]) {
    ctlWith(lite, "", () => {
      assert.deepStrictEqual(plain(srv.DLZMOD_ctlStock(lite)), plain(ctx.DLZMOD_ctlControls().map((c) => c[1])), "stock levels");
      assert.deepStrictEqual(plain(srv.DLZMOD_ctlChannels(lite)), plain(ctx.DLZMOD_ctlChannels().map((c) => c[0])), "channels");
      assert.strictEqual(srv.DLZMOD_ctlKnobs(lite), ctx.DLZMOD_ctlKnobs(), "channel knobs or faders");
    });
    for (const raw of raws) {
      ctlWith(lite, raw, () => assert.deepStrictEqual(plain(srv.DLZMOD_ctlMap(raw, lite)), ctlMap(), `map of "${raw}", lite ${lite}`));
    }
  }
  assert.deepStrictEqual(plain(srv.DLZMOD_duckKeys()), plain(ctx.DLZMOD_duckKeys()));
});
test("controls: stock until set, both models: the channel knobs or faders, then the knobs next to the screen", () => {
  ctlWith(true, "", () => assert.deepStrictEqual(ctlMap(), CTL_XS));
  ctlWith(false, undefined, () => assert.deepStrictEqual(ctlMap(), CTL_FULL));
  ctlWith(true, "", () => assert.strictEqual(ctx.DLZMOD_ctlKnobs(), 5));
  ctlWith(false, "", () => assert.strictEqual(ctx.DLZMOD_ctlKnobs(), 9));
});
test("controls: stored by the stock level, so a backup means the same on both models", () => {
  ctlWith(true, "s=m", () => assert.deepStrictEqual(ctlMap(), ["i.0", "i.1", "p.0", "p.1", "m", "a.0", "a.1", "v.0", "v.1"]));
  // on the full-size the samples fader gets LR; the master fader keeps it too: two on one, so stock
  ctlWith(false, "s=m", () => assert.deepStrictEqual(ctlMap(), CTL_FULL));
  ctlWith(false, "s=m,m=s", () => assert.deepStrictEqual(ctlMap().slice(7, 9), ["m", "s"]));
  ctlWith(false, "s=a.0,a.0=s", () => assert.deepStrictEqual([ctlMap()[7], ctlMap()[9]], ["a.0", "s"],
    "the samples fader on Phones 1, side knob 1 on Samples"));
});
test("controls: pairs that do not fit the model are left out", () => {
  // the full-size has no virtual strips, the CTL_XS no i.2 and no phones 3 and 4
  ctlWith(false, "i.0=v.0", () => assert.strictEqual(ctlMap()[0], "i.0"));
  ctlWith(true, "i.2=m,m=s,i.0=x,i.0=a.3,junk", () => assert.deepStrictEqual(ctlMap(), CTL_XS));
  ctlWith(true, "i.0=s", () => assert.deepStrictEqual(ctlMap(), CTL_XS, "two knobs on Samples: stock"));
  ctlWith(true, "s=v.0", () => assert.deepStrictEqual(ctlMap(), CTL_XS, "knob 5 and side knob 3 both on 9/10: stock"));
});
test("controls: a free level is set, a taken one swaps the two (side knobs too), back to stock stores nothing", () => {
  ctlWith(true, "", () => {
    ctx.DLZMOD_ctlSet(4, "m");
    assert.strictEqual(ctx.Data.data["dlzmod.controls"], "s=m", "knob 5 on LR, Samples on the screen");
    ctx.DLZMOD_ctlSet(0, "m");
    assert.strictEqual(ctx.Data.data["dlzmod.controls"], "i.0=m,s=i.0", "knob 1 takes LR, knob 5 gets Mic 1");
    ctx.DLZMOD_ctlSet(0, "i.0");
    assert.strictEqual(ctx.Data.data["dlzmod.controls"], "s=m");
    ctx.DLZMOD_ctlSet(4, "s");
    assert.strictEqual(ctx.Data.data["dlzmod.controls"], "");
    ctx.DLZMOD_ctlSet(4, "v.0");
    assert.strictEqual(ctx.Data.data["dlzmod.controls"], "s=v.0,v.0=s", "knob 5 on 9/10: side knob 3 takes Samples");
    ctx.DLZMOD_ctlSet(5, "s");
    assert.strictEqual(ctx.Data.data["dlzmod.controls"], "s=v.0,a.0=s,v.0=a.0", "side knob 1 takes it on: Phones 1 to side knob 3");
  });
});
test("controls: on the CTL_XS a channel without a channel knob has the fader on the screen", () => {
  const strip = (type, prefix) => ({ type, prefix, synced: 0, sync() {
    this.synced++;
  } });
  const T = ctx.E_CH_TYPE;
  ctlWith(true, "", () => {
    assert.strictEqual(ctx.DLZMOD_ctlScreen(strip(T.INPUT, "s.")), false);
    assert.strictEqual(ctx.DLZMOD_ctlScreen(strip(T.MASTER, "m.")), true, "stock: LR on the screen");
    assert.strictEqual(ctx.DLZMOD_ctlScreen(strip(T.VIRTUAL, "v.0.")), true, "a side knob is no channel knob");
  });
  ctlWith(true, "s=m", () => {
    const samples = strip(T.INPUT, "s.");
    assert.strictEqual(ctx.DLZMOD_ctlScreen(samples), true, "Samples lost its knob");
    assert.strictEqual(ctx.DLZMOD_ctlScreen(strip(T.MASTER, "m.")), false, "LR has knob 5");
    (regs["dlzmod.controls"] || []).forEach((f) => f());
    assert.ok(samples.synced > 0, "a change syncs the strips again");
  });
  ctlWith(true, "s=v.0,v.0=s", () => {
    assert.strictEqual(ctx.DLZMOD_ctlScreen(strip(T.INPUT, "s.")), true, "Samples on side knob 3: still its screen fader");
    assert.strictEqual(ctx.DLZMOD_ctlScreen(strip(T.VIRTUAL, "v.0.")), false, "9/10 on knob 5");
  });
  // the full-size keeps stock whatever is set, and a strip that is no channel (an FX return) too
  ctlWith(false, "s=m,m=s", () => {
    assert.strictEqual(ctx.DLZMOD_ctlScreen(strip(T.INPUT, "s.")), false);
    assert.strictEqual(ctx.DLZMOD_ctlScreen(strip(T.MASTER, "m.")), false);
  });
  ctlWith(true, "", () => assert.strictEqual(ctx.DLZMOD_ctlScreen(strip(T.INPUT, "f.0.")), false));
});
test("a browser has the fader on every Overview strip, both models, the mixer's own screen as before (#157)", () => {
  const T = ctx.E_CH_TYPE;
  const strip = (type, prefix, extra) => Object.assign({ type, prefix, sl: { colored: false } }, extra);
  const channels = [[T.INPUT, "i.0."], [T.INPUT, "i.1."], [T.PLAYER, "p.0."], [T.PLAYER, "p.1."], [T.INPUT, "s."],
    [T.INPUT, "i.2."], [T.INPUT, "i.3."], [T.PLAYER, "p.2."], [T.MASTER, "m."], [T.VIRTUAL, "v.0."]];
  const saved = ctx.EXTERNAL;
  try {
    for (const lite of [true, false]) {
      for (const raw of ["", "s=m,m=s", "i.0=a.0,a.0=i.0"]) {
        ctlWith(lite, raw, () => {
          const own = channels.map(([type, prefix]) => ctx.DLZMOD_ctlScreen(strip(type, prefix)));
          ctx.EXTERNAL = true;
          for (const [type, prefix] of channels) {
            assert.strictEqual(ctx.DLZMOD_ctlScreen(strip(type, prefix)), true, `${lite ? "XS" : "full-size"} ${raw}: ${prefix} in a browser`);
            const s = strip(type, prefix);
            ctx.DLZMOD_browserFader(s);
            assert.strictEqual(s.sl.colored, type !== T.MASTER, "the knob in the channel's colour, LR's white as stock");
          }
          // the Aux page's copies keep what they had; a strip without a slider is none
          const aux = strip(T.INPUT, "i.0.", { noMarks: true });
          assert.strictEqual(ctx.DLZMOD_ctlScreen(aux), own[0], "the Aux page's copy: as without a browser");
          assert.strictEqual(ctx.DLZMOD_ctlScreen(strip(T.INPUT, "i.0.", { sl: undefined })), own[0]);
          ctx.DLZMOD_browserFader(aux);
          assert.strictEqual(aux.sl.colored, false, "not touched on the Aux page");
          // the mixer's own screen: the answers are the ones without a browser
          ctx.EXTERNAL = false;
          assert.deepStrictEqual(channels.map(([type, prefix]) => ctx.DLZMOD_ctlScreen(strip(type, prefix))), own);
          const s = strip(T.INPUT, "i.0.");
          ctx.DLZMOD_browserFader(s);
          assert.strictEqual(s.sl.colored, false, "nothing on the mixer's own screen");
        });
      }
    }
    // stock, by name: the full-size has no fader on its screen, the XS one on LR and 9/10, 11/12
    ctlWith(false, "", () => assert.deepStrictEqual(channels.slice(0, 9).map(([type, prefix]) => ctx.DLZMOD_ctlScreen(strip(type, prefix))),
      channels.slice(0, 9).map(() => false), "full-size: none (it has no virtual strips)"));
    ctlWith(true, "", () => assert.deepStrictEqual(channels.slice(0, 5).map(([type, prefix]) => ctx.DLZMOD_ctlScreen(strip(type, prefix))),
      [false, false, false, false, false], "XS: the channels with a knob have none"));
  } finally {
    ctx.EXTERNAL = saved;
  }
});
test("a browser's fader clears the pads' mute button on the full-size too, the mixer's own screen unchanged (#157)", () => {
  const keep = { type: ctx.E_CH_TYPE, page: ctx.E_PAGE, app: ctx.app, lite: ctx.LITE_MODE, ext: ctx.EXTERNAL };
  try {
    Object.assign(ctx, { E_CH_TYPE: Object.assign({ SAMPLE: 2 }, keep.type), E_PAGE: { OVERVIEW: 0 }, app: { curPage: 0 }, LITE_MODE: 0 });
    const w = () => ({ anchors: { bottom: 0 } });
    const mk = (visible) => ({ type: 2, botHeight: 84, noMarks: false, vu: w(), mixPos: w(), mixPos2: w(), sl: Object.assign(w(), { visible }),
      bMute: { show() {}, hide() {} }, isSelected: () => true, updateGeometry() {}, prefix: "s." });
    ctx.EXTERNAL = true;
    const browser = mk(true);
    ctx.DLZMOD_padsMuteLayout(browser);
    assert.strictEqual(browser.sl.anchors.bottom, 84 + 18 + 36, "selected: raised as Mackie's LR fader is");
    browser.isSelected = () => false;
    ctx.DLZMOD_padsMuteLayout(browser);
    assert.strictEqual(browser.sl.anchors.bottom, 84 + 18, "not selected: in line with the full-size's other faders (E1Slider's bottom)");
    ctx.EXTERNAL = false;
    const own = mk(false);
    ctx.DLZMOD_padsMuteLayout(own);
    assert.strictEqual(own.sl.anchors.bottom, 0, "the mixer's own screen: no fader, not touched");
  } finally {
    Object.assign(ctx, { E_CH_TYPE: keep.type, E_PAGE: keep.page, app: keep.app, LITE_MODE: keep.lite, EXTERNAL: keep.ext });
  }
});
test("controls: the Overview's side knobs: stock entries kept, a moved one on its level through a stand-in", () => {
  const entry = (key, sub) => ({ title: () => "", subTitle: () => sub, valueText: "fmt", value: () => 0, keys: [key],
    color: () => "c", control: { key, color: "c" } });
  const stockList = () => [entry("a.0.mix", "P1"), entry("a.1.mix", "P2"), entry("v.0.mix", "CH 9/10"),
    entry("v.1.mix", "CH 11/12")];
  ctx.lang.CHANNEL_ = "CH";
  ctlWith(true, "", () => {
    const l = stockList();
    const out = ctx.DLZMOD_ctlSideKnobs(l);
    out.forEach((e, n) => assert.strictEqual(e, l[n], "stock: Mackie's own entries"));
  });
  ctlWith(true, "s=v.0,v.0=s", () => {
    const l = stockList();
    const out = ctx.DLZMOD_ctlSideKnobs(l);
    assert.strictEqual(out[0], l[0]);
    assert.strictEqual(out[2].subTitle(), "CH 7/8", "side knob 3 shows Samples");
    assert.deepStrictEqual(plain(out[2].keys), ["s.mix"]);
    assert.strictEqual(out[2].valueText, "fmt", "Mackie's own dB text");
    assert.strictEqual(out[2].control.key, "f.0.pan", "its stand-in: knob 5 also sends s.mix");
    ctx.Data.data["s.mix"] = 0.5;
    ctx.DLZMOD_knobStep({ knob: 2, steps: 4 });
    assert.strictEqual(ctx.Data.data["s.mix"], 0.55, "the steps go on Samples' level");
    delete ctx.Data.data["s.mix"];
  });
  ctlWith(true, "a.0=m,m=a.0", () => assert.strictEqual(ctx.DLZMOD_ctlSideKnobs(stockList())[0].subTitle(), "LR",
    "side knob 1 on LR"));
});
// the Overview's mixer as MainMixer builds it, plus the phones strips (DLZMOD_ctlPhonesStrips)
const ovMixer = (lite, w) => {
  const pre = lite ? ["i.0", "i.1", "p.0", "p.1", "s", "v.0", "v.1", "m", "a.0", "a.1"]
    : ["i.0", "i.1", "i.2", "i.3", "p.0", "p.1", "p.2", "s", "m", "a.0", "a.1", "a.2", "a.3"];
  return { w, margin: 2, order: null, widgets: pre.map((p) => ({ prefix: p + ".", w: 112, anchored: 0,
    DLZMOD_phones: /^a\./.test(p), calcAnchors() {
      this.anchored++;
    } })), setOrder(o) {
    this.order = o;
  } };
};
const ovPrefixes = (m) => m.order.map((i) => m.widgets[i].prefix.slice(0, -1));
test("controls: the Overview's strips follow the channel knobs or faders, the rest in stock order (#259)", () => {
  ctlWith(true, "", () => assert.deepStrictEqual(plain(ctx.DLZMOD_ctlOrder(ovMixer(true))), [0, 1, 2, 3, 4, 5, 6, 7],
    "stock: Mackie's order, no phones strip"));
  ctlWith(true, "s=v.0,v.0=s", () => assert.deepStrictEqual(
    plain(ctx.DLZMOD_ctlOrder(ovMixer(true)).map((i) => ovMixer(true).widgets[i].prefix)),
    ["i.0.", "i.1.", "p.0.", "p.1.", "v.0.", "s.", "v.1.", "m."], "knob 5 on 9/10: its strip fifth"));
  ctlWith(true, "i.0=m,s=i.0", () => assert.deepStrictEqual(
    plain(ctx.DLZMOD_ctlOrder(ovMixer(true)).map((i) => ovMixer(true).widgets[i].prefix)),
    ["m.", "i.1.", "p.0.", "p.1.", "i.0.", "s.", "v.0.", "v.1."], "LR first"));
  ctlWith(true, "s=a.0,a.0=s", () => assert.deepStrictEqual(
    plain(ctx.DLZMOD_ctlOrder(ovMixer(true)).map((i) => ovMixer(true).widgets[i].prefix)),
    ["i.0.", "i.1.", "p.0.", "p.1.", "a.0.", "s.", "v.0.", "v.1.", "m."], "knob 5 on Phones 1: a phones strip fifth"));
  ctlWith(false, "s=m,m=s,i.0=a.2,a.2=i.0", () => assert.deepStrictEqual(
    plain(ctx.DLZMOD_ctlOrder(ovMixer(false)).map((i) => ovMixer(false).widgets[i].prefix)),
    ["a.2.", "i.1.", "i.2.", "i.3.", "p.0.", "p.1.", "p.2.", "m.", "s.", "i.0."], "full-size: the faders' order"));
});
test("controls: more strips than fit all get narrower, back to their width when they fit again (#259)", () => {
  const m = ovMixer(true, 918);
  ctlWith(true, "s=a.0,a.0=s", () => ctx.DLZMOD_ctlArrange(m));
  assert.deepStrictEqual(ovPrefixes(m).length, 9);
  const w = m.widgets[m.order[0]].w;
  assert.ok(9 * w + 8 * 2 <= 918 && w >= 98, "nine fit: " + w);
  assert.strictEqual(m.widgets[8].w, w, "the phones strip too");
  assert.ok(m.widgets[0].anchored > 0, "laid out again");
  ctlWith(true, "", () => ctx.DLZMOD_ctlArrange(m));
  assert.deepStrictEqual(plain(ovPrefixes(m)), ["i.0", "i.1", "p.0", "p.1", "s", "v.0", "v.1", "m"]);
  assert.ok(m.widgets.every((s) => s.w === 112), "stock width back");
  // a broken mixer leaves the Overview as it is
  ctlWith(true, "", () => assert.doesNotThrow(() => ctx.DLZMOD_ctlArrange({})));
});
test("controls: a tap on a phones strip or a moved side knob's box opens its level's page (#259)", () => {
  const log = [];
  const strips = ["i.0", "s", "v.0"].map((p) => ({ prefix: p + "." }));
  const app = { curPage: 0, pageAux: { aux: 0, setAux(n) {
    this.aux = n;
    log.push("aux " + n);
  }, sync() {} }, setPage(p) {
    this.curPage = p;
    log.push("page " + p);
  }, navBar: { btns: [0, { onPress: () => log.push("channel page") }] } };
  const keep = {};
  const set = { app, E_PAGE: { OVERVIEW: 0, AUX: 7 }, allStrips: strips, SELECT: (s) => log.push("select " + s.prefix),
    IS_LOCKED: () => false, UI_IS_PRO: () => true };
  for (const k of Object.keys(set)) {
    keep[k] = ctx[k];
    ctx[k] = set[k];
  }
  try {
    ctlWith(true, "", () => {
      assert.strictEqual(ctx.DLZMOD_ctlSideTap(0), false, "Phones 1's box: Mackie's own tap");
      assert.strictEqual(ctx.DLZMOD_ctlSideTap(2), true);
      assert.deepStrictEqual(log.splice(0), ["select v.0.", "channel page"], "9/10's box: its Channel page");
    });
    ctlWith(false, "", () => assert.strictEqual(ctx.DLZMOD_ctlSideTap(3), false, "full-size: Phones 4, stock"));
    ctlWith(true, "s=a.0,a.0=s", () => {
      assert.strictEqual(ctx.DLZMOD_ctlSideTap(0), true);
      assert.deepStrictEqual(log.splice(0), ["select s.", "channel page"], "side knob 1 on Samples: its Channel page");
      assert.strictEqual(ctx.DLZMOD_ctlSideTap(1), false, "side knob 2 still Phones 2: stock");
      assert.strictEqual(ctx.DLZMOD_ctlSideSlot(1), 1);
      assert.ok(ctx.DLZMOD_ctlSideSlot(0) < -1, "Phones 1 on knob 5: no box marked");
      ctx.DLZMOD_ctlOpen("a.0");
      assert.deepStrictEqual(log.splice(0), ["aux 0", "page 7"], "the phones strip: Phones 1's page");
      ctx.DLZMOD_ctlOpen("a.0");
      assert.deepStrictEqual(log.splice(0), ["page 0"], "again from there: back to the Overview");
      ctx.IS_LOCKED = () => true;
      ctx.DLZMOD_ctlOpen("a.0");
      assert.deepStrictEqual(log, [], "locked: nothing");
    });
    ctlWith(true, "a.1=v.1,v.1=a.1", () => assert.strictEqual(ctx.DLZMOD_ctlSideSlot(1), 3, "Phones 2 on side knob 4"));
  } finally {
    for (const k of Object.keys(set)) ctx[k] = keep[k];
  }
});
test("controls: a phones strip is selected by a tap, as Mackie's strips; another channel selected ends it (#259)", () => {
  const keep = { SELECTED: ctx.SELECTED };
  let sel = "mic";
  ctx.SELECTED = () => sel;
  const m = { widgets: [{ synced: 0, sync() {
    this.synced++;
  } }], updated: 0, update() {
    this.updated++;
  } };
  try {
    ctx.DLZMOD_ctlMark(m, 1);
    assert.strictEqual(ctx.DLZMOD_ctlMarked(), 1);
    assert.ok(m.widgets[0].synced && m.updated, "the strips laid out and painted again");
    sel = "samples";
    assert.strictEqual(ctx.DLZMOD_ctlMarked(), -1, "a knob or the Channel page selected another channel");
    sel = "mic";
    assert.strictEqual(ctx.DLZMOD_ctlMarked(), -1, "and stays ended when the first channel is selected again");
    ctx.DLZMOD_ctlMark(m, 0);
    ctx.DLZMOD_ctlMark(m, -1);
    assert.strictEqual(ctx.DLZMOD_ctlMarked(), -1, "a tap on a channel strip");
  } finally {
    ctx.SELECTED = keep.SELECTED;
    ctx.DLZMOD_ctlMark(m, -1);
  }
});
test("controls: the Channel page's row follows the knobs, a channel in a phones strip's place (#259)", () => {
  const xs = ["i.0", "i.1", "p.0", "p.1", "s", "v.0", "v.1", "m"].map((p) => ({ prefix: p + "." }));
  const row = (raw, lite = true, list = xs) => ctlWith(lite, raw, () => {
    const sel = { DLZMOD_hooked: true };
    return plain(ctx.DLZMOD_ctlChOrder(sel, list).map((s) => s.prefix.slice(0, -1)));
  });
  assert.deepStrictEqual(row(""), ["i.0", "i.1", "p.0", "p.1", "s", "v.0", "v.1", "m"], "stock: Mackie's order");
  assert.deepStrictEqual(row("s=m"), ["i.0", "i.1", "p.0", "p.1", "m", "s", "v.0", "v.1"], "LR on knob 5");
  assert.deepStrictEqual(row("i.1=a.0,a.0=i.1"), ["i.0", "i.1", "p.0", "p.1", "s", "v.0", "v.1", "m"],
    "Phones 1 on knob 2: Mic 2 in its place");
  assert.deepStrictEqual(row("s=a.0,a.0=s"), ["i.0", "i.1", "p.0", "p.1", "s", "v.0", "v.1", "m"]);
  const full = ["i.0", "i.1", "i.2", "i.3", "p.0", "p.1", "p.2", "s", "m"].map((p) => ({ prefix: p + "." }));
  assert.deepStrictEqual(row("i.0=a.2,a.2=i.0,s=m,m=s", false, full),
    ["i.0", "i.1", "i.2", "i.3", "p.0", "p.1", "p.2", "m", "s"], "full-size: every channel once");
  ctlWith(true, "", () => assert.strictEqual(ctx.DLZMOD_ctlChOrder({ DLZMOD_hooked: true }, null), null,
    "broken: the list as given"));
});
test("controls: the channel's text is its number and the owner's name, as on the Overview", () => {
  const had = ctx.Data.data["p.1.name"];
  ctx.Data.data["p.1.name"] = "DJ Cue / Bluetooth";
  try {
    assert.strictEqual(ctx.DLZMOD_ctlName(["p.1", "5/6"]), "5/6  DJ Cue / Bluetooth");
    assert.strictEqual(ctx.DLZMOD_ctlName(["p.1", "5/6"], 13), "5/6  DJ Cue / Blu..");
    assert.strictEqual(ctx.DLZMOD_ctlName(["v.1", "11/12"]), "11/12", "no name: only the number");
  } finally {
    if (had === undefined) delete ctx.Data.data["p.1.name"];
    else ctx.Data.data["p.1.name"] = had;
  }
});
