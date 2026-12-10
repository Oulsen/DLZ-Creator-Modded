// Mixer Name: the network name (hostname), so <name>.local and the router's device list show it.
// Only from the mixer's own screen, like every DLZMOD_NET change (DLZMOD_net refuses the rest).
// Stock's first start (faderlink) sets the hostname once and writes /root/.sethostname; the mod never
// touches that marker, so the name is never set back. Files written: /etc/hosts (here) and
// /etc/hostname (hostnamectl). The default is the stock name per model: /root/.dlzlite is what tells
// an XS from the full-size (read only, never written).
function DLZMOD_hostPaths(o = {}) {
  const os = require("os");
  return { hosts: o.hostsFile || "/etc/hosts", lite: o.liteFile || "/root/.dlzlite",
    get: o.hostname || (() => os.hostname()) };
}

function DLZMOD_hostDefault(p = DLZMOD_hostPaths()) {
  const fs = require("fs");
  return fs.existsSync(p.lite) ? "mackie-dlz-creator-xs" : "mackie-dlz-creator";
}

// what the owner typed turned into a hostname label: lower case, spaces and underscores to hyphens,
// everything else but letters, digits and hyphens dropped, no hyphen at either end, at most 63
// characters. "" when nothing is left.
function DLZMOD_hostClean(input) {
  let n = String(input === undefined || input === null ? "" : input).slice(0, 256).toLowerCase()
    .replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-{2,}/g, "-").replace(/^-+/, "");
  n = n.slice(0, 63).replace(/-+$/, "");
  return n;
}

function DLZMOD_hostValid(n) {
  return typeof n === "string" && /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(n);
}

// /etc/hosts with the hostname changed: only the tokens that were the old name (Debian's
// "127.0.1.1 <name>" line, and the ::1 line faderlink's own edit also renamed) and the 127.0.1.1 line
// itself change; every other line stays byte for byte (the localhost lines matter: faderlink connects
// to ws://localhost:80). No 127.0.1.1 line: one is added.
function DLZMOD_hostsRewrite(text, oldName, name) {
  const lines = String(text).split("\n");
  let found = false;
  for (let i = 0; i < lines.length; i++) {
    const body = lines[i].replace(/\r$/, "");
    if (/^\s*(#|$)/.test(body)) continue;
    // leading space, the entry, and a trailing comment apart: names go into the entry only (as
    // DLZMOD_hostsNames reads it), never after a "#"
    const m = /^(\s*)([^#]*?)(\s*(#.*)?)$/.exec(body);
    const parts = m[2].split(/(\s+)/);   // address, space, name, space, name ...
    let changed = false;
    const loop = /^127\.0\.1\.1$/.test(parts[0]);
    for (let k = 2; k < parts.length; k += 2) {
      if (oldName && DLZMOD_hostValid(oldName) && oldName !== "localhost" && parts[k].toLowerCase() === oldName) {
        parts[k] = name;
        changed = true;
      }
    }
    if (loop) {
      found = true;
      if (!parts.slice(2).some((x, j) => j % 2 === 0 && x === name)) {
        parts.push(" ", name);
        changed = true;
      }
    }
    if (changed) lines[i] = m[1] + parts.join("") + m[3] + lines[i].slice(body.length);
  }
  let out = lines.join("\n");
  if (!found) out += (out === "" || out.endsWith("\n") ? "" : "\n") + "127.0.1.1   " + name + "\n";
  return out;
}

// every name /etc/hosts gives an address, lower case (comments and the addresses left out)
function DLZMOD_hostsNames(text) {
  const out = [];
  for (const line of String(text).split("\n")) {
    const words = line.replace(/#.*/, "").trim().split(/\s+/);
    for (const w of words.slice(1)) if (w) out.push(w.toLowerCase());
  }
  return out;
}

// the label the owner's input stands for ({ name }), or why it cannot be one ({ why }); empty = the
// stock name
function DLZMOD_hostPick(typed, p) {
  if (typeof typed !== "string") return { why: "Not a usable name.\nUse letters, digits and hyphens." };
  const name = typed.trim() === "" ? DLZMOD_hostDefault(p) : DLZMOD_hostClean(typed);
  if (!DLZMOD_hostValid(name)) return { why: "Not a usable name.\nUse letters, digits and hyphens." };
  if (name === "localhost") return { why: "That name cannot be used." };
  return { name: name };
}

// after a failed hostnamectl: it can fail after the name was set (a D-Bus timeout to hostnamed), so
// /etc/hosts goes back only when the running name is not the new one. True when it went back
function DLZMOD_hostBack(p, before, name) {
  const fs = require("fs");
  let now = "";
  try {
    now = String(p.get() || "").trim().toLowerCase();
  } catch (e) {
    // the running name unknown: taken as not changed
  }
  if (now === name) return false;
  try {
    DLZMOD_writeDurable(p.hosts, before, fs.statSync(p.hosts).mode & 0o777);
  } catch (e) {
    console.error("dlzmod: hostname, /etc/hosts not put back:", e.message);
  }
  return true;
}

// typed: what the owner typed, empty = the stock name; only the checked label reaches a file or an
// argument list. /etc/hosts first (a failure there changes nothing), then hostnamectl (/etc/hostname
// and the running name; /etc/hosts goes back if that fails and the name did not change), then
// avahi-daemon, which takes its name at its start: try-restart (never starts it; the dump has no
// avahi-set-host-name). NetworkManager's DHCP client sends the new name by itself. A browser paired
// at the old .local name has its cookie for that name only: it pairs again.
async function DLZMOD_hostSet(typed, run, result, p = DLZMOD_hostPaths()) {
  const fs = require("fs");
  const pick = DLZMOD_hostPick(typed, p);
  if (pick.why) return result(false, pick.why);
  const name = pick.name;
  const old = String(p.get() || "").trim().toLowerCase();
  const back = typed.trim() === "";
  const said = (extra) => (back ? "Back to the original name:\n" : "The mixer is now called\n") + name + ".local" + (extra || "");
  if (name === old) return result(true, said("\nThat is the name it already has."));
  let before;
  try {
    before = fs.readFileSync(p.hosts, "utf8");
  } catch (e) {
    console.error("dlzmod: hostname, /etc/hosts:", e.message);
    return result(false, "Could not change the name.");
  }
  // a name /etc/hosts already has for something else (ip6-localhost, a computer on the network): the
  // next change would rename that entry along with it
  if (DLZMOD_hostsNames(before).includes(name)) return result(false, "That name cannot be used.");
  try {
    DLZMOD_writeDurable(p.hosts, DLZMOD_hostsRewrite(before, old, name), fs.statSync(p.hosts).mode & 0o777);
  } catch (e) {
    console.error("dlzmod: hostname, /etc/hosts:", e.message);
    return result(false, "Could not change the name.");
  }
  const set = await run("/usr/bin/hostnamectl", ["set-hostname", name]);
  if (!set.ok) {
    console.error("dlzmod: hostnamectl:", set.err.split("\n")[0]);
    if (DLZMOD_hostBack(p, before, name)) return result(false, "Could not change the name.");
  }
  const paired = "\nBrowsers paired at the old name pair again.";
  const mdns = await run("/bin/systemctl", ["try-restart", "avahi-daemon"]);
  if (!mdns.ok) return result(true, said("\nOther devices may see it only after a restart." + paired));
  result(true, said("\nThe router may show it after the next reconnect." + paired));
}
