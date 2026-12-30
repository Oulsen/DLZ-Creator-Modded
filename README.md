# <img src="docs/images/brand/modded.png" alt="MODDED" height="64" align="middle"> DLZ Creator Modded

An unofficial mod for the Mackie DLZ Creator and DLZ Creator XS. It runs from a microSD card in the
mixer: the mixer's own software stays as it is, and without the card the mixer starts normally.

> [!WARNING]
> Beta, at your own risk, not supported by Mackie, and it could void your mixer's warranty. Read
> [Is it safe?](#is-it-safe) and [DISCLAIMER.md](DISCLAIMER.md) first.

- **Control the mixer from your phone, tablet or laptop**, in a web browser: scan a code to pair, or
  enter a PIN
- **Its own names:** open it at `http://studio-a.local` on your network, and give it your own
  Bluetooth name
- **Better meters:** before or after the fader, with colour zones and a dB scale, and the sound
  behind the EQ curve
- **Routing your way:** any stereo source on any stereo channel, any channel on any knob or fader,
  every headphone mix to the computer
- **Recordings that never overwrite each other**, on the SD card, to download over the network, a recording
  split into 2 GB pieces also as one file
- **Safe updates** from the mixer's own screen, with Go Back to the version before

Questions or stuck? Ask on [Discord](https://discord.gg/Qa2fjzVbGp) or in the
[issues](https://github.com/Oulsen/DLZ-Creator-Modded/issues).

## Install

You need the mixer, a microSD card and a card reader. Download the installer image from the
[latest release](https://github.com/Oulsen/DLZ-Creator-Modded/releases/latest), write it to the
card, put it in the mixer and follow the screen.

> [!TIP]
> Step by step, with pictures of every screen: **[docs/INSTALL.md](docs/INSTALL.md)**. The card
> needs 16 GB at least, 64 GB or more is best: [SD cards](#sd-cards).

## Help and contact

- **Chat, questions, contact:** [Discord](https://discord.gg/Qa2fjzVbGp)
- **Bugs, feature requests and help with an install:** [GitHub issues](https://github.com/Oulsen/DLZ-Creator-Modded/issues)
- **A security hole:** privately, not in an issue: [SECURITY.md](SECURITY.md)
- **Enjoying it?** [Buy me a cold one](https://github.com/sponsors/Oulsen), any amount helps

## Which mixers

| Mixer | Firmware (Settings → About) | Status |
|---|---|---|
| DLZ Creator XS | 1.2.0, build 1731 | Supported, tested |
| DLZ Creator (full-size) | 1.2.0, build 1731 | Supported: owners run it and report channel sources and updates working; my test mixer is an XS |
| Either model | another build, such as 1794 | Not supported: the installer can save a backup so I can add it |

## What the mod does

> [!TIP]
> How each part works, with pictures of the screen: **[the manual](docs/manual/README.md)**.

The mod's own settings are tabs in Settings, next to Mackie's, with a yellow mark: **Display**,
**Network / Time**, **Knobs** or **Faders**, and **Modded** with the updates, the settings file, SSH, the logs
and the installer's backup. The brackets below say where. Most start as stock: turn on what you want; the
few that are on from the start say so.
A paired browser shows the same pages; what only the mixer's own screen can do is grey there.
After a fresh install the screen asks once for your time zone and offers **What the Mod Adds**, a short list of
what is new and where to find it; the list stays available: **Modded**, What's New, All
Features.

### Sound

- A limiter on the main out, a safety net against sudden loud peaks; off until switched on, ceiling
  (-1 dB to start) and release on the master's Limiter tab *(Channel, LR, Limiter; in Pro mode)*
- A noise gate on the main out, quiet between takes: Mackie's own gate, now also for the master
  *(Channel, LR, Gate; in Enhanced mode under Advanced Controls, not in Easy mode)*
- A robot voice for the smart pad effects: Robot (Small, Medium, Large) only shifted the pitch; now
  the voice also rings, metallic and still easy to understand, Small ringing highest
  *(Pads, a pad in FX mode, Voice FX, Robot)*

### Recording

- Recordings go to the SD card by default
- exFAT USB drives work too, not only FAT32: large ones usually come as exFAT
- Names that never repeat, numbered across SD card and USB: `REC_0003_otter`, optionally with the
  date and time when the clock was set this start *(Settings → Recording / Routing, Date & Time in Name)*
- The size, date and time of each recording in the list *(Media page)*
- A sample recorded onto a pad never replaces an older one
- The player shows a recording's own name, without `DLZ|Creator - ` in front
- Download recordings to your computer over the network, one that was split also as one file. Over 4 GB that
  is a WAV of the RF64 kind: if a program does not open it, download the pieces *(Media page, from a paired computer)*
- Set the date and time without internet: by hand, or from a paired computer or phone *(Network / Time)*

### Meters and screen

- Meters before the fader, after it, or both, with yellow and red zones and a dB scale *(Settings → Display)*
- Hide the header bar for more room; messages still show for a moment *(Settings → Display)*
- The sound of the channel behind its EQ curve (the Spectrum switch), and a fourth EQ band on every
  channel *(Channel, EQ; in Pro mode)*
- A high-contrast look, your own background and your own colour for the faders, meters and what is
  selected *(Settings → Display, Colors)*
- Sleep mode: screen and lights off while the sound keeps running, from a button, a pad, a paired
  phone or computer, or after a set time (never while recording); any button, knob, fader or tap
  wakes it, and so does Wake Up on the phone or computer. While it records asleep, the top knob next to
  the screen flashes red *(Settings → System, Sleep After / Sleep Now; Pads, a pad in Control mode, Sleep)*
- The Home, REC and AUTOMIX buttons dimmer, or off; they still light up while recording or AUTOMIX
  is on *(Settings → System)*
- The mod's own startup screens

### Channels

- Link two mics for a stereo recording, Mic 1+2 and on the full-size also Mic 3+4: the first mic's knob
  or fader sets the volume of both, mute and solo work on both; the panning stays yours to set. On
  the Overview a chain joins the two strips, and the second mic's level marks turn grey *(Channel,
  Setup, Link Mic; not in Easy mode)*
- Every stereo channel can play any of the 7 stereo sources: both line inputs, USB 1/2 and 3/4, the
  SD card / USB player, Bluetooth and NDI; mix-minus and the intercom follow the source *(Channel,
  Setup, Channel Source; not in Easy mode)*
- The pads channel can take one of those sources too, with or without the pads, with its own trim
  and mix-minus *(the pads channel, Setup; not in Easy mode)*
- A mute button for the pads channel, on the screen and on a knob or fader set to the pads *(Overview, tap the
  pads channel)*
- More icons to choose from for each channel: about twenty more in the icon picker, and **More** searches
  all of the mixer's about 1,850 icons by name, on the screen and in the browser. To see them, browse
  https://fontawesome.com/v5/search on a computer (version 5, style Regular; brand logos are not on the
  mixer) and type the name on the mixer *(channel, icon)*

### Knobs and faders

- Choose which channel or headphone mix each channel knob (XS) or fader (full-size) and each knob
  next to the screen controls; mute, solo and the Overview's strips follow. On the XS a channel
  without a knob gets a fader on the screen *(Settings → Knobs / Faders)*

### Headphones

- Choose per headphone whether it hears solo *(headphone page, Hear Solo; in Pro
  mode)*
- Every headphone mix to the computer at the same time, each on USB channels you choose: 3-4, 5-6, 7-8
  or 9-10. Without a choice headphone 1 is on 3-4 as stock, 2 on 5-6 (3-4 before), on the full-size 3 on
  7-8 and 4 on 9-10 *(headphone page, Send to USB; in Pro mode)*

### Pads

- Ducking your way: which mics trigger it, which channels get quieter, how much, from what level and
  how fast, or always on without a pad *(Pads, a pad in Control mode, Ducking)*
- The knobs next to the screen set a Fade pad's fade times *(Pads, a pad in Control mode, Fade)*
- Three more pad colours: white, deep blue and deep purple *(Pads, a pad, Color)*

### Network and remote control

- Wi-Fi from the mixer's screen, with a USB Wi-Fi stick *(Settings → Network / Time)*
- Control the mixer from a web browser on a computer, phone or tablet, paired by scanning a code or with
  a PIN: on a phone the whole screen fits (best held sideways), the knob panel shows on every page and every
  channel has a fader *(Settings → Network / Time)*
- See, name and forget each paired device, and choose which of them may pair another one from its own
  browser *(Network / Time, Web Browser, Paired Devices)*
- Control the mixer from OSC apps such as TouchOSC, QLab or Companion: faders, mute, solo, headphone
  levels, pads and recording, and the app follows what you change on the mixer. Off until you turn
  it on; only devices you allow on the mixer's screen *(Network / Time; [how](#control-with-osc))*
- Your own network name: "Studio A" opens at `http://studio-a.local` and shows by that name in the
  router *(Network / Time, Mixer Name)*
- Your own Bluetooth name, the one phones list (16 characters on the XS, 13 on the full-size; not
  tried on a full-size yet), from the next start *(Settings → Bluetooth / Disk, Rename)*
- SSH, for people who know Linux *(Modded, SSH)*

### Updates and safety

- Update without losing recordings or settings: copy the update to the card, send it from a paired
  computer, copy it from a USB drive, or let the mixer download it; one large button is always the
  next step *(Modded)*
- Looks for a new version every few hours and puts a dot on the cogwheel; only GitHub's
  latest-release request leaves the mixer, and it can be turned off *(Modded)*
- An update installs only after you tap Install on the mixer's screen, then **Restart Now** there (or
  switch the mixer off and on later); what changed is shown before the download and after the update
- Go Back to the version before the last update, settings kept; if the mixer does not reach its
  screen twice after an update, it goes back by itself *(Modded)*
- Security fixes for SSH come with the mod's updates; updating Ubuntu itself by hand, which
  could break the mixer, is switched off. A card that still has v0.9.1 or older gets these
  fixes one update later. An OpenSSH you installed yourself is replaced by the mod's at the next
  update, also when yours is newer
- Updates are signed and tried on a copy first: one that would not load is refused before anything
  changes, and a power cut or a hiccup during an update loses neither the update nor Go Back
- See the installer's backup of the internal storage and delete it once it is on a computer *(Modded, Logs and Backup)*
- Download the mixer's settings as one file and load them back, also onto a new card: every
  channel's settings with its name and icon, all presets and snapshots, the pads with their own sounds (up to
  230 MB), the mixer and Bluetooth names and the time zone; not the channel and main levels, the lock PIN,
  Wi-Fi, pairings or recordings.
  Loading asks on the mixer's screen and works right away *(a paired computer's Modded tab, Download Settings / Load Settings)*
- The same file without a computer: save it to the SD card or a USB drive and load it back on the
  mixer's own screen *(Modded, Save Settings / Load Settings)*
- A message on the mixer's screen when its SD card starts failing, also once after a start when the card
  had errors the time before; the mixer never restarts by itself for it
- Logs of the install and the last starts, for bug reports *(the `dlzmod-logs` folder on the card,
  or Modded, Logs and Backup: Save Logs on the mixer's own screen, Download Logs on a paired computer)*
- Diagnostic Logging, for a fault such as no sound after a start; it turns itself off after 7 days
  of use *(Modded, Logs and Backup)*

### Fixes for stock bugs

- Recording no longer crashes after take 9,999, and new recordings no longer overwrite old ones
- Nobody on the network, and no prepared SD card or USB drive, can change files on the mixer
- When a recording can't start (no card, a full or write-protected card, a format the mixer can't
  use), the screen now says why
- Nobody on the network can control the mixer without a PIN or a code from its screen (OSC apps use no PIN: [off until you turn it on](#control-with-osc))
- The SD card or USB drive no longer stays writable once it holds recordings (switching off could
  damage it)
- The mixer no longer gets stuck while starting
- A program of the mixer that crashes a few times in a row (the screen, for one) is tried again for about
  5 minutes; before, it stayed off after a second or two until you switched the mixer off and on. After a crash of the audio
  program itself the sound can still stay away until you do
- The mixer's screen says so when a part of it (the sound, the screen, the knobs or faders, the software) crashed and
  was started again, with a button to save the logs; while you record or the mixer is locked, only a line at the top until then
- Bluetooth stays on when one of the mixer's programs restarts
- The mixer's software no longer restarts by itself while it is very busy, and its settings are
  never left half-saved
- The clock no longer jumps back to November 2023 after every power-off. The mixer has no clock
  battery, so it is behind by the time it was off: online it corrects itself, otherwise set it by
  hand or from a paired device *(Network / Time)*
- Recording times are local time, with summer and winter time, not world time (UTC) *(Network / Time)*
- The touch screen keeps working when the clock is set back

### Control with OSC

An example with TouchOSC on a tablet in the same network:

1. On the mixer: Settings → Network / Time, turn on **Control With OSC**. **Settings** under it shows the
   address to send to.
2. In TouchOSC's connections, OSC: type UDP, host = that address, send port 8000, receive port 9000.
3. Give a fader the address `/ch/1/fader` and move it. The mixer shows the tablet there under **Devices**: tap it, then **Allow**.
4. If the app does not follow the mixer: tap the tablet there again, **Change Answer Port**, 9000.

| Address | Value |
|---|---|
| `/ch/1/fader`, `/pads/fader`, `/main/fader` | 0.0 to 1.0, the fader's position |
| `/ch/1/mute`, `/pads/mute`, `/main/mute` | 1 muted, 0 not |
| `/ch/1/solo`, `/pads/solo` | 1 or 0 |
| `/phones/1/level` | 0.0 to 1.0 |
| `/pad/1` to `/pad/6` | 1 pressed, 0 let go (the bank on the screen); comes back as 1 while it plays |
| `/pads/stop` | 1 stops all pads |
| `/record` | 1 starts or goes on, 0 stops (use a toggle button); comes back as 0, 1 or 2 (paused) |
| `/record/pause` | 1 pauses, 0 goes on |
| `/ch/1/name` | only from the mixer |
| `/refresh` | 1 sends everything again |

The number is the first one printed on the channel: 5/6 is `/ch/5`. On the XS that is 1, 2, 3, 5, 9
and 11, on the full-size 1, 2, 3, 4, 5, 7 and 9. While the System Lock is on the pads do nothing, the rest works.
OSC has no password, and another device on your network could pretend to be an allowed one: use it only
on a network you trust.

What changed in each version: [CHANGELOG.md](CHANGELOG.md). What is coming: [Roadmap](#roadmap).

## Is it safe?

**For the mixer itself: it is built so that the mod cannot damage it, and taking the card out
undoes it.** For your recordings and your setup: it is beta software, so expect bugs and keep
copies of what matters.

### What protects your mixer

- **The mixer's own software is never changed.** Its internal storage is locked read-only during
  the install and while the mod runs. The mod lives only on the card.
- **Card out, stock mixer.** Switch off, take the card out, switch on: the normal Mackie software
  starts, as before.
- **A power cut during the install is harmless.** The card only becomes startable in the very last
  step; until then the mixer ignores it and starts normally. Start the install again.
- **A card works only in the mixer it was made on.** In another mixer, or after a Mackie update of
  the mixer itself, it keeps the sound hardware off and says so on the screen.
- **Only known firmware.** The installer refuses any firmware other than 1.2.0 build 1731, and no
  firmware updates run from the card.

### What can still go wrong

- **Bugs.** It is made by one person and tested on one mixer (an XS). A feature can misbehave or a
  start can hang; switching off and on, or taking the card out, gets you back.
- **A fresh install, rarely.** Since v0.3.0 every version comes as an update that keeps your
  recordings and settings. Should a fresh install ever be the only clean way to bring a change, the
  release says so, and you copy your recordings off the card first.
- **Recordings.** An SD card can fail, and a bug can cost a take. Copy recordings you care about to
  a computer soon; don't use the mod as the only recorder for a show you cannot repeat.
- **The network.** The connection to the mixer is not encrypted. Other devices can only control the
  mixer once you allow it (Remote Control, off by default) and pair them with the code or PIN shown there.
  OSC apps need no PIN, only that you allow their device on the mixer's screen (also off by default). Only
  do this on networks you trust, not on an open café or venue Wi-Fi.
- **Warranty.** For problems with the mixer itself, take the card out before you contact Mackie.

> [!IMPORTANT]
> **Your part**
> - Copy the backup the installer saves (`dlzmod-backup` on the card) to your computer and keep it
>   private: it holds your settings, including the lock PIN.
> - Install Mackie firmware updates only with the card taken out (the mod refuses them anyway).

The full terms: [DISCLAIMER.md](DISCLAIMER.md).

## SD cards

The installer copies the mixer's software onto the card (about 7.7 GB); the rest of the card holds
your recordings. **Minimum 16 GB** (smaller cards are refused before anything is written), **32 GB
or more to work with recordings, 64 GB or more preferred**. The card's speed sets the install time
and how safely long multitrack recordings run.

The card's recordings part is read-only except while the mod records, renames or deletes, so
switching off is safe. A card that was switched off while writable (during a recording, or with the
stock software) can be marked "not properly unmounted": the mixer works with it as before. To clear
the mark, put it in a computer, **copy your recordings off first**, then let the computer scan and
fix the DLZDATA drive only. A repair can shorten a recording that was cut off.

> [!CAUTION]
> When the card is in your computer, Windows may offer to format a drive of it: **never click
> Format**. Part of the card is in a format Windows cannot read; that is normal, and formatting it
> destroys the mod.

### Known good cards

Cards that installed and ran the mod on a real mixer. Tested a card? Open an issue with the exact
name, size, install time (from `dlzmod-logs/install-N-vX.Y.Z.txt` on the card) and how it has done
since.

The mixer's switch on the back cuts the power without shutting down, so the card has to cope with a
power cut every time you switch off. I recommend a card made for constant writing, such as SanDisk
High Endurance or Max Endurance, or Samsung PRO Endurance. Cheap cards of unknown brands can fail
after a while, and the mixer then freezes or stops saving.

| Card | Size | Install time | Write speed during install | Notes |
|---|---|---|---|---|
| SanDisk Ultra microSDXC UHS-I, A1, U1, Class 10 | 128 GB | 9 min | about 13 MB/s | my daily card, recording works |
| Gigastone 4K UHD Video microSDXC, U3 | 64 GB | 9 min | about 11 MB/s | recording works; as my development card **read errors and an occasional freeze** now and then: not for live use |

Install times were measured with v0.1.0.

### Known good Wi-Fi sticks

USB Wi-Fi sticks that connected on a real mixer. Other sticks may work too. Tested a stick? Open an
issue with its exact name and version (on the box or the stick) and whether Wi-Fi connected.

| Wi-Fi stick | Notes |
|---|---|
| TP-Link Archer T3U (AC1300) | the mixer's stock software does not recognise it, the mod does |

## Roadmap

What is planned and being worked on: [the board](https://github.com/users/Oulsen/projects/2) (from
"to do" to "released"), the [milestones](https://github.com/Oulsen/DLZ-Creator-Modded/milestones)
(what goes into which version) and the [issues](https://github.com/Oulsen/DLZ-Creator-Modded/issues)
(the details, and new reports). Missing something? Open a feature request.

## For developers

How it works, the tools, building a card from source and the knowledge base:
**[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**; how to help: [CONTRIBUTING.md](CONTRIBUTING.md).

## Legal

The mod's own code, notes and artwork are licensed under the [GPL-3.0](LICENSE). Mackie's software is not
covered: it is not in this repo and not in the downloads. The pictures in the [manual](docs/manual/README.md) show
parts of the mixer's screen with the mod on it, only to explain the mod: what they show of Mackie's interface belongs to
its owner and is not covered by that license either.

The installer image carries two GPL-2.0 programs from Debian: U-Boot (`u-boot-sunxi`
2025.01-3+deb13u1, with its built-in defaults and device tree changed by
[`install/release/uboot-safe.py`](install/release/uboot-safe.py)) and busybox (`busybox-static`
1.37.0-6+b9). Their source code: Debian's source packages of exactly these versions,
[u-boot](https://snapshot.debian.org/package/u-boot/2025.01-3%2Bdeb13u1/) and
[busybox](https://snapshot.debian.org/package/busybox/1%3A1.37.0-6/). A finished mod card starts
with the mixer's own bootloader, copied from the mixer.

The installer image and the update files also carry newer files of Ubuntu 22.04's OpenSSH packages,
unchanged ([`install/release/ubuntu-packages.txt`](install/release/ubuntu-packages.txt) names the
versions). Their licences travel with them (`mod/ubuntu/copyright/`).

Dumps contain Mackie/LOUD Audio copyrighted software. Keep them private; only share your own
scripts and patches.
