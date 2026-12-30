# Updates and Advanced

[Contents](README.md)

## Updates, and back to the version before

**Where to find it:** Settings, Modded

Get a new version of the mod. Your recordings and settings stay.

![The Updates card with a new version](../images/manual/updates.webp)

1. Tap the large green button (1). It is always the next step: **Check for Updates**, **Download Update**,
   **Install Update**, **Restart Now**.
2. Tap **Install** when the screen asks.

   ![The question to install the update](../images/manual/update-install.webp)

3. Turn your speakers down and tap **Restart Now**. The mixer starts again by itself. That takes about a
   minute, sometimes up to 3, and the picture can stand still for a while: do not switch the mixer off.

   ![The question to restart the mixer](../images/manual/update-restart.webp)

With **Later** the update installs the next time you switch the mixer on.

**The mixer has no internet?** Download the two files of the
[latest version](https://github.com/Oulsen/DLZ-Creator-Modded/releases/latest) on a computer: `dlzmod-vX.Y.Z.tar` and
`dlzmod-vX.Y.Z.tar.sig`.

| Way | What to do |
|---|---|
| USB drive | Put both files in a folder `dlzmod-update` on the drive, put it in the mixer and tap **From USB Drive** |
| Paired computer | Open **Modded** in its browser, tap **Upload Update** and choose both files |

**Go back**

Something wrong after an update? Tap **Go Back** (2) and switch the mixer off and on. Your settings stay. If the
mixer does not get to its screen twice in a row after an update, it goes back by itself.

**Good to know**

- The mixer looks for a new version every few hours and then shows a red dot on the gear. Turn that off with
  **Automatic Update Check**.
- Updates wait until a recording has finished. The mixer never restarts by itself.
- **What's New** shows what changed, and with **All Features** the list of everything the mod adds.
- You can only install and go back on the mixer's own screen.

---

## Save the mixer's settings and load them back

**Where to find it:** Settings, Modded

Keep all your settings in one file, as a safe copy or for a new card.

![The Settings and Advanced card with Save Settings and Load Settings](../images/manual/settings-file.webp)

**Save:** tap **Save Settings** (1) and choose the USB drive or the SD card.

![The question where to save the settings](../images/manual/settings-save.webp)

**Load:** tap **Load Settings** (2), tap the file and then **Load**. Your sound changes right away.

In the browser of a paired computer the buttons are **Download Settings** and **Load Settings**. The mixer's own screen
then asks whether to load the file.

| In the file | Not in it |
|---|---|
| Channels with their names and icons | Channel and main levels |
| Presets and snapshots | Recordings |
| Pads and their sounds, up to 230 MB | The lock PIN |
| The mixer's name and Bluetooth name | Wi-Fi, paired devices, OSC |
| Time zone | |

**Good to know**

- A file from an XS only works on an XS, and one from a full-size on a full-size.
- The SD card is erased when you install the mod again: keep a copy on a USB drive or computer.
- Not while the mixer records.

---

## Logs for a bug report, Diagnostic Logging

**Where to find it:** Settings, Modded, Logs and Backup

Something does not work? Send me the logs, so I can see what happened.

![The Logs and Backup window with Save Logs and the switch Diagnostic Logging](../images/manual/logs.webp)

1. Put a USB drive in the mixer, or use the SD card.
2. Tap **Save Logs** (1). It can take a few minutes. On a paired computer the button is **Download Logs**.
3. Add the file to an [issue](https://github.com/Oulsen/DLZ-Creator-Modded/issues) or send it on
   [Discord](https://discord.gg/Qa2fjzVbGp).

**A fault that comes back**, such as no sound after a start: turn on **Diagnostic Logging** (2), wait until it happens
again and save the logs about 2 minutes after that start.

**Good to know**

- Passwords and keys are not in the file. The names and addresses of your networks are, and everybody can read an issue
  on GitHub.
- **Diagnostic Logging** turns itself off after 7 days of use.

---

## The installer's backup, and deleting it

**Where to find it:** Settings, Modded, Logs and Backup

The installer saved a copy of the mixer's internal storage on the card, about 1 GB. Once it is on your computer, you
can delete it from the card.

![The Logs and Backup window with the backup and Delete](../images/manual/backup.webp)

1. Switch the mixer off and put the card in your computer. If Windows offers to format a drive, **never click Format**.
2. Copy the folder `dlzmod-backup` from the drive **DLZDATA** to your computer.
3. Put the card back, switch the mixer on and tap **Delete**.

**Good to know**

- Keep the backup private: it holds your settings, including the lock PIN.
- Only a new install makes a new one.
- You can only delete it on the mixer's own screen.

---

## SSH, for people who know Linux

**Where to find it:** Settings, Modded, SSH

Log in to the mixer's Linux from a computer. You do not need this to use the mod.

![The SSH window](../images/manual/ssh.webp)

1. Tap **SSH**, turn it on and choose a password of 8 to 64 characters.
2. On your computer, log in with the line at the bottom of the window.

**Good to know**

- SSH is off again after a restart, unless you turn on **Keep On After a Restart**.
- Never update Linux or change its files: the mixer may not start any more. Take the card out, and it starts with
  Mackie's own software.
- You can only do this on the mixer's own screen.
