// The sound behind the EQ curve (the spectrum). The graph mod measures the channel whose EQ page the
// mixer's screen shows, in half-octave bands, and sends them with every VU message as "dlzmod.rta"
// (one byte per band, Mackie's VU scale: 0..1 over 80 dB). The screen says which channel (hub key
// dlzmod.rta; the server takes it from the screen only); a browser shows it when its EQ page has the
// same channel. In the EQ widget's own rtaData, drawn with the curve by DLZMOD_rtaPaint instead of
// Mackie's paintRTA (rtaOverlay off), averaged (DLZMOD_rtaSmooth), on a fixed scale with the EQ's own
// shape on top (DLZMOD_rtaEqShape), animated by a timer of its own (DLZMOD_rtaTick).

// page, prefix: the EQ page open on this screen and its channel's key prefix; touchHooked: Events'
// pointer handlers wrapped (DLZMOD_rtaHookTouch); anim: the animation (DLZMOD_rtaAnim); smooth: the
// averaged levels (DLZMOD_rtaSmooth); shape: the EQ's shape and what it was worked out from
// (DLZMOD_rtaEqShape)
var DLZMOD_rtaState = { page: null, prefix: "", touchHooked: false, anim: null,
  smooth: { levels: null, code: null, at: 0 },
  shape: { ps: null, n: null, h: null, gainRange: null, shape: null, m: null, weights: null } };

// the bands' centres in Hz, as the graph mod has them
function DLZMOD_rtaFreqs() {
  return [22.4, 31.5, 45, 63, 90, 125, 180, 250, 355, 500, 710, 1000, 1400, 2000, 2800, 4000, 5600, 8000, 11200, 16000];
}

// a channel's dlzmod.rta value from its key prefix (the graph mod's taps have the same numbers), for
// both models: the XS has no i.2., i.3., p.2., the full-size no v.; 0: none (an FX return, no EQ page
// open)
function DLZMOD_rtaCode(prefix) {
  return ["i.0.", "i.1.", "p.0.", "p.1.", "v.0.", "v.1.", "s.", "m.", "i.2.", "i.3.", "p.2."].indexOf(prefix) + 1;
}

// the spectrum's line and fill in the meters' colour of the look on screen (the theme's or the
// owner's fader colour), so it follows a change of look; stronger with High contrast. Mackie's
// greys (rgba(200,200,200,0.5), rgba(100,100,100,0.15)) are too dim behind the curve.
function DLZMOD_rtaColor() {
  const c = DLZMOD_lookColor("green", "#9CCC56");
  const rgb = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(", ");
  const high = DLZMOD_lookSel().theme === 1;
  return `rgba(${rgb}, ${high ? 1 : 0.85})`;
}

// PageEQ shown or hidden (patch.py; null at startGUI: none open yet). Its channel follows in sync.
function DLZMOD_rtaShown(page, on) {
  if (on) {
    DLZMOD_rtaState.page = page;
    const eq = page.eq;
    if (eq) {
      eq.rtaOverlay = false;
      eq.paintRTA = function (t) {
        DLZMOD_rtaPaint(this, t);
      };
      // every redraw of the widget that is not the spectrum's own (a knob turned, a dot dragged, a
      // change from a browser) counts as the animation's frame of that step (DLZMOD_rtaTick)
      if (!eq.dlzmodUpdate) {
        const own = eq.dlzmodUpdate = eq.update;
        eq.update = function () {
          const a = DLZMOD_rtaAnim();
          if (!a.drawing) a.busyAt = DLZMOD_rtaNow();
          return own.apply(this, arguments);
        };
      }
    }
    DLZMOD_rtaHookTouch();
    return;
  }
  if (page && DLZMOD_rtaState.page !== page) return;
  DLZMOD_rtaState.page = null;
  DLZMOD_rtaState.prefix = "";
  DLZMOD_rtaMeasure(0);
  DLZMOD_rtaStop(true);
}

