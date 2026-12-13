#!/usr/bin/env python3
"""Original background score for the Trust Match × LOOPA showcase – synthesised from scratch (no samples, no
third-party recordings), so there is no licence to clear: the music is an original work made for this video.

96 BPM, D major, one chord per bar (2.5 s): Dmaj9 – Bm9 – Gmaj9(#11) – A9sus4. Warm detuned pad, soft FM-bell
arpeggio with ping-pong delay, sub bass, light four-on-the-floor pulse, airy hats, a whoosh into every scene change
(the video's scenes start on bar lines) and a quiet outro on the tonic.

Usage:  python3 showcase/music/compose.py full   out/music-full.wav     (86.0 s)
        python3 showcase/music/compose.py teaser out/music-teaser.wav   (17.5 s)
Requires numpy + scipy.
"""
import sys
import wave
import numpy as np
from scipy import signal

SR = 48000
BPM = 96
BEAT = 60 / BPM
BAR = 4 * BEAT  # 2.5 s
rng = np.random.default_rng(7)

CHORDS = [
    ([50, 57, 61, 64, 66], 38),  # Dmaj9
    ([47, 54, 57, 61, 62], 35),  # Bm9
    ([43, 50, 54, 57, 61], 31),  # Gmaj9(#11)
    ([45, 52, 55, 59, 62], 33),  # A9sus4
]
ARP_TONES = [
    [62, 66, 69, 73, 76, 73, 69, 66],
    [59, 62, 66, 69, 73, 69, 66, 62],
    [55, 59, 62, 66, 69, 66, 62, 59],
    [57, 62, 64, 67, 71, 67, 64, 62],
]


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def env_adsr(n, a, d, s, r, sustain_len):
    """attack/decay/sustain-level/release in seconds; sustain_len = seconds before release starts"""
    t = np.arange(n) / SR
    e = np.where(t < a, t / max(a, 1e-4), 1.0)
    dec = (t >= a) & (t < a + d)
    e[dec] = 1 - (1 - s) * (t[dec] - a) / d
    e[(t >= a + d)] = s
    rel = t >= sustain_len
    e[rel] = s * np.exp(-(t[rel] - sustain_len) / r)
    return e


def lowpass(x, fc, order=2):
    b, a = signal.butter(order, fc / (SR / 2), 'low')
    return signal.lfilter(b, a, x)


def highpass(x, fc, order=2):
    b, a = signal.butter(order, fc / (SR / 2), 'high')
    return signal.lfilter(b, a, x)


def bandpass(x, f1, f2, order=2):
    b, a = signal.butter(order, [f1 / (SR / 2), f2 / (SR / 2)], 'band')
    return signal.lfilter(b, a, x)


def add(buf, x, start, gain=1.0, pan=0.0):
    i = int(round(start * SR))
    if i >= buf.shape[1]:
        return
    j = min(buf.shape[1], i + len(x))
    x = x[: j - i]
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    buf[0, i:j] += x * gain * l * 1.4142
    buf[1, i:j] += x * gain * r * 1.4142


def pad_note(f, dur, bright):
    n = int((dur + 1.6) * SR)
    t = np.arange(n) / SR
    x = np.zeros(n)
    for cents, ph in ((-7, 0.0), (0, 0.33), (7, 0.71)):
        ff = f * 2 ** (cents / 1200)
        x += signal.sawtooth(2 * np.pi * ff * t + ph * 2 * np.pi)
    x /= 3
    x = lowpass(x, 700 + 1500 * bright, 2)
    x *= env_adsr(n, 0.9, 0.6, 0.8, 0.9, dur)
    x *= 1 + 0.06 * np.sin(2 * np.pi * 0.23 * t + f)
    return x


def bell(f, dur=1.6, index=2.2, decay=0.55):
    n = int(dur * SR)
    t = np.arange(n) / SR
    mod = index * np.exp(-t / 0.25) * np.sin(2 * np.pi * f * 3.5 * t)
    x = np.sin(2 * np.pi * f * t + mod) + 0.25 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / 0.2)
    a = np.minimum(1, t / 0.004)
    return x * a * np.exp(-t / decay)


def kick():
    n = int(0.5 * SR)
    t = np.arange(n) / SR
    f = 44 + 70 * np.exp(-t / 0.045)
    ph = 2 * np.pi * np.cumsum(f) / SR
    x = np.sin(ph) * np.exp(-t / 0.24)
    click = lowpass(rng.standard_normal(n), 3000) * np.exp(-t / 0.004) * 0.25
    return x + click


