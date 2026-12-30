// The clock on Network / Time (Time in a browser): the time zone recordings get their times in, and the
// mixer's clock. A computer shows a FAT card's file times as its own local time, so a mixer on UTC (stock)
// puts them 1-2 h early in the Netherlands. The server mod keeps the zone (DLZMOD_time in dlzmod-server.js)
// and sends it with its offset and the time there now; nothing of it is a hub key. It takes a change from
// the mixer's own screen and from paired devices, and tells the others.

// the server's last time status, and the open pickers (one of each at a time)
var DLZMOD_timeUi = { status: null, clockPopup: null, zonePopup: null };

function DLZMOD_timeState() {
  return DLZMOD_timeUi.status || { zone: "", offset: "", time: "", local: null, clock: "" };
}

function DLZMOD_setTimeState(s) {
  DLZMOD_timeUi.status = s;
  const page = DLZMOD_page();
  if (page && page.network) page.network.update();
  DLZMOD_welcomeTime();
}

function DLZMOD_timeResult(r) {
  if (DLZMOD_welcomeTook(r)) return;
  showMessage(r.text, { title: "Time", textColor: r.ok ? Color.green : Color.red2, font: Font.font(500, "17pt"),
    textDY: 32 });
  const page = DLZMOD_page();
  if (page && page.network) page.network.update();
}

// "America/Argentina/Buenos_Aires" as "America / Argentina / Buenos Aires"; stock's Etc/UTC as UTC
function DLZMOD_zoneName(z) {
  if (z === "Etc/UTC") return "UTC";
  return String(z || "").replace(/_/g, " ").split("/").join(" / ");
}

// the browser's own zone ("" when the browser does not say)
function DLZMOD_ownZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch (e) {
    return "";
  }
}

function DLZMOD_setZone(zone) {
  if (zone) $NET.cmd("DLZMOD_TIME", { op: "set", zone: zone });
}

// The mixer's own screen: date, time and time zone on one card
function DLZMOD_timeCard(parent, x, w) {
  const { TOP, ROW, BOTTOM } = DLZMOD_NET_ROWS;
  return DLZMOD_card(parent, x, w, {
    _constructor: function () {
      this.set = DLZMOD_button(this, {
        anchors: [24, TOP], size: [w - 48, 56], text: "Set Clock...", onPress: () => DLZMOD_clockPicker(),
        getState: function () {
          this.enabled = DLZMOD_clockFree();
        },
      });
      this.change = DLZMOD_button(this, {
        anchors: [24, BOTTOM], size: [w - 48, 56], text: "Time Zone...", onPress: () => DLZMOD_zonePicker(),
      });
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Date and Time");
      const s = DLZMOD_timeState(), name = DLZMOD_zoneName(s.zone);
      const [text, color] = DLZMOD_clockSourceText(s);
      DLZMOD_paintStatus(t, s.local ? s.local.date + "  " + s.time : "…", text, Color.white, w - 48, color);
      DLZMOD_paintRow(t, 24, ROW, "Time Zone", (name || "…") + (s.offset && s.offset !== name ? ", " + s.offset : ""),
        w - 48);
    },
  });
}

// A browser: the zone and the clock on a card each, with the computer's own to take over
function DLZMOD_zoneCard(parent, x, w) {
  return DLZMOD_card(parent, x, w, {
    _constructor: function () {
      this.own = DLZMOD_button(this, {
        anchors: [0, 210, null, null, true], size: [w - 48, 56], text: "Use This Computer's Zone",
        onPress: () => DLZMOD_setZone(DLZMOD_ownZone()),
        getState: function () {
          const z = DLZMOD_ownZone();
          this.enabled = !!z && z !== DLZMOD_timeState().zone;
        },
      });
      this.change = DLZMOD_button(this, {
        anchors: [0, 280, null, null, true], size: [w - 48, 56], text: "Time Zone...", onPress: () => DLZMOD_zonePicker(),
      });
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Time Zone");
      const s = DLZMOD_timeState(), max = this.w - 48;
      t.drawText(s.zone ? DLZMOD_zoneName(s.zone) : "…", 24, 92, { color: Color.white, font: Font.font(500, "16pt"),
        align: "left", valign: "middle", max: max });
      if (s.offset && s.offset !== DLZMOD_zoneName(s.zone)) t.drawText(s.offset, 24, 118, DLZMOD_note({ max: max }));
      DLZMOD_paintRow(t, 24, 178, "This Computer", DLZMOD_zoneName(DLZMOD_ownZone()) || "Unknown", max);
      t.drawText("Recording times follow it, summer time too", this.w / 2 | 0, this.h - 26,
        DLZMOD_note({ align: "center", max: max }));
    },
  });
}

