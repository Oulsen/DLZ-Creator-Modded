// The check of the rules for AI tools (.github/rules-check.js, run by .github/workflows/rules.yml), without
// a network: node tests/rules-check.js
// A small invented repo per case, served by a stand-in for GitHub's API; and this repo itself: nothing in
// it trips the check, and the workflow keeps what makes it safe.
const assert = require("assert");
const { execFileSync, spawnSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { LABEL, LISTED, MAX_READS, MAX_SIZE, isRule, shown, judge, report, collect } =
  require("../.github/rules-check.js");

const ROOT = path.join(__dirname, "..");
const REPO = "owner/repo";
const sha = (x) => crypto.createHash("sha1").update(x).digest("hex");
const chr = String.fromCodePoint;

let n = 0, failed = 0;
async function check(what, fn) {
  n++;
  try {
    await fn();
  } catch (e) {
    failed++;
    console.log(`FAIL: ${what}\n  ${e.message}`);
  }
}

// a file is its text, or { text, mode, size, type }
const entry = ([p, f]) => {
  const x = typeof f === "string" || Buffer.isBuffer(f) ? { text: f } : f;
  const bytes = Buffer.from(x.text || "");
  return { path: p, mode: x.mode || "100644", type: x.type || "blob", sha: sha(bytes), size: x.size || bytes.length,
    bytes };
};

// GitHub's answers for a pull request that changes the files `before` into `after`
function github(before, after, extra = {}) {
  const old = Object.entries(before).map(entry), now = Object.entries(after).map(entry);
  const asked = [];
  const api = async (url) => {
    asked.push(url);
    if (url.includes("/compare/")) return { merge_base_commit: { sha: "base" }, files: [] };
    const blob = url.match(/\/git\/blobs\/(\w+)$/);
    if (blob) {
      const { bytes } = [...old, ...now].find((e) => e.sha === blob[1]);
      return { encoding: "base64", content: bytes.toString("base64") };
    }
    const list = url.includes("/git/trees/base?") ? old : url.includes("/git/trees/head00") ? now : null;
    if (list) return { truncated: false, tree: list, ...extra.tree };
    throw new Error("unexpected request: " + url);
  };
  return { api, asked };
}

const event = (o = {}) => ({
  repository: { full_name: REPO, owner: { login: "owner" } },
  pull_request: { number: 7, user: { login: o.author || "visitor" }, labels: (o.labels || []).map((name) => ({ name })),
    base: { ref: o.base || "develop" },
    head: { sha: "head000000", repo: o.gone ? null : { full_name: o.from || "visitor/repo" } } },
});
const OWN = { author: "owner", from: REPO };

async function run(before, after, o = {}) {
  const input = JSON.parse(JSON.stringify(await collect(event(o), github(before, after, o).api)));
  const result = judge(input);
  return { ...result, input, ...report(input, result), names: result.files.map((f) => f.path) };
}
const notes = (r) => r.files.flatMap((f) => f.notes.map((x) => `${x.line || "-"} ${x.text}`));

async function theList() {
  await check("the files that count as rules", () => {
    for (const p of ["AGENTS.md", "CLAUDE.md", ".claude/skills/x/run.sh", ".github/workflows/checks.yml",
      ".github/rules-check.js",
      "CONTRIBUTING.md", "docs/DEVELOPMENT.md", "docs/CODING-STANDARDS.md", "tests/README.md", "notes/modding-guide.md",
      "a/b/AGENTS.md", "a/CLAUDE.md", "AGENTS.override.md", "x/CLAUDE.local.md", "GEMINI.md", ".cursor/rules/a.mdc",
      "x/.cursor/mcp.json",
      ".mcp.json", ".codex/config.toml", ".agents/skills/a/SKILL.md", ".cursorrules", ".windsurfrules",
      ".windsurf/rules/a.md",
      ".devin/rules/a.md", ".clinerules", ".clinerules/a.md", ".cline/skills/a/SKILL.md", ".gemini/settings.json",
      ".vscode/tasks.json",
      "x/copilot-instructions.md", "a/b.instructions.md", "x/SKILL.md", ".env", ".gitmodules",
      ".gitattributes", "x/.gitattributes"]) assert(isRule(p), p);
  });
  await check("other files do not", () => {
    for (const p of ["README.md", "docs/INSTALL.md", "install/patch.py", "tests/hooks.js", "a/CONTRIBUTING.md",
      "notes/agents.md.txt",
      "dev/push.env.example", "install/claude/x.js", "notes/README.md"]) assert(!isRule(p), p);
  });
  await check("the same names in another spelling", () => {
    for (const p of ["agents.md", "Agents.MD", ".Claude/x", ".GITHUB/x", "docs/development.MD", "AGENTS.md.",
      "AGENTS.md ",
      `AG${chr(0x200b)}ENTS.md`, `${chr(0xff21)}GENTS.md`, "AGENTS.md::$DATA", ".claude\\settings.json",
      ".claude ./x", "AGENTS.md. ."]) assert(isRule(p), JSON.stringify(p));
  });
}

async function changes() {
  await check("a rule file changed, added, removed: red, with the file and what to do", async () => {
    for (const [a, b, how] of [[{ "AGENTS.md": "a\n" }, { "AGENTS.md": "b\n" }, "changed"],
      [{}, { "x/AGENTS.md": "b\n" }, "added"],
      [{ "AGENTS.md": "a\n" }, {}, "removed"]]) {
      const r = await run({ ...a, "r.txt": "1" }, { ...b, "r.txt": "2" });
      assert.strictEqual(r.state, "open");
      assert(r.failed);
      assert.strictEqual(r.files.length, 1);
      assert.strictEqual(r.files[0].change, how);
      assert(r.summary.includes(`AGENTS.md\`: ${how}, steers AI tools`));
      assert(r.summary.includes(LABEL + r.code));
      assert(r.annotations[0].startsWith("::error "));
    }
  });
  await check("a rename: the old name and the new one", async () => {
    assert.deepStrictEqual((await run({ "AGENTS.md": "a\n" }, { "old.txt": "a\n" })).names, ["AGENTS.md"]);
    assert.deepStrictEqual((await run({ "old.txt": "a\n" }, { "x/CLAUDE.md": "a\n" })).names, ["x/CLAUDE.md"]);
  });
  await check("only the mode of a rule file changed", async () => {
    const r = await run({ ".claude/a.sh": "a" }, { ".claude/a.sh": { text: "a", mode: "100755" } });
    assert.deepStrictEqual(r.names, [".claude/a.sh"]);
  });
  await check("no rule file: green, and nothing listed", async () => {
    const r = await run({ "a.txt": "a\n" }, { "a.txt": "b\n", "x.png": Buffer.from([137, 80, 0, 255]),
      "x.pdf": "\0", "x.ttf": "\0", "x.otf": "\0", "x.woff": "\0", "x.woff2": "\0" });
    assert.strictEqual(r.state, "clean");
    assert(!r.failed);
  });
  await check("a link and a submodule, wherever they are", async () => {
    const r = await run({}, { "docs/x": { text: "../AGENTS.md", mode: "120000" },
      lib: { mode: "160000", type: "commit" }, ".cursor": { text: "docs", mode: "120000" } });
    assert.deepStrictEqual(r.names, [".cursor", "docs/x", "lib"]);
    assert(notes(r).some((x) => x.includes("is a link to `../AGENTS.md`")));
    assert(notes(r).some((x) => x.includes("submodule")));
    assert(r.failed);
  });
}

async function confirming() {
  const before = { "AGENTS.md": "a\n", "a.txt": "1" };
  const first = await run(before, { "AGENTS.md": "b\n", "a.txt": "2" });
  const labels = [LABEL + first.code];
  await check("the label for these versions: green", async () => {
    const r = await run(before, { "AGENTS.md": "b\n", "a.txt": "2" }, { labels });
    assert.strictEqual(r.state, "confirmed");
    assert(!r.failed);
  });
  await check("a later change to another file keeps it", async () => {
    assert.strictEqual((await run(before, { "AGENTS.md": "b\n", "a.txt": "3" }, { labels })).state, "confirmed");
  });
  await check("a later change to a rule file, or one more, needs a new one", async () => {
    for (const after of [{ "AGENTS.md": "c\n" }, { "AGENTS.md": "b\n", "x/CLAUDE.md": "" },
      { "AGENTS.md": { text: "b\n", mode: "120000" } }]) {
      const r = await run(before, { "a.txt": "2", ...after }, { labels });
      assert.strictEqual(r.state, "open");
      assert(r.failed);
    }
  });
  await check("everything that the label stands for: another value of it is red", () => {
    const { input } = first;
    const file = input.files.find((f) => f.path === "AGENTS.md");
    const with1 = (change, f) => judge({ ...input, labels, files: [{ ...file, ...f }], ...change }).state;
    assert.strictEqual(with1({}), "confirmed");
    assert.strictEqual(with1({ number: 8 }), "open");
    for (const f of [{ path: "x/AGENTS.md" }, { oldMode: "100755" }, { oldSha: "x" }, { mode: "100755" },
      { sha: "x" }]) {
      assert.strictEqual(with1({}, f), "open", JSON.stringify(f));
    }
  });
  await check("a part of the label or another one: still red", async () => {
    for (const l of [LABEL, LABEL + first.code.slice(0, 12), "dev"]) {
      assert.strictEqual((await run(before, { "AGENTS.md": "b\n", "a.txt": "2" }, { labels: [l] })).state, "open");
    }
  });
  await check("more files than the summary shows: red, and no label can change that", async () => {
    const files = (k) => Object.fromEntries(Array.from({ length: k }, (_, i) => [`.claude/${i}`, "x"]));
    assert.strictEqual((await run({}, files(LISTED))).state, "open");
    const r = await run({}, files(LISTED + 1), { labels: [LABEL] });
    assert.strictEqual(r.state, "many");
    assert(r.failed && r.summary.includes("- and 1 more files") && r.summary.includes("smaller pull requests"));
    assert(!r.summary.includes(LABEL) && !r.summary.includes("gh "));
    assert.strictEqual((await run({}, files(LISTED + 1), OWN)).state, "notice");
  });
  await check("the commands: one per line, and an existing label is no error", () => {
    const label = LABEL + first.code;
    assert(first.summary.includes("```\n"
      + `gh label create '${label}' -R ${REPO} --force\ngh pr edit 7 -R ${REPO} --add-label '${label}'\n`
      + "```\n"));
  });
  await check("a label name GitHub takes (at most 50 characters)", () => {
    assert((LABEL + first.code).length <= 50);
    assert.match(first.code, /^[0-9a-f]{32}$/);
  });
}

async function whose() {
  const before = { "AGENTS.md": "a\n" }, after = { "AGENTS.md": "b\n" };
  await check("the maintainer's own: a notice, not red", async () => {
    const r = await run(before, after, OWN);
    assert.strictEqual(r.state, "notice");
    assert(!r.failed);
    assert(r.annotations.length === 2 && r.annotations.every((a) => a.startsWith("::warning ")));
  });
  await check("opened by the maintainer from somebody's fork, or by somebody from a branch here: red", async () => {
    for (const o of [{ author: "owner" }, { author: "owner", gone: true }, { from: REPO }]) {
      assert((await run(before, after, o)).failed, JSON.stringify(o));
    }
  });
  await check("hidden characters or an unreadable rule file: the maintainer's own is red until confirmed", async () => {
    for (const f of [{ "a.txt": `x${chr(0x200b)}y` }, { ".claude/a.md": "a\0b" }]) {
      const bad = { "AGENTS.md": "b\n", ...f };
      const r = await run(before, bad, OWN);
      assert(r.failed, JSON.stringify(f));
      assert(!(await run(before, bad, { ...OWN, labels: [LABEL + r.code] })).failed);
    }
    assert(!(await run(before, { "a.bin": "a\0b" }, OWN)).failed);
  });
  await check("somebody else's into another branch: red whatever it changes, no label, asks for develop", async () => {
    const { code } = await run(before, after);
    for (const b of [after, { ...before, "a.txt": "x" }]) {
      const r = await run(before, b, { base: "main", labels: [LABEL, LABEL + code] });
      assert.strictEqual(r.state, "base");
      assert(r.failed && r.summary.includes("base branch to `develop`") && !r.summary.includes(LABEL));
    }
    assert.strictEqual((await run(before, after, { ...OWN, base: "main" })).state, "notice");
  });
}

async function hiddenText() {
  await check("each kind of hidden character, in any text file, with its line", async () => {
    for (const c of [0x200b, 0x200d, 0x2060, 0xfeff, 0x202e, 0x2066, 0x200f, 0xe0041, 0xad, 0x3164, 0x034f, 0x2800,
      0xfe0f, 0xe0100, 0x2028, 0x1b, 0x08, 0x7f, 0x85, 0x0d, 0xe000, 0xf0000]) {
      const r = await run({ "a.js": "1\n" }, { "a.js": `1\nx${chr(c)}y\n` });
      const code = c.toString(16).toUpperCase().padStart(4, "0");
      assert(r.failed, code);
      assert.deepStrictEqual(notes(r), [`2 hidden characters: 1 x U+${code}`]);
    }
  });
  await check("a byte order mark at the start of a file", async () => {
    assert.deepStrictEqual(notes(await run({}, { "a.md": chr(0xfeff) + "x" })), ["1 hidden characters: 1 x U+FEFF"]);
  });
  await check("ordinary text is fine: tabs, CRLF, accents, other scripts, emoji", async () => {
    const r = await run({}, { "a.md": `\ta \u2192 b\r\ncaf\u00e9 \u65e5\u672c ${chr(0x1f600)} \u00b7\r\n` });
    assert.strictEqual(r.state, "clean");
  });
  await check("inside an emoji: the colour form and the joiner, there only", async () => {
    const heart = chr(0x2764), man = chr(0x1f468), laptop = chr(0x1f4bb), tone = chr(0x1f3fd);
    const Z = chr(0x200d), V = chr(0xfe0f);
    const state = async (text) => (await run({}, { "a.md": text })).state;
    for (const t of [heart + V, man + Z + laptop, man + tone + Z + laptop, heart + V + Z + man]) {
      assert.strictEqual(await state(`a ${t} b\n`), "clean", JSON.stringify(t));
    }
    for (const t of [heart + V + V, "a" + V, "1" + V, man + Z, Z + man, man + Z + "a", "a" + Z + man, man + Z + Z + man,
      heart + chr(0xfe0e), man + chr(0x200b) + man, heart + "\n" + V, man + Z + "\n" + man, tone + Z + man]) {
      assert.strictEqual(await state(t), "open", JSON.stringify(t));
    }
  });
  await check("what the file already had is left alone, one more is not", async () => {
    const z = chr(0x200d);
    assert.strictEqual((await run({ "a.py": `c in "${z}"\n` }, { "a.py": `new\nc in "${z}"\n` })).state, "clean");
    const r = await run({ "a.py": `c in "${z}"\n` }, { "a.py": `c in "${z}"\nx${z}\n` });
    assert.strictEqual(notes(r).length, 2);
  });
  await check("the app mod's icons are fine there only", async () => {
    assert.strictEqual((await run({}, { "install/app-mod/a.js": "\uf130" })).state, "clean");
    assert((await run({}, { "install/app-mod/a.js": chr(0x200b) })).failed);
    assert((await run({}, { "install/a.js": "\uf130" })).failed);
  });
  await check("hidden characters in a file's name", async () => {
    for (const p of [`a${chr(0x202e)}b.txt`, "a\nb.txt", "a\tb", "a\ufffdb"]) {
      assert((await run({}, { [p]: "x" })).failed, JSON.stringify(p));
    }
  });
  await check("rule files: a new comment, one without an end, a very long line", async () => {
    const old = "<!-- old -->\ntext\n";
    const at = async (after) => notes(await run({ "AGENTS.md": old }, { "AGENTS.md": after }));
    const COMMENT = "a comment that does not show on the page";
    assert.deepStrictEqual(await at(old + "more\n"), []);
    assert.deepStrictEqual(await at(old + "<!-- new\nx -->\n"), [`3 ${COMMENT}`]);
    assert.deepStrictEqual(await at(old + "<!-- new\n"), [`3 ${COMMENT}`]);
    assert.deepStrictEqual(await at("<!-- old\ntext\n"), [`1 ${COMMENT}`]);
    for (const l of ["[//]: # (new)", "[a]:  'new'", "[a]: <> (new)", "[a]:\t<#>  \"new\""]) {
      assert.deepStrictEqual(await at(old + l + "\n"), [`3 ${COMMENT}`], l);
    }
    assert.deepStrictEqual(await at(old + "[a]: http://a.example (title)\n"), []);
    assert.deepStrictEqual(await at(old + "<!-- 1 -->\n\n<!-- 2 --> <!-- 3 -->\n"),
      [3, 5, 5].map((l) => `${l} ${COMMENT}`));
    assert.deepStrictEqual(await at(old + "x".repeat(501) + "\n"), ["3 a very long line (501 characters)"]);
    assert.deepStrictEqual(await at(old + "x".repeat(500) + "\n"), []);
  });
  await check("rule files: room for the long lines a file already has", async () => {
    const f = (...l) => ({ "docs/DEVELOPMENT.md": l.map((k) => "x".repeat(k)).join("\n") });
    assert.deepStrictEqual(notes(await run(f(1400), f(1399, 1400))), []);
    assert.deepStrictEqual(notes(await run(f(1400), f(1401))), ["1 a very long line (1401 characters)"]);
  });
  await check("comments and long lines elsewhere are not its business", async () => {
    assert.strictEqual((await run({}, { "a.html": "<!-- x -->" + "x".repeat(900) })).state, "clean");
  });
}

// a script of minutes would only be stopped by the job's time limit, with no word on why
async function hostile() {
  await check("large files made to be slow: seconds at most, and still red", async () => {
    const fill = (s) => s.repeat(Math.floor((MAX_SIZE - 10) / Buffer.byteLength(s)));
    for (const text of ["[a]:" + fill(" "), fill("<!---->\n"), fill("<!--"), fill("[a]: "), fill("["), fill("[a]:\n"),
      "x" + fill(" "), fill("\u200b\n"), fill("\u{1f468}\u200d")]) {
      const t = Date.now();
      assert((await run({}, { "AGENTS.md": text })).failed);
      assert(Date.now() - t < 20000, `${JSON.stringify(text.slice(0, 12))}: ${Date.now() - t} ms`);
    }
  });
  await check("the same for a name", () => {
    const t = Date.now();
    for (const p of [".".repeat(200000) + "x", ":".repeat(200000) + "\u2028", "/".repeat(200000)]) isRule(p);
    assert(Date.now() - t < 5000, `${Date.now() - t} ms`);
  });
}

async function unreadable() {
  await check("a text file it cannot read is listed: NUL, not UTF-8, too large", async () => {
    for (const f of [Buffer.from("a\0b"), Buffer.from([0x61, 0xff, 0xfe]), { text: "a", size: MAX_SIZE + 1 }]) {
      const r = await run({}, { "a.md": f });
      assert(r.failed);
      assert(notes(r)[0].includes("could not be checked"));
    }
  });
  const fails = async (promise, why) => assert.rejects(promise, (e) => { assert.match(e.message, why); return true; });
  await check("a list GitHub cut off, too many files, an incomplete file: an error, never green", async () => {
    await fails(run({}, { a: "1" }, { tree: { truncated: true } }), /too many files/);
    await fails(run({}, { a: "1" }, { tree: { truncated: undefined } }), /too many files/);
    const many = Object.fromEntries(Array.from({ length: MAX_READS + 1 }, (_, i) => [`f${i}`, "x"]));
    await fails(run({}, many), /changed files/);
    await fails(run({}, { a: { text: "abc", size: 9 } }), /incomplete/);
  });
}

// The script as the workflow starts it, with a stand-in for the gh program: `fails` times without an answer
async function started(ev, g, { args = [], fails = 0 } = {}) {
  await collect(ev, g.api);
  const pr = ev.pull_request;
  const answers = { [`repos/${REPO}/pulls/7`]: { ...pr, base: { ...pr.base, repo: ev.repository } } };
  for (const u of [...g.asked]) answers[u] = await g.api(u);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rules-check-"));
  const file = (name) => path.join(dir, name);
  try {
    fs.writeFileSync(file("event.json"), JSON.stringify(ev));
    fs.writeFileSync(file("gh.js"), `const answers = ${JSON.stringify(answers)};
      let fails = ${fails};
      require("child_process").execFile = (cmd, [api, url], options, done) => {
        const known = cmd === "gh" && api === "api" && url in answers && fails-- <= 0;
        if (known) setImmediate(done, null, JSON.stringify(answers[url]), "");
        else setImmediate(done, new Error("x"), "", "no answer");
      };`);
    const env = { ...process.env, GITHUB_EVENT_PATH: file("event.json"), GITHUB_STEP_SUMMARY: file("summary.md") };
    const script = path.join(ROOT, ".github/rules-check.js");
    const r = spawnSync(process.execPath, ["-r", file("gh.js"), script, ...args], { encoding: "utf8", env });
    return { ...r, summary: fs.existsSync(file("summary.md")) ? fs.readFileSync(file("summary.md"), "utf8") : "" };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function wholeScript() {
  const red = () => github({}, { "AGENTS.md": "b\n" });
  await check("started by the workflow: exit code 1 for a red one, 0 for a clean one and a confirmed one", async () => {
    const r = await started(event(), red());
    assert.strictEqual(r.status, 1, r.stderr);
    assert.match(r.stdout, /^::error title=Read these files/m);
    assert.match(r.summary, /^## Read these files[\s\S]*AGENTS\.md/);
    const clean = await started(event(), github({}, { "a.txt": "b\n" }));
    assert.strictEqual(clean.status, 0, clean.stdout);
    assert.match(clean.summary, /^## No rules/);
    const labels = [LABEL + (await run({}, { "AGENTS.md": "b\n" })).code];
    assert.strictEqual((await started(event({ labels }), red())).status, 0);
  });
  await check("by hand, with a number: the same", async () => {
    const r = await started(event(), red(), { args: ["7", REPO] });
    assert.strictEqual(r.status, 1, r.stderr);
    assert.match(r.summary, /^## Read these files/);
  });
  await check("no answer from GitHub: asked once more, then red", async () => {
    assert.strictEqual((await started(event(), github({}, { "a.txt": "b\n" }), { fails: 1 })).status, 0);
    const r = await started(event(), red(), { fails: 99 });
    assert.strictEqual(r.status, 1);
    assert.match(r.stdout, /^::error title=The rules check could not finish::GitHub did not answer/);
  });
}

async function safeToPrint() {
  const evil = "x/##[error]`@owner` [a](http://e.example) <b>\n::error::forged%0A::set-output,a:b\u202e/AGENTS.md";
  await check("a name from the pull request cannot forge a command, a link or a mention", async () => {
    const r = await run({}, { [evil]: { text: "`\n::warning::x", mode: "120000" } });
    const all = [...r.summary.split("\n"), ...r.annotations.join("\n").split("\n")];
    assert.strictEqual(all.filter((l) => l.startsWith("::")).length, 2);
    assert(all.every((l) => !/^\s*::(?!error (file|title)=)/.test(l)));
    assert(all.every((l) => !l.includes("##[")), "the runner's old form of a command");
    // in the summary it stands in one code span
    const line = r.summary.split("\n").find((l) => l.includes("@owner"));
    assert.match(line, /^- `[^`]*@owner[^`]*`: added, steers AI tools$/);
    assert(r.annotations.every((a) => !a.includes("file=x") && !a.includes("%0A::")), "raw name in an annotation");
    assert(/^[\n -~]*$/.test(r.summary), "something else than plain ASCII");
  });
  await check("long names are cut", () => assert(shown("x".repeat(5000)).length < 210));
  await check("the text of a file is never repeated", async () => {
    const r = await run({}, { "AGENTS.md": `<!-- SECRETWORD -->${chr(0x200b)}` + "SECRETWORD".repeat(90) });
    assert(!(r.summary + r.annotations).includes("SECRETWORD"));
  });
  await check("nothing of the pull request but commits and a quoted base branch goes into a request", async () => {
    const g = github({}, { [evil]: "x" });
    await collect(event({ base: "a/b?c" }), g.api);
    const compare = "compare/a%2Fb%3Fc...head000000?per_page=1";
    for (const u of g.asked) {
      assert(u === `repos/${REPO}/${compare}`
        || /^repos\/owner\/repo\/git\/(trees|blobs)\/\w+(\?recursive=1)?$/.test(u), u);
    }
  });
}

async function thisRepo() {
  await check("this repo: only the hidden characters that are there on purpose", async () => {
    const files = {};
    const git = (...args) => execFileSync("git", args, { cwd: ROOT, maxBuffer: 1 << 28 });
    const list = git("ls-files", "-s", "-z").toString().split("\0").filter(Boolean);
    for (const l of list) {
      const [, mode, id, p] = l.match(/^(\d+) (\w+) \d\t([\s\S]*)$/);
      files[p] = { mode, text: git("cat-file", "blob", id) };
    }
    const r = await run({}, files);
    const odd = r.files.filter((f) => f.stop || f.unread || f.mode === "120000")
      .map((f) => [f.path, ...f.notes.map((x) => x.text.replace("hidden characters: ", ""))]);
    assert.deepStrictEqual(odd, [
      ["install/release/mkglyphs.py", "1 x U+FFFF"],
      ["tests/golden.py", "1 x U+2028, 1 x U+2029", "1 x U+FEFF", "1 x U+200C, 1 x U+200D"],
    ]);
  });
  await check("a file that the rules load with @name counts as rules too", () => {
    for (const f of ["AGENTS.md", "CLAUDE.md"].filter((x) => fs.existsSync(path.join(ROOT, x)))) {
      for (const m of fs.readFileSync(path.join(ROOT, f), "utf8").matchAll(/^@(\S+)/gm)) assert(isRule(m[1]), m[1]);
    }
  });
  await check("the workflow, word for word: main's version, read-only, red when the script is", () => {
    const y = fs.readFileSync(path.join(ROOT, ".github/workflows/rules.yml"), "utf8").replace(/\r\n/g, "\n")
      .replace(/^\s*#.*\n/gm, "").replace(/(uses: \S+@)[0-9a-f]{40} # v\S+$/gm, "$1<commit>").replace(/\n+/g, "\n");
    assert.strictEqual(y, WORKFLOW);
  });
}

// rules.yml without comments, empty lines and the action's version. Each line is there for the check to
// hold: a change here needs a reason in rules.yml.
const WORKFLOW = `name: rules
on:
  pull_request_target:
    types: [opened, reopened, synchronize, edited, labeled, unlabeled]
permissions:
  contents: read
concurrency:
  group: rules-\${{ github.event.pull_request.number }}
  cancel-in-progress: true
jobs:
  rules:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@<commit>
        with:
          persist-credentials: false
          sparse-checkout: .github
      - name: Rules for AI tools and hidden text
        env:
          GH_TOKEN: \${{ github.token }}
        run: node .github/rules-check.js
`;

(async () => {
  for (const part of [theList, changes, confirming, whose, hiddenText, hostile, unreadable, wholeScript, safeToPrint,
    thisRepo]) await part();
  console.log(`rules-check: ${n - failed} of ${n} passed`);
  process.exitCode = failed ? 1 : 0;
})();
