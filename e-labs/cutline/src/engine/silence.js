/* ============================================================
   Cutline — silence detection for jump-cut editing.

   Frame RMS in 20 ms windows every 10 ms. "Silent" means below a
   threshold that is either fixed (dBFS) or derived from the clip: the
   10th-percentile level (the room tone) plus a margin, never above
   -30 dBFS so a loud room cannot swallow speech. Runs shorter than
   `minSilence` are speech pauses and are kept; `pad` keeps a little
   air before and after words so cuts do not clip consonants.
   ============================================================ */

import { rmsEnvelope, mixToMono } from './dsp.js';

/**
 * @returns {{ranges:[number,number][], threshold:number}} silent source ranges in seconds
 */
export function detectSilence(channels, sr, { thresholdDb = 'auto', margin = 8, minSilence = 0.4, pad = 0.08 } = {}) {
    const mono = channels.length ? mixToMono(channels) : new Float32Array(0);
    const rate = 100;
    const env = rmsEnvelope(mono, sr, rate, 0.02);
    const db = Array.from(env, (v) => 20 * Math.log10(v + 1e-9));
    let thr;
    if (thresholdDb === 'auto') {
        const sorted = [...db].sort((a, b) => a - b);
        const floor = sorted[Math.floor(sorted.length * 0.1)] ?? -90;
        thr = Math.min(-30, Math.max(-70, floor + margin));
    } else thr = thresholdDb;
    const ranges = [];
    let start = -1;
    for (let i = 0; i <= db.length; i++) {
        const silent = i < db.length && db[i] < thr;
        if (silent && start < 0) start = i;
        if (!silent && start >= 0) {
            const a = start / rate, b = i / rate;
            if (b - a >= minSilence) {
                const aa = a === 0 ? 0 : a + pad;
                const bb = i === db.length ? mono.length / sr : b - pad;
                if (bb - aa > 0.02) ranges.push([+aa.toFixed(3), +bb.toFixed(3)]);
            }
            start = -1;
        }
    }
    return { ranges, threshold: thr };
}

/** Invert ranges to the parts that stay. */
export function keepRanges(total, removed) {
    const out = [];
    let cur = 0;
    for (const [a, b] of [...removed].sort((x, y) => x[0] - y[0])) {
        if (a > cur) out.push([cur, a]);
        cur = Math.max(cur, b);
    }
    if (cur < total) out.push([cur, total]);
    return out;
}
