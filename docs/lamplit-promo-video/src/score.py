"""LAMPLIT KEY promo - score and sound design, all synthesised from closed-form functions of time
(measure_plan / Umbra spirit): kick = sin(2*pi*int(f0 + df*exp(-k t))), bells = FM, pads = detuned saws, rain =
filtered noise + Poisson droplets, thunder = noise cracks + rolling sub bursts, morse = gated sines.

Everything that has a time reads it from cues.py, the same file the renderer reads, so picture and sound cannot drift.
The hardware sounds (key, sounder, relay, lamp, tape, ambience) are the game's own samples from lamplit-key/public/audio.

    python score.py            ->  out/score.wav (48 kHz stereo, 13.000 s)
"""
import os
import sys
from pathlib import Path

import numpy as np
import scipy.io.wavfile as wf
import scipy.signal as ss

import cues as Q

ROOT = Path(__file__).resolve().parent.parent
SR = 48000
N = int(round((Q.DUR + 1.0) * SR))        # 1 s of tail room for reverb, trimmed at the end
RNG = np.random.default_rng(20261217)
TAU = 2 * np.pi


# ------------------------------------------------------------------ tiny DSP kit
def T(d):
    return np.arange(int(d * SR)) / SR


def sos(kind, fc, order=2):
    return ss.butter(order, fc, kind, fs=SR, output="sos")


def lp(x, fc, o=2):
    return ss.sosfilt(sos("low", fc, o), x)


def hp(x, fc, o=2):
    return ss.sosfilt(sos("high", fc, o), x)


def bp(x, lo, hi, o=2):
    return ss.sosfilt(sos("band", [lo, hi], o), x)


def noise(n):
    return RNG.standard_normal(n)


def smooth(x, ms):
    k = max(1, int(ms * SR / 1000))
    return np.convolve(x, np.ones(k) / k, mode="same")


class Bus:
    def __init__(self):
        self.L = np.zeros(N)
        self.R = np.zeros(N)

    def put(self, sig, t, g=1.0, pan=0.0):
        i = int(round(t * SR))
        if i >= N or i + len(sig) <= 0:
            return
        a, b = max(i, 0), min(i + len(sig), N)
        s = sig[a - i:b - i] * g
        th = (pan + 1) * np.pi / 4
        self.L[a:b] += s * np.cos(th)
        self.R[a:b] += s * np.sin(th)

    def put_st(self, l, r, t, g=1.0):
        i = int(round(t * SR))
        if i >= N:
            return
        b = min(i + len(l), N)
        self.L[i:b] += l[:b - i] * g
        self.R[i:b] += r[:b - i] * g

    def scale(self, env):
        self.L *= env
        self.R *= env


def sample(name):
    sr, x = wf.read(ROOT / "assets" / "sfx" / f"{name}.wav")
    x = x.astype(np.float64) / (32768.0 if x.dtype == np.int16 else 1.0)
    return x


# ------------------------------------------------------------------ voices
def kick(w=1.0, f0=38.0, df=85.0, k=28.0, dec=0.28, length=0.7):
    t = T(length)
    ph = TAU * (f0 * t + df * (1 - np.exp(-k * t)) / k)        # integral of f0 + df*exp(-k t)
    body = np.sin(ph) * np.exp(-t / dec)
    click = lp(noise(len(t)), 3500) * np.exp(-t / 0.004) * 0.35
    return w * (body + click)


def heart():
    lub = kick(0.95, 40, 55, 30, 0.16, 0.5)
    dub = np.zeros(int(0.7 * SR))
    d2 = kick(0.55, 46, 50, 32, 0.12, 0.4)
    dub[: len(lub)] += lub
    o = int(0.27 * SR)
    dub[o:o + len(d2)] += d2[: len(dub) - o]
    return dub


