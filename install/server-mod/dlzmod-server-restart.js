// Restart Now: an approved update installs without the switch on the back. An ordinary "systemctl reboot"
// and nothing else, asked for on the mixer's own screen only, once everything the mixer keeps is on the
// card. Notes: notes/updates.md, "Restart Now".

// running: one restart is being prepared; storing: the commands that store something now (DLZMOD_cmdNoted),
// each with its start (DLZMOD_monoNow)
var DLZMOD_restartState = { running: false, storing: new Map() };

// the commands a restart must not cut off: they write or replace files, set many values one after the
// other, or start or end a recording (its state shows only a moment later)
const DLZMOD_STORING_CMDS = ["SNAP_SAVE", "SNAP_LOAD", "SNAP_DEFAULT_LOAD", "SNAP_DELETE", "SNAP_RENAME",
  "PRESET_WRITE", "PRESET_DELETE", "PRESET_RENAME", "MEDIA_DELETE", "MEDIA_RENAME", "SAMPLE_LOAD", "SAMPLE_CLEAR",
  "PAD_CLEAR", "SAMPLE_REC_STORE", "REC_START", "REC_STOP", "FORMAT_USB", "FACTORY_RESET"];
// a command still running after this long is stuck, not busy: stock waits forever for a sound file that
// dspserver cannot open (SAMPLE_LOAD), and that must not refuse every restart
const DLZMOD_STORING_MS = 120000;

// patched around stock's call of a command's handler; run: what the handler returned, given back as it is
function DLZMOD_cmdNoted(cmd, run) {
  if (!DLZMOD_STORING_CMDS.includes(cmd) || !run || typeof run.then !== "function") return run;
  const storing = DLZMOD_restartState.storing, mark = {};
  DLZMOD_restartStoring();
  storing.set(mark, DLZMOD_monoNow());
  const done = () => storing.delete(mark);
  run.then(done, done);   // (a failure still reaches stock, which awaits run itself)
  return run;
}

// whether a command stores something now; the stuck ones are forgotten
function DLZMOD_restartStoring() {
  const storing = DLZMOD_restartState.storing, now = DLZMOD_monoNow();
  for (const [mark, since] of storing) if (now - since > DLZMOD_STORING_MS) storing.delete(mark);
  return storing.size > 0;
}

// why the mixer must not restart now, or "". last: the look right before the command, when Restart Now
// holds the one write to the card itself and the media are read-only (DLZMOD_restartMedia)
function DLZMOD_restartBusy(last) {
  if (DLZMOD_recNoRead()) return "The mixer is busy with a recording.\nTry again when it has finished.";
  if ((!last && DLZMOD_updateWrite.running) || DLZMOD_settingsState.loading || DLZMOD_backupDeleteState.running ||
      DLZMOD_bootlogState.running) {
    return "The mixer is busy with another file.\nTry again when it has finished.";
  }
  if (DLZMOD_recWatchState.running.size) return "A recording is being downloaded.\nTry again when it has finished.";
  // a medium made writable since: a recording that starts, a file renamed or deleted
  const written = last && DLZMOD_monoNow() - DLZMOD_media().lastRw < 10000;
  if (written || DLZMOD_restartStoring() || DLZMOD_netRun.busy || DLZMOD_timeRun.busy) {
    return "The mixer is still storing something.\nTry again in a few seconds.";
  }
  return "";
}

// why this request is refused, or "": who asks, for which update, and what runs
function DLZMOD_restartRefused(args, send, dir, last) {
  if (!(send && send.dlzmodLocal === true)) return "The mixer can only be restarted\non its own screen.";
  const p = DLZMOD_updatePendingFrom(DLZMOD_updateFile(dir));
  if (!p || !p.approved || !args || args.sum !== p.sum) return "There is no update to install.";
  return DLZMOD_restartBusy(last);
}

// DLZMOD_UPDATE_RESTART {sum}, from the mixer's own screen only (also in DLZMOD_SCREEN_ONLY): the update
// approved there (sum) installs at once. Refused or failed: said on the screen, which then asks for the
// switch; never tried again by itself. What is refused is looked at again right before the command, as a
// recording can start while the settings are saved. o.save: stock's forced state save; o.dir, o.run,
// o.mounts, o.limit: tests
async function DLZMOD_updateRestart(args, send, o = {}) {
  const reply = DLZMOD_updateReply(send), s = DLZMOD_restartState;
  const result = (ok, text) => reply("DLZMOD_UPDATE_RESTARTING", { ok: ok, text: text });
  const dir = o.dir || "/var/lib/dlzmod-update", run = o.run || DLZMOD_run;
  if (s.running) return;   // a second tap: the first one's answer is still to come
  const refused = DLZMOD_restartRefused(args, send, dir, false);
  if (refused) return result(false, refused);
  s.running = true;
  DLZMOD_updateWrite.running = true;   // no upload, download or copy starts meanwhile
  try {
    const not = await DLZMOD_restartReady(o, run) || DLZMOD_restartRefused(args, send, dir, true);
    if (not) return result(false, not);
    console.log("dlzmod: restarting to install the update, chosen on the screen");
    const r = await run("/bin/systemctl", ["reboot"], undefined, 20000);
    if (!r.ok) throw new Error(r.err.trim() || "systemctl reboot failed");
    result(true, "");
  } catch (e) {
    console.error("dlzmod: restart:", e.message);
    result(false, "The mixer could not restart.\nUse the switch on the back: off, then on.");
  } finally {
    s.running = false;
    DLZMOD_updateWrite.running = false;
  }
}

// everything the mixer keeps on the card: the media read-only, stock's state saved, then all of it flushed
// (snapshots and presets are written without). "" or why not. Each step has its own limit, 65 s in all, so
// a stick that hangs ends in an answer before the screen gives up (DLZMOD_restartWait, 100 s)
async function DLZMOD_restartReady(o, run) {
  const limit = o.limit || 10000;
  if (!(await DLZMOD_restartMedia(o, limit))) {
    return DLZMOD_restartBusy(true) ||
      "The mixer still writes to the SD card or\nUSB drive. Try again in a few seconds.";
  }
  if (!(await DLZMOD_filesWithin(DLZMOD_restartSave(o.save, limit), limit, false))) {
    return "The mixer's settings could not be saved.\nTry again in a few seconds.";
  }
  const synced = await DLZMOD_filesWithin(run("/usr/bin/sync", [], undefined, limit * 2), limit * 2, { ok: false });
  return synced.ok ? "" : "The SD card or USB drive does not answer.\nTake the USB drive out and try again.";
}

// true once no medium is writable. An update that just came in, a recording that just ended or a renamed file
// leaves one writable for 10 s or more (DLZMOD_roLater, its timer): waited for, as Restart Now often
// follows an upload at once. The kernel refuses while a file is open for writing
async function DLZMOD_restartMedia(o, limit) {
  const until = DLZMOD_monoNow() + limit * 2.5;
  const readOnly = () => DLZMOD_mountQueue(() => DLZMOD_roNow(o.mounts, limit)).catch((e) => {
    console.error("dlzmod: restart: read-only remount:", e.message);
    return false;
  });
  for (;;) {
    if (!DLZMOD_media().timer && await DLZMOD_filesWithin(readOnly(), limit, false)) return true;
    if (DLZMOD_recNoRead() || DLZMOD_monoNow() > until) return false;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

// stock's state save, now: one already under way (every 3 s) is waited for. true once the state as it is
// now is on the card
async function DLZMOD_restartSave(save, limit) {
  const until = DLZMOD_monoNow() + limit;
  while (DLZMOD_monoNow() < until) {
    if (await save()) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}
