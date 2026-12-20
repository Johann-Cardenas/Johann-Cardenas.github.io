/* ============================================================
   Cutline — music analysis: onsets, tempo, beats, downbeats, key,
   sections, and fitting a song to a length.

   Onset strength  log-compressed spectral flux over 40 log-spaced
                   bands (half-wave rectified, locally de-meaned)
   Tempo           autocorrelation of the onset envelope, summed with
                   its 2x and 3x lags (a comb, against octave errors)
                   and weighted by a log-Gaussian prior around 120 BPM
   Beats           dynamic programming (Ellis, 2007): each beat is an
                   onset-strength reward minus a penalty for deviating
                   from the tempo period, solved for the whole song
   Downbeats       4/4 assumed: the beat phase with the most
                   low-frequency onset energy
   Key             chroma correlated with Krumhansl–Kessler profiles
   Sections        Foote novelty on a beat-synchronous self-similarity
                   matrix of chroma + loudness + brightness

   All of it is classical signal processing with known failure modes
   (rubato, odd meters, ambient music without transients). The panel
   shows a confidence and lets beats be tapped by hand.
   ============================================================ */

import { stft } from './fft.js';
import { resample, mixToMono } from './dsp.js';

const ANALYSIS_SR = 22050;
const N = 1024, HOP = 256;            // 46 ms window, 11.6 ms hop

/** Onset strength envelope. Returns { env, low, rate }. */
export function onsetEnvelope(mono, sr) {
    const x = sr === ANALYSIS_SR ? mono : resample(mono, sr, ANALYSIS_SR, 8);
    const bins = N / 2 + 1;
    const nb = 40;
    const fmin = 30, fmax = 8000;
    const edges = Array.from({ length: nb + 1 }, (_, i) => fmin * Math.pow(fmax / fmin, i / nb));
    const bandOf = new Int16Array(bins).fill(-1);
    for (let b = 0; b < bins; b++) {
        const f = (b * ANALYSIS_SR) / N;
        for (let k = 0; k < nb; k++) if (f >= edges[k] && f < edges[k + 1]) { bandOf[b] = k; break; }
    }
    const prev = new Float64Array(nb);
    const cur = new Float64Array(nb);
    const frames = Math.floor(x.length / HOP) + 1;
    const env = new Float32Array(frames), low = new Float32Array(frames), hi = new Float32Array(frames);
    let first = true;
    stft(x, N, HOP, (mag, f) => {
        cur.fill(0);
        for (let b = 0; b < bins; b++) if (bandOf[b] >= 0) cur[bandOf[b]] += mag[b];
        let flux = 0, lf = 0, hf = 0;
        for (let k = 0; k < nb; k++) {
            const v = Math.log1p(100 * cur[k]);
            const d = first ? 0 : v - prev[k];
            if (d > 0) { flux += d; if (k < 10) lf += d; else if (k >= 20) hf += d; }
            prev[k] = v;
        }
        first = false;
        if (f < frames) { env[f] = flux; low[f] = lf; hi[f] = hf; }
    });
    const rate = ANALYSIS_SR / HOP;
    return { env: highpass(env, rate), low: highpass(low, rate), hi: highpass(hi, rate), rate, x };
}

/** Frame-level chroma (one STFT pass) for beat-synchronous features. */
export function chromaFrames(x) {
    const n = 4096, hop = 1024;
    const pc = new Int8Array(n / 2 + 1).fill(-1);
    for (let b = 1; b <= n / 2; b++) {
        const f = (b * ANALYSIS_SR) / n;
        if (f < 55 || f > 2000) continue;
        pc[b] = (((Math.round(69 + 12 * Math.log2(f / 440))) % 12) + 12) % 12;
    }
    const frames = [];
    stft(x, n, hop, (mag) => {
        const fr = new Float32Array(12);
        for (let b = 0; b < mag.length; b++) if (pc[b] >= 0) fr[pc[b]] += mag[b] * mag[b];
        let s = 0; for (const v of fr) s += v;
        if (s > 0) for (let i = 0; i < 12; i++) fr[i] /= s;
        frames.push(fr);
    });
    return { frames, rate: ANALYSIS_SR / hop };
}