def snare(w=1.0, ghost=False):
    t = T(0.35)
    n = bp(noise(len(t)), 1800, 7500) * np.exp(-t / (0.05 if ghost else 0.11))
    body = np.sin(TAU * (170 + 60 * np.exp(-t * 60)) * t) * np.exp(-t / 0.05)
    snap = hp(noise(len(t)), 3000) * np.exp(-t / 0.006) * 0.6
    return w * (0.9 * n + 0.55 * body + snap) * (0.45 if ghost else 1.0)


def tick(w=1.0, f=7500):
    t = T(0.06)
    return w * hp(noise(len(t)), f) * np.exp(-t / 0.012)


def metal_hit(w=1.0, base=187.0, dec=1.0):
    t = T(2.4)
    y = np.zeros_like(t)
    for r, a, tau in [(1.0, 1.0, 1.0), (1.77, .8, .8), (2.79, .6, .65), (4.34, .45, .5), (6.9, .3, .35), (11.3, .2, .2)]:
        y += a * np.sin(TAU * base * r * t + r) * np.exp(-t / (tau * dec))
    return w * y * 0.25


def boom(w=1.0, long=True):
    t = T(4.0 if long else 1.6)
    sub = np.sin(TAU * (31 * t + 42 * (1 - np.exp(-5 * t)) / 5)) * np.exp(-t / (1.0 if long else 0.5))
    body = lp(noise(len(t)), 320) * np.exp(-t / 0.35)
    crack = hp(noise(len(t)), 1800) * np.exp(-t / 0.03)
    m = np.zeros(len(t))
    mh = metal_hit(1.0, 150, 1.4)[: len(t)]
    m[: len(mh)] = mh
    return w * (1.0 * sub + 0.85 * body + 0.55 * crack) + 0.6 * w * m * np.exp(-t / 1.2)


def bell(f, dur=3.0, idx=2.6, tau=1.6, ratio=2.41):
    t = T(dur)
    mod = idx * np.exp(-t / 0.45) * np.sin(TAU * ratio * f * t)
    y = np.sin(TAU * f * t + mod) * np.exp(-t / tau)
    y += 0.35 * np.sin(TAU * 2 * f * t) * np.exp(-t / (tau * 0.45))
    a = int(0.002 * SR)
    y[:a] *= np.linspace(0, 1, a)
    return y


def pluck(f, dur=0.7, bright=1.0):
    t = T(dur)
    ph = TAU * f * t
    y = (np.sin(ph) + 0.5 * np.sin(2 * ph) + 0.33 * np.sin(3 * ph) + 0.22 * np.sin(4 * ph) * bright + 0.12 * np.sin(5 * ph) * bright)
    y *= np.exp(-t / 0.26)
    y += 0.6 * np.sin(TAU * 2.0 * f * t + 1.5 * np.exp(-t / 0.05) * np.sin(TAU * 3 * f * t)) * np.exp(-t / 0.18)
    a = int(0.0015 * SR)
    y[:a] *= np.linspace(0, 1, a)
    return y


def saw_voice(f_inst):
    ph = np.cumsum(f_inst) / SR
    return 2 * (ph % 1.0) - 1


def strings(notes, dur, att=0.5, rel=0.8, bright=0.5, vib=0.0035):
    """Detuned saw ensemble (L, R). `bright` crossfades a dark and a bright low-pass."""
    t = T(dur)
    L = np.zeros_like(t)
    R = np.zeros_like(t)
    vibr = vib * np.sin(TAU * 5.1 * t) * np.clip((t - 0.35) / 0.8, 0, 1)
    for f in notes:
        for cents, pan in [(-9, -0.6), (0, 0.0), (9, 0.6)]:
            fi = f * 2 ** (cents / 1200) * (1 + vibr)
            v = saw_voice(fi)
            L += v * np.cos((pan + 1) * np.pi / 4)
            R += v * np.sin((pan + 1) * np.pi / 4)
    env = np.minimum(np.clip(t / att, 0, 1), np.clip((dur - t) / rel, 0, 1)) ** 1.5
    out = []
    for ch in (L, R):
        dark, lite = lp(ch, 700), lp(ch, 3200)
        out.append((dark * (1 - bright) + lite * bright) * env / (3 * len(notes)))
    return out


