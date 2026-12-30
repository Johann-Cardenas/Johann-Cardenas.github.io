/* ============================================================
   Stride Lab — one stride made of all of them.

   At 30 frames a second a frame is 33 ms and a foot is down for about
   200. One stride cannot say when. But a clip holds twenty strides, and
   the camera caught each of them at other moments: laid on top of each
   other by their place in the stride, their pictures lie a few
   milliseconds apart.

   In that one dense stride the foot is down while it rides the belt (or
   the ground): along the way at one constant speed, the same for both
   feet, on a surface that is straight or gently curved. Landing breaks
   into that motion, and leaving bends away from it. The two moments are
   found by fitting exactly that, not by a threshold.

   What this can and cannot say. It is the AVERAGE stride: contact time
   and flight time, not how they vary. How sure it is, is asked of the
   strides themselves, by leaving some out and looking again. A runner
   whose rhythm falls in step with the camera is seen at the same few
   moments every time; then there is no dense stride, and no answer.
   ============================================================ */

import { FPS_TIMING_MIN, median, sd } from '../types.js';
import { findRhythm } from '../pose/follow.js';

/** Strides that must be there before they are laid on top of each other. */
export const MIN_STRIDES = 10;
/** Largest hole, near a landing or a leaving, that still counts as dense, s:
 *  the frame interval below which single strides are timed as well. */
export const DENSE_S = 1 / FPS_TIMING_MIN;
/** Longest time a foot may be out of sight around a landing or a leaving before
 *  the other foot has to have shown it, s. */
export const HIDDEN_S = 0.04;
/** The strides must agree about a moment this well (one sigma), ms. */
export const AGREE_MS = 30;

const TURN = 2 * Math.PI;
/** What the fit looks at, in turns: before the landing, after the leaving, and
 *  how much farther the first, coarse rounds look. `firm` holds the ground straight. */
export const RIDE = { before: 0.04, after: 0.05, wide: 0.06, firm: 0.02 };
/** A foot leaves the ground tangentially, and is seen to bend away before it
 *  has left: by this much, on runners whose toe-off is known (test/pooled.mjs), s. */
export const LEAVES_LATER_S = 0.011;
/** What is left between the fitted moments and the known ones, one sigma, ms: on
 *  known runners, and on a filmed one whose contacts were read by eye, over ten
 *  detections of that clip. Landings were 9 ms off, either way. Toe-offs were
 *  always early: the pose model lifts the toe before the tip of the shoe has left,
 *  by 24 ms with the large model and by 51 ms with the smaller one that phones and
 *  Firefox use. One runner is not enough to correct for it, so it is said instead.
 *  A model nobody named is taken for the smaller one. */
export const shapeMs = model => ({ strike: 10, toeoff: model === 'heavy' ? 32 : 51 });
/** A foot lands at the height it then rides at, to within this, in leg lengths:
 *  room for a curved belt and a camera a little askew. */
const LANDS_WITHIN = 0.09;
/** Both feet ride one belt: their speeds may differ by this share. */
const SAME_BELT = 0.12;
/** What two feet of one runner have in common, and how far apart they may
 *  still be (one sigma): they land half a stride apart and stay down about as
 *  long, s, on a belt with one speed (share). The foot that is seen well holds
 *  the one that is not. `free`: how many samples count as one independent one,
 *  since what the fit cannot explain is shared by neighbors. */
export const PAIR = { apart: 0.012, down: 0.012, speed: 0.03, free: 5 };

/** Strides per second a runner can have. */
const STRIDES_HZ = [1, 2.2];

/**
 * How often the run repeats, from the two ankles going to and fro half a stride
 * apart. The bounce of the pelvis says it too, but a rail in front of the hips
 * or a runner who bounces unevenly makes it say half or double; the ankles
 * going opposite ways cannot.
 */