/** Mean chroma between two times. */
function chromaBetween(cf, t0, t1) {
    const a = Math.max(0, Math.floor(t0 * cf.rate)), b = Math.min(cf.frames.length, Math.max(a + 1, Math.ceil(t1 * cf.rate)));
    const out = new Float32Array(12);
    for (let i = a; i < b; i++) for (let k = 0; k < 12; k++) out[k] += cf.frames[i][k] / (b - a);
    return out;
}

const zscore = (arr) => {
    const m = arr.reduce((s, v) => s + v, 0) / (arr.length || 1);
    const sd = Math.sqrt(arr.reduce((s, v) => s + (v - m) ** 2, 0) / (arr.length || 1)) || 1;
    return arr.map((v) => (v - m) / sd);
};

/** Downbeat phase (4/4): harmonies change on the bar, kicks favour it,
    and snares mark the backbeat — so chord change and low onsets vote
    for a phase and high-band onsets vote against it. */
export function downbeatPhase(times, frames, env, low, hi, cf) {
    const chromaChange = times.map((t, i) => {
        if (i === 0 || i === times.length - 1) return 0;
        const a = chromaBetween(cf, times[i - 1], t), b = chromaBetween(cf, t, times[i + 1]);
        let d = 0; for (let k = 0; k < 12; k++) d += Math.abs(a[k] - b[k]);
        return d;
    });
    const zc = zscore(chromaChange), zl = zscore(frames.map((f) => low[f] || 0)), zh = zscore(frames.map((f) => hi[f] || 0));
    let phase = 0, best = -Infinity;
    for (let p = 0; p < 4; p++) {
        let s = 0, c = 0;
        for (let i = p; i < times.length; i += 4) { s += zc[i] + 0.6 * zl[i] - 0.6 * zh[i]; c++; }
        s /= c || 1;
        if (s > best) { best = s; phase = p; }
    }
    return phase;
}

/** Subtract a 1 s moving average and clip at zero. */
function highpass(e, rate) {
    const w = Math.round(rate * 0.5);
    const out = new Float32Array(e.length);
    let s = 0;
    const q = [];
    for (let i = 0; i < e.length + w; i++) {
        if (i < e.length) { s += e[i]; q.push(e[i]); }
        if (q.length > 2 * w + 1) s -= q.shift();
        const c = i - w;
        if (c >= 0 && c < e.length) out[c] = Math.max(0, e[c] - s / q.length);
    }
    return out;
}

/** Tempo in BPM with a confidence (peak-to-median ratio of the comb). */
export function estimateTempo(env, rate, { min = 60, max = 190, prior = 120, priorWidth = 1.2 } = {}) {
    const n = env.length;
    // a light Gaussian blur (sigma 1.5 frames): a beat period is rarely a
    // whole number of frames, and unblurred clicks split their
    // autocorrelation between two lags while twice the period stays sharp
    const sm = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        let s = 0, w = 0;
        for (let k = -4; k <= 4; k++) { const j = i + k; if (j < 0 || j >= n) continue; const g = Math.exp(-(k * k) / 4.5); s += env[j] * g; w += g; }
        sm[i] = s / w;
    }
    let mean = 0; for (const v of sm) mean += v; mean /= n || 1;
    const x = Float64Array.from(sm, (v) => v - mean);
    const maxLag = Math.min(n - 1, Math.ceil((60 * rate) / min) * 3 + 2);
    const ac = new Float64Array(maxLag + 1);
    for (let lag = 0; lag <= maxLag; lag++) {
        let s = 0;
        for (let i = 0; i + lag < n; i++) s += x[i] * x[i + lag];
        ac[lag] = s / (n - lag);
    }
    const lagMin = Math.floor((60 * rate) / max), lagMax = Math.ceil((60 * rate) / min);
    const score = new Float64Array(lagMax + 1);
    let best = lagMin, bestV = -Infinity;
    for (let lag = lagMin; lag <= lagMax; lag++) {
        // multiples only: adding the half lag would reward the slower octave
        const comb = ac[lag] + 0.5 * (ac[2 * lag] || 0) + 0.25 * (ac[3 * lag] || 0);
        const bpm = (60 * rate) / lag;
        const w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / prior) / priorWidth, 2));
        score[lag] = comb * w;
        if (score[lag] > bestV) { bestV = score[lag]; best = lag; }
    }
    let frac = 0;
    if (best > lagMin && best < lagMax) {
        const y0 = score[best - 1], y1 = score[best], y2 = score[best + 1];
        const den = y0 - 2 * y1 + y2;
        if (den < 0) frac = (0.5 * (y0 - y2)) / den;
    }
    const sorted = Array.from(score.slice(lagMin, lagMax + 1)).sort((a, b) => a - b);
    const med = sorted[sorted.length >> 1];
    const confidence = Math.max(0, Math.min(1, (bestV - med) / (Math.abs(bestV) + 1e-12)));
    return { bpm: (60 * rate) / (best + frac), confidence };
}

