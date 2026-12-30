# Changelog

## v0.12.0

- (MOD FEATURE) Smoother scrolling in the mod's popups, and rename a new device right away

## v0.11.0

- (DLZ FEATURE) Put the mixer to sleep and wake it from a paired phone or computer
- (MOD FEATURE) Wi-Fi, remote control, the clock and the display settings are normal tabs in Settings
- (MOD FEATURE) The Updates page has one large button for the next step
- (MOD FEATURE) SSH, called Remote Login before, moved from Network to the Modded tab; the logs and the installer's backup are there too
- (MOD FEATURE) Restart the mixer from the screen to finish an update
- (MOD FEATURE) Pair a phone or computer by scanning a code, and see and forget each paired device
- (MOD FEATURE) A short welcome after the install, with the time zone and what the mod adds
- (MOD FEATURE) A browser shows all settings pages, with what only the mixer can do greyed out
- (MOD FEATURE) The mixer no longer installs Ubuntu updates from the internet; security fixes come with the mod
- (MOD BUG) A long list of mounted drives could make the hub miss the data partition or a USB stick
- (MOD BUG) A sleep error in the log at the start
- (MOD BUG) Without internet, the mixer does not take the time from a browser that opens its page
- (MOD BUG) Nothing shows that the mixer still records while it sleeps

## v0.10.0

- (DLZ FEATURE) Size, date and time of each recording in the Media tab
- (DLZ FEATURE) Control the mixer with OSC, from apps such as TouchOSC
- (DLZ FEATURE) Choose which USB channels each headphone mix uses
- (DLZ BUG) The mixer's programs stay off after crashing a few times in a row, and Bluetooth goes off after a crash
- (MOD FEATURE) Save all settings to the SD card or a USB stick and load them back, on the mixer itself
- (MOD FEATURE) The mod's pages are easier to read, with shorter texts
- (MOD FEATURE) Pairing a device checks the PIN as soon as all 6 digits are in
- (MOD FEATURE) The mixer warns when its SD card starts failing
- (MOD FEATURE) The screen says which part of the mixer crashed and was started again
- (MOD BUG) Delete and Load Settings have the green button of a harmless choice

## v0.9.1

- (MOD FEATURE) The installer notices an SD card that holds less than it says
- (MOD FEATURE) A card says so when its installation was cut off, with a log of how far it came
- (MOD FEATURE) An update that did not install before can be tried again
- (MOD BUG) Updates do nothing after the card's DLZDATA drive was renamed or formatted as exFAT
- (MOD BUG) Settings changed after an update that failed halfway can be put back to older ones
- (MOD BUG) The installer does not notice a part of the mixer's internal storage that cannot be read
- (MOD BUG) Stricter checks on what other devices on the network can do
- (MOD BUG) Small fixes from a code review: SSH's Keep On switch, the installer's last checks and messages

## v0.9.0

- (DLZ FEATURE) Use exFAT-formatted USB sticks
- (DLZ FEATURE) Download recordings split into 2 GB pieces as one file
- (DLZ FEATURE) More icons to choose from for each channel
- (DLZ FEATURE) Robot voice on the pads
- (DLZ FEATURE) Link two mic channels, so one knob/fader controls both for a stereo recording
- (DLZ BUG) No message on screen when a recording can't start
- (MOD FEATURE) Download the mixer's settings and load them back from the web page
- (MOD FEATURE) The mod's own icon in the browser tab
- (MOD BUG) The Network and Remote Control settings tabs keep the processor busy while they are open

## v0.8.0

- (DLZ FEATURE) See the mixer's knob levels on every page when controlling it from a phone or laptop, like on the mixer's own screen
- (DLZ FEATURE) Move every fader from a phone or laptop, also of the channels that have a fader or knob on the mixer
- (DLZ FEATURE) Rename the mixer for network and Bluetooth
- (DLZ BUG) Controlling the mixer from a phone does not work: touch does nothing and the screen does not fit
- (DLZ BUG) The mixer's software can restart by itself while it is very busy, and could lose its settings
- (MOD FEATURE) See and delete the internal-memory backup from the screen
- (MOD FEATURE) Safer updates: check the changed mixer software before using it, and no stuck or lost updates after a hiccup
- (MOD BUG) The mixer can stay dark after going to sleep if its buttons and knobs stopped responding
- (MOD BUG) After the mixer's software restarts on its own, an update sent from a phone is never asked about on the mixer's screen
- (MOD BUG) Small fixes from a code review: the update check, the clock picker, the SSH password keyboard, refused changes from phones

## v0.7.0

- (DLZ FEATURE) Limiter and noise gate on the main output
- (DLZ FEATURE) Sleep mode
- (DLZ FEATURE) Dim the Home, REC and AUTOMIX buttons, or turn them off
- (DLZ FEATURE) More colours for the pads, white too
- (DLZ BUG) The pad editor takes a while to show another mode
- (MOD BUG) After going back to an older version, the pads can stay muted
- (MOD BUG) The installer's first screen can show 'build ?' when the mixer was switched off during a stock start
- (MOD BUG) Diagnostic Logging switches itself off when the mixer gets the correct time for the first time

## v0.6.1

- (MOD FEATURE) A switch in the Mod tab that logs everything at start, to find the cause of a fault

## v0.6.0

- (DLZ FEATURE) Choose which fader controls which channel
- (DLZ FEATURE) The Overview's strips follow the knobs or faders when they are swapped
- (DLZ FEATURE) Headphone 2 on par with headphone 1: solo and its own computer send
- (DLZ FEATURE) Choose how ducking works: which mic, how much quieter, how fast
- (DLZ FEATURE) Set a Fade pad's times with the knobs
- (DLZ FEATURE) More input choices per channel
- (DLZ FEATURE) A source on the pads channel, with its own trim and mix-minus
- (DLZ FEATURE) A mute button on the screen for the pads channel
- (MOD FEATURE) Prepare the mixers so an update can be undone
- (MOD FEATURE) Undo an update and go back to the previous version
- (MOD BUG) Cards with many recordings start more slowly

