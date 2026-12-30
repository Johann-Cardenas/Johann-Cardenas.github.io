# StrideLab release protocol

Do not release with failing checks. A passing synthetic suite alone is not a
browser or real-video validation. The real-video checks must execute inference;
they must not substitute prerecorded keypoints for the treadmill analysis.

## Setup

Use Node 22+, an installed Google Chrome, and the Playwright Firefox build:

```sh
npm ci
npx playwright install firefox
```

Chrome and Firefox run by default, one worker at a time. Real inference fetches
the pinned MediaPipe runtime and device-selected heavy/full pose model from
their published URLs.
Video, frames and landmarks stay local. The test server binds to 127.0.0.1,
serves the repository and supports byte-range video requests.

## Release gate

```sh
npm run test:release
npm run benchmark:model
npm run benchmark:pipeline
git diff --check
```

`test:release` stops if the engine suite fails, then runs both browser projects.
Retries are disabled. Assertions, application errors and retained failure traces
must be reviewed; a failed check must not be converted to a skip to obtain a
green result. Fix a demonstrated defect and repeat the affected checks, followed
by the complete release gate for changes to shared paths.

The engine suite covers synthetic ground truth, clean golden values, noise,
mirroring, confidence suppression, missing data, the movement model,
malformed timestamps and buffers, parser corruption and bounded random inputs.
The paired model benchmark compares 26 with 14 degrees of freedom on 33 clips of
a three-dimensional synthetic runner, across frame rates, cadences, seeds, noise
and one oblique camera. It is not real-world biomechanical validation. It fails on
missing trajectory support, or when the full model is worse on thigh, knee or
elbow. The control case, a body that never turns, may cost up to 1°.

The pipeline benchmark warms each six-second workload twice, then reports the
median of seven runs for clean/noisy 30, 120 and 240 fps inputs. It checks the
entire serialized result against recorded SHA-256 signatures (last recorded for
v1.5, with the reason in the file), excluding only `elapsedMs` and two level fields. An optional saved JSON reference adds paired speed ratios:
`node tools/benchmark-pipeline.mjs previous-results.json`. Exact signatures are
for the recorded Node/V8 environment; cross-runtime accuracy is covered by the
tolerance-based engine suite. Do not regenerate signatures to conceal a change.
Timing is diagnostic, with no flaky wall-clock threshold in shared CI.

On Windows/Node 24.13.0, v1.3.2 → v1.3.3 local median milliseconds were:

| Input | Before | After |
| --- | ---: | ---: |
| 30 fps, clean | 56.7 | 37.0 |
| 30 fps, 2% noise | 100.5 | 53.6 |
| 120 fps, clean | 247.3 | 123.4 |
| 120 fps, 2% noise | 670.9 | 345.1 |
| 240 fps, clean | 551.7 | 323.2 |
| 240 fps, 2% noise | 1407.0 | 763.2 |

These measure the pure biomechanics pipeline, excluding neural inference,
downloads, decoding and UI. Real-file saved results additionally record phase
timings in `engine.processing`. `prepareMs` and `inferMs` are components of
`decodeAndPoseMs`, not additive to it. Timings vary with hardware and warm-up.

## Browser matrix

The treadmill release gate additionally runs `test/treadmill-audit.mjs`, an
independent checker with no production-engine imports, on every fresh real
inference result. It requires the whole clip at 31.58 fps,
finite visible points, valid confidence buffers, frame provenance, no frozen
segments, and torso/visible-leg coverage and leg excursion in every one-second
window. Model coverage and residual budgets reject a deteriorating fit. A
separate sinusoidal projection of raw ankle motion relative to the pelvis must
recover 210–240 spm and agree with reported cadence within 10 spm.

`test/fixtures/treadmill-review.json` pins the video SHA-256 and six visually
reviewed source frames. Broad head and torso regions reject gross position and
orientation errors independently of model predictions. They are not joint,
foot-contact, left/right identity or clinical ground truth. Do not tighten or
relax them merely to match the model. Each real run attaches a six-frame video
contact sheet with raw visible landmarks and review regions, plus a JSON audit
with window coverage, excursion, anchor matches and independent cadence.