/** Ellis dynamic-programming beat tracker. Returns frame indices. */
export function trackBeats(env, rate, bpm, tightness = 400) {
    const n = env.length;
    const P = (60 * rate) / bpm;
    let sd = 0, m = 0;
    for (const v of env) m += v; m /= n || 1;
    for (const v of env) sd += (v - m) * (v - m);
    sd = Math.sqrt(sd / (n || 1)) || 1;
    const local = Float64Array.from(env, (v) => v / sd);
    const score = new Float64Array(n), back = new Int32Array(n).fill(-1);
    const lo = Math.round(P / 2), hi = Math.round(2 * P);
    for (let t = 0; t < n; t++) {
        let best = 0, arg = -1;
        for (let tau = t - hi; tau <= t - lo; tau++) {
            if (tau < 0) continue;
            const r = Math.log((t - tau) / P);
            const v = score[tau] - tightness * r * r;
            if (arg < 0 || v > best) { best = v; arg = tau; }
        }
        score[t] = local[t] + (arg >= 0 ? Math.max(0, best) : 0);
        back[t] = arg >= 0 && best > 0 ? arg : -1;
    }
    // last beat: best score within the final period
    let end = n - 1, bv = -Infinity;
    for (let t = Math.max(0, n - Math.round(P)); t < n; t++) if (score[t] > bv) { bv = score[t]; end = t; }
    const beats = [];
    for (let t = end; t >= 0; t = back[t]) { beats.push(t); if (back[t] < 0) break; }
    beats.reverse();
    // extend the grid backwards to the start if the chain stopped early
    while (beats.length && beats[0] - P > 0) beats.unshift(Math.round(beats[0] - P));
    return beats;
}

/** Peak-pick onsets. sensitivity 0..1 (higher finds more). */
export function pickOnsets(env, rate, sensitivity = 0.5) {
    const out = [];
    const w = Math.round(rate * 0.05), avgW = Math.round(rate * 0.25);
    let sd = 0, m = 0;
    for (const v of env) m += v; m /= env.length || 1;
    for (const v of env) sd += (v - m) * (v - m);
    sd = Math.sqrt(sd / (env.length || 1));
    const delta = (1.4 - 1.2 * sensitivity) * sd;
    let last = -Infinity;
    for (let i = 1; i < env.length - 1; i++) {
        let isMax = true;
        for (let k = Math.max(0, i - w); k <= Math.min(env.length - 1, i + w); k++) if (env[k] > env[i]) { isMax = false; break; }
        if (!isMax) continue;
        let a = 0, c = 0;
        for (let k = Math.max(0, i - avgW); k <= Math.min(env.length - 1, i + avgW); k++) { a += env[k]; c++; }
        if (env[i] >= a / c + delta && i - last > rate * 0.06) { out.push(i / rate); last = i; }
    }
    return out;
}

