# Lamplit Key

A Morse code game. Learn the alphabet, then learn to hear it.

Live at `https://atelieraura.github.io/lamplit-key/` once deployed from the Atelieraura org.

## What is inside

- **Primer.** Learn each character on a typewriter keyboard, send it on a straight key, then read it back from its shape. Characters unlock one at a time in Koch order.
- **Ear.** Five stages of pure listening: long or short, single letters, groups, words, sentences. A difficulty director keeps success near 85 percent.
- **The Line.** Ten escape levels. Wren, the station mind, speaks only in Morse.
- **Desk.** Sound mode, pitch, volume, key speed, haptics.

## Commands

- `npm install`
- `npm run dev`
- `npm test`
- `npm run build` (typecheck, tests, production build)
- `npm run audio` regenerates every hardware sound (`tools/synth/synth_morse.py`; needs numpy, scipy, ffmpeg)
- `python3 tools/icons/make_icons.py` regenerates the app icons (needs Pillow)

## Deploy

1. Push to `main` in the `lamplit-key` repo of the Atelieraura org.
2. Settings, Pages, Source: GitHub Actions. The workflow in `.github/workflows/pages.yml` builds and publishes.

## iPhone notes

- Add to Home Screen from Safari Share. The icon is `public/icons/apple-touch-icon.png`.
- Taptic feedback needs System Haptics on in iOS Settings. Keys carry an invisible native switch so a real finger gets a real tick. Keys must stay in the docked, non scrolling area.
- Web Audio follows the silent switch on iPhone.
