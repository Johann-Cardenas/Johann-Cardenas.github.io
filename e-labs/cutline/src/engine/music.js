/* ============================================================
   Cutline — procedural music beds and sound effects.

   A licensed music catalogue needs a server and a licence; neither
   exists here. What does exist is a small synthesizer: drums from
   shaped noise and pitch-swept sines, bass and pads from band-limited
   oscillators, plucks from Karplus–Strong strings, arranged in
   sections over a chord progression. Every track is generated in the
   browser from a seed, so it belongs to whoever generated it — the
   one catalogue that is unambiguously cleared for commercial use.

   Because the generator knows exactly where it put every beat, it
   doubles as ground truth for the beat tracker in the test suite.
   ============================================================ */

import { rng, clamp } from './util.js';
import { biquad, applyBiquad } from './dsp.js';

export const MOODS = {
    upbeat: { label: 'Upbeat pop', bpm: 120, mode: 'major', prog: [0, 7, 9, 5], drums: 'four', swing: 0, bright: 1 },
    chill: { label: 'Chill', bpm: 92, mode: 'major', prog: [0, 9, 5, 7], drums: 'chill', swing: 0.1, bright: 0.6 },
    lofi: { label: 'Lo-fi', bpm: 80, mode: 'minor', prog: [0, 5, 10, 3], drums: 'boom', swing: 0.18, bright: 0.4 },
    house: { label: 'House', bpm: 124, mode: 'minor', prog: [0, 8, 3, 10], drums: 'four', swing: 0, bright: 0.9 },
    dramatic: { label: 'Cinematic', bpm: 100, mode: 'minor', prog: [0, 8, 3, 10], drums: 'epic', swing: 0, bright: 0.7 },
    trap: { label: 'Trap', bpm: 140, mode: 'minor', prog: [0, 0, 8, 7], drums: 'trap', swing: 0, bright: 0.8 }
};

const NOTE = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
const SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };

/** Triad (or seventh) above a root given in semitones from the tonic. */
function chordTones(tonicMidi, rootSemis, mode) {
    const sc = SCALE[mode];
    // find the scale degree nearest the root, build stacked thirds in-scale
    let deg = sc.findIndex((s) => s === ((rootSemis % 12) + 12) % 12);
    if (deg < 0) deg = 0;
    const tones = [0, 2, 4].map((k) => {
        const idx = deg + k;
        return tonicMidi + sc[idx % 7] + 12 * Math.floor(idx / 7);
    });
    return tones;
}

/**
 * Generate a stereo bed.
 * @returns {{channels:Float32Array[], sr:number, bpm:number, beats:number[], downbeats:number[], sections:object[], key:string}}
 */
