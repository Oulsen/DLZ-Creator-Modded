// The state save, in place of stock's (the 3 s timer, and once at the start). Stock runs mv and sync -d
// without awaiting them: a rejected mv is an unhandled rejection (node exits), and a save over 3 s
// lets the next one truncate the .tmp under the first's pending mv. Here one save runs at a time; a
// save due meanwhile, or a failed one (logged once per run of failures), leaves the dirty flag set
// for the next tick, and so does Load Settings while it sets its values. Same file, JSON, mv and sync -d. io: stock's dirty()/setDirty(b), json(), path,
// exec(cmd), create(path). State on globalThis: the startup save can run before this part has run.
async function DLZMOD_save(force, io) {
  const st = (globalThis.dlzmodSave = globalThis.dlzmodSave || { busy: false, failed: false });
  const now = io.now ? io.now() : Date.now();
  // (undefined at the startup save, as this part's own state)
  if (DLZMOD_settingsState && DLZMOD_settingsState.setting) {
    if (force) io.setDirty(true);
    return false;
  }
  if (st.busy) {
    if (force) io.setDirty(true);
    // a save that never settles (sync -d on a stalled card) blocks the later ones: say so, once
    if (now - st.since > 30000 && !st.warned) {
      st.warned = true;
      console.error("dlzmod: [SAVE JSON DATA] a save has not finished for " + Math.round((now - st.since) / 1000) + " s, later saves wait");
    }
    return false;
  }
  if (!io.dirty() && !force) return false;
  st.busy = true;
  st.since = now;
  st.warned = false;
  try {
    const text = io.json();
    io.setDirty(false);
    await new Promise((resolve, reject) => {
      const stream = io.create(io.path + ".tmp");
      stream.on("error", reject);
      stream.on("finish", resolve);
      stream.write(text);
      stream.end();
    });
    await io.exec("mv " + io.path + ".tmp " + io.path);
    await io.exec("sync -d " + io.path);
    st.failed = false;
    return true;
  } catch (e) {
    io.setDirty(true);
    if (!st.failed) console.error("dlzmod: [SAVE JSON DATA] failed, retrying at the next save:", e && e.message);
    st.failed = true;
    return false;
  } finally {
    st.busy = false;
  }
}
