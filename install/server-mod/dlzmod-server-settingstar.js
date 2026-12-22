// This part: reading a settings file (the tar Load Settings takes) without trusting it.
// Nothing in it is extracted by name from the archive: an entry is either one of the exact shapes
// below or the whole file is refused. The file is read from the card in pieces (headers, and the small
// JSON files whole); a pad sound's data is not looked at.
//   dlzmod-settings.json   {format: 1, mod, model: "xs" | "full", made}
//   state.json             the mixer's state, an object
//   system.json            {mixerName, btName, timezone}, strings
//   presets/<eq|gate|rev|snaps>/<name>.json   an object each
//   pads/<name>.<wav|mp3|flac>   the pads' own sounds; the state's pad file keys name them

// what a settings file may hold, in bytes: the upload, state.json, one preset and all of them (they are
// copied at the next start, which has to stay short), the small JSON files, one pad sound and all of
// them; and the number of entries. A function: the start path (DLZMOD_settingsStart) runs before this
// script's own constants are set
function DLZMOD_settingsLimits() {
  const mb = 1024 * 1024;
  return { upload: 256 * mb, state: 4 * mb, preset: 2 * mb, presets: 16 * mb, small: 64 * 1024, pad: 64 * mb,
    pads: 230 * mb, entries: 2000 };
}

function DLZMOD_settingsKinds() {
  return ["eq", "gate", "rev", "snaps"];
}

// a refusal with the text for the person who sent the file
function DLZMOD_settingsRefuse(text) {
  return Object.assign(new Error(text), { refuse: true });
}

