// Settings files saved by released versions still load: each file in tests/fixtures/settings-files/,
// made by its own version's code (tests/settings-file-make.js), goes through the current upload and
// Load on the screen
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { ctx, test, upMedia, recRes, plain, local, tick, ls, tmpDir, INSTALL, HOSTS_XS, modText } = require("./harness");

const REPO = path.join(INSTALL, "..");
const FILES = path.join(REPO, "tests", "fixtures", "settings-files");
const MADE = /^(v\d+\.\d+\.\d+)-(xs|full)\.tar$/;
const FIRST = "v0.9.0";   // the first version with Download Settings
const found = fs.readdirSync(FILES).sort();
const files = found.filter((n) => MADE.test(n));

// the state keys of a file that stay the mixer's own or are dropped: the session's, and one no version has
const LEFT = ["dlzmod.notAKey", "dlzmod.rta", "dlzmod.sleep", "dlzmod.updateSeen"];
const GOING_ON = ["bank.temp", "i.0.mix", "recState"];
const KINDS = ["ch", "comp", "del", "ds", "eq", "gate", "rev", "snaps"];

// the mixer that loads: the mod's keys as this code declares them (a key renamed or retyped here shows
// as one no old file can set), and Mackie's, all other than what the files hold
function mixerNow() {
  const src = modText(path.join(INSTALL, "app-mod"));
  const keys = vm.runInNewContext("(" + /^function DLZMOD_keys\(\) \{[\s\S]*?^\}/m.exec(src)[0] + ")()");
  const linked = {};
  ctx.DLZMOD_linkDefaults(linked);
  return Object.assign({}, plain(keys), plain(ctx.DLZMOD_duckKeys()), linked, {
    lock: "1111", version: "current", "i.0.name": "Mic 1", "i.1.name": "Mic 2", "i.0.gain": 0, "i.0.mute": 0,
    "i.0.phantom": 1, "i.0.colorhex": "#ffffff", "i.0.mix": 0.2, bank: 1, "bank.temp": -1, recState: 1,
    "settings.rec.autoDucking": 0, "settings.rec.onetap": 0, "B.0.0.file": "", "B.0.0.name": "Pad 1", "B.0.0.ok": 0,
    "B.0.0.state": 0, "B.0.0.mode": 1 });
}

// a tar's entries, [name, data], and back; both with the mod's own header code
function entries(tar) {
  const out = [];
  for (let pos = 0; ;) {
    const e = ctx.DLZMOD_settingsHeader(tar.subarray(pos, pos + 512));
    if (!e) return out;
    out.push([e.name, tar.subarray(pos + 512, pos + 512 + e.size)]);
    pos += 512 + Math.ceil(e.size / 512) * 512;
  }
}
function tarOf(list) {
  const parts = [];
  for (const [name, data] of list) {
    parts.push(ctx.DLZMOD_tarHeader(name, data.length, 0), data, Buffer.alloc((512 - data.length % 512) % 512));
  }
  return Buffer.concat(parts.concat(Buffer.alloc(1024)));
}
const jsonOf = (list, name) => JSON.parse(list.find((e) => e[0] === name)[1].toString("utf8"));
// the file with one of its JSON entries changed
const changed = (tar, name, o) => tarOf(entries(tar).map((e) => [e[0],
  e[0] === name ? Buffer.from(JSON.stringify(Object.assign(JSON.parse(e[1]), o))) : e[1]]));

// Load Settings' upload, as a browser on the network sends it: {status, body, asked: what the screen got}
async function upload(up, tar, model) {
  const req = require("stream").Readable.from([tar], { objectMode: false });
  Object.assign(req, { socket: { remoteAddress: "192.168.1.50" }, method: "POST",
    headers: { host: "192.168.1.20", origin: "http://192.168.1.20", "content-length": String(tar.length) } });
  const asked = [];
  ctx.DLZMOD_noteState.screen = local((m) => asked.push(plain(m)));
  const res = recRes();
  ctx.DLZMOD_settingsUpload(up.root, req, res, { mounts: up.mounts, model: model });
  await res.done;
  while (ctx.DLZMOD_updateWrite.running) await tick(5);
  return { status: res.status, body: res.body, asked: asked };
}

