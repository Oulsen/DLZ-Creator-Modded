// The mod's hooks in Mackie's code exist in the mod (no dump needed; GitHub runs it too):
//   node tests/hooks.js
// install/patch.py's replacements call the mod's own functions and variables (DLZMOD_*) from inside
// Mackie's code. node --check cannot see a name that is not defined: a hook renamed or removed in the
// mod passes every syntax check and only throws on the mixer (in startGUI: no screen). Checks: every
// DLZMOD_ name in each target's patch tables (APP_*, SERVER_*, GRAPH_* in patch.py) is defined at the
// top level of that target's mod (the parts of app-mod/ and server-mod/ as their parts.txt lists them,
// graph-mod/dlzmod-graph.js, which the graph and graph-full targets share); that every table sits in
// its own target's part of patch.py and no DLZMOD_ name is outside those parts (nothing skipped); and
// controls that the check can fail.
const fs = require("fs");
const path = require("path");
const { modText } = require("./mod-parts.js");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8").replace(/\r\n/g, "\n");
// a mod as patch.py appends it: a folder's parts joined, or the one file
const mod = (f) => modText(path.join(ROOT, f));

let ok = 0, bad = 0;
const check = (cond, what) => {
  if (cond) ok++;
  else { bad++; console.log("FAIL: " + what); }
};

// patch.py without its comment lines (they name hooks in prose, e.g. "DLZMOD_src*")
const code = (py) => py.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
// the names a patch calls, reads or sets: DLZMOD_ and a name with a lower-case letter in it; ALL-CAPS
// names are message types and placeholders (DLZMOD_RELEASE_STATE, %%DLZMOD_VERSION%%)
const used = (text) => [...new Set((text.match(/\bDLZMOD_\w+/g) || []).filter((n) => /[a-z]/.test(n.slice(7))))].sort();
// the names a mod file defines at its top level: a function or a var/let/const at the start of a line
// (the mod files define everything there; a comment, a nested function or a name passed as an argument
// does not count)
const defined = (js) => new Set([...js.matchAll(
  /^(?:(?:async\s+)?function\s*\*?\s*|(?:var|let|const)\s+)(DLZMOD_\w+)\s*(?:\(|=|;|$)/gm)].map((m) => m[1]));
const missing = (names, defs) => names.filter((n) => !defs.has(n));

// patch.py's targets, in the order their tables appear: from the first table to the next target's
// first, the last one up to TARGETS
const TARGETS = [
  ["app", "APP_", "install/app-mod"],
  ["server", "SERVER_", "install/server-mod"],
  ["graph", "GRAPH_", "install/graph-mod/dlzmod-graph.js"],
];
// split patch.py (comment lines out) at the first table of each target; returns null when the tables
// are not in that order or a table of one target sits in another's part
function split(py) {
  const src = code(py);
  const starts = TARGETS.map(([, prefix]) => src.search(new RegExp(`^${prefix}\\w*PATCH(?:ES)?\\s*=`, "m")));
  const end = src.search(/^TARGETS\s*=\s*\{/m);
  const cuts = starts.concat(end);
  if (cuts.some((c) => c < 0) || cuts.some((c, i) => i && c <= cuts[i - 1])) return null;
  const parts = TARGETS.map((t, i) => src.slice(cuts[i], cuts[i + 1]));
  // every table is defined in its own target's part
  for (const m of src.matchAll(/^([A-Z][A-Z0-9_]*PATCH(?:ES)?)\s*=/gm)) {
    const i = TARGETS.findIndex(([, prefix]) => m[1].startsWith(prefix));
    if (i < 0 || m.index < cuts[i] || m.index >= cuts[i + 1]) return { stray: m[1] };
  }
  return { parts, outside: src.slice(0, cuts[0]) + src.slice(end) };
}

const py = read("install/patch.py");
const s = split(py);
check(s !== null && !s.stray, s && s.stray
  ? `patch.py: table ${s.stray} is outside its target's part (APP_, SERVER_, GRAPH_ in that order, before TARGETS)`
  : "patch.py: the APP_, SERVER_ and GRAPH_ tables or TARGETS not found in that order");
if (s && !s.stray) {
  const outside = used(s.outside);
  check(outside.length === 0, `patch.py: DLZMOD_ names outside the targets' tables, not checked: ${outside.join(", ")}`);
  TARGETS.forEach(([name, , modFile], i) => {
    const names = used(s.parts[i]);
    check(names.length > 0, `${name}: no DLZMOD_ hooks found in its tables`);
    const miss = missing(names, defined(mod(modFile)));
    check(miss.length === 0, `${name}: used by patch.py but not defined at the top of ${modFile}: ${miss.join(", ")}`);
    console.log(`${name}: ${names.length} hooks, ${names.length - miss.length} defined in ${modFile}`);
  });
}

// the names a mod file defines with let/const at its top level: they are not usable before the mod's
// part of the script has run (temporal dead zone), unlike a function declaration (hoisted) or a var
// (hoisted, undefined). The patched Mackie code runs before that point, so a patch must not use them.
const lexical = (js) => new Set([...js.matchAll(/^(?:let|const)\s+(DLZMOD_\w+)\s*(?:=|;|$)/gm)].map((m) => m[1]));

// comments out (a line comment after whitespace or at the start of a line; "https://" stays)
const nocomment = (js) => js.split("\n").map((l) => l.replace(/(^|\s)\/\/.*$/, "$1")).join("\n");
// messages between the screen (app.js) and the server (server.js), by their ALL-CAPS DLZMOD_ names:
//   commands (screen to server): sent by $NET.cmd("DLZMOD_X") in the app mod, received by the method
//     DLZMOD_X(e,t,a,i){...} that patch.py puts into server.js's command table
//   events (server to screen): sent by reply("DLZMOD_X") or {cmd: "DLZMOD_X"} in the server mod,
//     received by $NET.addCallback("DLZMOD_X") that patch.py puts into app.js
// a name with a sender and no receiver (or the other way round) does nothing, silently, on the mixer
const uniq = (text, re) => [...new Set([...text.matchAll(re)].map((m) => m[1]))].sort();
function messages(appJs, serverJs, patchPy) {
  const app = nocomment(appJs), server = nocomment(serverJs), pat = code(patchPy);
  const q = String.raw`"(DLZMOD_[A-Z0-9_]+)"`;
  return {
    cmdSent: uniq(app, new RegExp(String.raw`\$NET\.cmd\(\s*` + q, "g")),
    cmdGot: uniq(pat, /\b(DLZMOD_[A-Z0-9_]+)\([\w,]*\)\{/g),
    evSent: uniq(server, new RegExp(String.raw`(?:\breply\(\s*|\bcmd:\s*)` + q, "g")),
    evGot: uniq(pat, new RegExp(String.raw`addCallback\(` + q, "g")),
    // every quoted message name anywhere in the mod and in patch.py's code
    quoted: uniq(app + server + pat, new RegExp(q, "g")),
  };
}
const diff = (a, b) => a.filter((n) => !b.includes(n));
function messageProblems(m) {
  const p = [];
  const add = (list, what) => { if (list.length) p.push(`${what}: ${list.join(", ")}`); };
  add(diff(m.cmdSent, m.cmdGot), "sent by the app mod ($NET.cmd) but no command in patch.py's server.js table receives it");
  add(diff(m.cmdGot, m.cmdSent), "received by a command in patch.py's table but never sent by the app mod");
  add(diff(m.evSent, m.evGot), "sent by the server mod but no addCallback in patch.py receives it");
  add(diff(m.evGot, m.evSent), "received by an addCallback in patch.py but never sent by the server mod");
  add(diff(m.quoted, m.cmdSent.concat(m.cmdGot, m.evSent, m.evGot)),
    "named in a string but neither sent nor received as a message (a typo, or a use this check does not know)");
  return p;
}

const msgs = messages(mod(TARGETS[0][2]), mod(TARGETS[1][2]), py);
check(msgs.cmdSent.length > 5 && msgs.evSent.length > 5, "messages: too few found (the patterns no longer match the mod's code)");
for (const p of messageProblems(msgs)) check(false, "messages: " + p);
console.log(`messages: ${msgs.cmdSent.length} commands and ${msgs.evSent.length} events, each with a sender and a receiver`);

// a patch runs before the mod's part of the script: what it uses must be a function (or var), not let/const
if (s && !s.stray) TARGETS.forEach(([name, , modFile], i) => {
  const lex = lexical(mod(modFile));
  // every DLZMOD_ name, the ALL-CAPS constants too (used() leaves those out)
  const lets = [...new Set(s.parts[i].match(/\bDLZMOD_\w+/g) || [])].filter((n) => lex.has(n));
  check(lets.length === 0, `${name}: used by patch.py but a top-level let/const in ${modFile} (not usable before the mod has run): ${lets.join(", ")}`);
});

// controls: the check must be able to fail
check([...lexical("let DLZMOD_a = 1;\nconst DLZMOD_b = 2;\nvar DLZMOD_c = 3;\nfunction DLZMOD_d() {}\n  const DLZMOD_e = 5;")].join() === "DLZMOD_a,DLZMOD_b",
  "control: only top-level let/const are flagged");
{
  const pr = messageProblems(messages(
    '$NET.cmd("DLZMOD_PING", {}); $NET.cmd("DLZMOD_ONLYSENT")',
    'reply("DLZMOD_PONG", 1); send({ cmd: "DLZMOD_NOBODY", id: 0 }); // reply("DLZMOD_COMMENT")',
    'DLZMOD_PING(e,t,a,i){DLZMOD_ping(e,i)}, DLZMOD_ORPHAN(e){x()},\n$NET.addCallback("DLZMOD_PONG",(t=>1)),\n# $NET.addCallback("DLZMOD_COMMENT"')).join("\n");
  check(/ONLYSENT/.test(pr) && /ORPHAN/.test(pr) && /NOBODY/.test(pr) && !/PING|PONG|COMMENT/.test(pr),
    "control: a message with only a sender or only a receiver is caught, a complete one and a comment are not: " + pr);
}
const defs = defined([
  "function DLZMOD_here() {}",
  "async function DLZMOD_later(x) {}",
  "let DLZMOD_flag = !1;",
  "const DLZMOD_table = [",
  "let a = f(1, DLZMOD_arg, 2);",
  "// function DLZMOD_old() was renamed",
  "function outer() {",
  "  function DLZMOD_inner() {}",
  "}",
].join("\n"));
check([...defs].sort().join() === "DLZMOD_flag,DLZMOD_here,DLZMOD_later,DLZMOD_table",
  `control: top-level definitions only (not an argument, a comment or a nested function): ${[...defs].sort().join()}`);
check(used("x = 'DLZMOD_RELEASE_STATE'; DLZMOD_go(); DLZMOD_EQ4reset(); '%%DLZMOD_VERSION%%'").join() === "DLZMOD_EQ4reset,DLZMOD_go",
  "control: message types and placeholders are taken for hooks, or a hook with capitals is missed");
check(split("APP_PATCHES = [\n]\nSERVER_PATCHES = [\n]\nAPP_LATE_PATCHES = [\n]\nGRAPH_PATCHES = [\n]\nTARGETS = {\n}") !== null
  && split("APP_PATCHES = [\n]\nSERVER_PATCHES = [\n]\nAPP_LATE_PATCHES = [\n]\nGRAPH_PATCHES = [\n]\nTARGETS = {\n}").stray === "APP_LATE_PATCHES",
  "control: an app table among the server's is not caught");
const sp = split("X = 'DLZMOD_early()'\nAPP_PATCHES = [\n]\nSERVER_PATCHES = [\n]\nGRAPH_PATCHES = [\n]\nTARGETS = {\n}");
check(sp && used(sp.outside).join() === "DLZMOD_early", "control: a hook outside the tables is not seen");
if (s && !s.stray)
  check(missing(used(s.parts[0]), defined(mod(TARGETS[1][2]))).length > 0,
    "control: the app's hooks all pass against the server mod (the check cannot tell the files apart)");

console.log(`hooks: ok ${ok}, FAIL ${bad}`);
process.exit(bad ? 1 : 0);
