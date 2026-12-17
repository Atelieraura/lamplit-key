"""Design system + drawing engine for the LAMPLIT KEY promo (720x1280, float32 RGB, numpy/cv2/PIL).

Two palettes meet in this piece, on purpose:
  AGENT   cyberpunk call UI: void black, hot red, bone white          (the game-inside-the-game)
  LAMP    the Lamplit Key brand: walnut, aged brass, amber lamp, paper tape (css tokens from src/styles/app.css)
The red alarm is replaced by the amber lamp at 6.4 s: that colour change IS the story beat.

Safe space (9:16 social UI): content stays inside x 48..672, y 140..1062. Decoration may bleed.
"""
import math
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
W, H = 720, 1280
SAFE = (48, 140, 672, 1062)


def hexc(h):
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (1, 3, 5)], np.float32)


COL = dict(
    void=hexc("#050405"), red=hexc("#ff2347"), red_hi=hexc("#ff7c90"), red_lo=hexc("#7a0c1f"),
    bone=hexc("#ece6e2"), ash=hexc("#8d8588"), dim=hexc("#4a4446"), white=hexc("#ffffff"),
    amber=hexc("#ffb454"), amber_hi=hexc("#ffe2aa"), brass=hexc("#b8914a"), brass_hi=hexc("#e6c987"), brass_lo=hexc("#7a5c2a"),
    tape=hexc("#eadfc4"), tape_edge=hexc("#cdbf9d"), ink=hexc("#2a1d12"), w0=hexc("#0d0806"), w1=hexc("#17100b"),
    w2=hexc("#241912"), w3=hexc("#33241a"), ox=hexc("#6b1f1f"), verd=hexc("#6f9a8a"), txt=hexc("#efe4cc"),
)

# ------------------------------------------------------------------ easing
def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def pr(t, a, b):
    """progress of t through [a, b], clamped"""
    return clamp((t - a) / (b - a)) if b != a else float(t >= a)


def eo3(x):
    x = clamp(x)
    return 1 - (1 - x) ** 3


def eo5(x):
    x = clamp(x)
    return 1 - (1 - x) ** 5


def eio(x):
    x = clamp(x)
    return x * x * (3 - 2 * x)


def eback(x, s=1.9):
    x = clamp(x) - 1
    return x * x * ((s + 1) * x + s) + 1


def lerp(a, b, k):
    return a + (b - a) * k


def expd(dt, tau):
    """exp decay envelope, 0 before the event"""
    return math.exp(-dt / tau) if dt >= 0 else 0.0


def since(t, times):
    """seconds since the most recent event in `times` (sorted); 99 if none"""
    best = 99.0
    for x in times:
        if x <= t + 1e-9:
            best = min(best, t - x)
    return best


# ------------------------------------------------------------------ fonts
FONT_FILES = {
    "anton": ("Anton-Regular.ttf", None),
    "mono": ("JetBrainsMono[wght].ttf", 700),
    "monol": ("JetBrainsMono[wght].ttf", 400),
    "serif": ("CormorantGaramond-Italic[wght].ttf", 600),
    "sans": ("Jost[wght].ttf", 600),
    "tape": ("AnonymousPro-Bold.ttf", None),
}
_fonts, _tiles = {}, {}


def font(fk, size):
    key = (fk, int(size))
    if key not in _fonts:
        fn, wg = FONT_FILES[fk]
        f = ImageFont.truetype(str(ROOT / "assets" / "fonts" / fn), int(size))
        if wg is not None:
            try:
                f.set_variation_by_axes([wg])
            except Exception:
                pass
        _fonts[key] = f
    return _fonts[key]


def tile(fk, size, ch, stroke=0, outline=False):
    """grayscale glyph mask + metrics, cached. Baseline sits at y = pad + asc."""
    key = (fk, int(size), ch, stroke, outline)
    if key in _tiles:
        return _tiles[key]
    f = font(fk, size)
    asc, desc = f.getmetrics()
    adv = f.getlength(ch)
    pad = int(stroke) + int(size * 0.14) + 3
    w, h = int(math.ceil(adv)) + 2 * pad, asc + desc + 2 * pad

    def draw(sw):
        im = Image.new("L", (w, h), 0)
        ImageDraw.Draw(im).text((pad, pad + asc), ch, font=f, fill=255, anchor="ls", stroke_width=sw, stroke_fill=255)
        return np.asarray(im, np.float32) / 255.0

    if outline:
        m = np.clip(draw(max(1, stroke)) - draw(0), 0, 1)
    else:
        m = draw(stroke)
    t = dict(m=m, adv=adv, pad=pad, asc=asc, w=w, h=h)
    _tiles[key] = t
    return t


