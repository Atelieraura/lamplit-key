# Lamplit Key

A Morse code game. Learn the alphabet, then learn to hear it.

Live at `https://atelieraura.github.io/lamplit-key/` once deployed from the Atelieraura org.

## What is inside

- **Primer.** Learn each character on a typewriter keyboard, send it on a straight key, then read it back from its shape. Characters unlock one at a time in Koch order.
- **Ear.** Five stages of pure listening: long or short, single letters, groups, words, sentences. A difficulty director keeps success near 85 percent.
- **The Line.** Ten escape levels. Wren, the station mind, speaks only in Morse.
- **Desk.** Sound mode, pitch, volume, music on or off and music volume, key speed, haptics.
- **Soundtrack.** An 11 track dark ambient album: a menu theme that plays everywhere outside the levels, and one track per level. Procedural, with full source in `tools/music`.

## Commands

- `npm install`
- `npm run dev`
- `npm test`
- `npm run build` (typecheck, tests, production build)
- `npm run music` re-renders the 11 track album from `tools/music` (see `tools/music/README.md`; needs numpy, scipy, ffmpeg)
- `npm run audio` regenerates every hardware sound (`tools/synth/synth_morse.py`; needs numpy, scipy, ffmpeg)
- `python3 tools/icons/make_icons.py` regenerates the app icons (needs Pillow)

## Deploy

1. Push to `main` in the `lamplit-key` repo of the Atelieraura org.
2. Settings, Pages, Source: GitHub Actions. The workflow in `.github/workflows/pages.yml` builds and publishes.

## Quality checks

- `tools/qa/layout_check.py` opens every screen at three phone sizes and fails if anything would need scrolling.
- `tools/qa/music_invariants.py` stress tests the music rules (one track at a time, music off means silence).
  Both need `pip install playwright && playwright install chromium` and a running `npx vite preview`.

## Upload checklist

The deploy only works if these are all in the repo (`npm run check:assets` verifies them and fails the build if not):

- `public/music/` with 11 `.m4a` tracks and `music-manifest.json` (12 files)
- `public/audio/` with 27 `.m4a` files and `audio-manifest.json` (28 files)
- `public/icons/` with 6 icon files
- `public/manifest.webmanifest` and `public/sw.js`

GitHub's web uploader accepts at most 100 files per upload and silently skips what it cannot take. Use `git add . && git commit && git push` from a terminal instead, and confirm `public/audio` shows 28 files on GitHub.

## iPhone notes

- Add to Home Screen from Safari Share. The icon is `public/icons/apple-touch-icon.png`.
- Taptic feedback needs System Haptics on in iOS Settings. Keys carry an invisible native switch so a real finger gets a real tick. Keys must stay in the docked, non scrolling area.
- Web Audio follows the silent switch on iPhone.