// the mixer's own places for the names, in a folder of its own
function namePaths(model) {
  const dir = tmpDir("oldnames");
  const at = (f) => path.join(dir, f);
  fs.writeFileSync(at("hosts"), model === "xs" ? HOSTS_XS : HOSTS_XS.replace(/-xs/g, ""));
  if (model === "xs") fs.writeFileSync(at("dlzlite"), "");
  fs.mkdirSync(at("zoneinfo/Europe"), { recursive: true });
  fs.writeFileSync(at("zoneinfo/Europe/Amsterdam"), "TZif");
  const host = "mackie-dlz-creator" + (model === "xs" ? "-xs" : "");
  return { at: at, o: { host: ctx.DLZMOD_hostPaths({ hostsFile: at("hosts"), liteFile: at("dlzlite"), hostname: () => host }),
    bt: { name: at("bt-name"), ask: at("bt-name-new"), marker: at("bt-marker"), lite: at("dlzlite") },
    tz: { zoneinfo: at("zoneinfo"), localtime: at("localtime"), timezone: at("timezone") } } };
}

// Load on the screen for the uploaded file: what the mixer has afterwards
async function load(up, id, model) {
  const dir = tmpDir("oldload");
  const p = { state: path.join(dir, "srv_data.json"), presets: path.join(dir, "presets"),
    stage: path.join(dir, "stage"), boot: path.join(dir, "boot_id") };
  fs.writeFileSync(p.boot, "boot-1\n");
  const data = mixerNow();
  const set = (k, v) => {
    data[k] = v;
    // dspserver answers a pad's new sound with its title
    if (/^B\..*\.file$/.test(k) && v) setTimeout(() => (data[k.slice(0, -4) + "title"] = "T"), 5);
  };
  const names = namePaths(model);
  const ran = [], sent = [], logged = [];
  const real = { lite: ctx.isDLZLite, link: ctx.DLZMOD_tzLink, log: ctx.console.log };
  ctx.isDLZLite = model === "xs";
  ctx.DLZMOD_tzLink = () => {};   // a link needs a right this PC may not give
  ctx.console.log = (...a) => logged.push(a.join(" "));
  try {
    await ctx.DLZMOD_settingsLoad({ id: id, load: true }, local((m) => sent.push(plain(m))), () => up.root,
      { paths: p, model: model, set: set, mounts: up.mounts, names: names.o,
        run: async (...a) => (ran.push(a.slice(0, 2)), { ok: true, out: "", err: "" }),
        live: { state: () => data, seed: () => {}, pad: () => {}, save: async () => true } });
  } finally {
    ctx.isDLZLite = real.lite;
    ctx.DLZMOD_tzLink = real.link;
    ctx.console.log = real.log;
    clearTimeout(ctx.DLZMOD_media().timer);
  }
  const result = sent.find((m) => m.cmd === "DLZMOD_SETTINGS_RESULT");
  return { data: data, p: p, names: names, ran: plain(ran), logged: logged, result: result && result.data };
}

// what the file itself holds: nothing of this mixer's own secrets or connections
function carriesNoSecret(tar) {
  const list = entries(tar);
  for (const [name] of list) assert.ok(ctx.DLZMOD_settingsEntryKind(name), "an entry that is no part of a settings file: " + name);
  assert.deepStrictEqual(Object.keys(jsonOf(list, "system.json")).sort(), ["btName", "mixerName", "timezone"]);
  const state = jsonOf(list, "state.json");
  assert.deepStrictEqual(Object.keys(state).filter((k) => /^(lock|version)$|wifi|ssid|psk|passw|pair|remote|token|ssh/i.test(k)),
    [], "keys that must not travel");
  assert.ok(!tar.includes("7351"), "the lock PIN of the mixer that saved it");
}

// every value of the file is on the mixer now, but for the ones that stay its own
function tookValues(data, state) {
  const before = mixerNow();
  const own = LEFT.concat(GOING_ON);
  for (const k of own) assert.deepStrictEqual(data[k], before[k], k + " is not the file's to set");
  assert.deepStrictEqual([data.lock, data.version], ["1111", "current"]);
  const keys = Object.keys(state).filter((k) => !own.includes(k));
  assert.ok(keys.some((k) => k.startsWith("dlzmod.")) && keys.some((k) => k.startsWith("i.0.")) && keys.includes("B.0.0.file"));
  for (const k of keys.filter((k) => k !== "B.0.0.file")) {
    assert.notStrictEqual(state[k], before[k], k + ": the mixer had the file's value already, nothing shows");
    assert.strictEqual(data[k], state[k], k);
  }
}