// Every touch on the screen (down, move, up: Mackie's Events.eventPointer*, which the screen's touch
// input and a browser's mouse call by name) counts as the animation's frame of that step, as a redraw
// of the widget does (DLZMOD_rtaTick), so the frame that answers it does not wait behind one of the
// spectrum's. Wrapped once; neither the wrapping (called from PageEQ's onShow) nor the wrapper ever
// throws into Mackie's code.
function DLZMOD_rtaHookTouch() {
  if (DLZMOD_rtaState.touchHooked || typeof Events === "undefined" || !Events) return;
  DLZMOD_rtaState.touchHooked = true;
  for (const name of ["eventPointerDown", "eventPointerMove", "eventPointerUp"]) {
    try {
      const own = Events[name];
      if (typeof own !== "function") continue;
      Events[name] = function () {
        try {
          DLZMOD_rtaAnim().busyAt = DLZMOD_rtaNow();
        } catch (e) {
          // every touch passes here: a missed mark only delays one spectrum frame, a log line would repeat per touch
        }
        return own.apply(this, arguments);
      };
    } catch (e) {
      console.log("dlzmod: EQ spectrum: touch: " + e);
    }
  }
}

// PageEQ.sync (patch.py): the channel on the page; also called while the page is hidden. With the
// Spectrum switch off: none.
function DLZMOD_rtaSync(page, prefix) {
  if (DLZMOD_rtaState.page !== page) return;
  DLZMOD_rtaState.prefix = prefix;
  DLZMOD_rtaMeasure(DLZMOD_rtaOn() ? DLZMOD_rtaCode(prefix) : 0);
}

// The Spectrum switch: one setting for every channel, on each EQ page under Mackie's EQ switch, which
// moves up for it in its box (patch.py: DLZMOD_rtaSwitchY, DLZMOD_rtaSwitch, DLZMOD_rtaLabel). Off:
// nothing measured or drawn, the audio graph's spectrum blocks bypassed. Off by default, on both
// models: its processor load is not known on the full-size, and a key not set yet counts as off.
function DLZMOD_rtaOn() {
  return !!Data.get("dlzmod.spectrum");
}

// the EQ switch's top: higher than Mackie's 55 in its box (14..137), to make room for the Spectrum switch
function DLZMOD_rtaSwitchY() {
  return 22;
}

// the switch, like Mackie's EQ switch in the page's colour
function DLZMOD_rtaSwitch(page) {
  return new Switcher(page, {
    anchors: [116, 80], size: [76, 48], bgColors: [Color.buttonBg, page.color], knobMargin: 2,
    key: "dlzmod.spectrum", onToggleON: DLZMOD_rtaSwitched, onToggleOFF: DLZMOD_rtaSwitched,
  });
}

// its label, as PageEQ.paint writes "EQ" next to the EQ switch, with the mod's mark in front (inside
// the box)
function DLZMOD_rtaLabel(page, t) {
  if (!page.dlzmodSpectrum) return;
  t.drawText("Spectrum", 26, page.dlzmodSpectrum.geomCenterY(),
    { font: Font.font(600, "14pt"), color: Color.editPageLabels, align: "left", valign: "middle" });
  DLZMOD_stockMark(t, page.dlzmodSpectrum, 18);
}

// switched, here or from a browser (DLZMOD_settingsPages registers it): the open page measures again
function DLZMOD_rtaSwitched() {
  const page = DLZMOD_rtaState.page;
  if (page) DLZMOD_rtaSync(page, DLZMOD_rtaState.prefix);
}

// the channel the graph mod measures: only the mixer's own screen says
function DLZMOD_rtaMeasure(code) {
  if (!DLZMOD_external() && Data.get("dlzmod.rta") !== code) Data.set("dlzmod.rta", code);
}

// every VU message (parseVuData, patched): the bands onto the open EQ page, when they are its
// channel's. Runs before Mackie's meters in the same call: nothing of it may throw into them.
// With no EQ page open nothing is measured: the key is saved, so a mixer switched off on an EQ page
// starts with it still set.
// now: ms (tests), else the clock.
function DLZMOD_rtaVu(t, now) {
  try {
    const page = DLZMOD_rtaState.page, s = t && t["dlzmod.rta"];
    if (!page) DLZMOD_rtaMeasure(0);
    if (!page || !page.eq || typeof s !== "string") return;
    const code = DLZMOD_rtaCode(DLZMOD_rtaState.prefix);
    if (!code || Data.get("dlzmod.rta") !== code) return;
    if (typeof now !== "number") now = DLZMOD_rtaNow();
    const raw = Array.from(atob(s), (c) => c.charCodeAt(0) / 240);
    const levels = DLZMOD_rtaSmooth(raw, code, now);
    const a = DLZMOD_rtaAnim();
    if (a.eq !== page.eq) DLZMOD_rtaStop(true);
    a.eq = page.eq;
    // null: silence (this message's, not the average's: the picture goes as soon as the sound stops)
    const sound = raw.slice(0, DLZMOD_rtaFreqs().length).some((v) => v > 20 / 80);   // above -60 dBFS
    a.target = sound ? DLZMOD_rtaPoints(levels, 128, 0, DLZMOD_RTA_SPAN, false) : null;
    a.at = now;
    // the look's colour each time: a change of look shows at the next message
    page.eq.rtaStrokeColor = DLZMOD_rtaColor();
    if (!a.timer) a.timer = a.later(DLZMOD_rtaTick, 0);
  } catch (e) {
    console.log("dlzmod: EQ spectrum: " + e);
  }
}

