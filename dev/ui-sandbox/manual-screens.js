// What is on each picture of the manual (manual-shots.js makes them). A screen:
//   name: the file; model: xs (default) or full; page: the mixer's own screen (default) or a paired browser
//   steps, in order: a text runs in the page, [x, y] is a tap in UI pixels, a number waits that many ms
//   MANUAL (FIXED, below) has what the steps need: a page and its state, mark() for an outline, cut() for a part
'use strict';
/* global MANUAL, $NET, app, allStrips, masterStrips, Data, E_PAGE, SELECT, VU_CH_TYPES, VU_STRUCT, VtoMix, modVuByDb, parseVuData,
   DLZMOD_mediaKeep, DLZMOD_version */

// small, and sharp on a phone's screen too
const IMAGE = { format: 'webp', quality: 90 };
const EXT = '.webp';

// In the page before Mackie's scripts, a fixed clock and no chance; MANUAL is what the steps use. Names, addresses, times
// and levels are made up. Nothing the page sets reaches the sandbox's server (start), so each picture begins the same
const FIXED = `(${() => {
  const start = Date.UTC(2027, 2, 18, 13, 30), born = performance.now(), RealDate = Date;
  const now = () => start + Math.round(performance.now() - born);
  window.Date = class extends RealDate {
    constructor(...a) { super(...(a.length ? a : [now()])); }
    static now() { return now(); }
  };
  let seed = 7;
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const TIME = { zone: 'Europe/Amsterdam', offset: 'UTC+01:00', time: '14:30', clock: 'internet',
    local: { y: 2027, mo: 3, d: 18, h: 14, mi: 30, date: 'Thu 18 Mar 2027' } };
  const NET = { stick: true, wifi: 'connected', ssid: 'Studio', signal: 82, ip: '192.168.1.42', name: 'studio-a',
    ssh: false, sshKeep: false, sshBusy: '',
    pair: { on: true, pin: '123456', own: false, devices: 2, wait: 0, ips: ['192.168.1.42'], pairings: 2 },
    osc: { on: true, port: 8000, ips: ['192.168.1.42'], devices: [{ ip: '192.168.1.60', port: 9000 }], asking: [], stopped: '' } };
  const BLUETOOTH = { stock: 'DLZ | Creator XS', name: 'Studio A', max: 16 };
  const BACKUP = { card: true, local: true, present: true, size: 1.02e9 };
  // the mixer's version, and the made-up ones after and before it
  const version = (step) => {
    const [major, minor] = DLZMOD_version().slice(1).split('.').map(Number);
    return minor + step < 0 ? `v${major - 1}.9.0` : `v${major}.${minor + step}.0`;
  };
  // the mod's messages from the server, which are made up here: what the steps call them, the page's function, the usual state
  const SERVER = {
    net: ['DLZMOD_setNetState', () => NET], time: ['DLZMOD_setTimeState', () => TIME],
    bluetooth: ['DLZMOD_setBtName', () => BLUETOOTH], backup: ['DLZMOD_setBackupState', () => BACKUP],
    release: ['DLZMOD_setRelease', () => ({ state: 'current', version: DLZMOD_version(), installed: DLZMOD_version(), online: true })],
    update: ['DLZMOD_setUpdateStatus', () => ({ installed: DLZMOD_version(), failed: '', pending: null, local: true,
      revert: { sum: 'x', version: version(-1) } })],
  };
  window.MANUAL = {
    NET, version,
    // these keys, faders and the like from 0 to 1 as the page has them
    put: (o) => Object.entries(o).forEach(([k, v]) => Data.put(k, v, 1)),
    start() {
      $NET.sendValue = () => {};
      for (const [name, [set, usual]] of Object.entries(SERVER)) {
        const say = window[set];
        window[set] = () => {};
        this[name] = (more) => say(Object.assign({}, usual(), more));
        this[name]();
      }
    },
    settings(tab) {
      app.setPage(E_PAGE.SETTINGS);
      app.pageSettings.setPage(tab);
    },
    mod: () => app.pageSettings.dlzmod,
    // the page of a channel, by its prefix ("i.0.")
    channel(prefix, page) {
      SELECT(allStrips.find((s) => s.prefix === prefix) || masterStrips[0]);
      app.setPage(page);
    },
    // pad n of bank A with these settings, opened in the pad editor
    pad(n, settings) {
      this.put(Object.fromEntries(Object.entries(settings).map(([k, v]) => [`B.0.${n}.${k}`, v])));
      Object.assign(app.pagePadEdit, { bank: 0, idx: n });
      app.setPage(E_PAGE.SAMPLE_CFG);
    },
    // a recordings folder on the Media page: [name, bytes, when]
    recordings(list) {
      app.pageMedia.dir = () => {};   // the server's own, empty folder
      app.setPage(E_PAGE.MEDIA);
      Data.put('player.path', 'sd:\\DLZ_Creator_XS_Recordings');
      const show = app.pageMedia.list;
      show.setItems(DLZMOD_mediaKeep(show, { list: list.map((r) => r[0]), dlzmodInfo: Object.fromEntries(list.map((r) => [r[0], r.slice(1)])) }));
    },
    // steady levels on every meter, through each channel's fader and mute as the mixer computes them
    levels(more = 1) {
      const input = [0.78, 0.7, 0.74, 0.66, 0.62, 0.7, 0.58, 0.64];
      const bytes = (list) => btoa(String.fromCharCode(...list.map((v) => Math.round(254 * Math.max(0, Math.min(1, v))))));
      const post = (strip, level) => {
        if (!strip || !strip.getValue) return level;
        const mix = strip.getValue('mix');
        return strip.getValue('mute') ? 0 : modVuByDb(level, typeof mix === 'number' ? VtoMix(mix) : 0);
      };
      const message = {};
      for (const type of VU_CH_TYPES) {
        const { stereo, amount, strips } = VU_STRUCT[type], sides = stereo ? 2 : 1;
        const gain = Array.from({ length: amount * sides }, (_, i) => input[((i / sides | 0) + type.charCodeAt(0)) % 8] * more - 0.02 * (i % sides));
        message[type + '.gain'] = bytes(gain);
        message[type + '.pre'] = bytes(gain);
        message[type + '.post'] = bytes(gain.map((v, i) => post(strips && strips[i / sides | 0], v)));
      }
      // a voice, for the sound behind the EQ curve
      message['dlzmod.rta'] = bytes([30, 34, 42, 55, 66, 72, 74, 71, 66, 63, 64, 60, 55, 52, 50, 46, 44, 40, 34, 26].map((v) => v / 100));
      clearInterval(this.sending);
      this.sending = setInterval(() => parseVuData(message), 50);
    },
    // the popup on top; the visible widget with this text on it or for this key; what a step may name: that text or
    // key, a widget or [x, y, w, h]
    popup: () => app.mWidgets[app.mWidgets.length - 1],
    find(text, from = app.mWidgets.length ? MANUAL.popup() : app) {
      for (const w of (from.widgets || []).slice().reverse()) {
        if (!w.visible) continue;
        const inside = MANUAL.find(text, w);
        if (inside || w.text === text || (w.regKeys || []).includes(text)) return inside || w;
      }
      return null;
    },
    rect(what, margin = 0) {
      const w = typeof what === 'string' ? MANUAL.find(what) : what;
      if (!w) throw new Error('not on this page: ' + what);
      const [x, y, width, height] = Array.isArray(w) ? w : [w.globalX(), w.globalY(), w.w, w.h];
      return { x: x - margin, y: y - margin, w: width + 2 * margin, h: height + 2 * margin };
    },
    // an outline around it, the same on every picture, with a number when the text counts them
    marks: [],
    mark(what, number = 0, margin = 5) {
      this.marks.push([this.rect(what, margin), number]);
    },
    // of a panel, popup or strip only these rows: from and to in UI pixels from its top
    rows(what, from, to) {
      const { x, y, w } = this.rect(what);
      return [x, y + from, w, to - from];
    },
    // the picture is only this part, from the first to the last of them
    area: null,
    cut(...parts) {
      const r = parts.map((p) => this.rect(p)), x = Math.min(...r.map((a) => a.x)), y = Math.min(...r.map((a) => a.y));
      this.area = { x, y, w: Math.max(...r.map((a) => a.x + a.w)) - x, h: Math.max(...r.map((a) => a.y + a.h)) - y };
    },
    end() {
      const page = document.getElementById('app').getBoundingClientRect(), sx = page.width / 1024, sy = page.height / 600;
      const layer = document.createElement('div');
      layer.style.cssText = 'position:fixed;left:0;top:0;z-index:99;pointer-events:none';
      for (const [r, number] of this.marks) {
        const box = document.createElement('div'), x = page.left + r.x * sx, y = page.top + r.y * sy;
        box.style.cssText = `position:absolute;box-sizing:border-box;left:${x}px;top:${y}px;width:${r.w * sx}px;height:${r.h * sy}px;` +
          'border:4px solid #ffd400;border-radius:10px;box-shadow:0 0 0 2px #000,inset 0 0 0 2px #000';
        if (number) {
          const dot = document.createElement('div');
          dot.textContent = number;
          dot.style.cssText = 'position:absolute;z-index:1;right:-14px;bottom:-14px;width:28px;height:28px;border-radius:50%;background:#ffd400;' +
            'color:#000;font:bold 18px/28px Arial;text-align:center;box-shadow:0 0 0 2px #000';
          box.append(dot);
        }
        layer.append(box);
      }
      document.body.append(layer);
      return JSON.stringify(this.area);
    },
  };
}})()`;