// Whether the clock can be set here: by hand (DLZMOD_clockPicker), or in a browser to the computer's own time;
// a browser also gives its time when it connects (DLZMOD_connected, forward only). With internet the server
// refuses both, so the buttons are off.
function DLZMOD_clockFree() {
  return DLZMOD_timeState().clock !== "internet" && !!DLZMOD_timeState().local;
}

function DLZMOD_clockCard(parent, x, w) {
  return DLZMOD_card(parent, x, w, {
    _constructor: function () {
      this.own = DLZMOD_button(this, {
        anchors: [0, 210, null, null, true], size: [w - 48, 56], text: "Use This Computer's Time",
        onPress: () => $NET.cmd("DLZMOD_TIME", { op: "clock", now: Date.now() }),
        getState: function () {
          this.enabled = DLZMOD_clockFree();
        },
      });
      this.set = DLZMOD_button(this, {
        anchors: [0, 280, null, null, true], size: [w - 48, 56], text: "Set Clock...", onPress: () => DLZMOD_clockPicker(),
        getState: function () {
          this.enabled = DLZMOD_clockFree();
        },
      });
    },
    paint: function (t) {
      DLZMOD_paintPanel(this, t, "Clock");
      const s = DLZMOD_timeState(), max = this.w - 48;
      t.drawText(s.local ? s.local.date + "  " + s.time : "…", 24, 92, { color: Color.white,
        font: Font.font(500, "16pt"), align: "left", valign: "middle", max: max });
      const [text, color] = DLZMOD_clockSourceText(s);
      if (text) t.drawText(text.replace("\n", " "), 24, 118, DLZMOD_note({ color: color, max: max }));
      DLZMOD_paintRow(t, 24, 178, "This Computer", DLZMOD_ownTime(), max);
      t.drawText("With internet the mixer sets its clock itself", this.w / 2 | 0, this.h - 26,
        DLZMOD_note({ align: "center", max: max }));
    },
  });
}

// where the clock's time came from this start (the server's DLZMOD_clockSource), and its colour
function DLZMOD_clockSourceText(s) {
  if (!s.local) return ["", ""];
  return {
    internet: ["Set from the internet", Color.green],
    hand: ["Set by hand", Color.text],
    device: ["From a phone or computer", Color.text],
  }[s.clock] || ["Not checked since the start\n(no internet)", DLZMOD_yellow()];
}

