// This part: the update popup, approving a waiting update, Go Back.

// the local connections open on port 89 (DLZMOD_screenConnect), the newest last; made on first use
var DLZMOD_screenLive;
// screen: the mixer's own screen's channel (the newest local connection), or null. Set only by
// GUI_LOADED and connections, which come after the script has loaded
var DLZMOD_noteState = { screen: null };
// The popup for the drop-in update (sd-system/dlzmod-update). Same round trip as Mackie's firmware
// popup: when a screen has loaded (GUI_LOADED, patched) a result it has not shown yet is sent as
// DLZMOD_UPDATE_NOTE; its OK comes back as DLZMOD_UPDATE_NOTE_OK and marks it shown, so a start
// switched off before the OK shows it again. Files in dir (/var/lib/dlzmod-update):
//   installed     "v0.1.0 (dev-b2f2852)", written by the install and every update (apply-mod.sh)
//   shown         what the screen last confirmed (a fresh install writes it: no popup then)
//   failed        sha256 of the update file that failed last (the updater removes it on success)
//   shown-failed  the failure the screen last confirmed
//   last-report   "update-N-v0.1.0-dev-b2f2852.txt", the updater's newest report in DLZDATA/dlzmod-logs
// A failure comes first: it is newer than any install (a success removes "failed").
// Pure part: f(name) is the file's first line or "" when missing.
function DLZMOD_updateNoteFrom(f) {
  const report = f("last-report");
  if (f("failed") && f("failed") !== f("shown-failed")) return { ok: false, report: report };
  if (f("installed") && f("installed") !== f("shown")) return { ok: true, version: f("installed") };
  return null;
}

// for the Modded tab, every start: the installed build ("" before the first install wrote it), the
// last refusal ("" when the last update went in) and the update waiting for Install (null: none);
// local: the mixer's own screen, the only one that can install it
function DLZMOD_updateStatusFrom(f, local = false) {
  return {
    installed: f("installed"),
    failed: f("failed") ? "The last update was not installed" : "",
    pending: DLZMOD_updatePendingFrom(f),
    revert: DLZMOD_updateRevertFrom(f),
    local: local,
  };
}

// Going back to the version before the last update (sd-system/dlzmod-update, go_back). The updater
// writes "revertable": "<sha256 of its snapshot> <installed label in it>" ("-" for no other
// version); Go Back writes that sha256 to "revert", and the next start puts the snapshot back, the
// settings kept. Pure part: {sum, version, asked} or null
function DLZMOD_updateRevertFrom(f) {
  const m = /^([0-9a-f]{64}) (\S.*)$/.exec(f("revertable"));
  if (!m || m[2] === "-") return null;
  return { sum: m[1], version: m[2], asked: f("revert") === m[1] };
}

// Go Back (args {sum}) or its Cancel (args {sum, cancel: true}), from the mixer's own screen only (also
// in DLZMOD_SCREEN_ONLY), as Install. Not while an update waits to be installed at the next start
function DLZMOD_updateRevert(args, send, dir = "/var/lib/dlzmod-update") {
  const reply = DLZMOD_updateReply(send);
  const result = (ok, text) => reply("DLZMOD_UPDATE_REVERTED", { ok: ok, text: text });
  const local = !!(send && send.dlzmodLocal === true);
  if (!local) return result(false, "Going back can only be chosen\non the mixer's own screen.");
  const f = DLZMOD_updateFile(dir);
  const r = DLZMOD_updateRevertFrom(f);
  const a = args && typeof args === "object" ? args : {};
  if (!r || a.sum !== r.sum) return result(false, "There is no earlier version to go back to.");
  const p = DLZMOD_updatePendingFrom(f);
  if (!a.cancel && p && p.approved) {
    return result(false, "Update " + p.version + " installs at the next start.\nGo back after it, if needed.");
  }
  try {
    DLZMOD_updateRevertSave(dir, r, a.cancel);
  } catch (e) {
    console.error("dlzmod: going back not saved:", e.message);
    return result(false, "The choice could not be saved on the card.\nTry again.");
  }
  console.log("dlzmod: going back to " + r.version + (a.cancel ? " cancelled" : " chosen") + " on the screen");
  result(true, a.cancel ? "Staying on " + (f("installed") || "this version") + "." :"Goes back to " + r.version + " at the next start.\nSwitch the mixer off and on.");
  reply("DLZMOD_UPDATE_STATUS", DLZMOD_updateStatusFrom(f, local));
}

// the Go Back choice on the card: cancel removes it, else it is written; only what changes. Throws
// when the card does not take it
function DLZMOD_updateRevertSave(dir, r, cancel) {
  const fs = require("fs");
  if (cancel) {
    if (r.asked) {
      fs.unlinkSync(dir + "/revert");
      DLZMOD_syncDir(dir);
    }
  } else if (!r.asked) {
    DLZMOD_writeDurable(dir + "/revert", r.sum + "\n", 0o644);
  }
}

