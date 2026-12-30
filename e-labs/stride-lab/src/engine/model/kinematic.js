/* ============================================================
   Stride Lab — the movement model.

   Until v1.1 every angle was read straight off the landmarks: three
   points, one angle, every frame on its own. That treats the body as
   a cloud of dots and lets each dot's error land in full on whatever
   it touches. The body is a linkage, and a pose estimate that says
   otherwise is wrong in a way a constraint can correct.

   v1.1 put a flat skeleton of 14 degrees of freedom on it. A body
   that cannot turn has its own error, though: when the pelvis turns,
   the hip joints move by centimeters, and a flat model reads that as
   thigh angle. On a runner built in three dimensions and seen without
   any noise it missed the knee by 2 degrees, the ankle by 4 and the
   arms by 11. v1.5 lets go of what really moves:

     26 degrees of freedom per frame
       position (2), trunk, head                                  4
       pelvis: turn and list, shoulders: turn and list            4
       each leg: thigh, shank, foot, toes                         8
       each arm: upper arm, forearm, hand                         6
       each arm: how far upper arm and forearm reach out of
                 the plane of travel                              4
     2 for the clip: a camera that did not stand square (calib/plane.js)

   and solves the whole clip at once (`wholeclip.js`), because one
   picture alone does not hold that many.

   Turn and list come from how far the left and right hip (shoulder)
   stand apart, reach from how short the arm looks. All of these are
   first-order in a side view. What is not is left out: a leg swinging
   sideways by 5 degrees looks 0.4 % shorter, and no amount of solving
   finds that in a phone clip.

   Segment lengths are measured from THIS runner's clip as a robust
   median, never taken from a table. The two half widths are the
   exception, a side view does not show them: they turn centimeters
   into degrees of turn, and do not touch any other angle.
   ============================================================ */

import { median, DEG } from '../types.js';
import { derivativeFinite, missingFraction } from '../signal/filter.js';
import { travelPlane, toPlane } from '../calib/plane.js';
import { compile, solveWholeClip } from './wholeclip.js';

/* ---------------- Generalized coordinates ---------------- */

/** Index of each degree of freedom. Angles are ABSOLUTE orientations in the
    conditioned frame (+x = direction of travel, +y = up), radians, CCW from +x;
    toe and hand are relative to foot and forearm; reach is a change of length. */
export const Q = {
    px: 0, py: 1, trunk: 2, head: 3,
    thighL: 4, shankL: 5, footL: 6,
    thighR: 7, shankR: 8, footR: 9,
    upperArmL: 10, forearmL: 11,
    upperArmR: 12, forearmR: 13,
    /* v1.5 */
    pelvisTurn: 14, pelvisList: 15, thoraxTurn: 16, thoraxList: 17,
    toeL: 18, toeR: 19, handL: 20, handR: 21,
    upperArmReachL: 22, forearmReachL: 23, upperArmReachR: 24, forearmReachR: 25
};
export const NQ = 26;
/** The flat model of v1.1 was the first 14 of these. */
export const NQ_FLAT = 14;

/**
 * The segment tree, for calibration and for knowing what depends on what.
 *
 * `origin`  the landmark at which the segment's frame is anchored
 * `axis`    the landmark (or [from, to] pair) that fixes the frame's x axis
 * `points`  observed landmarks that belong to this segment
 */
