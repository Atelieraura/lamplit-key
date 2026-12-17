"""Renderer + muxer.

    python render.py --still 0.3,1.5,2.7,3.7        # PNGs at those times  -> out/still_<t>.png
    python render.py --audit                        # safe-space audit over every 2nd frame
    python render.py --video out/lamplit_promo.mp4  # all 390 frames (2 worker processes), then mux out/score.wav
"""
import argparse
import os
import subprocess
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import numpy as np

import cues as Q
import fx
import scenes
from design import SAFE

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "out"


def frame_rgb(f):
    fr, post = scenes.render(f)
    return fx.finish(fr, f / Q.FPS, f, **post), fr


def _chunk(args):
    a, b, path = args
    ff = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{Q.W}x{Q.H}", "-r", str(Q.FPS), "-i", "-",
                           "-c:v", "libx264", "-preset", "slow", "-crf", "15", "-pix_fmt", "yuv420p", "-profile:v", "high", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", path],
                          stdin=subprocess.PIPE)
    t0 = time.time()
    for f in range(a, b):
        img, _ = frame_rgb(f)
        ff.stdin.write(img.tobytes())
        if (f - a) % 40 == 0:
            print(f"  frames {a}-{b}: {f - a}/{b - a}  {time.time() - t0:.0f}s", flush=True)
    ff.stdin.close()
    ff.wait()
    return path


def video(path, workers=2):
    OUT.mkdir(exist_ok=True)
    n = Q.NF
    step = -(-n // workers)
    jobs = [(i, min(n, i + step), str(OUT / f"_part{k}.mp4")) for k, i in enumerate(range(0, n, step))]
    with ProcessPoolExecutor(len(jobs)) as ex:
        parts = list(ex.map(_chunk, jobs))
    lst = OUT / "_list.txt"
    lst.write_text("".join(f"file '{p}'\n" for p in parts))
    silent = OUT / "_silent.mp4"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(silent)], check=True)
    wav = OUT / "score.wav"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(silent), "-i", str(wav), "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-ar", "48000",
                    "-t", f"{Q.DUR:.3f}", "-movflags", "+faststart", path], check=True)
    for p in parts + [str(lst), str(silent)]:
        os.remove(p)
    print("done", path)


def stills(times):
    OUT.mkdir(exist_ok=True)
    for s in times:
        f = min(Q.NF - 1, int(round(float(s) * Q.FPS)))
        img, _ = frame_rgb(f)
        p = OUT / f"still_{float(s):g}.png"
        cv2.imwrite(str(p), cv2.cvtColor(img, cv2.COLOR_RGB2BGR))
        print("wrote", p)


def audit(step=2):
    """safe space: (1) text boxes of different groups must not overlap each other or the protected face / key art,
    (2) text must sit inside SAFE. Reports distinct offenders."""
    bad_o, bad_s = {}, {}
    for f in range(0, Q.NF, step):
        _, fr = frame_rgb(f)
        bx = fr.boxes
        for i, (n1, b1, k1, g1) in enumerate(bx):
            if k1 == "text":
                if b1[0] < SAFE[0] - 2 or b1[2] > SAFE[2] + 2 or b1[1] < SAFE[1] - 2 or b1[3] > SAFE[3] + 2:
                    bad_s.setdefault(n1, f)
            for (n2, b2, k2, g2) in bx[i + 1:]:
                if g1 == g2 or "deco" in (k1, k2) or (k1 != "text" and k2 != "text"):
                    continue
                if b1[0] < b2[2] and b2[0] < b1[2] and b1[1] < b2[3] and b2[1] < b1[3]:
                    bad_o.setdefault((n1, n2), f)
    print("overlaps:", len(bad_o))
    for k, f in bad_o.items():
        print("  OVERLAP", k, "first at frame", f, f"({f / Q.FPS:.2f}s)")
    print("outside safe frame:", len(bad_s))
    for k, f in bad_s.items():
        print("  OUTSIDE", k, "first at frame", f)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--still")
    ap.add_argument("--audit", action="store_true")
    ap.add_argument("--video")
    ap.add_argument("--workers", type=int, default=2)
    a = ap.parse_args()
    if a.still:
        stills(a.still.split(","))
    if a.audit:
        audit()
    if a.video:
        video(a.video, a.workers)
