// Tests for dlzmod-server-backup.js: the installer's backup on the card
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { files, upMedia, longMounts, ctx, plain, test, ls, PHONE, ROOTS, SCREEN, INSTALL } = require("./harness");
const { DLZMOD_cmdAllowed: cmdOk } = ctx;

// #57: the installer's backup on the card (DLZMOD_backup, DLZMOD_backupDelete). Same rig as the boot log
// copy: DLZDATA a temp folder, its remount stubbed
const bkRig = (files) => {
  const up = upMedia();
  const dir = path.join(up.root, "dlzmod-backup");
  if (files) {
    fs.mkdirSync(dir);
    for (const [n, size] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), Buffer.alloc(size, 1));
  }
  clearTimeout(ctx.DLZMOD_media().timer);
  const sent = [];
  const screen = Object.assign((m) => sent.push(plain(m)), { dlzmodLocal: true });
  const phone = Object.assign((m) => sent.push(plain(m)), {});
  const del = async (to) => {
    sent.length = 0;
    await ctx.DLZMOD_backupDelete({}, to || screen, () => up.root, up.mounts);
    clearTimeout(ctx.DLZMOD_media().timer);
    return sent.slice();
  };
  const state = async (to) => {
    sent.length = 0;
    await ctx.DLZMOD_backup({}, to || screen, () => up.root);
    return sent[0];
  };
  return Object.assign(up, { dir, sent, screen, phone, del, state });
};
const BK = { "emmc-user.img.zst": 1000, "README.txt": 20 };
test("backup: the state says whether the image is on the card and its size, to anyone who asks", async () => {
  const b = bkRig(BK);
  const s = await b.state();
  assert.strictEqual(s.cmd, "DLZMOD_BACKUP_STATE");
  assert.deepStrictEqual(s.data, { card: true, busy: false, present: true, size: 1000, partial: 0, local: true });
  assert.strictEqual((await b.state(b.phone)).data.local, false, "a phone sees it, as not local");
  assert.strictEqual((await b.state(b.phone)).data.size, 1000);
  assert.deepStrictEqual(b.remounts, [], "looking remounts nothing");
});
test("backup: no image, a leftover .part, no folder, no card, a recording", async () => {
  assert.deepStrictEqual((await bkRig().state()).data, { card: true, busy: false, present: false, size: 0, partial: 0, local: true });
  assert.deepStrictEqual((await bkRig({ "README.txt": 5 }).state()).data.present, false, "a README alone is no backup");
  const p = await bkRig({ "emmc-user.img.zst.part": 700 }).state();
  assert.strictEqual(p.data.present, false);
  assert.strictEqual(p.data.partial, 700);
  const b = bkRig(BK);
  const sentNoCard = [];
  await ctx.DLZMOD_backup({}, (m) => sentNoCard.push(plain(m)), () => "-");
  assert.deepStrictEqual(sentNoCard[0].data, { card: false, busy: false, present: false, size: 0, partial: 0, local: false });
  ctx.getDataKey = (k) => (k === "recState" ? 1 : undefined);
  const r = (await b.state()).data;
  ctx.getDataKey = () => undefined;
  assert.strictEqual(r.busy, true);
  assert.strictEqual(r.present, false, "not looked at while recording");
});
test("backup: a folder or a link under the image's name is not the backup", async () => {
  const b = bkRig();
  fs.mkdirSync(path.join(b.dir, "emmc-user.img.zst"), { recursive: true });
  assert.strictEqual((await b.state()).data.present, false);
  const out = await b.del();
  assert.strictEqual(out[0].data.ok, false);
  assert.ok(fs.existsSync(path.join(b.dir, "emmc-user.img.zst")), "left alone");
});
test("backup: delete removes the image, its README and a .part, and the empty folder; nothing else", async () => {
  const b = bkRig({ "emmc-user.img.zst": 1000, "emmc-user.img.zst.part": 50, "README.txt": 20 });
  fs.writeFileSync(path.join(b.root, "keep.txt"), "x");
  fs.mkdirSync(path.join(b.root, "dlzmod-update"));
  fs.writeFileSync(path.join(b.root, "dlzmod-update", "u.tar"), "x");
  const out = await b.del();
  assert.deepStrictEqual(out.map((m) => m.cmd), ["DLZMOD_BACKUP_RESULT", "DLZMOD_BACKUP_STATE"]);
  assert.strictEqual(out[0].data.ok, true);
  assert.strictEqual(out[0].data.text, "The backup is deleted.\nInstalling the mod again makes a new one.");
  assert.strictEqual(out[1].data.present, false);
  assert.ok(!fs.existsSync(b.dir), "the folder went: it was empty");
  assert.deepStrictEqual(ls(b.root), ["dlzmod-update", "keep.txt"], "the rest of the card untouched");
  assert.deepStrictEqual(ls(path.join(b.root, "dlzmod-update")), ["u.tar"]);
  assert.deepStrictEqual(b.remounts.map((x) => x.slice(1).join(" ")), ["-o remount,rw " + b.root]);
});
test("backup: other files in the folder stay, and so does the folder", async () => {
  const b = bkRig({ "emmc-user.img.zst": 1000, "README.txt": 20, "notes-of-mine.txt": 3 });
  fs.mkdirSync(path.join(b.dir, "sub"));
  fs.writeFileSync(path.join(b.dir, "sub", "x"), "x");
  const out = await b.del();
  assert.strictEqual(out[0].data.ok, true);
  assert.deepStrictEqual(ls(b.dir), ["notes-of-mine.txt", "sub"]);
  assert.deepStrictEqual(ls(path.join(b.dir, "sub")), ["x"]);
});
test("backup: an unfinished .part alone can be deleted too", async () => {
  const b = bkRig({ "emmc-user.img.zst.part": 50 });
  assert.strictEqual((await b.del())[0].data.ok, true);
  assert.deepStrictEqual(ls(b.root), []);
});
test("backup: nothing to delete is said, and nothing is remounted", async () => {
  const b = bkRig();
  const out = await b.del();
  assert.deepStrictEqual([out[0].data.ok, out[0].data.text], [false, "There is no backup on the card."]);
  assert.deepStrictEqual(b.remounts, []);
});
test("backup: delete finds the card far down a long mount table", async () => {
  const b = bkRig(BK), undo = longMounts(b.mounts);
  try {
    await b.del();
    assert.ok(!fs.existsSync(path.join(b.dir, "emmc-user.img.zst")), "deleted");
  } finally {
    undo();
  }
});
test("backup: delete only from the mixer's own screen", async () => {
  const b = bkRig(BK);
  for (const to of [b.phone, Object.assign(() => {}, { dlzmodLocal: "yes" }), Object.assign(() => {}, { dlzmodPaired: true })]) {
    const out = [];
    await ctx.DLZMOD_backupDelete({}, Object.assign((m) => out.push(plain(m)), { dlzmodPaired: to.dlzmodPaired, dlzmodLocal: to.dlzmodLocal }),
      () => b.root, b.mounts);
    assert.strictEqual(out[0].data.ok, false);
    assert.match(out[0].data.text, /only be deleted\non the mixer's own screen/);
  }
  assert.ok(fs.existsSync(path.join(b.dir, "emmc-user.img.zst")));
  assert.deepStrictEqual(b.remounts, []);
  // the command table: the screen only, the state for everyone
  const H = { DLZMOD_BACKUP: () => {}, DLZMOD_BACKUP_DELETE: () => {} };
  assert.strictEqual(cmdOk(H, "DLZMOD_BACKUP_DELETE", {}, PHONE, ROOTS), "only on the mixer's own screen");
  assert.strictEqual(cmdOk(H, "DLZMOD_BACKUP_DELETE", {}, Object.assign(() => {}, { dlzmodPaired: true }), ROOTS), "only on the mixer's own screen");
  assert.strictEqual(cmdOk(H, "DLZMOD_BACKUP_DELETE", {}, SCREEN, ROOTS), "");
  assert.strictEqual(cmdOk(H, "DLZMOD_BACKUP", {}, PHONE, ROOTS), "");
});
test("backup: not while recording or an update is sent; not without DLZDATA; no client name is used", async () => {
  const b = bkRig(BK);
  ctx.getDataKey = (k) => (k === "recState" ? 1 : undefined);
  let out = await b.del();
  ctx.getDataKey = () => undefined;
  assert.match(out[0].data.text, /busy with a recording\.\nDelete the backup when it has finished\./);
  ctx.DLZMOD_updateWrite.running = true;
  out = await b.del();
  ctx.DLZMOD_updateWrite.running = false;
  assert.match(out[0].data.text, /update is being sent to the mixer\./);
  const none = [];
  await ctx.DLZMOD_backupDelete({ name: "../../x", path: "/etc" }, Object.assign((m) => none.push(plain(m)), { dlzmodLocal: true }), () => "-", b.mounts);
  clearTimeout(ctx.DLZMOD_media().timer);
  assert.match(none[0].data.text, /does not see the DLZDATA\npartition/);
  assert.deepStrictEqual(b.remounts, []);
  assert.ok(fs.existsSync(path.join(b.dir, "emmc-user.img.zst")), "all kept");
  assert.ok(!ctx.DLZMOD_backupDeleteState.running);
});
test("backup: a failed remount or a medium that stays read-only deletes nothing and says so", async () => {
  const b = bkRig(BK);
  ctx.DLZMOD_run = async () => ({ ok: false, out: "", err: "mount: busy" });
  let out = await b.del();
  assert.strictEqual(out[0].data.ok, false);
  assert.match(out[0].data.text, /could not be deleted/);
  ctx.DLZMOD_run = async () => ({ ok: true, out: "", err: "" });
  fs.writeFileSync(b.mounts, "/dev/mmcblk0p2 " + b.root + " vfat ro,relatime 0 0\n");
  out = await b.del();
  assert.strictEqual(out[0].data.ok, false);
  assert.deepStrictEqual(ls(b.dir), ["README.txt", "emmc-user.img.zst"]);
  assert.ok(!ctx.DLZMOD_backupDeleteState.running);
});
test("backup: a second delete while one runs is refused", async () => {
  const b = bkRig(BK);
  ctx.DLZMOD_backupDeleteState.running = true;
  const out = await b.del();
  ctx.DLZMOD_backupDeleteState.running = false;
  assert.match(out[0].data.text, /being deleted/);
  assert.ok(fs.existsSync(path.join(b.dir, "emmc-user.img.zst")));
});
test("backup: patch.py registers the commands and answers, deleting in the screen-only list", () => {
  const src = fs.readFileSync(path.join(INSTALL, "patch.py"), "utf8");
  for (const hook of ["DLZMOD_BACKUP(e,t,a,i){DLZMOD_backup(e,i,", "DLZMOD_BACKUP_DELETE(e,t,a,i){DLZMOD_backupDelete(e,i,",
    "DLZMOD_setBackupState(t)", "DLZMOD_backupResult(t)"]) {
    assert.ok(src.includes(hook), hook);
  }
  const only = vm.runInContext("DLZMOD_SCREEN_ONLY", ctx);
  assert.ok(only.includes("DLZMOD_BACKUP_DELETE"));
  assert.ok(!only.includes("DLZMOD_BACKUP"));
});
