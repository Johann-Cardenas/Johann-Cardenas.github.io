/* ============================================================
   Cutline — offline audio DSP on Float32Arrays.

   Everything the mixer does is plain JavaScript on sample arrays,
   not a Web Audio graph. That costs some speed and buys two things
   worth more in an editor: the preview and the export are produced by
   the SAME code (so what you hear is what you get), and every filter,
   fade and effect can be checked by the Node test suite.
   ============================================================ */

import { fft, hann } from './fft.js';
import { dbToGain, clamp } from './util.js';

export function mixToMono(channels) {
    if (channels.length === 1) return channels[0];
    const n = channels[0].length, out = new Float32Array(n), k = 1 / channels.length;
    for (const ch of channels) for (let i = 0; i < n; i++) out[i] += ch[i] * k;
    return out;
}

/* ---------- resampling ---------- */

/** Band-limited resampling with a Kaiser-windowed sinc (16 zero crossings
    each side). The cutoff follows the lower of the two rates. */
export function resample(x, srIn, srOut, zeros = 12) {
    if (srIn === srOut) return Float32Array.from(x);
    const ratio = srOut / srIn;
    const n = Math.max(1, Math.round(x.length * ratio));
    const out = new Float32Array(n);
    const cutoff = Math.min(1, ratio) * 0.96;
    const halfWidth = zeros / cutoff;                  // input samples each side
    // tabulate the windowed sinc once (512 points per input sample)
    const RES = 512, tlen = Math.ceil(halfWidth * RES) + 2;
    const table = new Float32Array(tlen);
    const beta = 8.0, i0b = besselI0(beta);
    for (let i = 0; i < tlen; i++) {
        const d = i / RES, r = d / halfWidth;
        const win = r < 1 ? besselI0(beta * Math.sqrt(1 - r * r)) / i0b : 0;
        const arg = Math.PI * d * cutoff;
        table[i] = (arg === 0 ? 1 : Math.sin(arg) / arg) * win * cutoff;
    }
    for (let j = 0; j < n; j++) {
        const pos = j / ratio;
        const left = Math.max(0, Math.ceil(pos - halfWidth)), right = Math.min(x.length - 1, Math.floor(pos + halfWidth));
        let acc = 0, wsum = 0;
        for (let k = left; k <= right; k++) {
            const t = Math.abs(k - pos) * RES, ti = t | 0, f = t - ti;
            const wgt = table[ti] + (table[ti + 1] - table[ti]) * f;
            acc += x[k] * wgt;
            wsum += wgt;
        }
        // dividing by the kernel sum keeps DC exact, including at the edges
        out[j] = wsum > 1e-6 ? acc / wsum : 0;
    }
    return out;
}

function besselI0(x) {
    let sum = 1, term = 1;
    const q = (x * x) / 4;
    for (let k = 1; k < 30; k++) { term *= q / (k * k); sum += term; if (term < 1e-12 * sum) break; }
    return sum;
}

/** Fast linear-interpolated read at fractional position (for speed curves). */
export function readLinear(x, pos) {
    const i = Math.floor(pos);
    if (i < 0 || i >= x.length - 1) return i === x.length - 1 ? x[i] : 0;
    const f = pos - i;
    return x[i] + (x[i + 1] - x[i]) * f;
}

/* ---------- biquads (RBJ Audio EQ Cookbook) ---------- */

