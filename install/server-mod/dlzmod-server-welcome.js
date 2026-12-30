// The welcome after a fresh install (dlzmod-welcome.js in the app mod): whether it is due, and that it was closed.
// Only an install writes the file "welcome", with the version it put on the card (apply-mod.sh, mark_fresh_install);
// an update never does. So a card without it, whatever version it was installed with, gets no welcome.

// Due: that version is still the installed one, and no update left its snapshot on the card (previous.tar, also
// after Go Back). After an update the file goes, so that going back cannot bring the welcome
function DLZMOD_welcomeDue(dir = "/var/lib/dlzmod-update") {
  const f = DLZMOD_updateFile(dir);
  if (!f("welcome")) return false;
  if (f("welcome") === f("installed") && !require("fs").existsSync(dir + "/previous.tar")) return true;
  DLZMOD_welcomeSeen(dir);
  return false;
}

// The mixer's own screen has loaded (DLZMOD_updateNoteSend): after everything else this start has to say
function DLZMOD_welcomeSend(send, dir) {
  if (DLZMOD_welcomeDue(dir)) send({ cmd: "DLZMOD_WELCOME", id: 0, data: true });
}

// Closed on the mixer's own screen (DLZMOD_WELCOME_SEEN, in DLZMOD_SCREEN_ONLY). Flushed: the mixer may be switched
// off right after. A failure only means that it comes again
function DLZMOD_welcomeSeen(dir = "/var/lib/dlzmod-update") {
  try {
    require("fs").unlinkSync(dir + "/welcome");
  } catch (e) {
    if (e.code !== "ENOENT") console.error("dlzmod: the welcome's end not noted:", e.message);
    return;
  }
  DLZMOD_syncDir(dir);
}
