// Wi-Fi connect and forget, and SSH: on, off, and kept on after a restart (DLZMOD_NET changes).

async function DLZMOD_wifiForgetQuiet(ssid, run, dir) {
  const fs = require("fs");
  const uuid = DLZMOD_wifiSaved(dir)[ssid];
  if (uuid) await run("/usr/bin/nmcli", ["connection", "delete", "uuid", uuid]);
  try {
    fs.unlinkSync(DLZMOD_wifiFile(ssid, dir));
  } catch (e) {
    // no keyfile: the network was not saved, or nmcli's delete already took it
  }
  DLZMOD_syncDir(dir);
}

async function DLZMOD_wifiConnect(a, run, dir, result) {
  const crypto = require("crypto");
  const ssid = String(a.ssid || "");
  const security = String(a.security || "");
  const psk = security === "open" ? "" : a.password;
  if (!ssid || Buffer.byteLength(ssid) > 32) return result(false, "Not a valid network name");
  if (!["open", "wpa-psk", "sae"].includes(security)) return result(false, "This kind of Wi-Fi login is not supported");
  if (security !== "open" && !DLZMOD_wifiPskOk(psk)) return result(false, "A Wi-Fi password has 8 to 63 characters");
  // only with a working stick (a Wi-Fi device in NetworkManager): nothing is saved without one
  const st = await DLZMOD_netState(run);
  if (!st.stick) return result(false, "No working Wi-Fi stick in the USB port");
  if (st.wifi === "unavailable") return result(false, "The Wi-Fi stick is not ready yet");
  await DLZMOD_wifiForgetQuiet(ssid, run, dir);
  const uuid = crypto.randomUUID();
  const file = DLZMOD_wifiFile(ssid, dir);
  DLZMOD_writeDurable(file, DLZMOD_wifiKeyfile(ssid, security, psk, uuid), 0o600);
  await run("/usr/bin/nmcli", ["connection", "load", file]);
  const up = await run("/usr/bin/nmcli", ["--wait", "45", "connection", "up", "uuid", uuid], undefined, 60000);
  if (up.ok) return result(true, "Connected to " + ssid);
  // a wrong password must not stay behind and retry at every start
  await DLZMOD_wifiForgetQuiet(ssid, run, dir);
  console.error("dlzmod: wifi connect failed:", up.err.split("\n")[0]);
  result(false, /secrets|802-11-wireless-security|psk/i.test(up.err)
    ? "Could not connect to " + ssid + ".\nCheck the password." : "Could not connect to " + ssid + ".");
}

async function DLZMOD_wifiForget(ssid, run, dir, result) {
  if (!ssid) return result(false, "Not a valid network name");
  await DLZMOD_wifiForgetQuiet(ssid, run, dir);
  result(true, "Forgot " + ssid);
}

// SSH: on needs a new root password (replaces the factory one) and allows logging in with it (a
// developer card's sd.env may have turned password login off: that file goes); host keys are made
// here (the card ships without Mackie's, which every mixer shares; ssh.service.d/dlzmod.conf makes
// them too). RSA on this CPU can take a minute. Off stops and disables it, and drops both markers
// (DLZMOD_sshPaths) first, so it stays off at the next start even if systemctl fails.
async function DLZMOD_sshSet(a, run, result, sshdDir = "/etc/ssh/sshd_config.d", paths = DLZMOD_sshPaths()) {
  const fs = require("fs");
  if (a.on) {
    if (!DLZMOD_sshPasswordOk(a.password)) return result(false, "The password needs 8 to 64 characters");
    const pw = await run("/usr/sbin/chpasswd", [], "root:" + a.password + "\n");
    if (!pw.ok) return result(false, "Could not set the password");
    await run("/bin/sync", []);
    try {
      fs.unlinkSync(sshdDir + "/10-dlzmod.conf");
      DLZMOD_syncDir(sshdDir);
    } catch (e) {
      // no such file: password login was never turned off on this card
    }
    const keys = await run("/usr/bin/ssh-keygen", ["-A"], undefined, 180000);
    if (!keys.ok) return result(false, "Could not turn Remote Login on:\nits keys could not be made.");
    try {
      fs.writeFileSync(paths.on, "");
    } catch (e) {
      return result(false, "Could not turn Remote Login on");
    }
    const on = await run("/bin/systemctl", ["enable", "--now", "ssh"]);
    await run("/bin/sync", []);
    if (on.ok) return result(true, "Remote Login is on.\nLog in as root with the new password.");
    DLZMOD_unlinkQuiet(paths.on);
    return result(false, "Could not turn Remote Login on");
  }
  DLZMOD_sshUnmark(paths);
  const off = await run("/bin/systemctl", ["disable", "--now", "ssh"]);
  await run("/bin/sync", []);
  result(off.ok, off.ok ? "Remote Login is off" : "Could not turn Remote Login off");
}

// SSH only starts while one of two markers exists (ssh.service.d/dlzmod.conf, ConditionPathExists=|):
// `on` in /run, written when it is turned on and gone after a restart, so SSH is off again after
// every start; and `keep` on the card, when the owner chose "Keep On After a Restart". Both are
// written only here, i.e. only from the mixer's own screen; neither is a hub key, which any device
// on the network could set.
function DLZMOD_sshPaths(o = {}) {
  return { on: o.sshOnFlag || "/run/dlzmod-ssh-on", keep: o.sshKeepFile || "/var/lib/dlzmod-ssh/keep-on" };
}

function DLZMOD_unlinkQuiet(f) {
  const fs = require("fs");
  try {
    fs.unlinkSync(f);
    return true;
  } catch (e) {
    return false;
  }
}

// the keep marker removed and flushed (only when there was one: its folder may not exist). false: it
// is still there (a card that fails or went read-only), so SSH starts again at the next start
function DLZMOD_sshUnkeep(paths) {
  const path = require("path");
  try {
    require("fs").unlinkSync(paths.keep);
  } catch (e) {
    if (e.code === "ENOENT") return true;
    console.error("dlzmod: SSH's keep-on marker not removed:", e.message);
    return false;
  }
  DLZMOD_syncDir(path.dirname(paths.keep));
  return true;
}

function DLZMOD_sshUnmark(paths) {
  DLZMOD_sshUnkeep(paths);
  DLZMOD_unlinkQuiet(paths.on);
}

// "Keep On After a Restart": on only while SSH runs; off at any time, also for a marker left behind
// while SSH is not running (it would start SSH at the next start). Off with SSH: DLZMOD_sshSet.
async function DLZMOD_sshKeep(a, run, result, paths = DLZMOD_sshPaths()) {
  const fs = require("fs");
  const path = require("path");
  if (!a.on) {
    if (!DLZMOD_sshUnkeep(paths)) return result(false, "The card could not save it:\nRemote Login is on again at the next start.");
    return result(true, "Remote Login turns off at the next start");
  }
  if ((await run("/bin/systemctl", ["is-active", "ssh"])).out.trim() !== "active") return result(false, "Turn Remote Login on first");
  fs.mkdirSync(path.dirname(paths.keep), { recursive: true, mode: 0o700 });
  DLZMOD_writeDurable(paths.keep, "", 0o600);
  result(true, "Remote Login stays on after a restart");
}