// a name for a preset or a pad sound, before its extension: a plain file name, not hidden, no control
// character or one of \ / : * ? " < > | (Mackie's own clean-up leaves none of those). It may end in a
// dot or a space: the extension follows it
function DLZMOD_settingsLeafOk(leaf) {
  return DLZMOD_plainName(leaf) && !leaf.startsWith(".") && !/[\x00-\x1f\x7f\\/:*?"<>|]/.test(leaf);
}

// what a tar entry's name stands for: {kind: "meta" | "state" | "system"}, {kind: "preset", folder,
// leaf} or {kind: "pad", leaf}; null for any other name. At most 100 bytes (a ustar name), and no
// part of the path empty, "." or ".."
function DLZMOD_settingsEntryKind(name) {
  if (typeof name !== "string" || Buffer.byteLength(name) > 100) return null;
  if (name.split("/").some((s) => s === "" || s === "." || s === "..")) return null;
  const fixed = { "dlzmod-settings.json": "meta", "state.json": "state", "system.json": "system" };
  if (Object.prototype.hasOwnProperty.call(fixed, name)) return { kind: fixed[name] };
  const preset = /^presets\/(eq|gate|rev|snaps)\/([^/]+)\.json$/.exec(name);
  if (preset && DLZMOD_settingsLeafOk(preset[2])) return { kind: "preset", folder: preset[1], leaf: preset[2] };
  const pad = /^pads\/(([^/]+)\.(?:wav|mp3|flac))$/i.exec(name);
  if (pad && DLZMOD_settingsLeafOk(pad[2])) return { kind: "pad", leaf: pad[1] };
  return null;
}

// one ustar header block: null for an empty block (the end), else {name, size}. Refuses a wrong
// checksum, anything that is not a plain file (links, folders, extended headers), a name prefix, and
// a size or name that is not readable
function DLZMOD_settingsHeader(b) {
  if (!b.some((x) => x !== 0)) return null;
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : b[i];
  const octal = (from, to, digits) => {
    const m = new RegExp("^ *([0-7]{1," + digits + "})[\\0 ]*$").exec(b.toString("latin1", from, to));
    return m ? parseInt(m[1], 8) : -1;
  };
  if (octal(148, 156, 8) !== sum) throw DLZMOD_settingsRefuse("This file is damaged (a checksum is wrong).");
  if (b[156] !== 0x30 && b[156] !== 0) {
    throw DLZMOD_settingsRefuse("This file holds something that is not a plain file (a link or a folder).");
  }
  const size = octal(124, 136, 11);
  const nul = b.indexOf(0);
  const end = nul < 0 || nul > 100 ? 100 : nul;
  const name = b.toString("utf8", 0, end);
  if (size < 0 || b[345] !== 0 || name.includes("\ufffd")) {
    throw DLZMOD_settingsRefuse("This is not a settings file from this mod.");
  }
  return { name: name, size: size };
}

// exactly len bytes at pos from an open file; refuses a file that ends before
async function DLZMOD_settingsReadAt(h, pos, len) {
  const b = Buffer.alloc(len);
  let got = 0;
  while (got < len) {
    const { bytesRead } = await h.read(b, got, len - got, pos + got);
    if (!bytesRead) throw DLZMOD_settingsRefuse("This file is cut off.");
    got += bytesRead;
  }
  return b;
}

// a JSON object (not a list, not null) of at most `cap` bytes from an entry; refuses anything else
async function DLZMOD_settingsJson(h, e, cap, what) {
  if (e.size > cap) throw DLZMOD_settingsRefuse("The " + what + " in this file is too big.");
  let v;
  try {
    v = JSON.parse((await DLZMOD_settingsReadAt(h, e.offset, e.size)).toString("utf8"));
  } catch (err) {
    if (err.refuse) throw err;
    throw DLZMOD_settingsRefuse("The " + what + " in this file is damaged.");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) {
    throw DLZMOD_settingsRefuse("The " + what + " in this file is damaged.");
  }
  return v;
}

// the mixer's model as the file names it: "xs" or "full" (the same file only loads on its own model)
function DLZMOD_settingsModel(lite = globalThis.isDLZLite) {
  return lite ? "xs" : "full";
}

// the first file of the settings file: its format and model; the fields the mixer shows are cut to a
// printable form (they come from a file anyone could have made)
function DLZMOD_settingsMeta(m, model) {
  if (m.format !== 1) throw DLZMOD_settingsRefuse("This settings file is from another version of the mod\nthat this one cannot read.");
  if (m.model !== model) {
    const of = (x) => (x === "xs" ? "a DLZ Creator XS" : "a full-size DLZ Creator");
    throw DLZMOD_settingsRefuse("These settings are from " + (m.model === "xs" || m.model === "full" ? of(m.model) : "another mixer") +
      ".\nThey only load on " + of(model) + ".");
  }
  const mod = typeof m.mod === "string" ? m.mod.replace(/[^ -~]/g, "").slice(0, 40) : "";
  const made = typeof m.made === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(m.made) ? m.made.slice(0, 16) : "";
  return { mod: mod, made: made };
}

// one entry's own checks, by what it is; sets found.meta / .state / .system for the three fixed ones
async function DLZMOD_settingsEntry(h, found, e, model, lim) {
  const k = DLZMOD_settingsEntryKind(e.name);
  if (!k) throw DLZMOD_settingsRefuse("This file holds something that does not belong in a settings file.");
  if (found.names.has(e.name)) throw DLZMOD_settingsRefuse("This file lists the same name twice.");
  found.names.add(e.name);
  if (k.kind === "meta") found.meta = DLZMOD_settingsMeta(await DLZMOD_settingsJson(h, e, lim.small, "description"), model);
  else if (k.kind === "state") found.state = await DLZMOD_settingsJson(h, e, lim.state, "settings");
  else if (k.kind === "system") {
    found.system = await DLZMOD_settingsJson(h, e, lim.small, "names");
    if (Object.values(found.system).some((v) => typeof v !== "string" || v.length > 200)) {
      throw DLZMOD_settingsRefuse("The names in this file are damaged.");
    }
  } else if (k.kind === "preset") {
    await DLZMOD_settingsJson(h, e, lim.preset, "presets");
    if ((found.presets += e.size) > lim.presets) throw DLZMOD_settingsRefuse("The presets in this file are too big.");
    found.entries.push(Object.assign({}, k, e));
  } else {
    if (e.size > lim.pad) throw DLZMOD_settingsRefuse("A pad sound in this file is too big.");
    found.entries.push(Object.assign({}, k, e));
  }
}

// reads and checks the whole settings file (a path): {meta, state, system, entries}, entries being the
// presets and pad sounds with their offset and size in the file. Throws a refusal (.refuse) with a text
// for the sender; any other error is the card's. model: "xs" or "full"
async function DLZMOD_settingsScan(file, model, lim = DLZMOD_settingsLimits()) {
  const h = await require("fs").promises.open(file, "r");
  try {
    const total = (await h.stat()).size;
    const found = { meta: null, state: null, system: null, entries: [], names: new Set(), presets: 0 };
    let pos = 0;
    for (;;) {
      const e = DLZMOD_settingsHeader(await DLZMOD_settingsReadAt(h, pos, 512));
      if (!e) break;
      e.offset = pos + 512;
      if (e.offset + e.size > total) throw DLZMOD_settingsRefuse("This file is cut off.");
      if (found.names.size >= lim.entries) throw DLZMOD_settingsRefuse("This file holds too many files.");
      await DLZMOD_settingsEntry(h, found, e, model, lim);
      pos = e.offset + Math.ceil(e.size / 512) * 512;
    }
    if (!found.meta || !found.state) throw DLZMOD_settingsRefuse("This is not a settings file from this mod.");
    return found;
  } finally {
    await h.close();
  }
}

// what the mixer's screen shows about a scanned file: where it is from, how many of each, and a few
// names (snapshots first), cut to what fits a line
function DLZMOD_settingsSummary(scan) {
  const counts = { eq: 0, gate: 0, rev: 0, snaps: 0, pads: 0 };
  const names = [];
  for (const e of scan.entries) {
    counts[e.kind === "pad" ? "pads" : e.folder]++;
    names.push({ rank: e.kind === "pad" ? 2 : e.folder === "snaps" ? 0 : 1, leaf: e.leaf });
  }
  names.sort((a, b) => a.rank - b.rank || (a.leaf < b.leaf ? -1 : a.leaf > b.leaf ? 1 : 0));
  const shown = names.slice(0, 6).map((n) => (n.leaf.length > 24 ? n.leaf.slice(0, 23) + "…" : n.leaf));
  // phantom power comes on with the settings, whatever is plugged in now
  const phantom = Object.keys(scan.state).filter((k) => /^i\.\d+\.phantom$/.test(k) && scan.state[k]).length;
  return { mod: scan.meta.mod, made: scan.meta.made, counts: counts, names: shown, more: names.length - shown.length, phantom: phantom };
}
