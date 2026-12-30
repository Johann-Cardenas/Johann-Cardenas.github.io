/* ============================================================
   Stride Lab — the skeleton as it is drawn.

   Measurements never come from here. The engine conditions its own
   tracks; this makes the drawing over the video steady: each joint
   is a short fit through the frames on BOTH sides of it, so it does
   not shimmer and does not lag, and a joint the camera lost for a
   moment is carried across the gap and marked as an estimate, which
   the overlay draws faint and hollow. Longer losses stay blank. A
   joint the engine placed itself while something hid it (pose/follow.js)
   is drawn the same faint way: it is an estimate too.
   ============================================================ */

import { CANONICAL } from '../engine/types.js';

/** Longest loss that is bridged. About a fifth of a stride. */
export const BRIDGE_S = 0.14;
/** Confidence given to a bridged joint: shown, never as sure (overlay SURE is 0.7). */
export const ESTIMATE_VIS = 0.45;
/** Half-width of the fit. Two frames at 30 and 60 fps. */
const HALF_S = 0.036;

/**
 * @param {{n:number,t:ArrayLike<number>,xy:ArrayLike<number>,vis:ArrayLike<number>,guessed?:ArrayLike<number>,width:number,height:number}} series
 *   with doubtful joints already masked (vis 0) by playbackReliability
 * @returns {{xy:Float64Array, vis:Float64Array, estimated:Uint8Array, lost:{L:Uint8Array,R:Uint8Array}}}
 *   `lost`: frames where a leg joint is neither seen nor bridged
 */
export function displayPose(series) {
    const K = CANONICAL.length, { n, t, xy, vis } = series;
    const out = Float64Array.from(xy), seen = Float64Array.from(vis), estimated = new Uint8Array(n * K);
    const lost = { L: new Uint8Array(n), R: new Uint8Array(n) };
    const legJoint = CANONICAL.map(name => (/^(hip|knee|ankle)[LR]$/.test(name) ? name.at(-1) : null));
    const valid = (f, c) => vis[f * K + c] >= 0.5 && Number.isFinite(xy[(f * K + c) * 2]) && Number.isFinite(xy[(f * K + c) * 2 + 1]);

    for (let c = 0; c < K; c++) {
        const prev = new Int32Array(n), next = new Int32Array(n);
        for (let f = 0, last = -1; f < n; f++) { if (valid(f, c)) last = f; prev[f] = last; }
        for (let f = n - 1, last = -1; f >= 0; f--) { if (valid(f, c)) last = f; next[f] = last; }
        for (let f = 0; f < n; f++) {
            const i = f * K + c, a = prev[f], b = next[f], here = a === f;
            if (!here && !(a >= 0 && b >= 0 && t[b] - t[a] <= BRIDGE_S)) {
                if (vis[i] < 0.5) { if (legJoint[c]) lost[legJoint[c]][f] = 1; }
                continue;
            }
            /* reach two samples past the gap on either side, so the bridge
               bends the way the joint was moving */
            const half = here ? HALF_S : (t[b] - t[a]) / 2 + 2 * HALF_S;
            let from = f, to = f;
            while (from > 0 && t[f] - t[from - 1] <= Math.max(half, 2.2 * (t[f] - t[f - 1]))) from--;
            while (to < n - 1 && t[to + 1] - t[f] <= Math.max(half, 2.2 * (t[f + 1] - t[f]))) to++;
            const fit = quadraticAt(t, xy, vis, K, c, from, to, f);
            if (fit) { out[i * 2] = fit[0]; out[i * 2 + 1] = fit[1]; }
            else if (!here) {
                const w = (t[f] - t[a]) / (t[b] - t[a]);
                for (const d of [0, 1]) out[i * 2 + d] = xy[(a * K + c) * 2 + d] * (1 - w) + xy[(b * K + c) * 2 + d] * w;
            }
            if (!here || series.guessed?.[i]) { estimated[i] = 1; seen[i] = ESTIMATE_VIS; }
            else seen[i] = steadyVis(vis, K, c, from, to);
        }
    }
    return { xy: out, vis: seen, estimated, lost };
}

/** Confidence averaged over the same window, so a joint does not blink between sure and unsure. */
function steadyVis(vis, K, c, from, to) {
    let s = 0, m = 0;
    for (let f = from; f <= to; f++) { const v = vis[f * K + c]; if (v >= 0.5) { s += v; m++; } }
    return m ? s / m : 0.5;
}

/** Weighted quadratic through the valid samples of a window, read at frame f. */
function quadraticAt(t, xy, vis, K, c, from, to, f) {
    const span = Math.max(t[f] - t[from], t[to] - t[f]) * 1.25;
    if (!(span > 0)) return null;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, m = 0;
    const r = [[0, 0, 0], [0, 0, 0]];
    let before = false, after = false;
    for (let g = from; g <= to; g++) {
        const i = g * K + c, x = xy[i * 2], y = xy[i * 2 + 1];
        if (!(vis[i] >= 0.5) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
        const u = (t[g] - t[f]) / span, w = (1 - Math.abs(u) ** 3) ** 3;
        if (u < 0) before = true; if (u > 0) after = true;
        s0 += w; s1 += w * u; s2 += w * u * u; s3 += w * u ** 3; s4 += w * u ** 4; m++;
        for (const [d, v] of [[0, x], [1, y]]) { r[d][0] += w * v; r[d][1] += w * u * v; r[d][2] += w * u * u * v; }
    }
    /* one-sided windows extrapolate: leave the ends as measured */
    if (m < 4 || !before || !after) return null;
    const a = s2 * s4 - s3 * s3, b = s2 * s3 - s1 * s4, d = s1 * s3 - s2 * s2;
    const det = s0 * a + s1 * b + s2 * d;
    if (!(Math.abs(det) > 1e-9 * s0 ** 3)) return null;
    return r.map(q => (q[0] * a + q[1] * b + q[2] * d) / det);
}
