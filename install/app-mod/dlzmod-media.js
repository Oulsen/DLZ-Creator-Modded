// The Media page's download button, size and date in its list, and date and time in recording names.

// Recordings to a computer (dlzmod-server.js, DLZMOD_recHttp): a download button on the Media page,
// left of Sort, in the page's own button style (patch.py). Only in a browser (DLZMOD_external is known
// before the pages are built), and enabled in a recordings folder only (the server serves nothing
// else), like stock's Rename and Delete. The path label (520 wide around x 29) then ends left of it:
// Mackie shortens a longer path with " .. ".
function DLZMOD_mediaDownloadButton(page, style) {
  const external = DLZMOD_external();
  if (external && page.lPath) page.lPath.setSize(424, 40);
  return new E1Button(page, Object.assign({}, style, {
    // Font Awesome's "download" (in Mackie's font, not in its $FA list)
    anchors: [264, -214, null, null, true, true], text: "\uf019", visible: external, regKey: ["player.path"],
    getState: function () {
      this.enabled = !!DLZMOD_recFolder(page.getPath());
    },
    onPress: () => DLZMOD_download(page),
  }));
}

// Date and time in recording names (dlzmod-server.js, DLZMOD_recStamp), a switch on Settings,
// Recording / Routing, in the form of the panel's own rows: key, label, the reset button's value.
// Settings builds that panel before the mod's tabs, so the keys are added here already
function DLZMOD_recDateRow() {
  DLZMOD_initKeys();
  return ["dlzmod.recDate", "Date & Time in Name", 0];
}

// the panel's switch rows (stock: 64 px apart from 190, three of them): four, 52 apart from 178, the
// last ending 14 px above the panel's bottom (392)
function DLZMOD_recRowY(i) {
  return 178 + 52 * i;
}

// Size and date of each row in the Media page's list (dlzmod-server-media.js, DLZMOD_mediaInfo), on
// its right side: the size, then the date. An answer without them (the drives' own list) leaves the
// rows as stock draws them.
const DLZMOD_MEDIA_COLS = { date: 12, size: 148, room: 236 };   // px from the list's right side

function DLZMOD_mediaKeep(list, answer) {
  list.dlzmodInfo = answer.dlzmodInfo || {};
  return answer.list;
}

function DLZMOD_mediaRowInfo(list, name) {
  const info = list.dlzmodInfo;
  return info && Object.prototype.hasOwnProperty.call(info, name) ? info[name] : null;
}

// the row's name: stock's 48 characters, fewer when they would run into the size. Mackie's table of
// character widths has the 16 pt font, the list draws in 15 pt. Measuring leaves its font on the canvas,
// and the list sets its own only once for all rows: put back
function DLZMOD_mediaName(list, name) {
  if (!name) return name;
  const shorten = (n) => $F.shortenMid(name, n);
  if (!DLZMOD_mediaRowInfo(list, name)) return shorten(48);
  const room = (list.w - list.textOffsetX - DLZMOD_MEDIA_COLS.room) * 16 / 15;
  const font = app.ctx.font;
  const length = calcShortenedWidth(shorten, Font.font(500, "16pt"), room, 48);
  app.ctx.font = font;
  return shorten(Math.min(48, length));
}

function DLZMOD_mediaRow(list, t, i, y, selected) {
  const info = DLZMOD_mediaRowInfo(list, list.items[i]);
  if (!info) return;
  const font = t.font;
  const style = { color: selected ? Color.black : "#999999", font: Font.font(500, "13pt"), align: "right", valign: "middle" };
  const cy = y + list.itemHeight / 2 + 1 | 0;
  const right = list.w - list.scrollWidth - 2;
  t.drawText(DLZMOD_size(info[0]), right - DLZMOD_MEDIA_COLS.size, cy, style);
  if (info[1]) t.drawText(info[1], right - DLZMOD_MEDIA_COLS.date, cy, style);
  t.font = font;
}