def vox(notes, dur, att=0.6, rel=0.8):
    """Ghost choir: saws through 'ah' formants (700 / 1220 / 2600 Hz)."""
    t = T(dur)
    src = np.zeros_like(t)
    vibr = 0.004 * np.sin(TAU * 5.4 * t + 1.0)
    for f in notes:
        src += saw_voice(f * (1 + vibr)) + saw_voice(f * 1.004 * (1 + vibr))
    y = 1.0 * bp(src, 620, 780) + 0.55 * bp(src, 1100, 1350) + 0.2 * bp(src, 2400, 2800)
    env = np.minimum(np.clip(t / att, 0, 1), np.clip((dur - t) / rel, 0, 1)) ** 1.6
    return y * env / (2 * len(notes))


def thunder(w=1.0, dur=4.2):
    """crack + rolling rumble. Returns (L, R)."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    outs = []
    for ch in range(2):
        crack = hp(noise(n), 1400) * np.exp(-t / 0.045) * 1.0
        crack += hp(noise(n), 900) * np.exp(-np.clip(t - 0.11, 0, None) / 0.06) * (t > 0.11) * 0.5
        rumble = np.zeros(n)
        for off, g, tau in [(0.02, 1.0, 0.9), (0.28, 0.75, 0.8), (0.62, 0.6, 0.9), (1.0, 0.45, 1.0), (1.5, 0.3, 0.9)]:
            e = np.clip((t - off) / 0.05, 0, 1) * np.exp(-np.clip(t - off, 0, None) / tau)
            rumble += g * e * lp(noise(n), 160 + 90 * RNG.random(), 3)
        out = 0.9 * crack + 3.2 * rumble
        outs.append(out)
    sub = np.sin(TAU * (34 * t + 12 * (1 - np.exp(-3 * t)) / 3)) * np.exp(-t / 1.1)
    return w * (outs[0] + 0.7 * sub), w * (outs[1] + 0.7 * sub)


def riser(dur, w=1.0):
    """filtered noise whose centre frequency climbs, + a rising tone. Ends abruptly (the caller leaves a gap)."""
    t = T(dur)
    x = noise(len(t))
    centres = [250, 500, 1000, 2000, 4000, 8000]
    y = np.zeros_like(t)
    for i, c in enumerate(centres):
        band = bp(x, c * 0.7, min(c * 1.4, 20000))
        pos = (i + 0.0) / (len(centres) - 1)
        wgt = np.exp(-((t / dur - pos) ** 2) / (2 * 0.22 ** 2))
        y += band * wgt
    tone = np.sin(TAU * np.cumsum(180 * 2 ** (t / dur * 3.2)) / SR)
    env = (t / dur) ** 2.2
    return w * (y * env * 1.4 + 0.25 * tone * env)


def morse_tone(dur, f, atk=0.0012):
    t = T(dur)
    ph = TAU * f * t
    y = np.sin(ph) + 0.20 * np.sin(2 * ph) + 0.08 * np.sin(3 * ph)
    k = max(2, int(atk * SR))
    e = np.ones(len(t))
    e[:k] = 0.5 - 0.5 * np.cos(np.pi * np.arange(k) / k)
    e[-k:] = e[:k][::-1]
    return y * e


def rain_bed(dur):
    """muffled -> open rain: hiss + Poisson droplets + low roof rumble, stereo-decorrelated."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    outs = []
    for ch in range(2):
        hiss = bp(noise(n), 1200, 9500, 2) * 0.55
        imp = np.zeros(n)
        k = int(380 * dur)
        idx = RNG.integers(0, n, k)
        imp[idx] = RNG.random(k) ** 2 * 2.2
        drops = bp(imp, 2200, 7000, 2) * 1.8
        roof = lp(noise(n), 260, 2) * 0.9 + lp(noise(n), 70, 2) * 0.8
        full = hiss + drops + roof * 0.8
        muff = lp(full, 1100, 2)
        w = np.clip(t / 0.85, 0, 1) ** 1.2
        outs.append(muff * (1 - w) + full * w)
    return outs


