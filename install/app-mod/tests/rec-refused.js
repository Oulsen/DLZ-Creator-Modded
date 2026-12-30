// Tests for dlzmod-recrefused.js: a recording that cannot start says why
const assert = require("assert");
const { ctx, test, plain } = require("./harness");

// showToast's options are not kept by the harness's stand-in; Color and the stock helpers are set
// per test and removed again
const toastRig = (extra = {}) => {
  const toasts = [];
  const saved = { showToast: ctx.showToast, Color: ctx.Color };
  ctx.showToast = (text, opts) => toasts.push([text, opts]);
  ctx.Color = { red: "red" };
  Object.assign(ctx, extra);
  return {
    toasts,
    done() {
      Object.assign(ctx, saved);
      for (const k of Object.keys(extra)) delete ctx[k];
    },
  };
};

test("recording refused: every reason has its text, for the SD card and the USB drive", () => {
  const t = (why, medium) => ctx.DLZMOD_recRefusedText(why, medium);
  assert.strictEqual(t("none", "sd"), "Not recording: no SD card");
  assert.strictEqual(t("none", "usb"), "Not recording: no USB drive");
  assert.strictEqual(t("unsupported", "sd"), "Not recording: SD card format not supported");
  assert.strictEqual(t("full", "usb"), "Not recording: the USB drive is full");
  assert.strictEqual(t("protected", "sd"), "Not recording: the SD card is write-protected");
  assert.strictEqual(t("failed", "sd"), "Not recording: the SD card cannot be written to");
  assert.strictEqual(t("name", "sd"), "Not recording: no free file name");
  assert.strictEqual(t("restarting", ""), "The mixer is restarting");
  assert.strictEqual(t("woken", ""), "Somebody just woke the mixer. Try again in a few seconds");
  assert.strictEqual(t("toString", "sd"), "", "a reason from outside the list says nothing");
  assert.strictEqual(t(undefined, "sd"), "");
});
test("recording refused: the server's message shows in the header's message line for 5 s", () => {
  const rig = toastRig();
  try {
    ctx.DLZMOD_showRecRefused({ why: "protected", medium: "sd" });
    ctx.DLZMOD_showRecRefused({ why: "nonsense", medium: "sd" });
    ctx.DLZMOD_showRecRefused(null);
    assert.deepStrictEqual(plain(rig.toasts),
      [["Not recording: the SD card is write-protected", { color: "red", time: 5000 }]]);
  } finally {
    rig.done();
  }
});
test("recording refused: a press on the greyed-out record button names the format or the full card", () => {
  const press = (usb, bad) => {
    const rig = toastRig({ IS_DEST_USB: () => usb, IS_SD_BAD: () => !usb && bad, IS_USB_BAD: () => usb && bad });
    try {
      ctx.DLZMOD_recButtonRefused();
      return rig.toasts.map((x) => x[0]);
    } finally {
      rig.done();
    }
  };
  assert.deepStrictEqual(press(false, true), ["Not recording: SD card format not supported"]);
  assert.deepStrictEqual(press(true, true), ["Not recording: USB drive format not supported"]);
  assert.deepStrictEqual(press(false, false), ["Not recording: the SD card is full"]);
  assert.deepStrictEqual(press(true, false), ["Not recording: the USB drive is full"]);
});
