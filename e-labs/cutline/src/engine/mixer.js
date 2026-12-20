/* ============================================================
   Cutline — the mixer: project + decoded media audio -> stereo mix.

   The preview plays the output of this function and the export
   encodes it, so the two cannot disagree. Work is split in two
   stages so dragging a volume slider does not re-run a time-stretch:

     stage A  read the source range at the clip's speed (WSOLA when
              pitch is preserved, varispeed otherwise), reverse,
              de-noise, voice effects, EQ, compression — cached by
              the clip's audio-relevant fields
     stage B  volume (with keyframes), pan, fades — cheap, every mix

   Then tracks are summed with their own volume/pan/mute/solo, music is
   ducked under voice if asked, and the master is normalized to a
   loudness target (BS.1770-4) behind a peak limiter.
   ============================================================ */

import { clamp, dbToGain } from './util.js';
import { resample, readLinear, biquad, applyBiquad, compress, limit, applyFades, denoise, rmsEnvelope } from './dsp.js';
import { wsola, pitchShift } from './stretch.js';
import { measureLoudness } from './loudness.js';
import { isCurve, speedAt, sourceTime } from './time.js';
import { evalKeyframes } from './keyframes.js';
import { trackById, mainTrack } from './project.js';

export const VOICE_FX = {
    none: 'None', robot: 'Robot', chipmunk: 'Chipmunk', deep: 'Deep', echo: 'Echo',
    radio: 'Radio', telephone: 'Telephone', megaphone: 'Megaphone', cave: 'Cave', vinyl: 'Vinyl'
};

/** Does this clip contribute sound? */
export function clipHasAudio(p, c) {
    if (c.kind === 'audio') return true;
    if (c.kind !== 'video' || !c.audio || c.audio.detached || c.freeze) return false;
    const m = p.media[c.mediaId];
    return !!(m && m.hasAudio);
}

export function stageAKey(c) {
    const a = c.audio || {};
    return JSON.stringify([c.mediaId, +c.in.toFixed(5), +c.out.toFixed(5), +c.duration.toFixed(5), c.speed, c.reverse,
        a.denoise, a.voiceFx, a.enhance, a.eq, a.compressor, a.karaoke]);
}

/** Copy [a, b) seconds of the source, resampled to sr. */
function extract(src, a, b, sr) {
    const i0 = Math.max(0, Math.floor(a * src.sr)), i1 = Math.min(src.channels[0].length, Math.ceil(b * src.sr));
    const chans = src.channels.map((ch) => ch.subarray(i0, Math.max(i0, i1)));
    const st = chans.length === 1 ? [chans[0], chans[0]] : chans.slice(0, 2);
    return st.map((ch) => (src.sr === sr ? Float32Array.from(ch) : resample(ch, src.sr, sr, 8)));
}