# ------------------------------------------------------------------ the mix
def build():
    dry, rev = Bus(), Bus()
    music, perc, sfxb, morse, rainb = Bus(), Bus(), Bus(), Bus(), Bus()

    def V(bus, sig, t, g=1.0, pan=0.0, send=0.0):
        bus.put(sig, t, g, pan)
        if send:
            rev.put(sig, t, g * send, pan)

    # ---- rain (the whole piece)
    rl, rr = rain_bed(Q.DUR + 0.9)
    rainb.put_st(rl, rr, 0.0, 0.34)

    # ---- thunder, each on its flash frame
    for t, tint, s in Q.STRIKES:
        l, r = thunder(1.0, 4.2 if s > 0.5 else 2.6)
        rainb.put_st(l, r, t, 0.55 * s + 0.1)
        rev.put_st(l, r, t, 0.25 * s)

    # ---- drone: D1 + Eb1 beating (2.2 Hz) that opens up
    t = T(Q.DUR + 0.9)
    d = np.sin(TAU * 36.71 * t) + 0.35 * np.sin(TAU * 73.42 * t + 0.4)
    eb = np.sin(TAU * 38.89 * t) * np.clip((t - 2.6) / 1.4, 0, 1) * np.clip((6.6 - t) / 0.6, 0, 1)
    swell = 0.35 + 0.65 * np.clip((t - 0.2) / 3.0, 0, 1)
    swell *= 1 + 0.5 * np.clip((t - 6.4) / 0.2, 0, 1) * np.clip((11.2 - t) / 0.6, 0, 1)
    music.put(lp((d + 0.8 * eb) * swell, 160), 0.0, 0.50)

    # ---- pads per chord (cues.CHORDS)
    D2, A2, D3, F3, A3 = 73.42, 110.0, 146.83, 174.61, 220.0
    notes = {
        "Dm": [D2, A2, D3, F3],
        "Dm_Eb": [D2, A2, 155.56, F3, 233.08],               # D minor with the b2 pressing on the root
        "Bb": [58.27, 87.31, 116.54, 146.83, 174.61, 233.08],  # the lamp catches: Bb major lift
        "Gm_A": [98.0, 146.83, 196.0, 233.08],
        "D": [D2, A2, D3, 185.0, 220.0, 293.66],             # D major: grey dawn
    }
    segs = [(0.0, 3.2 + 0.4, "Dm", 0.4), (3.2, 6.4 + 0.4, "Dm_Eb", 0.55), (6.4, 9.6 + 0.3, "Bb", 0.8), (9.6, 11.2 + 0.4, "Gm_A", 0.7), (11.2, 13.9, "D", 0.85)]
    for a, b, name, br in segs:
        l, r = strings(notes[name], b - a, att=0.55 if a else 1.2, rel=0.5, bright=br)
        music.put_st(l, r, a, 0.34)
        rev.put_st(l, r, a, 0.22)
    # ghost choir over the operative's tension and again under the lockup
    for a, b, ch in [(3.2, 6.7, [D3, 155.56, A3]), (11.2, 13.9, [D3, 185.0, A3])]:
        v = vox(ch, b - a, 0.8, 0.5)
        music.put(v, a, 0.5, 0.0)
        rev.put(v, a, 0.4)

    # ---- bass line (8ths) under reveal + ladder
    def bass(f, dur=0.36):
        tt = T(dur)
        y = lp(saw_voice(np.full(len(tt), f)), 420, 2) * np.exp(-tt / 0.28) + np.sin(TAU * f * tt) * np.exp(-tt / 0.3)
        return y * np.minimum(1, tt / 0.004)
    for a, b, f in [(6.4, 8.0, 58.27), (8.0, 8.8, 49.0), (8.8, 9.6, 55.0)]:
        for i in range(int(round((b - a) / 0.4))):
            music.put(bass(f), a + 0.4 * i, 0.55)
    for a, f in [(9.6, 49.0), (10.4, 55.0)]:
        music.put(bass(f, 0.7), a, 0.45)

    # ---- heartbeat, clock, kicks, snares
    hb = heart()
    for tt_ in Q.HEARTS:
        perc.put(hb, tt_, 0.62)
    for i, tt_ in enumerate(Q.CLOCK):
        perc.put(tick(0.5 + 0.4 * (i == 0), 6200), tt_, 0.22, pan=-0.2 + 0.4 * (i % 2))
    for i, tt_ in enumerate(Q.KICKS):
        w = 1.0 if tt_ < 9.6 else 0.7
        perc.put(kick(1.0), tt_, 0.78 * w)
    for tt_ in np.arange(6.6, 9.6, 0.2):
        perc.put(tick(0.5 + 0.3 * ((round(tt_ * 5)) % 2 == 0), 8000), float(tt_), 0.2, pan=0.15)
    for tt_ in Q.SNARES:
        ghost = tt_ not in (7.2, 8.8)
        V(perc, snare(1.0, ghost), tt_, 0.33 if ghost else 0.62, pan=0.05, send=0.28)
    # snare roll into the reveal (accelerating)
    for i, tt_ in enumerate(Q.ROLL):
        V(perc, snare(1.0, True), tt_, 0.14 + 0.025 * i, send=0.2)

    # ---- risers (end 40 ms before the hit they lead into) and hits
    for end, dur in [(3.96, 0.7), (Q.SCENES["reveal"][0] - 0.04, 0.62), (7.16, 0.34), (Q.SCENES["key"][0] - 0.04, 0.5), (Q.SCENES["lock"][0] - 0.04, 0.55)]:
        V(sfxb, riser(dur, 1.0), end - dur, 0.30, send=0.2)
    for t, w in Q.HITS:
        V(sfxb, boom(1.0, long=w > 0.7), t, 0.52 * w, send=0.38)
    for t in (Q.WREN_LOCK, Q.OP_LOCK):
        V(sfxb, metal_hit(1.0, 311, 1.2), t, 0.5, send=0.4)

    # ---- phone UI: incoming pings (cold open), connect chirps
    def ping(f, d=0.09):
        tt = T(d)
        return (np.sin(TAU * f * tt) + 0.3 * np.sin(TAU * 2 * f * tt)) * np.exp(-tt / 0.03) * np.minimum(1, tt / 0.002)
    for i, tt_ in enumerate(Q.PINGS):
        V(sfxb, ping(880 if i == 0 else 1318.5), tt_, 0.24, pan=0.0, send=0.35)

    def chirp(f0, f1, d=0.07):
        tt = T(d)
        ph = TAU * np.cumsum(np.linspace(f0, f1, len(tt))) / SR
        return np.sin(ph) * np.minimum(1, tt / 0.003) * np.minimum(1, (d - tt) / 0.01)
    V(sfxb, chirp(500, 2200), 0.84, 0.22)
    V(sfxb, chirp(380, 1500), 4.04, 0.2)

    # ---- Morse: Wren high / left, the operative lower / right; phone-band filtered
    for k, f, pan in [(Q.WREN, 1180.0, -0.4), (Q.OP, 760.0, 0.4)]:
        mb = Bus()
        for p in k.pulses:
            mb.put(morse_tone(p.t_off - p.t_on, f), p.t_on, 0.6, pan)
        morse.L += bp(mb.L, 420, 4200, 2)
        morse.R += bp(mb.R, 420, 4200, 2)
        rev.L += morse.L * 0.0
    rev.L += morse.L * 0.18
    rev.R += morse.R * 0.18
    # relay clicks bracket each transmission; the game's own relay samples
    for k, nm in [(Q.WREN, "relay-1"), (Q.OP, "relay-3")]:
        V(sfxb, sample(nm), k.t0 - 0.05, 0.7, pan=-0.2)
        V(sfxb, sample("relay-2"), k.t_end + 0.02, 0.55, pan=0.2)

    # ---- the game's own sounds
    V(sfxb, sample("lamp"), Q.SCENES["reveal"][0] + 0.01, 0.9, send=0.3)
    for i, tr in enumerate(Q.ROW_T):
        V(sfxb, sample(f"sounder-close-{i % 5 + 1}"), tr, 0.62, pan=-0.3 if i % 2 else 0.3, send=0.12)
        V(sfxb, pluck(Q.LADDER_NOTES[i], 0.8, 1.0), tr, 0.19, pan=0.0, send=0.35)
        V(sfxb, bell(Q.LADDER_NOTES[i] * 2, 1.6, 1.8, 0.7), tr, 0.05, pan=0.2, send=0.4)
    # level-10 hit chord on the last row
    for f in (392.0, 587.33, 880.0):
        V(sfxb, bell(f, 2.4, 2.2, 1.1), Q.ROW_T[9], 0.07, send=0.5)
    # brand reveal: rising Bb major bells, one per LAMPLIT letter (50 ms apart), KEY on the 8th
    for i, f in enumerate([233.08, 293.66, 349.23, 466.16, 587.33, 698.46, 932.33]):
        V(sfxb, bell(f, 2.0, 2.0, 0.9), 6.4 + 0.05 * i, 0.075, pan=-0.3 + 0.1 * i, send=0.45)
        V(sfxb, tick(0.7, 5200), 6.4 + 0.05 * i, 0.3)
    V(sfxb, bell(466.16, 2.5, 2.4, 1.3), 6.8, 0.1, send=0.5)
    # SEND V: Wren's tape prints, then the player keys ...-
    for j, (nm, tt_) in enumerate([("tape-1", Q.SENDV_T), ("tape-2", Q.SENDV_T + 0.12), ("tape-1", Q.SENDV_T + 0.24)]):
        V(sfxb, sample(nm), tt_, 0.55, pan=-0.15)
    for j, (a, b, s) in enumerate(Q.V_PULSES):
        V(sfxb, sample(f"key-down-{j % 4 + 1}"), a, 0.8, pan=0.1)
        V(sfxb, sample(f"sounder-close-{j % 5 + 1}"), a + 0.004, 0.5, pan=-0.15, send=0.1)
        V(sfxb, sample(f"key-up-{j % 4 + 1}"), b, 0.6, pan=0.1)
        V(sfxb, sample(f"sounder-open-{j % 5 + 1}"), b + 0.004, 0.45, pan=-0.15, send=0.1)
        V(morse, morse_tone(b - a, 640.0, 0.003), a, 0.34, pan=0.05, send=0.2)
    V(sfxb, sample("lamp"), Q.GATE_T, 1.0, send=0.35)
    V(sfxb, riser(0.3, 1.0), Q.GATE_T - 0.0, 0.0)
    # gate opens: warm D major chord of bells at the lockup
    for i, f in enumerate([146.83, 220.0, 293.66, 440.0, 587.33, 739.99, 880.0]):
        V(sfxb, bell(f, 3.2, 2.2, 1.6), 11.2 + 0.02 * i, 0.085, pan=-0.4 + 0.13 * i, send=0.55)
    # LAMPLIT in Morse lights glyph by glyph: ticks on the 0.1 grid
    for i in range(7):
        V(sfxb, tick(0.9, 4200), Q.LOCK_MORSE_T0 + 0.1 * i, 0.22, pan=-0.3 + 0.1 * i)
        V(sfxb, pluck([293.66, 349.23, 440.0, 523.25, 587.33, 698.46, 880.0][i], 0.6), Q.LOCK_MORSE_T0 + 0.1 * i, 0.12, send=0.4)

    # ---- the game's ambience under the scenes
    amb_r, amb_l, amb_m = sample("amb-radio"), sample("amb-line"), sample("amb-room")
    ramp = lambda x, a, b: x * np.concatenate([np.linspace(0, 1, int(a * SR)), np.ones(max(0, len(x) - int((a + b) * SR))), np.linspace(1, 0, int(b * SR))])[: len(x)]
    sfxb.put(ramp(amb_r[: int(5.6 * SR)], 0.4, 0.4), 0.8, 0.55, -0.2)
    sfxb.put(ramp(amb_m[: int(4.8 * SR)], 0.3, 0.4), 6.4, 0.5)
    sfxb.put(ramp(amb_l[: int(1.9 * SR)], 0.2, 0.5), 11.2, 0.5)

    # ---- ducking: music + rain dip under dialogue (80 ms smooth), so the Morse is always in front
    act = np.zeros(N)
    for k in (Q.WREN, Q.OP):
        for p in k.pulses:
            act[int(p.t_on * SR):int(p.t_off * SR)] = 1.0
        act[int(k.t0 * SR):int(k.t_end * SR)] = np.maximum(act[int(k.t0 * SR):int(k.t_end * SR)], 0.6)
    duck = 1 - 0.38 * smooth(act, 90)
    music.scale(duck)
    rainb.scale(1 - 0.25 * smooth(act, 90))

    # ---- reverb: stereo exponential-noise IR, 2.6 s, darkening
    n_ir = int(2.8 * SR)
    ti = np.arange(n_ir) / SR
    irs = []
    for ch in range(2):
        x = noise(n_ir) * np.exp(-ti / 0.62)
        x = lp(x, 6500) * 0.5 + lp(x, 1800) * 0.5
        x[: int(0.018 * SR)] = 0
        irs.append(x / np.sqrt(np.sum(x ** 2)) * 1.0)
    rl = ss.fftconvolve(rev.L, irs[0])[:N]
    rr = ss.fftconvolve(rev.R, irs[1])[:N]

    if os.environ.get("LAMP_DEBUG"):
        for nm, b in [("music", music), ("perc", perc), ("sfx", sfxb), ("morse", morse), ("rain", rainb)]:
            print(f"  bus {nm:6s} rms {20 * np.log10(np.sqrt(np.mean(b.L ** 2)) + 1e-9):6.1f} dB  peak {np.max(np.abs(b.L)):.2f}")
        print(f"  bus reverb rms {20 * np.log10(np.sqrt(np.mean(rl ** 2)) + 1e-9):6.1f} dB  peak {np.max(np.abs(rl)):.2f}")
    G = dict(music=0.42, perc=1.0, sfx=1.0, morse=1.5, rain=0.62, rev=0.55)        # final bus balance
    L = G["music"] * music.L + G["perc"] * perc.L + G["sfx"] * sfxb.L + G["morse"] * morse.L + G["rain"] * rainb.L + G["rev"] * rl
    R = G["music"] * music.R + G["perc"] * perc.R + G["sfx"] * sfxb.R + G["morse"] * morse.R + G["rain"] * rainb.R + G["rev"] * rr

    # ---- master: HPF, glue (tanh), trim, edge fades
    n_out = int(Q.DUR * SR)
    out = np.stack([hp(L, 24)[:n_out], hp(R, 24)[:n_out]], 1)
    out = np.tanh(out * 0.95) / np.tanh(0.95)
    out *= 0.80 / np.max(np.abs(out))
    fi, fo = int(0.01 * SR), int(0.35 * SR)
    out[:fi] *= np.linspace(0, 1, fi)[:, None]
    out[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 1.5
    return out.astype(np.float32)


def main(path=None):
    path = Path(path or ROOT / "out" / "score.wav")
    path.parent.mkdir(exist_ok=True)
    y = build()
    wf.write(path, SR, (y * 32767).astype(np.int16))
    rms = 20 * np.log10(np.sqrt(np.mean(y.astype(np.float64) ** 2)))
    print(f"wrote {path}  {len(y) / SR:.3f}s  peak {np.max(np.abs(y)):.2f}  rms {rms:.1f} dBFS")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None)