/** Full analysis of a song. channels: Float32Array[]. */
export function analyzeMusic(channels, sr, { sensitivity = 0.5, bpmHint = null } = {}) {
    const mono = mixToMono(channels);
    const { env, low, hi, rate, x } = onsetEnvelope(mono, sr);
    const t = bpmHint ? { bpm: bpmHint, confidence: 1 } : estimateTempo(env, rate);
    const frames = trackBeats(env, rate, t.bpm);
    // the tracker works on 11.6 ms frames; put each beat on its attack
    const times = refineBeats(x, ANALYSIS_SR, frames.map((f) => f / rate)).times;
    const cf = chromaFrames(x);
    const phase = downbeatPhase(times, frames, env, low, hi, cf);
    const downbeats = times.filter((_, i) => i % 4 === phase);
    // refine BPM from the tracked grid (median interval)
    const iv = [];
    for (let i = 1; i < times.length; i++) iv.push(times[i] - times[i - 1]);
    iv.sort((a, b) => a - b);
    const bpm = iv.length ? 60 / iv[iv.length >> 1] : t.bpm;
    const onsets = pickOnsets(env, rate, sensitivity);
    const strength = beatStrength(frames, env, low);
    const dec = Math.max(1, Math.round(rate / 50));
    const envOut = [];
    let mx = 0;
    for (let i = 0; i < env.length; i += dec) { const v = env[i]; envOut.push(v); if (v > mx) mx = v; }
    return {
        bpm: +bpm.toFixed(2), confidence: +t.confidence.toFixed(3),
        times, downbeats, onsets, strength,
        envelope: { rate: rate / dec, values: envOut.map((v) => +(v / (mx || 1)).toFixed(3)) }
    };
}

/**
 * Move each tracked beat onto the attack it belongs to, at 0.5 ms
 * resolution. The tracker places beats on 11.6 ms envelope frames and
 * lands up to ~20 ms off the hit.
 *
 * 1. Each beat looks within +/-25 ms for the steepest rise of short-time
 *    (2 ms) log energy over 4 ms.
 * 2. Strong rises (drum hits: at least 0.6 x the 90th-percentile rise,
 *    and 3 dB) are anchors. A robust line through the anchors of the
 *    12 beats either side (Theil-Sen; wider where fewer than 4 anchors
 *    are that close) is the local beat grid.
 * 3. An anchor keeps its attack unless it is more than 20 ms off that
 *    grid (then it was some other event). A weaker beat keeps its attack
 *    only if it is within 8 ms of the grid, else it takes the grid time:
 *    without drums (intros, breaks) the nearest rise is often a chord or
 *    a vocal, not the beat. With too few anchors nearby, a beat keeps its
 *    attack if it rose by 3 dB, else its tracked time.
 * On generated songs with known beats this takes the median error from
 * 5-13 ms to under 1 ms (test/songs.test.mjs measures it).
 * @returns {{ times: number[], moved: number, rise: number[] (dB) }}
 */
