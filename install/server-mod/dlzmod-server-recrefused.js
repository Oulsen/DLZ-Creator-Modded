// This part: a recording that cannot start says why on screen.

// Stock refuses a recording without a word: no medium and an unsupported one leave the key press
// unanswered, a full card stops the take at once (only the label says so), a medium that cannot be
// written makes REC_START throw into the log. The screen (and any browser) gets DLZMOD_REC_REFUSED
// {why, medium} and shows the text (dlzmod-media.js, DLZMOD_showRecRefused). why: "none" (no medium),
// "unsupported" (a format the mixer does not take), "full", "protected" (the remount read-write is
// refused: a write-protected card), "failed" (the remount or the start failed otherwise), "name" (no
// free recording name), "restarting" (DLZMOD_updateRestart). medium: "sd" or "usb", the destination Settings chose.

// The destination's own problem from the hub's keys (get: server.js's data keys): "none" for a medium
// that is not there, "unsupported" for one that is there but not accepted (hub values 0 removed,
// 1 inserted, 2 not supported), "" when it is usable
function DLZMOD_recMedium(dest, get) {
  const s = get(dest);
  return s === 2 ? "unsupported" : s === 1 ? "" : "none";
}

// a medium's free space in KB; null when df fails. 3 s at most: a press waits for it, and a card that
// hangs must not hold it up for long. A df stuck in the kernel ignores its own time limit (it cannot be
// killed), so the wait for it ends by itself a little later
async function DLZMOD_mediaFree(mount, limit = 3500) {
  let timer;
  const r = await Promise.race([DLZMOD_run("/usr/bin/df", ["-k", mount], "", 3000),
    new Promise((resolve) => (timer = setTimeout(() => resolve({ ok: false }), limit)))]);
  clearTimeout(timer);
  if (!r.ok) return null;
  const row = (r.out.split("\n")[1] || "").split(/\s+/);
  const free = Number(row[3]);
  return Number.isFinite(free) ? free : null;
}

// true when less than a minute of recording is left on the medium: the margin stock itself calls
// CARD FULL (its free-space check), 1152 kB per second and channel at 24 bit / 48 kHz. A df that fails
// counts as room: stock starts then, as before
async function DLZMOD_recFull(mount, channels, limit) {
  const free = await DLZMOD_mediaFree(mount, limit);
  return free !== null && free <= 60 * (1152e3 * channels / 8 / 1024);
}

// the reason a failed start gives: util-linux says "is write-protected" for a remount of a card
// whose lock switch is on
function DLZMOD_recStartError(e) {
  return /write-protected/i.test(String(e && (e.stderr || e.message))) ? "protected" : "failed";
}

// every connection hears it; bus: server.js's broadcaster (the one UPDATE_DIRS goes through)
function DLZMOD_recRefused(bus, why, dest) {
  console.error("dlzmod: recording not started (" + why + ", " + dest + ")");
  try {
    if (bus && typeof bus.send === "function") bus.send({ cmd: "DLZMOD_REC_REFUSED", id: 0, data: { why, medium: dest } });
  } catch (e) {
    console.error("dlzmod: recording refused message:", e.message);
  }
}

// a start is being checked or run: recState stays READY until stock's start sets it, so a second
// press (the record key, the screen, a browser) in that time would start a second take. The running
// start's own object, null when there is none
let DLZMOD_recStarting = null;

function DLZMOD_recStartRuns() {
  return !!DLZMOD_recStarting;
}

// REC_START and the record key's start (patched: stock's A() is `stock`, with `mount` the medium's
// mount point). Looks before stock does anything, and after: a start that throws or returns without
// a recording (no free name) is told too. A press while one start is still on its way is dropped, for
// `limit` ms at most: a remount that hangs in the kernel (a failing or pulled stick) never answers, and
// would leave every later press without a recording until the server restarts. Longer than the 40 s this
// start's own remount may wait behind another one that hangs (DLZMOD_mountQueue). A start given up is
// `gone`: stock's part stops when its remount answers after all (patch.py), and nothing more is told
async function DLZMOD_recStart(stock, mount, bus, limit = 60000) {
  if (DLZMOD_recStarting) return;
  const dest = globalThis.getDataKey("settings.rec.toUSB") ? "usb" : "sd";
  if (DLZMOD_restartState.down) return DLZMOD_recRefused(bus, "restarting", dest);
  const mine = DLZMOD_recStarting = { gone: false };
  const timer = setTimeout(() => {
    DLZMOD_recStarting = null;
    mine.gone = true;
    DLZMOD_recRefused(bus, "failed", dest);
  }, limit);
  try {
    await DLZMOD_recStartOnce(() => stock(mine), mount, dest, (why) => mine.gone || DLZMOD_recRefused(bus, why, dest));
  } finally {
    clearTimeout(timer);
    // given up above, a newer start may be running
    if (DLZMOD_recStarting === mine) DLZMOD_recStarting = null;
  }
}

// refused: tells the screens why
async function DLZMOD_recStartOnce(stock, mount, dest, refused) {
  const get = (k) => globalThis.getDataKey(k);
  const why = DLZMOD_recMedium(dest, get) ||
    (await DLZMOD_recFull(mount, get("settings.rec.mtk") ? 14 : 2) ? "full" : "");
  if (why) return refused(why);
  try {
    await stock();
  } catch (e) {
    // logged, not rethrown: the record key calls stock's start without a catch, and node 18 ends the
    // whole server on an unhandled rejection
    console.error("dlzmod: recording start:", e.message);
    return refused(DLZMOD_recStartError(e));
  }
  if (get("recState") !== 1) refused("name");
}

// The record key (patched into HWREC, before stock's own handling) when the mixer is not recording
// and the key would start one (One Tap Record; without it the key only opens the record panel) but
// stock does nothing: no usable medium, or one that is full (recState 5, set by stock's free-space
// check). A usable one goes to DLZMOD_recStart. e: the command's data; bus as above
function DLZMOD_recKey(e, bus, get = (k) => globalThis.getDataKey(k)) {
  if (!e || e.val !== 1 || get("lock") || !get("settings.rec.onetap")) return;
  const state = get("recState");
  if (state !== 0 && state !== 5) return;
  const dest = get("settings.rec.toUSB") ? "usb" : "sd";
  const why = DLZMOD_recMedium(dest, get) || (state === 5 ? "full" : "");
  if (why) DLZMOD_recRefused(bus, why, dest);
}
