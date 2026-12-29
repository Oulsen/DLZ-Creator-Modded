// Support, a popup from the Modded tab, for what is rarely needed: the logs, Diagnostic Logging, Remote Login
// (SSH) and the installer's backup. It holds none of them itself: each row starts what its own part does, whose
// question takes the popup's place, and opens Support again afterwards (DLZMOD_supportBack).

// the open Support popup, or null
var DLZMOD_supportUi = { popup: null };

// the rows are ROW_H high from TOP on; BOTTOM is Close's part
const DLZMOD_SUPPORT = { W: 760, TOP: 72, ROW_H: 72, BOTTOM: 80, BUTTON: 180 };

// The rows from top to bottom: {name, text: the line below it, color: that line's, add(popup, y, leave): its
// control, around y; leave(step) closes Support and then runs step}. A browser gets only what it may use: the
// logs as a download, and whether there is a backup
function DLZMOD_supportRows() {
  const button = (text, press, more) => (popup, y, leave) => DLZMOD_button(popup, Object.assign({
    anchors: [DLZMOD_SUPPORT.W - 24 - DLZMOD_SUPPORT.BUTTON, y - 25], size: [DLZMOD_SUPPORT.BUTTON, 50], text: text,
    onPress: leave(press),
  }, more));
  const backup = { name: "Installer's Backup", text: DLZMOD_backupText };
  if (DLZMOD_external()) {
    return [{ name: "Logs", text: () => "For a bug report", add: button("Download Logs", DLZMOD_downloadLogs) }, backup];
  }
  backup.add = (popup, y, leave) => {
    popup.bk = button("Delete...", DLZMOD_askBackupDelete, { colors: DLZMOD_buttonColors("delete"), visible: false,
      getState: function () {
        this.enabled = !DLZMOD_backupState().busy;
      } })(popup, y, leave);
  };
  const diag = (popup, y, leave) => DLZMOD_stateSwitch(popup, DLZMOD_SUPPORT.W - 24 - 72, y - 23, () => {
    const s = DLZMOD_netState();
    return [!!s.diag, !s.unknown && !s.remote];
  }, leave(DLZMOD_askDiag), leave(DLZMOD_askDiag), DLZMOD_accent());
  return [
    { name: "Logs", text: () => "One file for a bug report",
      add: button("Save Logs...", () => DLZMOD_askSaveLogs(DLZMOD_supportBack)) },
    { name: "Diagnostic Logging", text: () => "Logs more, to find a fault; off by itself after 7 days of use", add: diag },
    { name: "Remote Login (SSH)", text: () => DLZMOD_sshStatusText(DLZMOD_netState()).slice(0, 2).filter(Boolean).join(". "),
      color: () => DLZMOD_sshStatusText(DLZMOD_netState())[2], add: button("Set Up...", DLZMOD_sshPopup) },
    backup,
  ];
}

function DLZMOD_supportPopup() {
  if (DLZMOD_supportUi.popup) return;
  const { W, TOP, ROW_H, BOTTOM } = DLZMOD_SUPPORT, rows = DLZMOD_supportRows();
  DLZMOD_supportUi.popup = new PopupWindow(app, {
    w: W, h: TOP + rows.length * ROW_H + BOTTOM, bgColor: Color.bgPopup,
    initWidgets: function () {
      const leave = (step) => () => {
        this.close();
        setTimeout(step, 0);   // once the popup has closed
      };
      rows.forEach((r, i) => r.add && r.add(this, TOP + (i + 0.5) * ROW_H, leave));
      DLZMOD_button(this, {
        anchors: [null, null, 24, 18], size: [DLZMOD_SUPPORT.BUTTON, 50], text: "Close", onPress: () => this.close(),
      });
      this.sync();
    },
    // Delete... only on the mixer's own screen and while there is a backup to delete
    sync: function () {
      const b = DLZMOD_backupState();
      if (this.bk) this.bk.setVisible(!!b.local && !!b.card && (!!b.present || !!b.partial));
      this.update();
    },
    // a tap outside ends here too, without close() (as the Wi-Fi list)
    onDestroy: function () {
      DLZMOD_supportUi.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_supportPaint(this, rows, t);
    },
  });
  $NET.cmd("DLZMOD_BACKUP", {});
  if (!DLZMOD_external()) $NET.cmd("DLZMOD_NET", { op: "status" });
}

function DLZMOD_supportPaint(popup, rows, t) {
  const { TOP, ROW_H, BUTTON } = DLZMOD_SUPPORT;
  t.drawText("Support", popup.w / 2 | 0, 36, { color: Color.white, font: Font.font(600, "18pt"), align: "center",
    valign: "middle" });
  rows.forEach((r, i) => {
    const y = TOP + i * ROW_H;
    if (i) t.fRect(Color.buttonBg, 24, y, popup.w - 48, 1);
    DLZMOD_paintRow(t, 24, y + ROW_H / 2, r.name, r.text(), popup.w - 48 - (r.add ? BUTTON + 16 : 0), r.color && r.color());
  });
}

function DLZMOD_supportBack() {
  DLZMOD_backTo("about", DLZMOD_supportPopup);
}

// a question from the server (an update or a settings file sent from another device) needs the screen to itself:
// a popup under it would stay there undrawn once it closes, and take every tap. So do the two popups the welcome
// opens (that one draws itself again)
function DLZMOD_supportLeave() {
  for (const popup of [DLZMOD_supportUi.popup, DLZMOD_sshUi.popup, DLZMOD_welcomeState.list, DLZMOD_timeUi.zonePopup]) {
    if (popup) popup.close();
  }
}