export function biquad(type, f0, sr, Q = Math.SQRT1_2, gainDb = 0) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * clamp(f0, 1, sr * 0.499)) / sr;
    const cs = Math.cos(w0), sn = Math.sin(w0);
    const alpha = sn / (2 * Q);
    let b0, b1, b2, a0, a1, a2;
    switch (type) {
        case 'lowpass': b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; break;
        case 'highpass': b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; break;
        case 'bandpass': b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; break;
        case 'peak': b0 = 1 + alpha * A; b1 = -2 * cs; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cs; a2 = 1 - alpha / A; break;
        case 'lowshelf': {
            const s = 2 * Math.sqrt(A) * alpha;
            b0 = A * ((A + 1) - (A - 1) * cs + s); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - s);
            a0 = (A + 1) + (A - 1) * cs + s; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - s; break;
        }
        case 'highshelf': {
            const s = 2 * Math.sqrt(A) * alpha;
            b0 = A * ((A + 1) + (A - 1) * cs + s); b1 = -2 * A * ((A - 1) + (A + 1) * cs); b2 = A * ((A + 1) + (A - 1) * cs - s);
            a0 = (A + 1) - (A - 1) * cs + s; a1 = 2 * ((A - 1) - (A + 1) * cs); a2 = (A + 1) - (A - 1) * cs - s; break;
        }
        default: throw new Error('unknown biquad ' + type);
    }
    return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

/** Direct form I, in place. */
export function applyBiquad(x, c) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
        const x0 = x[i];
        const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
        x2 = x1; x1 = x0; y2 = y1; y1 = y0;
        x[i] = y0;
    }
    return x;
}

/** Magnitude response of a biquad at frequency f (for tests and EQ curves). */
export function biquadGain(c, f, sr) {
    const w = (2 * Math.PI * f) / sr;
    const re = (a, b, cc) => a + b * Math.cos(w) + cc * Math.cos(2 * w);
    const im = (b, cc) => -(b * Math.sin(w) + cc * Math.sin(2 * w));
    const nr = re(c.b0, c.b1, c.b2), ni = im(c.b1, c.b2);
    const dr = re(1, c.a1, c.a2), di = im(c.a1, c.a2);
    return Math.hypot(nr, ni) / Math.hypot(dr, di);
}

/* ---------- dynamics ---------- */

/** Feed-forward compressor with a soft knee, in place. */
export function compress(x, sr, { threshold = -18, ratio = 3, attack = 0.005, release = 0.12, knee = 6, makeup = 0 } = {}) {
    const ga = Math.exp(-1 / (attack * sr)), gr = Math.exp(-1 / (release * sr));
    let env = 0;
    const mk = dbToGain(makeup);
    for (let i = 0; i < x.length; i++) {
        const lvl = Math.abs(x[i]);
        env = lvl > env ? ga * env + (1 - ga) * lvl : gr * env + (1 - gr) * lvl;
        const db = 20 * Math.log10(env + 1e-12);
        let over = db - threshold, gainDb = 0;
        if (over > knee / 2) gainDb = -over * (1 - 1 / ratio);
        else if (over > -knee / 2) { over += knee / 2; gainDb = -(over * over) / (2 * knee) * (1 - 1 / ratio); }
        x[i] *= dbToGain(gainDb) * mk;
    }
    return x;
}

/** Look-ahead peak limiter over several channels (linked), in place. */
export function limit(channels, sr, ceilingDb = -1, { lookahead = 0.005, release = 0.06 } = {}) {
    const ceil = dbToGain(ceilingDb);
    const n = channels[0].length, la = Math.max(1, Math.round(lookahead * sr));
    const need = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        let pk = 0;
        for (const ch of channels) pk = Math.max(pk, Math.abs(ch[i]));
        need[i] = pk > ceil ? ceil / pk : 1;
    }
    // minimum over the look-ahead window, then smooth release
    const gain = new Float32Array(n);
    const dq = [];
    for (let i = n - 1; i >= 0; i--) {
        while (dq.length && need[dq[dq.length - 1]] >= need[i]) dq.pop();
        dq.push(i);
        while (dq[0] > i + la) dq.shift();
        gain[i] = need[dq[0]];
    }
    const gr = Math.exp(-1 / (release * sr));
    let g = 1;
    for (let i = 0; i < n; i++) {
        const target = gain[i];
        g = target < g ? target : gr * g + (1 - gr) * target;
        for (const ch of channels) ch[i] *= g;
    }
    return channels;
}

/* ---------- envelopes ---------- */

