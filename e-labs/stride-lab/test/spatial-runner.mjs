/* A runner in three dimensions, filmed by a camera in perspective.

   The planar generator in src/synth/gait.js cannot judge a model of a body
   that turns: its runner has no width, no twist and one rigid foot. This one
   is a chain of 3-D rotations with prescribed joint curves (rounded from
   published running kinematics), and knows nothing of the model that will be
   fitted to it: other widths than the model assumes, arms that cross the
   body, toes that bend at push-off, thighs that leave the plane, perspective,
   and landmark errors that drift as well as jitter.

   x = direction of travel, y = up, z = to the runner's right. */
import { CANONICAL } from '../src/engine/types.js';
import { makeSeries } from '../src/engine/pose/skeleton.js';

const RAD = Math.PI / 180;
/** Smooth periodic curve through [phase, value] knots (monotone in phase). */
function periodic(knots) {
    const n = knots.length, x = knots.map(k => k[0]), y = knots.map(k => k[1]);
    const slope = y.map((_, i) => {
        const a = (i + n - 1) % n, b = (i + 1) % n;
        return (y[b] - y[a]) / (((x[b] - x[a]) % 1 + 1) % 1);
    });
    return p => {
        p = ((p % 1) + 1) % 1;
        let i = n - 1;
        for (let k = 0; k < n; k++) if (x[k] <= p) i = k;
        if (p < x[0]) i = n - 1;
        const j = (i + 1) % n, h = ((x[j] - x[i]) % 1 + 1) % 1, u = (((p - x[i]) % 1 + 1) % 1) / h;
        const u2 = u * u, u3 = u2 * u;
        return y[i] * (2 * u3 - 3 * u2 + 1) + h * slope[i] * (u3 - 2 * u2 + u) + y[j] * (3 * u2 - 2 * u3) + h * slope[j] * (u3 - u2);
    };
}
/* degrees over one stride of the same side, contact at 0 */
const THIGH = periodic([[0, 28], [0.1, 20], [0.2, 4], [0.3, -13], [0.38, -21], [0.47, -17], [0.57, 5], [0.7, 31], [0.8, 38], [0.9, 34]]);
const KNEE = periodic([[0, 13], [0.08, 30], [0.14, 38], [0.25, 28], [0.35, 16], [0.45, 46], [0.57, 95], [0.65, 101], [0.76, 72], [0.86, 32], [0.94, 11]]);
const FOOT = periodic([[0, 9], [0.06, 0], [0.18, -2], [0.27, -14], [0.36, -50], [0.45, -76], [0.56, -82], [0.7, -45], [0.84, -4], [0.93, 11]]);
const TOE = periodic([[0, 5], [0.1, 0], [0.2, 4], [0.28, 20], [0.35, 30], [0.43, 9], [0.55, 0], [0.8, 5]]);

const mul = (A, B) => A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const rz = a => { const c = Math.cos(a * RAD), s = Math.sin(a * RAD); return [[c, -s, 0], [s, c, 0], [0, 0, 1]]; };
const ry = a => { const c = Math.cos(a * RAD), s = Math.sin(a * RAD); return [[c, 0, s], [0, 1, 0], [-s, 0, c]]; };
const rx = a => { const c = Math.cos(a * RAD), s = Math.sin(a * RAD); return [[1, 0, 0], [0, c, -s], [0, s, c]]; };
const at = (R, v) => R.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

function random(seed) {
    let s = seed >>> 0;
    const u = () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}

export const SPATIAL = {
    heightM: 1.75, cadenceSpm: 172, fps: 120, durationS: 4, seed: 1,
    pelvisTurn: 7, pelvisList: 4, thoraxTurn: 13, thoraxList: 3,
    armOut: 18, forearmIn: 38, toeBend: 1,
    /* half widths as a share of height; not the ones the model assumes */
    hipHalf: 0.062, shoulderHalf: 0.108,
    /* camera: distance in meters, turned toward the back, looking down */
    distanceM: 5, yawDeg: 0, pitchDeg: 0,
    /* landmark error, share of leg length: jitter, and a drift with 0.1 s memory */
    noiseFrac: 0, driftFrac: 0, imageW: 1280, imageH: 720, fillFrac: 0.7
};