/** Stage A: the clip's sound, its exact timeline length, before gain. */
export function renderClipSource(c, src, sr) {
    const n = Math.max(1, Math.round(c.duration * sr));
    if (!src || c.freeze) return [new Float32Array(n), new Float32Array(n)];
    const pitchKeep = c.speed && c.speed.preservePitch !== false;
    const curve = isCurve(c);
    const v = (c.speed && c.speed.value) || 1;
    let out;
    if (!curve && Math.abs(v - 1) < 1e-6) {
        out = extract(src, c.in, c.out, sr);
        if (c.reverse) out.forEach((ch) => ch.reverse());
    } else if (pitchKeep) {
        let seg = extract(src, c.in, c.out, sr);
        if (c.reverse) seg.forEach((ch) => ch.reverse());
        const rate = curve ? (t) => Math.abs(speedAt(c, t)) : v;
        out = wsola(seg, sr, rate, { outLength: n });
    } else {
        // varispeed: read the source at s(t), pitch follows speed (tape)
        const full = extract(src, 0, Infinity, sr);
        out = full.map(() => new Float32Array(n));
        for (let i = 0; i < n; i++) {
            const s = sourceTime(c, i / sr) * sr;
            for (let k = 0; k < out.length; k++) out[k][i] = readLinear(full[k], s);
        }
    }
    // exact length
    out = out.map((ch) => {
        if (ch.length === n) return ch;
        const r = new Float32Array(n);
        r.set(ch.subarray(0, Math.min(n, ch.length)));
        return r;
    });
    const a = c.audio || {};
    if (a.karaoke) {
        // classic centre-channel cancellation: removes what is panned dead
        // centre (usually the lead vocal) and leaves the side signal
        for (let i = 0; i < n; i++) { const s = (out[0][i] - out[1][i]) * 0.7; out[0][i] = s; out[1][i] = s; }
    }
    if (a.denoise > 0) out.forEach((ch) => denoise(ch, sr, a.denoise));
    if (a.voiceFx && a.voiceFx !== 'none') out = voiceFx(out, sr, a.voiceFx);
    if (a.enhance) out.forEach((ch) => voiceEnhance(ch, sr));
    if (a.eq && (a.eq.low || a.eq.mid || a.eq.high)) {
        for (const ch of out) {
            if (a.eq.low) applyBiquad(ch, biquad('lowshelf', 150, sr, 0.7, a.eq.low));
            if (a.eq.mid) applyBiquad(ch, biquad('peak', 1200, sr, 0.8, a.eq.mid));
            if (a.eq.high) applyBiquad(ch, biquad('highshelf', 6000, sr, 0.7, a.eq.high));
        }
    }
    if (a.compressor > 0) {
        const amt = clamp(a.compressor, 0, 1);
        out.forEach((ch) => compress(ch, sr, { threshold: -12 - 18 * amt, ratio: 1.5 + 4.5 * amt, makeup: 6 * amt }));
    }
    return out;
}

function voiceEnhance(ch, sr) {
    applyBiquad(ch, biquad('highpass', 80, sr, 0.7));
    applyBiquad(ch, biquad('peak', 300, sr, 1, -2));
    applyBiquad(ch, biquad('peak', 3500, sr, 1, 3));
    applyBiquad(ch, biquad('highshelf', 10000, sr, 0.7, 2));
    compress(ch, sr, { threshold: -22, ratio: 3, attack: 0.008, release: 0.15, makeup: 4 });
}

export function voiceFx(chans, sr, fx) {
    const n = chans[0].length;
    switch (fx) {
        case 'chipmunk': return pitchShift(chans, sr, 1.6);
        case 'deep': return pitchShift(chans, sr, 0.72);
        case 'robot': {
            const out = chans.map((ch) => Float32Array.from(ch));
            for (const ch of out) for (let i = 0; i < n; i++) ch[i] *= 0.5 + 0.5 * Math.sin(2 * Math.PI * 60 * i / sr) + 0.35 * Math.sign(Math.sin(2 * Math.PI * 30 * i / sr));
            return out.map((ch) => { applyBiquad(ch, biquad('peak', 1500, sr, 2, 6)); return ch; });
        }
        case 'echo': {
            const d = Math.round(0.28 * sr);
            return chans.map((ch) => { const o = Float32Array.from(ch); for (let i = d; i < n; i++) o[i] += o[i - d] * 0.42; return o; });
        }
        case 'radio': case 'telephone': case 'megaphone': {
            const lo = fx === 'telephone' ? 300 : fx === 'megaphone' ? 500 : 400;
            const hi = fx === 'telephone' ? 3400 : fx === 'megaphone' ? 4000 : 3000;
            const drive = fx === 'megaphone' ? 4 : fx === 'radio' ? 2 : 1.2;
            return chans.map((ch) => {
                const o = Float32Array.from(ch);
                applyBiquad(o, biquad('highpass', lo, sr, 0.9)); applyBiquad(o, biquad('lowpass', hi, sr, 0.9));
                for (let i = 0; i < n; i++) o[i] = Math.tanh(o[i] * drive) / Math.tanh(drive) * 0.9;
                return o;
            });
        }
        case 'cave': {
            // Schroeder: four parallel combs into two all-passes
            const combs = [1557, 1617, 1491, 1422].map((d) => Math.round((d * sr) / 44100));
            return chans.map((ch, ci) => {
                const wet = new Float32Array(n);
                for (const d0 of combs) {
                    const d = d0 + ci * 23, buf = new Float32Array(d);
                    let k = 0;
                    for (let i = 0; i < n; i++) { const y = buf[k]; buf[k] = ch[i] + y * 0.84; wet[i] += y * 0.25; k = (k + 1) % d; }
                }
                for (const d of [225, 556].map((x) => Math.round((x * sr) / 44100))) {
                    const buf = new Float32Array(d);
                    let k = 0;
                    for (let i = 0; i < n; i++) { const b = buf[k]; const y = -wet[i] + b; buf[k] = wet[i] + b * 0.5; wet[i] = y; k = (k + 1) % d; }
                }
                const o = new Float32Array(n);
                for (let i = 0; i < n; i++) o[i] = ch[i] * 0.6 + wet[i] * 0.7;
                return o;
            });
        }
        case 'vinyl': {
            let seed = 12345;
            const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
            return chans.map((ch) => {
                const o = Float32Array.from(ch);
                applyBiquad(o, biquad('highpass', 120, sr, 0.7)); applyBiquad(o, biquad('lowpass', 5500, sr, 0.7));
                for (let i = 0; i < n; i++) { o[i] += (rnd() - 0.5) * 0.004; if (rnd() < 0.0002) o[i] += (rnd() - 0.5) * 0.3; }
                return o;
            });
        }
        default: return chans;
    }
}

