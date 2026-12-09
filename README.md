# <img src="docs/images/brand/modded.png" alt="MODDED" height="64" align="middle"> DLZ Creator Modded

An unofficial mod for the Mackie DLZ Creator and DLZ Creator XS. It runs from a microSD card in the
mixer: the mixer's own software stays as it is, and without the card the mixer starts normally.
Alpha, at your own risk, not supported by Mackie, and it could void your mixer's warranty: read
[Is it safe?](#is-it-safe) and [DISCLAIMER.md](DISCLAIMER.md) first.

## Help and contact

- **Chat, questions, contact:** [Discord](https://discord.gg/Qa2fjzVbGp)
- **Bugs, feature requests and help with an install:** [GitHub issues](https://github.com/Oulsen/DLZ-Creator-Modded/issues)
- **A security hole:** privately, not in an issue: [SECURITY.md](SECURITY.md)
- **Enjoying it?** [Buy me a cold one](https://github.com/sponsors/Oulsen), any amount helps

Never post dumps, Mackie files, Wi-Fi passwords or keys, in any of these places.

## What the mod does

The mod's own settings are in Settings → **DLZ Creator Modded**, on the tabs named in brackets
below. Most start as stock: turn on what you want; the few that are on from the start say so.

### Sound

- A limiter on the main out, off until switched on, its ceiling at -1 dB: a safety net, so a sudden
  loud peak reaches the speakers less hard; ceiling and release on the master's own Limiter tab and
  its knobs (not tried on a full-size mixer yet) *(Channel, LR, Limiter)*
- A noise gate on the main out, which keeps it quiet between takes: Mackie's own gate, which the
  mixer had but did not offer for the master (not tried on a full-size mixer yet) *(Channel, LR, Gate)*
- A robot voice for the smart pad effects: the Robot choice (Small, Medium, Large) was in the menu
  but only shifted the pitch; now the voice also rings with a metallic, robot-like tone and stays
  easy to understand, Small ringing highest. On from the start: Robot always sounds like this, there
  is no switch back to the pitch-only sound (not tried on a full-size mixer yet) *(Pads, Smart pad
  effect, Voice FX, Robot)*

### Recording

- Recordings go to the SD card by default
- Names that never repeat, numbered across SD card and USB: `REC_0003_otter`
- A sample recorded onto a pad never replaces an older one
- Optionally the date and time in the name: `REC_0003_otter_2026-10-11_1430`, only when the clock
  was set this start (internet, by hand or a paired device) *(Settings → Recording / Routing,
  Date & Time in Name)*
- The player shows a recording's own name, without `DLZ|Creator - ` in front
- Download recordings to your computer over the network *(Media page, from a paired computer)*
- Set the date and time without internet: by hand, or from a paired computer, which also gives its
  time when it connects *(Time)*

### Meters and screen

- Meters that show the level before the fader, after it, or both *(Display)*
- Yellow and red zones and a dB scale on the meters *(Display)*
- Hide the header bar for more room; messages still show for a moment *(Display)*
- The sound of the channel behind its EQ curve, so you see which frequencies to cut or boost
  (not tried on a full-size mixer yet); off until you turn on the Spectrum switch on the EQ page *(Channel, EQ)*
- A fourth EQ band on every channel, moved by touch and the knobs like the other three *(Channel, EQ)*
- A high-contrast look, your own background and your own color for the faders, meters and what is
  selected *(Colors)*
- Sleep mode: the screen and the lights off while the sound keeps running (Home, REC and AUTOMIX
  keep a faint glow the mixer's hardware gives them; REC still blinks while recording), from a
  button, a pad or after a set time without a hand on the mixer (Off unless you choose one; never
  while recording); any button, pad, knob, fader or a tap on the screen wakes it, and a pad set to
  Sleep glows dimly to show where to press *(Settings → System, Sleep After / Sleep Now; Pads, a pad
  in Control mode, Sleep)*
- The Home, REC and AUTOMIX buttons dimmer, or off; while recording or AUTOMIX is on they light up
  as usual, so you always see it *(Settings → System, Home, REC, AUTOMIX Brightness)*
- The mod's own startup screens

### Channels

- Every stereo channel can play any of the 7 stereo sources: both line inputs, USB 1/2 and 3/4, the
  SD card / USB player, Bluetooth and NDI, picked from a list; mix-minus and the intercom follow the
  source, wherever it plays *(Channel, Setup, Channel Source)*
- The pads channel can take one of those sources too: mixed in with the pads, or on its own with
  Keep Pads off, with its own trim (also on the knob next to the screen) and mix-minus *(the pads
  channel, Setup)*
- A mute button for the pads channel, which has only a solo button on the mixer: on the screen while
  its strip is selected on the Overview, and on a knob or fader set to the pads; it stays muted after
  a restart

### Knobs and faders

- Choose which channel or headphone mix each channel knob (XS) or fader (full-size) and each knob
  next to the screen on the Overview controls, for example the Samples knob for the main mix; its
  mute and solo buttons and their lights go along, and the Overview's strips follow the knobs or
  faders. On the XS a channel without a knob gets a fader on the screen *(Settings → Knobs / Faders)*

### Headphones

- Choose per headphone whether it hears solo; headphone 1 does, as stock *(headphone page, Hear Solo)*
- Every headphone can send its mix to the computer at the same time, each on its own USB channels:
  headphone 1 on 3-4 as stock, headphone 2 on 5-6 (it used 3-4 before), on the full-size 3 on 7-8
  and 4 on 9-10 *(headphone page, Send to USB)*

### Pads

- Choose how ducking works: which mics make the other channels quieter (stock: mic 1 only), which
  channels get quieter, how much (stock -15 dB), from what level (stock -25 dB) and how fast; the
  knobs next to the screen set the depth and the level *(Pads, a pad in Control mode, Ducking)*
- Ducking always on, without a pad *(the same page, Always on)*
- The knobs next to the screen set a Fade pad's fade-out and fade-in times *(Pads, a pad in Control
  mode, Fade)*
- Three more pad colours: white, deep blue and deep purple *(Pads, a pad, Color)*

### Network and remote control

- Wi-Fi from the mixer's screen, with a USB Wi-Fi stick *(Network)*
- Control the mixer from a web browser on a computer, phone or tablet, after pairing with a PIN; on
  a phone the whole screen fits (best held sideways) and touch lands where you tap; the knob panel
  on the right shows on every page, as on the mixer, without taking over the mixer's knobs; every channel has a fader there,
  also those with a fader or knob on the mixer *(Remote)*
- Give the mixer your own name on the network (`<name>.local`, the router's device list) *(Network)*
- Give the mixer your own Bluetooth name, the one phones list, up to as long as the original
  (16 characters on the XS, 13 on the full-size; not tried on a full-size mixer yet); phones see it
  from the next start, once Bluetooth is on; right after an update from v0.7.x or older, one start
  later (the panel says so) *(Settings → Bluetooth / Disk, Rename...)*
- Remote login (SSH), for support and tinkering *(Network)*

### Updates and safety

- Update the mod without losing recordings or settings: copy the update to the card, send it
  from a paired computer, copy it from a USB stick, or let the mixer download it *(Mod)*
- Looks for a new version by itself every few hours and shows a small dot on the cogwheel; only
  GitHub's latest-release request leaves the mixer, and it can be turned off *(Mod)*
- An update installs only after you tap Install on the mixer's own screen; while it installs, the
  screen says so; afterwards What's New shows what changed in it
- Go back to the version before the last update with Go Back, your settings kept; if the mixer does
  not reach its screen twice after an update, it goes back by itself *(Mod)*
- Updates are signed; if a signing key ever leaks, an update withdraws it and the mixer refuses
  anything signed with it
- The mixer's internal storage is never changed, and no firmware updates run from the card
- See the installer's backup of the internal storage and its size, and delete it once it is copied
  to a computer *(Mod)*
- Logs of the install and the last starts on the card, for bug reports *(the `dlzmod-logs`
  folder, readable in any card reader, or Download Logs on a paired computer's Mod tab)*
- Diagnostic Logging for finding a fault such as no sound after a start: while it is on, every
  start also logs the audio chips' pins and clocks, power, memory and load; it turns itself off
  after 7 days of use *(Mod, Diagnostics)*

### Fixes for stock bugs

- Recording no longer crashes after take 9,999
- New recordings no longer overwrite old ones
- Nobody on the network, and no prepared SD card or USB stick, can change files on the mixer
- Nobody on the network can control the mixer without a PIN
- The SD card or USB stick no longer stays writable once it holds recordings (switching off could
  damage it)
- The mixer no longer gets stuck while starting, held up by its screen and control software
- The mixer's software no longer restarts by itself while it is very busy, and its settings are never left half-saved
- The clock no longer jumps back to November 2023 after every power-off: it goes on from where it
  was, so new recordings sort after older ones. The mixer has no clock battery, so after a
  power-off its clock is behind by the time it was off: online it corrects itself, without internet
  set it by hand or from a paired phone or computer *(Time)*
- Recording times are local time, not world time (UTC): pick your time zone under Settings, Time
  (in a browser: the computer's own zone in one tap); summer and winter time follow by themselves
- The touch screen keeps working when the clock is set back (by hand, or corrected from the
  internet); before, it stopped reacting for as long as the clock went back

What changed in each version: [CHANGELOG.md](CHANGELOG.md). What is coming: [Roadmap](#roadmap).

## Roadmap

What is planned and what is being worked on, all on GitHub:

- **[The board](https://github.com/users/Oulsen/projects/2)**: the planned bugs and features, from
  "to do" to "released"
- **[Milestones](https://github.com/Oulsen/DLZ-Creator-Modded/milestones)**: what goes into which
  version
- **[Issues](https://github.com/Oulsen/DLZ-Creator-Modded/issues)**: the details of each one, and new
  reports. Missing something? Open a feature request

## Which mixers

| Mixer | Firmware (Settings → About) | Status |
|---|---|---|
| DLZ Creator XS | 1.2.0, build 1731 | Supported, tested |
| DLZ Creator (full-size) | 1.2.0, build 1731 | Supported: installed and running on an owner's mixer (v0.1.0); my test mixer is an XS |
| Either model | another build, such as 1794 | Not supported: the installer can save a backup so I can add it |

## Install

You need the mixer, a microSD card (16 GB or more) and a card reader. Download the installer image
from the [latest release](https://github.com/Oulsen/DLZ-Creator-Modded/releases/latest), write it to
the card, put it in the mixer and follow the screen. Step by step, with pictures of every screen:
**[docs/INSTALL.md](docs/INSTALL.md)**.

## Is it safe?

**For the mixer itself: it is built so that the mod cannot damage it, and taking the card out
undoes it.** For your recordings and your setup: it is alpha software, so expect bugs and keep
copies of what matters. And it is your own risk: Mackie does not support the mod, and installing it
could void your mixer's warranty.

### What protects your mixer

- **The mixer's own software is never changed.** Its internal storage is locked read-only during
  the install and while the mod runs. The mod lives only on the card.
- **Card out, stock mixer.** Switch off, take the card out, switch on: the normal Mackie software
  starts, as before.
- **A power cut during the install is harmless.** The card only becomes startable in the very last
  step; until then the mixer ignores it and starts normally. Start the install again.
- **A card works only in the mixer it was made on.** In another mixer, or after a Mackie update of
  the mixer itself, it keeps the sound hardware off and says so on the screen, so the mixer's sound
  parts never run with software that does not belong to them.
- **Only known firmware.** The installer refuses any firmware other than 1.2.0 build 1731.

### What can still go wrong

- **Bugs.** It is an alpha made by one person and tested on one mixer (an XS). A feature can
  misbehave or a start can hang; switching off and on, or taking the card out, gets you back.
- **A fresh install, rarely.** v0.3.0 was the last fresh install planned before v1.0: the versions
  after it come as updates that keep your recordings and settings. Should a fresh install from the
  installer image still be the only clean way to bring a change, the release says so, and you copy
  your recordings off the card first.
- **Recordings.** An SD card can fail, and a bug can cost a take. Copy recordings you care about to
  a computer soon; don't use the mod as the only recorder for a show you cannot repeat.
- **The network.** The connection to the mixer is not encrypted. Other devices (cable or Wi-Fi) can
  only control the mixer once you allow it (Settings → DLZ Creator Modded → Remote, off by default)
  and pair them with the PIN shown there; they open it by its IP address or its `.local` name. Only
  do this on networks you trust, not on an open café or venue Wi-Fi.
- **Warranty.** See above; for problems with the mixer itself, take the card out before you
  contact Mackie.

### Your part

- Copy the backup the installer saves (`dlzmod-backup` on the card) to your computer and keep it
  private: it holds your settings, including the lock PIN.
- Install Mackie firmware updates only with the card taken out (the mod refuses them anyway).
- When the card is in your computer, never let Windows format a drive of it.

The full terms: [DISCLAIMER.md](DISCLAIMER.md).

## SD cards

The installer copies the mixer's software onto the card (about 7.7 GB); the rest of the card holds
your recordings. **Minimum 16 GB** (smaller cards are refused before anything is written), **32 GB
or more to work with recordings, 64 GB or more preferred**. The card's speed sets the install time
and how safely long multitrack recordings run.

The mod keeps the card's recordings part read-only except while it records, renames or deletes, so
switching off is safe then. A card that was switched off while writable (during a recording, or with
older versions and the stock software whenever it held recordings) stays marked as "not properly
unmounted". The mixer works with it as before; to clear the mark, put the card in a computer, **copy
your recordings off first**, then let the computer scan and fix the DLZDATA drive only. If the
computer offers to format a drive of the card, **never click Format**. A repair can shorten a
recording that was cut off.

### Known good cards

Cards that installed and ran the mod on a real mixer. Tested a card? Open an issue with the exact
name, size, mod version, install time (from `dlzmod-logs/install-N-vX.Y.Z.txt` on the card) and whether
recording worked.

| Card | Size | Mod version | Install time | Write speed during install | Recording |
|---|---|---|---|---|---|
| SanDisk Ultra microSDXC UHS-I, A1, U1, Class 10 | 128 GB | v0.1.0 | 9 min | about 13 MB/s | yes |
| Gigastone 4K UHD Video microSDXC, U3 | 64 GB | v0.1.0 | 9 min | about 11 MB/s | not tried yet |

### Known good Wi-Fi sticks

USB Wi-Fi sticks that connected on a real mixer with the mod. Other sticks may work too, but have not
been tried. Tested a stick? Open an issue with its exact name and version (on the box or the stick),
the mod version and whether Wi-Fi connected.

| Wi-Fi stick | Mod version | Wi-Fi | Notes |
|---|---|---|---|
| TP-Link Archer T3U (AC1300) | v0.1.0 | yes | the mixer's stock software does not recognise it, the mod does |

## For developers

How it works, the tools, building a card from source and the knowledge base:
**[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**; how to help: [CONTRIBUTING.md](CONTRIBUTING.md).

## Legal

The mod's own code, notes and artwork are licensed under the [GPL-3.0](LICENSE). Mackie's software is not
covered: it is not in this repo and not in the downloads.

The installer image carries two GPL-2.0 programs from Debian: U-Boot (`u-boot-sunxi`
2025.01-3+deb13u1, with its built-in defaults and device tree changed by
[`install/release/uboot-safe.py`](install/release/uboot-safe.py)) and busybox (`busybox-static`
1.37.0-6+b9). Their source code: Debian's source packages of exactly these versions,
[u-boot](https://snapshot.debian.org/package/u-boot/2025.01-3%2Bdeb13u1/) and
[busybox](https://snapshot.debian.org/package/busybox/1%3A1.37.0-6/). A finished mod card starts
with the mixer's own bootloader, copied from the mixer.

Dumps contain Mackie/LOUD Audio copyrighted software. Keep them private; only share your own
scripts and patches.