export function generateTrack({ mood = 'upbeat', bpm, bars = 16, key = 0, seed = 7, sr = 48000 } = {}) {
    const M = MOODS[mood] || MOODS.upbeat;
    bpm = bpm || M.bpm;
    const R = rng(seed);
    const beat = 60 / bpm;
    const total = bars * 4 * beat + 1.5;          // + release tail
    const n = Math.round(total * sr);
    const L = new Float32Array(n), Rch = new Float32Array(n);
    const tonic = 48 + key;                         // C3 + key
    const add = (buf, start, sig, gain = 1) => {
        const s = Math.round(start * sr);
        for (let i = 0; i < sig.length && s + i < n; i++) if (s + i >= 0) buf[s + i] += sig[i] * gain;
    };
    const addSt = (start, sig, gain = 1, pan = 0) => {
        add(L, start, sig, gain * Math.cos((pan + 1) * Math.PI / 4) * Math.SQRT2);
        add(Rch, start, sig, gain * Math.sin((pan + 1) * Math.PI / 4) * Math.SQRT2);
    };

    // arrangement: intro (pads), build, drop (full), break, drop, outro
    const sec = arrangement(bars);
    const beats = [], downbeats = [];
    for (let b = 0; b < bars * 4; b++) { beats.push(+(b * beat).toFixed(6)); if (b % 4 === 0) downbeats.push(+(b * beat).toFixed(6)); }

    const kickS = kick(sr), snareS = snare(sr, R), hatS = hat(sr, R), hatO = hat(sr, R, 0.18), clapS = clap(sr, R);
    for (let bar = 0; bar < bars; bar++) {
        const part = sec.find((s) => bar >= s.from && bar < s.to).name;
        const t0 = bar * 4 * beat;
        const root = M.prog[bar % M.prog.length];
        const chord = chordTones(tonic + 12, root, M.mode);
        // pads: whole bar, every section
        const padLevel = part === 'drop' ? 0.10 : part === 'intro' || part === 'outro' ? 0.16 : 0.13;
        for (const [k, note] of chord.entries()) {
            addSt(t0, pad(NOTE(note), 4 * beat + 0.4, sr, M.bright), padLevel, (k - 1) * 0.5);
        }
        const drums = part !== 'intro' && part !== 'outro' && !(part === 'break');
        const full = part === 'drop';
        for (let q = 0; q < 4; q++) {
            const tb = t0 + q * beat;
            if (drums || (part === 'build' && q % 2 === 0)) {
                if (M.drums === 'four' || M.drums === 'epic' || (full && M.drums !== 'trap')) addSt(tb, kickS, 0.9);
                else if (q === 0 || (M.drums === 'trap' && q === 2 && R() < 0.6) || (M.drums === 'boom' && q === 2)) addSt(tb, kickS, 0.9);
                if (q % 2 === 1 && part !== 'build') addSt(tb, M.drums === 'four' ? clapS : snareS, 0.55, 0.05);
            }
            if (part !== 'intro') {
                const sub = M.drums === 'trap' ? 4 : 2;
                for (let s = 0; s < sub; s++) {
                    const sw = s % 2 === 1 ? M.swing * beat / 2 : 0;
                    const ts = tb + (s * beat) / sub + sw;
                    const open = M.drums === 'four' && s === 1;
                    addSt(ts, open ? hatO : hatS, (open ? 0.18 : 0.13) * (0.8 + 0.4 * R()), 0.3);
                }
            }
            // bass on the beat in drops/builds/breaks
            if (part !== 'intro' && part !== 'outro') {
                const bn = tonic - 12 + ((root % 12) + 12) % 12;
                if (full || q % 2 === 0) addSt(tb, bass(NOTE(bn), beat * 0.9, sr), 0.42);
            }
            // plucked arpeggio, eighth notes
            if (part === 'drop' || part === 'break' || part === 'build') {
                for (let e = 0; e < 2; e++) {
                    if (R() < 0.25) continue;
                    const note = chord[(q * 2 + e) % 3] + 12;
                    addSt(tb + (e * beat) / 2, pluck(NOTE(note), beat * 1.5, sr, R), 0.16, (R() - 0.5) * 0.8);
                }
            }
        }
        if (part === 'build' && bar === sec.find((s) => s.name === 'build').to - 1) {
            addSt(t0, riser(4 * beat, sr, R), 0.18);
        }
    }
    // gentle bus: low cut, soft clip, peak normalize to -1 dBFS
    for (const ch of [L, Rch]) applyBiquad(ch, biquad('highpass', 28, sr, 0.7));
    let pk = 0;
    for (let i = 0; i < n; i++) { L[i] = Math.tanh(L[i] * 1.2); Rch[i] = Math.tanh(Rch[i] * 1.2); pk = Math.max(pk, Math.abs(L[i]), Math.abs(Rch[i])); }
    const g = pk > 0 ? 0.89 / pk : 1;
    for (let i = 0; i < n; i++) { L[i] *= g; Rch[i] *= g; }
    const names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
    return {
        channels: [L, Rch], sr, bpm, beats, downbeats,
        sections: sec.map((s) => ({ label: s.name, start: s.from * 4 * beat, end: s.to * 4 * beat })),
        key: `${names[((key % 12) + 12) % 12]} ${M.mode}`, mood
    };
}

function arrangement(bars) {
    const q = Math.max(1, Math.round(bars / 8));
    const plan = [['intro', q], ['build', q], ['drop', 2 * q], ['break', q], ['drop', 2 * q], ['outro', q]];
    const total = plan.reduce((s, p) => s + p[1], 0);
    const scale = bars / total;
    let at = 0;
    const out = plan.map(([name, len], i) => {
        const to = i === plan.length - 1 ? bars : Math.max(at + 1, Math.round(at + len * scale));
        const s = { name, from: at, to: Math.min(bars, to) };
        at = s.to;
        return s;
    }).filter((s) => s.to > s.from);
    out[out.length - 1].to = bars;
    return out;
}

/* ---------- instruments ---------- */

function env(i, sr, a, d) { const t = i / sr; return t < a ? t / a : Math.exp(-(t - a) / d); }

export function kick(sr) {
    const n = Math.round(0.45 * sr), out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
        const t = i / sr;
        const f = 45 + 110 * Math.exp(-t / 0.035);
        ph += (2 * Math.PI * f) / sr;
        out[i] = Math.sin(ph) * Math.exp(-t / 0.16) + (i < sr * 0.002 ? 0.4 * (1 - i / (sr * 0.002)) : 0);
    }
    return out;
}

export function snare(sr, R) {
    const n = Math.round(0.25 * sr), noise = new Float32Array(n), out = new Float32Array(n);
    for (let i = 0; i < n; i++) noise[i] = R() * 2 - 1;
    applyBiquad(noise, biquad('bandpass', 2200, sr, 0.8));
    for (let i = 0; i < n; i++) {
        const t = i / sr;
        out[i] = noise[i] * 2.2 * Math.exp(-t / 0.06) + 0.5 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t / 0.04);
    }
    return out;
}

export function hat(sr, R, decay = 0.035) {
    const n = Math.round((decay * 6) * sr), out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = R() * 2 - 1;
    applyBiquad(out, biquad('highpass', 7000, sr, 0.7));
    for (let i = 0; i < n; i++) out[i] *= Math.exp(-i / sr / decay) * 1.5;
    return out;
}

export function clap(sr, R) {
    const n = Math.round(0.3 * sr), out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = R() * 2 - 1;
    applyBiquad(out, biquad('bandpass', 1400, sr, 1.2));
    for (let i = 0; i < n; i++) {
        const t = i / sr;
        const bursts = [0, 0.011, 0.023].reduce((s, o) => s + (t >= o ? Math.exp(-(t - o) / 0.008) : 0), 0);
        out[i] *= (bursts * 0.7 + Math.exp(-t / 0.08)) * 1.4;
    }
    return out;
}

function bass(f, dur, sr) {
    const n = Math.round(dur * sr), out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
        ph += f / sr;
        const s = Math.sin(2 * Math.PI * ph) + 0.25 * Math.sin(4 * Math.PI * ph) + 0.12 * Math.sin(6 * Math.PI * ph);
        out[i] = s * env(i, sr, 0.005, 0.35) * Math.min(1, (n - i) / (0.02 * sr));
    }
    return out;
}

function pad(f, dur, sr, bright) {
    const n = Math.round(dur * sr), out = new Float32Array(n);
    const det = [0.996, 1, 1.004];
    const phs = [0, 0.33, 0.71];
    const harm = Math.round(3 + 6 * bright);
    for (let i = 0; i < n; i++) {
        let s = 0;
        for (let v = 0; v < 3; v++) {
            phs[v] += (f * det[v]) / sr;
            for (let h = 1; h <= harm; h++) s += Math.sin(2 * Math.PI * phs[v] * h) / h;
        }
        const t = i / sr;
        const a = Math.min(1, t / 0.35) * Math.min(1, (n - i) / (0.4 * sr));
        out[i] = (s / 6) * a;
    }
    return out;
}

/** Karplus–Strong plucked string. */
function pluck(f, dur, sr, R) {
    const n = Math.round(dur * sr), out = new Float32Array(n);
    const p = Math.max(2, Math.round(sr / f));
    const buf = new Float32Array(p);
    for (let i = 0; i < p; i++) buf[i] = R() * 2 - 1;
    let idx = 0;
    for (let i = 0; i < n; i++) {
        const nx = (idx + 1) % p;
        const v = 0.497 * (buf[idx] + buf[nx]);
        out[i] = buf[idx];
        buf[idx] = v;
        idx = nx;
    }
    return out;
}

function riser(dur, sr, R) {
    const n = Math.round(dur * sr), out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
        const t = i / n;
        ph += (200 + 1800 * t * t) / sr;
        out[i] = (0.5 * Math.sin(2 * Math.PI * ph) + 0.5 * (R() * 2 - 1) * t) * t * t;
    }
    applyBiquad(out, biquad('highpass', 300, sr, 0.7));
    return out;
}

/* ---------- sound effects ---------- */

export const SFX = {
    whoosh: 'Whoosh', swoosh: 'Swoosh', riser: 'Riser', impact: 'Impact', boom: 'Sub boom', pop: 'Pop',
    click: 'Click', ding: 'Ding', shutter: 'Camera shutter', glitch: 'Glitch', typing: 'Typing', notify: 'Notification',
    tick: 'Clock tick', rewind: 'Rewind'
};

/** Generate one sound effect as stereo channels. */
export function generateSfx(type, sr = 48000, seed = 3) {
    const R = rng(seed);
    let mono;
    const noise = (n) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = R() * 2 - 1; return a; };
    switch (type) {
        case 'whoosh':
        case 'swoosh': {
            const dur = type === 'whoosh' ? 0.9 : 0.45, n = Math.round(dur * sr);
            mono = noise(n);
            // sweep a band-pass through the noise, block by block
            const out = new Float32Array(n), blk = 256;
            let state = null;
            for (let b = 0; b < n; b += blk) {
                const t = b / n;
                const f = 300 + 4000 * Math.sin(Math.PI * t);
                const c = biquad('bandpass', f, sr, 1.4);
                state = filterBlock(mono, out, b, Math.min(n, b + blk), c, state);
            }
            for (let i = 0; i < n; i++) out[i] *= Math.pow(Math.sin(Math.PI * i / n), 2) * 2.2;
            mono = out;
            break;
        }
        case 'riser': mono = riser(2.5, sr, R); break;
        case 'impact': {
            const n = Math.round(1.2 * sr); mono = new Float32Array(n);
            const nz = noise(n); applyBiquad(nz, biquad('lowpass', 1800, sr, 0.7));
            let ph = 0;
            for (let i = 0; i < n; i++) { const t = i / sr; ph += (40 + 80 * Math.exp(-t / 0.08)) / sr; mono[i] = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.35) + nz[i] * Math.exp(-t / 0.05) * 1.5; }
            break;
        }
        case 'boom': {
            const n = Math.round(1.6 * sr); mono = new Float32Array(n); let ph = 0;
            for (let i = 0; i < n; i++) { const t = i / sr; ph += (32 + 60 * Math.exp(-t / 0.2)) / sr; mono[i] = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.6); }
            break;
        }
        case 'pop': {
            const n = Math.round(0.12 * sr); mono = new Float32Array(n); let ph = 0;
            for (let i = 0; i < n; i++) { const t = i / sr; ph += (300 + 900 * Math.exp(-t / 0.012)) / sr; mono[i] = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.03); }
            break;
        }
        case 'click': case 'tick': {
            const n = Math.round(0.03 * sr); mono = noise(n);
            applyBiquad(mono, biquad('bandpass', type === 'tick' ? 3200 : 2000, sr, 2));
            for (let i = 0; i < n; i++) mono[i] *= Math.exp(-i / sr / 0.004) * 4;
            break;
        }
        case 'ding': {
            const n = Math.round(1.5 * sr); mono = new Float32Array(n);
            const parts = [[1, 1], [2.76, 0.5], [5.4, 0.25], [8.93, 0.12]];
            for (let i = 0; i < n; i++) { const t = i / sr; let s = 0; for (const [r, a] of parts) s += a * Math.sin(2 * Math.PI * 1318.5 * r * t) * Math.exp(-t / (0.5 / r)); mono[i] = s * 0.6; }
            break;
        }
        case 'notify': {
            const n = Math.round(0.5 * sr); mono = new Float32Array(n);
            for (let i = 0; i < n; i++) { const t = i / sr; const f = t < 0.12 ? 880 : 1318.5; mono[i] = Math.sin(2 * Math.PI * f * t) * Math.exp(-((t % 0.12 < t ? t - 0.12 : t)) / 0.12) * 0.7; }
            break;
        }
        case 'shutter': {
            const n = Math.round(0.25 * sr); mono = noise(n); applyBiquad(mono, biquad('bandpass', 2500, sr, 1));
            for (let i = 0; i < n; i++) { const t = i / sr; mono[i] *= (Math.exp(-t / 0.01) + (t > 0.09 ? Math.exp(-(t - 0.09) / 0.015) : 0)) * 3; }
            break;
        }
        case 'glitch': {
            const n = Math.round(0.5 * sr); mono = new Float32Array(n);
            for (let i = 0; i < n; i++) { const seg = Math.floor(i / (sr * 0.04)); const f = 200 + (seg * 977) % 1600; mono[i] = Math.sign(Math.sin(2 * Math.PI * f * i / sr)) * 0.3 * (seg % 3 ? 1 : 0); }
            break;
        }
        case 'typing': {
            const n = Math.round(1.2 * sr); mono = new Float32Array(n);
            let t = 0.02;
            while (t < 1.1) { const c = generateSfx('click', sr, Math.floor(R() * 1e6))[0]; const s = Math.round(t * sr); for (let i = 0; i < c.length && s + i < n; i++) mono[s + i] += c[i] * 0.6; t += 0.07 + R() * 0.09; }
            break;
        }
        case 'rewind': {
            const n = Math.round(0.8 * sr); mono = new Float32Array(n); let ph = 0;
            for (let i = 0; i < n; i++) { const t = i / n; ph += (2400 - 2000 * t) / sr * (1 + 0.3 * Math.sin(60 * t)); mono[i] = (Math.sin(2 * Math.PI * ph) * 0.3 + (R() - 0.5) * 0.2) * Math.sin(Math.PI * t); }
            break;
        }
        default: mono = new Float32Array(Math.round(0.1 * sr));
    }
    let pk = 0;
    for (const v of mono) pk = Math.max(pk, Math.abs(v));
    const g = pk > 0 ? 0.8 / pk : 1;
    for (let i = 0; i < mono.length; i++) mono[i] = clamp(mono[i] * g, -1, 1);
    return [mono, Float32Array.from(mono)];
}

