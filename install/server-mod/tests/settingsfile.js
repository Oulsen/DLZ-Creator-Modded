// Tests for dlzmod-server-settingsfile.js and dlzmod-server-settingstar.js: Download Settings, Load
// Settings, and the settings put in place at the next start
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { ctx, test, tmpDir, upMedia, recRes, recCall, plain, local, sendTo, remoteTo, tick, httpReq, gate, pairIn, pairOne,
  cookie, ls, PHONE, SCREEN, ROOTS, HANDLERS } = require("./harness");
const { DLZMOD_pairSet: pairSet } = ctx;

const WAV = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE"), Buffer.alloc(20, 1)]);
const META = (o = {}) => Object.assign({ format: 1, mod: "v0.9.0", model: "xs", made: "2026-12-19T10:30:00.000Z" }, o);
const SYSTEM = { mixerName: "studio-mixer", btName: "Studio", timezone: "Europe/Amsterdam" };
// a tar of [name, data] pairs (data: a Buffer, a string or an object for JSON), ended and padded as the export does
const tarOf = (entries) => {
  const parts = [];
  for (const [name, data] of entries) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(typeof data === "string" ? data : JSON.stringify(data));
    parts.push(ctx.DLZMOD_tarHeader(name, buf.length, 0), buf, Buffer.alloc((512 - buf.length % 512) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
};
const goodEntries = (o = {}) => [["dlzmod-settings.json", META(o.meta)], ["state.json", o.state || { a: 1 }],
  ["system.json", SYSTEM], ["presets/eq/Vocals.json", { x: 1 }], ["presets/snaps/Show 1.json", { y: 2 }],
  ["pads/Kick.wav", WAV]];
const tmpFile = (buf) => {
  const f = path.join(tmpDir("settings"), "in.tar");
  fs.writeFileSync(f, buf);
  return f;
};
const refusal = async (buf, model = "xs", lim) => {
  try {
    await ctx.DLZMOD_settingsScan(tmpFile(buf), model, lim);
  } catch (e) {
    assert.ok(e.refuse, "a refusal with a text, not an error: " + e.message);
    return e.message;
  }
  return assert.fail("not refused");
};
// the same header with its checksum made right again after a change
const resum = (t) => {
  t.fill(" ", 148, 156);
  let sum = 0;
  for (const b of t.subarray(0, 512)) sum += b;
  t.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return t;
};
// the mixer's own files for the stage and the start, in a temp folder
const rig = (o = {}) => {
  const dir = tmpDir("settingsrig");
  const p = { state: path.join(dir, "srv", "srv_data.json"), presets: path.join(dir, "srv", "presets"),
    stage: path.join(dir, "lib"), boot: path.join(dir, "boot_id") };
  fs.mkdirSync(path.dirname(p.state), { recursive: true });
  fs.writeFileSync(p.state, JSON.stringify(o.state || { lock: "1234", version: "9", a: 0, b: "x", n: null }));
  fs.writeFileSync(p.boot, "boot-1\n");
  const r = { dir, p, sets: [], seeds: 0, pads: [], saves: [], data: JSON.parse(fs.readFileSync(p.state, "utf8")) };
  // stock's live side: all values, one set (dspserver answers a pad's new sound with its title), the
  // mute buttons' and held pads' memory, a pad's light
  r.set = (k, v) => {
    r.sets.push([k, v]);
    r.data[k] = v;
    if (/^B\..*\.file$/.test(k) && v && o.dsp !== false) setTimeout(() => (r.data[k.slice(0, -4) + "title"] = "T"), 5);
  };
  r.live = { state: () => r.data, seed: (x) => (r.seeds++, "fx.ch" in x && (x["fx.ch"] = -1)), pad: (k) => r.pads.push(k),
    save: async () => (r.saves.push(ctx.DLZMOD_settingsState.setting), r.saves.length > (o.busy || 0)) };
  r.o = (up) => ({ paths: p, mounts: up.mounts, model: "xs", live: r.live, set: r.set });
  return r;
};
const logs = () => {
  const out = [];
  const log = ctx.console.log, err = ctx.console.error;
  ctx.console.log = (...a) => out.push(a.join(" "));
  ctx.console.error = (...a) => out.push(a.join(" "));
  return Object.assign(out, { stop: () => Object.assign(ctx.console, { log, error: err }) });
};

test("settings file: only keys this mixer has, of the same type and not excluded, come in; the lock stays", () => {
  const base = { lock: "1234", version: "9", "dlzmod.sleep": 0, "dlzmod.rta": 1, "dlzmod.updateSeen": "v1", a: 1, b: "x", c: true,
    d: null, e: [1], f: { g: 1 } };
  const file = JSON.parse('{"lock":"0000","version":"1","dlzmod.sleep":1,"dlzmod.rta":2,"dlzmod.updateSeen":"v2","a":2,"b":3,"c":false,' +
    '"d":5,"e":{"x":1},"f":{"h":2},"other":1,"__proto__":{"polluted":1}}');
  const r = ctx.DLZMOD_settingsMerge(base, file);
  assert.deepStrictEqual(plain(r.state), { lock: "1234", version: "9", "dlzmod.sleep": 0, "dlzmod.rta": 1, "dlzmod.updateSeen": "v1",
    a: 2, b: "x", c: false, d: 5, e: [1], f: { h: 2 } });
  assert.strictEqual(r.taken, 4, "a, c, d and f");
  assert.deepStrictEqual(plain(r.left), ["lock", "version", "dlzmod.sleep", "dlzmod.rta", "dlzmod.updateSeen", "b", "e", "other", "__proto__"]);
  assert.strictEqual(({}).polluted, undefined, "no prototype key");
  assert.strictEqual(base.a, 1, "the base is not changed");
});
test("settings file: values that stock stores in two types come in: icons (0 or a glyph), switches, null", () => {
  const go = (base, file) => plain(ctx.DLZMOD_settingsMerge(base, file).state);
  assert.deepStrictEqual(go({ "i.0.icon": 0, "i.1.icon": "", "i.2.icon": "\uf001" }, { "i.0.icon": "\uf001", "i.1.icon": 0, "i.2.icon": 0 }),
    { "i.0.icon": "\uf001", "i.1.icon": 0, "i.2.icon": 0 });
  assert.deepStrictEqual(go({ "i.0.icon": 0, "i.1.icon": "" }, { "i.0.icon": [1], "i.1.icon": 7 }), { "i.0.icon": 0, "i.1.icon": "" });
  assert.deepStrictEqual(go({ a: 1, b: true, c: null, d: "x" }, { a: false, b: 0, c: "y", d: null }), { a: false, b: 0, c: "y", d: "x" });
  assert.deepStrictEqual(go({ a: null, b: { x: 1 }, c: "1" }, { a: { x: 1 }, b: null, c: 1 }), { a: null, b: { x: 1 }, c: "1" });
});
test("settings file: a value that stops stock's start or a setting out of reach never comes in", () => {
  const base = { "B.0.0.file": "x", n: 1, sw: true, big: 1, long: "a", nul: "a", "i.0.name": "Mic", "i.1.name": "Mic", "p.0.name": "Mic" };
  const file = JSON.parse('{"B.0.0.file":null,"n":1e999,"sw":null,"big":1e300,"nul":"a\\u0000b","i.0.name":"../../x","i.1.name":"Mic 1/2","p.0.name":"a\\\\..\\\\b"}');
  const r = ctx.DLZMOD_settingsMerge(base, Object.assign(file, { long: "a".repeat(1025) }));
  assert.deepStrictEqual(plain(r.state), Object.assign({}, base, { "i.1.name": "Mic 1/2" }), "a name with a / as typed on the mixer stays");
  assert.strictEqual(r.left.length, 8);
});
test("settings file: the entry names that are taken are the exact shapes, nothing else", () => {
  const k = (n) => plain(ctx.DLZMOD_settingsEntryKind(n));
  assert.deepStrictEqual(k("state.json"), { kind: "state" });
  assert.deepStrictEqual(k("presets/gate/A b.json"), { kind: "preset", folder: "gate", leaf: "A b" });
  assert.deepStrictEqual(k("pads/Kick.WAV"), { kind: "pad", leaf: "Kick.WAV" });
  assert.deepStrictEqual(k("pads/Song.mp3"), { kind: "pad", leaf: "Song.mp3" });
  assert.deepStrictEqual(k("presets/snaps/Show vol..json"), { kind: "preset", folder: "snaps", leaf: "Show vol." }, "Mackie allows it");
  for (const n of ["../state.json", "/state.json", "presets/../state.json", "presets/eq/../x.json", "presets/other/x.json", "presets/constructor/x.json",
    "presets/eq/x.txt", "presets/eq/sub/x.json", "samples/x.wav", "pads/x.exe", "pads/.hidden.wav", "pads/a:b.wav", "pads/a\\b.wav",
    "pads/a\x01b.wav", "pads/a .wav ", "other.json", "state.json/", "presets//x.json", "", "pads/" + "a".repeat(100) + ".wav",
    "constructor", "toString"]) {
    assert.strictEqual(ctx.DLZMOD_settingsEntryKind(n), null, JSON.stringify(n));
  }
  assert.strictEqual(ctx.DLZMOD_settingsEntryKind(5), null);
  assert.deepStrictEqual(k("presets/eq/Vo..cals.json"), { kind: "preset", folder: "eq", leaf: "Vo..cals" });
});
test("settings file: a good file is read, with its summary", async () => {
  const scan = await ctx.DLZMOD_settingsScan(tmpFile(tarOf(goodEntries())), "xs");
  assert.deepStrictEqual(plain(scan.meta), { mod: "v0.9.0", made: "2026-12-19T10:30" });
  assert.deepStrictEqual(plain(scan.state), { a: 1 });
  assert.deepStrictEqual(plain(scan.system), SYSTEM);
  assert.deepStrictEqual(plain(scan.entries.map((e) => e.name)), ["presets/eq/Vocals.json", "presets/snaps/Show 1.json", "pads/Kick.wav"]);
  assert.deepStrictEqual(plain(ctx.DLZMOD_settingsSummary(scan)), { mod: "v0.9.0", made: "2026-12-19T10:30", phantom: 0 });
  assert.strictEqual(ctx.DLZMOD_settingsSummary({ meta: {}, state: { "i.0.phantom": 1, "i.1.phantom": 0, "i.2.phantom": 1, "i.1.name": "x" } },
    (k) => k === "i.2.phantom").phantom, 1, "on in the file and off now");
  // system.json is optional, a made time that is no time is dropped, the version is cut to a printable one
  const odd = tarOf([["dlzmod-settings.json", META({ made: "yesterday", mod: "v1\u0001\u00e9" + "x".repeat(60) })], ["state.json", {}]]);
  const o = await ctx.DLZMOD_settingsScan(tmpFile(odd), "xs");
  assert.strictEqual(o.system, null);
  assert.deepStrictEqual(plain(o.meta), { mod: "v1" + "x".repeat(38), made: "" });
});
test("settings file: a file that is not one of ours is refused with a text", async () => {
  const good = tarOf(goodEntries());
  const base = [["dlzmod-settings.json", META()], ["state.json", {}]];
  const bad = Buffer.from(good);
  bad[0] = 65;
  assert.match(await refusal(bad), /checksum is wrong/, "a name changed: the checksum");
  assert.match(await refusal(tarOf(base.concat([["../etc/x.json", {}]]))), /does not belong/);
  assert.match(await refusal(tarOf(base.concat([["presets/other/x.json", {}]]))), /does not belong/);
  assert.match(await refusal(tarOf(base.concat([["state.json", {}]]))), /same name twice/);
  // a link, a folder and an extended header (typeflag 2, 5, x), the checksum made right again
  for (const flag of ["2", "5", "x"]) {
    const t = Buffer.from(good);
    t.write(flag, 156);
    assert.match(await refusal(resum(t)), /not a plain file/, flag);
  }
  assert.match(await refusal(tarOf(goodEntries({ meta: { model: "full" } }))), /from a full-size DLZ Creator.\nThey only load on a DLZ Creator XS/);
  assert.match(await refusal(tarOf(goodEntries({ meta: { model: "xs" } })), "full"), /from a DLZ Creator XS.\nThey only load on a full-size/);
  assert.match(await refusal(tarOf(goodEntries({ meta: { model: "other" } }))), /from another mixer/);
  assert.match(await refusal(tarOf(goodEntries({ meta: { format: 2 } }))), /another version of the mod/);
  assert.match(await refusal(tarOf([["dlzmod-settings.json", "{nope"]])), /description in this file is damaged/);
  assert.match(await refusal(tarOf([["dlzmod-settings.json", META()], ["state.json", "[1]"]])), /settings in this file is damaged/);
  assert.match(await refusal(tarOf([["dlzmod-settings.json", META()], ["state.json", "null"]])), /settings in this file is damaged/);
  assert.match(await refusal(tarOf(base.concat([["system.json", { mixerName: 5 }]]))), /names in this file/);
  assert.match(await refusal(tarOf(base.concat([["presets/eq/x.json", "oops"]]))), /presets in this file is damaged/);
  assert.match(await refusal(tarOf([["state.json", {}]])), /not a settings file from this mod/, "no description");
  assert.match(await refusal(tarOf([["dlzmod-settings.json", META()]])), /not a settings file from this mod/, "no state");
  assert.match(await refusal(Buffer.alloc(2048, 7)), /checksum/);
  assert.match(await refusal(good.subarray(0, 700)), /cut off/, "ends inside an entry");
  assert.match(await refusal(good.subarray(0, 512)), /cut off/, "ends where a header should be");
  // a name prefix (ustar's first part of a long name) is not taken
  const pre = Buffer.from(good);
  pre.write("evil", 345);
  assert.match(await refusal(resum(pre)), /not a settings file from this mod/);
  // sizes: each cap and the number of entries
  const lim = ctx.DLZMOD_settingsLimits();
  const cap = (o) => refusal(tarOf(goodEntries()), "xs", Object.assign({}, lim, o));
  assert.match(await cap({ state: 3 }), /settings in this file is too big/);
  assert.match(await cap({ preset: 3 }), /presets in this file is too big/);
  assert.match(await cap({ pad: 20 }), /pad sound in this file is too big/);
  assert.match(await cap({ presets: 10 }), /presets in this file are too big/);
  assert.match(await cap({ entries: 3 }), /too many files/);
  assert.match(await cap({ small: 10 }), /too big/);
  assert.ok(lim.upload === 256 * 1024 * 1024 && lim.pads + lim.presets + lim.state < lim.upload && lim.pad <= lim.pads);
});

// the export: what is sent, as the load reads it
const fakeRes = () => {
  const res = Object.assign(new (require("events"))(), { status: 0, headers: {}, chunks: [], headersSent: false, destroyed: false,
    ended: false });
  res.writeHead = (status, headers) => {
    res.status = status;
    res.headersSent = true;
    Object.assign(res.headers, headers);
  };
  res.write = (b) => (res.chunks.push(Buffer.from(b)), true);
  res.end = (b) => {
    if (b) res.chunks.push(Buffer.from(b));
    res.ended = true;
    res.emit("finish");
  };
  res.destroy = () => {
    res.destroyed = true;
    res.emit("close");
  };
  res.done = () => new Promise((resolve) => (res.ended ? resolve(res) : res.once("finish", () => resolve(res))));
  return res;
};
// a rig's folders filled the way the mixer has them
const filled = (o = {}) => {
  const media = tmpDir("settingsmedia");
  const roots = [path.join(media, "sd"), path.join(media, "usb")];
  for (const d of roots) fs.mkdirSync(path.join(d, "Recorded_Samples"), { recursive: true });
  const jingle = path.join(roots[0], "Recorded_Samples", "RS_0001.wav");
  fs.writeFileSync(jingle, WAV);
  fs.writeFileSync(path.join(roots[1], "rs_0001.WAV"), "RIFF another one");
  fs.writeFileSync(path.join(roots[1], "x".repeat(120) + ".mp3"), "long name");
  fs.writeFileSync(path.join(roots[0], "notes.txt"), "no sound");
  fs.writeFileSync(path.join(media, "secret.wav"), "outside");
  const pads = { "B.0.0.file": "/srv/bankPlayer/default/loaded/Airhorn.wav", "B.0.1.file": jingle, "B.0.2.file": "usb:/rs_0001.WAV",
    "B.0.3.file": jingle, "B.0.4.file": "", "B.0.5.file": roots[0] + "/gone.wav", "B.1.0.file": "sd:\\notes.txt",
    "B.1.1.file": roots[0] + "/../secret.wav", "B.1.2.file": "usb:" + "x".repeat(120) + ".mp3", "sample.prev.file": jingle };
  const r = Object.assign(rig(Object.assign({ state: Object.assign({ lock: "1234", version: "9", a: 0, b: "x", n: null }, pads) }, o)),
    { roots, pads });
  fs.mkdirSync(path.join(r.p.presets, "eq"), { recursive: true });
  fs.mkdirSync(path.join(r.p.presets, "snaps"), { recursive: true });
  fs.writeFileSync(path.join(r.p.presets, "eq", "Vocals.json"), '{"x":1}');
  fs.writeFileSync(path.join(r.p.presets, "eq", "Broken.json"), "{half");
  fs.writeFileSync(path.join(r.p.presets, "eq", "y".repeat(97) + ".json"), "{}");
  fs.writeFileSync(path.join(r.p.presets, "snaps", "Show vol..json"), "{}");
  fs.writeFileSync(path.join(r.p.presets, "eq", ".hidden.json"), "{}");
  fs.writeFileSync(path.join(r.p.presets, "eq", "notes.txt"), "no");
  fs.writeFileSync(path.join(r.p.presets, "snaps", "Show 1.json"), '{"y":2}');
  try {
    fs.symlinkSync(path.join(r.p.presets, "eq", "Vocals.json"), path.join(r.p.presets, "eq", "Link.json"));
  } catch (e) {
    // a PC that does not allow links: the link case is left out there
  }
  return r;
};
test("settings download: the state without the lock and version, the presets, the pads' own sounds; what does not fit is named", async () => {
  const r = filled();
  const out = logs();
  const res = fakeRes();
  try {
    ctx.getDataKey = () => undefined;
    ctx.isDLZLite = true;
    ctx.DLZMOD_settingsDownload({ method: "GET" }, res, r.roots, r.p);
    await res.done();
  } finally {
    out.stop();
    ctx.isDLZLite = undefined;
  }
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers["Content-Type"], "application/x-tar");
  assert.match(res.headers["Content-Disposition"], /^attachment; filename="dlzmod-settings-xs-\d{4}-\d\d-\d\d-\d{4}\.tar"$/);
  const tar = Buffer.concat(res.chunks);
  assert.strictEqual(tar.length % 512, 0);
  const scan = await ctx.DLZMOD_settingsScan(tmpFile(tar), "xs");
  assert.deepStrictEqual(plain(scan.state), Object.assign({ a: 0, b: "x", n: null }, r.pads, { "B.0.1.file": "dlzmod-pad:RS_0001.wav",
    "B.0.2.file": "dlzmod-pad:rs_0001 (2).wav", "B.0.3.file": "dlzmod-pad:RS_0001.wav", "B.1.2.file": "dlzmod-pad:Pad sound.mp3" }),
  "no lock, no version; the pads' own sounds by their name in the file");
  assert.ok(!tar.includes("1234"), "the PIN is nowhere in the file");
  assert.strictEqual(scan.meta.mod, "", "no version file on this PC");
  assert.deepStrictEqual(Object.keys(scan.system).sort(), ["btName", "mixerName", "timezone"]);
  assert.ok(Object.values(plain(scan.system)).every((v) => typeof v === "string"));
  assert.deepStrictEqual(plain(scan.entries.map((e) => e.name)), ["presets/eq/Vocals.json", "presets/snaps/Show 1.json", "presets/snaps/Show vol..json",
    "pads/RS_0001.wav", "pads/rs_0001 (2).wav", "pads/Pad sound.mp3"], "a link, a hidden, a broken and a too long name are left out");
  assert.ok(tar.includes("RIFF another one") && !tar.includes("outside"), "nothing from outside the card and the stick");
  const left = JSON.parse(decodeURIComponent(res.headers["X-DLZMod-Left-Out"]));
  assert.deepStrictEqual(left, { n: 6, names: [".hidden", "Broken", "y".repeat(40), "gone.wav", "notes.txt"] });
  assert.ok(out.some((l) => /left out of the download: \.hidden, Broken, y+, gone\.wav, notes\.txt, secret\.wav$/.test(l)));
  assert.ok(!out.some((l) => l.includes("1234")), "no value in the log");
  // model "full" in the name and the file
  const full = fakeRes();
  ctx.DLZMOD_settingsDownload({ method: "GET" }, full, r.roots, r.p);
  await full.done();
  assert.match(full.headers["Content-Disposition"], /dlzmod-settings-full-/);
  assert.ok(Buffer.concat(full.chunks).includes('"model": "full"'));
  assert.ok(tar.includes('"model": "xs"'));
  assert.ok((await ctx.DLZMOD_settingsScan(tmpFile(Buffer.concat(full.chunks)), "full")).state);
});
test("settings download: pad sounds over a limit are left out and named, their pads keep their key", async () => {
  const r = filled();
  const go = async (o) => {
    const state = { "B.0.0.file": r.pads["B.0.1.file"], "B.0.1.file": "usb:/rs_0001.WAV", "B.0.1.ctrl.censor.file": "" };
    const left = [];
    const out = await ctx.DLZMOD_settingsPads(state, r.roots, left, Object.assign({}, ctx.DLZMOD_settingsLimits(), o));
    return { state, left, names: plain(out.map((e) => e.name)) };
  };
  const one = await go({ pad: 20 });
  assert.deepStrictEqual([one.left, one.names], [["RS_0001.wav"], ["pads/rs_0001.wav"]]);
  assert.strictEqual(one.state["B.0.0.file"], r.pads["B.0.1.file"]);
  const all = await go({ pads: 40 });
  assert.deepStrictEqual([all.left, all.names], [["rs_0001.WAV"], ["pads/RS_0001.wav"]]);
  assert.deepStrictEqual(plain(await ctx.DLZMOD_settingsFiles(r.p, [], Object.assign({}, ctx.DLZMOD_settingsLimits(), { presets: 8 }))).map((e) => e.name),
    ["presets/eq/Vocals.json"]);
});
test("settings download: HEAD, a wrong method, a recording and an unreadable state", async () => {
  const r = filled();
  const head = fakeRes();
  ctx.DLZMOD_settingsDownload({ method: "HEAD" }, head, r.roots, r.p);
  await head.done();
  assert.deepStrictEqual([head.status, head.chunks.length], [200, 0]);
  assert.ok(head.headers["X-DLZMod-Left-Out"], "the browser hears what is missing before the download");
  const few = rig();
  const all = fakeRes();
  ctx.DLZMOD_settingsDownload({ method: "HEAD" }, all, ["-", "-"], few.p);
  await all.done();
  assert.ok(!("X-DLZMod-Left-Out" in all.headers), "nothing missing: no header");
  const post = fakeRes();
  ctx.DLZMOD_settingsDownload({ method: "POST" }, post, r.roots, r.p);
  assert.deepStrictEqual([post.status, post.headers.Allow], [405, "GET, HEAD"]);
  ctx.getDataKey = (k) => (k === "recState" ? 2 : undefined);
  const busy = fakeRes();
  ctx.DLZMOD_settingsDownload({ method: "GET" }, busy, r.roots, r.p);
  ctx.getDataKey = () => undefined;
  assert.deepStrictEqual([busy.status, busy.headers["Retry-After"]], [503, "30"]);
  fs.writeFileSync(r.p.state, "[1]");
  const out = logs();
  const bad = fakeRes();
  ctx.DLZMOD_settingsDownload({ method: "GET" }, bad, r.roots, r.p);
  await bad.done();
  out.stop();
  assert.strictEqual(bad.status, 500, "answered before anything is sent");
  assert.strictEqual(bad.chunks.length, 0);
  // the same through the recordings' route: a recording gets 503, the upload path wants POST
  assert.strictEqual((await recCall({ recState: 2 }, ROOTS, "/dlzmod-settings.tar")).status, 503);
  // the upload path is dispatched there too (a GET is no upload)
  const get = recRes();
  const pathReq = Object.assign(new (require("events"))(), { path: "/dlzmod-settings-upload", method: "GET", headers: {}, resume() {} });
  ctx.DLZMOD_recHttp(() => ROOTS)(pathReq, get, () => assert.fail("not dispatched"));
  assert.strictEqual((await get.done).status, 405);
  ctx.getDataKey = () => undefined;
});
test("settings download: a connection that goes away stops it", async () => {
  const r = filled();
  const res = fakeRes();
  res.write = (b) => {
    res.chunks.push(b);
    res.destroy();
    return true;
  };
  ctx.DLZMOD_settingsDownload({ method: "GET" }, res, r.roots, r.p);
  for (let t = 0; t < 5000 && !res.destroyed; t += 10) await tick(10);
  await tick(50);   // time for a write too many
  assert.ok(res.destroyed && !res.ended);
  assert.ok(res.chunks.length <= 2);
});

// the upload
const upReq = (buf, o = {}) => {
  const chunks = [];
  for (let i = 0; i < buf.length; i += 700) chunks.push(buf.subarray(i, i + 700));
  const r = require("stream").Readable.from((async function* () {
    for (const c of chunks) yield c;
    if (o.fail) throw new Error("aborted");
  })(), { objectMode: false });
  return Object.assign(r, { socket: { remoteAddress: "192.168.1.50" }, method: o.method || "POST",
    headers: Object.assign({ host: "192.168.1.20", origin: "http://192.168.1.20",
      "content-length": String(o.len === undefined ? buf.length : o.len) }, o.headers || {}) });
};
const upCall = async (up, req, screen) => {
  ctx.DLZMOD_noteState.screen = screen === undefined ? null : screen;
  const res = recRes();
  ctx.DLZMOD_settingsUpload(up.root, req, res, { mounts: up.mounts, model: "xs" });
  const idle = (async () => {
    do await tick(5); while (ctx.DLZMOD_updateWrite.running);
    await tick(50);
    return res;
  })();
  const r = await Promise.race([res.done, idle]);
  await tick(20);
  clearTimeout(ctx.DLZMOD_media().timer);
  return r;
};
const settingsDir = (up) => path.join(up.root, "dlzmod-settings");
test("settings upload: a good file is kept on the card and asked about on the screen", async () => {
  const up = upMedia();
  const sent = [];
  const res = await upCall(up, upReq(tarOf(goodEntries())), local((m) => sent.push(plain(m))));
  assert.strictEqual(res.status, 200, res.body);
  assert.strictEqual(res.body, "The settings file is on the mixer.\nConfirm on the mixer's screen.");
  assert.deepStrictEqual(ls(settingsDir(up)), ["settings.tar"]);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].cmd, "DLZMOD_SETTINGS_ASK");
  assert.match(sent[0].data.id, /^[0-9a-f]{16}$/);
  assert.strictEqual(sent[0].data.mod, "v0.9.0");
  assert.strictEqual(ctx.DLZMOD_settingsState.pending.id, sent[0].data.id);
  assert.ok(up.remounts.some((c) => c.join(" ").includes("remount,rw")), "the card made writable");
  assert.ok(!ctx.DLZMOD_updateWrite.running);
  // a new one replaces the unconfirmed one
  const second = await upCall(up, upReq(tarOf(goodEntries({ state: { a: 2 } }))), local(() => {}));
  assert.strictEqual(second.status, 200);
  assert.deepStrictEqual(ls(settingsDir(up)), ["settings.tar"]);
  assert.notStrictEqual(ctx.DLZMOD_settingsState.pending.id, sent[0].data.id);
  assert.strictEqual((await ctx.DLZMOD_settingsScan(path.join(settingsDir(up), "settings.tar"), "xs")).state.a, 2);
});
test("settings upload: a bad file is refused with its text and keeps nothing; the earlier one stays", async () => {
  const up = upMedia();
  const sent = [];
  const screen = local((m) => sent.push(plain(m)));
  await upCall(up, upReq(tarOf(goodEntries())), screen);
  const kept = fs.readFileSync(path.join(settingsDir(up), "settings.tar"));
  const id = ctx.DLZMOD_settingsState.pending.id;
  sent.length = 0;
  const out = logs();
  const other = await upCall(up, upReq(tarOf(goodEntries({ meta: { model: "full" } }))), screen);
  assert.strictEqual(other.status, 400);
  assert.match(other.body, /^These settings are from a full-size DLZ Creator\.\nThey only load on a DLZ Creator XS\.\nNothing was kept\.$/);
  const junk = await upCall(up, upReq(Buffer.alloc(3000, 9)), screen);
  out.stop();
  assert.strictEqual(junk.status, 400);
  assert.deepStrictEqual(ls(settingsDir(up)), ["settings.tar"]);
  assert.ok(kept.equals(fs.readFileSync(path.join(settingsDir(up), "settings.tar"))));
  assert.strictEqual(ctx.DLZMOD_settingsState.pending.id, id);
  assert.deepStrictEqual(sent, [], "no question for a refused file");
});
test("settings upload: no screen connected: refused and nothing left on the card", async () => {
  const up = upMedia();
  const res = await upCall(up, upReq(tarOf(goodEntries())), null);
  assert.strictEqual(res.status, 503);
  assert.match(res.body, /screen is not connected right now\.\nNothing was kept/);
  assert.deepStrictEqual(ls(settingsDir(up)), []);
  assert.strictEqual(ctx.DLZMOD_settingsState.pending, null);
  // a screen whose connection fails the same way
  const out = logs();
  const broken = await upCall(up, upReq(tarOf(goodEntries())), local(() => {
    throw new Error("closed");
  }));
  out.stop();
  assert.strictEqual(broken.status, 503);
  assert.strictEqual(ctx.DLZMOD_noteState.screen, null, "a screen that failed is forgotten");
  assert.deepStrictEqual(ls(settingsDir(up)), []);
});
test("settings upload: refused before a byte is stored: method, origin, size, a recording, another write, no card", async () => {
  const up = upMedia();
  const good = tarOf(goodEntries());
  const screen = local(() => {});
  const closed = (res) => res.headers.Connection === "close";
  let res = await upCall(up, upReq(good, { method: "GET" }), screen);
  assert.deepStrictEqual([res.status, closed(res)], [405, true]);
  res = await upCall(up, upReq(good, { headers: { origin: "http://evil.example" } }), screen);
  assert.deepStrictEqual([res.status, closed(res)], [403, true]);
  res = await upCall(up, upReq(good, { headers: { "content-length": "" } }), screen);
  assert.strictEqual(res.status, 411);
  for (const len of [1000, 256 * 1024 * 1024 + 1]) {
    res = await upCall(up, upReq(good, { len }), screen);
    assert.strictEqual(res.status, 413, String(len));
  }
  ctx.getDataKey = (k) => (k === "recState" ? 2 : undefined);
  res = await upCall(up, upReq(good), screen);
  assert.strictEqual(res.status, 503);
  assert.match(res.body, /busy with a recording/);
  ctx.getDataKey = () => undefined;
  ctx.DLZMOD_updateWrite.running = true;
  res = await upCall(up, upReq(good), screen);
  ctx.DLZMOD_updateWrite.running = false;
  assert.strictEqual(res.status, 409);
  ctx.DLZMOD_settingsState.loading = true;
  res = await upCall(up, upReq(good), screen);
  ctx.DLZMOD_settingsState.loading = false;
  assert.strictEqual(res.status, 409);
  const noCard = recRes();
  ctx.DLZMOD_settingsUpload("-", upReq(good), noCard, {});
  assert.strictEqual((await noCard.done).status, 503);
  assert.match(noCard.body, /cannot find DLZDATA/);
  assert.deepStrictEqual(ls(settingsDir(up)), []);
  assert.deepStrictEqual(up.remounts, [], "the card was not touched");
});
test("settings upload: a second file that fails after it took the first one's place cannot be loaded by the first question", async () => {
  const up = upMedia();
  await upCall(up, upReq(tarOf(goodEntries())), local(() => {}));
  assert.ok(ctx.DLZMOD_settingsState.pending);
  const out = logs();
  const sync = ctx.DLZMOD_syncFile;
  ctx.DLZMOD_syncFile = async () => Promise.reject(new Error("I/O error"));
  try {
    assert.strictEqual((await upCall(up, upReq(tarOf(goodEntries({ state: { a: 2 } }))), local(() => {}))).status, 500);
  } finally {
    ctx.DLZMOD_syncFile = sync;
    out.stop();
  }
  assert.strictEqual(ctx.DLZMOD_settingsState.pending, null);
});
test("settings upload: cut off, a failed remount, a full card: nothing of it kept", async () => {
  const up = upMedia();
  const good = tarOf(goodEntries());
  const screen = local(() => {});
  const out = logs();
  const open = fs.promises.open;
  try {
    let res = await upCall(up, upReq(good.subarray(0, 1500), { fail: true, len: good.length }), screen);
    assert.strictEqual(res.status, 0, "the computer went away: no answer");
    res = await upCall(up, upReq(good.subarray(0, 1500), { len: good.length }), screen);
    assert.strictEqual(res.status, 500);
    assert.match(res.body, /cut off\. Nothing was kept/);
    // all of it came in, but its device was forgotten meanwhile (DLZMOD_pairEndRequests)
    const gone = Object.assign(upReq(good), { dlzmodGone: true });
    res = await upCall(up, gone, screen);
    assert.ok(res.status !== 200 && ctx.DLZMOD_settingsState.pending === null);
    assert.deepStrictEqual(fs.readdirSync(path.join(up.root, "dlzmod-settings")), []);
    const run = ctx.DLZMOD_run;
    ctx.DLZMOD_run = async () => ({ ok: false, out: "", err: "mount: busy\n" });
    res = await upCall(up, upReq(good), screen);
    ctx.DLZMOD_run = run;
    assert.strictEqual(res.status, 500);
    assert.match(res.body, /could not store the settings\. Nothing was kept/);
    fs.promises.open = async (f, ...a) => {
      const fh = await open(f, ...a);
      if (!String(f).endsWith(".part")) return fh;
      return Object.assign(fh, { write: () => Promise.reject(Object.assign(new Error("ENOSPC: full"), { code: "ENOSPC" })) });
    };
    res = await upCall(up, upReq(good), screen);
    assert.strictEqual(res.status, 507);
    assert.match(res.body, /SD card is full\. Nothing was kept/);
    assert.deepStrictEqual(ls(settingsDir(up)), []);
  } finally {
    fs.promises.open = open;
    out.stop();
  }
});
test("settings upload: a recording that starts stops the writing", async () => {
  const up = upMedia();
  const good = tarOf(goodEntries());
  const req = require("stream").Readable.from((async function* () {
    yield good.subarray(0, 700);
    await tick(2500);
    yield good.subarray(700);
  })(), { objectMode: false });
  Object.assign(req, { socket: { remoteAddress: "192.168.1.50" }, method: "POST",
    headers: { host: "192.168.1.20", origin: "http://192.168.1.20", "content-length": String(good.length) } });
  const p = upCall(up, req, local(() => {}));
  await tick(100);
  ctx.getDataKey = (k) => (k === "recState" ? 2 : undefined);
  const res = await p;
  ctx.getDataKey = () => undefined;
  assert.strictEqual(res.status, 500);
  assert.match(res.body, /started a recording, so the upload stopped/);
  assert.deepStrictEqual(ls(settingsDir(up)), []);
});
test("settings upload: a paired device reaches both paths, others do not", () => {
  pairIn("settings");
  pairSet(true);
  const go = (p, method, headers) => gate(httpReq("192.168.1.50", p, { method, headers }));
  assert.strictEqual(go("/dlzmod-settings-upload", "POST", {}).status, 403, "not paired");
  assert.strictEqual(go("/dlzmod-settings.tar", "GET", {}).status, 403, "not paired");
  const token = pairOne();
  assert.strictEqual(go("/dlzmod-settings-upload", "POST", { cookie: cookie(token) }), "next");
  assert.strictEqual(go("/dlzmod-settings.tar", "GET", { cookie: cookie(token) }), "next");
  for (const p of ["/dlzmod-settings", "/dlzmod-settings.tar/x", "/dlzmod-settings-upload/x", "/dlzmod-settings.tar/../srv_data.json"]) {
    const r = go(p, "GET", { cookie: cookie(token) });
    assert.ok(r !== "next" && r.status >= 400, p);
  }
  pairSet(false);
});

