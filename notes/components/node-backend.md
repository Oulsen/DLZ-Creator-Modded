# Node backend: server.js, app.js, data.js (`/srv`)

Owned by package `evolve-node` 3297. Overview and protocol: [architecture.md](../architecture.md).

## Files

| File | Size | What |
|---|---|---|
| `server.js` | 849 KB | Hub (service `evolve-node`). Webpack bundle: express + socket.io + data.js; app logic at the end (~offset 661000–709676) |
| `app.js` | 793 KB | The UI (service `evolve-app`), one line, runs in a browser *and* headless under jsdom |
| `data.js` | 14 KB | Shared definitions (`module.exports=`), inlined into both bundles: LITE detection, `chConfig`, enums (`E_PLAYER_STATE`, `E_PAD_MODE`, `E_FX_TYPE` ...), value scaling, colour tables, `createSrvData()`, `setLiteMode()` |
| `srv_data.json` | 98 KB | Live state (flat dict) |
| `index.html` | | Browser entry: loads `libs/socket.io.js` + `app.js` on a 1024x600 canvas |
| `emu.html` / `emu.js` | | "HW EMU" build with an emulated front panel and a "Connect to IP" prompt |
| `demo*.html`, `site_demo.js`, `server_demo*.js` | | Offline marketing demo (ports 8090/8091), not started by systemd |
| `presets_factory/` | | Factory presets: `ch comp del ds eq gate rev` |
| `presets/` | | User presets: `ch comp del ds eq gate rev snaps`, each made at its first preset (not owned by the package) |
| `bankPlayer/default/` | | Default sample WAVs; `loaded/` is the working copy |
| `srv.sh` | | Dev leftover: runs server.js in `screen` |

All [static].

## server.js

- Listens on **:80** (express + socket.io, `allowEIO3`) and **:89** (raw TCP), no host argument,
  so both bind to all interfaces.
- Routes: `GET /app.js` reads app.js fresh and prepends `window.LITE_MODE = 0|1`; everything else
  is `express.static(/srv)`; unknown paths redirect to `/`.
- No auth (`basic-auth-connect` is a dependency but unused).
- Message dispatcher `la()` (~@704176), command table `pa` (~@685501), state setter
  `globalThis.setDataKey` (~@677337), state save `Et()` (~@675402), startup load `_t()` (~@673346),
  preset read with user → factory fallback `Tt()` (~@676012). Offsets are approximate and only
  valid for build 1731.
- Shell-outs (`promisify(exec)`): `systemctl stop|restart dspserver`, `systemctl start upgraderun`,
  `systemctl restart evolve-app` (RESTART_GUI), `lsblk -OJ`, mount/umount under `/tmp/mnt/<dev>`,
  `parted`/`mkfs.vfat`/`dd` (FORMAT_*), `ip addr show eth0` every 5 s → key `ip`.
- Watches `/dev/disk/by-id` for media hot-plug; offers any `*.upd` found on media (a `find` for that
  ending; the version is read from the text after `evolveupdate`), and any chosen track ending in
  `.upd` (`MEDIA_SWITCH_TRACK`) [static]. The mod turns both off (`ca()`, [../updates.md](../updates.md) "From a USB drive").
- Commands: `pa[cmd](args, id, msg, send)`; `send` answers that client only; a returned
  `{rootResponse}` goes to that client, `{broadcastResponse}` to all. `la()` logs every incoming
  command with its args through `g()`, which prints only at `VERBOSITY >= 2` (unset on the mixer,
  default 1) [static]: mod code must never log a password itself.

### Network panel (mod)

The mod's Wi-Fi and SSH command (`DLZMOD_NET`) and its screen-only gate: [../mod.md](../mod.md),
"Network panel: Wi-Fi and SSH".

## State persistence

- In-memory dict, initialised by `createSrvData()` and merged with `srv_data.json` on start;
  transient keys reset, `version` always taken from the code.
- The start function `_t()` ("LITE MODE DETECTED", then the samples folder check, `createSrvData()`, the
  read of `srv_data.json`) is where the mod puts a staged settings load in place first
  (`DLZMOD_settingsStart`): [mod.md](../mod.md), "Settings download and load". [static]
