// Tests for Keep On After a Restart and Download Logs (dlzmod-network.js).
const assert = require("assert");
const { test, reset, settings, onScreen, ui, ctx, plain, tick, hrefs } = require("./harness");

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
test("Download Logs, in a browser: busy, no logs and no answer each get a message, else the .tar downloads", async () => {
  reset();
  ctx.EXTERNAL = true;
  try {
    for (const [status, text] of [[503, /busy with a recording/], [404, /No logs/], [0, /did not answer/]]) {
      ui.popups.length = 0;
      ui.links.length = 0;
      ctx.fetch = (url, opts) => (ui.fetches.push({ url, opts: plain(opts) }),
        status ? Promise.resolve({ ok: false, status }) : Promise.reject(new Error("offline")));
      ctx.DLZMOD_downloadLogs();
      await tick(20);
      assert.deepStrictEqual(ui.fetches.at(-1), { url: "/dlzmod-logs.tar", opts: { method: "HEAD", cache: "no-store" } });
      assert.match(ui.popups.at(-1).text, text, String(status));
      assert.deepStrictEqual(hrefs(), [], "nothing downloaded");
    }
    ctx.fetch = () => Promise.resolve({ ok: true, status: 200 });
    ctx.DLZMOD_downloadLogs();
    await tick(20);
    assert.deepStrictEqual(hrefs(), ["/dlzmod-logs.tar"]);
    assert.strictEqual(ui.toasts.at(-1), "Downloading the logs");
  } finally {
    ctx.EXTERNAL = false;
  }
});