The unit suite proves this checker rejects 14 corruptions, including whole-clip
and temporary freezes, a moving torso hiding frozen legs, dropouts, timestamp
and buffer corruption, mirrored/sideways output, a plausible wrong cadence and
poor fit residuals. Its positive control has independently constructed motion
at a known cadence; no recorded model output substitutes for release inference.

For the earlier demo clip, the 2026-11-09 fresh Chrome/Firefox GPU/CPU runs each audited 363 frames and
matched all six reviewed locations. Independent raw-motion cadence was
183–183.6 spm; the minimum one-second visible-leg coverage was 80%, with no
detected repeated-pose holds. Visual inspection of all four contact sheets
still showed occasional foot-position drift, notably the full model near 2 s.
This gate therefore supports coarse tracking and cadence, not precise joint
localization. Contact/stride confidence gates must remain in force; a green
release report is not evidence that every overlaid foot point is correct.

Each browser executes nine scenarios:

1. Synthetic runner through the normal UI: scored values, initial unavailable
   state, deterministic backward seeking, six theme/viewport combinations and
   storage of the per-cycle measurements.
2. The complete shipped treadmill analysis on the default GPU preference,
   including the supported CPU fallback. Check true model provenance, portrait
   orientation, 31.58 fps, cadence, contact time against frames read by eye, no
   side-view measurement missing, predicted points stored, confidence gates,
   playback, all analysis panels, CSV export and reopening the saved video.
3. The same treadmill window with CPU inference explicitly selected in the UI.
4. Playback decoder on the real clip with an intentionally slow 45 ms consumer:
   frame retention, timestamp monotonicity, portrait orientation, cancellation
   and propagation of a thrown consumer error. Compare a 16×16 first-frame
   pixel fingerprint with the independently rotated WebCodecs output to catch
   a sideways or stretched image even when dimensions look correct.
5. Inject a worker failure, verify it terminates and reports the error, then run
   a successful synthetic analysis in the same page.
6. On the real video, stop presented-frame callbacks and throw from one draw.
   Verify that the independent animation clock continues updating and stops at
   the analyzed boundary without an uncaught page error.
7. Reuse frame-orientation surfaces through all quarter turns, mirrored states
   and resolution changes, including the DOM-canvas fallback. Compare every
   pixel with fresh surfaces, keep an earlier bitmap alive to catch ownership
   errors, and require only one reusable OffscreenCanvas per run. Attach timings
   for 120 fresh versus reused portrait-frame preparations without an unstable
   speed threshold.
8. Cancel during worker startup before a model is ready. Require prompt return,
   worker termination, no main-thread model fetch, and a subsequent successful
   analysis. Real treadmill scenarios also require `engine.poseWorker === true`
   so an accidental main-thread fallback cannot silently pass the release gate.
9. Plant a brief rigid-leg jump in a synthetic saved analysis, reload, and open
   it from History. Require the playback confidence mask and intercept actual
   canvas arc calls to prove the displaced ankle is not drawn. Verify stored
   coordinates and visibility remain unchanged. The planted interval has known
   bracketing observations and a fixed demo seed; random dropout is a separate
   unit case, not evidence of a measured return.

Playback-confidence units cover malformed buffers before allocation, clean 30–240 fps / 150–210 spm movement,
camera translation, missing brackets, camera gaps, sustained postures, immutable
raw observations and gaps in optional trails. Trail drawing must start a new
subpath after either coordinate becomes unavailable. Fresh treadmill runs also
attach per-side masked-frame counts, check that less than 20% of a leg track is
masked, and seek a detected interval to verify the player applies its mask.
The raw-pose audit and raw visual evidence remain independent of this display
filter. This heuristic does not certify unflagged foot positions or modify
the engine's numerical estimates, stored observations or movement scores.

