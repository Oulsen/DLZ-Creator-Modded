// Tests for the Modded tab's repaint on a new update status (dlzmod-updates.js).
const assert = require("assert");
const { test, reset, settings, settingsPage, ctx } = require("./harness");

test("update popups: a new status repaints the Modded tab only while it is on screen; the next step follows anyway", () => {
  reset();
  settings();
  const pg = settingsPage("about");
  ctx.app = { pageSettings: { dlzmod: pg } };
  try {
    let n = pg.about.updates;
    ctx.DLZMOD_setUpdateStatus({ installed: "v0.1.0" });
    assert.strictEqual(pg.about.updates, n + 1);
    pg.about.visible = false;
    n = pg.about.updates;
    ctx.DLZMOD_setUpdateStatus({ pending: { sum: "abc", version: "v0.2.0" }, local: true });
    assert.strictEqual(pg.about.updates, n, "not on screen: no repaint");
    assert.strictEqual(pg.about.next.text, "Install Update...", "the button is ready when the page comes back");
  } finally {
    ctx.app = undefined;
    ctx.DLZMOD_setUpdateStatus(null);
  }
});
