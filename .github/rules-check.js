// Marks a pull request that changes files which steer AI tools, and text that a reader does not see
// (docs/DEVELOPMENT.md, "Check of the rules for AI tools"). Run by .github/workflows/rules.yml, tested by
// tests/rules-check.js. By hand, only reading (needs a logged-in gh):
//   node .github/rules-check.js <PR number> [owner/repo]
// Everything that comes from the pull request is data here: it is read through GitHub's API at fixed
// commits, never checked out or run, and only printed through shown().
// Three steps: collect() reads the changes into plain JSON, judge() decides on that alone, report()
// writes the texts.
const { execFile } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");

// The files that count as rules (AGENTS.md, "The rules themselves"): the one list. Compared in lower
// case (see plain()). More than any one tool loads: a file too many costs a look, one too few is a hole.
const RULES = {
  // in any folder
  names: [
    "agents.md", "agents.override.md", "agents.local.md", "agent.md",   // most tools; Codex; Windsurf
    "claude.md", "claude.local.md", ".mcp.json", ".worktreeinclude",    // Claude Code
    "gemini.md", ".env",                                                // Gemini CLI (.env can swap its system prompt)
    "copilot-instructions.md", "review.md",                             // Copilot
    ".cursorrules", ".windsurfrules", ".clinerules", ".roorules", ".goosehints", ".rules",
    ".aider.conf.yml", "opencode.json", "opencode.jsonc",
    "skill.md",                                                         // a skill, wherever a tool looks for it
    ".gitmodules",                                                      // brings in another repository's files
    ".gitattributes",                                                   // can fold a file away in GitHub's diff
  ],
  endings: [".instructions.md", ".prompt.md", ".agent.md", ".mdc", ".code-workspace"],
  // everything in them, in any folder
  folders: [
    ".github", ".claude", ".claude-plugin", ".agents", ".agent", ".codex", ".copilot", ".cursor", ".gemini",
    ".windsurf", ".devin", ".cline", ".clinerules", ".grok", ".roo", ".kiro", ".junie", ".continue", ".amazonq",
    ".opencode", ".vscode", ".devcontainer",
  ],
  // this repo's own rules in documents
  paths: [
    "contributing.md", "docs/development.md", "docs/coding-standards.md", "tests/readme.md",
    "notes/modding-guide.md",
  ],
};

const BASE = "develop";
const LABEL = "rules-read:";
// what the summary can show, and so what can be confirmed
const LISTED = 300;
const LONG_LINE = 500;
const MAX_SIZE = 2 * 1024 * 1024;
// the workflow's token gets 1000 requests an hour for the whole repo
const MAX_READS = 600;
// files a tool opens as something else than text: not read
const BINARY = /\.(png|gif|jpe?g|webp|ico|tar|gz|zip|wav|pdf|ttf|otf|woff2?)$/i;
const LINK = "120000", SUBMODULE = "160000";

// Characters that show as nothing or change how the text around them shows: control and format
// characters, everything Unicode says to ignore when shown (zero-width, direction, tags, variation
// selectors, fillers), line separators, private use, unassigned, and the empty braille pattern.
const codeOf = (c) => "U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0");
const HIDDEN = /[\p{Cc}\p{Cf}\p{DI}\p{Zl}\p{Zp}\p{Co}\p{Cn}\u2800]/u;
// the app mod's icons are private use characters of Mackie's icon font
const isIcon = (path, c) => path.startsWith("install/app-mod/") && c >= "\ue000" && c <= "\uf8ff";
// inside an emoji: its colour form (U+FE0F right after it) and the joiner between two of them
const IN_EMOJI = /(?<=\p{ExtPict})\ufe0f|(?<=\p{ExtPict}[\ufe0f\p{Emoji_Modifier}]?)\u200d(?=\p{ExtPict})/gu;

// a path as a careless file system or tool may read it: case, look-alike forms, characters without
// width, and Windows' dots, spaces and streams at the end of a name do not count
const plain = (path) => path.normalize("NFKC").replace(/[\p{Cc}\p{Cf}\p{DI}]/gu, "").toLowerCase()
  .split(/[\\/]/).map((s) => s.split(":")[0].replace(/(?<![. ])[. ]+$/, ""));

function isRule(path) {
  const parts = plain(path);
  const name = parts[parts.length - 1];
  return parts.some((p) => RULES.folders.includes(p)) || RULES.names.includes(name)
    || RULES.endings.some((e) => name.endsWith(e)) || RULES.paths.includes(parts.join("/"));
}

