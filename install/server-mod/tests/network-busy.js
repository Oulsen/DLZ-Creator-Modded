// Tests for dlzmod-server-network.js: a status while one runs is dropped, one change at a time
const assert = require("assert");
const { test, plain, fakeNet, sendTo, tmpDir, result, ctx } = require("./harness");
const { DLZMOD_netState: netState, DLZMOD_net: net } = ctx;

test("net status: 'connected (externally)' counts as connected; a status while one runs is dropped", async () => {
  assert.strictEqual(plain(await netState(fakeNet({ state: "connected (externally)" }).run)).wifi, "connected");
  let release;
  const slow = fakeNet();
  const run = (file, args, input) => (args.join(" ").endsWith("device status")
    ? new Promise((r) => (release = () => r(slow.run(file, args, input)))) : slow.run(file, args, input));
  const s1 = [], s2 = [];
  const first = net({ op: "status" }, sendTo(s1), { run });
  await new Promise((r) => setTimeout(r, 10));
  await net({ op: "status" }, sendTo(s2), { run });
  assert.deepStrictEqual(s2, []);
  release();
  await first;
  assert.strictEqual(s1.length, 1);
  const s3 = [];
  await net({ op: "status" }, sendTo(s3), fakeNet());
  assert.strictEqual(s3.length, 1, "next poll answered again");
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
