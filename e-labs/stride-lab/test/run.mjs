/* ============================================================
   Stride Lab — validation suite
   ------------------------------------------------------------
   Run with:  node test/run.mjs      (or: npm test)

   The engine is pure, so it can be tested hard, and it is the only
   part of this app where being wrong is invisible: a plausible
   ground-contact time computed from a mirrored coordinate frame
   looks exactly like a correct one. Everything below exists to make
   that class of error impossible to ship quietly.

   Covers, per the build specification section 13:
     - filter design, including the forward-backward cutoff
       correction that is routinely got wrong
     - the coordinate-convention regression test: a runner leaning
       forward must produce a POSITIVE trunk lean
     - gait-event detection against a synthetic runner with known
       events, across frame rates AND across strike patterns
     - every metric recovered from ground truth it was told to have
     - mirror invariance: a right-to-left clip must produce the same
       numbers as a left-to-right one
     - suppression rules, confidence propagation, error budget
     - data integrity: every normative band resolves to a reference,
       every rule resolves to real exercises
   ============================================================ */

import {
    group, test, note, assert, assertClose, assertEqual, assertBetween, assertThrows, summary
} from './harness.mjs';

import {
    signedAngle, interiorAngle, median, mad, mean, sd, trimmedMean, weightedMedian,
    asymmetryIndex, clamp, weakest, atLeast, quantile, CANONICAL, WINTER, sampleAt, indexAtTime,
    OPTIONAL_KEYPOINTS, SEGMENTS, SEGMENT_FALLBACK, G
} from '../src/engine/types.js';
import {
    butter2LowpassCoeffs, filtfilt, lfilter, lfilterZi, hampel, fillGaps, derivative,
    FILTFILT_CUTOFF_CORRECTION, designCutoff, missingFraction
} from '../src/engine/signal/filter.js';
import { localMinima, localMaxima, zeroCrossings, plateauOnset, range, dominantFrequency } from '../src/engine/signal/peaks.js';
import { condition } from '../src/engine/signal/condition.js';
import { adaptFrame, makeSeries, BLAZEPOSE_33, HALPE_26, kp, backendCoverage } from '../src/engine/pose/skeleton.js';
import { travelDirection, classifyView, perFrameScale } from '../src/engine/calib/scale.js';
import { detectEvents, intervalUncertaintyMs, instantUncertaintyMs, STRIKE_METHODS, TOEOFF_METHODS } from '../src/engine/events/detect.js';
import { trunkLeanSeries, footAngleSeries, shankAngleSeries, upperArmAngleSeries } from '../src/engine/metrics/angles.js';
import { METRICS, METRIC_BY_ID, DIMENSIONS, SYMMETRY_SOURCES } from '../src/engine/metrics/catalog.js';
import { classifyStrike } from '../src/engine/metrics/compute.js';
import { bodyCoM, springMassStiffness } from '../src/engine/metrics/com.js';
import { NORMS, bandFor, STRENGTH_WEIGHT } from '../src/engine/scoring/norms.js';
import { REFERENCES, REFERENCE_BY_ID } from '../src/engine/scoring/references.js';
import { scoreValue, bandStatus, scoreAnalysis } from '../src/engine/scoring/score.js';
import { movementAt, movementTimeline, timelineIndex } from '../src/engine/scoring/movement.js';
import { smoothTrajectory } from '../src/engine/model/temporal.js';
import { robustnessTests } from './robustness.mjs';
import { playbackTests } from './playback.mjs';
import { treadmillTests } from './treadmill.mjs';
import { poseReliabilityTests } from './pose-reliability.mjs';
import { captureTests, lookerTests } from './capture.mjs';
import { RULES, MAX_FINDINGS, recommend } from '../src/engine/recommend/rules.js';
import { EXERCISES, EXERCISE_BY_ID } from '../src/engine/recommend/exercises.js';
import { parseMp4, displaySize, measuredFps } from '../src/engine/decode/mp4.js';
import { gateImplausibleSegments, frameIsWorldFixed, LENGTH_TOLERANCE } from '../src/engine/pose/plausible.js';
import { runPipeline, gaitCycleCurves } from '../src/engine/analyze.js';
import { synthGait, DEFAULTS, rng, STANCE_ALIGN_FRACTION } from '../src/synth/gait.js';
import { ENGINE_VERSION } from '../src/engine/version.js';
import { createTracker } from '../src/engine/pose/mediapipe.js';
import { DEMOS, DEMO_BY_ID } from '../src/ui/demos.js';
import { bestMotionWindow, MOTION_MARGIN } from '../src/ui/propose.js';
import { readFileSync } from 'node:fs';
import { fitKinematicModel, jointAngles as modelJointAngles } from '../src/engine/model/kinematic.js';
import { energyCurves, workOver, minettiInternalWork } from '../src/engine/model/energetics.js';
import { cadenceSweep } from '../src/engine/model/efficiency.js';
import { kneeFlexionSeries, elbowAngleSeries } from '../src/engine/metrics/angles.js';
import { atLeast as atLeastConf } from '../src/engine/types.js';

/* ============================================================
   1. Statistics and geometry primitives
   ============================================================ */

group('Primitives — statistics');

test('median handles odd, even and non-finite entries', () => {
    assertEqual(median([3, 1, 2]), 2);
    assertEqual(median([4, 1, 2, 3]), 2.5);
    assertEqual(median([1, NaN, 3]), 2);
    assert(Number.isNaN(median([NaN, NaN])), 'all-NaN gives NaN');
});

test('mad is a consistent sigma estimate for normal data', () => {
    const u = rng(7);
    const x = [];
    for (let i = 0; i < 20000; i++) {
        const a = Math.max(1e-12, u());
        x.push(Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * u()) * 3);
    }
    assertClose(mad(x), 3, 0.12, 'MAD of sigma=3 normal data');
});

test('trimmed mean removes the tails but never empties the set', () => {
    assertClose(trimmedMean([1, 2, 3, 4, 5, 6, 7, 8, 9, 100], 0.1), 5.5, 1e-9, '10% trim of one outlier');
    assertClose(trimmedMean([5, 7], 0.1), 6, 1e-9, 'two samples still return a value');
});

test('weighted median is dragged by weight, not by count', () => {
    assertEqual(weightedMedian([1, 2, 100], [1, 1, 1]), 2);
    assertEqual(weightedMedian([1, 2, 100], [1, 1, 10]), 100);
});

test('asymmetry index is symmetric and zero for equal sides', () => {
    assertEqual(asymmetryIndex(10, 10), 0);
    assertClose(asymmetryIndex(9, 11), 20, 1e-9, '200|L-R|/(L+R)');
    assertEqual(asymmetryIndex(9, 11), asymmetryIndex(11, 9));
});

test('confidence ordering helpers', () => {
    assertEqual(weakest('high', 'low', 'medium'), 'low');
    assert(atLeast('medium', 'medium'), 'medium is at least medium');
    assert(!atLeast('low', 'medium'), 'low is not at least medium');
});

group('Primitives — geometry');

test('signedAngle is CCW positive and antisymmetric', () => {
    assertClose(signedAngle({ x: 1, y: 0 }, { x: 0, y: 1 }), 90, 1e-9, 'x to y');
    assertClose(signedAngle({ x: 0, y: 1 }, { x: 1, y: 0 }), -90, 1e-9, 'y to x');
    assertClose(signedAngle({ x: 1, y: 0 }, { x: 1, y: 0 }), 0, 1e-9, 'identity');
    assertClose(Math.abs(signedAngle({ x: 1, y: 0 }, { x: -1, y: 0 })), 180, 1e-9, 'opposite');
});

test('interiorAngle is unsigned and in [0,180]', () => {
    assertClose(interiorAngle({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 }), 90, 1e-9, 'right angle');
    assertClose(interiorAngle({ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }), 180, 1e-9, 'straight');
    assert(Number.isNaN(interiorAngle({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })), 'degenerate is NaN');
});

/* ============================================================
   2. Filtering — the part that is routinely got wrong
   ============================================================ */

group('Signal — Butterworth and filtfilt');

test('the dual-pass cutoff correction is (sqrt(2)-1)^(1/4)', () => {
    assertClose(FILTFILT_CUTOFF_CORRECTION, 0.802, 0.001, 'C for n=2 passes, order=2');
    assertClose(designCutoff(12), 12 / 0.8022, 0.02, 'design cutoff for a 12 Hz effective cutoff');
    assertClose(designCutoff(12), 14.96, 0.05, '12 Hz effective at 240 fps designs at ~14.96 Hz');
});

test('butter2 coefficients are normalized and stable', () => {
    const { b, a } = butter2LowpassCoeffs(12, 240);
    assertEqual(a[0], 1, 'a0 normalized');
    /* DC gain must be exactly 1 for a low-pass */
    assertClose((b[0] + b[1] + b[2]) / (a[0] + a[1] + a[2]), 1, 1e-12, 'DC gain');
    /* poles inside the unit circle: |a2| < 1 and |a1| < 1 + a2 */
    assert(Math.abs(a[2]) < 1, 'stable');
    assert(Math.abs(a[1]) < 1 + a[2], 'stable');
});

test('lfilterZi settles a constant input immediately', () => {
    const { b, a } = butter2LowpassCoeffs(12, 240);
    const zi = lfilterZi(b, a);
    const x = new Float64Array(50).fill(5);
    const y = lfilter(x, b, a, [zi[0] * 5, zi[1] * 5]);
    for (let i = 0; i < y.length; i++) assertClose(y[i], 5, 1e-9, `constant input, sample ${i}`);
});

test('filtfilt: 2 Hz preserved to within 1%, 30 Hz attenuated below 5%', () => {
    /* The specification's own acceptance test, at 240 fps through a 12 Hz
       EFFECTIVE cutoff. The two components are measured on their own as well
       as in sum: peak amplitude of the filtered SUM is not a clean measure of
       the 2 Hz gain, because whatever survives of the 30 Hz term adds to it. */
    const fs = 240, n = 2400;
    const mk = (f) => {
        const x = new Float64Array(n);
        for (let i = 0; i < n; i++) x[i] = Math.sin(2 * Math.PI * f * i / fs);
        return x;
    };
    const amp = (y) => {
        let m = 0;
        for (let i = 300; i < n - 300; i++) m = Math.max(m, Math.abs(y[i]));
        return m;
    };
    const gain2 = amp(filtfilt(mk(2), 12, fs));
    const gain30 = amp(filtfilt(mk(30), 12, fs));
    assertClose(gain2, 1, 0.01, '2 Hz passes through untouched');
    assert(gain30 < 0.05, `30 Hz must be attenuated below 5%, got ${gain30.toFixed(4)}`);

    /* And the filter must superpose: filtering the SUM has to give the same
       answer as filtering the parts. The bound is the 30 Hz leakage plus the
       2 Hz gain error and cannot be tighter than that, so it is stated in
       terms of them rather than as a second, accidentally stricter, 5%. */
    const sum = new Float64Array(n);
    const pure2 = mk(2);
    const pure30 = mk(30);
    for (let i = 0; i < n; i++) sum[i] = pure2[i] + pure30[i];
    const y = filtfilt(sum, 12, fs);
    let maxErr = 0;
    for (let i = 300; i < n - 300; i++) maxErr = Math.max(maxErr, Math.abs(y[i] - pure2[i]));
    const bound = gain30 + Math.abs(gain2 - 1) + 1e-3;
    assert(maxErr <= bound,
        `worst reconstruction error ${maxErr.toFixed(4)} must not exceed the leakage bound ${bound.toFixed(4)}`);
    note(`2 Hz gain ${gain2.toFixed(4)}, 30 Hz gain ${gain30.toFixed(4)}, worst residual ${maxErr.toFixed(4)}`);
});

test('filtfilt is ZERO PHASE — no sample of lag', () => {
    /* Phase lag is disqualifying: it shifts every gait event by the same
       amount, so the bias survives averaging over any number of strides. */
    const fs = 240, n = 2400;
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = Math.sin(2 * Math.PI * 2 * i / fs);
    const y = filtfilt(x, 12, fs);
    /* cross-correlate at lags -3..3 and require the peak to be at zero */
    let bestLag = 99, best = -Infinity;
    for (let lag = -3; lag <= 3; lag++) {
        let s = 0;
        for (let i = 300; i < n - 300; i++) s += x[i] * y[i + lag];
        if (s > best) { best = s; bestLag = lag; }
    }
    assertEqual(bestLag, 0, 'peak cross-correlation lag');

    /* and the causal single pass must NOT be zero phase, or the test above
       proves nothing about filtfilt */
    const { b, a } = butter2LowpassCoeffs(12, fs);
    const single = lfilter(x, b, a);
    let bl = 99, bs = -Infinity;
    for (let lag = -6; lag <= 6; lag++) {
        let s = 0;
        for (let i = 300; i < n - 300; i++) s += x[i] * single[i + lag];
        if (s > bs) { bs = s; bl = lag; }
    }
    assert(bl !== 0, `a single causal pass must lag; measured ${bl} samples`);
    note(`single causal pass lags by ${bl} samples; filtfilt by ${bestLag}`);
});

test('hampel removes single-sample spikes without touching the signal', () => {
    const n = 200;
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = Math.sin(i / 10);
    const clean = Float64Array.from(x);
    x[50] = 40; x[120] = -40;          /* the limb-swap flips a low-pass would smear */
    const { y, replaced } = hampel(x);
    assert(replaced >= 2, `expected at least the two spikes replaced, got ${replaced}`);
    assertClose(y[50], clean[50], 0.2, 'spike replaced by the local median');
    assertClose(y[120], clean[120], 0.2, 'spike replaced by the local median');
    let worst = 0;
    for (let i = 5; i < n - 5; i++) if (i !== 50 && i !== 120) worst = Math.max(worst, Math.abs(y[i] - clean[i]));
    assert(worst < 0.05, `untouched samples must stay put; worst drift ${worst}`);
});

test('gap fill bridges short gaps and refuses long ones', () => {
    const x = Float64Array.from([1, 2, NaN, 4, 5, NaN, NaN, NaN, NaN, NaN, 11]);
    const y = fillGaps(x, 3);
    assertClose(y[2], 3, 1e-9, 'a one-sample gap is interpolated');
    for (let i = 5; i <= 9; i++) assert(!Number.isFinite(y[i]), `a five-sample gap must stay missing at ${i}`);
});

test('derivative of a sine is its cosine, at the right amplitude', () => {
    const fs = 240, n = 1200, f = 2;
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = Math.sin(2 * Math.PI * f * i / fs);
    const d = derivative(x, 1 / fs, 12, fs);
    const expect = 2 * Math.PI * f;
    let amp = 0;
    for (let i = 200; i < n - 200; i++) amp = Math.max(amp, Math.abs(d[i]));
    assertClose(amp, expect, expect * 0.01, 'derivative amplitude 2*pi*f');
});

group('Signal — extrema, plateaus and the FFT cross-check');

test('localMinima refines to sub-frame with a parabola', () => {
    const n = 100;
    const x = new Float64Array(n);
    /* minimum deliberately placed at 50.5 so an integer answer is wrong */
    for (let i = 0; i < n; i++) x[i] = (i - 50.5) * (i - 50.5);
    const m = localMinima(x, 1);
    assertEqual(m.length, 1, 'exactly one minimum');
    assertClose(m[0].index, 50.5, 0.01, 'sub-frame minimum');
});

test('plateauOnset finds the START of a flat bottom, not its end', () => {
    /* This is the difference between detecting foot contact and detecting the
       moment the foot leaves the ground, and it is worth a whole test. */
    const n = 120;
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = i < 40 ? (40 - i) : i > 80 ? (i - 80) : 0;
    const m = localMinima(x, 1);
    assert(m.length >= 1, 'a minimum exists');
    const naive = m[0].index;
    const onset = plateauOnset(x, naive, 0.02 * range(x), 60);
    assert(naive > 60, `the naive minimum lands late in the plateau, got ${naive}`);
    assertClose(onset, 40, 1.5, 'plateau onset is where the descent stopped');
});