export const MODEL_SEGMENTS = [
    { id: 'trunk', parent: null, origin: 'hipMid', axis: 'shoulderMid', points: ['hipL', 'hipR', 'shoulderL', 'shoulderR'], virtual: ['pelvis', 'neck'] },
    { id: 'head', parent: 'trunk', origin: 'shoulderMid', axis: 'headCenter', points: ['earL', 'earR', 'nose'], virtual: ['headCenter'] },
    ...['L', 'R'].flatMap(s => [
        { id: 'thigh' + s, parent: 'trunk', origin: 'hip' + s, axis: 'knee' + s, points: ['knee' + s], virtual: [] },
        { id: 'shank' + s, parent: 'thigh' + s, origin: 'knee' + s, axis: 'ankle' + s, points: ['ankle' + s], virtual: [] },
        /* The foot's frame is anchored at the ankle but its axis is the
           heel-to-toe line of a flat foot, so its orientation IS the plantar
           line: a flat foot under a vertical shank reads zero by definition. */
        { id: 'foot' + s, parent: 'shank' + s, origin: 'ankle' + s, axis: ['heel' + s, 'toe' + s], points: ['heel' + s, 'toe' + s], virtual: ['ball' + s] },
        { id: 'upperArm' + s, parent: 'trunk', origin: 'shoulder' + s, axis: 'elbow' + s, points: ['elbow' + s], virtual: [] },
        { id: 'forearm' + s, parent: 'upperArm' + s, origin: 'elbow' + s, axis: 'wrist' + s, points: ['wrist' + s, 'hand' + s], virtual: [] }
    ])
];
const BY_ID = Object.fromEntries(MODEL_SEGMENTS.map(s => [s.id, s]));
export const MODEL_LANDMARKS = MODEL_SEGMENTS.flatMap(s => s.points);
const chainOf = id => { const out = []; for (let s = BY_ID[id]; s; s = BY_ID[s.parent]) out.unshift(s.id); return out; };
const CHAINS = Object.fromEntries(MODEL_SEGMENTS.map(s => [s.id, chainOf(s.id)]));

/* Fit settings. Exposed so the suite can state what it tested. */
export const IK = {
    /** a landmark must be present in this share of frames to calibrate from */
    minCalibrationShare: 0.25,
    /** no landmark is trusted to better than this share of leg length */
    noiseFloor: 0.002,
    /** ...and one that misses by less than this is never called a mistake */
    outlierFloor: 0.02,
    /** solve at no less than this rate; the landmarks hold nothing above 12 Hz */
    solveFps: 60,
    /** the longest stretch solved in one go, seconds, and how far two overlap:
        a frame says nothing about one a second away */
    stretchS: 20, overlapS: 1,
    /** half widths between the hip and shoulder landmarks, share of height;
        leg length is 0.491 of height */
    hipHalf: 0.070 / 0.491, shoulderHalf: 0.115 / 0.491,
    /** ball of the foot, share of heel to toe */
    ball: 0.72,
    /** a small freedom counts as measured when the picture settles this share
        of what was open about it */
    settled: 0.75
};

/**
 * Typical angular acceleration, rad/s2 (position: leg lengths/s2; reach: 1/s2),
 * and for the small freedoms how far they normally are from their middle.
 * Set to what running produces, then doubled: this may smooth what no body
 * does, never what a fast one does.
 */
const MOTION = {
    px: [12], py: [25], trunk: [25], head: [35], thigh: [110], shank: [280], foot: [400],
    upperArm: [110], forearm: [160],
    pelvisTurn: [40, 9 / DEG], pelvisList: [45, 6 / DEG], thoraxTurn: [40, 16 / DEG], thoraxList: [40, 6 / DEG],
    toe: [400, 9 / DEG], hand: [200, 7 / DEG], upperArmReach: [12, 0.10], forearmReach: [20, 0.16]
};
const motionOf = name => MOTION[name] || MOTION[name.slice(0, -1)];

/* ---------------- small helpers ---------------- */

const rot = (th, x, y) => { const c = Math.cos(th), s = Math.sin(th); return { x: c * x - s * y, y: s * x + c * y }; };
/* Arithmetic, never a loop: a loop that subtracts 2 pi until in range takes
   forever on a large or infinite input, and a hung tab is a worse failure than
   a NaN. */
const wrapPi = (a) => {
    if (!Number.isFinite(a)) return NaN;
    const v = a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
    return v === -Math.PI ? Math.PI : v;
};
export const wrapDeg = (a) => wrapPi(a / DEG) * DEG;

