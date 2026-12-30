// The owner's manual (docs/manual/) against the list What the Mod Adds and its own pictures and links (no dump and
// no sandbox needed):
//   node tests/manual.js
// - the start page's contents are the list's groups and subjects, in its order, each linked to its place
// - each group's page has the group as its title and exactly the list's subjects as its "## " headings, each followed
//   by where to find it as the list says it. Where the two models differ, both: "knob or fader"
// - every link inside the manual, and every one to it from README.md and docs/INSTALL.md, leads to a file and
//   heading that exist
// - every picture that is linked exists, and every one in docs/images/manual/ is made by
//   dev/ui-sandbox/manual-shots.js and used
// - no picture is (nearly) the whole screen: only parts with what the mod adds, the rule in manual-screens.js
// Each kind of failure is tried first on a small wrong manual. The list comes from DLZMOD_addsSubjects
// (install/app-mod/dlzmod-welcome.js).
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { modText } = require("./mod-parts.js");
const { SCREENS, EXT } = require("../dev/ui-sandbox/manual-screens.js");

const ROOT = path.join(__dirname, "..");
const PAGES = "docs/manual/", PICTURES = "docs/images/manual/", START = PAGES + "README.md";
// the other pages that link to the manual
const OUTSIDE = ["README.md", "docs/INSTALL.md"];
const WHERE = "**Where to find it:** ";

// ---- the list

function listFor(lite) {
  const text = modText(path.join(ROOT, "install", "app-mod"));
  const code = ["DLZMOD_addsSubjects", "DLZMOD_ctlTabLabel"].map((name) => {
    const m = new RegExp(`^function ${name}\\(\\) \\{[\\s\\S]*?^\\}`, "m").exec(text);
    if (!m) throw new Error(`no ${name} in install/app-mod`);
    return m[0];
  });
  return vm.runInNewContext(code.join("\n") + "\nDLZMOD_addsSubjects()", { LITE_MODE: lite });
}

// one text for both models: a word that differs becomes "knob or fader"
function both(xs, full) {
  const a = xs.split(" "), b = full.split(" ");
  if (a.length !== b.length) throw new Error(`the models' texts differ by more than words: ${xs} / ${full}`);
  return a.map((w, i) => (w === b[i] ? w : `${w} or ${b[i]}`)).join(" ");
}

// [[group, [[what, where], ...]], ...]
function subjects() {
  const full = listFor(false);
  return listFor(true).map(([group, entries], g) => [both(group, full[g][0]),
    entries.map((e, i) => e.map((text, k) => both(text, full[g][1][i][k])))]);
}

// ---- Markdown

// without code blocks: what is in them is no heading or link
const prose = (md) => md.replace(/^```[\s\S]*?^```/gm, "");
const headings = (md, level) => [...prose(md).matchAll(/^(#+) (.+)$/gm)].filter((m) => !level || m[1].length === level)
  .map((m) => m[2].trim());

// a heading's anchor on GitHub: lower case, no punctuation, each space a hyphen
function anchor(heading) {
  const text = heading.replace(/<[^>]*>/g, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1");
  return text.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}_ -]/gu, "").replace(/ /g, "-");
}

function anchors(md) {
  const seen = {};
  return headings(md).map((h) => {
    const a = anchor(h), n = seen[a] = (seen[a] ?? -1) + 1;
    return n ? `${a}-${n}` : a;
  });
}

// [file, anchor] of each relative link and picture of a page, as paths from the repo's root
function links(page, md) {
  const found = [...prose(md).matchAll(/\]\(([^)\s]+)\)|(?:src|href)="([^"]+)"/g)].map((m) => m[1] || m[2]);
  return found.filter((to) => !/^[a-z]+:/i.test(to)).map((to) => {
    const [file, hash] = to.split("#");
    return [file ? path.posix.join(path.posix.dirname(page), file) : page, hash || ""];
  });
}

// ---- the checks. files: path -> text (null: a file that is not Markdown); list: subjects(); shots: the names of the
// pictures the script makes. Returns what is wrong