// the browser's own date and time, as the card shows the mixer's
function DLZMOD_ownTime(d = new Date()) {
  return DLZMOD_dateText(d.getFullYear(), d.getMonth() + 1, d.getDate()) + "  " +
    String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

// "Tue 28 Oct 2026", as the server writes it (DLZMOD_tzLocal)
function DLZMOD_dateText(y, mo, d) {
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return day + " " + d + " " + DLZMOD_monthNames()[mo - 1] + " " + y;
}

function DLZMOD_monthNames() {
  return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
}

// days in a month (mo 1-12)
function DLZMOD_monthDays(y, mo) {
  return new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

// the years the server takes (DLZMOD_clockYears in dlzmod-server.js)
function DLZMOD_clockYears() {
  return [2025, 2099];
}

// a picker field one step up or down: month, day, hour and minute go round (as Mackie's unused
// PageTime does), the year stops at the server's limits; a day past the month's end becomes its last
function DLZMOD_clockStep(f, k, d) {
  const [y0, y1] = DLZMOD_clockYears();
  const n = Object.assign({}, f);
  const round = (v, lo, hi) => (v - lo + d + (hi - lo + 1)) % (hi - lo + 1) + lo;
  if (k === "y") n.y = Math.max(y0, Math.min(y1, n.y + d));
  if (k === "mo") n.mo = round(n.mo, 1, 12);
  if (k === "d") n.d = round(n.d, 1, DLZMOD_monthDays(n.y, n.mo));
  if (k === "h") n.h = round(n.h, 0, 23);
  if (k === "mi") n.mi = round(n.mi, 0, 59);
  n.d = Math.min(n.d, DLZMOD_monthDays(n.y, n.mo));
  return n;
}

// The date and time in a Mackie popup (modal): five columns (day, month, year, hour, minute) with
// arrows above and below that repeat while held, as Mackie's PageTime; opened at the mixer's time in
// its time zone. Set sends it to the server, which may also go back (a clock set too far ahead).
function DLZMOD_clockPicker() {
  const W = 900, H = 500, COL = 150, MID = 200;
  const s = DLZMOD_timeState();
  if (DLZMOD_timeUi.clockPopup || !s.local) return;
  const [y0, y1] = DLZMOD_clockYears();
  const keys = ["d", "mo", "y", "h", "mi"];
  // column centres, a gap between the date and the time
  const cx = (i) => W / 2 + (i - 2) * COL + (i < 3 ? -20 : 20) | 0;
  DLZMOD_timeUi.clockPopup = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup, DLZMOD_unfinished: true,
    // (a step of 0 also takes 29 Feb of a saved 2024 to 28 Feb 2025)
    f: DLZMOD_clockStep({ y: Math.max(y0, Math.min(y1, s.local.y)), mo: s.local.mo, d: s.local.d, h: s.local.h,
      mi: s.local.mi }, "y", 0),
    initWidgets: function () {
      keys.forEach((k, i) => {
        DLZMOD_clockArrow(this, [cx(i) - 65, MID - 135], k, 1);
        DLZMOD_clockArrow(this, [cx(i) - 65, MID + 55], k, -1);
      });
      DLZMOD_button(this, {
        anchors: [24, null, null, 22], size: [260, 50], text: "Set Clock", colors: DLZMOD_buttonColors("go"),
        onPress: () => {
          const f = this.f;
          this.close();
          $NET.cmd("DLZMOD_TIME", { op: "clock", time: f });
        },
      });
      DLZMOD_button(this, {
        anchors: [null, null, 24, 22], size: [180, 50], text: lang.CANCEL,
        onPress: () => this.close(),
      });
    },
    // every way out ends here, a tap outside the popup too (see DLZMOD_wifiList)
    onDestroy: function () {
      clearInterval(this.hh);
      DLZMOD_timeUi.clockPopup = null;
      PopupWindow.prototype.onDestroy.call(this);
      DLZMOD_repaintSoon();
    },
    step: function (k, d) {
      this.f = DLZMOD_clockStep(this.f, k, d);
      this.update();
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      const f = this.f, two = (v) => String(v).padStart(2, "0");
      const big = { color: Color.white, font: Font.font(500, "25pt"), align: "center", valign: "middle" };
      t.drawText("Date and Time", this.w / 2 | 0, 36, { color: Color.white, font: Font.font(600, "18pt"),
        align: "center", valign: "middle" });
      [f.d, DLZMOD_monthNames()[f.mo - 1], f.y, two(f.h), two(f.mi)].forEach((v, i) => t.drawText(String(v), cx(i), MID,
        big));
      t.drawText(":", (cx(3) + cx(4)) / 2 | 0, MID, big);
      t.drawText(DLZMOD_dateText(f.y, f.mo, f.d) + "  " + two(f.h) + ":" + two(f.mi) + "  (" +
        DLZMOD_zoneName(DLZMOD_timeState().zone) + ")", this.w / 2 | 0, 368, DLZMOD_note({ align: "center", max: W - 48 }));
    },
  });
}

// An arrow above (dir 1) or below (dir -1) a picker column: one step of field key, repeated while
// held. The repeat lives on the popup, so ending the popup (a tap outside it too) can stop it
function DLZMOD_clockArrow(popup, anchors, key, dir) {
  return new Button(popup, {
    anchors: anchors, size: [130, 80], colors: [Color.buttonBg, "#333333"],
    round: 6,
    paintOverlay: function (t) {
      t.fillStyle = Color.white;
      t.fillPolygon(this.w / 2 | 0, this.h / 2 | 0, 14, 3, Math.PI / 2 * (dir > 0 ? 3 : 1));
    },
    onPress: () => popup.step(key, dir),
    onhold: function () {
      clearInterval(popup.hh);
      popup.hh = setInterval(() => this.onPress(), 120);
    },
    onUp: function () {
      clearInterval(popup.hh);
    },
  });
}