- Saved every 3 s when dirty: write `srv_data.json.tmp` → `mv` → `sync -d`.
- **Overlapping saves** [static]: stock's save function (`setInterval(<save>,3e3)`, plus one forced call
  when the data was created at the start; no other caller) clears the dirty flag, writes the `.tmp` with a
  write stream and runs `mv` and `sync -d` through the promisified `exec` in the stream's `finish`
  handler without awaiting them, so its `try/catch` catches nothing. A save taking over 3 s lets the next
  one truncate and rewrite the `.tmp` while the first's `mv` is pending: a partial file can be moved
  into place and the second `mv` fails ("cannot stat"), an unhandled rejection, which ends node 18.
  Also a write stream's `error` event (disk full) has no handler. [device]: seen once, a restart of
  `faderlink` and `dspserver` while busy, 9 s later `evolve-node` exited with this error and systemd
  restarted it; `srv_data.json` was complete. The mod's fix (#355): [mod.md](../mod.md), "State save".
- To edit offline: stop `evolve-node` first, or it overwrites your changes within 3 s.
- Snapshot (`presets/snaps/*.json`) = flat dict of full keys (~733); channel preset = flat dict of
  relative keys (`eq.b1.freq` ...).

## Media and recording (server.js)

All [static].

- **Accepted media**: `lsblk -OJ`; a card/stick only counts as `INSERTED` when its `fstype` is
  `vfat`, anything else (exFAT, NTFS, ext4) shows as `NOTSUPPORTED`. Mounted under `/tmp/mnt/<dev>`
  with `ro,noatime` (+ `flush` for vfat), remounted `rw` when a recording starts.
  The mod also accepts `exfat` (`DLZMOD_mediaFs`, two patches on the status line; NTFS/ext4 stay
  `NOTSUPPORTED`). The mount has no `-t`, so mount(8) probes the type and the kernel loads
  `exfat.ko` itself (`CONFIG_EXFAT_FS=m`, alias `fs-exfat`, `/sbin/modprobe` = kmod in the rootfs)
  [static]; exFAT gets no `flush` (not an option there). FORMAT_* does not look at the type: an
  exFAT card formatted on the mixer becomes FAT32 [static].
