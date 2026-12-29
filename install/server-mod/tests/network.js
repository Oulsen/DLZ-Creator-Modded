// Tests for dlzmod-server-network.js and dlzmod-server-wifi.js: the Network / Time tab, Wi-Fi connect and forget, SSH
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { ctx, test, plain, SCAN, sendTo, fakeNet, tmpDir, result, local, remoteTo, HOSTS_XS } = require("./harness");

// The network commands. fakeNet: a pretend nmcli/systemctl that records every call (program, args, stdin)
const { DLZMOD_nmSplit: nmSplit, DLZMOD_wifiSecurity: wifiSec, DLZMOD_wifiParseList: parseList,
  DLZMOD_wifiPskOk: pskOk, DLZMOD_sshPasswordOk: sshPwOk, DLZMOD_wifiKeyfile: keyfile,
  DLZMOD_wifiFile: wifiFile, DLZMOD_wifiSaved: wifiSaved, DLZMOD_net: net, DLZMOD_netState: netState } = ctx;
const noSecret = (calls, secret) => {
  for (const c of calls) assert.ok(!c.args.some((x) => x.includes(secret)), "secret in the arguments of " + c.file);
};

test("nmcli -t fields: escaped colons and backslashes", () => {
  assert.deepStrictEqual([...nmSplit("*:Home\\:Net:74:WPA2")], ["*", "Home:Net", "74", "WPA2"]);
  assert.deepStrictEqual([...nmSplit(" :a\\\\b:1:")], [" ", "a\\b", "1", ""]);
});
test("wifi security from nmcli's column", () => {
  assert.deepStrictEqual(["", "--", "WPA2", "WPA1 WPA2", "WPA2 WPA3", "WPA3", "WEP", "WPA2 802.1X"].map(wifiSec),
    ["open", "open", "wpa-psk", "wpa-psk", "wpa-psk", "sae", "unsupported", "unsupported"]);
});
test("wifi list: one entry per name, connected first, then by signal, hidden left out", () => {
  const l = plain(parseList(SCAN, ["Cafe"]));
  assert.deepStrictEqual(l.map((n) => n.ssid), ["Home:Net", "Studio 5G", "Cafe", "Office", "New"]);
  assert.strictEqual(l[0].active, true);
  assert.strictEqual(l[1].signal, 82);
  assert.strictEqual(l[2].known, true);
  assert.strictEqual(l[2].security, "open");
});
test("wifi list: a name with a line break cannot add rows or fake the connected one", () => {
  // what nmcli -t prints for an access point named "x\n*:Fake:99:WPA2\n" (its ":" escaped), a name
  // with a tab, and the unescaped form for good measure
  const evil = " :x\n*\\:Fake\\:99\\:WPA2\n:74:WPA2\n :Tab\tName:50:WPA2\n *:Fake2:99:WPA2:74:WPA2\n";
  const l = plain(parseList(evil + " :Real:60:WPA2\n"));
  assert.deepStrictEqual(l.map((n) => n.ssid), ["Real"]);
  assert.ok(!l.some((n) => n.active));
});
test("password checks", () => {
  assert.ok(pskOk("12345678") && pskOk("x".repeat(63)) && pskOk("a".repeat(64)) && pskOk(" sp ace \\ \"#;"));
  assert.ok(!pskOk("1234567") && !pskOk("x".repeat(64)) && !pskOk("line\nbreak!") && !pskOk("café-café") && !pskOk(undefined));
  assert.ok(sshPwOk("abcdefgh") && sshPwOk("x".repeat(64)) && !sshPwOk("short") && !sshPwOk("x".repeat(65)) && !sshPwOk("a\nbcdefgh"));
});
test("keyfile: name as bytes, password escaped, open networks without a security part", () => {
  const k = keyfile("Café 5G", "wpa-psk", " a\\b c ", "0123abcd-0000-4000-8000-000000000000");
  assert.ok(k.includes("\nssid=67;97;102;195;169;32;53;71;\n"));
  assert.ok(k.includes("\nkey-mgmt=wpa-psk\npsk=\\sa\\\\b\\sc\\s\n"));
  assert.ok(k.includes("\nuuid=0123abcd-0000-4000-8000-000000000000\n") && k.includes("\nautoconnect=true\n"));
  assert.ok(!keyfile("Cafe", "open", "", "0123abcd-x").includes("wifi-security"));
  assert.ok(!keyfile("Cafe", "open", "", "0123abcd-x").includes("psk"));
});
test("net status: stick, network, address, SSH", async () => {
  const sent = [];
  await net({ op: "status" }, sendTo(sent), fakeNet({ ssh: true }));
  const pair = sent[0].data.pair;
  delete sent[0].data.pair;
  assert.strictEqual(sent[0].data.osc.on, false, "OSC's page");
  delete sent[0].data.osc;
  assert.deepStrictEqual(sent, [{ cmd: "DLZMOD_NET_STATE", id: 0, data:
    { stick: true, wifi: "connected", ssid: "Home:Net", signal: 74, ip: "192.168.1.42", ssh: true, sshKeep: false,
      sshBusy: "", diag: false, name: "mackie-dlz-creator-xs", nameDefault: "mackie-dlz-creator-xs" } }]);
  assert.deepStrictEqual(Object.keys(pair).sort(), ["code", "devices", "ips", "on", "own", "pairings", "pin", "stopped", "wait"], "the Remote Control panel's status");
  const s2 = plain(await netState(fakeNet({ nostick: true }).run));
  assert.strictEqual(s2.stick, false);
  assert.strictEqual(plain(await netState(fakeNet({ state: "connecting (getting IP configuration)" }).run)).wifi, "connecting");
});
test("net scan: list with saved networks marked; a failed scan says so", async () => {
  const dir = tmpDir("scan");
  fs.writeFileSync(wifiFile("Cafe", dir), "[connection]\nuuid=u-1\n");
  const sent = [];
  await net({ op: "scan" }, sendTo(sent), Object.assign(fakeNet(), { dir }));
  assert.strictEqual(sent[0].cmd, "DLZMOD_WIFI_LIST");
  assert.deepStrictEqual(sent[0].data.networks.filter((n) => n.known).map((n) => n.ssid), ["Cafe"]);
  const s2 = [];
  await net({ op: "scan" }, sendTo(s2), Object.assign(fakeNet({ scanFails: true }), { dir }));
  assert.deepStrictEqual(s2[0].data, { networks: [], error: "No Wi-Fi networks found" });
});
test("net connect: keyfile written root-only, loaded and brought up by uuid; password never in arguments", async () => {
  const dir = tmpDir("conn");
  const f = fakeNet();
  const sent = [];
  await net({ op: "connect", ssid: "Studio 5G", security: "wpa-psk", password: "s3cret pass" }, sendTo(sent), Object.assign(f, { dir }));
  assert.deepStrictEqual(result(sent), [{ ok: true, text: "Connected to Studio 5G" }]);
  const file = wifiFile("Studio 5G", dir);
  const k = fs.readFileSync(file, "utf8");
  assert.ok(k.includes("psk=s3cret\\spass\n"));
  if (process.platform !== "win32") assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
  const uuid = /^uuid=(.+)$/m.exec(k)[1];
  assert.deepStrictEqual(plain(wifiSaved(dir)), { "Studio 5G": uuid });
  assert.ok(f.calls.some((c) => c.args.join(" ") === "connection load " + file));
  assert.ok(f.calls.some((c) => c.args.join(" ") === "--wait 45 connection up uuid " + uuid));
  noSecret(f.calls, "s3cret");
  assert.ok(f.calls.every((c) => !c.input || !c.input.includes("s3cret")));
  assert.strictEqual(sent[sent.length - 1].cmd, "DLZMOD_NET_STATE");
  assert.deepStrictEqual(fs.readdirSync(dir).filter((n) => n.includes("dlzmod-new")), []);
});
test("net connect: a wrong password leaves nothing behind", async () => {
  const dir = tmpDir("wrong");
  const f = fakeNet({ wrong: true });
  const sent = [];
  await net({ op: "connect", ssid: "Home:Net", security: "wpa-psk", password: "wrongpass" }, sendTo(sent), Object.assign(f, { dir }));
  assert.deepStrictEqual(result(sent), [{ ok: false, text: "Could not connect to Home:Net.\nCheck the password." }]);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
  assert.ok(f.calls.some((c) => /^connection delete uuid /.test(c.args.join(" "))));
});
test("net connect: reconnecting replaces the saved network; open networks need no password", async () => {
  const dir = tmpDir("again");
  const opts = Object.assign(fakeNet(), { dir });
  await net({ op: "connect", ssid: "Cafe", security: "open" }, local(() => {}), opts);
  const first = wifiSaved(dir).Cafe;
  await net({ op: "connect", ssid: "Cafe", security: "open", password: "ignored" }, local(() => {}), opts);
  assert.ok(wifiSaved(dir).Cafe && wifiSaved(dir).Cafe !== first);
  assert.strictEqual(fs.readdirSync(dir).length, 1);
  assert.ok(!fs.readFileSync(wifiFile("Cafe", dir), "utf8").includes("ignored"));
});
test("net connect: bad input refused before anything is written or run", async () => {
  const dir = tmpDir("bad");
  for (const a of [{ ssid: "", security: "open" }, { ssid: "x".repeat(33), security: "open" },
    { ssid: "Office", security: "unsupported", password: "12345678" }, { ssid: "New", security: "sae", password: "short" },
    { ssid: "New", security: "wpa-psk\nkey-mgmt=none", password: "12345678" }]) {
    const f = fakeNet();
    const sent = [];
    await net(Object.assign({ op: "connect" }, a), sendTo(sent), Object.assign(f, { dir }));
    assert.strictEqual(result(sent)[0].ok, false, JSON.stringify(a));
    assert.ok(!f.calls.some((c) => c.args.includes("load") || c.args.includes("up")));
  }
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});
test("net connect: refused without a working stick, nothing written", async () => {
  for (const [o, text] of [[{ nostick: true }, "No working Wi-Fi stick in the USB port"],
    [{ state: "unavailable" }, "The Wi-Fi stick is not ready yet"]]) {
    const dir = tmpDir("nostick");
    const f = fakeNet(o);
    const sent = [];
    await net({ op: "connect", ssid: "Cafe", security: "open" }, sendTo(sent), Object.assign(f, { dir }));
    assert.deepStrictEqual(result(sent), [{ ok: false, text }]);
    assert.deepStrictEqual(fs.readdirSync(dir), []);
    assert.ok(!f.calls.some((c) => c.args.includes("load") || c.args.includes("up")));
  }
});
test("net forget: connection deleted and file removed", async () => {
  const dir = tmpDir("forget");
  const opts = Object.assign(fakeNet(), { dir });
  await net({ op: "connect", ssid: "Cafe", security: "open" }, local(() => {}), opts);
  const sent = [];
  await net({ op: "forget", ssid: "Cafe" }, sendTo(sent), opts);
  assert.deepStrictEqual(result(sent), [{ ok: true, text: "Forgot Cafe" }]);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});
