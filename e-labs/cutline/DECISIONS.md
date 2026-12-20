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

**D13. No YouTube (or TikTok, Instagram …) ripping.** A static page can only download what the other server allows (CORS). Streaming sites serve no file at their links and sign their streams for their own players; the only route is a server-side ripper, which would see every link pasted and runs against those sites' terms. Cutline imports direct file links from hosts that allow it and, for a streaming-site link, explains this and names the legitimate routes. Once a file is in, its audio can be put on its own track, cut, looped to length and saved as MP3.

**D14. Layer order is track order.** "Bring forward" moves the clip onto a row above the next clip it overlaps in time, adding a row when there is no room, and removes the row it leaves if that is now empty. Clips that do not overlap are not "in the way". Effect rows (adjustment layers) are excluded, so content never jumps over the filters meant to act on it.

**D15. Tile previews run the engine.** Motion-library tiles animate with `animState()`, the same function the renderer uses, so a preview cannot show a different motion from the export. Previews only run on hover/focus and not at all under reduced motion.

**D16. One rebuild per frame.** The inspector and timeline rebuild on the next animation frame, coalescing edits and selection changes, and the inspector skips the rebuild when nothing it shows changed. Timeline drawing avoids reading layout or computed style mid-build (clip heights are known; ruler colours are cached per theme). Edit-to-paint work fell from ~60 ms to ~25 ms on a 38-clip project.

**D17. The playback clock re-anchors when audio starts.** The AudioContext resumes asynchronously after the first click. Switching from the performance clock to the audio clock without re-anchoring made the playhead jump on the first play; `time()` now re-bases whenever the clock source changes and restarts the mix source in sync.

**D18. My songs ships titles, never recordings.** The songs Johann uses most are commercial recordings, and a public static site cannot redistribute them. The shelf lists them; the user adds their own copy once, stored in this browser's IndexedDB under a fixed id (`song_<id>`) and reused by every project with its cached analysis. A shelf song enters a project licensed "personal, not commercial", so the export preflight flags it, and `unusedMedia()` never offers shelf files for cleanup.

**D19. Files from the user's own download tool are first-class; Cutline still downloads nothing.** Matching reads the tags inside the file first (ID3v2.2–2.4, ID3v1, MP4 `ilst`), then cleans the name: video ids in brackets, "(Official Video)", "feat." credits, track numbers, accents, and the `⧸` that downloaders put in place of "/". A song matches when all its title words are present (or the joined title, "Bittersweet"); a title of two words or fewer also needs its artist, so "Come On Eileen" is not "Come On!". In Chromium a linked folder is rescanned for new audio. D13 is unchanged.

**D20. Beat layouts are whole beats of the measured grid.** The extract starts on the nearest downbeat and runs a whole number of bars. A layout is a list of beat counts per clip, realised on the detected beat times, so a live tempo's drift is followed and "1 bar" is not a fixed number of seconds. Layouts: uniform (1/2/4/8/16 beats), build-up and its reverse, bars with a stutter ending, cuts on the accents (dynamic programming over beat strength against the pace's target length), a change of pace at a section boundary, and exactly the user's clip count (dynamic programming for even lengths on bar/half-bar lines). They are ranked by mean clip length against the pace; the user's count always comes first. Nothing cuts faster than ~0.3 s.

**D21. Beats are moved onto their attack.** The tracker works on 11.6 ms envelope frames and was 5–13 ms early on average, up to 20 ms off. Each beat now looks within ±25 ms for the steepest 2 ms log-energy rise; strong rises (drum hits) anchor a robust local line (Theil–Sen over ±12 beats), and a weaker beat keeps its rise only if it agrees with that line within 8 ms, else takes the line's time. Without that check, intros and breaks snapped to chord onsets up to 37 ms away. Mean error on generated songs with known beats: 1.2–1.5 ms; on a click track with a ±12 ms loose drummer: 0.85 ms. `test/songs.test.mjs` holds these bounds.

**D22. Cuts lean early on the frame grid.** A cut can only sit on a frame. Viewers notice sound ahead of picture much sooner than picture ahead of sound (ITU-R BT.1359: detectability about 45 ms against 125 ms), so a cut after its beat is weighted 125/45 times more than one before. `alignCuts` shifts the song by a sub-frame offset and gives each cut the frame on either side of its beat to minimise the worst weighted error: at 30 fps no cut lands more than ~8 ms after its beat (plain rounding: ±17 ms) and none more than ~22 ms before. Checked end to end on an MP3 against the generator's beats; the MP3 encoder delay (25 ms) is in the decoded audio the analysis reads, so it is accounted for without special handling.

**D23. A picked part is used as picked.** In the segment picker the window starts at the slot's length (1x), but any length is allowed: the chosen source range is retimed to fill the slot exactly (bounded 0.1x–4x, `SEGMENT_SPEED`), and the picker previews at that playback rate. The slot's start and length never change, so the cuts stay on the beat. A window past the end of the clip is pulled back inside it (`clampSegment`). The automatic fill (in order, from the start of each clip) is unchanged and is still what "Auto-fill" and "From files, in order" do.

**D24. Context menus nest instead of growing.** The clip menu had reached ~30 rows. Fades, effects, transitions, video operations, layer order and clip colour are submenus that open beside their row on hover, click or ArrowRight (ArrowLeft/Escape goes back), flipping to the left at the screen edge. The effects submenu is generated from `catalog.js`, so a new effect appears in it with no menu change.