/** Stage B: gain, pan and fades into a fresh stereo pair. */
export function applyClipGain(c, chans, sr) {
    const a = c.audio || {};
    const n = chans[0].length;
    const L = Float32Array.from(chans[0]), R = Float32Array.from(chans[1]);
    if (a.mute) return [new Float32Array(n), new Float32Array(n)];
    const volK = c.keyframes && c.keyframes['audio.volume'];
    const panK = c.keyframes && c.keyframes['audio.pan'];
    const block = 128;
    for (let b = 0; b < n; b += block) {
        const t = b / sr;
        const vol = volK && volK.length ? evalKeyframes(volK, t) : (a.volume ?? 1);
        const pan = clamp(panK && panK.length ? evalKeyframes(panK, t) : (a.pan || 0), -1, 1);
        const gl = vol * Math.cos((pan + 1) * Math.PI / 4) * Math.SQRT2;
        const gr = vol * Math.sin((pan + 1) * Math.PI / 4) * Math.SQRT2;
        const e = Math.min(n, b + block);
        for (let i = b; i < e; i++) { L[i] *= gl; R[i] *= gr; }
    }
    applyFades(L, sr, a.fadeIn || 0, a.fadeOut || 0);
    applyFades(R, sr, a.fadeIn || 0, a.fadeOut || 0);
    return [L, R];
}

/** A track counts as "voice" for ducking when the user says so, or when it
    is the main track (camera speech). */
export const isVoiceTrack = (p, t) => t && (t.role === 'voice' || (t.role !== 'music' && t.kind === 'main'));

/**
 * Mix the project.
 * @param {object} p project
 * @param {(mediaId:string)=>({channels:Float32Array[], sr:number}|null)} getAudio decoded media
 * @param {{sr?:number, cache?:Map, normalize?:boolean, duration?:number}} opts
 */
