// The network's server side (port 89, Wi-Fi state and the DLZMOD_NET commands) and the helpers
// other parts share: DLZMOD_run, DLZMOD_writeDurable, DLZMOD_syncDir.

// what the network command is doing: a status (one at a time), a change (one at a time) and, during an
// SSH change, which one ("on"/"off"), so the panel still shows it after a reload of the screen. probe:
// the last answers of nmcli and systemctl (DLZMOD_netProbeKept); changes: how many have finished
var DLZMOD_netRun = { status: false, busy: false, sshBusy: "", probe: null, changes: 0 };
var DLZMOD_NET_PROBE_MS = 30000;   // asked again at least this often while the Network tab is open

// port 89 (the screen's connection) on loopback only, IPv4 and IPv6: app.js connects to
// "localhost", which Node 18 resolves to ::1 first when the mixer has an IPv6 address. Stock
// listens on every interface. Without IPv6 the ::1 listener only logs
function DLZMOD_listen89(server, onConnection) {
  const net = require("net");
  server.listen(89, "127.0.0.1");
  const v6 = net.createServer();
  v6.on("connection", onConnection);
  v6.on("error", (e) => console.error("dlzmod: port 89 on ::1:", e.message));
  v6.listen(89, "::1");
}

function DLZMOD_nmDir() {
  return "/etc/NetworkManager/system-connections";
}

// nmcli -t: fields split on ":", a ":" or "\" inside a value is escaped with "\"
function DLZMOD_nmSplit(line) {
  const out = [];
  let cur = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "\\" && i + 1 < line.length) cur += line[++i];
    else if (c === ":") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

// NetworkManager's SECURITY column: "open", "wpa-psk" (also WPA2/WPA3 mixed), "sae" (WPA3 only) or
// "unsupported" (WEP, enterprise logins)
function DLZMOD_wifiSecurity(sec) {
  const s = (sec || "").trim();
  if (!s || s === "--") return "open";
  if (/802\.1X|WEP/.test(s)) return "unsupported";
  if (/WPA[12]/.test(s)) return "wpa-psk";
  if (/WPA3/.test(s)) return "sae";
  return "unsupported";
}

// `nmcli -t -f IN-USE,SSID,SIGNAL,SECURITY device wifi list`: one entry per name (its strongest
// access point), the connected one first, then by signal; hidden networks (no name) left out.
// known: names with a saved connection.
function DLZMOD_wifiParseList(text, known = []) {
  const by = new Map();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    // a name with a line break in it (an access point can send one: nmcli escapes only ":" and "\")
    // splits into lines that never have 4 fields, its own ":" being escaped: such rows are dropped,
    // as are names with other control characters
    const fields = DLZMOD_nmSplit(line);
    const [inUse, ssid, signal, security] = fields;
    if (fields.length !== 4 || !/^[ *]?$/.test(inUse) || !/^\d{1,3}$/.test(signal)) continue;
    if (!ssid || /[\x00-\x1f\x7f]/.test(ssid)) continue;
    const n = { ssid: ssid, signal: Number(signal) || 0, security: DLZMOD_wifiSecurity(security),
      active: inUse === "*", known: known.includes(ssid) };
    const old = by.get(ssid);
    if (!old || n.signal > old.signal) by.set(ssid, Object.assign(n, { active: n.active || !!(old && old.active) }));
    else if (n.active) old.active = true;
  }
  return [...by.values()].sort((a, b) => b.active - a.active || b.signal - a.signal || (a.ssid < b.ssid ? -1 : 1));
}

// WPA passphrase: 8-63 printable ASCII characters, or 64 hex digits
function DLZMOD_wifiPskOk(psk) {
  return typeof psk === "string" && (/^[\x20-\x7e]{8,63}$/.test(psk) || /^[0-9a-fA-F]{64}$/.test(psk));
}

// root password for SSH: 8-64 printable ASCII characters (what Mackie's keyboard can type)
function DLZMOD_sshPasswordOk(pw) {
  return typeof pw === "string" && /^[\x20-\x7e]{8,64}$/.test(pw);
}

// file for a saved network: the name in hex (any bytes, nothing to escape in a path)
function DLZMOD_wifiFile(ssid, dir = DLZMOD_nmDir()) {
  return dir + "/dlzmod-wifi-" + Buffer.from(ssid, "utf8").toString("hex") + ".nmconnection";
}

