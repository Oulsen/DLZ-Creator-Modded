#!/usr/bin/env python3
"""Fingerprints of what install/patch.py puts into Mackie's files, per target (no dump needed;
GitHub runs it too).

Usage: python3 tests/golden.py              check the code fingerprints against tests/fixtures/golden.txt
       python3 tests/golden.py --bytes      check the byte fingerprints too
       python3 tests/golden.py --update     pin both fingerprints anew
       python3 tests/golden.py --self-test  show that the code fingerprint sees code and ignores comments

Mackie's app.js and server.js are not in the repo, so this cannot patch them. It fingerprints what
the patch adds to them instead, per target in patch.py's TARGETS: the patch table (every what,
anchor, replacement and count, in order) and the mod text main() appends, before the version and
the changelog notes are stamped in (those change with every release). Two fingerprints each:

- bytes: the table and the appended text exactly. Equal after a split of a mod file into several
  that patch.py appends in order: the split moved nothing.
- code: the table and the appended JS as a token stream, without comments and layout. Equal after a
  rewrite of comments or indentation: no code changed.

A change in behaviour on purpose (a feature or a fix) changes the code fingerprint: --update pins it.
Files are read as bytes, so Windows and Linux give the same fingerprints.
"""
import hashlib
import importlib.util
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PIN = ROOT / "tests" / "fixtures" / "golden.txt"
PIN_NAME = "tests/fixtures/golden.txt"


def load_patch():
    """install/patch.py as a module (its main() only runs as a script)."""
    sys.path.insert(0, str(ROOT / "install"))
    spec = importlib.util.spec_from_file_location("dlzmod_patch", ROOT / "install" / "patch.py")
    patch = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(patch)
    return patch


def table_json(patches):
    """The patch table, canonical: [what, anchor, replacement, times], a missing count as its 1."""
    rows = [[what, anchor, repl, times[0] if times else 1] for what, anchor, repl, *times in patches]
    return json.dumps(rows, ensure_ascii=False, separators=(",", ":"))


def mod_files(entry):
    """The mod files a TARGETS entry appends: one path, or a list of them appended in order."""
    files = entry[1]
    if files is None:
        return []
    return list(files) if isinstance(files, (list, tuple)) else [files]


def mod_text(files):
    """The text main() appends after "\\n;", before stamping: each file's bytes with CRLF as LF.
    Keep in step with patch.py's main()."""
    return "".join(Path(f).read_bytes().decode("utf-8").replace("\r\n", "\n") for f in files)


# --- a JS tokenizer, enough for the mod files: comments dropped, literals kept as written --------
LINE_TERMS = "\n\r  "
SPACES = " \t\v\f ﻿" + LINE_TERMS
PUNCTUATORS = sorted([
    ">>>=", "...", "===", "!==", "**=", "<<=", ">>=", ">>>", "&&=", "||=", "??=", "=>", "==", "!=", "<=", ">=",
    "&&", "||", "??", "?.", "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<", ">>", "**",
    "{", "}", "(", ")", "[", "]", ";", ",", "<", ">", "+", "-", "*", "/", "%", "&", "|", "^", "!", "~", "?",
    ":", "=", ".", "@",
], key=len, reverse=True)
# after these words an expression starts, so a "/" there begins a regex; after any other name, a
# number, a string, a template or ) ] } it divides
EXPR_WORDS = {"return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do",
              "else", "yield", "await", "extends"}


class JsError(ValueError):
    pass


def _name_char(c, first=False):
    if c in "_$" or c.isalpha() or (not first and (c.isdigit() or c in "‌‍")):
        return True
    return ord(c) > 127 and ("a" + c).isidentifier()


def _number_end(src, i):
    n = len(src)
    if src[i] == "0" and i + 1 < n and src[i + 1] in "xXoObB":
        j = i + 2
        while j < n and (src[j].isalnum() or src[j] == "_"):
            j += 1
        return j
    j = i
    while j < n and (src[j].isdigit() or src[j] in "._"):
        j += 1
    if j < n and src[j] in "eE":
        j += 1
        if j < n and src[j] in "+-":
            j += 1
        while j < n and src[j].isdigit():
            j += 1
    if j < n and src[j] == "n":
        j += 1
    return j


