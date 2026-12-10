// The Mackie names the app mod uses exist in Mackie's app.js (tests/patches.sh runs it with the dump's
// node, against the stock app.js):
//   node tests/names-check.js <install/app-mod> <the dump's stock app.js>
// A class, helper or text key that a firmware build renames or drops passes every syntax check and only
// throws (or shows nothing) on the mixer. Checked, for each name the app mod does not bind itself (a
// declaration, a parameter, a method) and that is no JavaScript or browser built-in:
// - the names it reaches into: `new X(`, `X.member`, `extends X`, `instanceof X` (Color, Font, E1Button,
//   $NET, E_PAGE, ...), the helpers it calls directly (`showToast(`, `SET_KNOBS(`) and the ALL-CAPS
//   globals it reads (`EXTERNAL`) must be defined in app.js (`var X=`, `,X=`, `;X=`, `function X(`,
//   `class X`, `,[X,Y]=`; an arrow parameter `(X=>` does not count)
// - each `lang.KEY` (Mackie's texts) must be a key of the English table, `langBase.en` (lang is a copy
//   of it, other languages only overwrite); a key that is only built at run time (`lang.CHANNEL_` + a
//   number: a trailing underscore) is skipped
// Controls at the end show that the check can fail.
const fs = require("fs");
const { modText } = require("./mod-parts.js");

// js[i] is a quote: the index after the string (a template's ${} skipped with its braces)
function skipString(js, i) {
  const q = js[i++];
  while (i < js.length && js[i] !== q) {
    if (js[i] === "\\") i += 2;
    else if (q === "`" && js[i] === "$" && js[i + 1] === "{") i = matchBrace(js, i + 2) + 1;
    else i++;
  }
  return i + 1;
}
// i is just after a `{`: the index of its `}` (strings in between skipped)
function matchBrace(js, i) {
  let depth = 1;
  while (i < js.length) {
    const c = js[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(js, i); continue; }
    if (c === "{") depth++;
    else if (c === "}" && !--depth) return i;
    i++;
  }
  return js.length;
}
// js[i] is the `/` of a regex literal: the index after it and its flags (null: no regex on this line)
function skipRegex(js, i) {
  let inClass = false;
  for (i++; i < js.length && js[i] !== "\n"; i++) {
    const c = js[i];
    if (c === "\\") i++;
    else if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "/" && !inClass) {
      i++;
      while (/[a-z]/.test(js[i] || "")) i++;
      return i;
    }
  }
  return null;
}
// what may stand before a `/` that starts a regex literal rather than a division
const REGEX_AFTER = /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\b(?:return|typeof|case|in|of|void|delete))\s*$/;

// code only: comments, strings and regex literals out, a template's ${} code kept
function strip(js) {
  let out = "", i = 0;
  const n = js.length;
  while (i < n) {
    const c = js[i], d = js[i + 1];
    if (c === "/" && d === "/") { while (i < n && js[i] !== "\n") i++; continue; }
    if (c === "/" && d === "*") { i = js.indexOf("*/", i + 2); i = i < 0 ? n : i + 2; continue; }
    if (c === "/" && REGEX_AFTER.test(out.slice(-12))) {
      const e = skipRegex(js, i);
      if (e !== null) { out += '""'; i = e; continue; }
    }
    if (c === "`") {
      // the expressions inside ${...} are code: keep them
      const end = skipString(js, i);
      for (let j = i + 1; j < end - 1; j++) {
        if (js[j] === "\\") { j++; continue; }
        if (js[j] === "$" && js[j + 1] === "{") {
          const close = matchBrace(js, j + 2);
          out += " " + strip(js.slice(j + 2, close)) + " ";
          j = close;
        }
      }
      out += '""';
      i = end;
      continue;
    }
    if (c === '"' || c === "'") { i = skipString(js, i); out += '""'; continue; }
    out += c; i++;
  }
  return out;
}

// browser globals that node does not have (the others are found on globalThis)
const BROWSER = new Set(["CanvasRenderingContext2D", "Image", "Event", "MouseEvent", "TouchEvent", "HTMLElement",
  "HTMLCanvasElement", "Element", "Node", "Document", "Window", "XMLHttpRequest", "FileReader", "File", "FormData",
  "WebSocket", "Audio", "ResizeObserver", "MutationObserver", "DOMParser", "URLSearchParams", "OffscreenCanvas",
  "ImageData", "Path2D", "DOMRect", "KeyboardEvent", "PointerEvent", "CustomEvent", "Worker", "Notification",
  "window", "document", "navigator", "location", "localStorage", "sessionStorage", "alert", "confirm", "prompt",
  "requestAnimationFrame", "cancelAnimationFrame", "getComputedStyle", "matchMedia", "fetch", "atob", "btoa"]);
const KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "function", "return", "typeof", "new", "await",
  "async", "super", "import", "with", "yield", "delete", "void", "do", "else", "in", "of", "instanceof", "class",
  "this", "constructor", "get", "set", "static", "true", "false", "null", "undefined", "NaN", "Infinity"]);
const ID = /[A-Za-z_$][\w$]*/g;

// the names the mod binds itself: declarations, parameters, destructuring, catch, methods
function bound(code) {
  const own = new Set();
  const add = (s) => { for (const m of (s || "").matchAll(ID)) own.add(m[0]); };
  // a parameter list: the names left of each default (`color = Color.main` binds color only)
  const params = (s) => {
    let depth = 0, part = "";
    const done = () => { add(part.replace(/^([^=]*)=.*$/s, "$1")); part = ""; };
    for (const ch of s || "") {
      if ("([{".includes(ch)) depth++;
      else if (")]}".includes(ch)) depth--;
      if (ch === "," && !depth) done();
      else part += ch;
    }
    done();
  };
  for (const m of code.matchAll(/\b(?:class|function\s*\*?|var|let|const)\s+([A-Za-z_$][\w$]*)/g)) own.add(m[1]);
  // a declaration list: `let a = 1, b = 2;` (the names after a comma, at the list's own level)
  for (const m of code.matchAll(/\b(?:var|let|const)\s+([^;]*)/g)) {
    let depth = 0, part = "";
    for (const ch of m[1]) {
      if ("([{".includes(ch)) depth++;
      else if (")]}".includes(ch)) depth--;
      if (depth < 0) break;
      if (ch === "," && !depth) { const n = part.match(/^\s*([A-Za-z_$][\w$]*)\s*(?:=|$)/); if (n) own.add(n[1]); part = ""; }
      else if (!depth) part += ch;
    }
    const n = part.match(/^\s*([A-Za-z_$][\w$]*)\s*(?:=|$)/);
    if (n) own.add(n[1]);
  }
  for (const m of code.matchAll(/\b(?:var|let|const)\s*[{[]([^}\]]*)[}\]]/g)) add(m[1].replace(/:\s*/g, " "));
  for (const m of code.matchAll(/\bfunction\s*\*?\s*[\w$]*\s*\(([^)]*)\)/g)) params(m[1]);
  for (const m of code.matchAll(/\(([^()]*)\)\s*=>/g)) params(m[1]);
  for (const m of code.matchAll(/([A-Za-z_$][\w$]*)\s*=>/g)) own.add(m[1]);
  for (const m of code.matchAll(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)/g)) own.add(m[1]);
  // a method or object-literal function, and its parameters: `name(args) {` at a line's start or after
  // `{`, `}`, `;` or `,`
  for (const m of code.matchAll(/(?:^|[{};,])\s*(?:static\s+)?(?:async\s+)?(?:[gs]et\s+)?([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/gm)) {
    if (KEYWORDS.has(m[1])) continue;   // `if (...) {`, `for (...) {`: no method
    own.add(m[1]);
    params(m[2]);
  }
  return own;
}

function used(mod) {
  const code = strip(mod);
  const names = new Set();
  for (const m of code.matchAll(/(?<![\w$.])(\$?[A-Z][\w$]*)\s*\.\s*[A-Za-z_$]/g)) names.add(m[1]);
  for (const m of code.matchAll(/\b(?:new|extends|instanceof)\s+(\$?[A-Z][\w$]*)/g)) names.add(m[1]);
  for (const m of code.matchAll(/(?<![\w$.])(\$[A-Za-z][\w$]*)\s*\.\s*[A-Za-z_$]/g)) names.add(m[1]);
  // a helper called directly, and an ALL-CAPS global read (not an object key `X:`)
  for (const m of code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g)) names.add(m[1]);
  for (const m of code.matchAll(/(?<![\w$.])([A-Z][A-Z0-9_]+)\b(?!\s*:(?!:))/g)) names.add(m[1]);
  const own = bound(code);
  const mine = (n) => own.has(n) || KEYWORDS.has(n) || n.startsWith("DLZMOD_") || n in globalThis || BROWSER.has(n);
  const classes = [...names].filter((n) => !mine(n)).sort();
  const keys = [...new Set([...code.matchAll(/\blang\.([A-Za-z_][\w]*)/g)].map((m) => m[1]))]
    .filter((k) => !k.endsWith("_")).sort();
  return { classes, keys };
}

