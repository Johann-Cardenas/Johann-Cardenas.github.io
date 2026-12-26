/* Phone video, several looks per frame, the ground line and the drawn skeleton. */
import { group, test, note, assert, assertEqual, assertBetween, assertClose } from './harness.mjs';
import { synthGait } from '../src/synth/gait.js';
import { CANONICAL, meetsFps } from '../src/engine/types.js';
import { playerTimes, decodeRange } from '../src/engine/decode/frames.js';
import { filmedFps, slowMotionFactor } from '../src/engine/decode/clipmeta.js';
import { fuseLooks } from '../src/engine/pose/fuse.js';
import { createLooker, fromView, tiles } from '../src/engine/pose/looks.js';
import { BLAZEPOSE_33, MIRROR_PAIRS } from '../src/engine/pose/skeleton.js';
import { groundLine, levelSeries } from '../src/engine/calib/ground.js';
import { slowMotionHint } from '../src/engine/calib/slowmo.js';
import { condition } from '../src/engine/signal/condition.js';
import { runPipeline } from '../src/engine/analyze.js';
import { displayPose, BRIDGE_S, ESTIMATE_VIS } from '../src/ui/display.js';

const K = CANONICAL.length, at = n => CANONICAL.indexOf(n);
const copy = s => ({ ...s, xy: Float64Array.from(s.xy), vis: Float64Array.from(s.vis) });
const roll = (series, deg) => levelSeries(series, -deg);
const rms = (a, b, s, pick) => {
    let sum = 0, m = 0;
    for (let i = 0; i < s.n * K; i++) {
        if (!pick(i) || !Number.isFinite(a[i * 2]) || !Number.isFinite(b[i * 2])) continue;
        sum += ((a[i * 2] - b[i * 2]) * s.width) ** 2 + ((a[i * 2 + 1] - b[i * 2 + 1]) * s.height) ** 2; m++;
    }
    return Math.sqrt(sum / Math.max(1, m));
};

/** A minimal movie with the Android filming-rate note. */
function androidMovie(fps, iso) {
    const enc = new TextEncoder();
    const box = (type, ...parts) => {
        const body = parts.flatMap(p => [...p]), out = new Uint8Array(8 + body.length);
        new DataView(out.buffer).setUint32(0, out.length); out.set(typeof type === 'string' ? enc.encode(type) : type, 4); out.set(body, 8);
        return out;
    };
    const u32 = v => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v); return b; };
    const f32 = v => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v); return b; };
    const key = n => box('mdta', enc.encode(n));
    const keys = box('keys', u32(0), u32(2), key('com.android.version'), key('com.android.capture.fps'));
    const ilst = box('ilst', box(u32(1), box('data', u32(1), u32(0), enc.encode('15'))), box(u32(2), box('data', u32(23), u32(0), f32(fps))));
    return box('moov', box('meta', ...(iso ? [u32(0)] : []), keys, ilst)).buffer;
}

