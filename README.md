# Mosic

A static web app. No build step, no server code, no accounts, no analytics.

## Publish
mosic.org is served by GitHub Pages from `main`: run `npm run release`, commit and push. `CNAME` and `.nojekyll` belong to that setup. For any other host:

1. If any file changed, run `npm run release`. It writes the offline file list and a new version into `sw.js`.
2. Upload everything except `tests/`, `tools/`, `package.json` and this file to an HTTPS host. A subdirectory such as `/v1/` works, because all paths are relative.
3. Serve `.js` as `text/javascript`, `.webmanifest` as `application/manifest+json`, and send `Cache-Control: no-cache` for `sw.js` and `index.html`.

A visitor who already has Mosic open keeps that version until all its tabs are closed.

## Run locally
`npm start`, then open http://127.0.0.1:8123. Opening `index.html` straight from disk does not work, because browsers block modules there.

## Check
`npm test` runs the score, link, file and MIDI checks. `tests/browser.mjs` drives the real app in Chromium; its first lines say how.

## Where things are
- `js/core` project format, validation, undo history
- `js/music` composer, theory, palettes, performance tools
- `js/audio` instruments (`struck.js` models harp, marimba and crystal), mixer, limiter, live player, WAV renderer
- `js/visual` Silk, Halo, Ink, Resonance, Orrery, Tide, the light and glow stage (`gl.js`) and the 2D fallback
- `js/worlds` four playable pictures: Mandala, Rain Harp (`strings.js`), Echo Pond, Aurora Choir. `world.js` is their host: it tunes them to the piece's chords, plays them through the engine's `guest` hook and writes them into the melody track. `light.js` draws lines and points of light, with a 2D fallback
- `js/ui` editors and dialogs, `js/main.js` joins them
- `js/io` library, remix links, MIDI, clips, recordings
- `imprint.html` imprint, privacy, credits. `licenses.json` source and license of every shipped asset