/** @returns {{series, truth: Record<string, Float64Array>, params}} truth in degrees, in the plane of travel */
export function spatialRunner(over = {}) {
    const p = { ...SPATIAL, ...over }, H = p.heightM, n = Math.round(p.fps * p.durationS), K = CANONICAL.length;
    const g = random(p.seed), g2 = random(p.seed + 999), series = makeSeries(n, p.imageW, p.imageH);
    const stride = 120 / p.cadenceSpm, leg = 0.491 * H;
    const truth = {};
    const T = name => (truth[name] ||= new Float64Array(n));
    const drift = new Float64Array(2 * K), keep = Math.exp(-1 / (0.1 * p.fps));
    const yaw = p.yawDeg * RAD, pitch = p.pitchDeg * RAD;
    /* camera frame: right, up, toward the camera */
    const right = [Math.cos(yaw), 0, Math.sin(yaw)], back = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    const up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]].map(v => v);
    const focal = p.fillFrac * p.imageH / H * p.distanceM, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const center = [0, 0.5 * H, 0];
    for (let f = 0; f < n; f++) {
        const t = f / p.fps, phase = t / stride, w2 = 2 * Math.PI, W = {};
        const pelvisTurn = p.pelvisTurn * Math.cos(w2 * (phase + 0.08)) , pelvisList = p.pelvisList * Math.sin(2 * w2 * phase + 0.6) * 0.5 + p.pelvisList * 0.5 * Math.sin(w2 * phase);
        const thoraxTurn = -p.thoraxTurn * Math.cos(w2 * (phase + 0.05)), thoraxList = p.thoraxList * Math.sin(w2 * phase - 0.4);
        const lean = 8 + 2 * Math.cos(2 * w2 * phase + 0.7);
        const hips = [0.02 * Math.cos(2 * w2 * phase + 1), 0.515 * H - 0.04 * Math.cos(2 * w2 * (phase - 0.14)), 0.01 * Math.sin(w2 * phase)];
        /* turn > 0 carries the left side (z < 0) forward, list > 0 lifts it */
        const pelvis = mul(ry(-pelvisTurn), rx(pelvisList)), thorax = mul(ry(-thoraxTurn), mul(rz(-lean), rx(thoraxList)));
        W.hipMid = hips;
        const neck = add(hips, at(rz(-lean), [0, 0.288 * H, 0]));
        const head = mul(rz(-lean * 0.4 - 6 + 2 * Math.sin(2 * w2 * phase)), ry(3 * Math.sin(w2 * phase)));
        for (const [name, v] of [['earL', [0, 0.115, -0.042]], ['earR', [0, 0.115, 0.042]], ['nose', [0.058, 0.103, 0]], ['eyeL', [0.045, 0.12, -0.018]], ['eyeR', [0.045, 0.12, 0.018]]])
            W[name] = add(neck, at(head, v.map(q => q * H)));
        T('trunk')[f] = lean;
        T('pelvisTurn')[f] = pelvisTurn; T('thoraxTurn')[f] = thoraxTurn; T('pelvisList')[f] = pelvisList; T('thoraxList')[f] = thoraxList;
        for (const [side, z, ph] of [['L', -1, phase], ['R', 1, phase + 0.5]]) {
            const a = ph % 1, thigh = THIGH(a), knee = KNEE(a), foot = FOOT(a), toe = p.toeBend * TOE(a);
            const hip = add(hips, at(pelvis, [0, 0, z * p.hipHalf * H]));
            /* the thigh leaves the plane by a few degrees; the knee is a hinge on it */
            const out = 3 + 4 * Math.sin(w2 * a + 1), RT = mul(rx(-z * out), rz(thigh)), RS = mul(rx(-z * (out - 2)), rz(thigh - knee));
            const kneeP = add(hip, at(RT, [0, -0.245 * H, 0])), ankle = add(kneeP, at(RS, [0, -0.246 * H, 0]));
            const RF = mul(ry(-z * 6), rz(foot));
            const heel = add(ankle, at(RF, [-0.034 * H, -0.036 * H, 0])), ball = add(ankle, at(RF, [0.072 * H, -0.036 * H, 0]));
            const toeP = add(ball, at(mul(ry(-z * 6), rz(foot + toe)), [0.036 * H, 0, 0]));
            Object.assign(W, { ['hip' + side]: hip, ['knee' + side]: kneeP, ['ankle' + side]: ankle, ['heel' + side]: heel, ['toe' + side]: toeP });
            /* arms: opposite to the leg of the same side */
            const sh = add(neck, at(thorax, [0, 0, z * p.shoulderHalf * H]));
            const swing = -8 + 27 * Math.cos(w2 * (a - 0.42)), abd = p.armOut + 5 * Math.cos(w2 * a), elbow = 96 + 13 * Math.cos(w2 * (a - 0.45));
            const inward = p.forearmIn + 14 * Math.cos(w2 * (a - 0.45));
            const RU = mul(ry(-thoraxTurn * 0.5), mul(rx(-z * abd), rz(swing)));
            const el = add(sh, at(RU, [0, -0.186 * H, 0]));
            const RA = mul(RU, mul(ry(z * inward), rz(elbow)));
            const wr = add(el, at(RA, [0, -0.146 * H, 0])), hd = add(wr, at(mul(RA, rz(8 * Math.sin(w2 * a))), [0, -0.054 * H, 0]));
            Object.assign(W, { ['shoulder' + side]: sh, ['elbow' + side]: el, ['wrist' + side]: wr, ['hand' + side]: hd });
            const pitchOf = (q, r) => Math.atan2(r[0] - q[0], q[1] - r[1]) / RAD;
            T('thigh' + side)[f] = pitchOf(hip, kneeP);
            T('knee' + side)[f] = pitchOf(hip, kneeP) - pitchOf(kneeP, ankle);
            T('foot' + side)[f] = foot; T('toe' + side)[f] = toe;
            T('ankle' + side)[f] = foot - pitchOf(kneeP, ankle);
            T('upperArm' + side)[f] = pitchOf(sh, el);
            T('elbow' + side)[f] = ((pitchOf(el, wr) - pitchOf(sh, el)) % 360 + 540) % 360 - 180;
        }
        for (let c = 0; c < K; c++) {
            const w = W[CANONICAL[c]], i = f * K + c;
            if (!w) { series.xy[2 * i] = series.xy[2 * i + 1] = NaN; series.vis[i] = 0; continue; }
            const d = [w[0] - center[0], w[1] - center[1], w[2] - center[2]], depth = p.distanceM - dot(d, back);
            let x = focal * dot(d, right) / depth, y = focal * dot(d, up) / depth;
            const s = leg * focal / p.distanceM;
            for (const k of [0, 1]) drift[2 * c + k] = keep * drift[2 * c + k] + Math.sqrt(1 - keep * keep) * g2();
            x += s * (p.noiseFrac * g() + p.driftFrac * drift[2 * c]); y += s * (p.noiseFrac * g() + p.driftFrac * drift[2 * c + 1]);
            series.xy[2 * i] = 0.5 + x / p.imageW; series.xy[2 * i + 1] = 0.5 - y / p.imageH;
            series.vis[i] = 0.95;
        }
        series.t[f] = t;
    }
    return { series, truth, params: p };
}