// the state every picture starts from, saved in the sandbox once
const BASE = {
  'settings.didSetup': 1, 'settings.didTour': 1, 'settings.lang': 'en', 'settings.layout': 'pro',
  'i.0.mix': 0.715, 'i.1.mix': 0.68, 'i.2.mix': 0.64, 'i.3.mix': 0.6, 'p.0.mix': 0.6, 'p.1.mix': 0.55, 'p.2.mix': 0.5,
  's.mix': 0.6, 'v.0.mix': 0.5, 'v.1.mix': 0.45, 'm.mix': 0.715, 'a.0.mix': 0.6, 'a.1.mix': 0.5, 'a.2.mix': 0.5, 'a.3.mix': 0.45,
};

// Rule: a picture shows only what the mod adds or changes (its cards, popups, switches, rows and marks), with just enough
// around it to recognize the place. Never a whole page of Mackie's, a picture with only Mackie's own things on it, a logo,
// artwork or the name of one of Mackie's sound files: then there is no picture, and the text names the way there

// Rule: a picture shows only what the mod adds or changes (its cards, popups, switches, rows and marks), with just enough
// around it to recognize the place. Never a whole page of Mackie's, a picture with only Mackie's own things on it, a logo,
// artwork or the name of one of Mackie's sound files: then there is no picture, and the text names the way there

