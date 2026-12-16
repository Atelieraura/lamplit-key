#!/usr/bin/env python3
"""
Lamplit Key sound synthesis.

Math-function synthesis in the measure_plan spirit: every sound is a closed form
function of time t (seconds). Modal sums of exponentially decaying sines model the
metal and wood of the hardware, floor()/frac() style stepping drives the micro
timing of bounces, and exp() envelopes give the decays.

Output: AAC m4a files in public/audio plus audio-manifest.json.
Run:   python3 tools/synth/synth_morse.py
Needs: numpy, scipy, ffmpeg on PATH.
"""
from __future__ import annotations
import json, subprocess, sys, tempfile
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt, sosfiltfilt

SR = 44100
OUT = Path(__file__).resolve().parents[2] / "public" / "audio"
OUT.mkdir(parents=True, exist_ok=True)
manifest: dict[str, list[str]] = {}


def T(sec: float) -> np.ndarray:
    return np.arange(int(sec * SR)) / SR


def lp(x, fc, order=2):
    return sosfilt(butter(order, fc, "low", fs=SR, output="sos"), x)


def hp(x, fc, order=2):
    return sosfilt(butter(order, fc, "high", fs=SR, output="sos"), x)


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], "band", fs=SR, output="sos"), x)


def modal(t, modes):
    """Sum of decaying sines. modes = [(freq_hz, amp, decay_tau_s)]."""
    y = np.zeros_like(t)
    for f, a, tau in modes:
        y += a * np.sin(2 * np.pi * f * t) * np.exp(-t / tau)
    return y


def noise_burst(t, tau, rng, fc=None):
    n = rng.standard_normal(t.shape)
    if fc:
        n = lp(n, fc)
    return n * np.exp(-t / tau)


def shift(sig, ms, n):
    k = max(0, int(ms / 1000 * SR))
    out = np.zeros(n)
    m = min(len(sig), n - k)
    if m > 0 and k < n:
        out[k:k + m] = sig[:m]
    return out


def normalize(x, peak=0.89):
    return x / (np.max(np.abs(x)) + 1e-9) * peak


def fade(x, ms=2.0):
    k = int(ms / 1000 * SR)
    x = x.copy()
    x[-k:] *= np.linspace(1, 0, k)
    return x


def sounder(kind: str, rng: np.random.Generator, length=0.34):
    """
    Telegraph sounder. The armature slams DOWN on the lower stop when the circuit
    closes (a sharp, bright CLICK) and is flung UP against the upper stop when
    it opens (a duller, lower CLACK). The Morse sits in the gap between the two.
    """
    t = T(length)
    n = len(t)
    j = lambda lo, hi: rng.uniform(lo, hi)  # per variant random detune
    if kind == "close":
        bright = 1.0
        modes = [(j(1180, 1260), 1.0, 0.012), (j(2870, 3000), 0.75, 0.007),
                 (j(5100, 5300), 0.5, 0.0045), (j(7800, 8200), 0.3, 0.003),
                 (j(410, 450), 0.55, 0.030)]
        body = modal(t, [(j(168, 188), 0.9, 0.030), (j(310, 340), 0.45, 0.022)])
        gain_body = 0.9
    else:
        bright = 0.62
        modes = [(j(980, 1060), 1.0, 0.016), (j(2420, 2520), 0.6, 0.009),
                 (j(4300, 4500), 0.35, 0.005), (j(380, 420), 0.7, 0.036)]
        body = modal(t, [(j(150, 165), 1.0, 0.040), (j(280, 300), 0.5, 0.026)])
        gain_body = 1.1
    metal = modal(t, modes) * bright
    contact = hp(noise_burst(t, 0.0011, rng), 1500) * 1.4  # the hard strike itself
    thump = body * gain_body
    # armature bounce: a quieter, later second impact (a stepped function of time)
    bounce_ms = j(3.4, 6.2) if kind == "close" else j(2.4, 4.4)
    bounce = shift(metal * 0.30 + contact * 0.25, bounce_ms, n)
    y = metal + contact + thump + bounce
    # the brass resonator box colours everything
    y = y + 0.35 * bp(y, 350, 900)
    y = lp(y, 9500)
    return fade(normalize(y), 3)


