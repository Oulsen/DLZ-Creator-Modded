// This part: the USB pair of each headphone's computer send (a.N.dlzmodUsb, a pair's number: 0 = USB
// 3-4 .. 3 = 9-10; the headphone page's list, app-mod/dlzmod-audio.js; read by the audio graph,
// DLZMOD_hpUsbOut). The sends copy over what is there, so two headphones on one pair would lose one:
// every way a value comes in (a screen, a snapshot, a settings file, the saved state) ends with one
// pair per headphone. The defaults, headphone N on pair N, are in Mackie's defaults (patch.py).
// Functions only: DLZMOD_hpUsbStart runs before this script's own top-level lines have.

function DLZMOD_hpUsbKeys(lite) {
  return (lite ? [0, 1] : [0, 1, 2, 3]).map((hp) => `a.${hp}.dlzmodUsb`);
}

function DLZMOD_hpUsbOk(pair) {
  return Number.isInteger(pair) && pair >= 0 && pair <= 3;
}

// one pair for each of n headphones: from the lists in their order, a list's first headphone first,
// what is valid and still free; then its default, then any free one (n is at most the 4 pairs)
function DLZMOD_hpUsbFill(lists, n) {
  const out = new Array(n).fill(null);
  const free = (pair) => DLZMOD_hpUsbOk(pair) && !out.includes(pair);
  for (const list of [...lists, [0, 1, 2, 3]]) {
    for (let hp = 0; hp < n; hp++) if (out[hp] === null && free(list[hp])) out[hp] = list[hp];
  }
  for (let hp = 0; hp < n; hp++) if (out[hp] === null) out[hp] = [0, 1, 2, 3].find(free);
  return out;
}

// Called with every data message before stock's loop over its keys (as DLZMOD_linkMirror): a pair
// chosen for a headphone that another one has goes to that one in exchange, in the same message, so
// the state, dspserver and every screen see the swap at once. An invalid value leaves the headphone
// where it is. The sender does not get its own message back: what differs from it is sent separately
function DLZMOD_hpUsbSwap(msg, conn, get = globalThis.getDataKey, lite = globalThis.isDLZLite) {
  try {
    if (!msg || typeof msg !== "object") return;
    const keys = DLZMOD_hpUsbKeys(lite);
    if (!keys.some((k) => k in msg)) return;
    const pairs = DLZMOD_hpUsbFill([keys.map((k) => get(k))], keys.length);
    const sent = keys.map((k) => msg[k]);
    sent.forEach((pair, hp) => {
      if (!DLZMOD_hpUsbOk(pair)) return;
      const other = pairs.indexOf(pair);
      if (other >= 0) pairs[other] = pairs[hp];
      pairs[hp] = pair;
    });
    const back = {};
    keys.forEach((k, hp) => {
      if (!(k in msg) && pairs[hp] === get(k)) return;
      msg[k] = pairs[hp];
      if (sent[hp] !== pairs[hp]) back[k] = pairs[hp];
    });
    if (Object.keys(back).length) DLZMOD_linkBack(conn, back);
  } catch (e) {
    console.error("dlzmod: headphone USB channels:", e.message);
  }
}

// A snapshot or a settings file about to be loaded: with any of the keys its pairs come first and the
// headphones it leaves out keep theirs where free. Without them (from before the choice) nothing is
// added: the pairs suit the computer's software, so the owner's choice of now stays
function DLZMOD_hpUsbSnap(snap, get = globalThis.getDataKey, lite = globalThis.isDLZLite) {
  const keys = DLZMOD_hpUsbKeys(lite);
  if (!keys.some((k) => k in snap)) return;
  const pairs = DLZMOD_hpUsbFill([keys.map((k) => snap[k]), keys.map((k) => get(k))], keys.length);
  keys.forEach((k, hp) => (snap[k] = pairs[hp]));
}

// The state as stock's start has read it (srv_data.json over the defaults). Never throws: stock's start
// would answer that with factory settings
function DLZMOD_hpUsbStart(data, lite = globalThis.isDLZLite) {
  try {
    const keys = DLZMOD_hpUsbKeys(lite);
    const pairs = DLZMOD_hpUsbFill([keys.map((k) => data[k])], keys.length);
    keys.forEach((k, hp) => (data[k] = pairs[hp]));
  } catch (e) {
    console.error("dlzmod: headphone USB channels at the start:", e.message);
  }
}
