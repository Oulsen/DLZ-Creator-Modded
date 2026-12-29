// Tests for dlzmod-server-welcome.js: a fresh install told from an update, and the welcome's end
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { test, plain, ctx } = require("./harness");

const INSTALL = path.join(__dirname, "..", "..");
// a card's update state: {file: its line}
const card = (files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzwel-"));
  for (const [name, line] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), line + "\n");
  return dir;
};
const FRESH = { installed: "v0.11.0", shown: "v0.11.0", version: "v0.11.0", welcome: "v0.11.0" };
// what the screen gets at its load
const loaded = (dir, local = true) => {
  const sent = [], send = (m) => sent.push(plain(m).cmd);
  if (local) send.dlzmodLocal = true;
  ctx.DLZMOD_updateNoteSend(send, dir, path.join(dir, "no-card-note"));
  return sent;
};

test("welcome: a fresh install: at every load of the mixer's own screen until it was closed, then never", () => {
  const dir = card(FRESH);
  for (let i = 0; i < 2; i++) assert.strictEqual(loaded(dir).at(-1), "DLZMOD_WELCOME", "the last message");
  assert.ok(!loaded(dir, false).includes("DLZMOD_WELCOME"), "not to a browser, and that ends nothing");
  assert.ok(loaded(dir).includes("DLZMOD_WELCOME"));
  ctx.DLZMOD_welcomeSeen(dir);
  assert.ok(!fs.existsSync(path.join(dir, "welcome")));
  assert.ok(!loaded(dir).includes("DLZMOD_WELCOME"));
  ctx.DLZMOD_welcomeSeen(dir);   // again: nothing to do
});

test("welcome: not on a card that was updated, from any version", () => {
  const label = "v0.11.0";
  for (const [name, files] of Object.entries({
    "from v0.10.0, before its popup's OK": { installed: label, shown: "v0.10.0" },
    "from v0.10.0, after it": { installed: label, shown: label },
    "from a version before the popup (no shown)": { installed: label },
    "nothing known": {},
    "no installed version": { welcome: label },
  })) {
    assert.ok(!loaded(card(files)).includes("DLZMOD_WELCOME"), name);
  }
});

test("welcome: a fresh card updated before it was closed: not then, and not after Go Back", () => {
  const dir = card(Object.assign({}, FRESH, { installed: "v0.12.0" }));
  assert.ok(!loaded(dir).includes("DLZMOD_WELCOME"));
  fs.writeFileSync(path.join(dir, "installed"), "v0.11.0\n");
  assert.ok(!loaded(dir).includes("DLZMOD_WELCOME"), "back on the installed version");
  assert.ok(!loaded(card(Object.assign({ "previous.tar": "x" }, FRESH))).includes("DLZMOD_WELCOME"),
    "an update to the same version (a snapshot is there)");
});

test("welcome: its end that cannot be noted is logged and breaks nothing", () => {
  const dir = card({ installed: "v0.11.0" }), said = [], real = ctx.console.error;
  fs.mkdirSync(path.join(dir, "welcome"));   // a folder there: unlink fails
  ctx.console.error = (...a) => said.push(a.join(" "));
  try {
    ctx.DLZMOD_welcomeSeen(dir);
  } finally {
    ctx.console.error = real;
  }
  assert.match(said.join("\n"), /the welcome's end not noted/);
});

test("welcome: only the installer marks a card as fresh, the update never does", () => {
  const read = (f) => fs.readFileSync(path.join(INSTALL, f), "utf8");
  const code = (s) => s.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  assert.match(code(read("card-core.sh")), /^record_version\nmark_version_shown\nmark_fresh_install$/m);
  const apply = code(read("apply-mod.sh"));
  assert.ok(apply.includes("\nmark_fresh_install() {\n  local d=$MNT/var/lib/dlzmod-update\n" +
    '  put_file 644 "$d/installed" "$d/welcome"\n}\n'));
  assert.strictEqual(apply.split("mark_fresh_install").length, 2, "defined there, called by no step the update runs");
  assert.strictEqual(apply.split("/welcome").length, 2);
  const update = read("sd-system/dlzmod-update");
  assert.ok(!update.includes("mark_fresh_install") && !update.includes("$STATE/welcome"));
});

test("welcome: its end only from the mixer's own screen", () => {
  const h = { DLZMOD_WELCOME_SEEN: 1 };
  const why = (send) => ctx.DLZMOD_cmdAllowed(h, "DLZMOD_WELCOME_SEEN", undefined, send, []);
  assert.strictEqual(why({ dlzmodLocal: true }), "");
  for (const send of [{ dlzmodPaired: true }, {}]) assert.strictEqual(why(send), "only on the mixer's own screen");
});
