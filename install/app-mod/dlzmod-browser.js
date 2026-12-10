// #52: a phone or laptop (not the mixer's screen). Stock centres the 1024x600 canvas with a CSS
// transform and read a touch as pageX - offsetLeft, which ignores it: every touch landed half a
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

// only in the browser's layout: the mixer's own screen (glesgui) and the device layout (#INT, the
// UI sandbox) as before. From startGUI (patch.py), not at load: $ENV.isNode is only known after
// CAGUI_INIT's $ENV.check(), and at load it is false on the mixer too. Once, however often startGUI
// runs; never in the way of the start. app.js reads the hash once at start, as here. `canvas.app`:
// more specific than index.html's own .app rule, wherever this one lands. The popups' layer (the
// overlay canvas, `ca-overlay`) gets the window's centre in pixels once, when it is made: after a
// phone is turned or a window resized it stayed there, off the screen (stock too), so it is centred
// like the screen itself (`!important`: over that inline left/top)
let DLZMOD_fitDone = !1;
function DLZMOD_fitInit() {
  if (DLZMOD_fitDone) return;
  DLZMOD_fitDone = !0;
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

// #51: the knob panel in a browser (patch.py): what stock's setData does there, without its K.0-4.*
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
