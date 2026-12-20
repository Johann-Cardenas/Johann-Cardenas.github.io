# Cutline — decisions

Short records of choices that are not obvious from the code, and why.

**D1. One frame plan, two consumers.** `planFrame()` resolves everything (keyframes, animations, transitions, beat modulation, tracking, captions) to numbers; the WebGL compositor only executes it. Preview and export call the same function, so they cannot disagree, and all timing logic is testable in Node.

**D2. Layers are homographies.** Fit, crop, scale, rotation, 3D tilt and position are one 3x3 map. The shader, the on-canvas handles, hit testing, point tracking and the safe-zone check all use it, so handles never drift from pixels.

**D3. Shader ids are generated from the catalogue.** Effects, transitions and blend modes get `#define`s from `catalog.js`; `test/render.test.mjs` fails if any id lacks a case. Adding a menu entry without implementing it breaks the build instead of drawing nothing.

**D4. Durations snap to frames; so do transcript cuts.** `retimeSnapped` keeps duration and source range in whole frames, otherwise the magnetic track opens one-frame gaps. `removeSourceRanges` snaps its cut edges to the clip's frame grid first; before that, the last piece ran up to half a frame past the clip's out point (found by the caption-timing test).

**D5. Whisper runs in our own windows, on WASM.** transformers.js v3 returns broken word timestamps with its built-in 30 s chunking (huggingface/transformers.js#1358) and none on WebGPU (#820). Cutline cuts audio into windows of at most 28 s ending in the middle of a silence and offsets each window's words. Translation output has no reliable word timing; words are spread evenly and marked `approximate`.

**D6. No fake AI.** Where the reference list says "AI", Cutline either uses a real on-device model (Whisper, MediaPipe, Kokoro), a named classic method (spectral subtraction, centre-cancel karaoke, phase-correlation stabilization, histogram shot detection, grey-world colour), or does not offer the feature. The command palette matches a fixed phrase list and says it is not a chat model. Generative features, posting and cloud sync are listed as not built in `features.html`.

**D7. Loudness is measured raw, normalized on export.** The preflight shows the mix before normalization (the number the user acts on) and the export brings it to −14 LUFS / −1 dBTP. The report call passes `normalize: false` explicitly: the mixer otherwise falls back to the project setting, which once made the "before" reading always equal the target.

**D8. Samplers are parked at link time.** WebGL2 rejects a draw when a `sampler3D` and a `sampler2D` share a texture unit, even if the shader never reads the 3D one. Every sampler defaults to unit 0, so with grading off the LUT sampler collided with the source and nothing drew. `Program` moves non-2D samplers to the last units when it links.

**D9. MP4 is written in the page.** WebCodecs encodes; `mp4mux.js` writes a faststart MP4 (H.264/HEVC + AAC) so the file plays everywhere without a server. MediaRecorder is the fallback, in real time.

**D10. The Stride Lab demuxer is shared, not copied.** One reader of MP4 presentation timestamps and rotation for both apps.

**D11. Safe zones are data with sources.** `platform.js` holds the TikTok, Reels and Shorts UI rectangles in 1080x1920 px with where each came from and when it was checked. Platforms change their UI; update the numbers and the date together.

**D12. Text explains through tips.** As in the other E-Labs apps, panels keep text to labels; explanations sit behind info icons.