export function captureTests() {
    group('Phone video');
    test('edit lists, late starts and trimmed ends give the times a player shows', () => {
        const samples = Array.from({ length: 10 }, (_, i) => ({ cts: 100 + i * 20, duration: 20, sync: i === 0, offset: 0, size: 1 }));
        const plain = playerTimes({ timescale: 600, samples });
        assertClose(plain[0].pts, 0, 1e-12); assert(plain.every(s => s.shown));
        const cut = playerTimes({ timescale: 600, samples, edit: { mediaTime: 140, delay: 0.5, duration: 0.1 } });
        assertClose(cut[2].pts, 0.5, 1e-12);
        assertEqual(cut.map(s => +s.shown).join(''), '0011100000');
    });
    test('B-frames: a window is decoded from a sync sample that precedes it in both orders', () => {
        /* I P B B  I P B B, the second group open: its B-frames show before its I */
        const pts = [0, 3, 1, 2, 6, 7, 4, 5];
        const s = pts.map((p, i) => ({ i, pts: p, sync: i === 0 || i === 4, shown: true }));
        const late = decodeRange(s, 6, 7); assertEqual([late.from, late.to].join(), '4,5');
        const leading = decodeRange(s, 4, 6); assertEqual(leading.from, 0, 'frames before the sync sample need the group before');
        assertEqual(leading.wanted.length, 3);
        assertEqual(decodeRange(s, 50, 60).wanted.length, 0);
    });
    test('an Android slow-motion note is read, and nothing is inferred without one', () => {
        for (const iso of [false, true]) assertClose(filmedFps(androidMovie(240, iso)), 240, 1e-6);
        assertEqual(filmedFps(new ArrayBuffer(64)), null);
        assertEqual(filmedFps(androidMovie(240, false).slice(0, 90)), null);
        assertEqual(slowMotionFactor(240, 30), 8); assertEqual(slowMotionFactor(240, 29.97), 8);
        assertEqual(slowMotionFactor(30, 30), 1); assertEqual(slowMotionFactor(null, 30), 1);
    });
    test('59.94 and 29.97 fps are the rates their names say', () => {
        assert(meetsFps(59.94, 60)); assert(meetsFps(29.97, 30)); assert(!meetsFps(50, 60)); assert(!meetsFps(29.97, 60));
    });
    test('a stretched clip is suspected from the legs; a real-time run or walk is not', () => {
        for (const factor of [2, 4, 8]) {
            const s = synthGait({ fps: 240 / factor, durationS: Math.max(3, 16 / factor) }).series;
            assertEqual(slowMotionHint({ ...s, t: Float64Array.from(s.t, v => v * factor) })?.factor, factor);
        }
        for (const cadenceSpm of [105, 150, 200]) assertEqual(slowMotionHint(synthGait({ fps: 60, cadenceSpm }).series), null, `${cadenceSpm} spm`);
    });

    group('Several looks at a frame');
    const legs = ['knee', 'ankle', 'heel', 'toe'];
    const collapse = (s, from, count, side, other) => {
        for (let f = from; f < from + count; f++) for (const name of ['hip', ...legs]) for (const d of [0, 1])
            s.xy[(f * K + at(name + side)) * 2 + d] = s.xy[(f * K + at(name + other)) * 2 + d];
    };
    test('one look that puts both legs on one leg is outvoted', () => {
        const truth = synthGait({ fps: 60, durationS: 3 }).series;
        const a = copy(truth), b = copy(truth);
        for (const f of [20, 47, 90, 130]) collapse(a, f, 3, 'L', 'R');
        collapse(b, 70, 3, 'R', 'L');
        const out = fuseLooks([a, b], truth);
        const worst = rms(out.xy, truth.xy, truth, i => /^(knee|ankle)/.test(CANONICAL[i % K]) && out.vis[i] >= 0.5);
        assert(worst < 1, `legs moved ${worst.toFixed(2)} px from the truth`);
        /* only the first look's mistakes count as corrections; near mid-stance the legs cross and there is nothing to correct */
        assertBetween(out.stats.corrected.L, 6, 12); assertEqual(out.stats.corrected.R, 0);
    });
    test('when every look is wrong the leg is missing, not invented', () => {
        const truth = synthGait({ fps: 60, durationS: 3 }).series, a = copy(truth), b = copy(truth);
        /* mid-swing: the legs are far apart */
        let far = 60, best = 0;
        for (let f = 40; f < 120; f++) { const d = Math.abs(truth.xy[(f * K + at('ankleL')) * 2] - truth.xy[(f * K + at('ankleR')) * 2]); if (d > best) { best = d; far = f; } }
        for (const s of [a, b]) collapse(s, far, 2, 'L', 'R');
        const out = fuseLooks([a, b], truth), i = far * K + at('ankleL');
        assertEqual(out.vis[i], 0);
        assert(out.vis[(far + 6) * K + at('ankleL')] >= 0.5, 'and it comes back');
    });
    test('looks that agree are averaged, and two views halve independent noise as they should', () => {
        const o = { fps: 60, durationS: 3 }, truth = synthGait(o).series;
        const noisy = [1, 2, 3, 4].map(seed => synthGait({ ...o, noiseFrac: 0.01, seed }).series);
        const pick = i => /^(knee|ankle)/.test(CANONICAL[i % K]);
        const one = rms(noisy[0].xy, truth.xy, truth, pick), four = rms(fuseLooks(noisy, truth).xy, truth.xy, truth, pick);
        note(`landmark error ${one.toFixed(2)} px from one look, ${four.toFixed(2)} px from four`);
        assertBetween(four / one, 0.4, 0.65);
    });
    test('a mirrored, tilted crop maps back to the frame, with left and right restored', () => {
        const W = 1920, H = 1080, view = { cx: 700, cy: 500, side: 600, flip: true, angle: 12 }, n = 33;
        const frame = Float32Array.from({ length: n * 2 }, (_, i) => 0.3 + 0.004 * ((i * 37) % 50));
        /* the forward mapping, written out independently: frame -> crop */
        const a = view.angle * Math.PI / 180, xy = new Float32Array(n * 2), vis = new Float32Array(n);
        const twin = Array.from({ length: n }, (_, i) => i);
        for (const [p, q] of MIRROR_PAIRS['mediapipe-blazepose']) { twin[p] = q; twin[q] = p; }
        for (let k = 0; k < n; k++) {
            const dx = frame[k * 2] * W - view.cx, dy = frame[k * 2 + 1] * H - view.cy;
            const x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a);
            xy[twin[k] * 2] = -x / view.side + 0.5; xy[twin[k] * 2 + 1] = y / view.side + 0.5; vis[twin[k]] = k / n;
        }
        const back = fromView({ xy, vis }, view, W, H, 'mediapipe-blazepose');
        for (let k = 0; k < n; k++) {
            assertClose(back.xy[k * 2] * W, frame[k * 2] * W, 0.01); assertClose(back.xy[k * 2 + 1] * H, frame[k * 2 + 1] * H, 0.01);
            assertClose(back.vis[k], k / n, 1e-6);
        }
    });
    test('search squares cover the whole frame, corners included', () => {
        for (const [W, H] of [[1920, 1080], [1080, 1920], [720, 720]]) for (const share of [1, 0.55]) {
            const t = tiles(W, H, share);
            for (let x = 0; x <= W; x += W / 24) for (let y = 0; y <= H; y += H / 24)
                assert(t.some(v => Math.abs(x - v.cx) <= v.side / 2 + 1e-6 && Math.abs(y - v.cy) <= v.side / 2 + 1e-6), `${W}x${H} ${x},${y}`);
        }
    });

    group('The ground line');
    const cond = (s, fps, mirror) => condition(s, { fps, mirror: !!mirror });
    test('a level camera is left alone and a tilted one is measured', () => {
        for (const mode of ['treadmill', 'overground']) for (const fps of [30, 120]) {
            const s = synthGait({ mode, fps }).series;
            assertEqual(groundLine(cond(s, fps)).applied, false);
            for (const deg of [4, -5, 20]) assertClose(groundLine(cond(roll(s, deg), fps)).tiltDeg, deg, 0.3, `${mode} ${fps} fps`);
        }
    });
    test('landmark noise on a level treadmill is not read as a tilt', () => {
        for (let seed = 1; seed <= 12; seed++) for (const fps of [30, 60]) {
            const s = synthGait({ fps, noiseFrac: 0.02, seed }).series;
            assertEqual(groundLine(cond(s, fps)).applied, false, `seed ${seed}, ${fps} fps`);
        }
    });
    test('a phone 3 degrees off straight no longer changes lean or bounce', () => {
        const opts = { heightM: 1.75, massKg: 70, surface: 'road', view: 'sagittal' };
        for (const direction of [1, -1]) {
            const s = synthGait({ mode: 'overground', durationS: 3.4, fillFrac: 0.45, fps: 120, physical: true, direction }).series;
            const level = runPipeline(s, opts), tilted = runPipeline(roll(s, 3), opts);
            assert(level.ok && tilted.ok);
            for (const id of ['trunkLean', 'comVerticalOscillation', 'verticalOscillation'])
                assertClose(tilted.metrics[id].combined.value, level.metrics[id].combined.value, 0.1, id);
            assert(tilted.warnings.some(w => w.code === 'camera-leveled'), 'and it says so');
            assert(!level.warnings.some(w => w.code === 'camera-leveled'));
        }
    });

    group('The drawn skeleton');
    test('it follows the runner closer than the raw points do, at every frame rate', () => {
        const rows = [];
        for (const fps of [30, 60, 120, 240]) {
            const o = { fps, durationS: 3 }, truth = synthGait(o).series, s = synthGait({ ...o, noiseFrac: 0.015 }).series;
            const pick = i => s.vis[i] >= 0.5, raw = rms(s.xy, truth.xy, s, pick), drawn = rms(displayPose(s).xy, truth.xy, s, pick);
            assert(drawn < 0.85 * raw, `${fps} fps: ${drawn} against ${raw}`); rows.push(`${fps} fps ${raw.toFixed(1)} to ${drawn.toFixed(1)}`);
        }
        note(`error in px, raw to drawn: ${rows.join(', ')}`);
    });
    test('a short loss is bridged as an estimate; a long one stays blank', () => {
        const s = copy(synthGait({ fps: 60, durationS: 3 }).series), truth = Float64Array.from(s.xy), c = at('ankleL');
        for (let f = 40; f < 45; f++) { s.vis[f * K + c] = 0; s.xy[(f * K + c) * 2] = NaN; s.xy[(f * K + c) * 2 + 1] = NaN; }
        for (let f = 90; f < 90 + Math.ceil(2 * BRIDGE_S * 60); f++) s.vis[f * K + c] = 0;
        const d = displayPose(s);
        const off = Math.hypot((d.xy[(42 * K + c) * 2] - truth[(42 * K + c) * 2]) * s.width, (d.xy[(42 * K + c) * 2 + 1] - truth[(42 * K + c) * 2 + 1]) * s.height);
        assert(off < 0.04 * s.height, `bridge is ${off.toFixed(1)} px off`);
        assertClose(d.vis[42 * K + c], ESTIMATE_VIS, 1e-12); assertEqual(d.estimated[42 * K + c], 1); assertEqual(d.lost.L[42], 0);
        assertEqual(d.vis[95 * K + c], 0); assertEqual(d.lost.L[95], 1);
    });
}