export function mixProject(p, getAudio, { sr = 48000, cache = new Map(), normalize, duration } = {}) {
    const end = duration ?? p.clips.reduce((e, c) => Math.max(e, c.start + c.duration), 0);
    const n = Math.max(1, Math.ceil(end * sr));
    const anySolo = p.tracks.some((t) => t.solo);
    const perTrack = new Map();
    const used = new Set();
    for (const c of p.clips) {
        if (!clipHasAudio(p, c)) continue;
        const t = trackById(p, c.trackId);
        if (!t || t.muted || (anySolo && !t.solo)) continue;
        const src = getAudio(c.mediaId);
        if (!src) continue;
        const key = stageAKey(c);
        used.add(key);
        let a = cache.get(key);
        if (!a) { a = renderClipSource(c, src, sr); cache.set(key, a); }
        const [L, R] = applyClipGain(c, a, sr);
        if (!perTrack.has(t.id)) perTrack.set(t.id, [new Float32Array(n), new Float32Array(n)]);
        const [TL, TR] = perTrack.get(t.id);
        const off = Math.round(c.start * sr);
        for (let i = 0; i < L.length && off + i < n; i++) { TL[off + i] += L[i]; TR[off + i] += R[i]; }
    }
    // drop cache entries no clip uses any more
    for (const k of cache.keys()) if (!used.has(k)) cache.delete(k);

    // ducking: music dips while any voice track is active
    const duck = p.mix && p.mix.ducking;
    if (duck && duck.enabled) {
        const voiceIds = [...perTrack.keys()].filter((id) => isVoiceTrack(p, trackById(p, id)));
        if (voiceIds.length) {
            const rate = 100;
            const presence = new Float32Array(Math.ceil(n / sr * rate) + 1);
            for (const id of voiceIds) {
                const [L] = perTrack.get(id);
                const env = rmsEnvelope(L, sr, rate, 0.03);
                for (let i = 0; i < env.length; i++) if (env[i] > dbToGain(-42)) presence[i] = 1;
            }
            // attack 60 ms, release 450 ms
            const sm = new Float32Array(presence.length);
            let g = 0;
            for (let i = 0; i < presence.length; i++) {
                const k = presence[i] > g ? 1 - Math.exp(-1 / (0.06 * rate)) : 1 - Math.exp(-1 / (0.45 * rate));
                g += (presence[i] - g) * k;
                sm[i] = g;
            }
            const depth = 1 - dbToGain(-(duck.amount || 12));
            for (const [id, [L, R]] of perTrack) {
                if (voiceIds.includes(id)) continue;
                for (let i = 0; i < n; i++) {
                    const pos = (i / sr) * rate, k = Math.floor(pos), f = pos - k;
                    const v = (sm[k] || 0) * (1 - f) + (sm[k + 1] || 0) * f;
                    const gg = 1 - depth * v;
                    L[i] *= gg; R[i] *= gg;
                }
            }
        }
    }
    const L = new Float32Array(n), R = new Float32Array(n);
    for (const [id, [TL, TR]] of perTrack) {
        const t = trackById(p, id);
        const vol = t.volume ?? 1, pan = clamp(t.pan || 0, -1, 1);
        const gl = vol * Math.cos((pan + 1) * Math.PI / 4) * Math.SQRT2, gr = vol * Math.sin((pan + 1) * Math.PI / 4) * Math.SQRT2;
        for (let i = 0; i < n; i++) { L[i] += TL[i] * gl; R[i] += TR[i] * gr; }
    }
    const result = { channels: [L, R], sr, gainDb: 0, before: null, after: null };
    const doNorm = normalize ?? (p.mix && p.mix.normalize);
    if (doNorm && perTrack.size) {
        const before = measureLoudness([L, R], sr, { truePeak: false });
        result.before = before;
        if (Number.isFinite(before.integrated)) {
            const g = clamp((p.mix.target ?? -14) - before.integrated, -30, 30);
            const lin = dbToGain(g);
            for (let i = 0; i < n; i++) { L[i] *= lin; R[i] *= lin; }
            result.gainDb = g;
        }
        // a sample-peak ceiling 0.5 dB under the true-peak target leaves room
        // for inter-sample overs; the export reports the measured true peak
        limit([L, R], sr, (p.mix.truePeak ?? -1) - 0.5);
    }
    return result;
}

/** Measure a finished mix (export report). */
export function mixReport(channels, sr) {
    const m = measureLoudness(channels, sr, { truePeak: true });
    return { integrated: m.integrated, truePeak: m.truePeak, range: m.range, shortTermMax: m.shortTermMax };
}

export const _test = { extract, voiceEnhance, mainTrack };