function filterBlock(src, dst, a, b, c, st) {
    let [x1, x2, y1, y2] = st || [0, 0, 0, 0];
    for (let i = a; i < b; i++) {
        const x0 = src[i];
        const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
        x2 = x1; x1 = x0; y2 = y1; y1 = y0; dst[i] = y0;
    }
    return [x1, x2, y1, y2];
}

/** A click track (for tests and metronome count-ins). */
export function clickTrack(bpm, seconds, sr = 48000, { accent = 4, jitter = 0, seed = 1, noise = 0 } = {}) {
    const R = rng(seed);
    const n = Math.round(seconds * sr), out = new Float32Array(n), beats = [];
    for (let t = 0.5, k = 0; t < seconds - 0.1; t += 60 / bpm, k++) {
        const tt = t + (jitter ? (R() - 0.5) * 2 * jitter : 0);
        beats.push(tt);
        const f = k % accent === 0 ? 1500 : 1000;
        const s = Math.round(tt * sr);
        for (let i = 0; i < 0.05 * sr && s + i < n; i++) out[s + i] += Math.sin(2 * Math.PI * f * i / sr) * Math.exp(-i / sr / 0.01) * (k % accent === 0 ? 0.9 : 0.6);
    }
    if (noise) for (let i = 0; i < n; i++) out[i] += (R() - 0.5) * 2 * noise;
    return { channels: [out], beats };
}
