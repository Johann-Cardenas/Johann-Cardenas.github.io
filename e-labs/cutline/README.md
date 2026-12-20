# Cutline

A short-form vertical video editor (TikTok, Reels, Shorts) that runs entirely in the browser. Media, projects and model weights stay on the device; nothing is uploaded.

Open `index.html` over any static server. No build step. `features.html` maps every item of the reference feature list to what Cutline does, what it substitutes, and what it leaves out.

## Layout

```
index.html, styles.css, app.js     page, design, the single DOM controller
features.html                      feature map (honest status per feature)
sw.js, manifest.webmanifest        offline shell
src/engine/   pure, no DOM — tested in Node
  project.js        schema, defaults, migrate/validate
  timeline.js       every edit: insert, trim, roll/slip/slide, split, ripple, link, groups,
                    transitions, snapping, auto-cut to beats, transcript cuts, attributes
  time.js           speed/curve/reverse mapping, ramp presets
  keyframes.js      keyframes, easing/Bézier, animations, beat/audio modulation
  frameplan.js      planFrame(project, T): what is on screen, fully resolved
  geometry.js       layer homography (fit, crop, 2D/3D transform)
  dsp, fft, stretch (WSOLA), loudness (BS.1770-4), beats, music (generator + SFX),
  silence, captions, mixer, vision (stabilize, track, shots, colour), mp4mux,
  formats (WAV/GIF/ZIP/.cube/SRT/VTT), fcpxml, platform (safe zones, presets, preflight)
src/render/   WebGL2 compositor + GLSL, Canvas2D text/sticker rasters, scopes
src/media/    IndexedDB store, WebCodecs decoding, frame sources, import from a link
src/audio/    mix worker, playback engine, voice recorder
src/ai/       Whisper (transformers.js), MediaPipe vision, editing assistants
src/export/   WebCodecs + MP4 export, GIF, PNG sequence, audio (WAV/MP3/AAC), stills
src/ui/       panels, inspector, timeline, preview, dialogs, capture, palette
test/         node test/run.mjs — 466 checks, no dependencies
tools/banner.html   draws the E-Labs card banner
```

## Tests

```
node test/run.mjs
```

The render suite fails if a catalogue entry (effect, transition, blend mode) has no shader or frame-plan case, so a menu item cannot silently render nothing.

## Optional downloads (first use only, from public CDNs)

| Feature | Model / library |
|---|---|
| Auto captions | Whisper base / base.en (`onnx-community/whisper-base_timestamped`) via transformers.js 3, WASM |
| Background removal, reframe | MediaPipe Tasks Vision 0.10.18 (selfie segmenter, BlazeFace) |
| Text to speech | Kokoro-82M (`onnx-community/Kokoro-82M-v1.0-ONNX`) via kokoro-js 1.2.1 |
| MP3 export | LAME via lamejs 1.2.1 (LGPL) |

Without a network the editor still works; these features say they are unavailable.

## Shared code

The MP4 demuxer is imported from Stride Lab (`../stride-lab/src/engine/decode/mp4.js`), so both apps read MP4 timing the same way. Changing that file affects both.
