// ESLint for the repo's JavaScript (docs/CODING-STANDARDS.md, "JavaScript"): correctness rules only,
// no formatter. Self-contained (no plugins, no package.json): npx --yes eslint@10 .
// Three runtimes, three blocks: the app mod (appended to Mackie's app.js: node 18 under jsdom on the
// mixer, and phone and laptop browsers), the server mod (appended to server.js, node 18), the graph
// mod (appended to the mixer graph, dspserver's QuickJS of 2021-03-27). All three are plain scripts
// sharing the bundle's global scope, so top-level names are hooks for patch.py and never "unused".
const path = require("path");
const { modParts, modText } = require("./tests/mod-parts.js");

// Mackie's globals the mods call. Names only (they are what patch.py and the notes already name).
const mackieApp = [
  "$CFG", "$ENV", "$F", "$FA", "$MI", "$NET", "Button", "Color", "Data", "E1Button", "E1HSlider",
  "E1Switcher", "E1ToggleButton", "EXTERNAL", "getSelectedLang", "restartApp", "E_CH_TYPE", "E_PAD_CONTROL_MODE", "E_PAD_MODE", "E_PAGE",
  "Events", "Font", "HAVE_NDI", "ICON_FONT", "IS_DEMO", "IS_DEST_USB", "IS_LOCKED", "IS_SD_BAD", "IS_USB_BAD", "LITE_MODE",
  "PAINT_WINDOW_BG",
  "PageComp", "PopupConfirm", "PopupIconColor", "PopupShowProgress", "PopupWindow", "Scroller", "SELECT", "SELECTED",
  "SET_KNOBS",
  "SwitchBox", "Switcher", "ToggleButton", "TopBar", "UI_IS_PRO", "Util", "VU_STRUCT", "VotCompAttack",
  "VotCompRatio", "VotCompRelease", "VotCompThresh", "VtoCompAttack", "VtoCompRatio", "VtoCompRelease",
  "VotMix", "VtoCompThresh", "VtoMix", "VtoPadFadeIn", "VtoPadFadeOut", "Widget", "_Dims", "_DimsLite", "allStrips", "auxStrips",
  "app", "askConfirm", "askInput", "calcShortenedWidth", "canvasWebsocketOpen", "chConfig", "deconvertVU", "deconvertVUgr", "fs", "getAuxColor",
  "getIconFont", "lang", "modVuByDb", "setKbdTitle", "showMessage", "showToast", "v2mixText", "v2trimText",
  "wstream",
];
const mackieGraph = [
  "NPL", "NVIRT", "T_HIGHSHELF", "T_HP", "T_LP", "T_ROBOT", "VU_THRESHOLD", "btIn", "createBuffer", "graph", "lineIn",
  "mediaPlayer", "mediaPlayerR", "ndiL", "ndiR", "playerInSource", "stringRange", "usbIn", "virtualInSource",
  "workBuf", "workBufR", "zero",
];
// in both node 18 and the browsers
const common = ["console", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "queueMicrotask",
  "globalThis", "URL", "URLSearchParams", "TextEncoder", "TextDecoder", "AbortController", "structuredClone",
  "fetch", "performance", "atob", "btoa"];
// node only: never in the app mod, which also runs in phone and laptop browsers
const node = [...common, "require", "module", "exports", "__dirname", "__filename", "process", "Buffer",
  "setImmediate", "clearImmediate"];
const browser = [...common, "window", "document", "navigator", "location", "localStorage", "getComputedStyle",
  "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver", "Blob", "FormData", "XMLHttpRequest",
  "HTMLElement", "Event", "CustomEvent", "alert", "atob", "btoa", "WebSocket",
  "CanvasRenderingContext2D"];
