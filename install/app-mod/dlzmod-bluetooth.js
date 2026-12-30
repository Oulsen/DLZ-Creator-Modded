// Settings, Bluetooth / Disk: the boot card's note and the Bluetooth name.

// Settings → Bluetooth / Disk: the only SD slot holds the boot card, so its Format button is hidden
// (server.js refuses FORMAT_SD too) and this note sits where the button was (centre 54 px above
// the panel's bottom edge).
function DLZMOD_paintSdNote(t, panel) {
  let cx = panel.w / 2 | 0, y = panel.h - 54;
  t.drawText(DLZMOD_tabLabel(), cx, y - 11,
    { color: DLZMOD_accent(), font: Font.font(600, "13pt"), align: "center", valign: "middle" });
  t.drawText("runs from this card", cx, y + 12, DLZMOD_note({ align: "center" }));
}

// The Bluetooth name, on Mackie's Bluetooth panel (Settings, Bluetooth / Disk; patch.py): the
// name phones see, between the status and the buttons, and Rename... on the left half of the
// buttons' row (Unpair... keeps the right half). The state is the server's (dlzmod-server.js,
// DLZMOD_btState: {name, stock, max, pending, asked, last, remote}), asked when Settings shows on its
// Bluetooth / Disk tab and when that tab is picked; {} until it answers. A rename goes to Bluetooth
// at the next start, once Bluetooth is on.
// state: the server's answer (null: none yet); panel: Mackie's Bluetooth panel, which shows it
var DLZMOD_btNameUi = { state: null, panel: null };

function DLZMOD_btNameState() {
  return DLZMOD_btNameUi.state || {};
}

function DLZMOD_setBtName(s) {
  DLZMOD_btNameUi.state = s && typeof s === "object" ? s : {};
  const p = DLZMOD_btNameUi.panel;
  if (p && p.globalVisible()) p.update();
}

function DLZMOD_btNameAsk() {
  $NET.cmd("DLZMOD_BT_NAME", {});
}

// renamed on another screen or browser: asked again where the panel shows it. Elsewhere, under the open keyboard too,
// it is asked when the panel shows again
function DLZMOD_btNameChanged() {
  const p = DLZMOD_btNameUi.panel;
  if (p && p.globalVisible()) DLZMOD_btNameAsk();
}

// in the panel's constructor; bottom: the buttons' distance from the panel's bottom (Unpair's)
function DLZMOD_btNameRow(panel, bottom) {
  DLZMOD_btNameUi.panel = panel;
  panel.dlzmodRename = new E1Button(panel, {
    anchors: [30, null, null, bottom], size: [105, 50], text: "Rename...",
    onPress: () => DLZMOD_askBtName(),
    getState: function () {
      const s = DLZMOD_btNameState();
      this.enabled = !!s.stock && !s.remote;
    },
  });
}

// the row: "Name" where Mackie writes "Enabled", the name on the right, a note under it while the
// name waits for the next start (or this start's faderlink could not take it), the mod's mark
function DLZMOD_btNamePaint(t, panel) {
  const s = DLZMOD_btNameState(), b = panel.dlzmodRename;
  if (!b) return;
  const x = (panel.w / 2 | 0) - 111, y = b.geomTop() - 32, font = Font.font(500, "14pt");
  DLZMOD_stockMark(t, { geomCenterY: () => y });
  t.drawText("Name", x, y, { color: Color.white, font: font, align: "left", valign: "middle" });
  t.drawText(s.stock ? s.name || s.stock : "…", panel.w - x, y,
    { color: "#999999", font: font, align: "right", valign: "middle", max: panel.w - 2 * x - 60 });
  const [note, color] = DLZMOD_btNameNote(s);
  if (note) t.drawText(note, panel.w / 2 | 0, y + 19, { color: color, font: Font.font(500, "11pt"), align: "center",
    valign: "middle", max: panel.w - 8 });
}

// [text, colour] under the name, or ["", null]: a rename that waits while faderlink's start script
// did not run in this boot first (its drop-in came with this start's update step: one more start),
// then a rename made after this start (also after a refusal), then this start's refusal, then a name
// the module gets once Bluetooth is on
function DLZMOD_btNameNote(s) {
  if (s.again) return ["Restart once more to set the name", DLZMOD_yellow()];
  if (s.asked) return [s.name ? "Phones see it from the next start" : "Original name from the next start", DLZMOD_yellow()];
  if (s.last === "refused") return ["Not given to Bluetooth at this start", Color.red2];
  if (s.pending) return [s.name ? "Phones see it once Bluetooth is on" : "Original name once Bluetooth is on", DLZMOD_yellow()];
  return ["", null];
}

// Rename...: Mackie's keyboard with the name in it, as long as the stock name at most (the frame
// in faderlink has no room for more); empty = the original name. The server checks it again
function DLZMOD_askBtName() {
  const s = DLZMOD_btNameState();
  if (!s.stock || s.remote) return DLZMOD_btNameAsk();
  DLZMOD_askPassword("Bluetooth name (empty: the original name)", (v) => {
    $NET.cmd("DLZMOD_BT_NAME_SET", { name: typeof v === "string" ? v.trim() : "" });
  }, s.max, s.name || s.stock);
}

// a rename's answer, in the style of Mackie's popups; the server's state follows
function DLZMOD_btNameResult(r) {
  if (!r) return;
  showMessage(r.text, { title: "Bluetooth Name", textColor: r.ok ? Color.green : Color.red2,
    font: Font.font(500, "17pt"), textDY: 32 });
  DLZMOD_btNameAsk();
}

