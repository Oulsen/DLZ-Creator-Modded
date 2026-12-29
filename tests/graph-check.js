// The patched audio graph against Mackie's, without dspserver (tests/patches.sh runs it with the dump's
// node): both graph files run in a stand-in for dspserver's prelude (createBuffer, configureVU,
// stringRange and its flattenGraph, which keeps each nested list's current buffer to itself), and the
// flat block lists are compared.
//   node tests/graph-check.js <stock mixergraph-dlzlite.js> <patched one> <install/app-mod>
//   node tests/graph-check.js <stock mixergraph.js> <patched one> <install/app-mod>
// Checks (#131, graph-mod/dlzmod-graph.js), on both models' graphs:
// - every block of Mackie's is there, in the same order, on the same buffer, with the same parameters
// - the mod's blocks write only the mod's own buffers; nothing of Mackie's writes them
// - one tap per channel buffer, right after that channel's "dynin" meter, with the dlzmod.rta value
//   the app mod gives that channel's EQ page (DLZMOD_rtaCode); the buffer cleared before the first
//   tap, the analyser after the last; its meters as the VU group dlzmod.rta, with the app's bands
// - Mackie's VU groups as they were
// - #25: band 4 right after every band 3, the same block on the band's own keys, and nothing else on
//   those keys. It changes Mackie's audio path on purpose, so the checks above run without it
// - #60: each headphone's solo by its Hear Solo key, its computer send on the USB pair chosen for it;
//   the checks above see those blocks put back as stock's. What each of the 14 USB slots holds at the
//   end of a cycle, over every way to give the headphones their pairs, sends on and off: the default
//   as without a choice, a pair no send uses silent
// - #18: each mic into the ducking trigger buffer by its key, one AutoDuckSource on that buffer after
//   the mics, every AutoDuck on its strip's key and the settings; the checks above see those blocks
//   put back as stock's
// - #24: every rule of Mackie's on a strip's source rewritten, each giving stock's value for every
//   stock choice (run, over all key values), each strip on any of the 7 sources as the stock strip
//   that has that source, and the global mix-minus flags and the NDI receiver by the source's kind;
//   the checks above see those blocks put back as stock's
// - #61: the robot's comb filter after each mic's voice effect, only in robot mode on the fx mic, its
//   delay, feedback and trim by size, the sizes' values stable and in level; the checks above see it
//   taken out
// - #59: the master's gate is Mackie's commented-out block, in its place; the limiter sits on
//   the master out only, right after the mix is copied there, and does nothing until its keys are set
const fs = require("fs");
const { modText } = require("./mod-parts.js");
const vm = require("vm");
const assert = require("assert");

const [stockFile, patchedFile, appFile] = process.argv.slice(2);
if (!appFile) {
  console.error("usage: node graph-check.js <stock graph> <patched graph> <the app mod's folder>");
  process.exit(2);
}

