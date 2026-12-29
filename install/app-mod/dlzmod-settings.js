// The Mod page's frame: its sub-tabs, which panels each shows, and the repaint after a popup closes.

// Mackie's PopupWindow.prototype.onDestroy is wrapped once (DLZMOD_hookPopups)
var DLZMOD_popupHook = { done: false };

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
    if (DLZMOD_headerState.bar) DLZMOD_headerState.bar.update();
  }, 0);
}

// every popup ends in onDestroy (a button, close(), a tap outside it): Mackie's own runs first, then
// the repaint
function DLZMOD_hookPopups() {
  if (DLZMOD_popupHook.done) return;
  DLZMOD_popupHook.done = true;
  const destroyed = PopupWindow.prototype.onDestroy;
  PopupWindow.prototype.onDestroy = function () {
    destroyed.call(this);
    DLZMOD_repaintSoon();
  };
}

// OSC's page has no tab: Remote's button opens it, Remote's tab stays lit
const DLZMOD_SUB_REMOTE = 4, DLZMOD_SUB_OSC = 6;

// every 3 s: the status of the panel on screen. Remote Control needs only its own part (the PIN changes
// after each pairing), not Wi-Fi and SSH, and so does OSC; Time, the time now. Nothing on the mixer's own
// screen while it sleeps: off, but the page still counts as visible
function DLZMOD_pagePoll(page) {
  if (!DLZMOD_external() && Data.get("dlzmod.sleep")) return;
  if (page.network.globalVisible()) $NET.cmd("DLZMOD_NET", { op: "status" });
  if (page.pair.globalVisible()) $NET.cmd("DLZMOD_NET", { op: "status", only: "pair" });
  if (page.osc.globalVisible()) $NET.cmd("DLZMOD_NET", { op: "status", only: "osc" });
  if (page.time.globalVisible()) $NET.cmd("DLZMOD_TIME", { op: "status" });
}

// Mod page under Settings, after About. Unlike Mackie's pages (829 x 392 with wide margins) it fills
// the Settings area with 12 px margins: the knob panel leaves Settings 938 x 464 below the tab bar
// with the header shown (measured in the sandbox), so 914 x 440; with the header hidden Mackie's
// centring (anchors) splits the extra 30 px above and below. Sub-tabs in the style of Settings' own
// tab bar sit above one of seven pages of panels. glesgui only has Proxima Nova Light/Regular/Semibold:
// use font weights 300-600.
function DLZMOD_settingsPage(parent, y) {
  DLZMOD_initKeys();
  DLZMOD_hookPopups();
  DLZMOD_hookMessages();
  DLZMOD_crashStart();
  DLZMOD_failStart();
  Data.regWidget("dlzmod.hideHeader", DLZMOD_applyHeader);   // also when changed from a browser
  Data.regWidget("dlzmod.meterMarks", DLZMOD_applyMeterMarks);
  for (const k of ["dlzmod.theme", "dlzmod.bgColor", "dlzmod.faderColor"]) Data.regWidget(k, DLZMOD_themeChanged);
  Data.regWidget("dlzmod.spectrum", DLZMOD_rtaSwitched);
  Data.regWidget("dlzmod.updateSeen", DLZMOD_syncDots);
  const top = 44 + 8;   // sub-tabs (44) and a gap, then the panels
  return new Widget(parent, {
    anchors: [0, y, null, null, true, true],
    size: [914, top + DLZMOD_panelH()],
    opaque: false,
    paint: function () {},   // only the tabs and panels, the page's black between them
    _constructor: function () {
      this.sub = 0;
      // in a browser no Network and Remote: only the mixer's own screen changes those (the server
      // refuses them from other devices)
      const names = ["Display", "Colors", "Time", "Network", "Remote", "Mod"];
      const shown = DLZMOD_external() ? [0, 1, 2, 5] : [0, 1, 2, 3, 4, 5];
      this.tabs = shown.map((i, k) => new ToggleButton(this, {
        anchors: [k * 153, 0], w: 149, h: 44, text: names[i], opaque: false,
        colors: [Color.buttonBg, DLZMOD_accent()], textColor: Color.subNavButtonText, textColorON: Color.black,
        textStyle: { align: "left", valign: "middle", x: 7, y: 23, offsetX: 0, offsetY: 0, font: Font.font(600, "18px") },
        onToggleON: () => this.setSub(i),
        getVal: () => this.sub === i || (i === DLZMOD_SUB_REMOTE && this.sub === DLZMOD_SUB_OSC),
      }));
      DLZMOD_dot(this.tabs[shown.indexOf(5)]);   // a new version out
      this.screen = DLZMOD_screenPanel(this, 0, top, 290);
      this.meters = DLZMOD_metersPanel(this, 290 + 12, top, 914 - 290 - 12);
      this.colours = DLZMOD_coloursPanel(this, 0, top, 914);
      this.time = DLZMOD_timePanel(this, 0, top, 914);
      this.network = DLZMOD_networkPanel(this, 0, top, 914);
      this.pair = DLZMOD_pairPanel(this, 0, top, 914, () => this.setSub(DLZMOD_SUB_OSC));
      this.osc = DLZMOD_oscPanel(this, 0, top, 914, () => this.setSub(DLZMOD_SUB_REMOTE));
      this.about = DLZMOD_aboutPanel(this, 0, top, 914);
      this.groups = [[this.screen, this.meters], [this.colours], [this.time], [this.network], [this.pair],
        [this.about], [this.osc]];
      this.setSub(0);
      setInterval(() => DLZMOD_pagePoll(this), 3000);
    },
    setSub: function (i) {
      this.sub = i;
      if (this.pair) this.pair.revealPin(false);   // leaving or opening Remote Control hides the PIN
      this.groups.forEach((g, j) => g.forEach((p) => p.setVisible(j === i)));
      if (i === 2) $NET.cmd("DLZMOD_TIME", { op: "status" });
      if (i === 3) $NET.cmd("DLZMOD_NET", { op: "status" });
      if (i === 4) $NET.cmd("DLZMOD_NET", { op: "status", only: "pair" });
      if (i === DLZMOD_SUB_OSC) $NET.cmd("DLZMOD_NET", { op: "status", only: "osc" });
      if (i === 5) {
        $NET.cmd("DLZMOD_RELEASE", { op: "status" });
        $NET.cmd("DLZMOD_NET", { op: "status" });   // Diagnostic Logging's state
        $NET.cmd("DLZMOD_BACKUP", {});   // the installer's backup
        DLZMOD_releaseSeen();
      }
      this.update();
    },
    onShow: function () {
      this.pair.revealPin(false);
      $NET.cmd("DLZMOD_NET", { op: "status" });
      $NET.cmd("DLZMOD_TIME", { op: "status" });
      $NET.cmd("DLZMOD_RELEASE", { op: "status" });
      if (this.sub === 5) $NET.cmd("DLZMOD_BACKUP", {});
      if (this.sub === 5) setTimeout(DLZMOD_releaseSeen, 0);
    },
  });
}

