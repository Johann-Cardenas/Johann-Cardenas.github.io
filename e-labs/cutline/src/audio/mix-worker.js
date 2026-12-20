/* Cutline — mixing off the main thread. The same mixProject() the export
   uses, so what you hear while editing is what gets encoded. */
import { mixProject, mixReport } from '../engine/mixer.js';
import { bandEnvelopes, mixToMono, syncOffset } from '../engine/dsp.js';
import { analyzeMusic, detectKey, detectSections } from '../engine/beats.js';
import { detectSilence } from '../engine/silence.js';

const media = new Map();
const cache = new Map();

self.onmessage = (e) => {
    const m = e.data;
    try {
        if (m.type === 'media') { media.set(m.id, { channels: m.channels, sr: m.sr }); return; }
        if (m.type === 'drop') { media.delete(m.id); return; }
        if (m.type === 'mix') {
            const t0 = performance.now();
            const r = mixProject(m.project, (id) => media.get(id) || null, { sr: 48000, cache, duration: m.duration, normalize: m.normalize });
            const env = bandEnvelopes(mixToMono(r.channels), r.sr, 60);
            const report = m.report ? mixReport(r.channels, r.sr) : null;
            self.postMessage({ type: 'mixed', seq: m.seq, channels: r.channels, sr: r.sr, gainDb: r.gainDb, before: r.before, env, report, ms: performance.now() - t0 },
                [...r.channels.map((c) => c.buffer), ...Object.values(env).filter((a) => a && a.buffer).map((a) => a.buffer)]);
            return;
        }
        if (m.type === 'analyze') {
            const a = media.get(m.id);
            if (!a) { self.postMessage({ type: 'analyzed', seq: m.seq, error: 'no audio' }); return; }
            const mono = mixToMono(a.channels);
            const beats = analyzeMusic(a.channels, a.sr, { sensitivity: m.sensitivity ?? 0.5, bpmHint: m.bpmHint || null });
            const key = detectKey(mono, a.sr);
            const sections = detectSections(mono, a.sr, beats.times);
            self.postMessage({ type: 'analyzed', seq: m.seq, id: m.id, beats: { bpm: beats.bpm, confidence: beats.confidence, times: beats.times, downbeats: beats.downbeats, onsets: beats.onsets, strength: beats.strength }, key: { key: key.key, confidence: key.confidence }, sections });
            return;
        }
        if (m.type === 'sync') {
            const a = media.get(m.a), b = media.get(m.b);
            const r = a && b ? syncOffset(mixToMono(a.channels), mixToMono(b.channels), a.sr, m.maxLag || 10) : { offset: 0, confidence: 0 };
            self.postMessage({ type: 'synced', seq: m.seq, ...r });
            return;
        }
        if (m.type === 'silence') {
            const a = media.get(m.id);
            const r = a ? detectSilence(a.channels, a.sr, m.opts || {}) : { ranges: [], threshold: null };
            self.postMessage({ type: 'silence', seq: m.seq, id: m.id, ...r });
        }
    } catch (err) {
        self.postMessage({ type: 'error', seq: m.seq, message: String(err && err.message || err), stack: err && err.stack });
    }
};
