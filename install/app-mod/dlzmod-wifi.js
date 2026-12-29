// Wi-Fi network list: a Mackie popup (modal: the page behind it takes no touches), up to 6
// networks, connected first, then by signal (the server sorts). A tap closes it and connects
// (password on Mackie's keyboard when the network has one), or offers to forget a saved one.

// the open list, or null: one at a time
var DLZMOD_wifiUi = { popup: null };

const DLZMOD_WIFI_LAYOUT = { ROWS: 6, ROW_H: 44, TOP: 66, W: 720 };

function DLZMOD_setWifiList(l) {
  const p = DLZMOD_wifiUi.popup;
  if (p) p.setList(l);
}

function DLZMOD_wifiList() {
  const { ROWS, ROW_H, TOP, W } = DLZMOD_WIFI_LAYOUT;
  if (DLZMOD_wifiUi.popup) return;
  DLZMOD_wifiUi.popup = new PopupWindow(app, {
    w: W, h: 430, bgColor: Color.bgPopup, list: [], scanning: false, error: "",
    initWidgets: function () {
      for (let i = 0; i < ROWS; i++) {
        DLZMOD_touchRow(this, [24, TOP + i * ROW_H], [W - 48, ROW_H - 4], i, (p, j) => !p.scanning && p.list[j]);
      }
      this.scan = DLZMOD_button(this, {
        anchors: [24, null, null, 22], size: [210, 50], text: "Scan Again",
        onPress: () => this.rescan(),
        getState: function () {
          this.enabled = !this.parent.scanning;
        },
      });
      DLZMOD_button(this, {
        anchors: [null, null, 24, 22], size: [210, 50], text: lang.CANCEL,
        onPress: () => this.close(),
      });
      this.rescan();
    },
    // every way out ends here: close() (Cancel, a pick) destroys it, and so does a tap outside the
    // popup, which skips onClose (a marker cleared only there stays set, and the button does nothing
    // until a restart [device]); PopupWindow's own onDestroy resets the overlay's background
    onDestroy: function () {
      DLZMOD_wifiUi.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
      $NET.cmd("DLZMOD_NET", { op: "status" });
    },
    rescan: function () {
      this.scanning = true;
      this.error = "";
      this.update();
      $NET.cmd("DLZMOD_NET", { op: "scan" });
    },
    setList: function (l) {
      this.scanning = false;
      this.list = (l && l.networks || []).slice(0, ROWS);
      this.error = l && l.error || "";
      this.update();
    },
    pick: function (n) {
      this.close();   // the keyboard and the other popups need the screen to themselves
      return DLZMOD_wifiPick(n);
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      DLZMOD_wifiPaint(this, t);
    },
  });
}

// A touch area over row idx of a popup that paints its rows itself: a tap picks item(popup, idx)
// when there is one
function DLZMOD_touchRow(popup, anchors, size, idx, item) {
  return new Widget(popup, {
    anchors: anchors, size: size, opaque: false, idx: idx,
    paint: function () {},   // touch area only: the popup paints the rows
    onup: function () {
      const n = item(this.parent, this.idx);
      if (n) this.parent.pick(n);
    },
  });
}

// a tapped network (the list has closed): a login the mixer lacks, forget a saved one, or connect
function DLZMOD_wifiPick(n) {
  if (n.security === "unsupported") {
    return DLZMOD_netResult({ ok: false,
      text: n.ssid + " uses a login this mixer\ndoes not support (WEP or company login)." });
  }
  if (n.active || n.known) {
    return new PopupConfirm(app, {
      title: "Forget This Network?", font: Font.font(500, "17pt"), textDY: 32,
      text: n.ssid + (n.active ? "\nThe mixer is connected to it now." : "\nIt is saved on the mixer."),
      buttons: [DLZMOD_popupButton("Forget", "delete"), DLZMOD_popupButton(lang.CANCEL)],
      icon: $FA.wifi,
      func: () => {
        DLZMOD_netBusy("Forgetting " + n.ssid + "…", 60);
        $NET.cmd("DLZMOD_NET", { op: "forget", ssid: n.ssid });
      },
    });
  }
  const connect = (pw) => {
    DLZMOD_netBusy("Connecting to " + n.ssid + "…", 150);
    $NET.cmd("DLZMOD_NET", { op: "connect", ssid: n.ssid, security: n.security, password: pw });
  };
  if (n.security === "open") return connect("");
  DLZMOD_askPassword("Wi-Fi password for " + n.ssid, (pw) => {
    if (pw.length < 8) return DLZMOD_netResult({ ok: false, text: "A Wi-Fi password has 8 to 63 characters" });
    connect(pw);
  });
}

// the title, what the scan says (looking, an error, none found), then the rows once it is done
function DLZMOD_wifiPaint(popup, t) {
  const { ROW_H, TOP } = DLZMOD_WIFI_LAYOUT;
  t.drawText("Wi-Fi Networks", popup.w / 2 | 0, 36, { color: Color.white, font: Font.font(600, "18pt"),
    align: "center", valign: "middle" });
  const msg = popup.scanning ? "Looking for networks…"
    : popup.error || (popup.list.length ? "" : "No networks found");
  if (msg) t.drawText(msg, popup.w / 2 | 0, TOP + 2 * ROW_H, { color: Color.text, font: Font.font(500, "14pt"),
    align: "center", valign: "middle" });
  if (popup.scanning) return;
  popup.list.forEach((n, i) => DLZMOD_wifiRowPaint(t, n, TOP + i * ROW_H, popup.w - 24));
}

// one network's row at y: signal bars, its name, Connected / Saved / Not supported, and a lock
function DLZMOD_wifiRowPaint(t, n, y, right) {
  const { ROW_H, W } = DLZMOD_WIFI_LAYOUT;
  const cy = y + (ROW_H - 4) / 2 | 0;
  t.fRect(Color.buttonBg, 24, y, W - 48, ROW_H - 4);
  // signal: four bars, lit by strength
  for (let b = 0; b < 4; b++) {
    const h = 6 + b * 6;
    t.fRect(n.signal > b * 25 ? (n.active ? Color.main : Color.white) : "#555555", 40 + b * 8, cy + 12 - h, 5, h);
  }
  t.drawText(n.ssid, 90, cy, { color: n.active ? Color.main : Color.white, font: Font.font(500, "15pt"),
    align: "left", valign: "middle", max: W - 300 });
  const tag = n.active ? "Connected" : n.known ? "Saved" : n.security === "unsupported" ? "Not supported" : "";
  if (tag) t.drawText(tag, right - 44, cy, DLZMOD_note({ color: n.active ? Color.main : Color.text, align: "right" }));
  if (n.security !== "open") t.drawText($FA.lock, right - 20, cy, { color: Color.text, font: Font.fa("16px"),
    align: "center", valign: "middle" });
}
