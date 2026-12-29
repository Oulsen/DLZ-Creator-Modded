# Open questions

Things static analysis of the dump cannot answer; most need the running mixer. When one is
answered, the fact moves into the topic note with its tag ([device], [static], [guess]) and the
question is deleted here. The numbers stay stable (gaps are answered questions), so references
like "Q28" keep working.

## Live checks (read-only, over SSH)

SSH from the Mod page; the `mixer-ssh` skill wraps it and refuses writes. No load tests on the
running mixer: it has ~120 MB of free RAM, and a large copy over SSH has hung the screen.

```bash
ss -ltnp                                    # Q1: upgradedaemon's port
ls -la /tmp/glesgui; cat /proc/cmdline      # Q4, kernel args
systemctl list-units --type=service --state=running
lsblk -O | head -3                          # Q9: is `mountpoint` still in lsblk's -O output
journalctl -b -u dspserver | grep -i i2c    # Q6: does it look for the i2c scripts
```

## Network and protocol

1. Which port does `upgradedaemon` listen on, and is it reachable from the LAN? (Masked on the mod
   card; the question is about stock.)
3. Which keys/commands do dspserver and faderlink send to the hub? Capture with a port-89 client
   while moving faders, pressing pads, playing audio.
4. Is `/tmp/glesgui` a FIFO created by glesgui; full list of draw calls it accepts; does it send
   anything besides `DOWN/MOVE/UP` over 8011?
5. Does the System Lock (`lock` key) protect the web UI, or only the touchscreen?

## DSP and hardware

6. Does dspserver run `/root/post-i2c.js` (and the codec scripts) if present? Do the codec scripts
   replace or add to the built-in init? (The `sys.*` API is known statically, see dspserver.md.)
7. Which codec chips are on the XS board (AKM, Everest, ESS Sabre)? (The A40i's own codec is not
   one of them: `hardware.md`, SoC.) The full-size's analog board has an Everest ES8388 next to the
   USB chip [static: full-size FCC photos]; the rest is not read yet.
