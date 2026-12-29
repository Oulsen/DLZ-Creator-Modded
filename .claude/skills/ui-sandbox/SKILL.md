---
name: ui-sandbox
description: Start, check, re-patch, screenshot and stop the UI sandbox ("the dev page", "the sandbox", "the dev frontend") - Mackie's mixer UI running on this PC in the device layout at http://127.0.0.1/, with the mod's patches. Use when the user asks to start/open/stop the dev page or sandbox, to look at a UI change on the PC, to take screenshots of the mixer UI for checking, or after changing install/app-mod, install/server-mod or install/patch.py.
---

# ui-sandbox

Mackie's `server.js` and `app.js` (the mod's patches applied) run with Windows Node on a private
copy of the mixer's `/srv` (`dumps/sandbox/`, git-ignored); the shim takes the absolute paths in
`server.js` (`/srv`, `/tmp`, `/root` ...) into that folder, no drive letter. Shell commands are
blocked and it listens on 127.0.0.1 only (`dev/ui-sandbox/shim.js`). No DSP, no faders: the UI and
its state/preset logic work,
real meters and audio do not (moving fake meters do). Details and limits: `notes/modding-guide.md`,
"PC sandbox".

All from the repo root in Git Bash; `S=.claude/skills/ui-sandbox/sandbox.sh`.

## Start

1. `bash $S status`: already running? Then do not start a second one (ports 80 and 89 are taken).
2. Start as a **background task**: `bash dev/ui-sandbox.sh` (XS layout), or
   `DLZ_FULLSIZE=1 bash dev/ui-sandbox.sh` (full-size, its own copy `dumps/sandbox-full`). Each
   start, and each model switch, first patches the copy it runs with the mod of the checkout it
   is started from, so both models always show the same, current mod.
   `DLZ_SANDBOX_REMOTE=1` in front: http://localhost/
   plays another device on the network, a computer's browser (pairing, #45), http://127.0.0.1/
   stays the mixer's screen. `DLZ_FAKE_MEDIA=sd` (or `usb`, `sd,usb`) in front: a pretend SD card /
   USB stick with a few recordings (`notes/modding-guide.md`, "PC sandbox").
3. `bash $S wait`: until http://127.0.0.1/ answers (first start: it copies `/srv` from the dump,
   which needs WSL distro Ubuntu and the read-only mount; that takes a while).
4. `bash $S open`: the page in the user's browser (or tell them the address). http://127.0.0.1/
   is the dev page: an XS / Full-size switch above Mackie's page (which is
   http://127.0.0.1/index.html on its own). A click restarts the sandbox as the other model (the
   background task keeps running) and reloads it. Without a browser: `curl -X POST -H "Origin:
   http://127.0.0.1" http://127.0.0.1/__dev/switch`, then poll `curl http://127.0.0.1/__dev/model`
   until it names the other model. Screenshots (`shot.js`) use Mackie's page alone.

## After a change to the mod

- `install/app-mod/`, `install/server-mod/` or `install/patch.py` changed while it runs:
  `bash $S repatch` (both models' copies; `repatch xs` or `repatch full` for one). It always
  patches from the kept `.orig`, so it can run any number of times.
- `app.js` changes: reload the browser. `server.js` changes: a restart, which patches again by
  itself: two model switches on the dev page, or `stop` and start again.

## Screenshots (for checking a UI change)

`node dev/ui-sandbox/shot.js build/shots/<name>.png [x,y taps...]` (headless Chrome; other Chrome:
`CHROME=...`). Taps in UI pixels of the 1024x600 screen, 700 ms apart:

- First a shot without taps: the sandbox keeps its settings between runs, and **Hide Header** (the
  mod's option) moves everything 30 px up. No bar above the tabs (Overview, Channel, ...) = hidden
- Header shown: `905,60` Settings gear, `860,116` the Mod tab ("DLZ Creator Modded").
  Header hidden: `905,30` and `860,86` [PC: `905,60` with the header hidden lands on
  the Overview]
- On the Mod tab, the sub-tabs (header hidden; shown: y `185`): `91,155` Display, `244,155`
  Colors, `397,155` Time, `550,155` Network, `703,155` Remote, `856,155` Mod; on Time (header shown):
  `250,508` Time Zone..., `737,508` Set Clock... (the clock picker: day up `202,155`, Set Clock `228,503`); on
  Remote: `859,281` the switch, `583,523` Random PIN,
  `795,523` Own PIN... (its pad: keys at x `436/512/588`, y `240/312/384/456`, ✓ at `588,456`)
- `DLZ_SHOT_EVAL='<js>'` runs JS in the page before the taps, for states the PC cannot produce,
  e.g. `Data.set("sd",1)` (SD card inserted); `DLZ_SHOT_WAIT=<ms>` after it, `DLZ_SHOT_AFTER=<ms>`
  after the last tap
- The paired browser (started with `DLZ_SANDBOX_REMOTE=1`): `T=$(node dev/ui-sandbox/pair.js)`, then
  `DLZ_SHOT_URL=http://localhost/ DLZ_SHOT_COOKIE=$T node dev/ui-sandbox/shot.js ...` (browser
  layout, with the knob panel since #51: Media tab `505,60`, `505,30` with the header hidden).
  `DLZ_SHOT_DOWNLOADS=<folder>` keeps its downloads
- Look at the PNG with the Read tool before saying a change looks right; `build/` is git-ignored

## Stop

`bash $S stop`, always: ending the background task alone leaves `node.exe` listening on 80/89, and the
next start fails on the ports. `stop` ends only a `node.exe` on 80/89 (another program there is
reported and left alone), unmaps a drive an older sandbox start left (it used `subst`) and checks
that both are gone.
Then stop the background task too if it is still listed. Stop it when the user is done looking, not
in the middle of their session.

## What it is not

Not the mixer: nothing here reaches a device, so no device review is needed for sandbox runs
themselves. What looks right here still needs the real device for anything that touches DSP,
faders, the SD card, networking or timing.
