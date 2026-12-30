// Restart Now: the question after Install and from the Updates card, the message until the screen goes
// dark, and what to do when no restart comes. The server mod checks and restarts (DLZMOD_updateRestart).

// the message while the mixer restarts, and its time-out
var DLZMOD_restartUi = { popup: null, timer: null };

// a restart ends the mixer's programs within seconds; systemd gives one that hangs 90 s, so after this
// long none is coming. The server's own steps before it take less too
const DLZMOD_RESTART_MS = 100000;

// u: the update that installs at the next start ({sum, version}). Later leaves it at that
function DLZMOD_askRestart(u) {
  if (!u || !u.sum) return;
  askConfirm(u.version + " is ready to install.\nTurn your speakers down first:\n" +
    "the sound stops for about a minute.", {
    title: "Restart the Mixer Now?", font: Font.font(500, "17pt"), textDY: 32,
    buttons: [
      DLZMOD_popupButton("Restart Now", "go", DLZMOD_closeThen(() => DLZMOD_restartNow(u))),
      DLZMOD_popupButton("Later"),
    ],
  });
}

function DLZMOD_restartNow(u) {
  DLZMOD_restartIdle();
  DLZMOD_restartUi.popup = new PopupShowProgress(app, {
    // only Home still closes it (DLZMOD_askBusy then keeps other questions away)
    autoCloseModal: false, title: "Restarting", icon: $FA.redo, font: Font.font(500, "17pt"), textDY: 32,
    text: u.version + " installs during the start.\nDo not switch the mixer off.",
  });
  DLZMOD_restartWait();
  $NET.cmd("DLZMOD_UPDATE_RESTART", { sum: u.sum });
}

function DLZMOD_restartWait() {
  clearTimeout(DLZMOD_restartUi.timer);
  DLZMOD_restartUi.timer = setTimeout(() => DLZMOD_restartAnswer({
    ok: false, text: "The mixer did not restart.\nUse the switch on the back: off, then on.",
  }), DLZMOD_RESTART_MS);
}

function DLZMOD_restartIdle() {
  const popup = DLZMOD_restartUi.popup;
  clearTimeout(DLZMOD_restartUi.timer);
  DLZMOD_restartUi.popup = DLZMOD_restartUi.timer = null;
  if (popup) popup.close();
}

// the server's answer: the restart is on its way (the message stays until the screen goes dark), or why not
function DLZMOD_restartAnswer(r) {
  if (!r) return;
  if (r.ok) return DLZMOD_restartWait();
  DLZMOD_restartIdle();
  showMessage(r.text, { title: "Not Restarted", textColor: Color.red2, font: Font.font(500, "17pt"), textDY: 32 });
}