// Text from the pull request, safe to print: only visible ASCII, no backtick, so inside a code span it is
// no Markdown, link or mention; it cannot start a line, and without # it is no ##[command], which the
// runner reads anywhere in a line.
function shown(text) {
  const s = [...text.slice(0, 300)].map((c) => (/[ -~]/.test(c) && !"`\\#".includes(c)
    ? c : `\\u{${c.codePointAt(0).toString(16)}}`)).join("");
  return s.length > 200 || text.length > 300 ? s.slice(0, 200) + "..." : s;
}

const lines = (text) => text.replace(/\r\n/g, "\n").split("\n");

function count(list) {
  const n = new Map();
  for (const x of list) n.set(x, (n.get(x) || 0) + 1);
  return n;
}

const hiddenIn = (path, text) => [...text.replace(IN_EMOJI, "")]
  .filter((c) => c !== "\t" && HIDDEN.test(c) && !isIcon(path, c));

// Notes on hidden characters: only those the file has more of than before, so what the repo holds on
// purpose needs no list of exceptions.
function hiddenNotes(path, text, before) {
  const old = count(hiddenIn(path, lines(before).join("\n")));
  const now = count(hiddenIn(path, lines(text).join("\n")));
  const more = new Set([...now].filter(([c, n]) => n > (old.get(c) || 0)).map(([c]) => c));
  const notes = [];
  lines(text).forEach((line, i) => {
    const found = count(hiddenIn(path, line).filter((c) => more.has(c)));
    if (!found.size) return;
    const names = [...found].slice(0, 5).map(([c, n]) => `${n} x ${codeOf(c)}`);
    notes.push({ line: i + 1, text: `hidden characters: ${names.join(", ")}${found.size > 5 ? " and others" : ""}` });
  });
  return notes;
}

