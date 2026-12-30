// The mod's tabs in Settings: Display, Network / Time and Modded, which cards each shows, the popups over
// them, and the repaint after a popup closes.

// Mackie's PopupWindow.prototype.onDestroy is wrapped once (DLZMOD_hookPopups)
var DLZMOD_popupHook = { done: false };

// the mod's tabs as DLZMOD_settingsPages built them ({list, display, network, about}), or nothing yet
function DLZMOD_page() {
  return typeof app !== "undefined" && app.pageSettings && app.pageSettings.dlzmod;
}

// the Modded tab, or null: not built yet, or it could not be (DLZMOD_settingsPages)
function DLZMOD_modded() {
  const page = DLZMOD_page();
  return (page && page.about) || null;
}

// On the device a closed popup stays on screen until the page below it draws again: on the mod's tabs,
// which draw nothing until their next status, up to 3 s [device] (notes/modding-guide.md). A repaint
// of the tab right after it closes, only while it is on screen; and of the message bar, which
// the cleared foreground layer took along.
function DLZMOD_repaintSoon() {
  setTimeout(() => {
    const page = DLZMOD_page();
    for (const w of page ? page.list : []) if (w.globalVisible()) w.update();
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

// Work that ends closes its own message (p, or null), unless a tap or Home already did: Mackie's close() of a popup
// that is gone still wipes the dimming and the picture of whatever is open now
function DLZMOD_closeOwn(p) {
  const open = typeof app !== "undefined" && app && app.mWidgets;
  if (p && (!open || open.includes(p))) p.close();
}

// What a tab has too much of for its cards is in a popup over it: Web Browser, Paired Devices, OSC, SSH, Logs and
// Backup. A popup that closes wipes the one below it (notes/modding-guide.md), and the keyboard needs the screen to
// itself, so a question asked from such a popup takes its place, and this opens it again afterwards: only while its
// tab is still on screen (tab: "network" or "about") and nothing else has come up meanwhile
function DLZMOD_backTo(tab, open) {
  setTimeout(() => {
    const page = DLZMOD_page();
    if (page && page[tab] && page[tab].globalVisible() && !(app.mWidgets || []).length) open();
  }, 0);
}

// the options of a message (showMessage) that ends in back(), whichever way it closes; no back: as they are
function DLZMOD_messageOver(opts, back) {
  if (back) {
    opts.onDestroy = function () {
      PopupWindow.prototype.onDestroy.call(this);
      back();
    };
  }
  return opts;
}

// a question of Mackie's (PopupConfirm) that ends in back(), whichever way it closes; answered: not after its
// first button, whose own popup follows
function DLZMOD_askOver(opts, back, answered) {
  let done = false;
  const func = opts.func;
  opts.func = () => {
    done = !!answered;
    func();
  };
  new PopupConfirm(app, DLZMOD_messageOver(opts, back && (() => {
    if (!done) back();
  })));
}

// The questions that wait for their turn (DLZMOD_askAlone): the timer, by the question's mark
var DLZMOD_askWaits = {};
const DLZMOD_ASK_WAIT_MS = 1000;

// A question from the server (an update, or a settings file sent from another device), alone on the screen: a tap
// goes to the popups under it too, and one that closes wipes the others, which then take every tap unseen. So a new
// popup of the mod needs nothing here:
//  - what only shows something or lets pick from it closes. That is every plain PopupWindow, which only the mod
//    opens, without DLZMOD_unfinished (something typed or set in it that would be lost);
//  - the question waits for the rest: another question, a message, work that runs, Mackie's popups, the keyboard and
//    the System Lock, which a question over it would be a way around;
//  - the welcome gives way and comes back; an older question with the same mark is replaced.
// mark: the property that open() sets on its popup
function DLZMOD_askAlone(mark, open) {
  clearTimeout(DLZMOD_askWaits[mark]);
  delete DLZMOD_askWaits[mark];
  const popups = ((app && app.mWidgets) || []).slice();
  const closes = (w) => Object.getPrototypeOf(w) === PopupWindow.prototype && !w.DLZMOD_unfinished;
  if (Data.get("lock") || DLZMOD_askBusy() || popups.some((w) => !w[mark] && !w.DLZMOD_welcome && !closes(w))) {
    DLZMOD_askWaits[mark] = setTimeout(() => DLZMOD_askAlone(mark, open), DLZMOD_ASK_WAIT_MS);
    return;
  }
  for (const w of popups) {
    if (w.DLZMOD_welcome) DLZMOD_welcomeGiveWay(w);
    else w.destroy();
  }
  open();
}

// the keyboard is a page, not a popup; and a network change, a download or a restart still has its outcome to tell,
// also when a tap or Home closed its message
function DLZMOD_askBusy() {
  const keyboard = app && app.pageKbd;
  return !!(keyboard && keyboard.visible) ||
    !!(DLZMOD_netUi.popup || DLZMOD_releaseState.popup || DLZMOD_restartUi.popup);
}

// every 3 s: the status of the tab on screen. With Web Browser, Paired Devices or OSC open only that part, which
// starts no program (the PIN changes after each pairing). A browser learns from it whether it may pair others. On
// Modded SSH's state only until it is known and while it changes: otherwise it changes only in its popup. Nothing on
// the mixer's own screen while it sleeps: off, but the tab still counts as visible
function DLZMOD_pagePoll(page) {
  const external = DLZMOD_external();
  if (!external && Data.get("dlzmod.sleep")) return;
  if (page.network && page.network.globalVisible()) {
    const only = DLZMOD_devicesOpen() ? { only: "pair", list: true } : DLZMOD_pairCodeUi.popup ? { only: "pair" }
      : DLZMOD_oscUi.popup ? { only: "osc" } : {};
    $NET.cmd("DLZMOD_NET", Object.assign({ op: "status" }, only));
    $NET.cmd("DLZMOD_TIME", { op: "status" });
  }
  const about = page.about, net = DLZMOD_netState();
  const line = !external && about && about.globalVisible() && (net.unknown || net.sshBusy);
  if (DLZMOD_sshUi.popup || line) $NET.cmd("DLZMOD_NET", { op: "status" });
}

// width of the mod's tabs. Unlike Mackie's pages (829 x 392 with wide margins) they fill the Settings area
// with 12 px margins: the knob panel leaves Settings 938 x 464 below the tab bar with the header shown
// (measured in the sandbox), so 914 x 440 (DLZMOD_panelH); with the header hidden Mackie's
// centring (anchors) splits the extra 30 px above and below.
function DLZMOD_tabPageW() {
  return 914;
}

// one of the mod's tabs: only its cards, the page's black between them. Its update() repaints them all; its
// onShow runs when the tab is picked and when Settings shows on it. glesgui only has Proxima Nova
// Light/Regular/Semibold: use font weights 300-600.
function DLZMOD_tabPage(parent, y, p) {
  return new Widget(parent, Object.assign({
    anchors: [0, y, null, null, true, true],
    size: [DLZMOD_tabPageW(), DLZMOD_panelH()],
    opaque: false,
    paint: function () {},
  }, p));
}

function DLZMOD_displayPage(parent, y) {
  return DLZMOD_tabPage(parent, y, {
    _constructor: function () {
      const w = DLZMOD_tabPageW(), cw = (w - 12) / 2 | 0;
      this.meters = DLZMOD_metersCard(this, 0, cw);
      this.colours = DLZMOD_coloursCard(this, w - cw, cw);
    },
  });
}

// Network / Time: Wi-Fi and the mixer's name, Remote Control with OSC, the clock and its zone. A browser changes only
// the time: the other two cards are there in grey (the server refuses their changes from other devices), but for Pair a
// Device where the owner allows it. The network status a browser gets says only that
function DLZMOD_networkPage(parent, y) {
  const external = DLZMOD_external();
  return DLZMOD_tabPage(parent, y, {
    _constructor: function () {
      const w = DLZMOD_tabPageW(), cw = (w - 24) / 3 | 0, pw = w - 2 * cw - 24;
      this.wifi = external ? DLZMOD_wifiCardBrowser(this, 0, cw) : DLZMOD_wifiCard(this, 0, cw);
      this.pair = external ? DLZMOD_pairCardBrowser(this, cw + 12, pw) : DLZMOD_pairCard(this, cw + 12, pw);
      this.clock = DLZMOD_timeCard(this, w - cw, cw);
    },
    onShow: function () {
      $NET.cmd("DLZMOD_NET", { op: "status" });
      $NET.cmd("DLZMOD_TIME", { op: "status" });
    },
  });
}

// The mod's tabs, built with Mackie's Settings (patch.py): {list: what to hide and show, display, network,
// about (Modded)}. A page that cannot be built stays out and its tab is hidden, so Settings and the others
// work as they do
function DLZMOD_settingsPages(parent, y) {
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
  const T = DLZMOD_TAB, pages = { list: [], tabs: {} };
  for (const [name, tab, build] of [["display", T.DISPLAY, DLZMOD_displayPage],
    ["network", T.NETWORK, DLZMOD_networkPage], ["about", T.MODDED, DLZMOD_moddedPage]]) {
    const before = (parent.widgets || []).length;
    try {
      pages[name] = build(parent, y);
      pages.list.push(pages[name]);
      pages.tabs[tab] = pages[name];
    } catch (e) {
      console.error("dlzmod: settings, " + name + ":", e.message);
      // what it got to stays a child of Settings: never drawn
      for (const w of (parent.widgets || []).slice(before)) w.setVisible(false);
      if (parent.banks && parent.banks[tab]) parent.banks[tab].setVisible(false);
    }
  }
  setInterval(() => DLZMOD_pagePoll(pages), 3000);
  return pages;
}

// a tab of the mod's picked (Mackie's setPage, patch.py), which has hidden all pages first
function DLZMOD_showTab(page) {
  const w = page.dlzmod && page.dlzmod.tabs[page.page];
  if (w) w.show();
}