// SSH markers in a temporary folder (on the mixer: /run and /var/lib/dlzmod-ssh)
const sshMarks = () => {
  const d = tmpDir("sshmark");
  return { sshOnFlag: d + "/run-ssh-on", sshKeepFile: d + "/lib/keep-on" };
};
test("net ssh on: password only on chpasswd's stdin, flushed, password login allowed, host keys, enable; off disables", async () => {
  const sshdDir = tmpDir("sshd");
  fs.writeFileSync(sshdDir + "/10-dlzmod.conf", "PasswordAuthentication no\n");
  fs.writeFileSync(sshdDir + "/50-other.conf", "x\n");
  const marks = sshMarks();
  const f = Object.assign(fakeNet(), { sshdDir }, marks);
  // the unit's condition needs the run marker when enable --now starts it
  let markedAtEnable = null;
  const run0 = f.run;
  f.run = async (file, args, input, timeout) => {
    if (args.join(" ") === "enable --now ssh") markedAtEnable = fs.existsSync(marks.sshOnFlag);
    return run0(file, args, input, timeout);
  };
  const sent = [];
  await net({ op: "ssh", on: true, password: "root pass 1" }, sendTo(sent), f);
  assert.strictEqual(markedAtEnable, true, "run marker written before enable --now");
  assert.deepStrictEqual(result(sent), [{ ok: true, text: "Remote Login is on.\nLog in as root with the new password." }]);
  assert.deepStrictEqual(f.calls.filter((c) => !/nmcli|is-active/.test(c.file + c.args.join(" "))).map((c) => [c.file, c.args.join(" ")]),
    [["/usr/sbin/chpasswd", ""], ["/bin/sync", ""], ["/usr/bin/ssh-keygen", "-A"], ["/bin/systemctl", "enable --now ssh"], ["/bin/sync", ""]]);
  assert.strictEqual(f.calls.find((c) => c.file === "/usr/sbin/chpasswd").input, "root:root pass 1\n");
  assert.ok(f.calls.find((c) => c.file === "/usr/bin/ssh-keygen").timeout >= 150000, "ssh-keygen needs minutes on this CPU");
  assert.deepStrictEqual(fs.readdirSync(sshdDir), ["50-other.conf"]);
  assert.ok(fs.existsSync(marks.sshOnFlag), "the run marker lets ssh.service start this boot");
  noSecret(f.calls, "root pass");
  fs.mkdirSync(path.dirname(marks.sshKeepFile));
  fs.writeFileSync(marks.sshKeepFile, "");
  const f2 = Object.assign(fakeNet(), marks);
  const s2 = [];
  await net({ op: "ssh", on: false }, sendTo(s2), f2);
  assert.deepStrictEqual(result(s2), [{ ok: true, text: "Remote Login is off" }]);
  assert.ok(f2.calls.some((c) => c.args.join(" ") === "disable --now ssh"));
  assert.ok(!fs.existsSync(marks.sshOnFlag) && !fs.existsSync(marks.sshKeepFile), "off drops both markers");
});
test("net ssh off: markers dropped even when systemctl fails, so it stays off at the next start", async () => {
  const marks = sshMarks();
  fs.writeFileSync(marks.sshOnFlag, "");
  fs.mkdirSync(path.dirname(marks.sshKeepFile));
  fs.writeFileSync(marks.sshKeepFile, "");
  const sent = [];
  await net({ op: "ssh", on: false }, sendTo(sent), Object.assign(fakeNet({ fail: "systemctl" }), marks));
  assert.deepStrictEqual(result(sent), [{ ok: false, text: "Could not turn Remote Login off" }]);
  assert.ok(!fs.existsSync(marks.sshOnFlag) && !fs.existsSync(marks.sshKeepFile));
});
test("net ssh on: a failed start takes the run marker back", async () => {
  const marks = sshMarks();
  const f = Object.assign(fakeNet(), marks);
  const run0 = f.run;
  f.run = async (file, args, input, timeout) => args.join(" ") === "enable --now ssh"
    ? { ok: false, out: "", err: "failed" } : run0(file, args, input, timeout);
  const sent = [];
  await net({ op: "ssh", on: true, password: "longenough" }, sendTo(sent), f);
  assert.deepStrictEqual(result(sent), [{ ok: false, text: "Could not turn Remote Login on" }]);
  assert.ok(!fs.existsSync(marks.sshOnFlag));
});
test("net ssh: a status while SSH is being set up or switched off says so, and not after it is done", async () => {
  for (const [a, step, busy] of [[{ op: "ssh", on: true, password: "longenough" }, "-A", "on"],
    [{ op: "ssh", on: false }, "disable --now ssh", "off"]]) {
    let release;
    const f = Object.assign(fakeNet(), sshMarks());
    const run0 = f.run;
    f.run = (file, args, input, timeout) => (args.join(" ") === step
      ? new Promise((r) => (release = () => r(run0(file, args, input, timeout)))) : run0(file, args, input, timeout));
    const s1 = [], s2 = [], s3 = [];
    const change = net(a, sendTo(s1), f);
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(release, "the change reached " + step);
    await net({ op: "status" }, sendTo(s2), f);
    assert.strictEqual(s2[0].data.sshBusy, busy, a.on ? "setting up" : "switching off");
    release();
    await change;
    const states = s1.filter((m) => m.cmd === "DLZMOD_NET_STATE");
    assert.strictEqual(states[states.length - 1].data.sshBusy, "", "the state after the change is not busy");
    await net({ op: "status" }, sendTo(s3), f);
    assert.strictEqual(s3[0].data.sshBusy, "");
  }
  const s4 = [];
  await net({ op: "ssh", on: true, password: "short" }, sendTo(s4), Object.assign(fakeNet(), sshMarks()));
  assert.strictEqual(s4.find((m) => m.cmd === "DLZMOD_NET_STATE").data.sshBusy, "", "a refused change leaves nothing busy");
});
test("net ssh keep off: also while SSH is not running (a marker left behind), and fine without one", async () => {
  const marks = sshMarks();
  fs.mkdirSync(path.dirname(marks.sshKeepFile));
  fs.writeFileSync(marks.sshKeepFile, "");
  const sent = [];
  await net({ op: "sshKeep", on: false }, sendTo(sent), Object.assign(fakeNet({ ssh: false }), marks));
  assert.deepStrictEqual(result(sent), [{ ok: true, text: "Remote Login turns off at the next start" }]);
  assert.ok(!fs.existsSync(marks.sshKeepFile));
  const s2 = [];
  const errors = [];
  const err0 = console.error;
  console.error = (...a) => errors.push(a.join(" "));
  try {
    await net({ op: "sshKeep", on: false }, sendTo(s2), Object.assign(fakeNet({ ssh: false }), sshMarks()));
  } finally {
    console.error = err0;
  }
  assert.strictEqual(result(s2)[0].ok, true);
  assert.deepStrictEqual(errors, [], "no folder flush without a marker");
});
test("net ssh keep off: a marker the card cannot remove is said, not taken for off", async () => {
  const marks = sshMarks();
  fs.mkdirSync(marks.sshKeepFile, { recursive: true });   // (a folder: unlink fails, as on a read-only card)
  const sent = [], said = [];
  const err0 = ctx.console.error;
  ctx.console.error = (...a) => said.push(a.join(" "));
  try {
    await net({ op: "sshKeep", on: false }, sendTo(sent), Object.assign(fakeNet({ ssh: true }), marks));
  } finally {
    ctx.console.error = err0;
  }
  assert.deepStrictEqual(result(sent), [{ ok: false, text: "The card could not save it:\nRemote Login is on again at the next start." }]);
  assert.strictEqual(said.length, 1);
  assert.match(said[0], /keep-on marker not removed/);
});
test("net ssh keep on: only while SSH runs, a root-only file on the card, shown in the status; off removes it", async () => {
  const marks = sshMarks();
  const s1 = [];
  await net({ op: "sshKeep", on: true }, sendTo(s1), Object.assign(fakeNet({ ssh: false }), marks));
  assert.deepStrictEqual(result(s1), [{ ok: false, text: "Turn Remote Login on first" }]);
  assert.ok(!fs.existsSync(marks.sshKeepFile));
  const s2 = [];
  await net({ op: "sshKeep", on: true }, sendTo(s2), Object.assign(fakeNet({ ssh: true }), marks));
  assert.deepStrictEqual(result(s2), [{ ok: true, text: "Remote Login stays on after a restart" }]);
  assert.ok(fs.existsSync(marks.sshKeepFile));
  if (process.platform !== "win32") assert.strictEqual(fs.statSync(marks.sshKeepFile).mode & 0o777, 0o600);
  assert.strictEqual(s2.filter((m) => m.cmd === "DLZMOD_NET_STATE").pop().data.sshKeep, true);
  const s3 = [];
  await net({ op: "sshKeep", on: false }, sendTo(s3), Object.assign(fakeNet({ ssh: true }), marks));
  assert.deepStrictEqual(result(s3), [{ ok: true, text: "Remote Login turns off at the next start" }]);
  assert.ok(!fs.existsSync(marks.sshKeepFile));
});
test("net ssh on: short password refused, a failing step stops before SSH starts", async () => {
  const f = fakeNet();
  const sent = [];
  await net({ op: "ssh", on: true, password: "short" }, sendTo(sent), f);
  assert.strictEqual(result(sent)[0].ok, false);
  assert.ok(!f.calls.some((c) => /chpasswd|systemctl$/.test(c.file) && c.args[0] !== "is-active"));
  const f2 = fakeNet({ fail: "chpasswd" });
  const s2 = [];
  await net({ op: "ssh", on: true, password: "longenough" }, sendTo(s2), f2);
  assert.deepStrictEqual(result(s2), [{ ok: false, text: "Could not set the password" }]);
  assert.ok(!f2.calls.some((c) => c.args.join(" ") === "enable --now ssh"));
});
test("net: from another device on the network only the status, nothing changed or run", async () => {
  const dir = tmpDir("remote");
  for (const a of [{ op: "ssh", on: true, password: "takeover1" }, { op: "ssh", on: false }, { op: "sshKeep", on: true },
    { op: "connect", ssid: "Cafe", security: "open" }, { op: "forget", ssid: "Cafe" }, { op: "diag", on: true },
    { op: "diag", on: false }, { op: "hostname", name: "studio" }]) {
    const f = Object.assign(fakeNet(), { dir });
    const sent = [];
    await net(a, remoteTo(sent), f);
    assert.deepStrictEqual(result(sent).map((r) => ({ ok: r.ok, text: r.text })),
      [{ ok: false, text: "Network settings can only be changed\non the mixer's own screen." }], a.op);
    assert.strictEqual(result(sent)[0].title, a.op === "diag" ? "Diagnostic Logging" : a.op === "hostname" ? "Mixer Name" : undefined,
      a.op + ": its own title");
    assert.strictEqual(fs.readFileSync(f.hostsFile, "utf8"), HOSTS_XS, a.op + ": the hosts file stays");
    assert.deepStrictEqual(f.calls, [], a.op + ": something ran");
  }
  const f = fakeNet();
  const s1 = [];
  await net({ op: "scan" }, remoteTo(s1), f);
  assert.deepStrictEqual(s1[0].data, { networks: [], error: "Only on the mixer's own screen" });
  assert.deepStrictEqual(f.calls, []);
  const s2 = [];
  const f2 = fakeNet({ ssh: true });
  await net({ op: "status" }, remoteTo(s2), f2);
  assert.strictEqual(s2[0].cmd, "DLZMOD_NET_STATE");
  assert.deepStrictEqual(plain(s2[0].data), { stick: false, wifi: "", ssid: "", signal: 0, ip: "", ssh: false, sshKeep: false,
    unknown: true, remote: true }, "no network name, address or SSH state for another device");
  assert.deepStrictEqual(f2.calls, [], "status for another device: nothing ran");
  const s3 = [];
  await net({ op: "ssh", on: false }, Object.assign((m) => s3.push(plain(m)), { dlzmodLocal: "yes" }), fakeNet());
  assert.strictEqual(result(s3)[0].ok, false, "only a true stamp counts");
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});
