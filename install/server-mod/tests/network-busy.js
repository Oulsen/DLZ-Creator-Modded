// Tests for dlzmod-server-network.js: a status while one runs is dropped, one change at a time
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { test, plain, fakeNet, sendTo, remoteTo, tmpDir, result, ctx } = require("./harness");
const { DLZMOD_netState: netState, DLZMOD_net: net } = ctx;

test("net status: 'connected (externally)' counts as connected; a status while one runs is dropped", async () => {
  assert.strictEqual(plain(await netState(fakeNet({ state: "connected (externally)" }).run)).wifi, "connected");
  let release;
  const slow = fakeNet();
  const run = (file, args, input) => (args.join(" ").endsWith("device status")
    ? new Promise((r) => (release = () => r(slow.run(file, args, input)))) : slow.run(file, args, input));
  const s1 = [], s2 = [];
  const links = slow.links;
  const first = net({ op: "status" }, sendTo(s1), { run, links });
  await new Promise((r) => setTimeout(r, 10));
  await net({ op: "status" }, sendTo(s2), { run, links });
  assert.deepStrictEqual(s2, []);
  release();
  await first;
  assert.strictEqual(s1.length, 1);
  const s3 = [];
  await net({ op: "status" }, sendTo(s3), fakeNet());
  assert.strictEqual(s3.length, 1, "next poll answered again");
});
// a mixer whose interfaces (links) and clock (ms) the test moves; asked: how often programs ran since the last look
const pollRig = (o = {}) => {
  const f = fakeNet(o), rig = { links: f.links(), ms: 0, o: o, opts: f };
  const opts = Object.assign(f, { links: () => rig.links, now: () => rig.ms, dir: tmpDir("poll") });
  rig.status = async () => {
    const sent = [], before = f.calls.length;
    await net({ op: "status" }, sendTo(sent), opts);
    return { asked: f.calls.length > before, data: sent[0].data };
  };
  rig.net = (a) => net(a, sendTo([]), opts);
  return rig;
};
test("net status: programs only after 30 s or when the interfaces change; the mixer's own part is always new", async () => {
  const rig = pollRig();
  const first = await rig.status();
  assert.strictEqual(first.asked, true);
  rig.ms = 29000;
  const second = await rig.status();
  assert.strictEqual(second.asked, false);
  assert.deepStrictEqual(second.data, first.data, "the same answer");
  ctx.DLZMOD_netRun.sshBusy = "on";
  try {
    assert.strictEqual((await rig.status()).data.sshBusy, "on");
  } finally {
    ctx.DLZMOD_netRun.sshBusy = "";
  }
  rig.ms = 30000;
  assert.strictEqual((await rig.status()).asked, true, "30 s old");
  rig.links = { key: "b", wireless: true };
  assert.strictEqual((await rig.status()).asked, true, "a stick, a connect, an address");
  assert.strictEqual((await rig.status()).asked, false);
});
test("net status: asked every time while the Wi-Fi is on its way, and again after a change", async () => {
  for (const state of ["connecting (configuring)", "unavailable"]) {
    const rig = pollRig({ state });
    await rig.status();
    assert.strictEqual((await rig.status()).asked, true, state);
    rig.o.state = "disconnected";
    await rig.status();
    const last = await rig.status();
    assert.deepStrictEqual([last.asked, last.data.wifi], [false, "disconnected"]);
  }
  const plugged = pollRig({ nostick: true });
  await plugged.status();
  assert.strictEqual((await plugged.status()).asked, false, "no stick: kept");
  plugged.links = { key: "stick", wireless: true };
  await plugged.status();
  assert.strictEqual((await plugged.status()).asked, true, "the kernel has the stick, NetworkManager not yet");
  const rig = pollRig();
  assert.strictEqual((await rig.status()).data.ssh, false);
  rig.o.ssh = true;
  await rig.net({ op: "forget", ssid: "Cafe" });
  assert.strictEqual((await rig.status()).data.ssh, true, "the change's own status, kept since");
});
test("net status: an nmcli that fails is asked again at the next poll", async () => {
  for (const what of ["device status", "--rescan no", "device show wlan0"]) {
    const rig = pollRig({ nostick: false }), run = rig.opts.run;
    let failing = true;
    rig.opts.run = (file, args, ...rest) => (failing && args.join(" ").endsWith(what)
      ? Promise.resolve({ ok: false, out: "", err: "timeout" }) : run(file, args, ...rest));
    await rig.status();
    failing = false;
    const next = await rig.status();
    assert.deepStrictEqual([next.asked, next.data.ssid, next.data.ip], [true, "Home:Net", "192.168.1.42"], what);
  }
});
test("net status: an answer from before a change finished is not kept", async () => {
  const f = fakeNet(), kept = ctx.DLZMOD_netRun;
  let release;
  const slow = (file, args) => (args.join(" ").endsWith("device status")
    ? new Promise((r) => (release = () => r(f.run(file, args)))) : f.run(file, args));
  const status = ctx.DLZMOD_netProbeKept(slow, f.links, () => 0);
  await net({ op: "forget", ssid: "Cafe" }, sendTo([]), Object.assign(fakeNet(), { dir: tmpDir("late") }));
  const after = kept.probe;
  release();
  await status;
  assert.ok(after, "the change's own status is kept");
  assert.strictEqual(kept.probe, null, "the late one is not, the next poll asks");
});
test("net links: the interfaces' state, different after a carrier change; no folder, no error", () => {
  const dir = tmpDir("links"), file = (n) => path.join(dir, "wlan0", n);
  fs.mkdirSync(path.join(dir, "wlan0"));
  fs.writeFileSync(file("operstate"), "up\n");
  fs.writeFileSync(file("carrier_changes"), "1\n");
  const one = ctx.DLZMOD_netLinks(dir).key;
  assert.deepStrictEqual(plain(ctx.DLZMOD_netLinks(dir)), { key: one, wireless: false });
  fs.writeFileSync(file("carrier_changes"), "3\n");
  assert.notStrictEqual(ctx.DLZMOD_netLinks(dir).key, one, "down and up again between two looks");
  fs.mkdirSync(file("phy80211"));
  assert.strictEqual(ctx.DLZMOD_netLinks(dir).wireless, true);
  assert.strictEqual(ctx.DLZMOD_netLinks(path.join(dir, "none")).wireless, false);
});
test("net status for Remote Control: its part alone, no program run; another device gets the empty one", async () => {
  const f = fakeNet(), sent = [], phone = [];
  await net({ op: "status", only: "pair" }, sendTo(sent), f);
  assert.deepStrictEqual([Object.keys(sent[0].data).sort(), f.calls.length], [["only", "pair"], 0]);
  await net({ op: "status", only: "pair" }, remoteTo(phone), f);
  assert.deepStrictEqual([phone[0].data.remote, phone[0].data.pair], [true, undefined], "no PIN to a phone");
});
test("net: one change at a time, unknown actions refused", async () => {
  const dir = tmpDir("busy");
  let release;
  const slow = fakeNet();
  const run = (file, args, input) => (args.includes("up") ? new Promise((r) => (release = () => r({ ok: true, out: "", err: "" }))) : slow.run(file, args, input));
  const s1 = [], s2 = [], s3 = [];
  const first = net({ op: "connect", ssid: "Cafe", security: "open" }, sendTo(s1), { run, dir });
  await new Promise((r) => setTimeout(r, 20));
  await net({ op: "forget", ssid: "Cafe" }, sendTo(s2), { run, dir });
  assert.deepStrictEqual(result(s2), [{ ok: false, text: "Still busy with the last change, try again in a moment" }]);
  release();
  await first;
  assert.strictEqual(result(s1)[0].ok, true);
  await net({ op: "reboot" }, sendTo(s3), { run, dir });
  assert.deepStrictEqual(result(s3), [{ ok: false, text: "Unknown network action" }]);
});
