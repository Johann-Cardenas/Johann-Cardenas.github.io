/* ============================================================
   Cutline — loudness to ITU-R BS.1770-4 / EBU R 128.

   K-weighting is two biquads: a +4 dB high shelf (the head's acoustic
   effect) and the "RLB" high-pass. The coefficients are DERIVED for the
   actual sample rate from the analogue prototypes (the libebur128
   formulation), not copied for 48 kHz only; the suite checks that at
   48 kHz they reproduce the table printed in BS.1770-4.

   Integrated loudness uses 400 ms blocks every 100 ms, an absolute gate
   at -70 LKFS and a relative gate 10 LU below the absolutely-gated mean.
   True peak is estimated on a 4x-oversampled signal (windowed-sinc
   interpolator, ours), the method of BS.1770-4 Annex 2.

   Platform targets are customs, not standards: streaming services
   normalize short-form video around -14 LUFS, so that is the default.
   ============================================================ */

import { dbToGain } from './util.js';

/** K-weighting filter pair for a sample rate. */
export function kWeighting(sr) {
    // stage 1: high shelf
    let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
    let K = Math.tan((Math.PI * f0) / sr);
    const Vh = Math.pow(10, G / 20);
    const Vb = Math.pow(Vh, 0.4996667741545416);
    let a0 = 1 + K / Q + K * K;
    const shelf = {
        b0: (Vh + (Vb * K) / Q + K * K) / a0,
        b1: (2 * (K * K - Vh)) / a0,
        b2: (Vh - (Vb * K) / Q + K * K) / a0,
        a1: (2 * (K * K - 1)) / a0,
        a2: (1 - K / Q + K * K) / a0
    };
    // stage 2: RLB high-pass
    f0 = 38.13547087602444; Q = 0.5003270373238773;
    K = Math.tan((Math.PI * f0) / sr);
    a0 = 1 + K / Q + K * K;
    const hp = { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
    return { shelf, hp };
}

function filterK(x, k) {
    const y = new Float64Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    const s = k.shelf;
    for (let i = 0; i < x.length; i++) {
        const v = s.b0 * x[i] + s.b1 * x1 + s.b2 * x2 - s.a1 * y1 - s.a2 * y2;
        x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
    }
    x1 = x2 = y1 = y2 = 0;
    const h = k.hp;
    for (let i = 0; i < y.length; i++) {
        const xi = y[i];
        const v = h.b0 * xi + h.b1 * x1 + h.b2 * x2 - h.a1 * y1 - h.a2 * y2;
        x2 = x1; x1 = xi; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
}

/** Channel weights: L, R, C = 1.0; surrounds (channels 3+ in a 5-channel
    layout without LFE) = 1.41. Stereo and mono only need the first. */
const weightFor = (i, n) => (n >= 5 && i >= 3 ? 1.41 : 1.0);

/**
 * Measure a multichannel signal.
 * @param {Float32Array[]} channels
 * @param {number} sr
 * @returns {{integrated:number, momentaryMax:number, shortTermMax:number, range:number, samplePeak:number, truePeak:number}}
 */
export function measureLoudness(channels, sr, { truePeak = true } = {}) {
    const k = kWeighting(sr);
    const filtered = channels.map((c) => filterK(c, k));
    const n = channels[0].length;
    const block = Math.round(0.4 * sr), step = Math.round(0.1 * sr);
    // prefix sums of squares make every block O(1)
    const prefix = filtered.map((y) => {
        const p = new Float64Array(n + 1);
        for (let i = 0; i < n; i++) p[i + 1] = p[i] + y[i] * y[i];
        return p;
    });
    const meanSq = (ch, a, len) => (prefix[ch][a + len] - prefix[ch][a]) / len;
    const blocks = [];
    for (let a = 0; a + block <= n; a += step) {
        const z = channels.map((_, i) => meanSq(i, a, block));
        let s = 0;
        z.forEach((v, i) => { s += weightFor(i, channels.length) * v; });
        blocks.push({ z, l: -0.691 + 10 * Math.log10(s + 1e-300) });
    }
    const integrated = gatedLoudness(blocks, channels.length);
    const momentaryMax = blocks.reduce((m, b) => Math.max(m, b.l), -Infinity);

    // short-term: 3 s windows every 100 ms (also used for loudness range)
    const st = [];
    const sBlock = Math.round(3 * sr);
    for (let a = 0; a + sBlock <= n; a += step) {
        let s = 0;
        for (let i = 0; i < channels.length; i++) s += weightFor(i, channels.length) * meanSq(i, a, sBlock);
        st.push(-0.691 + 10 * Math.log10(s + 1e-300));
    }
    const shortTermMax = st.reduce((m, v) => Math.max(m, v), -Infinity);
    const range = loudnessRange(st);

    let samplePeak = 0;
    for (const c of channels) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > samplePeak) samplePeak = a; }
    const tp = truePeak ? Math.max(...channels.map(truePeakLinear)) : samplePeak;
    return {
        integrated,
        momentaryMax,
        shortTermMax,
        range,
        samplePeak: 20 * Math.log10(samplePeak + 1e-12),
        truePeak: 20 * Math.log10(tp + 1e-12)
    };
}

