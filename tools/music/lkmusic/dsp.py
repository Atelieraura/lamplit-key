"""Low level building blocks: time axis, filters, panning, circular reverb, event placement.

Every track is a closed loop. Three rules keep loops seamless:
  1. Loop length is a whole number of bars, so grid aligned events line up.
  2. Sustained tones use frequencies snapped to a whole number of cycles per loop (see snap).
  3. Reverb is a circular convolution, so tails wrap around the loop point instead of being cut.
"""
from __future__ import annotations
import numpy as np
from scipy.signal import butter, sosfilt

SR = 44100
TAU = 2 * np.pi


def mtof(m):
    return 440.0 * 2.0 ** ((np.asarray(m, dtype=np.float64) - 69.0) / 12.0)


def lp(x, fc, order=2):
    return sosfilt(butter(order, min(fc, SR * 0.45), "low", fs=SR, output="sos"), x, axis=-1)


def hp(x, fc, order=2):
    return sosfilt(butter(order, max(fc, 5), "high", fs=SR, output="sos"), x, axis=-1)


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [max(lo, 5), min(hi, SR * 0.45)], "band", fs=SR, output="sos"), x, axis=-1)


def cband(x, lo=None, hi=None, order=2):
    """Zero phase Butterworth shaped band limit done in the frequency domain.
    Because the FFT treats the signal as one period, the result is perfectly periodic: no startup transient and no
    jump at the loop point. Used for every full length layer (drones, rain, wind, hum)."""
    n = x.shape[-1]
    f = np.fft.rfftfreq(n, 1 / SR)
    H = np.ones_like(f)
    if hi:
        H = H / np.sqrt(1 + (f / hi) ** (2 * order))
    if lo:
        r = (f / lo) ** (2 * order)
        H = H * np.sqrt(r / (1 + r))
    return np.fft.irfft(np.fft.rfft(x, axis=-1) * H, n=n, axis=-1)


def low_shelf(x, f_break=70.0, gain=0.4):
    """Circular low shelf: tames the sub so the level is carried by what phone speakers can actually play."""
    n = x.shape[-1]
    f = np.fft.rfftfreq(n, 1 / SR)
    r = (f / f_break) ** 4
    H = np.sqrt(gain ** 2 + (1 - gain ** 2) * r / (1 + r))
    return np.fft.irfft(np.fft.rfft(x, axis=-1) * H, n=n, axis=-1)


def pan(mono, p):
    """Constant power pan, p in [-1, 1]."""
    a = (p + 1.0) * np.pi / 4.0
    return np.array([mono * np.cos(a), mono * np.sin(a)])


def exp_env(t, tau, attack=0.003):
    """Fast attack, exponential decay. The exp() decay is the heart of every pluck, bell and kick."""
    return (1.0 - np.exp(-t / attack)) * np.exp(-t / tau)


def saw(phase):
    return 2.0 * ((phase / TAU) % 1.0) - 1.0


def tri(phase):
    return 2.0 * np.abs(saw(phase)) - 1.0


def window(n):
    """Smooth zero ended window, used to crossfade pad segments."""
    return np.sin(np.linspace(0, np.pi, n)) ** 2


def place(buf, start_s, sig):
    """Adds sig into buf at start_s, wrapping around the end so loops stay seamless."""
    n = buf.shape[-1]
    s = int(round(start_s * SR)) % n
    m = sig.shape[-1]
    done = 0
    while done < m:
        k = min(m - done, n - s)
        buf[..., s:s + k] += sig[..., done:done + k]
        done += k
        s = 0


def reverb(st, seconds, damp=3500.0, predelay=0.018, seed=7):
    """Circular convolution reverb with a synthetic decorrelated stereo impulse response."""
    n = st.shape[-1]
    rng = np.random.default_rng(seed)
    m = min(int(seconds * SR), n - 1)
    k = np.arange(m)
    out = []
    for ch in range(2):
        ir = rng.standard_normal(m) * np.exp(-k / SR * 6.9078 / seconds)
        ir = lp(ir, damp, 1)
        pd = int(predelay * SR * (1 + 0.3 * ch))
        ir = np.concatenate([np.zeros(pd), ir])[:m]
        ir /= np.sqrt((ir ** 2).sum()) + 1e-12
        out.append(np.fft.irfft(np.fft.rfft(st[ch]) * np.fft.rfft(ir, n=n), n=n))
    return np.array(out)


class Ctx:
    """One loop worth of audio plus the shared time axis and a dry and a wet bus."""

    def __init__(self, bpm: float, bars: int, seed: int):
        self.bpm = bpm
        self.beat = 60.0 / bpm
        self.bar = self.beat * 4
        self.bars = bars
        self.L = self.bar * bars
        self.n = int(round(self.L * SR))
        self.L = self.n / SR
        self.t = np.arange(self.n) / SR
        self.t2 = np.arange(2 * self.n) / SR  # doubled axis: filter a periodic tone here, keep the second half
        self.rng = np.random.default_rng(seed)
        self.dry = np.zeros((2, self.n))
        self.wet = np.zeros((2, self.n))

    def step(self, div=4):
        return self.beat / div

    def lfo(self, cycles, phase=0.0):
        """Sine LFO with a whole number of cycles per loop, so it joins up perfectly."""
        return np.sin(TAU * cycles * self.t / self.L + phase)

    def lfo2(self, cycles, phase=0.0):
        return np.sin(TAU * cycles * self.t2 / self.L + phase)

    def snap(self, f):
        """Snaps a frequency so it completes a whole number of cycles per loop."""
        return np.round(np.asarray(f) * self.L) / self.L

    def tail(self, x):
        return x[..., -self.n:]

    def add(self, st, level=1.0, send=0.0):
        self.dry += st * level
        self.wet += st * level * send
