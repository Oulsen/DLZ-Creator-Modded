// Tests for the server mod (the parts parts.txt lists): node install/server-mod/test-dlzmod-server.js
// The harness loads the parts as one script in a vm context, the way they run once appended to
// server.js; each file in tests/ registers the tests of one part, in the order they run.
const { tests } = require("./tests/harness");

for (const feature of ["core", "updates", "network", "hostname", "access", "network-busy", "remote", "media",
  "files", "join", "rec-refused", "release", "defaults", "bootlog", "backup", "time", "controls", "link", "diag", "sleep", "bluetooth", "save",
  "start", "icons", "settingsfile", "tabicon"]) {
  require("./tests/" + feature);
}

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log("ok   " + name);
    } catch (e) {
      failed++;
      console.log("FAIL " + name + "\n     " + e.message.split("\n").join("\n     "));
    }
  }
  console.log(`${tests.length - failed}/${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