// the screen's answer and the stage
const pending = async (up, o = {}) => {
  const sent = [];
  await upCall(up, upReq(tarOf(goodEntries(o))), local((m) => sent.push(plain(m))));
  return sent[0].data.id;
};
// the three setters for the names, as stand-ins
const setters = (o = {}) => {
  const calls = [];
  const real = { host: ctx.DLZMOD_hostSet, bt: ctx.DLZMOD_btNameSet, tz: ctx.DLZMOD_tzSet };
  ctx.DLZMOD_hostSet = async (name, run, result) => {
    calls.push(["host", name]);
    if (o.hostThrows) throw new Error("hostnamectl failed");
    result(!o.refuse, "x");
  };
  ctx.DLZMOD_btNameSet = (args, send, p, bus) => {
    calls.push(["bt", args.name, send.dlzmodLocal]);
    calls.bus = bus;
    send({ cmd: "DLZMOD_BT_NAME_RESULT", id: 0, data: { ok: !o.refuse, text: "x" } });
  };
  ctx.DLZMOD_tzSet = async (zone, run, result) => {
    calls.push(["tz", zone]);
    result(!o.refuse, "x");
  };
  return Object.assign(calls, { restore: () => Object.assign(ctx, { DLZMOD_hostSet: real.host, DLZMOD_btNameSet: real.bt, DLZMOD_tzSet: real.tz }) });
};
test("settings load: Load puts the presets and pad sounds on the card, sets what differs live, and the names", async () => {
  const up = upMedia();
  const r = rig({ state: { lock: "1234", version: "9", a: 0, b: "same", "i.0.mix": 1, "i.0.name": "Mic", "fx.ch": 2, recState: 0, sd: 1 } });
  const id = await pending(up, { state: { lock: "0", a: 1, b: "same", "i.0.mix": 0, "i.0.name": "Guest", recState: 2, sd: 0, other: 1 } });
  const before = Object.assign({}, r.data);
  const sent = [];
  const sets = setters(), bus = {};
  const out = logs();
  try {
    await ctx.DLZMOD_settingsLoad({ id, load: true }, sendTo(sent), () => up.root, Object.assign({ bus }, r.o(up)));
  } finally {
    sets.restore();
    out.stop();
  }
  assert.deepStrictEqual(r.sets, [["a", 1], ["i.0.name", "Guest"], ["fx.ch", -1]],
    "only what differs; not the lock, a fader's level, a card or a recording; then what stock clears itself");
  assert.deepStrictEqual(sent.map((m) => m.cmd), ["INIT", "DLZMOD_SETTINGS_RESULT"], "the screen gets all values, as after a snapshot");
  assert.deepStrictEqual(plain(sent[1].data), { ok: true, text: "The settings are loaded.\nThe Bluetooth name changes at the next start." });
  assert.strictEqual(fs.readFileSync(path.join(r.p.presets, "snaps", "Show 1.json"), "utf8"), '{"y":2}');
  assert.deepStrictEqual(ls(path.join(r.p.presets, "eq")), ["Vocals.json"]);
  assert.deepStrictEqual(ls(r.p.stage), ["before.json", "tried"], "the state from before kept, nothing else");
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(r.p.stage, "before.json"), "utf8")), before);
  assert.deepStrictEqual(ls(path.join(up.root, "DLZ_Pad_Sounds")), ["Kick.wav"]);
  assert.deepStrictEqual(plain(sets), [["host", "studio-mixer"], ["bt", "Studio", true], ["tz", "Europe/Amsterdam"]]);
  assert.strictEqual(sets.bus, bus, "the other screens hear of the new Bluetooth name");
  assert.deepStrictEqual(ls(settingsDir(up)), [], "the upload is gone from the card");
  assert.strictEqual(ctx.DLZMOD_settingsState.pending, null);
  assert.ok(!ctx.DLZMOD_settingsState.loading && !ctx.DLZMOD_updateWrite.running);
  assert.ok(out.some((l) => /settings: loaded: 2 values changed, 2 presets, 1 pad sounds \(1 new\); 2 keys left out: lock, other$/.test(l)), out.join("|"));
  assert.ok(!out.some((l) => l.includes("studio-mixer")), "no value in the log");
});
test("settings load: every kind of preset comes back, on a card that never had one", async () => {
  const from = rig(), up = upMedia(), r = rig();
  // what stock saves, not the list under test
  const kinds = plain(vm.runInContext("DLZMOD_PRESET_TYPES", ctx));
  for (const k of kinds) {
    fs.mkdirSync(path.join(from.p.presets, k), { recursive: true });
    fs.writeFileSync(path.join(from.p.presets, k, "Mine.json"), '{"k":"' + k + '"}');
  }
  const left = [];
  const files = await ctx.DLZMOD_settingsFiles(from.p, left);
  const mine = plain(files.map((f) => f.name)).filter((n) => n.endsWith("/Mine.json"));
  assert.deepStrictEqual([mine, left], [kinds.map((k) => "presets/" + k + "/Mine.json"), []]);
  const tar = tarOf(goodEntries().filter((e) => !String(e[0]).startsWith("presets/")).concat(kinds.map((k) => ["presets/" + k + "/Mine.json", { k }])));
  const asked = [], out = logs(), sets = setters();
  try {
    await upCall(up, upReq(tar), local((m) => asked.push(plain(m))));
    await ctx.DLZMOD_settingsLoad({ id: asked[0].data.id, load: true }, sendTo([]), () => up.root, r.o(up));
  } finally {
    sets.restore();
    out.stop();
  }
  assert.deepStrictEqual(kinds.map((k) => fs.readFileSync(path.join(r.p.presets, k, "Mine.json"), "utf8")), kinds.map((k) => '{"k":"' + k + '"}'));
});
test("settings load: a snapshot or channel preset in the file brings no lock and no value that does harm; any other stays byte for byte", async () => {
  const f = path.join(tmpDir("snap"), "s.json");
  const clean = async (text, folder = "snaps") => {
    fs.writeFileSync(f, text);
    await ctx.DLZMOD_settingsPresetClean(f, folder);
    return fs.readFileSync(f, "utf8");
  };
  const out = logs();
  try {
    assert.strictEqual(await clean('{"lock":"4711","B.0.0.file":null,"i.0.gain":1e999,"i.0.pan":0}'), '{"i.0.pan":0}');
    assert.strictEqual(await clean('{ "i.0.pan" : 0 }'), '{ "i.0.pan" : 0 }');
    assert.strictEqual(await clean('{"name":"../REC_0001/Mic","pan":0}', "ch"), '{"pan":0}');
    assert.strictEqual(await clean('{ "name" : "Mic 1/2" }', "ch"), '{ "name" : "Mic 1/2" }');
    for (const k of ["i.0", "p.1", "v.0", "s", "m"]) assert.strictEqual(await clean('{"' + k + '.name":"../x"}'), "{}", k);
  } finally {
    out.stop();
  }
  assert.ok(out.some((l) => /3 keys left out of presets\/snaps: lock, B\.0\.0\.file, i\.0\.gain$/.test(l)));
  assert.ok(!out.some((l) => l.includes("4711")), "no value in the log");
});
test("settings load: the way back cannot be written: the mixer's own presets stay", async () => {
  const up = upMedia(), r = rig(), sent = [], out = logs(), keep = ctx.DLZMOD_settingsKeep;
  fs.mkdirSync(path.join(r.p.presets, "eq"), { recursive: true });
  fs.writeFileSync(path.join(r.p.presets, "eq", "Vocals.json"), '{"own":1}');
  ctx.DLZMOD_settingsKeep = () => {
    throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
  };
  try {
    const id = await pending(up);
    await ctx.DLZMOD_settingsLoad({ id, load: true }, sendTo(sent), () => up.root, r.o(up));
  } finally {
    ctx.DLZMOD_settingsKeep = keep;
    out.stop();
  }
  assert.match(sent.pop().data.text, /no room for the settings/);
  assert.strictEqual(fs.readFileSync(path.join(r.p.presets, "eq", "Vocals.json"), "utf8"), '{"own":1}');
  assert.deepStrictEqual(r.sets, []);
});
test("settings load: a changed pad is stopped, its sound loaded, then its other keys; the others are left alone", async () => {
  const pad = (n, file, o = {}) => Object.fromEntries(Object.entries(Object.assign({ file, ok: file ? 1 : 0, state: 2, name: "N" + n, color: 1,
    startTime: 0, curtime: 0, title: file ? "T" : "", active: 0 }, o)).map(([k, v]) => ["B.0." + n + "." + k, v]));
  const now = Object.assign({ bank: 0, "bank.temp": -1, "settings.rec.autoDucking": 0, autoDucking: 0, "pad.ducking": 0, "settings.rec.onetap": 0, hw_rec_ban: 0 },
    pad(0, "/a.wav", { state: 3 }), pad(1, "/same.wav", { state: 3 }), pad(2, "/c.wav"), pad(3, "/d.wav"));
  const want = Object.assign({}, now, { bank: 1, "settings.rec.autoDucking": 1, "settings.rec.onetap": 1 },
    pad(0, "/new.wav", { name: "New", startTime: 5, curtime: 9 }), pad(1, "/same.wav", { state: 3 }), pad(2, "", { ok: 1 }), pad(3, "/gone.wav", { ok: 0 }));
  const r = rig({ state: now });
  await ctx.DLZMOD_settingsApply(r.live, want, r.set);
  const of = (n) => r.sets.filter(([k]) => k.startsWith("B.0." + n + ".")).map(([k, v]) => [k.slice(6), v]);
  assert.deepStrictEqual(of(0).slice(0, 4), [["state", 2], ["file", ""], ["title", ""], ["file", "/new.wav"]], "stopped, emptied, then the new sound");
  assert.strictEqual(r.data["B.0.0.title"], "T", "dspserver answered");
  assert.deepStrictEqual(of(0).slice(4), [["ok", 1], ["name", "New"], ["color", 1], ["startTime", 5], ["state", 2]], "the name after stock's own");
  assert.deepStrictEqual(of(1), [], "an equal pad plays on");
  assert.deepStrictEqual([r.data["B.0.2.state"], r.data["B.0.2.file"]], [0, ""]);
  assert.deepStrictEqual([r.data["B.0.3.state"], r.data["B.0.3.ok"]], [0, 0], "a sound that is not there: closed");
  assert.deepStrictEqual(r.pads, ["B.0.0.", "B.0.2.", "B.0.3.", "B.1.0.", "B.1.1.", "B.1.2.", "B.1.3.", "B.1.4.", "B.1.5."], "their lights, and the new bank's");
  assert.deepStrictEqual([r.data.autoDucking, r.data.hw_rec_ban, r.seeds], [1, 1, 1]);
  // dspserver that does not answer: the load goes on
  const r2 = rig({ state: now, dsp: false });
  await ctx.DLZMOD_settingsPadsLive(r2.live, want, ["B.0.0."], r2.set, 60);
  assert.strictEqual(r2.data["B.0.0.name"], "New");
  assert.strictEqual(r.data["pad.ducking"], 1, "always ducking: the pads' light too");
});
test("settings load: linked mics get one level; a file from before the link unlinks them", async () => {
  const now = { "i.0.mix": 0.4, "i.1.mix": 0.9, "i.0.phantom": 0, "i.0.mute": 0, "i.1.mute": 0, "dlzmod.link.0": 0, "dlzmod.link.1": 0 };
  const go = async (have, file) => {
    const up = upMedia();
    const r = rig({ state: Object.assign({}, now, have) });
    const out = logs();
    try {
      assert.ok((await loadOf(up, r, goodEntries({ state: file }))).ok);
    } finally {
      out.stop();
    }
    return r.data;
  };
  const linked = await go({}, { "dlzmod.link.0": 1, "i.0.phantom": 0, "i.0.mix": 0.1, "i.1.mix": 0.1, "i.0.mute": 1, "i.1.mute": 1 });
  assert.deepStrictEqual([linked["dlzmod.link.0"], linked["i.0.mix"], linked["i.1.mix"], linked["i.0.mute"], linked["i.1.mute"]], [1, 0.4, 0.4, 1, 1]);
  const old = await go({ "dlzmod.link.0": 1, "i.1.mix": 0.4 }, { "i.0.phantom": 0, "i.0.mute": 1, "i.1.mute": 0 });
  assert.deepStrictEqual([old["dlzmod.link.0"], old["i.0.mute"], old["i.1.mute"], old["i.1.mix"]], [0, 1, 0, 0.4]);
});
test("settings load: the headphones' USB channels come along, one pair each; a file without them keeps the owner's (#418)", async () => {
  const pairs = (l) => Object.fromEntries(l.map((p, hp) => [`a.${hp}.dlzmodUsb`, p]));
  const go = async (have, file) => {
    const up = upMedia();
    const r = rig({ state: Object.assign({ "a.0.send2usb": 0 }, pairs(have)) });
    const out = logs();
    try {
      assert.ok((await loadOf(up, r, goodEntries({ state: file }))).ok);
    } finally {
      out.stop();
    }
    return have.map((_, hp) => r.data[`a.${hp}.dlzmodUsb`]);
  };
  assert.deepStrictEqual(await go([0, 1, 2, 3], pairs([3, 2, 1, 0])), [3, 2, 1, 0]);
  assert.deepStrictEqual(await go([1, 0, 2, 3], { "a.0.send2usb": 1 }), [1, 0, 2, 3], "from before the choice");
  assert.deepStrictEqual(await go([1, 0, 2, 3], pairs([2, 2, "0", 7])), [2, 0, 1, 3], "double and invalid ones put right");
});
test("settings load: names wait for every sound, each answer gives the next one its time", async () => {
  const pads = [0, 1, 2].map((n) => "B.0." + n + ".");
  const want = {};
  for (const p of pads) Object.assign(want, { [p + "file"]: "/" + p + "wav", [p + "ok"]: 1, [p + "name"]: "Mine" });
  const r = rig({ state: Object.fromEntries(Object.keys(want).map((k) => [k, ""])), dsp: false });
  // stock names a pad after its file when dspserver answers
  pads.forEach((p, i) => setTimeout(() => Object.assign(r.data, { [p + "title"]: "T", [p + "name"]: "file" }), 150 * (i + 1)));
  await ctx.DLZMOD_settingsPadsLive(r.live, want, pads, r.set, 300);
  assert.deepStrictEqual(pads.map((p) => r.data[p + "name"]), ["Mine", "Mine", "Mine"]);
});
test("settings load: a latched bleep pad is stopped, so it does not leave the channels muted", async () => {
  const state = { "Bleep.sample.mute": 3, "Bleep.bank.mute": 1, "B.1.2.state": 4, "B.1.2.file": "/b.wav", a: 1 };
  const r = rig({ state });
  await ctx.DLZMOD_settingsApply(r.live, Object.assign({}, state, { a: 2 }), r.set);
  assert.deepStrictEqual([r.data["B.1.2.state"], r.data["Bleep.sample.mute"], r.data["Bleep.bank.mute"]], [2, 0, 0]);
  const first = rig({ state: { "Bleep.sample.mute": 9, a: 1 } });
  await ctx.DLZMOD_settingsApply(first.live, { "Bleep.sample.mute": 9, a: 2 }, first.set);
  assert.strictEqual(first.data["Bleep.sample.mute"], 9, "stock's own, until the first setup is done");
});
test("settings load: no state save while the values are set; saved before the screen hears it is done", async () => {
  const r = rig({ state: { a: 1 }, busy: 1 });
  const saw = [];
  const io = { dirty: () => true, setDirty: (d) => saw.push(d), json: () => assert.fail("saved halfway") };
  const set = async (k, v) => {
    r.data[k] = v;
    saw.push(ctx.DLZMOD_settingsState.setting);
    ctx.DLZMOD_save(false, io);
    ctx.DLZMOD_save(true, io);
  };
  assert.strictEqual(await ctx.DLZMOD_settingsApplySaved(r.live, { a: 2 }, set), 1);
  assert.deepStrictEqual(saw.slice(0, 2), [true, true], "a forced one is kept for later");
  assert.deepStrictEqual(r.saves, [false, false], "a save that was still running: tried again");
  // a value that cannot be set: saving goes on
  await assert.rejects(ctx.DLZMOD_settingsApplySaved(r.live, { a: 3 }, () => { throw new Error("no"); }), /no/);
  assert.strictEqual(ctx.DLZMOD_settingsState.setting, false);
});
test("settings load: the bank A that stock's setup assistant set aside goes back in place", () => {
  const f = { bank: 0, "bank.temp": 2, "B.0.1.file": "try.wav", "B.temp.1.file": "mine.wav", "B.1.1.file": "x" };
  const out = plain(ctx.DLZMOD_settingsFileState(f));
  assert.deepStrictEqual([out.bank, out["B.0.1.file"], out["B.1.1.file"]], [2, "mine.wav", "x"]);
  assert.deepStrictEqual(plain(ctx.DLZMOD_settingsFileState({ "bank.temp": -1, "B.temp.1.file": "y" })), { "bank.temp": -1, "B.temp.1.file": "y" });
});
const loadOf = async (up, r, entries) => {
  const sent = [];
  await upCall(up, upReq(tarOf(entries)), local((m) => sent.push(plain(m))));
  const id = sent.pop().data.id;
  const sets = setters();
  try {
    await ctx.DLZMOD_settingsLoad({ id, load: true }, sendTo(sent), () => up.root, r.o(up));
  } finally {
    sets.restore();
    clearTimeout(ctx.DLZMOD_media().timer);
  }
  return plain(sent.pop().data);
};
test("settings load: the pads get their own sounds back, from the new card; a name in use gets a number", async () => {
  const up = upMedia();
  const own = { "B.0.0.file": "/srv/bankPlayer/default/loaded/Airhorn.wav", "B.0.1.file": "old", "B.0.2.file": "", "B.0.3.file": "mine",
    "B.0.4.file": "mine", "B.0.5.file": "mine", "B.0.2.ok": 1 };
  const r = rig({ state: own });
  const sounds = path.join(up.root, "DLZ_Pad_Sounds");
  fs.mkdirSync(sounds);
  fs.writeFileSync(path.join(sounds, "Kick.wav"), "another sound");
  fs.writeFileSync(path.join(sounds, "Same.wav"), WAV);
  const state = { "B.0.0.file": "dlzmod-pad:Kick.wav", "B.0.1.file": "dlzmod-pad:Same.wav", "B.0.2.file": "/tmp/mnt/sda1/x.wav", "B.0.2.ok": 1,
    "B.0.3.file": "/tmp/mnt/../../etc/x.wav", "B.0.4.file": "/etc/x.wav", "B.0.5.file": "dlzmod-pad:not there.wav" };
  const out = logs();
  const res = await loadOf(up, r, [["dlzmod-settings.json", META()], ["state.json", state], ["pads/Kick.wav", WAV], ["pads/Same.wav", WAV]]);
  out.stop();
  assert.strictEqual(res.ok, true, res.text);
  assert.deepStrictEqual(ls(sounds), ["Kick (2).wav", "Kick.wav", "Same.wav"]);
  assert.strictEqual(fs.readFileSync(path.join(sounds, "Kick.wav"), "utf8"), "another sound", "never overwritten");
  assert.ok(fs.readFileSync(path.join(sounds, "Kick (2).wav")).equals(WAV));
  assert.deepStrictEqual(r.data, { "B.0.0.file": up.root + "/DLZ_Pad_Sounds/Kick (2).wav",
    "B.0.1.file": up.root + "/DLZ_Pad_Sounds/Same.wav", "B.0.2.file": "/tmp/mnt/sda1/x.wav", "B.0.3.file": "mine", "B.0.4.file": "mine",
    "B.0.5.file": "mine", "B.0.0.title": "T", "B.0.1.title": "T", "B.0.0.state": 2, "B.0.1.state": 2, "B.0.2.state": 0, "B.0.2.ok": 0, "B.0.2.title": "T" }, "a path out of the media, or a sound that is not in the file, is not taken");
});
test("settings load: a pad whose sound is not there is closed, one with a path that is not taken stays as it is", async () => {
  const pad = (n, file, ok) => ({ ["B.0." + n + ".file"]: file, ["B.0." + n + ".ok"]: ok, ["B.0." + n + ".state"]: 2, ["B.0." + n + ".name"]: "N" + n });
  const there = tmpFile(WAV);
  const out = plain(ctx.DLZMOD_settingsPadState(Object.assign(pad(0, "/tmp/mnt/sda1/gone.wav", 1), pad(1, "/etc/x.wav", 1), pad(10, "dlzmod-pad:K.wav", 1),
    { "B.0.2.ctrl.censor.file": "/etc/y.wav", "B.0.2.ctrl.censor.sample": 3, "B.0.2.name": "keep" }), new Map([["K.wav", there]])));
  assert.deepStrictEqual(out, Object.assign(pad(0, "/tmp/mnt/sda1/gone.wav", 0), { "B.0.0.state": 0 }, pad(10, there, 1), { "B.0.2.name": "keep" }));
});
test("settings load: nothing else writes to the card meanwhile; a recording stops it and leaves nothing", async () => {
  const up = upMedia();
  const r = rig();
  const extract = ctx.DLZMOD_settingsExtract;
  const during = [];
  const out = logs();
  try {
    ctx.DLZMOD_settingsExtract = async (...a) => {
      during.push(ctx.DLZMOD_updateWrite.running);
      const res = await extract(...a);
      if (String(a[2]).includes("/stage/")) ctx.getDataKey = (k) => (k === "recState" ? 2 : undefined);
      return res;
    };
    const res = await loadOf(up, r, goodEntries());
    assert.deepStrictEqual(res, { ok: false, text: "The mixer started a recording, so the load stopped.\nNothing was changed." });
  } finally {
    ctx.DLZMOD_settingsExtract = extract;
    ctx.getDataKey = () => undefined;
    out.stop();
  }
  assert.ok(during.length >= 2 && during.every(Boolean), "the card's one write is held all along");
  assert.ok(!ctx.DLZMOD_updateWrite.running && !ctx.DLZMOD_settingsState.loading);
  assert.deepStrictEqual(ls(r.p.stage), []);
  assert.deepStrictEqual([ls(r.p.presets), r.sets], [[], []], "no preset and no value changed");
  assert.deepStrictEqual(ls(path.join(up.root, "DLZ_Pad_Sounds")), [], "the pad sound of the stopped load is gone again");
  assert.deepStrictEqual(ls(settingsDir(up)), ["settings.tar"], "the file stays for another try");
});
test("settings load: a refused name or zone is logged and skipped, a setter that throws does not stop the rest", async () => {
  const sets = setters({ hostThrows: true });
  const out = logs();
  try {
    await ctx.DLZMOD_settingsNames(SYSTEM, async () => ({ ok: true }));
    assert.deepStrictEqual(plain(sets).map((c) => c[0]), ["host", "bt", "tz"]);
    assert.ok(out.some((l) => /mixer name not set: hostnamectl failed/.test(l)));
    sets.length = 0;
    await ctx.DLZMOD_settingsNames({ mixerName: "", btName: 5, timezone: "Mars/Base" }, async () => ({ ok: true }));
    assert.deepStrictEqual(plain(sets).map((c) => c[0]), ["tz"], "an empty name and a non-string are not passed on");
    sets.length = 0;
    const btSaved = ctx.DLZMOD_btSaved;
    ctx.DLZMOD_btSaved = () => "";
    await ctx.DLZMOD_settingsNames({ btName: "" }, async () => ({ ok: true }));
    ctx.DLZMOD_btSaved = btSaved;
    assert.deepStrictEqual(plain(sets), [], "the Bluetooth name it has already is not sent again");
    await ctx.DLZMOD_settingsNames(null, async () => ({ ok: true }));
    assert.deepStrictEqual(plain(sets), []);
  } finally {
    sets.restore();
  }
  const refusing = setters({ refuse: true });
  out.length = 0;
  try {
    await ctx.DLZMOD_settingsNames(SYSTEM, async () => ({ ok: true }));
  } finally {
    refusing.restore();
    out.stop();
  }
  assert.strictEqual(out.filter((l) => /refused, kept as it is/.test(l)).length, 3);
});
test("settings load: Cancel removes the file; only the mixer's own screen, only the file asked about", async () => {
  const up = upMedia();
  const r = rig();
  const id = await pending(up);
  const o = r.o(up);
  const sent = [];
  await ctx.DLZMOD_settingsLoad({ id, load: true }, remoteTo(sent), () => up.root, o);
  assert.match(sent.pop().data.text, /on the mixer's own screen/, "a phone gets a refusal");
  assert.deepStrictEqual(ls(settingsDir(up)), ["settings.tar"]);
  await ctx.DLZMOD_settingsLoad({ id: "nope", load: true }, sendTo(sent), () => up.root, o);
  assert.match(sent.pop().data.text, /no longer waiting on the card/);
  await ctx.DLZMOD_settingsLoad(null, sendTo(sent), () => up.root, o);
  assert.strictEqual(sent.pop().data.ok, false);
  assert.deepStrictEqual(ls(settingsDir(up)), ["settings.tar"], "all of it left the file");
  ctx.DLZMOD_settingsState.loading = true;
  await ctx.DLZMOD_settingsLoad({ id, load: true }, sendTo(sent), () => up.root, o);
  ctx.DLZMOD_settingsState.loading = false;
  assert.match(sent.pop().data.text, /Another file is being sent/);
  ctx.getDataKey = (k) => (k === "recState" ? 2 : undefined);
  await ctx.DLZMOD_settingsLoad({ id, load: true }, sendTo(sent), () => up.root, o);
  ctx.getDataKey = () => undefined;
  assert.match(sent.pop().data.text, /busy with a recording/);
  r.data["bank.temp"] = 0;
  await ctx.DLZMOD_settingsLoad({ id, load: true }, sendTo(sent), () => up.root, o);
  delete r.data["bank.temp"];
  assert.match(sent.pop().data.text, /Finish the setup assistant first/);
  assert.deepStrictEqual(sent, []);
  ctx.DLZMOD_updateWrite.running = true;
  await ctx.DLZMOD_settingsLoad({ id, load: false }, sendTo(sent), () => up.root, o);
  assert.strictEqual(ctx.DLZMOD_updateWrite.running, true, "Cancel during another write leaves its flag");
  assert.deepStrictEqual(ls(settingsDir(up)), ["settings.tar"], "and removes nothing under it");
  assert.strictEqual(ctx.DLZMOD_settingsState.pending, null);
  ctx.DLZMOD_updateWrite.running = false;
  ctx.DLZMOD_settingsState.pending = { id };
  await ctx.DLZMOD_settingsLoad({ id, load: false }, sendTo(sent), () => up.root, o);
  assert.deepStrictEqual(sent, [], "Cancel says nothing");
  assert.deepStrictEqual(ls(settingsDir(up)), []);
  assert.strictEqual(ctx.DLZMOD_settingsState.pending, null);
  assert.deepStrictEqual(ls(r.p.stage), [], "no stage");
  assert.strictEqual(ctx.DLZMOD_cmdAllowed(HANDLERS, "DLZMOD_SETTINGS_LOAD", {}, PHONE, ROOTS), "only on the mixer's own screen");
  assert.strictEqual(ctx.DLZMOD_cmdAllowed(HANDLERS, "DLZMOD_SETTINGS_LOAD", {}, SCREEN, ROOTS), "");
});
test("settings load: a failure answers with a text, leaves no stage and changes nothing", async () => {
  const up = upMedia();
  const r = rig();
  const o = r.o(up);
  const out = logs();
  const open = fs.promises.open;
  try {
    const sent = [];
    let id = await pending(up);
    // the file changed on the card after it was checked
    fs.writeFileSync(path.join(settingsDir(up), "settings.tar"), Buffer.alloc(2000, 3));
    await ctx.DLZMOD_settingsLoad({ id, load: true }, sendTo(sent), () => up.root, o);
    assert.match(sent.pop().data.text, /checksum is wrong/);
    // no room
    id = await pending(up);
    fs.promises.open = async (f, ...a) => {
      const fh = await open(f, ...a);
      if (!String(f).includes("stage")) return fh;
      return Object.assign(fh, { write: () => Promise.reject(Object.assign(new Error("ENOSPC"), { code: "ENOSPC" })) });
    };
    await ctx.DLZMOD_settingsLoad({ id, load: true }, sendTo(sent), () => up.root, o);
    fs.promises.open = open;
    assert.match(sent.pop().data.text, /no room for the settings/);
    assert.deepStrictEqual(ls(r.p.stage), [], "the half-built stage is removed");
    // no boot id
    id = await pending(up);
    fs.rmSync(r.p.boot);
    await ctx.DLZMOD_settingsLoad({ id, load: true }, sendTo(sent), () => up.root, o);
    assert.deepStrictEqual(plain(sent.pop().data), { ok: false, text: "The settings could not be loaded." });
    assert.deepStrictEqual(r.sets, [], "no value changed");
  } finally {
    fs.promises.open = open;
    out.stop();
  }
});
test("settings load: the card's file not removable is logged", async () => {
  const up = upMedia();
  const out = logs();
  const run = ctx.DLZMOD_run;
  ctx.DLZMOD_run = async () => ({ ok: false, out: "", err: "busy" });
  try {
    await ctx.DLZMOD_settingsDrop(up.root, { mounts: up.mounts });
  } finally {
    ctx.DLZMOD_run = run;
    out.stop();
    clearTimeout(ctx.DLZMOD_media().timer);
  }
  assert.ok(out.some((l) => /file on the card not removed/.test(l)));
  assert.ok(!ctx.DLZMOD_updateWrite.running);
});

// the starts after a load
const loaded = (r) => {
  fs.mkdirSync(r.p.stage, { recursive: true });
  ctx.DLZMOD_settingsKeep(r.p, { a: 0 }, "boot-1");
  fs.writeFileSync(r.p.state, JSON.stringify({ a: 5 }));
  return r;
};
const boot = (r, n) => (fs.writeFileSync(r.p.boot, "boot-" + n + "\n"), ctx.DLZMOD_settingsStart(r.p));
const stateA = (r) => JSON.parse(fs.readFileSync(r.p.state, "utf8")).a;
test("settings start: no load before: nothing happens; presets a power cut stopped are removed", async () => {
  const r = rig();
  fs.mkdirSync(path.join(r.p.stage, "stage", "presets"), { recursive: true });
  assert.strictEqual(await boot(r, 1), "none");
  assert.deepStrictEqual(ls(r.p.stage), []);
  assert.strictEqual(stateA(r), 0);
});
test("settings start: two starts without the screen, then the settings from before the load are back", async () => {
  const out = logs();
  try {
    const r = loaded(rig());
    for (let i = 0; i < 3; i++) assert.strictEqual(await boot(r, 1), "none", "the server restarting in one boot counts once");
    for (const n of [2, 2, 3]) assert.strictEqual(await boot(r, n), "none");
    assert.strictEqual(stateA(r), 5);
    assert.strictEqual(await boot(r, 4), "restored");
    assert.strictEqual(stateA(r), 0);
    assert.strictEqual(await boot(r, 5), "none", "once");
    const sent = [];
    ctx.DLZMOD_settingsReached(sendTo(sent), r.p);
    ctx.DLZMOD_settingsReached(sendTo(sent), r.p);
    assert.strictEqual(sent.length, 1, "said once");
    assert.match(sent[0].data.text, /The earlier ones are back/);
    // the screen loads: the trial is over
    const r2 = loaded(rig());
    await boot(r2, 2);
    ctx.DLZMOD_settingsReached(sendTo(sent), r2.p);
    assert.strictEqual(sent.length, 1);
    for (const n of [3, 4, 5]) assert.strictEqual(await boot(r2, n), "none");
    assert.strictEqual(stateA(r2), 5);
    // no boot id: it waits. Nothing here throws into stock's start or the screen's
    const r3 = loaded(rig());
    fs.rmSync(r3.p.boot);
    assert.strictEqual(await ctx.DLZMOD_settingsStart(r3.p), "none");
    fs.rmSync(path.join(r3.p.stage, "tried"));
    assert.strictEqual(await boot(r3, 2), "failed");
    assert.strictEqual(stateA(r3), 5);
    assert.strictEqual(await ctx.DLZMOD_settingsStart(null), "failed");
    ctx.DLZMOD_settingsReached(sendTo(sent), null);
    ctx.DLZMOD_settingsNote({ stage: path.join(r3.dir, "nowhere") }, "x");
  } finally {
    out.stop();
  }
  assert.ok(out.some((l) => /note for the screen not saved/.test(l)));
});
test("settings start: the screen restarting in the load's own start, or a second load, does not end the way back", async () => {
  const out = logs();
  try {
    const r = loaded(rig());
    await boot(r, 1);
    ctx.DLZMOD_settingsReached(sendTo([]), r.p);
    ctx.DLZMOD_settingsKeep(r.p, { a: 5 }, "boot-1");
    for (const n of [2, 3]) assert.strictEqual(await boot(r, n), "none");
    assert.strictEqual(await boot(r, 4), "restored");
    assert.strictEqual(stateA(r), 0, "the state the mixer last started with, not the first load's");
  } finally {
    out.stop();
  }
});
test("settings start: starts after an update are the updater's to judge, not counted against the loaded settings", async () => {
  const out = logs();
  try {
    const r = loaded(rig());
    r.p.update = path.join(r.p.stage, "..", "update");
    fs.mkdirSync(r.p.update, { recursive: true });
    fs.writeFileSync(path.join(r.p.update, "confirm"), "x 0\n");
    for (const n of [2, 3, 4, 5]) assert.strictEqual(await boot(r, n), "none");
    fs.rmSync(path.join(r.p.update, "confirm"));
    for (const n of [6, 7]) assert.strictEqual(await boot(r, n), "none");
    assert.strictEqual(await boot(r, 8), "restored");
  } finally {
    out.stop();
  }
});
test("settings start: the mixer's own paths are the ones stock uses", () => {
  assert.deepStrictEqual(plain(ctx.DLZMOD_settingsPaths()), { state: "/srv/srv_data.json", presets: "/srv/presets",
    stage: "/var/lib/dlzmod-settings", update: "/var/lib/dlzmod-update", boot: "/proc/sys/kernel/random/boot_id" });
  assert.deepStrictEqual(plain(ctx.DLZMOD_settingsKinds()), plain(vm.runInContext("DLZMOD_PRESET_TYPES", ctx)), "every folder stock saves presets in");
  assert.strictEqual(ctx.DLZMOD_settingsModel(true), "xs");
  assert.strictEqual(ctx.DLZMOD_settingsModel(false), "full");
});