// the answer to a screen's command
function DLZMOD_updateReply(send) {
  return (cmd, data) => {
    try {
      send({ cmd: cmd, id: 0, data: data });
    } catch (e) {
      // best effort: the screen that asked may have closed its connection
    }
  };
}

// The mixer's own screen loaded, so this start got that far: the updater's count of starts after an
// update that did not ("confirm") is over. Flushed: the mixer may be switched off right after
function DLZMOD_startReached(dir = "/var/lib/dlzmod-update") {
  const fs = require("fs");
  try {
    fs.unlinkSync(dir + "/confirm");
  } catch (e) {
    if (e.code !== "ENOENT") console.error("dlzmod: start after the update not noted:", e.message);
    return;
  }
  console.log("dlzmod: the start after the update reached the screen");
  DLZMOD_syncDir(dir);
}

// An update is installed only after Install on the mixer's own screen. At every start the updater
// checks a package in DLZDATA/dlzmod-update and, without an approval, leaves it and writes "pending":
// "<record> <version>" (record: sha256 of the tar and its .sig together; version as in "installed",
// checked). Install writes that record to "approved" (DLZMOD_updateApprove); the updater installs at
// the next start only when the file is still the same. failedBefore: this same file did not go in
// earlier (the question says so; Install tries it again). Pure part: {sum, version, approved,
// failedBefore} or null.
function DLZMOD_updatePendingFrom(f) {
  const m = /^([0-9a-f]{64}) (\S.*)$/.exec(f("pending"));
  return m ? { sum: m[1], version: m[2], approved: f("approved") === m[1], failedBefore: f("failed") === m[1] } : null;
}

// why a locked mixer (System Lock) neither takes an update nor restarts for one, or "". Its screen does not ask then
// (DLZMOD_askAlone); this is for a request that comes all the same
function DLZMOD_updateLocked() {
  return globalThis.getDataKey("lock") ? "The mixer is locked.\nUnlock it first." : "";
}

// whether the screen asks about it by itself when it loads
function DLZMOD_updateAsks(p) {
  return !!p && !p.approved && !p.failedBefore;
}

// Install, from the mixer's own screen only (also in DLZMOD_SCREEN_ONLY): any device on the network
// could otherwise start an update file someone else put on the card. args.sum must be the pending
// record the screen asked about. Flushed to the card (DLZMOD_writeDurable): the next step is a restart
// or the switch on the back. The answer names the update ({sum, version}: the screen offers Restart Now,
// DLZMOD_updateRestart) and goes to this screen, as the new status.
function DLZMOD_updateApprove(args, send, dir = "/var/lib/dlzmod-update") {
  const reply = DLZMOD_updateReply(send);
  const result = (ok, text) => reply("DLZMOD_UPDATE_APPROVED", { ok: ok, text: text });
  const local = !!(send && send.dlzmodLocal === true);
  if (!local) return result(false, "Updates can only be installed\non the mixer's own screen.");
  const locked = DLZMOD_updateLocked();
  if (locked) return result(false, locked);
  const f = DLZMOD_updateFile(dir);
  const p = DLZMOD_updatePendingFrom(f);
  const a = args && typeof args === "object" ? args : {};
  if (!p || a.sum !== p.sum) return result(false, "This update is no longer waiting on the card.");
  // Go Back runs first at the next start and drops an approval, so not both at once
  const r = DLZMOD_updateRevertFrom(f);
  if (r && r.asked) {
    return result(false, "Going back to " + r.version + " is chosen for the next start.\nChoose Don't Go Back first.");
  }
  try {
    if (!p.approved) DLZMOD_writeDurable(dir + "/approved", p.sum + "\n", 0o644);
  } catch (e) {
    console.error("dlzmod: update approval not saved:", e.message);
    return result(false, "The choice could not be saved on the card.\nTry again.");
  }
  console.log("dlzmod: update " + p.version + " approved on the screen");
  reply("DLZMOD_UPDATE_APPROVED", { ok: true, sum: p.sum, version: p.version });
  reply("DLZMOD_UPDATE_STATUS", DLZMOD_updateStatusFrom(f, local));
}

function DLZMOD_updateFile(dir) {
  const fs = require("fs");
  return (name) => {
    try {
      return fs.readFileSync(dir + "/" + name, "utf8").split("\n")[0].trim();
    } catch (e) {
      return "";
    }
  };
}

