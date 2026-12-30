# Network and Time

[Contents](README.md)

## Time zone and clock, for recording times

**Where to find it:** Settings, Network / Time

Your recordings get the date and time of the mixer's clock. Set your time zone once, and they match your computer.

![The Date and Time card, with a Change button for the clock and one for the time zone](../images/manual/clock.webp)

**Set the time zone**

1. Under **Time Zone**, tap **Change**.
2. Go through the pages with **<** and **>** and tap the row with a city in your zone. Summer time follows by itself.

![The list of time zones](../images/manual/time-zone.webp)

**Set the clock**

With internet there is nothing to do. Without internet, tap **Change** under the date, set it with the arrows and tap
**Set Clock**.

![Date and time with arrows above and below](../images/manual/set-clock.webp)

**Good to know**

- Without internet the clock can be behind after a start. The card then says **Not checked since the start**.
- A [paired phone or computer](#control-from-a-phone-or-computer-scan-a-code) that opens the mixer sets a clock that is
  behind.
- Recordings you already made keep the time they got.

---

## Control from a phone or computer: scan a code

**Where to find it:** Settings, Network / Time, Web Browser

Use the whole mixer from the web browser of a phone, tablet or computer. There is no app to install.

![The Remote Control card with the switch and the Settings button](../images/manual/web-browser.webp)

**Turn it on**

1. Turn on **Web Browser** (1) and read the question: a paired device can change every setting and delete recordings.
   Do this only on a network you trust.
2. Tap **Settings** (2).

**Pair a phone or tablet:** scan the code with its camera. It must be on the same network as the mixer.

![The Web Browser window with a code to scan](../images/manual/pair-code.webp)

**Pair a computer:** tap **Use a PIN Instead**, open the address in the computer's web browser and enter the PIN.

![The Web Browser window with the address and the PIN](../images/manual/pair-pin.webp)

**Good to know**

- A code works once, for 3 minutes. The PIN hides itself after 30 seconds.
- **Random PIN** is a new one after each pairing. **Own PIN** has 6 digits and stays until you change it.
- On a phone, hold it sideways: the whole screen fits.
- What only the mixer's own screen can do is gray in the browser.
- Turning **Web Browser** off forgets all paired devices and your own PIN.

---

## See and forget each paired device

**Where to find it:** Settings, Network / Time, Web Browser

See which phones and computers can control the mixer, and take one off the list.

![The list of paired devices](../images/manual/paired-devices.webp)

1. In the Web Browser window, tap **Paired Devices**.
2. Tap a device to give it a name, to let it pair others, or to forget it.

![One device, with May Pair Other Devices, Rename and Forget This Device](../images/manual/paired-device.webp)

**Good to know**

- **May Pair Other Devices** lets that device show a code for one more device, for example when the mixer is not close
  by. The mixer's screen says who was added.
- **Forget All Devices** does not change your own PIN. Change it too if somebody else knows it.

---

## Control from apps such as TouchOSC

**Where to find it:** Settings, Network / Time, Control With OSC

Move faders, mute, play pads and record from an app that speaks OSC, such as TouchOSC, QLab or Companion. The app
follows what you change on the mixer.

![The Remote Control card with the OSC switch and its Settings button](../images/manual/osc-switch.webp)

1. Turn on **Control With OSC** (1) and tap **Settings** (2).
2. In your app, set the address and port from the mixer's screen (1 below).
3. Move something in the app. Its device shows in the list (2 below): tap it, then **Allow**.

![The OSC window with the address to send to and the devices](../images/manual/osc.webp)

**Example: a fader in TouchOSC**

1. In TouchOSC's connections, OSC: type UDP, host = the mixer's address, send port 8000, receive port 9000.
2. Give a fader the address `/ch/1/fader` and move it.
3. Allow the device on the mixer. If the app does not follow the mixer, tap the device again, then
   **Change Answer Port**, 9000.

**The addresses**

| Address | Value |
|---|---|
| `/ch/1/fader`, `/pads/fader`, `/main/fader` | 0.0 to 1.0, the fader's position |
| `/ch/1/mute`, `/pads/mute`, `/main/mute` | 1 muted, 0 not |
| `/ch/1/solo`, `/pads/solo` | 1 or 0 |
| `/phones/1/level` | 0.0 to 1.0 |
| `/pad/1` to `/pad/6` | 1 pressed, 0 let go (the bank on the screen); comes back as 1 while it plays |
| `/pads/stop` | 1 stops all pads |
| `/record` | 1 starts or goes on, 0 stops; comes back as 0, 1 or 2 (paused) |
| `/record/pause` | 1 pauses, 0 goes on |
| `/ch/1/name` | only from the mixer |
| `/refresh` | 1 sends everything again |

The channel's number is the first one printed on it: 5/6 is `/ch/5`.

| | XS | Full-size |
|---|---|---|
| Channels | 1, 2, 3, 5, 9, 11 | 1, 2, 3, 4, 5, 7, 9 |
| Headphones | 1, 2 | 1, 2, 3, 4 |

**Good to know**

- OSC has no password, and another device on your network could pretend to be an allowed one. Use it only on a network
  you trust.
- Up to 5 devices can be allowed. **Remove** takes one off again.
- While the System Lock is on, the pads do nothing; the rest works.

---

## Wi-Fi with a USB Wi-Fi stick

**Where to find it:** Settings, Network / Time

Connect the mixer to your Wi-Fi with a small USB stick, without a network cable.

![The Network card with the Networks button](../images/manual/wifi.webp)

1. Put the Wi-Fi stick in the mixer's USB port.
2. Tap **Networks**, tap yours and enter its password.

![The list of Wi-Fi networks](../images/manual/wifi-networks.webp)

**Good to know**

- Not every stick works: see the [sticks that are known to work](../../README.md#known-good-wi-fi-sticks).
- The mixer remembers the network. To forget it, tap it in the list.
- You can only do this on the mixer's own screen. Networks with a company login do not work.

---

## Your own name on the network

**Where to find it:** Settings, Network / Time, Mixer Name

Call the mixer "Studio A", and it opens in a browser as `http://studio-a.local`.

![The Network card with the Rename button for the mixer's name](../images/manual/mixer-name.webp)

1. Under **Mixer Name**, tap **Rename**.
2. Type a name. An empty one brings the original name back.

**Good to know**

- A browser that you paired at the old name has to be paired again.
- Your router can take a while to show the new name.
- You can only do this on the mixer's own screen.

---

## Your own Bluetooth name

**Where to find it:** Settings, Bluetooth / Disk

Give the mixer the name that phones show in their Bluetooth list.

![The mixer's Bluetooth name with the Rename button](../images/manual/bluetooth-name.webp)

1. Tap **Rename** and type a name: up to 16 characters on the XS, 13 on the full-size. An empty one brings the
   original name back. The gray text of the button is normal: you can tap it.
2. Switch the mixer off and on. Phones see the new name once Bluetooth is on.

**Good to know**

- A phone that you paired before can keep showing the old name.