The real-inference cases exercise both 0.5× and 1× playback before and after
repeated history reopening. Sample the displayed overlay timestamp on animation
frames: require more than ten distinct poses over 1.8 seconds, less than 200 ms
media-time mismatch and no pose held for 350 ms. Check the visible scores against
direct engine evaluation at the displayed frame, including unavailable values.
Stable-size playback must reuse its canvas backing buffer, with at most one
resize/reset during each sampled interval. Paused-clock unit cases verify exact
presentation retention and retry of failed draws at the original seek target.
Verify stopping at the analyzed endpoint and restarting from the beginning.
Inject a one-time failure in the real overlay canvas's stroke operation; verify
that the canvas state resets and later poses render without an uncaught error.
These are explicit test budgets, not a guarantee against a browser or operating
system suspending execution.

The treadmill clip is `demo/treadmill-side.mp4`, analyzed whole, with the
catalog's supplied height and mass and no belt speed. Cadence is checked against
215–235 spm. Contact time must come from all strides together, at low confidence,
and hold the contacts read by eye (165 and 152 ms) inside its interval. The run is
faster than the cadence ranges cover, so cadence must stay unscored; never force a
score to make a demo look better.

`test/hidden.mjs` holds the engine side of this: known contacts below 60 fps, a
synthetic post in front of the feet, noise told from a moving camera, and the
demo's own landmarks from both pose models (`fixtures/treadmill-side-pose.json` and
`-full.json`), whole, in pieces, mirrored, and with the feet hidden all along.

Screenshots cover dark and light themes at 1440×1000, 768×1024 and 390×844.
Review the video/overlay alignment, score cards, controls and chart rendering.
Automated checks reject page overflow, missing score cards, canvas/video
geometry mismatches, uncaught page errors and unexpected write requests,
but do not replace visual inspection. Browser artifacts include the
actual analysis record for reviewing warnings, confidence and measurements.

## Reports and focused checks

```sh
npm run test:browser -- --project=chrome
npm run test:browser -- --project=firefox
npm run test:smoke
npx playwright show-report
```

Reports and screenshots live under ignored `playwright-report/` and
`test-results/` directories. Failure traces record the failed action, page state
and requests. Use `npx playwright show-trace <trace.zip>` to inspect one.
`STRIDE_BROWSER_CHANNEL=msedge` substitutes Edge for the Chrome project.

The CI workflow runs the engine suite and browser smoke scenarios on Chrome and
Firefox. It deliberately does not claim real-inference performance on a shared
software-rendered runner; the full real-video release gate must also be run on
a graphics-capable development machine before release.

## Rendering caveats and unresolved validation

Pose detection differs a little between GPU and CPU and between copies of one clip.
So do the two pose models: Chrome on a computer uses "heavy", phones and Firefox use
"full". Judge changes to `follow.js` or `pooled.js` on several detections from both.
Versions tuned on "heavy" alone lost a whole stride of the demo with "full", and
refused six of twenty short pieces of it.

Last measured on 2026-12-29: eight detections of the demo (heavy on GPU and CPU, full
in Chrome and Firefox, web size, 640 px, tilted 2.5°, very dark and noisy), each in ten
windows of 6 to 10.7 s. All 80 were timed, and all 160 contacts lay within
the stated 95% interval of the contacts read by eye. The interval was set from this
same clip, so that is a check for regressions and not independent proof: a second
filmed runner with contacts read by eye would be worth more than anything else here.

Software WebGL must not be mistaken for a hardware neural accelerator. A forced
SwiftShader experiment processed roughly 0.3 fps and hit the test timeout. The
engine now detects known software renderers and selects CPU inference, retaining
WebGL for image conversion. A browser with WebGL entirely disabled cannot run
the pinned pose runtime's image conversion and reports that requirement clearly.
`STRIDE_SOFTWARE_GL=1` is available for this diagnostic, not a way to accelerate
the release suite. Native GPU timing and software-rendered timing are separate
observations.

Responsive desktop tests are not tests on a physical phone. Safari/iOS and
independent motion-capture or force-plate validation remain outside this matrix.
Passing these checks does not prove the absence of every defect or establish
clinical accuracy.