// called first thing in GUI_LOADED; send is the loading screen's own channel. Also the card check's
// failure (sd-system/dlzmod-cardcheck, before the FPGA loader): its screen text in /run, every start;
// and the question for an update that waits for Install (DLZMOD_UPDATE_ASK), on the mixer's own
// screen only, every time it loads until Install (Later only closes it). Not for a file that failed
// before: the Modded tab has its Install, a question at every start would only nag
function DLZMOD_updateNoteSend(send, dir = "/var/lib/dlzmod-update", cardNote = "/run/dlzmod-cardcheck") {
  const path = require("path");
  try {
    const card = DLZMOD_updateFile(path.dirname(cardNote))(path.basename(cardNote));
    if (card) send({ cmd: "DLZMOD_CARD_NOTE", id: 0, data: card });
  } catch (e) {
    console.error("dlzmod: card note:", e.message);
  }
  try {
    const f = DLZMOD_updateFile(dir);
    const local = !!(send && send.dlzmodLocal === true);
    // the mixer's own screen, for the question right after an upload (DLZMOD_uploadAsk)
    if (local) DLZMOD_noteState.screen = send;
    if (local) DLZMOD_startReached(dir);
    if (local) DLZMOD_settingsReached(send);
    const status = DLZMOD_updateStatusFrom(f, local);
    send({ cmd: "DLZMOD_UPDATE_STATUS", id: 0, data: status });
    const note = DLZMOD_updateNoteFrom(f);
    if (note) send({ cmd: "DLZMOD_UPDATE_NOTE", id: 0, data: note });
    if (local && DLZMOD_updateAsks(status.pending)) {
      send({ cmd: "DLZMOD_UPDATE_ASK", id: 0, data: status.pending });
    }
    // what the last check for a new release found (the screen's dot on the cogwheel)
    if (local) {
      send({ cmd: "DLZMOD_RELEASE_STATE", id: 0, data: DLZMOD_relPublic() });
      DLZMOD_welcomeSend(send, dir);
    }
  } catch (e) {
    console.error("dlzmod: update note:", e.message);
  }
}

// The mixer's screen from its connection, not only from GUI_LOADED: stock app.js sends that once per
// run of the screen, so after evolve-node alone restarts the reconnected screen sends none. Called for
// each connection on port 89 (patch.py); only loopback ones (dlzmodLocal) count: the port listens on
// loopback only (DLZMOD_listen89) and its only Mackie client is the screen. Another local client (a
// tool over SSH, the sandbox's pair.js) is the newest while open; its close hands back to the newest
// one still open. The release state goes out at once, so the update dot follows the network again.
function DLZMOD_screenConnect(send, socket) {
  try {
    if (!(send && send.dlzmodLocal === true)) return false;
    const live = DLZMOD_screenLive || (DLZMOD_screenLive = []);
    live.push(send);
    DLZMOD_noteState.screen = send;
    if (socket && typeof socket.once === "function") {
      socket.once("close", () => {
        const i = live.indexOf(send);
        if (i >= 0) live.splice(i, 1);
        if (DLZMOD_noteState.screen === send) DLZMOD_noteState.screen = live[live.length - 1] || null;
      });
    }
    try {
      send({ cmd: "DLZMOD_RELEASE_STATE", id: 0, data: DLZMOD_relPublic() });
    } catch (e) {
      // best effort: a connection that cannot take it is closing already
    }
    return true;
  } catch (e) {
    return false;
  }
}

// the OK: what is there now counts as shown (atomic writes; a failure only means it shows again).
// Flushed to the card right away, file and folder: the mixer is switched off by cutting the power,
// and the card's root is ext4 in writeback mode with commit=10, so a write that is only in the page
// cache is lost when the mixer is switched off soon after the OK (the popup came back
// [device]; after waiting a minute it did not).
function DLZMOD_updateNoteSeen(dir = "/var/lib/dlzmod-update") {
  const fs = require("fs");
  const f = DLZMOD_updateFile(dir);
  const put = (name, value) => {
    const tmp = dir + "/" + name + ".dlzmod-new";
    const fd = fs.openSync(tmp, "w");
    try {
      fs.writeFileSync(fd, value + "\n");   // all of it (writeSync may write less)
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, dir + "/" + name);
  };
  // only what changed: any client can send the OK, and a burst of them must not mean a burst of
  // synced writes on the card
  let renamed = false;
  try {
    if (f("installed") && f("installed") !== f("shown")) {
      put("shown", f("installed"));
      renamed = true;
    }
    if (f("failed") && f("failed") !== f("shown-failed")) {
      put("shown-failed", f("failed"));
      renamed = true;
    }
  } catch (e) {
    console.error("dlzmod: update note not marked shown:", e.message);
  }
  if (!renamed) return;
  // the renames (also the first one when the second put failed): fsync of the folder (Linux; not
  // possible on Windows, where the tests run)
  try {
    const d = fs.openSync(dir, "r");
    try {
      fs.fsyncSync(d);
    } finally {
      fs.closeSync(d);
    }
  } catch (e) {
    if (process.platform !== "win32") console.error("dlzmod: update note folder not flushed:", e.message);
  }
}

