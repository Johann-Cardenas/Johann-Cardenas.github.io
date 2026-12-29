/* The 26-freedom movement model against a runner built in three dimensions
   (spatial-runner.mjs shares no code with it) and against plain arithmetic. */
import { group, test, assert, assertClose, assertEqual, note } from './harness.mjs';
import { spatialRunner } from './spatial-runner.mjs';
import { condition } from '../src/engine/signal/condition.js';
import { fitKinematicModel, IK, Q, NQ } from '../src/engine/model/kinematic.js';
import { factor, solve } from '../src/engine/model/wholeclip.js';
import { travelPlane, toPlane, toImage } from '../src/engine/calib/plane.js';
import { DEG } from '../src/engine/types.js';

const FPS = 120, EDGE = 30;
const NOISY = { noiseFrac: 0.01, driftFrac: 0.005 };
const STILL = { pelvisTurn: 0, pelvisList: 0, thoraxTurn: 0, thoraxList: 0, toeBend: 0, armOut: 0, forearmIn: 0 };
function rms(a, b) {
    let s = 0, n = 0;
    for (let f = EDGE; f < a.length - EDGE; f++) if (Number.isFinite(a[f])) { s += (((a[f] - b[f]) % 360 + 540) % 360 - 180) ** 2; n++; }
    assert(n > 0.9 * (a.length - 2 * EDGE), 'enough of the clip is measured');
    return Math.sqrt(s / n);
}
const legs = (m, truth, field, name) => (rms(m.angles.L[field], truth[name + 'L']) + rms(m.angles.R[field], truth[name + 'R'])) / 2;
const runner = over => { const g = spatialRunner({ fps: FPS, durationS: 3, seed: 5, ...over }); return { truth: g.truth, cond: condition(g.series, { fps: FPS }) }; };
const known = (m, id) => m.freedoms.find(d => d.id === id);

