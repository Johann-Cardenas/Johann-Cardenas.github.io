/* ============================================================
   Stride Lab — several looks at a frame, one skeleton.

   The pose model answers each frame on its own, and in a side view
   it makes one mistake again and again: for a frame or three around
   foot strike and early swing it puts BOTH legs on the same leg.
   The limb it draws there is anatomically fine (right lengths, high
   confidence), so neither a confidence gate nor a bone-length gate
   can see it, and a low-pass filter smears it into the neighbors.

   Two things can see it: a second look at the same frame (a crop,
   its mirror image) usually gets it right, and a leg does not jump
   to the other leg and back in a tenth of a second.

   So: every look proposes its limbs, for either side. For each limb
   the cheapest path through the whole clip is found by dynamic
   programming, where a path may also say "not seen" for a moment.
   Looks that agree with the path are averaged; the rest are thrown
   away. Every output point is an average of points the model really
   reported in that frame. When none of them fits, the point is
   MISSING (visibility 0), never invented.
   ============================================================ */

import { CANONICAL, VISIBILITY_GATE, median } from '../types.js';

const K = CANONICAL.length;
const at = Object.fromEntries(CANONICAL.map((n, i) => [n, i]));

/** Limbs that get confused with their twin, root first. */
const LIMBS = [
    { root: 'hip', chain: ['knee', 'ankle'], carry: ['heel', 'toe', 'footOuter'] },
    { root: 'shoulder', chain: ['elbow', 'wrist'], carry: ['hand'] }
];

/** Costs, per 1/30 s of clip so that they mean the same at any frame rate. */
const COST = {
    otherSide: 1.2,      // taking the limb the model called by the other name
    collapsed: 1.6,      // a look with both limbs in one place is wrong about one of them
    unsure: 1.2,         // times (1 - confidence)
    alone: 0.8,          // times the share of looks that say something else
    skip: 2.4,           // "not seen"
    speed: 1.0           // times (speed / SPEED)^2, up to JUMP
};
const JUMP = 14;
/** Limb lengths per second, relative to the body: a brisk swing. */
const SPEED = 6;
/** Longest stretch a limb may go unseen inside one path, seconds. */
const MAX_UNSEEN_S = 0.2;
/** Looks this close (in limb lengths) saw the same limb. */
const AGREE = 0.12;

/**
 * @param {{xy:Float64Array, vis:Float64Array}[]} looks  canonical buffers,
 *        [frame][kp][2] and [frame][kp]; a frame a look did not cover has vis 0
 * @param {{n:number, t:Float64Array, width:number, height:number}} meta
 * @returns {{xy:Float64Array, vis:Float64Array, stats:Object}}
 */