// NetworkManager keyfile. The name as a byte list (keyfile's form for any SSID, nothing to escape);
// the password with GKeyFile escapes (backslash, and every space: leading and trailing ones would
// be trimmed). security: "open", "wpa-psk" or "sae".
function DLZMOD_wifiKeyfile(ssid, security, psk, uuid) {
  const esc = (v) => v.replace(/\\/g, "\\\\").replace(/ /g, "\\s");
  const lines = [
    "[connection]",
    "id=dlzmod-wifi-" + uuid.slice(0, 8),
    "uuid=" + uuid,
    "type=wifi",
    "autoconnect=true",
    "",
    "[wifi]",
    "mode=infrastructure",
    "ssid=" + [...Buffer.from(ssid, "utf8")].join(";") + ";",
    "",
  ];
  if (security !== "open") lines.push("[wifi-security]", "key-mgmt=" + security, "psk=" + esc(psk), "");
  lines.push("[ipv4]", "method=auto", "", "[ipv6]", "addr-gen-mode=stable-privacy", "method=auto", "");
  return lines.join("\n");
}

// runs a program without a shell; input goes to its stdin. Never rejects: {ok, out, err}.
// evolve-node runs at nice -20 (and at real-time priority, SCHED_FIFO 20, where its scheduling drop-in
// evolve-node.service.d/dlzmod.conf is missing) and children inherit it: they run as normal processes
// (chrt -o 0, and nice -n 20 on top of the inherited -20 gives nice 0), so ssh-keygen cannot hold up
// the screen or audio.
function DLZMOD_run(file, args, input, timeout = 30000) {
  const childProcess = require("child_process");
  return new Promise((resolve) => {
    try {
      const p = childProcess.execFile("/usr/bin/chrt",
        ["-o", "0", "/usr/bin/nice", "-n", "20", file].concat(args), { timeout: timeout },
        (e, out, err) => resolve({ ok: !e, out: String(out || ""), err: String(err || (e && e.message) || "") }));
      p.stdin.on("error", () => {});   // a child that exits before reading: no crash of the hub
      p.stdin.end(input === undefined ? "" : input);
    } catch (e) {
      resolve({ ok: false, out: "", err: e.message });
    }
  });
}

