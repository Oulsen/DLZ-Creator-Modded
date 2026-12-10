// The state save (#355). Stock's save (the 3 s timer; once at the start when the data was created)
// writes srv_data.json.tmp with a write stream and, on its finish, runs mv and sync -d without
// awaiting them: a rejected mv was an unhandled rejection (node exits), and a save taking over 3 s
// let the next one truncate the .tmp while the first's mv was pending (a partial file moved into
// place, then "cannot stat"). Here one save runs at a time: a save due meanwhile is skipped and the
// dirty flag stays set, so the next tick saves. mv and sync are awaited; a failure is logged (once
// per run of failures) and leaves the dirty flag set, so the next tick retries. The .tmp is only
// opened again once the previous save's mv is done. A save busy for over 30 s is logged once (the
// later ones wait: a second write would truncate the .tmp under the first's pending mv). Same file, same JSON, same mv and sync -d.
// io: dirty() / setDirty(b): stock's flag; json(): the text to write; path: srv_data.json; exec(cmd):
// stock's promisified exec; create(path): fs.createWriteStream. A function-local state on globalThis:
// the startup save can run before this part of the script has run (a top-level const would not be set).
async function DLZMOD_save(force, io) {
  const st = (globalThis.dlzmodSave = globalThis.dlzmodSave || { busy: false, failed: false });
  const now = io.now ? io.now() : Date.now();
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
