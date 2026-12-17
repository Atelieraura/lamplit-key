#!/usr/bin/env python3
"""Draws the Lamplit Key app icons: an amber lamp in a brass ring over walnut, with a dot and a dash beneath."""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parents[2] / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)
S = 2048  # supersampled canvas


def background() -> Image.Image:
    y, x = np.mgrid[0:S, 0:S].astype(np.float32)
    d = np.sqrt(((x - S * 0.5) / S) ** 2 + ((y - S * 0.40) / S) ** 2)
    glow = np.clip(1 - d / 0.55, 0, 1) ** 2.2
    base = np.array([23, 16, 11], np.float32)
    amber = np.array([255, 180, 84], np.float32)
    vig = np.clip(1 - np.sqrt(((x - S / 2) / S) ** 2 + ((y - S / 2) / S) ** 2) * 1.2, 0.55, 1)
    img = (base[None, None, :] * vig[..., None]) + amber[None, None, :] * glow[..., None] * 0.30
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB")


def artwork(scale: float) -> Image.Image:
    img = background().convert("RGBA")
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    c = S / 2
    cy = S * 0.42
    r = S * 0.17 * scale
    ring = S * 0.235 * scale
    # brass ring with a darker inner edge
    d.ellipse([c - ring, cy - ring, c + ring, cy + ring], fill=(184, 145, 74, 255))
    d.ellipse([c - ring * 0.86, cy - ring * 0.86, c + ring * 0.86, cy + ring * 0.86], fill=(122, 92, 42, 255))
    d.ellipse([c - ring * 0.80, cy - ring * 0.80, c + ring * 0.80, cy + ring * 0.80], fill=(23, 16, 11, 255))
    # lamp
    d.ellipse([c - r, cy - r, c + r, cy + r], fill=(255, 180, 84, 255))
    d.ellipse([c - r * 0.55, cy - r * 0.62, c + r * 0.15, cy - r * 0.05], fill=(255, 226, 170, 255))
    # dot and dash
    y0 = S * 0.74 if scale == 1 else S * 0.5 + (S * 0.24 * scale)
    h = S * 0.075 * scale
    dot = S * 0.075 * scale
    x0 = c - S * 0.20 * scale
    d.ellipse([x0 - dot, y0 - dot, x0 + dot, y0 + dot], fill=(234, 223, 196, 255))
    d.rounded_rectangle([c - S * 0.04 * scale, y0 - h, c + S * 0.26 * scale, y0 + h], radius=h, fill=(234, 223, 196, 255))
    glow = layer.filter(ImageFilter.GaussianBlur(S * 0.02))
    img.alpha_composite(Image.blend(Image.new("RGBA", (S, S), (0, 0, 0, 0)), glow, 0.35))
    img.alpha_composite(layer)
    return img.convert("RGB")


def save(img: Image.Image, name: str, size: int) -> None:
    img.resize((size, size), Image.LANCZOS).save(OUT / name, optimize=True)
    print(name, size)


full = artwork(1.0)
safe = artwork(0.70)  # maskable icons keep everything inside the central 80 percent
save(full, "apple-touch-icon.png", 180)
save(full, "icon-192.png", 192)
save(full, "icon-512.png", 512)
save(safe, "icon-maskable-512.png", 512)
save(full, "favicon-32.png", 32)