def clap():
    n = int(0.4 * SR)
    t = np.arange(n) / SR
    nz = bandpass(rng.standard_normal(n), 900, 5000)
    e = np.zeros(n)
    for k, d in enumerate((0.0, 0.011, 0.022)):
        m = t >= d
        e[m] += np.exp(-(t[m] - d) / (0.009 if k < 2 else 0.16))
    return nz * e * 0.6


def hat(open_=False):
    n = int((0.25 if open_ else 0.08) * SR)
    t = np.arange(n) / SR
    return highpass(rng.standard_normal(n), 7500) * np.exp(-t / (0.06 if open_ else 0.018))


def whoosh(length=1.2):
    n = int(length * SR)
    t = np.arange(n) / SR
    nz = rng.standard_normal(n)
    # rising band-pass sweep, built in blocks
    out = np.zeros(n)
    blocks = 24
    for b in range(blocks):
        s, e = b * n // blocks, (b + 1) * n // blocks
        fc = 300 * (24 ** (b / blocks))
        out[s:e] = bandpass(nz[max(0, s - 2000):e], fc * 0.6, min(fc * 1.6, 20000))[-(e - s):]
    env = (t / length) ** 2.2
    env *= np.minimum(1, (length - t) / 0.05)
    return out * env


def boom():
    n = int(3.0 * SR)
    t = np.arange(n) / SR
    f = 32 + 40 * np.exp(-t / 0.12)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.9)
    x += lowpass(rng.standard_normal(n), 400) * np.exp(-t / 0.5) * 0.3
    return x


def reverb_ir(rt=3.2):
    n = int(rt * SR)
    t = np.arange(n) / SR
    irs = []
    for _ in range(2):
        nz = rng.standard_normal(n) * np.exp(-6.9 * t / rt)
        nz = lowpass(nz, 6000)
        nz[: int(0.012 * SR)] *= np.linspace(0, 1, int(0.012 * SR))
        irs.append(nz / np.sqrt(np.sum(nz ** 2)))
    return irs


def pingpong(x_st, delay, fb=0.38, n_taps=6):
    out = np.zeros_like(x_st)
    d = int(delay * SR)
    for k in range(1, n_taps + 1):
        g = fb ** k
        ch = k % 2
        src = lowpass(x_st[0] + x_st[1], 4500 - 400 * k) * 0.5
        out[ch, k * d:] += src[: out.shape[1] - k * d] * g
    return out


