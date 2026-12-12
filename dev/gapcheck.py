#!/usr/bin/env python3
"""Find gaps in a recording of a steady sine tone (DEV tool, standard library only).

  python dev/gapcheck.py REC_0001.wav [REC_0001_2.wav ...]   the pieces of one recording, in order
  python dev/gapcheck.py --channels 9,10 a.wav               scan these channels (1-based)
  python dev/gapcheck.py --self-test                         synthetic WAVs with injected gaps

Play a steady tone into the mixer (`dev/usbloop.py play 600 -20`, USB 1-2 = the computer channel),
record multitrack to the card under test, copy the WAV pieces to the PC and run this on them. A pure
sine obeys x[n] = c*x[n-1] - x[n-2] with c = 2*cos(w). A lost or repeated sample, a dropped block
or a run of digital silence breaks that, whatever the amplitude. Pieces are read as one stream, so a
loss at the 2 GB split shows too. Output: one line per event (position, kind, estimated samples
lost mod one tone period, length of a silent run) and a summary; exit 1 if any event was found.
Without --channels the channels that carry the tone are found on a 1 s block in the middle of the
first piece. Pure Python, so slow: expect about a minute per 10 minutes of 48 kHz audio per channel.
A header size of 0 or -1 (an unfinished file) reads to the end of the file.
"""
import argparse
import math
import os
import random
import struct
import sys
import tempfile

BLOCK = 48000          # frames per analysis block
REL_THRESHOLD = 0.002  # residual that counts as a break, of the block's peak
NOISE_FACTOR = 30      # ... or this many times the block's median residual, if larger
MIN_LEVEL = 0.001      # blocks quieter than this (of full scale) are not a tone
SILENT_RUN = 16        # samples of digital zero in a row that count as silence
MERGE = 4              # events closer than this many frames are one event
GUARD = 4              # samples left out next to an event before the phase fit
FIT = 220              # samples each side of an event for the phase fit (two tone periods)


