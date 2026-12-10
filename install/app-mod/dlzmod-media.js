// #26: recordings to a computer (dlzmod-server.js, DLZMOD_recHttp). A download button on the Media
// page, left of Sort (patch.py; style: the page's own button style), only in a browser
// (DLZMOD_external, known before the pages are built: never on the mixer's own screen), enabled in a
// recordings folder only (the server serves nothing else), like stock's Rename and Delete. The path
// label (520 wide around x 29) then ends left of it: Mackie shortens a longer path with " .. ".
// A selected recording downloads on its own; nothing (or a folder) selected asks to download all
// the folder's recordings
function DLZMOD_mediaDownloadButton(page, style) {
  const external = DLZMOD_external();
  if (external && page.lPath) page.lPath.setSize(424, 40);
  return new E1Button(page, Object.assign({}, style, {
    // Font Awesome's "download" (in Mackie's font, not in its $FA list)
    anchors: [264, -214, null, null, !0, !0], text: "\uf019", visible: external, regKey: ["player.path"],
    getState: function () {
      this.enabled = !!DLZMOD_recFolder(page.getPath());
    },
    onPress: () => DLZMOD_download(page),
  }));
}

// #14: date and time in recording names (dlzmod-server.js, DLZMOD_recStamp), a switch on Settings,
// Recording / Routing, in the form of the panel's own rows: key, label, the reset button's value.
// Settings builds that panel before the Mod page, so the keys are added here already
function DLZMOD_recDateRow() {
  DLZMOD_initKeys();
  return ["dlzmod.recDate", "Date & Time in Name", 0];
}

// the panel's switch rows (stock: 64 px apart from 190, three of them): four, 52 apart from 178, the
// last ending 14 px above the panel's bottom (392)
function DLZMOD_recRowY(i) {
  return 178 + 52 * i;
}

