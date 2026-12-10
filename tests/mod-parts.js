// The app and server mods as install/patch.py appends them: the parts their folder's parts.txt lists
// (one name per line, # starts a comment), joined in that order into one text with CRLF as LF. Every
// test and tool that loads or reads a mod goes through here, so it sees the text the mixer runs.
const fs = require("fs");
const path = require("path");

// the parts' paths, in their listed order. A list that names nothing fails, as patch.py does, and so
// does a mod file in the folder that the list leaves out: the package carries only the listed parts,
// so the mixer would run without it
function modParts(dir) {
  const list = path.join(dir, "parts.txt");
  const names = fs.readFileSync(list, "utf8").split(/\r?\n/).map((l) => l.replace(/#.*/, "").trim()).filter(Boolean);
  if (!names.length) throw new Error(`${list} lists no parts`);
  const left = fs.readdirSync(dir).filter((f) => /^dlzmod.*\.js$/.test(f) && !names.includes(f));
  if (left.length) throw new Error(`${list} does not list ${left.join(", ")}`);
  return names.map((n) => path.join(dir, n));
}

// a mod folder's parts joined, or a single mod file (the graph mod) as it is
function modText(dirOrFile) {
  const files = fs.statSync(dirOrFile).isDirectory() ? modParts(dirOrFile) : [dirOrFile];
  return files.map((f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n")).join("");
}

module.exports = { modParts, modText };