def measure(fk, size, s, track=0.0):
    return sum(tile(fk, size, c)["adv"] for c in s) + track * max(0, len(s) - 1)


def cap_h(fk, size):
    f = font(fk, size)
    b = f.getbbox("H", anchor="ls")
    return -b[1]


# ------------------------------------------------------------------ frame + compositing
class Frame:
    def __init__(self):
        self.F = np.zeros((H, W, 3), np.float32)      # base colour
        self.E = np.zeros((H, W, 3), np.float32)      # emissive: blurred into bloom in post
        self.boxes = []                               # for the safe-space audit

    def reg(self, name, bbox, kind="text", group=None):
        self.boxes.append((name, tuple(float(v) for v in bbox), kind, group or name))


def _comp(fr, m, ox, oy, color, alpha=1.0, glow=0.0, add=False, chroma=0.0):
    h, w = m.shape[:2]
    if chroma >= 1.0:
        for ch, dx in enumerate((-chroma, 0.0, chroma)):
            _comp1(fr, m, ox + int(round(dx)), oy, color, alpha, glow, add, ch)
        return
    x0, y0, x1, y1 = max(ox, 0), max(oy, 0), min(ox + w, W), min(oy + h, H)
    if x1 <= x0 or y1 <= y0 or alpha <= 0:
        return
    mm = m[y0 - oy:y1 - oy, x0 - ox:x1 - ox, None] * alpha
    d = fr.F[y0:y1, x0:x1]
    if add:
        d += mm * color
    else:
        d *= 1 - mm
        d += mm * color
    if glow > 0:
        fr.E[y0:y1, x0:x1] += mm * color * glow


def _comp1(fr, m, ox, oy, color, alpha, glow, add, ch):
    h, w = m.shape[:2]
    x0, y0, x1, y1 = max(ox, 0), max(oy, 0), min(ox + w, W), min(oy + h, H)
    if x1 <= x0 or y1 <= y0 or alpha <= 0:
        return
    mm = m[y0 - oy:y1 - oy, x0 - ox:x1 - ox] * alpha
    d = fr.F[y0:y1, x0:x1, ch]
    if add:
        d += mm * color[ch]
    else:
        d *= 1 - mm
        d += mm * color[ch]
    if glow > 0:
        fr.E[y0:y1, x0:x1, ch] += mm * color[ch] * glow


def put_tile(fr, m, x0, y0, color, alpha=1.0, glow=0.0, sx=1.0, sy=1.0, rot=0.0, pivot=None, blur=0.0, chroma=0.0, add=False):
    """paste mask `m` with its top-left at (x0, y0), optional scale/rotation about `pivot`, blur and RGB split."""
    h, w = m.shape[:2]
    x0, y0 = float(x0), float(y0)
    if abs(sx - 1) < 1e-3 and abs(sy - 1) < 1e-3 and abs(rot) < 1e-4:
        ox, oy = int(round(x0)), int(round(y0))
        mm = m
    else:
        px, py = pivot if pivot is not None else (x0 + w / 2, y0 + h / 2)
        c, s = math.cos(rot), math.sin(rot)
        A = np.array([[c * sx, -s * sy], [s * sx, c * sy]], np.float64)
        pts = np.array([[x0, y0], [x0 + w, y0], [x0, y0 + h], [x0 + w, y0 + h]], np.float64)
        dst = (pts - [px, py]) @ A.T + [px, py]
        mg = int(3 * blur) + 2
        ix0, iy0 = int(math.floor(dst[:, 0].min())) - mg, int(math.floor(dst[:, 1].min())) - mg
        ix1, iy1 = int(math.ceil(dst[:, 0].max())) + mg, int(math.ceil(dst[:, 1].max())) + mg
        ix0c, iy0c, ix1c, iy1c = max(ix0, -2), max(iy0, -2), min(ix1, W + 2), min(iy1, H + 2)
        if ix1c <= ix0c or iy1c <= iy0c:
            return
        t = A @ (np.array([x0, y0]) - [px, py]) + [px, py] - [ix0c, iy0c]
        M = np.hstack([A, t[:, None]]).astype(np.float32)
        mm = cv2.warpAffine(m, M, (ix1c - ix0c, iy1c - iy0c), flags=cv2.INTER_LINEAR, borderValue=0)
        ox, oy = ix0c, iy0c
    if blur > 0.3:
        mm = cv2.GaussianBlur(mm, (0, 0), blur)
    _comp(fr, mm, ox, oy, color, alpha, glow, add, chroma)