/** The looker, driven by a stand-in for the pose model. */
export async function lookerTests() {
    group('Following the runner');
    const W = 1920, H = 1080;
    /* a person as 33 points in frame pixels; `see` answers in view coordinates */
    const person = (x, y, h) => Array.from({ length: 33 }, (_, k) => [x + h * 0.12 * Math.sin(k * 2.1), y + h * (k / 32 - 0.5)]);
    const model = (people, blindBelow) => async view => {
        const side = view.full ? Math.max(W, H) : view.side;
        return people().filter(p => (p[32][1] - p[0][1]) / side >= blindBelow).map(pts => {
            const xy = new Float32Array(66), vis = new Float32Array(33).fill(0.9), twin = Array.from({ length: 33 }, (_, i) => i);
            if (view.flip) for (const [i, j] of MIRROR_PAIRS['mediapipe-blazepose']) { twin[i] = j; twin[j] = i; }
            const a = (view.angle || 0) * Math.PI / 180;
            pts.forEach(([px, py], k) => {
                if (view.full) { xy[k * 2] = px / W; xy[k * 2 + 1] = py / H; return; }
                const dx = px - view.cx, dy = py - view.cy, x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a);
                xy[twin[k] * 2] = (view.flip ? -x : x) / side + 0.5; xy[twin[k] * 2 + 1] = y / side + 0.5;
            });
            return { xy, vis };
        }).filter(p => view.full || Array.from(p.xy).every(v => v > -0.1 && v < 1.1));
    };
    const run = async (people, blindBelow, extra = 0) => {
        let f = 0;
        const looker = createLooker({ see: model(() => people(f), blindBelow), backendId: 'mediapipe-blazepose', width: W, height: H, fullScale: 640 / W, extra });
        const got = [];
        for (f = 0; f < 60; f++) got.push(await looker.at(f / 60));
        return { got, stats: looker.stats };
    };
    const small = await run(f => [person(300 + f * 20, 700, 360)], 0.4);
    test('a runner too small for the full view is found by searching and then followed', () => {
        const found = small.got.filter(p => p.length).length;
        assert(found >= 59, `found in ${found} of 60 frames`);
        assert(small.stats.scans <= 2, `searched ${small.stats.scans} times`);
        const last = small.got[59][0]; assertClose(last.xy[0] * W, 300 + 59 * 20, 1);
    });
    const two = await run(f => [person(500 + f * 8, 540, 800), person(1500 - f * 8, 560, 780)], 0);
    test('two people crossing: the one followed at the start is still the one followed', () => {
        assertClose(two.got[59][0].xy[1] * H, 540 - 400, 1); assertClose(two.got[59][0].xy[0] * W, 500 + 59 * 8, 1);
        assert(two.got[5].length === 2, 'and the other is reported, so the app can ask');
        assert(two.got.every(p => !p.length || p[0].looks.length >= 1));
    });
}
