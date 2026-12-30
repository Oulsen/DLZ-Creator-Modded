// This part: the keys a snapshot or an older state lacks, filled in as stock's behaviour, and those a snapshot must
// not carry.
// A snapshot saved with three bands has no band 4 keys, and loading sets only the keys it has: the
// band would stay as it is. Such a snapshot means the band flat. Its values are the state's own (dB),
// per channel on its own: a file may be cut short. The same for Hear Solo (a.N.dlzmodSolo): a
// headphone in a snapshot without it means stock's solo, on headphone 1 only. The same for a stereo
// strip's own source (<strip>.dlzmodSrc): without it the strip takes the snapshot's src, as Mackie's
// (-1); the pads their pads only, Keep Pads on (found by s.pan: Mackie's SNAP_SAVE leaves every *.mix
// out of a snapshot), and not muted (stock's hub keeps no mute of the pads from the screen).
function DLZMOD_snapEq(snap) {
  DLZMOD_snapMoment(snap);
  for (const k of Object.keys(snap)) {
    const m = /^((?:[ipv]\.\d+\.|[sm]\.)eq\.)b1\.gain$/.exec(k);
    if (m && !(m[1] + "b4.gain" in snap)) snap[m[1] + "b4.gain"] = 0;
    const a = /^a\.(\d+)\.send2usb$/.exec(k);
    if (a && !(`a.${a[1]}.dlzmodSolo` in snap)) snap[`a.${a[1]}.dlzmodSolo`] = a[1] === "0" ? 1 : 0;
    const s = /^([pv]\.\d+\.)src$/.exec(k) || /^(s\.)pan$/.exec(k);
    if (s && !(s[1] + "dlzmodSrc" in snap)) snap[s[1] + "dlzmodSrc"] = -1;
    if (k === "s.pan" && !("s.dlzmodPads" in snap)) snap["s.dlzmodPads"] = 1;
    if (k === "s.pan" && !("s.mute" in snap)) snap["s.mute"] = 0;
  }
}

// Keys that say what goes on at the moment, no settings: whether the mixer sleeps (the server's own switch: set
// from a file, the screen would be dark and awake, or lit and drop every touch), the channel the EQ page measures,
// and the version the update dot was cleared for
function DLZMOD_momentKeys() {
  return ["dlzmod.sleep", "dlzmod.rta", "dlzmod.updateSeen"];
}

// a snapshot about to be loaded (older ones have them) or saved (patch.py)
function DLZMOD_snapMoment(snap) {
  for (const k of DLZMOD_momentKeys()) delete snap[k];
}

// Ducking's settings (the pad editor's Ducking page; graph-mod/dlzmod-graph.js reads them),
// global like settings.rec.autoDucking: put into Mackie's defaults next to that key (patch.py), so
// they are in the state from the start (a graph binding with a key not set would never apply, and
// the strips would never duck), out of snapshots, and set back by a factory reset. Stock's values:
// mic 1 the trigger at -25 dB (threshold 0.5), every strip ducked by -15 dB (depth 0.6) at stock's
// speed (1). Both models' strips: the keys of a strip a model has not are never read.
// app-mod/dlzmod.js has the same list (DLZMOD_duckKeys; test-dlzmod.js checks they match)
function DLZMOD_duckKeys() {
  const k = { "dlzmod.duck.depth": 0.6, "dlzmod.duck.threshold": 0.5, "dlzmod.duck.speed": 1 };
  for (let i = 0; i < 4; i++) k[`dlzmod.duck.src.${i}`] = i === 0 ? 1 : 0;
  for (const s of ["i.0", "i.1", "i.2", "i.3", "p.0", "p.1", "p.2", "v.0", "v.1", "s"]) k[`dlzmod.duck.on.${s}`] = 1;
  return k;
}

function DLZMOD_duckDefaults(data) {
  Object.assign(data, DLZMOD_duckKeys());
}

