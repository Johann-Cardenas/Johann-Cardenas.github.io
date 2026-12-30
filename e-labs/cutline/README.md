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
  songs.js          My songs: the starting list, file-name/tag matching, ID3/MP4 tag reader
  beatplan.js       beat layouts: extract snapping, layout generators, frame alignment, slots
  textlayout.js     titles: rich text, wrapping, glyph placement, text on a path, per-unit animators
  multicam.js       angle groups and live switching onto the Program track
  year.js           Year in sport: totals, route shapes, the drawing schedule, counters, bass hit
src/render/   WebGL2 compositor + GLSL, Canvas2D text/sticker rasters, scopes, year-canvas.js (the year reel's painter)
src/media/    IndexedDB store, WebCodecs decoding, frame sources, import from a link, fonts.js (uploads, previews),
              strava.js (the user's own year, read only; strava.html is the page Strava returns to)
src/audio/    mix worker, playback engine, voice recorder
src/ai/       Whisper (transformers.js), MediaPipe vision, editing assistants
src/export/   WebCodecs + MP4 export, GIF, PNG sequence, audio (WAV/MP3/AAC), stills
src/ui/       panels, inspector, timeline, preview, dialogs, capture, palette,
              songs-shelf.js (My songs), beat-layout.js (the beat layout dialog), font-picker.js (fonts, title tiles),
              year-reel.js (Year in sport: details, stills, reel)
test/         node test/run.mjs — 861 checks, no dependencies; export-harness.html — frame-exact export check in a browser; make-fixtures.mjs — camera-like source clips (needs ffmpeg)
tools/banner.html   draws the E-Labs card banner
```

## Tests

```
node test/run.mjs
```

Export is checked in a browser, not in Node. Once, run `node test/make-fixtures.mjs` (needs ffmpeg) to make the camera-like clips (B-frames, 29.97 fps, variable frame rate, HEVC, iPhone 10-bit HDR in .mov up to 4K60, rotation, long GOP) into `test/fixtures/`; then serve the repository and open `test/export-harness.html?auto` (`?only=<name>` for one case, `?only=matrix` for the quality matrix). Every case exports barcoded footage through the real exporter and checks: the frame count and track length; that each output frame shows the source frame the timeline asks for (no repeated or skipped frame); PSNR against an ideal render; that the editor's paused preview shows the same frame as the file; and that a `<video>` plays every frame in order. `?upload` also PUTs each file to the test server for ffmpeg. 48 cases passing at v1.5, plus two beat-slot cases (60 fps project, short retimed cuts) added and passing at v1.6. Rerun it after changing the exporter, the decoders, the muxer or the compositor (DECISIONS D25–D40).

The render suite fails if a catalogue entry (effect, transition, blend mode) has no shader or frame-plan case, so a menu item cannot silently render nothing.

## Layout

The editor fills the browser window. Drag the bar above the timeline to resize it, double-click it (or its chevron) to fold the timeline to its toolbar, and press ` or the Focus button in the top bar to hide the side panels too. The arrow at the top left goes back to E-Labs; ? lists the shortcuts and links the feature map.

**v1.6: quieter chrome, J/K/L shuttle.** Panels carry controls only: each Inspector section's explanation is behind the (i) in its head. Safe zones, the thirds grid, scopes and preview quality share one View menu on the transport (the eye lights while any overlay is on). Import lives in the Media panel (and drag-and-drop anywhere), whose cards sit two to a row with their actions on hover. The timeline fits the whole edit while it is all in view, through batch imports and window resizes; a zoom set by hand is kept. L plays forward and doubles to 2x and 4x on each press, J does the same backwards (silent), K or Space stops and returns to 1x; the speed shows next to the time. See DECISIONS D43.

**v1.7: skim, jump, start.** Move the pointer across a clip's thumbnail in Media to skim it (filmstrip frames). Click the time on the transport and type where to go: 12.5 (seconds), 1:04, 1:04.15 (the display form, frames after the dot), 90f, or +2 / -0.5 from the playhead; Enter jumps, Esc cancels, an unreadable time stays in the field. Hovering the ruler shows the time a click would seek to. An empty project shows one card (Import, Record, Templates) instead of a black canvas. The clip header reads Start, Length and At (the playhead inside the clip, where keyframes are set) as timecodes; the timeline toolbar no longer repeats the transport's time. See DECISIONS D44.

**v1.9: Year in sport.** Templates > Make my year reel (also on the empty project, in Ctrl+K, and at `index.html#year`) turns a year of Strava activities into a 30 s reel, 1080x1920 at 30 fps. Three steps: the details (activities, picture, name, label, units, sound), the stills (start, middle, pulse, end) in seven designs and eight colour themes, four of them dark, and the render, which gives the reel with sound, the same reel without, and the pulse as a cover PNG. Activities come from Strava through an application of your own (strava.com/settings/api, needs a subscription; its callback domain is the site's domain) or from a year file. Everything stays in the browser. Runs, rides and walks can each have their own colour, with a legend that counts up, and a miniature of a Cannondale Synapse and an adidas Adios Pro 4 can turn at the bottom (`tools/icons/render.mjs` bakes them). Small flags beside the circle show the countries with a recorded route, found on the device (`tools/flags/build.mjs` makes the flags and borders). See D49 to D56.

**v1.8: titles, smooth slow motion, live multicam.** Titles: a font picker grouped by kind and shown in each font's own face (33 Google Fonts, 3 system faces and your uploads, which now travel inside saved project files), letter case, justify, gradient, radial or image fills, several inside and outside outlines, shadow and glow, block, per-line or per-word boxes with pill ends, and accent words written in \*stars\*. Text runs along an arc, a circle or a wave. Letters, words or lines animate one after another (typewriter, pop, rise, blur in, wave and more) with stagger, order and easing. The Text panel's 18 styles and the Motion tab's letter tiles are drawn by the export's own renderer. Shapes add ellipse, polygon, star points and depth, double arrows, bubble tails, dashes, gradient or image fill and a drop shadow. Below 1x, Smooth: Frame blend mixes the two source frames around each moment instead of repeating one (a cross-fade, not optical flow). After Sync by audio, play and press 1 to 4 to cut the program between angles; every press is an ordinary cut on a Program track and one undo step. The export loads every font a title uses before its first frame.

## Saving projects

Every edit is saved in this browser 1.2 s later, and Ctrl+S keeps a named version. To keep a project safe outside the browser (cleared site data, another computer), use **Save > Save project to a file, with media** (Ctrl+Shift+S): one `.cutline.zip` with the project, every media file and its LUTs. Open it with **Save > Open a project file** or by dropping it on the page. See DECISIONS D37.

## My songs and beat layouts

Audio → My songs lists the songs you use often. Cutline ships the titles, never the recordings: add your own copy of each once (from your library or from what your own download tool saved) and it stays in this browser for every project. Adding many files at once matches each to its song by the title/artist tags inside the file, else by its name; downloader names such as `AC⧸DC - Thunderstruck (Official Video) [v2AC41dglnM].mp3` are cleaned first. In Chrome/Edge, link the folder your tool saves to and press Rescan after each download.

Beat layout (the grid button on a song) takes an extract you choose (snapped to whole bars) and proposes clip layouts whose cuts all land on detected beats: one clip per bar or per two beats, a build-up, a fast hook, a stutter ending, cuts on the strongest accents, a change of pace at a section boundary, or exactly as many clips as you have. Audition plays the extract with the cuts flashing; Build puts slots on the main track and the extract on a Music track, ready to fill with footage (each piece cut to its slot). Beat times are refined to the attack (about 1.5 ms mean error on generated songs) and cuts lean early on the frame grid (at 30 fps at most ~8 ms after their beat). See DECISIONS D18–D22.

**Filling the slots (v1.3).** Build opens the slot filler: every slot with its length on top, your clips and photos below. Pick a slot, pick a clip, and the segment picker shows a window of exactly the slot's length over the clip's filmstrip: drag it to the part you want, loop it, and put it in. A shorter or longer window is slowed or sped up to fill the slot (0.1x–4x) and the preview plays at that speed. Double-click a slot on the timeline, or drag a clip from Media onto it, to do the same for one slot; right-click a filled slot → Change the part used. Any video can also be trimmed before it is added (Media → Choose a part and add…). See DECISIONS D23–D24.

**Right-click a clip** for fades (in, out, both, with lengths), effects by group, the transition into it, and the rest, in submenus.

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
