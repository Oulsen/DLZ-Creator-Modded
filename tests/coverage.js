// Which of the mod's functions the unit tests never call (no root, dump or image; GitHub runs it too):
//   node tests/coverage.js            check against tests/fixtures/uncalled.txt
//   node tests/coverage.js --list     print every uncalled function, in the list's format
// Runs both unit test files under NODE_V8_COVERAGE (into a temp folder) and reads the call count of
// every function defined at the top level of the app and server mods. A function no test calls is
// on the pinned list with the reason it cannot be called off the mixer; the check fails when one is
// uncalled and not listed (a new function without a test) and when a listed one is called now (the
// list must shrink with the tests). The graph mod is left out: the unit tests load it only for a
// few helpers, and its graph code runs in tests/graph-check.js on the dump's own audio graph.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { modText } = require("./mod-parts.js");

const ROOT = path.join(__dirname, "..");
const LIST_NAME = "tests/fixtures/uncalled.txt";
const LIST = path.join(ROOT, LIST_NAME);
// target, the mod's folder, its first part: the test files load the parts joined under that name
const MODS = [
  ["app", "install/app-mod", "dlzmod.js"],
  ["server", "install/server-mod", "dlzmod-server.js"],
];
const TESTS = ["install/app-mod/test-dlzmod.js", "install/server-mod/test-dlzmod-server.js"];

// the functions a mod file defines at its top level, with the offsets of their line: a function
// declaration, or a var/let/const set to a function or an arrow (as tests/hooks.js finds them)
function topLevel(js) {
  const decl = /(?:async\s+)?function\s*\*?\s*(DLZMOD_\w+)\s*\(/.source;
  const bound = /(?:var|let|const)\s+(DLZMOD_\w+)\s*=\s*(?:async\s+)?(?:function\b|\([^)\n]*\)\s*=>|\w+\s*=>)/.source;
  return [...js.matchAll(new RegExp(`^(?:${decl}|${bound})`, "gm"))].map((m) => {
    const end = js.indexOf("\n", m.index);
    return { name: m[1] || m[2], from: m.index, to: end < 0 ? js.length : end };
  });
}

// the test files' coverage, one entry per script V8 saw; a failing test run stops the check, as
// counts from a run that stopped halfway prove nothing
function runTests() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzcov-"));
  try {
    for (const t of TESTS) {
      const r = spawnSync(process.execPath, [path.join(ROOT, t)],
        { env: Object.assign({}, process.env, { NODE_V8_COVERAGE: dir }), encoding: "utf8", maxBuffer: 64 << 20 });
      if (r.status !== 0) {
        process.stdout.write((r.stdout || "") + (r.stderr || ""));
        throw new Error(`${t} failed (exit ${r.status}): fix the tests first`);
      }
    }
    const scripts = [];
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".json"))) {
      scripts.push(...JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).result);
    }
    return scripts;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// the vm scripts are named by their first part's absolute path (the test files pass it as filename)
const sameFile = (url, rel) => url.replace(/^file:\/\/\/?/, "").replace(/\\/g, "/").toLowerCase()
  .endsWith(rel.toLowerCase());

// "target name" for every top-level function that no load of its file ever called
function uncalled(scripts) {
  const out = [];
  for (const [target, dir, first] of MODS) {
    const rel = `${dir}/${first}`;
    const mine = scripts.filter((s) => sameFile(s.url, rel));
    if (!mine.length) throw new Error(`no coverage for ${rel}: did a test file stop passing it as filename?`);
    const js = modText(path.join(ROOT, dir));
    for (const def of topLevel(js)) {
      const hits = mine.flatMap((s) => s.functions).filter((f) => f.functionName === def.name
        && f.ranges[0].startOffset >= def.from && f.ranges[0].startOffset < def.to);
      if (!hits.length) throw new Error(`${rel}: V8 reports no function ${def.name} at its line`);
      if (hits.every((f) => f.ranges[0].count === 0)) out.push(`${target} ${def.name}`);
    }
  }
  return out;
}

// the pinned list: "target name" per line, a reason after #; blank and # lines are comments
function pinned() {
  return fs.readFileSync(LIST, "utf8").split(/\r?\n/).map((l) => l.replace(/#.*/, "").trim().replace(/\s+/g, " "))
    .filter(Boolean);
}

function main() {
  const now = uncalled(runTests());
  if (process.argv.includes("--list")) {
    for (const n of now) console.log(n);
    return 0;
  }
  const list = pinned();
  const add = now.filter((n) => !list.includes(n));
  const remove = list.filter((n) => !now.includes(n));
  for (const n of add) console.log(`FAIL: ${n} is called by no test: add a test, or add "${n}  # why" to ${LIST_NAME}`);
  for (const n of remove) console.log(`FAIL: ${n} is called by a test now (or gone): remove it from ${LIST_NAME}`);
  console.log(`coverage: ${now.length} top-level functions uncalled, ${list.length} listed, ` +
    `${add.length} to add, ${remove.length} to remove`);
  return add.length || remove.length ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (e) {
  console.log("FAIL: " + e.message);
  process.exitCode = 1;
}
