function DLZMOD_page() {
  return typeof app !== "undefined" && app.pageSettings && app.pageSettings.dlzmod;
}

// On the device a closed popup stays on screen until the page below it draws again: on the Mod page,
// which draws nothing until its next status, up to 3 s [device] (notes/modding-guide.md). A repaint
// of the page right after it closes, only while the page is on screen; and of the message bar, which
// the cleared foreground layer took along.
function DLZMOD_repaintSoon() {
  setTimeout(() => {
    const page = DLZMOD_page();
    if (page && page.globalVisible()) page.update();
    if (DLZMOD_messageBar.bar) DLZMOD_messageBar.bar.update();
  }, 0);
}

// every popup ends in onDestroy (a button, close(), a tap outside it): Mackie's own runs first, then
// the repaint
function DLZMOD_hookPopups() {
  if (DLZMOD_hookPopups.done) return;
  DLZMOD_hookPopups.done = !0;
  const destroyed = PopupWindow.prototype.onDestroy;
  PopupWindow.prototype.onDestroy = function () {
    destroyed.call(this);
    DLZMOD_repaintSoon();
  };
}

// Mod page under Settings, after About. Unlike Mackie's pages (829 x 392 with wide margins) it fills
// the Settings area with 12 px margins: on the device the knob panel leaves Settings 938 px, and with
// the header shown 464 px below the tab bar (measured in the sandbox), so 914 x 440. Sub-tabs in the
// style of Settings' own tab bar sit above one of six pages of panels: Display (Screen + Meters),
// Colors, Time, Network, Remote, Mod. Laid out for the header shown; with it hidden Mackie's centring (anchors) splits the
// extra 30 px above and below. glesgui only has Proxima Nova Light/Regular/Semibold: use font weights
// 300-600.
function DLZMOD_settingsPage(parent, y) {
  DLZMOD_initKeys();
  DLZMOD_hookPopups();
  DLZMOD_hookMessages();
  Data.regWidget("dlzmod.hideHeader", DLZMOD_applyHeader);   // also when changed from a browser
  Data.regWidget("dlzmod.meterMarks", DLZMOD_applyMeterMarks);
  for (const k of ["dlzmod.theme", "dlzmod.bgColor", "dlzmod.faderColor"]) Data.regWidget(k, DLZMOD_themeChanged);
  Data.regWidget("dlzmod.spectrum", DLZMOD_rtaSwitched);
  Data.regWidget("dlzmod.updateSeen", DLZMOD_syncDots);
  const top = 44 + 8;   // sub-tabs (44) and a gap, then the panels
  return new Widget(parent, {
    anchors: [0, y, null, null, !0, !0],
    size: [914, top + DLZMOD_panelH()],
    opaque: !1,
    paint: function () {},   // only the tabs and panels, the page's black between them
    _constructor: function () {
      this.sub = 0;
      // in a browser no Network and Remote: only the mixer's own screen changes those (the server
      // refuses them from other devices)
      const names = ["Display", "Colors", "Time", "Network", "Remote", "Mod"];
      const shown = DLZMOD_external() ? [0, 1, 2, 5] : [0, 1, 2, 3, 4, 5];
      this.tabs = shown.map((i, k) => new ToggleButton(this, {
        anchors: [k * 153, 0], w: 149, h: 44, text: names[i], opaque: !1,
        colors: [Color.buttonBg, DLZMOD_accent()], textColor: Color.subNavButtonText, textColorON: Color.black,
        textStyle: { align: "left", valign: "middle", x: 7, y: 23, offsetX: 0, offsetY: 0, font: Font.font(600, "18px") },
        onToggleON: () => this.setSub(i), getVal: () => this.sub === i,
      }));
      DLZMOD_dot(this.tabs[shown.indexOf(5)]);   // #55: a new version out
      this.screen = DLZMOD_screenPanel(this, 0, top, 290);
      this.meters = DLZMOD_metersPanel(this, 290 + 12, top, 914 - 290 - 12);
      this.colours = DLZMOD_coloursPanel(this, 0, top, 914);
      this.time = DLZMOD_timePanel(this, 0, top, 914);
      this.network = DLZMOD_networkPanel(this, 0, top, 914);
      this.pair = DLZMOD_pairPanel(this, 0, top, 914);
      this.about = DLZMOD_aboutPanel(this, 0, top, 914);
      this.groups = [[this.screen, this.meters], [this.colours], [this.time], [this.network], [this.pair],
        [this.about]];
      this.setSub(0);
      // the Network and Remote Control panels' status, every 3 s while one is on screen (the PIN
      // changes after each pairing); the Time panel's (the time now)
      setInterval(() => {
        if (this.network.globalVisible() || this.pair.globalVisible()) $NET.cmd("DLZMOD_NET", { op: "status" });
        if (this.time.globalVisible()) $NET.cmd("DLZMOD_TIME", { op: "status" });
      }, 3000);
    },
    setSub: function (i) {
      this.sub = i;
      if (this.pair) this.pair.revealPin(!1);   // leaving or opening Remote Control hides the PIN
      this.groups.forEach((g, j) => g.forEach((p) => p.setVisible(j === i)));
      if (i === 2) $NET.cmd("DLZMOD_TIME", { op: "status" });
      if (i === 3 || i === 4) $NET.cmd("DLZMOD_NET", { op: "status" });
      if (i === 5) {
        $NET.cmd("DLZMOD_RELEASE", { op: "status" });
        $NET.cmd("DLZMOD_NET", { op: "status" });   // Diagnostic Logging's state (#302)
        $NET.cmd("DLZMOD_BACKUP", {});   // the installer's backup (#57)
        DLZMOD_releaseSeen();
      }
      this.update();
    },
    onShow: function () {
      this.pair.revealPin(!1);
      $NET.cmd("DLZMOD_NET", { op: "status" });
      $NET.cmd("DLZMOD_TIME", { op: "status" });
      $NET.cmd("DLZMOD_RELEASE", { op: "status" });
      if (this.sub === 5) $NET.cmd("DLZMOD_BACKUP", {});
      if (this.sub === 5) setTimeout(DLZMOD_releaseSeen, 0);
    },
  });
}

