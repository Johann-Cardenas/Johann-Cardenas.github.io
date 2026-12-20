/* Cutline — MP3 encoding.

   Browsers decode MP3 but cannot encode it (WebCodecs has no MP3 encoder),
   so this uses LAME compiled to JavaScript (lamejs, LGPL), loaded from a
   CDN the first time someone asks for an MP3. Offline, the export says so
   and WAV/AAC remain available. Encoding runs in slices with a yield
   between them so a long song does not freeze the page. */

import { yieldNow } from './pace.js';

const LAME_URL = 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js';
let loading = null;

function loadLame() {
    if (globalThis.lamejs) return Promise.resolve(globalThis.lamejs);
    if (loading) return loading;
    loading = new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = LAME_URL; s.async = true; s.crossOrigin = 'anonymous';
        s.onload = () => (globalThis.lamejs ? res(globalThis.lamejs) : rej(new Error('The MP3 encoder did not load.')));
        s.onerror = () => { loading = null; rej(new Error('The MP3 encoder could not be downloaded (offline?). WAV and AAC export still work.')); };
        document.head.appendChild(s);
    });
    return loading;
}

/** Float [-1, 1] to 16-bit PCM, clipped. */
export function toInt16(f) {
    const out = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) {
        const v = f[i] < -1 ? -1 : f[i] > 1 ? 1 : f[i];
        out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    return out;
}

/** MP3 sample rates LAME accepts directly; anything else is resampled to 48 kHz first. */
const RATES = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];

function resample(ch, from, to) {
    if (from === to) return ch;
    const n = Math.round(ch.length * to / from), out = new Float32Array(n), r = from / to;
    for (let i = 0; i < n; i++) { const x = i * r, k = Math.floor(x), t = x - k; out[i] = (ch[k] || 0) * (1 - t) + (ch[k + 1] ?? ch[k] ?? 0) * t; }
    return out;
}

/**
 * Encode PCM channels to an MP3 Blob.
 * @param {Float32Array[]} channels  1 or 2 channels
 * @param {number} sr                sample rate
 * @param {{kbps?: number, onProgress?: (f:number)=>void, signal?: AbortSignal}} opts
 */
export async function encodeMP3(channels, sr, { kbps = 192, onProgress, signal } = {}) {
    const lame = await loadLame();
    let rate = sr;
    if (!RATES.includes(sr)) { channels = channels.map((c) => resample(c, sr, 48000)); rate = 48000; }
    const stereo = channels.length > 1;
    const L = toInt16(channels[0]), R = stereo ? toInt16(channels[1]) : null;
    const enc = new lame.Mp3Encoder(stereo ? 2 : 1, rate, kbps);
    const parts = [];
    const BLOCK = 1152 * 64;
    for (let i = 0; i < L.length; i += BLOCK) {
        if (signal && signal.aborted) throw new Error('Cancelled');
        const l = L.subarray(i, i + BLOCK);
        const buf = stereo ? enc.encodeBuffer(l, R.subarray(i, i + BLOCK)) : enc.encodeBuffer(l);
        if (buf.length) parts.push(new Uint8Array(buf));
        if (onProgress) onProgress(Math.min(1, (i + BLOCK) / L.length));
        await yieldNow();
    }
    const end = enc.flush();
    if (end.length) parts.push(new Uint8Array(end));
    return new Blob(parts, { type: 'audio/mpeg' });
}