def _quoted_end(src, i):
    """End of the string starting at i (its quote); a line break inside it is an error."""
    q, j, n = src[i], i + 1, len(src)
    while j < n:
        c = src[j]
        if c == "\\":
            j += 3 if src[j + 1:j + 3] == "\r\n" else 2
        elif c == q:
            return j + 1
        elif c in LINE_TERMS:
            break
        else:
            j += 1
    raise JsError(f"unterminated string at {i}")


def _template_end(src, i):
    """From i (after ` or the } closing a ${...}): (end, True) at the closing `, (end, False) after ${."""
    j, n = i, len(src)
    while j < n:
        c = src[j]
        if c == "\\":
            j += 2
        elif c == "`":
            return j + 1, True
        elif c == "$" and src[j + 1:j + 2] == "{":
            return j + 2, False
        else:
            j += 1
    raise JsError(f"unterminated template at {i}")


def _regex_end(src, i):
    j, n, in_class = i + 1, len(src), False
    while j < n:
        c = src[j]
        if c == "\\":
            j += 2
            continue
        if c in LINE_TERMS:
            break
        if c == "[":
            in_class = True
        elif c == "]":
            in_class = False
        elif c == "/" and not in_class:
            j += 1
            while j < n and _name_char(src[j]):
                j += 1
            return j
        j += 1
    raise JsError(f"unterminated regex at {i}")


class _Lexer:
    """The tokenizer's state: the tokens so far, a line break seen since the last one, the open
    braces and template expressions, and the last token (it decides regex or division)."""

    def __init__(self, src):
        self.src, self.out, self.brk = src, [], False
        self.nest = []          # "{" for a brace, "`" for a template's ${
        self.prev = ("punct", ";")

    def emit(self, kind, start, end):
        text = self.src[start:end]
        self.out.append((self.brk, text))
        self.brk = False
        self.prev = (kind, text)
        return end

    def regex_here(self):
        kind, text = self.prev
        if kind == "name":
            return text in EXPR_WORDS
        return kind in ("punct", "head") and text not in (")", "]", "}")

    def skip(self, i):
        """Past whitespace or a comment at i (noting a line break), or None when there is none."""
        src, c = self.src, self.src[i]
        if c in SPACES:
            self.brk = self.brk or c in LINE_TERMS
            return i + 1
        if src.startswith("//", i):
            while i < len(src) and src[i] not in LINE_TERMS:
                i += 1
            return i
        if src.startswith("/*", i):
            j = src.find("*/", i + 2)
            if j < 0:
                raise JsError(f"unterminated comment at {i}")
            self.brk = self.brk or any(t in src[i:j] for t in LINE_TERMS)
            return j + 2
        return None

    def template(self, i):
        """A template's piece from i: from ` or the } that closes a ${...}, up to ` or the next ${."""
        if self.src[i] == "}":
            self.nest.pop()
        j, done = _template_end(self.src, i + 1)
        if not done:
            self.nest.append("`")
        return self.emit("tpl" if done else "head", i, j)

    def literal(self, i):
        """A string, template piece, number, name or regex at i, or None."""
        src, n, c = self.src, len(self.src), self.src[i]
        if c in "'\"":
            return self.emit("str", i, _quoted_end(src, i))
        if c == "`" or (c == "}" and self.nest and self.nest[-1] == "`"):
            return self.template(i)
        if c.isdigit() or (c == "." and i + 1 < n and src[i + 1].isdigit()):
            return self.emit("num", i, _number_end(src, i))
        if _name_char(c, first=True) or (c == "#" and i + 1 < n and _name_char(src[i + 1], first=True)):
            j = i + 1
            while j < n and _name_char(src[j]):
                j += 1
            return self.emit("name", i, j)
        if c == "/" and self.regex_here():
            return self.emit("re", i, _regex_end(src, i))
        return None

    def punct(self, i):
        src = self.src
        p = next((p for p in PUNCTUATORS if src.startswith(p, i)), None)
        if p is None:
            raise JsError(f"unexpected {src[i]!r} at {i}")
        if p == "?." and i + 2 < len(src) and src[i + 2].isdigit():
            p = "?"
        if p == "{":
            self.nest.append("{")
        elif p == "}" and self.nest:
            self.nest.pop()
        return self.emit("punct", i, i + len(p))


