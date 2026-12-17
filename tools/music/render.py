#!/usr/bin/env python3
"""Renders the Lamplit Key album.

    python3 tools/music/render.py              render every track into public/music
    python3 tools/music/render.py l08 menu     render only some tracks
    python3 tools/music/render.py --wav        also keep 16 bit WAVs in tools/music/out

Output per track is an AAC .m4a plus music-manifest.json. Each file holds the loop plus a short margin on both
sides (the margin is the same music, because every track is a perfect loop). The game loops the interior section
loopStart..loopEnd, so encoder padding at the file edges can never be heard as a gap.
Needs numpy, scipy and ffmpeg.
"""
from __future__ import annotations
import argparse, json, subprocess, sys, tempfile
from pathlib import Path
import numpy as np
from scipy.io import wavfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lkmusic.dsp import SR, Ctx, low_shelf, reverb  # noqa: E402
from lkmusic.tracks import TRACKS  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "music"
WAVDIR = Path(__file__).resolve().parent / "out"
MARGIN = 0.25  # seconds of repeated music either side of the loop
TARGET_RMS_DB = -19.0  # the reference sits near -17, this leaves room for game sounds on top


def master(c: Ctx, rev_s: float, damp: float) -> np.ndarray:
    mix = c.dry + reverb(c.wet, rev_s, damp, seed=int(c.rng.integers(1, 10_000)))
    mix -= mix.mean(axis=1, keepdims=True)
    mix = low_shelf(mix, 70.0, 0.4)  # phone speakers cannot play the sub, so it must not hog the level
    mix = np.tanh(mix * 1.1) / 1.1  # gentle glue, rounds off the biggest thunder peaks
    rms = np.sqrt((mix ** 2).mean())
    mix *= 10 ** (TARGET_RMS_DB / 20) / (rms + 1e-12)
    peak = np.abs(mix).max()
    if peak > 0.89:
        mix = np.tanh(mix / peak * 1.4) / np.tanh(1.4) * 0.89
    return mix


def tile_with_margin(x: np.ndarray, margin_s: float) -> np.ndarray:
    n = x.shape[1]
    m = int(margin_s * SR)
    idx = (np.arange(n + 2 * m) - m) % n
    return x[:, idx]


def encode(x: np.ndarray, path: Path, keep_wav: Path | None) -> None:
    pcm = (np.clip(x.T, -1, 1) * 32767).astype(np.int16)
    with tempfile.TemporaryDirectory() as d:
        wav = Path(d) / "t.wav"
        wavfile.write(wav, SR, pcm)
        if keep_wav:
            keep_wav.parent.mkdir(parents=True, exist_ok=True)
            wavfile.write(keep_wav, SR, pcm)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-c:a", "aac", "-b:a", "112k", "-ar", str(SR), "-movflags", "+faststart", str(path)], check=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("ids", nargs="*")
    ap.add_argument("--wav", action="store_true")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    manifest_path = OUT / "music-manifest.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {"tracks": {}}
    for tr in TRACKS:
        if args.ids and tr.id not in args.ids:
            continue
        c = Ctx(tr.bpm, tr.bars, tr.seed)
        tr.build(c)
        x = master(c, tr.reverb, tr.damp)
        file = f"{tr.id}.m4a"
        encode(tile_with_margin(x, MARGIN), OUT / file, (WAVDIR / f"{tr.id}.wav") if args.wav else None)
        manifest["tracks"][tr.id] = {
            "file": file, "title": tr.title, "subtitle": tr.subtitle, "bpm": tr.bpm,
            "loopStart": MARGIN, "loopEnd": round(MARGIN + c.L, 4), "duration": round(c.L + 2 * MARGIN, 4),
        }
        print(f"{tr.id:5s} {tr.title:20s} {c.L:5.1f}s  rms {20*np.log10(np.sqrt((x**2).mean())):5.1f} dB  peak {np.abs(x).max():.2f}")
    order = [t.id for t in TRACKS]
    manifest["tracks"] = {k: manifest["tracks"][k] for k in order if k in manifest["tracks"]}
    manifest["album"] = "The Dark Line (Original Soundtrack)"
    manifest_path.write_text(json.dumps(manifest, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