// steps more than one picture has
const NETWORK = 'MANUAL.settings(DLZMOD_TAB.NETWORK)', MODDED = 'MANUAL.settings(DLZMOD_TAB.MODDED)';
const DISPLAY = 'MANUAL.settings(DLZMOD_TAB.DISPLAY)', SYSTEM = 'MANUAL.settings(0)';
const POPUP = 'MANUAL.cut(MANUAL.popup())';
const OVERVIEW = ['app.setPage(E_PAGE.OVERVIEW)', 'MANUAL.levels()', 1500];
const NAMES = "MANUAL.put({ 'i.0.name': 'Anna', 'i.1.name': 'Ben', 'p.0.name': 'Music', 'p.1.name': 'Phone', 's.name': 'Pads' })";
const RECORDINGS = `MANUAL.recordings(${JSON.stringify([
  ['REC_0009_otter_2027-03-18_1405.wav', 412e6, '18 Mar 14:05'], ['REC_0008_heron_2027-03-17_2010.wav', 1.24e9, '17 Mar 20:10'],
  ['REC_0007_badger_2027-03-15_0952.wav', 688e6, '15 Mar 09:52'], ['REC_0006_penguin.wav', 95.4e6, '12 Mar 16:31'],
  ['REC_0005_lynx.wav', 1.05e9, '11 Mar 19:02']])})`;