def text(fr, s, fk, size, x, y, color, anchor="l", track=0.0, alpha=1.0, glow=0.0, stroke=0, outline=False,
         fx=None, reg=None, kind="text", group=None, add=False, line_h=None):
    """Draw one line. (x, y) = anchor x, BASELINE y. fx(i, n, ch) -> dict(dx dy sx sy rot alpha blur chroma color glow)
    for per-glyph kinetic type. Returns (left, right)."""
    size = int(round(size))
    tl = [tile(fk, size, c, stroke, outline) for c in s]
    total = sum(t["adv"] for t in tl) + track * max(0, len(s) - 1)
    x0 = x - total * {"l": 0.0, "c": 0.5, "r": 1.0}[anchor]
    cx = x0
    n = len(s)
    for i, (ch, t) in enumerate(zip(s, tl)):
        p = fx(i, n, ch) if fx else {}
        a = alpha * p.get("alpha", 1.0)
        if a > 0.003 and ch != " ":
            gx, gy = cx - t["pad"], y - t["pad"] - t["asc"]
            put_tile(fr, t["m"], gx + p.get("dx", 0.0), gy + p.get("dy", 0.0), p.get("color", color), a,
                     glow + p.get("glow", 0.0), p.get("sx", 1.0), p.get("sy", 1.0), p.get("rot", 0.0),
                     (cx + t["adv"] / 2 + p.get("dx", 0.0), y - cap_h(fk, size) / 2 + p.get("dy", 0.0)),
                     p.get("blur", 0.0), p.get("chroma", 0.0), add)
        cx += t["adv"] + track
    if reg:
        ch_ = cap_h(fk, size)
        fr.reg(reg, (x0, y - ch_, x0 + total, y + size * 0.05), kind, group or reg)
    return x0, x0 + total


def rect(fr, x0, y0, x1, y1, color, alpha=1.0, glow=0.0, add=False):
    x0, y0, x1, y1 = int(round(x0)), int(round(y0)), int(round(x1)), int(round(y1))
    x0c, y0c, x1c, y1c = max(x0, 0), max(y0, 0), min(x1, W), min(y1, H)
    if x1c <= x0c or y1c <= y0c or alpha <= 0:
        return
    d = fr.F[y0c:y1c, x0c:x1c]
    if add:
        d += alpha * color
    else:
        d *= 1 - alpha
        d += alpha * color
    if glow > 0:
        fr.E[y0c:y1c, x0c:x1c] += alpha * color * glow


def paint(fr, bbox, fn, color, alpha=1.0, glow=0.0, add=False, chroma=0.0):
    """draw with cv2 into a small uint8 ROI (fn(img, ox, oy) draws in LOCAL coords = world - (ox, oy)) then composite."""
    x0, y0, x1, y1 = (int(math.floor(bbox[0])), int(math.floor(bbox[1])), int(math.ceil(bbox[2])), int(math.ceil(bbox[3])))
    x0c, y0c, x1c, y1c = max(x0, 0), max(y0, 0), min(x1, W), min(y1, H)
    if x1c <= x0c or y1c <= y0c or alpha <= 0:
        return
    img = np.zeros((y1c - y0c, x1c - x0c), np.uint8)
    fn(img, x0c, y0c)
    _comp(fr, img.astype(np.float32) / 255.0, x0c, y0c, color, alpha, glow, add, chroma)


def line(fr, p0, p1, color, th=2, alpha=1.0, glow=0.0, add=False):
    pad = th + 3
    bb = (min(p0[0], p1[0]) - pad, min(p0[1], p1[1]) - pad, max(p0[0], p1[0]) + pad, max(p0[1], p1[1]) + pad)
    paint(fr, bb, lambda im, ox, oy: cv2.line(im, (int(round(p0[0] - ox)), int(round(p0[1] - oy))), (int(round(p1[0] - ox)), int(round(p1[1] - oy))), 255, max(1, int(th)), cv2.LINE_AA),
          color, alpha, glow, add)