// ms on Date.now()'s scale, but a clock that never jumps, for the screen's frame timer (patch.py):
// with Date.now(), a clock set back 91 s stops the screen for 91 s [device]. Date.now() where there
// is no performance clock
function DLZMOD_frameNow() {
  const p = typeof performance !== "undefined" ? performance : null;
  return p && p.timeOrigin ? p.timeOrigin + p.now() : Date.now();
}

// at every (re)connect (patch.py, after the hub's INIT): a browser gives the mixer its time; the
// server takes it only without internet, only forward and not after a time set by hand. A browser is told
// by $ENV: Mackie sets EXTERNAL only after the first connect's INIT is answered
function DLZMOD_connected() {
  DLZMOD_settingsLost();
  DLZMOD_filesLost();
  if (typeof $ENV !== "undefined" && !$ENV.isNode) $NET.cmd("DLZMOD_TIME", { op: "sync", now: Date.now() });
}

// The zones to pick from on the mixer, the way Windows lists them: one row per set of clock rules,
// sorted by the offset in winter (standard time), with well-known cities; a zone, not a bare offset,
// so summer time follows. A browser can set any other zone the mixer has (Use This Computer's Zone).
// Each name must exist in the mixer's tzdata and match its offset (tests/patches.sh checks both
// against the dump).
function DLZMOD_zoneList() {
  return [
    ["UTC-10:00", "Hawaii", "Pacific/Honolulu"],
    ["UTC-09:00", "Alaska", "America/Anchorage"],
    ["UTC-08:00", "Los Angeles, Vancouver (Pacific Time)", "America/Los_Angeles"],
    ["UTC-07:00", "Denver, Calgary (Mountain Time)", "America/Denver"],
    ["UTC-07:00", "Arizona", "America/Phoenix"],
    ["UTC-06:00", "Chicago, Winnipeg (Central Time)", "America/Chicago"],
    ["UTC-06:00", "Mexico City", "America/Mexico_City"],
    ["UTC-05:00", "New York, Toronto (Eastern Time)", "America/New_York"],
    ["UTC-05:00", "Bogota, Lima", "America/Bogota"],
    ["UTC-04:00", "Halifax (Atlantic Time)", "America/Halifax"],
    ["UTC-04:00", "Santiago", "America/Santiago"],
    ["UTC-03:30", "Newfoundland", "America/St_Johns"],
    ["UTC-03:00", "Sao Paulo, Brasilia", "America/Sao_Paulo"],
    ["UTC-03:00", "Buenos Aires", "America/Argentina/Buenos_Aires"],
    ["UTC-01:00", "Azores", "Atlantic/Azores"],
    ["UTC", "UTC (world time)", "Etc/UTC"],
    ["UTC+00:00", "London, Dublin, Lisbon", "Europe/London"],
    ["UTC+01:00", "Amsterdam, Berlin, Paris, Rome, Madrid", "Europe/Amsterdam"],
    ["UTC+01:00", "Lagos", "Africa/Lagos"],
    ["UTC+02:00", "Athens, Helsinki, Kyiv, Bucharest", "Europe/Athens"],
    ["UTC+02:00", "Cairo", "Africa/Cairo"],
    ["UTC+02:00", "Johannesburg", "Africa/Johannesburg"],
    ["UTC+02:00", "Jerusalem", "Asia/Jerusalem"],
    ["UTC+03:00", "Istanbul", "Europe/Istanbul"],
    ["UTC+03:00", "Moscow", "Europe/Moscow"],
    ["UTC+03:00", "Riyadh, Kuwait", "Asia/Riyadh"],
    ["UTC+03:00", "Nairobi", "Africa/Nairobi"],
    ["UTC+03:30", "Tehran", "Asia/Tehran"],
    ["UTC+04:00", "Dubai, Abu Dhabi", "Asia/Dubai"],
    ["UTC+05:00", "Karachi", "Asia/Karachi"],
    ["UTC+05:30", "Mumbai, New Delhi, Kolkata", "Asia/Kolkata"],
    ["UTC+05:45", "Kathmandu", "Asia/Kathmandu"],
    ["UTC+06:00", "Dhaka", "Asia/Dhaka"],
    ["UTC+07:00", "Bangkok, Hanoi, Jakarta", "Asia/Bangkok"],
    ["UTC+08:00", "Beijing, Hong Kong, Singapore", "Asia/Shanghai"],
    ["UTC+08:00", "Perth", "Australia/Perth"],
    ["UTC+09:00", "Tokyo, Seoul", "Asia/Tokyo"],
    ["UTC+09:30", "Adelaide", "Australia/Adelaide"],
    ["UTC+09:30", "Darwin", "Australia/Darwin"],
    ["UTC+10:00", "Sydney, Melbourne, Canberra", "Australia/Sydney"],
    ["UTC+10:00", "Brisbane", "Australia/Brisbane"],
    ["UTC+12:00", "Auckland, Wellington", "Pacific/Auckland"],
  ].map(([offset, cities, zone]) => ({ offset: offset, cities: cities, zone: zone }));
}