export function refineBeats(x, sr, times, { search = 0.025, minRiseDb = 3, window = 12, tol = 0.008 } = {}) {
    const L = Math.max(4, Math.round(0.002 * sr)), half = L >> 1;
    const H = Math.max(1, Math.round(0.0005 * sr));
    const r = Math.max(1, Math.round((0.002 * sr) / H));
    const W = Math.round(search * sr);
    const n = times.length;
    const att = new Array(n).fill(null), rise = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
        const c = Math.round(times[i] * sr);
        const a = Math.max(half, c - W - r * H), b = Math.min(x.length - half - 1, c + W + r * H);
        if (b - a < 4 * H) continue;
        const E = [];
        for (let s0 = a; s0 <= b; s0 += H) {
            let e = 0;
            for (let k = s0 - half; k < s0 + half; k++) e += x[k] * x[k];
            E.push(Math.log(e / L + 1e-12));
        }
        let best = -Infinity, bk = -1;
        for (let k = r; k < E.length - r; k++) { const d = E[k + r] - E[k - r]; if (d > best) { best = d; bk = k; } }
        if (bk < 0) continue;
        rise[i] = (best * 10) / Math.LN10;
        att[i] = (a + bk * H) / sr;
    }
    const sorted = rise.filter((v) => v > 0).sort((p, q) => p - q);
    const p90 = sorted.length ? sorted[Math.floor(sorted.length * 0.9)] : 0;
    const anchorDb = Math.max(minRiseDb, 0.6 * p90);
    const isAnchor = rise.map((v, i) => att[i] !== null && v >= anchorDb);
    const out = new Array(n);
    let moved = 0;
    for (let i = 0; i < n; i++) {
        let pts = [];
        for (const w of [window, 2 * window, 4 * window]) {       // widen at the edges of drumless parts
            pts = [];
            for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) if (j !== i && isAnchor[j]) pts.push([j, att[j]]);
            if (pts.length >= 4) break;
        }
        let pred = null;
        if (pts.length >= 4) {
            const slopes = [];
            for (let u = 0; u < pts.length; u++) for (let v = u + 1; v < pts.length; v++) slopes.push((pts[v][1] - pts[u][1]) / (pts[v][0] - pts[u][0]));
            slopes.sort((p, q) => p - q);
            const m = slopes[slopes.length >> 1];
            const ints = pts.map(([j, t]) => t - m * j).sort((p, q) => p - q);
            pred = ints[ints.length >> 1] + m * i;
        }
        let t;
        if (att[i] !== null && isAnchor[i] && (pred === null || Math.abs(att[i] - pred) <= 0.02)) t = att[i];
        else if (pred !== null) t = att[i] !== null && rise[i] >= minRiseDb && Math.abs(att[i] - pred) <= tol ? att[i] : pred;
        else t = att[i] !== null && rise[i] >= minRiseDb ? att[i] : times[i];
        if (Math.abs(t - times[i]) > 1e-4) moved++;
        out[i] = +t.toFixed(4);
    }
    for (let i = 1; i < n; i++) if (out[i] <= out[i - 1]) out[i] = +(out[i - 1] + 1 / sr).toFixed(5);
    return { times: out, moved, rise: rise.map((v) => +v.toFixed(1)) };
}

/**
 * How hard each beat hits, 0..1: the onset peak within ±2 frames (±23 ms)
 * of the beat, half full-band flux and half low-band (kick) flux, each
 * scaled by its 95th percentile so one huge hit does not flatten the rest.
 * Used to put cuts on the accents rather than on every beat.
 */
export function beatStrength(frames, env, low) {
    const peak = (arr, f) => { let m = 0; for (let k = Math.max(0, f - 2); k <= Math.min(arr.length - 1, f + 2); k++) if (arr[k] > m) m = arr[k]; return m; };
    const a = frames.map((f) => peak(env, f)), b = frames.map((f) => peak(low, f));
    const p95 = (v) => { const s = [...v].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] || 1; };
    const na = p95(a), nb = p95(b);
    return frames.map((_, i) => +Math.min(1, 0.5 * a[i] / na + 0.5 * b[i] / nb).toFixed(3));
}

/* ---------- key ---------- */

const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
export const PITCH_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export function chromagram(mono, sr) {
    const x = sr === ANALYSIS_SR ? mono : resample(mono, sr, ANALYSIS_SR, 8);
    const n = 4096, hop = 2048;
    const pc = new Int8Array(n / 2 + 1).fill(-1);
    for (let b = 1; b <= n / 2; b++) {
        const f = (b * ANALYSIS_SR) / n;
        if (f < 55 || f > 2000) continue;
        const midi = 69 + 12 * Math.log2(f / 440);
        pc[b] = ((Math.round(midi) % 12) + 12) % 12;
    }
    const chroma = new Float64Array(12);
    stft(x, n, hop, (mag) => {
        const fr = new Float64Array(12);
        for (let b = 0; b < mag.length; b++) if (pc[b] >= 0) fr[pc[b]] += mag[b] * mag[b];
        let s = 0; for (const v of fr) s += v;
        if (s > 0) for (let i = 0; i < 12; i++) chroma[i] += fr[i] / s;
    });
    return chroma;
}

