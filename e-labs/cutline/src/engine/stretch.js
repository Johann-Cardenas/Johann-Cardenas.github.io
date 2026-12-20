/* ============================================================
   Cutline — time-stretching and pitch shifting (WSOLA).

   Waveform-Similarity Overlap-Add (Verhelst & Roelands, 1993): output
   frames are laid down at a fixed synthesis hop; each one is read from
   the input near where the speed says it should be, shifted within a
   small tolerance to the offset whose waveform best continues the
   previous frame. That alignment is what keeps a sped-up voice from
   sounding phasey — the pitch is untouched because no sample is ever
   played faster, only skipped or repeated by whole periods.

   Supports a time-varying rate (speed curves) and keeps stereo
   coherent: the alignment is searched once on the mono mix and the
   same read positions are used for every channel.
   ============================================================ */

import { hann } from './fft.js';
import { resample, mixToMono } from './dsp.js';

/**
 * @param {Float32Array[]} channels
 * @param {number} sr
 * @param {number|function(number):number} rate  >1 is faster (shorter output).
 *        A function receives OUTPUT time in seconds.
 * @param {{outLength?:number}} opts  force the output length (samples)
 */
export function wsola(channels, sr, rate, { outLength } = {}) {
    const rateAt = typeof rate === 'function' ? rate : () => rate;
    const N = Math.max(256, 2 * Math.round((sr * 0.032) / 2));   // ~32 ms frames
    const Hs = N / 2;
    const tol = Math.round(N / 4);
    const w = hann(N);
    const mono = mixToMono(channels);
    const inLen = mono.length;
    // estimate output length by integrating the rate if not given
    let estLen = outLength;
    if (!estLen) {
        let pos = 0, out = 0;
        while (pos < inLen) { pos += Hs * Math.max(0.01, rateAt(out / sr)); out += Hs; }
        estLen = Math.max(1, Math.round(out - Hs + (pos > inLen ? Hs - (pos - inLen) / Math.max(0.01, rateAt(out / sr)) : 0)));
    }
    const outs = channels.map(() => new Float32Array(estLen + N));
    const wsum = new Float32Array(estLen + N);
    let analysis = 0;          // ideal analysis position (float)
    let prevPos = -1;          // where the previous frame was actually read
    const corr = (nat, cand, inner) => {
        let s = 0, e = 0;
        for (let i = 0; i < N; i += inner) {
            const a = nat + i < inLen ? mono[nat + i] : 0;
            const b = cand + i < inLen ? mono[cand + i] : 0;
            s += a * b; e += b * b;
        }
        return s / Math.sqrt(e + 1e-9);
    };
    for (let k = 0; k * Hs < estLen; k++) {
        const outPos = k * Hs;
        let best = Math.round(analysis);
        if (prevPos >= 0) {
            // the natural continuation of the previous frame; coarse search
            // over the tolerance window, then refine around the winner
            const nat = prevPos + Hs;
            const lo = Math.max(0, Math.round(analysis) - tol), hi = Math.min(inLen - 1, Math.round(analysis) + tol);
            let bestScore = -Infinity;
            for (let cand = lo; cand <= hi; cand += 4) {
                const s = corr(nat, cand, 8);
                if (s > bestScore) { bestScore = s; best = cand; }
            }
            const c0 = best;
            bestScore = -Infinity;
            for (let cand = Math.max(lo, c0 - 4); cand <= Math.min(hi, c0 + 4); cand++) {
                const s = corr(nat, cand, 2);
                if (s > bestScore) { bestScore = s; best = cand; }
            }
        }
        for (let c = 0; c < channels.length; c++) {
            const src = channels[c], dst = outs[c];
            for (let i = 0; i < N; i++) {
                const k2 = best + i;
                if (k2 < inLen) dst[outPos + i] += src[k2] * w[i];
            }
        }
        for (let i = 0; i < N; i++) wsum[outPos + i] += w[i];
        prevPos = best;
        analysis += Hs * Math.max(0.01, rateAt(outPos / sr));
        if (analysis >= inLen) analysis = inLen - 1;
    }
    return outs.map((o) => {
        const r = new Float32Array(estLen);
        for (let i = 0; i < estLen; i++) r[i] = wsum[i] > 1e-3 ? o[i] / wsum[i] : o[i];
        return r;
    });
}

/** Shift pitch by `ratio` (2 = up an octave) keeping duration. */
export function pitchShift(channels, sr, ratio) {
    if (Math.abs(ratio - 1) < 1e-4) return channels.map((c) => Float32Array.from(c));
    const len = channels[0].length;
    // stretch to len*ratio at unchanged pitch, then play it back ratio x faster
    const stretched = wsola(channels, sr, 1 / ratio, { outLength: Math.round(len * ratio) });
    return stretched.map((c) => {
        const r = resample(c, sr * ratio, sr);
        if (r.length === len) return r;
        const out = new Float32Array(len);
        out.set(r.subarray(0, Math.min(len, r.length)));
        return out;
    });
}

/** Semitones to ratio. */
export const semitones = (s) => Math.pow(2, s / 12);
