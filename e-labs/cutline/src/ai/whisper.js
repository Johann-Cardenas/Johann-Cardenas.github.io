/* ============================================================
   Cutline — speech recognition (opt-in, runs on this device).

   Whisper through transformers.js, loaded from a CDN on first use;
   weights are cached by the browser. Audio never leaves the page.

   Word timestamps: transformers.js v3 reports broken word timings when
   its own 30 s chunking is used (huggingface/transformers.js#1358) and
   none on WebGPU (#820), so this module runs on WASM and cuts the
   audio itself into windows of at most 28 s that end in silence where
   one exists, then offsets each window's words.
   ============================================================ */

import { detectSilence } from '../engine/silence.js';
import { resample, mixToMono } from '../engine/dsp.js';
import { wordsFromRecognizer } from '../engine/captions.js';

const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3';
export const ASR_MODELS = {
    'base': { id: 'onnx-community/whisper-base_timestamped', label: 'Whisper base (multilingual)', approxMB: 150 },
    'base.en': { id: 'onnx-community/whisper-base.en_timestamped', label: 'Whisper base (English only, more accurate in English)', approxMB: 150 }
};

let lib = null;
const pipes = new Map();

async function load(modelKey, onProgress) {
    if (!lib) lib = await import(/* @vite-ignore */ TRANSFORMERS);
    if (pipes.has(modelKey)) return pipes.get(modelKey);
    const id = ASR_MODELS[modelKey].id;
    const progress_callback = (p) => { if (onProgress && p.status === 'progress') onProgress({ stage: 'download', file: p.file, loaded: p.loaded, total: p.total }); };
    let pipe;
    try {
        pipe = await lib.pipeline('automatic-speech-recognition', id, { device: 'wasm', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q8' }, progress_callback });
    } catch (e) {
        console.warn('quantized decoder unavailable, using defaults', e);
        pipe = await lib.pipeline('automatic-speech-recognition', id, { device: 'wasm', progress_callback });
    }
    pipes.set(modelKey, pipe);
    return pipe;
}

/** Windows of <= maxLen seconds, ending in the middle of a silence when possible. */
export function speechWindows(duration, silences, maxLen = 28) {
    const out = [];
    let t = 0;
    while (t < duration - 0.05) {
        let end = Math.min(duration, t + maxLen);
        if (end < duration) {
            const cand = silences.filter(([a, b]) => (a + b) / 2 > t + maxLen * 0.4 && (a + b) / 2 < end).map(([a, b]) => (a + b) / 2);
            if (cand.length) end = cand[cand.length - 1];
        }
        out.push([t, end]);
        t = end;
    }
    return out;
}

/**
 * Transcribe decoded audio. Returns { words: [{id,w,s,e}], text, language }.
 * opts: { model: 'base'|'base.en', language: 'english'|null, task: 'transcribe'|'translate', onProgress, signal }
 */
export async function transcribe(audio, { model = 'base', language = null, task = 'transcribe', onProgress, signal } = {}) {
    const pipe = await load(model, onProgress);
    const mono16 = resample(mixToMono(audio.channels), audio.sr, 16000, 8);
    const dur = mono16.length / 16000;
    const sil = detectSilence([mono16], 16000, { minSilence: 0.25, pad: 0 }).ranges;
    const wins = speechWindows(dur, sil);
    const words = [];
    const segments = [];
    for (let i = 0; i < wins.length; i++) {
        if (signal && signal.aborted) throw new Error('cancelled');
        const [a, b] = wins[i];
        const chunk = mono16.subarray(Math.floor(a * 16000), Math.ceil(b * 16000));
        // skip windows that are silence end to end
        let e = 0; for (let k = 0; k < chunk.length; k += 64) e = Math.max(e, Math.abs(chunk[k]));
        onProgress && onProgress({ stage: 'transcribe', done: i, total: wins.length });
        if (e < 0.003) continue;
        const opts = { return_timestamps: task === 'translate' ? true : 'word', task };
        if (language && model !== 'base.en') opts.language = language;
        const r = await pipe(chunk, opts);
        if (task === 'translate') {
            for (const c of r.chunks || []) segments.push({ text: c.text.trim(), s: a + (c.timestamp[0] ?? 0), e: a + (c.timestamp[1] ?? (b - a)) });
        } else {
            for (const w of wordsFromRecognizer(r.chunks || [])) words.push({ ...w, s: +(w.s + a).toFixed(3), e: +(w.e + a).toFixed(3) });
        }
    }
    onProgress && onProgress({ stage: 'transcribe', done: wins.length, total: wins.length });
    words.forEach((w, i) => { w.id = 'w' + i; });
    return { words, segments, text: words.map((w) => w.w).join(' '), model: ASR_MODELS[model].id, task };
}