function gatedLoudness(blocks, nch) {
    const abs = blocks.filter((b) => b.l > -70);
    if (!abs.length) return -Infinity;
    const mean = (list) => {
        let s = 0;
        for (let i = 0; i < nch; i++) {
            let zi = 0;
            for (const b of list) zi += b.z[i];
            s += weightFor(i, nch) * (zi / list.length);
        }
        return -0.691 + 10 * Math.log10(s + 1e-300);
    };
    const rel = mean(abs) - 10;
    const gated = abs.filter((b) => b.l > rel);
    return gated.length ? mean(gated) : -Infinity;
}

/** EBU Tech 3342 loudness range: 10th to 95th percentile of short-term
    loudness after an absolute (-70) and a relative (-20 LU) gate. */
function loudnessRange(st) {
    const abs = st.filter((v) => v > -70);
    if (abs.length < 2) return 0;
    const powMean = abs.reduce((s, v) => s + Math.pow(10, v / 10), 0) / abs.length;
    const rel = 10 * Math.log10(powMean) - 20;
    const g = abs.filter((v) => v > rel).sort((a, b) => a - b);
    if (g.length < 2) return 0;
    const q = (p) => g[Math.min(g.length - 1, Math.round(p * (g.length - 1)))];
    return q(0.95) - q(0.10);
}

/* 4x oversampling interpolator: 48-tap Kaiser-windowed sinc split into four
   12-tap phases. */
const TP_TAPS = (() => {
    const L = 4, N = 48, beta = 7;
    const i0 = (x) => { let s = 1, t = 1; for (let k = 1; k < 25; k++) { t *= (x * x) / (4 * k * k); s += t; } return s; };
    const h = new Float64Array(N);
    for (let n = 0; n < N; n++) {
        const m = n - (N - 1) / 2;
        const x = m / L;
        const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
        const r = (2 * n) / (N - 1) - 1;
        h[n] = sinc * i0(beta * Math.sqrt(1 - r * r)) / i0(beta);
    }
    const phases = [];
    for (let p = 0; p < L; p++) {
        const taps = [];
        for (let n = p; n < N; n += L) taps.push(h[n]);
        const s = taps.reduce((a, b) => a + b, 0);
        phases.push(taps.map((t) => t / s));     // each phase passes DC at unity
    }
    return phases;
})();

export function truePeakLinear(x) {
    let peak = 0;
    const T = TP_TAPS[0].length;
    for (let i = 0; i < x.length; i++) {
        const a = Math.abs(x[i]);
        if (a > peak) peak = a;
        for (let p = 0; p < 4; p++) {
            const taps = TP_TAPS[p];
            let acc = 0;
            for (let t = 0; t < T; t++) {
                const k = i - t + (T >> 1);
                if (k >= 0 && k < x.length) acc += taps[t] * x[k];
            }
            const v = Math.abs(acc);
            if (v > peak) peak = v;
        }
    }
    return peak;
}

/** Gain (dB) that brings `integrated` to `target`. */
export const normalizationGain = (integrated, target) => (Number.isFinite(integrated) ? target - integrated : 0);

export const PLATFORM_LOUDNESS = {
    social: { label: 'Short-form social (-14 LUFS)', target: -14, truePeak: -1 },
    broadcast: { label: 'EBU R 128 broadcast (-23 LUFS)', target: -23, truePeak: -1 },
    podcast: { label: 'Podcast / voice (-16 LUFS)', target: -16, truePeak: -1 }
};

export const applyGainDb = (channels, db) => {
    const g = dbToGain(db);
    for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= g;
    return channels;
};