function pearson(a, b) {
    const n = a.length;
    let ma = 0, mb = 0;
    for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
    ma /= n; mb /= n;
    let s = 0, sa = 0, sb = 0;
    for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; s += x * y; sa += x * x; sb += y * y; }
    return s / Math.sqrt(sa * sb + 1e-12);
}

export function detectKey(mono, sr) {
    const chroma = chromagram(mono, sr);
    let best = null;
    const all = [];
    for (let tonic = 0; tonic < 12; tonic++) {
        for (const [mode, prof] of [['major', KK_MAJOR], ['minor', KK_MINOR]]) {
            const rot = prof.map((_, i) => prof[(i - tonic + 12) % 12]);
            const r = pearson(chroma, rot);
            all.push(r);
            if (!best || r > best.r) best = { tonic, mode, r };
        }
    }
    all.sort((a, b) => b - a);
    return {
        key: `${PITCH_NAMES[best.tonic]} ${best.mode}`,
        tonic: best.tonic, mode: best.mode,
        confidence: +Math.max(0, all[0] - all[1]).toFixed(3),
        chroma: Array.from(chroma, (v) => +v.toFixed(3))
    };
}

/* ---------- sections ---------- */

/** Section boundaries from beat-synchronous features (Foote novelty). */
export function detectSections(mono, sr, beats, { kernelBeats = 16, minBeats = 8 } = {}) {
    if (!beats || beats.length < kernelBeats * 2) return [{ start: 0, end: mono.length / sr, energy: 1, label: 'song' }];
    const x = sr === ANALYSIS_SR ? mono : resample(mono, sr, ANALYSIS_SR, 8);
    const feats = [];
    for (let i = 0; i < beats.length - 1; i++) {
        const a = Math.floor(beats[i] * ANALYSIS_SR), b = Math.min(x.length, Math.floor(beats[i + 1] * ANALYSIS_SR));
        let e = 0, zc = 0;
        for (let k = a; k < b; k++) { e += x[k] * x[k]; if (k > a && (x[k] >= 0) !== (x[k - 1] >= 0)) zc++; }
        const rms = Math.sqrt(e / Math.max(1, b - a));
        const ch = chromagram(x.subarray(a, b), ANALYSIS_SR);
        let cs = 0; for (const v of ch) cs += v;
        feats.push([...Array.from(ch, (v) => v / (cs || 1)), 20 * Math.log10(rms + 1e-6) / 20, zc / Math.max(1, b - a) * 10]);
    }
    // standardize feature columns
    const d = feats[0].length;
    for (let j = 0; j < d; j++) {
        let m = 0; for (const f of feats) m += f[j]; m /= feats.length;
        let s = 0; for (const f of feats) s += (f[j] - m) ** 2; s = Math.sqrt(s / feats.length) || 1;
        for (const f of feats) f[j] = (f[j] - m) / s;
    }
    const n = feats.length;
    const sim = (i, j) => {
        let s = 0, a = 0, b = 0;
        for (let k = 0; k < d; k++) { s += feats[i][k] * feats[j][k]; a += feats[i][k] ** 2; b += feats[j][k] ** 2; }
        return s / Math.sqrt(a * b + 1e-12);
    };
    const L = Math.min(kernelBeats, Math.floor(n / 4));
    const nov = new Float64Array(n);
    for (let c = L; c < n - L; c++) {
        let s = 0;
        for (let i = -L; i < L; i++) for (let j = -L; j < L; j++) {
            const sign = (i < 0) === (j < 0) ? 1 : -1;
            const g = Math.exp(-((i + 0.5) ** 2 + (j + 0.5) ** 2) / (2 * (L / 2) ** 2));
            s += sign * g * sim(c + i, c + j);
        }
        nov[c] = s;
    }
    const peaks = [];
    const mean = nov.reduce((a, b) => a + b, 0) / n;
    for (let c = 1; c < n - 1; c++) {
        if (nov[c] <= mean || nov[c] < nov[c - 1] || nov[c] < nov[c + 1]) continue;
        if (peaks.length && c - peaks[peaks.length - 1] < minBeats) {
            if (nov[c] > nov[peaks[peaks.length - 1]]) peaks[peaks.length - 1] = c;
            continue;
        }
        peaks.push(c);
    }
    const bounds = [0, ...peaks, n];
    const secs = [];
    for (let i = 0; i < bounds.length - 1; i++) {
        const a = bounds[i], b = bounds[i + 1];
        const s0 = beats[a], s1 = i === bounds.length - 2 ? mono.length / sr : beats[b];
        const i0 = Math.floor(s0 * sr), i1 = Math.min(mono.length, Math.floor(s1 * sr));
        let e = 0; for (let k = i0; k < i1; k++) e += mono[k] * mono[k];
        secs.push({ start: +s0.toFixed(3), end: +s1.toFixed(3), energy: Math.sqrt(e / Math.max(1, i1 - i0)) });
    }
    const top = secs.reduce((m, s) => (s.energy > m.energy ? s : m), secs[0]);
    const maxE = top.energy || 1;
    secs.forEach((s, i) => {
        s.energy = +(s.energy / maxE).toFixed(3);
        s.label = s === top ? 'peak' : i === 0 ? 'intro' : i === secs.length - 1 ? 'outro' : 'section';
    });
    return secs;
}