export function strideRhythm(cond, legPx) {
    const { kp, t, n } = cond, hip = kp.hipMid.x, ankle = s => kp['ankle' + s] && (kp['ankle' + s].seen || kp['ankle' + s]);
    if (!ankle('L') || !ankle('R') || !(legPx > 0)) return null;
    return findRhythm(['L', 'R'].map(s => Array.from({ length: n }, (_, f) => {
        const x = ankle(s).x[f] - hip[f];
        return Number.isFinite(x) ? { p: [0, 0, x], conf: 1 } : null;
    })), t, legPx, STRIDES_HZ);
}

/**
 * @param {import('../signal/condition.js').Conditioned} cond
 * @param {{legPx:number}} size  leg length in pixels
 * @returns {null | {hz:number, phase:Float64Array, strides:number, L:Object, R:Object, beltPx:number}}
 *   per side `strike` and `toeoff` in radians of the stride, with `strikeMs`
 *   and `toeoffMs`, one sigma; null where the clip does not allow it
 */
export function pooledContacts(cond, { legPx }) {
    const { kp, t, n } = cond;
    if (!(legPx > 0)) return null;
    const seen = name => kp[name] && kp[name].seen;
    if (!seen('ankleL') || !seen('ankleR')) return null;
    const hip = kp.hipMid.x;
    const beat = strideRhythm(cond, legPx);
    if (!beat) return null;
    const { hz, phase } = beat, strides = (phase[n - 1] - phase[0]) / TURN;
    if (strides < MIN_STRIDES) return null;
    for (let f = 1; f < n; f++) if (!(phase[f] > phase[f - 1])) return null;

    /* the runner drifts to and fro on the belt; the stride does not */
    const slow = drift(hip, t, 1 / hz);
    const points = {};
    for (const s of ['L', 'R']) for (const m of ['heel', 'toe']) {
        const q = seen(m + s), list = [];
        for (let f = 0; f < n; f++) if (Number.isFinite(q.x[f]) && Number.isFinite(slow[f])) list.push({
            turn: Math.floor(phase[f] / TURN), at: ((phase[f] % TURN) + TURN) % TURN, x: (q.x[f] - slow[f]) / legPx, y: q.y[f] / legPx });
        if (list.length < 0.5 * n) return null;
        points[m + s] = list;
    }
    const all = contacts(points, hz);
    if (!all) return null;
    /* one belt, two feet, half a stride apart */
    if (Math.abs(all.L.speed - all.R.speed) > SAME_BELT * all.speed) return null;
    if (Math.abs(Math.abs(near(all.R.strike - all.L.strike, 0)) - Math.PI) > 0.2 * Math.PI) return null;

    /* dense where it matters: the pictures themselves, whatever they show;
       and a foot that was behind something just then landed at some moment of
       the hole, which is as sure as the hole is short. A longer hole is closed
       by the other foot, if that one was seen: half a stride away it does the
       same, to within what `PAIR` allows two feet to differ. */
    const every = Array.from(phase, v => ({ at: ((v % TURN) + TURN) % TURN })), dark = { L: {}, R: {} }, unseen = { L: {}, R: {} }, reach = 1.2 / cond.fps * TURN * hz;
    for (const s of ['L', 'R']) for (const [what, m] of [['strike', all[s].first], ['toeoff', 'toe']]) {
        if (hole(every, all[s][what], reach) / (TURN * hz) > DENSE_S) return null;
        dark[s][what] = hole(points[m + s], all[s][what], 0.12 * TURN) / (TURN * hz);
    }
    const borrowed = Math.hypot(PAIR.apart, PAIR.down);
    for (const [s, other] of [['L', 'R'], ['R', 'L']]) for (const what of ['strike', 'toeoff']) {
        const d = dark[s][what];
        if (d > HIDDEN_S && dark[other][what] > HIDDEN_S) return null;
        unseen[s][what] = d > DENSE_S / 2 ? 1000 * Math.min(d / Math.sqrt(12), d > HIDDEN_S ? Math.max(HIDDEN_S / Math.sqrt(12), borrowed) : Infinity) : 0;
    }

    /* how sure: the same from halves of the strides, many times over */
    const turns = [...new Set(points.toeL.map(p => p.turn))], u = random(7), tries = [];
    for (let k = 0; k < 24; k++) {
        const count = new Map();
        for (let i = 0; i < turns.length; i++) { const q = turns[Math.floor(u() * turns.length)]; count.set(q, (count.get(q) || 0) + 1); }
        const some = Object.fromEntries(Object.entries(points).map(([m, list]) => [m, list.flatMap(p => count.has(p.turn) ? [{ ...p, w: count.get(p.turn) }] : [])]));
        const c = contacts(some, hz, all);
        if (c) tries.push(c);
    }
    if (tries.length < 18) return null;
    const ms = 1000 / (TURN * hz), spread = pick => sd(tries.map(pick)) * ms;
    const out = { hz, phase, strides, beltPx: all.speed * legPx * TURN * hz, beltSpreadPx: sd(tries.map(c => c.speed)) * legPx * TURN * hz };
    for (const s of ['L', 'R']) {
        out[s] = {
            strike: all[s].strike, toeoff: all[s].toeoff, first: all[s].first,
            strikeMs: Math.hypot(unseen[s].strike, spread(c => near(c[s].strike, all[s].strike))),
            toeoffMs: Math.hypot(unseen[s].toeoff, spread(c => near(c[s].toeoff, all[s].toeoff))),
            contactMs: Math.hypot(unseen[s].strike, unseen[s].toeoff, spread(c => near(c[s].toeoff - c[s].strike, all[s].toeoff - all[s].strike)))
        };
        if (Math.max(out[s].strikeMs, out[s].toeoffMs) > AGREE_MS) return null;
    }
    return out;
}

