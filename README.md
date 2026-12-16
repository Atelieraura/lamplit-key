# Lamplit Key

A Morse code game. Learn the alphabet, then learn to hear it.

Deploys to `https://atelieraura.github.io/lamplit-key/` from the Atelieraura GitHub org.

## Commands

- `npm install`
- `npm run dev`
- `npm run test` (codec, timing, decoder, curriculum and engine tests)
- `npm run audio` (regenerates every hardware sound with `tools/synth/synth_morse.py`; needs numpy, scipy and ffmpeg)
- `npm run build`

## Deploy

1. Create the repo `lamplit-key` in the Atelieraura org and push to `main`.
2. Settings, Pages, Source: GitHub Actions.