export function modelTests() {
    group('Movement model — 26 freedoms against a runner in three dimensions (v1.5)');

    const clean = runner({}), noisy = runner(NOISY);
    const full = fitKinematicModel(noisy.cond), flat = fitKinematicModel(noisy.cond, { freedom: 'flat' });

    test('letting the body turn removes the error a flat model cannot', () => {
        const a = fitKinematicModel(clean.cond, { freedom: 'flat' }), b = fitKinematicModel(clean.cond);
        for (const [field, name, limit] of [['thigh', 'thigh', 0.6], ['kneeFlex', 'knee', 1], ['elbowFlex', 'elbow', 3]]) {
            const was = legs(a, clean.truth, field, name), is = legs(b, clean.truth, field, name);
            assert(is < limit && is < 0.5 * was, `${name}: ${was.toFixed(2)} -> ${is.toFixed(2)} deg without any noise`);
        }
        note(`knee ${legs(a, clean.truth, 'kneeFlex', 'knee').toFixed(2)} -> ${legs(b, clean.truth, 'kneeFlex', 'knee').toFixed(2)} deg, elbow ${legs(a, clean.truth, 'elbowFlex', 'elbow').toFixed(2)} -> ${legs(b, clean.truth, 'elbowFlex', 'elbow').toFixed(2)} deg, no noise`);
    });

    test('the added freedoms do not chase noise', () => {
        for (const [field, name] of [['thigh', 'thigh'], ['kneeFlex', 'knee'], ['footPitch', 'foot'], ['elbowFlex', 'elbow']]) {
            const was = legs(flat, noisy.truth, field, name), is = legs(full, noisy.truth, field, name);
            assert(is < was, `${name}: ${was.toFixed(2)} -> ${is.toFixed(2)} deg at 1% noise`);
        }
        /* a body that does none of it must not pay much for the freedom */
        const still = runner({ ...STILL, noiseFrac: 0.02, driftFrac: 0.01 });
        const a = fitKinematicModel(still.cond, { freedom: 'flat' }), b = fitKinematicModel(still.cond);
        const was = legs(a, still.truth, 'kneeFlex', 'knee'), is = legs(b, still.truth, 'kneeFlex', 'knee');
        assert(is < was + 0.35, `flat runner, knee: ${was.toFixed(2)} -> ${is.toFixed(2)} deg`);
    });

    test('pelvis and shoulder turn are recovered, and the left side forward is positive', () => {
        for (const [id, limit] of [['pelvisTurn', 2.5], ['thoraxTurn', 2]]) {
            const e = rms(full.coord[id].map(v => v * DEG), noisy.truth[id]);
            assert(e < limit, `${id} within ${e.toFixed(2)} deg`);
            assert(known(full, id).settled > 0.9, `${id} is settled by the picture`);
        }
    });

    test('a freedom the pictures cannot settle is not counted as measured', () => {
        const rough = fitKinematicModel(runner({ noiseFrac: 0.02, driftFrac: 0.01 }).cond);
        for (const id of ['toeL', 'toeR']) assert(known(rough, id).settled < 0.5, `${id} settled ${known(rough, id).settled.toFixed(2)}`);
        assertEqual(rough.fit.dof, 26);
        assert(rough.fit.measured < full.fit.dof && rough.fit.measured >= 14, `${rough.fit.measured} measured`);
        assert(rough.fit.effectiveDof < 26, 'the prior carries part of it');
        const gone = { ...noisy.cond, kp: { ...noisy.cond.kp } };
        for (const s of ['L', 'R']) gone.kp['hand' + s] = { ...gone.kp['hand' + s], x: new Float64Array(gone.n).fill(NaN), y: new Float64Array(gone.n).fill(NaN) };
        const m = fitKinematicModel(gone);
        assertEqual(known(m, 'handL').settled, 0, 'a hand nobody saw');
        assert(m.coord.handL.every(Number.isNaN), 'and no angle for it');
    });

    test('the stated spread is about the error there is', () => {
        for (const id of ['thighL', 'shankL', 'thoraxTurn']) {
            const own = id === 'shankL' ? noisy.truth.thighL.map((v, f) => v - noisy.truth.kneeL[f]) : noisy.truth[id];
            const got = full.coord[id].map(v => id === 'thoraxTurn' ? v * DEG : v * DEG + 90);
            const e = rms(got, own), s = known(full, id).spread;
            assert(e < 2 * s && e > s / 3, `${id}: error ${e.toFixed(2)} deg, stated ${s.toFixed(2)} deg`);
        }
    });

    test('segments keep one length, and a mistaken knee does not bend its neighbors', () => {
        const kp = { ...noisy.cond.kp }, x = Float64Array.from(kp.kneeL.x), leg = full.geom.legPx;
        for (let f = 150; f < 156; f++) x[f] += 0.25 * leg;
        kp.kneeL = { ...kp.kneeL, x };
        const m = fitKinematicModel({ ...noisy.cond, kp });
        for (let f = EDGE; f < noisy.cond.n; f += 25) assertClose(Math.hypot(m.tracks.kneeL.x[f] - m.tracks.ankleL.x[f], m.tracks.kneeL.y[f] - m.tracks.ankleL.y[f]), m.geom.lengths.shankL, 1e-6);
        for (let f = 150; f < 156; f++) {
            const moved = Math.hypot(m.tracks.kneeL.x[f] - full.tracks.kneeL.x[f], m.tracks.kneeL.y[f] - full.tracks.kneeL.y[f]);
            assert(moved < 0.08 * leg, `knee moved ${(100 * moved / leg).toFixed(1)}% of the leg for a 25% mistake`);
            assert(m.residualPx[f] > 2 * full.residualPx[f], 'and the misfit is on show, not smoothed away');
        }
    });

    test('a long gap stays unmeasured in everything that hangs from it', () => {
        const kp = { ...noisy.cond.kp };
        kp.ankleL = { ...kp.ankleL, x: Float64Array.from(kp.ankleL.x), y: Float64Array.from(kp.ankleL.y) };
        for (let f = 100; f < 130; f++) kp.ankleL.x[f] = kp.ankleL.y[f] = NaN;
        const m = fitKinematicModel({ ...noisy.cond, kp });
        for (let f = 100; f < 130; f++) {
            assertEqual(m.held.shankL[f], 1);
            assert(Number.isNaN(m.coord.shankL[f]) && Number.isNaN(m.angles.L.kneeFlex[f]) && Number.isNaN(m.angles.L.ankle[f]));
            assert(Number.isFinite(m.tracks.ankleL.x[f]), 'the drawing still has a leg');
        }
        assert(Number.isFinite(m.angles.L.kneeFlex[140]));
    });

    test('a slow clip and a fast one of the same run agree', () => {
        const fast = spatialRunner({ fps: 240, durationS: 3, seed: 5 }), m = fitKinematicModel(condition(fast.series, { fps: 240 }));
        const slow = fitKinematicModel(clean.cond);
        for (let f = EDGE; f < clean.cond.n - EDGE; f += 7) assertClose(m.angles.L.kneeFlex[2 * f], slow.angles.L.kneeFlex[f], 1, `knee at frame ${f}`);
    });

    test('a long recording solved in stretches is the same movement', () => {
        const usual = IK.stretchS;
        let m;
        try { IK.stretchS = 0.9; m = fitKinematicModel(noisy.cond); } finally { IK.stretchS = usual; }
        let most = 0;
        for (const name of ['thighL', 'shankR', 'thoraxTurn', 'elbowL']) {
            const [a, b] = name === 'elbowL' ? [m.angles.L.elbowFlex, full.angles.L.elbowFlex] : [m.coord[name].map(v => v * DEG), full.coord[name].map(v => v * DEG)];
            for (let f = 0; f < a.length; f++) most = Math.max(most, Math.abs(a[f] - b[f]));
        }
        assert(most < 1, `largest difference ${most.toFixed(2)} deg`);
        assertEqual(m.fit.measured, full.fit.measured);
        note(`largest difference between the two ${most.toFixed(2)} deg`);
    });

    group('Movement model — a camera that did not stand square');

    /* a square clip, squeezed and slanted on purpose */
    const squeeze = (cond, shorten, slantDeg) => {
        const slope = Math.tan(slantDeg / DEG), kp = {}, x0 = cond.kp.hipMid.x[0];
        for (const [name, tr] of Object.entries(cond.kp)) kp[name] = { ...tr, x: tr.x.map(v => x0 + shorten * (v - x0)), y: tr.y.map((v, f) => v + slope * shorten * (tr.x[f] - x0)) };
        return { ...cond, kp };
    };

    test('a square camera is left alone', () => {
        for (const r of [clean, noisy]) assertEqual(travelPlane(r.cond).applied, false);
        assertEqual(full.camera.applied, false);
    });

    test('the squeeze and the slant are found from the limbs alone, and undone', () => {
        const bent = squeeze(noisy.cond, 0.85, 14), c = travelPlane(bent);
        assert(c.applied, 'applied');
        assertClose(c.shorten, 0.85, 0.05, 'shortening');
        assertClose(c.slantDeg, 14, 2.5, 'slant');
        assert(c.after < c.before, 'limb lengths are steadier');
        const on = fitKinematicModel(bent), off = fitKinematicModel(bent, { camera: false });
        const e = [off, on].map(m => legs(m, noisy.truth, 'kneeFlex', 'knee'));
        assert(e[1] < 0.6 * e[0], `knee ${e[0].toFixed(2)} -> ${e[1].toFixed(2)} deg`);
        note(`found ${c.shorten.toFixed(2)} and ${c.slantDeg.toFixed(1)} deg; knee error ${e[0].toFixed(1)} -> ${e[1].toFixed(1)} deg`);
        /* and the drawn skeleton lands back on the runner in the picture */
        const p = toImage(on.camera, on.tracks.kneeL.x[200], on.tracks.kneeL.y[200]);
        assert(Math.hypot(p.x - bent.kp.kneeL.x[200], p.y - bent.kp.kneeL.y[200]) < 0.05 * on.geom.legPx, 'drawn on the knee');
    });

    test('picture to plane and back is the identity', () => {
        const c = { applied: true, shorten: 0.8, slope: 0.3, scale: 0.95, x0: 300, y0: 200 };
        const p = toPlane(c, 412, 95, c.x0, c.y0), q = toImage(c, p.x, p.y);
        assertClose(q.x, 412, 1e-9); assertClose(q.y, 95, 1e-9);
        assertEqual(toImage({ applied: false }, 3, 4).x, 3);
    });

    group('Movement model — arithmetic');

    test('the banded solver agrees with plain elimination', () => {
        const N = 23, band = 5, w = band + 1, full = Array.from({ length: N }, () => new Float64Array(N)), H = new Float64Array(N * w);
        let s = 7;
        const rnd = () => (s = s * 16807 % 2147483647) / 2147483647 - 0.5;
        for (let r = 0; r < N; r++) for (let c = Math.max(0, r - band); c <= r; c++) full[r][c] = full[c][r] = H[r * w + c - r + band] = r === c ? 4 : rnd();
        const want = Float64Array.from({ length: N }, rnd), g = Float64Array.from(full, row => row.reduce((a, v, i) => a + v * want[i], 0));
        assert(factor(H, N, band));
        solve(H, N, band, g);
        for (let i = 0; i < N; i++) assertClose(g[i], want[i], 1e-12);
        assertEqual(factor(new Float64Array([0, -1]), 1, 1), false, 'a matrix that is not positive is refused');
    });

    test('every freedom has a place of its own', () => {
        assertEqual(new Set(Object.values(Q)).size, NQ);
        assertEqual(Math.max(...Object.values(Q)), NQ - 1);
    });
}
