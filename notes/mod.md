# What the mod changes on the card

Everything the mod adds to or changes in the copy of Mackie's system on the card, per topic, with
the accepted risks. The ground rules and brick risks behind it: [modding-guide.md](modding-guide.md).
Updates and releases: [updates.md](updates.md). The installer that builds the card:
[installer.md](installer.md). Mackie's own behaviour: [architecture.md](architecture.md),
[system.md](system.md) and `components/`. Confidence tags: see [architecture.md](architecture.md).

Where it lives: `install/card-core.sh` builds the card (used by the installer, `build-sd.sh` and the
update package), `install/apply-mod.sh` places the mod's files (shared with the drop-in update),
`install/patch.py` patches `server.js`, `app.js` and the XS audio graph (`mixergraph-dlzlite.js`) by
string anchor (each patch has a label, e.g. "firmware:", "files:", "network:", "eq spectrum:"),
`install/server-mod/` and `install/app-mod/` (one script each, in parts per feature that `patch.py`
joins in the order of the folder's `parts.txt`; the first parts are `dlzmod-server.js` and `dlzmod.js`)
and `install/graph-mod/dlzmod-graph.js` hold the mod's own code that the patches call,
`install/sd-system/` the units and udev rules.

## Units and rules on the card (`install/sd-system/`)

| File | What it does |
|---|---|
| `dlzmod-emmc-ro` + `.service`, `60-dlzmod-emmc-ro.rules` | The eMMC and its boot partitions read-only before any other service, and again the moment an MMC device appears later (it is probed asynchronously). Guards |
| `dlzmod-cardcheck` (from the `flash-fpga` drop-in) | The card gate below. Guard |
| `flash-gd32`, `upgradedaemon`, `upgraderun` drop-ins | Mackie's GD32 flasher and both updaters never run from the card. Guards |
| `dlzmod-grow-data` + `.service` | First boot: grows `DLZDATA` to fill the card; later boots stop at once (`/var/lib/dlzmod/dlzdata-ready`) |
| `dlzmod-update` + `.service` | The drop-in update ([updates.md](updates.md)) |
| `dlzmod-clock` + `dlzmod-clock.service` | Gives the kernel the time zone's offset (#9, `zone`: `hwclock --systz --utc`) before the floor and again when the offset changes (summer time; see "Time zone"). Keeps the clock going forward over a power-off (#1): `dlzmod-clock.service` saves the time to `/etc/fake-hwclock.data` every minute and once more at its stop (a TERM, in the same process, so two saves never race; written next to it, then renamed), and after each save its sign of life to `/run/dlzmod-clock` ("A failing card" below). The floor, once per start: `dlzmod-update` calls `dlzmod-clock floor` on DLZDATA while it has it mounted read-only (its own mount, unmounted by its exit trap), before the mixer software; it moves the clock just past the newest file there when that is at most 2 min ahead (written after the last save, which is at most a minute old; further ahead = written elsewhere, a computer in another time zone or with a fast clock, ignored); it reads the file times raw from DLZDATA's folders in one pass (#234), falling back to `find` for what it cannot read; a search over 10 s gives no answer (how long it takes: "Clock", "The floor's search time"). Not a unit of its own: one with the default dependencies waits for `basic.target` (~16 s) and, ordered before Mackie's units (`DefaultDependencies=no`, ~9.5 s), would hold them back as long (#141), and the updaters on the cards refuse a unit without them (`shape_ok`). Cards updated from v0.3.0 or older get the floor from the first start of the new updater on. fake-hwclock stays stock: its load at sysinit, and its in-place save at a clean shutdown after ours (a power cut in that moment leaves an empty file: the clock then stays at systemd's build time, as stock; no drop-in for it, because the updaters on the cards only accept drop-ins for the units in their allowlist, `allowed` in `dlzmod-update`). A forward-only clock, not the right time ([system.md](system.md), "Clock") [static; `tests/clock.sh`]. On the dev card [device, 2026-10-28]: after each of 3 power-offs within seconds of a recording, fake-hwclock loaded the last save and the floor moved the clock 7, 34 and 55 s past the new recording, which sorted after the older ones; the floor took 0.5-0.8 s, the updater was done at ~11.6 s and Mackie's node processes started at ~11.7 s, before `basic.target` (~14.8 s), as without the floor; the saver ran from ~15 s and saved every minute; online, chrony then stepped the remaining 17-43 s |
| `dlzmod-bootlog` + `.service` | The syslog of the last 4 SD-system starts (this one included, with its report), for `DLZDATA/dlzmod-logs/`, readable in any card reader ([modding-guide.md](modding-guide.md), "Dev loop"). Not a step of the start since #136: `dlzmod-bootreport` starts it at its end; it writes only to `/run/dlzmod-bootlog/`, and server.js copies the file to the card (`DLZMOD_bootlogCopy`, like the update upload: through the queue of remounts, not while recording, temp file, fsync, renames, read-only again after it). Before, it mounted DLZDATA itself at ~10 s, where starts hang (#81): a start that froze during the copy left a broken FAT chain in its own file, and the next start's rename hit `fat_free_clusters: deleting FAT entry beyond EOF`, the kernel set DLZDATA read-only, and the script still logged "wrote" [device] |
| `dlzmod-netlog` + `.service` | For development cards (#136; installed on every card, idle without its setting file): the journal of the start (RAM, kernel lines included) sent line by line over UDP to a PC, so a start that hangs before its log reaches the card leaves one on the PC. Off without `/var/lib/dlzmod/netlog` (`<IPv4> <port>`, written by `dev/netlog.sh`); waits for a route (Wi-Fi at ~15-25 s), then sends everything since the start and follows. The kernel has no netconsole (`CONFIG_NETCONSOLE` not set) [static] |
| `dlzmod-pinlog` + `.service`, `dlzmod-diagsnap` | Diagnostic Logging (#302; installed on every card, idle without its marker `/var/lib/dlzmod/diag-on`): the pin log and the snapshot, see "Diagnostic Logging" below |
| `dlzmod-bootreport` + `.service` | One report per start in the syslog (so in the next boot log copy), written once the start is done (the script waits at least 90 s, at most 5 min from its own start a few seconds after `basic.target`; not ordered after `multi-user.target`, so a start that hangs between `basic.target` and it still gets a report naming the waiting jobs; a hang before `basic.target`, or power off within those first 90 s, gets none, #180) at the lowest priority, `Type=exec` so nothing waits for it: `systemd-analyze` times, the critical chain of `multi-user.target`/`dspserver`/`glesgui`, the 15 slowest units, each mixer and dlzmod service's start, restarts and state, failed units, the audio chips' start from dspserver's own lines (they are priority info, so a chip that does not answer is not among the warnings; lines that differ only in their numbers, like the retries, collapse into one and a count; the first 30 lines, then the failure lines whatever comes before them), the card (ext4's error count, read-only or not, what the check before the start said), the start's warnings and errors (first 100, without the bodies of kernel stack dumps: their `CPU: ... Tainted` line stays). Its lines start with `dlzmod-bootreport` (#136). On the device [device]: the report comes ~2.5 min after power-on, because the start counts as done only when the stock `systemd-networkd-wait-online` gives up (2 min; the mixer itself is up at ~24 s); ~180 lines, all in the syslog (no rate limit hit); the stack dump filter took one start's warnings from 142 lines to 48 |
| `dspserver` drop-in: line-buffered stdout | `LD_PRELOAD` of coreutils' `libstdbuf.so` with `_STDBUF_O=L` (what `stdbuf -oL` does; stock's `ExecStart` kept), so dspserver's own lines reach the log as they are written ([components/dspserver.md](components/dspserver.md), "Log and audio chip start") (#136). Works on the device: the chip start lines are in the log at ~27 s of every start [device] |
| `dlzmod-wait-hub` (from the `dspserver` drop-in) | dspserver waits until server.js listens on port 80, then until glesgui is past its stops (#239, its `/dev/dri` file; 50 s at most in all). If dspserver is done before server.js, the mixer has no audio and ignores REC until a restart, although dspserver does retry its connection (#257, `components/dspserver.md`). Stock gets the order by luck of timing; a slow first boot flips it [device] |
| `glesgui`, `evolve-node`, `evolve-app` drop-ins | Normal scheduling (`other`, priority 0, nice -20 kept) instead of stock's real-time FIFO 20, which let glesgui and node starve the rest of a start ([system.md](system.md), "Scheduling") (#140). An update checked by a v0.2.0 updater leaves them out (its allowlist); the new updater places them at the next start without an update file (also one that went missing), effective the start after ([updates.md](updates.md)) |
| `dlzmod-restart-pace` (from the drop-ins of `glesgui`, `evolve-node`, `evolve-app`, `weston-mackie`, `dspserver`, and `dlzmod-faderlink`) | A program that keeps crashing is started again for ~5 min, with a growing pause ("After a crash" below) |
| `dlzmod-update`, `dlzmod-grow-data` drop-ins | `DefaultDependencies=no` with `After=sysinit.target` and the shutdown ordering, so these two no longer wait for `basic.target` (the FPGA load) and Mackie's node processes, ordered after them, start when stock starts them: the mixer view ~7-9 s sooner [device] ([system.md](system.md), "Boot and services") (#141). Brought and placed like the scheduling drop-ins; the updater takes them only with its own text |
| `90-dlzmod-usb-wifi.rules`, `70-dlzmod-wifi-zerocd.rules` + `dlzmod-zerocd-eject` | USB Wi-Fi stick support (below) |
| `ssh.service.d/dlzmod.conf` | SSH only when turned on from the screen (below) |
| `faderlink.service.d/dlzmod.conf` + `dlzmod-faderlink`, `dlzmod-btname` | The Bluetooth name (#17, "Bluetooth Name" below): faderlink starts through `dlzmod-faderlink`, which runs stock's faderlink, or once a copy with the owner's name. The drop-in's own line falls back to stock's faderlink when the script is missing or dash cannot read it (`sh -n`: a broken script would fail every start, into faderlink's start limit, and dspserver with it). Delivered like the #140/#141 drop-ins, and pinned like #141's (`shape_ok`: a package's copy only with exactly `FADERLINK_CONF`'s text): an update checked by an updater from before v0.8.0 leaves the drop-in out, the new updater places it from its own text (`FADERLINK_CONF`) at the next start without an update file, effective the start after |

The 8 guards are hash-pinned in the updater: a package that changes one needs a full install.

## Patched in server.js and app.js

- **Firmware updates and Format SD refused** (`server.js`): the card is never wiped from the
  screen (`FORMAT_SD` targets `/dev/mmcblk0`, the boot card) and no Mackie firmware runs from the
  card; the buttons are disabled in `app.js`. Never re-enable either.
- **File commands only from the mixer's own screen** (#47): stock's file commands take paths and
  names from any client and use them as root without a check [static], so any device on the network
  could delete, move, write or read any file, including the mod's own guards. Now:
  - deleting and renaming (recordings, presets, snapshots): from the screen, and from devices paired
    with the PIN (#48, `DLZMOD_PAIRED_FILES`); for those, recordings only inside the recordings
    folders (`DLZ_Creator_Recordings`, `DLZ_Creator_XS_Recordings`) on the SD card or the USB stick
  - the Bluetooth name (`DLZMOD_BT_NAME_SET`) and the theme and its colours: from the screen and from paired devices
    (`DLZMOD_PAIRED_TOO`, `DLZMOD_lookRefusal`)
  - loading samples from a path, formatting the USB stick, a factory reset (`FACTORY_RESET`,
    `RESET`) and restarting the screen (`RESTART_GUI`): only from the screen (`DLZMOD_SCREEN_ONLY`).
    `RESTART_GUI` runs `systemctl restart evolve-app`; `evolve-app.service` has `Restart=always` and
    systemd's default start limit (5 in 10 s), so a few in a row leave the screen dark until a power
    cycle [static]
  - the System Lock PIN (key `lock`): set, changed or removed only from the screen
  - installing a mod update (`DLZMOD_UPDATE_APPROVE`, #65) and restarting for it (`DLZMOD_UPDATE_RESTART`,
    #457) only from the screen, always (also not from paired devices): [updates.md](updates.md), "The
    question before an update"
  - for everyone: a command's name must be text, a list of messages holds no lists, and preset
    folders only Mackie's own (`ch comp del ds eq gate rev snaps`), and names
    plain names (no `/`, `\`, NUL, `.` or `..`) where stock uses them raw; saving keeps stock's own
    clean-up, so "AC/DC" and "Vocals..." still save
  - from other devices: a pad's commands only for a pad's own key; a track to play only from the SD card or the USB stick; path-carrying hub
    keys and track names refused; no `PRESET_WRITE` into `snaps` (a snapshot's keys are set by the
    server itself on load, past the key check)
  - `wavfinalizer` runs without a shell (stock put each `*.wav.unfinished` name unquoted into a shell
    command, so a name with `;` ran as root); names with spaces now get finalized too
  - HTTP refuses `*.orig` (the unpatched originals `patch.py` keeps in `/srv`) and the atomic-write
    temp files; unknown commands get `data:false` instead of silence
  Accepted: snapshots are not filtered on load (snapshots saved on the mixer may hold pad sample
  files), but for the mod's keys that are no settings (`DLZMOD_momentKeys`: asleep or not, the channel the EQ page
  measures, the update dot), left out when one is loaded and saved. `srv_data.json` and the presets are no longer served to other devices (#45, below).
- **Remote Control** (#45): control from other devices, below.
- **Media back to read-only** (#98): stock remounts the SD card's DLZDATA or a USB stick `rw` to
  record, rename, delete or finish half-written recordings, and never back
  ([node-backend.md](components/node-backend.md), "Read-write remounts"), so a switch-off could
  damage the card. The mod (`DLZMOD_roLater`, patched into the end of a recording, the sample
  recorder's stop and stock's back-to-read-only function) remounts every writable FAT medium under
  `/tmp/mnt` read-only about 10 s later (a rename or delete: after stock's 60 s), once nothing
  records, is paused or has a sample take still to keep or store (`sample.rec.file` set: the sample
  recorder's state stays at keep/discard after a store) and nothing was remounted `rw` or finalized
  in the last 10 s (counted from when the remount is done); otherwise, and when the kernel refuses
  because a file is still open for writing (EBUSY), it looks again every 10 s. Every remount runs
  through one queue (`DLZMOD_rw`), so a recording that starts during a read-only remount waits for
  it and gets its `rw`; a remount that hangs (a pulled stick) holds the queue up for 40 s at most
  and counts as not done after 35 s for all media together, so the looking goes on without a second
  mount for that medium while the first still hangs. A rename or delete always remounts
  `rw` (stock skipped it while its own flag said writable), and waits for that remount before
  stock's 500 ms (stock did not wait); a failed `rw` remount is logged (`dlzmod: read-write
  remount:`), where stock's un-awaited call would end node 18 as an unhandled rejection. A recording
  refused for want of a free name sends the medium back read-only like a finished one [static]. No stock write needs the old
  always-writable state: server.js writes to the media only through those remounts (record, sample,
  rename, delete, the start's finalizer) and in the multitrack renames 2 s after a stop; its other
  writes go to the system (`/srv` presets, `srv_data.json`, the bank player's defaults) and `/tmp`
  [static, the dump's server.js]. Measured on the XS dev card [device]: read-only again 12-13 s after the start's
  remount, 10.3 s after a recording stopped, 10.2 s after a sample was kept, exactly 60 s after a
  rename or delete (also a rename while already read-only); after a recording and a switch-off the
  next start finds the FAT volume clean (state byte `00`, no warning). Side effect: a rename or delete
  that comes while a read-only remount runs waits for it (the queue's 40 s at most). Not covered: a card already marked dirty stays marked until an fsck
  ([node-backend.md](components/node-backend.md), "FAT's dirty mark is sticky").
- **Recording names** (#27, #34, #35): `REC_<number>_<animal>.wav`, e.g. `REC_0042_otter`. The
  number counts above every `REC_<n>` file or folder, in any letter case, in the recordings folders
  of both media (SD card and USB stick; reading the other medium gives up after 2 s, so a hung stick
  cannot hold a recording back); `REC_10000` follows `REC_9999`; no recording starts when the folder
  cannot be read. The animal comes from 159 short lower-case names (`DLZMOD_animals`), shuffled per
  round: no repeat until the list is used up. The `REC_NNNN` prefix stays first, so stock firmware
  still counts these files. [device: `old_REC_0001` and `rec_0005` next to `REC_0001` give
  `REC_0006` (stock: `REC_0002`); after `REC_9999` comes `REC_10000`; animal names on the SD card;
  counting across SD and USB not yet tested on the mixer]. Stock's weak spots: [components/node-backend.md](components/node-backend.md),
  "Recording file name".
- **Sample names** (#104): a take the sample recorder keeps gets `RS_<number>.wav` in
  `Recorded_Samples`, the number above every `RS_<n>` in that folder, in any letter case
  (`DLZMOD_sampleName`, the same picker as the recordings, `DLZMOD_pickNumbered`); no animal, a pad
  refers to its sample by path and the name is not shown. When the folder cannot be read the take is
  not stored: the recorder is set back as stock's `SAMPLE_REC_RESET` does and the pad keeps what it
  had. [device: with `zzz_RS_0001` and `RS_0002` in the folder a kept take became `RS_0003` (stock:
  `RS_0002`, overwritten), `RS_0002` untouched, the pad plays the new take, the card read-only again
  10 s after the store; static: unit tests, `zzz_RS_0001` and `rs_0005` next to `RS_0001` give
  `RS_0006`; an unreadable folder not tried on the mixer]. Stock's weak spots: [components/node-backend.md](components/node-backend.md),
  "Sample recorder names".
- **Date and time in recording names** (#14): `REC_0042_otter_2026-10-11_1430`, the start of the
  recording in the mixer's zone, after the animal (the number stays first). A switch on Settings,
  Recording / Routing, "Date & Time in Name" (`dlzmod.recDate`, off by default; a fourth row under
  Mackie's three, the rows 52 px apart instead of 64; the panel's reset button turns it off with
  them; a short yellow bar left of the label marks it as the mod's, `DLZMOD_stockMark`, ground rule 9).
  The date goes in only when the clock was set this start, from the internet, by hand or from a
  paired device (`DLZMOD_clockSource`, see "Clock"); with only the time saved at the last power-off
  (#1), which can be days behind, the name stays `REC_NNNN_animal`. A paired device whose time is
  within 5 s of the mixer's sets nothing, so after a short power-off without internet the name can
  stay without a date although the clock is right. chronyc gets 1 s at the start of a recording,
  then it starts without the date (`DLZMOD_recStamp`); chronyc is asked at most every 10 s, so a
  recording started in that time after such a slow answer has no date either, even when chrony is
  in sync by then. [device: with the switch on and the clock from the internet, a recording got
  `REC_0005_wombat_2026-10-28_2013.wav` in local time (CET), numbered after the older
  `REC_0004_gorilla`; static: unit tests; PC sandbox: the switch, its reset, and names up to
  `REC_0007_woodpecker_2026-10-28_1430.wav` whole in the Media list].
- **Player title line without `DLZ|Creator - `** (#193): the title line (`player.name`, set by
  dspserver when a track loads, 530 px, shortened in the middle by Mackie's `shortenMid`) shows
  "artist - title", the file name when there is no title. dspserver's recorder writes an INFO chunk
  with the artist `DLZ|Creator` (with the `|`) and `ISFT Lavf58.76.100`, no title, into every
  recording, so stock reads `DLZ|Creator - REC_00..bat_2026-10-28_2013` [device; static: the string
  next to `StereoMtkRecorder` in `/usr/local/bin/dspserver`]. The mod drops that one prefix on the
  title line only (`DLZMOD_trackName`, an app.js patch on `trackName`); other files keep their
  artist, the files themselves are unchanged. [device: a recording plays with its own name on the
  title line; PC sandbox: `REC_10000_hippopotamus_2026-10-28_1430`
  fits whole; with the prefix, `REC_0042_hippopotamus` (no date) fits too, a name with the date is
  shortened in the middle]
- **Recordings go to the SD card by default** (`settings.rec.toUSB` off in the card's state).
- **About's "Device IP Address"** asks `eth0`, then `wlan0`.
- **Look and meters** (`app.js`): see "Mod settings" below.

## The sound behind the EQ curve (#131)

The EQ page shows the channel's sound behind the EQ curve, on both models: the analyser and the taps
go into `mixergraph-dlzlite.js` and `mixergraph.js` alike (the full-size has mics 3 and 4 and player 3
instead of the virtual channels, `DLZMOD_rtaCode`) [XS: device; full-size: `tests/graph-check.js` and the
sandbox, not yet on a mixer, so its processor load is unknown]. A **Spectrum** switch on every EQ
page, under Mackie's EQ switch (which moves up in its box for it, patched `PageEQ.initWidgets` and
`paint`), turns it on or off for all channels at once: hub key `dlzmod.spectrum`, off by default on both models (its load on a full-size is not known); off,
no channel is measured (`dlzmod.rta` 0, the graph's spectrum blocks bypassed) and nothing is drawn
[sandbox]. `dlzmod.rta` is saved with the other keys, so a mixer switched off on an EQ page starts with
it set; the first VU message on the screen with no EQ page open clears it (`DLZMOD_rtaVu`) [static].

- **Graph** (`graph-mod/dlzmod-graph.js`, patched into `mixergraph-dlzlite.js` and `mixergraph.js`): the mod's first
  change to the audio engine. A mono buffer of its own (`dlzmodRta`), cleared at the start of each
  cycle; a tap (`GainWithLinMixTo`, stereo -6 dB per side) right after each channel's EQ, behind
  Mackie's "dynin" meter, bypassed unless hub key `dlzmod.rta` names that channel; at the end, before
  the file's own `compileGraph(graph)`, per half-octave band (22.4 Hz - 16 kHz, 20 bands, #217) a copy, a
  high-pass a quarter octave below the centre and a low-pass a quarter octave above (`EqBand` `T_HP` and
  `T_LP`, Q 0.707, bypassed with no channel measured) and a `MaxMeter`, reported as the VU group
  `dlzmod.rta`. `EqBand`'s own band-pass (`T_BP`, which Mackie never uses) read silence on every band
  [device]. Each tap is a nested list, so Mackie's next block keeps its buffer.
  `tests/graph-check.js` (from `tests/patches.sh`) builds both graphs in a stand-in for dspserver's
  prelude: Mackie's 583 blocks (XS) or 676 (full-size) unchanged and in order, the mod's 95 writing
  only its own two buffers [static; the spectrum follows the EQ on the mixer: device].
- A channel with **Bypass All Processing** on (its Setup page, `<prefix>procBypass`) skips its EQ,
  high-pass and dynamics in Mackie's graph: EQ changes are neither heard nor seen in the spectrum
  there. Stock behaviour, easy to miss: the EQ page does not show it [device: 9/10].
- **Which channel** (`dlzmod.rta`: 0 none, 1-2 mics, 3-4 players, 5-6 virtual, 7 samples, 8 master;
  `DLZMOD_rtaCode`): set by the mixer's own screen when its EQ page opens, changes channel or closes
  (PageEQ `onShow`/`sync`/`onHide`, patched), and 0 at `startGUI`. The server takes it from the
  screen only (`DLZMOD_keyAllowed`); a browser shows the spectrum when its EQ page has the screen's
  channel. In `DLZMOD_keys` (so app.js knows it and the card's state has it from the install), not a
  setting [sandbox: 3 for channel 3/4, 8 for LR, 0 after leaving the page].
- **Drawing**: every VU message (`parseVuData`, patched) goes to `DLZMOD_rtaVu`: the band bytes
  (Mackie's VU scale, 1/80 per dB) as 128 points over the curve's 20 Hz - 20 kHz, interpolated in dB
  between bands (Catmull-Rom, never beyond the two nearest bands), on a **fixed scale** of its own,
  -60 to 0 dBFS, as analysers have (Pro-Q: 60, 90 or 120 dB, set by hand). An automatic scale, tried
  in #131 and #217, moved the whole picture and put it against the top when music started. That is the target of an animation of the mod's own (`DLZMOD_rtaTick`), which moves the EQ widget's spectrum data
  (`rtaData`, as Mackie's `setRTA` would set it) 80 % of the way per 100 ms of real time, a step
  every 33 ms like the meters' tick; on silence (judged on the message itself, not
  the average) or no message for 300 ms it sinks to the bottom and goes. With `rtaOverlay` off the
  widget draws it with the curve; Mackie's overlay layer is not used. Drawn by the mod's
  `DLZMOD_rtaPaint` instead of Mackie's `paintRTA`: a 4 pixel line at the points' exact height, no
  fill (its cost below) [device]. Averaged like a meter (`DLZMOD_rtaSmooth`: in dB, up in about 0.1 s, down in about
  0.3 s; 0.4 s both ways felt late on the mixer, 0.05 s and 0.2 s with a quicker glide jumpy; before that: peaks held, falling 20 dB/s, which a
  steady dip drowned in). The
  bands soften an EQ change (2nd-order filters, neighbours leak in), and more bands do not help: a
  -15 dB cut at 4 kHz Q 4 on pink noise reads -2.9 dB with 10 bands, -3.2 with 20 or 30, -3.3 with 60;
  twice the filters per band, -4.6 [static: a simulation of the filters]. So `DLZMOD_rtaEqShape`
  draws the EQ from the curve Mackie's widget has (`graphPoints`): the curve as a band sees it comes
  off on the sound's scale and the curve goes on, on its own scale (at 60 dB alone a cut looked half as
  deep [device: "moves, but does not reflect what it is doing"]); not with the EQ bypassed or
  `procBypass` on, and fading out under -54 dBFS, so a boost never shows sound that is not there. So a
  cut dips as far as the curve; its shape is calculated, not measured. The audio's cost:
  [components/dspserver.md](components/dspserver.md). Each frame
  redraws the whole EQ widget (grid, curve, knobs). A redraw for something else or a touch within 66 ms counts
  as that step's frame, so the picture keeps moving while a knob turns without adding to it [device].
- **What limits its frames** (#217) [device, XS, GPU trace, 2026-11-05, music, hands off]: not the
  processor (glesgui ~10 % of a core, cores 0-2 mostly idle) and not the mod (28 frames/s sent, none
  skipped) but the graphics chip, 96 % busy. A frame is ~23 ms of Xwayland and Weston whatever it
  shows, plus glesgui's job: ~46 ms with Mackie-style fill (14 frames/s), ~16.5 ms with line only, 1 or
  3 px, or nothing at all (~22 frames/s, the ceiling for this page). The same fill as 63 convex slices
  took ~20-25 ms, measured with a finger on the screen, so not cleanly; line only won on the look.
  glesgui merges frames that arrive while it is busy, so sending more than it shows is harmless.
  A faster processor would not help (#5); the GPU clock is fixed at 408 MHz.
  So a frame is drawn only when a point moved a pixel since the last one. A touch anywhere on the screen
  (`Events.eventPointerDown/Move/Up` wrapped, `DLZMOD_rtaHookTouch`; app.js's touch input from glesgui
  and a browser's mouse call them on `Events` by name at each event [static]) or a redraw for something
  else (a knob, a dragged dot; `eq.update` wrapped) within 66 ms counts as the step's frame, and none is
  drawn while the screen program is behind (`DLZMOD_rtaBacklog`): app.js writes each frame into glesgui's
  pipe without waiting (`wstream.write`, its return value ignored), so frames glesgui cannot keep up
  with pile up in app.js's memory and the screen falls further behind the longer it lasts [static; the
  lag that grew with the spectrum on: device]; more than 16 KiB waiting (`wstream.writableLength`)
  skips the spectrum's frames until it has caught up.
  Tried and dropped: the spectrum alone on Mackie's top sheet (the overlay layer, `rtaOverlay` on): the mod sent 28
  frames a second, 36 ms apart, yet the screen lagged far more, as on the mixer every clear of the
  top sheet clears all of it and glesgui lays the whole sheet over the screen for each frame
  ([components/node-backend.md](components/node-backend.md)) [device]. Colours
  (`DLZMOD_rtaColor`): the meters' colour of the look on screen (theme or own fader colour, #21),
  85 %, High contrast 100 %, set at each message so a change of look shows
  at once; Mackie's own greys were too dim [sandbox].

## The fourth EQ band (#25)

On both models the EQ page has a fourth band. Knobs, sound and old presets tested on the XS [device,
dev-c34a68f]; on the full-size only the page, in the sandbox.

- **Graph**: patch.py adds `b4` to all 10 lists of bands in `mixergraph-dlzlite.js` (the only
  anchor that occurs more than once, with its count in `GRAPH_PATCHES`): 18 `EqBand`s more, each right
  after its band 3, peak like bands 1-3. Skipped while its gain is 0. `tests/graph-check.js` checks
  each one against its band 3 and runs its other checks without them. Heard on the mixer
  [device]. Processor load: ~0.18 points per active band, ~3.2 for all 18 [device, 14 measured],
  table in [components/dspserver.md](components/dspserver.md).
- **Full-size**: `patch.py graph-full` puts the same band in the 9 lists of `mixergraph.js`. Both
  files are patched on every card, the model's own one runs. `tests/graph-check.js`
  checks it against the stock file. It never ran on a full-size: its load is not measured and a
  mistake would show there first [static].
- **EQ page**: band 4 is one more line in `bandsConfig`, in the spare colour of `Color.eqBands`; the
  widget's drawing and touch loop over the bands. `patch.py` changes what counts three: the panel's
  title and key lists, `eqBand` <-> selected band.
- **Knobs**: as for bands 1-3, knob 1 the HP filter, 2-4 frequency, gain and Q of the selected band,
  chosen by touch on the XS. faderlink has no `eq.b4.*`, so with band 4 selected `DLZMOD_eqKnobs`
  puts knobs 2-4 on the stand-ins (`faderlink.md`, "Knob stand-ins"). On the XS the real knobs move
  it [device], so `a.1.pan`, `f.0.pan` and `f.1.pan` work as stand-ins too.
- **The full-size's fifth knob**: `eqBand` is now four bands of 0.25. faderlink moves it 0.1833 a click
  within 0.1333-0.8667, so turning passes every band, from any band's own value, one or two clicks
  each [static, from faderlink's numbers].
- **Keys**: both copies of Mackie's state defaults in `server.js` and the one in `app.js` loop over four
  bands, with the same conversions; the default is flat at 10 kHz. `srv_data.json` is merged over the
  defaults, so a mixer that has run before gets the keys at its next start. New presets and snapshots
  contain the band. The EQ page's Reset sets it flat (`$DEFAULTS.eq`).
- **Old presets and snapshots** set nothing on keys they do not have, so band 4 would stay as it was.
  A preset without it goes flat in `DLZMOD_eqOld` (a wrap of `Data.apply`, every preset passes there), a
  snapshot in `DLZMOD_snapEq` (server, `SNAP_LOAD`), per channel. Only the gain is set.

## Headphones: solo and the computer send per headphone (#60, #418)

Stock, solo replaces only headphone 1's sound, and every headphone's Send to USB writes USB out 3/4,
so the screen allows one at a time ([components/mixergraph.md](components/mixergraph.md), "Features
in the graph"). Both models; the full-size has 4 headphones. Graph checked by `tests/graph-check.js`,
the page in the sandbox (XS and full-size) [static]; sound not heard on a mixer yet.

- **Hear Solo**: a switch per headphone on its page (PageAux, under Color), key `a.N.dlzmodSolo`. The
  graph's headphone source (one `CopyFrom` per side) asks `@a.N.dlzmodSolo` where stock asks
  `N == 0`. The key is in the three copies of Mackie's aux defaults (two in `server.js`, one in
  `app.js`), on for headphone 1, off for the others, so stock behaviour is the default; a graph
  binding with an unset key would never apply and leave that headphone's source at its default, so
  the defaults matter (`srv_data.json` is merged over them: a mixer that has run before gets the key
  at its next start). A snapshot saved before #60 has no such key, and loading sets only the keys
  it has; `DLZMOD_snapEq` (server, as for band 4) gives each headphone in it stock's value.
- **Send to USB**: each headphone has its own USB pair, by default headphone N on `3+2N`/`4+2N`: 1 on
  3/4 as stock, 2 on 5/6, full-size 3 on 7/8 and 4 on 9/10. The page's switch is not greyed out while
  another headphone's send is on. Send to NDI stays one headphone at a time (one NDI output).
- **Which pair** (#418): key `a.N.dlzmodUsb`, a pair's number (0 = 3/4 .. 3 = 9/10), in the same three
  copies of the defaults as `a.N.dlzmodSolo`, headphone N on pair N. The graph's send picks its buffer
  live (`DLZMOD_hpUsbOut` in `graph-mod/dlzmod-graph.js`, inside the condition stock has there): no
  block more, no dspserver restart; no valid value counts as the default. `tests/graph-check.js` runs the
  writes to all 14 slots over every way to give out the pairs, sends on and off, on both graphs [static].
  The switch-over is as abrupt as stock's own Send to USB switch, a click while sound plays is possible
  [guess].
- **The other channels**: the PC always gets all 14; outside "record to computer" Mackie's strips write
  silence to USB 3-12 earlier in each cycle, on both models, so a pair no send uses is silent, also right
  after a change; "record to computer" uses all 14 and still switches the sends off. 11/12 (silence from a
  strip) and 13/14 (cleared at the start of a cycle) are free on both models outside it, but not offered:
  the four pairs are enough for the full-size's four headphones [static].
- **One headphone per pair**: the sends copy over what is there, so two on one pair would lose one.
  `dlzmod-server-headphones.js` keeps them apart: `DLZMOD_hpUsbSwap` (each data message, next to
  `DLZMOD_linkMirror`) gives the headphone that has the chosen pair the other one's in the same message;
  `DLZMOD_hpUsbSnap` (a snapshot, a settings file) and `DLZMOD_hpUsbStart` (the saved state at a start) put
  missing, invalid and double values right.
- **Snapshots and settings files** carry the pairs as they carry `send2usb` (stock's snapshots hold every
  `a.N.` key). One from before the choice leaves the pairs as they are now, unlike Hear Solo: they suit
  the computer's software, not the scene.
- **The page**: between "Send to" and the switch a button names the pair (`DLZMOD_hpUsbButton`, with the
  mod's mark) and opens the list (`DLZMOD_hpUsbPopup`), which says which headphone has a pair. It goes
  with the switch while recording to a computer. Hear Solo sits at y 261 with its label on one line to
  make the room; seen in the sandbox on both models.

## Ducking: which mics, which strips, how deep and how fast (#18)

Stock, mic 1 is the only trigger (-25 dB) and every other strip ducks by -15 dB, with nothing
adjustable; its "Auto-Ducking" setting (`settings.rec.autoDucking`) exists but stock never shows it
([components/mixergraph.md](components/mixergraph.md), "Features in the graph";
[components/node-backend.md](components/node-backend.md), "Ducking"). Both models. Graph checked by
`tests/graph-check.js`, the page in the sandbox (XS and full-size) [static]; not heard on a mixer yet.

- **Where**: the pad editor's Ducking page (Pads, a pad in Control mode, Ducking), in place of stock's
  one line of text, as the Fade page holds Fade's settings and Mute Group its row of channels (the
  maintainer's choice; Settings → Recording / Routing is full since #14). Mackie's widgets and
  colours, the mod's mark on each row: Depth and Threshold sliders, Speed (Slow / Normal / Fast),
  Always on (stock's `settings.rec.autoDucking`: ducking without a pad, the pad stays lit), a Trigger
  row (the mics) and a Ducked row (every strip, labelled as on the Overview: the samples are 7/8 on
  the XS, 11/12 on the full-size). A mic that triggers is never ducked itself: its Ducked switch is
  greyed out meanwhile.
- **Knobs** (`DLZMOD_padKnobs`, also #272 for Fade): stock leaves the knobs next to the screen on the
  Overview's (`app.mixer.setKnobs`, the pad editor's onShow) on every Control mode. On the Ducking
  page knob 1 moves the depth and knob 2 the threshold (1/80 of the range a step), through the
  stand-ins of #238 (faderlink's table has no `dlzmod.*` keys). On the Fade page knob 1 moves the
  pad's fade-out time and knob 2 its fade-in time, on the pad's own `B.x.y.ctrl.fade.out` / `.in`,
  which faderlink's table has (as stock's sample editor puts a sample's fades on the knobs). 3 and 4
  dark; in `Color.main`: the panel in the owner's accent (#21), the LED rings in Mackie's own blue (every `K.N.color` goes out as Mackie's colour, `DLZMOD_ledColor`). Set once per mode and pad
  from the Control page's sync, 150 ms later so the page's own frame goes out first (in the same
  tick, the rings changed well before the screen on the mixer [user, 2026-11-12]) (again would put the stand-ins back to their middle); another mode,
  or the page out of sight once stock's code is done (its onHide, checked a tick later: stock's setMode hides and shows the page on every sync of the editor), gives the Overview's back, but only while the panel still holds
  that list, so a page that set its own knobs meanwhile keeps them [static, sandbox; not turned on a
  mixer yet].
- **Keys**: `dlzmod.duck.depth` (0..1 = -30..-5 dB, 0.6 = stock's -15), `dlzmod.duck.threshold`
  (0..1 = -45..-5 dB, 0.5 = stock's -25), `dlzmod.duck.speed` (0 slow: attack/release/hold
  1000/2000/1500 ms; 1 = each block's stock times: mics 500/500/250, the rest the plugin's
  1000/1000/1000; 2 fast: 50/250/250), `dlzmod.duck.src.N` (mic N triggers; mic 1 on),
  `dlzmod.duck.on.<strip>` (`i.N`, `p.N`, `v.N`, `s`; all on). The graph holds depth and threshold to 0..1 (a browser can set any value) and takes stock's for one that is not a number; `tests/graph-check.js` checks that every key the graph binds is in the defaults. Global, like the setting next to
  them: `DLZMOD_duckDefaults` puts them into Mackie's defaults right after `settings.rec.autoDucking`
  (both copies in `server.js`), so they are set from the start (a graph binding with an unset key
  never applies: the strips would never duck), snapshots leave them out (they skip
  `createGlobalData`'s keys) and a factory reset sets them back. Both models' keys on both (10
  strips, 4 mics); a model never reads the others.
- **The graph** (`graph-mod/dlzmod-graph.js`): dspserver's `AutoDuckSource` overwrites its group's
  flag on every cycle (mixergraph.md, "DSP block catalogue"), so two sources would not add up.
  Instead each mic is mixed (0 dB, bypassed unless it triggers) into the mod's buffer
  `dlzmodDuckKey`, where stock's source sat (after the fader and auto mix), the buffer is cleared at
  the start of each cycle, and one `AutoDuckSource` on it follows the mic loop, before the strips it
  ducks. Two mics both just under the threshold can add up to above it. A ducked mic runs before
  that source and follows the previous cycle's flag (a few samples later than stock's mic 2). Every
  `AutoDuck` takes its enable, depth and times from the keys.

## Any source on any stereo channel (#24)

Stock, each stereo strip has 2 or 3 sources of its own (XS: 3/4 line 3/4 or Disk, 5/6 line 5/6 or
Bluetooth, 9/10 and 11/12 USB 1/2, USB 3/4 or NDI; full-size: 5/6 and 7/8 their line input or USB
1/2, 3/4, 9/10 Bluetooth, Disk or NDI), and the mix-minus and intercom rules in the graph test those
src values strip by strip ([components/mixergraph.md](components/mixergraph.md), "Source
selection"). Both models have the same 7 stereo sources, and the mod gives every stereo strip all of
them. Both models; graph checked by `tests/graph-check.js`, the page in the sandbox (XS, full-size;
Pro and Enhanced modes) [static]; on the XS mixer the list, the marker, Mix-Minus and sound from
USB, Bluetooth and NDI as expected [device, XS]. One source on several strips plays on each (both
up: that source twice in the mix).

- **Where**: the Setup page's Channel Source is one button, in the look of Preset above it (the
  source's icon, its name, the arrow), opening a list of the 7 (Network only where Mackie offers NDI,
  `HAVE_NDI`) with the strip's own lit; a tap sets it and closes (the maintainer's choice over a grid
  of buttons). Pro and Enhanced modes (`player` and `input2` widgets); EZ shows no sources, its
  Channel Setup is Mackie's assistant. The Mix-Minus switch shows on every stereo strip (stock: not
  on the XS's 3/4) and is greyed out on a local source (a line input, Disk), as stock for its own.
  A virtual channel's default icon follows its source.
- **Keys**: `<strip>.dlzmodSrc` (`p.N`, `v.N`): the pool id 0..6 (first line input, second, USB 1/2,
  USB 3/4, Disk, Bluetooth, NDI; `DLZMOD_srcPool` in the graph, `DLZMOD_srcList` in the app, the same
  order), or -1 = "as Mackie's `src` says". A choice the strip has in stock is set as Mackie's `src`
  (and -1), only another one as `dlzmodSrc`, so a version without #24 (Go Back, #269) or a snapshot
  from before it still finds a valid `src` and the stock routing. In the three copies of Mackie's
  channel defaults (players, virtual channels), so the graph's bindings apply from the start and a
  mixer that has run before keeps its sources (-1). Per channel, in snapshots and channel presets
  like `src`. A snapshot without it: -1 (`DLZMOD_snapEq`). Any stock code that sets `src` (the setup
  assistant) puts the strip back on that stock source (`DLZMOD_srcSetHook`, a wrap of `Data.set`:
  only the screen's own changes pass there, the server's come in by `Data.put`); a channel preset
  holds `src` before `dlzmodSrc`, so a new one keeps the own source and an old one gives stock's.
- **Graph** (`graph-mod/dlzmod-graph.js`, `patch.py` "sources: ..."): every strip's input
  (`DLZMOD_srcBuf`: Bluetooth silent while nothing is connected, stock's rule for its Bluetooth strip,
  now on any strip), Mackie's global flags `btMixMinus`, `usbMixMinus`, `ndiMixMinus` and the NDI
  receiver's enable (some strip on that kind of source), and every send's mute (Bluetooth, USB and
  NDI outs, main mix, reverb/delay, headphones) are rewritten on the kind of the strip's source
  ('' local, `b`, `u`, `n`: the letters of the intercom keys), not on the strip. What stock does for
  its Bluetooth strip is done for any strip on Bluetooth, the same for USB and NDI. One stock
  difference kept per model: in a headphone's intercom mode the XS mutes local sources there, the
  full-size does not, nor its NDI strip (`DLZMOD_muteAux`). Two strips on one source both get it (as
  stock with USB).
- **Read before written**: each cycle starts by clearing the media player's and NDI's buffers, which
  their blocks fill later in it; the line, USB and Bluetooth inputs are there from the start. On the
  XS the NDI receiver runs after the players, and on both models the media player and NDI after the
  pads: such a reader would get silence. It reads a copy of the cycle before instead
  (`DLZMOD_srcHold`, four `CopyFrom`s at the end of the graph; one cycle, a few ms, later); which
  reader needs it is decided while the graph is built, by the blocks pushed so far
  (`DLZMOD_srcHeldNow`). `graph-check.js` checks every input against the block order [static].
- **Mark**: the mod's yellow bar left of the source button on every channel that has one (Pro and
  Standard, `DLZMOD_srcMark`), and on the pads also by Keep Pads, Trim and Mix-Minus.
- **Checked** (`tests/graph-check.js`): every rewritten expression is run against stock's over all
  key values with `dlzmodSrc` -1 (~190,000 cases on the XS, ~100,000 on the full-size); every strip on
  each of the 7 against the stock strip that has that source; the global flags by kind; no stock
  rule on `src` left; the key only on the strips whose `src` stock reads.

### The pads channel's source (#275)

Stock's pads channel (samples, `s.`: XS 7/8, full-size 11/12) has no source, trim or mix-minus: its
sound is the 48 pad players, the preview and the censor tone. The mod lets it take one of the 7 too.
Built with #24; graph checked, the page in the sandbox (XS; Pro and Enhanced) [static]; on the XS
mixer a source with the pads and alone (Disk and NDI too), the Trim meter, knob 1 on Trim and
Mix-Minus as expected [device, XS].

- **Where**: Mackie's player panel shows on the pads' Setup page too (stock: empty there): the source
  button ("Pads only" first in its list, the default; the button reads "Pads + USB 1/2" while Keep
  Pads is on, "USB 1/2" when off), **Keep Pads** right under it (on: pads and source, off: the source
  alone; greyed out without a source), Trim with its meter, and Mix-Minus (greyed out without a
  source or on a local one). In Standard the same in `input2`, Mix-Minus in Mackie's `misc` panel.
- **Keys** (Mackie's three copies of the pads' defaults; snapshots and channel presets like the
  others): `s.dlzmodSrc` (-1 none, the default), `s.dlzmodPads` (1), `s.mixminus` (0), `s.trim`
  (Mackie's trim helper, as the players': -10 dB). A snapshot without them: Pads only, Keep Pads on
  (found by `s.pan`: Mackie's SNAP_SAVE leaves every `*.mix` out of a snapshot), and not muted
  (`s.mute` 0, #276) [static].
- **Knob**: knob 1 next to the screen is the pads' Trim on the Setup page (and on Mackie's other
  list with a Trim knob), as on a player. faderlink's table has `p.N.trim` and `v.N.trim` but no
  `s.trim` [static, faderlink's strings], so it goes through the #238 stand-ins
  (`DLZMOD_srcTrimKnobs`). Mackie's `haveTrim` stays as it is: it would also put a gain slider and a
  meter for the pads on other pages.
- **Graph** (`DLZMOD_padSrc`, after the pads' `CopyFrom`, both models): a `Gain` on the channel that
  silences the pads (`DLZMOD_padsOff`: a source set, Keep Pads off, but never while the censor bleep
  or its tone plays, both on the pads' buffer); then on the mod's own buffers the source through a
  DC filter, the trim and a meter (`vuSmpGainL/R`, the VU group `smp.gain`, which app.js already reads
  for a channel's trim meter; stock has none for the pads), mixed in at 0 dB only while a source is
  set and muted while the bleep runs. So the source shares the pads' EQ, dynamics, fader, sends and
  ducking. Disk and NDI reach the pads through the copies of the cycle before (above). The pads'
  track with "record unprocessed" (`settings.rec.bypassProc`) reads the channel right after the source
  is mixed in (`DLZMOD_padRawBufs`), where stock's reads the pads' own buffers and would miss the
  source and keep pads that Keep Pads silenced. The pads' sends follow the source's kind (`DLZMOD_padMuteExpr`, mix-minus on
  `s.mixminus`), as a stereo strip on that source; without one or on a local one, stock's pads rules
  (a headphone's intercom mix mutes the pads on both models). Mix-minus keeps the whole channel, pads
  too, out of the caller's return. The gate and the mix are the mod's only blocks that write a buffer
  of Mackie's; `graph-check.js` checks them where they are and the pads' 16 (XS) / 20 (full-size)
  sends against stock: as the stock strip with a remote source, as stock's pads with a local one.

### The pads channel's mute on the screen (#276)

On both models the pads have only a solo button, no mute (XS: a knob, full-size: a fader; only LR
has a mute button of its own) [maintainer, photo of the full-size]. Stock's XS gives LR a mute and
9/10, 11/12 a mute and solo on the screen, shown while the strip is selected on the Overview; the
full-size has none. Both models; sandbox (XS, full-size) [static]; on the XS mixer the button shows
when the pads are selected and mutes them [device, XS] (the sandbox's synthetic taps reach no
on-screen strip button, Mackie's LR mute neither).

- **Kept by the hub**: stock's `la()` refuses `s.mute` from a client ("m.solo or s.mute is not
  supported") but still passes the message on, so dspserver muted the pads while the hub's state
  never had it: gone after a restart or a dspserver reconnect, missing from snapshots [static]. The
  mod lets `la()` refuse only `m.solo` (`patch.py` "pads: the hub keeps the pads' mute"); a pad's own
  mute action already sets `s.mute` through `setDataKey` in stock, and faderlink already got it then,
  so the GD32 sees nothing new. A snapshot without it: not muted (`DLZMOD_snapEq`).
- **With #23**: a knob or fader set to the pads mutes them with its mute button, and its LED shows
  the pads' mute (`DLZMOD_CTL_NONE` is now LR's solo only).

- `DLZMOD_padsMute` (from the strip's `initWidgets`, `patch.py` "pads: ...") makes LR's button
  (`E1ToggleButton`, postfix `mute`, 48×38, 5 px above the name plate) for the samples strip, not for
  the Aux page's copy (`noMarks`). `DLZMOD_padsMuteLayout` (the strip's sync) raises the meters and
  fader marks by Mackie's 61 px while the strip is selected on the Overview, else stock's 25 / 21. An
  XS pads strip without a knob (#23) has the screen fader's layout, which shows it the same way.
- **Browser faders** (#157): in a browser every Overview strip has the screen fader (also the ones
  with a knob or fader on the mixer), through `DLZMOD_ctlScreen` and `DLZMOD_browserFader` (`patch.py`
  "browser: a fader on every channel"); on the full-size with Automix on the input strips hide it
  for the Automix buttons ("browser: no fader over the Automix buttons"); the mixer's own screen is
  unchanged. How and why:
  modding-guide.md, "A fader on every channel in the browser".
- Mackie's `SELECT` syncs the newly and the last selected strip on the Overview on the XS only; the
  full-size now does too when one of them is the pads strip (`DLZMOD_padsSel`).

## Two mics linked as a stereo pair (#386)

A switch on the mic's Setup page makes level, mute and solo of two mics one. Fixed pairs: mics 1+2, on
the full-size also 3+4, each on its own; the XS runs the same code with the first pair only. Off by
default. On an XS [device]; the full-size in the sandbox and unit tests [static].

- **Keys**: `dlzmod.link.0` (1+2) and `dlzmod.link.1` (3+4), in Mackie's channel defaults
  (`DLZMOD_linkDefaults`), so snapshots hold them and a factory reset clears them. Not under `i.N.`: a
  channel preset saves all of a channel's own keys and would link the mic it is loaded on.
- **In the hub** (`dlzmod-server-link.js`): `DLZMOD_linkMirror` runs on every data message before stock's
  key loop, after the Knobs / Faders remap, and adds the other mic's `mix`, `mute` or `solo`. The state,
  dspserver, the LEDs and all screens then see two ordinary changes; the audio graph is untouched.
  Gain, EQ, dynamics, pan and the sends stay per mic: two mics rarely need the same gain. The compressors
  are not coupled, so a loud side can shift the stereo image; so can Automix, which works per mic.
- **The second mic's knob or fader** does nothing while linked: its level is taken out of the message, and
  `DLZMOD_LINK` tells the screens (at most 4 a second) to light up the chain for a moment. If Knobs /
  Faders left the first mic without a control, the second one's moves the pair. A level from a screen or
  browser moves the pair from either mic. Unlinking changes no level; the second mic then jumps to its
  control's position at the control's next move, as after any level set on the screen (stock). A knob
  next to the screen set to the second mic does move the pair: the app sends it as a change on the screen.
- **What shows it**: the colour strip under the idle control is dark (a black `colorhex` to faderlink
  alone, as asleep; mute and solo LEDs stay, `DLZMOD_ctlLedOf`), and the second mic's level marks on the
  mixer's Overview are grey (`DLZMOD_linkMarkColor`). Neither where the second mic's control does work.
- **Linking** gives the second mic the first one's level. A mute or solo on either goes to both, so it never
  opens a muted mic; a mute that a pad holds (`.lock`) is left to that pad.
- **Mutes only where they change something** (`DLZMOD_linkMute`): stock counts each mute message as a press
  of that mic's button, whatever its value, and Mute pads go by that count. One too many, and a later pad
  leaves the mic open. Stock itself gets the count wrong when a snapshot changes a mute: `setDataKey` does
  not count, on any channel [static, run on the PC].
- **Pads**: a Mute pad on one mic of a linked pair mutes both (`DLZMOD_linkPadMute` adds the mic to the
  list stock keeps for the release).
- **Snapshots** hold no levels: one with the link on gives the second mic the first one's level of that
  moment; one from before the link unlinks (`DLZMOD_linkSnap`).
- **Screen** (`dlzmod-link.js`): Pro has the switch under +48V (moved up 26 px), Standard in the place of the
  stereo strips' Mix-Minus; EZ has no switches (a pair linked before stays linked there). Linking and
  unlinking leave both pans alone and ask nothing. One chain sits
  on the line between the two name plates (`DLZMOD_linkPaint`: Overview, Aux and the Channel page's row), at
  the height of the +48V bolt; the bolt and the second mic's reverb / delay dots move 12 px aside for it. On
  the Overview a badge also joins the meters (`DLZMOD_linkBridge`), between the -20 and -40 dB marks, where
  nothing else is drawn. With another strip in between (Knobs / Faders) there is only a small chain next to
  each number. Each strip paints its own part, a fader on the screen its own too.

## Limiter and gate on the main out (#59)

On the master's channel page (Pro layout; the simple layout has only Setup for the master), the
Gate tab and the De-Esser tab were greyed out. The Gate tab now opens Mackie's own gate page, and the
De-Esser tab (the master has no de-esser) becomes a **Limiter** tab. Both models: the same patches
on both graphs [static, `tests/graph-check.js`]; tried on the XS only, the full-size check is #316.

- **Gate**: Mackie's `Gate` block for the master, commented out in the stock graph, switched on by
  removing the comment (patch.py), in Mackie's place: after the master's EQ, before its compressor,
  stereo. Its keys `m.gate.*` are in every state already (Mackie's defaults: off, so nothing changes
  until it is switched on), its VU group `m.gate` is in `configureVU`, so the page's meters work
  without more code. App side: `Strip.haveGate` true for the master, the tab enabled by it, and the Gate switch on
  Advanced Controls (Enhanced, `PageEZControls`; Easy shows no way to it) shown for it too (Mackie hid it by
  type), so a gate switched on in Pro can be seen and switched off there [device, XS]. The Pro
  layout's master Setup page has no switches (stock). "Bypass all processing" stays greyed out for
  the master, as stock: the graph has no `m.procBypass`. The block's threshold goes from -40 to 0 dB, like the channels' `EconomyGateCompressor`
  gate; the page offers down to -60, also like the channels [static].
- **Limiter**: a `Compressor` (ratio 20, attack 1 ms, no knee, stereo linked through `right`) on the
  master out's own buffers (`masterOuts`: XS `aout[16]/[20]`, full-size `cout[0]/[1]`), right after Mackie copies the mix there
  (`DLZMOD_limiter`). Only the speakers' out: headphones, USB, NDI, Bluetooth and recordings take the
  mix earlier. Keys `dlzmod.lim.*` in dB and ms like Mackie's compressor keys; defaults in
  `DLZMOD_keys` (off, ceiling -1 dB, release 50 ms; off so the main out sounds as stock until the
  owner switches it on), written into the state by the install and every update when missing
  (`set_mod_defaults`; a state that has the key keeps its value) [static]. The mod's mark sits left
  of the Limiter page's switch, and of the master's gate switch (Gate page, Advanced Controls;
  `DLZMOD_gateMark`), not on a channel's own gate. A binding applies only once all its keys have a value, until
  then the block keeps its own defaults (threshold -20 dB, ratio 1): the ratio expression uses both
  keys, so a state without them leaves the block at ratio 1, doing nothing [static; tests/graph-check.js].
  Meters as the VU group `dlzmod.lim` (in, gain reduction, out). No lookahead: a peak shorter than
  the attack can pass, so it is a safety net, not a brick wall.
- **Page** (`DLZMOD_limPage`): Mackie's `PageComp` as a subclass on the `dlzmod.lim.*` keys (its
  curve widget's `midKey` "lim."), the ratio's handle neither drawn nor moved, no knee, gain or
  presets; Ceiling and Release on knobs 1 and 2 through #238's stand-ins (`DLZMOD_knobs`: faderlink's
  table has no `dlzmod.*` keys), the attack shown fixed; its texts English only, like the
  mod's own tabs. The keys' 0..1 screen values go
  through Mackie's compressor conversions (`Data.setKeyConv`, `DLZMOD_limConv`). The tab text and
  colour per channel (`DLZMOD_limTab`); a channel picked on that tab gets its De-Esser, the Limiter,
  or Setup when it has neither, as stock does [sandbox].
- A factory reset lays Mackie's defaults over the state and keeps keys it does not know, so the
  limiter's settings survive it [static: server.js `FACTORY_RESET`].
- Open: the DSP cost of the gate and the limiter [measure on the mixer, `dev/dsp-headroom.sh`].

## Sleep mode (#20)

The screen and every LED off, everything else running (sound, USB, Bluetooth, recording). Both
models: one code path, the same brightness keys and backlight driver [static]; tried on the XS.

- **Into sleep**: Sleep Now (Settings → System, the brightness panel; on the mixer's own screen and
  in a paired browser, where it is Wake Up while the mixer sleeps: below), a pad in Control mode set
  to **Sleep** (`ctrl.mode` "sleep", a seventh mode in the pad editor), or Sleep After (`dlzmod.sleepAfter`, minutes: Off / 10 / 15 / 30 / 60, Off by default:
  asleep, the mute lights are dark too); any other value (a device, a backup) counts as Off. The
  timer counts hands on the mixer (control-surface input, touches reported by the screen at most
  every 10 s, a change from the screen or a paired device), not audio, and never runs out while
  `DLZMOD_recBusy` (recording, the sample recorder) [static, tests]. No sleep while faderlink is not
  connected (`DLZMOD_ctlFader`): only the control surface wakes it. That also holds when the
  connection ends after the start (#342): `DLZMOD_ctlWatch` (called from the socket.io connection
  patch) clears `DLZMOD_ctlFader` on that socket's `disconnect`, only if it is still the current
  one (a restarted faderlink has taken the old one's place), and a mixer asleep then wakes at once
  (`DLZMOD_ctlGone`) [static, tests]. A faderlink that hangs with its socket open (a hung GD32) is
  not noticed there; a touch wakes the mixer then (below).
- **Screen**: `bl_power` 4 / 0 written by the server (`DLZMOD_sleepBacklight`); fully black on the
  XS [device]. The server writes 0 at its start, so a crash while asleep cannot leave it dark.
- **LEDs**: sent to faderlink alone (`DLZMOD_ctlFaderSend`), never into the state, so a switch-off
  while asleep saves nothing dark: `lit`, `button`, `k` -2 and `dim` 0 (the GD32's 0 is a 60 %
  floor, -2 is off: faderlink.md), the pads -2, or 0 (their lowest) when the bank shown has a sleep
  pad, which then keeps its own idle colour (stock's dimmed one for an inactive Control pad; `DLZMOD_SLEEP_GLOW`, `DLZMOD_sleepDim`) while the others go black, the
  channel LEDs (mute, solo, colour under the controls' stock keys: the colour strips under the
  knobs too) off, the knob rings (`K.N.color`) black and every `*.blink` 0 (`DLZMOD_sleepLeds`; a
  colour or blink key only when the state has it, so waking can give it back).
  `settings.brightness.strip` (both GD32 firmwares read it) is left alone: stock never sends it, so
  there is no value to give back, and black colours already turn its LEDs off. While asleep, whatever stock sends that would light one of those
  goes dark again after it (`DLZMOD_sleepOut`, from `DLZMOD_ctlLeds`, which sends no LED keys of its
  own then); faderlink reconnecting, or a bank change, gets all of it again. faderlink keeps what it
  is sent, so waking sends the state's values back for every bank sent dark, the channel LEDs as the
  controls show them (#23).
- **Waking**: any button, pad, knob or fader. `DLZMOD_sleepCmd` (before `DLZMOD_cmdAllowed`) drops a
  `PADPRSD` / `HWREC` / `ALT` / `BMSG` from faderlink that wakes the mixer, and its release (a
  release never seen is forgotten at that control's next press); `DLZMOD_sleepKeys` (before
  `DLZMOD_ctlRemap`, faderlink's connection only: dspserver, also local, writes keys a knob may
  point at) drops a mute, solo, lock or `pad.*` key (the GD32 firmwares of both models build
  `{"pad.` messages [static]) that wakes it, while a level or a side knob's key wakes it and still
  moves (dropping it would leave faderlink's own copy out of step). Bluetooth's state from
  faderlink is no input. A touch wakes it and does nothing else (#342): the
  screen drops touches while `dlzmod.sleep` is 1 (`DLZMOD_sleepTouch` in glesgui's touch path; a
  release still goes through, so nothing stays held) and a press sends `DLZMOD_SLEEP {wake: 1}`, at
  most once a second [static, tests]. `dlzmod.sleep` is set by the server alone
  (`DLZMOD_keyAllowed` refuses it from every client); a 1 left in `srv_data.json` by a switch-off
  while asleep is put back to 0 at the start (`DLZMOD_sleepTick`). That first tick runs after the step
  that calls `DLZMOD_sleepStart` has returned: server.js makes the socket server its `setDataKey`
  sends through only then [static].
- **A paired phone or computer**: `DLZMOD_SLEEP` `{sleep: 1}` and `{wake: 1}` are taken from the
  mixer's own screen and from paired devices, `{touch: 1}` from the own screen alone, and nothing from
  anybody else (OSC, a client on port 89) (`DLZMOD_sleepCommand`). In a browser the button's text and
  what it sends follow `dlzmod.sleep` (`DLZMOD_sleepRow`), so also after a sleep pad, Sleep After or a
  hand on the mixer. Paired devices change it at most once a second (`DLZMOD_sleepPaired`,
  `DLZMOD_SLEEP_PAIRED_MS`: each change writes the backlight and sends every LED key); a press that
  comes sooner waits, and the last one asked for happens when the second is up, unless anybody else
  put the mixer to sleep or woke it meanwhile. For 5 s after a wake on the mixer itself (touch, button, knob,
  fader, pad) their `{sleep: 1}` is refused, with a line in that browser's header (`DLZMOD_SLEEP_HAND_MS`,
  `DLZMOD_REC_REFUSED` with why `woken`): a device that keeps sending it would else never leave the owner the time to
  forget it. Nothing else a paired device changes wakes the mixer (`DLZMOD_sleepKeys`)
  [static, tests].
- **The sleep pad**: its press while awake sleeps (the release is dropped); stock's `PADPRSD` does
  nothing for a mode it does not know. Under the System Lock it does nothing, like every pad.
- Both models: the channel LEDs come from the model's own controls table (`DLZMOD_ctlStock`: 5
  knobs on the XS, 9 faders on the full-size); the full-size path is covered by the unit tests
  (lite 0), tried on the XS only.
- Tried by hand on the XS through the hub, with the screen dark (faderlink.md): these keys turn
  every LED off, except a faint red glow in Home, REC and AUTOMIX that no key reaches [guess: LED
  hardware leakage]. `hw_rec`/`hw_amix` are left alone; `button` -2 darkens REC and AUTOMIX too
  [device, XS, #331], AUTOMIX also while it is on.
- **Asleep while recording (#458)**: the first side knob's ring flashes red (`DLZMOD_SLEEP_REC`, over the
  dark set while `hw_rec` is set: `K.0.color`, `K.0.blink`, `k` -0.5: 40 %), also with the System Lock on
  [device, XS]; the rest stays dark [static, tests]. Not REC: it cannot flash with Home and AUTOMIX dark (faderlink.md,
  "What Home, REC and AUTOMIX show"). REC flashing with all three faint was seen too [device, XS]; the
  ring was chosen. Stock clears `hw_rec` for a pause, at the end and when the card is full [static]: dark
  then, as REC does not flash awake either. When `hw_rec` goes on or off while asleep the whole set goes
  out again, not when the same value is written again; waking sends `K.0`'s colour and blink always, black
  and 0 when the state has none, so no red stays [static, tests].
- Open: the full sleep on the dev card (the LED-only keys, how the sleep pad's glow looks) [device].

## Button Brightness (#331)

Home, REC and AUTOMIX shine white at `settings.brightness.button`, which stock never changes (0.7:
88 %) and has no slider for. Both models: the same key in both GD32 firmwares [static].

- **Screen**: a fourth slider, "Home, REC, AUTOMIX Brightness" (`dlzmod.button`, 0..1, default
  0.88 = stock's look), under Mackie's three on Settings → System's brightness panel, with the mod's
  mark (`DLZMOD_buttonRow`; `DLZMOD_brightRow` puts the four sliders 62 apart, then Sleep After with a line on the red ring).
  Settings' fourth side knob, unused by stock there, moves it too ("Brightness / Home, REC",
  `DLZMOD_brightKnobs`, through the stand-in `f.1.pan`: faderlink's table has no `dlzmod.button`).
- **Server** (`DLZMOD_buttonLevel`, `DLZMOD_buttonOut` from `DLZMOD_ctlLeds`): the GD32 makes
  0.6 + 0.4 × value of it, below -1.5 off (faderlink.md), so it sends -1.5 + 2.5 × v: the slider's %
  is the LEDs' own, 0 sends -2 (off). To faderlink alone, never into the state: an older mod or
  stock has no slider to undo a dark value, and finds stock's 0.7. Sent when faderlink (re)connects
  (after the hub's own 0.7), when `dlzmod.button` changes and when anything sets the stock key; not
  while asleep (sleep's -2 stays), and waking sends the owner's level, not the state's [static, tests].
- At power-on the GD32 lights them at its own default until faderlink connects (~20-30 s).
- REC's red and AUTOMIX's colour follow the same key: at 0 (-2) they do not show [device, XS]. So
  while `hw_rec` (recording) or `amix` (AUTOMIX switched on, the toggle in its window) is set the
  server sends at least stock's level (88 %) and the owner's again after; asleep it is off
  (`DLZMOD_buttonNow`, `DLZMOD_BUTTON_ACTIVE`); Home rises with them, no key tells it apart
  [static, tests]. `hw_amix` is only the AUTOMIX window being open (the AUTOMIX key toggles it):
  not counted [device, XS].
- On the mixer (XS, dev card): the slider and the fourth knob dim the three; 0 off, 100 % full [device].

## Pad Colours (#333)

A pad saves its colour as an index (`B.<bank>.<n>.color`, 0-9 in stock). Three lists hold the colours
by that index: the screen's `Color.sample` (the pad editor's swatches, the pads on the screen) in
app.js, and in server.js `E_SAMPLE_COLORS` (lit) and `E_SAMPLE_COLORS_DIM` (at rest, about half),
from which the server sets `B.x.n.colorhex` for the GD32 (faderlink.md, "Pad LEDs"). The server's
lists sit in both copies of the state's code. The channels index the lit list too, as 1-10, and keep
their 10 [static].

- **Added** (patch.py `PAD_COLORS`, to the end of all three lists, so the saved indexes 0-9 keep
  their colours): white (index 10: screen `#f9f9f9`, Mackie's white; lit `#ffffff`, at rest
  `#7f7f7f`), deep blue (11, `#2e70b7`) and deep purple (12, `#854d9e`), both from Mackie's own
  palette (`Color.loud`). Only ever add to the end [static, sandbox]. On the pads (XS, dev card): all
  three show, lit and at rest; deep purple is close to Mackie's lavender (`#a276b3`) on the screen but
  tells apart on the pad [device].
- **Screen**: Mackie's colour popup is 670 wide (10 swatches of 60); the patch makes it as wide as
  its swatches (13: 850), the channels' popup keeps its 10. A check on a light swatch the mod added is
  black (`DLZMOD_padSwatches`), Mackie's own ten keep their white check [sandbox, tests].
- **Older mod or stock** (going back, or a backup or snapshot restored there): index 10 and up has no
  entry. The screen draws the pad grey (`#333`, `Color.gray69` in the editor); the server sets
  `colorhex` to undefined, which the hub's JSON leaves out, so the pad's LED keeps the colour it had.
  Nothing throws; picking a colour again fixes it [static].

## Channel icons (#230, #375)

- **What a channel icon is** [static]: a glyph of a font, not a picture. The picker (`PopupIconColor`,
  about 780 x 320, one row) builds its buttons from `StripIcons` (10 Font Awesome 5 Pro glyphs, drawn in Regular: `Font.fa`, weight 400)
  plus the default (`""`: the channel's own, by its source). A channel stores the glyph character
  itself in `<prefix>icon` (`srv_data.json`, snapshots, channel presets, the backup); `getChannelIconFont`
  picks the font by code point (U+E900 to U+E9E1 the UI's SvgIcons, else Font Awesome). The hub's
  setter for the key is the plain one for every key: no type or length check [static], so any glyph
  is stored and shown, also on a mixer without the mod.
- **The font** [static]: glesgui has Font Awesome 5 Pro 5.15.3, Solid and Regular, compiled in, 1852
  glyphs each; the browser loads `/srv/fonts/fa/fa-solid-900.woff`, the same 1852 glyphs. The `.ttf`
  next to it is an older 936-glyph subset and unused. No brand logos (that is another font). The
  picker is the same on the XS and the full-size; `LITE_MODE` only changes the default icon list.
- **What the mod adds** (`dlzmod-icons.js`, patch.py "channel icons: ...", 4 anchors in the class):
  the picker gets 3 rows of 11: Mackie's default and 10 as they were, then the mod's chosen icons
  (`DLZMOD_ICON_EXTRAS`: one line each, [name, glyph], 21 at most), the last button **More**; the
  popup is 388 px high (colour row moved down) [sandbox]. A selected icon that is not in the rows
  highlights nothing there, as in stock.
- **More** opens a search popup (`DLZMOD_iconSearch`): a field that opens Mackie's keyboard
  (`DLZMOD_askPassword`; a browser's computer keyboard types into it too, `PageKbd` hooks the
  keys), the hint "Browse the icons at fontawesome.com/v5/search (version 5, Regular)" and a grid of
  4 rows x 11, scrolled by a drag or the wheel. Empty search: every icon by name. A tap sets the
  icon (`Data.set(prefix + "icon", glyph)`) and goes back to the picker, as Cancel does (a new
  `PopupIconColor` as Mackie's Icon / Color button opens it); a cancelled keyboard brings the search
  back. Ranking: the whole name, names starting
  with the words, a part of the name, anywhere; every word must fit.
- **The names** come from the font on the mixer, not from the mod: the server (`dlzmod-server-icons.js`,
  `DLZMOD_ICONS`, answered to any client with `DLZMOD_ICONS_LIST`) reads the WOFF 1 once per start
  (stdlib and zlib: the tables inflated, the `post` table's glyph names, the `cmap`'s Unicode
  format 4 subtable; 18 icons such as plus and infinity refer to the standard glyph order's names by index, which the mod's reader carries) and keeps the list. The Solid font gives 1852 names, one per glyph (Regular has the same names at the same code points), all private
  use (U+E000 up) [static, PC]. The mod ships no Font Awesome name list or metadata. A font that
  cannot be read leaves the search with a message and the rows as they are.
- Own images instead of glyphs: dropped (#230): no channel draws pictures today, it would be a new
  upload and write path, and the mixer has little free memory.

## Mod settings (Settings: Display, Network / Time, Modded)

Three tabs in Mackie's own row in Settings, besides Knobs / Faders (#433): Display, Network / Time
and Modded, for what is the mod's own. How the row fits every language, the layout and how to add a
setting: [modding-guide.md](modding-guide.md), "Mod settings". Every default on these tabs equals stock.

- **Look and wording** (#427, #428): text sizes as on Mackie's own pages (buttons `E1Button`'s 12 pt semibold,
  explanations 12 pt: larger looked out of place on the mixer), but button text white (`DLZMOD_button`) and
  explanations in `Color.text` (`DLZMOD_note`); a warning stands in red in the question, not on the page as well. A question's
  first button (`DLZMOD_popupButton`) is red when it deletes or replaces something (Delete, Load, Forget), as in
  Mackie's Factory Reset, else green (`tests/questions.js` has them all). "USB drive" is what recordings, settings
  and updates go on, as Mackie calls it; "Wi-Fi stick" the adapter.

- **In a browser** (#462) [static, sandbox: XS, full-size, a phone's 915 x 412]: the same tabs, names, cards and buttons
  in the same places. What only the mixer's own screen may do is there in grey, sends nothing when tapped and shows no
  value (a grey switch has no knob: neither on nor off, `DLZMOD_greySwitch`), with one line on the card, "Only on the
  mixer's own screen" (`DLZMOD_screenText`; "SSH: only on ..." where the rest of the card works). Grey: the cards
  Network (`DLZMOD_wifiCardBrowser`) and Remote Control (`DLZMOD_pairCardBrowser`), SSH, Go Back, Diagnostic Logging,
  the installer's backup's Delete, and Mackie's System Lock, Factory Reset and Format USB Drive (patch.py,
  `DLZMOD_screenLine`). In another form: Upload Update for From USB Drive, Download Settings and Download Logs for the
  two Save ones. In the browser of a device that may pair others Web Browser's Settings is Pair a Device and works, and
  the card says so ("Paired
  Devices" below). The server refuses what is grey whatever the page shows; of the network status a browser gets only
  whether it may pair.

- **Hide Header** (Display, #31): more room; also hides the red pad indicators and "DEMO MODE". Mackie's
  messages (toasts: "Saved: …", "Loaded: …", "Renamed", …) still show (#58): for their time (3 s) a
  message-only bar in the header's look lies over the tab bar, up to the gear, on the foreground layer,
  so nothing moves [sandbox]. It stays through a page switch (a snapshot load shows "Loaded: …" and
  goes to the Overview at once), a tap on it goes to the tab below, and it is gone on a full-screen
  page or when Hide Header changes [sandbox] (`DLZMOD_messageBar`, wrapping `TopBar.showMessage`). No
  setting of its own: every toast follows something the owner just did.
- **Meters** (Display, #38), key `dlzmod.meterMode`: 0 After Fader (Mackie's, default), 1 Both, 2 Before Fader. In Both,
  a dim second bar shows the level after the gain, before the fader (`.gain`), using the second bar
  `VUMeter` has but stock never turns on, and the clip light follows it; `dlzmod.preColor` (green /
  grey) and `dlzmod.preLevel` (strong / soft) set its look. The main L/R meter is before the master
  fader in stock already (no `.gain`, `.post` in front of the fader), so After Fader and Before Fader leave
  it as is (the line under Level Meters says so); in Both its dim bar is that level and the bright bar is computed: the level moved by the
  fader's dB (`modVuByDb(level, VtoMix(m.mix))`, as Mackie's own aux meters do), 0 when muted, as
  Mackie until `m.mix` is known (#134). With the fader above 0 dB the bright bar is longer than the
  dim one; the clip light still follows the level before the fader, so a clip caused by the fader
  alone shows only as a full bright bar. `dlzmod.meterMarks`: yellow and red zones
  at the stops of `Color.vuGrad`, dB notches on every strip meter and numbers beside LR (painted by
  wrapping the LR fader's `paint`); off = Mackie's plain meters. The scale is dB-linear over 80 dB with
  0 dBFS at the top [device: test tones at -6 and -30 dBFS].
- **Colors** (Display, #21): see "Themes and colours" below.
- **Network / Time**: three cards. **Network** (#12, #44): Wi-Fi and the mixer's name, below.
  **Remote Control** (#45, #48): control from a computer's web browser, off by default; below (phones
  and tablets: Mackie's web UI does not fit them and misses touches, #52). Its switch and the address are on the
  card, the rest under **Settings** in the popup Web Browser (a code, or the PIN with Own PIN and Random PIN; below) and, from
  there, **Paired Devices** (below). **Control With OSC** has its switch there too, the only one.
  Beside it: on or off, a device that asks, or that it is not running; why, the port and the devices are in OSC's
  popup, under **Settings** ("Control with OSC", below). **Date and Time** (#9, #13): the clock and the time zone, below;
  the one card that works in a browser, but for Pair a Device if it may pair others. Under each heading a short button
  (Settings, Networks, Rename, Change), and the popup's title says what it is.
- **Modded**: two cards [static, sandbox]. **Updates**: the version with What's New (its All Features opens the list What
  the Mod Adds, "Welcome after a fresh install" below) and, while the version before the last update can be put back, "Go Back" ("Don't Go Back" once chosen; grey in a browser;
  #56, [updates.md](updates.md), "Going back"); the status; one large green button that is always the next step,
  the other ways grey under it ("The next step" below); "Automatic Update Check" (#55). Go Back is ~70 px
  above the large button, so a tap meant for Install does not reach it. **Settings and Advanced**: Save Settings
  and Load Settings on the mixer's own screen (#390, "Settings and logs on the mixer itself"), Download Settings
  and Load Settings in a browser (#384); under "Advanced" whether SSH is on (`DLZMOD_sshLine`), **SSH**
  ("Network: Wi-Fi and SSH", below) and **Logs and Backup**; the credit. In a browser SSH is grey, and nothing says whether SSH is on.
- **The next step** (#429; `DLZMOD_updateStep`, `DLZMOD_UPDATE_STEPS`, the status in `DLZMOD_updateStatus`):
  Check for Updates, Download Update once a newer version is found, Install Update once one waits on the
  card, Restart Now once Install was tapped (#457). While it checks, downloads or copies the button says so
  and is greyed. What the owner does without a button
  stands in its place (`DLZMOD_UPDATE_ELSEWHERE`): switch the mixer off and on (Go Back chosen, or Install in a browser),
  install it on the mixer's own screen (a browser), see the release's page (a full install). Without a network the
  large button is From USB Drive with a drive in, Upload Update in a browser, else Check, greyed. An update
  that failed before is a grey "Try Again" (the same question as Install), large only when nothing better is left.
  While the mixer records (`DLZMOD_recNow`, from the hub's keys, as the server's `DLZMOD_recBusy`) what the server
  refuses is grey: Download, Upload, From USB Drive and Restart Now; the line under the status says why. Check,
  Install, Try Again and Go Back work meanwhile.
- **Scrolling text** (#429; `dlzmod-scroll.js`): the release notes scroll in What's New, in Download's question and
  in the message after an update; a drag, or the wheel in a browser, and a bar at the right only when there is more.
  `DLZMOD_scrollText` takes plain text, `DLZMOD_scrollArea` drawn rows (`content(t, w)` gives `{ h, paint(t, y, w) }`
  from top to bottom). By pixels, as Mackie's `List`, which their preset popup shows on the same top sheet: a `cropped`
  widget is clipped by Mackie's paint loop [static; the scrolling itself: sandbox, not on the mixer yet]. Each move
  repaints only the area, at most once a frame, and nothing repaints while nobody touches it.
  - **It glides on after the finger**, as `List` does, by Mackie's own `Scroller` (`DLZMOD_scroller`, the same settings):
    a timer at the frame rate measures while a finger is down, then moves the area. It ends by itself, at both ends, by a
    touch (which then opens no row, also within 250 ms of the last step), the wheel, and when the popup closes or hides.
    No `Scroller`, or one that throws: it stops with the finger, with a line in the log. [sandbox, both models, at the
    mixer's 30 frames a second: 150 px dragged, then ~100 px more in ~0.5 s with 14-15 repaints; 0 at rest, after
    closing in a glide and after closing under the finger]
  - **A repaint costs more than one of the Media list** [sandbox, XS, counted calls]: 7-8 KB of commands and 14-20 texts
    against 2.4 KB and 7 (plain rows), and it goes to the top sheet, which glesgui lays over the whole screen for each
    frame ([glesgui.md](components/glesgui.md), "The top sheet is a framebuffer of its own" [static]); the Media list
    paints straight on the screen. So the frame rate on the mixer may stay lower [guess, not timed].
- **Logs and Backup** (#431; `dlzmod-support.js`): the popup from the Modded tab, a row each (`DLZMOD_supportRows`; the
  popup's height follows the rows): Save Logs (#390), Diagnostic Logging (#302), the installer's
  backup (#57). A browser gets Download Logs and the backup's state only;
  what the server allows is the same as without the popup. Each question takes the popup's place and it comes
  back after it (`DLZMOD_supportBack`), unless its tab has left the screen or another popup is open. The server's own
  questions (an update, a settings file) close it first, as every popup of the mod's (`DLZMOD_askAlone`,
  [modding-guide.md](modding-guide.md)). The crash popup's Save Logs does not open it afterwards.
- **Backup row in Logs and Backup** (#57) [device, XS: the row shows the card's real backup and its size;
  Delete Backup itself static + unit tests]: "Installer's Backup" shows whether the installer's backup is on the card and its size (a stat of
  `DLZDATA/dlzmod-backup/emmc-user.img.zst`, never a read of the ~1 GB file), or that none is there
  (only a new install makes one), an unfinished `.part`, no DLZDATA seen, or "Shown when the
  recording has finished". "Delete" sits next to the row, grey in a browser
  and there only while there is something to delete; its question says that only a new install can make it
  again, to copy it to a computer first and to keep it private (it holds the settings).
  - Server (`dlzmod-server-backup.js`, `DLZMOD_backup*`): `DLZMOD_BACKUP` answers `DLZMOD_BACKUP_STATE` to
    anyone; `DLZMOD_BACKUP_DELETE` (in `DLZMOD_SCREEN_ONLY`, so not for paired devices either)
    answers `DLZMOD_BACKUP_RESULT`, then the new state. Both are entries in patch.py's existing
    handler table and callback list (no new anchor).
  - What is deleted: exactly `emmc-user.img.zst`, `emmc-user.img.zst.part` and `README.txt`, each as
    `<DLZDATA>/dlzmod-backup/<fixed name>` and only if a plain file (a link or folder under the name
    stays); no client value goes into a path. Then `rmdir` of the folder, which only works when it is
    empty, so anything else the owner put there stays with it. The README goes with the image: it
    describes it. Refused: from anywhere but the screen, while recording (also re-checked after the
    remount), while an update is sent or copied, with no DLZDATA seen, a second delete at once.
  - Written like the boot log copy: through `DLZMOD_rw` (the remount queue), the mount checked in
    `/proc/mounts`, `DLZMOD_roLater()` afterwards. Same code on the XS and the full-size (no
    `LITE_MODE`).

## Themes and colours (#21)

Settings → Display, the Colors card, three rows; Default in each is the contrast's own:
- **Contrast**: Normal (Mackie's look) or High.
- **Color**, for the faders' knobs, the meters and what is selected: White, Yellow, Orange, Red, Teal,
  Blue, Purple. Mackie's own channel colours, so they sit with the strips' colours as one family,
  except Red (`#e0533f`, calmer than Mackie's clip red); lighter with High contrast; no green, the
  default is green already. Every colour colours the meters, Red too: the clip block above a meter
  then stands out less, the owner's choice [sandbox, device]. A chosen light swatch gets a dark line
  inside its white edge, or the edge does not show on white [device].
- **Background**: Default or Tinted (a dark shade of the chosen colour). A plain black background
  differs too little from Default to be a choice: Default is black with Mackie's dark grey panels
  behind the stereo strips, LR, lists and popups [sandbox].

Keys `dlzmod.theme`, `dlzmod.bgColor`, `dlzmod.faderColor`, 0 = stock; the numbers are saved, so once
released the lists only grow at the end; a number a list does not have shows the default. A tap saves
that choice and the whole screen shows it at once: the screen is the preview, no Apply, no restart
[sandbox, device].

- **How** [static + sandbox]: Mackie's palette is one object, `Color` (100 names, 1223 uses), but
  widgets copy their colours when they are made, so changing `Color` later shows nothing. So, once,
  before `startGUI` builds the pages (patch.py), every palette colour any look changes gets a value
  of its own (`DLZMOD_tokens`: Mackie's colour moved one step in blue until it is no other palette
  colour, no colour a theme swaps in the code and no other such value; also one for the Modded tab's
  accent and one for the Overview's background, where Mackie writes `Color.black`). Where every
  colour is set for drawing (on the mixer in `wrapObject`'s property setters, every drawing call to
  glesgui passes there; in a browser on the canvas) a table turns each such value into the chosen
  look's colour, or Mackie's. A change rebuilds the table and repaints (`app.update()`): no restart
  (one would also risk systemd's start limit, 5 restarts within 10 s: dark screen until a power
  cycle). Mackie's look draws every value as Mackie's own colour. `Util.hex2rgba`/`brighter` of such a
  value give a value of their own, so a colour Mackie works out when a page is built (a list's
  selection colour from `Color.main`) follows a change too (`DLZMOD_sum`, at most 256 [static]);
  `Color.vuGrad` is changed in place (the meters keep that list). Colours written
  into the code outside the palette (~460 places, 226 values: greys for text, tracks, strip panels,
  knobs) go through the same table. Checked against the dump's `app.js`: every palette name the looks
  use exists, and no such value equals a colour written anywhere in it [static]. Found per page with a probe in the sandbox that records each colour drawn outside the
  palette and the code that drew it. The FX pages' light panels keep theirs (already dark on light).
- **High contrast** [sandbox]: black behind everything, white text, grey lines, buttons a step above the black
  with an outline (Mackie's own `Button` border, patched on in `paintBody`), selection in a strong
  yellow, meters a lighter green.
- **One piece** [sandbox]: Tinted also moves Mackie's greys on it (buttons, panels, meter
  tracks, tab bars; palette and written into the code) into its hue (`DLZMOD_tint`), and with an own
  colour the panel edges and lines between areas are a soft shade of it. Default leaves
  the greys stock. Channel icons and colours, warnings (mute, clip, +48V) and the knob panel's
  parameter colours (they match the knob rings) stay Mackie's [static].
- **The mod's tabs** follow the chosen colour everywhere. Display and Network / Time are in Mackie's green
  (`Color.main`) like his own; Modded and what needs a look (a device that asks) in the mod's yellow, which an own
  colour takes over (`DLZMOD_accent`). The yellow mark before a tab's name stays yellow, dark on the lit tab.
- **Knob LEDs stay Mackie's**: the knob rings' colours (`K.N.color`, to the fader board) are
  `Color` values: each goes out as Mackie's colour it stands for (`DLZMOD_ledColor`). Pad colours
  and Mackie's other colour lists (channels, auxes, samples) are never themed.
- **From the mixer's screen and from paired devices** (#462): one look for the mixer and every browser, which all follow a
  change at once [sandbox]. From a paired device the server takes only a whole number its list has
  (`DLZMOD_LOOK_KEYS`, held against app.js's lists by a unit test), as every screen draws with it; an unpaired
  device's is refused, and OSC has no address for the three keys. No limit on how often: a change is a new table
  (0.12 ms on a PC) and one repaint of the page, drawn once a frame however many come, and goes to the card with the next
  save of the state, as any other setting a paired device may change [static].

## Recording refused (#15)

A recording that cannot start says why in the header's message line (red, 5 s; `showToast`, so the
message bar shows it while the header is hidden), on the mixer's screen and in browsers alike. Node
backend facts: [components/node-backend.md](components/node-backend.md), "Refused starts".

- **Texts** ("SD card" or "USB drive", the destination Settings → Recording chose): "Not recording: no
  SD card", "…: SD card format not supported", "…: the SD card is full", "…: the SD card is
  write-protected", "…: the SD card cannot be written to" (any other failed start), "…: no free file
  name" (`DLZMOD_recName` found none).
- **Server** (`dlzmod-server-recrefused.js`): `A()` is patched to `DLZMOD_recStart`, which looks
  before stock does anything: medium missing or not supported (the hub's `sd`/`usb`), or under a
  minute left (`df` on the mount, stock's own CARD FULL margin; a failing `df` counts as room). Then
  it runs stock's start; a throw (the remount) or a start that leaves `recState` not ACTIVE is told
  too, and logged. A throw is no longer passed on (the record key has no catch). A press while a start is on
  its way is dropped, for 60 s at most (its remount may wait 40 s behind a hanging one): then the start is
  given up and told, and the next press goes ahead (a remount or `df` that hangs in the kernel never
  answers). Should its remount answer later, stock's part stops there (`n.gone`, patch.py). `HWREC` runs
  `DLZMOD_recKey` first: One Tap Record, READY or FULL, medium missing or not supported, or FULL.
  (`restarting`: Restart Now, [updates.md](updates.md).) The reason goes to every connection as `DLZMOD_REC_REFUSED {why, medium}` through stock's
  broadcaster, and to the log.
- **App** (`dlzmod-recrefused.js`): `DLZMOD_showRecRefused` makes the text. A press on the greyed-out
  record button (unsupported format, full card), which stock leaves unanswered, is told on the
  screen itself (`DLZMOD_recButtonRefused`, patched into the button's release).
- **Not covered**: the timer button without a medium (stock's design: the button is a timer then),
  the sample recorder, a card that fills up during a take (stock stops it: label CARD FULL).
- Tested: unit tests only; the mixer's no card, full card, write-protected card are not yet
  [static].

## A failing card (#383)

A popup on the mixer's own screen when its SD card starts failing (what that looks like in the log:
[hardware.md](hardware.md), "Running from the card"). It suggests a restart and never does one. App mod
only (`dlzmod-failingcard.js`), the same on both models: no unit, no patch anchor, no server part.

- **Where it runs**: in app.js, the process that draws the screen, every 5 s from the start of the
  GUI. It reads `/proc`, `/sys`, `/dev/kmsg` and `/run` only, with synchronous reads (the kernel
  answers them from memory; `fs`'s asynchronous ones share 4 threads that a hanging read could hold), and
  starts no program. app.js itself reads no file from the card once it runs, except programs' own pages,
  below [static].
- **Signs, each enough for "not working properly"** (one line in the log at once, then no more looking; the
  poll ends when the message was read):
  - `/` read-only in `/proc/self/mounts`. The device is taken from that line, so the eMMC, DLZDATA (which
    is read-only most of the time) and sticks never count.
  - The kernel log (this start's from its beginning): `I/O error, dev <disk>` (not for DISCARD),
    `<disk>: recovery failed!`, `EXT4-fs error (device <partition>)`: one is enough, the kernel has
    given up on it by then. `sunxi-mmc <the slot's controller>: data error`: 3 within 10 min, because
    these can pass on a retry. Good cards had none in the kept logs and the failing dev card 4 within a
    second, all recovered, in the start before it gave up [device]. Only lines from the kernel itself.
  - A hanging write, which logs nothing: `dlzmod-clock` writes `<pid> <seconds since power-on>` to
    `/run/dlzmod-clock` after each of its saves (one a minute; also after one that failed: the card
    answered). Older than 120 s, with that process still there: a save has hung for a minute. No probe
    write of its own. So the message comes 1 to 2 min after the writes stop.
- **After a start that follows errors**, until it was read (`/run/dlzmod-card-told`): the initramfs checks
  the system partition before every start (`fsck -a`), and after an ext4 error that check repairs it and
  sets the error count back to 0, so `/sys/fs/ext4/<partition>/errors_count` (in this kernel [static:
  System.map]) mostly reads 0 again [PC: the initramfs's own e2fsck under qemu]. What stays is that check's
  log in RAM, `/run/initramfs/fsck.log`: "contains a file system with errors". Both are looked at. A
  power cut gives only "recovering journal" there and is not told.
- **Without the others**: server.js gone changes nothing: app.js keeps drawing and gets touches from
  glesgui directly (its "Connecting..." block is a page element glesgui never draws) [static]. app.js gone:
  no message, and systemd's restart has to read node from the card. glesgui or Weston gone: nothing can
  draw. A start that hangs before the GUI (~30 s): no message, the next start tells it if ext4 could still
  write the error down.
- **Not covered**: errors that ext4 could not write to the card and that are gone at the next start; plain
  read errors are told when they happen, not after a start (ext4 does not count them). Linux may drop
  program pages that were not used for long and read them back from the card: the poll keeps its own in
  use, the popup's first drawing could still wait on such a page [guess; memory would have to be short].
- **The popup** is Mackie's own message. It waits until no other popup is open (looked at every 5 s), so it
  does not come up under a finger that answers a question, nor under a progress popup's spinner, which draws
  over it; behind a progress popup it waits as long as that takes. A page switch leaves it
  (`autoCloseModal: false`), but Home closes every popup: closed without its own button, it comes again
  within 5 s [sandbox]. A popup that opens on top takes the message's drawing with it when it closes, while
  the message stays open and blocks the taps: the poll draws it again, so for up to 5 s it is there unseen,
  and a tap on its button then does not count [sandbox]. If both messages wait, only the one about now is shown. Asleep, it is there after the wake.
- **Cost** [guess, not measured on the mixer]: no process of its own; ~5 small reads every 5 s, the whole
  kernel log once at the first look (894 lines in 60-116 ms with the mixer's node under qemu, less on the
  mixer); some tens of KB.
- Tested: unit tests (`tests/failing-card.js` in the app mod), `tests/clock.sh`; on the PC a small ext4 disk
  made to fail for real, with the real `dlzmod-clock` and e2fsck, what the kernel then left read by this
  code: told are errors on every write, writes that hang (after 2 min), a damaged folder and the start
  after it; not told a good disk, a power cut and a hang that passed. On the mixer: not yet.

## Welcome after a fresh install (#434)

One popup on the mixer's own screen: the time zone (stock is UTC, so recordings are off by it), what the yellow mark
means, and the list What the Mod Adds. The same for both models; the list names Knobs or Faders by model.

- **A fresh install or an update**: only the install writes `/var/lib/dlzmod-update/welcome`, holding the label it put
  in `installed` (`mark_fresh_install` in `apply-mod.sh`, called by `card-core.sh` alone; `dlzmod-update` runs its own
  list of steps). A card without the file gets no welcome, whatever version it was installed with. With the file it is
  due only while its label is still the installed one and no update left a `previous.tar` (`DLZMOD_welcomeDue`);
  otherwise the file goes, so Go Back does not bring it either. A new install on an old card counts as fresh.
- **Round trip**: the server sends `DLZMOD_WELCOME` last when the mixer's own screen has loaded
  (`DLZMOD_updateNoteSend`); closing it sends `DLZMOD_WELCOME_SEEN` (in `DLZMOD_SCREEN_ONLY`), which removes the file,
  flushed. Switched off before that: it comes again at the next start.
- **When** (`dlzmod-welcome.js`): 2 s after the screen loaded, then a look every 2 s until it was closed. It opens only
  when the crash message may (`DLZMOD_crashMayOpen`: no recording running, paused or being saved, no lock, awake, no
  full-screen page such as Mackie's layout choice), no crash or failing card waits to be told, and no other popup is
  open (Mackie's tour, an update's question). A recording or the lock takes an open one away at once, the others within
  2 s, and it comes back afterwards. A page switch leaves it.
- **Closing** it in any way counts, Home included. Time Zone (`DLZMOD_zonePicker`) and the list take its place and
  count too; it opens again after them, unless something is in the way by then. The answer to a new zone is the zone in
  the welcome, not a message. The green button is the first one not used yet.
- **The list** (`DLZMOD_addsSubjects`, drawn by `DLZMOD_addsList`): one list that scrolls ("Scrolling text", above), a
  heading per subject and a row per entry, what and where; the yellow mark's meaning and Close stay in place under it.
  Also from What's New on the Modded tab (**All Features**; closing it goes back there), in a browser too. The other
  two popups with release notes, Download's question and the message after an update, have no such button. A setting that moves, or a new feature, changes it there
  and in the README's "What the mod does"; `tests/welcome.js` checks that each Settings tab it names exists. What needs
  no finding (safer updates, the recording fixes, the messages) is not in it.
- **Control Modes** in the list: what is not in every one says "(Pro mode)" or "(not in Easy)" [sandbox, both models].
  Only Pro has the Limiter, the EQ page and a headphone's page; Enhanced has the main out's gate as Noise Gate on
  Advanced Controls; Easy has no Channel tabs, sources or Link Mic. The rest is in all three.
- **A question from the server** (an update, a settings file) closes the list and the zones first (`DLZMOD_askAlone`);
  the welcome does not come back over it, as its button was already pressed. An open welcome gives way and comes back
  after the answer, as for a recording [sandbox].
- Tested: unit tests; the file with the real `apply-mod.sh` in WSL [PC]; the popups on both models [sandbox]. Not yet: a
  real install on the mixer. `tests/cardbind.sh` checks the file on a rehearsed card.

## Time zone (#9)

- **Why**: FAT keeps local times, and the kernel converts file times with its own offset, which
  stock leaves at 0: recordings showed 1-2 h early on a computer ([system.md](system.md), "Clock").
- **Stored the system's way**: `/etc/localtime` (a link into `/usr/share/zoneinfo`, swapped in with a
  rename) and `/etc/timezone` (written durably), by the server mod (`DLZMOD_time`, one command
  `DLZMOD_TIME {op}`: `status`, `set`; answers to the sender only). A name must be
  `Region/City` (up to three parts, no dots) and a tzdata file (`TZif`) under zoneinfo, not in its
  `right/` (leap seconds, 27 s off) or `posix/` trees and not `Factory`/`posixrules`; `/etc/timezone`
  is written first, so a failure there changes nothing. The zone
  shown is the link's (what the system uses), else `/etc/timezone`'s, else `Etc/UTC` (stock). An
  update keeps both files (the card's `/etc`). Default: stock's UTC.
- **The kernel's offset**: `hwclock --systz --utc`, which only sets `sys_tz` (no clock, no RTC):
  by the server right after a change (failing: the minute loop below gives it a changed offset,
  "Recording times follow it within a minute"), by
  `dlzmod-clock floor` at every start before it compares file times with the clock, and by the
  clock saver's minute loop when `date +%z` changes (summer time). A fixed offset per change, so a
  file written in summer reads an hour off in winter on the mixer itself; a computer shows the
  time it was written in local time either way.
  Media already mounted keep the times of files the kernel had read before a change (it converts a
  FAT time when it reads the file in and keeps it) until they are mounted again or the mixer restarts;
  files written after the change are right [static, device review]. Accepted after the device review
  (tier 4, b86337b, both SAFE TO RUN): `*.dlzmod-new` temp files a power cut can leave in `/etc`
  (the next change removes them, nothing at start reads them); up to a minute of times off by an hour
  at a summer time change; a failed `zone` at start is tried again only when the saver starts.
- **On the dev card** [device, 2026-10-28, dev-eea8374]: Europe/Amsterdam picked on the screen wrote
  the link and `/etc/timezone`; `date` CET, `date -u` an hour earlier; the saver's loop logged
  `kernel time zone: CET (UTC+0100)` within the minute. The next start set CET at 11.2 s, before the
  floor, which then moved the clock 3 s past a recording made in local time (without the zone that
  file would have looked an hour ahead and been left out); chrony stepped the rest at 34 s. The new
  recording's FAT time is the local time it was made: 15:35 in Windows (11, W. Europe Standard Time,
  the card in a card reader); the older ones, written before, stay an hour early.
- **Who**: the status for anyone who asks (the answer to the one who asked); a change from the mixer's own screen and from paired
  devices (`dlzmodPaired`), not from an unpaired browser (pairing off) [static; unit tests].
- **The card**: the zone and its offset (node's ICU, `DLZMOD_tzInfo`; the time there is on the clock
  card), every 3 s while shown; its Change opens a list (`DLZMOD_zonePicker`) the way Windows lists zones: 42 rows
  (`DLZMOD_zoneList`), one per set of clock rules, sorted by winter offset ("UTC+01:00 Amsterdam,
  Berlin, Paris, Rome, Madrid"), 14 per page reading down two columns, opened on the zone set; a row
  sets it at once. Not a bare offset ("GMT+1"): that would not follow summer time. A browser shows
  its own zone (`Intl...timeZone`) with Use This Computer's Zone, which takes any zone the mixer has [sandbox].
  `tests/patches.sh` checks every row against the dump's tzdata and the zone's real winter offset.

## Clock (#13)

- **Why**: without internet the clock only goes forward from the time saved before the last
  power-off (#1, `dlzmod-clock`), so it is not the right time ([system.md](system.md), "Clock").
- **Where it came from this start** (`DLZMOD_clockSource`): `internet` once `chronyc -c tracking`
  gives a leap status other than `Not synchronised` (then it stays so and chronyc is not asked
  again), else `hand` or `device` after a set below, else nothing ("Not checked since the start");
  chronyc at most every 10 s (by uptime, which a clock change does not move) [static; unit tests].
  `hand` and `device` are also written to `/run/dlzmod-clock-how` (`DLZMOD_clockKeep`: temp file,
  rename) and read back when the server starts (#208): `/run` is a tmpfs, so a restart of the mixer
  software keeps them (the date in recording names, no browser's time over a time set by hand) and a
  power-off clears them; `internet` is not written, chronyc is asked again. A file that cannot be
  written only logs: the clock is set all the same [static; unit test]. On the dev card [device,
  2026-11-02]: `/run` is a tmpfs (`findmnt`, 100 MB); with chrony stopped, the clock set by hand
  wrote `hand`, and after `systemctl restart evolve-node` the file was still there and the next
  recording got the date (`REC_0006_penguin_2026-11-02_0952`).
- **By hand** (`DLZMOD_TIME {op: "clock"}`, the screen and paired devices): the picker's date and
  time in the mixer's zone (`DLZMOD_tzEpoch`, the offset of that moment; a time skipped in spring
  comes out an hour later), or a browser's own time (Use This Computer's Time). It may go back: the
  way to correct a clock set too far ahead, which the forward-only fake-hwclock would keep. Refused
  with internet (chrony would only slew it back) and outside 2025-2099.
- **From a browser at connect** (`op: "sync"`, sent by `DLZMOD_connected` after the hub's `INIT` at
  every connect and reconnect, patch.py on `$NET.onConnect`): sent by every browser page, told by
  `$ENV.isNode`, not `EXTERNAL`: Mackie's page waits for the answer to the first connect's `INIT`
  before it sets `EXTERNAL` (#468) [static; unit test]. Taken only from a paired device (the screen
  has the mixer's own clock), only more than 5 s forward, 2025-2099, not with internet and not after
  a time set by hand this start; no answer (a failed `date` is only logged).
- **A step forward during a recording** (the sync, #468): applied at once; nothing found there that
  minds it [static]. The take's counter (`recTime`) comes from dspserver's recorder (`StereoMtkRecorder` in the
  graph), and no direct call from the recorder's code reaches a wall-clock read (its waits use the
  monotonic clock; calls through pointers were not followed); the pads' positions come from the graph
  too [guess: counted in samples there]. dspserver reads the wall clock for logs, the WAV's origination time and at its start.
  server.js names the file at the start and its autosave is a node timer (monotonic); the screen's
  stopwatch uses `performance.now` and its frames `DLZMOD_frameNow`. Not tried on the mixer.
- **Setting it**: `date -u -s @<seconds.ms>`, then `dlzmod-clock save` at once (its minute loop
  would within a minute: a failed save only says "It is saved within a minute"), so the time
  survives a power-off. Not the RTC: the kernel writes it only after an NTP sync (`rtcsync`).
  Online, chrony steps a hand-set time within its first three updates (`makestep 1 3`) [static].
- **A clock that goes back**: waits in the server mod are measured with `DLZMOD_monoNow` (Date.now's
  scale, a clock that never jumps), not `Date.now()`: with the wall clock set back (by hand, or by
  chrony after a phone's time that was ahead) the 10 s before a medium goes read-only again would
  have lasted as long as the jump, and the wrong-PIN pause too [static; unit test, device review].
  The screen too: app.js makes its own frame timer under node (no `requestAnimationFrame` there;
  search `lastRafTimer`), which waits 17 ms minus the time since the last frame by `Date.now()`, so a
  step back stopped every frame for the length of the step [static]. patch.py gives that timer
  `DLZMOD_frameNow` (`performance.timeOrigin + now()`; app.js runs as `node app.js` (jsdom without
  its own `requestAnimationFrame`) and leaves node's own `performance` in place). The other
  `Date.now()` uses in app.js (a double tap, a swipe's speed) misread at most once. Stock rarely
  steps back much: its saved time is always behind; with a time set by hand, a phone's time or the
  #1 floor it can.
- **Touch after a step back** (#188): Mackie's `glesgui` polls the touch panel at most every 20 ms
  by the wall clock (`system_clock::now()`, its touch poller at `0x22264`), so after a step back no
  touch reaches the app for the length of the step, while the screen keeps drawing [static,
  disassembly]. On the dev card [device, 2026-10-28, dev-e621027]: offline start, clock set 5 min
  ahead by hand at 52 s, Wi-Fi stick in, chrony stepped it back 323 s at 75 s; the screen kept
  drawing (the brightness knob's value changed on it), touch came back after about 5 minutes, and
  the card said "Set from the internet". The earlier run (dev-7c89412, step back 91.6 s at 62 s,
  "the screen stood still", restarted by hand) had both waits; which one the user saw is not known.
  A step forward does neither. The fix (#188) is in glesgui itself: `dlzmod-glesgui` points that
  call at the steady clock ([glesgui.md](components/glesgui.md)). A new card gets it from
  `card-core.sh`; an updated one from `dlzmod-update` at a start without an update file (not in the
  update's sandbox: its stage is in RAM, glesgui is 42 MB), used from glesgui's next start. Only a
  glesgui with the stock hash is changed; at later starts it reads only 4 bytes [static; tests/glesgui.sh].
  On the dev card [device, 2026-10-28, dev-6e44350]: the start after the drop-in patched it at
  19.5 s (~8 s, once; Mackie's node processes started at 19.8 s instead of ~12 s); glesgui started
  0.04 s later (no ordering between the two: by chance) and so already ran the patched file
  (`/proc/<pid>/exe` not "(deleted)"); later starts silent. Then
  offline, the clock set 5 min ahead, Wi-Fi in: chrony stepped back 292.6 s at 87 s and touch kept
  working. The rest of glesgui, dspserver and faderlink waits on nothing a step can stall (#144,
  [glesgui.md](components/glesgui.md), "Nothing else waits on the wall clock") [static].
- **The floor's search time** (#209): `find -printf '%T@'` stats every file, and on FAT each stat
  of a name not yet cached reads its folder from the start, so the time grows with the square of
  the files in one folder. All recordings go into one folder (`DLZ_Creator_XS_Recordings`, up to
  `REC_9999`; a multitrack take is one 14-channel WAV, split every ~17 min). On the PC [WSL, FAT32
  image, cold cache]: names alone take the same at 0 and 5,000 files (~120 ms, mostly process
  start); with times, +0.1 s at 1,000 files, +0.4 s at 2,000, +2.6 s at 5,000, past the 10 s limit
  at 20,000; 5,000 spread over 10 folders +0.3 s. The mixer's Cortex-A7 is many times slower than
  the PC, so a folder of a few thousand takes reached the 10 s limit at every start (measured below);
  on the cards seen so far (≤ ~10 files) it took 0.5-1.5 s, nearly all
  fixed cost. On the mixer [device, 2026-11-11, dev card XS, 3,000 empty files in
  `DLZ_Creator_XS_Recordings`]: `find` with times took 15.4 s with the folder already cached, so
  at a start the old floor ran into its 10 s limit and gave no answer. What the floor gains is
  small since the minute saver: at most the minute between the last save and the power-off. Decided: keep the floor, but make its time not grow with the number
  of recordings (#234). Since #234 the floor reads the times raw (`fattimes` in `dlzmod-clock`, a
  python3 `-I -S` stdlib reader): the boot sector, then every folder's cluster chain once, read-only
  from the device mounted at DLZDATA (`/proc/self/mounts`, vfat only), taking each entry's flags,
  start cluster and write time, no names (deleted entries, long-name parts and the volume label
  skipped, folders followed, `.`/`..` not). The times as the kernel gives them: FAT's local fields
  less the offset `zone` gave the kernel (`hwclock --systz`; 0 when that failed, as systemd leaves
  it), out-of-range fields as `fat_time_fat2unix` takes them. FAT16 and FAT32. A damaged folder
  chain is read up to the damage, as the kernel's readdir does, and a chain over FAT's 2 MiB folder
  maximum (a loop or cross-link) is cut there, both logged; a folder whose start cluster is out of
  range is left out. FAT12, a broken boot sector or a read error (exit 2, logged) fall back to
  `find` in what is left of the 10 s limit; a raw read over the limit gives no answer and no `find`
  after it. (`dlzmod-update` mounts an exFAT DLZDATA too, since v0.9.1, but leaves this step out there.)
  On the PC [WSL, FAT32 with 512-byte clusters, loop mount, cold cache]: 0 / 5,000 / 20,000 files
  in one folder ~55 / 54 / 69 ms raw against 45 ms / 6.9 s / 111 s with `find`; the raw times equal
  the kernel's for 301 files (long names, a deleted file, nested folders, 1980 to 2033) [static;
  `tests/clock.sh`]. On the mixer [device, 2026-11-11, dev card XS]: the whole floor (its log
  line's ms) took 740 and 480 ms with 92 files on the card (the old floor: 950 ms on the same card),
  1,110 ms with 3,000 more in the recordings folder; after a recording and a switch-off within the
  minute, the floor moved the clock 44 s forward, past the new recording.
- **The card** (Date and Time): the date and time in the zone, where they came from (yellow without a source);
  Change (`DLZMOD_clockPicker`: day, month, year, hour, minute with arrows that repeat while held, as Mackie's unused
  `PageTime`), off with internet, and Change for the time zone. In a browser the first also has Use This Computer's Time, with
  that time in the mixer's zone above it (`DLZMOD_ownTime`), the second Use This Computer's Zone, with the zone's name
  above it [sandbox].

## Network: Wi-Fi and SSH

Wi-Fi and the mixer's name are on Network / Time, SSH and, in Logs and Backup, Diagnostic Logging on Modded.

- One command `DLZMOD_NET {op}` (`status`, `scan`, `connect`, `forget`, `ssh`, `sshKeep`, `hostname`); answers go
  to that screen only. One change at a time.
- **The poll** (every 3 s while Network / Time or SSH's popup is open, not on a sleeping mixer's own screen; Logs and
  Backup asks once, when it opens; the Modded tab too, and every 3 s only while SSH's state is unknown or changing): with
  Web Browser, Paired Devices (`list: true`: with the list) or OSC open only that part (`only: "pair"` or `"osc"`),
  which starts no program. The whole answer keeps what
  `nmcli` and `systemctl` said for up to 30 s (`DLZMOD_netProbeKept`), and asks them again at once when the
  kernel's interface list changes (`operstate`, `carrier_changes`, the IPv4 addresses) or after a
  change, and every time after a failed `nmcli` and while the Wi-Fi connects or the stick is not ready
  (or not listed by NetworkManager yet). Asking them at every poll
  made cores 0-2 ~5 points busier each, ~14 % of one core together [device].
- **Changes only from the mixer itself**, also for paired devices (#45): a phone must not set the
  root password; one thing a paired device gets if the owner allows it, a code to pair another ("Paired Devices"). server.js's socket.io and TCP
  connections stamp their send function with `dlzmodLocal` (peer 127.0.0.1 or ::1); the screen
  (app.js in jsdom) connects to 127.0.0.1. Other devices get an empty status (no network name,
  address or SSH state; a browser asks only whether it may pair others) and nothing is run
  for them.
- Children run at normal priority (`chrt -o 0 nice -n 20`): evolve-node runs nice -20 (and stock's
  SCHED_FIFO 20 on a card the #140 drop-in has not reached yet), which they would inherit.
- **Wi-Fi** through NetworkManager (`nmcli` via `execFile`, no shell). A stick counts when nmcli has
  a `wifi` device. Connect writes a root-only keyfile
  `/etc/NetworkManager/system-connections/dlzmod-wifi-<hex of the name>.nmconnection` (atomic, with
  folder fsync), then `nmcli connection load` + `up`; a failed connect removes it. The password is
  never in an argument, a hub key or a log line. [device: scan, connect, reconnect after a restart,
  the web UI and SSH over Wi-Fi]
- **SSH**: on = `chpasswd` (password on stdin, 8 to 64 characters) + `ssh-keygen -A` (up to 180 s:
  RSA on the A40i) + `systemctl enable --now ssh`; off = `disable --now`. The drop-in also throttles logins
  (`MaxAuthTries=3`, which counts every key an SSH agent offers, `LoginGraceTime=20`,
  `MaxStartups=3:50:10`). The question before it goes on (`DLZMOD_confirmSsh`)
  warns that the password gives full control, for trusted networks only, and not to change Linux; apt has no
  sources (#54, [updates.md](updates.md), "Ubuntu's packages"); the popup itself ("SSH") has no warning.
  While an on/off runs, the popup and the Modded tab's line say "Turning on…" or "Turning off…" in yellow and
  the popup's controls wait, also once the spinner popup is tapped away (#67): from the tap on (the screen marks its own
  change until the outcome or the popup's time-out), and from the server's status (`sshBusy`,
  `on`/`off`) after a reload. [device: on and off, popup tapped away, at once]
  Other devices see nothing of SSH.
  **Off again after every restart** unless "Keep On After a Restart": `ssh.service.d/dlzmod.conf`
  lets sshd start only while `/run/dlzmod-ssh-on` (written when SSH is turned on, gone after a
  restart) or `/var/lib/dlzmod-ssh/keep-on` exists. Neither marker is a hub key; off drops both
  before `systemctl`, so even a failed stop is off at the next start. `ssh.socket` is masked (its
  `ssh@.service` would skip the condition). Mackie's factory SSH access (its keys) is removed on the
  card. [device: on, login as root over Wi-Fi, off after a restart, keep-on]
  Accepted: open sessions survive "off" (stock `KillMode=process`); the root password stays valid
  after SSH is off (console);  after the update that
  brings a changed drop-in, systemd uses the new one only from the next start (no `daemon-reload`).
- **Mixer Name** (#17, a row on the Wi-Fi card: name + `.local`, "Rename" opens Mackie's keyboard):
  `DLZMOD_NET {op: "hostname", name}`, only from the screen, one change at a time. The server turns the
  text into a hostname label (lower case, spaces and `_` to `-`, other characters dropped, 1 to 63
  characters, no hyphen at either end; `localhost` and any name `/etc/hosts` already has refused;
  nothing left = refused) and shows the
  result; an empty entry goes back to the stock name (`mackie-dlz-creator-xs` with `/root/.dlzlite`,
  else `mackie-dlz-creator`: the only place the model is told apart). Writes: `/etc/hosts` (only
  the old name's tokens and the `127.0.1.1` line change, a line's indent and trailing comment kept,
  every other line byte for byte; temp file,
  fsync, rename, folder fsync) and, through `hostnamectl set-hostname`, `/etc/hostname` plus the
  running name; then `systemctl try-restart avahi-daemon` (it takes its name at start; the dump has no
  `avahi-set-host-name`; try-restart never starts it when it was off). A failing `hostnamectl` puts the
  old `/etc/hosts` back, unless the running name did change. A browser paired at the old `.local` name
  pairs again (its cookie belongs to that name); the popup says so. faderlink's marker
  `/root/.sethostname` is never touched, so the name is not set back. NetworkManager needs nothing:
  dhclient's `send host-name = gethostname()` is read when it asks for a lease, so the router's list
  follows at the next lease or reconnect. Stock only uses the name for `.local`; no page or text of
  Mackie's shows it. [device, XS: a rename from the screen, then the mixer at `<name>.local` from a
  computer; whether avahi needs the restart and how soon the router shows the name are open]
- **USB Wi-Fi stick**: the mixer has no Wi-Fi of its own (no Wi-Fi node in the DTB, [system.md](system.md)).
  The stock kernel has many USB Wi-Fi drivers and blacklists none [static]. The TP-Link Archer T3U
  (AC1300, RTL8822BU, 2357:012e) is not in the stock `88x2bu` driver's id list, so
  `90-dlzmod-usb-wifi.rules` loads `88x2bu` and adds exactly that id (`new_id`) [device: `wlan0`,
  `unavailable` for ~2 s at boot, then `disconnected`; no USB over-current or disconnects in `dmesg`
  while connected]. Sticks that first show up as a Realtek driver CD (0bda:1a2b) are ejected by
  `70-dlzmod-wifi-zerocd.rules` → `dlzmod-zerocd-eject`, started through `systemd-run --no-block`
  because udevd holds the device open during its event and the kernel refuses the eject until then;
  it retries for 10 s [static: no such stick tried yet]. Ethernet works as on stock.

## Bluetooth Name (#17)

The name phones see, on Mackie's own Bluetooth panel (Settings, Bluetooth / Disk) [static + unit
tests + sandbox; on the mixer: to check, Q37]. Mackie's side: [components/faderlink.md](components/faderlink.md),
"Device name".

- **The panel**: a row "Name" (the mod's yellow mark) between the status and the buttons, with the
  owner's name or the stock one (`DLZ | Creator XS` with `/root/.dlzlite`, else `DLZ | Creator`);
  under it, in yellow, "Restart once more to set the name" while a rename waits and the start
  script did not run in this boot (`again`, below), else "Phones see it from the next start" (or "Original name from the next start")
  for a rename made after this start, else "Phones see it once Bluetooth is on" (or "Original name
  once Bluetooth is on", only while the start has not taken the Back request yet) while the module does
  not have it yet (an own name and no marker; with no own name and nothing asked, no note); "Not given to Bluetooth
  at this start" in red when this start's faderlink could not take it and nothing newer is asked. **Rename** takes the left half of the buttons' row, Unpair... the right half (patch.py,
  "bluetooth name:"). Rename opens Mackie's keyboard with the name in it, at most the stock name's
  length (16 XS, 13 full-size: faderlink's frame has no room for more); empty = back to the original.
  The popup says it comes at the next start once Bluetooth is on, and that a phone paired before may
  show the old name until it pairs again. The panel asks for the state when its tab is picked and
  when Settings shows on that tab (`onShow`, no `setPage` then).
- **Server** (`dlzmod-server-bluetooth.js`, `DLZMOD_bt*`): `DLZMOD_BT_NAME` answers `DLZMOD_BT_NAME_STATE` to
  anyone (`{name, stock, max, pending, asked, again, last, remote}`: pending = a request or no marker,
  asked = a request newer than this start's status file, again = pending and no
  `/run/dlzmod-faderlink/ran`, which `dlzmod-faderlink` writes at every start; remote = the sender may not
  rename: neither the screen nor paired); `DLZMOD_BT_NAME_SET {name}` from the screen and paired devices
  (`DLZMOD_PAIRED_TOO`, and its own check `DLZMOD_btMay`). Paired devices together at most every 10 s
  (`DLZMOD_BT_PAIRED_MS`: each rename writes and syncs two files) and not while the mixer records, as for an update or
  settings they send; the screen has neither limit, and the name it already has writes nothing for anybody. A new name
  goes out as `DLZMOD_BT_NAME_CHANGED`, without the name: each screen and browser that shows the panel asks
  again and gets its own `remote`; one under the open keyboard asks when it shows again. Trimmed,
  printable ASCII 0x20-0x7E, 1 to max; the stock name = back. Writes, each temp file + fsync + rename
  + folder fsync: first the request `/var/lib/dlzmod/bt-name-new` (empty), then the name
  `/var/lib/dlzmod/bt-name` (no newline), or for back the name removed. A power cut in between leaves
  the old name asked for again, never a new name on the panel that Bluetooth does not get. The
  marker `/root/.bt-name-set-v2` is never touched here: a running faderlink looks at it at each
  turn-on of Bluetooth and would send its own name. `/root/.dlzlite` is only read. Same code on both
  models; only the stock name and the length differ (by `/root/.dlzlite`).
- **The start** (`dlzmod-faderlink`, dash, from faderlink's drop-in; everything else stays stock's
  unit: real-time 20, nice -20, `Restart=always`, before `basic.target`):
  1. `/run/dlzmod-faderlink/tried` there (a start earlier in this boot): the old copy removed, stock
     (after step 5).
  2. The request there: the marker, then the request removed, both folders synced.
  3. A name and no marker: `tried` written (touch: a failed redirection of `:` would end the shell),
     the copy's folder `/dev/shm/dlzmod-faderlink` made new (whatever was there removed, a link
     never followed; `mkdir -m 700`, then a real folder of root's), then `dlzmod-btname` at normal
     scheduling (`chrt -o 0`, `nice -n 20`, `timeout 10`: faderlink is `Before=basic.target`); on
     success status `patched` and `exec` of the copy there; else the folder removed, step 5, status
     `refused` and stock. The copy is in `/dev/shm`, not `/run`: `/run` is `noexec` on the mixer
     [device], `/dev/shm` is `nosuid,nodev` with exec (a glesgui copy ran from there,
     [components/glesgui.md](components/glesgui.md)); `tried` and `status` stay in `/run`.
  4. Otherwise step 5 and stock's `exec /usr/local/bin/faderlink`.
  5. Before any stock: a name and no marker (the owner's name not given yet) puts the request back
     (the next start tries again) and then the marker (stock then sends nothing; else it would send
     Mackie's name at the next turn-on and write the marker, and the owner's name would be lost),
     both with `touch`, synced; a power cut between the two leaves a retry, never a marker without a
     request.
  So the copy runs at most once per boot: a copy that stops is followed by stock at systemd's
  restart, never a loop into the start limit (dspserver `Requires=` faderlink). With Bluetooth off,
  no name goes out and the marker stays away: the copy runs again at the next start until Bluetooth
  is on once (a second start in that boot is stock with marker and request put back). Then faderlink writes the marker and later starts are stock (two file tests).
- **The copy** (`dlzmod-btname`, python3, `-I -B`): only from a faderlink of the stock size and hash;
  checks the model's stock frame, end pointer and `sub` at their offsets; writes the new frame so it
  ends at the stock end and the immediate = N + 5; checks that the frame's last byte is still `5A`
  (the XS's is also a string `Z`: [components/faderlink.md](components/faderlink.md)) and that the
  copy differs from stock only there; writes `<out>.new` (O_EXCL, no link followed), reads it back, 755, renames. Any doubt: a
  line in the journal, exit 1, stock runs. `/usr/local/bin/faderlink` is never written.
- **Accepted**: a rename asked for in the same boot as a copy already ran waits for the next start
  (the one try per boot); a refused name is tried again at each start (the request put back; a
  refusal = another faderlink, which on the card does not change, so it costs one python run per
  start until the owner goes back to the original name); on a card updated from v0.7.x the
  drop-in is placed at the first start without an update file, after systemd has loaded the units
  (faderlink runs stock then: no `DropInPaths`, `NeedDaemonReload=yes`, no `/run/dlzmod-faderlink`
  [device]), so a rename made before that start comes one start later, and the panel says "Restart
  once more to set the name" in that start; a fresh install has the drop-in from the first start; after Go Back (#56) to a version without it, the name file stays and stock
  runs; nothing tells a phone to drop its old pairing name.
- Tests: `tests/btname.sh` (the frame formula against both stock frames, names of 1, 13 and 16
  characters on the XS and 1 and 13 on the full-size against the dump's faderlink, refusals, the start's paths through dash
  with every `exec` replaced, the marker and request put back before stock, the copy in `/dev/shm`
  and a link there not followed; WSL cannot show `noexec`), unit tests in both test files,
  `update-checks.sh` (the updater's `FADERLINK_CONF` is the shipped drop-in, its allowlist takes it,
  its shape check takes only that text, the drop-in checks the script with `sh -n`), `update.sh` 3e
  and 57d (placed at the next start after an older updater; another text refused).

## Remote Control: control from other devices (#45, #48)

Stock lets anyone on the network control the mixer over both ports, without a login: every setting,
factory reset, formatting, and `srv_data.json` (the System Lock PIN) and the presets as files. The mod
keeps the mixer itself as stock and lets other devices in only when asked [device: off by default,
pairing from a computer's browser with a random and an own PIN, the PIN hidden as dots until Show
PIN, deleting and renaming a recording from the browser, System Lock and Factory Reset only on the
screen, Forget and Off locking the browser out; the screen, faders and audio unchanged]:

- **Who is the mixer itself**: connections from 127.0.0.1 / ::1 (the screen on port 89; dspserver and
  faderlink over socket.io on port 80). Nothing changes for them.
- **Off by default** (a fresh card has no state file): another device gets a page saying where to turn
  it on, socket.io refuses its handshake (`allowRequest`).
- **On** (Settings → Network / Time, asks first, with the whole warning: the card has none;
  only from the screen): Web Browser, "Use a PIN Instead",
  shows the address(es) to open and a 6-digit PIN for 30 s, then dots until "Show PIN" (the screen
  is often on camera). A browser without a pairing gets the mod's PIN page;
  the right PIN sets a random 32-byte token as cookie `dlzmod_pair` (`HttpOnly`, `SameSite=Strict`,
  400 days). A random PIN pairs one device: a new PIN shows after each pairing. Or the owner's own
  PIN ("Own PIN", 6 digits on a PIN pad in the layout of Mackie's System Lock; at most two different digits, straight runs like 123456 or 987654,
  repeated blocks like 123123 and doubled digits like 112233 are refused): it stays, for pairing several devices without the screen, until "Random PIN", a new own
  PIN or switching off. Wrong PINs, counted for all devices together: after 5 a pause of 60 s,
  doubling up to 15 min, in the popup too; a successful pairing starts the doubling at 60 s again.
- **Paired**: the browser loads only the UI's own files (`/`, `index.html`, `app.js`, `style.css`,
  `favicon.ico`, `libs/`, `fonts/`, `img1x/`), the recordings (`/dlzmod-rec`, #26, below) and the
  update upload (`/dlzmod-update-upload`, #114, below), the settings download and upload (#384, the
  state without the System Lock PIN), not `srv_data.json`, the presets or anything else in `/srv`. Before pairing only the PIN page's own
  files: the model's logo (`img1x/DLZ_XS.png` /
  `DLZ_Creator.png`) and Proxima Nova Regular and Semibold (`DLZMOD_loginFileOk`); the page is in
  Mackie's look with the mod's yellow marker at the bottom, and every device gets the mod's own
  tab icon at `/favicon.ico` (`DLZMOD_tabIcon`, drawn by `dev/brand.py`; Mackie's file stays on the card); socket.io takes it with the cookie and, from a browser, only with the mixer's own page as
  `Origin` (a web page elsewhere cannot drive the mixer). The connection is checked once more when it
  opens and stamped `dlzmodPaired`: deleting and renaming come back (#48), the network changes
  do not.
- **The sixth digit sends the PIN** (`DLZMOD_pinAutoSend`, a script in the PIN page) [static, tried in
  Edge]: typed, pasted or filled in by the browser. The same PIN is sent only once: Enter out of
  habit would try a random PIN again that the first send has just used up, and say "Wrong PIN" on a
  device that is paired. Without scripts the Pair button and Enter work as before. The own PIN's pad on
  the mixer keeps its check mark: there the PIN is chosen, not checked.
- **Pairing by scanning a code** (#430, the popup Web Browser: `dlzmod-paircode.js`, `dlzmod-qr.js`,
  `dlzmod-server-paircode.js`) [static, tried in the sandbox with Edge as the phone; not yet with a real phone]:
  - The popup opens with the code: tapping the button counts as asking for it. The PIN is never on the screen with
    it: "Use a PIN Instead" ends the code first, the way back hides the PIN and makes a new code.
  - The code is `http://<IP>/dlzmod-pair#<key>`. The key: 128 random bits, one pairing, 3 minutes at most, and
    gone 15 s after the popup last polled (every 2 s; not while the mixer sleeps). The server keeps only its
    sha256, in memory; the key goes once to the screen that asked. Every saved change of the pairing state
    (`DLZMOD_pairCommit`: a pairing, off, Forget, another PIN), a new code, the PIN instead and Close end it.
  - After the `#` it never leaves the phone's browser by itself: opening the address (a preview, a camera app)
    pairs nothing. The page's script takes it out of the address, then posts it as the PIN form does, only
    while the page is visible, not prerendered and not in a frame (`X-Frame-Options: DENY`). Without scripts the
    PIN form is there.
  - Wrong and old keys do not count with the wrong PINs: nobody guesses 128 bits, but a web page elsewhere can make
    a browser on the network send them, and would stop all pairing. A pause after wrong PINs holds up a code too;
    of the codes sent only one that pairs clears the count. A new code lets pairing go on after too many, as Show
    PIN does. A device that is paired already goes on to the mixer and leaves the code unused.
  - The address: IP, not `.local` (not every Android phone finds that one [guess]). Wi-Fi before the cable, as
    phones are on Wi-Fi; 169.254 and `usb*` last (`DLZMOD_pairAddresses`).
  - The QR code: versions 1 to 6, byte mode, M; the same modules as another encoder's (qrcode-terminal) in all
    sizes and masks. 33 modules of 7 px on the screen, about 35 mm on the XS [guess].
  - A scan in a tab that still shows one of the mod's pages changes only the part after the `#`:
    `DLZMOD_pairScanAgain` then loads the code's page in its place [tried in Edge].
  - Accepted: the key is in the phone's own browsing history at most as one that is used up [guess].
- **Paired Devices** (#430; `dlzmod-devices.js`, `dlzmod-server-devices.js`) [static, tried in the sandbox]:
  - The list takes Web Browser's place, and closing it opens that again (`DLZMOD_pairCodeBack`), with a new code and
    never the PIN; not while the mixer sleeps, where nobody would see the code.
  - Per device its name (the owner's, else what it is), when or by whom it was paired, whether a page of it is
    connected now, and whether it may pair others. What it is: one of a fixed list, from the `User-Agent`, which is
    itself never kept, shown or logged; both pairing forms say whether there is a touch screen, as an iPad's Safari
    calls itself a Mac; the page tells it too when it connects (`DLZMOD_deviceTouch`), for an iPad paired before. No
    date from a clock before 2026. A pairing made since the start moves along when the clock is set (`DLZMOD_deviceAt`,
    kept by uptime): without internet the phone that was just paired sets it.
  - `state.json` has it in `devices`, by the token's hash, beside `tokens`, which stays the plain list v0.10.0 reads.
    An older version leaves `devices` out at its next save: the devices stay paired, without name or right, as those
    paired before ("Paired earlier"; what they are comes at the next connection, saved 10 s later, not while the mixer records). Every
    entry is checked when it is read, a damaged one counts as not known. The screen gets ids made at each start.
  - **Forget This Device** follows `DLZMOD_pairCommit`, as Forget All; so does taking a right away. Whoever has no
    token after a change is dropped (`DLZMOD_pairDrop`), its downloads and uploads too (`DLZMOD_pairEndRequests`: as
    when the browser goes away, nothing of an upload is kept). The question says that an own PIN lets it in again
    and that OSC has its own list, and offers to forget the devices it paired along with it.
  - **May Pair Other Devices**: off by default, never passed on to a device it pairs, and set only on the mixer's
    own screen, where the owner may turn it on for any device. Its browser gets Pair a Device with the code alone
    (`DLZMOD_deviceCode`): never the PIN, the other devices or the mixer's other addresses; the code holds the IP
    that browser uses, or the mixer's end of its connection for a `.local` name. The right is looked at for each
    request and again when the code is used (`DLZMOD_deviceMay`): right or device gone, or off, end the code; a
    pause after wrong PINs holds it up. One code at a time on the whole mixer, the screen's takes a device's place.
    At most 5 codes a minute for each. Life and one-time use as the screen's; a random PIN stays the same. With an
    own PIN the right keeps nobody out who knows it: the popup says so.
  - The mixer's screen then says "Android phone was paired by iPhone" (`DLZMOD_deviceNote`, through
    `DLZMOD_askAlone`, so also after a sleep), until a tap on Close or for 15 s, counted down on the button
    (`DLZMOD_deviceNoteTick`: only while it can be seen, so not asleep or under another popup; another device
    joins it and starts them again). About one device it has **Rename** too (`DLZMOD_deviceNoteRename`): the keyboard in
    its place, then "Renamed to ..." in the header or why not, on whatever page it came up; grey on a locked mixer.
    `DLZMOD_DEVICE_ADDED` sends the list's id and kind for it, never the token's hash; without an id there is only Close.
    The list has when and by whom for good, also without a connected screen. Also for a
    pairing with the PIN while Web Browser is not open there. Another device cannot fake it:
    server.js relays only `BMSG` and `VU` messages between clients, under those names, and app.js does nothing with
    a `BMSG` [static].
- **A page that is not paired any more** goes to the PIN page, or with Remote Control off to the page that says where
  to turn it on, instead of "Connecting...": the server says so before it drops the connection (`DLZMOD_UNPAIRED`). A
  page that missed it (a phone that slept) asks with a `HEAD /` when its connection is refused or closed by the mixer, and goes
  only when the mixer answers with `X-Dlzmod-Unpaired` (`DLZMOD_pairLost`); while the mixer is off or starting it stays.
- **Only by the mixer's own name**: other devices get in only by an IP address, a `.local` name or
  `localhost` as `Host` (`DLZMOD_hostOk`), else 421 "Open the mixer by its IP address or its .local
  name". Without it a web page could point a name of its own at the mixer (DNS rebinding): `Host`
  and `Origin` then match, and a browser on the network would send PIN guesses for it. A router's
  name for the mixer (`mixer.lan`, `mixer.fritz.box`) is refused for the same reason.
- **Off and "Forget all devices"** forget every pairing and drop paired connections at once. Off also
  drops an own PIN (on again starts random); Forget makes a random PIN new and keeps an own one (the
  popup says to change it if others know it).
- **On the card**: `/var/lib/dlzmod-remote/state.json` (folder 700, file 600, durable write): on, the PIN, whether
  it is the owner's own, the sha256 of each token (at most 16: then nobody can pair until one is forgotten,
  `DLZMOD_pairHeld`), and what is known of each device (above). An update keeps it. The PIN goes only to the screen
  (the Network status), never into a hub key or a log line. Every change goes to the card first and into memory
  after (`DLZMOD_pairCommit`): a change that opens up (on, a pairing, an own PIN) only happens once saved; off and
  Forget hold in memory at once, and when the card cannot save them the file is removed (no file = off at the next
  start); if even that fails the screen says the devices may come back after a restart.
- **In the browser** (Mackie's `EXTERNAL`, known before the pages are built) System Lock,
  Factory Reset, Format USB Drive and the cards Network and Remote Control are grey (patch.py,
  `DLZMOD_external`; "Mod settings", In a browser; Mackie's second Factory Reset, on the System tab's brightness card, it
  hides itself on every screen [static]): the server refuses them, and Mackie's web UI would otherwise lock or "reset"
  only itself. A mixer locked on its screen shows the lock in the browser too; tapping it says
  "Only on the mixer's own screen" (`DLZMOD_screenOnly`). Setting an own PIN or a random one
  shows no message: Web Browser shows the new PIN.
- **Port 89** listens on 127.0.0.1 and ::1 only (`DLZMOD_listen89`): its only client is the screen.
  That also ends the unbounded line buffer there as a network problem.
- **For a computer, not yet for phones and tablets**: Mackie's web UI does not fit a phone and misses
  touches (#52); the PIN page itself works on a phone.
- **Accepted** (device review of v0.2.0): plain HTTP, so a token can be sniffed on the same network
  and replayed for its 400 days (the panel says "only on a network you trust"); a paired device gets
  the whole live state over socket.io, as stock's browser UI needs it (the System Lock PIN included,
  read only); stock's preset and snapshot commands have no size or count limit, also for paired
  devices; someone on the network can keep the pairing paused with wrong PINs (15 min at most per
  round; after 10 rounds in a row nobody pairs until **Show PIN** is tapped on the mixer,
  `DLZMOD_pairResume`, so an own PIN cannot be found by slow guessing; the log names the sender's
  address; paired devices keep working); the #48 path check is textual, so a symlink in a recordings
  folder on an ext4 USB stick could point a paired device's delete elsewhere on the card (needs
  physical access; FAT and exFAT have no symlinks; the screen could do so before); the ::1 listener on
  port 89 is not retried when it fails to bind (the kernel has IPv6, `/etc/hosts` maps ::1); the
  System Lock is a screen overlay plus a block on the hardware buttons (stock's server reads `lock`
  only in `HWREC`, `PADPRSD` and `ALT`), so a paired browser still controls a mixer locked on its
  screen, as stock's open web UI did [static].

## Control with OSC (#62)

Apps such as TouchOSC, QLab and Companion control the mixer over UDP. Off by default: no socket, no
timer. Tried with a small OSC client, in the PC sandbox on both models and on an XS [device]; not with a real app, nor on a full-size.

- **Where**: `dlzmod-server-oscnet.js` (packets, socket, devices, limits, state),
  `dlzmod-server-osc.js` (addresses, rules, what goes back), `dlzmod-osc.js` (the popup; its switch is on Remote Control's card). Inside server.js:
  started where stock starts port 89 (`DLZMOD_oscStart`), changes through `la()` with a connection of its own that is
  not local (`dlzmodOsc`: no reset of the sleep timer), what changed from `DLZMOD_ctlLeds`, which sees every
  key the hub sends out, whoever changed it.
- **Addresses**: the README's table. A channel is the first number printed on it. XS: 1 `i.0`, 2 `i.1`,
  3 `p.0`, 5 `p.1`, 9 `v.0`, 11 `v.1`; full-size: 1-4 `i.0`-`i.3`, 5 `p.0`, 7 `p.1`, 9 `p.2`; `/pads` is `s`, `/main` is `m`,
  `/phones/N` is `a.N-1` (2 on the XS, 4 on the full-size). Levels are the fader's position (0.715 is 0 dB):
  Mackie's own `VtoMix` one way, halving over it the other way. Outside 0 to 1 is dropped, not
  clamped (an app counting to 100 would be at +10 dB from its first step). First argument only, types
  `i f d T F`; an address alone asks for its value. No wildcards; bundles one level deep, their time ignored.
- **Devices**: only addresses allowed on the mixer's own screen (at most 5); the question before that has the
  warning (another device could pretend to be an allowed one), the popup has none. An unknown sender does nothing and gets
  nothing; the newest 2 show on the page for 10 minutes. Answers go to the port a device last sent
  from, or to a fixed one (Change Answer Port, for apps that listen on another port than they send from [guess: TouchOSC]).
  Both ports are typed on the own PIN's pad (`DLZMOD_pinPad`, made for other numbers by its last argument), whose
  check mark takes only 1024 to 65535.
- **Rules**: a mute only when it differs, since `la()` flips a mic's or player's mute at every message, and once more
  when it still differs (a snapshot changes a mute without counting the press); a mute held by a pad (`.lock`) is left alone.
  Under the System Lock the pads and `/pads/stop` do nothing, the rest works, as in a paired browser. `/pads/stop` also
  does nothing while `Bleep.sample.mute` is 9, stock's mute of the start, which it would end early [static].
  A pad is let go after 30 s without
  its release, and when its device is removed or the socket closes (off, a flood, errors, another port). Stock drops a release under the lock:
  then it is tried every second until the lock is off, also with OSC closed (the one timer it can leave behind,
  gone with the last pad); one that fails, after 30 s. Stock takes a release for the bank on the screen, so a pad let go after a bank
  change stays as it is, as with the pad buttons [static]. `/record` 1 goes
  through the mod's check for a card, as the REC button.
  `/pads/stop` is stock's `STOP_ACTIVE_PADS`, which unpatched also unmutes the channels muted by hand, mics too
  [device]; `patch.py` ("pads: stopping all keeps the channels muted by hand") keeps those muted [static:
  `tests/pads-stop-check.js`]. A latched mute pad that the stop lets go stays lit, so `/pad/N` still says 1 [static].
- **Rates**: a level goes in at most every 25 ms and out at most every 50 ms, the latest value only. The
  other devices follow while one moves a fader; a device does not get the old value while its own is on its way in. A
  device does not get its own value back, and a value it sends back within 0.5 s of getting it does not move
  the fader. Everything goes to a device at its first packet, from a new port, after a minute's silence and on `/refresh`
  (once a second at most).
- **Recording**: at least 1 s between two changes, whoever made the last one; what comes earlier waits, the latest
  wish only. Stock's stop sets `recState` READY and clears `recFile` 50 ms later, so a start in between could record without a
  name [static]. While a start is on its way the state still says READY: a stop waits until it is through. A stop that waits
  is carried out also when OSC closes, a start is not. Starts: 30 at once, then one every 2 minutes; a refused one (each is a
  log line, `DLZMOD_recRefused`, and a message on the screen) counts for 6, so 5 tries, then one every 12 minutes: a few hundred log
  lines a day at most under a flood. A card or stick put in, taken out or chosen fills it up again. Over it the app gets
  the real state; the mixer's own button always works.
- **Limits**: packets of 1,536 bytes and 64 messages, 1,500 packets a second for all senders together: over it the socket
  closes for 10 s, one log line in 10 minutes. A device: 1,000 messages a second. What is no level (mute, solo, a pad's press,
  `/pads/stop`) and changes something: 40 at once and 20 a second per device, 80 and 40 for all; the full-size's mutes and solos
  are 17, so a scene fits twice. What is over is dropped, and that device gets everything again a second later. Never dropped
  for a limit: a pad's release and a stop of the recording; over the message limit a bundle is not opened (64 messages in each
  packet are too many to read), so the device's pads are let go then, and only a stop inside such a bundle is lost. A flood that closes the
  socket loses what comes in those 10 s. Five errors in a minute
  switch it off until it is turned off and on or the mixer starts; the page says why.
- **On the card**: `/var/lib/dlzmod-osc/state.json` (folder 700, file 600, durable write): on, the port, the allowed
  devices. Missing or damaged = off. Off, Remove and Allow follow the pairing's rule (what opens up only once
  saved). Off keeps the devices. Factory Reset, a settings file, an update and Go Back leave it as it is, as they do the pairing; no hub
  key and no log line holds an address.
- **Accepted**: UDP has no login, so someone on the same network can forge an allowed address (the page says so); anyone
  there can keep OSC paused with a flood. A level that keeps swinging goes in 40 times a second without end; stock has no limit
  there for a paired browser either. The faders have no motors ([faderlink.md](components/faderlink.md)), but faderlink passes the
  mics', players', pads' and main level on to the GD32 (115200 baud): all nine of the full-size at once come near what that line takes [guess].
  Stock saves the state every 3 s while mutes, solos, headphone levels or the XS's 9/10 and 11/12 levels keep changing; the
  other channels', the pads' and the main level do not make it save [static]. A device that gets another address from the router must be allowed again.

## Recordings to a computer (#26)

A paired computer downloads recordings from the Media page, read only [device: the button only in
the browser, one recording and all of a folder, no download while recording, the lists refreshing
in the browser and on the screen after a recording, rename or delete, the card read-only again after
each recording; static (unit tests, PC sandbox) for the rest: a running download cut off when a
recording starts, the 503 while `wavfinalizer` runs, linked folders and files, the error paths]:

- **Where**: a download button on Mackie's Media page, left of Sort, only in a browser
  (`DLZMOD_external`, decided when the page is built: Mackie asks a widget's `getState` only while it
  is visible, so a button hidden from there never comes back). Enabled in a recordings folder
  (`DLZ_Creator_Recordings` / `DLZ_Creator_XS_Recordings` on the SD card or USB stick), greyed
  elsewhere like Rename and Delete; the path label is 424 instead of 520 wide there, so a long path is
  shortened before it reaches the button.
- **What**: nothing (or a folder) selected asks "Download These Recordings?" (all N, with the size); a selected
  recording asks "This One" (green) or "All N" (Mackie's blue): Mackie's list cannot be unselected,
  so all stays one tap away (only one recording there: it downloads at once). A selected piece of a
  split recording (#22, `_1.wav` .. `_N.wav`, from the list's `joined`) asks "This Piece", "As One
  File" (the mod's yellow, a link to `/dlzmod-rec/<medium>/<folder>/<stem>/joined`, saved as
  `<stem>.wav`) or "All N" on a wider popup (960); the pieces stay listed and downloadable as before
  ([components/node-backend.md](components/node-backend.md), "Split recordings as one file"). Each file goes to the
  browser's downloads, 400 ms apart. Not one after
  another: a page cannot see a download finish, and saving into a folder (File System Access) needs
  HTTPS; the browser runs a few at a time per host and each one resumes on its own. Those take the
  browser's connections to the mixer (6 per host over HTTP/1.1): while a large folder downloads,
  another request of that page (the list for a second press) can wait behind them.
- **Server** (`DLZMOD_recHttp`, behind `DLZMOD_remoteHttp`): `GET /dlzmod-rec` lists each mounted
  medium's recordings (name, size, time, newest first) and whether the mixer records;
  `GET /dlzmod-rec/<sd|usb>/<folder>/<name>` sends the file with express's `res.download` (Range,
  ETag, `Content-Disposition`). Each path part is decoded on its own; the folder must be one of
  `DLZMOD_REC_DIRS`, the name plain, not hidden, not `*.unfinished` (a recording still being written)
  and not ending in a dot or space (FAT ignores those on lookup: `x.wav.unfinished.` would open the
  unfinished file). The folder must be a real folder and the file a real file (`DLZMOD_recReal`,
  `lstat`): an ext4 stick could link the recordings folder to `/`. GET and HEAD only.
- **While recording** (`DLZMOD_recNoRead`: `DLZMOD_recBusy`, i.e. recording, paused, the sample
  recorder; or `wavfinalizer` finishing a recording file, after a power cut at the start) nothing is
  read from the media: the list says so (the button shows "The mixer is busy with a recording"), a
  download gets 503 with `Retry-After: 30`, and running downloads are cut off (`DLZMOD_recWatch`,
  checked every second while one runs, so up to a second of reading after a start; the browser can
  resume them). Reading does not keep the media writable: only a file open for writing makes the
  read-only remount (#98) fail [static].
- **Never ends the server**: node 18 ends server.js on an unhandled rejection, so both routes end in
  a `.catch` (500, or the connection closed once the answer has started); a client gone during the
  checks is not watched; a read error halfway (a pulled stick) closes the connection.
- **The mixer's own screen** (127.0.0.1) reaches the routes without pairing, as everything else; it
  has no button.
- **Lists stay current** (`DLZMOD_dirsChanged`): stock reloads a client's Media list only when it
  navigates or gets `UPDATE_DIRS`, which server.js sent only when a medium came or went; a browser
  kept showing a recordings folder without new, renamed or deleted recordings [device: new recordings
  missing until up a folder and back]. The server now also sends `UPDATE_DIRS` through stock's own
  broadcaster (`ee`) after a delete and a rename (patched into `MEDIA_DELETE` / `MEDIA_RENAME`) and 3 s
  after a recording ends (`P()`, once it has its final name); calls close together make one message.
  Every client with the Media page (or the sample browser) open reloads it, the screen too [static:
  PC sandbox, the screen's port-89 connection gets it as well].
- **Accepted** (device review of #26): plain HTTP, so a download can be read on the same network, as
  the remote control itself; a recording renamed or deleted on the screen while it downloads is served
  as it was opened; playing a recording from the card while several download is not held back
  [guess: no dropouts, to be heard on the mixer]; a name that is not valid UTF-8 on the card (the FAT
  mount has no `iocharset`) is left out of the list without a word [guess].

## An update from a computer (#114)

A paired computer sends a mod update to the card; installing it stays the drop-in update's
([updates.md](updates.md), "Drop-in update"): its signature and version checks, and Install on the
mixer's own screen (#65), which since #207 asks right after the upload. Nothing is checked or installed live: the next start finds the files [PC:
unit tests on node 18 (the dump's, under qemu) and `tests/upload.sh` (real FAT image, full card, cut-off,
power cuts); the mixer still to come]:

- **Where**: Upload Update on the Modded tab, in the place of From USB Drive, only in a browser
  (`DLZMOD_external`); the large button when the mixer has no network. The browser's file
  picker takes both files at once; the page checks the pair first (`DLZMOD_uploadCheck`: one
  `dlzmod-*.tar` with a plain name, its own `.tar.sig` of 64 bytes, at most 64 MiB; a copy the
  browser renamed, `(1)`, is refused by name), asks, then sends.
- **One request**: `POST /dlzmod-update-upload`, the body the signature and then the package (a `Blob`
  of the two `File`s, so the browser sends them from disk), the name in `X-Dlzmod-Name`. No multipart
  parser on the mixer. The page shows the mixer's text (`text/plain`); the pairing gate's HTML pages
  (no longer paired, control off) get a sentence instead (`DLZMOD_uploadReply`). One send at a time
  per page; the picker is in the page while open (some browsers drop one outside it).
- **Server** (`DLZMOD_updateUpload(ce("sd"))`, behind `DLZMOD_remoteHttp`, whose path allowlist has
  the one path): POST only; from another device only with the mixer's own page as `Origin`
  (`DLZMOD_originOk`, as the pairing form); the name as the updater's glob takes it
  (`DLZMOD_uploadName`); a `Content-Length` (no chunked body) of more than 64 bytes and at most
  64 bytes + 64 MiB (the updater's `MAX_PKG`). Those are answered at once and the connection closed
  (not an upload of the page's). Refused before anything is touched: while the mixer records
  (`DLZMOD_recNoRead`), while another upload runs, while the updater's `inprogress` is set (a try cut
  off that the next start must finish or put back first), with no SD medium. These, and every failure
  below, are answered only once the rest of the body has come in, thrown away as it comes
  (`DLZMOD_uploadDrain`): a server that closes while a browser still sends makes it show a network
  error instead of the text [static: node's http; to see in a browser with a large file].
- **Write path**: the SD medium (DLZDATA) remounted writable through the mount queue (`DLZMOD_rw`),
  then it must be in `/proc/mounts` as a writable vfat mount (`DLZMOD_uploadMounted`: never a mount
  point left on `/tmp`'s tmpfs, which is RAM). The body streamed to
  `dlzmod-update/.dlzmod-upload.tar.part` (never held in memory: about 120 MB is free), the first 64
  bytes kept apart for the signature; each piece written to its end (`DLZMOD_writeAll`: a nearly full
  card can write less without an error). Only when the whole body is there: the tar synced and its
  size checked, the signature written to its own synced temp file, every `dlzmod-*.tar` and
  `.tar.sig` in the folder removed (never two packages, which the updater refuses), the signature
  renamed and synced again, then the package the same, the folder synced. The sync after each rename
  is needed on FAT: Linux's vfat rename writes the new folder entry with no first cluster and size 0
  and the real ones only when the file's inode is written back (seconds to ~30 s later); the folder's
  own sync does not write it [PC: `tests/upload.sh` without them: every power cut after the answer left
  a 0-byte package]. Any durable rename on DLZDATA needs the same (the mod's other durable writes,
  `DLZMOD_writeDurable`, are all on the ext4 system). A power cut at any point leaves at most hidden temp
  files (removed by the next upload) or a signature without a package: never a package the updater
  takes for a complete update; a package with a signature that does not match it is refused by the
  updater. Other files and folders in `dlzmod-update/` (its README) stay.
- **Failure**: cut off (the computer went away: no answer, no one to give it to; fewer bytes than
  announced), a full card (`ENOSPC`, 507), a failed remount, a medium not in the mount table: the
  temp files removed, a text that nothing was kept. The old update files stay, except after a
  failure between their removal and the new files' renames: then there is none, which the updater
  takes as nothing to do. A recording that starts stops the writing (checked every second while it
  runs, as running downloads), the rest of the body is thrown away and the page gets the text. The
  medium goes back to read-only after every upload (`DLZMOD_roLater`); while one writes, its 10 s
  "recently writable" mark is kept fresh.
- **Never ends the server**: the run ends in a `.catch`, as the recordings' routes.
- **Accepted** (device review of #114, no brick or eMMC path found by any reviewer): a power cut in
  the instant a FAT rename has written the new folder entry but not yet removed the old one leaves two
  entries on one cluster chain, and the next upload's removal of the temp file then frees the
  package's clusters; the damage stays on DLZDATA, a damaged package fails its signature check, and
  both entries normally sit in one sector written at once (recordings carry the same FAT risk). A bad
  package left on the card is copied to `/tmp` and hashed again at every start until it is replaced
  (up to 64 MiB, before the mixer software starts; the same for one copied with a card reader). The
  upload runs inside evolve-node at its high priority (nice -20; real-time before #140), so playback from the card could stutter
  while one writes [guess: to listen for on the mixer]. Node 18's 300 s `requestTimeout` ends a body
  that takes longer (a 64 MiB one below about 1.7 Mbit/s; a real package is about 3.5 MB), which also
  bounds how long a stalled client keeps the card writable. No free-space check first: a full card is
  `ENOSPC`, cleaned up.
- **Then** (#207): once both files are in place and synced, the server writes their question to
  `pending` (`DLZMOD_uploadAsk`, `DLZMOD_writeDurable` on the card's ext4 system: their record, the
  updater's `SUM`, hashed as they stream in, and the version from the package's name) and sends it to
  the mixer's screen; the answer says "Tap Install on the mixer's screen, then Restart Now."
  Install and one restart install it. Before #207 the first start only asked, and
  the start after the Install installed it. The record names exactly these two files: changed or
  replaced on the card since, they are asked about again. The very files that failed before
  (`failed`) are asked about too, and the question says that they did not install before.
  A power cut between the files and the
  question leaves the files without it: the start asks. A question that cannot be saved: logged, the
  answer says the start asks [static; unit tests].

## Size and date in the Media list (#374)

Each row of the Media page's list shows its size and date right of the name, on the screen and in a
browser, the same code for both models [static: unit tests, the patched listing run on a PC].

- **Where from**: stock's `MEDIA_DIR` looks at every file but answers with names only. The patch keeps
  the sizes (a folder's is the sum of what stock's own walk through it finds) and adds `dlzmodInfo`,
  `{name: [bytes, date text]}`, to the answer: no extra reads from the card. The names stay as they
  are, so stock's other users of the answer (the pads) see no change.
- **The date** is the file's last change, so the end of a recording: `14 Dec 07:13`, for another year
  `14 Dec 2026`, in the mixer's zone. On FAT with today's offset, which gives the written time back
  ("Time zone" above: the kernel converts every FAT time with it); on exFAT and NTFS with the date's own.
  No date from before the mod's first release (`DLZMOD_mediaSince`, 15 Oct 2026): a clock that was never
  set runs on from the factory's day (2023-11-16 on our XS, [system.md](system.md), "Clock"), so such a
  date can look real and be wrong. Files with a right date from before it show their size only. Not
  caught: a mixer that left the factory after that day and whose clock was never set [guess]; and a clock
  that was set once but runs behind, as it goes on from the time saved at the last power-off when there
  is no internet or paired device ("Clock" above): the list shows the date the file got. The date in a
  name (`DLZMOD_recStamp`) is stricter, as it is only written while the clock is known to be right.
- **The name** is shortened to what fits left of the size (`DLZMOD_mediaName`), at most stock's 48 characters.

## Settings download and load (#384)

Download Settings and Load Settings, in a browser on the Modded tab (Settings and Advanced card). Both models,
the same code; a file only loads on its own model. Code: `dlzmod-server-settingsfile.js`,
`dlzmod-server-settingstar.js`, `dlzmod-settingsfile.js` (app). Tests: `tests/settingsfile.js` in both mods.

- **Download** `GET /dlzmod-settings.tar` goes through `DLZMOD_recHttp` next to `/dlzmod-logs.tar`, so the
  same pairing and recording rules apply (503 while recording); allowed for a paired browser in
  `DLZMOD_remoteFileOk`. Contents (ustar, names at most 100 bytes): `dlzmod-settings.json`
  (`format` 1, `mod`, `model` xs or full, `made`), `state.json` (the saved `srv_data.json` without `lock`
  and `version`), `presets/<ch|comp|del|ds|eq|gate|rev|snaps>/<name>.json`, `pads/<name>.<wav|mp3|flac>`, `system.json` (`mixerName`, `btName`, `timezone`).
  Not in it: the lock, Wi-Fi profiles, SSH, remote pairing, Diagnostic Logging, update bookkeeping.
  Damaged presets, too long names and files over a limit (64 MB a sound, 230 MB together, 16 MB of
  presets) are left out; the HEAD before the download names them (`X-DLZMod-Left-Out`), and the browser
  shows it. [static]
- **Pad sounds**: `/srv/bankPlayer/default/loaded/` holds only Mackie's six default sounds, on every card.
  The owner's own stay where they were on DLZDATA or a USB stick, and `B.<bank>.<pad>.file` names the
  path. The download takes those files along and writes `dlzmod-pad:<name>` into the key; Load puts them in
  `DLZDATA/DLZ_Pad_Sounds/` (never over another sound: a number behind the name; the same bytes are used
  as they are) and points the keys there. A sound from a stick so ends up on the card. [static]
- **Upload** `POST /dlzmod-settings-upload` (also through `DLZMOD_recHttp`, no new patch anchor): the
  update upload's rules (origin, pairing, one write at a time via `DLZMOD_updateWrite`, not while
  recording, Content-Length, 256 MB cap), streamed to `DLZDATA/dlzmod-settings/` and read there by
  `DLZMOD_settingsScan` (own ustar reader: plain files only, exact names, checksums, caps, JSON
  checks, the model; headers and small JSON read in pieces, a pad sound's data not at all). A bad
  file is deleted and refused in words; a good one replaces an earlier unconfirmed one and the screen is
  asked (`DLZMOD_SETTINGS_ASK`). No screen connected: the upload is removed and refused. [static]
- **Load on the screen** `DLZMOD_SETTINGS_LOAD {id, load}` (screen only, `DLZMOD_SCREEN_ONLY`) loads live,
  without a restart, the way stock loads a snapshot or does a factory reset: every value that differs goes
  through `setDataKey` (to dspserver, faderlink and the screens, and into stock's own save), then `INIT`
  with all values to the screen. Order: pad sounds to the SD card, presets to `/srv/presets` (all written to
  `/var/lib/dlzmod-settings/stage` first, then the state from before to `before.json`, then renamed), then the
  values, then the names and the zone (`DLZMOD_hostSet`, `DLZMOD_btNameSet`, `DLZMOD_tzSet`; a refused one is
  logged and skipped). An error before the values are set changes no value and removes the new pad
  sounds. A snapshot or channel preset in the file loses the excluded keys and the values
  `DLZMOD_settingsSane` refuses (`DLZMOD_settingsPresetClean`): all its keys are set when it is loaded. The state save is held while the values are set and forced right after (`DLZMOD_settingsApplySaved`), so
  the card has the old state or the whole new one, and "loaded" on the screen means saved. `DLZMOD_updateWrite` is held all along; a recording refuses or stops the load, and so does the
  setup assistant when it is open. patch.py hands the bundle's own functions in (the state, the mute
  buttons' memory, a pad's colour). [static]
- **Which values**: the file's keys that exist here with a fitting JSON type (the same, or two that stock
  mixes: 0 or a glyph for an icon, true/false or 1/0; never null, a number past 1e9 or a text past 1024
  characters, `DLZMOD_settingsFits`: a null pad file name makes stock's start throw, and its catch saves
  factory settings without the lock). Never: `DLZMOD_settingsExcluded` (`lock`, `version`,
  `dlzmod.sleep`, `dlzmod.rta`, `dlzmod.updateSeen`) and `DLZMOD_settingsMomentary` (what goes on now: cards,
  recording, playing, held buttons; and the channel levels that follow a fader, which stock leaves out of
  its snapshots too; linked mics (#386) get the first one's level, and a file from before the link unlinks
  them, as with a snapshot). [static]
- **Pads**: a pad's sound is reloaded as stock does it (`title` and `file` emptied, then `file`), and its
  name, colour and modes are set after dspserver has answered with a title (at that answer stock names the
  pad after the file), or after 15 s without an answer. A held or latched bleep pad is stopped first, as at a
  bank switch: it would leave the channels muted. [static]
- **The screen** goes to the Overview with "The settings are loaded."; another language restarts the
  screen's page (`restartApp()`), as stock does for a new language. The Bluetooth name is the one thing
  that changes at the next start; the message says so. [static, PC sandbox]
- **The way back**: `before.json` stays until the mixer's own screen has loaded at a later start
  (`DLZMOD_settingsReached`, from GUI_LOADED; not in the load's own start, where a new language restarts
  the screen), and a second load before that keeps the first one's. After two starts without the screen
  (`tried`: the boot ids, the load's own first) the third puts it back (`DLZMOD_settingsTrial`), because Factory Reset needs a working screen, and the
  screen says so. Starts after an update do not count while the updater's own count runs
  (`/var/lib/dlzmod-update/confirm`): a bad update would take the settings along. The presets stay. `DLZMOD_settingsStart` does this first inside the `try` of stock's start
  function, before the read of `srv_data.json`; it never throws, and it removes presets a power cut left in
  `stage`. Constants on this path are functions: it runs before the mod's own top-level lines have. [static]
- **A pad whose sound is not there** (left out of the download, or its stick is not in) comes in closed, as
  stock closes one; stock loads it by itself once the file is there. Phantom power comes in as it was
  saved; the question on the screen counts the inputs. [static]
- **Not verified on a mixer** [guess]: that a pad plays its sound from `DLZ_Pad_Sounds` after the load, and
  how a live load sounds while audio is playing.

## Settings and logs on the mixer itself (#390)

Save Settings and Load Settings on the Modded tab, Save Logs in its Logs and Backup popup, on the mixer's own
screen only: a paired browser has the download and the load. Both models, the same code. Code:
`dlzmod-server-mediafiles.js`, `dlzmod-server-savelogs.js`, `dlzmod-mediafiles.js` (app). Tests:
`tests/mediafiles.js` in both mods, `tests/savelogs.js`. No file of its own on the card's system.

- **Command** `DLZMOD_FILES {op: list | save | pick | logs}` (`DLZMOD_SCREEN_ONLY`); answers
  `DLZMOD_FILES_LIST` and `DLZMOD_FILES_RESULT`. Refused while recording and while an update, an upload or a
  load holds the one write (`DLZMOD_updateWrite`), which each of the three holds too. [static]
- **Save Settings** writes the tar of `GET /dlzmod-settings.tar` (the same functions send both, so the same
  things stay out) to `dlzmod-settings/dlzmod-settings-<xs|full>-<date>-<time>.tar` on the medium the owner
  picks; a name that is taken gets `-2`, `-3`. Free space by `df` first, then `.dlzmod-save.part`, sync, read
  back by `DLZMOD_settingsScan`, rename, sync again under the new name, sync of the folder. A failure removes
  the file. A power cut or a pulled stick leaves the hidden temp file, which the next save removes, or, in the
  moment after the rename, a file that may be short on FAT: Load's checks refuse that one. [static]
- **Read-only again**: a stick at once, so the answer can say it may come out, unless something else made a
  medium writable meanwhile ("Leave the USB drive in for now"); the card, and a stick then, 10 s later as always
  (`DLZMOD_roLater`). [static]
- **Load Settings** lists `dlzmod-settings-*.tar` from the folder `dlzmod-settings` and the top folder of both
  media, newest first by the time in the name (60 at most). The picked file is copied to
  `DLZDATA/dlzmod-settings/settings.tar` by the upload's own function (`DLZMOD_settingsStore`), and from there
  all is as after an upload (#384): the checks, the question, the load. So only that copy is ever removed or
  replaced, and a stick pulled after the question does not matter. [static]
- **A medium that hangs**: 60 s without progress (300 s while the logs are collected) and the screen gets a
  message; the write stays held until the stuck call ends, so no second writer comes next to it, and the
  other medium goes read-only as always (a load's copy on the card is closed and removed at once). A look for
  files gives up after 10 s and is not started twice. Large files are synced every 8 MB, so a slow medium does
  not look like one that hangs. [static; a real hang is a [guess]]
- **Only a medium the mixer supports** (`sd` / `usb` is 1, as the screen's rows): stock also mounts a stick in
  another format, such as ext4, which is never made writable here. After the temp file is opened the mount
  table is read once more: the mount point of a stick just pulled is a plain folder in RAM. [static]
- **Save Logs** goes to the stick when one is in, else the card: `dlzmod-logs/dlzmod-logs-<model>-<date>-<time>.txt`
  with the syslog of the last starts (`dlzmod-bootlog` with its folder set to `/run/dlzmod-savelogs`, removed
  afterwards), the kernel's messages, `dlzmod-diagsnap` (already in the first with Diagnostic Logging on) and the
  last 1 MB of each of the card's own logs. When the last start is further back than `dlzmod-bootlog` reads
  (4 MB, 8 MB with Diagnostic Logging on: days without a restart) the last 4 MB of the syslog go in instead. `DLZMOD_logsMask` takes out what follows a password, key, token or
  the lock's name; network names and addresses stay. Old files are not removed. [static]

## After a crash (#6)

Stock gives up on a program after 5 starts in 10 s; the screen then keeps the logo, or the mixer its
silence, until the next power-on ([architecture.md](architecture.md), "Processes"). The mod:

- **A growing pause** (`dlzmod-restart-pace`, `ExecStartPre` with its failure ignored, in the drop-ins of
  glesgui, evolve-node, evolve-app, weston-mackie and dspserver; for faderlink in `dlzmod-faderlink`, as its
  drop-in is pinned to its text, `FADERLINK_CONF`): a service that ran under 30 s counts as a short run;
  the first two restarts go at once as on stock, then 5, 15 and 45 s, 45 s from then on. A run of 30 s or more
  starts the count again. systemd 249 has no growing pause (`RestartSteps=` is 254). State in
  `/run/dlzmod-restart-<unit>`; a power-on's first start only writes it.
- **Off after 10 short runs in a row** (~5 min), as stock after its 5: every start of dspserver sets the audio
  chips up again and writes 48 V again [static], with pops [guess] and every start of glesgui stops dspserver until it
  draws ([components/glesgui.md](components/glesgui.md)), so an endless loop would harm the sound for hours.
- **systemd's own limit stays** (5 starts in 10 s): the pauses keep a loop under it, and where they are
  missing (the script not there yet after a power cut in an update, its state not writable) a loop ends as
  on stock.
- **A restart that was asked for** (`systemctl restart`, as `RESTART_GUI` at a new language) goes at once
  and starts the count again: systemd's `NRestarts` is then 0.
- **Weston started anew before the graphics memory runs out** (`new_weston`): each glesgui that ends leaves up to
  15 MB of the 128 MB behind [device, XS: [components/glesgui.md](components/glesgui.md), "Weston"]. Before each
  start of glesgui but a power-on's first, crash or asked for, however far apart: with over 40 MB in use
  (`dma_buf/bufinfo`, read while no glesgui runs), so at every 3rd or 4th end on an XS, the script runs `systemctl
  restart weston-mackie` (up to 15 s), waits up to 10 s for a listening X display (`/proc/net/unix`) and starts
  glesgui, with or without it. bufinfo not readable: at every 2nd end since Weston's start. A new Weston
  frees the memory: 48 MB before, 1.2 MB after [device, XS]; the log names both.
  - 40 MB: above what one glesgui holds, also with twice the XS's pixels, with room for two more of those. The
    full-size's use is not known [guess]
  - systemd 249 leaves glesgui alone while it is still in `ExecStartPre`, though it `Requires=` Weston: its
    script runs on, its `NRestarts` stays, so the pauses and the end after 10 stay [static: the dump's systemd].
    Weston's own `NRestarts` goes to 0 and its count starts again; killing Weston would count as its crash
  - Never a Weston that has run under 30 s: it would hide Weston's own crashes from Weston's count
  - All waits together: 79 s at most, under the 90 s start timeout
- **dspserver woken** (`killall -CONT`) before glesgui or Weston starts again: a glesgui that died
  between its stop and its first pictures left dspserver stopped [static].
- **Told on the screen** (`dlzmod-crashed.js`, app mod; no server part, no patch anchor): a popup that names the
  part that crashed, with **Save Logs** (Logs and Backup's question, `DLZMOD_askSaveLogs`) and **OK**. Only the
  mixer's own screen: its app reads the files below itself, a browser has no `fs`.
  - From `dlzmod-restart-pace`: `<service> <seconds since power-on>` as one more line in `/run/dlzmod-crashes` for
    each start after a crash, once its pause is over. Only with a `NRestarts` above 0: what starts again along
    with a crashed service (dspserver after faderlink, glesgui after Weston, Weston for glesgui) has 0 and is not
    noted, nor is a restart that was asked for or a service left off [static: the dump's systemd]
  - The app watches `/run` (`fs.watch`, no polling) and looks once at its own start, which tells its own crash.
    What was told, and the popup not answered yet, is in `/run/dlzmod-crash-told`, written before the message
  - It waits 5 s after the last crash, 15 s after one of dspserver or faderlink (until the audio chips are set up
    [guess]), and until it can be seen: glesgui connected, no other popup, no full-screen page, awake, no warning about
    the SD card waiting (a look every 2 s meanwhile). Older than 10 min: not told any more
  - The popup is kept as the failing card's (`DLZMOD_popupKeep`, "A failing card" above): drawn again after one on
    top closed, and again after Home or a new start of the app, until a button was pressed (a look every 5 s)
  - While a recording runs, is paused or being saved (`recState` 1, 2, 3), and on a locked mixer (Save Logs would
    be a way around the lock): the text in the header's message line (`showToast`, red, 8 s a line; the message bar
    while the header is hidden), and the popup afterwards, however late. A look every 5 s and not only the
    `recState` hook: after a crash of server.js Mackie's app takes the new state without calling hooks [static]
  - A file it cannot read or write: no message, one line in the log, and a look every 30 s until it works
  - More crashes meanwhile, or while the popup is open: one popup, about the most important part
  - Several at once: one message, for the sound before the knobs or faders, the screen, the software. The same part at
    most once a minute. 3 crashes of one service within 10 min: "keeps stopping" and to save the logs, then
    nothing about that part for 10 min
  - "No sound? Turn the mixer off and on." after dspserver and faderlink ("Not solved" below). Red after those and
    when it keeps stopping, else yellow
  - Left off after 10 short runs: no message of its own; the one before said that it keeps stopping
- **Seen afterwards**: a log line per restart (`dlzmod-restart-pace: glesgui stopped after 4 s ...`), in
  Save Logs and the boot log copy; the count in the start's report (`restarts`).
- **Bluetooth** stays on after a crash of server.js (`DLZMOD_btAtStart`,
  [components/node-backend.md](components/node-backend.md), "Boot mute") [device, XS: the setting, and the
  channels' mutes].
- **Not solved**: a restarted dspserver can stay silent with moving meters until a reboot (#257,
  [components/dspserver.md](components/dspserver.md)). A crash of faderlink restarts dspserver too
  (`Requires=`, which no drop-in can take away), so it can end the same way.
- The same for both models. Comes with a drop-in update (paths every updater since v0.8.0 takes) and works from
  the start after the one that installs it; Go Back restores the old drop-ins and removes the script.
- Tests: `tests/restart-pace.sh`, `tests/crash-restart.sh` (the dump's systemd 249) [static]; the message:
  `tests/crashed.js` in the app mod, the sandbox, and Mackie's app under node on the PC. On an XS the popup came 6 s after a crash of the screen, and its Save Logs worked [device]. On a card image
  v0.9.1's updater placed all of it and Go Back took it away again. On the mixer (XS) [device]: glesgui killed 7
  times, ~10-20 s apart, came back each time (within ~5 s, the 7th ~9 s), with a new Weston at the 3rd and 6th;
  dspserver ran on. Not tried there: a crash of server.js during a recording.

## State save, one at a time (#355)

Stock's save of `srv_data.json` (every 3 s when dirty) can overlap itself and crash `evolve-node`
([components/node-backend.md](components/node-backend.md), "State persistence"). The patch "state save"
in `patch.py` makes the save function call `DLZMOD_save` (`dlzmod-server-save.js`); stock's body stays as
dead code. Same file, same JSON formatting, same `mv` and `sync -d`; both models, the same code. [static]

- One save at a time: while one is in flight a due save is skipped and the dirty flag stays set, so
  the next tick saves. The `.tmp` is only opened again after the previous `mv` is done.
- The write's `finish`, `mv` and `sync -d` are awaited. A failure (also the write stream's `error`) is
  logged once per run of failures (`dlzmod: [SAVE JSON DATA] failed`), never thrown, and sets the
  dirty flag again, so the next tick retries. The flag is cleared when the save starts, so a change
  during a slow write is saved by the next one.
- The forced save at the start (data created) is skipped if one is in flight, with the flag set.
- The guard's state lives on `globalThis`, not in a top-level `const` (the start's save can run before
  the mod's part of the script has).
- Tests: `install/server-mod/tests/save.js`, "save: ...".

## Diagnostic Logging (#302)

For an owner with a fault (no sound after a start, dropouts) to send us everything one card can
say. Off by default; both models, the same code (tested on an XS; the full-size: #303).

- **The switch**: Modded tab, Logs and Backup, on the mixer's own screen only. A popup says what
  it is for and that it uses some processing power (on: how to get the logs), then Turn On / Turn Off.
  It goes through `DLZMOD_NET` (op `diag`: changes only from the mixer's own screen, one at a time;
  the network status carries `diag`). On writes the marker `/var/lib/dlzmod/diag-on` durably
  (`DLZMOD_writeDurable`, and `/var/lib` flushed when it makes `/var/lib/dlzmod`) and starts the pin
  log at once (`systemctl start --no-block`); off removes it and stops the pin log; a `systemctl`
  that fails is named in the answer (the marker still decides the next start). It stays on across
  restarts until turned off, or for 7 days of use: `DLZMOD_diagWatch` (at the server's start, then
  every 10 minutes) removes the marker and stops the pin log once the mixer has been switched on for
  7 days in all, since the pin log's lines add MBs per day switched on to a syslog that is never
  rotated. Counted by the kernel's uptime, never the wall clock (#317: offline the clock starts in
  2023, and chrony online, a time set by hand or a browser's time step it years ahead at once, which
  ended it at the next check on v0.6.1): the marker holds `{boot, up, used}` (`boot_id`, the uptime
  then, the use so far); each check adds the uptime since (all of it in a new boot) and writes it
  back durably. Days switched off do not count; a power-off loses at most the 10 minutes since the
  last check; a marker without a count (v0.6.x, unreadable) counts from 0. It always ends on a card
  it can write (as removing the marker needs): each start adds at least its uptime up to the
  server's start; a save that fails is logged once per run of failures. Uptime is `os.uptime()`
  (CLOCK_BOOTTIME), the boot `/proc/sys/kernel/random/boot_id` ("" without /proc, the PC sandbox)
  [static; unit tests].
- **The pin log**: `dlzmod-pinlog` is `dev/pinlog.py` of #293 (the codec pins PH0-PH2/PH12, every
  GPIO change, the screen, the power side, the I2S state and sample counters, load and memory each
  minute, snapshots at the codec setup and at PH2 changes; read-only, `/dev/mem` `PROT_READ`). Its
  unit has the default dependencies: an update may not bring one without them (`shape_ok` in every
  released updater, `tests/update-checks.sh`), so it starts at `basic.target` (~10-14 s), after
  dspserver's own start but before its codec setup (~20-30 s) [static]: it misses the first
  seconds (Mackie's early units and the FPGA load [static]; a dev card's own sysinit copy, which saw
  them, went with #305). Its lines go to the journal, so into the syslog and the boot log copy. The display connectors' `status` every 5 s, not every 100 ms (a read
  makes the driver detect the connector anew under DRM's connection lock, which glesgui's page
  flips take too); a stop waits at most 15 s (`TimeoutStopSec`: its last snapshot reads the
  regulators). Its cost on the mixer: 3.6 % of one core with the regulators every 0.5 s [device,
  #293, dev card]; with this pacing, from 3 to 5 min after power-on: ~10 % of one core (10.0 s
  CPU in 100 s), the syslog +~60 bytes/s (~5 MB a day), MemAvailable 140 MB with the screen up
  [device, #302, dev card, XS].
- **The snapshot**: `dlzmod-diagsnap`, run by `dlzmod-bootlog` while the marker exists, appended
  after the starts in `syslog-last-boots.txt` (~2.5 min after power-on, with the boot report): mixer
  model and mod version, every unit's state and restarts, `systemd-analyze`, `/proc/asound` (cards,
  each stream's status and parameters), USB (`lsusb`, the gadget's state), debugfs (clocks,
  regulators, the SoC's pin muxing and pin settings), temperatures, memory and pressure, `top`,
  interrupts, modules, mounts. Read-only, no bus probe (no `i2cdetect`: a probe writes), nothing of
  the PMIC's GPIOs (debugfs' `gpio` list and the AXP221's pin controller read it over I2C; the pin
  log does not address the PMIC either), no network names or secrets, each command at most 10 s;
  only when a start was found (else the last copy stays, as before). `dlzmod-bootlog` takes 8 MB of
  the syslog instead of 4 while it is on (the pin log's lines), its unit 180 s instead of 60
  [static; `tests/bootreport.sh`].
- **Download Logs** (in a paired browser's Logs and Backup popup): `GET /dlzmod-logs.tar`, the SD card's
  `DLZDATA/dlzmod-logs/` as one tar (`dlzmod-logs-<date>-<time>.tar`), served through
  `DLZMOD_recHttp`'s route, so as for the recordings: only paired devices, nothing read while the
  mixer records (503), only the folder's plain files (no links: `O_NOFOLLOW`, no hidden or
  unfinished ones), each sent in 64 KB pieces (the boot log copy is up to ~8 MB; never a whole file
  in memory), and a recording that starts halfway ends the download. The button asks with HEAD
  first, so a busy mixer or no logs get a message [static; unit tests; Windows' and GNU tar read
  the archive].

## The card gate (`dlzmod-cardcheck`)

Runs before Mackie's FPGA loader at every start (from the `flash-fpga` drop-in). A card runs only on
the mixer it was made for: the card's XS flag (`/root/.dlzlite`) and GD32 marker
(`/root/.gd32-loaded-*`) must match each other and the eMMC's own, and the eMMC's CID hash must match
`/etc/dlzmod/mixer-id` (written by the installer; cards built with `build-sd.sh` are `any`
and skip only the CID check). The eMMC's `/root` is read with the card's `debugfs -c` (read-only,
no mount, no journal replay; it writes nothing [static: the dump's debugfs under `qemu-arm -strace`]); the `.` entry proves
the read worked. The read runs in the background and is polled for at most 20 s and never waited
for, because a read stuck in the kernel cannot be killed and the FPGA loader has no start timeout.
Any failure keeps flash-fpga, faderlink and dspserver off and says why on the screen (another
mixer, another model, the mixer's firmware changed since the card was made, the eMMC unreadable).

Why: the FPGA bitstream and the GD32 firmware must belong together. A card moved to another mixer,
even of the same model, would load its bitstream next to a GD32 the card never flashed; a Mackie
update after the install can move the GD32 on. [device: passes on its own mixer]; the refusals
and the timing (~0.3 s on the normal path) are tested on the PC (`tests/cardcheck.sh`).
Accepted: the CID hash is not a secret (the serial has little entropy), only not the raw CID; root
over SSH can change the card's flag and marker together (the eMMC comparison still catches it); a
`.dlzlite` symlink on the eMMC reads as full-size and is refused (the factory makes a file).

## Robot voice on the pads (#61)

Stock already has everything but the sound: app.js's Voice FX page has the Robot button with Small /
Medium / Large (`E_FX_VOICES.ROBOT`, `E_FX_ROBOT`), server.js's pad trigger sets `fx.voice.mode` 2
(`T_ROBOT`) and `fx.voice.ch.pitch` 7 / 2 / -6 from the pad's `fx.voice.robotSize`, and both graphs
define `T_ROBOT` but only run the pitch shifter. So no UI or server patch: only the graph [static].
All four keys the graph binds have server defaults from the start (`fx.ch` -1, pitch 0.5) [static].

- **First try** (a `Vocoder` with a square excitation at one pitch per size): speech unintelligible
  at every size [device, XS]. Dropped.
- **Graph** (`DLZMOD_robotVoice(i)`, patched in right after Mackie's voice effect and before the
  telephone, in the mic loop of both models' graphs, `GRAPH_ROBOT_PATCHES`): a comb filter on the
  pitch-shifted voice. An `EqBand` high-pass at 150 Hz (q 0.707) cleans the voice first, so low
  rumble does not set off the ring (Large's rings at 83 Hz). The voice goes through a `DCFilter`
  into the mod's buffer `dlzmodRobot`, a
  `FeedbackDelay` there turns it into its echo train (the block outputs the echo alone,
  [components/mixergraph.md](components/mixergraph.md)), the voice in `workBuf` gets a `Gain` trim
  and the echo is added with `GainWithLinMixTo` at the same trim; an `EqBand` high shelf of -6 dB at
  3.5 kHz (q 0.707) softens the top of the result. Both EQ bands are bypassed outside robot mode on
  the fx mic. Voice + echo =
  (1 + (1 - fb) z^-D) / (1 - fb z^-D): peaks at 1000 / D Hz and its multiples, ~20 dB over the
  notches, the metallic ring, while the voice itself stays whole, so speech stays intelligible
  [static; the sound: listening test].
- **Per size** (`DLZMOD_robotSizes`, chosen in the bindings by the pitch: > 4 Small, < -2 Large, else
  Medium):

  | Size | Pitch | Delay | Ring at | Feedback | Trim |
  |---|---|---|---|---|---|
  | Small | +7 | 5 ms | 200 Hz | 0.82 | -9.1 dB |
  | Medium | +2 | 8 ms | 125 Hz | 0.74 | -8.1 dB |
  | Large | -6 | 12 ms | 83 Hz | 0.63 | -7.2 dB |

  A shorter delay rings higher, as the pitch is higher. The feedback gives each the same ring,
  ~180 ms to -60 dB (fb = 10^(-3 D / 180)); with a constant feedback the long delay would ring
  longest and smear words. All well below the block's 1: the loop always dies out.
- **Level**: no block of the chain caps a level (`FeedbackDelay` has no output setting; a
  `Compressor` would need a meter of its own and cost a full compressor per mic). Voice + echo raise
  white noise by 1 + 1 / (1 - fb²) in power (+6.1 / +5.1 / +4.2 dB); the trim (`DLZMOD_robotTrim`)
  takes that off and 3 dB more, so the robot sits ~3 dB under the dry voice on average and a tone
  right on the ring at most ~+7 dB over it (before the trim: +16.3 / +13.7 / +11.4 dB). The two EQ
  bands only cut, so these bounds hold; on the owner's voice they take another 0.3-1.5 dB off (Large
  the most) [PC model of the chain].
- **The sound**: the comb without the EQ is much better than the vocoder; Medium usable, Large
  less, Small not really [device, XS]. With the EQ it sounds best of six variants rendered on the PC
  from a dry recording of the owner's voice through a model of the chain (a two-tap delay-line
  pitch shifter standing in for `BasicPitchShifter`); the others were every size on Medium's ring,
  a compressor before the comb, a ~400 ms ring, and a mix of those [PC listening test]. On the
  mixer the EQ version sounds fine at all three sizes [device, XS]. It is also the cheapest (two
  `EqBand`s, no compressor).
- **Off** (another mic, the effect off, another mode): the delay gets silence (`zero`) and feedback 0,
  the echo is added at -200 dB, the trim is 0 dB, as Mackie's own delay effect switches off. Never
  bypassed, so the line empties itself and no old echo plays at the next robot. A new time silences
  the echo for ~88 ms [static], so the delay's time follows the pitch outside robot mode too: the
  gap falls while the delay is silent, not at the start of a robot pad. Still a gap of up to ~88 ms
  with the voice trimmed 7-9 dB and no echo when the server's mode 2 reaches the graph before the
  new pitch while the last pad's pitch says another size (a disguise pad: -9, Large; a pitch-shift
  pad above +4 or below -2) [guess on the timing]. The trim cannot wait out the gap: the graph's
  bindings hold no state.
- Extra blocks: 6 per mic (one `FeedbackDelay` each, 2^17-sample ring ≈ 512 KB; two `EqBand`s, an
  active one ~5 µs, [components/mixergraph.md](components/mixergraph.md)): XS 12 (2 mics),
  full-size 24 (4 mics); the delay runs on silence while off, as Mackie's delay effect does.
  [measure on the mixer, `dev/dsp-headroom.sh`]
- Tests: `tests/graph-check.js` (the six blocks per mic between the voice effect and the telephone;
  run over fx mic, on, mode and pitch: only robot mode on the fx mic feeds the delay, gives it
  feedback, runs the two EQ bands and trims the voice; the time follows the size in and out of
  robot mode; the sizes' delay, feedback, ring time and level bounds), `tests/patches.sh`.