def key_contact(kind: str, rng: np.random.Generator, length=0.16):
    """Hand key: lever hits its stop (down) or spring returns it (up)."""
    t = T(length)
    n = len(t)
    if kind == "down":
        y = (modal(t, [(rng.uniform(260, 300), 1.0, 0.022), (rng.uniform(1650, 1750), 0.45, 0.006),
                       (rng.uniform(3300, 3500), 0.25, 0.004)])
             + hp(noise_burst(t, 0.0009, rng), 1800) * 0.9)
    else:
        y = (modal(t, [(rng.uniform(1900, 2100), 0.7, 0.014), (rng.uniform(3900, 4200), 0.35, 0.008),
                       (rng.uniform(640, 700), 0.4, 0.015)])
             + hp(noise_burst(t, 0.0007, rng), 2500) * 0.7
             + shift(modal(t, [(rng.uniform(5200, 5600), 0.25, 0.012)]), 4.5, n))  # spring ring
    y = lp(y, 10000)
    return fade(normalize(y, 0.8 if kind == "down" else 0.62), 2)


def relay(rng, length=0.12):
    t = T(length)
    y = (modal(t, [(rng.uniform(2300, 2500), 1.0, 0.005), (rng.uniform(4600, 5000), 0.6, 0.003),
                   (rng.uniform(900, 1000), 0.5, 0.010)])
         + hp(noise_burst(t, 0.0006, rng), 2500))
    return fade(normalize(lp(y, 9000), 0.7), 2)


def lamp_switch(rng, length=0.2):
    t = T(length)
    y = modal(t, [(rng.uniform(420, 470), 1.0, 0.030), (rng.uniform(2100, 2300), 0.5, 0.008)]) \
        + hp(noise_burst(t, 0.0015, rng), 1200) * 0.8
    return fade(normalize(lp(y, 7000), 0.75), 3)


def paper_tape(rng, length=0.7):
    """Tape feed: a ratchet of tiny clicks (stepped time via floor) over paper hiss."""
    t = T(length)
    n = len(t)
    y = np.zeros(n)
    step = 0.034
    k = 0
    while k * step < length - 0.05:
        c = hp(noise_burst(T(0.012), 0.0018, rng), 1800) * rng.uniform(0.6, 1.0)
        y = y + shift(c, k * step * 1000 + rng.uniform(-1.2, 1.2), n)
        k += 1
    y += bp(rng.standard_normal(n), 2500, 7000) * 0.05
    env = np.minimum(1, t / 0.03) * np.minimum(1, (length - t) / 0.08)
    return fade(normalize(y * env, 0.55), 5)


def loopable(x, xf):
    """Seamless loop via equal power crossfade of head into tail."""
    k = int(xf * SR)
    head, tail = x[:k], x[-k:]
    w = np.linspace(0, np.pi / 2, k)
    mid = x[k:-k]
    blend = tail * np.cos(w) + head * np.sin(w)
    return np.concatenate([blend, mid])


def line_hum(rng, secs=12.0):
    """Telegraph wire: 50/60 Hz mains bleed, faint sferics, slow breathing hiss."""
    t = T(secs + 2)
    hum = 0.35 * np.sin(2 * np.pi * 60 * t) + 0.18 * np.sin(2 * np.pi * 120 * t) + 0.08 * np.sin(2 * np.pi * 180 * t)
    breath = 0.6 + 0.4 * np.sin(2 * np.pi * 0.11 * t + 1.3) * np.sin(2 * np.pi * 0.037 * t)
    hiss = bp(rng.standard_normal(len(t)), 800, 5200) * 0.16 * breath
    pops = np.zeros(len(t))
    for _ in range(int(secs * 0.7)):
        p = int(rng.uniform(0, len(t) - 3000))
        pops[p:p + 1500] += hp(noise_burst(T(1500 / SR), 0.0012, rng), 900) * rng.uniform(0.2, 0.8)
    y = hum * 0.5 + hiss + pops * 0.35
    return normalize(loopable(y, 1.0)[: int(secs * SR)], 0.5)


