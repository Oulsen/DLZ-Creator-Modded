# Mixer graph (`mixergraph-dlzlite.js`)

The audio engine's routing and processing, as readable JavaScript that dspserver runs in its embedded
QuickJS. `/usr/local/share/evolve-a1/mixergraph-dlzlite.js` (XS, 1762 lines) / `mixergraph.js`
(full-size), package `dspserver` 1338. All [static] unless tagged.

## How the engine runs it

dspserver evaluates a JS prelude (embedded in the binary), then the graph file:

- **Buffers**: `createBuffer(name | [names])` makes named audio buffers. Hardware I/O is predefined:
  `ain[]`, `aout[]` (TDM32 slots), `cin[0..1]`, `cout[0..3]` (Bluetooth codec).
- **Blocks**: objects `{type: 'EqBand', ...params}`. `type` is a built-in (`Clear`, `CopyTo`,
  `CopyFrom`, `MixTo`, `MixFrom`, `MaxMeter`, `MinMeter`) or a DSP plugin from the catalogue below.
- **Graph**: a nested array. A buffer in the list makes it the current buffer; each following block
  works on it (unless it names `buf`/`src`/`dest`). A nested list starts with its parent's current
  buffer and keeps its own changes to itself (the prelude's `flattenGraph`). `compileGraph(graph)`
  flattens and loads it; the graph file calls it itself (XS: line 1723, before its `ignoreKeys`),
  so whatever is pushed after that call never runs [static].
- **Live parameters**: a string param is a JS expression; `@key` means the hub state value
  (`data['key']`). Every key the expression uses gets a handler, so the block parameter is recomputed
  whenever the hub broadcasts that key. A binding only applies once all its keys have a value;
  until then the block keeps its default. Expressions can call the graph file's own functions
  (e.g. `leftForPan` on the master pan key) and use its variables (e.g. the `usbOuts` array).
- `ignoreKeys([...])` (= `keyUsed`) only silences the "Ignoring key" debug print for keys the graph
  does not use; it does not block anything.
- `configureVU({...})` maps meter names (`vuInPre0`, ...) to the hub's `VU` command groups.
- No ALSA: the buffers are DMA'd to/from the FPGA/codecs (see [dspserver.md](dspserver.md)).

## DSP block catalogue

The binary embeds a JSON descriptor per plugin (name, description, params with `law`, `minmax`,
`def`). 48 plugins; **used** by the XS graph in bold:

| Kind | Blocks |
|---|---|
| Gain/mix | **Gain**, **LinearGain**, **GainWithLin**, **GainWithLinMixTo**, **GainWithLinMixToM2S**, **GainWithLinDownMixS2M**, PreampGain, **PreampHWGain** (THAT preamp chip), **MixWet**, MixToCond, **FadeInOut**, **ResetRampCount** |
| EQ/filter | **EqBand** (peak, low/high shelf, LP, HP, notch, BP), EqBandStereo, **DCFilter** |

`GainWithLinMixTo` (`src` → `dest`): `gain` in dB (Mackie: `0` plain, `-200` off, `10.0` for
Bluetooth's +10 dB), `linMul` a linear factor (pan laws), `mute`, `bypass` [static].
| Dynamics | **EconomyGateCompressor**, **EconomyCompressor**, **EconomyDeesser**, EconomyGate, Compressor, Gate, Deesser |
| Time/FX | **Delay**, **FeedbackDelay**, SimpleDelay, Delay2, **AsyncReverb**, Reverb, SmallReverb, **BasicPitchShifter**, **Vocoder**, **SineGen** |
| Automation | **AutoGain**, **AutoMixerPrepare**/**AutoMixerChannel**/**AutoMixer**, **AutoDuckPrepare**/**AutoDuckSource**/**AutoDuck** |
| Media | **BankPlayer**, **BankRecorder**, **StereoPlayer**, **StereoMtkRecorder** |
| NDI | **NDIDiscovery**, **NDIInputStereo**, **NDIOutputStereo**, NDIOutputQuad |
| Debug | Measure |

There is **no limiter** block. `Compressor` goes up to ratio 20, attack 1-500 ms, with dry/wet; the
mod's limiter on the main out (#59) is one at ratio 20 and 1 ms. `Gate` / `EconomyGate`: threshold
-40..0 dB, depth -100..0 dB [static, descriptors].
The delays [static, descriptors and dspserver disassembly]: `Delay`, `SimpleDelay`, `Delay2` have
only `time` (ms, 0-2000) and no feedback. `FeedbackDelay` has `time` (ms, 1-2000) and `feedback`
(linear 0-1), no level or wet/dry: it works in place on its buffer, a ring of 2^17 samples, and
outputs the delayed signal alone (y[n] = x[n-D] + feedback · y[n-D], D whole samples); the dry
signal has to be mixed back by the graph, as Mackie's delay effect does with `GainWithLinMixTo`.
After a change of `time` it outputs silence and refills the line without feedback for 4224
samples (~88 ms), likely so a new time does not click.
There is **no analyser** block either: `MaxMeter`/`MinMeter` give a level, and the debug `Measure`
block appears only commented out in the graph. JUCE's `dsp::FFT` is linked into dspserver, but no
block exposes it (the only "analysis" in the descriptors is a `Vocoder` parameter) [static]. The
mod's EQ spectrum (#131, [../mod.md](../mod.md)) for app.js's RTA overlay is built from stock
blocks: per band an `EqBand` high-pass and low-pass (`T_HP`, `T_LP`), followed by a `MaxMeter`
[device, XS: ~3.9 points of mean headroom with 20 bands, an active `EqBand` ~5 µs per block;
measurements in [dspserver.md](dspserver.md)]. `T_BP` (band-pass, unused by Mackie) read silence there
[device].
Unused blocks are available to mods; only the EQ spectrum's blocks have a measured cost on the A40i
(above), any other block's is unknown until it is tried.

## Hardware I/O map

| Signal | Buffers |
|---|---|
| Mic/line 1, 2 (THAT preamps) | `ain[0]`, `ain[4]` |
| Line in 3/4, 5/6 | `ain[8]/ain[12]`, `ain[16]/ain[20]` |
| USB in 1/2, 3/4 | `ain[2]/ain[6]`, `ain[3]/ain[7]` |
| Bluetooth in | `cin[1]/cin[0]` |
| Headphones 1, 2 | `aout[0]/aout[4]`, `aout[8]/aout[12]` |
| Master out | `aout[16]/aout[20]` |
| USB out 1-14 | `aout[2,6,3,7,10,14,11,15,18,22,19,23,26,30]` |
| Bluetooth out | `cout[2]/cout[3]` |

## Strips and buses

| Strip | Keys | Source | Chain |
|---|---|---|---|
| Mic 1, 2 (mono) | `i.0`, `i.1` | analog in | DC filter → preamp gain (or auto gain) → 3-band EQ + HPF → gate/comp → de-esser → pad FX (if `fx.ch` is this mic) → fader/mute → automix → ducking → fade → sends |
| Players 1, 2 (stereo) | `p.0`, `p.1` | `p.0.src`: 0 line 3/4, 1 media player; `p.1.src`: 0 line 5/6, 1 Bluetooth | trim → EQ + HPF → gate/comp → fader → fade → ducking → sends |
| Virtual 1, 2 (stereo) | `v.0`, `v.1` | `v.N.src`: 0 USB 1/2, 1 USB 3/4, 2 NDI in | same as players |
| Samples (stereo) | `s` | 48 pad players (8 banks × 6) + preview + 1 kHz censor tone | EQ + HPF → gate/comp → fader → fade → ducking → sends |
| Master | `m` | sum | 3-band EQ + HPF → (gate: stock commented out, mod #59) → compressor → balance (`m.pan`) → delay (`m.delay`) → fader `m.mix`/`m.mute` → master out (mod #59: → limiter, on that out only) |
| Headphones 1, 2 | `a.0`, `a.1` | master, or own mix (`a.N.auxMixMode`: 0 master, 1 own pre-fader mix, 2 own post-fader mix) | level `a.N.mix` |
| FX returns | `f.0` delay, `f.1` reverb | sends `*.fx.0.value` / `*.fx.1.value` | → master, USB mix-minus, NDI mix-minus |

Sends from every strip: master, reverb, delay, solo, Bluetooth out, USB out mix, NDI out mix,
headphone 1 and 2 mixes.

- **Source selection** is graph code: the functions `playerSource` and `virtualSource`, called with
  the strip number and its `p.N.src` / `v.N.src` key, pick buffers (`usbIn[]`, NDI, line, media, Bluetooth). The mix-minus expressions test the same
  `src` values (`btMixMinus` on `p.1.src == 1`, `usbMixMinus`/`ndiMixMinus` on `v.N.src`), so more
  source choices mean updating those too. Only one NDI receiver, one media player and one Bluetooth
  stream exist; two strips on the same source would get a copy. The NDI receiver is a graph node,
  not fixed in dspserver: one `NDIInputStereo` per graph file, its source name bound to
  `settings.ndi.source` (enabled while a strip has NDI as its source) [static], so more receivers
  with their own source keys would be graph work; whether dspserver runs several side by side, and
  at what processor cost and delay, is not known [guess] (#279). The media player's and NDI's
  buffers are cleared at the start of each cycle and filled by their blocks later in it (XS: after
  the pads, NDI also after the players; full-size: after the pads), so a strip earlier in the graph
  would read silence; the mod reads a copy of the cycle before there (#24). Both models have the same 7 stereo
  sources (two line inputs, USB 1/2, USB 3/4, media player, Bluetooth, NDI), split differently over
  their stereo strips; the full-size has 3 players (5/6, 7/8, 9/10) and no virtual channels. The mod
  gives every stereo strip all 7 and rewrites these rules on the kind of source (#24,
  [../mod.md](../mod.md)). Stock's headphone intercom rule differs per model: the XS mutes local
  sources in a headphone's intercom mix, the full-size does not (nor its NDI strip) [static].
- **From the PC only 4 channels come in** (USB 1/2 and 3/4); 14 go out. The USB interface offers the
  PC exactly those 4 playback channels [device, XS, [../hardware.md](../hardware.md) USB audio], so
  more PC inputs over USB are not possible without the USB chip's firmware (#279).
- **Meter taps** (`MaxMeter`, `configureVU`): per input `vuInPre`/`vuInGain` (before/after gain),
  `vuInDynIn`, `vuInGate`, `vuInComp`, `vuInDS`, `vuInDynOut`, `vuInPost` (after fader); the same
  pattern for players, virtuals and samples, plus `vuMasterDynIn/Out`. A PFL meter mode needs no DSP
  change, only the UI choosing another group.
- **The master has no tap after its fader** (both graphs): `vuMasterDynIn/Out` sit around the
  compressor, `vuMasterPre` after it (before balance and delay), and `vuMasterPost` right *in front
  of* the `Gain` with `@m.mix`/`@m.mute`. So `m.post`, the main L/R meter, is the level before the
  master fader [static; device: the meter stays put when the master fader is pulled down]. The mod's
  Both meter mode computes the level after it in the app (#134, [../mod.md](../mod.md)).
- **EQ**: 3 `EqBand`s + HPF per strip, keys `eq.b1-3.*`, `eq.hp.*`; app.js and the faderlink knob
  table know only b1-b3. The mod adds a fourth on both models (#25, [../mod.md](../mod.md)). A band is
  skipped while its gain is 0 (`!@...gain` in `bypass`); the band's own `bypass` key is not read.
  The lists of bands: 4 strips and 6 for the master (L, R of the main mix, the USB and the NDI
  mix-minus), 18 band blocks more in all on the XS; the full-size's `mixergraph.js` has 9 lists [static].

## Features in the graph

- **Pan laws**: mono mics use constant power (-3 dB in the centre); stereo strips use linear balance.
- **Solo**: overrides **headphone 1 only**; headphone 2 never hears solo. The mod makes it a
  per-headphone switch (#60, [../mod.md](../mod.md)).
- **Auto ducking** (`autoDucking`): mic 1 is the only trigger (threshold -25 dB). Everything else
  ducks by a fixed -15 dB (mic 2: attack/release 500 ms, hold 250 ms; others: plugin defaults).
  Nothing about it is adjustable in the UI. The mod makes all of it a setting (#18,
  [../mod.md](../mod.md)).
- **How the ducking blocks talk** [static, dspserver disassembly]: `AutoDuckSource` measures its
  buffer's peak each cycle and writes "above the threshold" (1/0) into a byte per group (0-3);
  `AutoDuck` reads that byte; `AutoDuckPrepare` only clears it while disabled. A source overwrites
  the byte, so with two sources in one group the one processed last decides; several trigger mics
  need one source on a mix of them (what #18 does).
- **Auto mix** (`amix`, `i.N.amix`, `i.N.amixweight`): mics only.
- **Auto gain** (`i.N.autogain`): holds the preamp at 10 dB while measuring, target offset -3.
- **Fade in/out** (`ctrl.fade.*`): all strips; `ctrl.fade.excl` keeps mic 1 out of the fade.
- **Censor**: `Bleep.sample.mute` mutes every strip and silences all pads except the bleep pad;
  `censorBleep` adds a 1 kHz sine at -20 dB on the samples bus.
- **Smart pad FX** on one mic (`fx.ch`): pitch shift, disguise (vocoder), telephone (HP 400 Hz /
  LP 7 kHz), delay, reverb. Stock's robot mode (`fx.voice.mode` 2 = `T_ROBOT`, size Small/Medium/Large
  as `fx.voice.ch.pitch` 7/2/-6, set by server.js from the pad's `fx.voice.robotSize`) is only the
  pitch shifter. The mod adds a comb filter after the voice effect: a `FeedbackDelay` of 5/8/12 ms
  with feedback 0.82/0.74/0.63, mixed back onto the voice, between a 150 Hz high-pass and a -6 dB
  high shelf at 3.5 kHz (`EqBand` kinds `T_HP` 4, `T_HIGHSHELF` 2; the graph defines `T_PEAK` 0,
  `T_LOWSHELF` 1, `T_LP` 3, `T_NOTCH` 5, `T_BP` 6) (#61, [../mod.md](../mod.md)) [static].
  A `Vocoder` with a square excitation at a fixed pitch (65-150 Hz, the disguise's analysis and
  gains) after the pitch shifter made speech unintelligible at every size [device, XS, #61's first try].
- **Intercom / mix-minus**: matrix `ctrl.intercom.<dest>.<src>.enable`, dest/src `1`, `2`
  (headphone/mic pairs), `u` USB, `n` NDI, `b` Bluetooth. `X.X.enable` puts destination X in
  intercom mode: it then hears only the sources enabled for it, and mic X is taken off master and
  the FX sends [guess on the intent, the routing itself is static]. `p.1.mixminus` / `v.N.mixminus`
  keep a Bluetooth/USB/NDI caller out of their own return feed. USB and NDI mix-minus feeds get the
  master EQ and compressor too.
- **Bluetooth out** is summed to mono and raised by +10 dB.
- **Headphone sends**: `a.N.send2usb` copies the headphone mix to USB out 3/4 (both headphones
  write the same slots, so headphone 2 wins if both are on; the screen allows one at a time). The
  mod gives each headphone its own pair, which the owner picks (#60, #418, [../mod.md](../mod.md)). `a.N.send2ndi` replaces the
  NDI out.
- **Headphone setup tone** (`ez.hp.play`): loops `/srv/bankPlayer/default/Mackie After Dark.wav`
  at -10 dB on both headphones.
- **USB out layout**: normally 1/2 = main mix (or the USB mix-minus), 3/4 = headphone send (the mod:
  each headphone on a pair of its own from 3/4 to 9/10, by default N on `3+2N`/`4+2N`, #60, #418).
  With `settings.rec.toComputer`: 1 mic 1, 2 mic 2, 3/4 player 1, 5/6 player 2, 7/8 samples,
  9/10 virtual 1, 11/12 virtual 2, 13/14 main mix.
- **Recording taps** (`settings.rec.*`): `bypassProc` records the raw source, `postFader` after the
  fader; `mtk` records 12 tracks + stereo to the file recorder.
- **NDI** (`settings.ndi.mode`): 1 mono, 2 stereo, 3 per-strip outputs ("Output 1-2" ... "11-12").

## Leftovers and oddities

- Master gate is commented out: `m.gate.*` keys are stored but do nothing (app.js hides the master's
  Gate tab, `Strip.haveGate`). The mod switches it on (#59).
- The compressor's hold parameter is not wired (Mackie's comment there doubts it is in the GUI).
- Reverb room size/damping mapping is marked by Mackie as still to verify (a TODO comment).
- A headphone volume line is commented out, with a TODO comment questioning whether it belongs there.

## Modding it

- Hook: `install/patch.py graph` patches `mixergraph-dlzlite.js` by anchor, `graph-full` the
  same for `mixergraph.js`, and both append `graph-mod/dlzmod-graph.js` (function declarations only: hoisted, so the patched lines can call
  them), keeps a `.orig`; the installer and the update check the anchors first. A changed graph
  needs a `dspserver` restart (audio drops briefly; an update applies at a start). Overwritten by a
  `dspserver` package update. Users: the EQ spectrum (#131), the master's gate and the limiter on
  the main out (#59, [../mod.md](../mod.md)).
- Compiled size, stock: 583 blocks on the XS, 676 on the full-size; the spectrum adds 95 on either
  (14 taps, the analyser), and the tap count is the same because the full-size has no virtual
  channels [static, `tests/graph-check.js`].
- Own state keys work: the hub stores and broadcasts any key, the graph binds to it, and an unset
  key leaves the block at its default (with several keys in one binding: until all are set). A Mod
  page toggle can thus drive a new block. Values are in the hub in real units (dB, ms, Hz: e.g.
  `m.gate.thresh` -45); app.js's widgets work in 0..1 and convert per key (`Data.setKeyConv`,
  createData's tables) [static].
- Own meters work the same way: `configureVU` takes any group name and makes a `VU` per name; the
  hub relays the VU message as it is, and app.js reads groups by name (#131: `dlzmod.rta`) [static].
- Headroom: answered by Q19 ([dspserver.md](dspserver.md)). Whether the full (non-"Economy")
  dynamics blocks are cheap enough: the master's `Gate` and the limiter's `Compressor` (#59) are the
  first; measure on the device.
- Candidates that are issues: reassigning faders (#23).
