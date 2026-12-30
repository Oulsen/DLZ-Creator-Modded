// Phone and laptop browsers: touches, fit to the window, the knob panel.

// A phone or laptop (not the mixer's screen). Stock centres the 1024x600 canvas with a CSS
// transform and reads a touch as pageX - offsetLeft, which ignores it: every touch landed half a
// canvas up and left of the finger. The touch's place in the canvas's box on the screen, in the
// canvas's own pixels, as a mouse click already gets it (offsetX/Y), also with the fit below. The
// mixer's own screen (glesgui), or a touch without the browser's measures: stock's sum, exactly
function DLZMOD_touchXY(touch, el) {
  if ((typeof $ENV !== "undefined" && $ENV && $ENV.isNode) || !el || typeof el.getBoundingClientRect !== "function"
    || typeof touch.clientX !== "number" || typeof touch.clientY !== "number") {
    return [touch.pageX - el.offsetLeft, touch.pageY - el.offsetTop];
  }
  const r = el.getBoundingClientRect();
  return [(touch.clientX - r.left) * (r.width ? el.offsetWidth / r.width : 1),
    (touch.clientY - r.top) * (r.height ? el.offsetHeight / r.height : 1)];
}

// the browser's layout scaled down to a window smaller than 1024x600, so a phone (landscape fits
// best) or a small laptop window shows the whole screen instead of cutting it off; never up, so a
// big enough window sees it as before
function DLZMOD_fitScale(w, h) {
  return w > 0 && h > 0 ? Math.min(1, w / 1024, h / 600) : 1;
}

// Only in the browser's layout: the mixer's own screen (glesgui) and the device layout (#INT, the UI
// sandbox) stay as they are. From startGUI (patch.py), once, never in the way of the start: $ENV.isNode
// is only known after CAGUI_INIT's $ENV.check() (at load it is false on the mixer too). `canvas.app`
// is more specific than index.html's .app rule. The popups' overlay canvas (`ca-overlay`) gets the
// window's centre in pixels once, when made, and stays there after a turn or a resize (stock too), so
// it is centred like the screen itself (`!important`: over that inline left/top).
let DLZMOD_fitDone = false;
function DLZMOD_fitInit() {
  if (DLZMOD_fitDone) return;
  DLZMOD_fitDone = true;
  try {
    if (typeof window === "undefined" || typeof document === "undefined" || !document.head) return;
    if (typeof $ENV === "undefined" || !$ENV || $ENV.isNode) return;
    if (String(window.location && window.location.hash || "").toUpperCase() === "#INT") return;
    const style = document.createElement("style");
    style.textContent = "canvas.app{transform:translate(-50%,-50%) scale(var(--dlzmod-fit,1))}"
      + "canvas.app.ca-overlay{left:50%!important;top:50%!important}";
    document.head.appendChild(style);
    const fit = () => document.documentElement.style.setProperty("--dlzmod-fit",
      String(DLZMOD_fitScale(window.innerWidth, window.innerHeight)));
    fit();
    window.addEventListener("resize", fit);
  } catch (e) {
    console.log("dlzmod: fit to the window: " + e);
  }
}

// The knob panel in a browser (patch.py): what stock's setData does there, without its K.0-4.*
// writes, which would point the mixer's knobs at the browser's page. Names and levels come from the
// page's own list and follow the mixer live through the keys registered here
function DLZMOD_panelShow(p, list) {
  if (typeof LITE_MODE !== "undefined" && LITE_MODE && list && list.length > 4) list.splice(4, list.length - 4);
  p.data = list || [];
  p.unRegAllKeys();
  p.data.forEach((e) => e && e.keys && e.keys.forEach((k) => p.regKey(k)));
  // the fifth box (the user knob), followed as stock's recallUser does, without its K.4 write
  if (p.data.length < 5 && p.user && p.user.keys) p.user.keys.forEach((k) => p.regKey(k));
  if (p.tour) p.tour.setVisible(IS_DEMO() && !LITE_MODE && app.curPage === E_PAGE.OVERVIEW);
  p.update();
}

// socket: the connection DLZMOD_pairLost listens on; asking: it waits for the mixer's answer
var DLZMOD_pairWatchState = { socket: null, asking: false };

// This browser's device was forgotten, or Remote Control went off: the mixer then answers with the PIN page, or
// the page that says where to turn it on, instead of "Connecting..." for good. Said by the server before it drops
// the connection, or found out by DLZMOD_pairLost
function DLZMOD_unpaired() {
  if (DLZMOD_external()) window.location.replace("/");
}

// at each connect: a touch screen, for an iPad that was paired before the pairing pages asked for one (its browser
// calls itself a Mac's). The server takes it from a paired device only
function DLZMOD_deviceTouch() {
  if (typeof navigator !== "undefined" && navigator.maxTouchPoints > 1) $NET.cmd("DLZMOD_NET", { op: "deviceTouch" });
}

// at each connect (DLZMOD_connected): listens for refused ones on this connection, once. Also on the mixer's own
// screen: at the first connect the page does not know yet whether it is a browser
function DLZMOD_pairWatch() {
  const s = DLZMOD_pairWatchState, socket = $NET.wsock;
  if (!socket || typeof socket.on !== "function" || socket === s.socket) return;
  s.socket = socket;
  socket.on("connect_error", DLZMOD_pairLost);
  // closed by the mixer: socket.io does not connect again by itself then
  socket.on("disconnect", (why) => why === "io server disconnect" && DLZMOD_pairLost());
}

// No connection again: a phone that slept when its device was forgotten, or a mixer that is off or starts. Only a
// mixer that answers that this browser is not paired (DLZMOD_pairMark in the server mod) ends the page, so nothing
// here can load it again and again
function DLZMOD_pairLost() {
  const s = DLZMOD_pairWatchState;
  if (s.asking || !DLZMOD_external()) return Promise.resolve();
  s.asking = true;
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 5000);
  return fetch("/", { method: "HEAD", cache: "no-store", signal: stop.signal }).then((r) => {
    if (r.headers.get("X-Dlzmod-Unpaired") === "1") DLZMOD_unpaired();
  }).catch(() => {
    // no answer: the mixer is off or starting, "Connecting..." is right
  }).then(() => {
    clearTimeout(timer);
    s.asking = false;
  });
}