const esc = (s) => s.replace(/[$]/g, "\\$&");
const defined = (app, name) =>
  new RegExp(`(?:^|[^\\w$.])(?:var|let|const|function|class)\\s+${esc(name)}\\b|[,;]\\s*${esc(name)}\\s*=(?![=>])`
    + `|[,;]\\s*\\[[^\\]]*\\b${esc(name)}\\b[^\\]]*\\]\\s*=(?![=>])`).test(app);
// the English text table: `langBase.en={...}` (null when app.js no longer has it)
function english(app) {
  const at = app.indexOf("langBase.en={");
  if (at < 0) return null;
  const start = at + "langBase.en={".length;
  return app.slice(start - 1, matchBrace(app, start) + 1);
}
const hasKey = (table, key) => new RegExp(`[,{]\\s*["']?${key}["']?\\s*:`).test(table);

function problems(mod, app) {
  const u = used(mod);
  const en = english(app);
  return {
    classes: u.classes.filter((n) => !defined(app, n)),
    keys: en === null ? ["(no langBase.en table in app.js)"] : u.keys.filter((k) => !hasKey(en, k)),
    n: u,
  };
}

let fail = 0;
const ok = (c, what) => { if (!c) { fail = 1; console.log("FAIL  " + what); } };
if (process.argv.length >= 4) {
  const mod = modText(process.argv[2]);
  const app = fs.readFileSync(process.argv[3], "utf8");
  const p = problems(mod, app);
  ok(p.n.classes.length > 10 && p.n.keys.length > 5, "too few Mackie names found in the app mod (the patterns no longer match)");
  ok(p.classes.length === 0, `the app mod uses names that app.js does not define: ${p.classes.join(", ")}`);
  ok(p.keys.length === 0, `the app mod uses lang keys that app.js's English table does not have: ${p.keys.join(", ")}`);
  console.log(`ok    ${p.n.classes.length} Mackie names and ${p.n.keys.length} lang keys of the app mod looked up in app.js`);
}

// controls
{
  const app = "var Color={a:1},Font={};function VtoMix(e){}var X;,E1Button=class{},lang={},langBase={},[VtoA,VotA]=F(1);"
    + "langBase.en={OK:\"Ok\",CANCEL:\"x}\"},langBase.de={DEONLY:\"x\"};function f(){g((Ghost=>1))}"
    + ",SET_KNOBS=t=>{},EXTERNAL=!1;function showToast(t){}";
  const mod = "const a = new E1Button(); Color.main; Font.size; VtoMix.x; Gone.y; new Missing(); lang.OK; lang.NOPE; lang.CHANNEL_ + 1;"
    + " // Commented.out\nconst s = 'String.in'; Math.max(1); class Own { draw(c) { c(); } } Own.x; $NET.cmd(1); `t ${Template.use}`;"
    + "\nlang.DEONLY; new Ghost(); showToast(1); gone(2); VtoA(1); VtoB(1); SET_KNOBS(1); NO_KNOBS(1); if (EXTERNAL || NOT_THERE) {}"
    + "\nconst r = s.replace(/'/g, \"\"); Hidden.x; /https?:\\/\\//.test(s); Hidden2.y; const o = { KEY: 1 };"
    + "\nfunction h(cb, { z }, d = Dflt.x) { cb(z); d(); } [1].map((v, w) => v + w); let p = 1, q = 2; q(p); catch_(); try {} catch (e) { e(); }";
  const p = problems(mod, app);
  ok(p.classes.join() === "$NET,Dflt,Ghost,Gone,Hidden,Hidden2,Missing,NOT_THERE,NO_KNOBS,Template,VtoB,catch_,gone",
    "control: the missing names are found, and only those: " + p.classes.join());
  ok(p.keys.join() === "DEONLY,NOPE", "control: a missing or other-language-only lang key is found, an existing and a run-time one are not: " + p.keys.join());
  ok(problems("lang.OK; Color.x;", "var Color={};").keys.join() === "(no langBase.en table in app.js)",
    "control: an app.js without the English table fails");
}
if (fail) process.exit(1);
