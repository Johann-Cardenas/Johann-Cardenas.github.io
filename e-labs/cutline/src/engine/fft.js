/* ============================================================
   Cutline — radix-2 FFT and short-time Fourier helpers.
   In place, iterative, with cached twiddles and bit-reversal tables.
   ============================================================ */

const cache = new Map();

function plan(n) {
    if (cache.has(n)) return cache.get(n);
    if (n & (n - 1)) throw new RangeError('FFT size must be a power of two');
    const rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
        let r = 0;
        for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
        rev[i] = r;
    }
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = -Math.sin((2 * Math.PI * i) / n); }
    const p = { rev, cos, sin };
    cache.set(n, p);
    return p;
}

/** Forward FFT of (re, im), in place. inverse=true gives the unscaled inverse. */
export function fft(re, im, inverse = false) {
    const n = re.length;
    const { rev, cos, sin } = plan(n);
    for (let i = 0; i < n; i++) {
        const j = rev[i];
        if (j > i) {
            let t = re[i]; re[i] = re[j]; re[j] = t;
            t = im[i]; im[i] = im[j]; im[j] = t;
        }
    }
    const sgn = inverse ? -1 : 1;
    for (let size = 2; size <= n; size <<= 1) {
        const half = size >> 1, step = n / size;
        for (let i = 0; i < n; i += size) {
            for (let j = 0, k = 0; j < half; j++, k += step) {
                const wr = cos[k], wi = sgn * sin[k];
                const a = i + j, b = a + half;
                const tr = re[b] * wr - im[b] * wi;
                const ti = re[b] * wi + im[b] * wr;
                re[b] = re[a] - tr; im[b] = im[a] - ti;
                re[a] += tr; im[a] += ti;
            }
        }
    }
}

const windows = new Map();
/** Periodic Hann window (sums to a constant at 50% and 75% overlap). */
export function hann(n) {
    const key = 'hann' + n;
    if (windows.has(key)) return windows.get(key);
    const w = new Float64Array(n);
    for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    windows.set(key, w);
    return w;
}

/**
 * Magnitude STFT. Calls onFrame(mag, frameIndex) for each frame so callers
 * can reduce on the fly instead of holding the whole spectrogram.
 * Frames start at i*hop; the first frame is zero-padded on the left by n/2
 * so frame i is CENTRED on sample i*hop.
 */
export function stft(x, n, hop, onFrame) {
    const w = hann(n);
    const re = new Float64Array(n), im = new Float64Array(n);
    const mag = new Float64Array(n / 2 + 1);
    const frames = Math.max(1, Math.floor(x.length / hop) + 1);
    for (let f = 0; f < frames; f++) {
        const c = f * hop - n / 2;
        for (let i = 0; i < n; i++) {
            const k = c + i;
            re[i] = k >= 0 && k < x.length ? x[k] * w[i] : 0;
            im[i] = 0;
        }
        fft(re, im);
        for (let i = 0; i <= n / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
        onFrame(mag, f);
    }
    return frames;
}

export const nextPow2 = (n) => 1 << Math.ceil(Math.log2(Math.max(2, n)));
