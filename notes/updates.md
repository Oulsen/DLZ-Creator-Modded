# Updates and releases

How the mod reaches a mixer and how it is updated there: the release files, the drop-in update and
its sandbox, versions and channels, the signing keys, and the parts that are designed but not built.
Code: `install/sd-system/dlzmod-update` (the updater on the card), `install/apply-mod.sh` (shared with
`card-core.sh`), `install/release/mkpackage.sh`, `install/release/mkkeys.sh`. Tests:
`tests/update.sh`. Confidence tags: see [architecture.md](architecture.md).

## Release files

A release has up to two downloads, built in one step from the same **package**
(`mkpackage.sh` + `mkinstaller.sh`, by the tag's workflow: "Built where"), and a `SHA256SUMS` for them:

| File | Contents | For |
|---|---|---|
| `dlz-installer-vX.Y.Z.img` | Debian U-Boot + `uboot.env` + `boot.scr` + the package | A new install: write to a card, boot, install |
| `dlzmod-vX.Y.Z.tar` + `.tar.sig` | The package: installer initramfs + all mod files (patches, services, layers), and its signature | An update of an existing mod card |
| `SHA256SUMS` | The sha256 of every file above that the release publishes, made by the tag's build (`sha256sum` in `build/release`, two spaces before the name) | Checking a download |

What installs and what updates is always the same code. Neither is ever named like a Mackie `.upd`.

The update file is published only when the release installs as a drop-in on a card running the
previous release (judged by that release's updater, see "Versions and channels"). A release that
needs a full install (it changes a guard, a file outside the updater's allowlist, or the updater's
own checks; `REINSTALL=yes`) publishes only the image, so nobody tries an update that the card
would refuse; its notes say so. The tag's build decides this from the package: no update file when
`REINSTALL_BELOW` (`install/release/reinstall-below`) is the version itself (`ci-build.sh`). v0.1.0, the first release, is image only. Until a full update exists
("Not built yet"), a full install means copying the recordings off the card first.

**A finished card image is never published**: it contains Mackie's system copied from the eMMC.
Every card is built on its own mixer from that mixer's eMMC (the installer), so only our own files
are distributed.

An update cannot come through the installer image: writing the image erases the card (recordings
included) before the installer runs, and the mixer has one card slot. Keeping recordings across an
update goes through the card itself: the drop-in update below.

### Built where (#68, #158)

GitHub builds and signs the release files from the tag (`.github/workflows/release.yml` →
`install/release/ci-build.sh`), in the pinned build environment `install/release/buildenv/`; the
PC builds the same commit in the same image, unsigned (`build-release.sh`, `UNSIGNED=1`), tests
that build on the mixer, and checks with `release.sh compare` that the draft's files are its bytes
and that the signature fits them (`docs/DEVELOPMENT.md`, "Releases"). Seen on the test tag
`v0.3.0-test1` (commit 7110028): GitHub's installer image was the PC's byte for byte [device:
GitHub vs PC, 2026-10-26]. On the signed release tag `v0.11.0` (commit 85ad126) the image and the
update tar were the PC's byte for byte, and the signature fits the tar [device: GitHub vs PC].

- **The build environment**: a Docker image (`buildenv/Dockerfile`) of Debian trixie-slim pinned by
  digest, with every package from `snapshot.debian.org` at one moment (`SNAPSHOT`), so the tool
  versions that shape the bytes are the same on both sides; `buildenv.sh` builds it once per
  Dockerfile (tagged with its hash) and runs a command in it with the repo at `/src`, as root (the
  `/dev/console` node). On the PC through Docker Desktop with WSL integration (need not start with
  Windows); on GitHub on the runner's Docker. A new `SNAPSHOT` or digest is a new environment:
  rebuild the last release in it and compare before trusting it.
- **No kernel in the bytes**: the installer image's FAT was filled through a loop device and a
  kernel mount, so the host's kernel (WSL's, the runner's) wrote its directory entries and the
  container would have needed `--privileged`. `mkinstaller.sh` now makes and fills it inside the
  image file (`mkfs.vfat --offset -h 0`, `mcopy`/`mmd` at the partition's byte offset) [static,
  compared on the PC]: the same boot sector, FAT tables, clusters and file data as the loop-device
  image of the same package; only the directory entries of the 8.3 names differ (mtools stores
  `boot.scr` as `BOOT.SCR` with the lowercase flags, the kernel added a long-name entry). Both
  readers find them either way: U-Boot looks names up without case, `/init` mounts the FAT as
  `vfat` [device: the dev image of 7110028 installed, screens as before, 2026-10-26]. The
  container's newer Pillow/FreeType draws the text in `logo.bin` and the boot visuals with
  slightly different anti-aliased edges than WSL's (same content).
- **The signing key**: `release.pem` and its passphrase are secrets of the environment `release`,
  which only `v*` tags may use and which waits for the maintainer's approval; `ci-build.sh` writes
  the key to a temporary folder for the package's build only (the installer image builds in a
  second container run without the key or its passphrase, #179). Test tags build in a job without
  it (unsigned).
  The checkout keeps no token in `.git/config` (the repo is mounted into the build). The spare
  `release2` stays offline: a withdrawal release is signed on the PC.

What a build on GitHub needed, found before #158 [static, rebuilds of v0.2.0 in WSL]:

- **No Mackie file**: the package and the image come from the repo and the two pinned Debian
  packages (`vendor.sh`, sha256-checked); no dump. Debian drops a version from `deb.debian.org`
  once a newer one is out: rebuilding an old tag then needs `snapshot.debian.org` [guess: Debian's
  usual practice, not seen for these two yet].
- **Reproducible**: two builds of the same commit are byte-identical, the package and the image, from
  a Linux clone or the tree on `/mnt/d`, minutes apart. v0.2.0 rebuilt from its tag had the same
  files as the release; its tar and image differed only in what is now fixed (the copied
  `sd-system/` files' modes followed the source tree; the FAT's file times were the build's clock).
- **Same tools needed**: gzip, cpio, Pillow with FreeType, the DejaVu fonts, dosfstools and mtools
  shape the bytes, hence the one build environment (the PC's WSL is Ubuntu 22.04, not the 26.04
  noted here before). Files are copied onto the FAT in a fixed order and every FAT time (the
  label's too) is set in UTC, so the host's directory order and time zone do not count.
- **Why GitHub may sign, after #63**: a leaked key can now be withdrawn from cards installed with
  v0.3.0 or later (#63, "Signing keys"); before that, a key stolen from GitHub would have been
  trusted by every card for life (cards from v0.2.0 and older still trust theirs).

## Drop-in update

Most releases only change the mod's own files (app and server patches, sd-system units and rules).
The card applies those in place at startup, without a rebuild from the eMMC.

1. **Courier**: the user copies `dlzmod-vX.Y.Z.tar` and its `.tar.sig` into `DLZDATA/dlzmod-update/`
   (a fixed folder with a README, made by the installer; never the card root, so a stray file among
   the recordings cannot trigger anything), or sends both from a paired computer's browser (Upload
   Update on the Modded tab, #114: [mod.md](mod.md), "An update from a computer"), which puts the
   same two files there and, since #207, their question for the screen at once (below).
2. **Find** (`dlzmod-update`, before evolve-node, evolve-app and dspserver; with DLZDATA mounted
   read-only it first runs the clock floor, `dlzmod-clock floor`, since #1: [mod.md](mod.md)): exactly one
   `dlzmod-v*.tar` with its `.sig` next to it. Without a `.sig`: reported once, not marked failed, so
   adding the `.sig` later works. More than one tar: nothing is installed. DLZDATA is the card's second
   partition, FAT32 or exFAT, whatever its name (`mount_data`; up to v0.9.0 only by its label, so a
   renamed drive silently got no updates and no Go Back). An exFAT one does not set the clock
   from its files (`dlzmod-clock floor` reads only FAT raw; a search could hold up every start). When it cannot be mounted, Go Back, putting
   back a cut-off try and the missing drop-ins still run; the report then stays on the card's system
   (`report-without-dlzdata.txt` in `/var/lib/dlzmod-update`) [PC rehearsal cases 88, 89].
3. **Check, on a copy in `/tmp`** (tmpfs, ~500 MiB [static: fstab]), before anything in it is read:
   size at most 64 MiB (a real package is ~3.5 MB, 2 of them Ubuntu's files: "Ubuntu's packages"); the ed25519 signature against the card's trusted
   keys (a withdrawn one verifies nothing: "Signing keys"), and `CHANNEL` = the channel of the key
   that verified; then the keys the package withdraws (`WITHDRAWN`) onto the card's list; only plain files and folders in the
   tar and in the initramfs inside it (no links, no `..`; the initramfs may hold `dev/console`); both manifests, and the manifest = the file
   list; the card's model in `MODELS`, `EVOLVE_NODE`; not older than the card's version
   (`/var/lib/dlzmod-update/version`; from v0.6.1 a dev-signed package may be, to try a patch on a dev card,
   but a card on v0.11.0 or later takes no build from before the SSH files, "incomplete": `push.sh` says so
   before it copies); no full install needed (`REINSTALL_BELOW` not above the card's
   version; without it `REINSTALL=no`); and the package's **guards** byte for byte
   as the installed updater knows them (sha256 list `GUARDS` in `dlzmod-update`, checked against the
   files by `mkpackage.sh`). A package that changes a guard needs a full install. Then the one
   piece of package code that runs as root outside the sandbox: its own `check-rootfs.sh` (does
   this card's firmware and GD32 marker pass the new package's check), only after the signature
   check and every other check of this step. It needs root to list `/root` (mode 700:
   `.dlzlite` and the GD32 markers), which the sandbox's uid cannot read; the signature being the
   trust boundary (below) covers it.
   The 8 guards: the drop-ins of `flash-gd32`, `flash-fpga`, `upgradedaemon` and `upgraderun`,
   `dlzmod-emmc-ro` with its unit and the udev rule `60-dlzmod-emmc-ro.rules`, and `dlzmod-cardcheck`.

   **Then the question** (#65): a package that passed every check is applied only after **Install**
   on the mixer's own screen ("The question before an update" below). Without it the updater stops
   here: nothing applied (its signed `check-rootfs.sh` has run, as above), no try counted, no report
   (unless an earlier cut-off try was put back), the package stays, and `pending` tells the screen. A
   try that was cut off goes on without a new Install (its progress marker carries it).
4. **Snapshot** of every file an update may change, the 17 Ubuntu files of "System files" below included
   (~8 MB more) (once per package: a retry after a power cut keeps the one from before the first try).
5. **Stage and sandbox** (below): the package's own steps run on a copy, as an unused uid, and the updater
   compares the result with its allowlist before the card is touched. The patch anchors are checked
   there too (`patch.py --check`, never as root), and after the patches the four changed bundles
   (`app.js`, `server.js`, both audio graphs) must still load: the **load check** (#346, below)
   [static, PC rehearsal cases 85, 85b, 86]. The installer runs the same check after `apply_patches`
   (`card-core.sh` `check_bundles`, only from a package: a PC build leaves it to `tests/patches.sh`).
6. **Place**: the guards first (flushed), then the rest, the updater's own new copy and unit last,
   each file atomically and only when it differs. Then the installed updater's own checks: the guards'
   exact content, nothing else in the guard drop-in folders, the enable links, the stock units they
   act on unchanged, the `server.js` refusals of Format SD and firmware updates, the keys unchanged.
7. **Result**: success deletes the tar and `.sig` and writes `DLZDATA/dlzmod-logs/update-N-<version>.txt`
   (named like the package, `v0.1.0` or `v0.1.0-dev-c0e3084`; `unknown-version` when it stopped before
   reading the package; N one past the highest, so the newest report has the highest number).
   Failure restores the snapshot and removes what the update added; the files stay, and the same file
   is not tried again by itself: the start writes `pending` for it (named after the file), the Modded tab
   offers **Try Again**, whose question says that it did not install before, and one new Install gives it
   one new round (3 tries) [static, PC rehearsal case 87]. A package gets 3 tries; a failure that is not
   the package's fault (no eMMC seen yet, the sandbox setup failing) is `later` and gives back the try
   that start counted (the earlier ones stay counted).
   A try that a start does not go on with is put back at that start, whatever the folder holds (#108):
   one cut off by a power cut while placing, or one whose put-back failed (`RESTORE INCOMPLETE`: its
   progress marker stays for this). Broken guards or no file: right at the start (as in v0.1.0).
   With a file there, after the eMMC-lock check (a `later` there leaves it for a start that sees the
   eMMC locked): more than one file or a file without `.sig` before they are named, a different file
   or the same file marked failed before that file is checked. A check that refuses a resumed try of
   the same file puts back what it placed first, and so does a `later` on one (its count of 3 starts
   fresh: the cause is not the package).
   Where a start stops before looking at a file (broken guards, more than one file, no `.sig`) and in
   that `later`, a put-back that really put files back keeps the cut-off try's Install for that same
   file (its record: tar + `.sig`), so the next start with only that file begins a fresh try without
   asking again: unless another file's Install is there or that file failed (a marker without its
   snapshot is only cleared: then the screen asks again); a start without any file drops it, as below.
   A put-back that fails is tried once per start (once more after this start placed files) and again
   at the next one; its report is written once (no new report with the same text as the last, not
   counting the `removed`/`placed` lines of the first try). A progress marker without its snapshot
   (nothing placed behind it) is cleared by those put-backs; a start of that same file goes on by it
   with a fresh snapshot [static, PC
   rehearsal: `tests/update.sh` cases 13, 17, 19, 34-35, 62, 64-74].

**After a hiccup** (#346) [static; PC rehearsal cases 50, 50b, 72b, 82, 82b, 82c, 83-85, 85b, 86,
`tests/update-checks.sh`]:
- **A finished install, then a power cut.** The success path writes, while the progress marker
  still stands and each flushed with its folder: Go Back's `revertable` and `confirm`, then
  `finished` (the file's record), then the marker and try count go, then the tar and `.sig`, and
  once their deletion is flushed, `finished` goes too. So the record is there exactly while the
  files of a finished install may still be on the card (accepted: a cut in the moment between the
  deletion and the record going, then the same file copied again before the next start, deletes that
  copy unasked). First thing at every start, a marker whose record is `finished` is cleared with the
  try's count, `failed` and `laters`, as the success path would have, and nothing is put back: before
  any path (another file there, broken guards, no file) could take it for a cut-off try and put back
  the files and Go Back's notes. A start that finds `finished` for the file in the folder, without a
  new Install for it, only deletes the file (no question, no report, no new try); another file or no
  file: the record goes. A new Install for the same file installs it again. Going back (Go Back or by
  itself) removes the record, so the same file copied again afterwards is asked about. Before: a
  cut between the marker and the deletion asked the same question again, and a cut before Go Back's
  notes lost Go Back for that update.
- **Not the package's fault** (`later`, not `failed`): a sandbox exit above 128 (a signal: the
  out-of-memory killer gives 137, node 18's own abort on a full heap 134 [static, the card's node
  under qemu]; `patch.py --check` and the load check pass such codes on), and no room (under 1 MiB
  free in `/tmp`, "No space left on device" in the steps' output, an unpack that failed with no
  room). Accepted: a package step's own bug that exits above 128 is taken for a hiccup too, put off
  up to the limit below before its report says so; exits 1-128 are the package's (refused).
- **A `later` that keeps coming back** is counted per file in `laters` ("<record> <n>"; a damaged
  count starts at 1, another file's record starts its own). At the 3rd start in a row (`LATER_MAX`)
  the file is not marked failed (the cause may go: memory, room), but it is no longer tried on its
  own: a report "NOT INSTALLED: put off at 3 starts in a row: <reason>; tap Install to try again",
  its Install and the progress marker this start wrote are removed, and the next start asks for
  Install again; that Install starts a new count. The row ends (the count goes) at a start that asks
  for Install for it, one whose sandbox steps ran to an end, one without a file, and at success or
  failure. Not counted: a `later` before the file's record is known (no eMMC seen, more than one
  file), and one whose cause is another file's cut-off try that could not be put back
  (`LATER_COUNT=no`). Accepted: a resumed try whose put-back failed (`RESTORE INCOMPLETE`) keeps its
  marker, which carries its Install to the next start, as for any failed put-back.
- **The load check** (`NODE_CHECK`; the installer's `check_bundles` does the same): the card's node
  by its path, `/usr/bin/node -e` with a short fixed program, in a clean environment. In the sandbox
  it runs after the package's steps, in a shell of its own as 65533, once every process the steps
  left is killed, so nothing the package's scripts set (PATH, a `node` function, an early exit)
  changes or skips it. The program does what `node --check` does (the file compiled as a CommonJS
  module, `vm.compileFunction`; the same verdict on a broken long line, a broken short line, a
  top-level `return` and the stock bundles [static, the card's node under qemu]), but prints only the
  file and `SyntaxError: <what>`. `node --check` itself is not used: it repeats the failing source
  line, in `app.js` the whole minified bundle (~880 KB), and into a pipe node 18 writes only the
  first 64 KB of that and then its last line, so the `SyntaxError` line was lost and a file that does
  not load counted as "could not run" [static, the card's node under qemu]. Only a parse error
  refuses: exit 1 and a `SyntaxError: ` line; the report gets that line. It is taken out by `sed`
  through a pipe, never `${e#*...}` (quadratic in a long text) or a here-string (a large one goes to
  a temp file, and the sandbox's `/tmp` is 64k). `update.sh` case 85c holds the long line in the
  real sandbox; `update-checks.sh` that both checks run the same program. A signal is `later` (above). Anything else means the
  check itself could not run (no node, 127; it cannot start in the sandbox; a missing file is exit 1
  without a `SyntaxError` line): one line in the report or the installer's log, "the load check
  could not run (exit N: <first line>); going on without it", and the update or install goes on as
  before the check existed, so the check is never what blocks an update or leaves a card unfinished.
  On the XS, in the sandbox, it runs and passes the four patched files, with no out-of-memory, and
  adds about 6 s to a start that installs an update (from the signature to the changed files: 19 s
  with the old updater, 25.6 s with it) [device]. Not yet seen: the installer's chroot [guess: it
  runs; if not, the line above shows it].
- **Refusals told apart.** `patch.py` exits 65 (`ANCHOR_MISS`) when an anchor is not there as often
  as its patch says: "does not fit this firmware" (sandbox exit 213). Any other `--check` failure is
  "its patches could not be checked" (214); a bundle that does not load is 215. Updaters before
  #346 map every `--check` failure to "does not fit this firmware", which still holds for 65.
- **The put-back counts each removal**: a file the update added that cannot be removed (an immutable
  file, a read-only folder) is `RESTORE INCOMPLETE` and the marker stays, as for a file that cannot be
  put back (before, the removal loop ran in a pipeline and its failure was lost), and so is a list
  of the card's files that could not be made (`snap_list` now has a status of its own). The removal
  loops are fed through a pipe, not a here-string (a temp file in `/tmp`, which may be full), and a
  feed that cannot be set up counts as incomplete too.
- **Write order of the state files** (`put_state`): a temp file, synced, renamed, then the folder
  synced (`sync -f`), so a cut leaves the old line or the new one. New in #346: `finished`, `laters`.
- From an older updater: the package that brings #346 is installed by the old updater (no `node
  --check` yet, its state files untouched); the new updater runs from the next update on [device]. An older
  updater (a dev card going back) ignores `finished` and `laters`.

Not covered by the drop-in (installer only): boot visuals, the installer itself, the card layout,
the guards (but "Changing a guard" below), the updater's own gates and allowlist, the trusted keys. Such a version is a **full
install**: `install/release/reinstall-below` holds the first version every card must have been
installed with, and `mkpackage.sh` writes `REINSTALL_BELOW=<it>` and `REINSTALL=yes` into every
package from then on. The updaters from before #63 know only `REINSTALL` and refuse it; this one
refuses only a card whose version is below `REINSTALL_BELOW`, so cards installed with that version
(the dev card too) take later builds as drop-ins again. v0.3.0 is one (#63, and #96's allowlist
entry); the file stays until a later full install raises it.

Tested: `tests/update.sh` on a card image (power cut, failure after the patches, the sandbox walls,
placing and putting back, cards on v0.1.0's and v0.2.0's updaters refusing a full-install package,
the #140/#141 drop-ins placed by the new updater at a start, the key withdrawal) and `tests/update-checks.sh`
without one (every released updater's gate for the new copy; the package and card checks: links,
wrong model, older version, a weakened guard, the signing cases), on the PC; installed and refused (one
byte changed, original `.sig`) on the mixer, by the mixer's own OpenSSL 3.0.2 [device].

**Checks only** (`DLZMOD_CHECK_ONLY=1`, for `tests/update-checks.sh`) [static, tested on the PC]: the
updater runs steps 2 and 3 (find, check) on a rehearsal tree and stops before step 4, the snapshot,
with `CHECKS PASSED` or the usual `NOT INSTALLED:` reason. Apart from the package's own
`check-rootfs.sh`, which runs as in step 3 and only reads, it writes nothing outside its own temp
files: no README or report on DLZDATA, the package stays, no start-up repair, the try records in a
temp copy of the state folder (so every run checks afresh). It only starts with `DLZMOD_ROOT` (not
`/`) and `DLZMOD_DATA` both set to folders; any other value of the flag stops it. On the mixer
nothing sets it (the unit's environment is clean, the sandbox's is empty), and if something did,
the updater refuses it first thing ("Rehearsal settings" below).

### The question before an update

An update file is never installed without the person at the mixer agreeing (#65) [static, PC
rehearsal: `tests/update.sh` case 3a]:

- At every start the updater checks the package (steps 2 and 3). Without an approval it writes
  `/var/lib/dlzmod-update/pending`: `<record> <version>`, where the record is the sha256 of the tar
  and its `.sig` together (the same record as `failed` and `tries`) and the version is named as in
  `installed` (`v0.2.0 (dev-c0e3084)`, a release just `v0.2.0`), from the checked `package.env`. Each
  start removes it first, so it is only ever about the package that is there now. A package its
  checks refuse is never offered: it gets the red popup below, as before.
- The server mod sends it to the screen in `GUI_LOADED` (`DLZMOD_UPDATE_ASK`), **only to the mixer's
  own screen** (`dlzmodLocal`), laid out as Mackie's firmware update question (current and new
  version) with **Install** and **Later**. Later closes it; it comes back at every start, and "Install Update"
  is the Modded tab's large button meanwhile. Other devices see "Install it on the mixer's own screen"
  in its place.
- **Right after an upload** (#207): files sent from a paired computer (Upload Update) get the
  question at once, without a start first. Once both are in place the server writes `pending` itself
  (`DLZMOD_uploadAsk`): the same record the updater would (sha256 of the tar and then the `.sig`,
  hashed as they stream in) and the version from the package's name (`DLZMOD_uploadLabel`,
  `dlzmod-v0.5.0-dev-fa646fa.tar` → `v0.5.0 (dev-fa646fa)`), and sends the question to the mixer's
  screen (`DLZMOD_noteState.screen`: the mixer's own connection on port 89, taken when it
  connects and again in `GUI_LOADED`, so also after evolve-node alone restarted and the screen
  reconnected without a new `GUI_LOADED`, #343 [device, XS: an upload after `systemctl restart
  evolve-node` was asked about]; a connection that ends hands
  it to the newest local one still open, or unsets it). With no screen connected the question is saved and the answer says so ("The mixer's screen
  is not connected right now. Switch the mixer off and on: its screen then asks ...") instead of
  "Tap Install"; it asks when the screen loads. Install then writes `approved` as above, and one restart (Restart Now, or the switch) installs it (before: a
  start to find the files, Install, a second start). The updater's checks (signature, version) only
  come at that start: a refused file gets its red popup then, as a copied one, and an Install on the
  question for files the upload replaced is refused (the record differs). The very files that failed
  before (`failed` holds their record) are asked about too, and the question says so ("Did not install
  before. Try again?", `failedBefore`); at a start they get no question by themselves, only the Mod
  page's Install. A question that cannot be
  saved: the next start asks, as before. Files copied with a card reader are asked about
  at the start after it, as before [static; unit tests]. On the dev card [device, 2026-11-02]: the
  upload of a dev build from a paired browser put the question on the mixer's screen at once,
  `pending` held the same record as `cat tar sig | sha256sum` on the PC and the version from the name
  (`v0.5.0 (dev-fd96f37)`); after Install and one switch off and on the updater installed it
  ("INSTALLED", the update files deleted). The same build as the one installed gives no "installed"
  popup afterwards: that popup comes only when `installed` differs from `shown`, as for a drop-in of
  the same build.
- **Install** sends `DLZMOD_UPDATE_APPROVE {sum}`, a screen-only command (`DLZMOD_SCREEN_ONLY` and its
  own check). The server writes the pending record to `approved` (temp file, fsync, rename, folder
  fsync: the next thing the user does is cut the power) and answers with the update's record and version:
  the screen then asks "Restart Now" or "Later" (below); the update installs while the logo shows (about 12 s in all, of
  which 4 s checks [device]), then the popup below says how it went.
- **Restart Now** (#457; `dlzmod-server-restart.js`, `dlzmod-restart.js`): after Install the screen offers
  Restart Now (green) or Later; after Later it is the Updates page's large button. It never restarts by
  itself, and Go Back still asks for the switch.
  - `DLZMOD_UPDATE_RESTART {sum}`: only from the mixer's own screen (`DLZMOD_SCREEN_ONLY` and its own
    check; not paired browsers, not OSC, whose connection has no `dlzmodLocal`; port 89 listens on
    loopback only) and only for the update in `approved`: no general restart button.
  - Refused with the reason (`DLZMOD_restartBusy`): a recording or pad recording, running, paused, starting
    (`DLZMOD_recStartRuns`: up to about 3 s before `recState` shows it) or not stored yet, or its file being
    finished; an upload, download or copy, Save or Load Settings, Save Logs,
    the backup being deleted, the start-up log being copied, a recording being downloaded (by which device, and the
    switch on the back as the way out when it stalls); a network or
    clock change; and stock's commands that store something while they run (`DLZMOD_STORING_CMDS`: snapshots,
    presets, renaming and deleting recordings, pad sounds, format, factory reset), noted by
    `DLZMOD_cmdNoted` in stock's dispatcher. One that runs over 2 min counts as stuck. Not covered:
    downloading Settings or Logs to a browser, which only reads (the download breaks off).
  - Then, in this order: SD card and USB drive read-only (waited for up to 25 s: the card stays writable
    for 10 s after an upload), stock's state save forced (`Et`, every 3 s otherwise; stock has no save at
    power off [static]), `sync` (stock writes snapshots and presets without one), the same checks again,
    `systemctl reboot`, once. No answer within 100 s (systemd gives a program 90 s to end) or a failure:
    the screen asks for the switch.
  - Refused from those last checks on (`down`), as Mackie's programs run on after the command
    ([system.md](system.md), "Reboot works"): every start of a recording, that is `REC_START` (the screen, a
    browser, OSC; in `DLZMOD_recStart`), the record key (`HWREC`), going on with a paused one (`REC_CONT`), the
    pad recorder (`SAMPLE_REC`) and a client setting dspserver's recording keys itself; and the storing
    commands above. No pad press starts a recording (`PADPRSD` only plays or controls) [static]. Uploads,
    downloads, copies and settings are refused from the tap on (`DLZMOD_updateWrite`). A browser reads "The
    mixer is restarting". Sound, pads and faders go on. A failure or refusal allows all of it again at once, a
    restart that does not come after 100 s [unit tests].
  - The question says to turn the speakers down first: nothing mutes the outputs before the reset, so a pop
    is possible [guess]. The mod does not mute anything.
  - The count of starts without a screen ("Going back") is not touched: the screen that asks has loaded, so
    `confirm` is gone, and the installing start writes a new one, as after the switch [static].
  - Why it is allowed now: before #140 software restarts on the mod card often hung at the next start
    (#81, [glesgui.md](components/glesgui.md)); 10 of 10 went through since [device]. A restart that also
    installs an update, one in the first 3 minutes after a start, and a noise in the outputs as the
    programs end are not tested on a mixer yet ([system.md](system.md), "Reboot works").
- The updater installs only when `approved` holds the record of the file it has just checked: a file
  replaced or changed after Install (another tar or another `.sig`) is asked about again. The approval
  is used up once the snapshot and progress marker are written; a fail before that removes it too,
  and so does a start that finds no file, or one other checked file, in the folder. `later` (not the
  package's fault, e.g. the eMMC not seen yet) keeps it, and so do the starts that stop before the
  checks (more than one file, a file without `.sig`, a file that failed before): accepted, the
  approval names exactly one tar and `.sig`, so it can only ever install the file it was given for.
  The same goes for a cut-off try's Install that a put-back keeps (#108, step 7 above): it is written
  back only for that try's own record, never over another file's Install. It stays until a start
  finds no file or asks about another one; a refused other file in between leaves it, so that same
  file and `.sig`, put back unchanged, installs without asking again: accepted, as above.
- When another file's try was cut off (that file removed since), the files from before that try go
  back at the start, before this file is checked, so they are back while it waits for Install too
  (#108).
- The approval check is one of the gates a new updater copy must keep (by its text, like the other
  gates: it catches a mistake, not a hostile signer).
- An unseen result popup and a new question can open at the same start, one over the other
  (accepted: rare, both still work).
- **On the screen during the install** (#96): the start screen's layout: the card's own logo group
  (`/etc/dlz.png`, rows from 376 of 600 blacked out, made raw BGRX by the card's ffmpeg), then
  "✓ update vX.Y.Z checked", a turning spinner at "installing update...", "Do not switch off" in
  yellow and "the mixer starts by itself when the update is done" in grey (`ui.py splash`; its code
  and glyphs from the checked package's `/pkg/ui/`, signed like its `check-rootfs.sh`, copied to
  `/run/dlzmod-update-screen.*` because WORK is removed first; no Mackie logo in the package).
  `show_installing` runs right after the approval gate, before the snapshot, and starts everything
  in the background (output dropped), so the install never waits for it: ffmpeg (`timeout 20`, one
  thread; no background: the lines on black), then the splash on `/dev/fb0` (`timeout 330`), which
  switches the bootsplash `off` itself (`--bootsplash-off /sys/devices/platform/bootsplash.0/enabled`,
  the value Armbian's own units write) right before its first frame: a python3 that fails before
  that leaves the logo. The whole frame is drawn again at every spinner step for the first 3 s, then
  every second, the spinner's rows in between:
  something (likely the kernel, a moment after the `off`) draws over the first frame [device: with
  only the spinner's rows redrawn, "installing update..." stayed and the other lines were gone;
  with a full frame each second, the rest came up to a second after the spinner's line].
  The job runs at `nice 10` and `oom_score_adj` 500, so with ~120 MB free the
  OOM killer takes it before the install. After an install (`INSTALLED`), `close_screen` keeps it on
  screen at least 9 s from its start (`SHOW_MIN`: ~1 s python start, ~8 s visible, so a fast install
  does not just flash it; waited after the report is written and DLZDATA released), then removes the
  screen's folder, which the screen takes as its cue (`--then-when-gone`): "✓ update vX.Y.Z installed",
  "starting the mixer..." with the spinner, no warning, for 20 s more (`--then-timeout`), the
  updater no longer waiting for it. Without it, Weston's `chvt 7` cleared the screen to black for
  ~8 s (install done 25.2 s, Weston on the display ~33 s) [device]; with the full frame each
  second the clear lasts at most a second, and the screen's writes to fb0 after Weston has the
  display are not seen. After a refusal or a `later` it stops at once (no reason to hold
  "installing update..."), and so does a stop signal (`on_term`). Accepted: the package's own
  `ui.py` runs as root outside the sandbox, like its `check-rootfs.sh` (the signature is the trust
  boundary; the arguments, the sysfs path among them, are the installed updater's); after a refusal
  or a stop the last frame stays until Weston takes the display, so a Weston that never comes up
  leaves that frame instead of the logo (Weston has `Restart=always`). Never in a rehearsal (`DLZMOD_ROOT` or
  `DLZMOD_DATA` set). Weston waits for the updater (`weston-mackie.service.d/dlzmod.conf`:
  `After=dlzmod-update.service`), so the message stays until Weston takes the display. That costs a
  normal start nothing: Weston's first step (`chvt 7`) ends at ~17-19 s however early it starts,
  and the updater is done at ~12-13 s ([components/glesgui.md](components/glesgui.md), "Weston")
  [device: spike on the dev card, a test pattern drawn the same way after the bootsplash `off`,
  mixer view at 26.9-27.3 s with Weston after the updater]. The update that brings this is
  installed by the card's older updater, without the message (the Weston drop-in applies from the
  start after it); `apply-mod.sh` leaves the drop-in out when the card's updater does not allow it
  (those from before v0.3.0).

Accepted: a file that someone else puts on the card still runs its package's `check-rootfs.sh` as
root at every start while it waits, after the signature check (the signature is the trust boundary,
as before); while a file waits, every start checks it again (signature, unpack, manifests: a few
seconds before the mixer software starts) until Install or until it is removed; a file refused for
the card it is on is reported once, as before. The update that brings
this updater is installed the old way by the card's older one, without the question.

### The popup after an update

After a start that installed or refused an update, the screen shows it once, in the style of
Mackie's firmware popups (`showMessage`): green "Updated to v… ." or red "The update was not
installed. See dlzmod-logs/update-N-<version>.txt on the card." The last refusal also stays, in red, in the
status on the Modded tab's Updates card, and its "Version" row always shows `installed` (the build, as the
popup names it). Same round trip as Mackie's `.upgradesuccess` popup: the server mod
sends `DLZMOD_UPDATE_NOTE` in `GUI_LOADED`; the OK comes back as `DLZMOD_UPDATE_NOTE_OK` and only
then is it marked shown. State in `/var/lib/dlzmod-update/`: `installed` (version + build), `shown`
(written by the OK, fsynced with its folder: without that, a quick power-off after OK brought the
popup back [device]; a fresh install writes it too), `failed` (sha256 of the refused file and its signature together: the same file with another
`.sig` counts as a new try),
`shown-failed`, `last-report`, and for the question before it `pending` and `approved` (above); `welcome` is a fresh
install's alone ([mod.md](mod.md), "Welcome after a fresh install"). Not
shown: `later` and "more than one update file".
Accepted: any hub client can send the OK (a few small writes in fixed files); the fsync pauses the
hub for one card flush per tap (audio is dspserver).

**What's New after an update (#224)** [device: the popup on the dev card; the notes inside it (#429): sandbox]: the
green popup holds what changed in the version, scrolled there, and the Modded tab has a What's New button next to the
Version row (also without notes: it has the way to the list of all features) with the same: `CHANGELOG.md`'s `## vX.Y.Z` section, grouped as the release
notes (`release-notes.sh`: DLZ features, DLZ bugs fixed, Mod features, Mod bugs fixed; no issue
numbers). The notes are in the app itself: `mkpackage.sh` puts the repo's
`CHANGELOG.md` (CR dropped) next to `VERSION` in the package (`/pkg/CHANGELOG.md`, in the manifest
and under the signature), and `patch.py app` stamps the version's section into `dlzmod.js`
(`DLZMOD_versionNotes`) as it stamps the version. So it is what the signed package says, the same for
every way an update comes in (download, USB stick, upload, a copy to the card) and for the installer
and `build-sd.sh` (the repo's file), and it needs no new file on the card: an updater from before
#224 refuses any path outside its allowlist (`var/lib/dlzmod-update/` takes only `version` and
`installed`), while `srv/app.js` is the update's own. The button shows only when the popup's
version is the running app's (`installed` "v0.5.0 (dev-…)" → "v0.5.0") and the section has items;
a dev build carries its version's section as it stood at its commit (`mkpackage.sh` counts a changed
`CHANGELOG.md` as `+dirty`, unsigned). A `CHANGELOG.md` that cannot be read gives no notes, never a
failed patch. `tests/patches.sh` checks the patched app against `patch.py`'s own grouping.

## The sandbox and the trust boundary

**The signature is the trust boundary.** A signed package may place `dlzmod-*` scripts, units and the
patched `server.js` (root code by nature), and those run unrestricted from the next start; no sandbox
around the update itself can stop a hostile signer. The sandbox contains a **buggy** package (and a
stolen key's *immediate* reach during the update): it cannot write the card outside the allowlist,
touch the eMMC, GD32 or other hardware, reach the system's daemons, or leave anything running.

- **Stage**: a copy in `/tmp` of every file an update may change plus what the steps read (the patch
  originals); filling it is checked file by file. The package's steps (`apply-mod.sh`:
  `install_sd_system`, `apply_patches`, `set_mod_defaults`, `record_version`, the new updater copy;
  `patch.py --check` first) only ever see the stage. (The one exception: the package's
  `check-rootfs.sh` runs earlier, as root and outside the sandbox: step 3.)
- **Sandbox**: `unshare -m -p -n -f --kill-child --mount-proc` (own mount, pid and network namespaces:
  no network, and whatever they start dies with them). Before dropping root: a fresh empty `/run` and
  `/tmp` (the sockets of systemd, dbus, udev and the display live there; `/run/systemd/private` is
  mode 777 and only checks uid 0 [device]); the stage at `/run/sb`, the package read-only at
  `/run/pkg`; every other mount read-only (`nosuid,nodev`, failing closed), skipping mounts hidden
  under the fresh `/proc`, `/run` or `/tmp` (the mixer has `binfmt_misc` under `/proc/sys/fs`
  [device]); a read-only tmpfs `/dev` with only null, zero, random and urandom. Then `setpriv` to
  uid/gid **65533**, which no account on the card has (not nobody, uid 65534: a process running as
  nobody could reach the stage through `/proc/<pid>/root`, where the same uid is enough for a
  freshly started program [static]; no file on the card belongs to 65533 or 65534 [static, dump]),
  no capabilities, `--no-new-privs`, `env -i`. Only `stage/` and `tmp/` in `/run/sb` belong to 65533;
  `/run/sb` itself stays root's, because root writes its lists there after the steps (`after`,
  `place-*`): a link the steps left there would have taken root's write elsewhere (#346) [static, PC
  rehearsal case 83].
- **User namespaces off** (`/proc/sys/user/max_user_namespaces` = 0) while it runs, restored right
  after and at the end. Without that, a capability-less process can make a user namespace, regain
  capabilities in it, mount a fresh sysfs and write `/sys/kernel/uevent_helper`, GPIO or sysrq (the
  mixer's kernel has `CONFIG_USER_NS=y` and `CONFIG_UEVENT_HELPER=y`) [static; the escape was reproduced in a replica].
- **Allowlist**, checked by the installed updater on the stage (one folder level, no subfolders):
  `srv/{app.js,server.js,srv_data.json}`, `var/lib/dlzmod-update/{version,installed}`,
  `usr/local/sbin/dlzmod-*`, `etc/udev/rules.d/*dlzmod*.rules`, `etc/systemd/system/dlzmod-*.service`,
  `ssh.socket`, the `dlzmod.conf` drop-ins of flash-gd32, flash-fpga, upgradedaemon, upgraderun,
  dspserver and ssh, and since v0.3.0 those of glesgui, evolve-node and evolve-app (#140) and of
  dlzmod-update and dlzmod-grow-data (#141), of weston-mackie (#96, since v0.5.0), and of faderlink
  (#17, since v0.8.0: an update checked by an older updater leaves it out, the new one places it from
  its own text, `FADERLINK_CONF`, at the next start without an update file; a package's copy only
  with exactly that text, as #141's), `etc/apt/apt.conf.d/99dlzmod-no-sources` (#54, since v0.11.0; the
  same way, `APT_CONF`: "Ubuntu's packages"),
  `dlzmod-*.service` links in `multi-user.target.wants`, and only
  `dlzmod-emmc-ro.service` in `sysinit.target.wants`. Not `boot/boot.scr` (below). Also refused: names
  with a space, newline, quote or glob character; special files; wrongly shaped links; units with
  `DefaultDependencies=no` (only the eMMC lock's own unit has it), and since v0.3.0 drop-ins with it
  (the allowlist takes only `.service.d` ones), except #141's two early-start drop-ins with exactly the updater's own text (`EARLY_CONF`);
  udev rules with `setrw` or `force_ro=0`; setuid, setgid, sticky or other-writable modes.
  A later version that needs a path outside this list needs a full install, or first an update that
  only brings the newer updater (its own list applies from the next update).
  Or, for a fixed file, the way #140's and #141's drop-ins came: the package's `apply-mod.sh` reads the card's
  updater (in the stage, before its new copy goes in) and leaves the file out when that one's list
  lacks it; the new updater carries the file's text itself (`SCHED_CONF`, `EARLY_CONF`, checked against the shipped
  files by `mkpackage.sh` and `update-checks.sh`) and places it at the next start without an update
  file: only where it is missing (one that is there is left as it is, so a later version's own
  change is not undone; one deleted on purpose comes back, so to try stock scheduling, empty the
  file instead), written next to it and renamed, never while a cut-off try waits to be put
  back or the eMMC is not locked. Only a start without an update file places it: while one waits on
  the card, the placing waits too. A placing that fails says so in the journal only (the boot
  report), not in a report on DLZDATA at every start. systemd read the units before the updater
  ran, so they apply from the start after [static, PC rehearsal: `tests/update.sh` cases 3c, 75].
- **System files** (#411, from v0.10.0): the only files of Ubuntu's an update may replace, so newer SSH and
  encryption packages (#54) can come as a normal update. It brings OpenSSH's 10 today; OpenSSL's 7 it could
  ("Ubuntu's packages"). `SYSTEM_FILES` names the 17 by exact path:
  `usr/bin/{openssl,scp,sftp,ssh,ssh-add,ssh-keygen,ssh-keyscan}`, `usr/sbin/sshd`,
  `usr/lib/openssh/{sftp-server,ssh-pkcs11-helper,ssh-sk-helper}` and in `usr/lib/arm-linux-gnueabihf/`
  `libcrypto.so.3`, `libssl.so.3`, `engines-3/{afalg,loader_attic,padlock}.so`, `ossl-modules/legacy.so`.
  - **Why these**: of openssh-server, -client, -sftp-server, openssl and libssl3, the card's builds
    (8.9p1-3ubuntu0.4, 3.0.2-0ubuntu1.12) and the newest of 2026-12-29 (0.18, 1.31) differ in these
    files, `ssh-agent`, `ssh-keysign` and the docs only; no file is added and no other package needs to
    be newer [static: dump and Ubuntu's packages compared]. `ssh-agent` (setgid) and `ssh-keysign`
    (setuid) stay as they are: no update places such a file, and the mixer uses neither [guess].
  - **Never**: `/etc/ssh`, host keys, `authorized_keys`, `/etc/ssl`, PAM, units, scripts. **dpkg's
    records** neither: `dpkg -l` goes on naming the old versions. `var/lib/dpkg/status` covers every
    package, and the updater reads evolve-node's version from it. What is really on the card is the
    mod version's.
  - **Replaced, never added or removed** (`system_ok`): a plain, non-empty file with the old one's mode,
    where the card has a plain file and the snapshot holds it. By rename, so a running sshd or systemd
    keeps the file it has open, and a power cut leaves the old file or the new one; every mix of the two
    builds' `openssl`, `libssl` and `libcrypto` loads [PC test, qemu].
  - **A list of its own, not `SNAP_GLOBS`**: a put-back removes what `SNAP_GLOBS` matches and the
    snapshot lacks. v0.10.0's updater going back to v0.9.1's snapshot would have removed `libcrypto`.
  - **The library check** (`LIB_CHECK`): systemd (PID 1) and udev load `libcrypto`, so with a bad one the
    next start ends in the kernel and no updater puts anything back [static; PC test: the card's systemd
    with a cut-off copy crashes]. So before anything is placed, in the sandbox as 65533, when
    `openssl` or one of its two libraries differs: the new ones are really the ones loaded (the loader
    passes over a library for another processor), systemd and udev start with them, the new openssl
    verifies this very package and refuses another file. Otherwise the update is refused with nothing
    placed. The same check runs on the card after placing, before the updater's own copy; a failure
    puts everything back. Not checked: that sshd starts (SSH only, Go Back undoes it).
  - **The put-back needs none of it**: its programs (bash, tar, cp, mv, cmp, stat, grep, sort, comm,
    sync and the like) do not load `libcrypto`, directly or through another library [static: readelf]. What
    does: `openssl`, `udevadm`, `kmod`, `sshd` and `wpa_supplicant`.
  - **An older updater** has none of these files in the stage. So `apply-mod.sh` (#54,
    `install_ubuntu_files`) replaces such a file only when it is in the stage, and never `ssh-agent` or
    `ssh-keysign`. The update then installs without them and they come with the next one. The same for
    a try that an older updater began and this one goes on with: its snapshot lacks them. A fresh
    install has them all. The report says which it is: files this updater does not place yet, or, by
    name, those the card does not have as plain files.
  - [PC test: `tests/update-checks.sh`, the check with the card's programs and Ubuntu's real packages];
    `tests/update.sh` cases 90-99 on an XS card image, 90, 96, 97 and 99 on a full-size one, all as meant:
    in 90-97 the card's own OpenSSL files, changed at their end, are added to the package, 99 takes the
    package as it is. Not run yet: the mixer [guess].
- **Ubuntu's packages** (#54, #413, from v0.11.0): the card installs nothing from the internet, and
  OpenSSH's security fixes come with the mod. Automatic updates were already off on the stock mixer
  ([system.md](system.md), "Ubuntu's packages"): what is blocked now is only an update started by hand
  (`apt upgrade` over SSH).
  - **Sources off**: `/etc/apt/apt.conf.d/99dlzmod-no-sources` points apt's list and list folder to
    `/dev/null`, so `apt`, `nala` and the like know no source, also one added later; `sources.list` and
    `sources.list.d/` stay as they are. `apt upgrade` then has nothing to do, without an error, and
    `apt install ./file.deb` still works [PC test: the dump's apt under qemu]. An update brings it only
    with the updater's own text, because apt's settings can name commands. An updater from before
    v0.11.0 leaves it out, and the new one places it at the next start without an update file (said in
    the journal only, so in the boot log; it writes no report on DLZDATA); Go Back to such a version removes it. An owner who wants apt empties the file: it stays so until the next update.
  - **What comes with the mod**: the 10 OpenSSH files among the 17 "System files", from the packages with a
    `take` line in `install/release/ubuntu-packages.txt`, each pinned by version and sha256. `ubuntu.sh`
    fetches them on the PC at build time (`build/ubuntu/`; the archive keeps only the newest version, so
    then from Launchpad) and only unpacks them: no setup script of theirs runs. In the package:
    `mod/ubuntu/`, with `files.txt` and their licences. `build-sd.sh` and the installer put the same ones
    on a new card. They ask for libssl3 3.0.2 or newer and for no newer library than the card has [static].
    An OpenSSH the owner installed is replaced by the mod's at the next update, also when it is newer: the
    versions are not compared, and `dpkg -l` goes on naming the owner's [static].
  - **OpenSSL stays the card's own** (3.0.2-0ubuntu1.12; decided by the maintainer): systemd, udev and
    wpa_supplicant load `libcrypto`, so a bad one is a card that does not start and cannot put itself back,
    while the holes the newer ones fix are in parts the mixer does not use [guess]. In
    `ubuntu-packages.txt`: `skip` lines for `openssl` and `libssl3`, and a `stock` line for each of their 7
    files, so none can stay out unnoticed: the build stops at a "System file" that is neither taken nor
    `stock`. **A hole that does matter** is still brought in: `take` lines for both packages instead of
    the `skip` and `stock` lines, then `tests/ubuntu-libs.sh` and `update.sh` cases 90-99. Every updater
    from v0.10.0 on replaces them, with the library check above.
  - **Why this OpenSSH** (2026-12-29): the card's build (0.4) lacks the fix for CVE-2024-6387 (high, 8.1):
    code as root over the network, before any login. Next, CVE-2023-48795 (medium: weakens the
    encryption of a session). OpenSSL's worst (high: CVE-2026-45447, CVE-2026-84782) are in signed mail and
    DTLS, which nothing on the mixer uses [guess]. Also left as they are: every other package with newer
    versions (curl, GnuTLS, wpa_supplicant, NetworkManager).
  - **Any mix of old and new works** [PC test, qemu: `tests/ubuntu-libs.sh`]: the programs that load
    OpenSSL start with the card's OpenSSL and OpenSSH's files old or new, and a login and a file copy go
    through with client, server and `sftp-server` each old or new. With OpenSSL taken in it also
    tries the mixes of `libcrypto` and `libssl` (all 8 good with 3.0.2-0ubuntu1.31). Run it after every
    change of the pins. Who loads OpenSSL: [system.md](system.md).
  - **The check** (`ubuntu-check.sh`, first step of the PC's release build): reads Ubuntu's index of
    22.04 (signature checked with Ubuntu's archive key), lists each package with both versions, and stops the
    build when there is a newer one, until it is taken in (`take`) or left out with a reason (`skip`,
    for that one version) in `ubuntu-packages.txt`. A package that stays as on the card is checked the
    same way: a version newer than the skipped one stops the build until somebody has looked at it, and
    `stock` files whose package has neither line stop it too. It also stops when it cannot read or
    trust the index, or when the index is over 30 days old (its signed `Date`; from 1 June 2027 only a
    note). It and `ubuntu.sh` download over https only.
  - **After 31 May 2027** Ubuntu's free fixes for 22.04 end. Decided by the maintainer: the last free
    OpenSSH stays, and nothing comes from Ubuntu Pro. The check says from that day that "newest" means
    nothing for later holes.
- **Changing a guard** (#411): `GUARDS_ALSO` is a second complete list (the same 8 files, same order)
  that an updater takes wherever it takes `GUARDS`: on the card, in a package, as its next copy's
  own; never a mix. It is empty, so today only `GUARDS` counts. To change a guard: release N ships
  the old guards with the coming list in `GUARDS_ALSO` (every released updater takes that: its `GUARDS`
  stays), release N+1 the new guards with the lists swapped (so its put-back and Go Back know the old
  ones). The list comes only in the updater of a signed update. A card that skipped N refuses N+1
  ("needs a full install"), so N must be out for long, or a card must be told to take N first.
  **Before the list is ever filled**: the guards are placed one by one, so a power cut can leave old and
  new ones next to each other, and `dlzmod-update.service` has `Requires=dlzmod-emmc-ro.service`: a mix in
  which that unit fails keeps the updater from starting, so nothing puts it right and the eMMC lock is
  gone. So every mix of the old and the new files must work, tried one by one, or only one guard changes
  per update. The next copy's `GUARDS_ALSO` itself is not checked: it is the signer's
  [static, PC test: the checks and lists, not a whole update].
- **The new updater copy** must keep the installed one's `GUARDS` list exactly (or have its
  `GUARDS_ALSO`) and contain its gates
  (signature check, the sandbox's uid, capability drop, user namespaces off, read-only remount, eMMC check, the refusal
  of rehearsal settings on the card, allowlist, key check). A text check: it catches a mistake, not a
  hostile signer. The strings are looked for outside the new copy's own gate block (that block lists
  them all, so before #93 a check dropped from the code was still found there; v0.1.0 cards check
  the update that brings this with their old copy), and a
  copy without that block is refused [static; tests/update-checks.sh, also with the card's mawk].
- **`boot.scr`**: the card keeps Armbian's stock `boot.scr`, and an update cannot place, change or
  remove anything under `boot/` (nothing there is on the allowlist: `boot.scr`, `armbianEnv.txt`,
  the kernel, initrd, DTBs and overlays it loads): a new `boot.scr` comes only as the updater's own
  fixed text (next bullet, #221), or with a full install, where the installer is reviewed as a boot
  route. U-Boot runs `boot.scr` before any guard, and a text
  check of a script cannot find every way it could write the eMMC or the PMIC (U-Boot's `mmc`,
  `i2c`, `mw`, `fatwrite`, ...), so the updater no longer places it at all. Like the other checks
  this stops a mistake, not a hostile signer: a signed root script could still rewrite `/boot` after
  the start (the signature is the trust boundary). It holds from the second update on: the update
  that brings this updater is still checked by the card's older one (whose list allowed
  `boot.scr`; no package changes it). Later boot logic (a boot flag, a boot counter) comes as the
  updater's fixed text (next bullet). The snapshot still
  covers `boot/boot.scr`, so a try that an older updater cut off is put back whole.
- **The card's start-up script by fixed text** (#221, decided 2026-11-11 instead of widening the
  allowlist, so #56's script comes in one release): the updater carries the one `boot.cmd` text the
  card's `boot.scr` may become (`BOOT_CMD`, the same as `sd-system/boot.cmd`), the sha256 of its
  image (`BOOT_SUM`) and the scripts it may replace (`BOOT_KNOWN`: stock
  `19ddc05a…` [static: XS dump, build 1731; the full-size's: open-questions.md], then every text an
  earlier updater placed). At a start without an update file (as the #140/#141 drop-ins: not while a
  cut-off try waits, not with the eMMC writable) it makes the image itself (`boot_image`: python3,
  `mkimage -A arm -O linux -T script -C none` with time 0; the dump's `boot.cmd` made this way is its
  `boot.scr` byte for byte, apart from the time stamp and so the header CRC [static: dump; rehearsal
  case 77]), writes it next to `boot.scr`, checks its sum and renames it over (ext4: the old script
  or the new one, never half). The script it replaces stays as a hard link, the stock one for good
  as `boot.scr.dlzmod-stock` (for a card put back by hand), the last one as `boot.scr.dlzmod-prev`:
  U-Boot reads ext4 without replaying the journal [guess: U-Boot's ext4 reader], so a power cut
  before the final `sync` has written the new directory block in place leaves U-Boot the old entry,
  which with its inode kept still reads the old script whole. A cut between the directory block and
  the inode block gives a script whose CRC U-Boot refuses ("SCRIPT FAILED: continuing"):
  `bootcmd_mmc_auto` then runs the eMMC's stock `boot.scr`, which boots the booted device
  (`devnum ${mmc_bootdev}`), so the card's own kernel starts and replays the journal [static: the
  dump's U-Boot environment and `boot.cmd`; device review of #266]. The text is checked for U-Boot
  commands that write the eMMC or hardware (`bootscr-check.sh`: `mmc write/erase/...`, `mmc dev 1`,
  `gpt`, `ums`, `fuse`, `mw`, `i2c`, a write to mmc 1): a mistake, not a hostile signer. A stock
  script put back by hand is replaced again at the next start (it is in `BOOT_KNOWN`) once a text
  ships. A script it does not know is left as it is and reported once (`boot-left` in the
  state folder). A normal start costs one sha256 of the 4 KiB file. It applies from the start after.
  No package can still place `boot/`: the text is the updater's own, so a new script comes with a new
  updater (a normal drop-in: its copy is placed last, the script at the start after). A fresh card
  gets it the same way, at its first start. `mkpackage.sh` and `update-checks.sh` check the three
  against `boot.cmd` (`install/release/bootscr-check.sh`). `BOOT_CMD` is empty: nothing is placed
  [static, PC rehearsal: `tests/update.sh` case 77, both models]; #56 turned out not to need a
  script (next bullet), so it waits for #19 or later boot logic. A drop-in never brings an older
  updater (an older version is refused), so an updater never meets a newer one's script; going back
  (next bullet) puts back `boot/boot.scr` from the snapshot with the rest, so the older updater finds
  the script it knows.
- **Going back to the version before the last update** (#56, v0.6.0; decided 2026-11-11 instead of
  the full route under "Not built yet"): step 3's snapshot (`previous.tar`/`previous.list`) holds
  every file an update may change (`SNAP_GLOBS`: the app, the server, the units and drop-ins, the
  version files, this updater, `boot/boot.scr`), and a drop-in can change nothing else, so putting
  it back undoes the update whole, without a start-up script or an installer. It stays after an
  install until the next update's snapshot. `go_back` in the updater, at a start before it looks at
  update files (not while a cut-off try waits, not with the eMMC writable), with `restore
  keep-settings` (since v0.9.1 every put-back keeps the settings: the mixer may have run since a try
  whose put-back failed at first): file by file and atomically as a failed try's put-back, the mixer's settings
  (`srv/srv_data.json`, its whole live state and the PIN) left as they are now, and the updater's
  own files last and only when everything else went back, so a cut or failed Go Back leaves this
  copy, which goes on at the next start (3 starts, then "RESTORE INCOMPLETE" as a failed put-back).
  Once every file is back, the older updater is back too and knows none of the markers, so they go
  then; this updater's guard check runs after it as a warning in the report only (the files are
  the snapshot's, byte for byte, and no retry could change them). A damaged count in `confirm` or
  `revert-tries` starts again at 0. Install is refused while Go Back is chosen (Go Back runs first
  and would drop the approval). Order in `restore`: the other files, then what the update added is
  removed (never `srv_data.json` with keep-settings), then this script's own files, so an older copy
  never has to finish a put-back. An automatic one whose put-back fails goes on as a Go Back
  (`revert` with the record on its second line): the screen may load on the half-put-back card and
  take `confirm` away. The first update installed by an updater from before #56 writes no `confirm`
  (that update has no automatic way back; Go Back is offered from the start after it). Device review
  (2026-11-11, accepted): Go Back to a snapshot from an updater whose `SNAP_GLOBS` were narrower would
  delete the files only the wider list has (v0.1/v0.2 lacked the audio graphs; unreachable, below
  v0.3.0 only a full install updates; widening `SNAP_GLOBS` later must check this: why `SYSTEM_FILES` is
  a list of its own); a cut between the
  renames of `previous.list` and `previous.tar` leaves a mismatched pair (an approved update then
  takes a new snapshot at that start); `restore` puts `boot/boot.scr` back with a plain rename,
  without `place_bootscr`'s kept copy: check before the first `BOOT_CMD` text ships.
  The snapshot's settings are kept aside as `previous-settings.json` (root only, 600; not on DLZDATA:
  the PIN); the snapshot itself is removed, so there is one step back, not a history. The state
  files: `revertable` ("<sha256 of previous.tar> <installed label in it>", or `-` when going back
  would not change the version; written by an install, or once at a start for a snapshot an updater
  from before #56 took; removed with every new snapshot), `revert` (that sha256: **Go Back** on
  the Modded tab, the mixer's own screen only, refused while an approved update waits; **Don't Go
  Back** takes it away; a sum that is not the snapshot's is refused at the start), `confirm` ("<the
  installed file's record> <n>": an install writes it with 0, the server mod removes it when the
  mixer's own screen loads (GUI_LOADED); each start without that counts one, and the third start
  without it goes back by itself and writes the record to `failed`, so the screen shows "not
  installed" with the report, and the same file is not installed again). The older version then
  shows its own "Updated to" popup (manual Go Back). Limits: the automatic way back needs the new
  updater and its count to run at all (a package whose updater cannot run cannot go back by
  itself: remove the card, reinstall); two starts that hang at Mackie's loading screen for another
  reason (#81) count too, and so do two starts switched off before the screen came (the update is then
  undone and its file refused, the report says why; accepted: rare, and a safe way to be wrong); the
  next update's snapshot replaces this one, also when that update fails, so after a failed update
  Go Back offers only the version that was running. **Settings keys**: because going back keeps the settings, a version may
  add keys to `srv_data.json` but never change what an existing key means; the older version's
  server loads the file over its own defaults and ignores keys it does not know [static:
  `node-backend.md`, "State persistence"; the mod only adds missing keys, `set_mod_defaults`]
  [static, PC rehearsal: `tests/update.sh` cases 78-80, both models]. A stock key a newer version
  lets the screen set where the older one cannot: the pads' `s.mute` (#276, v0.6.0). Going back to
  a version whose app has no `DLZMOD_padsMute` unmutes pads muted since the update (`pads_unmute`,
  #284; not when `previous-settings.json` has them muted too, as the older version's own pad action
  can; only the `s.mute` line of `srv_data.json` changed, atomically, owner and mode kept; the older
  version can unmute them only with a pad set to the mute action) [static, PC rehearsal: case 81].
  Snapshots saved since keep their `s.mute`: loading one on the older version can mute the pads
  again (accepted: loading another snapshot, or the pad action, unmutes them).
  Accepted as it is: several headphones with Send to USB on (v0.6.0 gives each its own USB pair)
  are mixed onto USB 3/4 by an older version, as stock does, and its screen can switch them off.
- **No full install, v1.0.0 included** (v0.3.0 was the last; how v1.0.0 comes as an update:
  [v1.0.md](v1.0.md)): the boot logic
  of #56 and #19 comes as above, at the highest device-review tier; a bad card `boot.scr` costs a
  reflash of the card, never the mixer, which starts stock without it. DLZDATA stays FAT32: exFAT would change
  the card layout. The rest of the roadmap fits drop-ins (allowlist gaps in two steps; exFAT,
  watchdog, CPU governors and the USB mass-storage gadget are modules or built into the stock
  kernel, no `/boot` change) [static, kernel config of the dump; #56 "Technical notes"].
- **Rehearsal settings** (`DLZMOD_ROOT`, `DLZMOD_DATA`, `DLZMOD_CHECK_ONLY`) skip the eMMC-lock
  check: the updater refuses them first thing when `/` is on an SD card (the mixer's own system),
  exit 2, nothing done [device: all three set by hand over SSH]. Where the root disk cannot be determined (a rehearsal chroot without `/sys`, a PC) it
  lets them through: the rehearsals need that, and on the mixer the same lookup already finds the
  card for the live path; the eMMC lock itself is a separate guard that runs first.
- **What the eMMC lock is** [static, kernel 5.10 sources]: read-only blocks `write()` on the device
  node and read-write mounts, which is what a bug in our code or Mackie's would do; root can undo it
  (`blockdev --setrw`), and discard/zero-out ioctls and raw MMC commands may not check it. It protects
  against accidents, together with the patched `server.js` refusing Format SD and firmware updates.

Accepted: the signature as the trust boundary; the text-only check of a new updater; a hard kill
during the sandbox leaves user namespaces off until the next start (nothing on the mixer uses them);
transient lack of space while unpacking counts as a failure (`/tmp` is ~500 MiB, a package at most
64 MiB); no lock against two updaters at once (only a manual restart could do that).

## Versions and channels

How the drop-in compares [static]: only `VERSION` counts (`sort -V` against the card's version); the
build (`dev-<commit>`) is never compared. Newer and equal install, older is refused.

- **Equal stays allowed**, so an older build of the same version can go back on (bisecting a
  regression); there is no build counter.
- **`VERSION` is bumped in `develop` right after a release**, as its own small PR (`docs/vX.Y.Z-bump`),
  before any other change of the new cycle: dev builds then read "v0.2.0 dev-…" on the way to 0.2.0,
  never the released number on different code, and every branch builds the same version. A feature
  or fix branch never bumps: with the bump on one unmerged branch, the dev card took that branch's
  builds and refused every other branch's as older (seen in the v0.2.0 cycle). Bumping again before the
  release (0.1.1 → 0.2.0) is fine, also as its own PR into `develop`.
- **No `-rc` suffix**: `sort -V` ranks `v0.2.0-rc1` above `v0.2.0`, so the release would be refused as
  older. `VERSION_RE` (`modversion.py`) blocks it.
- **A release candidate is the `RELEASE=1` build itself.** Its test: a fresh install from the
  installer image, and an update from the **previous public release** (a card running it, the RC as
  drop-in: the jump users make, judged by the old release's updater). Passed: those exact files are
  published. Failed: fix, rebuild under the same version, test again.
- **`package.env`** keys are read by name, and unknown keys are ignored, so later versions can add
  fields without older updaters refusing them. Never rename or drop a key. `MODEL=XS` stays for
  updaters from before the full-size support; newer ones read `MODELS`.
- **`CHANNEL=release|dev`**: release cards trust only the release keys (and so refuse dev builds,
  also strangers' "dev builds"); cards built for development trust the dev key too. The trusted set
  is fixed at install time: a switch that adds a key later would be a road to root.

## Signing keys

Why: not to stop forks (anyone may build their own and install it with their own installer image, a
deliberate act with screens and an accept button), but because a drop-in runs as root at the next
start (since #65 only after Install on the screen, but the person tapping it sees a version, not the
code), and root can undo the eMMC lock. The signature is the only thing between a file on
DLZDATA (a fake download, a card in someone else's reader, later the online update) and the mixer's
internal storage.

- **ed25519 with OpenSSL** on both sides: the mixer's own `openssl` 3.0.2 verifies (`pkeyutl -verify
  -rawin`) [device]; no new tool on the card. The signature covers the whole tar.
- **Three key pairs**, made with `install/release/mkkeys.sh` (never overwrites; refuses a folder inside
  the repo): `release`, `release2` (the spare, kept offline: if `release.pem` is lost, packages
  signed with the spare still reach every card) and `dev`. The release keys are AES-256
  encrypted; the dev key is plain, for the quick test loop.
- **Public keys** in `install/keys/` (committed, LF). `card-core.sh` (`install_update_keys`) puts them
  in `/usr/local/share/dlzmod-keys/`: release cards get `release.pub` + `release2.pub`, dev-channel
  cards `dev.pub` too.
- **Your own dev key**: `mkkeys.sh <folder> dev` writes `dev.pem` and `dev.pub` into that folder, not
  into the repo. With `DLZMOD_SIGNING_KEYS=<folder>`, `mkpackage.sh` (dev channel) and `build-sd.sh`
  put that `dev.pub` on the cards instead of `install/keys/dev.pub`, after checking it is a public key
  and belongs to the `dev.pem` next to it; a release package always carries `install/keys/dev.pub`
  (rebuildable from its commit; release cards do not install it). The installer takes the dev key
  only from its package. A card keeps its keys for life: one built with another dev key needs a new
  install before it takes your signed builds. The channel is never a default: the package's `CHANNEL` (installer), else
  `DLZMOD_CHANNEL=dev` (set by `build-sd.sh`), else the build refuses before anything is written.
  The updater tries `release`, `release2`, `dev`; `release2` counts as the release channel.
- **Private keys** live outside the repo, in the folder `DLZMOD_SIGNING_KEYS` points to. Losing every
  copy of both release keys means no installed card takes an update again (only a fresh install).
  The passphrase is the second lock: keep it apart from the key file.
- **Withdrawing a leaked key** (#63, cards installed with v0.3.0 or later): add its name to
  `install/keys/withdrawn` (`release` or `dev`, one per line; never `release2`) and release with the
  spare key (`RELEASE_KEY=release2`). Every package from then on carries `WITHDRAWN=<names>`:
  - the updater, after the signature and contents checks and before the checks that can refuse the
    package, adds a name to the card's list `/var/lib/dlzmod-update/withdrawn` only for a package
    signed with `release2` (a leaked `release` key cannot withdraw the spare), without waiting for
    Install; from another key's package the name is ignored ("not withdrawn, only the spare release
    key can withdraw a key"), so later release and dev builds carrying the list still install. It
    sticks even when that package is refused later on; the report names a key withdrawn before;
  - a key on the list verifies nothing: "signed with the release key, which was withdrawn on this card";
    a list that cannot be read counts as withdrawing every key;
  - the list only grows: the updater never removes a line, an update's steps cannot write it (not on
    the allowlist, and a removal in the stage is never carried over), and the snapshot never holds it,
    so a put-back cannot bring a key back; a new updater copy must keep the check (its gate strings);
  - the installer (`install_update_keys`) leaves the package's withdrawn keys out and writes the list;
    `build-sd.sh` (no package) reads `install/keys/withdrawn` instead. A full install always makes a
    new card (a fresh copy of the eMMC), so its list is the package's, whatever the card held before;
  - withdrawing `dev` names the channel: it also stops a developer's own dev key (`mkpackage.sh`
    refuses to sign with it, cards leave it out), so the dev card needs a new dev key and a reinstall.

  Accepted: no update adds a key, so after a withdrawal `release2` is the only release key, with no
  new spare until a full install with new keys; an installer image from before the leak still
  trusts the leaked key; a card that does not take the withdrawal update keeps trusting it (whoever
  holds the key can reach it first, and can then replace the updater); the withdrawal package is
  stopped like any other by a second update file in the folder (a failed unpack for lack of room
  in `/tmp` is a `later` since #346: refused for good only at the 3rd start in a row);
  nothing checks that `install/keys/withdrawn`
  never shrinks. Cards from v0.2.0 and older trust their keys for life.
- `mkpackage.sh` signs dev builds with the dev key and `RELEASE=1` with the release key
  (`RELEASE_KEY=release2` for the spare), asks an encrypted key's passphrase once (or reads
  `DLZMOD_SIGNING_PASS`, passed only to the two openssl calls), and checks the private key against
  the public key the package's cards will trust first. **A tree with uncommitted changes or new
  files in `install/` or `VERSION` is never signed** (`+dirty`: tar only, for PC rehearsals);
  `RELEASE=1` refuses untracked files too. `UNSIGNED=1` builds a clean tree without a key: the
  same tar as the signed build (ed25519 is deterministic: the same tar and key give the same
  signature), which is how the PC checks GitHub's build.
- **On GitHub (#158**, "Built where"): the tag's workflow writes the key from the secret
  `DLZMOD_RELEASE_KEY` of the environment `release` into a temporary folder for
  `DLZMOD_SIGNING_KEYS` and passes the passphrase as the second secret, `DLZMOD_SIGNING_PASS`. An
  Actions secret cannot be read back, so it is not a backup: the offline copies of `release.pem`
  stay the backup.

Accepted: an older signed build of the same version installs again (equal stays allowed); a large
refused file is copied and hashed at every start until it is removed (a few seconds).

## Check for Updates (#55)

The mixer finds and downloads a new release itself; installing stays the drop-in update's (the
Install question on the mixer's screen, then Restart Now or the switch: #65, #207, #457)
[static; unit tests, the sandbox (a real check against GitHub from the PC)]:

- **What leaves the mixer**: only GitHub's API request for the latest release
  (`/repos/Oulsen/DLZ-Creator-Modded/releases/latest`: never a draft, a pre-release or `main`; no
  pre-release opt-in yet), and the two files of a release when someone downloads it. No device ID,
  serial or usage data; the User-Agent is the project's name (GitHub's API requires one). HTTPS
  only, to GitHub's own hosts only, also after redirects (`DLZMOD_relHosts`: `api.github.com`,
  `github.com`, `release-assets.githubusercontent.com`, `objects.githubusercontent.com`); node's
  own HTTPS (`DLZMOD_relGet`), not `curl`.
- **Newer only**: offered when the release's `vX.Y.Z` is above the card's (`installed`, else
  `version`; `DLZMOD_relCmp` by number), or the same version while the card runs a dev build of it.
  Older or the same: "Up to date". A release whose `dlzmod-vX.Y.Z.tar` and `.tar.sig` are missing
  (only the installer image), or not at the release's own download address, or not 64 bytes /
  at most 64 MiB: "needs a full install", never downloaded. Downgrades stay a choice of the owner (an
  old package is still validly signed): the check never offers one. A card without `installed` and
  `version` gets an error ("does not say which mod version it has"), never "Up to date".
- **By itself** (`DLZMOD_releaseWatch`, `DLZMOD_releaseTick`, once a minute): 5 minutes after the
  clock first came from the internet this start (`DLZMOD_clockSource`: a TLS check needs a right
  clock), then every 6 hours (1 hour after a failed check); not while recording, uploading,
  downloading or checking, and not once a download is on the card ("done": it waits for Install and
  the switch, and is not offered again). Off with "Automatic Update Check" on the Modded tab
  (`dlzmod.updateAuto`, on by default); Check for Updates still works then. The result is kept in
  the server's memory only: nothing of a check is written to the card.
- **On the screen** (the mixer's own only): a small red dot on the cogwheel (a patch on Mackie's
  Settings button, `DLZMOD_dot`) and on Settings' Modded tab while a new
  version is out that this tab has not shown yet (`dlzmod.updateSeen`, a hub key: it survives a
  restart). Opening the Modded tab clears it until the next version. Never a popup by itself.
- **Modded tab**: the Updates card says what the check found; its large button is Check for Updates, then
  Download Update once a newer version is found, then Install Update ([mod.md](mod.md), "The next step").
  Without a way out
  (no default route in `/proc/net/route`, `DLZMOD_relOnline`; sent as `online` with the state, and
  to the screen within 5 s when it differs from what the screen was last told, `DLZMOD_relNetTick`) Check is greyed out or gives its place to
  the USB drive or the upload, and the status says "The mixer has no internet connection" [static, sandbox]. A check or download
  this page asked for shows Mackie's spinner popup ("Checking for updates…", "Downloading vX.Y.Z…";
  `DLZMOD_relBusy`, closed by the answer, or after 60 s / 10 min without one: "No answer from the
  mixer"). It answers with Download's question (the installed and
  the new version, the size, and the release notes, scrolled there; Download, Later),
  or a popup ("Up to date" with the latest release, "There is no release on GitHub yet", no answer,
  GitHub asks to wait, needs a full install); on the mixer's screen a finished download goes on to
  the Install question (#207). [static, sandbox] The release notes are plain text (`DLZMOD_relText`: headings and
  list items kept, links as their text, emphasis, code marks, images and HTML left out; at most
  20000 characters) that scrolls ([mod.md](mod.md), "Scrolling text"). On the mixer the
  lines are cut by length (`DLZMOD_wrap`, 10 px a character), as Mackie's own popups do there
  (`Util.wrapText` with `$ENV.isNode`): glesgui's `measureText` gives no usable width, and measuring
  put one word on each line [device, #224's drop-in; the sandbox's browser measures fine].
- **Download** (`DLZMOD_relDownload`): the release is fetched again (the addresses never come from
  a client), the signature (exactly 64 bytes) and then the package (its `Content-Length` must be
  the size the release lists) go through the upload's write path (`DLZMOD_uploadRun`: temp files,
  sync, renames, read-only again; the same refusals: recording, an upload running, an unfinished
  update, no SD card), then `DLZMOD_uploadAsk` writes `pending` and the screen asks Install (state
  "done"). While it runs the state stays "downloading", also after its own re-check of the release:
  a second Download or a Check meanwhile only gets that state. A cut or failed download keeps nothing,
  and both responses are closed. The updater's checks (signature, version) decide at the start
  after Install, as for every update.
- **Who**: the mixer's own screen and paired devices (as the upload); others get a refusal. Install
  stays the mixer's own screen's.

## From a USB drive (#220)

For a mixer without a network or a paired computer [static; unit tests, sandbox; not yet on the
mixer]:

- **Modded tab** (the mixer's own screen only; a browser has Upload Update): From USB Drive under
  the large button, or as the large one with a drive in and no network; hidden while an update waits for Install. With a FAT32 or exFAT stick in (hub key
  `usb` 1) it sends `DLZMOD_RELEASE {op: "usb"}` and shows the spinner ("Copying the update from the
  USB drive…"); the state is "copying", then "done" (the screen gets the Install question, #207) or
  "error" with a popup. Without one (`usb` 0, or 2: another format) the button is greyed out; a line
  under the buttons says what it needs (`DLZMOD_usbHint`): a USB drive with the update on it, or
  with an unreadable stick the two formats; nothing once a usable stick is in. It names no Wi-Fi stick: the XS's one USB port
  ([hardware.md](hardware.md)) is just a USB port, and a mixer on Ethernet needs no Wi-Fi stick.
  [device, 2026-11-02, dev-cffbde8: the copy from a FAT32 stick on the XS went in and the screen
  asked Install; a stick without the `.sig`: "No mod update", nothing copied; e53e6d7 installed from
  the stick; the Wi-Fi stick back in: `wlan0` got its default route again by itself]
- **Server** (`DLZMOD_relUsb`; the stick's mount point from `ce("usb")`, passed in by the
  `DLZMOD_releaseWatch` patch): the stick must be a FAT medium in `/proc/mounts` (stock mounts it
  read-only, `ro,noatime,flush`; the copy never remounts it) and not the card itself. It looks in
  the stick's `dlzmod-update/` and its top folder for exactly one `dlzmod-*.tar` (the drop-in's name
  rule, `DLZMOD_uploadName`) with a 64-byte `.sig`, both plain files (`lstat`: no links), the
  package not empty and at most 64 MiB (the same name in both folders counts once, the one in
  `dlzmod-update/`). None, or two different ones: a refusal with a text, nothing copied. The same
  refusals as a download (recording, an upload or download running, an unfinished update, no SD
  card); while a check or download runs only this screen hears why, and that state stays. The copy is
  the download's: signature and package as one stream into `DLZMOD_uploadRun` (`DLZMOD_sigThen`: its
  error caught, so a copy that stops early cannot end the server)
  (temp files, sync, renames, the card read-only again), then `DLZMOD_uploadAsk`. The updater's own
  checks (signature, version) decide at the start after Install, as for every update.
- **Stock and USB sticks** [static: server.js of build 1731]: when a FAT stick comes in, server.js
  finishes `*wav.unfinished` recordings on it, reloads sample pads from it, and searches it for
  `*.upd` (any name with that ending, not only `evolveupdate`) to offer as a firmware update; a track
  ending in `.upd` chosen on the Media page goes the same way. Both end in `ca()`, which the mod
  replaces with a log line (patch.py "firmware: never offer an update file"); `FIRMWARE_UPDATE` and
  `upgraderun` are refused as well. The mod's files never end in `.upd`. No udev rule, automounter or
  Mackie updater acts on a stick by itself.

## Not built yet

- **Full update** (no issue yet; going back for drop-ins is built, #56, "Going back to the version
  before the last update" above), for what the drop-in cannot do (boot visuals, card layout), and a
  way back that does not need the mod's updater to run:
  "Install" on the Modded tab sets a one-shot flag on DLZDATA and restarts; the card's `boot.scr` (the
  updater's fixed text, #221: "The sandbox and the trust boundary") sees it and boots the installer path (Mackie's kernel from the eMMC + the package's initramfs) in update
  mode: rebuild the system partition from the eMMC, carry over the state (`srv_data.json`, presets,
  NDI config, Wi-Fi, SSH keys, mod settings), leave DLZDATA untouched. Undo: the previous package
  stays in `dlzmod-update/previous/`; "Revert" rebuilds with it; `boot.scr` counts start attempts on
  DLZDATA and after two failed ones starts update mode with the previous package. Needs Mackie's
  U-Boot features that are only [static] (`fatwrite`, `setexpr`, `fdt`) and an installer booted by
  Mackie's U-Boot (so far only Debian's U-Boot boots it): highest device-review tier.