function DLZMOD_rtaNow() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

// The animation: the EQ widget's picture (shown) and where it goes (target, from the last message;
// at: when it came), its timer (later: setTimeout, tests replace it), and when the widget last
// redrew for something else (busyAt).
function DLZMOD_rtaAnim() {
  const st = DLZMOD_rtaState;
  if (!st.anim) {
    st.anim = { eq: null, target: null, shown: null, drawn: null, at: 0, stepAt: 0, busyAt: -1e9, timer: null,
      drawing: false, later: (f, ms) => setTimeout(f, ms) };
  }
  return st.anim;
}

// One step every DLZMOD_RTA_STEP ms while the picture moves: each point 80 % of the way to the target
// per 100 ms of real time (a late timer moves it further, not slower), so a new message glides in. A
// frame redraws the whole widget and goes all the way to the panel, and a touch's frame waits behind
// it: so a frame is drawn only when a point moved a pixel, none while the screen program is behind
// (DLZMOD_rtaBacklog), and none within DLZMOD_RTA_BUSY ms (about one GPU frame) of a redraw for
// something else or a touch, which shows the picture too. Standing still: a slower check. No message
// for 300 ms, or a silent one: it sinks to the bottom and goes. now: ms (tests), else the clock.
const DLZMOD_RTA_STEP = 33;   // the app's own tick, the one the meters move on
const DLZMOD_RTA_BUSY = 66;
const DLZMOD_RTA_SPAN = 60;   // the sound's fixed scale, in dB: 0 dBFS at the top, as analysers have

function DLZMOD_rtaTick(now) {
  const a = DLZMOD_rtaAnim();
  a.timer = null;
  try {
    if (typeof now !== "number") now = DLZMOD_rtaNow();
    const eq = a.eq, page = DLZMOD_rtaState.page;
    if (!eq || !page || page.eq !== eq) return DLZMOD_rtaStop(true);
    const target = now - a.at < 300 ? a.target : null;
    if (!target && !a.shown) return DLZMOD_rtaStop(false);
    const px = Math.max(1, (eq.h || 0) - 2);
    const next = DLZMOD_rtaStep(a, target, now, px);
    const moved = !a.shown || next.some((v, k) => v !== a.shown[k]);
    const gone = !target && next.every((v) => v * px < 0.5);
    DLZMOD_rtaSettle(a, eq, next, moved, gone);
    DLZMOD_rtaFrame(a, eq, next, gone, now, px);
    if (!gone) a.timer = a.later(DLZMOD_rtaTick, moved ? DLZMOD_RTA_STEP : 200);
  } catch (e) {
    console.log("dlzmod: EQ spectrum: " + e);
  }
}

// the points one step from the picture shown towards target (null: down), 80 % per 100 ms since the
// last step; within half a pixel (px: the widget's height) they are there
function DLZMOD_rtaStep(a, target, now, px) {
  const goal = target || a.shown.map(() => 0);
  const from = a.shown || goal.map(() => 0);   // a new picture rises from the bottom
  const dt = a.stepAt ? Math.min(Math.max(now - a.stepAt, 1), 200) : DLZMOD_RTA_STEP;
  a.stepAt = now;
  const share = 1 - Math.pow(0.2, dt / 100);
  return from.map((v, k) => (Math.abs(goal[k] - v) * px < 0.5 ? goal[k] : v + share * (goal[k] - v)));
}

// the step's points onto the widget, or none once all are down (gone)
function DLZMOD_rtaSettle(a, eq, next, moved, gone) {
  a.shown = gone ? null : next;
  if (gone) a.stepAt = 0;   // the next picture starts afresh, it does not catch up on the pause
  if (moved || gone) eq.rtaData = a.shown;
}

