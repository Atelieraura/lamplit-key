"""Instrument voices. Each takes a Ctx, renders into its buses, and returns nothing.

Patterns come from floor(), mod() and exp() style formulas, as in the UMBRA reference:
    step  = floor(t / stepLength)
    note  = scale[(3n + 2*floor(n/16)) % len(scale)]
    kick  = sin(2*pi * integral(38 + 85*exp(-28 tau))) * exp(-5 tau)
"""
from __future__ import annotations
import numpy as np
from .dsp import SR, TAU, Ctx, bp, cband, exp_env, hp, lp, mtof, pan, place, saw, tri, window

MORSE = {
    "A": ".-", "B": "-...", "C": "-.-.", "D": "-..", "E": ".", "F": "..-.", "G": "--.", "H": "....", "I": "..", "J": ".---",
    "K": "-.-", "L": ".-..", "M": "--", "N": "-.", "O": "---", "P": ".--.", "Q": "--.-", "R": ".-.", "S": "...", "T": "-",
    "U": "..-", "V": "...-", "W": ".--", "X": "-..-", "Y": "-.--", "Z": "--..",
}

PHRYGIAN = [0, 1, 3, 5, 7, 8, 10]
PHRYGIAN_DOM = [0, 1, 4, 5, 7, 8, 10]
LOCRIAN = [0, 1, 3, 5, 6, 8, 10]
HARM_MINOR = [0, 2, 3, 5, 7, 8, 11]
DOUBLE_HARM = [0, 1, 4, 5, 7, 8, 11]