/** Strides a clip must hold before its rhythm alone may divide it. */
const MIN_RHYTHM = 6;
/** Landing and leaving after a foot was farthest forward, in turns, when only the
 *  swing of the legs is known; and how little that says, one sigma, ms. */
const ROUGHLY = { strike: 0.05, toeoff: 0.36, ms: 60 };

/**
 * Where the feet were seen too poorly to say when any of them landed, the legs
 * still go to and fro. That divides the clip into strides, and no more: the
 * moments here are only good for what does not depend on them
 * (`WITHOUT_LANDINGS` in metrics/compute.js).
 * @returns same shape as `pooledContacts`, without a belt speed
 */
export function rhythmOnly(cond, { legPx }) {
    const beat = strideRhythm(cond, legPx);
    if (!beat) return null;
    const { hz, phase } = beat, strides = (phase[cond.n - 1] - phase[0]) / TURN, out = { hz, phase, strides };
    if (strides < MIN_RHYTHM) return null;
    for (let f = 1; f < cond.n; f++) if (!(phase[f] > phase[f - 1])) return null;
    for (const s of ['L', 'R']) {
        const x = (cond.kp['ankle' + s].seen || cond.kp['ankle' + s]).x, hip = cond.kp.hipMid.x;
        let c = 0, q = 0;
        for (let f = 0; f < cond.n; f++) { const v = x[f] - hip[f]; if (Number.isFinite(v)) { c += v * Math.cos(phase[f]); q += v * Math.sin(phase[f]); } }
        const front = Math.atan2(q, c);
        out[s] = { strike: front + ROUGHLY.strike * TURN, toeoff: front + ROUGHLY.toeoff * TURN, strikeMs: ROUGHLY.ms, toeoffMs: ROUGHLY.ms };
    }
    return Math.abs(Math.abs(near(out.R.strike - out.L.strike, 0)) - Math.PI) < 0.2 * Math.PI ? out : null;
}

/**
 * The moments of the average stride, in every stride of the clip.
 * @returns {{strikes: import('../types.js').GaitEvent[], toeoffs: import('../types.js').GaitEvent[]}}
 */
