// The mod knows how wide Mackie's tab names in Settings are (tests/patches.sh runs it with the dump's node,
// against the stock app.js):
//   node tests/tab-widths.js <install/app-mod> <the dump's stock app.js>
// app.js cannot measure text on the mixer, so DLZMOD_tabTextWidths lists each name's width, measured with the
// fonts in glesgui. A name that a firmware build changes would only be estimated there. Checked: the three names
// of every language in app.js (langBase) are in the list. The control at the end shows that the check can fail.
const fs = require("fs");
const vm = require("vm");
const { modText } = require("./mod-parts.js");

const KEYS = ["SYSTEM", "BLUETOOTH_SD", "ROUTING_RECORDING"];

// the names in the mod's list
function known(dir) {
  const m = /^function DLZMOD_tabTextWidths\(\) \{$[\s\S]*?^\}$/m.exec(modText(dir));
  if (!m) throw new Error("DLZMOD_tabTextWidths not found in " + dir);
  return Object.keys(vm.runInNewContext("(" + m[0] + ")()"));
}

// each language's three names; a table is one object literal, up to the next language's
function names(app) {
  const at = [...app.matchAll(/langBase\.([a-z]{2})=\{/g)].map((m) => [m[1], m.index]);
  return at.map(([lang, from], i) => {
    const table = app.slice(from, i + 1 < at.length ? at[i + 1][1] : from + 60000);
    return [lang, KEYS.map((k) => (new RegExp("[{,]" + k + ":(?:qsTr\\()?\"([^\"]*)\"").exec(table) || [])[1])];
  });
}

// what is wrong, or "" when every name is in the list
function missing(list, langs) {
  const out = [];
  for (const [lang, texts] of langs) {
    texts.forEach((t, i) => {
      if (t === undefined) out.push(lang + ": no " + KEYS[i]);
      else if (!list.includes(t)) out.push(lang + ": \"" + t + "\" has no width");
    });
  }
  return out.join("\n");
}

const [dir, appFile] = process.argv.slice(2);
const list = known(dir), langs = names(fs.readFileSync(appFile, "utf8"));
const wrong = langs.length < 9 ? "only " + langs.length + " languages found" : missing(list, langs);
const control = missing(list.filter((t) => t !== langs[0][1][0]), langs);
if (wrong || !control) {
  console.log("FAIL " + (wrong || "the control: a name left out of the list was not found"));
  process.exit(1);
}
console.log("ok   the names of Settings' tabs in " + langs.length + " languages have their width");
