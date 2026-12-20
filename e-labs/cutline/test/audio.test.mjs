import { group, check, checkNear } from './harness.mjs';
import { kWeighting, measureLoudness, truePeakLinear } from '../src/engine/loudness.js';
import { biquad, biquadGain, resample, compress, limit, syncOffset, denoise, rmsEnvelope, applyFades } from '../src/engine/dsp.js';
import { wsola, pitchShift } from '../src/engine/stretch.js';
import { analyzeMusic, detectKey, detectSections, fitToLength, estimateTempo, onsetEnvelope } from '../src/engine/beats.js';
import { generateTrack, clickTrack, generateSfx, SFX } from '../src/engine/music.js';
import { detectSilence, keepRanges } from '../src/engine/silence.js';
import { fft } from '../src/engine/fft.js';
import { rng } from '../src/engine/util.js';

const SR = 48000;
const sine = (f, sec, amp = 1, sr = SR, phase = 0) => Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => amp * Math.sin(2 * Math.PI * f * i / sr + phase));
const dbfs = (db) => Math.pow(10, db / 20);
const concat = (...xs) => { const n = xs.reduce((s, x) => s + x.length, 0); const o = new Float32Array(n); let k = 0; for (const x of xs) { o.set(x, k); k += x.length; } return o; };