def read_header(f):
    """Return (channels, rate, bytes per sample, data offset, data length or None)."""
    if f.read(4) != b"RIFF":
        raise ValueError("not a RIFF/WAV file")
    f.read(4)
    if f.read(4) != b"WAVE":
        raise ValueError("not a WAVE file")
    fmt = None
    while True:
        head = f.read(8)
        if len(head) < 8:
            raise ValueError("no data chunk")
        cid, size = head[:4], struct.unpack("<I", head[4:])[0]
        if cid == b"fmt ":
            body = f.read(size + (size & 1))
            tag, ch, rate, _, _, bits = struct.unpack("<HHIIHH", body[:16])
            if tag not in (1, 0xFFFE) or bits not in (16, 24, 32):
                raise ValueError("only 16/24/32-bit PCM is handled (tag %#x, %d bit)" % (tag, bits))
            fmt = (ch, rate, bits // 8)
        elif cid == b"data":
            if fmt is None:
                raise ValueError("data before fmt")
            length = None if size in (0, 0xFFFFFFFF) else size
            return fmt[0], fmt[1], fmt[2], f.tell(), length
        else:
            f.seek(size + (size & 1), 1)


def decode(chunk, nch, bps, ch, full_scale):
    """One channel of a block of interleaved frames as floats in -1..1."""
    fs = nch * bps
    n = len(chunk) // fs
    chunk = chunk[:n * fs]
    off = ch * bps
    if bps == 3:
        lo, mi, hi = chunk[off::fs], chunk[off + 1::fs], chunk[off + 2::fs]
        raw = [(h << 16) | (m << 8) | lo_ for lo_, m, h in zip(lo, mi, hi, strict=True)]
        return [(v - 0x1000000 if v >= 0x800000 else v) / full_scale for v in raw]
    code = "h" if bps == 2 else "i"
    return [v / full_scale for v in memoryview(chunk).cast(code)[ch::nch]]


def blocks(path, nch, bps, data_off, length, size):
    """Yield raw byte blocks of whole frames from one WAV piece."""
    left = size - data_off if length is None else min(length, size - data_off)
    fs = nch * bps
    with open(path, "rb") as f:
        f.seek(data_off)
        while left >= fs:
            raw = f.read(min(left, BLOCK * fs))
            if not raw:
                break
            left -= len(raw)
            yield raw[:len(raw) // fs * fs]


def tone_c(x):
    """Least-squares c of x[n-2] + x[n] = c*x[n-1]; None for a block too short or silent."""
    den = sum(b * b for b in x[1:-1])
    if den == 0:
        return None
    return sum(b * (a + c) for a, b, c in zip(x, x[1:], x[2:], strict=False)) / den


def tone_like(x):
    """True if the block is a tone: loud enough and the recurrence leaves a tiny residual in most of it
    (the median, so a gap inside the block does not hide the tone)."""
    peak = max(map(abs, x), default=0)
    c = tone_c(x) if len(x) > 8 else None
    if c is None or peak < MIN_LEVEL or abs(c) > 2.0001:
        return False
    res = [a + cc - c * b for a, b, cc in zip(x, x[1:], x[2:], strict=False)]
    return sorted(map(abs, res))[len(res) // 2] < REL_THRESHOLD * peak


def find_channels(path, nch, bps, data_off, length, size):
    """Channels (0-based) that carry a tone in a 1 s block in the middle of the piece."""
    fs = nch * bps
    total = (size - data_off if length is None else length) // fs
    start = max(0, total // 2 - BLOCK // 2)
    with open(path, "rb") as f:
        f.seek(data_off + start * fs)
        raw = f.read(BLOCK * fs)
    full = float(1 << (8 * bps - 1))
    return [ch for ch in range(nch) if tone_like(decode(raw, nch, bps, ch, full))]


def fit_phase(x, w, base):
    """Phase p of x[n] ~ A*sin(w*(base+n) + p) by least squares, or None for too few samples."""
    if len(x) < 40:
        return None
    ss = cc = cs = xc = xs = 0.0
    for n, v in enumerate(x):
        s, c = math.sin(w * (base + n)), math.cos(w * (base + n))
        ss += s * s
        cc += c * c
        cs += s * c
        xs += v * s
        xc += v * c
    det = ss * cc - cs * cs
    if abs(det) < 1e-9:
        return None
    a = (xs * cc - xc * cs) / det   # coefficient of sin
    b = (xc * ss - xs * cs) / det   # coefficient of cos
    return math.atan2(b, a)


def lost_samples(before, after, span):
    """Samples missing between two clean stretches span frames apart (phase jump, mod the tone's
    period), or None."""
    c = tone_c(before)
    if c is None or abs(c) >= 2:
        return None
    w = math.acos(c / 2)
    p0 = fit_phase(before, w, -len(before) - span)
    p1 = fit_phase(after, w, 0)
    if p0 is None or p1 is None:
        return None
    period = 2 * math.pi / w
    k = ((p1 - p0) / w) % period
    return k - period if k > period / 2 else k


def read_frames(heads, ch, first, count):
    """Channel ch (0-based) of frames first..first+count-1 of the pieces taken as one stream."""
    out, skip = [], first
    for _p, nch, _r, bps, off, length, size in heads:
        n = (size - off if length is None else min(length, size - off)) // (nch * bps)
        if skip >= n:
            skip -= n
            continue
        take = min(count - len(out), n - skip)
        with open(_p, "rb") as f:
            f.seek(off + skip * nch * bps)
            out += decode(f.read(take * nch * bps), nch, bps, ch, float(1 << (8 * bps - 1)))
        skip = 0
        if len(out) >= count:
            break
    return out


def refine(events, heads, ch):
    """Fill in the lost-sample estimate of each event from clean stretches either side of it."""
    for ev in events:
        first = max(0, ev[0] - GUARD - FIT)
        before = read_frames(heads, ch, first, ev[0] - GUARD - first)
        after = read_frames(heads, ch, ev[1] + 1 + GUARD, FIT)
        ev[3] = lost_samples(before, after, ev[1] + 1 + 2 * GUARD - ev[0]) if len(before) >= FIT // 2 else None


class Scanner:
    """Walks the blocks of one channel across pieces and collects the breaks."""

    def __init__(self):
        self.carry = []
        self.frame = 0           # frames consumed before the current block
        self.events = []         # [start, end, silent run length, lost samples or None]
        self.run_start = None    # open run of digital silence (global frame)
        self.tone_seen = False

    def block(self, x):
        ext = self.carry + x
        base = self.frame - len(self.carry)
        self.silence(x)
        c = tone_c(ext) if len(ext) > 8 else None
        peak = max(map(abs, x), default=0)
        if c is not None and peak >= MIN_LEVEL and abs(c) <= 2.0001:
            self.tone_seen = True
            self.residual_events(ext, base, c, peak)
        self.carry = ext[-2:]
        self.frame += len(x)

    def residual_events(self, ext, base, c, peak):
        res = [abs(a + cc - c * b) for a, b, cc in zip(ext, ext[1:], ext[2:], strict=False)]
        thr = max(REL_THRESHOLD * peak, NOISE_FACTOR * sorted(res)[len(res) // 2])
        hits = [i for i, r in enumerate(res) if r > thr]
        groups = []
        for i in hits:
            if groups and i - groups[-1][1] <= MERGE:
                groups[-1][1] = i
            else:
                groups.append([i, i])
        for lo, hi in groups:
            # res[i] belongs to the sample ext[i + 2]
            self.events.append([base + lo + 2, base + hi + 2, 0, None])

    def silence(self, x):
        """Track runs of exact zeros while the tone has been seen; open runs carry over blocks."""
        for i, v in enumerate(x):
            if v == 0:
                if self.run_start is None:
                    self.run_start = self.frame + i
            elif self.run_start is not None:
                self.close_run(self.frame + i)

    def close_run(self, end):
        length = end - self.run_start
        if length >= SILENT_RUN and self.tone_seen:
            self.events.append([self.run_start, end - 1, length, None])
        self.run_start = None

    def finish(self):
        if self.run_start is not None:
            self.close_run(self.frame)
        return merge_events(self.events)


def merge_events(events):
    """Join events that touch (a silent run and the breaks at its two edges)."""
    out = []
    for ev in sorted(events):
        if out and ev[0] - out[-1][1] <= MERGE:
            last = out[-1]
            last[1] = max(last[1], ev[1])
            last[2] = max(last[2], ev[2])
            if last[3] is None:
                last[3] = ev[3]
        else:
            out.append(list(ev))
    return out


def scan(paths, channels, say=print):
    """Scan the pieces in order; return {channel: events}. Channels are 1-based, None = detect."""
    heads = []
    for p in paths:
        with open(p, "rb") as f:
            heads.append((p,) + read_header(f) + (os.path.getsize(p),))
    p0, nch, rate, bps, off, length, size = heads[0]
    say("%d channels, %d Hz, %d bit, %d piece(s)" % (nch, rate, bps * 8, len(heads)))
    if channels is None:
        chs = find_channels(p0, nch, bps, off, length, size)
        say("tone found on channel(s): %s" % (", ".join(str(c + 1) for c in chs) or "none"))
    else:
        chs = [c - 1 for c in channels]
    if not chs:
        return {}, rate
    scanners = {c: Scanner() for c in chs}
    full = float(1 << (8 * bps - 1))
    for p, n2, r2, b2, off2, len2, size2 in heads:
        if (n2, r2, b2) != (nch, rate, bps):
            raise ValueError("%s: format differs from the first piece" % p)
        for raw in blocks(p, nch, bps, off2, len2, size2):
            for c in chs:
                scanners[c].block(decode(raw, nch, bps, c, full))
    result = {}
    for c, s in scanners.items():
        result[c + 1] = s.finish()
        refine(result[c + 1], heads, c)
    for c, s in scanners.items():
        say("channel %d: %d frames = %.1f s" % (c + 1, s.frame, s.frame / rate))
    return result, rate


def describe(ev, rate):
    start, end, silent, lost = ev
    kind = "silence %d samples" % silent if silent else "break"
    est = "" if lost is None else ", phase jump = %+.1f samples (mod tone period)" % lost
    return "frame %d..%d (%.3f s): %s%s" % (start, end, start / rate, kind, est)


def report(result, rate, say=print):
    total = 0
    for ch, events in sorted(result.items()):
        for ev in events:
            say("channel %d: %s" % (ch, describe(ev, rate)))
        total += len(events)
    say("%d event(s)" % total if total else "no gaps found")
    return total


def write_wav(path, chans, rate=48000, bps=3, unfinished=False):
    """Write channel lists (floats -1..1) as an extensible PCM WAV; used by the self test."""
    nch, n = len(chans), len(chans[0])
    full = (1 << (8 * bps - 1)) - 1
    body = bytearray()
    for i in range(n):
        for ch in chans:
            body += int(round(ch[i] * full)).to_bytes(bps, "little", signed=True)
    fmt = struct.pack("<HHIIHHHHI", 0xFFFE, nch, rate, rate * nch * bps, nch * bps, bps * 8, 22, bps * 8, 0)
    fmt += b"\x01\x00\x00\x00\x00\x00\x10\x00\x80\x00\x00\xaa\x00\x38\x9b\x71"
    size = 0xFFFFFFFF if unfinished else len(body)
    with open(path, "wb") as f:
        f.write(b"RIFF" + struct.pack("<I", 4 + 8 + len(fmt) + 8 + len(body)) + b"WAVE")
        f.write(b"fmt " + struct.pack("<I", len(fmt)) + fmt)
        f.write(b"data" + struct.pack("<I", size) + bytes(body))


def tone(n, start=0, freq=440.0, rate=48000, amp=0.25):
    return [amp * math.sin(2 * math.pi * freq * (start + i) / rate) for i in range(n)]


def self_test():
    """Clean pieces give no event; a removed block, a zeroed block and a loss at the split are found."""
    total = 200000
    full = tone(total)
    rnd = random.Random(1)
    noise = [rnd.uniform(-0.01, 0.01) for _ in range(total)]
    problems = []
    with tempfile.TemporaryDirectory() as d:
        a, b, c = (os.path.join(d, n) for n in ("a.wav", "b.wav", "c.wav"))
        write_wav(a, [full[:120000], noise[:120000]] + [[0.0] * 120000] * 2)
        write_wav(b, [full[120000:], noise[120000:]] + [[0.0] * 80000] * 2, unfinished=True)
        quiet = scan([a, b], None, say=lambda s: None)[0]
        if quiet != {1: []}:
            problems.append("clean pieces: expected no events on channel 1 only, got %r" % quiet)
        # 37 samples removed at 60000, 480 zeroed at 90000, 5 lost at the split (120000)
        bad = full[:60000] + full[60037:90000] + [0.0] * 480 + full[90480:]
        bad = bad[:120000 - 37] + bad[120000 - 37 + 5:]
        n = len(bad)
        write_wav(c, [bad, noise[:n]] + [[0.0] * n] * 2)
        found = scan([c], None, say=lambda s: None)[0].get(1, [])
        starts = [ev[0] for ev in found]
        want = [60000, 90000 - 37, 120000 - 37]
        if len(found) != 3 or any(abs(s - w) > 6 for s, w in zip(starts, want, strict=True)):
            problems.append("injected gaps: expected 3 events near %r, got %r" % (want, found))
        elif abs(abs(found[0][3]) - 37) > 1.5 or found[1][2] != 480 or abs(abs(found[2][3]) - 5) > 1.5:
            problems.append("injected gaps: sizes off: %r" % found)
    for p in problems:
        print("FAIL", p)
    print("self test: FAILED" if problems else "self test: ok")
    return 1 if problems else 0


def main():
    ap = argparse.ArgumentParser(description="Find gaps in a recorded sine tone.")
    ap.add_argument("files", nargs="*", help="the WAV pieces of one recording, in order")
    ap.add_argument("--channels", help="1-based channels to scan, e.g. 9,10 (default: find the tone)")
    ap.add_argument("--self-test", action="store_true", help="run on synthetic WAVs and exit")
    args = ap.parse_args()
    if args.self_test:
        return self_test()
    if not args.files:
        ap.error("no files")
    chans = [int(c) for c in args.channels.split(",")] if args.channels else None
    try:
        out = scan(args.files, chans)
    except (OSError, ValueError) as e:
        print("gapcheck: %s" % e, file=sys.stderr)
        return 2
    if not out[0]:
        print("gapcheck: no channel carries the tone; check the tone is playing and the level", file=sys.stderr)
        return 2
    return 1 if report(out[0], out[1]) else 0


if __name__ == "__main__":
    sys.exit(main())