test('zeroCrossings interpolate the crossing linearly', () => {
    const x = Float64Array.from([-2, -1, 1, 2]);
    const z = zeroCrossings(x, 'up');
    assertEqual(z.length, 1, 'one upward crossing');
    assertClose(z[0].index, 1.5, 1e-9, 'crossing halfway between samples 1 and 2');
});

test('dominantFrequency recovers a known frequency through a trend', () => {
    const fs = 240, n = 1440, f = 2.8;
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = Math.sin(2 * Math.PI * f * i / fs) + 0.02 * i;
    const d = dominantFrequency(x, fs, 1.0, 3.6);
    assertClose(d.freq, f, 0.03, 'dominant frequency, with the linear trend removed');
    assert(d.snr > 5, `peak must stand out; snr ${d.snr.toFixed(1)}`);
});

/* ============================================================
   3. Coordinate conventions — the most damaging class of bug
   ============================================================ */

group('Conventions');

test('both backends cover the shared skeleton, and differ only where expected', () => {
    const core = CANONICAL.filter(n => !OPTIONAL_KEYPOINTS.includes(n));
    for (const name of core) {
        assert(BLAZEPOSE_33[name] != null, `BlazePose must define ${name}`);
        assert(HALPE_26[name] != null, `Halpe-26 must define ${name}`);
    }
    /* the reason BlazePose is the default: it has heel and toe */
    assertEqual(BLAZEPOSE_33.heelL, 29);
    assertEqual(BLAZEPOSE_33.toeR, 32);

    const bp = backendCoverage('mediapipe-blazepose');
    const hp = backendCoverage('rtmpose-halpe26');
    /* BlazePose has hands and no lateral forefoot; Halpe-26 is the reverse.
       That asymmetry is the whole reason the adapter exists, and the metrics
       that depend on either report themselves unavailable rather than
       approximating. */
    assert(bp.includes('handL') && bp.includes('handR'), 'BlazePose supplies a hand centroid');
    assert(!bp.includes('footOuterL'), 'BlazePose has no lateral forefoot landmark');
    assert(hp.includes('footOuterL') && hp.includes('footOuterR'), 'Halpe-26 supplies a lateral forefoot');
    assert(bp.length >= 19, `BlazePose should cover most of the skeleton, covers ${bp.length}`);
    assertThrows(() => kp('elbowMiddle'), 'unknown keypoint names must throw, not return -1');
    note(`BlazePose covers ${bp.length} of ${CANONICAL.length}, Halpe-26 covers ${hp.length}`);
});

test('adaptFrame re-indexes a raw frame onto canonical order', () => {
    const K = 33;
    const rawXY = new Float64Array(K * 2);
    const rawVis = new Float64Array(K).fill(0.9);
    rawXY[29 * 2] = 0.11; rawXY[29 * 2 + 1] = 0.22;   /* left heel */
    const outXY = new Float64Array(CANONICAL.length * 2);
    const outVis = new Float64Array(CANONICAL.length);
    adaptFrame(rawXY, rawVis, 'mediapipe-blazepose', outXY, outVis);
    const i = CANONICAL.indexOf('heelL');
    assertClose(outXY[i * 2], 0.11, 1e-12, 'heel x carried across');
    assertClose(outXY[i * 2 + 1], 0.22, 1e-12, 'heel y carried across');
    assertThrows(() => adaptFrame(rawXY, rawVis, 'nope', outXY, outVis), 'unknown backend');
});

test('REGRESSION: y is flipped to point UP during conditioning', () => {
    /* MediaPipe hands back y increasing DOWNWARD. If the flip is ever dropped,
       every angle in the report mirrors, plausibly and silently. */
    const s = makeSeries(4, 1000, 800);
    const K = CANONICAL.length;
    for (let f = 0; f < 4; f++) {
        s.t[f] = f / 240;
        for (let c = 0; c < K; c++) {
            s.xy[(f * K + c) * 2] = 0.5;
            s.xy[(f * K + c) * 2 + 1] = 0.25;     /* near the TOP of the image */
            s.vis[f * K + c] = 0.9;
        }
        /* put the hips near the BOTTOM of the image */
        for (const name of ['hipL', 'hipR']) {
            const c = CANONICAL.indexOf(name);
            s.xy[(f * K + c) * 2 + 1] = 0.75;
        }
    }
    const c = condition(s, { fps: 240 });
    assert(c.kp.shoulderMid.y[1] > c.kp.hipMid.y[1],
        'shoulders are above the hips in image terms, so they must have the LARGER y after the flip');
    assertClose(c.kp.hipMid.y[1], 800 * 0.25, 1, 'y_up = (1 - y_norm) * height');
});