// < and > through the zone picker's pages, and Cancel
function DLZMOD_zonePageButtons(popup, pages) {
  DLZMOD_button(popup, {
    anchors: [24, null, null, 22], size: [180, 50], text: "<",
    onPress: () => popup.show(popup.page - 1),
    getState: function () {
      this.enabled = this.parent.page > 0;
    },
  });
  DLZMOD_button(popup, {
    anchors: [228, null, null, 22], size: [180, 50], text: ">",
    onPress: () => popup.show(popup.page + 1),
    getState: function () {
      this.enabled = this.parent.page < pages - 1;
    },
  });
  DLZMOD_button(popup, {
    anchors: [null, null, 24, 22], size: [180, 50], text: lang.CANCEL,
    onPress: () => popup.close(),
  });
}

// The list in a Mackie popup (modal), in pages of 14 that read down each column, opened on the page
// of the zone set now (in green). A tap on a row closes it and sets that zone. back (if any): called when it ends,
// whichever way.
function DLZMOD_zonePicker(back) {
  const COLS = 2, ROWS = 7, ROW_H = 48, TOP = 66, W = 900, H = 500, PER = COLS * ROWS;
  const colW = (W - 48) / COLS | 0;
  const zones = DLZMOD_zoneList();
  const pages = Math.ceil(zones.length / PER);
  if (DLZMOD_timeUi.zonePopup) return;
  const at = zones.findIndex((z) => z.zone === DLZMOD_timeState().zone);
  DLZMOD_timeUi.zonePopup = new PopupWindow(app, {
    w: W, h: H, bgColor: Color.bgPopup, page: at < 0 ? 0 : at / PER | 0,
    initWidgets: function () {
      for (let i = 0; i < PER; i++) {
        DLZMOD_touchRow(this, [24 + (i / ROWS | 0) * colW, TOP + (i % ROWS) * ROW_H], [colW - 6, ROW_H - 6], i,
          (p, j) => p.items()[j]);
      }
      DLZMOD_zonePageButtons(this, pages);
    },
    // every way out ends here, a tap outside the popup too (see DLZMOD_wifiList)
    onDestroy: function () {
      DLZMOD_timeUi.zonePopup = null;
      PopupWindow.prototype.onDestroy.call(this);
      DLZMOD_repaintSoon();
      if (back) back();
    },
    show: function (page) {
      this.page = Math.max(0, Math.min(page, pages - 1));
      this.update();
    },
    items: function () {
      return zones.slice(this.page * PER, (this.page + 1) * PER);
    },
    pick: function (z) {
      this.close();
      DLZMOD_setZone(z.zone);
    },
    paint: function (t) {
      PopupWindow.prototype.paint.call(this, t);
      t.drawText("Time Zone  " + (this.page + 1) + "/" + pages, this.w / 2 | 0, 36, { color: Color.white,
        font: Font.font(600, "18pt"), align: "center", valign: "middle" });
      // between the page buttons and Cancel
      t.drawText("Recording times follow it,\nsummer time too", 432, H - 47,
        DLZMOD_note({ dy: 20, max: W - 24 - 180 - 456 }));
      const cur = DLZMOD_timeState().zone;
      this.items().forEach((z, i) => {
        const x = 24 + (i / ROWS | 0) * colW, y = TOP + (i % ROWS) * ROW_H, cy = y + (ROW_H - 6) / 2 | 0;
        const on = z.zone === cur;
        t.fRect(on ? Color.main : Color.buttonBg, x, y, colW - 6, ROW_H - 6);
        t.drawText(z.offset, x + 12, cy, DLZMOD_note({ color: on ? Color.black : Color.text,
          font: Font.font(500, "13pt") }));
        t.drawText(z.cities, x + 112, cy, { color: on ? Color.black : Color.white, font: Font.font(500, "13pt"),
          align: "left", valign: "middle", max: colW - 130 });
      });
    },
  });
}

