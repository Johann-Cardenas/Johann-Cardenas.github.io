/* Feet behind a treadmill's post, and contact times at 30 frames a second. */
import { readFileSync } from 'node:fs';
import { group, test, assert, assertClose, assertEqual, note } from './harness.mjs';
import { synthGait } from '../src/synth/gait.js';
import { CANONICAL, median } from '../src/engine/types.js';
import { condition } from '../src/engine/signal/condition.js';
import { runPipeline } from '../src/engine/analyze.js';
import { WITHOUT_LANDINGS } from '../src/engine/metrics/compute.js';
import { pooledContacts, shapeMs } from '../src/engine/events/pooled.js';
import { followLegs, findRhythm, FOLLOW, PREDICTED } from '../src/engine/pose/follow.js';
import { fuseLooks } from '../src/engine/pose/fuse.js';
import { createWitness } from '../src/engine/pose/witness.js';
import { displayPose, ESTIMATE_VIS } from '../src/ui/display.js';

const K = CANONICAL.length, TURN = 2 * Math.PI, at = name => CANONICAL.indexOf(name);
const FEET = ['ankle', 'heel', 'toe', 'footOuter'];

/** The filmed demo as the pose model saw it and follow.js carried it through. */
function filmed(model = '') {
    const f = JSON.parse(readFileSync(new URL(`./fixtures/treadmill-side-pose${model}.json`, import.meta.url), 'utf8'));
    const bytes = (text) => { const b = Buffer.from(text, 'base64'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
    const vis = new Uint8Array(bytes(f.vis));
    return { names: CANONICAL, n: f.n, width: f.width, height: f.height, fps: null, t: Float64Array.from({ length: f.n }, (_, i) => i * f.step),
        xy: Float64Array.from(new Int16Array(bytes(f.xy)), v => v / 16384), vis: Float64Array.from(vis, v => v / 200), guessed: new Uint8Array(bytes(f.guessed)) };
}

const part = (s, a, n) => ({ ...s, n, t: s.t.slice(a, a + n), xy: s.xy.slice(a * K * 2, (a + n) * K * 2), vis: s.vis.slice(a * K, (a + n) * K), guessed: s.guessed.slice(a * K, (a + n) * K) });

/** Two looks at a runner whose feet pass behind a post: there the model puts them somewhere, unsurely. */
function behindPost({ seed = 1, from = 0.06, wide = 0.05 } = {}) {
    const { series } = synthGait({ fps: 31.58, durationS: 11, cadenceSpm: 176, strikeAngleDeg: 8, speedMs: 3.5, noiseFrac: 0.004, seed, rigidLegs: true });
    let a = seed * 7919;
    const u = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296 - 0.5; };
    const { n, width: W } = series, hidden = [];
    const looks = [0, 1].map(() => ({ xy: Float64Array.from(series.xy), vis: Float64Array.from(series.vis, v => Math.min(v, 0.95)), shown: null }));
    const hip = median(Array.from({ length: n }, (_, f) => series.xy[(f * K + at('hipL')) * 2]));
    const reach = Math.max(...Array.from({ length: n }, (_, f) => Math.abs(series.xy[(f * K + at('ankleL')) * 2] - hip)));
    for (let f = 0; f < n; f++) for (const s of ['L', 'R']) {
        const x = (series.xy[(f * K + at('ankle' + s)) * 2] - hip) / reach;
        if (!(x > from + 0.35 && x < from + 0.35 + 4 * wide)) continue;
        hidden.push({ f, s });
        for (const look of looks) for (const m of FEET) {
            const i = f * K + at(m + s);
            if (at(m + s) < 0) continue;
            look.vis[i] = 0.25; look.xy[i * 2] += 90 * u() / W; look.xy[i * 2 + 1] += 90 * u() / series.height;
        }
    }
    return { series, looks, hidden };
}

export function hiddenFeetTests() {
    group('Contact times below 60 fps, from all strides together');
    const fit = (o) => {
        const g = synthGait({ durationS: 12, speedMs: 3.5, noiseFrac: 0.008, physical: true, ...o });
        const c = condition(g.series, { fps: o.fps, mirror: false });
        return { g, c, p: pooledContacts(c, { legPx: 255 }) };
    };
    /* what the fit says about a moment, against when it was, ms */
    const misses = ({ g, c, p }, o) => ['L', 'R'].flatMap(s => ['strike', 'toeoff'].map(what => {
        const duty = o.dutyFactor * (1 + (s === 'R' ? 1 : -1) * (o.asymmetry || 0));
        const d = g.truth.strikes.filter(q => q.side === s && q.t > 1 && q.t < 11).map(q => {
            const t = q.t + (what === 'strike' ? 0 : duty * 120 / o.cadenceSpm);
            let i = 0; while (c.t[i + 1] < t) i++;
            const phase = p.phase[i] + (t - c.t[i]) / (c.t[i + 1] - c.t[i]) * (p.phase[i + 1] - p.phase[i]);
            const turn = ((p[s][what] - phase) % TURN + 1.5 * TURN) % TURN - TURN / 2;
            return turn / TURN / p.hz * 1000;
        });
        return { what, ms: median(d), said: 1.96 * Math.hypot(p[s][what + 'Ms'], shapeMs('heavy')[what]) };
    }));
    test('landing and leaving are found to a few ms on runners whose contacts are known', () => {
        const all = [];
        for (const o of [{ fps: 30, cadenceSpm: 158.7, dutyFactor: 0.34, strikeAngleDeg: 12, seed: 1 }, { fps: 31.58, cadenceSpm: 186.7, dutyFactor: 0.26, strikeAngleDeg: -6, seed: 2 },
            { fps: 48, cadenceSpm: 172.7, dutyFactor: 0.3, strikeAngleDeg: 12, seed: 3 }, { fps: 31.58, cadenceSpm: 165.7, dutyFactor: 0.3, asymmetry: 0.08, seed: 4 }]) {
            const r = fit(o);
            assert(r.p, `no answer at ${o.fps} fps, ${o.cadenceSpm} spm`);
            for (const m of misses(r, o)) { all.push(Math.abs(m.ms)); assert(Math.abs(m.ms) < m.said, `${m.what} ${m.ms.toFixed(1)} ms off, said ${m.said.toFixed(0)}`); }
        }
        assert(Math.max(...all) < 12, `worst ${Math.max(...all).toFixed(1)} ms`);
        note(`median miss ${median(all).toFixed(1)} ms, worst ${Math.max(...all).toFixed(1)} ms`);
    });
    test('a few strides, or a rhythm in step with the camera, get no answer', () => {
        assertEqual(fit({ fps: 30, durationS: 5, cadenceSpm: 170, dutyFactor: 0.3 }).p, null);
        /* 180 steps a minute at 30 fps: the same twenty pictures of every stride */
        assertEqual(fit({ fps: 30, cadenceSpm: 180, dutyFactor: 0.3, noiseFrac: 0 }).p, null);
    });
    test('a side view at 32 fps gets contact time, at an angle it does not', () => {
        const g = synthGait({ fps: 31.58, durationS: 11, cadenceSpm: 176, speedMs: 3.5, noiseFrac: 0.006, seed: 5, physical: true });
        const r = runPipeline(g.series, { heightM: 1.75, surface: 'treadmill' });
        assertEqual(r.capture.timing, 'pooled');
        assertEqual(r.metrics.strideTimeVariability.sides.L.value, null, 'one average stride says nothing about variation');
        assertEqual(r.metrics.gct.sides.L.confidence, 'low', 'an average with a wide interval is not scored');
        /* the belt, read off the standing foot */
        assert(r.capture.speedEstimated, 'an estimated speed must say so');
        /* this runner's foot turns about the ankle, so its toe rides faster than the belt */
        const toe = [], c = at('toeL'), still = synthGait({ ...g.params, fps: 240, noiseFrac: 0 }), k = still.series, px = g.params.fillFrac * g.params.imageH / 1.75;
        for (const q of still.truth.strikes) if (q.side === 'L' && q.t > 1 && q.t < 10) for (const u of [0.03, 0.07, 0.11, 0.15, 0.19]) {
            const f = Math.round((q.t + u) * 240); toe.push(Math.abs(k.xy[((f + 2) * K + c) * 2] - k.xy[((f - 2) * K + c) * 2]) * k.width / px / (k.t[f + 2] - k.t[f - 2])); }
        assertClose(r.capture.speedMs, median(toe), 0.08 * median(toe), 'belt speed from the standing foot');
        const s = g.series, wide = { ...s, xy: Float64Array.from(s.xy) };
        for (let f = 0; f < s.n; f++) for (const [a, b] of [['shoulderL', 'shoulderR'], ['hipL', 'hipR']]) { wide.xy[(f * K + at(a)) * 2] -= 0.031; wide.xy[(f * K + at(b)) * 2] += 0.031; }
        const q = runPipeline(wide, { heightM: 1.75, surface: 'treadmill', view: 'sagittal' });
        assertEqual(q.capture.viewAuto, 'oblique');
        assertEqual(q.metrics.gct.sides.L.value, null);
    });

    group('Feet behind a post');
    test('a foot behind a post is carried through, near where it was, and marked', () => {
        for (const seed of [1, 2]) {
            const { series, looks, hidden } = behindPost({ seed });
            assert(hidden.length > 30, `only ${hidden.length} hidden feet`);
            const fused = fuseLooks(looks, series), r = followLegs(looks, { n: series.n, t: series.t, width: series.width, height: series.height, witness: null }, fused);
            assert(r, 'the rhythm was not found');
            const leg = 0.5 * series.height, off = [];
            let marked = 0;
            for (const { f, s } of hidden) {
                if (series.t[f] < 0.6 || series.t[f] > 10.4) continue;
                const i = f * K + at('ankle' + s);
                off.push(Math.hypot((r.xy[2 * i] - series.xy[2 * i]) * series.width, (r.xy[2 * i + 1] - series.xy[2 * i + 1]) * series.height) / leg);
                if (r.guessed[i] & PREDICTED) marked++;
            }
            assert(median(off) < 0.06, `median ${(100 * median(off)).toFixed(1)}% of leg length off`);
            assert(marked > 0.6 * off.length, `only ${marked} of ${off.length} marked as predicted`);
            note(`${off.length} hidden feet, median ${(100 * median(off)).toFixed(1)}% of leg length off, ${marked} marked`);
        }
    });
    test('predicted joints are drawn as estimates', () => {
        const s = filmed(), d = displayPose(s);
        let guessed = 0;
        for (let i = 0; i < s.guessed.length; i++) if (s.guessed[i]) { guessed++; assert(d.vis[i] <= ESTIMATE_VIS || !(s.vis[i] >= 0.5), 'a predicted joint was drawn as seen'); }
        assert(guessed > 200, 'the filmed clip has hidden feet');
    });
    test('a still camera is told from a moving one, in a bright room and in a dark one', () => {
        const W = 160, H = 120, room = (x, y) => 90 + 60 * ((Math.floor(x / 11) + Math.floor(y / 9)) % 2) + 20 * Math.sin(x / 7);
        const film = ({ noise, sway }) => {
            let a = 5; const u = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296 - 0.5; };
            const w = createWitness(W, H, 60);
            for (let f = 0; f < 60; f++) {
                const p = new Uint8ClampedArray(w.width * w.height * 4);
                for (let y = 0; y < w.height; y++) for (let x = 0; x < w.width; x++) { const v = room(x + sway * Math.sin(f / 3), y + sway * Math.cos(f / 5)) + noise * u(); p.set([v, v, v, 255], (y * w.width + x) * 4); }
                w.add(p);
            }
            return w.steady;
        };
        assertEqual(film({ noise: 4, sway: 0 }), true, 'bright room');
        assertEqual(film({ noise: 32, sway: 0 }), true, 'dark, noisy room');
        assertEqual(film({ noise: 4, sway: 9 }), false, 'camera in the hand');
    });

    test('legs that trade names behind a post do not add or lose a step', () => {
        const n = 338, t = Float64Array.from({ length: n }, (_, f) => f * 19 / 600), leg = 180, turns = f => 1.75 * t[f] + 0.011 * t[f] ** 2;   // speeding up
        for (const [from, to] of [[0, 0], [100, 150], [60, 230]]) {
            const tracks = [0, 1].map(k => Array.from({ length: n }, (_, f) => {
                if ((f * 7 + k * 5) % 19 < 5) return null;                       // hidden now and then
                const traded = f >= from && f < to ? 1 - k : k;
                return { p: [0, 0, 0.55 * leg * Math.cos(TURN * turns(f) + traded * Math.PI) + 4 * Math.sin(f * 12.9 + k)], conf: 0.8 };
            }));
            const r = findRhythm(tracks, t, leg, 1.8);
            assert(r, `no rhythm with names traded in frames ${from} to ${to}`);
            assertClose((r.phase[n - 1] - r.phase[0]) / TURN, turns(n - 1), 0.1, `strides, names traded in frames ${from} to ${to}`);
        }
    });

    group('The filmed treadmill clip');
    const options = { heightM: 1.68, massKg: 75, surface: 'treadmill', view: 'auto' };
    /* the smaller pose model, the one phones use, sees less and other things */
    for (const [model, name] of [['', 'the large pose model'], ['-full', 'the one phones use']]) test(`every side measurement comes out, at an honest confidence: ${name}`, () => {
        const r = runPipeline(filmed(model), { ...options, poseModel: model ? 'full' : 'heavy' });
        assert(r.ok, r.message);
        const missing = Object.entries(r.metrics).filter(([, m]) => m.view !== 'frontal' && m.combined?.value == null && m.sides?.L?.value == null && m.sides?.R?.value == null).map(([id]) => id)
            .filter(id => id !== 'strikePattern');
        assertEqual(missing.join(), 'strideTimeVariability');
        assertEqual(r.events.alternation.violations, 0);
        /* contacts read by eye, frame by frame, in 17 landings: 165 and 152 ms */
        for (const [s, ms] of [['L', 165], ['R', 152]]) {
            const m = r.metrics.gct.sides[s];
            assert(Math.abs(m.value - ms) < m.ci95, `${s} contact ${m.value.toFixed(0)} ± ${m.ci95.toFixed(0)} ms, by eye ${ms}`);
            assertEqual(m.confidence, 'low');
        }
        assertClose(r.metrics.cadence.combined.value, 224, 4, 'cadence');
        assertClose(r.capture.speedMs, 6.3, 0.5, 'belt speed');
        assertEqual(r.metrics.footStrikeAngle.sides.L.confidence, 'low', 'the left landing is behind the post');
        note(`contact ${['L', 'R'].map(s => r.metrics.gct.sides[s].value.toFixed(0)).join('/')} ms, belt ${r.capture.speedMs.toFixed(1)} m/s, ${r.metrics.cadence.combined.value.toFixed(0)} spm`);
    });
    test('shorter pieces of it agree with the whole', () => {
        for (const s of [filmed(), filmed('-full')]) for (const [a, n] of [[0, 220], [60, 200], [118, 220]]) {
            const whole = runPipeline(s, options).metrics, r = runPipeline(part(s, a, n), options);
            assert(r.ok && r.capture.timing === 'pooled', `frames ${a} to ${a + n} were not timed`);
            for (const side of ['L', 'R']) assert(Math.abs(r.metrics.gct.sides[side].value - whole.gct.sides[side].value) < r.metrics.gct.sides[side].ci95, `contact ${side} in frames ${a} to ${a + n}`);
        }
    });
    test('with the feet out of sight all along, the rhythm still gives what needs no landing', () => {
        const s = filmed(), seen = runPipeline(s, { ...options, speedMs: 6.2 });
        for (let f = 0; f < s.n; f++) for (const m of ['heel', 'toe', 'footOuter']) for (const side of ['L', 'R']) s.vis[f * K + at(m + side)] = 0;
        const r = runPipeline(s, { ...options, speedMs: 6.2 });
        assert(r.ok, r.message);
        assertEqual(r.capture.timing, 'rhythm');
        assert(r.warnings.some(w => w.code === 'landings-unclear'), 'and says so');
        assertEqual(r.events.strikes.length + r.events.toeoffs.length, 0, 'landings nobody saw are not shown');
        let compared = 0;
        for (const [id, m] of Object.entries(r.metrics)) {
            const value = x => x.combined?.value ?? x.sides?.L?.value ?? null;
            if (!WITHOUT_LANDINGS.has(id)) { assertEqual(value(m), null, `${id} needs a landing`); continue; }
            if (value(m) == null || value(seen.metrics[id]) == null) continue;
            assert(['low'].includes((m.combined ?? m.sides.L).confidence), `${id} is a rough answer`);
            if (['cadence', 'strideTime', 'verticalOscillation', 'trunkLean', 'elbowAngle', 'peakKneeFlexionSwing', 'comVerticalOscillation'].includes(id)) { compared++; assertClose(value(m), value(seen.metrics[id]), 0.08 * Math.abs(value(seen.metrics[id])), id); }
        }
        assert(compared >= 6, `only ${compared} compared`);
    });
    test('mirrored, left and right trade places and nothing else changes', () => {
        const s = filmed(), m = { ...s, xy: Float64Array.from(s.xy), vis: Float64Array.from(s.vis), guessed: Uint8Array.from(s.guessed) };
        for (let f = 0; f < s.n; f++) CANONICAL.forEach((name, c) => {
            const o = /[LR]$/.test(name) ? at(name.slice(0, -1) + (name.endsWith('L') ? 'R' : 'L')) : c, i = f * K + c, j = f * K + o;
            m.xy[i * 2] = 1 - s.xy[j * 2]; m.xy[i * 2 + 1] = s.xy[j * 2 + 1]; m.vis[i] = s.vis[j]; m.guessed[i] = s.guessed[j];
        });
        const a = runPipeline(s, options).metrics, b = runPipeline(m, options).metrics;
        for (const id of ['gct', 'kneeFlexionContact', 'footStrikeAngle', 'stepLength']) assertClose(a[id].sides.L.value, b[id].sides.R.value, 0.02 * Math.abs(a[id].sides.L.value) + 0.02, id);
    });
    test('following is used only where the legs needed it', () => {
        assert(FOLLOW.needed > 0 && FOLLOW.needed < 0.2);
        const { series } = synthGait({ fps: 31.58, durationS: 8, cadenceSpm: 176, noiseFrac: 0.003, seed: 3, rigidLegs: true });
        const look = { xy: Float64Array.from(series.xy), vis: Float64Array.from(series.vis), shown: null }, fused = fuseLooks([look], series);
        const r = followLegs([look], { n: series.n, t: series.t, width: series.width, height: series.height, witness: null }, fused);
        assert(!r || Math.max(r.stats.changed.L, r.stats.changed.R) <= FOLLOW.needed, 'legs in plain sight were replaced');
    });
}
