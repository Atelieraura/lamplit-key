"""Post chain + weather: rain, lightning flash, bloom, chromatic split, slice tears, scanlines, grain, vignette,
camera pulse. Everything is a pure function of time (or frame number), so any frame can be rendered alone."""
import math

import cv2
import numpy as np

import cues as Q
from design import COL, H, W, clamp, expd

TINT = dict(cool=np.array([0.80, 0.88, 1.00], np.float32), red=np.array([1.0, 0.20, 0.28], np.float32), amber=np.array([1.0, 0.72, 0.34], np.float32))

_R = np.random.default_rng(77)
_N = 330
RAIN = dict(x=_R.uniform(-160, W + 40, _N), y=_R.uniform(0, H + 400, _N), v=_R.uniform(1500, 2600, _N), L=_R.uniform(34, 150, _N), a=_R.uniform(0.25, 1.0, _N), th=_R.choice([1, 1, 1, 2], _N))
YY, XX = np.mgrid[0:H, 0:W].astype(np.float32)
VIG = (1 - 0.55 * np.clip(((XX - W / 2) / (W * 0.72)) ** 2 + ((YY - H / 2) / (H * 0.70)) ** 2, 0, 1) ** 1.2)[..., None].astype(np.float32)
SCAN = (1 - 0.07 * (YY.astype(np.int32) % 3 == 0))[..., None].astype(np.float32)
GRAIN = [(_R.standard_normal((H, W)).astype(np.float32) * 0.035)[..., None] for _ in range(6)]


def flash_amt(t):
    """sum of lightning flashes: (amount, tint colour). Starts on the exact frame of each strike (dt = 0 -> full)."""
    tot, col = 0.0, np.zeros(3, np.float32)
    for t0, tint, s in Q.STRIKES:
        dt = t - t0
        if dt < -1e-9:
            continue
        a = expd(dt, 0.035) + 0.55 * expd(dt - 0.09, 0.05) * (dt >= 0.09) + 0.28 * expd(dt - 0.19, 0.07) * (dt >= 0.19)
        a *= s
        tot += a
        col += TINT[tint] * a
    if tot > 1e-4:
        col /= tot
    return min(tot, 1.4), col


def hit_env(t, tau=0.14):
    return min(1.6, sum(w * expd(t - th, tau) for th, w in Q.HITS))


def pulse_env(t):
    """camera bump: kicks + heartbeats"""
    k = sum(expd(t - x, 0.11) for x in Q.KICKS) + sum(0.8 * expd(t - x, 0.13) for x in Q.HEARTS) + sum(0.55 * expd(t - x - 0.27, 0.1) * (t >= x + 0.27) for x in Q.HEARTS)
    return min(1.3, k)


def rain_layer(t, tint, gain, slant=0.20, speed=1.0):
    """additive streaks. returns HxWx3 float to add."""
    d = RAIN
    can = np.zeros((H, W), np.uint8)
    span = H + 400
    for i in range(_N):
        y = (d["y"][i] + d["v"][i] * speed * t) % span - 200
        x = ((d["x"][i] - slant * d["v"][i] * speed * t) % (W + 300)) - 150
        L = d["L"][i]
        cv2.line(can, (int(x), int(y)), (int(x + slant * L), int(y - L)), int(255 * d["a"][i]), int(d["th"][i]), cv2.LINE_AA)
    return (can.astype(np.float32) / 255.0)[..., None] * (tint * gain)


def ca_shift(F, px):
    """chromatic aberration: red left, blue right."""
    if px < 0.4:
        return F
    out = F.copy()
    for ch, dx in ((0, -px), (2, px)):
        M = np.float32([[1, 0, dx], [0, 1, 0]])
        out[..., ch] = cv2.warpAffine(F[..., ch], M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return out


def tears(F, rng, n, maxdx, band=(4, 46)):
    for _ in range(n):
        y = int(rng.integers(120, H - 80))
        h = int(rng.integers(*band))
        dx = int(rng.integers(-maxdx, maxdx + 1))
        F[y:y + h] = np.roll(F[y:y + h], dx, axis=1)
    return F


def bloom(F, E, strength=1.0):
    src = np.maximum(F - 0.50, 0) * 1.25 + E
    sm = cv2.resize(src, (W // 4, H // 4), interpolation=cv2.INTER_AREA)
    b1 = cv2.GaussianBlur(sm, (0, 0), 2.2)
    b2 = cv2.GaussianBlur(sm, (0, 0), 7.5)
    b3 = cv2.GaussianBlur(sm, (0, 0), 18)
    big = cv2.resize(0.75 * b1 + 0.65 * b2 + 0.45 * b3, (W, H), interpolation=cv2.INTER_LINEAR)
    return F + big * strength


def finish(fr, t, f, rain=None, camera=True, fade=1.0, glitch=0.0, flash_on=True, bloom_k=1.0):
    """run the post chain on a Frame, return uint8 HxWx3 RGB."""
    rng = np.random.default_rng(f * 7919 + 13)
    F = fr.F
    if rain is not None:
        F += rain_layer(t, rain["tint"], rain["gain"])
    F = bloom(F, fr.E, bloom_k)
    hit = hit_env(t)
    pul = pulse_env(t)
    fa, fcol = flash_amt(t) if flash_on else (0.0, np.zeros(3, np.float32))
    # camera: kick zoom + hit shake
    if camera:
        z = 1.0 + 0.010 * pul + 0.014 * min(hit, 1.2) + 0.004 * math.sin(t * 1.7)
        sh = 3.2 * min(hit, 1.2) * math.sin(t * 91.0) + 0.8 * math.sin(t * 5.3)
        sv = 2.6 * min(hit, 1.2) * math.cos(t * 83.0)
        M = np.float32([[z, 0, (1 - z) * W / 2 + sh], [0, z, (1 - z) * H / 2 + sv]])
        F = cv2.warpAffine(F, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    # chromatic split rides the hits and the flash
    F = ca_shift(F, 1.0 + 7.0 * min(hit, 1.2) + 5.0 * min(fa, 1.0) + glitch * 6)
    if hit > 0.55 or fa > 0.5 or glitch > 0.2:
        F = tears(F, rng, int(2 + 7 * min(1, hit * 0.7 + glitch)), int(10 + 46 * min(1, hit + glitch)))
    # lightning: lift + tint
    if fa > 1e-3:
        F = F * (1 + 0.55 * fa) + fcol * fa * 0.72
    F = F * VIG * SCAN + GRAIN[f % 6] * (0.9 + 0.5 * (1 - VIG))
    # filmic top end + fade
    F = np.where(F > 0.78, 0.78 + 0.22 * np.tanh((F - 0.78) / 0.22), F)
    F = np.clip(F * fade, 0, 1)
    return (F * 255 + 0.5).astype(np.uint8)
