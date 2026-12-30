// Tests for the server mod (the parts parts.txt lists): node install/server-mod/test-dlzmod-server.js
// The harness loads the parts as one script in a vm context, the way they run once appended to
// server.js; each file in tests/ registers the tests of one part, in the order they run.
const { tests } = require("./tests/harness");

for (const feature of ["core", "updates", "welcome", "network", "hostname", "access", "network-busy", "remote", "paircode", "devices",
  "osc", "media",
  "files", "join", "rec-refused", "release", "restart", "defaults", "headphones", "bootlog", "backup", "time", "controls", "link", "diag", "sleep", "bluetooth", "save",
  "start", "icons", "settingsfile", "mediafiles", "savelogs", "settingsold", "tabicon"]) {
  require("./tests/" + feature);
}

// a test that waits for something that never comes leaves node nothing to do: it would end here with
// exit code 0, the rest not run
let running = "";
process.on("beforeExit", () => {
  console.log("FAIL " + running + "\n     never finished, the tests after it did not run");
  process.exit(1);
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    running = name;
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