const g = (names, mode) => Object.fromEntries(names.map((n) => [n, mode]));
// The app and server mods are each one script made of the parts their parts.txt lists, linted file by
// file: the files of a mod's block, and the names its parts define at the top level as globals of
// every part (writable: a part may set another part's state).
const modFiles = (dir) => modParts(path.join(__dirname, dir)).map((f) => path.relative(__dirname, f).replace(/\\/g, "/"));
const modNames = (dir) => [...modText(path.join(__dirname, dir)).matchAll(
  /^(?:(?:async\s+)?function\s*\*?\s*|(?:var|let|const|class)\s+)([\w$]+)/gm)].map((m) => m[1]);

const correctness = {
  "no-undef": "error",                 // a misspelt Mackie global passes node --check and throws on the mixer
  "no-unused-vars": ["error", { vars: "local", args: "none", caughtErrors: "none" }],
  "no-empty": "error",                 // an empty catch says why in a comment inside it
  // a script may declare a name the environment also has (dev/ui-sandbox/shot.js: const URL)
  "no-redeclare": ["error", { builtinGlobals: false }],
  "no-dupe-keys": "error",
  "no-dupe-else-if": "error",
  "no-duplicate-case": "error",
  "no-fallthrough": "error",
  "no-unreachable": "error",
  "no-unsafe-finally": "error",
  "no-cond-assign": "error",
  "no-self-assign": "error",
  "no-const-assign": "error",
  "no-global-assign": "error",
  "no-sparse-arrays": "error",
  "use-isnan": "error",
  "valid-typeof": "error",
  // not no-var: top-level state that patched Mackie code reads is a var on purpose (hoisted; a const
  // or let throws when a hook runs before its line). CODING-STANDARDS.md says where var is right.
  eqeqeq: ["error", "smart"],
  // size: warnings, the numbers in docs/CODING-STANDARDS.md
  complexity: ["warn", 15],
  "max-depth": ["warn", 4],
  "max-lines-per-function": ["warn", { max: 80, skipBlankLines: true, skipComments: true }],
};

module.exports = [
  { ignores: ["build/**", "dumps/**", "vendor/**", "**/node_modules/**"] },
  {
    files: modFiles("install/app-mod"),
    languageOptions: { ecmaVersion: 2022, sourceType: "script",
      globals: { ...g(browser, "readonly"), ...g(mackieApp, "readonly"), ...g(modNames("install/app-mod"), "writable") } },
    // Mackie's widget anchors leave holes for defaults: [x, y, , , !0, !0]
    rules: { ...correctness, "no-sparse-arrays": "off" },
  },
  {
    files: modFiles("install/server-mod"),
    languageOptions: { ecmaVersion: 2022, sourceType: "script",
      globals: { ...g(node, "readonly"), ...g(modNames("install/server-mod"), "writable") } },
    rules: correctness,
  },
  {
    files: ["install/graph-mod/dlzmod-graph.js"],
    // QuickJS 2021-03-27: ES2020
    languageOptions: { ecmaVersion: 2020, sourceType: "script",
      globals: { console: "readonly", ...g(mackieGraph, "readonly") } },
    rules: correctness,
  },
  {
    // the unit tests, the PC tools and the test rigs: node 18 (CI), plain scripts
    files: ["install/**/test-*.js", "install/*/tests/*.js", "tests/**/*.js", "dev/**/*.js", "eslint.config.js"],
    languageOptions: { ecmaVersion: 2022, sourceType: "script",
      globals: { ...g(node, "readonly"), ...g(browser, "readonly") } },
    rules: { ...correctness, complexity: "off", "max-lines-per-function": "off" },
  },
  {
    // the check of the rules for AI tools, on GitHub's runner (.github/workflows/rules.yml)
    files: [".github/**/*.js"],
    languageOptions: { ecmaVersion: 2022, sourceType: "script", globals: g(node, "readonly") },
    rules: correctness,
  },
  {
    // the sandbox's fake meters, injected into Mackie's page next to the app mod
    files: ["dev/ui-sandbox/fake-vu-live.js"],
    languageOptions: { globals: { ...g(mackieApp, "readonly"),
      ...g(["VU_CH_TYPES", "parseVuData", "DLZMOD_rtaState", "DLZMOD_rtaFreqs"], "readonly") } },
  },
];
