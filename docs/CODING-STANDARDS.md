# Coding standards

What good code looks like in this repo. The rules are short and checkable. Each one names the tool or
test that enforces it and the reason in one clause. They apply to new and changed code. The existing
code is brought up to them in #354 (its body holds the refactor plan). The hard rules in
`CLAUDE.md` and the ground rules in `notes/modding-guide.md` come first. Where a rule here conflicts
with them, they win.

Tool configs at the repo root: `.editorconfig`, `ruff.toml`, `.shellcheckrc`, `eslint.config.js`.
GitHub (`checks.yml`) runs today: the unit tests, `tests/hooks.js`, the syntax of every script, ShellCheck at error
level, and busybox `sh -n` on the installer. It also reports ESLint, Ruff and ShellCheck warnings in `install/**`
without failing (a count each, until it reaches 0 and the tool becomes a gate, #354).

## 0. Frozen: never reformat, rename or "clean up"

Some text is compared byte for byte or by exact string. An edit that looks harmless breaks
installs or updates on cards that are already out there.

| What | Why it is frozen | Checked by |
|---|---|---|
| Anchors in `install/patch.py` (the 2nd value of each tuple) and the order of the tables | Exact strings in Mackie's minified code, each counted, and later patches chain on earlier ones | `patch.py --check`, `tests/patches.sh` |
| The 8 guard files in `GUARDS` (`dlzmod-update`): `dlzmod-emmc-ro{,.service}`, `60-dlzmod-emmc-ro.rules`, `dlzmod-cardcheck`, the `dlzmod.conf` drop-ins of `flash-gd32`, `flash-fpga`, `upgradedaemon`, `upgraderun` | Pinned by sha256: one changed byte and every card refuses the update | `dlzmod-update` step 3, `tests/update-checks.sh` |
| The early-start drop-ins of `dlzmod-update` and `dlzmod-grow-data` | Must equal `EARLY_CONF` exactly | `shape_ok` in `dlzmod-update` |
| In `dlzmod-update`: the `GUARDS=` block, the line `if grep -qx usr/local/sbin/dlzmod-update <<< "$changed"; then` and every gate string in its list | Every *released* updater looks for them in a new copy of itself and refuses the update without them | `tests/update-checks.sh` (every released updater's gate) |
| `%%DLZMOD_VERSION%%`, `"%%DLZMOD_NOTES%%"` | `patch.py` requires each exactly once | `patch.py` |
| The first part of each mod, `install/app-mod/dlzmod.js` and `install/server-mod/dlzmod-server.js` (their names), and `DLZMOD_keys` in `dlzmod.js` | Every *released* updater refuses a package without these two files ("incomplete"); `apply-mod.sh` reads the hub keys' defaults from `dlzmod.js` alone | `dlzmod-update`'s list, `tests/update-checks.sh`, `test-dlzmod.js` ("apply-mod.sh finds DLZMOD_keys") |
| Every `DLZMOD_` name used in a patch replacement | Mackie's patched code calls it | `tests/hooks.js` |
| Hub keys (`dlzmod.*`), message names (`DLZMOD_*`), file paths on the card (`/var/lib/dlzmod*`, `DLZDATA/dlzmod-*`) | Saved in `srv_data.json` and on cards, and sent between processes and versions. A rename needs a migration | unit tests, review |

`.editorconfig` switches whitespace fixes off for the frozen files. No formatter may run over them.

**The frozen text is exempt from every rule below.** No rule is a reason to edit it: not its
comments, quoting, unit settings, line length or ShellCheck directives. A file that holds frozen text
(`dlzmod-update`, `patch.py`) follows the rules only outside it.

## 1. Cross-cutting

**C1. Comments say why, not what and not when.** A comment carries what the code cannot show: the
constraint, the Mackie behaviour relied on, or the reason a simpler way fails. It does not tell
the history ("no longer", "since #141", "used to"). History belongs in git, the issue and
`CHANGELOG.md`. *Reason: a comment that narrates the past is wrong the day the code changes.*
- Issue numbers only where a reader must follow the link to understand a non-obvious constraint,
  at most one per place, at the end of the sentence. Never as a label (`// #55: ...`,
  `# #302: ...`). Test names may end with the issue a regression test pins.
- Confidence tags (`[device]`, `[static]`, `[guess]`) stay where the code relies on Mackie
  behaviour. They say how sure the reliance is.
- A function's comment is at most about 6 lines. Longer explanations go into the topic note,
  with a pointer (`notes/mod.md`, "…").
- Enforced by: review (`/code-review`, the `comment-cleanup` skill). The count of comment lines
  with `#N` is tracked in the refactor plan.

**C2. Names.** The JS mods: every top-level name starts with `DLZMOD_`, functions are lowerCamel
(`DLZMOD_backupRow`), constants UPPER (`DLZMOD_CTL_LED`). Hub keys are `dlzmod.<feature>.<name>`,
messages `DLZMOD_<VERB>`. Shell: UPPER for settings and values shared between scripts, lower or
`_prefixed` for the rest. Python: PEP 8 (snake_case, CapWords classes). Files on the card are
`dlzmod-<what>`. A name says what a thing is, not which issue added it. *Reason: the bundle's global
scope is shared with Mackie's ~70 globals the mod uses.* Enforced by: `tests/hooks.js` (hooks
exist), ESLint `no-undef`/`no-redeclare`, review.

**C3. Size.** A function fits on one screen: about 60 lines and a cyclomatic complexity of 15 or
less. Nesting goes at most 4 levels deep. Past that, split by step and name the steps.
*Reason: the kernel's "one or two screenfuls" and Google's "about 40 lines".* Enforced by: ESLint
`complexity` 15, `max-depth` 4 and `max-lines-per-function` 80 (warnings). Ruff `C901` 15 and
`PLR0915` 60. Shell by review.
- The app and server mods are each one script in a part per feature: `parts.txt` in their folder
  lists the parts in the order `patch.py` joins them, with what each holds. New code goes into its
  feature's part, a new feature into a new part listed there, not at the end of the last one.

**C4. A mod failure falls back to stock.** A feature that breaks leaves Mackie's own behaviour, not
a broken screen or a stopped boot. A safety check that cannot decide refuses: it fails closed, it
counts what it compared, and it refuses when the count is off. *Reason: the mixer must never be the
first to find a failure path.* Enforced by: unit tests of the failure branch, the card rehearsals
for write paths, and the device review.

**C5. No silent errors.** Every caught error is either handled (with a log line naming what failed)
or deliberately ignored with a comment inside the empty block that says why ("best effort: the
socket may already be closed"). *Reason: a swallowed error shows up later as a riddle in a boot log.*
Enforced by: ESLint `no-empty`, Ruff `BLE`, review.

**C6. State on the card is written atomically.** Write a temp file, flush it to disk, rename it,
then flush the folder. Follow the server mod's `DLZMOD_updateNoteSeen` or, in shell, `sync <file>`
before `mv` and then `sync`. `patch.py`'s `write_atomic` flushes the file but not the folder after
the rename, and #354 adds that. *Reason: the mixer is
switched off by cutting the power, with ext4 `commit=10`.* Enforced by: review, the rehearsals'
power-cut cases.

**C7. No new runtime dependencies on the card.** Only what the clone has: node 18, python3.10
(stdlib), dash, bash 5.1, busybox (installer), coreutils, util-linux, systemd 249 and openssl. No
npm or pip packages, nothing downloaded at run time. PC tools may use Pillow (`mklayers.py`) and the
dev tools Node with Chrome. *Reason: the card is built from the mixer's own eMMC, and nothing else
is on it.* Enforced by: review, the rehearsals (they run the mixer's own binaries).

**C8. Performance on the mixer** (~120 MB free RAM, CPU 3 reserved for dspserver):
- Nothing of the mod runs on CPU 3. Own long-running units set `CPUAffinity=0 1 2`, and
  diagnostics also set `Nice=5`.
- No polling faster than once a second in steady state. Prefer events: `Data.regWidget`, the hub's
  messages, `fs.watch` where it works, and systemd paths.
- No synchronous file or process calls (`readFileSync`, `execFileSync`) in the server mod's
  per-message or per-frame paths. Use them only at start-up or on a user action.
- No allocation-heavy work in paint and per-frame hooks (`DLZMOD_vuPaintMod`, redraw flags): no
  new arrays or objects per frame, and no string building per meter.
- Caches and lists have a bound, and the code says what it is.
- A cost is measured on the mixer with `ps` per thread within minutes, never with a load test on a
  running mixer (`CLAUDE.md`).
- *Reason: the UI and the hub share three cores with Weston and glesgui, and the audio has no slack.*
  Enforced by: review and the device review.

**C9. Both models.** Code that differs per model branches on `LITE_MODE` / `.dlzlite` in one
named place per feature. Both branches have a test. *Reason: only an XS is at hand.* Enforced by:
the unit tests (both `lite` values), the device review's "Both models" point.

**C10. Layout.** UTF-8, LF and a final newline, without trailing spaces. Indentation is 2 spaces
(JS, shell, YAML) or 4 (Python, PowerShell). Code lines are at most 120 characters. Exceptions are
anchor strings in `patch.py` and expected strings in tests. No formatter is run over the existing
code. *Reason: the layout is already consistent, and a mass reformat would break `git blame`, every
open branch and the frozen texts.* Enforced by:
- `.editorconfig`, which sets `max_line_length = 120` for editors that honour it (it checks nothing).
- Ruff `E501` for Python.
- Review for JS and shell: no linter checks their line length.

## 2. JavaScript (the app, server and graph mods, the tests, the dev tools)

**J1. Plain scripts, one script per runtime.** No modules, `import` or `export`. Targets: ES2022 for
the app and server mods (node 18 on the mixer, the app mod also in phone and laptop browsers) and
ES2020 for the graph mod (dspserver's QuickJS 2021-03-27). The app and server mods' parts are one
script: a part uses the other parts' top-level names as its own, and `eslint.config.js` gives each
part those names. *Reason: `patch.py` appends the mod (the parts joined) to Mackie's bundle.*
Enforced by: ESLint `ecmaVersion`, `tests/patches.sh` (parse by the mixer's own node).

**J2. Hooks are one call.** A patch replacement adds a call such as `DLZMOD_x(args)` and, where
needed, a `return`. The logic lives in the mod file, where it is tested. Long replacements are
only for lists of registrations. *Reason: logic in an anchor string cannot be linted, tested or read.*
Enforced by: review of `patch.py`, `tests/hooks.js`.

**J3. Hoisting rules.** Functions that hooks call are function declarations. Top-level state that a
hook may read before the mod's own lines have run is a `var`. Everything else is `const` / `let`.
*Reason: a `const` read before its line throws inside Mackie's code.* Enforced by: `tests/hooks.js`.

**J4. State lives in one named object per feature, not on functions.** New code writes
`var DLZMOD_update = { running: false, ... }`, not `DLZMOD_updateUpload.running = true`. *Reason:
state on a function object is invisible to a reader and to the tests' resets (56 such fields today).*
Enforced by: review.

**J5. Hooks on hot paths never throw into Mackie's code.** Paint, per-frame and per-message hooks
guard their inputs and return the stock result when unsure. *Reason: a throw in the render loop
freezes the screen.* Enforced by: unit tests, review.

**J6. Node APIs in the server mod.** Use `const fs = require("fs")` once at the top of a function
that needs it, not inline in an expression. A top-level `const` would be unset when a hook runs
early. Child processes: `execFile`/`spawn` with an argument array and a timeout, never a shell
string with values put into it. Anything that can hang (media, network, a pulled stick) gets a
time limit. *Reason: the hub runs as root and must not block.* Enforced by: review, unit tests.

**J7. Lint.** `eslint.config.js`: correctness rules as errors (`no-undef` with Mackie's globals
listed per runtime, `no-empty`, `eqeqeq`, …), size rules as warnings. Not `no-var` (J3).
Prettier: **no**, see C10. *Reason: a misspelt Mackie global passes `node --check` and throws only on
the mixer.* Run: `npx --yes eslint@10 .`

**J8. Tests.** Each new function in the app or server mod gets a test in its unit test file that
fails without it. What is visible on screen also gets a sandbox screenshot. Functions the tests never
call today are listed in the refactor plan. Do not add to that list.

## 3. Shell (scripts on the card, the installer, build scripts, tests)

**S1. Dialect by shebang, and declared to ShellCheck.**
- `#!/bin/sh` on the mixer is dash 0.5.11: no `[[ ]]`, arrays, `<( )`, `${v//}` or
  `set -o pipefail` (dash in Ubuntu 22.04 has no pipefail).
- The installer runs under busybox sh.
- Use bash where arrays or pipefail are needed.
- `local` is allowed in all three. Declare and assign on separate lines (`local v; v=$(cmd)`) so
  the status is not hidden.
- *Reason: a global `_x` in one helper overwrites the caller's `_x`.*
- Target state, which #354 PR 4 brings: the dash scripts say `# shellcheck shell=dash` and the
  installer's say `# shellcheck shell=busybox`. That needs ShellCheck 0.10 or later, so the same PR
  pins it in `checks.yml` (the runner's apt has 0.9). The frozen `dlzmod-emmc-ro` and
  `dlzmod-cardcheck` get no directive: CI passes `-s dash` for them by path. Today ShellCheck reads
  `#!/bin/sh` as strict POSIX, and the two sourced installer scripts say `shell=sh`.
- Enforced by: ShellCheck, the CI step that parses the installer with busybox.

**S2. Errors are checked explicitly on the mixer.** Use `set -u` everywhere and
`cmd || fail "what failed"` on every step that writes or decides. Use `set -e` only in PC build
scripts, and never rely on it inside a function called from `if`, `&&`, `||` or `!`. A block whose
status matters runs as a plain command, and `$?` is tested after it. *Reason: bash and dash switch
`set -e` off in tested contexts (BashFAQ 105).* Enforced by: review, the rehearsals.

**S3. Quote every expansion.** The exceptions are deliberate word splitting, marked
`# shellcheck disable=SC2086` with the reason. Write `a && b || c` only when `c` is right for a
failure of `a` *or* `b`, and use `if` otherwise. *Reason: the update and the installer handle paths
on cards.* Enforced by: ShellCheck SC2086, SC2015.

**S4. Structure.** A script longer than about 50 lines has functions and a short main flow at the
bottom. One command per line, with continuation lines of at most 120 characters. A new script that
outgrows about 300 lines or needs data structures belongs in Python (stdlib), unless it must run
where python is missing (the installer's busybox, before the chroot). *Reason: Google's shell
guide; 100-plus-line chains are where `||` binds wrongly.* Enforced by: review.

**S5. systemd units.** The frozen units in section 0 are exempt. `dlzmod-emmc-ro.service` and the
guard drop-ins stay byte for byte as they are.
- Every other `Type=oneshot` states `TimeoutStartSec=` and the reason for it. systemd's default for
  oneshot is no timeout at all.
- `infinity` is a valid choice where killing the unit halfway is worse than waiting. An example is
  `dlzmod-grow-data`, if a resize cut off midway can leave DLZDATA damaged; #354 decides.
- Long-running units use `Type=exec`, `Restart=on-failure` and a `RestartSec=`.
- Optional units use `Wants=` + `After=`, never `Requires=` on Mackie's units.
- `DefaultDependencies=no` only through the updater's known `EARLY_CONF`.
- Sandboxing (`ProtectSystem=`, `PrivateTmp=`, `NoNewPrivileges=`) only for read-only diagnostic
  units and after a rehearsal. Never on drop-ins for Mackie's units.
- *Reason: a hung start step stalls the whole boot, and the updater refuses unknown early units.*
  Enforced by: `shape_ok` in `dlzmod-update`, review, the device review.

**S6. Lint.** `.shellcheckrc` sets everything except the severity, which is CI's `-S` flag.
- Today CI fails on errors for every script.
- From #354 PR 4: it fails on warnings for `install/**` (the mixer's and the build's scripts).
- Everything else (`tests/`, `dev/`, `.claude/`) keeps the error level until it is cleaned.
- Line length is not a ShellCheck check (C10).
- Formatter (shfmt): **no**, because it would rewrite the frozen gate lines in `dlzmod-update`.

## 4. Python (`patch.py`, the installer's `ui.py`, the card's diagnostics, the PC tools)

**P1. Python 3.10 and the standard library on the mixer and the installer.** That covers `ui.py`,
`dlzmod-pinlog`, `dlzmod-glesgui`, `dlzmod-zerocd-eject`, `patch.py` and `modversion.py`. PC tools
may use Pillow. *Reason: C7.* Enforced by: CI runs Python 3.10, and the rehearsals use the mixer's python.

**P2. Lint with `ruff.toml`.** The rules are E, W, F, B, UP (py310), SIM, I, C90 (15),
PLR0915 (60), BLE and the shell rules S602/S604/S605. There is no formatter (C10) and no mypy gate.
Type hints go on functions other modules import (`modversion.py`, `patch.py`'s helpers). They are
not needed in one-file scripts. Run: `ruff check .`

**P3. Processes and files.** `subprocess.run([...], check=..., timeout=...)`, never `shell=True`.
`with open(...)` for every file that lives longer than one expression. *Reason: a hung child or a
leaked descriptor in a long-running diagnostic is a slow leak on a 120 MB system.*

**P4. Exceptions.** Catch the specific error (`OSError`, `ValueError`). `except Exception` is allowed
only at a process's top level or in a long-running loop, with a log line. *Reason: C5.*

## 5. PowerShell, CI, tests

- **PowerShell** (`dev/*.ps1`, PC only): Windows PowerShell 5.1 compatible,
  `$ErrorActionPreference = 'Stop'` at the top. Not linted (two small files).
- **CI** (`.github/workflows`): actions pinned to a commit SHA, `permissions: contents: read` unless
  a job needs more, untrusted values (PR titles, branch names) through `env:` and never pasted into
  `run:`. The workflows follow this already.
- **Tests**: a change that runs on the mixer comes with a test that fails without it (a unit test,
  or a case in a stand-in test such as `tests/bootreport.sh`). Write, restore and power-cut paths
  also get a card rehearsal case (`tests/README.md`). Shell tests follow S1 to S3. A test file over
  about 1,500 lines is split by feature with a shared harness.

## Sources

- Google Shell Style Guide: https://google.github.io/styleguide/shellguide.html
- BashFAQ 105, `set -e`: https://mywiki.wooledge.org/BashFAQ/105
- dash(1) in Ubuntu 22.04 (no `pipefail`): https://manpages.ubuntu.com/manpages/jammy/man1/dash.1.html
- ShellCheck manual (`.shellcheckrc`, `-S`, `shell=`): https://github.com/koalaman/shellcheck/blob/master/shellcheck.1.md
- systemd.service (oneshot has no start timeout by default; `Type=exec`): https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html
- systemd.exec (`ProtectSystem=`, `PrivateTmp=`, `NoNewPrivileges=`): https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html
- PEP 8: https://peps.python.org/pep-0008/
- Ruff configuration and rules: https://docs.astral.sh/ruff/configuration/, https://docs.astral.sh/ruff/rules/too-many-statements/
- Python 3.10 `subprocess`: https://docs.python.org/3.10/library/subprocess.html
- Google Python Style Guide (comments, function length): https://google.github.io/styleguide/pyguide.html
- Linux kernel coding style (function length, nesting, comments): https://www.kernel.org/doc/html/latest/process/coding-style.html
- Node 18.0.0 (V8 10.1): https://nodejs.org/en/blog/release/v18.0.0
- QuickJS: https://bellard.org/quickjs/
- ESLint language options (`sourceType: "script"`, globals): https://eslint.org/docs/latest/use/configure/language-options; `complexity`: https://eslint.org/docs/latest/rules/complexity; `max-lines-per-function`: https://eslint.org/docs/latest/rules/max-lines-per-function
- Layout thrashing: https://web.dev/articles/avoid-large-complex-layouts-and-layout-thrashing
- Safe file replace (fsync, rename, fsync dir): https://lwn.net/Articles/457667/
- Atomic updates with fallback: https://sbabic.github.io/swupdate/overview.html, https://rauc.readthedocs.io/en/latest/basic.html
- Node CLI (`--max-old-space-size`): https://nodejs.org/docs/latest-v18.x/api/cli.html
- EditorConfig: https://editorconfig.org/
- GitHub Actions hardening: https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions
