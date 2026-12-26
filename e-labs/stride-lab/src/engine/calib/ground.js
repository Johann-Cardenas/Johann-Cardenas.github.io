/* ============================================================
   Stride Lab — which way the ground runs in the picture.

   Foot strike and toe-off are read from the height of the foot, and
   height means height above the GROUND. In the picture that is the
   same as height above the bottom edge only if the ground is level
   there. It often is not: a phone leaned on a bottle is a few
   degrees off, and a camera set beside and behind a treadmill sees
   the belt run diagonally. Then the foot sinks steadily in the image
   for as long as it stands, its lowest point is the END of stance,
   and every strike is found a quarter of a second late.

   The runner shows where the ground is, in two ways.

   Crossing the frame, a standing foot stays put, so the ground line
   is the slope from which the toes spend the most time at one
   height, over many footprints far apart.

   On a belt there is one short footprint and that is not enough: a
   toe coming in to land draws a straight, steep line too, and it can
   be the tighter one. What only a standing foot does there is move
   at the constant velocity of the belt. So each stride is asked for
   its steadiest tenth of a second, and those stretches must agree.
   ============================================================ */

import { DEG, median } from '../types.js';

/** Below these the picture is level enough, and nothing is touched. */
export const LEVEL_WITHIN_DEG = 0.4;
export const BELT_LEVEL_WITHIN_DEG = 2.5;
/** Up to here a tilt is a phone not held straight. More is a camera looking along the ground. */
export const ROLL_MAX_DEG = 8;
/** Steeper than this is not a ground line but a mistake. */
const STEEPEST_DEG = 40;
/** Share of the clip a toe is surely down. */
const STANCE_SHARE = 0.28;
/** A stretch of stance, and the least time between two of one foot. */
const STEADY_S = 0.1, STRIDE_S = 0.45;
/** Strides must agree this well about the belt, degrees (median deviation). */
const BELT_AGREE_DEG = 4;
const CLEAR_OF_SCATTER = 4;

const NONE = Object.freeze({ slope: 0, tiltDeg: 0, applied: false, source: 'none' });

/**
 * @param {import('../signal/condition.js').Conditioned} cond
 * @returns {{slope:number, tiltDeg:number, applied:boolean, source:'path'|'belt'|'none'}}
 *   `slope` is 0 unless it is applied
 */
export function groundLine(cond) {
    const { x } = cond.kp.hipMid;
    const seenX = [];
    for (let f = 0; f < cond.n; f++) if (Number.isFinite(x[f])) seenX.push(x[f]);
    const reach = seenX.length ? Math.max(...seenX) - Math.min(...seenX) : 0;
    const leg = legPx(cond);
    if (!(leg > 0)) return NONE;
    const line = reach > 2.5 * leg ? fromFootprints(cond) : fromBelt(cond, leg);
    if (!line) return NONE;
    /* a tilt counts only when it stands well clear of the scatter between strides */
    const least = line.source === 'path' ? LEVEL_WITHIN_DEG : Math.max(BELT_LEVEL_WITHIN_DEG, CLEAR_OF_SCATTER * line.error);
    const applied = Math.abs(line.deg) > least
        && Math.abs(line.deg) < STEEPEST_DEG - 1;
    return { slope: applied ? Math.tan(line.deg / DEG) : 0, tiltDeg: line.deg, applied, source: line.source };
}

function legPx(cond) {
    const v = [];
    for (const s of ['L', 'R']) {
        const [h, k, a] = ['hip', 'knee', 'ankle'].map(n => cond.kp[n + s]);
        for (let f = 0; f < cond.n; f += 3) {
            const d = Math.hypot(h.x[f] - k.x[f], h.y[f] - k.y[f]) + Math.hypot(k.x[f] - a.x[f], k.y[f] - a.y[f]);
            if (Number.isFinite(d)) v.push(d);
        }
    }
    return v.length ? median(v) : NaN;
}

function fromFootprints(cond) {
    const feet = [];
    for (const side of ['L', 'R']) {
        const { x, y } = cond.kp['toe' + side], px = [], py = [];
        for (let f = 0; f < cond.n; f++) if (Number.isFinite(x[f]) && Number.isFinite(y[f])) { px.push(x[f]); py.push(y[f]); }
        if (px.length >= 20) feet.push({ px, py });
    }
    if (!feet.length) return null;
    /* height band that holds the stance share, summed over the feet: each foot
       may stand on its own line, but the lines run the same way */
    const band = (deg) => feet.reduce((sum, { px, py }) => {
        const slope = Math.tan(deg / DEG), h = px.map((v, i) => py[i] - slope * v).sort((a, b) => a - b);
        const k = Math.max(2, Math.floor(STANCE_SHARE * h.length));
        let best = Infinity;
        for (let i = 0; i + k < h.length; i++) best = Math.min(best, h[i + k] - h[i]);
        /* along the normal, or a steep line looks tight by foreshortening */
        return sum + best / Math.hypot(1, slope);
    }, 0);
    let best = 0, bestBand = Infinity;
    const search = (from, to, step) => {
        for (let d = from; d <= to + 1e-9; d += step) {
            const b = band(d);
            if (b < bestBand) { bestBand = b; best = d; }
        }
    };
    search(-STEEPEST_DEG, STEEPEST_DEG, 2);
    search(best - 2, best + 2, 0.25);
    return band(0) / Math.max(1e-9, bestBand) > 1.25 ? { deg: best, source: 'path' } : { deg: 0, source: 'path' };
}