function checkContents(files, list) {
  const wrong = [];
  const toc = [...files[START].matchAll(/^(?:### |- )\[(.+)\]\((.+)\)$/gm)].map((m) => [m[1], m[2]]);
  const pageOf = {};
  for (const [group] of list) pageOf[group] = (toc.find((t) => t[0] === group) || [])[1];
  const want = list.flatMap(([group, entries]) => [[group, pageOf[group]],
    ...entries.map(([what]) => [what, `${pageOf[group]}#${anchor(what)}`])]);
  for (let i = 0; i < Math.max(want.length, toc.length); i++) {
    if (String(want[i]) === String(toc[i])) continue;
    wrong.push(`${START}, contents: line ${i + 1} is "${toc[i] || ""}", the list has "${want[i] || ""}"`);
    break;   // the rest is only shifted
  }
  for (const [group, entries] of list) {
    const page = PAGES + pageOf[group];
    if (typeof files[page] !== "string") wrong.push(`${START}: no page for ${group}`);
    else wrong.push(...checkPage(page, files[page], group, entries));
  }
  return wrong;
}

function checkPage(page, md, group, entries) {
  const wrong = [], has = headings(md, 2), names = entries.map((e) => e[0]);
  if (headings(md, 1).join() !== group) wrong.push(`${page}: its title is not "${group}"`);
  for (const n of names) if (!has.includes(n)) wrong.push(`${page}: "${n}" of What the Mod Adds is missing`);
  for (const h of has) if (!names.includes(h)) wrong.push(`${page}: "${h}" is not in What the Mod Adds`);
  if (!wrong.length && has.join("|") !== names.join("|")) wrong.push(`${page}: not in the list's order`);
  const parts = md.split(/^## /m).slice(1);
  for (const [what, where] of entries) {
    const part = parts.find((p) => p.startsWith(what + "\n"));
    if (part && !part.split("\n").includes(WHERE + where)) wrong.push(`${page}: "${what}" needs the line "${WHERE + where}"`);
  }
  return wrong;
}

function checkLinks(files, page) {
  const mine = page.startsWith(PAGES), wrong = [];
  for (const [file, hash] of links(page, files[page])) {
    if (!mine && !file.startsWith(PAGES)) continue;
    if (!(file in files)) wrong.push(`${page}: ${file} does not exist`);
    else if (hash && !(files[file] && anchors(files[file]).includes(hash))) wrong.push(`${page}: no heading for ${file}#${hash}`);
  }
  return wrong;
}

function checkPictures(files, shots) {
  const wrong = [], pages = Object.keys(files).filter((f) => f.startsWith(PAGES));
  const used = new Set(pages.flatMap((p) => links(p, files[p]).map((l) => l[0])));
  const there = Object.keys(files).filter((f) => f.startsWith(PICTURES));
  for (const f of there) {
    if (!used.has(f)) wrong.push(`${f} is used nowhere in the manual`);
    if (!shots.includes(path.posix.basename(f))) wrong.push(`${f} is not made by dev/ui-sandbox/manual-shots.js`);
  }
  for (const s of shots) if (!there.includes(PICTURES + s)) wrong.push(`${PICTURES + s} is not made yet`);
  return wrong;
}

// sizes: file -> [width, height]. The screen is 1077x600 on a picture; the largest popup of the mod is 947x500
function checkSizes(sizes) {
  return Object.entries(sizes).filter(([, [w, h]]) => !(w * h > 0 && w * h < 1077 * 600 * 0.75))
    .map(([f, [w, h]]) => `${f} is ${w}x${h}: cut it to the part the mod adds`);
}

// [width, height] of a WebP as Chrome writes them: "VP8 " (lossy), or "VP8X" around it for a color profile; another kind:
// [0, 0], which fails
function webpSize(b) {
  const kind = b.toString("latin1", 12, 16);
  if (kind === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  return kind === "VP8X" ? [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1] : [0, 0];
}

function check(files, list, shots) {
  const pages = Object.keys(files).filter((f) => f.startsWith(PAGES) || OUTSIDE.includes(f));
  return [...checkContents(files, list), ...pages.flatMap((p) => checkLinks(files, p)), ...checkPictures(files, shots)];
}

// ---- the check can fail: a small right manual, then one thing wrong at a time

function selfTest() {
  const list = [["Net and Time", [["A clock", "Settings, Time"], ["Its name", "Settings, Name"]]]];
  const page = `# Net and Time\n\n## A clock\n\n${WHERE}Settings, Time\n\n![x](../images/manual/clock.webp)\n\n` +
    `## Its name\n\n${WHERE}Settings, Name\n\nSee [the clock](#a-clock) and [home](README.md#contents).\n`;
  const right = {
    "README.md": "[manual](docs/manual/README.md)", "docs/INSTALL.md": "[x](manual/net.md#its-name)",
    [START]: "# Manual\n\n## Contents\n\n### [Net and Time](net.md)\n\n- [A clock](net.md#a-clock)\n- [Its name](net.md#its-name)\n",
    [PAGES + "net.md"]: page, [PICTURES + "clock.webp"]: null,
  };
  const net = PAGES + "net.md", edit = (file, from, to) => ({ ...right, [file]: right[file].replace(from, to) });
  const cases = [
    ["a right manual", right, null],
    ["a subject left out", edit(net, /## Its name[\s\S]*/, ""), /"Its name" of What the Mod Adds is missing/],
    ["a subject too many", edit(net, "## Its name", "## More\n\n## Its name"), /"More" is not in What the Mod Adds/],
    ["another place to find it", edit(net, "Settings, Name", "Settings, Mixer"), /needs the line/],
    ["a subject left out of the contents", edit(START, "- [A clock](net.md#a-clock)\n", ""), /contents: line 2/],
    ["a dead link", edit(net, "(#a-clock)", "(#a-watch)"), /no heading for .*#a-watch/],
    ["a dead link from the README", edit("README.md", "README.md)", "START.md)"), /START\.md does not exist/],
    ["a picture that does not exist", edit(net, "clock.webp", "watch.webp"), /watch\.webp does not exist/],
    ["a picture used nowhere", { ...right, [PICTURES + "old.webp"]: null }, /old\.webp is used nowhere/],
  ];
  const missed = cases.filter(([, files, want]) => {
    const wrong = check(files, list, ["clock.webp"]);
    return want ? !wrong.some((w) => want.test(w)) : wrong.length;
  }).map(([name]) => name);
  if (checkSizes({ screen: [1077, 600], page: [987, 570], unknown: [0, 0], popup: [905, 460] }).length !== 3) {
    missed.push("a picture of the whole screen");
  }
  return missed.map((name) => `the check does not see: ${name}`);
}

function readAll() {
  const files = {};
  const under = (dir) => fs.readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile()).map((e) => path.relative(ROOT, path.join(e.parentPath || e.path, e.name)).replace(/\\/g, "/"));
  for (const f of ["README.md", "CHANGELOG.md", "DISCLAIMER.md", ...under("docs")]) {
    files[f] = f.endsWith(".md") ? fs.readFileSync(path.join(ROOT, f), "utf8").replace(/\r\n/g, "\n") : null;
  }
  return files;
}

if (require.main === module) {
  const list = subjects(), files = readAll();
  const sizes = Object.fromEntries(Object.keys(files).filter((f) => f.startsWith(PICTURES))
    .map((f) => [f, webpSize(fs.readFileSync(path.join(ROOT, f)))]));
  const wrong = [...selfTest(), ...check(files, list, SCREENS.map((s) => s.name + EXT)), ...checkSizes(sizes)];
  for (const w of wrong) console.log("FAIL: " + w);
  if (wrong.length) process.exit(1);
  console.log(`the manual has all ${list.reduce((n, g) => n + g[1].length, 0)} subjects of What the Mod Adds, ` +
    `${SCREENS.length} pictures, no dead links`);
}
module.exports = { subjects, anchor, WHERE };
