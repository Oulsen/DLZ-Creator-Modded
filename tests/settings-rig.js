// tests/settings.sh's steps: Load Settings and the start after it (DLZMOD_settingsLoad,
// DLZMOD_settingsStart, #384), the server mod loaded as server.js has it, on real file systems. The names
// and the time zone are left out: their setters would change this computer's.
// Usage (the dump's node): node settings-rig.js <install/server-mod> make <file.tar>
//                          node settings-rig.js <install/server-mod> load <DLZDATA> <system folder>
//                          node settings-rig.js <install/server-mod> start <system folder>
const fs = require("fs");
const vm = require("vm");
const { modText, rigRequire } = require("./mod-parts.js");
const [src, step, a, b] = process.argv.slice(2);
const ctx = vm.createContext({ require: rigRequire(), process, Buffer, setTimeout, clearTimeout, setInterval, clearInterval, console });
vm.runInContext(modText(src), ctx);
ctx.getDataKey = () => undefined;
ctx.DLZMOD_settingsNames = async () => {};
const paths = (sys) => ({ state: sys + "/srv/srv_data.json", presets: sys + "/srv/presets", stage: sys + "/lib/dlzmod-settings",
  boot: sys + "/../boot_id", mod: sys + "/lib/dlzmod-update" });

// the settings file: 3 pad sounds of 4 MB and 300 presets, all saying "new"
function make(out) {
  const parts = [];
  const add = (name, buf) => parts.push(ctx.DLZMOD_tarHeader(name, buf.length, 0), buf, Buffer.alloc((512 - buf.length % 512) % 512));
  const json = (name, v) => add(name, Buffer.from(JSON.stringify(v)));
  json("dlzmod-settings.json", { format: 1, mod: "test", model: "xs", made: "2026-12-22T10:00" });
  json("state.json", { who: "new", lock: "file", "B.0.0.file": "dlzmod-pad:p0.wav", "B.0.1.file": "dlzmod-pad:p1.wav", "B.0.2.file": "dlzmod-pad:p2.wav" });
  for (let i = 0; i < 300; i++) json("presets/snaps/s" + i + ".json", { who: "new", fill: "x".repeat(4000) });
  for (let i = 0; i < 3; i++) add("pads/p" + i + ".wav", Buffer.alloc(4 << 20, i + 1));
  fs.writeFileSync(out, Buffer.concat(parts.concat(Buffer.alloc(1024))));
}

async function load(root, sys) {
  ctx.DLZMOD_settingsState.pending = { id: "x" };
  const send = Object.assign((m) => console.log("result " + JSON.stringify(m.data)), { dlzmodLocal: true });
  await ctx.DLZMOD_settingsLoad({ id: "x", load: true }, send, () => root, { paths: paths(sys), model: "xs" });
  // the read-only remount ~10 s later (DLZMOD_roLater) is tests/upload.sh's
  process.exit();
}

async function start(sys) {
  const t = Date.now();
  console.log("start " + await ctx.DLZMOD_settingsStart(paths(sys)) + " " + (Date.now() - t) + " ms");
}

({ make: () => make(a), load: () => load(a, b), start: () => start(a) })[step]();
