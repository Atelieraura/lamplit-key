# Lamplit Key promo - 13 s, 720x1280, 30 fps (all Python)
    python3 src/score.py                       # out/score.wav  (needs numpy, scipy)
    python3 src/render.py --still 1,3.7,8.6    # preview PNGs
    python3 src/render.py --audit              # safe-space audit (text vs text/face/margins): 0 / 0
    python3 src/render.py --video out/lamplit_promo_13s_720x1280.mp4   # needs opencv, pillow, ffmpeg
src/cues.py is the single cue sheet: edit times there and both picture and sound follow.
Morse speed: WREN_DITS / OP_DITS / BURST_DIT in cues.py (burst speed so both phrases fit in 13 s).
Fonts (OFL): Anton, JetBrains Mono, Cormorant Garamond, Jost, Anonymous Pro. SFX: key/sounder/relay/lamp/tape/ambience from lamplit-key/public/audio.
