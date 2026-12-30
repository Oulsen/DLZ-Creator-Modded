// Tests for dlzmod-server-release.js: Upload Update from a browser, Check for Updates, the download, the USB drive
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { HOST, recRes, ctx, tick, test, upMedia, ls, local, sendTo, remoteTo, plain, paired,
  longMounts, clockReset, clockRun, pairIn, gate, httpReq, pairOne, cookie } = require("./harness");
const { DLZMOD_pairSet: pairSet } = ctx;

// #114: a mod update sent from a computer (DLZMOD_updateUpload). The SD card's medium in a temp
// folder, its remount stubbed, the mount table a file listing it as a writable FAT medium; up: {root,
// state, mounts, remounts}
const SIG = Buffer.alloc(64, 7);
const PKG = Buffer.from("x".repeat(300));
// a request whose body comes in chunks; fail: an error after them (the computer went away); wait: ms
// before the end, or before the chunks in late
const upReq = (chunks, o = {}) => {
  const body = Buffer.concat(chunks.concat(o.late || []));
  const r = require("stream").Readable.from((async function* () {
    for (const c of chunks) yield c;
    if (o.wait) await new Promise((resolve) => setTimeout(resolve, o.wait));
    for (const c of o.late || []) yield c;
    if (o.fail) throw new Error("aborted");
  })(), { objectMode: false });
  return Object.assign(r, { socket: { remoteAddress: o.address || "192.168.1.50" }, path: o.path || "/dlzmod-update-upload",
    method: o.method || "POST", headers: Object.assign({ host: HOST, origin: "http://" + HOST,
      "x-dlzmod-name": "dlzmod-v0.2.0.tar", "content-length": String(o.len === undefined ? body.length : o.len) }, o.headers || {}) });
};
// the answer, or (status 0) none once the upload has stopped: a computer that went away gets none
const upCall = (up, req) => {
  const res = recRes();
  let next = false;
  ctx.DLZMOD_updateUpload(() => up.root, up.state, up.mounts)(req, res, () => (next = true));
  if (next) return "next";
  const idle = (async () => {
    do await tick(5); while (ctx.DLZMOD_updateWrite.running);
    await tick(50);
    return res;
  })();
  return Promise.race([res.done, idle]).then(async (r) => {
    // the handler's last step (running off, read-only later) runs just after the answer
    await tick(20);
    clearTimeout(ctx.DLZMOD_media().timer);
    return r;
  });
};
test("update upload: the names the drop-in update takes", () => {
  for (const n of ["dlzmod-v0.2.0.tar", "dlzmod-v0.2.0-dev+3.g1a2b3c.tar", "dlzmod-v10.0.1_rc1.tar"]) assert.ok(ctx.DLZMOD_uploadName(n), n);
  for (const n of ["dlzmod-v0.2.0 (1).tar", "dlzmod-v0.2.0.TAR", "DLZMOD-v0.2.0.tar", "dlzmod-.tar", "dlzmod-..tar",
    "dlzmod-a..b.tar", "dlzmod-../x.tar", "dlzmod-a/b.tar", "dlzmod-v0.2.0.tar.sig", "x.tar", "dlzmod-a\0.tar",
    "dlzmod-" + "a".repeat(82) + ".tar", ""]) {
    assert.ok(!ctx.DLZMOD_uploadName(n), JSON.stringify(n));
  }
});
test("update upload: each file synced again under its new name, the signature before the package is renamed", async () => {
  // FAT's rename writes the new entry with size 0 until the file's inode is written back: without
  // these syncs a power cut after the answer left a 0-byte package (tests/upload.sh, case D)
  const up = upMedia();
  const fsp = fs.promises;
  const { rename, open } = fsp;
  const steps = [];
  fsp.rename = async (a, b) => (steps.push("rename " + path.basename(b)), rename(a, b));
  fsp.open = async (f, flags, ...a) => {
    const fh = await open(f, flags, ...a);
    const sync = fh.sync.bind(fh);
    return Object.assign(fh, { sync: () => (steps.push("sync " + path.basename(f)), sync()) });
  };
  try {
    assert.strictEqual((await upCall(up, upReq([SIG, PKG]))).status, 200);
  } finally {
    Object.assign(fsp, { rename, open });
  }
  assert.deepStrictEqual(steps.slice(-4), ["rename dlzmod-v0.2.0.tar.sig", "sync dlzmod-v0.2.0.tar.sig",
    "rename dlzmod-v0.2.0.tar", "sync dlzmod-v0.2.0.tar"]);
  assert.deepStrictEqual(steps.slice(0, 2), ["sync .dlzmod-upload.tar.part", "sync .dlzmod-upload.sig.part"],
    "both temp files synced before anything is replaced");
});
test("update upload: both files in place, older update files replaced, other files and folders left alone", async () => {
  const up = upMedia();
  fs.mkdirSync(up.dir);
  for (const f of ["dlzmod-v0.1.0.tar", "dlzmod-v0.1.0.tar.sig", "dlzmod-v0.1.5.tar.sig", "readme.txt"]) fs.writeFileSync(path.join(up.dir, f), "old");
  fs.mkdirSync(path.join(up.dir, "previous"));
  fs.writeFileSync(path.join(up.dir, ".dlzmod-upload.tar.part"), "left by a power cut");
  // the 64-byte signature split over chunks
  const res = await upCall(up, upReq([SIG.subarray(0, 40), Buffer.concat([SIG.subarray(40), PKG.subarray(0, 100)]), PKG.subarray(100)]));
  assert.strictEqual(res.status, 200, res.body);
  assert.match(res.body, /^dlzmod-v0\.2\.0\.tar is on the mixer's card\.\nTap Install on the mixer's screen, then Restart Now\.$/);
  assert.deepStrictEqual(ls(up.dir), ["dlzmod-v0.2.0.tar", "dlzmod-v0.2.0.tar.sig", "previous", "readme.txt"]);
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.2.0.tar")).equals(PKG), "the package");
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.2.0.tar.sig")).equals(SIG), "its signature");
  assert.deepStrictEqual(up.remounts, [["/usr/bin/mount", "-o", "remount,rw", up.root]], "the medium writable first");
  assert.ok(!ctx.DLZMOD_updateWrite.running, "the next one may come");
  // the folder made when missing; the same name again replaces it
  const up2 = upMedia();
  assert.strictEqual((await upCall(up2, upReq([SIG, PKG]))).status, 200);
  assert.strictEqual((await upCall(up2, upReq([SIG, Buffer.from("new")]))).status, 200);
  assert.deepStrictEqual(ls(up2.dir), ["dlzmod-v0.2.0.tar", "dlzmod-v0.2.0.tar.sig"]);
  assert.strictEqual(fs.readFileSync(path.join(up2.dir, "dlzmod-v0.2.0.tar"), "utf8"), "new");
});
test("update upload: the medium must be in the mount table as a writable FAT or exFAT one", () => {
  const t = "/dev/mmcblk0p1 / ext4 rw 0 0\n/dev/mmcblk0p2 /tmp/mnt/mmcblk0p2 vfat rw,relatime 0 0\n" +
    "/dev/sda1 /tmp/mnt/my\\040stick vfat rw 0 0\n/dev/sdb1 /tmp/mnt/sdb1 vfat ro,relatime 0 0\ntmpfs /tmp tmpfs rw 0 0\n" +
    "/dev/sdc1 /tmp/mnt/sdc1 exfat rw,noatime 0 0\n/dev/sdd1 /tmp/mnt/sdd1 ntfs rw 0 0\n";
  assert.ok(ctx.DLZMOD_uploadMounted(t, "/tmp/mnt/mmcblk0p2"));
  assert.ok(ctx.DLZMOD_uploadMounted(t, "/tmp/mnt/sdc1"), "exFAT");
  assert.ok(ctx.DLZMOD_uploadMounted(t, "/tmp/mnt/my stick"), "octal escapes");
  for (const r of ["/tmp/mnt/sdb1", "/tmp/mnt/sdd1", "/tmp", "/", "/tmp/mnt/mmcblk0p", "/tmp/mnt/mmcblk0p2/", "/tmp/mnt/gone", ""]) {
    assert.ok(!ctx.DLZMOD_uploadMounted(t, r), r);
  }
});
test("update upload: refused before anything is written, with a text for the browser", async () => {
  const cases = [
    [{ method: "GET" }, 405, /^$/], [{ method: "PUT" }, 405, /^$/],
    [{ headers: { origin: "http://evil.example" } }, 403, /^Only from the mixer's own page/],
    [{ headers: { "x-dlzmod-name": "dlzmod-v0.2.0 (1).tar" } }, 400, /not a mod update/],
    [{ headers: { "x-dlzmod-name": undefined } }, 400, /not a mod update/],
    [{ len: "" }, 411, /^$/], [{ len: "12abc" }, 411, /^$/], [{ len: "-5" }, 411, /^$/],
    [{ len: 64 }, 413, /too big/], [{ len: 64 + 64 * 1024 * 1024 + 1 }, 413, /too big/],
  ];
  for (const [o, status, text] of cases) {
    const up = upMedia();
    const req = upReq([SIG, PKG], o);
    const res = await upCall(up, req);
    assert.strictEqual(res.status, status, JSON.stringify(o));
    assert.match(res.body, text, JSON.stringify(o));
    assert.strictEqual(res.headers.Connection, "close", "not an upload of the page's: the connection ends");
    assert.deepStrictEqual(up.remounts, [], "the medium not touched: " + JSON.stringify(o));
    assert.deepStrictEqual(ls(up.root), []);
  }
  // a well-formed upload refused: answered once its body has come in (a browser still sending when
  // the connection closes shows a network error), the connection kept
  const drained = (res, req, what) => {
    assert.strictEqual(res.headers.Connection, undefined, what + ": the connection kept");
    assert.ok(req.readableEnded && !req.errored, what + ": the body read to its end first");
  };
  const up = upMedia();
  ctx.getDataKey = (k) => (k === "hw_rec" ? 1 : undefined);
  const recReq = upReq([SIG], { wait: 50, late: [PKG] });
  const rec = await upCall(up, recReq);
  assert.match(rec.body, /busy with a recording/);
  drained(rec, recReq, "recording");
  ctx.getDataKey = () => undefined;
  fs.writeFileSync(path.join(up.state, "inprogress"), "abc\n");
  const inReq = upReq([SIG, PKG]);
  const r = await upCall(up, inReq);
  assert.strictEqual(r.status, 409);
  assert.match(r.body, /last update did not finish/);
  drained(r, inReq, "unfinished try");
  fs.writeFileSync(path.join(up.state, "inprogress"), "");
  ctx.DLZMOD_updateWrite.running = true;
  try {
    const busyReq = upReq([SIG, PKG]);
    const busy = await Promise.race([new Promise((resolve) => {
      const res = recRes();
      ctx.DLZMOD_updateUpload(() => up.root, up.state, up.mounts)(busyReq, res, () => {});
      res.done.then(resolve);
    }), tick(2000)]);
    assert.match(busy.body, /Another update is being sent/);
    drained(busy, busyReq, "another upload");
  } finally {
    ctx.DLZMOD_updateWrite.running = false;
  }
  const noneReq = upReq([SIG, PKG]);
  const none = await upCall(Object.assign(upMedia(), { root: "-" }), noneReq);
  assert.strictEqual(none.status, 503);
  drained(none, noneReq, "no SD medium");
  // a medium not (or not writable) in the mount table: refused after the remount, nothing written
  for (const table of ["", "/dev/mmcblk0p2 " + up.root.replace(/ /g, "\\040") + " vfat ro,relatime 0 0\n"]) {
    const gone = upMedia();
    fs.writeFileSync(gone.mounts, table);
    const g = await upCall(gone, upReq([SIG, PKG]));
    assert.strictEqual(g.status, 500, JSON.stringify(table));
    assert.match(g.body, /could not store the update\.\nNothing was kept/);
    assert.strictEqual(gone.remounts.length, 1, "asked to be writable first");
    assert.deepStrictEqual(ls(gone.root), [], "no folder made");
  }
  assert.deepStrictEqual(up.remounts, [], "an empty inprogress is no unfinished try, but nothing was sent yet");
  assert.strictEqual(upCall(up, upReq([SIG, PKG], { path: "/dlzmod-update-uploadx" })), "next", "other paths: on");
  assert.strictEqual(upCall(up, upReq([SIG, PKG], { path: "/dlzmod-rec" })), "next");
  // the mixer itself: no Origin check (its own page has none to give here); an empty inprogress goes ahead
  const local = await upCall(up, upReq([SIG, PKG], { address: "127.0.0.1", headers: { origin: "http://evil.example" } }));
  assert.strictEqual(local.status, 200, local.body);
});
test("update upload: the mixer's screen asks Install right after it (#207), for exactly these two files", async () => {
  const record = (tar, sig) => require("crypto").createHash("sha256").update(Buffer.concat([tar, sig])).digest("hex");
  const sum = record(PKG, SIG);
  ctx.DLZMOD_noteState.screen = null;   // (earlier tests' screens)
  try {
    const up = upMedia();
    // the screen has loaded (GUI_LOADED) and gets the question; a paired device's load is not the screen
    const screen = [];
    ctx.DLZMOD_updateNoteSend(sendTo(screen), up.state, path.join(up.state, "no-card-note"));
    ctx.DLZMOD_updateNoteSend(remoteTo([]), up.state, path.join(up.state, "no-card-note"));
    screen.length = 0;
    // the question about the update files the upload replaces, and an Install for another file
    fs.writeFileSync(path.join(up.state, "pending"), "a".repeat(64) + " v0.1.0\n");
    fs.writeFileSync(path.join(up.state, "approved"), "b".repeat(64) + "\n");
    const res = await upCall(up, upReq([SIG.subarray(0, 10), Buffer.concat([SIG.subarray(10), PKG.subarray(0, 7)]), PKG.subarray(7)],
      { headers: { "x-dlzmod-name": "dlzmod-v0.5.0-dev-fa646fa.tar" } }));
    assert.strictEqual(res.status, 200, res.body);
    assert.strictEqual(res.body, "dlzmod-v0.5.0-dev-fa646fa.tar is on the mixer's card.\n" +
      "Tap Install on the mixer's screen, then Restart Now.");
    // dlzmod-update: SUM=$(cat "$PKG" "$SIGF" | sha256sum); the version named as the updater names it
    assert.strictEqual(fs.readFileSync(path.join(up.state, "pending"), "utf8"), sum + " v0.5.0 (dev-fa646fa)\n");
    assert.strictEqual(fs.readFileSync(path.join(up.state, "approved"), "utf8"), "b".repeat(64) + "\n", "not approved by the upload");
    const ask = { sum: sum, version: "v0.5.0 (dev-fa646fa)", approved: false, failedBefore: false };
    assert.deepStrictEqual(screen.map((m) => m.cmd), ["DLZMOD_UPDATE_STATUS", "DLZMOD_UPDATE_ASK"]);
    assert.deepStrictEqual(screen[0].data.pending, ask);
    assert.deepStrictEqual(screen[1].data, ask);
    // an Install tapped on the old question is refused; Install on this one approves exactly these files
    const s = [];
    ctx.DLZMOD_updateApprove({ sum: "a".repeat(64) }, sendTo(s), up.state);
    assert.strictEqual(fs.readFileSync(path.join(up.state, "approved"), "utf8"), "b".repeat(64) + "\n");
    ctx.DLZMOD_updateApprove({ sum: sum }, sendTo(s), up.state);
    assert.strictEqual(fs.readFileSync(path.join(up.state, "approved"), "utf8"), sum + "\n");
    assert.deepStrictEqual(ls(up.state).filter((f) => f !== "mounts"), ["approved", "pending"], "no temp file left");
    // no screen up (or one that went away): the question is saved, the screen asks when it loads
    const none = upMedia();
    ctx.DLZMOD_noteState.screen = () => {
      throw new Error("gone");
    };
    assert.strictEqual((await upCall(none, upReq([SIG, PKG]))).status, 200);
    assert.strictEqual(fs.readFileSync(path.join(none.state, "pending"), "utf8"), sum + " v0.2.0\n");
    const later = [];
    ctx.DLZMOD_updateNoteSend(sendTo(later), none.state, path.join(none.state, "no-card-note"));
    assert.deepStrictEqual(later.find((m) => m.cmd === "DLZMOD_UPDATE_ASK").data, { sum: sum, version: "v0.2.0", approved: false, failedBefore: false });
    // a state folder that is not there yet is made (a card that never had an update)
    const fresh = upMedia();
    const deeper = path.join(fresh.state, "lib", "dlzmod-update");
    assert.strictEqual((await upCall(Object.assign({}, fresh, { state: deeper }), upReq([SIG, PKG]))).status, 200);
    assert.strictEqual(fs.readFileSync(path.join(deeper, "pending"), "utf8"), sum + " v0.2.0\n");
    // the question cannot be saved (the state folder is a file): the files are in place, the start asks
    const broken = upMedia();
    const stateFile = path.join(broken.state, "not-a-folder");
    fs.writeFileSync(stateFile, "");
    const r2 = await upCall(Object.assign({}, broken, { state: stateFile }), upReq([SIG, PKG]));
    assert.strictEqual(r2.status, 200);
    assert.match(r2.body, /\nSwitch the mixer off and on:\nits screen then asks whether to install it\.$/);
    assert.deepStrictEqual(ls(broken.dir), ["dlzmod-v0.2.0.tar", "dlzmod-v0.2.0.tar.sig"]);
    // these very files failed before: asked about too, and the question says so (the updater tries them
    // again only after a new Install)
    const failedUp = upMedia();
    fs.writeFileSync(path.join(failedUp.state, "failed"), sum + "\n");
    const failedScreen = [];
    ctx.DLZMOD_noteState.screen = local((m) => failedScreen.push(plain(m)));
    const r3 = await upCall(failedUp, upReq([SIG, PKG]));
    assert.strictEqual(r3.status, 200);
    assert.match(r3.body, /Tap Install on the mixer's screen/);
    const asks = failedScreen.filter((m) => m.cmd === "DLZMOD_UPDATE_ASK");
    assert.deepStrictEqual(asks.map((m) => m.data), [{ sum, version: "v0.2.0", approved: false, failedBefore: true }]);
    // no screen to ask, or the question not saved: the start will not ask for these files, the Modded tab
    // has the Install
    ctx.DLZMOD_noteState.screen = null;
    const AGAIN = /did not install before\.\nSwitch the mixer off and on, then tap Try Again\.\.\.\nin Settings, Modded\./;
    assert.match((await upCall(failedUp, upReq([SIG, PKG]))).body, AGAIN);
    fs.rmSync(path.join(failedUp.state, "pending"));
    fs.mkdirSync(path.join(failedUp.state, "pending"));
    assert.match((await upCall(failedUp, upReq([SIG, PKG]))).body, AGAIN);
    fs.rmdirSync(path.join(failedUp.state, "pending"));
    ctx.DLZMOD_noteState.screen = local((m) => failedScreen.push(plain(m)));
    // another file than the one that failed: just the question
    fs.writeFileSync(path.join(failedUp.state, "failed"), "c".repeat(64) + "\n");
    assert.match((await upCall(failedUp, upReq([SIG, PKG]))).body, /Tap Install on the mixer's screen/);
    // an upload that did not finish asks nothing and leaves the question as it was
    const cutUp = upMedia();
    fs.writeFileSync(path.join(cutUp.state, "pending"), "a".repeat(64) + " v0.1.0\n");
    const cutScreen = [];
    ctx.DLZMOD_noteState.screen = local((m) => cutScreen.push(plain(m)));
    assert.strictEqual((await upCall(cutUp, upReq([SIG, PKG.subarray(0, 10)], { len: 64 + PKG.length }))).status, 500);
    assert.strictEqual(fs.readFileSync(path.join(cutUp.state, "pending"), "utf8"), "a".repeat(64) + " v0.1.0\n");
    assert.deepStrictEqual(cutScreen, []);
  } finally {
    ctx.DLZMOD_noteState.screen = null;
  }
});
test("update upload: after evolve-node restarts alone the screen's connection is the screen, no GUI_LOADED (#343)", async () => {
  const { EventEmitter } = require("events");
  const sum = require("crypto").createHash("sha256").update(Buffer.concat([PKG, SIG])).digest("hex");
  ctx.DLZMOD_noteState.screen = null;
  try {
    // a connection that is not from the mixer itself is never the screen
    const phone = [];
    assert.strictEqual(ctx.DLZMOD_screenConnect(remoteTo(phone), new EventEmitter()), false);
    assert.strictEqual(ctx.DLZMOD_noteState.screen, null);
    assert.strictEqual(ctx.DLZMOD_screenConnect(null, null), false);
    // nothing connected yet: the question is saved, the phone is told the screen cannot be asked
    const up = upMedia();
    const none = await upCall(up, upReq([SIG, PKG]));
    assert.strictEqual(none.status, 200, none.body);
    assert.ok(none.body.endsWith("\nThe mixer's screen is not connected right now.\nSwitch the mixer off and on: its screen then asks whether to install it."), none.body);
    assert.ok(!/Tap Install/.test(none.body));
    assert.strictEqual(fs.readFileSync(path.join(up.state, "pending"), "utf8"), sum + " v0.2.0\n");
    // the screen's connection after the restart (no GUI_LOADED): it gets the question
    const screen = [];
    const sock = new EventEmitter();
    assert.strictEqual(ctx.DLZMOD_screenConnect(sendTo(screen), sock), true);
    const up2 = upMedia();
    const res = await upCall(up2, upReq([SIG, PKG]));
    assert.ok(res.body.endsWith("Tap Install on the mixer's screen, then Restart Now."), res.body);
    // the release state on connect (the update dot), then the question
    assert.deepStrictEqual(screen.map((m) => m.cmd), ["DLZMOD_RELEASE_STATE", "DLZMOD_UPDATE_STATUS", "DLZMOD_UPDATE_ASK"]);
    assert.strictEqual(screen[2].data.sum, sum);
    // another local client for a moment (a tool over SSH): while open it is the newest; its close
    // hands back to the screen, still connected
    const sock2 = new EventEmitter();
    const send2 = sendTo([]);
    ctx.DLZMOD_screenConnect(send2, sock2);
    assert.strictEqual(ctx.DLZMOD_noteState.screen, send2);
    sock2.emit("close");
    assert.ok(ctx.DLZMOD_noteState.screen, "the screen is not lost");
    screen.length = 0;
    assert.strictEqual(ctx.DLZMOD_uploadAsk(up2.state, sum, "dlzmod-v0.2.0.tar"), "asked");
    assert.deepStrictEqual(screen.map((m) => m.cmd), ["DLZMOD_UPDATE_STATUS", "DLZMOD_UPDATE_ASK"], "the question on the screen's own connection");
    // a newer connection is not unset by the older one's close; the last close leaves no screen
    const sock3 = new EventEmitter();
    const send3 = sendTo([]);
    ctx.DLZMOD_screenConnect(send3, sock3);
    sock.emit("close");
    assert.strictEqual(ctx.DLZMOD_noteState.screen, send3, "the older connection's close leaves the newer");
    sock3.emit("close");
    assert.strictEqual(ctx.DLZMOD_noteState.screen, null);
    assert.strictEqual(ctx.DLZMOD_uploadAsk(up2.state, sum, "dlzmod-v0.2.0.tar"), "noscreen");
    // a screen that throws (also on its release state at connect) is dropped and reported the same way
    const sock4 = new EventEmitter();
    assert.strictEqual(ctx.DLZMOD_screenConnect(local(() => {
      throw new Error("gone");
    }), sock4), true);
    assert.strictEqual(ctx.DLZMOD_uploadAsk(up2.state, sum, "dlzmod-v0.2.0.tar"), "noscreen");
    assert.strictEqual(ctx.DLZMOD_noteState.screen, null);
    sock4.emit("close");
    assert.strictEqual(ctx.DLZMOD_screenLive.length, 0, "every closed connection gone from the list");
    // GUI_LOADED still takes the screen as before
    ctx.DLZMOD_updateNoteSend(sendTo([]), up2.state, path.join(up2.state, "no-card-note"));
    assert.ok(ctx.DLZMOD_noteState.screen);
  } finally {
    ctx.DLZMOD_noteState.screen = null;
    ctx.DLZMOD_screenLive = [];
  }
});
test("release: the update dot follows the network after the screen reconnected alone (#343)", async () => {
  ctx.DLZMOD_noteState.screen = null;
  const { EventEmitter } = require("events");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzroute-"));
  const file = path.join(dir, "route");
  const HEAD = "Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n";
  const LAN = "eth0\t0001A8C0\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0\n";
  fs.writeFileSync(file, HEAD + LAN);
  ctx.DLZMOD_relState.routeFile = file;
  try {
    ctx.DLZMOD_relState.told = undefined;
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "", "no screen yet");
    const screen = [];
    // its connection alone tells it the release state (no GUI_LOADED, no release check offline)
    ctx.DLZMOD_screenConnect(sendTo(screen), new EventEmitter());
    assert.strictEqual(relLast(screen).online, false);
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "same");
    fs.writeFileSync(file, HEAD + "eth0\t00000000\t0101A8C0\t0003\t0\t0\t0\t00000000\t0\t0\t0\n");
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "sent");
    assert.strictEqual(relLast(screen).online, true);
  } finally {
    ctx.DLZMOD_noteState.screen = null;
    ctx.DLZMOD_screenLive = [];
    ctx.DLZMOD_relState.routeFile = "";
    ctx.DLZMOD_relState.told = undefined;
  }
});
test("update upload: the version for the question from the package's name, as the updater names it", () => {
  for (const [name, label] of [["dlzmod-v0.5.0.tar", "v0.5.0"], ["dlzmod-v0.5.0-dev-fa646fa.tar", "v0.5.0 (dev-fa646fa)"],
    ["dlzmod-v10.0.1_rc1.tar", "v10.0.1_rc1"], ["dlzmod-test+3.tar", "test+3"], ["dlzmod-" + "a".repeat(80) + ".tar", "a".repeat(60)]]) {
    assert.strictEqual(ctx.DLZMOD_uploadLabel(name), label, name);
  }
});
// #55: Check for Updates / Download Update (DLZMOD_release). GitHub stubbed: DLZMOD_relGet answers
// from a table of addresses (a response: a stream with statusCode and headers); the card's version
// in the state folder
const REL_SIG = Buffer.alloc(64, 9);
const REL_TAR = Buffer.from("t".repeat(500));
const REL_DL = "https://github.com/Oulsen/DLZ-Creator-Modded/releases/download/";
const relJson = (tag, o = {}) => JSON.stringify(Object.assign({ tag_name: tag, draft: false, prerelease: false,
  body: o.body !== undefined ? o.body : "Recordings can now be **merged**. More in the [notes](https://x).\n\n## New\n\n- one\n- two",
  assets: o.assets || [
    { name: "dlz-installer-" + tag + ".img", size: 9, browser_download_url: REL_DL + tag + "/dlz-installer-" + tag + ".img" },
    { name: "dlzmod-" + tag + ".tar", size: REL_TAR.length, browser_download_url: REL_DL + tag + "/dlzmod-" + tag + ".tar" },
    { name: "dlzmod-" + tag + ".tar.sig", size: 64, browser_download_url: REL_DL + tag + "/dlzmod-" + tag + ".tar.sig" },
  ] }, o.extra || {}));