/** RMS envelope with `rate` frames per second. */
export function rmsEnvelope(x, sr, rate = 100, win = 0.02) {
    const hop = sr / rate, w = Math.max(1, Math.round(win * sr));
    const frames = Math.max(1, Math.floor(x.length / hop));
    const out = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
        const c = Math.round(f * hop), a = Math.max(0, c - (w >> 1)), b = Math.min(x.length, a + w);
        let s = 0;
        for (let i = a; i < b; i++) s += x[i] * x[i];
        out[f] = Math.sqrt(s / Math.max(1, b - a));
    }
    return out;
}

/** Level + three band envelopes (bass < 150 Hz, mid, high > 2.5 kHz),
    each normalized to 0..1 by its 98th percentile: drives audio-reactive
    parameters. */
export function bandEnvelopes(mono, sr, rate = 60) {
    const mk = (type, f) => applyBiquad(Float32Array.from(mono), biquad(type, f, sr, 0.7));
    const bass = mk('lowpass', 150);
    const high = mk('highpass', 2500);
    const mid = applyBiquad(mk('highpass', 150), biquad('lowpass', 2500, sr, 0.7));
    const norm = (e) => {
        const s = Float32Array.from(e).sort();
        const p = s[Math.floor(s.length * 0.98)] || 1;
        for (let i = 0; i < e.length; i++) e[i] = Math.min(1, e[i] / (p || 1));
        return e;
    };
    return {
        rate,
        level: norm(rmsEnvelope(mono, sr, rate, 0.04)),
        bass: norm(rmsEnvelope(bass, sr, rate, 0.05)),
        mid: norm(rmsEnvelope(mid, sr, rate, 0.04)),
        high: norm(rmsEnvelope(high, sr, rate, 0.03))
    };
}