// the step's frame (DLZMOD_rtaTick): only when a point moved a pixel since the last one, not right
// after a frame for something else, not while the screen program is behind; always for the last one
function DLZMOD_rtaFrame(a, eq, next, gone, now, px) {
  const far = gone || !a.drawn || next.some((v, k) => Math.abs(v - (a.drawn[k] || 0)) * px >= 1);
  if (far && (now - a.busyAt >= DLZMOD_RTA_BUSY || gone) && (gone || !DLZMOD_rtaBacklog())) {
    a.drawn = a.shown;
    a.drawing = true;
    try {
      eq.update();
    } finally {
      a.drawing = false;
    }
  }
}

// the animation stopped; clear: the picture off the widget too (the page closed or another one shown)
function DLZMOD_rtaStop(clear) {
  const a = DLZMOD_rtaAnim();
  if (a.timer) clearTimeout(a.timer);
  a.timer = null;
  if (clear && a.eq) a.eq.rtaData = null;
  if (clear) a.eq = null;
  a.shown = null;
  a.drawn = null;
  a.target = null;
  a.stepAt = 0;
}

// The screen program (glesgui) behind: app.js writes each frame into its pipe without waiting
// (wstream, Mackie's), so what the pipe cannot take waits in app.js's memory. More than 16 KiB
// waiting (a few frames): the spectrum draws no frame of its own until it has caught up. Not on the
// mixer (a browser, the sandbox): never behind.
function DLZMOD_rtaBacklog() {
  try {
    return typeof wstream !== "undefined" && !!wstream && wstream.writableLength > 16384;
  } catch (e) {
    return false;
  }
}

// The band levels averaged like a meter (in dB): up in about 0.1 s, so the picture answers the sound
// quickly, down in about 0.3 s, so it stays calm and a steady EQ change stands out from the music.
// Starts afresh for another channel or after a pause of more than a second (ms: now).
function DLZMOD_rtaSmooth(levels, code, now) {
  const st = DLZMOD_rtaState.smooth;
  const dt = (now - (st.at || 0)) / 1000;
  if (st.code !== code || !st.levels || st.levels.length !== levels.length || !(dt >= 0) || dt > 1) {
    st.levels = levels.slice();
  } else {
    const up = 1 - Math.exp(-dt / 0.1), down = 1 - Math.exp(-dt / 0.3);
    st.levels = levels.map((v, i) => st.levels[i] + (v > st.levels[i] ? up : down) * (v - st.levels[i]));
  }
  st.code = code;
  st.at = now;
  return st.levels;
}

// The band levels (0..1 over 80 dB, top = 0 dBFS) as the points DLZMOD_rtaPaint draws: evenly spread
// over the curve's 20 Hz - 20 kHz (a log scale), each the level at its frequency, on a smooth curve
// through the bands (Catmull-Rom in dB, never beyond its two nearest bands; outside them: the outer
// band's). Shown from top - span (bottom) to top (dBFS); null when
// every band is below -60 dBFS (silence: Mackie's code clears the curve), unless quiet is false (the
// caller has judged silence on the message itself: the average still rises after a quiet stretch).
function DLZMOD_rtaPoints(levels, n = 64, top = 0, span = 60, quiet = true) {
  const freqs = DLZMOD_rtaFreqs(), last = freqs.length - 1;
  if (!levels || levels.length < freqs.length) return null;
  const silent = 20 / 80;   // -60 dBFS
  const lo = 1 + (top - span) / 80, hi = 1 + top / 80;
  const show = (v) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  if (quiet && !levels.slice(0, freqs.length).some((v) => v > silent)) return null;
  const at = (j) => levels[Math.max(0, Math.min(last, j))];
  const pts = new Array(n);
  for (let k = 0; k < n; k++) {
    const f = 20 * Math.pow(1000, k / (n - 1));
    const x = Math.max(0, Math.min(last, last * Math.log(f / freqs[0]) / Math.log(freqs[last] / freqs[0])));
    const j = Math.min(last - 1, Math.floor(x)), u = x - j;
    const p0 = at(j - 1), p1 = at(j), p2 = at(j + 1), p3 = at(j + 2);
    const v = p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)));
    pts[k] = show(Math.max(Math.min(p1, p2), Math.min(Math.max(p1, p2), v)));
  }
  return pts;
}