## v0.5.0

- (DLZ FEATURE) See the sound behind the EQ curve
- (DLZ FEATURE) 4th EQ band
- (DLZ BUG) The screen reacts later than the knobs
- (DLZ BUG) Every page change does one full-screen pass too many
- (DLZ BUG) The Overview still paints some channels' background twice
- (MOD FEATURE) An update sent from a computer installs with one switch off and on
- (MOD FEATURE) Check for mod updates on the Mod page and download them
- (MOD FEATURE) Install mod updates from a USB stick
- (MOD FEATURE) See what changed after an update
- (MOD FEATURE) Show on the screen that an update is installing
- (MOD BUG) After a restart of the mixer software, the date can drop out of recording names
- (MOD BUG) Sometimes no sound on any output while the meters keep moving

## v0.4.0

- (DLZ FEATURE) Set the clock from the internet, by hand or from your phone/computer
- (DLZ FEATURE) Date and time in recording names
- (DLZ BUG) The touch screen stops reacting for a while after the clock goes back
- (DLZ BUG) Recording times are 1-2 hours off (the mixer runs on world time, not local time)
- (DLZ BUG) Clock jumps back to November 2023 after every power-off
- (DLZ BUG) The player shows 'DLZ|Creator - ' in front of every recording's name
- (DLZ BUG) A new sample recording can overwrite an older sample
- (MOD BUG) Update and start-report details from the v0.3.0 review

## v0.3.0

- (DLZ FEATURE) Themes: high contrast and your own colors
- (DLZ FEATURE) Messages stay visible with the header hidden
- (DLZ BUG) The mixer sometimes gets stuck while starting
- (MOD FEATURE) Each start leaves a clear log: start order, timings, errors and how the audio chips started
- (MOD FEATURE) Withdraw a leaked update key from the mixers
- (MOD BUG) The mixer starts later than it has to
- (MOD BUG) The main output meter ignores the "Both" meter setting
- (MOD BUG) Install time estimate too high in the middle of the copy

## v0.2.0

- (DLZ FEATURE) Download recordings from your computer over the network
- (DLZ BUG) Anyone on the same network can control the mixer, without a PIN or password
- (DLZ BUG) Once the SD card has recordings, it stays writable all the time and can be damaged by switching off
- (MOD FEATURE) Quicker and broader automatic checks for every change to the mod
- (MOD FEATURE) Ask before installing an update
- (MOD FEATURE) A development card that takes new test builds over Wi-Fi
- (MOD FEATURE) The Mod page and the logs on the card show which build is installed
- (MOD FEATURE) Send a mod update to the mixer from your computer
- (MOD FEATURE) Automatic checks for the mod's own screens and settings
- (MOD BUG) Recordings, presets and snapshots can only be deleted or renamed on the mixer's own screen
- (MOD BUG) Install time estimate far too high at the start of a step
- (MOD BUG) SSH card shows nothing while SSH is being set up
- (MOD BUG) Update: a few rare failure paths are not handled carefully enough
- (MOD BUG) Update: the check that the internal storage is locked can be skipped with the test settings
- (MOD BUG) Update: the check of a new startup script misses some ways to write the internal storage or the power chip
- (MOD BUG) Update: the check that a new updater keeps its safety checks can be fooled by its own list
- (MOD BUG) After an update the start screens still show the old version
- (MOD BUG) The developer helper for looking at the mixer can still change it
- (MOD BUG) Small fixes found in the review of v0.1.0
- (MOD BUG) The backup card recipe can start the mixer's own system
- (MOD BUG) An installer image is not tied to the release it is named after
- (MOD BUG) After a failed update the mixer does not always get its old files back
- (MOD BUG) Running the update tests side by side can switch off a setting in WSL

## v0.1.0

- (DLZ FEATURE) Recordings go to the SD card by default
- (DLZ FEATURE) Mod's SD card also holds recordings; "Format SD" is blocked
- (DLZ FEATURE) Unique recording names, like REC_0003_otter, numbered across SD card and USB
- (DLZ FEATURE) Better meters: level before and after the fader (choice in the mod settings), yellow and red zones, dB scale
- (DLZ FEATURE) Option to hide the header bar at the top of the screen, for more room
- (DLZ FEATURE) Connect to Wi-Fi from the screen (needs a USB Wi-Fi stick, the mixer has no Wi-Fi of its own)
- (DLZ FEATURE) Turn remote login (SSH) on from the screen with your own password, off by default
- (DLZ BUG) Recording crashes after take 9,999
- (DLZ BUG) A new recording can overwrite an older one
- (DLZ BUG) Anyone on the network, or a prepared SD card or USB stick, can change files on the mixer
- (MOD FEATURE) Install the mod on your own mixer yourself, with a step-by-step guide
- (MOD FEATURE) Faster install
- (MOD FEATURE) Update the mod without losing recordings or settings
- (MOD FEATURE) Safety locks: no firmware updates from the card, internal storage untouched
- (MOD FEATURE) Firmware check: only 1.2.0 (build 1731) is supported
- (MOD FEATURE) The mod also works on the full-size DLZ Creator
- (MOD FEATURE) Back up a mixer on other firmware, so the mod can support it
- (MOD FEATURE) "DLZ Creator Modded" tab in Settings
- (MOD FEATURE) Modded SD card with its own startup screens
- (MOD FEATURE) Startup log on the SD card, for bug reports