/* ---------- fit to length ---------- */

/**
 * Re-edit a song to a target length by removing (or repeating) whole bars
 * from the middle, so every join lands on a downbeat. The remainder of
 * less than a bar is taken off the end (which the caller fades).
 * @returns {{segments:[number,number][], length:number}} source ranges in order
 */
export function fitToLength(duration, downbeats, target, { keepIntroBars = 2 } = {}) {
    if (!downbeats || downbeats.length < 4 || target >= duration - 1e-3 && target <= duration + 1e-3) {
        return { segments: [[0, Math.min(duration, target)]], length: Math.min(duration, target) };
    }
    const bars = [];
    for (let i = 0; i < downbeats.length - 1; i++) bars.push([downbeats[i], downbeats[i + 1]]);
    const barLen = bars.reduce((s, b) => s + (b[1] - b[0]), 0) / bars.length;
    if (target < duration) {
        if (target <= downbeats[0] + barLen) return { segments: [[0, target]], length: target };
        const remove = duration - target;
        let k = Math.floor(remove / barLen);
        k = Math.max(0, Math.min(k, bars.length - keepIntroBars - 1));
        if (k === 0) return { segments: [[0, target]], length: target };
        const startBar = Math.max(keepIntroBars, Math.floor((bars.length - k) / 2));
        const cutA = bars[startBar][0], cutB = bars[Math.min(bars.length - 1, startBar + k)][0];
        const segs = [[0, cutA], [cutB, duration]];
        let len = cutA + (duration - cutB);
        if (len > target) { segs[1][1] = duration - (len - target); len = target; }
        return { segments: segs, length: +len.toFixed(4) };
    }
    // longer: repeat a block of bars from the middle
    const add = target - duration;
    let k = Math.max(1, Math.ceil(add / barLen));
    k = Math.min(k, bars.length - keepIntroBars);
    const startBar = Math.max(0, Math.floor((bars.length - k) / 2));
    const a = bars[startBar][0], b = bars[Math.min(bars.length - 1, startBar + k - 1)][1];
    const segs = [[0, b]];
    let len = b;
    while (len + (b - a) + (duration - b) < target - 1e-6) { segs.push([a, b]); len += b - a; }
    segs.push([a, duration]);
    len += duration - a;
    if (len > target) { const last = segs[segs.length - 1]; last[1] -= len - target; len = target; }
    return { segments: segs, length: +len.toFixed(4) };
}