// the graph file in a fresh stand-in prelude: the flat block list it compiles (when it calls
// compileGraph: what it pushes later never runs) and its VU groups
function run(file) {
  const vus = {};
  let blocks = null;
  const ctx = vm.createContext({ console, print() {}, debug() {} });
  ctx.globalThis = ctx;
  class MixBuffer {
    constructor(name) {
      this.name = "" + name;
      ctx[this.name] = this;
    }
  }
  Object.assign(ctx, {
    MixBuffer,
    createBuffer: (d) => (Array.isArray(d) ? d.map((n) => new MixBuffer(n)) : new MixBuffer(d)),
    stringRange(N, s) {
      const arr = [];
      for (let i = 0; i < N; i++) {
        for (const a of typeof s === "string" ? [s] : s) arr.push(a.replace(/#/g, "" + i));
      }
      return arr;
    },
    configureVU(data) {
      for (const [k, v] of Object.entries(data)) vus[k] = v.map(String);
    },
    keyUsed() {},
    ignoreKeys() {},
    ignoreKey() {},
    compileGraph(graph) {
      if (blocks) throw new Error("compileGraph called twice");
      blocks = flatten(graph);
    },
  });
  const name = (v) => (v instanceof MixBuffer ? "buffer:" + v.name : v);
  function flatten(graph, cur = null, out = []) {
    for (const item of graph) {
      if (item instanceof MixBuffer) cur = item;
      else if (Array.isArray(item)) flatten(item, cur, out);
      else if (item && item.type) {
        const p = {};
        for (const [k, v] of Object.entries(item)) if (k !== "type") p[k] = name(v);
        out.push({ type: item.type, buf: p.buf ? p.buf.replace(/^buffer:/, "") : cur && cur.name, p });
      } else throw new Error("unknown graph entry " + JSON.stringify(item));
    }
    return out;
  }
  vm.runInContext("globalThis.ain = createBuffer(stringRange(32, 'ain#'));"
    + "globalThis.aout = createBuffer(stringRange(32, 'aout#'));"
    + "globalThis.cin = createBuffer(['cin0', 'cin1']); globalThis.cout = createBuffer(['cout0', 'cout1', 'cout2', 'cout3']);", ctx);
  vm.runInContext(fs.readFileSync(file, "utf8"), ctx, { filename: file });
  if (!blocks) throw new Error(file + " never calls compileGraph");
  return { blocks, vus, ctx };
}

const stock = run(stockFile), patched = run(patchedFile);
const usesB4 = (b) => JSON.stringify(b.p).includes(".eq.b4.");
const isB4 = (b) => b.type === "EqBand" && usesB4(b);
const withB4 = patched.blocks;
patched.blocks = withB4.filter((b) => !isB4(b));

let fail = 0;
const check = (ok, what) => {
  console.log((ok ? "ok    " : "FAIL  ") + what);
  if (!ok) fail = 1;
};

// #60 the headphones: solo on each headphone whose Hear Solo (a.N.dlzmodSolo) is on, where stock has
// headphone 1 only, and each headphone's computer send on the USB pair its key names
// (DLZMOD_hpUsbOut), where stock has all on USB 3/4 (usbOuts 2, 3). Only these two expressions change,
// so the blocks are checked and put back as stock's for the checks below
const SOLO = /\(\(@a\.(\d+)\.dlzmodSolo && \(/;
const SEND = /^@a\.(\d+)\.send2usb && !@settings\.rec\.toComputer\? (usbOuts\[DLZMOD_hpUsbOut\((\d+), ([01]), @a\.(\d+)\.dlzmodUsb\)\]) : temp$/;
const usbBlocks = patched.blocks;
const hpSolo = [], hpSend = [];
patched.blocks = patched.blocks.map((b) => {
  const p = Object.assign({}, b.p);
  let m;
  if (b.type === "CopyFrom" && (m = SOLO.exec(p.src || ""))) {
    hpSolo.push(+m[1]);
    p.src = p.src.replace(SOLO, `(((${m[1]} == 0) && (`);
  } else if (b.type === "CopyTo" && (m = SEND.exec(p.dest || ""))) {
    hpSend.push([m[1], m[3], m[5]].every((n) => n === m[1]) ? [+m[1], +m[4]] : [m[0]]);
    p.dest = p.dest.replace(m[2], `usbOuts[${2 + +m[4]}]`);
  } else return b;
  return Object.assign({}, b, { p });
});
const nhp = new Set(stock.blocks.filter((b) => /@a\.\d+\.send2usb/.test(b.p.dest || "")).map((b) => b.p.dest)).size / 2;
const pairs = (n) => [...Array(n).keys()].flatMap((i) => [i, i]);
check(nhp >= 2 && JSON.stringify(hpSolo) === JSON.stringify(pairs(nhp)),
  `headphones: solo on each of the ${nhp} by its Hear Solo, left and right (${hpSolo.join(" ")})`);
check(JSON.stringify(hpSend) === JSON.stringify(pairs(nhp).map((i, k) => [i, k % 2])),
  `headphones: each computer send by its own key, left and right (${hpSend.map(([i, c]) => `${i + 1}${"LR"[c]}`).join(" ")})`);
checkUsbSlots();

// The USB slots as a cycle leaves them: every block that writes them, run in order for one state of the
// keys (a key not given reads as 0). A slot holds the last buffer copied there, "zero" for silence, a
// headphone's mix as "hp<n><L|R>" (both graphs copy it from "temp"; the side by the order of the pair)
function usbSlots(g, blocks, K) {
  const names = vm.runInContext("usbOuts.map((b) => b.name)", g.ctx);
  const val = (expr) => vm.runInContext(`(function (K) { return (${String(expr).replace(/@([A-Za-z_][\w.]*\w)/g, (m, k) => `K(${JSON.stringify(k)})`)}) })`, g.ctx)(
    (k) => (k in K ? K[k] : 0));
  const nameOf = (v) => (/^buffer:/.test(v) ? v.slice(7) : val(v).name);
  const held = names.map(() => "nothing"), seen = {};
  for (const b of blocks) {
    const to = b.type === "Clear" ? b.buf : b.type === "CopyTo" && b.p.dest ? nameOf(b.p.dest) : "";
    const send = /^@a\.(\d+)\.send2usb/.exec(b.p.dest || "");
    const side = send && (seen[send[1]] = (seen[send[1]] || 0) + 1) === 1 ? "L" : "R";
    const at = names.indexOf(to);
    if (at < 0) continue;
    held[at] = b.type === "Clear" ? "zero" : send ? `hp${+send[1] + 1}${side}` : b.p.src ? nameOf(b.p.src) : b.buf;
  }
  return held;
}

function checkUsbSlots() {
  // every way to give n headphones different pairs of the four
  const perms = (n) => (n === 0 ? [[]] : perms(n - 1).flatMap((l) => [0, 1, 2, 3].filter((x) => !l.includes(x)).map((x) => [...l, x])));
  const keys = (on, map, toPc) => Object.assign({ "settings.rec.toComputer": toPc },
    ...on.map((v, i) => ({ [`a.${i}.send2usb`]: v, [`a.${i}.dlzmodUsb`]: map[i] })));
  const sends = [...Array(1 << nhp).keys()].map((m) => [...Array(nhp).keys()].map((i) => (m >> i) & 1));
  const own = [...Array(nhp).keys()];
  const off = usbSlots(stock, stock.blocks, keys(own.map(() => 0), own, 0));
  // 1/2 as stock has them, each pair the mix of the headphone that has it, the rest silent
  const want = (on, map) => off.map((s, slot) => {
    const hp = slot < 2 ? -1 : map.findIndex((p, i) => on[i] && 2 + 2 * p === slot - (slot % 2));
    return hp < 0 ? s : `hp${hp + 1}${"LR"[slot % 2]}`;
  });
  const bad = [];
  let n = 0;
  const same = (got, exp, what) => {
    n++;
    if (JSON.stringify(got) !== JSON.stringify(exp)) bad.push(`${what}: ${got.join(" ")}`);
  };
  check(off.length === 14 && off.slice(2).every((s) => s === "zero"), `headphones: with the sends off USB 3-14 are silent (${off.join(" ")})`);
  for (const on of sends) {
    for (const map of perms(nhp)) same(usbSlots(patched, usbBlocks, keys(on, map, 0)), want(on, map), `sends ${on}, pairs ${map}`);
    // no valid value: the headphone's default pair
    for (const v of [null, undefined, -1, 4, 1.5, "2", NaN]) {
      same(usbSlots(patched, usbBlocks, keys(on, own.map(() => v), 0)), want(on, own), `sends ${on}, every pair ${v}`);
    }
    same(usbSlots(patched, usbBlocks, keys(on, own, 1)), usbSlots(stock, stock.blocks, keys(on, own, 1)), `record to computer, sends ${on}`);
  }
  same(usbSlots(patched, usbBlocks, keys([1, ...own.slice(1).map(() => 0)], own, 0)),
    usbSlots(stock, stock.blocks, keys([1, ...own.slice(1).map(() => 0)], own, 0)), "headphone 1 alone, as stock");
  // control: two sends on one pair, which the server prevents, do lose one
  const lost = usbSlots(patched, usbBlocks, keys(own.map(() => 1), own.map(() => 1), 0));
  check(!lost.includes("hp1L") && lost[4] === `hp${nhp}L`, "headphones: control, two sends on one pair lose one");
  check(bad.length === 0, `headphones: each send on the pair chosen for it, the other channels silent or as stock's (${n} states)`
    + (bad.length ? ": " + bad.slice(0, 3).join("; ") : ""));
}

// #18 ducking: each mic into the trigger buffer (dlzmodDuckKey) by its trigger key, where stock has
// its one AutoDuckSource (mic 1); one AutoDuckSource on that buffer after the last mic, before any
// strip it ducks; every AutoDuck on its strip's key, the depth and the speed (stock's times passed
// as they were). The taps and the AutoDucks are checked and put back as stock's for the checks below
const TAP = /^!@autoDucking \|\| !@dlzmod\.duck\.src\.(\d+)$/;
const DUCK = /^@autoDucking && @dlzmod\.duck\.on\.([ipvs](?:\.\d+)?)(?: && !@dlzmod\.duck\.src\.(\d+))?$/;
const duckTaps = [], ducks = [];
let duckBad = [];
patched.blocks = patched.blocks.map((b, at) => {
  let m;
  if (b.type === "GainWithLinMixTo" && b.p.dest === "buffer:dlzmodDuckKey") {
    m = TAP.exec(b.p.bypass || "");
    if (!m || b.p.src !== "buffer:workBuf" || b.p.gain !== 0 || b.buf !== "workBuf") duckBad.push(JSON.stringify(b));
    const i = m ? +m[1] : -1;
    duckTaps.push({ i, at });
    return { type: "AutoDuckSource", buf: b.buf, p: { enable: `(${i} === 0) && @autoDucking`, threshold: -25 } };
  }
  if (b.type !== "AutoDuck") return b;
  m = DUCK.exec(b.p.enable || "");
  const mic = m && m[1].startsWith("i.");
  const t = mic ? [500, 500, 250] : [1000, 1000, 1000];
  const ok = m && (mic ? m[2] === m[1].slice(2) : m[2] === undefined)
    && b.p.atten === "DLZMOD_duckDepth(@dlzmod.duck.depth)"
    && ["attack", "release", "hold"].every((k, n) => b.p[k] === `DLZMOD_duckTime(@dlzmod.duck.speed, ${n}, ${t[n]})`);
  if (!ok) duckBad.push(JSON.stringify(b));
  ducks.push({ key: m ? m[1] : "?", at });
  const p = mic ? { enable: `(${m[2]} > 0) && @autoDucking`, atten: -15, attack: 500, release: 500, hold: 250 }
    : { enable: "@autoDucking", atten: -15 };
  return Object.assign({}, b, { p });
});
const nmic = stock.blocks.filter((b) => b.type === "AutoDuckSource").length;
check(duckBad.length === 0, "ducking: taps and AutoDucks in the mod's form" + (duckBad.length ? ": " + duckBad.join(" ") : ""));
check(nmic >= 2 && JSON.stringify(duckTaps.map((t) => t.i)) === JSON.stringify([...Array(nmic).keys()]),
  `ducking: each of the ${nmic} mics into the trigger buffer by its own key (${duckTaps.map((t) => t.i).join(" ")})`);
// positions in patched.blocks, as the taps' and the AutoDucks' (band 4 left out); the taps there are
// stock's sources again, so the mod's one is the one on its buffer, and the graph has no other
const duckSrc = patched.blocks.map((b, at) => ({ b, at })).filter((x) => x.b.type === "AutoDuckSource" && x.b.buf === "dlzmodDuckKey");
const lastTap = Math.max(...duckTaps.map((t) => t.at));
const firstStrip = Math.min(...ducks.filter((d) => !d.key.startsWith("i.")).map((d) => d.at));
const duckClear = patched.blocks.findIndex((b) => b.type === "Clear" && b.buf === "dlzmodDuckKey");
check(withB4.filter((b) => b.type === "AutoDuckSource").length === 1 && duckSrc.length === 1 && duckSrc[0].b.p.enable === "@autoDucking"
  && duckSrc[0].b.p.threshold === "DLZMOD_duckThreshold(@dlzmod.duck.threshold)"
  && duckSrc[0].at > lastTap && duckSrc[0].at < firstStrip && duckClear >= 0 && duckClear < Math.min(...duckTaps.map((t) => t.at)),
  "ducking: the trigger buffer cleared before the first tap, its one AutoDuckSource after the last mic, before the other strips");
// every dlzmod.duck key the graph binds is in the server's defaults: a binding with a key not set never
// applies (an AutoDuckSource left at its -200 dB threshold would duck everything all the time)
{
  const srv = modText(require("path").join(__dirname, "..", "install", "server-mod"));
  const fn = /function DLZMOD_duckKeys\(\) \{[\s\S]*?\n\}/.exec(srv);
  const s = vm.createContext({});
  if (fn) vm.runInContext(fn[0], s);
  const defaults = fn ? Object.keys(s.DLZMOD_duckKeys()) : [];
  const bound = new Set();
  for (const b of withB4) for (const v of Object.values(b.p)) for (const m of String(v).matchAll(/@(dlzmod\.duck\.[0-9a-zA-Z._]*[0-9a-zA-Z_])/g)) bound.add(m[1]);
  const missing = [...bound].filter((k) => !defaults.includes(k));
  check(bound.size > 0 && missing.length === 0,
    `ducking: the ${bound.size} keys the graph binds all in the server's defaults` + (missing.length ? ": missing " + missing.join(" ") : ""));
}
const stockDucked = [...Array(nmic).keys()].map((i) => `i.${i}`).concat(
  model0().filter((k) => !k.startsWith("i.")).flatMap((k) => [k, k]));
check(JSON.stringify(ducks.map((d) => d.key)) === JSON.stringify(stockDucked),
  `ducking: every strip's AutoDuck on its own key (${ducks.map((d) => d.key).join(" ")})`);
// the strips with an AutoDuck in stock's graph order, from the meters this graph has (mics, samples,
// players, virtual channels)
function model0() {
  const vus = new Set(stock.blocks.filter((b) => b.type === "MaxMeter").map((b) => b.p.vu));
  const pl = [0, 1, 2].filter((i) => vus.has(`vuPlDynIn${i}`)).map((i) => `p.${i}`);
  const vi = [0, 1].filter((i) => vus.has(`vuViDynIn${i}`)).map((i) => `v.${i}`);
  return ["s", ...pl, ...vi];
}

// #25 band 4: follows each band 3 at once, the same block with b3 -> b4
function checkB4() {
  const twin = (b) => JSON.parse(JSON.stringify(b).replace(/\.eq\.b3\./g, ".eq.b4."));
  const b3s = withB4.filter((b) => b.type === "EqBand" && JSON.stringify(b.p).includes(".eq.b3."));
  const followed = withB4.every((b, i) => {
    if (!b3s.includes(b)) return true;
    try {
      assert.deepStrictEqual(withB4[i + 1], twin(b));
      return true;
    } catch (e) {
      console.log(`      no band 4 after ${JSON.stringify(b)}`);
      return false;
    }
  });
  check(b3s.length > 0 && followed, `band 4: right after each of the ${b3s.length} band 3 blocks, the same block on its own keys`);
  check(withB4.filter(isB4).length === b3s.length, "band 4: no other block of it");
  check(withB4.filter(usesB4).length === b3s.length, "band 4: nothing else reads its keys");
}

// The robot voice: per mic with Mackie's voice effect (one disguise Vocoder each), right after that
// effect's MixWet and before the telephone, a comb filter: a 150 Hz high-pass on the voice, the voice
// into the mod's buffer through a DC filter, a FeedbackDelay there, the voice trimmed, the echo added
// at the same trim and a -6 dB high shelf at 3.5 kHz. Over the keys, only robot mode on the fx mic
// feeds the delay, gives it feedback, runs the two EQ bands and changes the voice;
// the sizes the server sets (pitch 7, 2, -6) pick their delay, feedback and trim; the delay's time
// follows the pitch in and out of robot mode. The sizes' values keep the loop stable and the level in bounds.
// Checked here, then taken out for the checks below
{
  const ROBOT = /@fx\.voice\.mode == 2\b/;
  const isRobot = (b) => ROBOT.test(JSON.stringify(b.p));
  const evalB = (expr, K) => vm.runInContext(`(function (K) { return (${String(expr).replace(/@([A-Za-z_][\w.]*\w)/g, (m, k) => `K(${JSON.stringify(k)})`)}) })`, patched.ctx)((k) => {
    if (!(k in K)) throw new Error("no value for " + k);
    return K[k];
  });
  const sizes = vm.runInContext("DLZMOD_robotSizes()", patched.ctx);
  const trimOf = (fb) => vm.runInContext(`DLZMOD_robotTrim(${fb})`, patched.ctx);
  const db = (x) => 20 * Math.log10(x);
  const sizeBad = [];
  if (JSON.stringify(sizes.map((s) => [s.name, s.pitch])) !== JSON.stringify([["Small", 7], ["Medium", 2], ["Large", -6]])) sizeBad.push("not Small 7, Medium 2, Large -6");
  sizes.forEach((s, n) => {
    const trim = trimOf(s.feedback);
    const ring = (-60 * s.ms) / db(s.feedback);
    const peak = db((2 - s.feedback) / (1 - s.feedback)) + trim;
    const avg = 10 * Math.log10(1 + 1 / (1 - s.feedback ** 2)) + trim;
    if (!(s.ms >= 5 && s.ms <= 15 && (n === 0 || s.ms > sizes[n - 1].ms))) sizeBad.push(`${s.name}: delay ${s.ms} ms`);
    if (!(s.feedback >= 0.6 && s.feedback <= 0.85)) sizeBad.push(`${s.name}: feedback ${s.feedback}`);
    if (!(ring >= 150 && ring <= 210)) sizeBad.push(`${s.name}: ring ${ring.toFixed(0)} ms`);
    if (!(peak <= 8 && avg <= 0 && avg >= -6)) sizeBad.push(`${s.name}: peak ${peak.toFixed(1)} dB, average ${avg.toFixed(1)} dB`);
  });
  check(sizeBad.length === 0, "robot voice: Small, Medium, Large ring higher to lower (5-15 ms), feedback 0.6-0.85, the same ~180 ms ring, the trim keeps the average under the voice and a tone on the ring under +8 dB"
    + (sizeBad.length ? ": " + sizeBad.join("; ") : ""));
  const bySize = { 7: sizes[0], 2: sizes[1], "-6": sizes[2] };
  const mics = stock.blocks.filter((b) => b.type === "Vocoder").map((b) => +/@fx\.ch == (\d+)/.exec(b.p.bypass)[1]);
  // every mix of the keys the robot reads: the fx mic, on or off, the voice mode and the size's pitch
  const combos = [];
  for (const fxch of [-1, 0, 1, 2, 3]) for (const enabled of [0, 1]) for (const mode of [0, 1, 2]) {
    for (const pitch of [7, 2, -6, 0.5, -9, 12, -12]) combos.push({ fxch, enabled, mode, pitch });
  }
  const bad = [];
  for (const i of mics) {
    const at = patched.blocks.findIndex((b) => isRobot(b) && b.p.src === `(@fx.ch == ${i} && @fx.voice.enabled && @fx.voice.mode == 2) ? workBuf : zero`);
    const [hp, dc, fd, gain, mix, shelf] = at < 1 ? [] : patched.blocks.slice(at - 1, at + 5);
    const before = patched.blocks[at - 2], after = patched.blocks[at + 5];
    const eqOk = (b, kind, freq, gainDb) => b.type === "EqBand" && b.buf === "workBuf"
      && Object.keys(b.p).sort().join() === "bypass,freq,gain,kind,q" && b.p.kind === kind && b.p.freq === freq
      && b.p.q === 0.707 && b.p.gain === gainDb;
    const shape = at > 1 && eqOk(hp, 4, 150, 0) && eqOk(shelf, 2, 3500, -6)
      && dc.type === "DCFilter" && dc.buf === "dlzmodRobot"
      && fd.type === "FeedbackDelay" && fd.buf === "dlzmodRobot" && Object.keys(fd.p).sort().join() === "feedback,time"
      && gain.type === "Gain" && gain.buf === "workBuf" && Object.keys(gain.p).join() === "gain"
      && mix.type === "GainWithLinMixTo" && mix.buf === "workBuf" && mix.p.src === "buffer:dlzmodRobot" && mix.p.dest === "buffer:workBuf"
      && Object.keys(mix.p).sort().join() === "dest,gain,src"
      && before.type === "MixWet" && before.p.dest === "buffer:workBuf" && before.p.bypass.includes(`@fx.ch == ${i} && @fx.voice.enabled`)
      && after.type === "CopyTo" && after.buf === "workBuf" && after.p.dest === "buffer:temp"
      && patched.blocks.filter((b) => isRobot(b) && JSON.stringify(b.p).includes(`@fx.ch == ${i} &&`)).length === 6;
    if (!shape) {
      bad.push(`mic ${i}: not the comb filter's six blocks between the voice effect and the telephone`);
      continue;
    }
    for (const { fxch, enabled, mode, pitch } of combos) {
      const K = { "fx.ch": fxch, "fx.voice.enabled": enabled, "fx.voice.mode": mode, "fx.voice.ch.pitch": pitch };
      const on = fxch === i && enabled && mode === 2;
      const s = bySize[pitch];
      const got = [evalB(dc.p.src, K).name, evalB(fd.p.time, K), evalB(fd.p.feedback, K), evalB(gain.p.gain, K), evalB(mix.p.gain, K),
        !!evalB(hp.p.bypass, K), !!evalB(shelf.p.bypass, K)];
      const want = [on ? "workBuf" : "zero", s ? s.ms : got[1], on && s ? s.feedback : on ? got[2] : 0,
        on && s ? trimOf(s.feedback) : on ? got[3] : 0, on && s ? trimOf(s.feedback) : on ? got[4] : -200, !on, !on];
      const sane = got[1] >= 1 && got[1] <= 2000 && got[2] >= 0 && got[2] <= 0.85;
      if (!sane || JSON.stringify(got) !== JSON.stringify(want)) bad.push(`mic ${i}, fx.ch ${fxch}, on ${enabled}, mode ${mode}, pitch ${pitch}: ${JSON.stringify(got)}`);
    }
  }
  check(mics.length >= 2 && bad.length === 0 && withB4.filter(isRobot).length === 6 * mics.length && !stock.blocks.some(isRobot),
    `robot voice: the comb filter on each of the ${mics.length} mics after the voice effect, only in robot mode on the fx mic, delay, feedback and trim by size, high-pass before and high shelf after`
    + (bad.length ? ": " + bad.slice(0, 3).join("; ") : ""));
  patched.blocks = patched.blocks.filter((b) => !isRobot(b));
}

const app = modText(appFile);
const list = (fn) => {
  const m = new RegExp("function " + fn + "\\([^)]*\\) \\{\\s*return (\\[[^\\]]*\\])").exec(app);
  assert.ok(m, fn + " in the app mod");
  return JSON.parse(m[1]);
};
const graphSrc = fs.readFileSync(patchedFile, "utf8");
const gm = /function DLZMOD_rtaFreqs\(\) \{\s*return (\[[^\]]*\])/.exec(graphSrc);
assert.ok(gm, "DLZMOD_rtaFreqs in the graph mod");
const freqs = JSON.parse(gm[1]);
assert.deepStrictEqual(list("DLZMOD_rtaFreqs"), freqs, "the app and the graph have the same bands");

const HELD = { dlzmodHeldMediaL: "mediaPlayer", dlzmodHeldMediaR: "mediaPlayerR", dlzmodHeldNdiL: "ndiL", dlzmodHeldNdiR: "ndiR" };
// the pads' unprocessed copy: as stock's pads buffers while the pads have no source
const PADRAW = { dlzmodPadRawL: "sampleL", dlzmodPadRawR: "sampleR" };
const OWN = new Set(["dlzmodRta", "dlzmodRtaBand", "dlzmodDuckKey", "dlzmodPadSrcL", "dlzmodPadSrcR", ...Object.keys(HELD), ...Object.keys(PADRAW)]);
// a block with a dest writes there (its own buffer is only where it sits), the others their buffer
const writes = (b) => [b.p.dest ? String(b.p.dest).replace(/^buffer:/, "") : b.buf];
// #59: the limiter (its meters and compressor, on the master out) and the master's gate (Mackie's
// own block, commented out in the stock graph) change the master's sound on purpose: checked on
// their own below, not as the mod's buffers
const isLim = (b) => String(b.p.vu || "").startsWith("dlzmodLim");
const isGate = (b) => b.type === "Gate" && b.p.vu === "vuMasterGate";
const ours = (b) => writes(b).some((w) => OWN.has(w)) || String(b.p.vu || "").startsWith("dlzmodRta")
  || isLim(b) || isGate(b);

// #24 the pads' source: right after the pads are copied in, on each side the pads silenced when Keep
// Pads is off (never during a bleep), the source through a DC filter on the mod's own buffer and mixed
// in at the channel's trim, only while s.dlzmodSrc holds one, muted with the censor bleep. The gate and
// the mix are the mod's only blocks that write a buffer of Mackie's: checked here, then taken out
{
  const mixes = [];
  patched.blocks.forEach((b, i) => {
    if (b.type === "GainWithLinMixTo" && /^buffer:dlzmodPadSrc[LR]$/.test(b.p.src)) mixes.push(i);
  });
  const ok = mixes.length === 2 && mixes.every((i, n) => {
    const s = "LR"[n], b = patched.blocks[i], meter = patched.blocks[i - 1], trim = patched.blocks[i - 2], raw = patched.blocks[i + 1];
    const dc = patched.blocks[i - 3], gate = patched.blocks[i - 4], cp = patched.blocks[i - 5];
    const work = n ? "workBufR" : "workBuf";
    return b.p.src === `buffer:dlzmodPadSrc${s}` && b.p.dest === `buffer:${work}` && b.p.gain === 0
      && trim.type === "Gain" && trim.buf === `dlzmodPadSrc${s}` && trim.p.gain === "@s.trim"
      && meter.type === "MaxMeter" && meter.buf === `dlzmodPadSrc${s}` && meter.p.vu === `vuSmpGain${s}`
      && b.p.mute === "@Bleep.sample.mute" && b.p.bypass === "DLZMOD_padSrcId(@s.dlzmodSrc) < 0"
      && dc.type === "DCFilter" && dc.buf === `dlzmodPadSrc${s}` && new RegExp(`^DLZMOD_padSrcIn\\(@s\\.dlzmodSrc, ${n}, @btStatus, [0-3]\\)$`).test(dc.p.src)
      && gate.type === "Gain" && gate.buf === work && gate.p.gain === 0
      && gate.p.mute === "DLZMOD_padsOff(@s.dlzmodSrc, @s.dlzmodPads, @Bleep.sample.mute, @censorBleep)"
      && cp.type === "CopyFrom" && cp.buf === work && cp.p.src === `sample${s}`
      && raw.type === "CopyFrom" && raw.buf === `dlzmodPadRaw${s}` && raw.p.src === `buffer:${work}`;
  });
  check(ok, "sources: the pads' source mixed in right after the pads, each side through its own DC filter, its trim and meter, muted with the bleep; the pads silenced only by Keep Pads; the channel copied for its unprocessed track");
  const tracks = patched.blocks.filter((b) => /^@settings\.rec\.bypassProc \? DLZMOD_padRawBufs\(\)\[[01]\] :/.test(String(b.p.src)));
  check(tracks.length === 2 && ["[0]", "[1]"].every((x) => tracks.some((b) => b.p.src.includes("DLZMOD_padRawBufs()" + x))),
    "sources: the pads' unprocessed track reads the channel with its source (left and right)");
  const off = (m, k, b, t) => vm.runInContext(`DLZMOD_padsOff(${JSON.stringify(m)}, ${k}, ${b}, ${t})`, patched.ctx);
  check([0, 3, 6].every((m) => off(m, 0, 0, 0) && !off(m, 1, 0, 0) && !off(m, 0, 1, 0) && !off(m, 0, 0, 1))
    && [-1, 7, "x"].every((m) => !off(m, 0, 0, 0)),
    "sources: the pads silent only with a source, Keep Pads off and no bleep or censor tone");
  const at = mixes.flatMap((i) => [i, i - 4]);
  patched.blocks = patched.blocks.filter((b, i) => !at.includes(i));
}

// #24 any source on any stereo strip: the rewritten expressions (they call DLZMOD_src) are run, in
// their own graph's context, against stock's over every value of the keys they read (src over its
// strip's stock choices, dlzmodSrc -1: "as src says", the rest 0/1, auxMixMode 0-2); a buffer counts by
// its name, anything else by truth. Then they are put back as stock's for the checks below
{
  const evalIn = (ctx, raw) => {
    const cache = new Map();
    return (expr, K) => {
      let f = cache.get(expr);
      if (!f) {
        const js = expr.replace(/@([A-Za-z_][\w.]*\w)/g, (m, k) => `K(${JSON.stringify(k)})`);
        f = vm.runInContext(`(function (K) { return (${js}) })`, ctx);
        cache.set(expr, f);
      }
      const v = f((k) => {
        if (!(k in K)) throw new Error("no value for " + k);
        return K[k];
      });
      return v && typeof v === "object" && "name" in v ? "buffer:" + (raw ? v.name : HELD[v.name] || PADRAW[v.name] || v.name) : !!v;
    };
  };
  const evS = evalIn(stock.ctx), evP = evalIn(patched.ctx);
  const keysOf = (e) => [...new Set([...String(e).matchAll(/@([A-Za-z_][\w.]*\w)/g)].map((m) => m[1]))];
  const rowLen = (pv, i) => vm.runInContext(`(${pv === "v" ? "virtualInSource" : "playerInSource"})[${i}].length`, stock.ctx);
  const domain = (k) => {
    let m;
    if ((m = /^([pv])\.(\d)\.src$/.exec(k))) return [...Array(rowLen(m[1], +m[2])).keys()];
    if (/\.dlzmodSrc$/.test(k)) return [-1];
    if (/\.auxMixMode$/.test(k)) return [0, 1, 2];
    return [0, 1];
  };
  // every assignment of the keys (fixed ones as given), or 20000 drawn ones when there are more
  function* cases(keys, fixed = {}) {
    keys = keys.filter((k) => !(k in fixed));
    const doms = keys.map(domain);
    const total = doms.reduce((n, d) => n * d.length, 1);
    let seed = 24;
    const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n);
    for (let c = 0; c < Math.min(total, 20000); c++) {
      const K = Object.assign({}, fixed);
      let x = c;
      keys.forEach((k, j) => {
        const d = doms[j];
        K[k] = total > 20000 ? d[rnd(d.length)] : d[x % d.length];
        x = Math.floor(x / d.length);
      });
      yield K;
    }
  }
  const MOD = /DLZMOD_(src|padSrcId|padRawBufs)\(/;
  const evSt = (e, K) => (e === undefined ? false : evS(e, K));   // a mute stock has not: never muted
  // each key of rewritten block r against the stock expression teOf(key) (evaluated with evT), over
  // its cases with the fixed keys: the cases run, and per differing key [key, its first differing case]
  const keyDiffs = (r, teOf, fixed, evT) => {
    let n = 0;
    const bad = [];
    for (const key of r.ks) {
      const te = teOf(key);
      for (const K of cases([...new Set([...keysOf(r.pb.p[key]), ...keysOf(te)])], fixed)) {
        n++;
        if (evP(r.pb.p[key], K) !== evT(te, K)) {
          bad.push([key, K]);
          break;
        }
      }
    }
    return { n, bad };
  };
  const rewritten = [];   // { at, pb, sb, keys: [param names] }
  let srcBad = [], nCases = 0, pi = 0;
  const back = patched.blocks.map((b) => {
    if (ours(b)) return b;
    const sb = stock.blocks[pi++];
    const ks = sb ? Object.keys(b.p).filter((k) => MOD.test(String(b.p[k])) && b.p[k] !== sb.p[k]) : [];
    if (!ks.length) return b;
    for (const k of ks) {
      for (const K of cases([...new Set([...keysOf(b.p[k]), ...keysOf(sb.p[k])])])) {
        nCases++;
        if (evP(b.p[k], K) !== evSt(sb.p[k], K)) {
          srcBad.push(`${b.type} ${k} ${JSON.stringify(K)}: ${evP(b.p[k], K)} / stock ${evSt(sb.p[k], K)}`);
          break;
        }
      }
    }
    rewritten.push({ pb: b, sb, ks });
    const p = Object.assign({}, b.p);
    for (const k of ks) sb.p[k] === undefined ? delete p[k] : (p[k] = sb.p[k]);
    return Object.assign({}, b, { p });
  });
  check(rewritten.length > 0 && srcBad.length === 0,
    `sources: ${rewritten.length} rewritten blocks give stock's value for every stock choice (${nCases} cases)`
    + (srcBad.length ? ": " + srcBad.slice(0, 3).join("; ") : ""));
  const left = stock.blocks.filter((b) => /@[pv]\.\d\.src\b/.test(JSON.stringify(b)) && !rewritten.some((r) => r.sb === b));
  check(left.length === 0, "sources: no rule of Mackie's on a strip's src left" + (left.length ? ": " + JSON.stringify(left[0]) : ""));
  // the strips' own keys are set where Mackie's defaults set src and mixminus (patch.py, players and
  // virtual channels): only strips whose src Mackie's graph reads
  const ownKeys = new Set(patched.blocks.flatMap((b) => [...JSON.stringify(b.p).matchAll(/@([pv]\.\d+)\.dlzmodSrc/g)].map((m) => m[1])));
  const stockSrc = new Set(stock.blocks.flatMap((b) => [...JSON.stringify(b.p).matchAll(/@([pv]\.\d+)\.src\b/g)].map((m) => m[1])));
  check(ownKeys.size > 0 && [...ownKeys].every((k) => stockSrc.has(k)) && [...stockSrc].every((k) => ownKeys.has(k)),
    `sources: the own key on the strips whose src stock reads: ${[...ownKeys].sort().join(" ")}`);

  // the pool: the 7 sources stock offers somewhere, each once; the two line inputs as the first
  // player's and the second's first choice (the app's labels follow that order)
  const pool = vm.runInContext("DLZMOD_srcPool().map((p) => p[0].name)", patched.ctx);
  const strips = vm.runInContext("DLZMOD_srcStrips()", patched.ctx).map(([v, i]) => `${v ? "v" : "p"}.${i}`);
  const offers = [];   // [strip, src, name]
  for (const s of strips) {
    const [pv, i] = s.split(".");
    for (let v = 0; v < rowLen(pv, +i); v++) {
      offers.push([s, v, vm.runInContext(`(${pv === "v" ? "virtualInSource" : "playerInSource"})[${i}][${v}][0].name`, stock.ctx)]);
    }
  }
  const stockNames = [...new Set(offers.map((o) => o[2]))];
  check(pool.length === 7 && new Set(pool).size === 7 && stockNames.length === 7 && stockNames.every((n) => pool.includes(n))
    && pool[0] === offers.find((o) => o[0] === "p.0")[2] && pool[1] === offers.find((o) => o[0] === "p.1")[2],
    `sources: the pool is stock's 7, the line inputs first: ${pool.join(" ")}`);
  const nameIn = (e) => vm.runInContext(e, stock.ctx);
  const kindOf = (n) => [nameIn("usbIn[0][0].name"), nameIn("usbIn[1][0].name")].includes(n) ? "u"
    : n === nameIn("btIn[0].name") ? "b" : n === nameIn("ndiL.name") ? "n" : "";

  // each strip S on each pool source k as the stock strip T that has it (src v): S's blocks against
  // T's stock blocks (the same block with T's keys for S's), T's src = v for both
  const sig = (b, ks, pre) => JSON.stringify({ type: b.type, buf: b.buf,
    p: Object.fromEntries(Object.entries(b.p).filter(([k]) => !ks.includes(k))) }).split(`@${pre}.`).join("@X.");
  let crossBad = [], nCross = 0;
  for (const S of strips) {
    const mine = rewritten.filter((r) => r.ks.every((k) => String(r.pb.p[k]).includes(`@${S}.dlzmodSrc`)
      && !strips.some((o) => o !== S && String(r.pb.p[k]).includes(`@${o}.dlzmodSrc`))));
    for (let k = 0; k < pool.length; k++) {
      const [T, v] = offers.find((o) => o[2] === pool[k]);
      for (const r of mine) {
        const tw = stock.blocks.filter((b) => sig(b, r.ks, T) === sig(r.pb, r.ks, S) && JSON.stringify(b).includes(`@${T}.`));
        if (tw.length !== 1) {
          crossBad.push(`${S} ${r.pb.type}: ${tw.length} stock blocks of ${T} match`);
          continue;
        }
        const d = keyDiffs(r, (key) => String(tw[0].p[key]).split(`@${T}.`).join(`@${S}.`),
          { [`${S}.dlzmodSrc`]: k, [`${S}.src`]: v }, evS);
        nCross += d.n;
        d.bad.forEach(([key, K]) => crossBad.push(`${S} on ${pool[k]} (as ${T} src ${v}) ${r.pb.type} ${key} ${JSON.stringify(K)}`));
      }
    }
  }
  check(crossBad.length === 0, `sources: each of ${strips.join(" ")} on each of the 7 as the stock strip with that source (${nCross} cases)`
    + (crossBad.length ? ": " + crossBad.slice(0, 3).join("; ") : ""));

  // the pads' sends: on a remote source as the stock strip with it, on a local one as stock's pads
  const padBlocks = rewritten.filter((r) => r.ks.every((k) => String(r.pb.p[k]).includes("@s.dlzmodSrc")
    && !strips.some((o) => String(r.pb.p[k]).includes(`@${o}.dlzmodSrc`))));
  let padsBad = [], nPads = 0;
  for (let k = 0; k < pool.length; k++) {
    const remote = kindOf(pool[k]) !== "";
    const [T, v] = offers.find((o) => o[2] === pool[k]);
    for (const r of padBlocks) {
      const tw = remote ? stock.blocks.filter((b) => sig(b, r.ks, T) === sig(r.pb, r.ks, "s") && JSON.stringify(b).includes(`@${T}.`)) : [r.sb];
      if (tw.length !== 1) {
        padsBad.push(`${r.pb.type} ${r.pb.p.dest}: ${tw.length} stock blocks of ${T} match`);
        continue;
      }
      const d = keyDiffs(r, (key) => (remote ? String(tw[0].p[key]).split(`@${T}.`).join("@s.") : tw[0].p[key]),
        { "s.dlzmodSrc": k, "s.src": v }, evSt);
      nPads += d.n;
      d.bad.forEach(([key, K]) => padsBad.push(`pads on ${pool[k]} ${r.pb.type} ${r.pb.p.dest} ${key} ${JSON.stringify(K)}`));
    }
  }
  check(padBlocks.length > 0 && padsBad.length === 0,
    `sources: the pads' ${padBlocks.length} sends on each of the 7: as the stock strip with a remote one, as stock's pads with a local one (${nPads} cases)`
    + (padsBad.length ? ": " + padsBad.slice(0, 3).join("; ") : ""));

  // the media player and NDI: a strip's input read before their block (in the whole graph) reads the
  // copy of the cycle before, one read after it the buffer itself; the copies made after both blocks
  {
    const evRaw = evalIn(patched.ctx, true);
    const at = (type) => withB4.findIndex((b) => b.type === type);
    const writer = { mediaPlayer: at("StereoPlayer"), ndiL: at("NDIInputStereo") };
    const held = { mediaPlayer: ["dlzmodHeldMediaL", "dlzmodHeldMediaR"], ndiL: ["dlzmodHeldNdiL", "dlzmodHeldNdiR"] };
    const live = { mediaPlayer: ["mediaPlayer", "mediaPlayerR"], ndiL: ["ndiL", "ndiR"] };
    const bad = [];
    let readers = 0, early = 0;
    withB4.forEach((b, i) => {
      if (b.type !== "DCFilter" || !/DLZMOD_(srcBuf|padSrcIn)\(/.test(String(b.p.src))) return;
      readers++;
      const side = +/,\s*([01]),\s*@btStatus/.exec(b.p.src)[1];
      for (const src of ["mediaPlayer", "ndiL"]) {
        const k = pool.indexOf(src);
        const K = {};
        for (const key of keysOf(b.p.src)) K[key] = /dlzmodSrc$/.test(key) ? k : /\.src$/.test(key) ? 0 : 1;
        const want = (i < writer[src] ? held : live)[src][side];
        if (i < writer[src]) early++;
        const got = evRaw(b.p.src, K);
        if (got !== "buffer:" + want) bad.push(`${b.buf} at ${i} on ${src}: ${got}, not ${want}`);
      }
    });
    const copies = withB4.map((b, i) => ({ b, i })).filter((x) => x.b.type === "CopyFrom" && x.b.buf in HELD);
    const copiesOk = copies.length === 4 && copies.every((x) => x.i > Math.max(writer.mediaPlayer, writer.ndiL)
      && x.b.p.src === "buffer:" + HELD[x.b.buf]);
    check(readers > 0 && bad.length === 0 && copiesOk,
      `sources: the media player and NDI read live after their block, as last cycle's copy before it (${readers} inputs, ${early} reads of a copy)`
      + (bad.length ? ": " + bad.slice(0, 3).join("; ") : "") + (copiesOk ? "" : "; the copies: " + JSON.stringify(copies.map((x) => [x.i, x.b]))));
  }

  // the global flags: one strip on source k with its mix-minus on, the rest on src 0 without
  const flag = (name) => vm.runInContext(name, patched.ctx);
  let flagBad = [];
  // the pads ("s") with a source of their own and their mix-minus as well
  for (const S of strips.concat("s")) {
    for (let k = 0; k < pool.length; k++) {
      const K = { "s.dlzmodSrc": S === "s" ? k : -1, "s.mixminus": S === "s" ? 1 : 0 };
      for (const o of strips) Object.assign(K, { [`${o}.src`]: 0, [`${o}.dlzmodSrc`]: o === S ? k : -1, [`${o}.mixminus`]: o === S ? 1 : 0 });
      const kind = kindOf(pool[k]);
      const got = ["btMixMinus", "usbMixMinus", "ndiMixMinus"].map((n) => evP(flag(n), K)).concat(
        evP(patched.blocks.find((b) => b.type === "NDIInputStereo").p.enable, K));
      const want = [kind === "b", kind === "u", kind === "n", kind === "n"];
      if (JSON.stringify(got) !== JSON.stringify(want)) flagBad.push(`${S} on ${pool[k]}: ${got} / ${want}`);
    }
  }
  check(flagBad.length === 0, "sources: the Bluetooth, USB and NDI mix-minus and the NDI receiver by the kind of source (the pads' source too)"
    + (flagBad.length ? ": " + flagBad.slice(0, 3).join("; ") : ""));
  // the pads' source buffer: each pool source, Bluetooth silent while nothing is connected, none = silence
  const padIn = (mod, side, bt) => vm.runInContext(`DLZMOD_padSrcIn(${JSON.stringify(mod)}, ${side}, ${bt}).name`, patched.ctx);
  const sides = vm.runInContext("DLZMOD_srcPool().map((p) => [p[0].name, p[1].name])", patched.ctx);
  const padBad = [];
  for (let k = 0; k < pool.length; k++) {
    for (const side of [0, 1]) {
      const want = kindOf(pool[k]) === "b" ? "zero" : sides[k][side];
      if (padIn(k, side, 1) !== sides[k][side] || padIn(k, side, 0) !== want) padBad.push(`${k}/${side}`);
    }
  }
  for (const none of [-1, 7, "x"]) if (padIn(none, 0, 1) !== "zero") padBad.push("none " + none);
  check(padBad.length === 0, "sources: the pads' source buffer, each of the 7 on both sides, silence without one" + (padBad.length ? ": " + padBad : ""));
  patched.blocks = back;
}
// Mackie's blocks: the patched list without ours is the stock list
const theirs = patched.blocks.filter((b) => !ours(b));
check(theirs.length === stock.blocks.length, `graph: Mackie's ${stock.blocks.length} blocks all there (${theirs.length})`);
let same = theirs.length === stock.blocks.length;
for (let i = 0; same && i < theirs.length; i++) {
  try {
    assert.deepStrictEqual(theirs[i], stock.blocks[i]);
  } catch (e) {
    same = false;
    console.log(`      first difference at Mackie's block ${i}: ${JSON.stringify(stock.blocks[i])} / ${JSON.stringify(theirs[i])}`);
  }
}
check(same, "graph: Mackie's blocks unchanged, in the same order, on the same buffers");
check(stock.blocks.every((b) => !writes(b).some((w) => OWN.has(w))), "graph: nothing of Mackie's writes the mod's buffers");
const mine = patched.blocks.filter((b) => ours(b) && !isLim(b) && !isGate(b));
check(mine.every((b) => writes(b).every((w) => OWN.has(w))), `graph: the mod's ${mine.length} blocks write only its own buffers`);

// #59 the master's gate: one, Mackie's block as it is commented out, between the master's EQ meter
// (vuMasterDynIn) and its compressor, on both sides
const at = (pred) => patched.blocks.findIndex(pred);
const gates = patched.blocks.filter(isGate), gi = at(isGate);
const g = gates[0];
// its neighbours among Mackie's blocks (the EQ spectrum's master tap sits right after that meter)
const prev = patched.blocks.slice(0, gi).filter((b) => !ours(b)).pop();
const next = patched.blocks.slice(gi + 1).find((b) => !ours(b));
check(gates.length === 1 && g.buf === "masterL" && g.p.right === "buffer:masterR"
  && ["bypass", "thresh", "depth", "attack", "hold", "release"].every((k) => g.p[k] === `@m.gate.${k}`)
  && prev && prev.type === "MaxMeter" && prev.p.vu === "vuMasterDynIn"
  && next && next.type === "EconomyCompressor" && next.p.vu === "vuMasterComp",
"master gate: Mackie's block, m.gate.* keys, after the master's EQ, before its compressor, stereo");

// #59 the limiter: in-meters, the compressor, out-meters on the master out (the XS's aout16/aout20,
// the full-size's cout0/cout1: the buffers Mackie copies masterL and masterR into), right after that
// copy; ratio 20 only once both keys have a value, attack 1 ms
const lim = patched.blocks.filter(isLim), li = at(isLim);
const comp = lim.find((b) => b.type === "Compressor");
const copyL = patched.blocks[li - 2] || {}, copyR = patched.blocks[li - 1] || {};
const outL = copyL.buf, outR = copyR.buf;
check(copyL.type === "CopyFrom" && copyL.p.src === "buffer:masterL"
  && copyR.type === "CopyFrom" && copyR.p.src === "buffer:masterR" && outL && outR && outL !== outR
  && lim.length === 5 && lim.every((b) => b.buf === outL || b.buf === outR)
  && lim.map((b) => b.p.vu).join() === "dlzmodLimIn,dlzmodLimIn,dlzmodLimGr,dlzmodLimOut,dlzmodLimOut"
  && patched.blocks.slice(li, li + 5).every(isLim),
`limiter: meters and compressor on the master out only (${outL}/${outR}), right after the mix is copied there`);
check(comp && comp.buf === outL && comp.p.right === `buffer:${outR}` && comp.p.attack === 1 && comp.p.knee === 0
  && comp.p.bypass === "@dlzmod.lim.bypass" && comp.p.thresh === "@dlzmod.lim.thresh"
  && comp.p.release === "@dlzmod.lim.release"
  && comp.p.ratio === "(@dlzmod.lim.bypass || @dlzmod.lim.thresh > 0) ? 1 : 20",
"limiter: stereo linked, 1 ms attack, ratio 20 needs both keys (else the block's own ratio 1)");
// the ratio expression itself, as dspserver evaluates it once both keys have a value
const ratioOf = (bypass, thresh) => vm.runInNewContext(String(comp && comp.p.ratio)
  .replace(/@dlzmod\.lim\.bypass/g, String(bypass)).replace(/@dlzmod\.lim\.thresh/g, String(thresh)));
check(comp && ratioOf(0, -1) === 20 && ratioOf(1, -1) === 1 && ratioOf(0, 3) === 1 && ratioOf(0, 0) === 20,
  "limiter: ratio 20 when on with a ceiling at or below 0 dB, else 1");
const keys = /function DLZMOD_keys\(\) \{\s*return (\{[^}]*\});/.exec(app);
const defaults = keys && JSON.parse(keys[1]);
check(!!defaults && defaults["dlzmod.lim.bypass"] === 1 && defaults["dlzmod.lim.thresh"] === -1
  && typeof defaults["dlzmod.lim.release"] === "number",
"limiter: the app mod's defaults have every key it binds (off, ceiling -1 dB, a release)");
check(JSON.stringify(patched.vus["dlzmod.lim"]) === JSON.stringify(["dlzmodLimIn", "dlzmodLimGr", "dlzmodLimOut"]),
  "VU group dlzmod.lim: in, gain reduction, out");

// the taps: after which meter, and the channel's code as the app's EQ page has it
const codes = list("DLZMOD_rtaCode");   // the app's list, index + 1 = the code, for both models
const meterOf = { "i.0.": "vuInDynIn0", "i.1.": "vuInDynIn1", "i.2.": "vuInDynIn2", "i.3.": "vuInDynIn3",
  "p.0.": "vuPlDynIn0", "p.1.": "vuPlDynIn1", "p.2.": "vuPlDynIn2",
  "v.0.": "vuViDynIn0", "v.1.": "vuViDynIn1", "s.": "vuSmpDynIn", "m.": "vuMasterDynIn" };
check(codes.length === 11 && codes.every((p) => meterOf[p]), "app: the 11 channels with an EQ page on either model: " + codes.join(" "));
// this model's: those whose meter this graph has, which must be every "dynin" meter it has
const stockMeters = new Set(stock.blocks.filter((b) => b.type === "MaxMeter").map((b) => b.p.vu));
const prefixes = codes.filter((p) => stockMeters.has(meterOf[p]));
const unknown = [...stockMeters].filter((m) => /DynIn/.test(m) && !prefixes.some((p) => meterOf[p] === m));
const model = stockMeters.has("vuViDynIn0")
  ? ["XS", ["i.0.", "i.1.", "p.0.", "p.1.", "v.0.", "v.1.", "s.", "m."]]
  : ["full-size", ["i.0.", "i.1.", "p.0.", "p.1.", "s.", "m.", "i.2.", "i.3.", "p.2."]];
check(unknown.length === 0 && JSON.stringify(prefixes) === JSON.stringify(model[1]),
  `${model[0]}: ${prefixes.length} channels with a meter after the EQ: ${prefixes.join(" ")}${unknown.length ? "; none for " + unknown : ""}`);
const taps = [];
patched.blocks.forEach((b, i) => {
  if (b.p.dest !== "buffer:dlzmodRta") return;
  let j = i - 1;
  while (j >= 0 && patched.blocks[j].p.dest === "buffer:dlzmodRta") j--;
  taps.push({ i, b, after: patched.blocks[j] });
});
for (const p of prefixes) {
  const code = codes.indexOf(p) + 1;
  const t = taps.filter((x) => x.b.p.bypass === `@dlzmod.rta != ${code}`);
  const stereo = !p.startsWith("i.");
  const okTap = t.length === (stereo ? 2 : 1) && t.every((x) => x.b.type === "GainWithLinMixTo"
    && x.after && x.after.type === "MaxMeter" && x.after.p.vu === meterOf[p]
    && x.b.p.gain === (stereo ? -6 : 0)
    && (stereo ? new Set(t.map((y) => y.b.p.src)).size === 2 : true));
  check(okTap, `tap ${p} (dlzmod.rta ${code}): after ${meterOf[p]}, ${stereo ? "both sides at -6 dB" : "0 dB"}`
    + (okTap ? "" : `: ${JSON.stringify(t.map((x) => [x.b, x.after && x.after.p.vu]))}`));
  const metered = new Set(stock.blocks.filter((b) => b.type === "MaxMeter" && b.p.vu === meterOf[p]).map((b) => "buffer:" + b.buf));
  check(t.length === metered.size && t.every((x) => metered.has(x.b.p.src)), `tap ${p}: reads the buffer(s) that meter reads`);
}
const wantTaps = prefixes.reduce((n, p) => n + (p.startsWith("i.") ? 1 : 2), 0);
check(taps.length === wantTaps, `taps: ${wantTaps} (${taps.length}), none for a channel this model has not`);
const clear = patched.blocks.findIndex((b) => b.type === "Clear" && b.buf === "dlzmodRta");
check(clear >= 0 && clear < Math.min(...taps.map((t) => t.i)), "the mod's buffer cleared before the first tap");

// the analyser: per band a copy, a high-pass a quarter octave below, a low-pass a quarter octave above
// (at most 20 kHz, EqBand's top) and a meter, after the last tap, at the end
const an = patched.blocks.filter((b) => b.buf === "dlzmodRtaBand");
const firstAn = patched.blocks.findIndex((b) => b.buf === "dlzmodRtaBand");
check(firstAn > Math.max(...taps.map((t) => t.i)) && firstAn === patched.blocks.length - an.length,
  "analyser: after the last tap, at the end of the graph");
const near = (a, b) => Math.abs(a - b) < 1e-6;
const bandsOk = an.length === 4 * freqs.length && freqs.every((f, k) => {
  const [c, hp, lp, m] = an.slice(4 * k, 4 * k + 4);
  return c.type === "CopyFrom" && c.p.src === "buffer:dlzmodRta" && hp.type === "EqBand" && hp.p.kind === 4
    && near(hp.p.freq, f / 2 ** 0.25) && lp.type === "EqBand" && lp.p.kind === 3 && near(lp.p.freq, Math.min(20000, f * 2 ** 0.25))
    && m.type === "MaxMeter" && m.p.vu === "dlzmodRta" + k;
});
check(bandsOk, `analyser: ${freqs.length} bands (copy, high-pass, low-pass, meter): ${freqs.join(" ")} Hz`);
const vuOk = JSON.stringify(patched.vus["dlzmod.rta"]) === JSON.stringify(freqs.map((f, k) => "dlzmodRta" + k));
check(vuOk, "VU group dlzmod.rta: one meter per band");
check(JSON.stringify(patched.vus["smp.gain"]) === JSON.stringify(["vuSmpGainL", "vuSmpGainR"]) && !stock.vus["smp.gain"],
  "VU group smp.gain: the pads' source after its trim (#24; stock's pads have none)");
const rest = Object.assign({}, patched.vus);
delete rest["dlzmod.rta"];
delete rest["smp.gain"];
delete rest["dlzmod.lim"];
check(JSON.stringify(rest) === JSON.stringify(stock.vus), `Mackie's ${Object.keys(stock.vus).length} VU groups as they were`);

checkB4();

process.exit(fail);