def poly(fr, pts, color, th=2, alpha=1.0, glow=0.0, closed=False, fill=False, add=False):
    P = np.array(pts, np.float32)
    pad = th + 3
    bb = (P[:, 0].min() - pad, P[:, 1].min() - pad, P[:, 0].max() + pad, P[:, 1].max() + pad)

    def fn(im, ox, oy):
        a = np.round((P - [ox, oy])).astype(np.int32).reshape(-1, 1, 2)
        if fill:
            cv2.fillPoly(im, [a], 255, cv2.LINE_AA)
        else:
            cv2.polylines(im, [a], closed, 255, max(1, int(th)), cv2.LINE_AA)
    paint(fr, bb, fn, color, alpha, glow, add)


def ring(fr, c, r, color, th=2, alpha=1.0, glow=0.0, a0=0, a1=360, fill=False, add=False):
    pad = th + 3
    bb = (c[0] - r - pad, c[1] - r - pad, c[0] + r + pad, c[1] + r + pad)
    paint(fr, bb, lambda im, ox, oy: cv2.ellipse(im, (int(round(c[0] - ox)), int(round(c[1] - oy))), (int(round(r)), int(round(r))), 0, a0, a1, 255, -1 if fill else max(1, int(th)), cv2.LINE_AA),
          color, alpha, glow, add)


def rrect(fr, x0, y0, x1, y1, rad, color, alpha=1.0, glow=0.0, th=0, add=False):
    """rounded rectangle, 2x supersampled. th=0 fills."""
    bb = (x0 - 2, y0 - 2, x1 + 2, y1 + 2)

    def fn(im, ox, oy):
        s = 2
        big = Image.new("L", (im.shape[1] * s, im.shape[0] * s), 0)
        d = ImageDraw.Draw(big)
        box = [(x0 - ox) * s, (y0 - oy) * s, (x1 - ox) * s - 1, (y1 - oy) * s - 1]
        if th:
            d.rounded_rectangle(box, radius=rad * s, outline=255, width=int(th * s))
        else:
            d.rounded_rectangle(box, radius=rad * s, fill=255)
        im[:] = np.asarray(big.resize((im.shape[1], im.shape[0]), Image.LANCZOS))
    paint(fr, bb, fn, color, alpha, glow, add)


def radial(fr, cx, cy, r, color, alpha=1.0, add=True, power=2.0, sy=1.0):
    """soft radial light (gaussian-ish falloff)."""
    x0, y0, x1, y1 = int(cx - r), int(cy - r * sy), int(cx + r), int(cy + r * sy)
    x0c, y0c, x1c, y1c = max(x0, 0), max(y0, 0), min(x1, W), min(y1, H)
    if x1c <= x0c or y1c <= y0c:
        return
    yy, xx = np.mgrid[y0c:y1c, x0c:x1c].astype(np.float32)
    d = np.sqrt(((xx - cx) / r) ** 2 + ((yy - cy) / (r * sy)) ** 2)
    m = np.clip(1 - d, 0, 1) ** power
    _comp(fr, m, x0c, y0c, color, alpha, 0.0, add)


def vgrad(fr, y0, y1, c0, c1, a0, a1):
    """vertical gradient overlay between y0..y1: colour c0->c1, alpha a0->a1 (alpha applied over; clamps outside)."""
    ys = np.arange(H, dtype=np.float32)
    k = np.clip((ys - y0) / max(1, (y1 - y0)), 0, 1)
    a = (a0 + (a1 - a0) * k)[:, None, None]
    col = c0[None, None, :] + (c1 - c0)[None, None, :] * k[:, None, None]
    fr.F *= 1 - a
    fr.F += a * col


def glitch_bar(fr, rng, n, maxh, color, alpha):
    for _ in range(n):
        y = rng.integers(140, 1100)
        h = rng.integers(2, maxh)
        x0 = rng.integers(0, W - 40)
        w = rng.integers(40, 420)
        rect(fr, x0, y, x0 + w, y + h, color, alpha, 0.6)
