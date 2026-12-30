// A recording that cannot start says why, in the header's message line (showToast, so the message bar
// shows it too while the header is hidden).

// The text for a refusal: why and medium as the server sends them (dlzmod-server-recrefused.js,
// DLZMOD_REC_REFUSED); "" for a reason it does not know
function DLZMOD_recRefusedText(why, medium) {
  if (why === "restarting") return "The mixer is restarting";   // (also for a snapshot or preset, not only a recording)
  if (why === "woken") return "Somebody just woke the mixer. Try again in a few seconds";   // (Sleep Now in a browser)
  const name = medium === "usb" ? "USB drive" : "SD card";
  const texts = {
    none: "no " + name,
    unsupported: name + " format not supported",
    full: "the " + name + " is full",
    protected: "the " + name + " is write-protected",
    failed: "the " + name + " cannot be written to",
    name: "no free file name",
  };
  return Object.prototype.hasOwnProperty.call(texts, why) ? "Not recording: " + texts[why] : "";
}

// the server's message, on the mixer's own screen and in browsers alike. 5 s: it comes right after a
// press, and the text is longer than Mackie's "Saved: ..."
function DLZMOD_showRecRefused(n) {
  const text = n && DLZMOD_recRefusedText(n.why, n.medium);
  if (text) showToast(text, { color: Color.red, time: 5000 });
}

// A press on the record button that Mackie's own screen answers with nothing: the button is greyed
// out for a medium that is not supported and while the card is full, and sends nothing then (patched
// into its release)
function DLZMOD_recButtonRefused() {
  const usb = IS_DEST_USB();
  DLZMOD_showRecRefused({ why: (usb ? IS_USB_BAD() : IS_SD_BAD()) ? "unsupported" : "full", medium: usb ? "usb" : "sd" });
}