- **Read-write remounts**: "permanent" (log `RW (Perm)`) at a recording or sample recording start,
  and at every start when a recordings folder exists (to finish `*.wav.unfinished` files with
  `wavfinalizer`); "temporary" (`RW (TEMP)`) for a rename or delete, with the back-to-read-only
  function 60 s later. That function waits for running renames/deletes, runs `sync` and logs
  `back to RO1` / `DONE RO`, but never runs `mount -o remount,ro`, and the end of a recording does
  not call it at all: stock, a medium with a recordings folder stays `rw` from the start until
  switched off, so the next start finds the FAT volume "not properly unmounted" [device]. Its
  "permanent" flag compares a mount point with a device path and so never matches. The mod
  remounts read-only itself (#98; [mod.md](../mod.md), "Media back to read-only").
- **FAT's dirty mark is sticky**: the FAT32 boot sector's state byte (offset 0x41, read with
  `od -An -tx1 -j65 -N1 /dev/mmcblk0p2`) is `01` after an unclean switch-off. Linux 5.10 sets it at
  every mount or remount `rw` and clears it at a remount `ro` or unmount, but leaves a volume that
  was already dirty at mount as it is (`fs/fat/inode.c`, `fat_set_state`), and warns "Volume was not
  properly unmounted" at each mount or `rw` remount. So once marked, a card keeps the mark and the
  warning until an fsck (a PC's "Scan and fix") clears it, however cleanly it is used afterwards
  [device: `01` across clean read-only switch-offs, `00` after a Windows scan and from then on].
- **An automatic fsck at startup was tried and dropped** (#98). `fsck.fat -a` (dosfstools 4.2, the
  card's own) truncates a file whose directory entry is shorter than its cluster chain, the usual
  shape of a recording cut off by a power cut (size 0 or the last flushed size), and frees the tail:
  `-f` only keeps chains no entry points to, as `FSCKnnnn.REC`. A cross-linked chain makes it free
  clusters of an intact file. It writes everything at the end (the dirty bit cleared next to last,
  FSInfo last) but without fsync, so writeback can store the cleared bit before the repairs. What
  it could repair safely (the mark, the free count, orphaned chains) changes nothing for the mixer,
  and a card it must not repair would stay dirty and be checked at every start (seconds, before the
  mixer software). Owners clear the mark on a computer, recordings copied off first (README, "SD
  cards") [static + PC: the card's fsck.fat under qemu on test images].
- **What a check costs** (#105, closed as not worth it). The card's `fsck.fat -n` (read-only) on a
  test image formatted as DLZDATA (`mkfs.vfat -F 32`, 120 GB: 32 KiB clusters, 3.66 million of
  them, a FAT of 14.6 MB twice), 88 % full with 2 GB recordings: ~27 MB of memory, the same when
  empty, since it follows the cluster count (~55 MB for 256 GB); 0.13 s on a PC, on the mixer an
  estimated 2-4 s per start [guess: 29 MB of FAT to read and 3.7 million entries on a Cortex-A7].
  A check on demand while the mixer runs would need that memory out of the 80-110 MB available and
  DLZDATA taken offline (not while recording), and could only say "check it on a computer", which
  the sticky mark keeps true [PC: the card's fsck.fat under qemu-user, max RSS minus qemu's ~10 MB].
- **Scan details**: a rescan runs when `/dev/disk/by-id` changes. Skipped (with their children):
  names starting with `mmcblk1`, mountpoint `/` or `/boot`, EFI partitions. Every other node with an
  `fstype` is a candidate; SD vs USB comes from lsblk `subsystems` (first `:mmc_host:platform` = SD,
  first `:usb:platform` = USB), not from the name. Keys for the UI: `sd`/`usb` (0 removed,
  1 inserted, 2 not supported), `sdCapacity`, `sdAvailable`, `sdTimeLeft`, `sdFormatStatus`.
  Booted from our card: p1 (`/`) is skipped and `DLZDATA` (p2, vfat) becomes "the SD card", so
  recordings land there. A card that is all ext4 shows as REMOVED (Format button disabled)
- **FORMAT** (`FORMAT_SD`/`FORMAT_USB`): no server-side confirmation (the popup is UI only). The
  disk is hardcoded: `mmcblk0` / `sda`. It zeroes the disk's first 32 KiB with `dd` (MBR and the
  Allwinner SPL at 8 KiB), makes a new msdos table with one FAT32 partition over the whole disk
  (`parted`), then runs `mkfs.vfat -I` on the old partition path (server.js, search `FORMAT_SD`). Booted from SD that is the running boot card:
  `patch.py` refuses `FORMAT_SD`, `patch.py` disables the button
- **Firmware**: on insert `find <mnt> -name *.upd`, newest file → `ca()` links it to
  `/tmp/upgrade.upd` and announces `FIRMWARE_FOUND` if newer than the `version` key; result markers
  `/root/.upgrade{success,fail,failcorrupt}`. Both disabled on the card by `patch.py`
- `FACTORY_RESET` only resets the sample banks and `srv_data` keys (keeping `*.mix`); it does not
  touch storage. No reboot/shutdown commands in server.js
- **Recording file name** (`REC_START`): folder `DLZ_Creator_XS_Recordings` (XS) /
  `DLZ_Creator_Recordings` on the chosen medium; the number is the first four-digit `REC_` number
  in a reverse-sorted listing of the folder, plus 1, i.e. the highest name in reverse sort order
  (server.js, search `REC_START`).
  Weak spots:
  - no check that the new name is free before recording starts
  - any shell error makes the helper return 1 (`REC_0001`)
  - the match is case-sensitive while FAT is case-insensitive: a `rec_0004.wav` is not seen, but
    `REC_0004.wav` then opens the same file
  - numbering restarts per card/folder (no device counter, no date), so names repeat across cards
  - after `REC_9999` the zero padding `"0".repeat(-1)` throws, so recording cannot start
  - `-m1` takes the first match in reverse sort order, not the highest number: a name that sorts
    after `REC_` and contains one (e.g. `old_REC_0002.wav`) wins, and the next name can be taken
  - an empty folder and a failed listing both end in the `catch` (grep exits 1 on no match)
  - `A()` does not await `ue()` (the `mkdir -p`), so the listing can run before the folder exists
  Which of these caused a reported overwrite is not known [guess].
  The UI only offers Settings → Recording / Routing → Disk Recording: Stereo / Multitrack + Stereo
  (`settings.rec.mtk`). `settings.rec.poly` has no UI, defaults to 1 and is 1 in the dump (as is
  `mtk`) [static]: multitrack is then one 14-channel WAV (dspserver.md) [device]. Only with `poly=0`
  (hub key only) is the name a folder (`REC_NNNN/track_N.wav`), whose tracks `sa()` renames to the
  channel names 2 s after stop. Stock keeps no counter: the
  folder listing is the only source of the number.
  The mod's recording names (`REC_0042_otter`, counted across both media): [../mod.md](../mod.md),
  "Recording names".
- **Sample recorder names** (`SAMPLE_REC_STORE`, "keep"): `SAMPLE_REC` remounts the medium
  read-write, makes `Recorded_Samples/` on it and records the take into `bank_recorder.wav` there;
  on keep, `SAMPLE_REC_STORE` names it `RS_NNNN.wav` with the same helper as the recording name
  (pattern `RS_[0-9]{4}[._]`), sets `sample.rec.file` to that path, waits until dspserver clears it
  and points the pad (`<bank key>file`) at the file. The recording name's weak spots apply, except
  that `padStart` keeps working after `RS_9999` [static: server.js, search `SAMPLE_REC_STORE`].
  The mod's sample names: [../mod.md](../mod.md), "Sample names".
- **Refused starts** (server.js, search `REC_START`, `HWREC`, `E_REC_STATE`; all [static]; the free-space
  check is in `ye()`): nothing tells the owner why a recording does not start.
  - The screen's record button (app.js, search `E_CMD.REC_START`): with no medium for the destination
    it is the timer button (stock design, `REC_START` is never sent); a medium that is not supported
    (`sd`/`usb` = 2) or `recState` FULL (5) greys it out, and its release does nothing; the red
    state label already says DISK NOT READABLE or CARD FULL. Otherwise it sends `REC_START`.
  - The record key (`HWREC`): with One Tap Record (`settings.rec.onetap`) and the destination
    `INSERTED` it starts (READY), resumes (PAUSED) or pauses (ACTIVE); with no usable medium, or
    FULL, nothing happens. Without One Tap it only toggles `hw_rec_ban` (the record panel) and
    runs `ye()`.
  - `A()` (the start itself): `ce()` gives the medium's mount point ("-" when there is none), the
    read-write remount `de()` runs `mount -o remount,rw`: on a write-protected card it fails (util-linux
    says "is write-protected") and `A()` throws before `recFile` is set. A throw from `REC_START`
    goes to the command dispatcher; the record key calls `A()` without a catch, which in node 18
    would end the process (a restart by systemd) [guess: not seen]. Nothing is sent to the UI in any case.
  - `ye()` (free space; runs with the record panel shown, at a stop and from the record key): `df` of
    the mount, time left = free / (1152 kB per s and channel, 2 or 14) minus 60 s; 0 sets `recState`
    FULL (and stops a running take), so a card with under a minute free starts a take that ends at
    once, with the label CARD FULL as the only sign. FULL is cleared when time is left again.
  - The mod's message: [../mod.md](../mod.md), "Recording refused".
  - The sample recorder (`SAMPLE_REC`) has its own remount and no such check; not covered.
- The path goes to dspserver as key `recFile`; dspserver writes the WAV itself (see
  [dspserver.md](dspserver.md), split at 2 GB).
- **Split recordings as one file** (#22, `dlzmod-server-join.js`; the recordings download itself is #26,
  [../mod.md](../mod.md)): `GET /dlzmod-rec/<sd|usb>/<recordings folder>/<stem>/joined` sends the pieces
  `<stem>_1.wav` .. `<stem>_N.wav` ([dspserver.md](dspserver.md), "Recordings") as one WAV named
  `<stem>.wav`, joined while it streams: nothing is written on the mixer, nothing buffered beyond a
  64 KB read. A group is N >= 2 pieces numbered without a gap (no leading zero), every piece but the
  last at least 2e9 bytes, a margin under dspserver's 2 GiB (so an owner's own `foo_1.wav` / `foo_2.wav` is none), each a plain RIFF/WAVE
  whose chunks are walked (fmt before data, data inside the file, a whole number of frames) with the same
  fmt chunk in all. Anything else is a 404 for the joined route, the pieces stay downloadable on their
  own. The header is generated: RIFF when the file stays under 4 GiB, else RF64 with a `ds64` chunk
  (riff size, data size, sample count; the RIFF and data sizes `0xFFFFFFFF`), then fmt and the first
  piece's LIST, then `data`; the audio of each piece follows in order, one zero byte after an odd length.
  Content-Length is the header, the audio and that byte. Range, `If-Range`, `ETag` (from the pieces'
  names, sizes and times) and HEAD are handled by the route itself, one range per request. Same rules as
  the single download (`DLZMOD_recHttp`, behind the remote gate): pairing, 503 while recording, cut off
  when a recording starts (`DLZMOD_recWatch`, and a check before each 64 KB read), pieces opened
  without following links, a piece that changed since the plan ends the connection. The list
  (`GET /dlzmod-rec`) carries each group as `joined` next to `files`, left out while recording (no
  piece is read then). The browser's Media page offers it: [../mod.md](../mod.md), "Recordings to a
  computer". Tests: `install/server-mod/tests/join.js`; the RIFF and RF64 outputs also read by
  Python's `wave` / ffmpeg 4.4 in WSL [static, on synthetic files]. How players take the RF64 file
  (Audacity, Reaper) is to confirm on the mixer's own recording [guess].
- **Boot mute** [static]: when the state is loaded and the marker `/tmp/init-done` is missing (every
  boot), server.js sets `Bleep.sample.mute=9` and parks `settings.bt.enabled` at 0. The graph mutes
  every mic, player and virtual strip while that key is non-zero (each strip's `mute` also looks at
  `Bleep.sample.mute`, in `mixergraph-dlzlite.js`); only the master is not held. On `GUI_LOADED` (sent by app.js at the
  end of its init) the handler writes the marker, sleeps 5 s, restores Bluetooth, sleeps 3 s and
  unmutes. So inputs come up ~8 s after the UI: the "mic ~7 s late" seen on the device. Deliberate,
  probably against pops from codecs, preamps and the BT module [guess]. If `GUI_LOADED` never
  arrives, every strip stays muted until reboot [static]. A restart of evolve-node alone skips the
  mute (marker still there), but on stock Bluetooth goes off and stays off, and that is saved as the
  setting: it is parked at every start of server.js and given back only where the marker is written
  [static]. The mod keeps it as it was when the marker is there (`DLZMOD_btAtStart`). Such a restart
  also resets what belongs to a running take (`recState`, `recFile`, `timerState`, the player), so a
  recording ends there; whether dspserver closes its file then is open [guess: as at a stop].
- **Pads**: `PADPRSD` is ignored while `lock` is set. Pad modes `E_PAD_MODE` SAMPLE/CONTROL/FX;
  control modes `E_PAD_CONTROL_MODE`: `censor mute locals intercom fade ducking` (with
  `ctrl.hold` = momentary vs. latching). A new pad action needs a case here plus the pad editor in
  app.js.
- **Stop active pads** (`STOP_ACTIVE_PADS`, used by stock's setup wizard only): stock compares a string channel index
  plus 1 with the hand-muted digits, so it unmutes channels muted by hand too [device]; the mod patches that. It also
  leaves a latched mute pad's `.active` at 1 [static].
- **Ducking**: the ducking pad sets `pad.ducking` and `autoDucking` (the graph key). The setting
  `settings.rec.autoDucking` sets both to its own value and keeps the ducking pad lit, so ducking can
  stay on without a pad. Stock never shows that setting: app.js has its text (`lang.AUTO_DUCKING`,
  "Auto-Ducking") and its default, but no widget uses either [static]. The mod shows it on the pad
  editor's Ducking page as "Always on" (#18, [../mod.md](../mod.md)).
- **NDI name**: key `settings.ndi.devicename` (default "DLZ Creator XS", "DLZ Creator" on the
  full-size). Stock's NDI settings already edit it: the button under the "NDI Output Name" label
  shows the current name and opens the on-screen keyboard; an empty input changes nothing (app.js,
  search `lang.NDI_OUTPUT_NAME`) [static].

## app.js

- Detects Node vs browser. Under Node: builds a JSDOM, fakes `offsetWidth=1024`,
  `DRAW_STREAM=1` (any OS but win32), `NODE_FPS=30`.
- Connects to the hub on **TCP 89** (flags `$NET.usePipeForNode` and `usePipePort` set at startup,
  `initPipe` ~@277848),
  not socket.io. In a browser it uses socket.io to the page host.
- Rendering: wraps the canvas context (`wrapObject`), queues every call/property set as
  `{obj,call,args}`, writes one JSON array per frame + `{"obj":"ctx","call":"drawFrame","args":[]}`
  to the FIFO `/tmp/glesgui`. See [glesgui.md](glesgui.md). The write (`wstream`, a global
  `fs.createWriteStream`) ignores `write()`'s return value: when glesgui reads slower than app.js
  draws, the frames wait in app.js's memory without a limit and the screen falls further behind
  (`wstream.writableLength` says how much waits) [static].
- Input: WebSocket to `ws://127.0.0.1:8011/`; `DOWN_x_y`/`MOVE_x_y`/`UP_x_y` → `Events.eventPointer*`.
- Readable globals survive minification: `$CFG $NET Events Settings DBG UI`. State keys and command
  names are plain strings.

### Flags (top of app.js)

`DEPLOY=1 VUDEMO SITE_DEMO PIPELINE NO_HOME NO_NETWORK EMULATE_SRV_RESPONSE NODE_API NODE_FPS=30
HAVE_NDI=1 HAVE_NDI_FULL=0 HAVE_STREAMING=0 HAVE_TIME=0 OVERLAY_KEYBOARD=0 HAVE_LANGS=1`.
Debug: `DBG={dev,widgets,data,network,events,...}`, `PIPELINE_DEBUG` / `P_DEBUG(ms)`.
Whether the `HAVE_*` flags unlock anything without native support is unknown [guess].
`HAVE_TIME` is only defined; no other use was found [static].

### Look and meters

- One palette object `var Color={transparent, black, ..., vuGrad, eqBands, padFx}` (100 names; an
  older, smaller `Color={...}` earlier in the file is overwritten by it), right after it
  `Color.samples` and `Color.knobs` built from its colours; 88 names in use, 1223 uses. ~460 colour
  values are written into the code outside it (226 distinct: `#666666` borders, `#303030`/`#393939`
  tracks, `#1a1a1a` strip panels, `#888888` text ...) [static]. Widgets copy their colours when they
  are made (86 `this.x=Color.y`, plus option objects), so changing `Color` after the pages are built
  changes nothing on screen; Mackie's own language choice restarts the screen for the same reason
  [static + sandbox]. Every drawn colour passes `fillStyle`/`strokeStyle`, so a colour swapped there
  changes the screen at the next repaint (`app.update()`) [sandbox]. The mod's themes: [../mod.md](../mod.md), "Themes and colours".
- On the mixer every drawing call goes to glesgui through `wrapObject` (`$CFG.ctxPipeline`): methods
  are recorded, property sets (`fillStyle` ...) pass a setter that records them [static].
- The knob rings' colours (`K.N.color`) are `Color` values from each knob's `control.color`
  (`Color.reverb`, `Color.main` ..., `getAuxColor`), set in `RightPanel.setData`/`setUser`/
  `recallUser` [static].
- `VU_GRADIENT` is off when app.js runs under Node (`$ENV.isNode`): the meter gradient (`Color.vuGrad`, green → yellow → red) is drawn
  only in a browser; the device draws solid `Color.green` [static]. Probably a NanoVG performance
  choice [guess].
- Meter data arrives as the hub's `VU` command (`parseVuData`); the graph offers pre-gain,
  post-gain, dynamics and post-fader groups per strip (see [mixergraph.md](mixergraph.md)). Per
  strip type the message carries `<type>.pre` (before the gain), `.gain` (after the gain, before
  the fader) and `.post` (after the fader), one byte per channel, value = byte / 254 [static]. The
  master (`m`) has no `.gain`, and its `.post` is taken before the master fader
  ([mixergraph.md](mixergraph.md), "The master has no tap after its fader") [static + device].
  Stock draws `.post` as the bar (its clip light follows that bar, `autoClip`), keeps `.pre` as an
  undrawn second value and uses `.gain` only for the selected strip's gain meter on the Setup
  page [static].
- `VUMeter` can draw a second, dimmer bar behind the main one (`havePre`, `fillStylePre`,
  `setValue(main, second)`); stock never turns it on [static]. The mod uses it for its meter modes ([../mod.md](../mod.md), "Mod settings").
- `modVuByDb(v, db)` adds 1/80 per dB, so the meter is dB-linear over 80 dB, with 0 dBFS at the
  top [device: test tones at -6 and -30 dBFS].
- **Unused spectrum (RTA) overlay**: two widgets can draw a spectrum behind their curve (`setRTA`,
  `paintRTA`, `paintRTAoverlay`, `resetRTA`): the parametric EQ curve (overlay on, data clears
  itself 250 ms after the last update) and a 31-band widget with keys `peak.0`-`peak.30` (overlay
  off, 200 ms). The meter code has `parseRTA` (base64 bytes, value = byte / ~240), an uncalled
  `demoRTA` (100 points; `startRTAdemo` runs at start-up but only ticks the meters) and an empty
  `putRTA`; the network layer keeps `"RTA"` next to `"VU"` out of its log.
  Nothing calls `setRTA`, `server.js` never mentions RTA and the graph has no analyser block
  ([mixergraph.md](mixergraph.md)), so the overlay never shows [static]. Probably shared code from
  another Mackie product [guess]. The mod feeds the EQ curve's (#131, [../mod.md](../mod.md)).
  `setRTA` takes an array of 0..1 values (or a string, byte / 255), spread evenly over the curve's
  20 Hz - 20 kHz; with `rtaOverlay` off `paintRTA` draws them in the widget's own paint [sandbox].
  On the mixer that `paintRTA` (not used by the mod, which draws a line, #217) fills only down to the middle line (it strokes, then fills the same
  path, and glesgui uses the path up with `stroke()`) [device]; each `setRTA` (and each `update()`) redraws the whole
  widget.
- **The top sheet** (`fctx`, the overlay canvas popups draw on, `mWidgets`): a widget's `update()`
  leaves it alone, a full `drawAll` clears it. On the mixer `clearFgRect` clears all of it whatever
  the rectangle, and its commands go out with the next `ctx.drawFrame` (`needDrawFrame`) [static].
  All its commands pass `wrapObject`, so the mod knows when it is empty and leaves that clear out then (#243,
  `DLZMOD_fgClear`, [glesgui.md](glesgui.md)). Connecting to glesgui drops what was waiting to be sent and draws everything
  (`canvasWebsocket.onopen`), so the mod counts the sheet as unknown again there.
  Drawing there ~28 times a second (a spectrum: one fill, one line) made the screen lag far more
  than redrawing the whole EQ widget as often [device]: no faster path for animation.

## Patchability

- No source maps, mangled locals, one-line app.js. Patching by **string anchor** (state keys,
  command names, flag names) is practical; offsets are not stable across builds.
- Reload: browser = refresh; on-device UI = `systemctl restart evolve-app` (DSP keeps running);
  hub = `systemctl restart evolve-node`. A restart of the hub leaves the screen running (app.js
  reconnects) but the knob lights blink once, as during an update [device, 2026-11-02]; likely
  faderlink reconnecting and getting the whole state again [guess]. The screen does **not** send
  `GUI_LOADED` again on that reconnect (app.js sends it once, from startGUI) [static], so the mod takes
  the screen from its port-89 connection (`DLZMOD_screenConnect`, #343), not only from `GUI_LOADED`:
  the update question after an upload, `DLZMOD_RELEASE_STATE` and the update dot depend on it. The
  connection gets the release state right away (the dot's online state then follows the network
  again); another local client on :89 (a tool over SSH, the sandbox's `pair.js`) is the screen only
  while it is open, its close hands back to the newest connection still open. Every
  `DLZMOD_RELEASE_STATE` carries the server's run mark (`run`) and, for the request that caused it, the
  page's `ref` (#345): a check or download the screen asked for ends on its own answer, or on the first
  state of a server that started again since, not at its timeout
  [device, XS: after `systemctl restart evolve-node` an upload from a paired browser got the Install
  question on the screen; static + unit tests for the rest].
- The `/app.js` route already prepends code: a natural injection point for flags.