// What Markdown leaves out when it is shown: comments (one without an end hides the rest), and link
// definitions used as comments, such as [//]: # (text)
const UNSEEN = /<!--[\s\S]*?(?:-->|$(?![\s\S]))|^ {0,3}\[[^\]\n]*\]:[ \t]*(?:(?:#|<#?>)[ \t]*)?["'(].*$/gm;

function ruleNotes(text, before) {
  const [now, old] = [text, before].map((t) => lines(t).join("\n"));
  const oldComments = new Set(old.match(UNSEEN) || []);
  const notes = [];
  let line = 1, at = 0;
  for (const m of now.matchAll(UNSEEN)) {
    line += now.slice(at, m.index).split("\n").length - 1;
    at = m.index;
    if (!oldComments.has(m[0])) notes.push({ line, text: "a comment that does not show on the page" });
  }
  // longer than any line the file has: a table's long rows can be edited
  const limit = old.split("\n").reduce((n, l) => Math.max(n, l.length), LONG_LINE);
  now.split("\n").forEach((l, i) => {
    if (l.length > limit) notes.push({ line: i + 1, text: `a very long line (${l.length} characters)` });
  });
  return notes;
}

// one changed file: { path, change, rule, stop, notes }; stop: also in the maintainer's own pull request
function look(f) {
  const rule = isRule(f.path);
  let notes = [];
  if (f.change !== "removed" && (hiddenIn("", f.path).length || /[\t\ufffd]/.test(f.path))) {
    notes.push({ text: "hidden or unreadable characters in its name" });
  }
  if (typeof f.text === "string") notes = notes.concat(hiddenNotes(f.path, f.text, f.oldText || ""));
  const stop = notes.length > 0 || (rule && !!f.unread);
  if (f.mode === SUBMODULE) notes.push({ text: "brings in another repository (a submodule)" });
  else if (f.mode === LINK) notes.push({ text: `is a link to \`${shown(f.text || "?")}\`` });
  else if (rule && typeof f.text === "string") notes = notes.concat(ruleNotes(f.text, f.oldText || ""));
  if (f.unread) notes.push({ text: `could not be checked: ${f.unread}` });
  return { ...f, rule, stop, notes };
}

// The decision, from collect()'s JSON alone: { state, code, files }. In the maintainer's own pull
// request a changed rule is only a notice, but hidden characters stop it too (nobody types them, and
// text an AI tool copied in can carry them), and so does a rule file that could not be searched for them.
// Anybody else's must go into develop: GitHub keeps the result with the commit, and against another
// branch the same commit can show no changed rule and turn green for both.
function judge(input) {
  const files = input.files.map(look).filter((f) => f.rule || f.notes.length);
  const own = input.author === input.owner && input.sameRepo;
  if (!own && input.base !== BASE) return { state: "base", code: "", files };
  const stops = own ? files.filter((f) => f.stop) : files;
  if (!stops.length) return { state: files.length ? "notice" : "clean", code: "", files };
  if (files.length > LISTED) return { state: "many", code: "", files };
  // names the exact content that was read, so a later change to one of these files needs a new label;
  // long enough that nobody can make two versions with the same code
  const what = stops.map((f) => [f.path, f.oldMode, f.oldSha, f.mode, f.sha]);
  const code = crypto.createHash("sha256").update(JSON.stringify([input.number, what])).digest("hex").slice(0, 32);
  return { state: input.labels.includes(LABEL + code) ? "confirmed" : "open", code, files };
}

const TITLES = {
  clean: "No rules for AI tools changed, no hidden text found",
  notice: "This pull request changes rules for AI tools",
  confirmed: "Rules for AI tools: read and confirmed",
  open: "Read these files before the merge",
  many: "Too many files to read and confirm here",
  base: `This pull request must go into ${BASE}`,
};
const NEXT = {
  notice: "The maintainer's own pull request: nothing to confirm here, the review reads them.",
  many: "Please split this into smaller pull requests: no label can confirm this one.",
  base: `Please change its base branch to \`${BASE}\` (Edit, next to the title): the check then runs again by`
    + " itself. No label can confirm it here.",
};

function fileLines(files) {
  const out = [];
  for (const f of files.slice(0, LISTED)) {
    out.push(`- \`${shown(f.path)}\`: ${f.change}${f.rule ? ", steers AI tools" : ""}`);
    for (const n of f.notes.slice(0, 20)) out.push(`  - ${n.line ? `line ${n.line}: ` : ""}${n.text}`);
    if (f.notes.length > 20) out.push(`  - and ${f.notes.length - 20} more places`);
  }
  if (files.length > LISTED) out.push(`- and ${files.length - LISTED} more files`);
  return out;
}

function howToConfirm(input, code) {
  const label = LABEL + code;
  return ["", "**The maintainer:**", "",
    `1. Read these files, all of each change: [the changes up to commit ${input.head.slice(0, 7)}]`
      + `(https://github.com/${input.repo}/compare/${input.mergeBase}...${input.head}).`
      + " Look for a rule that got lost or weaker, a new command, download, address or permission,"
      + " and text that does not show.",
    "2. All fine: create this label and set it on the pull request. By hand: an AI tool never does this.", "",
    "```", label, "```", "", "The same in a terminal:", "", "```",
    // --force: no error when the label exists; two lines, as Windows PowerShell 5.1 has no &&
    `gh label create '${label}' -R ${input.repo} --force`,
    `gh pr edit ${input.number} -R ${input.repo} --add-label '${label}'`,
    "```", "",
    "The label is for exactly these versions of the files: a later change to one of them needs a new one.", "",
    "**Everyone else:** nothing to do, unless something above should not be there."];
}

// workflow commands: https://docs.github.com/actions/reference/workflow-commands-for-github-actions
const inData = (s) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const inField = (s) => inData(s).replace(/:/g, "%3A").replace(/,/g, "%2C");

// { summary, annotations, failed }
function report(input, result) {
  const { state, code, files } = result;
  const failed = !["clean", "notice", "confirmed"].includes(state);
  const level = failed ? "error" : state === "notice" ? "warning" : "notice";
  const summary = [`## ${TITLES[state]}`, "", ...fileLines(files)];
  if (state === "open") summary.push(...howToConfirm(input, code));
  if (NEXT[state]) summary.push("", NEXT[state]);
  const start = (at) => `::${level} ${at}title=${inField(TITLES[state])}::`;
  const annotations = [start("")
    + (failed ? "The job's summary says why, and what to do." : `Files listed: ${files.length}`)];
  // GitHub shows 10 annotations of a level per step
  for (const f of state === "confirmed" ? [] : files.slice(0, 9)) {
    const { line } = f.notes.find((n) => n.line) || { line: 1 };
    const at = /^[\w./-]+$/.test(f.path) ? `file=${inField(f.path)},line=${line},` : "";
    const text = [...(f.rule ? ["steers AI tools"] : []), ...f.notes.slice(0, 3).map((n) => n.text)].join("; ");
    annotations.push(start(at) + inData(`${shown(f.path)} (${f.change}): ${text}`));
  }
  return { summary: summary.join("\n") + "\n", annotations, failed };
}

// the files of a commit: path -> { mode, sha, size }
async function tree(api, repo, commit) {
  const t = await api(`repos/${repo}/git/trees/${commit}?recursive=1`);
  if (t.truncated !== false) throw new Error("too many files for GitHub to list them all");
  const files = new Map();
  for (const e of t.tree) {
    if (e.type === "tree") continue;
    if (files.has(e.path)) throw new Error("two files with the same name");
    files.set(e.path, e);
  }
  return files;
}

// { text } or { unread: why }
async function read(api, repo, e) {
  if (!(e.size <= MAX_SIZE)) return { unread: "too large" };
  const b = await api(`repos/${repo}/git/blobs/${e.sha}`);
  const bytes = Buffer.from(b.content, "base64");
  if (b.encoding !== "base64" || bytes.length !== e.size) throw new Error("a file came incomplete");
  if (bytes.includes(0)) return { unread: "not plain text" };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch {
    return { unread: "not UTF-8 text" };   // decode() throws for nothing else
  }
}

async function addText(api, repo, f, now, old) {
  if (f.change === "removed" || f.mode === SUBMODULE || BINARY.test(f.path)) return;
  Object.assign(f, await read(api, repo, now));
  if (!old || f.text === undefined) return;
  if (!isRule(f.path) && !HIDDEN.test(f.text.replace(/[\t\r\n]/g, ""))) return;
  // no text before = everything counts as new
  f.oldText = (await read(api, repo, old)).text || "";
}

async function eachOf(list, atOnce, fn) {
  const todo = [...list];
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (todo.length) await fn(todo.shift());
  }));
}