export function eventsFrom(pooled, t, shape = shapeMs()) {
    const { phase } = pooled, n = t.length, strikes = [], toeoffs = [];
    const when = (at, make) => {
        for (let k = Math.ceil((phase[0] - at) / TURN), f = 1; at + k * TURN <= phase[n - 1]; k++) {
            while (phase[f] < at + k * TURN) f++;
            make(t[f - 1] + (t[f] - t[f - 1]) * (at + k * TURN - phase[f - 1]) / (phase[f] - phase[f - 1]));
        }
    };
    for (const side of ['L', 'R']) {
        const q = pooled[side], event = (kind, ms) => time => ({
            kind, side, t: time, spreadMs: Math.hypot(ms, shape[kind]), sigmaMs: Math.hypot(ms, shape[kind]), rangeMs: 0,
            weight: 2, nEff: 1, methods: ['pooled'] });
        when(q.strike, time => strikes.push(event('strike', q.strikeMs)(time)));
        when(q.toeoff, time => toeoffs.push(event('toeoff', q.toeoffMs)(time)));
    }
    const early = (a, b) => a.t - b.t;
    return { strikes: strikes.sort(early), toeoffs: toeoffs.sort(early), stepHz: 2 * pooled.hz };
}

/** An angle, taken to the turn nearest another one. */
const near = (a, b) => a + TURN * Math.round((b - a) / TURN);

/** The slow part of a track: the mean over one stride around every frame. */
function drift(x, t, T) {
    const n = x.length, out = new Float64Array(n).fill(NaN), all = [];
    for (let f = 0; f < n; f++) {
        let s = 0, w = 0;
        for (let g = f; g >= 0 && t[f] - t[g] <= T / 2; g--) if (Number.isFinite(x[g])) { s += x[g]; w++; }
        for (let g = f + 1; g < n && t[g] - t[f] <= T / 2; g++) if (Number.isFinite(x[g])) { s += x[g]; w++; }
        if (w > 3) { out[f] = s / w; all.push(out[f]); }
    }
    const mid = median(all);
    for (let f = 0; f < n; f++) out[f] -= mid;
    return out;
}

/** Largest hole between samples within `wide` of a place in the stride. */
function hole(list, at, wide) {
    const d = list.map(p => near(p.at, at) - at).filter(v => Math.abs(v) <= wide).sort((a, b) => a - b);
    let last = -wide, most = 0;
    for (const v of [...d, wide]) { most = Math.max(most, v - last); last = v; }
    return most;
}

