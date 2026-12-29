// Stopping the active pads (stock's STOP_ACTIVE_PADS, OSC's /pads/stop) with channels muted
// (tests/patches.sh runs it with the dump's node): Mackie's own code for a mute by hand, a mute pad and
// the stop, cut out of server.js.
//   node tests/pads-stop-check.js <server.js>
// Checks, per model: a channel muted by hand stays muted and one press unmutes it; one that only a
// latched mute pad muted comes on, unlocked; one muted both ways stays muted, unlocked.
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const serverFile = process.argv[2];
if (!serverFile) {
  console.error("usage: node pads-stop-check.js <server.js>");
  process.exit(2);
}
const src = fs.readFileSync(serverFile, "utf8");
const cut = (from, to) => {
  const a = src.indexOf(from), b = src.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `not found: ${from}`);
  return src.slice(a, b);
};
const stop = cut("for(let e=0;e<It.length;e++){", "}()},async SAMPLE_PREVIEW_START");
const pad = cut("if(o||!o&&1==e.val)if(a in Wt)", "break;case Xe.LOCALS:");
// Mackie's test stands after a comma inside another if: the if is put back
const hand = "if(" + cut("/^(i|p)[.].[.]mute/.test(a)){let e=", "if(\"m.solo\"");

const MODELS = {
  xs: ["i.0", "i.1", "p.0", "p.1", "s", "v.0", "v.1", "m"],
  full: ["i.0", "i.1", "i.2", "i.3", "p.0", "p.1", "p.2", "s", "m"],
};
const PAD = "B.0.0.";

// a mixer with nothing muted: the muted-by-hand digits (Wt.buttons) and the mutes' count (Ht)
function mixer(gt) {
  const data = {};
  const c = vm.createContext({ gt, data, console });
  vm.runInContext(`var It=[],Ft="",Ut="",Bt="",Mt="",qt="",Kt="",zt={},$t={},Wt={buttons:""},Ht={},t={};
    var Ke={STOP:0,PAUSE:1};
    function DLZMOD_linkPadMute(sources){return sources} // the mod's hook in the pad's mute: no pair linked
    globalThis.getDataKey=(k)=>data[k];globalThis.setDataKey=(k,v)=>{data[k]=v};
    function pressPad(a,val){const e={val},o=0;${pad}}
    function pressMute(key){for(const a of [key]){${hand}}}
    function stopPads(){${stop}}`, c);
  data[PAD + "ctrl.mute.sources"] = "";
  return { c, data, muted: (ch) => !!data[ch + ".mute"], locked: (ch) => !!data[ch + ".lock"] };
}

// sources: the pad's channels as their digits, the first channel 1
const latch = (m, sources) => {
  m.data[PAD + "ctrl.mute.sources"] = sources;
  m.c.pressPad(PAD, 1);
  m.c.pressPad(PAD, 0);
};

const CASES = [
  ["muted by hand: still muted after the stop, one press unmutes", (m, chs) => {
    for (const ch of chs) m.c.pressMute(ch + ".mute");
    m.c.stopPads();
    for (const ch of chs) assert.ok(m.muted(ch) && !m.locked(ch), ch + " after the stop");
    for (const ch of chs) m.c.pressMute(ch + ".mute");
    for (const ch of chs) assert.ok(!m.muted(ch), ch + " after the press");
  }],
  ["muted by a latched pad only: unmuted and unlocked", (m, chs, digits) => {
    latch(m, digits);
    for (const ch of chs) assert.ok(m.muted(ch) && m.locked(ch), ch + " under the pad");
    m.c.stopPads();
    for (const ch of chs) assert.ok(!m.muted(ch) && !m.locked(ch), ch + " after the stop");
    m.c.pressMute(chs[0] + ".mute");
    assert.ok(m.muted(chs[0]), "a press mutes again");
  }],
  ["muted by hand and by a pad: still muted, unlocked", (m, chs, digits) => {
    for (const ch of chs) m.c.pressMute(ch + ".mute");
    latch(m, digits);
    m.c.stopPads();
    for (const ch of chs) assert.ok(m.muted(ch) && !m.locked(ch), ch + " after the stop");
    for (const ch of chs) m.c.pressMute(ch + ".mute");
    for (const ch of chs) assert.ok(!m.muted(ch), ch + " after the press");
  }],
];

let failed = 0;
for (const [model, gt] of Object.entries(MODELS)) {
  // the channels a press by hand counts (mics and players)
  const chs = gt.filter((ch) => /^[ip]\./.test(ch));
  const digits = chs.map((ch) => gt.indexOf(ch) + 1).join("");
  CASES.forEach(([name, run], i) => {
    try {
      run(mixer(gt), chs, digits);
      console.log(`ok ${model}: case ${i + 1}, ${name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${model}: case ${i + 1}, ${name}: ${e.message}`);
    }
  });
}
process.exit(failed ? 1 : 0);
