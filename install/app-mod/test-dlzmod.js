// Tests for the app mod (the parts parts.txt lists): node install/app-mod/test-dlzmod.js
// The stand-ins for Mackie's UI and the browser, and the mod loaded into a vm context, are in tests/harness.js; each
// file here registers one feature's tests. The files are required in the order the tests run.
const { tests } = require("./tests/harness");

for (const f of ["download", "meters", "header", "media", "player", "header-messages", "settings", "remote", "scroll", "updates",
  "updates-step", "restart", "release", "upload", "network", "bluetooth", "remote-network", "qr", "paircode", "devices", "osc", "wifi", "mod-page", "time",
  "network-logs", "support",
  "meters-horizontal", "updates-repaint", "theme", "spectrum", "paint", "knobs", "controls", "link", "audio", "sources",
  "limiter", "sleep", "pad-colours", "browser", "controls-page", "sleep-page", "marks", "audio-labels",
  "sources-button", "rec-refused", "crashed", "failing-card", "welcome", "icons", "settingsfile", "mediafiles", "questions", "ask-alone"]) {
  require("./tests/" + f);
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