def tokens(src):
    """[(line_break_before, text)]: every token as written, comments and layout gone. A line break
    between two tokens (also one inside a block comment) is kept as one, as automatic semicolon
    insertion reads it; how many there were and the indentation are not."""
    lx, i = _Lexer(src), 0
    while i < len(src):
        j = lx.skip(i)
        if j is None:
            j = lx.literal(i)
        i = lx.punct(i) if j is None else j
    if lx.nest:
        raise JsError(f"{len(lx.nest)} braces or template expressions left open")
    return lx.out


def code_text(src):
    """The tokens again, one space apart, a line break where the source had one: still valid JS."""
    return "".join(("\n" if brk else " ") + text if k else text for k, (brk, text) in enumerate(tokens(src)))


def sha(*parts):
    return hashlib.sha256("\0".join(parts).encode("utf-8")).hexdigest()


def fingerprints(patch):
    """{target: {"bytes": ..., "code": ...}} for every target in patch.py's TARGETS."""
    out = {}
    for name, entry in patch.TARGETS.items():
        table, mod = table_json(entry[0]), mod_text(mod_files(entry))
        out[name] = {"bytes": sha(table, mod), "code": sha(table, code_text(mod))}
    return out


def read_pin():
    pinned = {}
    for line in PIN.read_bytes().decode("utf-8").splitlines():
        line = line.split("#", 1)[0].split()
        if len(line) == 3:
            pinned.setdefault(line[0], {})[line[1]] = line[2]
    return pinned


def write_pin(now):
    lines = ["# What install/patch.py puts into Mackie's files, per target: the patch table and the appended",
             "# mod text (bytes: exactly; code: without comments and layout). tests/golden.py checks it;",
             "# a change in behaviour on purpose runs: python3 tests/golden.py --update"]
    for name in sorted(now):
        lines += [f"{name} {kind} {now[name][kind]}" for kind in ("bytes", "code")]
    PIN.write_bytes(("\n".join(lines) + "\n").encode("utf-8"))


def check(kinds):
    now, pinned = fingerprints(load_patch()), read_pin()
    bad = set()
    for name in sorted(set(now) | set(pinned)):
        have, want = now.get(name, {}), pinned.get(name, {})
        for kind in kinds:
            if have.get(kind) != want.get(kind):
                bad.add(kind)
                print(f"FAIL: {name}: the {kind} fingerprint differs "
                      f"(pinned {str(want.get(kind))[:12]}, now {str(have.get(kind))[:12]})")
        if "bytes" not in kinds and have.get("code") == want.get("code") and have.get("bytes") != want.get("bytes"):
            print(f"note: {name}: the bytes differ, the code does not (comments or layout); --update pins them")
    update = f"  python3 tests/golden.py --update\nand commit {PIN_NAME} with it."
    if "code" in bad:
        print("The patch table or the mod's code changed. If that is meant (a feature or a fix):\n" + update +
              "\nIf not (a comment rewrite, a split), the rewrite changed code.")
    elif bad:
        print("The appended text changed, its code did not (comments or layout). A split of a mod file must "
              "move no byte.\nIf the change is meant (comments rewritten):\n" + update)
    if bad:
        return 1
    print(f"golden: {len(now)} targets, {' and '.join(kinds)} as pinned")
    return 0


# --- the self-test ------------------------------------------------------------------------------
SAMPLE = r"""// a sample with what the mod files have
function DLZMOD_sample(a, b) {
  const url = "https://example.org/x"; // a string with //, not a comment
  const glob = '/* not a comment */';
  const re = /["'\/]+[/]x/g, q = a / b / 2;   /* division, twice */
  const t = `${a} and ${`${b}` + "}"} // kept`;
  if (re.test(url)) return a
    + b;
  return (
    /re[\]]/i.test(t) ? `x${ /* inside */ q }y` : 1.5e3 + .5 + 0x1F
  );
}
"""