// the presets byte for byte, the pad's sound on the SD card, and the three names
function tookFiles(m, up, list) {
  const presets = list.filter(([n]) => n.startsWith("presets/"));
  assert.deepStrictEqual(presets.map(([n]) => n.split("/")[1]).sort(), KINDS, "one of each kind, the snapshot too");
  for (const [n, buf] of presets) assert.ok(buf.equals(fs.readFileSync(path.join(m.p.presets, n.slice(8)))), n);
  const pad = path.join(up.root, "DLZ_Pad_Sounds", "Blip.wav");
  assert.strictEqual(m.data["B.0.0.file"].replace(/\\/g, "/"), pad.replace(/\\/g, "/"));
  assert.ok(list.find(([n]) => n === "pads/Blip.wav")[1].equals(fs.readFileSync(pad)));
  assert.match(fs.readFileSync(m.names.at("hosts"), "utf8"), /^127\.0\.1\.1\s+test-studio$/m);
  assert.strictEqual(fs.readFileSync(m.names.at("bt-name"), "utf8"), "Test Studio");
  assert.strictEqual(fs.readFileSync(m.names.at("timezone"), "utf8"), "Europe/Amsterdam\n");
  assert.ok(m.ran.some((c) => c[0] === "/usr/bin/hostnamectl"));
}

async function loadsNow(name) {
  const [, version, model] = MADE.exec(name);
  const tar = fs.readFileSync(path.join(FILES, name));
  const list = entries(tar);
  const meta = jsonOf(list, "dlzmod-settings.json");
  assert.deepStrictEqual([meta.format, meta.mod, meta.model], [1, version, model], "made by the version and model it is named after");
  carriesNoSecret(tar);
  const up = upMedia();
  const sent = await upload(up, tar, model);
  assert.strictEqual(sent.status, 200, sent.body);
  assert.strictEqual(sent.asked[0].data.mod, version);
  const m = await load(up, sent.asked[0].data.id, model);
  assert.ok(m.result && m.result.ok, m.result ? m.result.text : "no result");
  tookValues(m.data, jsonOf(list, "state.json"));
  tookFiles(m, up, list);
  const left = m.logged.map((l) => /(\d+) keys left out: (.*)$/.exec(l)).find(Boolean);
  assert.deepStrictEqual(left && left[2].split(", ").sort(), LEFT, "only these are skipped, and the rest still loads");
}

for (const name of files) {
  test("old settings file " + name + ": loads, with its values, presets, pad sound and names", () => loadsNow(name));
}

test("old settings files: each is refused on the other model, and as a newer format", async () => {
  for (const name of files) {
    const model = MADE.exec(name)[2];
    const tar = fs.readFileSync(path.join(FILES, name));
    const up = upMedia();
    const other = await upload(up, tar, model === "xs" ? "full" : "xs");
    assert.strictEqual(other.status, 400, name);
    assert.match(other.body, model === "xs" ? /^These settings are from a DLZ Creator XS\.\nThey only load on a full-size/
      : /^These settings are from a full-size DLZ Creator\.\nThey only load on a DLZ Creator XS/, name);
    const newer = await upload(up, changed(tar, "dlzmod-settings.json", { format: 2 }), model);
    assert.strictEqual(newer.status, 400, name);
    assert.strictEqual(newer.body, "This settings file is from another version of the mod\nthat this one cannot read.\nNothing was kept.");
    assert.deepStrictEqual([other.asked, newer.asked, ls(path.join(up.root, "dlzmod-settings"))], [[], [], []], name);
  }
});

test("old settings files: a lock PIN or version put into one is not taken", async () => {
  for (const name of files) {
    const model = MADE.exec(name)[2];
    const up = upMedia();
    const tar = changed(fs.readFileSync(path.join(FILES, name)), "state.json", { lock: "9999", version: "from the file" });
    const sent = await upload(up, tar, model);
    const m = await load(up, sent.asked[0].data.id, model);
    assert.ok(m.result.ok, name);
    assert.deepStrictEqual([m.data.lock, m.data.version], ["1111", "current"], name);
  }
});

// released = a CHANGELOG.md section older than VERSION (CI's checkout has no tags when the tests run)
test("old settings files: every released version since " + FIRST + " has one for each model", () => {
  const number = (v) => v.slice(1).split(".").reduce((n, x) => n * 1000 + Number(x), 0);
  const read = (f) => fs.readFileSync(path.join(REPO, f), "utf8");
  const now = read("VERSION").trim();
  const released = [...read("CHANGELOG.md").matchAll(/^## (v\d+\.\d+\.\d+)\s*$/gm)].map((m) => m[1])
    .filter((v) => number(v) >= number(FIRST) && number(v) < number(now));
  assert.ok(released.includes(FIRST), "CHANGELOG.md and VERSION read");
  assert.deepStrictEqual(found.filter((n) => !MADE.test(n)), [], "a file these tests would not load");
  const missing = released.filter((v) => !found.includes(v + "-xs.tar") || !found.includes(v + "-full.tar"));
  assert.deepStrictEqual(missing, [], missing.map((v) => "make them: node tests/settings-file-make.js " + v).join("; "));
});