const DEVICES = `Object.assign(DLZMOD_devicesUi, { list: ${JSON.stringify([
  { id: 'b', name: 'Studio laptop', kind: 'Windows computer', when: '18 Mar, 10:07', by: "Anna's iPhone", may: false, connected: false, paired: 0 },
  { id: 'a', name: "Anna's iPhone", kind: 'iPhone', when: '14 Mar, 13:52', by: '', may: true, connected: true, paired: 1 }])} })`;
const DUCKING = "MANUAL.pad(5, { mode: 1, 'ctrl.mode': 'ducking', name: 'Ducking' })";
const UPDATE = "{ sum: 'x', version: MANUAL.version(1), size: 21e6 }";

const SCREENS = [
  // the start page
  { name: 'settings-tabs', steps: [NETWORK, 'MANUAL.cut([435, 93, 452, 45])'] },

  // Network and Time
  { name: 'clock', steps: [NETWORK, 'MANUAL.cut(MANUAL.mod().network.clock)'] },
  { name: 'time-zone', steps: [NETWORK, 'DLZMOD_zonePicker()', POPUP] },
  { name: 'set-clock', steps: [NETWORK, "MANUAL.time({ clock: '' })", 'DLZMOD_clockPicker()', POPUP] },
  { name: 'web-browser', steps: [NETWORK, 'MANUAL.mark(MANUAL.mod().network.pair.on, 1)', 'MANUAL.mark(MANUAL.mod().network.pair.pairDevice, 2)',
    'MANUAL.cut(MANUAL.mod().network.pair)'] },
  { name: 'pair-code', steps: [NETWORK, 'DLZMOD_pairCodePopup()', "MANUAL.net({ key: 'AN-EXAMPLE-THAT-DOES-NOT-WORK' })", POPUP] },
  { name: 'pair-pin', steps: [NETWORK, 'DLZMOD_pairCodePopup(true)', POPUP] },
  { name: 'paired-devices', steps: [NETWORK, DEVICES, 'DLZMOD_devicesPopup()', DEVICES, 'MANUAL.popup().update()', POPUP] },
  { name: 'paired-device', steps: [NETWORK, DEVICES, "DLZMOD_devicePopup('a')", POPUP] },
  { name: 'osc-switch', steps: [NETWORK, 'MANUAL.mark(MANUAL.mod().network.pair.oscOn, 1)', 'MANUAL.mark(MANUAL.mod().network.pair.osc, 2)',
    'MANUAL.cut(MANUAL.mod().network.pair)'] },
  { name: 'osc', steps: [NETWORK, "MANUAL.net({ osc: Object.assign({}, MANUAL.NET.osc, { asking: ['192.168.1.61'] }) })", 'DLZMOD_oscPopup()',
    'MANUAL.mark([DLZMOD_oscUi.popup.globalX() + 16, DLZMOD_oscUi.popup.globalY() + 130, 392, 60], 1, 0)',
    'MANUAL.mark([DLZMOD_oscUi.popup.globalX() + 428, DLZMOD_oscUi.popup.globalY() + 98, 408, 36], 2, 3)', POPUP] },
  { name: 'wifi', steps: [NETWORK, 'MANUAL.mark(MANUAL.mod().network.wifi.networks)', 'MANUAL.cut(MANUAL.mod().network.wifi)'] },
  { name: 'wifi-networks', steps: [NETWORK, 'DLZMOD_wifiList()', 800, `DLZMOD_wifiUi.popup.setList({ networks: ${JSON.stringify([
    { ssid: 'Studio', signal: 82, security: 'psk', active: true, known: true }, { ssid: 'Upstairs', signal: 64, security: 'psk', known: true },
    { ssid: 'Guests', signal: 58, security: 'open' }, { ssid: 'Neighbors', signal: 31, security: 'psk' }])} })`, POPUP] },
  { name: 'mixer-name', steps: [NETWORK, 'MANUAL.mark(MANUAL.mod().network.wifi.rename)', 'MANUAL.cut(MANUAL.mod().network.wifi)'] },
  { name: 'bluetooth-name', steps: ['MANUAL.settings(1)', 'MANUAL.bluetooth()', "MANUAL.put({ 'settings.bt.enabled': 1, btStatus: 1 })", 'app.pageSettings.bt.onoff.update()', 500, 'MANUAL.mark(app.pageSettings.bt.dlzmodRename)', 'MANUAL.cut(MANUAL.rows(app.pageSettings.bt, 262, 380))'] },

  // Recordings and Pads
  { name: 'recording-date', steps: ["MANUAL.put({ 'dlzmod.recDate': 1 })", 'MANUAL.settings(2)', "MANUAL.mark('dlzmod.recDate')", 'MANUAL.cut(MANUAL.rows(app.pageSettings.rec2, 280, 388))'] },
  { name: 'recordings', steps: [RECORDINGS, 'MANUAL.cut([24, 172, 880, 214])'] },
  { name: 'download', page: 'browser', steps: [RECORDINGS, "MANUAL.mark('\\uf019')", 'MANUAL.cut([690, 96, 222, 125])'] },
  { name: 'download-which', page: 'browser', steps: [RECORDINGS, 'app.pageMedia.list.selected = () => "REC_0008_heron_2027-03-17_2010.wav"',
    `window.fetch = async () => ({ ok: true, json: async () => ({ media: [{ medium: 'sd', files: [['REC_0009_otter_2027-03-18_1405.wav', 412e6],
      ['REC_0008_heron_2027-03-17_2010.wav', 1.24e9], ['REC_0007_badger_2027-03-15_0952.wav', 688e6]]
      .map(([name, size]) => ({ dir: 'DLZ_Creator_XS_Recordings', name, size })) }] }) })`, 'DLZMOD_download(app.pageMedia)', POPUP] },
  { name: 'ducking', steps: [DUCKING, 'MANUAL.cut([356, 262, 568, 316])'] },
  { name: 'ducking-full', model: 'full', steps: [DUCKING, 'MANUAL.cut([356, 262, 568, 316])'] },
  { name: 'fade', steps: ["MANUAL.pad(4, { mode: 1, 'ctrl.mode': 'fade', 'ctrl.hold': 0, 'ctrl.fade.out': 0.5, 'ctrl.fade.in': 0.3, name: 'Fade' })", 400, 'MANUAL.cut([938, 30, 86, 286])'] },
  { name: 'sleep-pad', steps: ["MANUAL.pad(5, { mode: 1, 'ctrl.mode': 'sleep', name: 'Sleep' })", 'MANUAL.cut([848, 152, 86, 108])'] },
  { name: 'pad-colors', steps: ['MANUAL.pad(5, { color: 11 })', 'app.pagePadEdit.bColor.onPress()',
    'MANUAL.mark([MANUAL.popup().bclrs[10].globalX(), MANUAL.popup().bclrs[10].globalY(), 170, 50])', 'MANUAL.cut([MANUAL.popup().bclrs[8].globalX() - 6, MANUAL.popup().globalY(), 310, MANUAL.popup().h])'] },

  // Channels and Sound
  { name: 'source', steps: ["MANUAL.channel('p.0.', E_PAGE.SETUP)", "MANUAL.mark('Line In 3/4')", 'MANUAL.cut([340, 160, 270, 92])'] },
  { name: 'pads-source', steps: ["MANUAL.put({ 's.dlzmodSrc': 4 })", "MANUAL.channel('s.', E_PAGE.SETUP)", 'MANUAL.mark(app.pageSetup.player.dlzmodSrc, 1, 1)',
    'MANUAL.mark(app.pageSetup.player.dlzmodPads, 2, 1)', 'MANUAL.cut([334, 160, 270, 312])'] },
  { name: 'pads-mute', steps: [...OVERVIEW, "SELECT(allStrips.find((s) => s.prefix === 's.'))", 500, "MANUAL.mark(allStrips.find((s) => s.prefix === 's.').bMute)",
    "MANUAL.cut(MANUAL.rows(allStrips.find((s) => s.prefix === 's.'), 300, 508))"] },
  { name: 'link-switch', steps: ["MANUAL.put({ 'dlzmod.link.0': 1 })", "MANUAL.channel('i.0.', E_PAGE.SETUP)", 'MANUAL.mark(app.pageSetup.input.dlzmodLink)', 'MANUAL.cut([340, 178, 270, 120])'] },
  { name: 'link', steps: ["MANUAL.put({ 'dlzmod.link.0': 1, 'i.1.mix': 0.715 })", ...OVERVIEW, 'MANUAL.cut([0, 322, 218, 278])'] },
  { name: 'limiter', steps: ["MANUAL.put({ 'dlzmod.lim.bypass': 0 })", "MANUAL.channel('m.', E_PAGE.DS)", 'MANUAL.cut([4, 148, 198, 356])'] },
  { name: 'gate', steps: ["MANUAL.put({ 'm.gate.bypass': 0 })", "MANUAL.channel('m.', E_PAGE.GATE)", 'MANUAL.cut([4, 148, 198, 128])'] },
  // (the last redraw: the moving curve stops up to a pixel before its end)
  { name: 'eq', steps: ["MANUAL.put({ 'dlzmod.spectrum': 1 })", "MANUAL.channel('i.0.', E_PAGE.EQ)", 'MANUAL.levels()', 2500, 'DLZMOD_rtaState.page.eq.update()', 'MANUAL.cut([530, 152, 392, 350])'] },
  { name: 'icons', steps: ["MANUAL.channel('i.0.', E_PAGE.SETUP)", "new PopupIconColor(app, { strip: SELECTED(), prefix: 'i.0.' })", "MANUAL.mark('More')", 'MANUAL.cut(MANUAL.rows(MANUAL.popup(), 122, 262))'] },
  { name: 'icon-search', steps: ["MANUAL.channel('i.0.', E_PAGE.SETUP)", "$NET.cmd('DLZMOD_ICONS', {})", "DLZMOD_iconSearch('i.0.', 'music')", 1500, POPUP] },
  { name: 'headphone-usb', steps: ['app.pageAux.setAux(0)', 'app.setPage(E_PAGE.AUX)', 'MANUAL.cut([800, 395, 138, 112])'] },
  { name: 'headphone-usb-list', steps: ['app.pageAux.setAux(0)', 'app.setPage(E_PAGE.AUX)', 'DLZMOD_hpUsbPopup(0)', POPUP] },
  { name: 'headphone-solo', steps: ['app.pageAux.setAux(0)', 'app.setPage(E_PAGE.AUX)', 'MANUAL.cut([800, 346, 138, 54])'] },

  // Screen and Knobs or Faders
  { name: 'meters', steps: ["MANUAL.put({ 'dlzmod.meterMode': 1 })", DISPLAY, 'MANUAL.cut(MANUAL.mod().display.meters)'] },
  { name: 'meters-overview', steps: ["MANUAL.put({ 'dlzmod.meterMode': 1, 'dlzmod.meterMarks': 1 })", 'DLZMOD_applyMeterMarks()', ...OVERVIEW, 'MANUAL.levels(1.35)', 800, 'MANUAL.cut([544, 92, 328, 420])'] },
  { name: 'colors', steps: [DISPLAY, 'MANUAL.cut(MANUAL.mod().display.colours)'] },
  { name: 'colors-overview', steps: ["MANUAL.put({ 'dlzmod.theme': 1, 'dlzmod.faderColor': 6 })", ...OVERVIEW, 'MANUAL.cut([0, 92, 327, 508])'] },
  { name: 'hide-header', steps: ["MANUAL.put({ 'dlzmod.hideHeader': 1 })", DISPLAY, 'MANUAL.cut(MANUAL.rows(MANUAL.mod().display.meters, 352, 424))'] },
  { name: 'knobs', steps: ['MANUAL.settings(DLZMOD_TAB.CONTROLS)', 'MANUAL.cut([14, 160, 896, 416])'] },
  { name: 'faders', model: 'full', steps: ['MANUAL.settings(DLZMOD_TAB.CONTROLS)', 'MANUAL.cut([14, 160, 896, 416])'] },
  { name: 'knob-channels', steps: [NAMES, 'MANUAL.settings(DLZMOD_TAB.CONTROLS)', 'DLZMOD_ctlPicker(4)', POPUP] },
  { name: 'sleep', steps: [SYSTEM, 'MANUAL.mark(app.pageSettings.bright.dlzmodSleep, 1, 1)', 'MANUAL.mark(app.pageSettings.bright.dlzmodSleepNow, 2, 1)', 'MANUAL.cut(MANUAL.rows(app.pageSettings.bright, 276, 386))'] },
  { name: 'button-brightness', steps: [SYSTEM, "MANUAL.put({ 'dlzmod.button': 0.3 })", 'MANUAL.cut(MANUAL.rows(app.pageSettings.bright, 210, 280))'] },

  // Updates and Advanced
  { name: 'updates', steps: [MODDED, "MANUAL.release({ state: 'newer', version: MANUAL.version(1), size: 21e6, notes: '' })", 'MANUAL.mark(MANUAL.mod().about.next, 1)',
    'MANUAL.mark(MANUAL.mod().about.back, 2)', 'MANUAL.cut(MANUAL.mod().about.left)'] },
  { name: 'update-install', steps: [MODDED, `DLZMOD_askUpdate(${UPDATE})`, POPUP] },
  { name: 'update-restart', steps: [MODDED, `DLZMOD_askRestart(${UPDATE})`, POPUP] },
  { name: 'settings-file', steps: [MODDED, 'MANUAL.mark(MANUAL.mod().about.svSettings, 1)', 'MANUAL.mark(MANUAL.mod().about.openSettings, 2)', 'MANUAL.cut(MANUAL.mod().about.right)'] },
  { name: 'settings-save', steps: [MODDED, 'MANUAL.put({ sd: 1, usb: 1 })', 'DLZMOD_askSaveSettings()', POPUP] },
  { name: 'logs', steps: [MODDED, 'DLZMOD_supportPopup()', 500, 'MANUAL.backup()', "MANUAL.mark('Save Logs', 1)",
    'MANUAL.mark([MANUAL.popup().globalX() + 664, MANUAL.popup().globalY() + 157, 72, 46], 2)', POPUP] },
  { name: 'backup', steps: [MODDED, 'DLZMOD_supportPopup()', 500, 'MANUAL.backup()', 'MANUAL.mark(MANUAL.popup().bk)', POPUP] },
  { name: 'ssh', steps: [MODDED, 'MANUAL.net({ ssh: true })', 'DLZMOD_sshPopup()', POPUP] },
];

module.exports = { IMAGE, EXT, BASE, FIXED, SCREENS };
