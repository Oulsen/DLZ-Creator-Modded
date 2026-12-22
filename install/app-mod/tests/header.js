// Tests for Hide header (dlzmod-header.js).
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { test, settings, ctx, plain, APP_DIR } = require("./harness");

// Header (Mod page, Display: Hide header)
const fakeApp = (nav = true) => {
  const a = { calls: [], navBar: { visible: nav }, topBar: { setVisible: (v) => a.calls.push(["topBar", v]) },
    updateGeometry: () => a.calls.push(["geometry"]), update: () => a.calls.push(["update"]) };
  return a;
};
test("header: hidden or shown at once, but not on full-screen pages; saved settings kept, the others stock", () => {
  settings({ "dlzmod.hideHeader": 1 });
  const a = fakeApp();
  ctx.app = a;
  try {
    ctx.DLZMOD_applyHeader();
    assert.deepStrictEqual(a.calls, [["topBar", false], ["geometry"], ["update"]]);
    a.calls.length = 0;
    ctx.Data.data["dlzmod.hideHeader"] = 0;
    ctx.DLZMOD_applyHeader();
    assert.deepStrictEqual(a.calls[0], ["topBar", true]);
    const full = fakeApp(false);
    ctx.app = full;
    ctx.DLZMOD_applyHeader();
    assert.deepStrictEqual(full.calls, [], "the assistant, the keyboard, ...: left alone");
  } finally {
    ctx.app = undefined;
  }
  ctx.DLZMOD_applyHeader();   // before the UI is built: nothing to do
  settings({ "dlzmod.hideHeader": 1 });
  ctx.DLZMOD_initKeys();
  assert.deepStrictEqual(ctx.Data.data, { "dlzmod.hideHeader": 1, "dlzmod.meterMode": 0, "dlzmod.preColor": 0,
    "dlzmod.preLevel": 0, "dlzmod.meterMarks": 0, "dlzmod.theme": 0, "dlzmod.bgColor": 0, "dlzmod.faderColor": 0,
    "dlzmod.recDate": 0, "dlzmod.spectrum": 0, "dlzmod.rta": 0, "dlzmod.updateAuto": 1, "dlzmod.updateSeen": "",
    "dlzmod.controls": "", "dlzmod.lim.bypass": 1, "dlzmod.lim.thresh": -1, "dlzmod.lim.release": 50, "dlzmod.lim.attack": 1,
    "dlzmod.lim.ratio": 20, "dlzmod.lim.knee": 0, "dlzmod.sleepAfter": 0, "dlzmod.sleep": 0, "dlzmod.button": 0.88,
    "dlzmod.link.0": 0, "dlzmod.link.1": 0, ...plain(ctx.DLZMOD_duckKeys()) });
  // install/apply-mod.sh reads DLZMOD_keys as JSON (set_mod_defaults): the same regex, the same parse
  const src = fs.readFileSync(path.join(APP_DIR, "dlzmod.js"), "utf8");
  const m = /function DLZMOD_keys\(\) \{\s*return (\{[^}]*\});/.exec(src);
  assert.ok(m, "apply-mod.sh finds DLZMOD_keys");
  assert.deepStrictEqual(JSON.parse(m[1]), plain(ctx.DLZMOD_keys()), "and reads it as plain JSON");
});