function obs(kp, name, f) {
    const t = kp[name];
    if (!t) return null;
    const x = t.x[f], y = t.y[f];
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/** Observed frame of a segment at frame f: origin point and axis angle. */
function observedFrame(kp, seg, f) {
    const o = obs(kp, seg.origin, f);
    if (!o) return null;
    let a, b;
    if (Array.isArray(seg.axis)) { a = obs(kp, seg.axis[0], f); b = obs(kp, seg.axis[1], f); }
    else { a = o; b = obs(kp, seg.axis, f); }
    if (!a || !b) return null;
    const dx = b.x - a.x, dy = b.y - a.y;
    if (!(Math.hypot(dx, dy) > 1e-6)) return null;
    return { o, th: Math.atan2(dy, dx) };
}

/* ---------------- Calibration ---------------- */

/**
 * The runner's own geometry: for every segment, the local coordinates of each
 * attached landmark, and the middle offset from the center line to each hip
 * and shoulder, as medians over the clip.
 *
 * Medians, not means: a pose estimator's failures are gross and occasional,
 * and a mean would let one hallucinated knee lengthen the thigh for the whole
 * clip.
 */
export function calibrateGeometry(cond) {
    const { kp, n } = cond;
    const local = {}, lengths = {}, missing = [], enough = Math.max(8, IK.minCalibrationShare * n);
    for (const seg of MODEL_SEGMENTS) {
        local[seg.id] = {};
        const frames = Array.from({ length: n }, (_, f) => observedFrame(kp, seg, f));
        const names = [...seg.points];
        if (typeof seg.axis === 'string' && !names.includes(seg.axis)) names.push(seg.axis);
        for (const name of names) {
            const xs = [], ys = [];
            for (let f = 0; f < n; f++) {
                const fr = frames[f], p = fr && obs(kp, name, f);
                if (!p) continue;
                const l = rot(-fr.th, p.x - fr.o.x, p.y - fr.o.y);
                xs.push(l.x); ys.push(l.y);
            }
            if (xs.length >= enough) local[seg.id][name] = { x: median(xs), y: median(ys) };
            else missing.push(name);
        }
        /* An axis landmark lies ON the axis by definition. */
        if (typeof seg.axis === 'string' && local[seg.id][seg.axis]) {
            const a = local[seg.id][seg.axis];
            local[seg.id][seg.axis] = { x: Math.hypot(a.x, a.y), y: 0 };
            lengths[seg.id] = local[seg.id][seg.axis].x;
        } else if (Array.isArray(seg.axis)) {
            const h = local[seg.id][seg.axis[0]], t = local[seg.id][seg.axis[1]];
            lengths[seg.id] = h && t ? Math.hypot(t.x - h.x, t.y - h.y) : NaN;
        }
    }
    const legPx = (lengths.thighL + lengths.shankL + lengths.thighR + lengths.shankR) / 2;
    const apart = {};
    for (const joint of ['hip', 'shoulder']) {
        const L = kp[joint + 'L'], R = kp[joint + 'R'], half = axis => {
            const v = [];
            for (let f = 0; f < n; f++) { const d = (L[axis][f] - R[axis][f]) / 2; if (Number.isFinite(d)) v.push(d); }
            return v.length ? median(v) : 0;
        };
        apart[joint] = { x: half('x'), y: half('y') };
    }
    return { local, lengths, missing, legPx, apart };
}

/** Every point of the body as a sum of parts (see `compile`). */
function bodyPoints(geom) {
    const out = [], { local, legPx, apart } = geom;
    const add = (name, from, part = {}) => {
        const p = { name, x: from.x + (part.x || 0), y: from.y + (part.y || 0), turns: [...from.turns, ...(part.turns || [])], sides: [...from.sides, ...(part.sides || [])] };
        out.push(p);
        return p;
    };
    const root = add('hipMid', { x: 0, y: 0, turns: [], sides: [] });
    add('pelvis', root);
    const trunk = local.trunk.shoulderMid;
    const neck = trunk && add('neck', root, { turns: [{ a: Q.trunk, x: trunk.x, y: 0 }] });
    if (neck) {
        add('shoulderMid', neck);
        for (const name of ['headCenter', 'earL', 'earR', 'nose']) {
            const l = local.head[name];
            if (l) add(name, neck, { turns: [{ a: Q.head, x: l.x, y: l.y }] });
        }
    }
    for (const s of ['L', 'R']) {
        const side = s === 'L' ? 1 : -1;
        const hip = add('hip' + s, root, { x: side * apart.hip.x, y: side * apart.hip.y, sides: [{ t: Q.pelvisTurn, l: Q.pelvisList, w: side * IK.hipHalf * legPx }] });
        const knee = add('knee' + s, hip, { turns: [{ a: Q['thigh' + s], x: local['thigh' + s]['knee' + s].x, y: 0 }] });
        const ankle = add('ankle' + s, knee, { turns: [{ a: Q['shank' + s], x: local['shank' + s]['ankle' + s].x, y: 0 }] });
        const foot = Q['foot' + s], h = local['foot' + s]['heel' + s], t = local['foot' + s]['toe' + s];
        if (h) add('heel' + s, ankle, { turns: [{ a: foot, x: h.x, y: h.y }] });
        if (h && t) {
            const bx = h.x + IK.ball * (t.x - h.x), by = h.y + IK.ball * (t.y - h.y);
            const ball = add('ball' + s, ankle, { turns: [{ a: foot, x: bx, y: by }] });
            add('toe' + s, ball, { turns: [{ a: foot, b: Q['toe' + s], x: t.x - bx, y: t.y - by }] });
        }
        if (!neck) continue;
        const shoulder = add('shoulder' + s, neck, { x: side * apart.shoulder.x, y: side * apart.shoulder.y, sides: [{ t: Q.thoraxTurn, l: Q.thoraxList, w: side * IK.shoulderHalf * legPx }] });
        const u = local['upperArm' + s]['elbow' + s], fa = local['forearm' + s]['wrist' + s], hd = local['forearm' + s]['hand' + s];
        if (!u) continue;
        const elbow = add('elbow' + s, shoulder, { turns: [{ a: Q['upperArm' + s], x: u.x, y: 0, reach: Q['upperArmReach' + s] }] });
        if (!fa) continue;
        const wrist = add('wrist' + s, elbow, { turns: [{ a: Q['forearm' + s], x: fa.x, y: 0, reach: Q['forearmReach' + s] }] });
        /* A hand landmark the backend does not provide puts the hand mass at the
           wrist, exactly as the center-of-mass model has always done. */
        add('hand' + s, wrist, hd ? { turns: [{ a: Q['forearm' + s], b: Q['hand' + s], x: hd.x - fa.x, y: hd.y }] } : {});
    }
    return out;
}

/** The segment whose loss takes a point with it. */
const OWNER = {};
for (const seg of MODEL_SEGMENTS) for (const name of [...seg.points, ...seg.virtual]) OWNER[name] = seg.id;
OWNER.hipMid = OWNER.shoulderMid = 'trunk';
/** What has to be seen for a small freedom to be anything but a guess. */
const NEEDS = {
    pelvisTurn: ['hipL', 'hipR'], pelvisList: ['hipL', 'hipR'], thoraxTurn: ['shoulderL', 'shoulderR'], thoraxList: ['shoulderL', 'shoulderR'],
    ...Object.fromEntries(['L', 'R'].flatMap(s => [
        ['toe' + s, ['ankle' + s, 'heel' + s, 'toe' + s]], ['hand' + s, ['elbow' + s, 'wrist' + s, 'hand' + s]],
        ['upperArmReach' + s, ['shoulder' + s, 'elbow' + s]], ['forearmReach' + s, ['elbow' + s, 'wrist' + s]]
    ]))
};

/* ---------------- The fit ---------------- */

/**
 * @param {import('../signal/condition.js').Conditioned} cond
 * @param {{view?:string, freedom?:'full'|'flat', camera?:boolean}} [opts]
 *   `freedom: 'flat'` holds the 12 new freedoms still, to measure what they buy
 */
export function fitKinematicModel(cond, opts = {}) {
    const { n, fps, cutoffHz } = cond;
    if (opts.view && opts.view !== 'sagittal') {
        return { available: false, reason: 'The movement model is fitted to side views only.' };
    }
    const camera = opts.camera === false ? { applied: false } : travelPlane(cond);
    const kp = camera.applied ? inPlane(cond, camera) : cond.kp;
    const geom = calibrateGeometry({ kp, n });
    const lost = ['kneeL', 'kneeR', 'ankleL', 'ankleR'].filter(nm => geom.missing.includes(nm));
    if (lost.length || !(geom.legPx > 0)) {
        return {
            available: false, geom,
            reason: `The model needs both legs to calibrate; ${lost.length ? lost.join(', ') : 'the leg lengths'} could not be measured often enough.`
        };
    }
    const leg = geom.legPx, points = bodyPoints(geom), body = compile(points, NQ);
    const isSeen = points.map(p => MODEL_LANDMARKS.includes(p.name) && !!kp[p.name] && !geom.missing.includes(p.name));

    /* ---- where each segment was seen, and a start for its angle ---- */
    const observed = {}, start = new Float64Array(n * NQ);
    const fill = (name, values, fallback) => {
        let last = -1;
        for (let f = 0; f < n; f++) {
            if (!Number.isFinite(values[f])) continue;
            for (let k = last + 1; k < f; k++) values[k] = last < 0 ? values[f] : values[last] + (values[f] - values[last]) * (k - last) / (f - last);
            last = f;
        }
        for (let k = last + 1; k < n; k++) values[k] = last < 0 ? fallback : values[last];
        for (let f = 0; f < n; f++) start[f * NQ + Q[name]] = values[f];
    };
    for (const seg of MODEL_SEGMENTS) {
        const seen = observed[seg.id] = new Uint8Array(n), th = new Float64Array(n).fill(NaN);
        let c = 0, s = 0;
        for (let f = 0; f < n; f++) {
            const fr = observedFrame(kp, seg, f);
            if (!fr) continue;
            seen[f] = 1; th[f] = fr.th; c += Math.cos(fr.th); s += Math.sin(fr.th);
        }
        /* No segment of a runner goes all the way round, so angles are taken
           about their own middle. Following them from frame to frame instead
           adds a full turn for every heel and toe that trade places. */
        const about = Math.atan2(s, c);
        for (let f = 0; f < n; f++) th[f] = about + wrapPi(th[f] - about);
        fill(seg.id, steady(th), defaultAngle(seg));
    }
    fill('px', Float64Array.from(kp.hipMid.x), 0);
    fill('py', Float64Array.from(kp.hipMid.y), 0);
    for (const [name, need] of Object.entries(NEEDS)) {
        observed[name] = Uint8Array.from({ length: n }, (_, f) => need.every(p => obs(kp, p, f)) ? 1 : 0);
    }

    /* ---- solve, on every frame or every few of a fast clip ---- */
    const every = Math.max(1, Math.floor(fps / IK.solveFps + 1e-6)), ns = Math.ceil(n / every), dt = every / fps;
    const thin = v => every === 1 ? v : Float64Array.from({ length: ns }, (_, j) => v[j * every]);
    const empty = new Float64Array(ns).fill(NaN);
    const seen = points.map((p, k) => isSeen[k] ? { x: thin(kp[p.name].x), y: thin(kp[p.name].y), trust: kp[p.name].guess ? thin(Float64Array.from(kp[p.name].guess, belief)) : null } : { x: empty, y: empty });
    const q0 = new Float64Array(ns * NQ);
    for (let j = 0; j < ns; j++) q0.set(start.subarray(j * every * NQ, (j * every + 1) * NQ), j * NQ);
    /* a low-passed error lasts for several frames, and counting them all as
       separate evidence would claim more than there is */
    const repeat = Math.max(1, 1 / (2 * cutoffHz * dt));
    const smooth = new Float64Array(NQ), neutral = new Float64Array(NQ);
    for (const [name, i] of Object.entries(Q)) {
        const [acc, usual] = motionOf(name);
        smooth[i] = 2 * cutoffHz / ((i < 2 ? leg * acc : acc) ** 2 * dt ** 3);
        neutral[i] = Math.min(1, dt / 0.15) / (usual || (i < 2 ? leg : 1)) ** 2;
        if (usual && opts.freedom === 'flat') neutral[i] = 1e9;
    }
    const fit = inStretches(ns, Math.round(IK.stretchS / dt), Math.round(IK.overlapS / dt), (from, to) => solveWholeClip({
        n: to - from, m: NQ, q: q0.slice(from * NQ, to * NQ), body, smooth, neutral, repeat,
        seen: seen.map(p => ({ x: p.x.subarray(from, to), y: p.y.subarray(from, to), trust: p.trust ? p.trust.subarray(from, to) : null })),
        noise: Float64Array.from(points, p => Math.max(IK.noiseFloor * leg, kp[p.name]?.noisePx || 0)),
        outlier: IK.outlierFloor * leg, reach: Math.round(0.3 / dt)
    }));
    const q = every === 1 ? fit.q : inBetween(fit.q, ns, every, n);

    /* ---- what was seen, and what was only held ---- */
    const held = {};
    for (const [name, was] of Object.entries(observed)) held[name] = longGaps(was, n);
    const lostAt = {};
    for (const seg of MODEL_SEGMENTS) {
        lostAt[seg.id] = Uint8Array.from({ length: n }, (_, f) => CHAINS[seg.id].some(id => held[id][f]) ? 1 : 0);
    }
    /* A segment that was not seen is carried through the gap, which is right for
       drawing (the rest of the body needs somewhere to hang from) and wrong for
       a MEASUREMENT. Everything that depends on it is missing there. */
    const coord = {}, rate = {};
    for (const [name, i] of Object.entries(Q)) {
        const mask = i < 2 ? lostAt.trunk : lostAt[name], own = held[name];
        coord[name] = Float64Array.from({ length: n }, (_, f) => mask?.[f] || own?.[f] ? NaN : q[f * NQ + i]);
        rate[name] = derivativeFinite(coord[name], 1 / fps, cutoffHz, fps);
    }

    /* ---- the points, and how far they are from what was seen ---- */
    const tracks = {}, measurementTracks = {}, residual = new Float64Array(n).fill(NaN), perLandmarkPct = {};
    const square = new Float64Array(n), count = new Float64Array(n);
    for (const p of points) tracks[p.name] = { x: new Float64Array(n), y: new Float64Array(n) };
    for (let f = 0; f < n; f++) {
        body.pose(q, f * NQ);
        for (const p of body.points) { const at = body.place(p, q, f * NQ); tracks[p.name].x[f] = at[0]; tracks[p.name].y[f] = at[1]; }
    }
    points.forEach((p, k) => {
        const tr = tracks[p.name], lose = lostAt[OWNER[p.name]];
        if (isSeen[k]) {
            let sum = 0, m = 0;
            for (let f = 0; f < n; f++) {
                const d2 = (tr.x[f] - kp[p.name].x[f]) ** 2 + (tr.y[f] - kp[p.name].y[f]) ** 2;
                if (Number.isFinite(d2) && !(kp[p.name].guess && kp[p.name].guess[f] & 1)) { sum += d2; m++; square[f] += d2; count[f]++; }
            }
            perLandmarkPct[p.name] = m ? 100 * Math.sqrt(sum / m) / leg : null;
        }
        measurementTracks[p.name] = { x: tr.x.map((v, f) => lose[f] ? NaN : v), y: tr.y.map((v, f) => lose[f] ? NaN : v) };
    });
    let framesFit = 0;
    for (let f = 0; f < n; f++) if (count[f] >= 6) { residual[f] = Math.sqrt(square[f] / count[f]); framesFit++; }

    /* ---- how well each freedom is known ---- */
    const { freedoms, used } = whatIsKnown(fit, ns, observed, every, coord);
    /* More freedom always fits better. The misses are scaled to what a flat
       model would have left of the same noise, or the limits set for it would
       wave everything through. */
    const seenPerFrame = 2 * median(count), left = m => 1 - Math.min(0.85, m / seenPerFrame);
    const fair = Math.sqrt(left(NQ_FLAT) / left(Math.max(NQ_FLAT, used)));
    const cameraOut = camera.applied ? camera : { ...camera, applied: false };
    return {
        available: true,
        geom, camera: cameraOut,
        coord, rate, held, observed, tracks, measurementTracks,
        residualPx: residual,
        fit: {
            /* RMS model-to-landmark distance, % of leg length, at the freedom of
               the flat model; `rawResidualPct` is the plain one */
            residualPct: fair * 100 * median(residual) / leg,
            residualP90Pct: fair * 100 * quantileOf(residual, 0.9) / leg,
            rawResidualPct: 100 * median(residual) / leg,
            perLandmarkPct, framesFit,
            iterations: fit.rounds, rejectedSteps: fit.rejected,
            coverage: framesFit / n,
            dof: NQ, clipDof: 2,
            measured: freedoms.filter(d => d.settled >= IK.settled).length,
            effectiveDof: used
        },
        freedoms,
        angles: jointAngles(coord, rate, n)
    };
}

/** A predicted point keeps the model from wandering and settles nothing. */
const belief = g => (g & 1 ? 0.1 : g ? 0.5 : 1);

/** The landmarks as a square camera would have seen them. */
function inPlane(cond, camera) {
    const kp = {};
    camera.x0 = median(Array.from(cond.kp.hipMid.x).filter(Number.isFinite));
    camera.y0 = median(Array.from(cond.kp.hipMid.y).filter(Number.isFinite));
    for (const [name, tr] of Object.entries(cond.kp)) {
        if (!tr || !tr.x) continue;
        const x = new Float64Array(cond.n), y = new Float64Array(cond.n);
        for (let f = 0; f < cond.n; f++) { const p = toPlane(camera, tr.x[f], tr.y[f], camera.x0, camera.y0); x[f] = p.x; y[f] = p.y; }
        kp[name] = { x, y, noisePx: tr.noisePx, guess: tr.guess };
    }
    return kp;
}

/**
 * A long recording is solved in stretches that overlap, and each frame is
 * taken from the stretch it lies deepest in. Memory then stops growing with
 * the length of the clip.
 */
function inStretches(n, longest, overlap, solveOne) {
    if (n <= 1.5 * longest) return solveOne(0, n);
    const parts = [], q = new Float64Array(n * NQ), count = Math.ceil(n / longest);
    for (let k = 0; k < count; k++) {
        const from = Math.round(k * n / count), to = Math.round((k + 1) * n / count);
        const a = Math.max(0, from - overlap), fit = solveOne(a, Math.min(n, to + overlap));
        q.set(fit.q.subarray((from - a) * NQ, (to - a) * NQ), from * NQ);
        parts.push({ a, to, known: fit.known, rounds: fit.rounds, rejected: fit.rejected });
    }
    return {
        q,
        rounds: Math.max(...parts.map(p => p.rounds)), rejected: parts.reduce((s, p) => s + p.rejected, 0),
        known: (f, picture) => { const p = parts.find(s => f < s.to); return p.known(f - p.a, picture); }
    };
}

/** Runs of more than three frames without the segment; shorter ones are bridged
    like the landmarks' own gaps. */
function longGaps(seen, n) {
    const mask = new Uint8Array(n);
    let run = 0;
    for (let f = 0; f <= n; f++) {
        if (f < n && !seen[f]) { run++; continue; }
        if (run > 3) mask.fill(1, f - run, f);
        run = 0;
    }
    return mask;
}

/** Middle of five, so that a start is never a single frame's mistake. */
function steady(v) {
    return v.map((x, f) => Number.isFinite(x) ? median(Array.from(v.subarray(Math.max(0, f - 2), f + 3)).filter(Number.isFinite)) : NaN);
}

/** Six-point polynomial through the solved frames, for the ones between them. */
function inBetween(q, ns, every, n) {
    const out = new Float64Array(n * NQ);
    for (let f = 0; f < n; f++) {
        const k = Math.min(6, ns), j = Math.min(ns - k, Math.max(0, Math.floor(f / every) - 2)), u = f / every - j;
        for (let a = 0; a < k; a++) {
            let w = 1;
            for (let b = 0; b < k; b++) if (b !== a) w *= (u - b) / (a - b);
            if (!w) continue;
            for (let i = 0; i < NQ; i++) out[f * NQ + i] += w * q[(j + a) * NQ + i];
        }
    }
    return out;
}

/**
 * The share of what was open about each freedom that the pictures settled, at
 * a few moments of the clip, with the spread that remains (degrees; reach in
 * percent) and the range the freedom moved through.
 */
function whatIsKnown(fit, ns, observed, every, coord) {
    const looks = [], step = Math.max(1, Math.floor(ns / 7)), open = fit.known(ns >> 1, false);
    for (let j = step; j < ns - step / 2 && looks.length < 6; j += step) { const k = fit.known(j); if (k) looks.push({ j, ...k }); }
    const freedoms = Object.entries(Q).map(([name, i]) => {
        const at = looks.filter(k => !observed[name] || observed[name][k.j * every]);
        const unit = i < 2 ? 1 : name.includes('Reach') ? 100 : DEG;
        const settled = !at.length || at.length < looks.length / 2 ? 0 : i < NQ_FLAT ? 1 : median(at.map(k => 1 - k.variance[i] / open.variance[i]));
        return {
            id: name, unit: i < 2 ? 'px' : name.includes('Reach') ? '%' : '°',
            settled, spread: at.length ? unit * Math.sqrt(median(at.map(k => k.variance[i]))) : NaN,
            range: unit * (quantileOf(coord[name], 0.95) - quantileOf(coord[name], 0.05))
        };
    });
    return { freedoms, used: looks.length ? median(looks.map(k => k.used)) : NQ };
}

function defaultAngle(seg) {
    if (seg.id === 'trunk' || seg.id === 'head') return Math.PI / 2;
    if (seg.id.startsWith('foot')) return 0;
    return -Math.PI / 2;
}

/**
 * Joint angles from the coordinates, degrees, in the sign conventions of
 * `metrics/angles.js` so a model angle and a direct angle can be compared.
 */
export function jointAngles(c, r, n) {
    const out = {};
    const mk = () => new Float64Array(n);
    const DOWN_OFFSET = Math.PI;   /* trunk axis points up; trunk-down = trunk - pi */
    out.trunkLean = mk();
    for (let f = 0; f < n; f++) out.trunkLean[f] = (Math.PI / 2 - c.trunk[f]) * DEG;
    for (const s of ['L', 'R']) {
        const th = c['thigh' + s], sh = c['shank' + s], ft = c['foot' + s];
        const ua = c['upperArm' + s], fa = c['forearm' + s];
        const a = {
            thigh: mk(), hipFlex: mk(), kneeFlex: mk(), ankle: mk(), shank: mk(),
            footPitch: mk(), shoulderFlex: mk(), elbowFlex: mk(),
            thighVel: mk(), kneeVel: mk(), hipVel: mk(), ankleVel: mk()
        };
        for (let f = 0; f < n; f++) {
            const td = c.trunk[f] - DOWN_OFFSET;
            /* thigh from the downward vertical, positive = knee ahead of hip */
            a.thigh[f] = wrapDeg((th[f] + Math.PI / 2) * DEG);
            a.hipFlex[f] = wrapDeg((th[f] - td) * DEG);
            a.kneeFlex[f] = wrapDeg((th[f] - sh[f]) * DEG);
            /* foot-plane ankle angle: 0 = plantar line perpendicular to the
               shank, positive = dorsiflexed (toe toward the shin) */
            a.ankle[f] = wrapDeg((ft[f] - sh[f]) * DEG - 90);
            /* shank from vertical, positive = knee behind ankle (angles.js) */
            a.shank[f] = wrapDeg((sh[f] + Math.PI / 2) * DEG);
            a.footPitch[f] = wrapDeg(ft[f] * DEG);
            a.shoulderFlex[f] = wrapDeg((ua[f] - td) * DEG);
            a.elbowFlex[f] = wrapDeg((fa[f] - ua[f]) * DEG);
            /* rates, deg/s */
            a.thighVel[f] = r['thigh' + s][f] * DEG;
            a.hipVel[f] = (r['thigh' + s][f] - r.trunk[f]) * DEG;
            a.kneeVel[f] = (r['thigh' + s][f] - r['shank' + s][f]) * DEG;
            a.ankleVel[f] = (r['foot' + s][f] - r['shank' + s][f]) * DEG;
        }
        out[s] = a;
    }
    return out;
}

function quantileOf(arr, q) {
    const v = Array.from(arr).filter(Number.isFinite).sort((a, b) => a - b);
    if (!v.length) return NaN;
    const pos = q * (v.length - 1), lo = Math.floor(pos), hi = Math.ceil(pos);
    return v[lo] + (v[hi] - v[lo]) * (pos - lo);
}

export { missingFraction };
