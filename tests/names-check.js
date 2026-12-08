// The Mackie names the app mod uses exist in Mackie's app.js (tests/patches.sh runs it with the dump's
// node, against the stock app.js):
//   node tests/names-check.js <install/app-mod/dlzmod.js> <the dump's stock app.js>
// A class, helper or text key that a firmware build renames or drops passes every syntax check and only
// throws (or shows nothing) on the mixer. Checked, for each name dlzmod.js does not define itself and
// that is no JavaScript or browser built-in:
// - the capitalised or $-prefixed names it reaches into: `new X(`, `X.member`, `extends X`, `instanceof X`
//   (Color, Font, E1Button, $NET, ...) must be defined in app.js (`var X=`, `,X=`, `function X(`, `class X`)
// - each `lang.KEY` (Mackie's texts) must be a key of its lang table (`KEY:` in app.js); a key that is
//   only built at run time (`lang.CHANNEL_` + a number: a trailing underscore) is skipped
// Controls at the end show that the check can fail.
const fs = require("fs");

// code only: comments and strings out, a template's ${} code kept
function strip(js) {
  let out = "", i = 0;
  const n = js.length;
  while (i < n) {
    const c = js[i], d = js[i + 1];
    if (c === "/" && d === "/") { while (i < n && js[i] !== "\n") i++; continue; }
    if (c === "/" && d === "*") { i = js.indexOf("*/", i + 2); i = i < 0 ? n : i + 2; continue; }
    if (c === '"' || c === "'" || c === "`") {
      i++;
      while (i < n && js[i] !== c) {
        if (js[i] === "\\") i++;
        else if (c === "`" && js[i] === "$" && js[i + 1] === "{") {
          // the expression inside ${...} is code: keep it (nesting counted, strings in it ignored)
          let depth = 1; i += 2; out += " ";
          while (i < n && depth) {
            if (js[i] === "{") depth++;
            else if (js[i] === "}") depth--;
            if (depth) out += js[i];
            i++;
          }
          out += " ";
          continue;
        }
        i++;
      }
      i++;
      out += '""';
      continue;
    }
    out += c; i++;
  }
  return out;
}

// browser globals that node does not have (the others are found on globalThis)
const BROWSER = new Set(["CanvasRenderingContext2D", "Image", "Event", "MouseEvent", "TouchEvent", "HTMLElement",
  "HTMLCanvasElement", "Element", "Node", "Document", "Window", "XMLHttpRequest", "FileReader", "File", "FormData",
  "WebSocket", "Audio", "ResizeObserver", "MutationObserver", "DOMParser", "URLSearchParams", "OffscreenCanvas",
  "ImageData", "Path2D", "DOMRect", "KeyboardEvent", "PointerEvent", "CustomEvent", "Worker", "Notification"]);

function used(mod) {
  const code = strip(mod);
  const names = new Set();
  for (const m of code.matchAll(/(?<![\w$.])(\$?[A-Z][\w$]*)\s*\.\s*[A-Za-z_$]/g)) names.add(m[1]);
  for (const m of code.matchAll(/\b(?:new|extends|instanceof)\s+(\$?[A-Z][\w$]*)/g)) names.add(m[1]);
  for (const m of code.matchAll(/(?<![\w$.])(\$[A-Za-z][\w$]*)\s*\.\s*[A-Za-z_$]/g)) names.add(m[1]);
  const own = new Set([...code.matchAll(/\b(?:class|function|var|let|const)\s+(\$?[A-Za-z_][\w$]*)/g)].map((m) => m[1]));
  // an upper-case constant (RTA_SPAN) or a placeholder is no class
  const mine = (n) => own.has(n) || /^[A-Z0-9_]+$/.test(n) || n.startsWith("DLZMOD_")
    || n in globalThis || BROWSER.has(n);
  const classes = [...names].filter((n) => !mine(n)).sort();
  const keys = [...new Set([...code.matchAll(/\blang\.([A-Za-z_][\w]*)/g)].map((m) => m[1]))]
    .filter((k) => !k.endsWith("_")).sort();
  return { classes, keys };
}

const esc = (s) => s.replace(/[$]/g, "\\$&");
const defined = (app, name) =>
  new RegExp(`(?:^|[^\\w$.])(?:var|let|const|function|class)\\s+${esc(name)}\\b|[,;{(]\\s*${esc(name)}\\s*=(?!=)`).test(app);
const hasKey = (app, key) => new RegExp(`[,{]\\s*["']?${key}["']?\\s*:`).test(app);

function problems(mod, app) {
  const u = used(mod);
  return {
    classes: u.classes.filter((n) => !defined(app, n)),
    keys: u.keys.filter((k) => !hasKey(app, k)),
    n: u,
  };
}

let fail = 0;
const ok = (c, what) => { if (!c) { fail = 1; console.log("FAIL  " + what); } };
if (process.argv.length >= 4) {
  const mod = fs.readFileSync(process.argv[2], "utf8");
  const app = fs.readFileSync(process.argv[3], "utf8");
  const p = problems(mod, app);
  ok(p.n.classes.length > 10 && p.n.keys.length > 5, "too few Mackie names found in dlzmod.js (the patterns no longer match)");
  ok(p.classes.length === 0, `dlzmod.js uses names that app.js does not define: ${p.classes.join(", ")}`);
  ok(p.keys.length === 0, `dlzmod.js uses lang keys that app.js does not have: ${p.keys.join(", ")}`);
  console.log(`ok    ${p.n.classes.length} Mackie names and ${p.n.keys.length} lang keys of dlzmod.js looked up in app.js`);
}

// controls
{
  const app = "var Color={a:1},Font={};function VtoMix(e){}var X;,E1Button=class{},lang={OK:\"Ok\",CANCEL:\"x\"};";
  const mod = "const a = new E1Button(); Color.main; Font.size; VtoMix.x; Gone.y; new Missing(); lang.OK; lang.NOPE; lang.CHANNEL_ + 1;"
    + " // Commented.out\nconst s = 'String.in'; Math.max(1); class Own {} Own.x; $NET.cmd(1); `t ${Template.use}`;";
  const p = problems(mod, app);
  ok(p.classes.join() === "$NET,Gone,Missing,Template", "control: the missing names are found, and only those: " + p.classes.join());
  ok(p.keys.join() === "NOPE", "control: a missing lang key is found, an existing and a run-time one are not: " + p.keys.join());
}
if (fail) process.exit(1);