// The EQ on the picture, as a part of its height per point of n. The sound's fixed scale is not the
// curve's ±gainRange, and the bands' filters are too wide for a narrow cut (-15 dB at 4 kHz Q 4 reads
// -3 dB). The EQ does exactly what its curve says: what the bands saw of the curve (a power average
// through each band's two filters, dlzmod-graph.js) comes off on the sound's scale, and the curve goes
// on at full depth. From Mackie's graphPoints ([x, y] px, 0 dB in the middle), made anew each redraw:
// worked out again only when they changed. null: nothing to add (no curve, the EQ bypassed).
function DLZMOD_rtaEqShape(eq, n) {
  const ps = eq.graphPoints;
  if (eq.bypass || !ps || ps.length < 2 || !(eq.gainRange > 0) || typeof eq.freqToX !== "function") return null;
  const c = DLZMOD_rtaState.shape;
  const same = c.n === n && c.h === eq.h && c.gainRange === eq.gainRange && c.ps && c.ps.length === ps.length
    && ps.every((p, i) => p[0] === c.ps[i][0] && p[1] === c.ps[i][1]);
  if (same) return c.shape;
  const m = 2 * (n - 1) + 1, octaves = Math.log2(1000);
  const db = DLZMOD_rtaCurveDb(eq, ps, m);
  const reach = Math.ceil((m - 1) / octaves * 3);   // three octaves to each side
  const power = db.map((v) => Math.pow(10, v / 10));
  if (c.m !== m) {
    c.m = m;
    c.weights = DLZMOD_rtaWeights(m, octaves, reach);
  }
  c.shape = new Array(n);
  for (let k = 0; k < n; k++) {
    const g = 2 * k;
    let sum = 0, weight = 0;
    for (let i = Math.max(0, g - reach); i <= Math.min(m - 1, g + reach); i++) {
      const w = c.weights[i - g + reach];
      sum += w * power[i];
      weight += w;
    }
    c.shape[k] = db[g] / (2 * eq.gainRange) - 10 * Math.log10(sum / weight) / DLZMOD_RTA_SPAN;
  }
  c.ps = ps;
  c.n = n;
  c.h = eq.h;
  c.gainRange = eq.gainRange;
  return c.shape;
}

// the EQ curve in dB at m points evenly spread over 20 Hz - 20 kHz, from the widget's graphPoints
function DLZMOD_rtaCurveDb(eq, ps, m) {
  const mid = Math.round(0.5 * eq.h), db = new Array(m);
  let j = 0;
  for (let i = 0; i < m; i++) {
    const x = eq.freqToX(20 * Math.pow(1000, i / (m - 1)));
    while (j + 2 < ps.length && ps[j + 1][0] < x) j++;
    const [x0, y0] = ps[j], [x1, y1] = ps[j + 1];
    const y = x1 > x0 ? y0 + (y1 - y0) * Math.max(0, Math.min(1, (x - x0) / (x1 - x0))) : y0;
    db[i] = (mid - y) / (0.5 * eq.h / eq.gainRange);
  }
  return db;
}

// how much each of the m points up to reach on either side counts in a band's view of the curve
// (octaves: the span of the m points): its high-pass and low-pass a quarter octave from its centre
function DLZMOD_rtaWeights(m, octaves, reach) {
  const weights = [];
  for (let i = -reach; i <= reach; i++) {
    const d = i * octaves / (m - 1);
    weights.push(1 / ((1 + Math.pow(2, 4 * (d - 0.25))) * (1 + Math.pow(2, -4 * (d + 0.25)))));
  }
  return weights;
}

// EQ.paintRTA on the open page (DLZMOD_rtaShown): the points as a thick line on a path of its own, at
// the points' exact height so that slow movement does not jump a pixel at a time. No filled area: the
// graphics chip took 30 ms a frame for it, the line costs next to nothing. x from the widget's
// own frequency scale (freqToX).
function DLZMOD_rtaPaint(eq, t) {
  const d = eq.rtaData;
  if (!d || !d.length) return;
  const bottom = eq.h - 2;
  const off = Data.get(DLZMOD_rtaState.prefix + "procBypass");   // a channel that skips its EQ
  const shape = off ? null : DLZMOD_rtaEqShape(eq, d.length);
  // the EQ shapes the sound: where there is hardly any (the bottom tenth, under -54 dBFS), it fades out
  const pts = d.map((v, k) => [eq.freqToX(20 * Math.pow(1000, k / (d.length - 1))),
    bottom * (1 - Math.max(0, Math.min(1, v + (shape ? shape[k] * Math.min(1, v / 0.1) : 0))))]);
  t.lineWidth = 4;
  t.lineJoin = "round";
  t.beginPath();
  t.moveTo(pts[0][0], pts[0][1]);
  if (typeof t.lineToArray === "function") t.lineToArray(pts);
  else pts.forEach((p) => t.lineTo(p[0], p[1]));
  t.strokeStyle = eq.rtaStrokeColor;
  t.stroke();
}