def degree(root, scale, d):
    """Scale degree to midi note. d may be any integer, octaves wrap."""
    return root + scale[d % len(scale)] + 12 * (d // len(scale))


# ---------------------------------------------------------------- sustained layers

def drone(c: Ctx, notes, level=0.5, fc=260.0, send=0.35, cycles=(2, 3, 5), sub=True):
    """Detuned saw drone with slow whole-cycle amplitude drift. The low end of the album."""
    out = np.zeros((2, c.n))
    for i, m in enumerate(notes):
        for ch, det in enumerate((1.0, 1.0007)):
            f = c.snap(mtof(m) * det)
            amp = 0.65 + 0.35 * c.lfo(cycles[i % len(cycles)], i * 1.3)
            out[ch] += saw(TAU * f * c.t + i) * amp * (0.5 / len(notes))
    out = cband(out, hi=fc, order=3)
    if sub:
        f = c.snap(mtof(min(notes) - 12))
        sb = np.sin(TAU * f * c.t) * (0.8 + 0.2 * c.lfo(2))
        out += np.array([sb, sb]) * 0.5
    c.add(out, level, send)


def pad(c: Ctx, progression, level=0.35, fc=900.0, send=0.5, spread=0.012):
    """Chord pad. The loop is split evenly between chords, each segment glides in and out on a smooth window."""
    seg = c.L / len(progression)
    for k, chord in enumerate(progression):
        n = int((seg * 1.5) * SR)
        t = np.arange(n) / SR
        sig = np.zeros((2, n))
        for j, m in enumerate(chord):
            f = mtof(m)
            for ch, side in enumerate((-1, 1)):
                det = 1 + side * spread * (1 + 0.3 * j)
                sig[ch] += saw(TAU * f * det * t + j * 0.7) + 0.5 * saw(TAU * f * 0.5 * det * t)
        sig = lp(sig, fc, 2) * window(n) * (0.4 / len(chord))
        place(c.dry, k * seg - seg * 0.25, sig * level)
        place(c.wet, k * seg - seg * 0.25, sig * level * send)


def swell(c: Ctx, notes, level=0.3, fc_lo=200.0, fc_hi=2200.0, cycles=1, phase=0.0, send=0.5):
    """A slow riser and fall. The filter opens with the swell, so it brightens as it grows."""
    amp = (0.5 - 0.5 * np.cos(TAU * cycles * c.t / c.L + phase)) ** 1.5
    dark = np.zeros((2, c.n))
    for i, m in enumerate(notes):
        for ch, det in enumerate((1.0, 1.0009)):
            dark[ch] += saw(TAU * c.snap(mtof(m) * det) * c.t + i * 0.9)
    mix = cband(dark, hi=fc_lo, order=2) * (1 - amp) + cband(dark, hi=fc_hi, order=2) * amp
    c.add(mix * amp * (0.5 / len(notes)), level, send)


def hum(c: Ctx, f0=60.0, harmonics=(1, 2, 3, 5), level=0.12, buzz=0.3, send=0.1):
    f = c.snap(f0)
    sig = np.zeros(c.n)
    for h in harmonics:
        sig += np.sin(TAU * f * h * c.t) / h
    sig += buzz * saw(TAU * f * c.t) * 0.4
    sig *= 0.8 + 0.2 * c.lfo(4)
    sig = cband(sig, hi=1800, order=2)
    c.add(pan(sig, 0.0), level, send)


# ---------------------------------------------------------------- weather

def rain(c: Ctx, level=0.4, density=450.0, bright=7500.0, cycles=3, window_lp=None, send=0.15):
    """Filtered noise bed plus sparse droplets. Intensity breathes with a whole-cycle LFO."""
    bed = cband(c.rng.standard_normal((2, c.n)), lo=700, hi=bright, order=2) * (0.7 + 0.3 * c.lfo(cycles))
    n_drops = int(density * c.L)
    imp = np.zeros((2, c.n))
    idx = c.rng.integers(0, c.n, size=(2, n_drops))
    amp = c.rng.random((2, n_drops)) ** 2.2
    for ch in range(2):
        np.add.at(imp[ch], idx[ch], amp[ch])
    drops = cband(imp, lo=2400, hi=9000, order=2) * 5.0
    out = bed * 0.55 + drops * 0.5
    if window_lp:
        out = cband(out, hi=window_lp, order=2)  # rain heard through a wall or window
    c.add(out, level, send)


def thunder(c: Ctx, times, level=0.8, size=1.0, far=False, send=0.45):
    """Crack, then a long low rumble. far=True drops the crack and darkens it."""
    for k, t0 in enumerate(times):
        dur = (6.5 if not far else 9.0) * size
        n = int(dur * SR)
        t = np.arange(n) / SR
        rumble = c.rng.standard_normal((2, n))
        rumble = lp(rumble, 140 if far else 220, 3)
        rough = 0.6 + 0.4 * lp(c.rng.standard_normal(n), 6, 1) * 12
        env = (1 - np.exp(-t / (0.45 if far else 0.18))) * np.exp(-t / (2.4 * size))
        sig = rumble * env * np.abs(rough) * 10
        if not far:
            crack = hp(c.rng.standard_normal((2, n)), 900, 2) * np.exp(-t / 0.05) * 1.4
            crack += lp(c.rng.standard_normal((2, n)), 600, 2) * np.exp(-t / 0.35) * 1.0
            sig = sig + crack
        sig *= level
        place(c.dry, t0, sig * 0.7)
        place(c.wet, t0, sig * send)


def wind(c: Ctx, level=0.2, cycles=2, lo=250.0, hi=900.0, send=0.4):
    sweep = cband(c.rng.standard_normal((2, c.n)), lo=lo, hi=hi, order=2)
    out = sweep * (0.3 + 0.7 * (0.5 + 0.5 * c.lfo(cycles, 0.5)) ** 2)
    c.add(out, level * 3, send)


def siren(c: Ctx, start, dur=14.0, f1=650.0, f2=870.0, rate=1.6, level=0.12, send=0.8):
    """A far off two tone siren that comes and goes. Heavily filtered, so it reads as a memory of one."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = np.where((np.floor(t * rate) % 2) == 0, f1, f2)
    f = lp(f, 12, 1)
    ph = TAU * np.cumsum(f) / SR
    sig = (np.sin(ph) + 0.3 * np.sin(2 * ph) + 0.1 * np.sin(3 * ph))
    sig = bp(sig, 450, 2600, 2) * window(n) ** 1.2
    p = np.sin(np.linspace(0, np.pi, n)) * 2 - 1  # drifts across the stereo field
    left = sig * np.sqrt(np.clip((1 - p) / 2, 0, 1))
    right = sig * np.sqrt(np.clip((1 + p) / 2, 0, 1))
    st = np.array([left, right]) * level
    place(c.dry, start, st * 0.5)
    place(c.wet, start, st * send)


# ---------------------------------------------------------------- pitched events

def bell(c: Ctx, events, level=0.35, decay=3.2, ratio=3.5, index=2.2, send=0.7):
    """FM bell. events = [(time_s, midi, velocity, pan)]."""
    for (t0, m, v, p) in events:
        n = int(decay * 3.2 * SR)
        t = np.arange(n) / SR
        f = mtof(m)
        mod = index * np.exp(-t / (decay * 0.35)) * np.sin(TAU * f * ratio * t)
        sig = np.sin(TAU * f * t + mod) * exp_env(t, decay * 0.55, 0.002) * v
        sig += 0.25 * np.sin(TAU * f * 2.01 * t) * exp_env(t, decay * 0.2, 0.002) * v
        st = pan(sig, p) * level
        place(c.dry, t0, st * 0.6)
        place(c.wet, t0, st * send)


def toll(c: Ctx, times, midi=50, level=0.4, decay=7.0, send=0.9):
    """Church or buoy bell. Inharmonic partials with long decays, which is what makes it sound like metal."""
    ratios = [0.56, 0.92, 1.19, 1.71, 2.0, 2.74, 3.0, 4.07]
    amps = [1.0, 0.7, 0.9, 0.5, 0.5, 0.3, 0.25, 0.15]
    f0 = mtof(midi)
    for t0 in times:
        n = int(decay * 2.2 * SR)
        t = np.arange(n) / SR
        sig = np.zeros(n)
        for r, a in zip(ratios, amps):
            sig += a * np.sin(TAU * f0 * 2 * r * t) * np.exp(-t / (decay / (0.7 + r * 0.6)))
        sig *= (1 - np.exp(-t / 0.002)) * 0.25
        st = pan(sig, c.rng.uniform(-0.5, 0.5)) * level
        place(c.dry, t0, st * 0.6)
        place(c.wet, t0, st * send)


def ep(c: Ctx, events, level=0.3, decay=1.4, trem=4.6, send=0.55):
    """Noir electric piano. 1:1 FM with a tremolo, the sound of an empty bar at 3 a.m."""
    for (t0, m, v) in events:
        n = int(decay * 4 * SR)
        t = np.arange(n) / SR
        f = mtof(m)
        mod = 1.3 * np.exp(-t / 0.5) * np.sin(TAU * f * t)
        sig = np.sin(TAU * f * t + mod) * exp_env(t, decay, 0.004)
        sig += 0.18 * np.sin(TAU * f * 4 * t) * np.exp(-t / 0.08)
        sig *= (1 + 0.18 * np.sin(TAU * trem * t)) * v
        st = pan(sig, c.rng.uniform(-0.25, 0.25)) * level
        place(c.dry, t0, st * 0.7)
        place(c.wet, t0, st * send)


def pluck(c: Ctx, events, level=0.25, decay=0.35, fc=1800.0, send=0.5):
    for (t0, m, v, p) in events:
        n = int(decay * 6 * SR)
        t = np.arange(n) / SR
        f = mtof(m)
        sig = (saw(TAU * f * t) + 0.5 * tri(TAU * f * 2 * t)) * exp_env(t, decay, 0.001) * v
        sig = lp(sig, fc, 2)
        st = pan(sig, p) * level
        place(c.dry, t0, st * 0.7)
        place(c.wet, t0, st * send)


def drips(c: Ctx, scale_notes, rate=0.5, level=0.3, send=0.8, glide=True):
    """Water drips: a very short sine that falls in pitch, tuned to the scale. Poisson timed."""
    k = int(rate * c.L)
    times = np.sort(c.rng.uniform(0, c.L, k))
    for t0 in times:
        m = int(c.rng.choice(scale_notes))
        n = int(0.5 * SR)
        t = np.arange(n) / SR
        f = mtof(m) * (1 + (1.6 * np.exp(-t / 0.012) if glide else 0))
        sig = np.sin(TAU * np.cumsum(f) / SR) * exp_env(t, 0.07, 0.0008) * c.rng.uniform(0.5, 1.0)
        st = pan(sig, c.rng.uniform(-0.9, 0.9)) * level
        place(c.dry, t0, st * 0.5)
        place(c.wet, t0, st * send)


def creak(c: Ctx, times, level=0.25, f_lo=180.0, f_hi=420.0, dur=2.4, send=0.5):
    """Bowed rope or timber. A resonant saw whose pitch wanders like a stick slipping on a string."""
    for t0 in times:
        n = int(dur * SR)
        t = np.arange(n) / SR
        walk = lp(c.rng.standard_normal(n), 5, 1) * 30
        f = f_lo + (f_hi - f_lo) * (0.5 + 0.5 * np.tanh(walk)) * (0.6 + 0.4 * np.sin(TAU * 0.4 * t))
        ph = TAU * np.cumsum(f) / SR
        sig = saw(ph) * (0.6 + 0.4 * np.sin(TAU * 17 * t + walk))  # stick slip buzz
        sig = bp(sig, 250, 1800, 2) * window(n) ** 0.8
        st = pan(sig, c.rng.uniform(-0.7, 0.7)) * level
        place(c.dry, t0, st * 0.6)
        place(c.wet, t0, st * send)


# ---------------------------------------------------------------- rhythm

def kick(c: Ctx, steps, level=0.6, f0=38.0, f1=85.0, k=28.0, tau=5.0, send=0.1, div=4):
    """The reference kick: sin(2 pi * integral(f0 + f1 * exp(-k t))) * exp(-tau t). steps are grid indices."""
    n = int(0.9 * SR)
    t = np.arange(n) / SR
    f = f0 + f1 * np.exp(-k * t)
    sig = np.sin(TAU * np.cumsum(f) / SR) * np.exp(-tau * t)
    sig *= 1 - np.exp(-t / 0.0008)
    for s, v in steps:
        t0 = s * c.step(div)
        st = np.array([sig, sig]) * v * level
        place(c.dry, t0, st)
        place(c.wet, t0, st * send)


def heartbeat(c: Ctx, bpm_mult=1.0, level=0.5, f=52.0, send=0.25):
    """Lub dub. Two soft thumps close together, once every beat of the track tempo."""
    period = c.beat / bpm_mult
    n = int(0.6 * SR)
    t = np.arange(n) / SR
    thump = np.sin(TAU * np.cumsum(f * (1 + 0.8 * np.exp(-t / 0.04))) / SR) * np.exp(-t / 0.11)
    thump *= 1 - np.exp(-t / 0.003)
    count = int(round(c.L / period))
    for i in range(count):
        t0 = i * period
        st = np.array([thump, thump])
        place(c.dry, t0, st * level)
        place(c.dry, t0 + 0.26 * period, st * level * 0.65)
        place(c.wet, t0, st * level * send)


def ticks(c: Ctx, pattern, level=0.2, tone=3200.0, div=4, bandwidth=0.5, send=0.4, accent_every=0):
    """Clicks on a grid. pattern is a list of 0 and 1 over the loop, repeated across the loop."""
    n = int(0.05 * SR)
    t = np.arange(n) / SR
    click = bp(c.rng.standard_normal(n), tone * (1 - bandwidth / 2), tone * (1 + bandwidth / 2), 2) * np.exp(-t / 0.004) * 8
    total = int(round(c.L / c.step(div)))
    for s in range(total):
        if pattern[s % len(pattern)]:
            v = 1.0 if not accent_every or s % accent_every == 0 else 0.55
            st = pan(click * v, c.rng.uniform(-0.5, 0.5)) * level
            place(c.dry, s * c.step(div), st)
            place(c.wet, s * c.step(div), st * send)


def morse_pattern(word, steps_per_dit=1, gap_letters=3, gap_words=7):
    """The place name of a level as a grid pattern: a hidden telegraph ghost under the music.
    Dit is one unit on, dah is three, one unit off between symbols, three between letters, seven between words."""
    out = []
    for w in word.upper().split():
        for ch in w:
            for sym in MORSE.get(ch, ""):
                out += [1] * (steps_per_dit * (3 if sym == "-" else 1)) + [0] * steps_per_dit
            out += [0] * (steps_per_dit * (gap_letters - 1))
        out += [0] * (steps_per_dit * (gap_words - gap_letters))
    return out


def tone_ghost(c: Ctx, pattern, level=0.08, freq=620.0, div=4, send=0.9):
    """Quiet sine telegraph playing a pattern on the grid, as if leaking from another room."""
    total = int(round(c.L / c.step(div)))
    gate = np.zeros(c.n)
    for s_ in range(total):
        if pattern[s_ % len(pattern)]:
            a = int(s_ * c.step(div) * SR)
            b = min(c.n, int((s_ + 1) * c.step(div) * SR))
            gate[a:b] = 1.0
    gate = cband(gate, hi=90, order=1)
    sig = cband(np.sin(TAU * c.snap(freq) * c.t) * gate, lo=400, hi=1200, order=1)
    c.add(pan(sig, 0.35), level, send)


def hiss(c: Ctx, gates, level=0.2, lo=2500.0, div=4, dur_steps=3, send=0.3):
    """Steam or air bursts on a grid. gates = list of step indices."""
    for s in gates:
        n = int(dur_steps * c.step(div) * SR)
        t = np.arange(n) / SR
        sig = hp(c.rng.standard_normal((2, n)), lo, 2) * (1 - np.exp(-t / 0.01)) * np.exp(-t / (dur_steps * c.step(div) * 0.45))
        place(c.dry, s * c.step(div), sig * level)
        place(c.wet, s * c.step(div), sig * level * send)


def bass(c: Ctx, notes, level=0.5, div=2, decay_steps=1.6, send=0.08):
    """Slow sub bass line. notes is a list of midi or None, one per step on the grid, looped across the loop."""
    total = int(round(c.L / c.step(div)))
    for s in range(total):
        m = notes[s % len(notes)]
        if m is None:
            continue
        n = int(decay_steps * c.step(div) * SR * 2.2)
        t = np.arange(n) / SR
        f = mtof(m)
        sig = (np.sin(TAU * f * t) + 0.35 * np.sin(TAU * 2 * f * t)) * exp_env(t, decay_steps * c.step(div), 0.006)
        st = np.array([sig, sig])
        place(c.dry, s * c.step(div), st * level)
        place(c.wet, s * c.step(div), st * level * send)


def sweep_beam(c: Ctx, level=0.18, cycles=2, tone=1400.0, send=0.6):
    """A lighthouse beam passing: bright band noise that swells and pans left to right once per cycle."""
    sig = cband(c.rng.standard_normal(c.n), lo=tone * 0.6, hi=tone * 1.8, order=2)
    env = (0.5 - 0.5 * np.cos(TAU * cycles * c.t / c.L)) ** 3
    p = np.sin(TAU * cycles * c.t / c.L - np.pi / 2)
    left = sig * env * np.sqrt((1 - p) / 2)
    right = sig * env * np.sqrt((1 + p) / 2)
    c.add(np.array([left, right]), level * 3, send)


def sparks(c: Ctx, rate=1.2, level=0.2, send=0.3):
    """Random electrical crackle: tiny bursts of noise through a resonant high band."""
    k = int(rate * c.L)
    for t0 in np.sort(c.rng.uniform(0, c.L, k)):
        n = int(c.rng.uniform(0.005, 0.03) * SR)
        t = np.arange(n) / SR
        sig = hp(c.rng.standard_normal(n), 1500, 2) * np.exp(-t / 0.006) * c.rng.uniform(0.4, 1.0)
        st = pan(sig * 6, c.rng.uniform(-1, 1)) * level
        place(c.dry, t0, st)
        place(c.wet, t0, st * send)
