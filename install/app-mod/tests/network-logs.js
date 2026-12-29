// Tests for Keep On After a Restart, Diagnostic Logging, Download Logs (dlzmod-network.js).
const assert = require("assert");
const { test, reset, settings, settingsPage, onScreen, ui, ctx, plain, tick, hrefs } = require("./harness");

// Small ones
test("Network: Keep On After a Restart, on and off, behind the spinner", async () => {
  reset();
  settings();
  onScreen("about");
  try {
    for (const [press, on, text] of [["onToggleON", true, "Keeping Remote Login on…"], ["onToggleOFF", false, "Remote Login turns off at the next start…"]]) {
      ctx.DLZMOD_sshPopup();
      const popup = ui.windows.at(-1);
      popup.keepOn[press]();
      assert.ok(popup.closed, "the spinner takes the popup's place");
      await tick(2);
      assert.strictEqual(ui.progress.at(-1).text, text);
      assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "sshKeep", on }]);
      ctx.DLZMOD_netIdle();
    }
  } finally {
    ctx.DLZMOD_netIdle();
  }
});
// #302: Diagnostic Logging on the mixer's own screen, Download Logs in a browser
test("Diagnostic Logging: the button shows the server's state; the popup explains, then turns it on or off behind the spinner", () => {
  reset();
  settings();
  const pg = settingsPage("about");
  ctx.app = { pageSettings: { dlzmod: pg } };
  try {
    assert.strictEqual(pg.about.diag.visible, true, "on the mixer's own screen");
    assert.strictEqual(pg.about.logs.visible, false, "Download Logs: only in a browser");
    assert.strictEqual(pg.about.diag.text, "Diagnostic Logging…", "no status yet");
    pg.about.diag.onPress();
    assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "status" }], "no status: asks for it, no popup");
    assert.ok(!ui.popups.some((p) => p.kind === "popupConfirm"));
    for (const [diag, label, button, on] of [[false, "Diagnostic Logging: Off", "Turn On", true], [true, "Diagnostic Logging: On", "Turn Off", false]]) {
      ctx.DLZMOD_setNetState({ stick: false, ssh: false, sshKeep: false, diag });
      assert.strictEqual(pg.about.diag.text, label);
      ui.popups.length = 0;
      pg.about.diag.onPress();
      const p = ui.popups.at(-1);
      assert.strictEqual(p.kind, "popupConfirm");
      assert.strictEqual(p.opts.title, button + " Diagnostic Logging?");
      assert.strictEqual(p.opts.buttons[0].text, button);
      assert.match(p.text, on ? /off by itself after 7 days of use/ : /about 2 minutes after a start/);
      p.opts.func();
      assert.match(ui.progress.at(-1).text, on ? /on…$/ : /off…$/);
      assert.deepStrictEqual(ui.cmds.at(-1), ["DLZMOD_NET", { op: "diag", on }]);
      ctx.DLZMOD_netResult({ ok: true, text: "done", title: "Diagnostic Logging" });
      assert.strictEqual(ui.popups.at(-1).opts.title, "Diagnostic Logging", "the result under its own title");
    }
  } finally {
    ctx.DLZMOD_netIdle();
    ctx.app = undefined;
  }
});
test("Download Logs: a browser's button; busy, no logs and no answer each get a message, else the .tar downloads", async () => {
  reset();
  ctx.EXTERNAL = true;
  try {
    settings();
    const pg = settingsPage("about");
    assert.strictEqual(pg.about.logs.visible, true);
    assert.strictEqual(pg.about.diag.visible, false, "the switch: only on the mixer's own screen");
    for (const [status, text] of [[503, /busy with a recording/], [404, /No logs/], [0, /did not answer/]]) {
      ui.popups.length = 0;
      ui.links.length = 0;
      ctx.fetch = (url, opts) => (ui.fetches.push({ url, opts: plain(opts) }),
        status ? Promise.resolve({ ok: false, status }) : Promise.reject(new Error("offline")));
      pg.about.logs.onPress();
      await tick(20);
      assert.deepStrictEqual(ui.fetches.at(-1), { url: "/dlzmod-logs.tar", opts: { method: "HEAD", cache: "no-store" } });
      assert.match(ui.popups.at(-1).text, text, String(status));
      assert.deepStrictEqual(hrefs(), [], "nothing downloaded");
    }
    ctx.fetch = () => Promise.resolve({ ok: true, status: 200 });
    pg.about.logs.onPress();
    await tick(20);
    assert.deepStrictEqual(hrefs(), ["/dlzmod-logs.tar"]);
    assert.strictEqual(ui.toasts.at(-1), "Downloading the logs");
  } finally {
    ctx.EXTERNAL = false;
  }
});