// What the pull request changes against its base branch, as plain JSON for judge(). Compares the two
// commits' full file lists instead of asking for the pull request's files: that list stops at 3000 and
// follows a push made meanwhile. A rename is a removed file and an added one, so both names are looked at.
async function collect(event, api) {
  const pr = event.pull_request;
  const repo = event.repository.full_name;
  const { merge_base_commit: { sha: mergeBase } } =
    await api(`repos/${repo}/compare/${encodeURIComponent(pr.base.ref)}...${pr.head.sha}?per_page=1`);
  const [old, now] = await Promise.all([tree(api, repo, mergeBase), tree(api, repo, pr.head.sha)]);
  const files = [];
  for (const path of [...new Set([...old.keys(), ...now.keys()])].sort()) {
    const a = old.get(path), b = now.get(path);
    if (a && b && a.sha === b.sha && a.mode === b.mode) continue;
    files.push({ path, change: !a ? "added" : b ? "changed" : "removed",
      oldMode: a ? a.mode : "", oldSha: a ? a.sha : "", mode: b ? b.mode : "", sha: b ? b.sha : "" });
  }
  if (files.length > MAX_READS) {
    throw new Error(`${files.length} changed files, more than the ${MAX_READS} it can read:`
      + " make smaller pull requests");
  }
  await eachOf(files, 8, (f) => addText(api, repo, f, now.get(f.path), old.get(f.path)));
  return { repo, number: pr.number, author: pr.user.login, owner: event.repository.owner.login,
    // null when the fork is gone
    sameRepo: !!pr.head.repo && pr.head.repo.full_name === repo,
    base: pr.base.ref, mergeBase, head: pr.head.sha, labels: pr.labels.map((l) => l.name), files };
}

function gh(path) {
  const once = () => new Promise((ok, no) => {
    execFile("gh", ["api", path], { maxBuffer: 64 * 1024 * 1024, timeout: 60000 },
      (e, out, err) => (e ? no(new Error(`GitHub did not answer: ${err.trim() || e.message}`)) : ok(out)));
  });
  return once().catch(once).then(JSON.parse);
}

async function main() {
  const [number, repo = "Oulsen/DLZ-Creator-Modded"] = process.argv.slice(2);
  let event;
  if (number) {
    const pr = await gh(`repos/${repo}/pulls/${Number(number)}`);
    event = { pull_request: pr, repository: pr.base.repo };
  } else event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const input = await collect(event, gh);
  const r = report(input, judge(input));
  console.log(r.summary + "\n" + r.annotations.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, r.summary);
  if (r.failed) process.exitCode = 1;
}

module.exports = { LABEL, LISTED, MAX_READS, MAX_SIZE, isRule, shown, judge, report, collect };

// what it could not check stays red
if (require.main === module) {
  main().catch((e) => {
    console.log(`::error title=The rules check could not finish::${inData(shown(e.message))}. `
      + "Run it again; if it stays, read the whole pull request by hand.");
    process.exitCode = 1;
  });
}