def radio_static(rng, secs=12.0):
    """Shortwave bed: pink-ish noise, QSB fading and heterodyne whistles."""
    t = T(secs + 2)
    pink = lp(rng.standard_normal(len(t)), 3800)
    fade_q = 0.55 + 0.45 * np.sin(2 * np.pi * 0.17 * t) * np.sin(2 * np.pi * 0.061 * t + 0.8)
    het = 0.05 * np.sin(2 * np.pi * (1650 + 120 * np.sin(2 * np.pi * 0.05 * t)) * t)
    crack = np.zeros(len(t))
    for _ in range(int(secs * 2.2)):
        p = int(rng.uniform(0, len(t) - 800))
        crack[p:p + 400] += noise_burst(T(400 / SR), 0.0006, rng) * rng.uniform(0.1, 0.6)
    y = pink * 0.22 * fade_q + het + crack * 0.5
    return normalize(loopable(y, 1.0)[: int(secs * SR)], 0.45)


def room_tone(rng, secs=12.0):
    """The room: brown noise rumble, a ticking wall clock, a draught."""
    t = T(secs + 2)
    brown = np.cumsum(rng.standard_normal(len(t)))
    brown = hp(brown / (np.max(np.abs(brown)) + 1e-9), 35)
    draught = bp(rng.standard_normal(len(t)), 200, 900) * (0.25 + 0.25 * np.sin(2 * np.pi * 0.09 * t))
    tick = np.zeros(len(t))
    for k in range(int((secs + 2) / 1.0)):
        c = modal(T(0.07), [(1350, 0.9, 0.006), (2750, 0.4, 0.004), (480, 0.6, 0.012)])
        tick = tick + shift(c, k * 1000.0 * (1 if k % 2 == 0 else 1) + (0 if k % 2 == 0 else 14), len(t)) * (0.9 if k % 2 == 0 else 0.7)
    y = brown * 0.9 + draught * 0.08 + tick * 0.05
    return normalize(loopable(y, 1.0)[: int(secs * SR)], 0.4)


def save(name: str, variants: list[np.ndarray]):
    files = []
    for i, y in enumerate(variants):
        stem = f"{name}-{i + 1}" if len(variants) > 1 else name
        with tempfile.TemporaryDirectory() as d:
            wav = Path(d) / "x.wav"
            wavfile.write(wav, SR, (np.clip(y, -1, 1) * 32767).astype(np.int16))
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-c:a", "aac", "-b:a", "96k",
                            "-ar", str(SR), "-ac", "1", str(OUT / f"{stem}.m4a")], check=True)
        files.append(f"{stem}.m4a")
    manifest[name] = files
    print(f"{name}: {len(files)} file(s)")


def main():
    rng = np.random.default_rng(1844)  # the year of the first telegram
    save("sounder-close", [sounder("close", rng) for _ in range(5)])
    save("sounder-open", [sounder("open", rng) for _ in range(5)])
    save("key-down", [key_contact("down", rng) for _ in range(4)])
    save("key-up", [key_contact("up", rng) for _ in range(4)])
    save("relay", [relay(rng) for _ in range(3)])
    save("lamp", [lamp_switch(rng)])
    save("tape", [paper_tape(rng) for _ in range(2)])
    save("amb-line", [line_hum(rng)])
    save("amb-radio", [radio_static(rng)])
    save("amb-room", [room_tone(rng)])
    (OUT / "audio-manifest.json").write_text(json.dumps(
        {"sampleRate": SR, "loops": ["amb-line", "amb-radio", "amb-room"], "files": manifest}, indent=2))
    print("manifest written")


if __name__ == "__main__":
    sys.exit(main())
