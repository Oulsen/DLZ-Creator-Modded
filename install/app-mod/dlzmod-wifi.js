// Wi-Fi network list: a Mackie popup (modal: the page behind it takes no touches), up to 6
// networks, connected first, then by signal (the server sorts). A tap closes it and connects
// (password on Mackie's keyboard when the network has one), or offers to forget a saved one.
function DLZMOD_setWifiList(l) {
  const p = DLZMOD_wifiList.popup;
  if (p) p.setList(l);
}

function DLZMOD_wifiList() {
  const ROWS = 6, ROW_H = 44, TOP = 66, W = 720;
  if (DLZMOD_wifiList.popup) return;
  DLZMOD_wifiList.popup = new PopupWindow(app, {
    w: W, h: 430, bgColor: Color.bgPopup, list: [], scanning: !1, error: "",
    initWidgets: function () {
      for (let i = 0; i < ROWS; i++) {
        new Widget(this, {
          anchors: [24, TOP + i * ROW_H], size: [W - 48, ROW_H - 4], opaque: !1, idx: i,
          paint: function () {},   // touch area only: the popup paints the rows
          onup: function () {
            const n = this.parent.list[this.idx];
            if (n && !this.parent.scanning) this.parent.pick(n);
          },
        });
      }
      this.scan = new E1Button(this, {
        anchors: [24, null, null, 22], size: [210, 50], text: "Scan Again",
        onPress: () => this.rescan(),
        getState: function () {
          this.enabled = !this.parent.scanning;
        },
      });
      new E1Button(this, {
        anchors: [null, null, 24, 22], size: [210, 50], text: lang.CANCEL,
        onPress: () => this.close(),
      });
      this.rescan();
    },
    // every way out ends here: close() (Cancel, a pick) destroys it, and so does a tap outside the
    // popup, which skips onClose (the marker then stayed set and the button did nothing until a
    // restart [device]); PopupWindow's own onDestroy resets the overlay's background
    onDestroy: function () {
      DLZMOD_wifiList.popup = null;
      PopupWindow.prototype.onDestroy.call(this);
      $NET.cmd("DLZMOD_NET", { op: "status" });
    },
    rescan: function () {
      this.scanning = !0;
      this.error = "";
      this.update();
      $NET.cmd("DLZMOD_NET", { op: "scan" });
    },
    setList: function (l) {
      this.scanning = !1;
      this.list = (l && l.networks || []).slice(0, ROWS);
      this.error = l && l.error || "";
      this.update();
    },
    pick: function (n) {
      this.close();   // the keyboard and the other popups need the screen to themselves
      if (n.security === "unsupported") {
        return DLZMOD_netResult({ ok: !1, text: n.ssid + " uses a login this mixer\ndoes not support (WEP or company login)." });
      }
      if (n.active || n.known) {
        return new PopupConfirm(app, {
          title: n.ssid, text: n.active ? "Connected. Forget this network?" : "Saved. Forget this network?",
          buttons: [{ text: "Forget", colors: [Color.deny, Color.red] }, { text: lang.CANCEL }],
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
        if (pw.length < 8) return DLZMOD_netResult({ ok: !1, text: "A Wi-Fi password has 8 to 63 characters" });
        connect(pw);
      });
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      t.drawText("Wi-Fi Networks", this.w / 2 | 0, 36, { color: Color.white, font: Font.font(600, "18pt"),
        align: "center", valign: "middle" });
      const msg = this.scanning ? "Looking for networks…" : this.error || (this.list.length ? "" : "No networks found");
      if (msg) t.drawText(msg, this.w / 2 | 0, TOP + 2 * ROW_H, { color: Color.text, font: Font.font(500, "14pt"),
        align: "center", valign: "middle" });
      if (this.scanning) return;
      this.list.forEach((n, i) => {
        const y = TOP + i * ROW_H, cy = y + (ROW_H - 4) / 2 | 0, right = this.w - 24;
        t.fRect(Color.buttonBg, 24, y, W - 48, ROW_H - 4);
        // signal: four bars, lit by strength
        for (let b = 0; b < 4; b++) {
          const h = 6 + b * 6;
          t.fRect(n.signal > b * 25 ? (n.active ? Color.main : Color.white) : "#555555", 40 + b * 8, cy + 12 - h, 5, h);
        }
        t.drawText(n.ssid, 90, cy, { color: n.active ? Color.main : Color.white, font: Font.font(500, "15pt"),
          align: "left", valign: "middle", max: W - 300 });
        const tag = n.active ? "Connected" : n.known ? "Saved" : n.security === "unsupported" ? "Not supported" : "";
        if (tag) t.drawText(tag, right - 44, cy, { color: n.active ? Color.main : "#888888", font: Font.font(500, "12pt"),
          align: "right", valign: "middle" });
        if (n.security !== "open") t.drawText($FA.lock, right - 20, cy, { color: "#888888", font: Font.fa("16px"),
          align: "center", valign: "middle" });
      });
    },
  });
}