const relRes = (status, body, headers = {}) => Object.assign(require("stream").Readable.from([Buffer.from(body)]),
  { statusCode: status, headers: Object.assign({ "content-length": String(Buffer.from(body).length) }, headers) });
const relStub = (table) => {
  const asked = [];
  ctx.DLZMOD_relGet = async (url) => {
    asked.push(url);
    const v = table[url];
    if (!v) throw new Error("ENOTFOUND " + url);
    return typeof v === "function" ? v() : v;
  };
  return asked;
};
const API = "https://api.github.com/repos/Oulsen/DLZ-Creator-Modded/releases/latest";
const relGitHub = (tag, o = {}) => ({
  [API]: () => relRes(200, relJson(tag, o)),
  [REL_DL + tag + "/dlzmod-" + tag + ".tar.sig"]: () => relRes(200, o.sig || REL_SIG),
  [REL_DL + tag + "/dlzmod-" + tag + ".tar"]: () => relRes(200, o.tar || REL_TAR, o.tarHeaders || {}),
});
const relMedia = (version = "v0.5.0") => {
  const up = upMedia();
  fs.writeFileSync(path.join(up.state, "version"), version + "\n");
  return up;
};
const relCall = async (args, send, up) => {
  await ctx.DLZMOD_release(args, send, { state: up.state, root: () => up.root, mounts: up.mounts });
  await tick(20);
  clearTimeout(ctx.DLZMOD_media().timer);
};
const relReset = () => {
  ctx.DLZMOD_relState.rel = null;
  ctx.DLZMOD_noteState.screen = null;
  ctx.DLZMOD_updateWrite.running = false;
  ctx.DLZMOD_relState.onlineAt = 0;
};
const relTest = (name, fn) => test(name, async () => {
  const get = ctx.DLZMOD_relGet;
  relReset();
  try {
    await fn();
  } finally {
    ctx.DLZMOD_relGet = get;
    relReset();
    delete ctx.getDataKey;
  }
});
const relLast = (sent) => sent.filter((m) => m.cmd === "DLZMOD_RELEASE_STATE").pop().data;
test("release: versions compared by number; a dev build counts as its version", () => {
  const cmp = ctx.DLZMOD_relCmp;
  assert.strictEqual(cmp("v0.5.1", "v0.5.0"), 1);
  assert.strictEqual(cmp("v0.10.0", "v0.9.9"), 1, "numbers, not text");
  assert.strictEqual(cmp("v0.5.0", "v0.5.0 (dev-fa646fa)"), 0);
  assert.strictEqual(cmp("v0.4.9", "v0.5.0"), -1);
  assert.ok(isNaN(cmp("v0.5.1", "")), "no version on the card");
  assert.ok(isNaN(cmp("latest", "v0.5.0")));
});
test("release: the notes as plain text for the screen, the summary their first sentence", () => {
  const t = ctx.DLZMOD_relText("Recordings can now be **merged**, see [the guide](https://x). Second sentence.\n\n" +
    "## What's new\n\n- One `thing`\n* Two\n\n<img src=x> ![pic](y.png)\n\n\n\nEnd");
  assert.strictEqual(t.summary, "Recordings can now be merged, see the guide.");
  assert.strictEqual(t.notes, "Recordings can now be merged, see the guide. Second sentence.\n\nWhat's new\n\n• One thing\n• Two\n\nEnd");
  assert.strictEqual(ctx.DLZMOD_relText("## Only a heading\n\n- a list").summary, "", "no plain paragraph: no summary");
  const long = ctx.DLZMOD_relText("word ".repeat(80)).summary;
  assert.ok(long.length <= 180 && long.endsWith("…"), long);
  assert.ok(ctx.DLZMOD_relText("x".repeat(30000)).notes.length <= 20000);
});
test("release: only HTTPS to GitHub's own hosts", async () => {
  for (const url of ["http://api.github.com/x", "https://evil.example/x", "https://github.com.evil.example/x", "file:///etc/passwd", "nonsense"]) {
    await assert.rejects(ctx.DLZMOD_relGet(url), /GitHub's addresses|not an address/, url);
  }
});
relTest("release: newer, current, a release without update files, none yet, GitHub busy, no answer", async () => {
  const up = relMedia("v0.5.0 (dev-fa646fa)");
  const s = [];
  relStub(relGitHub("v0.5.1"));
  await relCall({ op: "check" }, sendTo(s), up);
  assert.deepStrictEqual(s.map((m) => m.data.state), ["checking", "newer"]);
  assert.deepStrictEqual(relLast(s), { state: "newer", installed: "v0.5.0 (dev-fa646fa)", version: "v0.5.1", size: REL_TAR.length,
    summary: "Recordings can now be merged.", notes: "Recordings can now be merged. More in the notes.\n\nNew\n\n• one\n• two",
    error: "", online: true, run: ctx.DLZMOD_relState.run });
  assert.ok(!("tarUrl" in relLast(s)), "the addresses stay on the mixer");
  assert.ok(typeof relLast(s).run === "number" && relLast(s).run === ctx.DLZMOD_relPublic().run, "one run mark per server");
  relStub(relGitHub("v0.5.0"));
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "newer", "a dev build of v0.5.0 is offered release v0.5.0");
  fs.writeFileSync(path.join(up.state, "installed"), "v0.5.0\n");
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "current", "release v0.5.0 installed");
  relStub(relGitHub("v0.4.0"));
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "current", "an older release is never offered");
  relStub(relGitHub("v0.6.0", { assets: [{ name: "dlz-installer-v0.6.0.img", size: 9, browser_download_url: REL_DL + "v0.6.0/x.img" }] }));
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "full", "only an installer image: a full install");
  // update files that are not the release's own (another address, another size) are not taken
  relStub(relGitHub("v0.6.0", { assets: [
    { name: "dlzmod-v0.6.0.tar", size: 10, browser_download_url: "https://elsewhere.example/dlzmod-v0.6.0.tar" },
    { name: "dlzmod-v0.6.0.tar.sig", size: 64, browser_download_url: REL_DL + "v0.6.0/dlzmod-v0.6.0.tar.sig" }] }));
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "full");
  relStub({ [API]: () => relRes(404, "{}") });
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "none");
  relStub({ [API]: () => relRes(403, "{}") });
  await relCall({ op: "check" }, sendTo(s), up);
  assert.deepStrictEqual([relLast(s).state, relLast(s).error], ["error", "GitHub asks to wait (too many checks from this network)"]);
  relStub({});
  await relCall({ op: "check" }, sendTo(s), up);
  assert.deepStrictEqual([relLast(s).state, relLast(s).error], ["error", "No answer from GitHub. Is the mixer online?"]);
  relStub({ [API]: () => relRes(200, relJson("main")) });
  await relCall({ op: "check" }, sendTo(s), up);
  assert.strictEqual(relLast(s).state, "error", "a tag that is no version");
});
relTest("release: the page's request number comes back in every state the request causes (#345)", async () => {
  const up = relMedia("v0.5.0");
  relStub(relGitHub("v0.5.1"));
  const s = [];
  await relCall({ op: "check", ref: 7 }, sendTo(s), up);
  assert.deepStrictEqual(s.map((m) => m.data.ref), [7, 7]);
  const t = [];
  await relCall({ op: "check", ref: "x" }, sendTo(t), up);
  assert.ok(t.every((m) => !("ref" in m.data)), "only a number is echoed");
  const u = [];
  await relCall({ op: "check", ref: 8 }, (m) => u.push(m), up);   // not paired: refused, and says so with the ref
  assert.deepStrictEqual(u.map((m) => [m.data.state, m.data.ref]), [["error", 8]]);
});
relTest("release: from the screen and paired devices; the state also goes to the mixer's screen", async () => {
  const up = relMedia();
  relStub(relGitHub("v0.5.1"));
  const screen = [];
  ctx.DLZMOD_updateNoteSend(sendTo(screen), up.state, path.join(up.state, "no-card-note"));
  assert.deepStrictEqual(relLast(screen).state, "", "at load: not checked yet");
  screen.length = 0;
  const phone = [];
  await relCall({ op: "check" }, paired(phone), up);
  assert.strictEqual(relLast(phone).state, "newer");
  assert.strictEqual(relLast(screen).state, "newer", "the screen hears of it too (its dot)");
  const other = [];
  await relCall({ op: "check" }, remoteTo(other), up);
  assert.deepStrictEqual(other.map((m) => m.data.error), ["Only from the mixer's own screen or a paired device."]);
  const st = [];
  await relCall({ op: "status" }, paired(st), up);
  assert.strictEqual(relLast(st).state, "newer");
});
relTest("release: Download Update puts the release's two files on the card, then the screen asks Install", async () => {
  const up = relMedia();
  const asked = relStub(relGitHub("v0.5.1"));
  const screen = [];
  ctx.DLZMOD_noteState.screen = sendTo(screen);
  const s = [];
  await relCall({ op: "download" }, paired(s), up);
  assert.deepStrictEqual(s.map((m) => m.data.state), ["downloading", "done"]);
  assert.strictEqual(relLast(s).error, "");
  assert.deepStrictEqual(asked, [API, REL_DL + "v0.5.1/dlzmod-v0.5.1.tar.sig", REL_DL + "v0.5.1/dlzmod-v0.5.1.tar"],
    "the release checked again, its own addresses");
  assert.deepStrictEqual(ls(up.dir), ["dlzmod-v0.5.1.tar", "dlzmod-v0.5.1.tar.sig"]);
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.5.1.tar")).equals(REL_TAR));
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.5.1.tar.sig")).equals(REL_SIG));
  const sum = require("crypto").createHash("sha256").update(Buffer.concat([REL_TAR, REL_SIG])).digest("hex");
  assert.strictEqual(fs.readFileSync(path.join(up.state, "pending"), "utf8"), sum + " v0.5.1\n");
  assert.deepStrictEqual(screen.find((m) => m.cmd === "DLZMOD_UPDATE_ASK").data, { sum: sum, version: "v0.5.1", approved: false, failedBefore: false });
  assert.ok(!fs.existsSync(path.join(up.state, "approved")), "Install stays the screen's");
  assert.ok(!ctx.DLZMOD_updateWrite.running);
  assert.deepStrictEqual(up.remounts, [["/usr/bin/mount", "-o", "remount,rw", up.root]]);
});
relTest("release: a download that does not fit leaves nothing; refused while busy", async () => {
  const fails = [
    [{ tarHeaders: { "content-length": "499" } }, "The download did not finish.\nNothing was kept."],
    [{ sig: Buffer.alloc(63) }, "The download did not finish.\nNothing was kept."],
    [{ sig: Buffer.alloc(65) }, "The download did not finish.\nNothing was kept."],
  ];
  for (const [o, text] of fails) {
    const up = relMedia();
    relStub(relGitHub("v0.5.1", o));
    const s = [];
    await relCall({ op: "download" }, sendTo(s), up);
    assert.deepStrictEqual([relLast(s).state, relLast(s).error], ["error", text], JSON.stringify(o));
    assert.deepStrictEqual(ls(up.dir).filter((f) => !f.startsWith(".")), [], "nothing kept");
    assert.ok(!fs.existsSync(path.join(up.state, "pending")));
    assert.ok(!ctx.DLZMOD_updateWrite.running);
  }
  // fewer bytes than announced (the connection went away)
  const short = relMedia();
  relStub(relGitHub("v0.5.1", { tar: REL_TAR.subarray(0, 100), tarHeaders: { "content-length": String(REL_TAR.length) } }));
  const s1 = [];
  await relCall({ op: "download" }, sendTo(s1), short);
  assert.ok(s1.length, "an answer when cut off");
  assert.strictEqual(relLast(s1).error, "The download did not finish.\nNothing was kept.");
  assert.deepStrictEqual(ls(short.dir), []);
  // in the meantime the card got the version: nothing downloaded
  const now = relMedia("v0.5.1");
  const asked = relStub(relGitHub("v0.5.1"));
  const s2 = [];
  await relCall({ op: "download" }, sendTo(s2), now);
  assert.ok(s2.length, "an answer when current");
  assert.strictEqual(relLast(s2).state, "current");
  assert.deepStrictEqual(asked, [API]);
  // busy: a recording, an unfinished update, an upload, no SD card
  const busy = relMedia();
  relStub(relGitHub("v0.5.1"));
  const cases = [
    [() => (ctx.getDataKey = (k) => (k === "recState" ? 2 : undefined)), /busy with a recording/],
    [() => fs.writeFileSync(path.join(busy.state, "inprogress"), "abc\n"), /did not finish\.\sSwitch the mixer off and on first/],
    [() => (ctx.DLZMOD_updateWrite.running = true), /being sent to the mixer/],
  ];
  for (const [set, text] of cases) {
    set();
    const s = [];
    await ctx.DLZMOD_release({ op: "download" }, sendTo(s), { state: busy.state, root: () => busy.root, mounts: busy.mounts });
    assert.ok(s.length, "an answer: " + text);
    assert.match(relLast(s).error, text);
    assert.deepStrictEqual(ls(busy.dir), []);
    ctx.getDataKey = () => undefined;
    fs.rmSync(path.join(busy.state, "inprogress"), { force: true });
    ctx.DLZMOD_updateWrite.running = false;
  }
  const s3 = [];
  await ctx.DLZMOD_release({ op: "download" }, sendTo(s3), { state: busy.state, root: () => "-", mounts: busy.mounts });
  assert.match(relLast(s3).error, /cannot find DLZDATA/);
});
relTest("release: the check by itself: on unless turned off, 5 minutes after the internet clock, then every 6 hours", async () => {
  const up = relMedia();
  relStub(relGitHub("v0.5.1"));
  const screen = [];
  ctx.DLZMOD_noteState.screen = sendTo(screen);
  let t = 1000000;
  const tickAt = (run) => ctx.DLZMOD_releaseTick({ now: () => t, run: run.run, state: up.state });
  clockReset();
  assert.strictEqual(await tickAt(clockRun()), "offline", "the clock not from the internet yet");
  clockReset();
  const online = clockRun({ leap: "Normal" });
  assert.strictEqual(await tickAt(online), "soon");
  t += 4 * 60000;
  assert.strictEqual(await tickAt(online), "soon");
  t += 61000;
  assert.strictEqual(await tickAt(online), "checked");
  assert.strictEqual(relLast(screen).state, "newer", "the screen hears of it");
  t += 5 * 3600000;
  assert.strictEqual(await tickAt(online), "later");
  t += 3600000;
  assert.strictEqual(await tickAt(online), "checked", "6 hours on");
  // a failed check: again after 1 hour
  relStub({});
  t += 6 * 3600000;
  assert.strictEqual(await tickAt(online), "checked");
  assert.strictEqual(relLast(screen).state, "error");
  t += 3600000;
  assert.strictEqual(await tickAt(online), "checked");
  // turned off on the Modded tab; while recording
  ctx.getDataKey = (k) => (k === "dlzmod.updateAuto" ? 0 : undefined);
  t += 7 * 3600000;
  assert.strictEqual(await tickAt(online), "off");
  ctx.getDataKey = (k) => (k === "recState" ? 2 : k === "dlzmod.updateAuto" ? 1 : undefined);
  assert.strictEqual(await tickAt(online), "busy");
  clockReset();
});
relTest("release: while it downloads it stays \"downloading\"; a second Download or a Check only gets that", async () => {
  const up = relMedia();
  let release;
  const held = new Promise((r) => (release = r));
  // the package comes in only when released
  const table = relGitHub("v0.5.1");
  table[REL_DL + "v0.5.1/dlzmod-v0.5.1.tar"] = () => Object.assign(require("stream").Readable.from((async function* () {
    await held;
    yield REL_TAR;
  })()), { statusCode: 200, headers: { "content-length": String(REL_TAR.length) } });
  const asked = relStub(table);
  const s = [];
  const first = ctx.DLZMOD_release({ op: "download" }, sendTo(s), { state: up.state, root: () => up.root, mounts: up.mounts });
  try {
    await tick(30);
    assert.deepStrictEqual(s.map((m) => m.data.state), ["downloading"]);
    assert.strictEqual(ctx.DLZMOD_rel().state, "downloading", "also after its own re-check of the release");
    const s2 = [];
    await ctx.DLZMOD_release({ op: "download" }, paired(s2), { state: up.state, root: () => up.root, mounts: up.mounts });
    await ctx.DLZMOD_release({ op: "check" }, paired(s2), { state: up.state });
    assert.deepStrictEqual(s2.map((m) => m.data.state), ["downloading", "downloading"]);
    assert.strictEqual(asked.filter((u) => u === API).length, 1, "no second request to GitHub");
  } finally {
    // (the download always ends here: its timers must not outlive the test)
    release();
    await first;
    await tick(20);
    clearTimeout(ctx.DLZMOD_media().timer);
  }
  assert.strictEqual(relLast(s).state, "done");
  assert.deepStrictEqual(ls(up.dir), ["dlzmod-v0.5.1.tar", "dlzmod-v0.5.1.tar.sig"]);
  // on the card, waiting for Install: the check by itself leaves it alone
  const online = clockRun({ leap: "Normal" });
  clockReset();
  ctx.DLZMOD_relState.onlineAt = 1;
  assert.strictEqual(await ctx.DLZMOD_releaseTick({ now: () => 1e9, run: online.run, state: up.state }), "done");
  assert.strictEqual(ctx.DLZMOD_rel().state, "done");
  clockReset();
});
relTest("release: a card that does not say its version is never told \"up to date\"", async () => {
  const up = upMedia();   // no version, no installed
  relStub(relGitHub("v0.5.1"));
  const s = [];
  await relCall({ op: "check" }, sendTo(s), up);
  assert.deepStrictEqual([relLast(s).state, relLast(s).error],
    ["error", "This card does not say which mod version it has.\nCopy the update to the card by hand."]);
});
// #220: a USB drive (read-only FAT in the mount table, as stock mounts it) next to the card
const usbMedia = (o = {}) => {
  const up = relMedia();
  const stick = fs.mkdtempSync(path.join(os.tmpdir(), "dlzup-usb-"));
  fs.appendFileSync(up.mounts, "/dev/sda1 " + stick.replace(/ /g, "\\040") + " " + (o.fs || "vfat") +
    " ro,noatime,flush 0 0\n");
  const put = (dir, name, tar = REL_TAR, sig = REL_SIG) => {
    fs.mkdirSync(path.join(stick, dir), { recursive: true });
    fs.writeFileSync(path.join(stick, dir, name), tar);
    if (sig) fs.writeFileSync(path.join(stick, dir, name + ".sig"), sig);
  };
  return Object.assign(up, { stick, put });
};
const usbCall = async (send, up, usb) => {
  await ctx.DLZMOD_release({ op: "usb" }, send, { state: up.state, root: () => up.root,
    usb: () => (usb !== undefined ? usb : up.stick), mounts: up.mounts });
  await tick(20);
  clearTimeout(ctx.DLZMOD_media().timer);
};
relTest("usb stick: the update's two files from its dlzmod-update folder to the card, then the screen asks Install", async () => {
  const up = usbMedia();
  up.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  fs.writeFileSync(path.join(up.stick, "song.wav"), "x");
  const s = [];
  ctx.DLZMOD_noteState.screen = sendTo(s);
  await usbCall(sendTo(s), up);
  const states = s.filter((m) => m.cmd === "DLZMOD_RELEASE_STATE").map((m) => m.data.state);
  assert.deepStrictEqual([states[0], states.pop()], ["copying", "done"]);
  assert.strictEqual(relLast(s).version, "v0.5.1");
  assert.strictEqual(relLast(s).error, "");
  assert.deepStrictEqual(ls(up.dir), ["dlzmod-v0.5.1.tar", "dlzmod-v0.5.1.tar.sig"]);
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.5.1.tar")).equals(REL_TAR));
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.5.1.tar.sig")).equals(REL_SIG));
  const sum = require("crypto").createHash("sha256").update(REL_TAR).update(REL_SIG).digest("hex");
  assert.strictEqual(fs.readFileSync(path.join(up.state, "pending"), "utf8"), sum + " v0.5.1\n");
  assert.ok(s.some((m) => m.cmd === "DLZMOD_UPDATE_ASK"), "the Install question on the screen");
  // the stick only read: the same files on it, never remounted
  assert.deepStrictEqual(ls(path.join(up.stick, "dlzmod-update")), ["dlzmod-v0.5.1.tar", "dlzmod-v0.5.1.tar.sig"]);
  assert.ok(!up.remounts.some((r) => r.includes(up.stick)), "the stick is not remounted");
  assert.ok(!ctx.DLZMOD_updateWrite.running);
  // also from the stick's top folder; a dev build's name as the updater names it
  const top = usbMedia();
  top.put(".", "dlzmod-v0.5.1-dev-abc1234.tar");
  const s2 = [];
  await usbCall(sendTo(s2), top);
  assert.deepStrictEqual([relLast(s2).state, relLast(s2).version], ["done", "v0.5.1 (dev-abc1234)"]);
  assert.deepStrictEqual(ls(top.dir), ["dlzmod-v0.5.1-dev-abc1234.tar", "dlzmod-v0.5.1-dev-abc1234.tar.sig"]);
});
relTest("release: online from the kernel's default route; the screen hears within a minute when it changes", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzroute-"));
  const file = path.join(dir, "route");
  const HEAD = "Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n";
  const LAN = "eth0\t0001A8C0\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0\n";
  const write = (rows) => fs.writeFileSync(file, HEAD + rows);
  write("wlan0\t00000000\t0101A8C0\t0003\t0\t0\t600\t00000000\t0\t0\t0\n" + LAN);
  assert.strictEqual(ctx.DLZMOD_relOnline(file), true, "a default route that is up");
  write(LAN);
  assert.strictEqual(ctx.DLZMOD_relOnline(file), false, "only the local network");
  write("wlan0\t00000000\t0101A8C0\t0002\t0\t0\t600\t00000000\t0\t0\t0\n");
  assert.strictEqual(ctx.DLZMOD_relOnline(file), false, "a default route that is not up");
  assert.strictEqual(ctx.DLZMOD_relOnline(path.join(dir, "none")), true, "cannot tell: not greyed out");
  // the 5 s look tells the screen when it differs from what a screen was last told, not otherwise
  ctx.DLZMOD_relState.routeFile = file;
  const screen = [];
  ctx.DLZMOD_noteState.screen = sendTo(screen);
  try {
    ctx.DLZMOD_relState.told = undefined;
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "", "nothing told yet");
    // the screen loads while the mixer is offline; the Wi-Fi stick comes back before any look
    write(LAN);
    assert.strictEqual(ctx.DLZMOD_relPublic().online, false);
    write("eth0\t00000000\t0101A8C0\t0003\t0\t0\t0\t00000000\t0\t0\t0\n");
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "sent");
    assert.strictEqual(relLast(screen).online, true);
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "same", "no change: nothing sent");
    assert.strictEqual(screen.length, 1);
    write(LAN);
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "sent", "and gone again");
    assert.strictEqual(relLast(screen).online, false);
    ctx.DLZMOD_noteState.screen = null;
    write("eth0\t00000000\t0101A8C0\t0003\t0\t0\t0\t00000000\t0\t0\t0\n");
    assert.strictEqual(ctx.DLZMOD_relNetTick(), "", "no screen up");
  } finally {
    ctx.DLZMOD_relState.routeFile = "";
    ctx.DLZMOD_relState.told = undefined;
  }
});
test("usb stick, download: the stream stopped early and destroyed does not end the server (no unheard error)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlzup-sig-"));
  fs.writeFileSync(path.join(dir, "big.tar"), Buffer.alloc(4 * 1024 * 1024, 1));
  const src = fs.createReadStream(path.join(dir, "big.tar"));
  const body = ctx.DLZMOD_sigThen(REL_SIG, src);
  let n = 0;
  // as DLZMOD_uploadRun reads it, and stops (a recording that starts)
  // eslint-disable-next-line no-unused-vars -- only the number of chunks read matters here
  for await (const c of body.iterator({ destroyOnReturn: false })) if (++n > 3) break;
  // the package's stream ends first (a stick pulled, or destroyed before the body)
  src.destroy();
  await tick(100);
  assert.ok(body.destroyed);
});
relTest("usb stick: the stick and the card far down a long mount table are both found", async () => {
  const up = usbMedia(), undo = longMounts(up.mounts);
  try {
    up.put("dlzmod-update", "dlzmod-v0.5.1.tar");
    const s = [];
    ctx.DLZMOD_noteState.screen = sendTo(s);
    await usbCall(sendTo(s), up);
    assert.strictEqual(relLast(s).error, "");
    assert.deepStrictEqual(ls(up.dir), ["dlzmod-v0.5.1.tar", "dlzmod-v0.5.1.tar.sig"]);
  } finally {
    undo();
  }
});
relTest("usb stick: the same package in both folders counts once (dlzmod-update's); while a check runs it waits", async () => {
  const up = usbMedia();
  up.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  up.put(".", "dlzmod-v0.5.1.tar", Buffer.from("other"));
  const s = [];
  await usbCall(sendTo(s), up);
  assert.strictEqual(relLast(s).state, "done");
  assert.ok(fs.readFileSync(path.join(up.dir, "dlzmod-v0.5.1.tar")).equals(REL_TAR), "from dlzmod-update/");
  // a check running: only this screen hears why not, the check's state stays
  const busy = usbMedia();
  busy.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  Object.assign(ctx.DLZMOD_rel(), { state: "checking", error: "" });
  const s2 = [];
  await usbCall(sendTo(s2), busy);
  assert.match(relLast(s2).error, /looking for or fetching an update/);
  assert.strictEqual(ctx.DLZMOD_rel().state, "checking");
  assert.deepStrictEqual(ls(busy.dir), []);
});
relTest("usb stick: refused with a text, nothing copied: no stick, not FAT, no update, two, no .sig, links, busy", async () => {
  const last = async (up, usb) => {
    const s = [];
    await usbCall(sendTo(s), up, usb);
    assert.ok(!ctx.DLZMOD_updateWrite.running);
    assert.deepStrictEqual(ls(up.dir), [], "nothing on the card");
    return relLast(s);
  };
  const none = usbMedia();
  assert.match((await last(none, "-")).error, /does not see a USB drive/);
  assert.match((await last(none, none.root)).error, /does not see a USB drive/, "never the card itself");
  assert.match((await last(none)).error, /^No mod update on the USB drive/);
  const ntfs = usbMedia({ fs: "ntfs" });
  ntfs.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  assert.match((await last(ntfs)).error, /cannot read this USB drive/);
  // a folder that only looks like a mounted stick (not in the mount table)
  const gone = usbMedia();
  gone.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  fs.writeFileSync(gone.mounts, fs.readFileSync(gone.mounts, "utf8").split("\n").filter((l) => !l.startsWith("/dev/sda1")).join("\n"));
  assert.match((await last(gone)).error, /cannot read this USB drive/);
  const two = usbMedia();
  two.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  two.put(".", "dlzmod-v0.5.2.tar");
  assert.match((await last(two)).error, /More than one mod update/);
  const nosig = usbMedia();
  nosig.put("dlzmod-update", "dlzmod-v0.5.1.tar", REL_TAR, null);
  nosig.put("dlzmod-update", "dlzmod-v0.5.2.tar", REL_TAR, Buffer.alloc(10));
  nosig.put("dlzmod-update", "evolveupdate-1800.upd");
  nosig.put("dlzmod-update", "notes.tar");
  assert.match((await last(nosig)).error, /^No mod update/, "no .sig, a short .sig, a .upd, another name");
  const empty = usbMedia();
  empty.put("dlzmod-update", "dlzmod-v0.5.1.tar", Buffer.alloc(0));
  assert.match((await last(empty)).error, /^No mod update/, "an empty package");
  // links are not followed (lstat): skipped when the platform lets the test make one
  const link = usbMedia();
  link.put("elsewhere", "dlzmod-v0.5.1.tar");
  fs.mkdirSync(path.join(link.stick, "dlzmod-update"));
  let linked = true;
  try {
    fs.symlinkSync(path.join(link.stick, "elsewhere", "dlzmod-v0.5.1.tar"), path.join(link.stick, "dlzmod-update", "dlzmod-v0.5.1.tar"));
    fs.copyFileSync(path.join(link.stick, "elsewhere", "dlzmod-v0.5.1.tar.sig"), path.join(link.stick, "dlzmod-update", "dlzmod-v0.5.1.tar.sig"));
    fs.rmSync(path.join(link.stick, "elsewhere"), { recursive: true });
  } catch (e) {
    linked = false;
  }
  if (linked) assert.match((await last(link)).error, /^No mod update/, "a link is not a package");
  // busy: a recording, an unfinished update, an upload; from a paired device
  const busy = usbMedia();
  busy.put("dlzmod-update", "dlzmod-v0.5.1.tar");
  const cases = [
    [() => (ctx.getDataKey = (k) => (k === "recState" ? 2 : undefined)), /busy with a recording/],
    [() => fs.writeFileSync(path.join(busy.state, "inprogress"), "abc\n"), /did not finish\.\sSwitch the mixer off and on first/],
  ];
  for (const [set, text] of cases) {
    set();
    assert.match((await last(busy)).error, text);
    ctx.getDataKey = () => undefined;
    fs.rmSync(path.join(busy.state, "inprogress"), { force: true });
  }
  ctx.DLZMOD_updateWrite.running = true;
  const s = [];
  await usbCall(sendTo(s), busy);
  assert.match(relLast(s).error, /being sent to the mixer/);
  assert.ok(ctx.DLZMOD_updateWrite.running, "the other upload's mark stays");
  ctx.DLZMOD_updateWrite.running = false;
  const p = [];
  await usbCall(paired(p), busy);
  assert.strictEqual(relLast(p).error, "Only on the mixer's own screen.");
  assert.deepStrictEqual(ls(busy.dir), []);
});
test("usb stick: a copy that fails says why: a full card, a cut copy in the copy's words, else that nothing was kept", () => {
  const text = ctx.DLZMOD_relUsbError;
  assert.strictEqual(text(Object.assign(new Error("ENOSPC: nothing written"), { code: "ENOSPC" })), "The SD card is full.\nNothing was kept.");
  assert.strictEqual(text(Object.assign(new Error("The upload was cut off.\nNothing was kept."), { cut: true })),
    "The copy was cut off.\nNothing was kept.");
  assert.strictEqual(text(new Error("EIO: i/o error")), "The copy from the USB drive did not finish.\nNothing was kept.");
});
test("update upload: a failure after the old update files are removed leaves no update files at all", async () => {
  const up = upMedia();
  fs.mkdirSync(up.dir);
  for (const f of ["dlzmod-v0.1.0.tar", "dlzmod-v0.1.0.tar.sig", "README.txt"]) fs.writeFileSync(path.join(up.dir, f), "old");
  const fsp = fs.promises;
  const rename = fsp.rename;
  // the package's rename fails (the signature's went through)
  fsp.rename = async (a, b) => (String(b).endsWith(".tar") ? Promise.reject(new Error("EIO: i/o error")) : rename(a, b));
  try {
    const r = await upCall(up, upReq([SIG, PKG]));
    assert.strictEqual(r.status, 500);
    assert.match(r.body, /could not store the update\.\nNothing was kept/);
  } finally {
    fsp.rename = rename;
  }
  assert.deepStrictEqual(ls(up.dir), ["README.txt"], "no package, no signature without one, no temp files: the updater sees nothing");
  assert.ok(!ctx.DLZMOD_updateWrite.running);
});
test("update upload: cut off, a failed remount, a full card: nothing of it kept, the old update stays", async () => {
  const old = (up) => {
    fs.mkdirSync(up.dir);
    fs.writeFileSync(path.join(up.dir, "dlzmod-v0.1.0.tar"), "old");
    fs.writeFileSync(path.join(up.dir, "dlzmod-v0.1.0.tar.sig"), "old");
  };
  const kept = ["dlzmod-v0.1.0.tar", "dlzmod-v0.1.0.tar.sig"];
  // the computer went away: no one to answer
  for (const chunks of [[SIG, PKG.subarray(0, 10)], [SIG.subarray(0, 30)]]) {
    const up = upMedia();
    old(up);
    const res = await upCall(up, upReq(chunks, { fail: true, len: 64 + PKG.length }));
    assert.strictEqual(res.status, 0, "no answer");
    assert.deepStrictEqual(ls(up.dir), kept);
    assert.ok(!ctx.DLZMOD_updateWrite.running);
  }
  // all of it came in, but its device was forgotten meanwhile (DLZMOD_pairEndRequests)
  const gone = upMedia(), greq = upReq([SIG, PKG]);
  old(gone);
  greq.dlzmodGone = true;
  await upCall(gone, greq);
  assert.deepStrictEqual(ls(gone.dir), kept);
  // fewer bytes than announced
  const short = upMedia();
  old(short);
  const sres = await upCall(short, upReq([SIG, PKG.subarray(0, 10)], { len: 64 + PKG.length }));
  assert.strictEqual(sres.status, 500);
  assert.match(sres.body, /^The upload was cut off\.\nNothing was kept\.$/);
  assert.deepStrictEqual(ls(short.dir), kept);
  const up = upMedia();
  old(up);
  ctx.DLZMOD_run = async () => ({ ok: false, out: "", err: "mount: busy\n" });
  const res = await upCall(up, upReq([SIG, PKG]));
  assert.strictEqual(res.status, 500);
  assert.match(res.body, /could not store the update\.\nNothing was kept/);
  assert.deepStrictEqual(ls(up.dir), kept);
  // the card's writes: the package's file handle's write replaced (the signature's still writes, so
  // only a stop at the package's error passes)
  const open = fs.promises.open;
  const withWrite = async (write, fn) => {
    fs.promises.open = async (f, ...a) => {
      const fh = await open(f, ...a);
      if (!String(f).endsWith(".tar.part")) return fh;
      const real = fh.write.bind(fh);
      return Object.assign(fh, { write: (...w) => write(real, ...w) });
    };
    try {
      return await fn();
    } finally {
      fs.promises.open = open;
    }
  };
  const enospc = () => Promise.reject(Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }));
  // the card full: an error, or a write of nothing
  for (const write of [enospc, async () => ({ bytesWritten: 0 })]) {
    const full = upMedia();
    old(full);
    const r = await withWrite(write, () => upCall(full, upReq([SIG, PKG])));
    assert.strictEqual(r.status, 507);
    assert.match(r.body, /SD card is full\.\nNothing was kept/);
    assert.deepStrictEqual(ls(full.dir), kept);
  }
  // a write that says it wrote what it did not: the size check before anything is replaced
  const liar = upMedia();
  old(liar);
  const l = await withWrite(async (real, buf, off, n) => ({ bytesWritten: n }), () => upCall(liar, upReq([SIG, PKG])));
  assert.strictEqual(l.status, 500);
  assert.match(l.body, /could not store the update\.\nNothing was kept/);
  assert.deepStrictEqual(ls(liar.dir), kept);
  // short writes (a nearly full card writes less without an error): written to the end all the same
  const bits = upMedia();
  const b = await withWrite((real, buf, off, n) => real(buf, off, Math.min(n, 7)), () => upCall(bits, upReq([SIG, PKG])));
  assert.strictEqual(b.status, 200, b.body);
  assert.ok(fs.readFileSync(path.join(bits.dir, "dlzmod-v0.2.0.tar")).equals(PKG));
});
test("update upload: a recording that starts stops the writing; the rest of the body is thrown away, then the text", async () => {
  const up = upMedia();
  // the late part well after the watch's first look (1 s after the start; later under qemu)
  const req = upReq([SIG, PKG.subarray(0, 10)], { wait: 3000, late: [PKG.subarray(10)] });
  const p = upCall(up, req);
  await tick(100);
  ctx.getDataKey = (k) => (k === "recState" ? 2 : undefined);
  const res = await p;
  ctx.getDataKey = () => undefined;
  assert.strictEqual(res.status, 500);
  assert.match(res.body, /started a recording, so the upload stopped/);
  assert.ok(req.readableEnded && !req.errored, "not cut off: the browser gets the text");
  assert.strictEqual(res.headers.Connection, undefined);
  assert.deepStrictEqual(ls(up.dir), []);
});
test("update upload: a paired device reaches it, others do not", () => {
  pairIn("upload");
  pairSet(true);
  const post = (headers) => gate(httpReq("192.168.1.50", "/dlzmod-update-upload", { method: "POST", headers }));
  assert.strictEqual(post({}).status, 403, "not paired");
  const token = pairOne();
  assert.strictEqual(post({ cookie: cookie(token) }), "next");
  for (const p of ["/dlzmod-update-upload/x", "/dlzmod-update", "/dlzmod-update-upload/../srv_data.json"]) {
    const r = gate(httpReq("192.168.1.50", p, { method: "POST", headers: { cookie: cookie(token) } }));
    assert.ok(r !== "next" && r.status >= 400, p);
  }
  pairSet(false);
  assert.strictEqual(post({ cookie: cookie(token) }).status, 403, "off");
});