export function fuseLooks(looks, meta) {
    const { n, t, width, height } = meta;
    const xy = new Float64Array(n * K * 2).fill(NaN), vis = new Float64Array(n * K);
    const px = (look, f, k) => look.xy[(f * K + k) * 2] * width;
    const py = (look, f, k) => look.xy[(f * K + k) * 2 + 1] * height;
    const seen = (look, f, k) => look.vis[f * K + k] > 0
        && Number.isFinite(look.xy[(f * K + k) * 2]) && Number.isFinite(look.xy[(f * K + k) * 2 + 1]);
    const put = (f, k, x, y, v) => {
        xy[(f * K + k) * 2] = x / width; xy[(f * K + k) * 2 + 1] = y / height;
        vis[f * K + k] = Math.min(1, Math.max(0, v));
    };

    /* ---- body scale: hip-knee-ankle length, over everything seen well --- */
    const limbLength = (limb, side) => {
        const [r, a, b] = [at[limb.root + side], at[limb.chain[0] + side], at[limb.chain[1] + side]];
        const upper = [], lower = [];
        for (const look of looks) for (let f = 0; f < n; f++) {
            if (!seen(look, f, r) || !seen(look, f, a) || !seen(look, f, b)) continue;
            if (Math.min(look.vis[f * K + r], look.vis[f * K + a], look.vis[f * K + b]) < VISIBILITY_GATE) continue;
            upper.push(Math.hypot(px(look, f, r) - px(look, f, a), py(look, f, r) - py(look, f, a)));
            lower.push(Math.hypot(px(look, f, a) - px(look, f, b), py(look, f, a) - py(look, f, b)));
        }
        return upper.length ? median(upper) + median(lower) : NaN;
    };
    const legs = ['L', 'R'].map(s => limbLength(LIMBS[0], s)).filter(Number.isFinite);
    const leg = legs.length ? Math.max(...legs) : NaN;

    /* ---- head, trunk and roots: the looks rarely disagree, so a robust
       average is enough --------------------------------------------------- */
    const inLimb = new Set(LIMBS.flatMap(l => ['L', 'R'].flatMap(s => [...l.chain, ...l.carry].map(c => at[c + s]))));
    for (let k = 0; k < K; k++) {
        if (inLimb.has(k)) continue;
        for (let f = 0; f < n; f++) {
            const p = [];
            for (const look of looks) if (seen(look, f, k)) p.push([px(look, f, k), py(look, f, k), look.vis[f * K + k]]);
            if (p.length) put(f, k, ...robustMean(p, Number.isFinite(leg) ? AGREE * leg : Infinity));
        }
    }

    const stats = { looks: looks.length, frames: n, corrected: { L: 0, R: 0 }, withheld: { L: 0, R: 0 } };
    if (!(n > 0)) return { xy, vis, stats };

    for (const limb of LIMBS) {
        const size = Math.max(...['L', 'R'].map(s => limbLength(limb, s)).filter(Number.isFinite));
        for (const side of ['L', 'R']) {
            const other = side === 'L' ? 'R' : 'L';
            const names = [...limb.chain, ...limb.carry];
            if (!(size > 0)) { copyFirst(limb, side); continue; }
            const cands = new Array(n);
            for (let f = 0; f < n; f++) cands[f] = propose(f, limb, side, other, size);
            const path = cheapestPath(cands, t, size);
            for (let f = 0; f < n; f++) {
                const c = path[f] >= 0 ? cands[f][path[f]] : null;
                if (!c) {
                    if (limb.root === 'hip' && cands[f].length) stats.withheld[side]++;
                    continue;
                }
                const same = cands[f].filter(q => apart(q, c) < AGREE * size);
                if (limb.root === 'hip' && (c.label !== side || !same.some(q => q.look === 0 && q.label === side))) stats.corrected[side]++;
                for (const name of names) {
                    const p = [];
                    for (const q of same) {
                        const k = at[name + q.label], look = looks[q.look];
                        if (k != null && seen(look, f, k)) p.push([px(look, f, k), py(look, f, k), look.vis[f * K + k]]);
                    }
                    if (p.length) put(f, at[name + side], ...robustMean(p, AGREE * size));
                }
            }
        }
    }
    return { xy, vis, stats };

    /** Every limb any look offers for this side in this frame. */
    function propose(f, limb, side, other, size) {
        const out = [];
        const rx = xy[(f * K + at[limb.root + side]) * 2] * width, ry = xy[(f * K + at[limb.root + side]) * 2 + 1] * height;
        if (!Number.isFinite(rx)) return out;
        looks.forEach((look, l) => {
            const point = (name) => seen(look, f, at[name])
                ? [px(look, f, at[name]) - rx, py(look, f, at[name]) - ry, look.vis[f * K + at[name]]] : null;
            const both = [side, other].map(s => limb.chain.map(c => point(c + s)));
            const collapsed = both[0][1] && both[1][1]
                && Math.hypot(both[0][1][0] - both[1][1][0], both[0][1][1] - both[1][1][1]) < 0.1 * size;
            both.forEach((c, i) => {
                if (!c[0] || !c[1]) return;
                const conf = 0.4 * c[0][2] + 0.6 * c[1][2];
                out.push({
                    look: l, label: i ? other : side, a: c[0], b: c[1],
                    cost: (i ? COST.otherSide : 0) + (collapsed ? COST.collapsed : 0) + COST.unsure * (1 - conf)
                });
            });
        });
        /* agreement between looks on the same label */
        for (const c of out) {
            const peers = out.filter(q => q.label === c.label);
            c.cost += COST.alone * (1 - peers.filter(q => apart(q, c) < AGREE * size).length / peers.length);
        }
        return out;
    }

    function copyFirst(limb, side) {
        for (const name of [...limb.chain, ...limb.carry]) for (let f = 0; f < n; f++) {
            const k = at[name + side];
            const look = looks.find(q => k != null && seen(q, f, k));
            if (look) put(f, k, px(look, f, k), py(look, f, k), look.vis[f * K + k]);
        }
    }
}