// a file on the card's root that must survive a power cut right after (see DLZMOD_updateNoteSeen):
// temp file, fsync, rename, fsync of the folder
function DLZMOD_writeDurable(file, data, mode) {
  const fs = require("fs");
  const path = require("path");
  const tmp = file + ".dlzmod-new";
  const fd = fs.openSync(tmp, "w", mode);
  try {
    fs.fchmodSync(fd, mode);
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
  DLZMOD_syncDir(path.dirname(file));
}

function DLZMOD_syncDir(dir) {
  const fs = require("fs");
  try {
    const d = fs.openSync(dir, "r");
    try {
      fs.fsyncSync(d);
    } finally {
      fs.closeSync(d);
    }
  } catch (e) {
    if (process.platform !== "win32") console.error("dlzmod: folder not flushed:", dir, e.message);
  }
}

// saved networks: name -> uuid, from our keyfiles
function DLZMOD_wifiSaved(dir = DLZMOD_nmDir()) {
  const fs = require("fs");
  const saved = {};
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch (e) {
    // no folder: no saved networks
  }
  for (const f of names) {
    const m = /^dlzmod-wifi-([0-9a-f]+)\.nmconnection$/.exec(f);
    if (!m) continue;
    try {
      const u = /^uuid=(.+)$/m.exec(fs.readFileSync(dir + "/" + f, "utf8"));
      if (u) saved[Buffer.from(m[1], "hex").toString("utf8")] = u[1].trim();
    } catch (e) {
      // a keyfile gone or unreadable meanwhile: not a saved network
    }
  }
  return saved;
}

// the Wi-Fi device from `nmcli -t -f DEVICE,TYPE,STATE device status` (the first of type wifi), its
// state put into st
function DLZMOD_netWifiDevice(out, st) {
  let wdev = "";
  for (const line of out.split("\n")) {
    const [d, type, state] = DLZMOD_nmSplit(line);
    if (type !== "wifi" || wdev) continue;
    wdev = d;
    st.stick = true;
    // also "connected (externally)", "connected (local only)", "connected (site only)"
    st.wifi = /^connecting/.test(state) ? "connecting" : /^connected/.test(state) ? "connected"
      : state === "unavailable" || state === "unmanaged" ? "unavailable" : "disconnected";
  }
  return wdev;
}

// the part of the status that programs answer (st): stick present, Wi-Fi state, network name, address, SSH
// on. ok: nmcli answered every time (a failure looks like no stick); not systemctl, whose is-active also
// fails for an SSH that is off
async function DLZMOD_netProbe(run) {
  const st = { stick: false, wifi: "", ssid: "", signal: 0, ip: "", ssh: false };
  const dev = await run("/usr/bin/nmcli", ["-t", "-f", "DEVICE,TYPE,STATE", "device", "status"]);
  const wdev = DLZMOD_netWifiDevice(dev.out, st);
  let ok = dev.ok;
  if (st.wifi === "connected") {
    const list = await run("/usr/bin/nmcli", ["-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list", "--rescan", "no"]);
    const a = DLZMOD_wifiParseList(list.out).find((n) => n.active);
    if (a) Object.assign(st, { ssid: a.ssid, signal: a.signal });
    const ip = await run("/usr/bin/nmcli", ["-g", "IP4.ADDRESS", "device", "show", wdev]);
    st.ip = (ip.out.split("\n")[0].split(" | ")[0] || "").replace(/\/\d+$/, "").trim();
    ok = ok && list.ok && ip.ok;
  }
  st.ssh = (await run("/bin/systemctl", ["is-active", "ssh"])).out.trim() === "active";
  return { st: st, ok: ok };
}

// the network interfaces as the kernel has them, read without starting a program. key: different after a
// stick goes in or out, a connect, a disconnect or a new address; wireless: one of them is Wi-Fi
function DLZMOD_netLinks(dir = "/sys/class/net") {
  const fs = require("fs");
  const read = (file) => {
    try {
      return fs.readFileSync(file, "utf8").trim();
    } catch (e) {
      return "";   // an interface that went meanwhile: its missing values are a difference too
    }
  };
  let names = [];
  try {
    names = fs.readdirSync(dir).sort();
  } catch (e) {
    // no /sys (the PC sandbox): the addresses alone
  }
  const addresses = Object.entries(require("os").networkInterfaces())
    .map(([name, list]) => [name, (list || []).filter((a) => a.family === "IPv4").map((a) => a.address)]);
  const states = names.map((n) => [n, read(dir + "/" + n + "/operstate"), read(dir + "/" + n + "/carrier_changes")]);
  return { key: JSON.stringify([states, addresses]),
    wireless: names.some((n) => ["phy80211", "wireless"].some((f) => fs.existsSync(dir + "/" + n + "/" + f))) };
}

// DLZMOD_netProbe for the panel's poll: its programs cost ~14 % of a core at every 3 s [device], so the
// last answer stands while the interfaces are the same, for DLZMOD_NET_PROBE_MS at most. Asked every
// time while a change runs, after a failure and while the Wi-Fi is on its way (connecting, a stick not
// ready, or one the kernel has and NetworkManager not yet), and an answer from before or during a
// change is not kept
async function DLZMOD_netProbeKept(run, links = DLZMOD_netLinks, now = DLZMOD_monoNow) {
  const r = DLZMOD_netRun, at = links(), changes = r.changes;
  if (!r.busy && r.probe && r.probe.key === at.key && now() - r.probe.at < DLZMOD_NET_PROBE_MS) return r.probe;
  const { st, ok } = await DLZMOD_netProbe(run);
  const settled = st.stick ? st.wifi === "connected" || st.wifi === "disconnected" : !at.wireless;
  const probe = { st: st, key: at.key, at: now() };
  r.probe = ok && settled && !r.busy && r.changes === changes ? probe : null;
  return probe;
}

// status for the Network / Time tab: DLZMOD_netProbe's, and an SSH change still running ("on"/"off"), so
// the card still says so when the screen lost its own mark (a reload, another network change)
async function DLZMOD_netState(run = DLZMOD_run, paths = DLZMOD_sshPaths(), diag = DLZMOD_diagFile(), host = DLZMOD_hostPaths(),
  probe = DLZMOD_netProbe) {
  const fs = require("fs");
  const st = { sshBusy: DLZMOD_netRun.sshBusy || "", diag: fs.existsSync(diag), name: host.get(),
    nameDefault: DLZMOD_hostDefault(host) };
  Object.assign(st, (await probe(run)).st);
  st.sshKeep = fs.existsSync(paths.keep);
  return st;
}

// the status: another device on the network gets no network name, address or SSH state (DLZMOD_deviceStatus), and
// nothing is run for it (its polls would otherwise crowd out the screen's, one status at a time); the
// screen's is dropped while one is still running (a slow NetworkManager, the 3 s poll). only "pair":
// the Remote Control panel's poll, its own part alone, which starts no program (code: the Web Browser popup's, which
// is still open; list: with the paired devices); "osc": the same for OSC
async function DLZMOD_netStatus(a, send, reply, state) {
  if (send.dlzmodLocal !== true) return reply("DLZMOD_NET_STATE", DLZMOD_deviceStatus(a, send));
  if (a.only === "pair" && a.code) DLZMOD_pairCodeSeen();
  if (a.only === "pair") {
    return reply("DLZMOD_NET_STATE", { only: "pair", pair: DLZMOD_pairStatus(undefined, !!a.list) });
  }
  if (a.only === "osc") return reply("DLZMOD_NET_STATE", { only: "osc", osc: DLZMOD_oscStatus() });
  if (DLZMOD_netRun.status) return;
  DLZMOD_netRun.status = true;
  try {
    return reply("DLZMOD_NET_STATE", await state());
  } finally {
    DLZMOD_netRun.status = false;
  }
}

async function DLZMOD_netScan(run, dir, reply) {
  const r = await run("/usr/bin/nmcli", ["-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list",
    "--rescan", "yes"], undefined, 25000);
  return reply("DLZMOD_WIFI_LIST", r.ok
    ? { networks: DLZMOD_wifiParseList(r.out, Object.keys(DLZMOD_wifiSaved(dir))) }
    : { networks: [], error: "No Wi-Fi networks found" });
}

// Remote Control's switch, Forget All and PIN, from the Network / Time tab
function DLZMOD_netPair(a, result, reply) {
  if (a.op === "pair" && a.on) {
    const r = DLZMOD_pairSet(true);
    return result(!!r, r ? "Remote Control is on" : "Could not save the setting");
  }
  if (a.op === "pair") {
    const r = DLZMOD_pairSet(false);
    return result(!!r, r ? "Remote Control is off.\nAll devices are forgotten."
      : "Off now, but the card could not save it:\npaired devices may come back after a restart.");
  }
  if (a.op === "pairForget") {
    const r = DLZMOD_pairForget();
    return result(r === "saved", r === "removed"
      ? "All devices are forgotten.\nThe card could not save the setting,\nso Remote Control is off."
      : !r ? "Forgotten now, but the card could not save it:\nthey may come back after a restart."
      : DLZMOD_pair().own ? "All devices are forgotten.\nYour own PIN stays." : "All devices are forgotten.\nThe PIN is new.");
  }
  const pin = typeof a.pin === "string" ? a.pin.trim() : "";
  const why = DLZMOD_pairSetPin(pin);
  if (why) return result(false, why);
  // Done: no message on the screen (quiet), the Web Browser popup shows the new PIN. So that goes first: the whole
  // status takes a moment, and the popup would show the old one until then
  reply("DLZMOD_NET_STATE", { only: "pair", pair: DLZMOD_pairStatus() });
  reply("DLZMOD_NET_RESULT", { ok: true, text: pin ? "Your own PIN is set" : "Back to a random PIN", quiet: true });
}

// one change from the mixer's own screen (DLZMOD_net holds the lock); o: run, dir, paths, diag, host, sshdDir
async function DLZMOD_netChange(a, o, result, reply) {
  if (a.op === "connect") await DLZMOD_wifiConnect(a, o.run, o.dir, result);
  else if (a.op === "forget") await DLZMOD_wifiForget(String(a.ssid || ""), o.run, o.dir, result);
  else if (a.op === "ssh") {
    DLZMOD_netRun.sshBusy = a.on ? "on" : "off";
    await DLZMOD_sshSet(a, o.run, result, o.sshdDir, o.paths);
  } else if (a.op === "sshKeep") await DLZMOD_sshKeep(a, o.run, result, o.paths);
  else if (a.op === "diag") await DLZMOD_diagSet(!!a.on, o.run, result, o.diag);
  else if (a.op === "hostname") await DLZMOD_hostSet(a.name, o.run, result, o.host);
  else if (a.op === "pair" || a.op === "pairForget" || a.op === "pairPin") DLZMOD_netPair(a, result, reply);
  else result(false, "Unknown network action");
}

// DLZMOD_net's programs and files: the mixer's own, or the tests' stand-ins in opts
function DLZMOD_netOpts(opts) {
  return { run: opts.run || DLZMOD_run, dir: opts.dir || DLZMOD_nmDir(), paths: DLZMOD_sshPaths(opts),
    diag: opts.diagFile || DLZMOD_diagFile(), host: DLZMOD_hostPaths(opts), sshdDir: opts.sshdDir,
    probe: (run) => DLZMOD_netProbeKept(run, opts.links, opts.now) };
}

// a command from another device, all but the status: nothing, but a code of its own if it may pair others
function DLZMOD_netFromDevice(a, send, result, reply) {
  const device = DLZMOD_deviceOf(send);
  if (a.op === "pairCode" && device) return DLZMOD_deviceCode(a, send, reply);
  if (a.op === "deviceTouch") return DLZMOD_deviceTouch(device);
  if (a.op === "scan") return reply("DLZMOD_WIFI_LIST", { networks: [], error: "Only on the mixer's own screen" });
  return result(false, "Network settings can only be changed\non the mixer's own screen.");
}

// the command from the screen. One change at a time; status and scans may run alongside
async function DLZMOD_net(args, send, opts = {}) {
  const o = DLZMOD_netOpts(opts);
  const reply = (cmd, data) => {
    try {
      send({ cmd: cmd, id: 0, data: data });
    } catch (e) {
      // the screen's connection already closed: nobody left to answer
    }
  };
  // Diagnostic Logging's and Mixer Name's answers under their own title, failures included
  const title = { diag: "Diagnostic Logging", hostname: "Mixer Name" };
  const result = (ok, text) => reply("DLZMOD_NET_RESULT", { ok: ok, text: text,
    title: /^osc/.test(a.op) ? "OSC" : title[a.op] });
  // the screen's status, with Remote Control's (PIN included) and OSC's: only ever to the screen
  const state = async () => Object.assign(await DLZMOD_netState(o.run, o.paths, o.diag, o.host, o.probe),
    { pair: DLZMOD_pairStatus(), osc: DLZMOD_oscStatus() });
  const a = args || {};
  const local = !!(send && send.dlzmodLocal === true);
  try {
    if (a.op === "status") return await DLZMOD_netStatus(a, send, reply, state);
    if (!local) return DLZMOD_netFromDevice(a, send, result, reply);
    if (a.op === "scan") return await DLZMOD_netScan(o.run, o.dir, reply);
    // (no change to the network: not held up by one that runs)
    if (a.op === "pairShow") {
      DLZMOD_pairResume();
      return reply("DLZMOD_NET_STATE", { only: "pair", pair: DLZMOD_pairStatus() });
    }
    if (a.op === "pairCode") return DLZMOD_pairCodeCommand(a, reply);
    if (a.op === "deviceTouch") return;   // (the mixer's own screen on a PC, in the sandbox)
    if (/^device/.test(a.op)) return DLZMOD_deviceCommand(a, result, reply);
    if (/^osc/.test(a.op)) return await DLZMOD_oscCommand(a, result, reply);
    if (DLZMOD_netRun.busy) return result(false, "Still busy with the last change, try again in a moment");
    DLZMOD_netRun.busy = true;
    try {
      await DLZMOD_netChange(a, o, result, reply);
    } finally {
      DLZMOD_netRun.busy = false;
      DLZMOD_netRun.sshBusy = "";
      DLZMOD_netRun.probe = null;
      DLZMOD_netRun.changes++;
    }
    reply("DLZMOD_NET_STATE", await state());
  } catch (e) {
    console.error("dlzmod: network " + a.op + ":", e.message);
    result(false, a.op === "diag" ? "Diagnostic logging could not be changed\n(the card could not save it)." : "That did not work (" + a.op + ")");
  }
}