def compose(kind):
    full = kind == 'full'
    length = 86.0 if full else 17.5
    nbars = int(np.ceil(length / BAR)) + 1
    N = int((length + 4) * SR)
    pad = np.zeros((2, N))
    arp = np.zeros((2, N))
    bass = np.zeros((2, N))
    drums = np.zeros((2, N))
    fx = np.zeros((2, N))
    duck = np.ones(N)

    if full:
        # bar indices (2.5 s each): scene changes at 2,6,9,14,17,20,23,26,29,31
        scene_bars = [2, 6, 9, 14, 17, 20, 23, 26, 29, 31]
        drums_on = lambda b: (6 <= b < 26) or (29 <= b < 31)
        hats_on = lambda b: (9 <= b < 26) or (29 <= b < 31)
        clap_on = lambda b: (14 <= b < 26) or (29 <= b < 31)
        arp_on = lambda b: 2 <= b < 33
        bass_on = lambda b: 2 <= b < 33
        bright = lambda b: min(1.0, 0.25 + b / 18)
        end_bar = 31
    else:
        # teaser: cuts on bars 1, 3, 4 and the outro on bar 5 (12.5 s)
        scene_bars = [1, 3, 4, 5]
        drums_on = lambda b: 1 <= b < 5
        hats_on = lambda b: 2 <= b < 5
        clap_on = lambda b: 2 <= b < 5
        arp_on = lambda b: b < 6
        bass_on = lambda b: 1 <= b < 6
        bright = lambda b: 0.55 + 0.1 * b
        end_bar = 5

    for b in range(nbars):
        t0 = b * BAR
        if t0 > length:
            break
        notes, root = CHORDS[b % 4] if b < end_bar else CHORDS[0]
        last = b >= end_bar
        dur = BAR * (2.6 if last else 1.0)
        if b > end_bar:
            continue
        for k, m in enumerate(notes):
            add(pad, pad_note(hz(m), dur, bright(b)), t0, 0.13, pan=(k - 2) * 0.28)
        if bass_on(b) or last:
            n = int((dur + 0.8) * SR)
            tt = np.arange(n) / SR
            x = np.sin(2 * np.pi * hz(root) * tt) + 0.18 * np.sin(2 * np.pi * 2 * hz(root) * tt)
            add(bass, x * env_adsr(n, 0.04, 0.3, 0.85, 0.5, dur - 0.05), t0, 0.11)
        if arp_on(b) and not last:
            seq = ARP_TONES[b % 4]
            up = 12 if (full and 17 <= b < 23 and b % 2 == 1) else 0
            for i in range(8):
                vel = 0.55 + 0.25 * (i % 2 == 0) + (0.15 if i == 0 else 0)
                add(arp, bell(hz(seq[i] + up)), t0 + i * BEAT / 2, 0.10 * vel, pan=0.35 * np.sin(i * 1.3 + b))
        if b < 2 and full:
            # intro: sparse bells on the tonic chord
            for i, m in enumerate([74, 81, 78, 73]):
                add(arp, bell(hz(m), 3.0, 1.6, 1.2), t0 + i * BEAT, 0.07, pan=[-.4, .4, -.2, .2][i])
        if last:
            for i, m in enumerate([74, 78, 81, 86]):
                add(arp, bell(hz(m), 4.0, 1.4, 1.6), t0 + 0.4 + i * BEAT * 0.75, 0.065, pan=[-.3, .3, -.15, .15][i])
        if drums_on(b):
            for q in range(4):
                tq = t0 + q * BEAT
                add(drums, kick(), tq, 0.24)
                i0 = int(tq * SR)
                L = int(0.32 * SR)
                if i0 + L < N:
                    duck[i0:i0 + L] = np.minimum(duck[i0:i0 + L], 0.55 + 0.45 * (np.arange(L) / L) ** 0.6)
                if clap_on(b) and q in (1, 3):
                    add(drums, clap(), tq, 0.16, pan=0.05)
        if hats_on(b):
            for s16 in range(16):
                ts = t0 + s16 * BEAT / 4
                if s16 % 4 == 2:
                    add(drums, hat(open_=(s16 == 14)), ts, 0.075, pan=0.25)
                elif s16 % 2 == 1:
                    add(drums, hat(), ts, 0.03, pan=-0.2)

    # whooshes into scene changes, low booms at the opening and at the outro
    for sb in scene_bars:
        add(fx, whoosh(1.4), sb * BAR - 1.4, 0.10, pan=0.0)
    add(fx, boom(), 0.0, 0.30)
    add(fx, boom(), end_bar * BAR, 0.26)

    # sidechain feel on pad and bass
    pad *= duck
    bass *= duck

    # reverb send
    irL, irR = reverb_ir(3.4)
    send = pad * 0.55 + arp * 0.9 + fx * 0.3 + drums * 0.08
    mono = send[0] + send[1]
    wet = np.stack([signal.fftconvolve(mono, irL)[:N], signal.fftconvolve(mono, irR)[:N]]) * 0.35
    delay = pingpong(arp, 3 * BEAT / 4) * 0.55

    mix = pad + arp + bass + drums + fx * 0.9 + wet + delay
    mix = np.stack([highpass(mix[0], 28), highpass(mix[1], 28)])
    # gentle glue: soft-knee saturation
    mix = np.tanh(mix * 1.15) / 1.15
    # fades
    n_len = int(length * SR)
    mix = mix[:, :n_len]
    t = np.arange(n_len) / SR
    fade_in = np.minimum(1, t / 0.25)
    fade_out = np.clip((length - t) / (3.0 if full else 1.4), 0, 1) ** 1.5
    mix *= fade_in * fade_out
    # loudness: RMS ≈ -17 dBFS over the music, peak ≤ -1 dBFS
    rms = np.sqrt(np.mean(mix[:, int(5 * SR): int((length - 5) * SR)] ** 2))
    mix *= 10 ** (-17 / 20) / max(rms, 1e-6)
    peak = np.max(np.abs(mix))
    if peak > 10 ** (-1 / 20):
        mix *= 10 ** (-1 / 20) / peak
    return mix


def write_wav(path, x):
    pcm = (np.clip(x.T, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


if __name__ == '__main__':
    kind = sys.argv[1] if len(sys.argv) > 1 else 'full'
    out = sys.argv[2] if len(sys.argv) > 2 else f'music-{kind}.wav'
    write_wav(out, compose(kind))
    print('✓', out)