8. Which chip does USB audio to the PC: the FPGA or a separate bridge? (`lsusb -v` on the PC.)
   Known: it can show up under two identities, `0A73:003A` (normal, LOUD's driver) and sometimes
   `0A4A:AC1E` (a standard USB Audio 2.0 device) [device]; dspserver's PI14 resets it, and the
   identity it boots into varies (`hardware.md`, "PI14 resets the USB chip", #88); neither ID is in
   any file on the rootfs, the FPGA bitstreams or the GD32 firmware [static], so most likely a chip
   with its own firmware [guess] (hardware.md). **Answered for the full-size**: an ATSAM3U1C on the
   analog board with Ploytec's firmware (`0x0A4A` is Ploytec's vendor ID, the "no serial number"
   string, the chip of Ploytec's Audio Junction 2.0) [static: full-size FCC photos; hardware.md,
   "The USB audio chip"].
   Still open: a readable photo of the XS's chip (same spot and size), whether it supports
   firmware updates through the driver (the flag values are not public), the `0A4A:AC1E`
   identity's descriptor and the full-size's flags.
9. Stock's media scan filters out `/` by lsblk's `mountpoint` column: is that column still in
   `lsblk -O` on the mod card? (Which `mmcblk` is which is answered: hardware.md, Storage.)
10. GD32 UART protocol and baud rate on ttyS2.
11. Which `/dev/mem` regions does faderlink map? (dspserver: `0x01C00000`, 8 MB, incl. port I for its
    chip buses: `components/dspserver.md`.)
20. Intercom: confirm on the device what `ctrl.intercom.X.X.enable` does from the UI (see
    components/mixergraph.md).
24. Do `settings.brightness.screen/k/pad/button = 0` make the screen and LEDs fully dark? (For a
    sleep mode.) Answered [device, XS, #20]: no, 0 is a 60 % floor for lit, button, k and pad; -2 is
    off, dim 0 is off, plus black colours and mute 0 (components/faderlink.md); the screen goes dark
    only through `bl_power` (hardware.md). Left: a faint red glow in Home, REC and AUTOMIX that no key
    turns off: no software path to it from the main processor [static, #332]; the cause is in the
    hardware [guess: the LED rail above the pins' 3.3 V], components/faderlink.md, "Brightness".
25. Bluetooth module (Actions ATS2853, `components/faderlink.md`): which profiles does Mackie's
    module firmware offer? On a phone, the mixer's Bluetooth settings show it (media audio / calls).
    Software and chip both say sink only, no connect-out to speakers or headsets. If it ever
    matters: list the module's commands by disassembling faderlink's BT message builder.
26. How does dspserver name the parts of a recording split at 2 GB? Answered [static, #22]: `<stem>_1.wav`,
    `<stem>_2.wav`, ... with a complete WAV each; details in components/dspserver.md, "Recordings". Left: a
    gap on a slow card at the reopen [guess], to hear on the mixer.
37. Bluetooth name (#17, `components/faderlink.md`, "Device name"): where does the module keep the
    name (its own flash?) and how often may it be written; does it take a name longer than Mackie's
    (the mod allows at most the stock length: 16 XS, 13 full-size); which characters does it show
    (the mod allows printable ASCII); what do commands 5, 8, 11 and 13 do? [guess for all]. Also on
    the mixer: `findmnt /run` (the copy of faderlink runs from there; systemd mounts it without
    `noexec`, fstab has no line for it [static]), the journal's `dlzmod-btname` line and the phone's
    list after the start that follows a rename, and how soon a paired phone shows the new name.

## Misc

15. Do the `HAVE_*` flags in app.js (e.g. `HAVE_STREAMING`, `HAVE_NDI_FULL`) unlock working features?
16. Where does `Recorded_Samples/` land on USB/SD media? (Recordings: `DLZ_Creator_XS_Recordings/`
    at the root of the medium, `DLZDATA` on a mod card [device]; see node-backend.md.)
17. Is the `srv_data.json` in the dump factory-fresh or from use?
18. Which USB controller is the external USB-A port on (most likely USB1 or USB2, the SoC's
    host-only ports; USB0 is OTG and can be a host too), and does U-Boot need VBUS enabled for it?
    (Only matters if we ever boot from USB, see hardware.md.) Also: how much current the port can
    supply, and whether a heavy load (bus-powered drive, phone charging) sags the board's 5 V.
31. What does a "frozen on the logo" crash look like from inside? With the mod a killed glesgui comes
    back (kill it 6 times in 10 s on the SD system: the screen returns after at most ~20 s; mod.md,
    "After a crash"); is the sound back by itself in between, and with how long a gap per restart? after a real freeze, read
    `/var/log/syslog` and `kern.log` (persist on disk) for the cause (OOM, segfault, kernel oops).
    Known: in the freezes during a start (components/glesgui.md, "Bad starts after a software
    restart") the syslog stops before the cause (its last ~10-40 s never reach the card), so a
    freeze needs a log written through at once or one that does not go through the card [device].
34. Why does a closed popup stay on the device's screen until the page below it draws again, when
    closing it clears the foreground layer and asks for a frame [static]? The mod works around it on
    the Mod page (modding-guide.md, "PC sandbox"); other quiet pages may show the same.
35. Why does `glesgui` fail its first start with "Failed to init OpenGL" (about 11 s in) on 2 of the 3
    boots that reached the GUI on a full-size's mod card, then start at systemd's restart [device: owner's logs]?
    Not seen in our XS logs. Full-size timing, or does that mixer do it from the eMMC too?
36. Is the full-size's stock `/boot/boot.scr` byte for byte the XS's (sha256 `19ddc05a…`, build
    1731)? Same firmware build, so probably [guess]. The updater replaces only a script it knows
    (#221, [updates.md](updates.md) "The card's start-up script by fixed text"): if it differs, a
    full-size card keeps its own and says so once in an update report, and a script the updater
    ships would not reach it. #56 needs no script after all (updates.md, "Going back"); answer before
    the first `BOOT_CMD` text ships (#19 or later): `sha256sum /boot/boot.scr` on a full-size (owner,
    over SSH or the boot report).
38. For #425 ([system.md](system.md), "The hardware watchdog"): does I2S0's `TXCNT` stand still once dspserver has
    ended or is stopped, or does the DMA repeat its last block? Does a watchdog reset start from the card like
    `systemctl reboot`? Has the kernel itself ever hung (no ping over the cable, the network log silent)?

## Installer boot

33. Is the "half off" state (SoC rails off, GD32 still powered, button LEDs lit) harmful if it lasts
    long? The GD32 drives UART and SWD lines into an unpowered SoC (possible back-powering through
    the protection diodes) [guess]. The datasheet allows a GPIO input at most VCC-IO + 0.3 V
    (table 5-3), so with the SoC's rails off anything above 0.3 V is outside spec; whether it does
    harm is not stated. Stock never powers off in software. The installer's normal
    endings never power off (they show "Safe to power off"); it reaches the state only through its
    45-minute safety timer (a hung installer), a U-Boot load failure (`boot.txt`) or nothing
    bootable (`bootcmd` ends in `poweroff`). INSTALL.md says to switch off at the back.