def _variants():
    same = {
        "comments removed": SAMPLE.replace("// a sample with what the mod files have\n", "")
                                  .replace(" // a string with //, not a comment", "")
                                  .replace("   /* division, twice */", "").replace("/* inside */ ", ""),
        "comments added and reworded": SAMPLE.replace("// a sample with what the mod files have",
                                                      "// another sample\n/* two\n   lines */")
                                             .replace("/* division, twice */", "// divided"),
        "re-indented": "\n".join("      " + line.strip() for line in SAMPLE.split("\n")),
        "blank lines and spaces": SAMPLE.replace("\n", "\n\n").replace(" = ", "   =   ").replace("a, b", "a,b"),
    }
    other = {
        "a string": SAMPLE.replace("example.org", "example.com"),
        "a number": SAMPLE.replace("1.5e3", "1.5e4"),
        "a name": SAMPLE.replace("q = a", "r = a").replace("${ /* inside */ q }", "${ /* inside */ r }"),
        "a regex": SAMPLE.replace("/i.test", "/g.test"),
        "a template's text": SAMPLE.replace("// kept`", "// kept!`"),
        "a line break (ASI)": SAMPLE.replace("return a\n    + b", "return\n    a + b"),
    }
    return same, other


def node_check(text, label):
    node = shutil.which("node")
    if not node:
        raise SystemExit("node is needed for the self-test")
    with tempfile.TemporaryDirectory(prefix="dlzgolden-") as d:
        f = Path(d) / "normalized.js"
        f.write_bytes(text.encode("utf-8"))
        r = subprocess.run([node, "--check", str(f)], capture_output=True, text=True)
    return r.returncode == 0 or print(f"FAIL: {label}: the normalized code does not parse:\n{r.stderr[-800:]}")


def self_test():
    ok = bad = 0

    def expect(cond, what):
        nonlocal ok, bad
        if cond:
            ok += 1
        else:
            bad += 1
            print("FAIL: " + what)

    base = code_text(SAMPLE)
    same, other = _variants()
    for what, src in same.items():
        expect(code_text(src) == base, f"{what}: the code fingerprint changed")
    for what, src in other.items():
        expect(code_text(src) != base, f"{what}: the code fingerprint did not change")
    for lit in ['"https://example.org/x"', "'/* not a comment */'", r"""/["'\/]+[/]x/g""", r"/re[\]]/i",
                '`${', '"}"', '} // kept`', "a / b / 2"]:
        expect(lit in base, f"{lit} not kept as written")
    expect("inside" not in base and "division" not in base, "a comment was kept")
    expect(node_check(base, "the sample"), "the sample parses")
    patch = load_patch()
    for name, entry in patch.TARGETS.items():
        mod = mod_text(mod_files(entry))
        text = code_text(mod)
        expect(node_check(text, name), f"{name}: the normalized mod parses")
        expect(len(text) < len(mod), f"{name}: comments dropped")
        # the real file as a comment rewrite leaves it: comment lines gone, every line indented anew
        lines = [ln for ln in mod.split("\n") if not ln.lstrip().startswith("//")]
        rewritten = "\n".join("    " + ln.strip() for ln in lines)
        expect(code_text(rewritten) == text, f"{name}: comment lines out and re-indented: the code changed")
        lit = next(t for _, t in tokens(mod) if t[0] in "'\"")
        changed = code_text(mod.replace(lit, lit[:-1] + "x" + lit[-1]))
        expect(changed != text, f"{name}: {lit} changed: the code did not")
    print(f"self-test: ok {ok}, FAIL {bad}")
    return 1 if bad else 0


def main():
    args = sys.argv[1:]
    if args == ["--update"]:
        write_pin(fingerprints(load_patch()))
        print(f"pinned {PIN_NAME}")
        return 0
    if args == ["--self-test"]:
        return self_test()
    if args in ([], ["--bytes"]):
        return check(("code", "bytes") if args else ("code",))
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
