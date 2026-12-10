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

// require for a rig that runs the mod on the mixer's own node under qemu: fs.promises.readFile of a
// /proc file stops after the first chunk the kernel hands out (a /proc/mounts over 4 KiB, as on a
// newer WSL kernel, comes back cut off: the rig's medium is missing from it). The mixer's table is
// short; here the same read goes through readFileSync, which reads to the end
function rigRequire(real = require) {
  return (name) => {
    const m = real(name);
    if (name !== "fs") return m;
    const readFile = (f, ...a) => (typeof f === "string" && f.startsWith("/proc/")
      ? Promise.resolve().then(() => m.readFileSync(f, ...a)) : m.promises.readFile(f, ...a));
    const promises = Object.assign(Object.create(m.promises), { readFile });
    return Object.create(m, { promises: { value: promises } });
  };
}

module.exports = { modParts, modText, rigRequire };
