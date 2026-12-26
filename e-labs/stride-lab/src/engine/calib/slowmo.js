/* ============================================================
   Stride Lab — does this clip play slower than life?

   A phone's slow-motion ORIGINAL keeps real timestamps and needs
   nothing. The version that is shared or exported is often rewritten
   at 30 fps with the slow part stretched, and nothing in the file
   says so. The legs do: nobody runs at a third of a stride a second.
   This only suggests; stretching time is the runner's to confirm.
   ============================================================ */

import { CANONICAL } from '../types.js';
import { dominantFrequency } from '../signal/peaks.js';

/** Strides per second of an ordinary run. */
const RUNNING_STRIDE_HZ = 1.42;
/** Slower than any run, and slower than an ordinary walk. */
const SLOWEST_STRIDE_HZ = 0.8;

/**
 * @param {import('../types.js').PoseSeries} series
 * @returns {{factor:number, strideHz:number}|null}
 */
export function slowMotionHint(series) {
    const K = CANONICAL.length, { n, t, xy, vis } = series;
    const L = CANONICAL.indexOf('ankleL'), R = CANONICAL.indexOf('ankleR');
    const span = t[n - 1] - t[0], gap = new Float64Array(n);
    if (!(n >= 30 && span > 0)) return null;
    let last = 0, known = 0;
    for (let f = 0; f < n; f++) {
        const d = (xy[(f * K + L) * 2] - xy[(f * K + R) * 2]) * series.width;
        if (vis[f * K + L] >= 0.5 && vis[f * K + R] >= 0.5 && Number.isFinite(d)) { last = d; known++; }
        gap[f] = last;
    }
    if (known < 0.6 * n) return null;
    const { freq, snr } = dominantFrequency(gap, (n - 1) / span, 0.1, 3.2);
    /* at least two strides, or there is no rhythm to speak of */
    if (!Number.isFinite(freq) || !(snr > 3) || !(freq * span >= 1.8) || freq >= SLOWEST_STRIDE_HZ) return null;
    const ratio = RUNNING_STRIDE_HZ / freq;
    const factor = [2, 4, 8].reduce((a, b) => Math.abs(Math.log(b / ratio)) < Math.abs(Math.log(a / ratio)) ? b : a);
    return { factor, strideHz: freq };
}
