// Tests for dlzmod-server-hostname.js: Mixer Name
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { fakeNet, sendTo, result, test, ctx, HOSTS_XS, tmpDir } = require("./harness");
const { DLZMOD_net: net } = ctx;

// Mixer Name (#17)
const nameTest = async (typed, o = {}) => {
  const f = fakeNet(o);
  const sent = [];
  await net({ op: "hostname", name: typed }, sendTo(sent), f);
  return { f, sent, res: result(sent), hosts: fs.readFileSync(f.hostsFile, "utf8"),
    prog: f.calls.filter((c) => /hostnamectl|systemctl/.test(c.file) && c.args[0] !== "is-active").map((c) => c.file + " " + c.args.join(" ")) };
};
test("mixer name: what the owner types becomes a hostname label", () => {
  const c = ctx.DLZMOD_hostClean;
  assert.strictEqual(c("Studio A"), "studio-a");
  assert.strictEqual(c("  My_Mixer 2 "), "my-mixer-2");
  assert.strictEqual(c("Caf\u00e9 #1!"), "caf-1");
  assert.strictEqual(c("--a--b--"), "a-b");
  assert.strictEqual(c("x".repeat(80)).length, 63);
  assert.strictEqual(c("a".repeat(62) + "-b"), "a".repeat(62), "no hyphen left at the end after the cut");
  assert.strictEqual(c("!!! ???"), "");
  assert.strictEqual(c("a;rm -rf /"), "arm-rf");
  assert.strictEqual(c(undefined), "");
  for (const n of ["a", "studio-1", "x".repeat(63), "9"]) assert.ok(ctx.DLZMOD_hostValid(n), n);
  for (const n of ["", "-a", "a-", "a b", "A", "x".repeat(64), "a.b", "ä", undefined]) assert.ok(!ctx.DLZMOD_hostValid(n), String(n));
});
test("mixer name: /etc/hosts changes the name only, every other line byte for byte", () => {
  const w = ctx.DLZMOD_hostsRewrite;
  assert.strictEqual(w(HOSTS_XS, "mackie-dlz-creator-xs", "studio"),
    "127.0.0.1   localhost\n127.0.1.1   studio\n::1         localhost studio ip6-localhost ip6-loopback\nfe00::0     ip6-localnet\n");
  const odd = "# my notes mackie-dlz-creator-xs\r\n127.0.0.1\tlocalhost\r\n\r\n10.0.0.5 nas mackie-dlz-creator-xs-old\r\n";
  const r = w(odd, "mackie-dlz-creator-xs", "studio");
  assert.ok(r.startsWith(odd), "comments, CRLF, tabs and other names untouched");
  assert.ok(r.endsWith("127.0.1.1   studio\n"), "a missing 127.0.1.1 line is added");
  assert.strictEqual(w("127.0.0.1 localhost\n127.0.1.1 old-stale\n", "mackie-dlz-creator-xs", "studio"),
    "127.0.0.1 localhost\n127.0.1.1 old-stale studio\n", "a stale 127.0.1.1 line gets the name too");
  assert.strictEqual(w("127.0.0.1 localhost", "x", "studio"), "127.0.0.1 localhost\n127.0.1.1   studio\n", "no final newline");
  assert.strictEqual(w("", "x", "studio"), "127.0.1.1   studio\n");
  const done = HOSTS_XS.replace(/mackie-dlz-creator-xs/g, "studio");
  assert.strictEqual(w(done, "studio", "studio"), done, "already right: unchanged");
  assert.strictEqual(w("127.0.0.1 localhost\n  127.0.1.1 stale # added by me\n", "x", "studio"),
    "127.0.0.1 localhost\n  127.0.1.1 stale studio # added by me\n", "leading space and a comment: the name goes before the comment");
  assert.strictEqual(w("\t127.0.1.1\tmackie-dlz-creator-xs\t# me\r\n", "mackie-dlz-creator-xs", "studio"),
    "\t127.0.1.1\tstudio\t# me\r\n", "an indented line is still the 127.0.1.1 line, no second one");
});
test("mixer name: set from the screen: hosts file, hostnamectl, avahi, in that order", async () => {
  const r = await nameTest("Studio A");
  assert.deepStrictEqual(r.prog, ["/usr/bin/hostnamectl set-hostname studio-a", "/bin/systemctl try-restart avahi-daemon"]);
  assert.ok(r.hosts.includes("127.0.1.1   studio-a\n") && r.hosts.includes("127.0.0.1   localhost\n"));
  assert.strictEqual(r.res.length, 1);
  assert.strictEqual(r.res[0].ok, true);
  assert.ok(r.res[0].text.includes("studio-a.local"), "shows the cleaned name");
  assert.strictEqual(r.res[0].title, "Mixer Name");
  assert.strictEqual(r.sent.filter((m) => m.cmd === "DLZMOD_NET_STATE").length, 1, "the status follows");
  assert.deepStrictEqual(fs.readdirSync(path.dirname(r.f.hostsFile)).sort(), ["dlzlite", "hosts"], "no temp file left");
});
test("mixer name: empty goes back to the stock name of the model", async () => {
  const xs = await nameTest("   ", { host: "studio", hosts: HOSTS_XS.replace(/mackie-dlz-creator-xs/g, "studio") });
  assert.deepStrictEqual(xs.prog[0], "/usr/bin/hostnamectl set-hostname mackie-dlz-creator-xs");
  assert.ok(xs.res[0].text.startsWith("Back to the original name") && xs.res[0].ok);
  const full = await nameTest("", { xs: false, host: "studio" });
  assert.deepStrictEqual(full.prog[0], "/usr/bin/hostnamectl set-hostname mackie-dlz-creator");
  assert.strictEqual(ctx.DLZMOD_hostDefault({ lite: fakeNet({ xs: false }).liteFile }), "mackie-dlz-creator");
});
test("mixer name: unusable or odd input is refused before anything runs", async () => {
  for (const typed of ["!!!", "---", "???", "localhost", 42, null, { x: 1 }]) {
    const r = await nameTest(typed);
    assert.strictEqual(r.res[0].ok, false, JSON.stringify(typed));
    assert.deepStrictEqual(r.prog, [], JSON.stringify(typed));
    assert.strictEqual(r.hosts, HOSTS_XS, JSON.stringify(typed));
  }
  assert.strictEqual((await nameTest("localhost")).res[0].text, "That name cannot be used.");
  for (const typed of ["ip6-localhost", "IP6 Loopback", "ip6-localnet"]) {
    const r = await nameTest(typed);
    assert.strictEqual(r.res[0].text, "That name cannot be used.", typed);
    assert.strictEqual(r.prog.length, 0, typed);
    assert.strictEqual(r.hosts, HOSTS_XS, typed);
  }
  assert.ok(/Not a usable name/.test((await nameTest("!!!")).res[0].text));
});
test("mixer name: a shell-looking entry is only ever a plain label in the arguments", async () => {
  const r = await nameTest("a; reboot $(id) `x`");
  assert.deepStrictEqual(r.prog[0], "/usr/bin/hostnamectl set-hostname a-reboot-id-x");
  assert.ok(!/[;$`]/.test(r.hosts));
});
test("mixer name: the name it already has changes nothing", async () => {
  const r = await nameTest("Mackie-DLZ-Creator-XS");
  assert.deepStrictEqual(r.prog, []);
  assert.strictEqual(r.res[0].ok, true);
  assert.strictEqual(r.hosts, HOSTS_XS);
});
test("mixer name: a failing hostnamectl puts /etc/hosts back and says so", async () => {
  const r = await nameTest("studio", { fail: "hostnamectl" });
  assert.strictEqual(r.res[0].ok, false);
  assert.strictEqual(r.hosts, HOSTS_XS, "old file back");
  assert.deepStrictEqual(r.prog, ["/usr/bin/hostnamectl set-hostname studio"], "avahi not touched");
});
test("mixer name: hostnamectl failing after it set the name keeps the new /etc/hosts", async () => {
  let calls = 0;
  const r = await nameTest("studio", { fail: "hostnamectl", hostname: () => (calls++ === 0 ? "mackie-dlz-creator-xs" : "studio") });
  assert.strictEqual(r.res[0].ok, true);
  assert.ok(r.hosts.includes("127.0.1.1   studio\n"), "hosts follows the running name");
  assert.ok(/pair again/.test(r.res[0].text), "paired browsers are told");
});
test("mixer name: an avahi failure still counts, with a hint", async () => {
  const r = await nameTest("studio", { fail: "systemctl" });
  assert.strictEqual(r.res[0].ok, true);
  assert.ok(/after a restart/.test(r.res[0].text));
});
test("mixer name: no hosts file to write: nothing runs, refused", async () => {
  const f = fakeNet();
  f.hostsFile = path.join(tmpDir("nohosts"), "missing", "hosts");
  const sent = [];
  await net({ op: "hostname", name: "studio" }, sendTo(sent), f);
  assert.strictEqual(result(sent)[0].ok, false);
  assert.deepStrictEqual(f.calls.filter((c) => /hostnamectl/.test(c.file)), []);
});