/** Dominant frequency by FFT peak with parabolic interpolation. */
function peakFreq(x, sr) {
    const n = 1 << 15;
    const re = new Float64Array(n), im = new Float64Array(n);
    const off = Math.max(0, Math.floor((x.length - n) / 2));
    for (let i = 0; i < n && off + i < x.length; i++) re[i] = x[off + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
    fft(re, im);
    let b = 1, bv = 0;
    for (let i = 1; i < n / 2; i++) { const m = Math.hypot(re[i], im[i]); if (m > bv) { bv = m; b = i; } }
    const m = (i) => Math.log(Math.hypot(re[i], im[i]) + 1e-12);
    const d = 0.5 * (m(b - 1) - m(b + 1)) / (m(b - 1) - 2 * m(b) + m(b + 1));
    return ((b + d) * sr) / n;
}

/** MIREX-style F-measure with a ±70 ms window. */
function fMeasure(est, ref, tol = 0.07) {
    const used = new Set();
    let tp = 0;
    for (const e of est) {
        const j = ref.findIndex((r, k) => !used.has(k) && Math.abs(r - e) <= tol);
        if (j >= 0) { used.add(j); tp++; }
    }
    const p = tp / (est.length || 1), r = tp / (ref.length || 1);
    return p + r ? (2 * p * r) / (p + r) : 0;
}

export default function run() {
    group('loudness: ITU-R BS.1770-4');
    {
        const k = kWeighting(48000);
        // the coefficient table printed in BS.1770-4 for 48 kHz
        checkNear('shelf b0', k.shelf.b0, 1.53512485958697, 1e-9);
        checkNear('shelf b1', k.shelf.b1, -2.69169618940638, 1e-9);
        checkNear('shelf b2', k.shelf.b2, 1.19839281085285, 1e-9);
        checkNear('shelf a1', k.shelf.a1, -1.69065929318241, 1e-9);
        checkNear('shelf a2', k.shelf.a2, 0.73248077421585, 1e-9);
        checkNear('RLB a1', k.hp.a1, -1.99004745483398, 1e-9);
        checkNear('RLB a2', k.hp.a2, 0.99007225036621, 1e-9);

        // a 0 dBFS 1 kHz sine in ONE channel reads -3.01 LKFS (stated in the standard)
        const one = measureLoudness([sine(997, 10), new Float32Array(SR * 10)], SR, { truePeak: false });
        checkNear('0 dBFS sine, one channel = -3.01 LKFS', one.integrated, -3.01, 0.05);
        // EBU Tech 3341 case 1: stereo 1 kHz at -23 dBFS for 20 s reads -23.0 ±0.1
        const s23 = sine(1000, 20, dbfs(-23));
        checkNear('Tech 3341 #1: -23 dBFS stereo sine', measureLoudness([s23, s23], SR, { truePeak: false }).integrated, -23, 0.1);
        // case 2: -33 dBFS
        const s33 = sine(1000, 20, dbfs(-33));
        checkNear('Tech 3341 #2: -33 dBFS stereo sine', measureLoudness([s33, s33], SR, { truePeak: false }).integrated, -33, 0.1);
        // case 3: -36 / -23 / -36 dBFS for 10 / 60 / 10 s: relative gate drops the quiet parts
        const c3 = concat(sine(1000, 10, dbfs(-36)), sine(1000, 60, dbfs(-23)), sine(1000, 10, dbfs(-36)));
        checkNear('Tech 3341 #3: gated to -23', measureLoudness([c3, c3], SR, { truePeak: false }).integrated, -23, 0.1);
        // case 5: -26 / -20 / -26 dBFS for 20 / 20.1 / 20 s reads -23
        const c5 = concat(sine(1000, 20, dbfs(-26)), sine(1000, 20.1, dbfs(-20)), sine(1000, 20, dbfs(-26)));
        checkNear('Tech 3341 #5: -26/-20/-26 reads -23', measureLoudness([c5, c5], SR, { truePeak: false }).integrated, -23, 0.1);
        // absolute gate: silence is ignored entirely
        const g = concat(new Float32Array(SR * 10), sine(1000, 10, dbfs(-23)));
        checkNear('absolute gate ignores silence', measureLoudness([g, g], SR, { truePeak: false }).integrated, -23, 0.1);
        // other sample rates use derived coefficients and agree
        const s44 = sine(1000, 10, dbfs(-23), 44100);
        checkNear('44.1 kHz agrees', measureLoudness([s44, s44], 44100, { truePeak: false }).integrated, -23, 0.1);
        // true peak: fs/4 sine at 45 degrees has samples at 0.707 but a true peak of 1.0
        const tp = sine(12000, 1, 1, SR, Math.PI / 4);
        const tpDb = 20 * Math.log10(truePeakLinear(tp));
        check('sample peak of the test tone is -3 dB', Math.abs(20 * Math.log10(Math.max(...tp)) + 3.01) < 0.05);
        checkNear('true peak recovers the inter-sample peak', tpDb, 0, 0.35);
    }

    group('dsp: filters, resampling, dynamics, sync');
    {
        const lp = biquad('lowpass', 1000, SR);
        checkNear('lowpass -3 dB at f0', 20 * Math.log10(biquadGain(lp, 1000, SR)), -3.01, 0.05);
        checkNear('lowpass passes DC', biquadGain(lp, 1, SR), 1, 1e-3);
        const pk = biquad('peak', 2000, SR, 1, 6);
        checkNear('peak EQ +6 dB at centre', 20 * Math.log10(biquadGain(pk, 2000, SR)), 6, 0.01);
        const x = sine(440, 1, 0.5);
        const y = resample(x, SR, 16000);
        checkNear('resample length', y.length, 16000, 1);
        checkNear('resample keeps the frequency', peakFreq(y, 16000), 440, 0.5);
        const amp = Math.max(...Array.from(y.subarray(2000, 14000)).map(Math.abs));
        checkNear('resample keeps the amplitude', amp, 0.5, 0.01);
        const loud = sine(1000, 1, 0.9);
        compress(loud, SR, { threshold: -20, ratio: 4 });
        const rmsAfter = Math.sqrt(loud.reduce((s, v) => s + v * v, 0) / loud.length);
        check('compressor reduces a loud tone', rmsAfter < 0.9 / Math.SQRT2 * 0.6);
        const hot = [sine(1000, 1, 1.6), sine(1000, 1, 1.6)];
        limit(hot, SR, -1);
        const peak = Math.max(...hot[0].map(Math.abs));
        check('limiter holds the ceiling', peak <= Math.pow(10, -1 / 20) + 1e-3, `peak ${peak}`);
        // sync: b is a copy of a delayed by 0.734 s, with noise
        const R = rng(5);
        const base = clickTrack(110, 12, SR, { jitter: 0.02, seed: 4 }).channels[0];
        const delay = Math.round(0.734 * SR);
        const b = new Float32Array(base.length + delay);
        b.set(base, delay);
        for (let i = 0; i < b.length; i++) b[i] += (R() - 0.5) * 0.02;
        checkNear('waveform sync finds the offset', syncOffset(base, b, SR, 3).offset, 0.734, 0.006);
        // denoise: tone in noise, compare noise-only regions
        const noisy = concat(new Float32Array(SR), sine(500, 2, 0.4), new Float32Array(SR));
        for (let i = 0; i < noisy.length; i++) noisy[i] += (R() - 0.5) * 0.05;
        const before = rmsEnvelope(noisy, SR, 10)[3];
        denoise(noisy, SR, 0.8);
        const after = rmsEnvelope(noisy, SR, 10)[3];
        const toneAfter = rmsEnvelope(noisy, SR, 10)[20];
        check('denoise lowers the noise floor by > 10 dB', 20 * Math.log10(before / after) > 10, `${(20 * Math.log10(before / after)).toFixed(1)} dB`);
        checkNear('denoise keeps the tone', toneAfter, 0.4 / Math.SQRT2, 0.04);
        const f = applyFades(new Float32Array(1000).fill(1), 1000, 0.1, 0.1);
        check('fades start and end at zero', f[0] === 0 && Math.abs(f[999]) < 0.02 && f[500] === 1);
    }

    group('time-stretch (WSOLA) and pitch shift');
    {
        const x = sine(440, 2, 0.5);
        for (const rate of [0.5, 0.8, 1.5, 2]) {
            const [y] = wsola([x], SR, rate);
            checkNear(`rate ${rate}: duration scales`, y.length / x.length, 1 / rate, 0.01);
            checkNear(`rate ${rate}: pitch unchanged`, peakFreq(y, SR), 440, 2);
            const mid = y.subarray(Math.floor(y.length * 0.2), Math.floor(y.length * 0.8));
            const r = Math.sqrt(mid.reduce((s, v) => s + v * v, 0) / mid.length);
            checkNear(`rate ${rate}: level steady`, r, 0.5 / Math.SQRT2, 0.03);
        }
        const [up] = pitchShift([x], SR, 1.5);
        check('pitch shift keeps length', up.length === x.length);
        checkNear('pitch shift x1.5', peakFreq(up, SR), 660, 4);
        const [ramp] = wsola([x], SR, (t) => (t < 0.5 ? 1 : 2));
        check('time-varying rate shortens', ramp.length < x.length && ramp.length > x.length * 0.5);
    }

    group('beats: tempo and beat tracking');
    {
        for (const bpm of [84, 100, 120, 128, 150]) {
            const { channels, beats } = clickTrack(bpm, 20, 22050, { noise: 0.01, seed: bpm });
            const a = analyzeMusic(channels, 22050);
            checkNear(`click ${bpm} BPM`, a.bpm, bpm, bpm * 0.02);
            const f = fMeasure(a.times, beats);
            check(`click ${bpm} BPM beat F-measure >= 0.9`, f >= 0.9, `F=${f.toFixed(3)}`);
        }
        for (const mood of ['upbeat', 'house', 'lofi', 'trap']) {
            const tr = generateTrack({ mood, bars: 16, sr: 22050, seed: 11 });
            const a = analyzeMusic(tr.channels, tr.sr);
            const ok = Math.abs(a.bpm - tr.bpm) <= tr.bpm * 0.02;
            check(`generated ${mood} (${tr.bpm} BPM) tempo`, ok, `got ${a.bpm}`);
            // beats only exist where the generator played percussion; score against those
            const f = fMeasure(a.times.filter((t) => t < tr.beats.at(-1) + 0.1), tr.beats);
            check(`generated ${mood} beats F >= 0.8`, f >= 0.8, `F=${f.toFixed(3)}`);
            const dbHit = a.downbeats.filter((d) => tr.downbeats.some((r) => Math.abs(r - d) < 0.07)).length / Math.max(1, a.downbeats.length);
            check(`generated ${mood} downbeat phase`, dbHit >= 0.7, `${(dbHit * 100).toFixed(0)}% on true downbeats`);
        }
    }

    group('key, sections, fit to length');
    {
        const chord = (notes, sec) => {
            const out = new Float32Array(Math.round(sec * 22050));
            for (const m of notes) for (let h = 1; h <= 3; h++) {
                const f = 440 * Math.pow(2, (m - 69) / 12) * h;
                for (let i = 0; i < out.length; i++) out[i] += Math.sin(2 * Math.PI * f * i / 22050) / (h * notes.length);
            }
            return out;
        };
        const cMaj = concat(chord([60, 64, 67], 2), chord([65, 69, 72], 2), chord([67, 71, 74], 2), chord([60, 64, 67], 2));
        check('C major progression', detectKey(cMaj, 22050).key === 'C major', detectKey(cMaj, 22050).key);
        const aMin = concat(chord([57, 60, 64], 2), chord([62, 65, 69], 2), chord([64, 68, 71], 2), chord([57, 60, 64], 2));
        check('A minor progression', detectKey(aMin, 22050).key === 'A minor', detectKey(aMin, 22050).key);
        const tr = generateTrack({ mood: 'house', bars: 32, sr: 22050, seed: 3, key: 9 });
        // i-VI-III-VII in A minor has exactly the chords of C major's vi-IV-I-V;
        // telling them apart needs cues this synthetic bed does not give, so the
        // relative major counts (MIREX also gives it partial credit)
        const k = detectKey(tr.channels[0], tr.sr).key;
        check('generated track key (A minor, relative allowed)', k === 'A minor' || k === 'C major', k);
        const secs = detectSections(tr.channels[0], tr.sr, tr.beats);
        const truth = tr.sections.map((s) => s.start).filter((s) => s > 0);
        const found = secs.map((s) => s.start).filter((s) => s > 0);
        const bar = 4 * 60 / tr.bpm;
        const hits = truth.filter((t) => found.some((f) => Math.abs(f - t) <= bar + 0.05)).length;
        check('section boundaries within a bar (>= half found)', hits >= Math.ceil(truth.length / 2), `truth ${truth.map((v) => v.toFixed(1))} found ${found.map((v) => v.toFixed(1))}`);
        const peak = secs.find((s) => s.label === 'peak');
        const drop = tr.sections.filter((s) => s.label === 'drop');
        check('loudest section is a drop', peak && drop.some((d) => peak.start >= d.start - bar && peak.start < d.end), JSON.stringify(peak));

        const downs = Array.from({ length: 17 }, (_, i) => i * 2);  // 2 s bars, 32 s song
        const short = fitToLength(32, downs, 21);
        checkNear('fit shorter: exact length', short.length, 21, 1e-6);
        check('fit shorter: joins on downbeats', downs.includes(short.segments[0][1]) && downs.includes(short.segments[1][0]));
        const long = fitToLength(32, downs, 45);
        checkNear('fit longer: exact length', long.length, 45, 1e-6);
        const sum = long.segments.reduce((s, [a, b]) => s + b - a, 0);
        checkNear('fit longer: segments add up', sum, 45, 1e-6);
    }

    group('silence and sound effects');
    {
        const R = rng(9);
        const speech = (sec) => { const s = sine(220, sec, 0.3); for (let i = 0; i < s.length; i++) s[i] *= 0.6 + 0.4 * Math.sin(i / 900); return s; };
        const quiet = (sec) => Float32Array.from({ length: Math.round(sec * SR) }, () => (R() - 0.5) * 0.002);
        const x = concat(speech(1), quiet(0.8), speech(1.5), quiet(0.2), speech(0.5), quiet(1.2));
        const { ranges } = detectSilence([x], SR, { pad: 0.05 });
        check('two long silences found (short pause kept)', ranges.length === 2, JSON.stringify(ranges));
        checkNear('first silence start (with pad)', ranges[0][0], 1.05, 0.03);
        checkNear('first silence end (with pad)', ranges[0][1], 1.75, 0.03);
        checkNear('trailing silence runs to the end', ranges[1][1], x.length / SR, 0.01);
        const keep = keepRanges(5, [[1, 2], [3, 4]]);
        check('keep ranges invert removal', JSON.stringify(keep) === JSON.stringify([[0, 1], [2, 3], [4, 5]]));
        let allOk = true;
        for (const key of Object.keys(SFX)) {
            const [l] = generateSfx(key, 24000);
            const pk = Math.max(...l.map(Math.abs));
            if (!(l.length > 100 && pk > 0.5 && pk <= 1 && l.every(Number.isFinite))) { allOk = false; check(`sfx ${key}`, false, `peak ${pk}`); }
        }
        check('every sound effect renders, finite and normalized', allOk);
        const { env, rate } = onsetEnvelope(clickTrack(120, 8, 22050).channels[0], 22050);
        check('onset envelope rate ~86 Hz', Math.abs(rate - 86.13) < 0.1);
        check('tempo confidence is reported', estimateTempo(env, rate).confidence > 0);
    }
}