const apart = (p, q) => Math.max(Math.hypot(p.a[0] - q.a[0], p.a[1] - q.a[1]), Math.hypot(p.b[0] - q.b[0], p.b[1] - q.b[1]));

/**
 * Cheapest way through the clip: one candidate per frame, or none.
 * Speed is charged between consecutive SEEN frames over the time that really
 * passed, so a path can step over a bad moment without forgetting where the
 * limb was.
 */
function cheapestPath(cands, t, size) {
    const n = cands.length;
    const best = new Array(n), from = new Array(n);
    const step = median(Array.from({ length: Math.max(0, n - 1) }, (_, i) => t[i + 1] - t[i])) || 1 / 30;
    const unit = Math.min(1.5, step * 30);
    const reach = Math.max(1, Math.ceil(MAX_UNSEEN_S / step));
    /* cost of arriving at frame f having ended an earlier run anywhere: keeps
       a long absence possible (the runner leaves the frame and returns) */
    let closed = 0, closedAt = [-1, -1];
    const closedAll = [];
    for (let f = 0; f < n; f++) {
        closedAll[f] = { cost: closed, at: closedAt };
        best[f] = new Float64Array(cands[f].length);
        from[f] = new Array(cands[f].length);
        cands[f].forEach((c, i) => {
            let b = closed + (closedAt[0] < 0 ? 0 : JUMP), src = closedAt;
            for (let g = 1; g <= reach && f - g >= 0; g++) {
                const dt = t[f] - t[f - g], skipped = (g - 1) * COST.skip * unit;
                if (skipped >= b) break;
                cands[f - g].forEach((p, j) => {
                    const v = Math.max(
                        0.8 * Math.hypot(c.a[0] - p.a[0], c.a[1] - p.a[1]),
                        Math.hypot(c.b[0] - p.b[0], c.b[1] - p.b[1])) / size / dt / SPEED;
                    const total = best[f - g][j] + skipped + Math.min(JUMP, COST.speed * v * v * unit * g);
                    if (total < b) { b = total; src = [f - g, j]; }
                });
            }
            best[f][i] = b + c.cost * unit;
            from[f][i] = src;
        });
        closed += COST.skip * unit;
        for (let i = 0; i < cands[f].length; i++) if (best[f][i] < closed) { closed = best[f][i]; closedAt = [f, i]; }
    }
    const path = new Int32Array(n).fill(-1);
    let [f, i] = closedAt;
    while (f >= 0) { path[f] = i; [f, i] = from[f][i]; }
    return path;
}

/**
 * Confidence-weighted mean of the points near their own median. A point one
 * look was sure of and another put in the same place keeps the surer
 * confidence: two views of a frame agreeing is evidence neither has alone.
 */
function robustMean(p, radius) {
    if (p.length === 1) return p[0];
    const mx = median(p.map(q => q[0])), my = median(p.map(q => q[1]));
    let near = p.filter(q => Math.hypot(q[0] - mx, q[1] - my) <= radius);
    if (!near.length) near = [p.reduce((a, b) => (b[2] > a[2] ? b : a))];
    let sx = 0, sy = 0, sv = 0, sw = 0;
    const surest = Math.max(...near.map(q => q[2]));
    for (const [x, y, v] of near) { const w = 0.05 + v; sx += w * x; sy += w * y; sv += v; sw += w; }
    return [sx / sw, sy / sw, near.length > 1 ? 0.5 * (surest + sv / near.length) : sv];
}