/** Peaks for drawing a waveform: [min,max] pairs per bucket. */
export function waveformPeaks(x, buckets) {
    const out = new Float32Array(buckets * 2);
    const per = x.length / buckets;
    for (let b = 0; b < buckets; b++) {
        let lo = 0, hi = 0;
        const a = Math.floor(b * per), e = Math.min(x.length, Math.floor((b + 1) * per));
        for (let i = a; i < e; i++) { const v = x[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
        out[2 * b] = lo; out[2 * b + 1] = hi;
    }
    return out;
}

/* ---------- synchronisation ---------- */

/** Offset (seconds) that best aligns b to a, by normalized cross-correlation
    of onset-like envelopes. Positive: b's content happens later in b, so b
    must start `offset` seconds EARLIER on the timeline. Used for waveform
    sync of an external mic, multicam angles and lip-sync. */
export function syncOffset(a, b, sr, maxLag = 10) {
    const rate = 200;
    const env = (x) => {
        const e = rmsEnvelope(x, sr, rate, 0.01);
        const d = new Float32Array(e.length);
        for (let i = 1; i < e.length; i++) d[i] = Math.max(0, e[i] - e[i - 1]);
        let m = 0; for (const v of d) m += v; m /= d.length || 1;
        let s = 0; for (let i = 0; i < d.length; i++) { d[i] -= m; s += d[i] * d[i]; }
        s = Math.sqrt(s) || 1;
        for (let i = 0; i < d.length; i++) d[i] /= s;
        return d;
    };
    const ea = env(a), eb = env(b);
    const L = Math.round(maxLag * rate);
    let best = 0, bestV = -Infinity;
    const score = new Float64Array(2 * L + 1);
    for (let lag = -L; lag <= L; lag++) {
        let s = 0;
        for (let i = 0; i < ea.length; i++) {
            const j = i + lag;
            if (j >= 0 && j < eb.length) s += ea[i] * eb[j];
        }
        score[lag + L] = s;
        if (s > bestV) { bestV = s; best = lag; }
    }
    // parabolic refinement
    let frac = 0;
    const k = best + L;
    if (k > 0 && k < 2 * L) {
        const y0 = score[k - 1], y1 = score[k], y2 = score[k + 1];
        const den = y0 - 2 * y1 + y2;
        if (den < 0) frac = 0.5 * (y0 - y2) / den;
    }
    return { offset: (best + frac) / rate, confidence: bestV };
}

/* ---------- noise reduction (spectral gate) ---------- */

/** Spectral-gate noise reduction. The noise profile is the per-bin median
    magnitude of the quietest 15% of frames, so a clip needs a few moments
    without speech; strength 0..1 sets how far noise-dominated bins are
    pulled down: up to 24 dB at 1, never to zero (that is what makes the
    warbling "musical noise" of naive spectral subtraction). */
export function denoise(x, sr, strength = 0.6) {
    if (strength <= 0) return x;
    const n = sr >= 32000 ? 2048 : 1024, hop = n / 4;
    const w = hann(n);
    const frames = Math.floor((x.length + n) / hop);
    const specs = [];
    const energies = new Float64Array(frames);
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let f = 0; f < frames; f++) {
        const c = f * hop - n / 2;
        for (let i = 0; i < n; i++) { const k = c + i; re[i] = k >= 0 && k < x.length ? x[k] * w[i] : 0; im[i] = 0; }
        fft(re, im);
        const r = new Float32Array(n / 2 + 1), m = new Float32Array(n / 2 + 1), ph = new Float32Array(n / 2 + 1);
        let e = 0;
        for (let i = 0; i <= n / 2; i++) { m[i] = Math.hypot(re[i], im[i]); ph[i] = Math.atan2(im[i], re[i]); e += m[i] * m[i]; }
        energies[f] = e;
        specs.push({ m, ph, r });
    }
    const order = Array.from(energies.keys()).sort((a, b) => energies[a] - energies[b]);
    const quiet = order.slice(0, Math.max(3, Math.floor(frames * 0.15)));
    // noise power per bin: mean over the quiet frames
    const noisePow = new Float32Array(n / 2 + 1);
    for (const f of quiet) for (let i = 0; i <= n / 2; i++) noisePow[i] += specs[f].m[i] ** 2 / quiet.length;
    const floor = Math.pow(10, (-24 * strength) / 20);   // strength 1 = up to 24 dB
    const alpha = 1 + 4 * strength;                       // over-subtraction
    const out = new Float32Array(x.length);
    const prevG = new Float32Array(n / 2 + 1).fill(1);
    for (let f = 0; f < frames; f++) {
        const { m, ph } = specs[f];
        for (let i = 0; i <= n / 2; i++) {
            // power spectral subtraction, floored; gains fall quickly and
            // recover a little slower, which hides "musical noise"
            const sub = 1 - (alpha * noisePow[i]) / (m[i] * m[i] + 1e-20);
            let g = Math.max(floor, Math.sqrt(Math.max(0, sub)));
            g = g > prevG[i] ? 0.5 * g + 0.5 * prevG[i] : g;
            prevG[i] = g;
            re[i] = m[i] * g * Math.cos(ph[i]); im[i] = m[i] * g * Math.sin(ph[i]);
            if (i > 0 && i < n / 2) { re[n - i] = re[i]; im[n - i] = -im[i]; }
        }
        fft(re, im, true);
        const c = f * hop - n / 2;
        for (let i = 0; i < n; i++) {
            const k = c + i;
            if (k >= 0 && k < x.length) out[k] += (re[i] / n) * w[i];
        }
    }
    // Hann analysis * Hann synthesis at 75% overlap sums to 1.5
    for (let i = 0; i < x.length; i++) x[i] = out[i] / 1.5;
    return x;
}

/* ---------- fades ---------- */

/** Equal-power-ish (sine) fades, in place. */
export function applyFades(x, sr, fadeIn, fadeOut) {
    const a = Math.min(x.length, Math.round(fadeIn * sr));
    for (let i = 0; i < a; i++) x[i] *= Math.sin((i / a) * Math.PI / 2);
    const b = Math.min(x.length, Math.round(fadeOut * sr));
    for (let i = 0; i < b; i++) x[x.length - 1 - i] *= Math.sin((i / b) * Math.PI / 2);
    return x;
}