test('REGRESSION: a runner leaning FORWARD produces a POSITIVE trunk lean', () => {
    /* The single test that catches the most damaging bug in the system. */
    for (const dir of [1, -1]) {
        const { series } = synthGait({ fps: 240, durationS: 3, trunkLeanDeg: 9, direction: dir });
        const r = runPipeline(series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
        assert(r.ok, 'the pipeline must run');
        const lean = r.metrics.trunkLean.combined.value;
        assert(lean > 0, `direction ${dir}: forward lean must be positive, got ${lean}`);
        assertClose(lean, 9, 1.0, `direction ${dir}: trunk lean recovered`);
    }
});

test('a runner leaning BACKWARD produces a negative trunk lean', () => {
    const { series } = synthGait({ fps: 240, durationS: 3, trunkLeanDeg: -6 });
    const r = runPipeline(series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    assertClose(r.metrics.trunkLean.combined.value, -6, 1.0, 'backward lean is negative');
});

test('foot-strike angle is POSITIVE for toe-up (rearfoot)', () => {
    const { series } = synthGait({ fps: 240, durationS: 3, strikeAngleDeg: 14 });
    const r = runPipeline(series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    const a = r.metrics.footStrikeAngle.sides.L.value;
    assert(a > 0, `rearfoot must give a positive angle, got ${a}`);
    assertEqual(classifyStrike(a), 'rearfoot');
    assertEqual(classifyStrike(-6), 'forefoot');
    assertEqual(classifyStrike(3), 'midfoot');
});

test('upper-arm angle does not straddle the +-180 wrap', () => {
    /* Measured from the wrong vertical, a hanging arm sits at 180 degrees and
       the swing RANGE comes out near 360. */
    const { series } = synthGait({ fps: 240, durationS: 3 });
    const r = runPipeline(series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    const amp = r.metrics.armSwingAmplitude.sides.L.value;
    assertBetween(amp, 10, 120, 'arm swing amplitude in a plausible range');
});

test('travelDirection uses foot orientation, which survives a treadmill', () => {
    for (const mode of ['treadmill', 'overground']) {
        for (const dir of [1, -1]) {
            const { series } = synthGait({ fps: 120, durationS: 3, mode, direction: dir });
            const d = travelDirection(series);
            assertEqual(d.dir, dir, `${mode}, direction ${dir}`);
            assert(d.agrees, 'the two direction cues must agree on clean data');
        }
    }
});

test('view classification separates sagittal from frontal', () => {
    for (const view of ['sagittal', 'frontal']) {
        const { series } = synthGait({ fps: 120, durationS: 3, view });
        const cond = condition(series, { fps: 120 });
        const c = classifyView(cond);
        assertEqual(c.view, view, `a ${view} clip must classify as ${view} (ratio ${c.ratio.toFixed(2)})`);
    }
});


/* ============================================================
   3b. Container orientation
   ============================================================ */

group('Container — rotation and mirroring');

/**
 * A minimal but structurally valid MP4, built here so the parser can be tested
 * against a display matrix whose meaning is known exactly.
 *
 * This fixture exists because of a real bug. The track-header matrix was being
 * read four bytes early, so EVERY rotation parsed as zero, and a clip recorded
 * in portrait on a phone was analyzed on its side — the pose model given a
 * runner lying down. Nothing threw, nothing looked wrong in the code, and the
 * numbers that came out were confident and meaningless. The offsets below are
 * spelled out for the same reason.
 */
function buildMp4({ matrix, codedW = 848, codedH = 480, version = 0 }) {
    const chunks = [];
    const box = (type, body) => {
        const b = new Uint8Array(8 + body.length);
        const dv = new DataView(b.buffer);
        dv.setUint32(0, b.length);
        for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
        b.set(body, 8);
        return b;
    };
    const cat = (...arrs) => {
        const total = arrs.reduce((a, x) => a + x.length, 0);
        const out = new Uint8Array(total);
        let o = 0;
        for (const a of arrs) { out.set(a, o); o += a.length; }
        return out;
    };
    const u8a = (n) => new Uint8Array(n);
    const be32 = (...vals) => {
        const b = new Uint8Array(vals.length * 4);
        const dv = new DataView(b.buffer);
        vals.forEach((v, i) => dv.setInt32(i * 4, v));
        return b;
    };
    const be16 = (...vals) => {
        const b = new Uint8Array(vals.length * 2);
        const dv = new DataView(b.buffer);
        vals.forEach((v, i) => dv.setUint16(i * 2, v));
        return b;
    };

    /* tkhd: version+flags, times, track_ID, reserved, duration, reserved[2],
       layer, alternate_group, volume, reserved, matrix[9], width, height */
    const tkhdBody = version === 1
        ? cat(be32(0x01000000), u8a(8), u8a(8), be32(1), be32(0), u8a(8),
            u8a(8), be16(0, 0, 0, 0), be32(...matrix), be32(codedW << 16, codedH << 16))
        : cat(be32(0x00000000), be32(0), be32(0), be32(1), be32(0), be32(0),
            u8a(8), be16(0, 0, 0, 0), be32(...matrix), be32(codedW << 16, codedH << 16));

    const hdlrBody = cat(be32(0), be32(0), new Uint8Array([118, 105, 100, 101]), u8a(12), new Uint8Array([0]));
    const mdhdBody = cat(be32(0), be32(0), be32(0), be32(600), be32(600), be16(0, 0));

    /* one avc1 sample entry: 78 bytes of visual fields, then avcC */
    const avcC = box('avcC', new Uint8Array([1, 0x42, 0x00, 0x1f, 0xff, 0xe0, 0, 0, 0]));
    const avc1Body = cat(
        u8a(6), be16(1),                       /* reserved, data_reference_index */
        be16(0, 0), u8a(12),                   /* pre_defined, reserved, pre_defined[3] */
        be16(codedW, codedH),                  /* width, height at +24, +26 */
        be32(0x00480000, 0x00480000), be32(0), /* resolutions, reserved */
        be16(1), u8a(32), be16(0x0018), be16(0xffff),
        avcC
    );
    const stsd = box('stsd', cat(be32(0), be32(1), box('avc1', avc1Body)));
    const stts = box('stts', cat(be32(0), be32(1), be32(2), be32(300)));
    const stsc = box('stsc', cat(be32(0), be32(1), be32(1), be32(2), be32(1)));
    const stsz = box('stsz', cat(be32(0), be32(0), be32(2), be32(100), be32(100)));
    const ftyp = box('ftyp', new Uint8Array([105, 115, 111, 109, 0, 0, 2, 0]));
    const stco = box('stco', cat(be32(0), be32(1), be32(ftyp.length + 8)));
    const stbl = box('stbl', cat(stsd, stts, stsc, stsz, stco));
    const minf = box('minf', stbl);
    const mdia = box('mdia', cat(box('mdhd', mdhdBody), box('hdlr', hdlrBody), minf));
    const trak = box('trak', cat(box('tkhd', tkhdBody), mdia));
    const moov = box('moov', trak);
    chunks.push(ftyp, box('mdat', u8a(200)), moov);
    const all = cat(...chunks);
    return all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength);
}

const M = {
    /* 16.16 fixed point; the third column is the fixed 2.30 perspective row */
    none: [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000],
    rot90: [0, 0x10000, 0, -0x10000, 0, 0, 0, 0, 0x40000000],
    rot180: [-0x10000, 0, 0, 0, -0x10000, 0, 0, 0, 0x40000000],
    rot270: [0, -0x10000, 0, 0x10000, 0, 0, 0, 0, 0x40000000],
    flipped: [-0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000]
};

test('the fixture parses at all, so the rest of this group means something', () => {
    const r = parseMp4(buildMp4({ matrix: M.none }));
    assert(r.ok, `the hand-built fixture must parse; got ${r.reason}`);
    assertEqual(r.track.codec, 'avc1.42001f');
    assertEqual(r.track.width, 848);
    assertEqual(r.track.height, 480);
    assertEqual(r.track.samples.length, 2);
    assertClose(measuredFps(r.track), 2, 1e-9, '600 ticks per second, 300 per sample');
});

test('REGRESSION: every quarter turn in the display matrix is read', () => {
    /* The bug this guards: the matrix was read four bytes early and every
       rotation came back as zero. */
    for (const [name, deg] of [['none', 0], ['rot90', 90], ['rot180', 180], ['rot270', 270]]) {
        const r = parseMp4(buildMp4({ matrix: M[name] }));
        assert(r.ok, `${name} must parse`);
        assertEqual(r.track.rotationDeg, deg, `${name}`);
        assertEqual(r.track.mirrored, false, `${name} is not mirrored`);
    }
});

test('the matrix offset is right for version 1 track headers too', () => {
    const r = parseMp4(buildMp4({ matrix: M.rot90, version: 1 }));
    assert(r.ok, 'version 1 tkhd must parse');
    assertEqual(r.track.rotationDeg, 90, 'a 64-bit track header shifts the matrix by 12 bytes');
});

test('a quarter turn swaps the display dimensions', () => {
    /* The size the user recognizes. A phone recording in portrait stores
       landscape pixels; reporting the coded size would tell them their 9:16
       clip is 16:9. */
    const upright = displaySize(parseMp4(buildMp4({ matrix: M.none })).track);
    assertEqual(upright.width, 848);
    assertEqual(upright.height, 480);
    for (const name of ['rot90', 'rot270']) {
        const d = displaySize(parseMp4(buildMp4({ matrix: M[name] })).track);
        assertEqual(d.width, 480, `${name} display width`);
        assertEqual(d.height, 848, `${name} display height`);
        assert(d.height > d.width, `${name} must come out portrait`);
    }
    const half = displaySize(parseMp4(buildMp4({ matrix: M.rot180 })).track);
    assertEqual(half.width, 848, 'a half turn does not swap the axes');
});

test('a mirrored source is detected, and is not mistaken for a rotation', () => {
    /* A flip swaps the runner's left and right sides. Every per-side
       measurement and every asymmetry index would then be reported
       confidently for the wrong leg — which looks entirely normal in the
       output, and is the reason this is detected rather than ignored. */
    const r = parseMp4(buildMp4({ matrix: M.flipped }));
    assert(r.ok, 'a mirrored track must still parse');
    assertEqual(r.track.mirrored, true, 'the negative determinant must be seen');
    assertEqual(r.track.rotationDeg, 0, 'and must not read as a 180 degree turn');
});

test('a malformed container is refused rather than half-read', () => {
    assertEqual(parseMp4(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer).ok, false, 'not ISO-BMFF');
    const noVideo = parseMp4(buildMp4({ matrix: M.none }));
    assert(noVideo.ok, 'sanity');
});

/* ============================================================
   4. Scaling
   ============================================================ */

group('Scaling');

test('the per-frame scale recovers the true pixels-per-meter', () => {
    const H = 1.82, imageH = 720, fill = 0.72;
    const { series } = synthGait({ fps: 120, durationS: 3, heightM: H, imageH, fillFrac: fill });
    const cond = condition(series, { fps: 120 });
    const s = perFrameScale(cond, H);
    const truePxPerM = (fill * imageH) / H;
    assertClose(1 / s.mPerPxMedian, truePxPerM, truePxPerM * 0.02, 'pixels per meter');
    assertEqual(s.confidence, 'high', 'clean synthetic data scales confidently');
});

test('a wrong height scales every distance by the same wrong factor', () => {
    const { series, truth } = synthGait({ fps: 120, durationS: 4, heightM: 1.75 });
    const right = runPipeline(series, { heightM: 1.75, surface: 'overground' });
    const wrong = runPipeline(series, { heightM: 1.75 * 1.10, surface: 'overground' });
    const a = right.metrics.verticalOscillation.combined.value;
    const b = wrong.metrics.verticalOscillation.combined.value;
    assertClose(b / a, 1.10, 0.01, 'a 10% height error is a 10% distance error');
    void truth;
});

test('the world-landmark cross-check downgrades a disagreeing scale', () => {
    const { series } = synthGait({ fps: 120, durationS: 3, heightM: 1.75 });
    const cond = condition(series, { fps: 120 });
    const ok = perFrameScale(cond, 1.75, { worldLegLengthM: WINTER.leg * 1.75 });
    const bad = perFrameScale(cond, 1.75, { worldLegLengthM: WINTER.leg * 1.75 * 1.5 });
    assertEqual(ok.confidence, 'high', 'agreeing estimates stay confident');
    assertEqual(bad.confidence, 'low', 'a 50% disagreement must downgrade the scale');
});

/* ============================================================
   5. Gait events
   ============================================================ */

group('Events — accuracy against known ground truth');

function eventError(detected, truth) {
    const errs = [];
    for (const d of detected) {
        let best = Infinity;
        for (const t of truth) if (t.side === d.side) best = Math.min(best, Math.abs(t.t - d.t));
        if (best < 0.15) errs.push(best * 1000);
    }
    return { mae: errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : Infinity, n: errs.length };
}

for (const fps of [60, 120, 240]) {
    test(`foot strike and toe-off at ${fps} fps, all three strike patterns`, () => {
        for (const [label, angle] of [['rearfoot', 13], ['midfoot', 3], ['forefoot', -8]]) {
            const { series, truth } = synthGait({ fps, durationS: 6, strikeAngleDeg: angle });
            const cond = condition(series, { fps });
            const ev = detectEvents(cond);
            const s = eventError(ev.strikes, truth.strikes);
            const o = eventError(ev.toeoffs, truth.toeoffs);
            assert(s.n >= 10, `${label}: expected at least 10 matched strikes, got ${s.n}`);
            assert(s.mae < 20, `${label} @${fps}fps: foot-strike MAE ${s.mae.toFixed(1)} ms must be under 20 ms`);
            assert(o.mae < 40, `${label} @${fps}fps: toe-off MAE ${o.mae.toFixed(1)} ms`);
            note(`${label}: strike ${s.mae.toFixed(1)} ms, toe-off ${o.mae.toFixed(1)} ms`);
        }
    });
}

test('foot-strike detection is NOT strike-pattern dependent', () => {
    /* The whole reason for the multi-method vote. A heel-only detector fires
       when the heel arrives, which on a forefoot striker is ~70 ms after the
       foot does — a bias applied to one population and not the other, falling
       exactly on the distinction the product exists to measure. */
    const errs = {};
    for (const [label, angle] of [['rearfoot', 13], ['forefoot', -8]]) {
        const { series, truth } = synthGait({ fps: 240, durationS: 6, strikeAngleDeg: angle });
        const cond = condition(series, { fps: 240 });
        errs[label] = eventError(detectEvents(cond).strikes, truth.strikes).mae;
    }
    const gap = Math.abs(errs.rearfoot - errs.forefoot);
    assert(gap < 12, `rearfoot ${errs.rearfoot.toFixed(1)} ms vs forefoot ${errs.forefoot.toFixed(1)} ms: the between-pattern gap ${gap.toFixed(1)} ms must stay small`);
    note(`rearfoot ${errs.rearfoot.toFixed(1)} ms, forefoot ${errs.forefoot.toFixed(1)} ms`);
});

test('a strike-pattern-independent method is actually present and weighted', () => {
    assert(STRIKE_METHODS.M0, 'M0 (lowest point of the foot) must exist');
    assert(STRIKE_METHODS.M5, 'M5 (pelvis vertical velocity) must exist');
    assert(STRIKE_METHODS.M0.w >= STRIKE_METHODS.M1.w,
        'the pattern-independent detector must not be outweighed by the heel detector');
});

test('detected events obey every sanity constraint', () => {
    const { series } = synthGait({ fps: 240, durationS: 6 });
    const cond = condition(series, { fps: 240 });
    const ev = detectEvents(cond);
    assert(ev.alternation.ok, `foot strikes must alternate; ${ev.alternation.violations} violations`);
    for (const st of ev.strides.filter(s => s.valid)) {
        assertBetween(st.stanceTime * 1000, 100, 400, 'stance duration');
        assertBetween(st.strideTime * 1000, 500, 1100, 'stride duration');
        assertBetween(st.dutyFactor, 0.20, 0.50, 'duty factor');
    }
});

test('cadence from events agrees with cadence from the FFT', () => {
    for (const cad of [150, 168, 186]) {
        const { series } = synthGait({ fps: 240, durationS: 6, cadenceSpm: cad });
        const cond = condition(series, { fps: 240 });
        const ev = detectEvents(cond);
        assertClose(ev.cadenceEvents, cad, cad * 0.02, `events cadence at ${cad}`);
        assertClose(ev.cadenceSpectral, cad, cad * 0.02, `spectral cadence at ${cad}`);
        assert(ev.cadenceAgrees, 'the two independent estimates must agree');
    }
});

test('event uncertainty reproduces the specified error budget', () => {
    /* At 30 fps two events give 1.96 * 33.3/sqrt(6) = 26.7 ms, the "+/- one
       frame" figure the specification tabulates. */
    for (const [fps, expected] of [[30, 33.3], [60, 16.7], [120, 8.3], [240, 4.2]]) {
        const sigma = intervalUncertaintyMs(fps, 0, 0);
        const ci = 1.96 * sigma;
        assertClose(ci, expected * 0.8, expected * 0.12, `${fps} fps quantization interval`);
    }
    assert(intervalUncertaintyMs(240, 10, 10) > intervalUncertaintyMs(240, 0, 0),
        'method disagreement must widen the interval');
    assert(instantUncertaintyMs(240, 0) < intervalUncertaintyMs(240, 0, 0),
        'one event is more certain than an interval between two');
});

/* ============================================================
   6. Metrics against ground truth
   ============================================================ */

group('Metrics — recovery from a known runner');

const GT = synthGait({ fps: 240, durationS: 6, mode: 'treadmill' });
const GTR = runPipeline(GT.series, { heightM: 1.75, surface: 'treadmill', speedMs: GT.params.speedMs });

test('the pipeline completes and reports the capture honestly', () => {
    assert(GTR.ok, GTR.message);
    assertEqual(GTR.capture.view, 'sagittal');
    assertClose(GTR.capture.fps, 240, 0.5, 'fps measured from the timestamps, not declared');
    assertEqual(GTR.capture.frameCount, 1440);
    assert(GTR.strideCount.usable >= 8, `expected plenty of usable strides, got ${GTR.strideCount.usable}`);
});

test('cadence', () => {
    assertClose(GTR.metrics.cadence.combined.value, GT.truth.cadenceSpm, 2, 'cadence within 2 spm');
});

test('ground contact time, both sides', () => {
    for (const side of ['L', 'R']) {
        assertClose(GTR.metrics.gct.sides[side].value, GT.truth.gctMs[side], 12,
            `${side} ground contact time`);
    }
    note(`L ${GTR.metrics.gct.sides.L.value.toFixed(1)} ms, R ${GTR.metrics.gct.sides.R.value.toFixed(1)} ms, truth ${GT.truth.gctMs.L.toFixed(1)} ms`);
});

test('duty factor and flight time follow from contact time', () => {
    assertClose(GTR.metrics.dutyFactor.sides.L.value, GT.truth.dutyFactor.L, 0.02, 'duty factor');
    assertClose(GTR.metrics.flightTime.sides.L.value, GT.truth.flightTimeMs.L, 15, 'flight time');
    const gct = GTR.metrics.gct.sides.L.value;
    const stride = GTR.metrics.strideTime.sides.L.value;
    assertClose(GTR.metrics.dutyFactor.sides.L.value, gct / stride, 0.005, 'duty factor is internally consistent');
});

test('step time and stride time', () => {
    assertClose(GTR.metrics.stepTime.sides.L.value, GT.truth.stepTimeMs, 8, 'step time');
    assertClose(GTR.metrics.strideTime.sides.L.value, GT.truth.strideTimeMs, 8, 'stride time');
});

test('step length and speed on a treadmill come from the entered speed', () => {
    assertClose(GTR.metrics.stepLength.sides.L.value, GT.truth.stepLengthM, 0.02, 'step length');
    assertClose(GTR.metrics.speed.combined.value, GT.truth.speedMs, 0.01, 'speed');
});

test('vertical oscillation and vertical ratio', () => {
    assertClose(GTR.metrics.verticalOscillation.combined.value, GT.truth.vertOscStrideM * 100, 0.4,
        'vertical oscillation, cm');
    const expectedRatio = 100 * (GT.truth.vertOscStrideM) / GT.truth.stepLengthM;
    assertClose(GTR.metrics.verticalRatio.combined.value, expectedRatio, 0.6, 'vertical ratio');
});

test('trunk lean and foot-strike angle', () => {
    assertClose(GTR.metrics.trunkLean.combined.value, GT.truth.trunkLeanDeg, 0.6, 'trunk lean');
    assertClose(GTR.metrics.footStrikeAngle.sides.L.value, GT.truth.strikeAngleDeg, 2.0, 'foot-strike angle');
});

test('overstride matches the geometry the runner was built with', () => {
    assertClose(GTR.metrics.overstride.sides.L.value, GT.truth.overstrideFracHeight, 3,
        'ankle ahead of hip at contact, % of height');
});

test('every metric reports value, unit, n, confidence and a 95% interval', () => {
    for (const spec of METRICS) {
        const m = GTR.metrics[spec.id];
        assert(m, `metric ${spec.id} must be present in the result`);
        assertEqual(m.unit, spec.unit, `${spec.id} unit`);
        for (const side of ['L', 'R']) {
            const s = m.sides[side];
            assert(s, `${spec.id}.${side} must exist`);
            assert(['high', 'medium', 'low', 'unavailable'].includes(s.confidence), `${spec.id}.${side} confidence`);
            if (s.value != null) {
                assert(Number.isFinite(s.value), `${spec.id}.${side} value must be finite`);
                assert(s.ci95 != null && s.ci95 >= 0, `${spec.id}.${side} must carry an interval`);
                assert(s.n >= 1, `${spec.id}.${side} must say how many strides it used`);
            }
        }
    }
});

test('left and right are always reported separately, with an asymmetry index', () => {
    const asym = synthGait({ fps: 240, durationS: 6, asymmetry: 0.10 });
    const r = runPipeline(asym.series, { heightM: 1.75, surface: 'treadmill', speedMs: asym.params.speedMs });
    const L = r.metrics.gct.sides.L.value, R = r.metrics.gct.sides.R.value;
    assert(L != null && R != null, 'both sides measured');
    assert(R > L, `the side given the longer contact must measure longer: L ${L.toFixed(0)} R ${R.toFixed(0)}`);
    assert(r.metrics.gct.asymmetryIndex > 3, `asymmetry must be detected, got ${r.metrics.gct.asymmetryIndex.toFixed(1)}%`);
    note(`built with 10% duty asymmetry; measured AI ${r.metrics.gct.asymmetryIndex.toFixed(1)}%`);
});

test('MIRROR INVARIANCE: right-to-left gives the same numbers as left-to-right', () => {
    const a = synthGait({ fps: 240, durationS: 5, direction: 1 });
    const b = synthGait({ fps: 240, durationS: 5, direction: -1 });
    const ra = runPipeline(a.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    const rb = runPipeline(b.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    assertEqual(ra.capture.mirrored, false);
    assertEqual(rb.capture.mirrored, true);
    for (const id of ['cadence', 'trunkLean', 'verticalOscillation']) {
        assertClose(rb.metrics[id].combined.value, ra.metrics[id].combined.value,
            Math.abs(ra.metrics[id].combined.value) * 0.03 + 0.2, `${id} must be direction invariant`);
    }
    /* Sided metrics are NOT expected to match side-for-side, and it is worth
       being clear why rather than loosening a tolerance and moving on. Running
       the other way round swaps which anatomical side faces the camera: the near
       leg is nearer, so it projects slightly larger and its landmarks sit a
       little differently. What must be invariant is the pair taken together. */
    for (const id of ['footStrikeAngle', 'overstride', 'shankAngleContact']) {
        const pair = (r) => (r.metrics[id].sides.L.value + r.metrics[id].sides.R.value) / 2;
        assertClose(pair(rb), pair(ra), Math.abs(pair(ra)) * 0.06 + 0.5, `${id} (L/R mean) must be direction invariant`);
    }
});

test('overground clips measure speed instead of being told it', () => {
    const g = synthGait({ fps: 240, durationS: 3, mode: 'overground' });
    const r = runPipeline(g.series, { heightM: 1.75, surface: 'road' });
    assert(r.ok, r.message);
    assert(r.metrics.speed.combined.value != null, 'speed must be measured overground');
    assertClose(r.metrics.speed.combined.value, g.truth.speedMs, g.truth.speedMs * 0.15, 'measured speed');
    assertClose(r.metrics.stepLength.sides.L.value, g.truth.stepLengthM, g.truth.stepLengthM * 0.15, 'measured step length');
});


/* ============================================================
   6b. The whole-body model
   ============================================================ */

group('Whole-body model — center of mass and stiffness');

test('segment masses are a complete body', () => {
    const total = SEGMENTS.reduce((a, s) => a + s.mass, 0);
    assertClose(total, 1.0, 1e-9, "Winter's segment mass fractions must sum to the whole body");
    for (const seg of SEGMENTS) {
        assert(seg.mass > 0, `${seg.id} must have mass`);
        assertBetween(seg.com, 0, 1, `${seg.id} center of mass along the segment`);
        assert(seg.from && seg.to, `${seg.id} must name both endpoints`);
    }
    /* every endpoint must be a landmark the conditioning stage produces */
    const known = new Set([...CANONICAL, 'hipMid', 'shoulderMid', 'pelvis', 'neck', 'headCenter', 'thorax', 'footL', 'footR']);
    for (const seg of SEGMENTS) {
        assert(known.has(seg.from), `${seg.id} proximal endpoint ${seg.from} is not a landmark`);
        assert(known.has(seg.to) || SEGMENT_FALLBACK[seg.to], `${seg.id} distal endpoint ${seg.to} is not a landmark and has no fallback`);
    }
});

test('the center of mass uses the whole body when the whole body is visible', () => {
    const { series } = synthGait({ fps: 240, durationS: 4 });
    const cond = condition(series, { fps: 240 });
    const com = bodyCoM(cond);
    assertEqual(com.segmentsUsed.length, SEGMENTS.length, 'all fourteen segments');
    assertClose(com.massCovered, 1.0, 1e-9, 'all of the mass');
    assertClose(com.missing, 0, 1e-9, 'no missing frames on a clean clip');
});

test('the center of mass is NOT the pelvis, and oscillates less', () => {
    /* The whole point of the inertial model. The swinging limbs move opposite
       to the trunk and partly cancel its rise and fall, so the center of mass
       moves less than the pelvis landmark that is usually substituted for it.
       If this ever inverts, the model is wrong. */
    const { series } = synthGait({ fps: 240, durationS: 6 });
    const cond = condition(series, { fps: 240 });
    const com = bodyCoM(cond);
    const span = (a) => {
        let lo = Infinity, hi = -Infinity;
        for (const v of a) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
        return hi - lo;
    };
    const comSpan = span(com.y);
    const pelvisSpan = span(cond.kp.hipMid.y);
    assert(comSpan < pelvisSpan, `center of mass ${comSpan.toFixed(1)} px must move less than the pelvis ${pelvisSpan.toFixed(1)} px`);
    assert(comSpan > 0.5 * pelvisSpan, 'but not absurdly less — they are still the same body');
    note(`center of mass ${comSpan.toFixed(1)} px, pelvis ${pelvisSpan.toFixed(1)} px`);
});

test('a lost hand does not delete mass from the body', () => {
    const g = synthGait({ fps: 240, durationS: 4 });
    const K = CANONICAL.length;
    const hand = CANONICAL.indexOf('handL');
    for (let f = 0; f < g.series.n; f++) g.series.vis[f * K + hand] = 0;
    const cond = condition(g.series, { fps: 240 });
    const com = bodyCoM(cond);
    assertClose(com.massCovered, 1.0, 1e-9, 'the hand segment falls back to the wrist rather than vanishing');
    assert(com.segmentsUsed.includes('handL'), 'the segment is still modeled');
});

test('Morin spring-mass stiffness reproduces known values', () => {
    /* 70 kg runner at 3.0 m/s, 226 ms contact, 114 ms flight, 0.859 m leg.
       Published typical ranges: vertical 25-35 kN/m, leg 10-14 kN/m, center of
       mass drop 5-7 cm during contact, model peak force around 2.2-2.6 body
       weights. Hand-checked against the paper's equations. */
    const k = springMassStiffness({ massKg: 70, speedMs: 3.0, contactS: 0.226, flightS: 0.114, legLengthM: 0.859 });
    assert(k, 'the estimate must be produced');
    assertClose(k.kVert, 28.3, 0.5, 'vertical stiffness, kN/m');
    assertClose(k.kLeg, 12.8, 0.5, 'leg stiffness, kN/m');
    assertClose(k.comDropM * 100, 5.7, 0.3, 'center-of-mass drop during contact, cm');
    assertClose(k.modelPeakForceBW, 2.36, 0.05, 'model peak force, body weights');
    note(`Kvert ${k.kVert.toFixed(1)} kN/m, Kleg ${k.kLeg.toFixed(1)} kN/m, drop ${(k.comDropM * 100).toFixed(1)} cm`);
});

test('stiffness rises with a shorter contact time, as the model requires', () => {
    const base = { massKg: 70, speedMs: 3.0, flightS: 0.114, legLengthM: 0.859 };
    const slow = springMassStiffness({ ...base, contactS: 0.260 });
    const fast = springMassStiffness({ ...base, contactS: 0.190 });
    assert(fast.kVert > slow.kVert, 'shorter contact means a stiffer vertical spring');
    assert(fast.kLeg > slow.kLeg, 'and a stiffer leg spring');
});

test('stiffness refuses to guess a missing input', () => {
    const base = { massKg: 70, speedMs: 3.0, contactS: 0.226, flightS: 0.114, legLengthM: 0.859 };
    assertEqual(springMassStiffness({ ...base, massKg: NaN }), null, 'no body mass, no estimate');
    assertEqual(springMassStiffness({ ...base, speedMs: NaN }), null, 'no speed, no estimate');
    assertEqual(springMassStiffness({ ...base, contactS: 0 }), null, 'no contact time, no estimate');
    /* horizontal travel during contact longer than the leg can span */
    assertEqual(springMassStiffness({ ...base, speedMs: 12 }), null, 'a stride the spring-mass model does not describe');
});

test('stiffness is reported only when body mass is given, and says why', () => {
    const g = synthGait({ fps: 240, durationS: 6 });
    const withMass = runPipeline(g.series, { heightM: 1.75, massKg: 70, surface: 'treadmill', speedMs: g.params.speedMs });
    const without = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill', speedMs: g.params.speedMs });
    assert(withMass.metrics.verticalStiffness.combined.value != null, 'with mass, an estimate');
    assertBetween(withMass.metrics.verticalStiffness.combined.value, 15, 50, 'vertical stiffness, kN/m');
    assertBetween(withMass.metrics.legStiffness.combined.value, 6, 22, 'leg stiffness, kN/m');
    assertEqual(without.metrics.verticalStiffness.combined.value, null, 'without mass, nothing');
    assert(/body mass/.test(without.metrics.verticalStiffness.sides.L.note || ''), 'and it says why');
    /* never presented as a measurement */
    assert(/not a force measurement/.test(withMass.metrics.verticalStiffness.sides.L.note || ''),
        'a model estimate must announce itself as one');
    assert(!/force/i.test(METRIC_BY_ID.verticalStiffness.label), 'and must not be labeled a force');
});

test('the extra head and hand landmarks produce measurements', () => {
    const g = synthGait({ fps: 240, durationS: 6, headForwardDeg: 7 });
    const r = runPipeline(g.series, { heightM: 1.75, massKg: 70, surface: 'treadmill', speedMs: 3.0 });
    assert(r.metrics.headOscillation.combined.value != null, 'head oscillation needs the ears');
    assert(r.metrics.forwardHeadPosture.combined.value != null, 'forward head position needs the ears');
    const flat = synthGait({ fps: 240, durationS: 6, headForwardDeg: 0 });
    const rf = runPipeline(flat.series, { heightM: 1.75, massKg: 70, surface: 'treadmill', speedMs: 3.0 });
    assert(r.metrics.forwardHeadPosture.combined.value > rf.metrics.forwardHeadPosture.combined.value,
        'a head carried further forward must measure further forward');
    note(`head forward: ${r.metrics.forwardHeadPosture.combined.value.toFixed(2)}% at 7 deg, ${rf.metrics.forwardHeadPosture.combined.value.toFixed(2)}% at 0 deg`);
});

test('a metric the backend cannot form says which landmark is missing', () => {
    /* Foot progression angle needs the foot to be a plane. BlazePose has no
       lateral forefoot landmark, so the honest answer is not "no strides
       produced this" — it is which landmark is absent. */
    const g = synthGait({ fps: 240, durationS: 6, view: 'frontal' });
    const r = runPipeline(g.series, { heightM: 1.75, massKg: 70, surface: 'treadmill', speedMs: 3.0, view: 'frontal' });
    const fp = r.metrics.footProgressionAngle.sides.L;
    assertEqual(fp.confidence, 'unavailable');
    assert(/footOuterL/.test(fp.note || ''), `the reason must name the landmark, got: ${fp.note}`);
    /* and the metric it CAN form on a frontal view still works */
    assert(r.metrics.handCrossing.sides.L.value != null, 'hand crossing needs only what BlazePose has');
});

test('the evidence-based bands say what the evidence says', () => {
    /* Van Hooren et al. 2024 found duty factor and contact time to have
       trivial, non-significant associations with running economy. An earlier
       version of this app described duty factor as well-evidenced. It is not,
       and the band must not imply otherwise. */
    const duty = NORMS.find(b => b.metric === 'dutyFactor');
    assertEqual(duty.strength, 'consensus-only', 'duty factor cannot claim moderate evidence');
    assert(/trivial/i.test(duty.comment || ''), 'and the comment must say so plainly');

    const com = NORMS.find(b => b.metric === 'comVerticalOscillation');
    assertEqual(com.source, 'vanhooren-2024');
    assertEqual(com.strength, 'moderate');
    assertEqual(com.direction, 'lower-better');

    for (const id of ['verticalStiffness', 'legStiffness']) {
        const b = NORMS.find(x => x.metric === id);
        assert(b, `${id} needs a band`);
        assertEqual(b.direction, 'higher-better', `${id}: more stiffness is associated with better economy`);
        assertEqual(b.source, 'vanhooren-2024');
    }
    /* the honest caveat about effect size has to be somewhere a reader meets it */
    assert(/4-12%/.test(REFERENCE_BY_ID['vanhooren-2024'].used),
        'the reference must carry how little of running economy technique explains');
});


/* ============================================================
   6c. Refusing to measure what cannot be measured
   ============================================================ */

group('Refusal — capture conditions the app must not measure through');

test('a limb that changes length is a tracking failure, and is discarded', () => {
    /* A pose estimator asked for a landmark it cannot see guesses, and reports
       a comfortable confidence while doing so. Visibility cannot catch that.
       Bone length can: this is the far leg of a runner filmed at an angle,
       hallucinated somewhere below the body. */
    const g = synthGait({ fps: 120, durationS: 5 });
    const K = CANONICAL.length;
    const ankle = CANONICAL.indexOf('ankleR');
    const bad = [];
    for (let f = 20; f < g.series.n; f += 3) {
        /* put the right ankle somewhere anatomically impossible, and claim to
           be confident about it */
        g.series.xy[(f * K + ankle) * 2] = 0.92;
        g.series.xy[(f * K + ankle) * 2 + 1] = 0.98;
        g.series.vis[f * K + ankle] = 0.95;
        bad.push(f);
    }
    const report = gateImplausibleSegments(g.series);
    assert(report.gated > 0, 'the implanted failures must be caught');
    let caught = 0;
    for (const f of bad) if (g.series.vis[f * K + ankle] === 0) caught++;
    assert(caught / bad.length > 0.9,
        `most implanted failures must be gated; caught ${caught} of ${bad.length}`);
    /* and it must not gate a clean clip */
    const clean = synthGait({ fps: 120, durationS: 5 });
    const cleanReport = gateImplausibleSegments(clean.series);
    assert(cleanReport.gated / Math.max(1, cleanReport.total) < 0.02,
        `a clean clip must survive; gated ${cleanReport.gated} of ${cleanReport.total}`);
    note(`tolerance ${(LENGTH_TOLERANCE * 100).toFixed(0)}%, caught ${caught}/${bad.length}, clean clip gated ${cleanReport.gated}`);
});

test('a runner who does not cross the frame has no measurable displacement', () => {
    const tread = synthGait({ fps: 120, durationS: 5, mode: 'treadmill' });
    const over = synthGait({ fps: 120, durationS: 5, mode: 'overground' });
    const condT = condition(tread.series, { fps: 120 });
    const condO = condition(over.series, { fps: 120 });
    const legPx = perFrameScale(condT, 1.75).legLengthPx;
    const t1 = frameIsWorldFixed(condT, legPx);
    const t2 = frameIsWorldFixed(condO, perFrameScale(condO, 1.75).legLengthPx);
    assertEqual(t1.worldFixed, false, 'a treadmill runner stays put');
    assertEqual(t2.worldFixed, true, 'an overground runner crosses the frame');
    note(`treadmill ${t1.travelLegs.toFixed(2)} leg lengths, overground ${t2.travelLegs.toFixed(2)}`);
});

test('REGRESSION: a treadmill clip labeled overground refuses to invent a speed', () => {
    /* The failure this guards produced "0.10 m/s, 166:36 per km" on a real
       clip: a treadmill recording marked as road, where displacement between
       foot strikes is near zero. That number then feeds the vertical ratio,
       the stiffness model and the choice of speed-conditional reference band,
       so one undetected condition corrupts a whole column of the report. */
    const g = synthGait({ fps: 240, durationS: 6, mode: 'treadmill' });
    const r = runPipeline(g.series, { heightM: 1.75, massKg: 70, surface: 'road' });
    assert(r.ok, r.message);
    assertEqual(r.capture.spatialFromDisplacement, false, 'displacement is not measurable here');
    for (const id of ['speed', 'stepLength', 'strideLength']) {
        assertEqual(r.metrics[id].sides.L.value, null, `${id} must not be reported`);
        assert(/treadmill|followed them/i.test(r.metrics[id].sides.L.note || ''),
            `${id} must say what to do instead, got: ${r.metrics[id].sides.L.note}`);
    }
    assert(r.warnings.some(w => w.code === 'camera-not-world-fixed'), 'and the clip must be flagged');
    /* stiffness depends on speed, so it must go too rather than use a zero */
    assertEqual(r.metrics.verticalStiffness.combined.value, null,
        'stiffness must not be computed from a speed that does not exist');
    /* cadence and the angles do not depend on displacement and must survive */
    assert(r.metrics.cadence.combined.value != null, 'cadence is unaffected');
    assertClose(r.metrics.cadence.combined.value, g.truth.cadenceSpm, 3, 'and is still right');
});

test('the same clip labeled treadmill, with a speed, measures everything', () => {
    const g = synthGait({ fps: 240, durationS: 6, mode: 'treadmill' });
    const r = runPipeline(g.series, {
        heightM: 1.75, massKg: 70, surface: 'treadmill', speedMs: g.params.speedMs
    });
    assert(r.metrics.speed.combined.value != null, 'the entered speed is used');
    assert(r.metrics.stepLength.sides.L.value != null, 'and step length follows from it');
    assert(r.metrics.verticalStiffness.combined.value != null, 'and so does stiffness');
    assert(!r.warnings.some(w => w.code === 'camera-not-world-fixed'), 'no complaint when told the truth');
});

test('an oblique camera makes planar angles wrong, not noisy, and they are capped', () => {
    /* A three-quarter view measures every angle in a plane the movement did
       not happen in. That is not a precision problem — averaging more strides
       cannot help — so nothing plane-sensitive may reach the confidence at
       which it gets scored or advised on. */
    const g = synthGait({ fps: 240, durationS: 6, view: 'oblique' });
    const r = runPipeline(g.series, { heightM: 1.75, massKg: 70, surface: 'treadmill', speedMs: 3.0 });
    assert(r.ok, r.message);
    assertEqual(r.capture.viewAuto, 'oblique', 'the camera angle must be detected');
    assert(r.warnings.some(w => w.code === 'oblique-view'), 'and reported');

    for (const spec of METRICS.filter(m => m.planeSensitive)) {
        const slot = spec.sided ? r.metrics[spec.id].sides.L : r.metrics[spec.id].combined;
        assert(!atLeast(slot.confidence, 'medium'),
            `${spec.id} is plane-sensitive and must not exceed low confidence on an oblique view, got ${slot.confidence}`);
    }
    /* nothing plane-sensitive may be scored, and no rule may cite one */
    for (const spec of METRICS.filter(m => m.planeSensitive)) {
        const e = r.scores.perMetric[spec.id];
        if (!e) continue;
        assertEqual(e.sides.L.score, null, `${spec.id} must not be scored`);
    }
    for (const f of r.findings) {
        if (!f.detail || !f.detail.metric) continue;
        const spec = METRIC_BY_ID[f.detail.metric];
        assert(!spec || !spec.planeSensitive,
            `finding ${f.id} rests on ${f.detail.metric}, measured in the wrong plane`);
    }
    /* cadence does not care which way the camera points */
    assert(r.metrics.cadence.combined.value != null, 'cadence survives an oblique view');
    assertClose(r.metrics.cadence.combined.value, g.truth.cadenceSpm, 4, 'and is still right');
});

test('a runner too small in frame is named as such, and caps every measurement', () => {
    /* Landmark precision is a fraction of subject size, not an absolute, so a
       runner who fills a fifth of the frame carries the same relative jitter
       into every angle and every distance. This is a precision limit rather
       than a refusal: the numbers mean something, just less than they look
       like they do, and the app has to say which. */
    const small = synthGait({ fps: 240, durationS: 6, fillFrac: 0.24 });
    const r = runPipeline(small.series, { heightM: 1.75, massKg: 70, surface: 'treadmill', speedMs: 3.0 });
    assert(r.ok, r.message);
    const w = r.warnings.find(x => x.code === 'subject-too-small');
    assert(w, 'a runner below the fill floor must be told');
    assert(/frame height/.test(w.message), 'and told in terms of what to change');
    assert(r.capture.subjectFill < 0.4, `fill ${r.capture.subjectFill} must be below the floor`);
    for (const m of Object.values(r.metrics)) {
        const c = m.sided ? m.sides.L.confidence : m.combined.confidence;
        if (c === 'unavailable') continue;
        assertEqual(c, 'low', `${m.label} must not claim better than low confidence on a tiny subject`);
    }
    note(`fill ${(r.capture.subjectFill * 100).toFixed(0)}% of frame height, every measurement capped to low`);
});

test('a well-framed runner is not penalized for subject size', () => {
    const good = synthGait({ fps: 240, durationS: 6, fillFrac: 0.72 });
    const r = runPipeline(good.series, { heightM: 1.75, massKg: 70, surface: 'treadmill', speedMs: 3.0 });
    assert(!r.warnings.some(x => x.code === 'subject-too-small'), 'no complaint about good framing');
    assertBetween(r.capture.subjectFill, 0.5, 0.95, 'and the fill is measured, not assumed');
    assert(Object.values(r.metrics).some(m => atLeast(m.sided ? m.sides.L.confidence : m.combined.confidence, 'high')),
        'something must still be able to reach high confidence');
});

test('a square-on view is not penalized', () => {
    const g = synthGait({ fps: 240, durationS: 6, view: 'sagittal' });
    const r = runPipeline(g.series, { heightM: 1.75, massKg: 70, surface: 'treadmill', speedMs: 3.0 });
    assertEqual(r.capture.viewAuto, 'sagittal');
    assert(!r.warnings.some(w => w.code === 'oblique-view'), 'no complaint about a good capture');
    assert(atLeast(r.metrics.trunkLean.combined.confidence, 'medium'),
        'and planar angles keep their confidence');
});

group('Metrics — suppression and confidence');

test('below 60 fps, the timing metrics are suppressed rather than hedged', () => {
    const g = synthGait({ fps: 30, durationS: 6 });
    const r = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    assert(r.ok, r.message || 'a 30 fps clip is accepted but restricted');
    for (const id of ['gct', 'flightTime', 'dutyFactor']) {
        assertEqual(r.metrics[id].sides.L.confidence, 'unavailable', `${id} must be suppressed at 30 fps`);
        assertEqual(r.metrics[id].sides.L.value, null, `${id} must not report a number at 30 fps`);
        assert(/60 fps/.test(r.metrics[id].sides.L.note || ''), `${id} must say why it is missing`);
    }
    assert(r.metrics.cadence.combined.value != null, 'cadence survives at 30 fps');
    assert(r.warnings.some(w => w.code === 'timing-suppressed'), 'the user must be told');
});

test('below 30 fps, the clip is rejected outright', () => {
    const g = synthGait({ fps: 24, durationS: 6 });
    const r = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    assertEqual(r.ok, false, 'a 24 fps clip must be rejected');
    assertEqual(r.code, 'fps-too-low');
    assert(/60 fps/.test(r.message), 'the rejection must say what to do instead');
});

test('frontal metrics are unavailable on a sagittal clip, and vice versa', () => {
    assertEqual(GTR.metrics.pelvicDrop.sides.L.confidence, 'unavailable', 'pelvic drop needs a frontal view');
    assert(/frontal/.test(GTR.metrics.pelvicDrop.sides.L.note || ''), 'and must say so');
    const f = synthGait({ fps: 240, durationS: 5, view: 'frontal' });
    const rf = runPipeline(f.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0, view: 'frontal' });
    assert(rf.ok, rf.message);
    assertEqual(rf.metrics.footStrikeAngle.sides.L.confidence, 'unavailable', 'strike angle needs a sagittal view');
    assert(rf.metrics.pelvicDrop.sides.L.value != null, 'pelvic drop is measured on a frontal clip');
});

test('the rearfoot proxy never claims more than low confidence', () => {
    const f = synthGait({ fps: 240, durationS: 5, view: 'frontal' });
    const rf = runPipeline(f.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0, view: 'frontal' });
    assertEqual(rf.metrics.rearfootProxy.sides.L.confidence, 'low',
        'a proxy for something that needs shoe markers must be labeled low confidence');
    assert(!/pronation/i.test(METRIC_BY_ID.rearfootProxy.label), 'and must not be called pronation');
    assert(/proxy/i.test(METRIC_BY_ID.rearfootProxy.label), 'the label must say it is a proxy');
});

test('missing landmarks make a metric unavailable rather than estimated', () => {
    const g = synthGait({ fps: 240, durationS: 6 });
    const K = CANONICAL.length;
    const heel = CANONICAL.indexOf('heelL');
    for (let f = 0; f < g.series.n; f++) {
        if (f % 3 !== 0) g.series.vis[f * K + heel] = 0.05;   /* 67% missing */
    }
    const r = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    assertEqual(r.metrics.footStrikeAngle.sides.L.confidence, 'unavailable',
        'a metric that needs the left heel must refuse when the heel is mostly missing');
    assert(r.metrics.footStrikeAngle.sides.R.value != null, 'the other side is unaffected');
});

test('noise and dropout widen the intervals without breaking the pipeline', () => {
    const g = synthGait({ fps: 240, durationS: 6, noiseFrac: 0.015, dropout: 0.03, seed: 42 });
    const r = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    assert(r.ok, r.message);
    assertClose(r.metrics.cadence.combined.value, g.truth.cadenceSpm, 6, 'cadence survives realistic noise');
    assert(r.metrics.gct.sides.L.ci95 >= GTR.metrics.gct.sides.L.ci95 * 0.8,
        'noisy data must not report a tighter interval than clean data');
    note(`noisy cadence ${r.metrics.cadence.combined.value.toFixed(1)}, GCT CI +-${r.metrics.gct.sides.L.ci95.toFixed(0)} ms`);
});

test('gait-cycle curves are produced for the results charts', () => {
    const c = gaitCycleCurves(GTR, 'kneeFlex', 'L');
    assert(c, 'knee flexion curve must exist');
    assertEqual(c.mean.length, 101, 'normalized to 0-100% of the gait cycle');
    assert(c.n >= 3, `expected several strides in the mean curve, got ${c.n}`);
    assertBetween(c.stanceFraction, 0.20, 0.50, 'stance fraction shading');
    assert(Math.max(...c.mean) > Math.min(...c.mean) + 20, 'the knee must actually move');
});

/* ============================================================
   7. Scoring and recommendations
   ============================================================ */

group('Scoring');

test('scoreValue peaks in the middle of the optimal band and falls to zero', () => {
    const band = { optimal: [10, 20], acceptable: [5, 25], direction: 'target-range' };
    assertClose(scoreValue(15, band), 1, 1e-9, 'center of optimal');
    assertClose(scoreValue(5, band), 0, 1e-9, 'edge of acceptable');
    assertClose(scoreValue(25, band), 0, 1e-9, 'other edge of acceptable');
    assertEqual(scoreValue(1000, band), 0, 'far outside clamps to zero, never negative');
    assertEqual(scoreValue(NaN, band), null, 'no value, no score');
    assertEqual(scoreValue(15, null), null, 'no band, no score');
});

test('bandStatus labels optimal, acceptable and outside', () => {
    const band = { optimal: [10, 20], acceptable: [5, 25] };
    assertEqual(bandStatus(15, band), 'optimal');
    assertEqual(bandStatus(22, band), 'acceptable');
    assertEqual(bandStatus(30, band), 'outside');
    assertEqual(bandStatus(30, null), 'unscored');
});

test('scoreValue reaches zero AT the acceptable edge on an asymmetric band, not before', () => {
    /* The head-oscillation band, which is where this was found: optimal 4-9 cm
       so the center is 6.5, acceptable 3-12 so the reach is 3.5 down and 5.5
       up. Dividing by one half-width of 4.5 for both sides put the zero at 11
       cm, inside the acceptable range, and the app then showed 11.7 cm as
       "Near the typical range" scoring 0 out of 100. */
    const band = { optimal: [4, 9], acceptable: [3, 12], direction: 'lower-better' };
    assertClose(scoreValue(6.5, band), 1, 1e-9, 'center of optimal');
    assertClose(scoreValue(12, band), 0, 1e-9, 'the far edge, which is 5.5 out');
    assertClose(scoreValue(3, band), 0, 1e-9, 'the near edge, which is only 3.5 out');
    assertEqual(bandStatus(11.7, band), 'acceptable');
    assert(scoreValue(11.7, band) > 0, '11.7 cm is inside acceptable and must not score zero');
    assert(scoreValue(11.7, band) < 0.15, 'though it is nearly out, and must score like it');
    /* the two sides fall at different rates, which is the point */
    assert(scoreValue(6.5 - 2, band) < scoreValue(6.5 + 2, band),
        'two units below the center is further out of range than two above');
});

test('no shipped band can score zero while its own status is still acceptable', () => {
    let sampled = 0, asymmetric = 0;
    for (const band of NORMS) {
        if (!band.optimal || !band.acceptable) continue;
        const [lo, hi] = band.acceptable;
        const center = (band.optimal[0] + band.optimal[1]) / 2;
        if (Math.abs((hi - center) - (center - lo)) > 1e-9) asymmetric++;
        for (let i = 1; i < 40; i++) {
            const v = lo + (hi - lo) * i / 40;
            const s = scoreValue(v, band), st = bandStatus(v, band);
            assert(s > 0, `${band.metric}: ${v.toPrecision(4)} reads "${st}" but scores ${s}`);
            assertBetween(s, 0, 1, `${band.metric} score in [0,1]`);
            sampled++;
        }
        assertClose(scoreValue(lo, band), 0, 1e-9, `${band.metric} scores zero at its lower edge`);
        assertClose(scoreValue(hi, band), 0, 1e-9, `${band.metric} scores zero at its upper edge`);
        assertEqual(scoreValue(lo - (hi - lo), band), 0, `${band.metric} clamps below, never negative`);
        assertEqual(scoreValue(hi + (hi - lo), band), 0, `${band.metric} clamps above`);
    }
    note(`${NORMS.length} bands (${asymmetric} asymmetric about their optimal center), ${sampled} sampled values, score > 0 everywhere inside acceptable`);
});

test('a change is better or worse by the BAND, never by the sign of the change', () => {
    /* What the compare table reads to fill its Direction column. An earlier
       version called every significant change an improvement, which told a
       runner whose pelvic drop had doubled that they had made progress. */
    const vo = bandFor('verticalOscillation', { speedMs: 3.0 });
    assert(vo, 'the band must resolve');
    assert(scoreValue(12.6, vo) < scoreValue(9.0, vo),
        'bouncing 3.6 cm more is away from typical, whatever the sign of the change');
    assert(scoreValue(8.5, vo) > scoreValue(12.6, vo), 'and back again is toward it');

    const pd = bandFor('pelvicDrop', {});
    assert(pd, 'the pelvic-drop band must resolve');
    assert(scoreValue(9, pd) < scoreValue(4, pd), 'a doubled pelvic drop is not an improvement');

    /* A rise is not automatically bad either: below the band, going UP is
       going toward it, and a sign-based rule gets this backward too. */
    const tl = bandFor('trunkLean', {});
    assert(scoreValue(5, tl) > scoreValue(1, tl),
        'leaning 5 degrees is nearer typical than leaning 1, so an increase here is an improvement');
});

test('normative bands are speed-conditional where the target moves with speed', () => {
    const slow = bandFor('cadence', { speedMs: 2.5 });
    const fast = bandFor('cadence', { speedMs: 4.5 });
    assert(slow && fast, 'both bands must resolve');
    assert(fast.optimal[0] > slow.optimal[0],
        'the cadence target must rise with speed; a fixed 180 rule is folklore');
    note(`cadence optimal ${slow.optimal.join('-')} at 2.5 m/s, ${fast.optimal.join('-')} at 4.5 m/s`);
});

test('without a speed, a speed-conditional band refuses rather than guessing', () => {
    assertEqual(bandFor('cadence', { speedMs: null }), null,
        'scoring cadence against the wrong speed band is worse than not scoring it');
    assert(bandFor('trunkLean', { speedMs: null }) != null, 'unconditional bands still resolve');
});

test('a low-confidence metric is never scored', () => {
    const metrics = {
        trunkLean: {
            label: 'Trunk lean', sides: { L: { value: 7, confidence: 'low' }, R: { value: 7, confidence: 'low' } },
            combined: { value: 7, confidence: 'low' }, asymmetryIndex: null, confidence: 'low'
        }
    };
    const s = scoreAnalysis(metrics, { speedMs: 3.0 });
    assertEqual(s.perMetric.trunkLean.combined.score, null, 'no score from an untrusted number');
    assertEqual(s.perMetric.trunkLean.sides.L.score, null);
    assert(/confidence is low/.test(s.perMetric.trunkLean.sides.L.reason), 'and it must say why');
});

test('there are four dimension scores and NO single overall score', () => {
    const ids = Object.keys(GTR.scores.dimensions).sort();
    assertEqual(ids.join(','), 'contact,posture,symmetry,timing');
    assertEqual(DIMENSIONS.length, 4);
    assert(GTR.scores.overall === undefined, 'the result must not carry an overall form score');
    assert(!('formScore' in GTR), 'no form score out of 100, by design');
    for (const id of ids) {
        const d = GTR.scores.dimensions[id];
        if (d.score != null) assertBetween(d.score, 0, 1, `${id} score in [0,1]`);
        assert(Array.isArray(d.contributors), `${id} must decompose into its contributors`);
    }
});

test('every dimension score decomposes into named, sourced contributors', () => {
    for (const id of ['timing', 'posture', 'contact']) {
        const d = GTR.scores.dimensions[id];
        if (!d.available) continue;
        assert(d.contributors.length > 0, `${id} must list what produced it`);
        for (const c of d.contributors) {
            assert(METRIC_BY_ID[c.id], `${id} contributor ${c.id} must be a real metric`);
            assert(REFERENCE_BY_ID[c.source], `${id} contributor ${c.id} cites ${c.source}, which must resolve`);
            assert(STRENGTH_WEIGHT[c.strength] != null, `evidence strength ${c.strength} must be known`);
        }
    }
});

test('the symmetry dimension is built from asymmetry indices', () => {
    const asym = synthGait({ fps: 240, durationS: 6, asymmetry: 0.12 });
    const r = runPipeline(asym.series, { heightM: 1.75, surface: 'treadmill', speedMs: asym.params.speedMs });
    const sym = r.scores.dimensions.symmetry;
    const clean = GTR.scores.dimensions.symmetry;
    assert(sym.score < clean.score, `an asymmetric runner must score lower on symmetry (${sym.score} vs ${clean.score})`);
});

group('Data integrity — reviewable without reading code');

test('every normative band resolves to a real reference', () => {
    for (const b of NORMS) {
        assert(REFERENCE_BY_ID[b.source], `band for ${b.metric} cites unknown source ${b.source}`);
        assert(METRIC_BY_ID[b.metric], `band references unknown metric ${b.metric}`);
        assert(STRENGTH_WEIGHT[b.strength] != null, `unknown evidence strength ${b.strength}`);
    }
});

test('every band has optimal inside acceptable, and ordered', () => {
    for (const b of NORMS) {
        assert(b.optimal[0] < b.optimal[1], `${b.metric}: optimal band must be ordered`);
        assert(b.acceptable[0] < b.acceptable[1], `${b.metric}: acceptable band must be ordered`);
        assert(b.acceptable[0] <= b.optimal[0] && b.acceptable[1] >= b.optimal[1],
            `${b.metric}: optimal must sit inside acceptable`);
    }
});

test('unsourced bands are labeled unsourced and weighted lowest', () => {
    const placeholder = REFERENCE_BY_ID['indicative-unsourced'];
    assert(placeholder, 'the honest placeholder must exist');
    assert(/not traced to a primary source/i.test(placeholder.title + placeholder.used),
        'and it must say plainly what it is');
    for (const b of NORMS) {
        if (b.source !== 'indicative-unsourced') continue;
        assertEqual(b.strength, 'consensus-only', `${b.metric}: an unsourced band must be consensus-only`);
    }
    assert(STRENGTH_WEIGHT['consensus-only'] < STRENGTH_WEIGHT.moderate, 'and must count for least');
});

test('the metric catalog is complete and self-describing', () => {
    assertEqual(new Set(METRICS.map(m => m.id)).size, METRICS.length, 'metric ids are unique');
    assert(METRICS.length >= 30, `expected the full metric set, got ${METRICS.length}`);
    for (const m of METRICS) {
        assert(m.label && m.definition && m.formula, `${m.id} must carry a label, a definition and a formula`);
        assert(['sagittal', 'frontal'].includes(m.view), `${m.id} view`);
        assert(DIMENSIONS.some(d => d.id === m.dimension) || m.dimension === 'spatial' || m.dimension === 'mechanics',
            `${m.id} dimension ${m.dimension} must be known`);
    }
    for (const id of SYMMETRY_SOURCES) assert(METRIC_BY_ID[id], `symmetry source ${id} must be a real metric`);
});

test('the projection angle and the proxy are never described as what they are not', () => {
    assert(/projection/i.test(METRIC_BY_ID.fppa.definition), 'FPPA must state it is a projection angle');
    assert(/not true knee valgus/i.test(METRIC_BY_ID.fppa.definition), 'and must say what it is not');
    assert(/proxy/i.test(METRIC_BY_ID.rearfootProxy.definition), 'the rearfoot metric must call itself a proxy');
});

test('every rule resolves to real exercises and real references', () => {
    assertEqual(new Set(RULES.map(r => r.id)).size, RULES.length, 'rule ids are unique');
    for (const r of RULES) {
        assert(r.finding && r.mechanism && r.cue, `${r.id} must state a finding, a mechanism and a cue`);
        assert(r.exercises.length >= 1 && r.exercises.length <= 4, `${r.id} must prescribe 1-4 exercises`);
        for (const e of r.exercises) assert(EXERCISE_BY_ID[e], `${r.id} prescribes unknown exercise ${e}`);
        for (const ref of r.references) assert(REFERENCE_BY_ID[ref], `${r.id} cites unknown reference ${ref}`);
        assert(typeof r.priority === 'number', `${r.id} must have a priority`);
    }
});

test('every exercise carries dosage, cues and a contraindication', () => {
    assertEqual(new Set(EXERCISES.map(e => e.id)).size, EXERCISES.length, 'exercise ids are unique');
    for (const e of EXERCISES) {
        assert(e.dosage, `${e.id} must state a dosage`);
        assert(e.cues.length >= 2, `${e.id} must give cues`);
        assert(e.contraindications && /stop|hold|back off/i.test(e.contraindications),
            `${e.id} must carry a safety line`);
    }
});

test('the plan is capped at three findings', () => {
    assertEqual(MAX_FINDINGS, 3, 'a report listing eleven faults is not actionable');
    /* a deliberately poor runner should trip several rules and still be capped */
    const bad = synthGait({
        fps: 240, durationS: 8, cadenceSpm: 140, dutyFactor: 0.42,
        trunkLeanDeg: -3, strikeAngleDeg: 22, vertOscM: 0.16, asymmetry: 0.14, speedMs: 3.2
    });
    const r = runPipeline(bad.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.2 });
    assert(r.ok, r.message);
    assert(r.findings.length <= MAX_FINDINGS, `got ${r.findings.length} findings`);
    for (const f of r.findings) assert(f.evidence && f.cue, 'every finding must show its evidence and give a cue');
    note(`poor runner: ${r.findings.length} shown, ${r.findingsSuppressed} suppressed`);
});

test('rules never fire on a metric the engine does not trust', () => {
    /* At 30 fps the timing metrics are unavailable, so no rule may cite one. */
    const g = synthGait({ fps: 30, durationS: 8, cadenceSpm: 140 });
    const r = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    for (const f of r.findings) {
        if (!f.detail || !f.detail.metric) continue;
        const m = r.metrics[f.detail.metric];
        assert(m.confidence !== 'unavailable' && m.confidence !== 'low',
            `finding ${f.id} cites ${f.detail.metric}, which is ${m.confidence}`);
    }
});

test('the low-cadence rule is suppressed when speed is unknown', () => {
    const slow = synthGait({ fps: 240, durationS: 6, cadenceSpm: 140, speedMs: 3.0 });
    const withSpeed = recommend(runPipeline(slow.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 }).metrics, { speedMs: 3.0 });
    const noSpeed = recommend(runPipeline(slow.series, { heightM: 1.75, surface: 'treadmill' }).metrics, { speedMs: null });
    assert(withSpeed.findings.some(f => f.id === 'low-cadence'), 'with a speed, the rule can fire');
    assert(!noSpeed.findings.some(f => f.id === 'low-cadence'),
        'without a speed there is no right cadence band, so the rule must stay silent');
});

/* ============================================================
   8. Golden values — any change here must be justified
   ============================================================ */

group('Tracking — asking which person is the runner');

/** A synthetic person: eight visible landmarks spread over a box. */
function personAt(cx, cy, w, h) {
    const xy = [], vis = [];
    for (let i = 0; i < 8; i++) {
        xy.push(cx + (i % 2 ? w / 2 : -w / 2), cy - h / 2 + (h * i) / 7);
        vis.push(0.9);
    }
    return { xy, vis };
}

test('two people in shot for most of a clip is ambiguous, one person is not', () => {
    const N = 100;
    const solo = createTracker();
    for (let f = 0; f < N; f++) solo.push(f, [personAt(0.5, 0.5, 0.12, 0.5)]);
    assert(!solo.resolve(N).ambiguous, 'one runner must never trigger the question');

    const pair = createTracker();
    for (let f = 0; f < N; f++) {
        const people = [personAt(0.3, 0.5, 0.12, 0.5)];
        if (f >= 55) people.push(personAt(0.75, 0.5, 0.12, 0.5));  /* 45% coverage */
        pair.push(f, people);
    }
    const res = pair.resolve(N);
    assert(res.ambiguous, 'two people each in frame for most of the clip must be asked about');
    assertEqual(res.candidates.length, 2, 'and both must be offered');
});

test('the question is asked on a frame where every candidate is actually visible', () => {
    /* Choosing happens on ONE picture. Asking "which of these is you" while
       only one of them is on screen is not a question anybody can answer, so
       the frame offered has to be one where they are all in shot — not simply
       the middle of the clip, which here holds only the first runner. */
    const N = 100;
    const tr = createTracker();
    for (let f = 0; f < N; f++) {
        const people = [personAt(0.3, 0.5, 0.12, 0.5)];
        if (f >= 55) people.push(personAt(0.75, 0.5, 0.12, 0.5));
        tr.push(f, people);
    }
    const res = tr.resolve(N);
    assert(res.pickFrame >= 55, `the pick frame ${res.pickFrame} must be one where both are present, not the midpoint`);
    for (const c of res.candidates) {
        assert(c.box, `candidate ${c.id} must carry a box, or there is nothing to click`);
        assertBetween(c.box.x0, 0, 1, 'boxes are normalized');
        assert(c.box.x1 > c.box.x0 && c.box.y1 > c.box.y0, 'and non-degenerate');
    }
    /* the two boxes must be the two people, not the same one twice */
    const [a, b] = res.candidates.map(c => (c.box.x0 + c.box.x1) / 2);
    assert(Math.abs(a - b) > 0.2, `the candidates must be distinct people (centers ${a.toFixed(2)}, ${b.toFixed(2)})`);
    note(`asked on frame ${res.pickFrame} of ${N}; both candidates boxed there`);
});

group('Frame timing — a skipped frame is not a variable frame rate');

/** Re-time a synthetic series onto given intervals, keeping the poses. */
function retime(series, intervals) {
    const t = new Float64Array(series.n);
    for (let i = 1; i < series.n; i++) t[i] = t[i - 1] + intervals[(i - 1) % intervals.length];
    return { ...series, t };
}

test('quantile interpolates, and resists outliers where a range cannot', () => {
    assertClose(quantile([0, 10], 0.5), 5, 1e-9, 'interpolates between two');
    assertClose(quantile([0, 10], 0.25), 2.5, 1e-9);
    assert(Number.isNaN(quantile([], 0.5)), 'no values, no quantile');
    assertClose(quantile([7], 0.9), 7, 1e-9, 'one value is every quantile');
    assertClose(quantile([3, 1, 2], 0.5), 2, 1e-9, 'sorts before it reads');

    /* The property this exists for, at the sample size it is used at: frame
       intervals over a clip, where a couple of skips must not look like the
       whole clip wandering. A range reports the outlier at full strength
       however many good samples surround it; p90 does not. */
    const v = new Array(120).fill(1);
    v[17] = 100; v[93] = 100;
    assertClose(quantile(v, 0.9), 1, 1e-9, 'two outliers in 120 do not reach the 90th percentile');
    assertClose(quantile(v, 0.5), 1, 1e-9, 'nor the median');
    assertEqual(Math.max(...v), 100, 'while the range is dragged all the way out by them');
});

test('one skipped frame in a steady clip is NOT reported as a variable frame rate', () => {
    /* The regression: jitter was (max - min) / median, so a single doubled
       interval — one frame skipped by the decoder, which the playback fallback
       does routinely — reported "Frame intervals vary by 100%" on a clip that
       was recorded at a perfectly steady rate. Measured on a real 30 fps
       recording it said 121%. */
    const g = synthGait({ fps: 120, durationS: 6 });
    const dt = 1 / 120;
    const intervals = new Array(g.series.n - 1).fill(dt);
    intervals[40] = dt * 2;          /* exactly one skip */
    intervals[300] = dt * 2;         /* and a second, far away */
    const r = runPipeline(retime(g.series, intervals), { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    assert(r.ok, r.message);
    assert(!r.warnings.some(w => w.code === 'variable-frame-rate'),
        'two skips in 700 frames is not a variable frame rate');
    const skipped = r.warnings.find(w => w.code === 'frames-skipped');
    assert(skipped, 'but the skips are still reported, as skips');
    assert(/2 frames were skipped/.test(skipped.message), skipped.message);
});

test('a genuinely variable frame rate is still caught', () => {
    const g = synthGait({ fps: 120, durationS: 6 });
    const dt = 1 / 120;
    /* phone VFR: intervals wander over a wide range, most of them */
    const intervals = [];
    for (let i = 0; i < g.series.n - 1; i++) intervals.push(dt * (0.6 + 0.9 * ((i * 7919) % 1000) / 1000));
    const r = runPipeline(retime(g.series, intervals), { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    assert(r.ok, r.message);
    assert(r.warnings.some(w => w.code === 'variable-frame-rate'),
        'a clip whose intervals really do wander must say so');
    assert(!r.warnings.some(w => w.code === 'frames-skipped'),
        'and must not also be described as a steady clip with a few skips');
});

test('a slow decoder is not allowed to blame the camera', () => {
    /* The playback fallback measures fps from the frames that ARRIVED. When it
       could not keep up with the pose model, that is our number and not the
       camera's, and "record at 60 fps or higher" is advice that cannot help. */
    const g = synthGait({ fps: 120, durationS: 6 });
    const dt = 1 / 10;                       /* only 10 fps reached us */
    const slow = retime(g.series, new Array(g.series.n - 1).fill(dt));
    const blamed = runPipeline(slow, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    assertEqual(blamed.code, 'fps-too-low');
    assert(/Record at 60 fps or higher/.test(blamed.message),
        'with no decode information, the honest reading is that the clip is slow');

    const known = runPipeline(slow, {
        heightM: 1.75, surface: 'treadmill', speedMs: 3.0,
        droppedFrames: 240, sourceFps: 30
    });
    assertEqual(known.code, 'fps-too-low', 'it still cannot be analyzed');
    assert(!/Record at 60 fps/.test(known.message), 'but the camera must not be blamed for it');
    assert(/The recording is fine/.test(known.message), known.message);
    assert(/30 frames per second/.test(known.message), 'and the real rate is named');
});

group('Proposing the analysis window');

/** Thumbnails every `dt` seconds, `energy` given by a function of time. */
function strip(durationS, dt, energyAt) {
    const out = [];
    for (let i = 0; i < Math.floor(durationS / dt); i++) {
        const t = (i + 0.5) * dt;
        out.push({ t, energy: i === 0 ? 0 : energyAt(t) });  /* the first has no predecessor */
    }
    return out;
}

test('the window moves to the running and away from the standing about', () => {
    /* The case this exists for: a long clip that opens with the walk to the
       treadmill and closes with the cool-down, where "just take the middle"
       is not obviously wrong but is not right either. */
    const dur = 30;
    const s = strip(dur, 2, t => (t > 18 && t < 28) ? 40 : 3);
    const pick = bestMotionWindow(s, dur, 6);
    assert(pick, 'a clip with an obvious lively stretch must produce a proposal');
    assertBetween(pick.startS, 17, 22, 'the window must start in the lively stretch');
    assert(pick.endS <= dur, 'and end inside the clip');
    assertClose(pick.endS - pick.startS, 6, 1e-9, 'of the length asked for');
    note(`30 s clip, motion at 18-28 s: proposed ${pick.startS.toFixed(2)}-${pick.endS.toFixed(2)} s`);
});

test('a clip that moves the same way throughout is left where it was', () => {
    /* The shipped demo is exactly this: somebody running for the whole 23
       seconds. Every window scores the same, so moving the selection would
       look like a decision and be a coin toss. */
    const dur = 23;
    const flat = bestMotionWindow(strip(dur, 1.6, () => 20), dur, 6);
    assertEqual(flat, null, 'uniform motion must produce no proposal');
    const noisy = bestMotionWindow(strip(dur, 1.6, t => 20 + Math.sin(t * 3) * 1.2), dur, 6);
    assertEqual(noisy, null, 'and neither must a few percent of wobble');
});

test('the proposal refuses rather than guesses when it has nothing to go on', () => {
    assertEqual(bestMotionWindow([], 20, 6), null, 'no thumbnails');
    assertEqual(bestMotionWindow(strip(20, 5, () => 10), 20, 6), null, 'too few usable thumbnails');
    assertEqual(bestMotionWindow(strip(20, 2, () => 0), 20, 6), null,
        'a tainted canvas records zero energy and must not be read as stillness');
    assertEqual(bestMotionWindow(strip(5, 0.5, () => 10), 5, 6), null,
        'a clip shorter than the window has nothing to choose');
    assertEqual(bestMotionWindow(null, 20, 6), null, 'no samples at all');
});

test('one bright thumbnail cannot drag the bar past itself', () => {
    /* The threshold is a multiple of the MEDIAN, not the mean, so a single
       flash — a passing shadow, an autoexposure step — cannot both create the
       winning window and raise the bar it has to clear. */
    const dur = 30;
    const spike = bestMotionWindow(strip(dur, 2, t => (t > 14 && t < 16 ? 400 : 10)), dur, 6);
    assert(spike, 'a genuine outlier still wins its window');
    const median = spike.median;
    assertClose(median, 10, 1e-9, 'the median is unmoved by the spike');
});

group('Demos — the shipped clip is what the catalog says it is');

test('the demo catalog is well formed and its ids are unique', () => {
    assert(DEMOS.length >= 2, 'a synthetic demo and a filmed one');
    assertEqual(new Set(DEMOS.map(d => d.id)).size, DEMOS.length, 'ids must be unique');
    for (const d of DEMOS) {
        assert(d.label && d.menuLabel && d.summary, `${d.id} must describe itself in the picker`);
        assert(d.kind === 'synthetic' || d.kind === 'video', `${d.id} has an unknown kind`);
    }
});

test('the filmed demo declares the capture context the video actually has', () => {
    /* The demo's honesty rests on this. Its note tells the visitor the clip is
       848x480 with a quarter turn at 30 fps; if somebody swaps the file for a
       different recording, that note becomes a confident lie and nothing else
       in the app would notice. So it is read back from the shipped bytes. */
    const d = DEMO_BY_ID.treadmill;
    const buf = readFileSync(new URL('../demo/treadmill-30fps.mp4', import.meta.url));
    assertEqual(buf.byteLength, d.bytes, 'the declared size must match the shipped file');

    const parsed = parseMp4(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    assert(parsed.ok, 'the app must be able to demux its own demo');
    const t = parsed.track;
    assertEqual(t.width, d.coded.width, 'coded width');
    assertEqual(t.height, d.coded.height, 'coded height');
    assertEqual(t.rotationDeg, d.rotationDeg, 'the quarter turn the note describes');
    assertEqual(t.mirrored, false, 'a mirrored demo would swap left and right');
    assertEqual(displaySize(t).width, d.display.width, 'display width after the turn');
    assertEqual(displaySize(t).height, d.display.height, 'display height after the turn');
    assertClose(measuredFps(t), d.fps, 0.5, 'frame rate measured from the sample timestamps');

    const ticks = t.samples.reduce((a, s) => a + s.duration, 0);
    const durationS = ticks / t.timescale;
    assertClose(durationS, d.durationS, 0.05, 'duration');
    note(`${t.width}x${t.height} +${t.rotationDeg}deg -> ${displaySize(t).width}x${displaySize(t).height}, `
        + `${t.samples.length} samples, ${measuredFps(t)} fps, ${durationS.toFixed(2)} s`);
});

test('the filmed demo asks for a window that exists, and states what it was told', () => {
    const d = DEMO_BY_ID.treadmill;
    assert(d.window.startS >= 0, 'the window starts inside the clip');
    assert(d.window.endS <= d.durationS, `the window must end before the clip does (${d.window.endS} of ${d.durationS})`);
    assert(d.window.endS - d.window.startS >= 3, 'and be long enough for several strides');

    /* Everything in `stated` is unmeasurable from the video and is quoted to
       the visitor as supplied. It must therefore all be present: a missing
       height would silently fall back to whoever is looking at the page. */
    const s = d.stated;
    assertBetween(s.heightM, 1.2, 2.2, 'a standing height that sets the scale');
    assertBetween(s.massKg, 30, 200, 'a body mass');
    assertEqual(s.surface, 'treadmill', 'the clip is a treadmill clip');
    assert(s.speedMs > 0, 'a belt speed, which cannot be measured when the runner does not cross the frame');

    /* Cross-check the stated speed against the clip's own cadence. A step
       length far outside what a body can do would mean the speed is wrong, and
       every distance in the demo with it. Measured cadence is 180-185 steps
       per minute across every window tried. */
    const stepLengthM = s.speedMs / (182 / 60);
    assertBetween(stepLengthM / s.heightM, 0.4, 0.85,
        `stated speed ${s.speedMs} m/s implies a step of ${(stepLengthM / s.heightM * 100).toFixed(0)}% of standing height`);
    note(`${s.speedMs} m/s at 182 steps/min = ${stepLengthM.toFixed(2)} m per step, `
        + `${(stepLengthM / s.heightM * 100).toFixed(0)}% of standing height`);
});

group('Golden values');

test('a fixed synthetic clip produces the committed numbers', () => {
    /* Two assertions per quantity, and they check different things.

       Against GOLDEN: pins the engine. If one of these moves, the engine
       changed. That is allowed — but it has to be recorded in DECISIONS.md
       with a reason, not quietly re-baselined until the suite goes green.

       Against TRUTH: pins the engine to reality. A golden file alone will
       happily preserve a bug forever, because it only ever asks whether today
       matches yesterday. */
    const g = synthGait({
        seed: 20260831, fps: 240, durationS: 6, heightM: 1.78, speedMs: 3.2,
        cadenceSpm: 172, dutyFactor: 0.33, strikeAngleDeg: 11, trunkLeanDeg: 6,
        vertOscM: 0.082, asymmetry: 0.04
    });
    const r = runPipeline(g.series, { heightM: 1.78, surface: 'treadmill', speedMs: 3.2 });
    assert(r.ok, r.message);

    const got = {
        cadence: r.metrics.cadence.combined.value,
        gctL: r.metrics.gct.sides.L.value,
        gctR: r.metrics.gct.sides.R.value,
        dutyL: r.metrics.dutyFactor.sides.L.value,
        stepLengthL: r.metrics.stepLength.sides.L.value,
        verticalOscillation: r.metrics.verticalOscillation.combined.value,
        trunkLean: r.metrics.trunkLean.combined.value,
        footStrikeAngleL: r.metrics.footStrikeAngle.sides.L.value,
        overstrideL: r.metrics.overstride.sides.L.value
    };

    /* engine golden — tight */
    const golden = {
        cadence: 171.95, gctL: 217.83, gctR: 228.98, dutyL: 0.3120,
        stepLengthL: 1.1163, verticalOscillation: 8.596, trunkLean: 6.000,
        footStrikeAngleL: 10.851, overstrideL: 11.197
    };
    const goldenTol = {
        cadence: 0.05, gctL: 0.5, gctR: 0.5, dutyL: 0.001, stepLengthL: 0.002,
        verticalOscillation: 0.02, trunkLean: 0.02, footStrikeAngleL: 0.05, overstrideL: 0.05
    };
    for (const k of Object.keys(golden)) assertClose(got[k], golden[k], goldenTol[k], `golden ${k}`);

    /* physical truth — looser, because this is where real error lives */
    const truth = {
        cadence: g.truth.cadenceSpm,
        gctL: g.truth.gctMs.L, gctR: g.truth.gctMs.R,
        dutyL: g.truth.dutyFactor.L,
        stepLengthL: g.truth.stepLengthM,
        verticalOscillation: g.truth.vertOscStrideM * 100,
        trunkLean: g.truth.trunkLeanDeg,
        footStrikeAngleL: g.truth.strikeAngleDeg,
        overstrideL: g.truth.overstrideFracHeight
    };
    const truthTol = {
        cadence: 1.5, gctL: 12, gctR: 12, dutyL: 0.02, stepLengthL: 0.02,
        verticalOscillation: 0.4, trunkLean: 0.5, footStrikeAngleL: 1.5, overstrideL: 2.0
    };
    for (const k of Object.keys(truth)) assertClose(got[k], truth[k], truthTol[k], `truth ${k}`);

    note(Object.keys(got).map(k => `${k}=${got[k].toFixed(3)}`).join('  '));
});

test('the engine reports its own version and settings with every result', () => {
    assertEqual(GTR.engine.version, ENGINE_VERSION);
    assertEqual(GTR.engine.filterCutoffHz, 12);
    assertEqual(GTR.engine.stage2, 'not-shipped', 'no learned model ships in this build, and the result says so');
    assert(GTR.capture.measuredFps > 0, 'the measured frame rate is recorded, not the declared one');
});

test('the stage-2 hook accepts a model when one is supplied', () => {
    /* No model ships, but the fusion path must be real and exercised, or it
       will not work the day one is trained. */
    const g = synthGait({ fps: 240, durationS: 5 });
    const stage2 = {
        strikes: g.truth.strikes.map(s => ({ t: s.t, side: s.side })),
        toeoffs: g.truth.toeoffs.map(s => ({ t: s.t, side: s.side }))
    };
    const r = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0, stage2 });
    assert(r.ok, r.message);
    assertEqual(r.engine.stage2, 'present');
    const withModel = r.metrics.gct.sides.L.value;
    const without = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 }).metrics.gct.sides.L.value;
    assertClose(withModel, g.truth.gctMs.L, 10, 'a perfect stage-2 model must not make the answer worse');
    note(`geometry only ${without.toFixed(1)} ms, with a perfect stage-2 voter ${withModel.toFixed(1)} ms, truth ${g.truth.gctMs.L.toFixed(1)} ms`);
});

/* ============================================================
   v1.1 — the rigid-body model, segmental energetics, the
   efficiency report, and strike detection under noise.
   ============================================================ */

group('Rigid-body model — fit and accuracy (v1.1)');

const rmsBetween = (a, b, skip = 60) => {
    let s = 0, n = 0;
    for (let i = skip; i < a.length - skip; i++) {
        if (Number.isFinite(a[i]) && Number.isFinite(b[i])) { s += (a[i] - b[i]) ** 2; n++; }
    }
    return Math.sqrt(s / n);
};

test('a clean rigid runner is explained almost exactly, with its own segment lengths', () => {
    const g = synthGait({ fps: 120, seed: 7, rigidLegs: true });
    const c = condition(g.series, { fps: 120 });
    const m = fitKinematicModel(c, { view: 'sagittal' });
    assert(m.available, m.reason);
    assertEqual(m.fit.dof, 14, 'fourteen degrees of freedom');
    assert(m.fit.residualPct < 0.1, `clean residual ${m.fit.residualPct.toFixed(3)}% of leg length`);
    const pxPerM = (g.params.fillFrac * g.params.imageH) / g.params.heightM;
    assertClose(m.geom.lengths.thighL / pxPerM, 0.245 * g.params.heightM, 0.005, 'thigh length recovered');
    assertClose(m.geom.lengths.shankL / pxPerM, 0.246 * g.params.heightM, 0.005, 'shank length recovered');
    note(`residual ${m.fit.residualPct.toFixed(3)}%, ${m.fit.meanIterations.toFixed(1)} Gauss-Newton iterations per frame`);
});

test('under landmark noise the model beats three-landmark angles', () => {
    const clean = condition(synthGait({ fps: 120, seed: 7, rigidLegs: true }).series, { fps: 120 });
    const noisy = condition(synthGait({ fps: 120, seed: 7, rigidLegs: true, noiseFrac: 0.02 }).series, { fps: 120 });
    const m = fitKinematicModel(noisy, { view: 'sagittal' });
    const truthKnee = kneeFlexionSeries(clean, 'L'), directKnee = kneeFlexionSeries(noisy, 'L');
    const truthElbow = elbowAngleSeries(clean, 'L'), directElbow = elbowAngleSeries(noisy, 'L');
    const modelElbow = m.angles.L.elbowFlex.map(v => 180 - v);
    const k = [rmsBetween(directKnee, truthKnee), rmsBetween(m.angles.L.kneeFlex, truthKnee)];
    const e = [rmsBetween(directElbow, truthElbow), rmsBetween(modelElbow, truthElbow)];
    assert(k[1] < 0.85 * k[0], `knee: model ${k[1].toFixed(2)} deg must beat direct ${k[0].toFixed(2)} deg by 15%`);
    assert(e[1] < 0.75 * e[0], `elbow: model ${e[1].toFixed(2)} deg must beat direct ${e[0].toFixed(2)} deg by 25%`);
    note(`RMS error at 2% noise — knee ${k[0].toFixed(2)} -> ${k[1].toFixed(2)} deg, elbow ${e[0].toFixed(2)} -> ${e[1].toFixed(2)} deg`);
});

test('the model is planar and says so on a frontal clip', () => {
    const g = synthGait({ fps: 120, view: 'frontal' });
    const r = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0, view: 'frontal' });
    assert(r.ok, r.message);
    assertEqual(r.model.available, false, 'no model on a frontal view');
    assertEqual(r.metrics.thighAngleContact.confidence, 'unavailable');
    assertEqual(r.efficiency.available, false);
});

test('MIRROR INVARIANCE holds for the model-based measurements', () => {
    const opts = { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 };
    const a = runPipeline(synthGait({ fps: 240, seed: 11, physical: true }).series, opts);
    const b = runPipeline(synthGait({ fps: 240, seed: 11, physical: true, direction: -1 }).series, opts);
    /* compared as the mean of both sides: the generator offsets each hip a few
       millimeters along the line of travel, so mirroring the clip legitimately
       exchanges which leg carries that offset (the direct angles show the same
       exchange) */
    const both = (r, id) => (r.metrics[id].sides.L.value + r.metrics[id].sides.R.value) / 2;
    for (const id of ['thighAngleContact', 'peakKneeFlexionSwing', 'ankleAngleContact']) {
        assertClose(both(b, id), both(a, id), 0.5, `${id} mirrored`);
    }
    assertClose(b.metrics.internalWork.combined.value, a.metrics.internalWork.combined.value, 0.03, 'internal work mirrored');
});

test('the angle wrap is arithmetic: a huge input cannot hang the fit', () => {
    const n = 4;
    const c = { trunk: new Float64Array(n).fill(1e12), head: new Float64Array(n) };
    const r = { trunk: new Float64Array(n) };
    for (const s of ['L', 'R']) for (const k of ['thigh', 'shank', 'foot', 'upperArm', 'forearm']) { c[k + s] = new Float64Array(n).fill(1e15); r[k + s] = new Float64Array(n); }
    const t0 = Date.now();
    const a = modelJointAngles(c, r, n);
    assert(Date.now() - t0 < 200, 'returned promptly');
    assert(a.L.hipFlex.every(v => Number.isFinite(v) && Math.abs(v) <= 180), 'wrapped into range');
});

group('Segmental energetics — against a runner whose physics is known (v1.1)');

const PHYS = synthGait({ fps: 240, seed: 3, physical: true });
const PHYS_R = runPipeline(PHYS.series, { heightM: 1.75, surface: 'treadmill', speedMs: PHYS.params.speedMs, massKg: 70 });

test('the physical runner obeys the dynamics it was built with', () => {
    const tr = PHYS.truth.physical;
    assert(tr, 'physical truth present');
    const ts = 60 / PHYS.params.cadenceSpm, tc = PHYS.params.dutyFactor * 2 * ts, tf = ts - tc;
    assertClose(tr.comExcursionM, tr.stanceDropM + 9.80665 * tf * tf / 8, 1e-4, 'excursion = stance drop + ballistic flight');
    assertBetween(tr.stanceDropM, 0.04, 0.08, 'stance drop is the spring-mass prediction');
    note(`stance drop ${(tr.stanceDropM * 100).toFixed(2)} cm, excursion ${(tr.comExcursionM * 100).toFixed(2)} cm, vertical work ${tr.externalWorkVerticalJkgm.toFixed(3)}, forward ${tr.externalWorkForwardJkgm.toFixed(3)} J/kg/m`);
});

test('external work, vertical and forward, is recovered from the video', () => {
    const tr = PHYS.truth.physical;
    const v = PHYS_R.metrics.externalWorkVertical.combined.value;
    const f = PHYS_R.metrics.externalWorkForward.combined.value;
    assertClose(v, tr.externalWorkVerticalJkgm, 0.05 * tr.externalWorkVerticalJkgm, 'vertical within 5%');
    assertClose(f, tr.externalWorkForwardJkgm, 0.15 * tr.externalWorkForwardJkgm, 'forward within 15%');
    note(`vertical ${v.toFixed(3)} vs ${tr.externalWorkVerticalJkgm.toFixed(3)}, forward ${f.toFixed(3)} vs ${tr.externalWorkForwardJkgm.toFixed(3)} J/kg/m`);
});

test('the stance drop is measured, and agrees with the spring-mass model', () => {
    const tr = PHYS.truth.physical;
    const d = PHYS_R.metrics.stanceComDrop.combined.value;
    assertClose(d, tr.stanceDropM * 100, 0.1 * tr.stanceDropM * 100, 'stance drop within 10%');
    assertEqual(PHYS_R.efficiency.springCheck.verdict, 'good');
});

test('braking is recovered as the speed the runner was built to lose', () => {
    const b = PHYS_R.metrics.brakingLoss.sides.L.value;
    assertClose(b, PHYS.truth.physical.brakingMs, 0.05, 'braking within 0.05 m/s');
});

test('arms locked to the opposite thigh read as in phase', () => {
    for (const s of ['L', 'R']) assertClose(PHYS_R.metrics.armLegPhase.sides[s].value, 0, 10, `arm-leg phase ${s}`);
});

test('the assumed trunk radius of gyration cannot matter', () => {
    const share = PHYS_R.efficiency.work.trunkRotationShare;
    assert(share < 0.01, `trunk rotation is ${(share * 100).toFixed(3)}% of internal work`);
});

test("internal work does not depend on the reference frame (König's theorem)", () => {
    const m = PHYS_R._internal.model;
    const c = PHYS_R._internal.cond;
    const mpp = PHYS_R.scale.mPerPxMedian;
    const a = energyCurves(m, c, mpp, { groundVxMs: 0 });
    const b = energyCurves(m, c, mpp, { groundVxMs: 7 });
    const wa = workOver(a, 300, 470), wb = workOver(b, 300, 470);
    assertClose(wb.internal.total, wa.internal.total, 1e-9, 'internal work unchanged by a frame shift');
    assert(wb.forward > wa.forward, 'forward external work does change with the frame');
});

test("Minetti's equation reproduces a hand-computed value", () => {
    /* q = 0.10, SF 1.4 Hz, v 3.3 m/s, d 0.36: 0.1 * 1.4 * 3.3 * (1 + (0.36/0.64)^2) */
    assertClose(minettiInternalWork(1.4, 3.3, 0.36), 0.1 * 1.4 * 3.3 * (1 + (0.36 / 0.64) ** 2), 1e-12);
    assert(!Number.isFinite(minettiInternalWork(1.4, 3.3, 1.2)), 'a duty factor above one is refused');
});

test('work per meter needs a distance, and says so', () => {
    const g = synthGait({ fps: 240, seed: 3, physical: true });
    const r = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill' });
    assertEqual(r.metrics.internalWork.confidence, 'unavailable');
    assert(/speed/.test(r.metrics.internalWork.combined.note || ''), 'the note names the missing speed');
    assertEqual(r.metrics.footSpeedContact.confidence, 'unavailable', 'no ground frame on a treadmill without its speed');
});

test('work terms never claim more than medium confidence', () => {
    for (const id of ['internalWork', 'externalWorkVertical', 'externalWorkForward', 'totalMechanicalWork', 'mechanicalPower']) {
        assert(!atLeastConf(PHYS_R.metrics[id].confidence, 'high'), `${id} is ${PHYS_R.metrics[id].confidence}`);
    }
});

group('Efficiency report — the sweep and the levers (v1.1)');

test('the cadence sweep trades bounce against limb work and has an interior minimum', () => {
    const sw = cadenceSweep({ speedMs: 3.3, contactS: 0.23, userSpm: 170 });
    assert(sw.optimumSpm > sw.points[0].spm && sw.optimumSpm < sw.points[sw.points.length - 1].spm, 'interior minimum');
    assert(sw.points[0].vertical > sw.points[sw.points.length - 1].vertical, 'bounce falls with step rate');
    assert(sw.points[0].internal < sw.points[sw.points.length - 1].internal, 'limb work rises with step rate');
    assert(sw.flatBand[0] <= sw.optimumSpm && sw.flatBand[1] >= sw.optimumSpm, 'the flat band contains the minimum');
    assertBetween(sw.optimumSpm, 160, 195, 'a plausible optimum at 3.3 m/s');
    note(`3.3 m/s, 230 ms contact: minimum ${sw.optimumSpm} spm, within 1% from ${sw.flatBand[0]} to ${sw.flatBand[1]}`);
});

test('a calibrated sweep passes through the bounce the clip measured', () => {
    const sw = PHYS_R.efficiency.sweep;
    assert(sw && sw.calibrated.vertical, 'calibrated to the measured bounce');
    const measured = PHYS_R.metrics.comVerticalOscillation.combined.value;
    assertClose(sw.user.excursionCm, measured, 0.01, 'the curve passes through the runner');
});

test('levers are ranked by evidence first', () => {
    const rank = { moderate: 3, small: 2, trivial: 1, untested: 0 };
    const L = PHYS_R.efficiency.levers;
    assert(L.length >= 3, 'several levers');
    for (let i = 1; i < L.length; i++) {
        assert(rank[L[i - 1].evidence.strength] >= rank[L[i].evidence.strength], `${L[i - 1].id} before ${L[i].id}`);
    }
});

test('a modeled effect can price a finding but never make one fire', () => {
    const without = recommend(PHYS_R.metrics, { speedMs: 3.0 });
    const withEff = recommend(PHYS_R.metrics, { speedMs: 3.0, efficiency: PHYS_R.efficiency });
    assertEqual(withEff.findings.map(f => f.id).join(), without.findings.map(f => f.id).join(), 'same findings either way');
});

group('Strike detection under landmark noise (v1.1)');

test('residual analysis measures the noise that is left after filtering', () => {
    const clean = condition(synthGait({ fps: 120, seed: 5 }).series, { fps: 120 });
    const noisy = condition(synthGait({ fps: 120, seed: 5, noiseFrac: 0.01 }).series, { fps: 120 });
    assert(clean.kp.heelL.noisePx < 0.05, `clean ${clean.kp.heelL.noisePx.toFixed(3)} px`);
    assertBetween(noisy.kp.heelL.noisePx, 0.6, 1.8, 'about 2.5 px raw x sqrt(24/120)');
});

test('contact time survives 1% landmark noise, every strike pattern', () => {
    let sum = 0, n = 0, worst = 0;
    for (const strike of [12, 2, -6]) for (const physical of [false, true]) {
        const g = synthGait({ fps: 120, seed: 2, noiseFrac: 0.01, durationS: 8, strikeAngleDeg: strike, physical });
        const r = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
        for (const s of ['L', 'R']) {
            const e = Math.abs(r.metrics.gct.sides[s].value - g.truth.gctMs[s]);
            sum += e; n++; worst = Math.max(worst, e);
        }
    }
    assert(sum / n < 15, `mean absolute contact-time error ${(sum / n).toFixed(1)} ms`);
    assert(worst < 40, `worst ${worst.toFixed(0)} ms`);
    note(`1% noise, 120 fps: contact time MAE ${(sum / n).toFixed(1)} ms, worst ${worst.toFixed(0)} ms (the v1.0 detector: ~28 ms MAE)`);
});

test('a heel that lands after the toe does not outvote the toe', () => {
    const g = synthGait({ fps: 240, seed: 1, physical: true, strikeAngleDeg: -6, durationS: 8 });
    const r = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    for (const s of ['L', 'R']) assertClose(r.metrics.gct.sides[s].value, g.truth.gctMs[s], 25, `forefoot contact ${s}`);
});

test('REGRESSION: a strike extrapolated past the last frame cannot hang the vote', () => {
    /* seed 14 of the demo configuration put one candidate past the end of the
       clip; its time was NaN, it never joined its own cluster, and the vote
       looped forever with the browser tab frozen */
    const g = synthGait({ heightM: 1.75, fps: 240, durationS: 6, seed: 14, noiseFrac: 0.008, dropout: 0.01, asymmetry: 0.05, physical: true });
    const t0 = Date.now();
    const r = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill', speedMs: 3.0 });
    assert(r.ok, r.message);
    assert(Date.now() - t0 < 5000, 'finished');
});

group('Temporal trajectory model');
test('local cubic preserves polynomial motion and leaves occlusions missing', () => {
    const t = Float64Array.from({ length: 240 }, (_, i) => i / 240);
    const y = t.map(x => 3 + 2 * x - 4 * x * x + x ** 3);
    const smoothed = smoothTrajectory(y, t);
    assert(smoothed.changed > 0);
    for (let i = 0; i < y.length; i++) assertClose(smoothed.values[i], y[i], 1e-9);
    for (let i = 90; i < 110; i++) y[i] = NaN;
    const missing = smoothTrajectory(y, t).values;
    for (let i = 90; i < 110; i++) assert(Number.isNaN(missing[i]));
    assertClose(missing[89], y[89], 1e-9);
    assertClose(missing[110], y[110], 1e-9);
});
test('centered trajectory model preserves phase and reduces noisy motion error', () => {
    const t = Float64Array.from({ length: 480 }, (_, i) => i / 240);
    const truth = t.map(x => Math.sin(2 * Math.PI * 3 * x));
    const noisy = truth.map((v, i) => v + 0.1 * Math.sin(i * 1.7));
    const smoothed = smoothTrajectory(noisy, t).values;
    assert(rmsBetween(smoothed, truth) < 0.3 * rmsBetween(noisy, truth));
    let best = Infinity, lag = null;
    for (let shift = -3; shift <= 3; shift++) {
        let error = 0;
        for (let i = 30; i < 450; i++) error += (smoothed[i] - truth[i + shift]) ** 2;
        if (error < best) { best = error; lag = shift; }
    }
    assertEqual(lag, 0);
});
test('adaptive IK preserves clean fits and improves a noisy held-out runner', () => {
    const options = { fps: 120, durationS: 4, seed: 23, rigidLegs: true };
    const clean = condition(synthGait(options).series, { fps: 120 });
    const c = fitKinematicModel(clean);
    assertEqual(c.temporal.method, 'framewise');
    const noisy = condition(synthGait({ ...options, noiseFrac: 0.04 }).series, { fps: 120 });
    const baseline = fitKinematicModel(noisy, { temporal: false });
    const candidate = fitKinematicModel(noisy);
    assertEqual(candidate.temporal.method, 'robust-local-cubic');
    assert(candidate.temporal.changed > 0);
    const truth = kneeFlexionSeries(clean, 'L');
    const before = rmsBetween(baseline.angles.L.kneeFlex, truth, 30);
    const after = rmsBetween(candidate.angles.L.kneeFlex, truth, 30);
    assert(after < before, `knee error ${before} -> ${after}`);
    // Forward reconstruction, not independent point smoothing: rigid lengths.
    const tr = candidate.tracks;
    for (let f = 30; f < noisy.n - 30; f += 10) {
        assertClose(Math.hypot(tr.kneeL.x[f] - tr.ankleL.x[f], tr.kneeL.y[f] - tr.ankleL.y[f]),
            candidate.geom.lengths.shankL, 1e-6);
    }
    note(`held-out knee RMS ${before.toFixed(2)} -> ${after.toFixed(2)} deg`);
});

test('temporal IK keeps long missing segments unavailable', () => {
    const cond = condition(synthGait({ fps: 120, durationS: 4, seed: 31, rigidLegs: true, noiseFrac: 0.02 }).series, { fps: 120 });
    for (let f = 100; f < 130; f++) {
        cond.kp.ankleL.x[f] = NaN;
        cond.kp.ankleL.y[f] = NaN;
    }
    const model = fitKinematicModel(cond, { temporal: true });
    assert(model.available);
    for (let f = 100; f < 130; f++) {
        assertEqual(model.held.shankL[f], 1);
        assert(Number.isNaN(model.coord.shankL[f]));
        assert(Number.isNaN(model.angles.L.kneeFlex[f]));
    }
    assert(Number.isFinite(model.angles.L.kneeFlex[140]));
});

group('Playback movement scores');
test('completed cycles only, bounded scores and deterministic backward seeking', () => {
    assert(GTR.movementSamples.length > 0);
    assertEqual(movementAt(GTR, 0).stride, null);
    const t = GTR.movementSamples[GTR.movementSamples.length - 1].end;
    const a = movementAt(GTR, t);
    assert(a.cycles > 1);
    assert(a.stride != null);
    assertBetween(a.stride, 0, 1);
    assertBetween(a.cadence, 0, 1);
    assertClose(a.spm, GT.params.cadenceSpm, 3);
    movementAt(GTR, 0);
    assertEqual(JSON.stringify(movementAt(GTR, t)), JSON.stringify(a));
});
test('movement scores suppress missing confidence and missing pace', () => {
    const t = GTR.movementSamples[GTR.movementSamples.length - 1].end;
    const r = { ...GTR, metrics: {} };
    assertEqual(movementAt(r, t).stride, null);
    assertEqual(movementAt(r, t).cadence, null);
    assertEqual(movementAt({ ...GTR, capture: { ...GTR.capture, speedMs: null } }, t).cadence, null);
    assertEqual(movementAt({ ...GTR, movementSamples: [] }, t).stride, null);
});
test('future cycles and isolated outliers cannot change the current cadence', () => {
    const t = GTR.movementSamples[GTR.movementSamples.length - 1].end;
    const base = movementAt(GTR, t);
    const future = { side: 'L', start: t, end: t + 1, values: { strideTime: 10 } };
    assertEqual(movementAt({ ...GTR, movementSamples: [...GTR.movementSamples, future] }, t).spm, base.spm);
    const altered = GTR.movementSamples.map(s => ({ ...s, values: { ...s.values } }));
    altered[altered.length - 1].values.strideTime = 10;
    assertClose(movementAt({ ...GTR, movementSamples: altered }, t).spm, base.spm, 2);
});
test('sustained movement changes update scores; one-sided evidence is withheld', () => {
    const t = GTR.movementSamples[GTR.movementSamples.length - 1].end;
    const base = movementAt(GTR, t);
    const samples = GTR.movementSamples.map(s => ({ ...s, values: { ...s.values, strideTime: s.values.strideTime * 1.2 } }));
    const changed = movementAt({ ...GTR, movementSamples: samples }, t);
    assertClose(changed.spm, base.spm / 1.2, 0.01);
    assert(changed.cadence !== base.cadence);
    const oneSide = movementAt({ ...GTR, movementSamples: samples.filter(s => s.side === 'L') }, t);
    assertEqual(oneSide.stride, null);
    assertEqual(oneSide.cadence, null);
});
group('MP4 hostile-input audit');
test('cached movement timeline matches direct evaluation through window expiry and backward seeking', () => {
    const timeline = movementTimeline(GTR);
    for (const point of timeline) for (const offset of [0, 0.0001, -0.0001]) {
        const time = point.time + offset;
        const cached = timeline[timelineIndex(timeline, time)];
        const direct = movementAt(GTR, time);
        for (const key of ['stride', 'cadence', 'spm', 'cycles']) assertEqual(cached[key], direct[key], `${key} at ${time}`);
    }
});
test('truncated boxes and random bytes return a controlled parser result', () => {
    const valid = buildMp4({ matrix: M.none });
    for (let size = 0; size < valid.byteLength; size += 7) {
        const result = parseMp4(valid.slice(0, size));
        assertEqual(result.ok, false);
    }
    let state = 8723;
    for (let i = 0; i < 250; i++) {
        const bytes = new Uint8Array(8 + i % 128);
        for (let j = 0; j < bytes.length; j++) { state = (1664525 * state + 1013904223) >>> 0; bytes[j] = state >>> 24; }
        assertEqual(parseMp4(bytes.buffer).ok, false);
    }
});
test('oversized sample counts, invalid byte ranges and decode runs are rejected', () => {
    for (const [type, field, value] of [['stsz', 8, 0xffffffff], ['stco', 8, 0xffffffff],
        ['stts', 12, 0], ['stsc', 8, 0], ['stco', 8, 0]]) {
        const bytes = new Uint8Array(buildMp4({ matrix: M.none }));
        const text = new TextDecoder('latin1').decode(bytes);
        const start = text.indexOf(type) + 4;
        new DataView(bytes.buffer).setUint32(start + field, value);
        assertEqual(parseMp4(bytes.buffer).ok, false, `${type} invalid field`);
    }
});
robustnessTests();
playbackTests();
treadmillTests();
poseReliabilityTests();
captureTests();
await lookerTests();
summary();