function fromBelt(cond, leg) {
    const { fps, n } = cond, w = Math.max(3, Math.round(STEADY_S * fps));
    const feet = [];
    for (const side of ['L', 'R']) {
        const { x, y } = cond.kp['toe' + side], runs = [];
        for (let f = 0; f + w < n; f++) {
            const a = lineFit(x, f, w), b = lineFit(y, f, w);
            /* backward, and at a pace a belt has */
            if (!a || !b || !(-a.v * fps > 0.8 * leg)) continue;
            runs.push({ f, miss: Math.hypot(a.miss, b.miss), deg: Math.atan(b.v / a.v) * DEG, v: -a.v });
        }
        runs.sort((p, q) => p.miss - q.miss);
        const kept = [];
        for (const r of runs) {
            if (r.miss > 0.03 * leg) break;
            if (kept.every(k => Math.abs(k.f - r.f) > STRIDE_S * fps)) kept.push(r);
        }
        if (kept.length < 3) continue;
        const deg = median(kept.map(k => k.deg));
        feet.push({ deg, spread: median(kept.map(k => Math.abs(k.deg - deg))), count: kept.length });
    }
    /* the leg nearer the camera is the steadier one */
    const good = feet.filter(q => q.spread <= BELT_AGREE_DEG).sort((a, b) => a.spread - b.spread);
    if (!good.length) return null;
    const both = good.length === 2 && Math.abs(good[0].deg - good[1].deg) <= BELT_AGREE_DEG;
    /* standard error of a median, from the median deviation, never better than
       a few strides can show */
    const error = q => 1.25 * 1.48 * Math.max(q.spread, 0.1) / Math.sqrt(q.count);
    if (!both) return { deg: good[0].deg, error: error(good[0]) + (good.length === 2 ? Math.abs(good[0].deg - good[1].deg) / 4 : 0), source: 'belt' };
    return {
        deg: (good[0].deg + good[1].deg) / 2, source: 'belt',
        error: Math.max(Math.hypot(error(good[0]), error(good[1])) / 2, Math.abs(good[0].deg - good[1].deg) / 4)
    };
}

/** Straight line through w+1 samples: slope per frame and rms miss. */
function lineFit(v, f, w) {
    const c = w / 2;
    let sum = 0, sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i <= w; i++) { const q = v[f + i]; if (!Number.isFinite(q)) return null; sum += q; }
    const mean = sum / (w + 1);
    for (let i = 0; i <= w; i++) { const d = v[f + i] - mean; sxy += (i - c) * d; sxx += (i - c) ** 2; syy += d * d; }
    const slope = sxy / sxx;
    return { v: slope, miss: Math.sqrt(Math.max(0, syy - slope * sxy) / (w + 1)) };
}

/**
 * The clip as a level camera would have seen it: every point turned about the
 * middle of the frame. For a phone that was not held straight, which tilts
 * every angle measured against the vertical by the same amount.
 * @param {number} deg  how far the ground climbs toward the RIGHT of the image
 */
export function levelSeries(series, deg) {
    const a = deg / DEG, c = Math.cos(a), s = Math.sin(a), { width: W, height: H } = series;
    const xy = new Float64Array(series.xy.length);
    for (let i = 0; i < xy.length; i += 2) {
        const x = (series.xy[i] - 0.5) * W, y = (series.xy[i + 1] - 0.5) * H;
        xy[i] = (x * c - y * s) / W + 0.5;
        xy[i + 1] = (x * s + y * c) / H + 0.5;
    }
    return { ...series, xy };
}

/** The same tracks with height measured from the ground line. */
export function aboveGround(cond, slope) {
    if (!slope) return cond;
    const kp = {}, x0 = median(Array.from(cond.kp.hipMid.x).filter(Number.isFinite)) || 0;
    for (const [name, tr] of Object.entries(cond.kp)) {
        if (!tr || !tr.y) { kp[name] = tr; continue; }
        kp[name] = {
            ...tr,
            y: tr.y.map((v, i) => v - slope * (tr.x[i] - x0)),
            vy: tr.vy.map((v, i) => v - slope * tr.vx[i])
        };
    }
    return { ...cond, kp };
}