function random(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let q = Math.imul(a ^ (a >>> 15), 1 | a); q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q; return ((q ^ (q >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Landing and leaving of both feet. `about`: an answer to stay near, for the
 * repeats.
 */
function contacts(points, hz, about = null) {
    const out = {};
    const w = TURN * hz;                        // radians per second
    const rides = {};
    for (const s of ['L', 'R']) {
        const start = about ? { from: about[s].strike, to: about[s].toeoff - LEAVES_LATER_S * w } : stance(points['toe' + s], points['heel' + s], w);
        if (!start) return null;
        rides[s] = start;
    }
    const toes = pair(ride(points.toeL, rides.L, w, true), ride(points.toeR, rides.R, w, true), w);
    if (!toes) return null;
    const heels = pair(ride(points.heelL, rides.L, w, false), ride(points.heelR, rides.R, w, false), w);
    ['L', 'R'].forEach((s, k) => {
        const toe = toes[k], heel = heels && heels[k], heelFirst = heel && heel.from < toe.from;
        out[s] = { strike: heelFirst ? heel.from : toe.from, toeoff: toe.to + LEAVES_LATER_S * w, first: heelFirst ? 'heel' : 'toe', speed: toe.speed };
    });
    out.speed = (out.L.speed + out.R.speed) / 2;
    return out;
}

/** Roughly when the foot is down: where it is lowest while it goes backward. */
function stance(toe, heel, w) {
    const B = 36, bins = Array.from({ length: B }, () => ({ x: [], y: [] })), b = p => Math.min(B - 1, Math.floor(p.at / TURN * B));
    for (const p of toe) { bins[b(p)].x.push(p.x); bins[b(p)].y.push(p.y); }
    for (const p of heel) bins[b(p)].y.push(p.y);
    const x = bins.map(q => median(q.x)), y = bins.map(q => median(q.y));
    let best = null;
    const L = Math.round(0.28 * B);
    for (let i = 0; i < B; i++) {
        let sum = 0, back = 0, count = 0;
        for (let k = 0; k < L; k++) { const j = (i + k) % B, q = (j + 1) % B; if (Number.isFinite(y[j])) { sum += y[j]; count++; } if (x[q] < x[j]) back++; }
        if (count < 0.6 * L || back < 0.7 * L) continue;
        const v = sum / count;
        if (!best || v < best.v) best = { v, i };
    }
    return best && { from: best.i / B * TURN, to: (best.i + L) / B * TURN };
}

/**
 * The stretch in which one point of the foot rides the belt: x runs back at a
 * constant speed, y follows a gentle curve. Before it the point comes down
 * onto that line, after it the point bends away.
 *
 * Returns the tries, not the answer: `look(round, a, b)` lists pairs of moments
 * around one with what each leaves unexplained, and `pair` chooses.
 */
function ride(list, start, w, leaving) {
    const mid = (start.from + start.to) / 2, half = 0.42 * TURN;
    const near1 = list.map(p => ({ d: near(p.at, mid) - mid, x: p.x, y: p.y, w: p.w || 1 })).filter(p => Math.abs(p.d) < half);
    if (near1.length < 40) return null;
    /* single mistakes, against the median of the neighbors */
    near1.sort((a, b) => a.d - b.d);
    const miss = near1.map((p, i) => {
        const q = near1.slice(Math.max(0, i - 7), i + 8), mx = median(q.map(r => r.x)), my = median(q.map(r => r.y));
        return Math.hypot(p.x - mx, p.y - my);
    });
    const usual = Math.max(0.004, median(miss) * 1.2);
    const pts = near1.map((p, i) => ({ ...p, w: p.w / (1 + (miss[i] / (2.5 * usual)) ** 4) }));
    /* 1, speed, coming down (2), bending away, and for the height a gentle curve */
    const M = 6, A = new Float64Array(M * M), X = new Float64Array(M), Y = new Float64Array(M), u = new Float64Array(M);
    let lo = 0, hi = 0;
    /* every pair is judged on the same samples; else the pair that looks at
       the easiest ones wins */
    const cost = (a, b) => {
        A.fill(0); X.fill(0); Y.fill(0);
        let xx = 0, yy = 0, W = 0;
        const c = (a + b) / 2;
        for (const p of pts) {
            if (p.d < lo) continue;
            if (p.d > hi) break;
            const q = p.d - c, e = Math.max(0, a - p.d), l = Math.max(0, p.d - b);
            u[0] = 1; u[1] = q; u[2] = e; u[3] = e * e; u[4] = l * l; u[5] = q * q;
            for (let i = 0; i < M; i++) { const g = p.w * u[i]; for (let j = i; j < M; j++) A[i * M + j] += g * u[j]; X[i] += g * p.x; Y[i] += g * p.y; }
            xx += p.w * p.x * p.x; yy += p.w * p.y * p.y; W += p.w;
        }
        for (let i = 0; i < M; i++) for (let j = 0; j < i; j++) A[i * M + j] = A[j * M + i];
        const fx = solve(A, X, M - 1, M);
        A[5 * M + 5] += RIDE.firm * W;
        const fy = solve(A, Y, M, M);
        if (!fx || !fy) return null;
        /* down is down: a point still this far above its ride has not landed */
        const d = a - c;
        if (fy[1] * d + fy[5] * d * d > LANDS_WITHIN) return null;
        let ex = xx, ey = yy;
        for (let i = 0; i < M; i++) { if (i < M - 1) ex -= fx[i] * X[i]; ey -= fy[i] * Y[i]; }
        return { v: (ex + ey) / W, speed: -fx[1], W };
    };
    const least = (leaving ? 0.14 : 0.06) * TURN;
    return {
        leaving, mid, a: start.from - mid, b: start.to - mid,
        look([r, h, far], a, b) {
            lo = a - (RIDE.before + r) * TURN; hi = b + (RIDE.after + (leaving ? r + far : -0.04)) * TURN;
            const tries = [], b0 = leaving ? b - r * TURN : a + least, b1 = b + r * TURN;
            for (let x = a - r * TURN; x <= a + r * TURN + 1e-9; x += h * TURN) for (let y = b0; y <= b1 + 1e-9; y += Math.max(h, leaving ? 0 : 0.02) * TURN) {
                if (y - x < least || y - x > 0.5 * TURN) continue;
                const c = cost(x, y);
                if (c && c.v > 0) tries.push({ a: x, b: y, v: c.v, speed: c.speed, W: c.W });
            }
            return tries;
        }
    };
}

/** How far around, how finely, and how much farther past the leaving, in turns. */
const ROUNDS = [[0.12, 0.02, RIDE.wide], [0.06, 0.01, RIDE.wide * 0.6], [0.03, 0.006, 0], [0.012, 0.003, 0]];

/**
 * Both feet at once: of all tries of the one and all tries of the other, the
 * two that explain their points best while belonging to one runner on one belt.
 */
function pair(left, right, w) {
    if (!left || !right) return null;
    const feet = [left, right], at = feet.map(q => ({ a: q.a, b: q.b }));
    for (const round of ROUNDS) {
        const tries = feet.map((q, k) => q.look(round, at[k].a, at[k].b));
        if (!tries[0].length || !tries[1].length) return null;
        for (const list of tries) {
            let v0 = Infinity;
            for (const c of list) v0 = Math.min(v0, c.v);
            for (const c of list) c.bad = (c.v / v0 - 1) * c.W / PAIR.free;
        }
        /* only what could still win: the best of each foot sets the bar */
        let best = null, bar = Infinity;
        for (const x of tries[0]) {
            if (x.bad >= bar) continue;
            for (const y of tries[1]) {
                let sum = x.bad + y.bad;
                if (sum >= bar) continue;
                const apart = near(right.mid + y.a - left.mid - x.a, 0);
                sum += ((Math.abs(apart) - Math.PI) / (PAIR.apart * w)) ** 2;
                if (left.leaving) {
                    sum += ((y.b - y.a - x.b + x.a) / (PAIR.down * w)) ** 2;
                    sum += (2 * (y.speed - x.speed) / ((x.speed + y.speed) * PAIR.speed)) ** 2;
                }
                if (sum < bar) { bar = sum; best = [x, y]; }
            }
        }
        if (!best) return null;
        best.forEach((c, k) => { at[k] = { a: c.a, b: c.b, speed: c.speed }; });
    }
    return feet.map((q, k) => ({ from: near(q.mid + at[k].a, q.mid), to: near(q.mid + at[k].b, q.mid), speed: at[k].speed }));
}

/** Symmetric positive system, the leading m of M unknowns; null if singular. */
function solve(A, y, m, M) {
    const L = new Float64Array(m * m), out = new Float64Array(m);
    for (let i = 0; i < m; i++) for (let j = 0; j <= i; j++) {
        let s = A[i * M + j] + (i === j ? 1e-7 * (1 + A[i * M + i]) : 0);
        for (let k = 0; k < j; k++) s -= L[i * m + k] * L[j * m + k];
        if (i === j) { if (!(s > 0)) return null; L[i * m + i] = Math.sqrt(s); } else L[i * m + j] = s / L[j * m + j];
    }
    for (let i = 0; i < m; i++) { let s = y[i]; for (let k = 0; k < i; k++) s -= L[i * m + k] * out[k]; out[i] = s / L[i * m + i]; }
    for (let i = m - 1; i >= 0; i--) { let s = out[i]; for (let k = i + 1; k < m; k++) s -= L[k * m + i] * out[k]; out[i] = s / L[i * m + i]; }
    return out;
}
