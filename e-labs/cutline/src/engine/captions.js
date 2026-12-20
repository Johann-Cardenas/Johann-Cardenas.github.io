/* ============================================================
   Cutline — captions: transcripts, pages, subtitles files.

   A TRANSCRIPT belongs to a media file and is timed in source seconds:
   [{ id, w, s, e }] (word, start, end). Captions on the timeline are
   derived from it through the clips that show that media, so cutting,
   speeding up or removing silence never leaves captions behind —
   they move with the speech because they ARE the speech's timing.

   Pages group words for display: a few words, at most two lines of
   `maxChars`, broken early at sentence ends and at pauses.
   ============================================================ */

import { localTimeForSource } from './time.js';
import { uid } from './util.js';

export const FILLERS = new Set(['um', 'umm', 'uh', 'uhh', 'uhm', 'erm', 'er', 'ah', 'hmm', 'hm', 'mm', 'mhm', 'uh-huh']);
// a deliberately small list; the filter is a convenience, not moderation
export const PROFANITY = new Set(['fuck', 'fucking', 'fucked', 'shit', 'shitty', 'bitch', 'asshole', 'bastard', 'damn', 'dick', 'crap', 'piss', 'bullshit', 'motherfucker']);

const strip = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}'-]/gu, '');

export const isFiller = (w) => FILLERS.has(strip(w));
export const isProfane = (w) => PROFANITY.has(strip(w));

export function censor(w) {
    const core = w.replace(/[\p{L}]/gu, (c, i) => (i === 0 ? c : '*'));
    return core;
}

const STOP = new Set('the a an and or but if then so of to in on at by for with from as is are was were be been it this that these those i you he she we they me my your our their its not no yes do does did have has had will would can could should just very really'.split(' '));

/** Words worth emphasising: numbers, long content words, ALL CAPS, words with "!" */
export function isEmphasis(w) {
    const s = strip(w);
    if (!s) return false;
    if (/\d/.test(s)) return true;
    if (/!/.test(w)) return true;
    if (w.length > 2 && w === w.toUpperCase() && /[A-Z]/.test(w)) return true;
    return s.length >= 7 && !STOP.has(s);
}

/** A small, literal keyword-to-emoji table (no inference). */
export const EMOJI = {
    love: '❤️', heart: '❤️', fire: '🔥', hot: '🔥', money: '💰', cash: '💵', rich: '💰', laugh: '😂', funny: '😂', lol: '😂',
    happy: '😊', sad: '😢', cry: '😭', wow: '😮', amazing: '🤩', crazy: '🤯', mind: '🤯', think: '🤔', idea: '💡', tip: '💡',
    time: '⏰', fast: '⚡', quick: '⚡', win: '🏆', winner: '🏆', best: '🏆', goal: '🎯', target: '🎯', rocket: '🚀', launch: '🚀',
    grow: '📈', growth: '📈', up: '⬆️', down: '⬇️', food: '🍔', eat: '🍽️', coffee: '☕', drink: '🥤', music: '🎵', song: '🎶',
    dance: '💃', party: '🎉', celebrate: '🎉', birthday: '🎂', gift: '🎁', travel: '✈️', trip: '✈️', beach: '🏖️', sun: '☀️',
    rain: '🌧️', snow: '❄️', cold: '🥶', home: '🏠', car: '🚗', bike: '🚲', run: '🏃', running: '🏃', gym: '🏋️', workout: '💪',
    strong: '💪', dog: '🐶', cat: '🐱', phone: '📱', camera: '📷', video: '🎬', book: '📚', learn: '📚', school: '🎓',
    work: '💼', job: '💼', code: '💻', computer: '💻', science: '🔬', world: '🌍', earth: '🌍', star: '⭐', new: '🆕',
    free: '🆓', check: '✅', done: '✅', yes: '✅', no: '❌', stop: '🛑', warning: '⚠️', secret: '🤫', look: '👀', watch: '👀',
    wait: '⏳', clap: '👏', thanks: '🙏', thank: '🙏', please: '🙏', hello: '👋', hi: '👋', bye: '👋', cool: '😎', ok: '👌'
};

export function emojiFor(w) {
    return EMOJI[strip(w)] || null;
}

/** Map every transcript word of the media shown by each clip onto the
    timeline. Returns sorted [{ id, w, t0, t1, mediaId, clipId }]. */
export function timelineWords(p, { trackFilter } = {}) {
    const out = [];
    const ids = new Set(p.captions.mediaIds || []);
    for (const c of p.clips) {
        if (!c.mediaId || !ids.has(c.mediaId)) continue;
        if (trackFilter && !trackFilter(c)) continue;
        if (c.audio && c.audio.mute) continue;
        const m = p.media[c.mediaId];
        const tr = m && m.analysis && m.analysis.transcript;
        if (!tr || !tr.words) continue;
        for (const w of tr.words) {
            if (w.hidden) continue;
            const a = localTimeForSource(c, Math.max(c.in, Math.min(c.out, w.s)));
            const b = localTimeForSource(c, Math.max(c.in, Math.min(c.out, w.e)));
            if (w.e <= c.in || w.s >= c.out || a === null || b === null) continue;
            const t0 = c.start + Math.min(a, b), t1 = c.start + Math.max(a, b);
            if (t1 - t0 < 0.01) continue;
            out.push({ id: w.id, w: w.w, t0, t1, mediaId: c.mediaId, clipId: c.id });
        }
    }
    out.sort((x, y) => x.t0 - y.t0);
    return out;
}

/** Group words into caption pages. */
export function paginate(words, { maxChars = 18, maxLines = 2, maxWords = 4, pause = 0.6, maxDur = 3 } = {}) {
    const pages = [];
    let cur = [], lines = [''];
    const flush = () => {
        if (!cur.length) return;
        pages.push({ t0: cur[0].t0, t1: cur[cur.length - 1].t1, words: cur, lines: layoutLines(cur, maxChars) });
        cur = []; lines = [''];
    };
    for (let i = 0; i < words.length; i++) {
        const w = words[i];
        const prev = cur[cur.length - 1];
        if (prev && (w.t0 - prev.t1 > pause || w.t1 - cur[0].t0 > maxDur)) flush();
        const line = lines[lines.length - 1];
        const len = line ? line.length + 1 + w.w.length : w.w.length;
        if (cur.length >= maxWords) flush();
        else if (len > maxChars && line) {
            if (lines.length >= maxLines) flush();
            else lines.push('');
        }
        const ln = lines[lines.length - 1];
        lines[lines.length - 1] = ln ? ln + ' ' + w.w : w.w;
        cur.push(w);
        if (/[.!?]$/.test(w.w)) flush();
    }
    flush();
    // a page stays up until the next one starts if the gap is short
    for (let i = 0; i < pages.length - 1; i++) {
        if (pages[i + 1].t0 - pages[i].t1 < 0.35) pages[i].t1 = pages[i + 1].t0;
    }
    return pages;
}

function layoutLines(words, maxChars) {
    const lines = [[]];
    let len = 0;
    for (const w of words) {
        const add = (len ? 1 : 0) + w.w.length;
        if (len && len + add > maxChars) { lines.push([]); len = 0; }
        lines[lines.length - 1].push(w);
        len += (len ? 1 : 0) + w.w.length;
    }
    return lines;
}

/* ---------- SRT / WebVTT ---------- */

const fmt = (t, sep) => {
    t = Math.max(0, t);
    const ms = Math.round(t * 1000);
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000), r = ms % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(r).padStart(3, '0')}`;
};

export function parseTimestamp(s) {
    const m = String(s).trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/);
    if (!m) return NaN;
    return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4].padEnd(3, '0')) / 1000;
}

/** cues: [{t0, t1, text}] */
export function toSRT(cues) {
    return cues.map((c, i) => `${i + 1}\n${fmt(c.t0, ',')} --> ${fmt(c.t1, ',')}\n${c.text}\n`).join('\n');
}

export function toVTT(cues, { words = false } = {}) {
    const body = cues.map((c) => {
        let text = c.text;
        if (words && c.words) {
            text = c.words.map((w, i) => (i === 0 ? w.w : `<${fmt(w.t0, '.')}>${w.w}`)).join(' ');
        }
        return `${fmt(c.t0, '.')} --> ${fmt(c.t1, '.')}\n${text}\n`;
    }).join('\n');
    return `WEBVTT\n\n${body}`;
}

/** Parse SRT or WebVTT. VTT inline timestamps (<00:00:01.200>) become word
    timings; otherwise words are spread over the cue by character count. */
export function parseSubtitles(text) {
    const src = String(text).replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
    const blocks = src.split(/\n{2,}/);
    const cues = [];
    for (const b of blocks) {
        const lines = b.split('\n').filter((l) => l.trim() !== '');
        const ti = lines.findIndex((l) => l.includes('-->'));
        if (ti < 0) continue;
        const [a, rest] = lines[ti].split('-->');
        const t0 = parseTimestamp(a), t1 = parseTimestamp(rest.trim().split(/\s+/)[0]);
        if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 <= t0) continue;
        const raw = lines.slice(ti + 1).join('\n');
        const words = [];
        const inline = [...raw.matchAll(/<(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})>/g)];
        const plain = raw.replace(/<[^>]+>/g, '').replace(/\{[^}]+\}/g, '');
        if (inline.length) {
            // segments between timestamps
            const parts = raw.split(/<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3}>/);
            const starts = [t0, ...inline.map((m) => parseTimestamp(m[1]))];
            parts.forEach((part, i) => {
                const ws = part.replace(/<[^>]+>/g, '').trim().split(/\s+/).filter(Boolean);
                const s0 = starts[i], s1 = i + 1 < starts.length ? starts[i + 1] : t1;
                ws.forEach((w, k) => words.push({ w, t0: s0 + ((s1 - s0) * k) / ws.length, t1: s0 + ((s1 - s0) * (k + 1)) / ws.length }));
            });
        } else {
            const ws = plain.trim().split(/\s+/).filter(Boolean);
            const total = ws.reduce((s, w) => s + w.length + 1, 0) || 1;
            let acc = 0;
            for (const w of ws) {
                const a0 = t0 + ((t1 - t0) * acc) / total;
                acc += w.length + 1;
                words.push({ w, t0: a0, t1: t0 + ((t1 - t0) * acc) / total });
            }
        }
        cues.push({ t0, t1, text: plain.trim(), words });
    }
    return cues;
}

/** Spread words over chunk timestamps (when a recognizer gives only
    phrase timing): proportional to length, marked approximate. */
export function wordsFromChunks(chunks) {
    const words = [];
    for (const ch of chunks) {
        const [s, e] = ch.timestamp || [ch.s, ch.e];
        const ws = String(ch.text).trim().split(/\s+/).filter(Boolean);
        const total = ws.reduce((a, w) => a + w.length + 1, 0) || 1;
        let acc = 0;
        for (const w of ws) {
            const a = s + ((e - s) * acc) / total;
            acc += w.length + 1;
            words.push({ id: uid('w'), w, s: a, e: s + ((e - s) * acc) / total, approx: true });
        }
    }
    return words;
}

/** Normalize recognizer word output to transcript words. */
export function wordsFromRecognizer(chunks) {
    return chunks
        .map((c) => ({ id: uid('w'), w: String(c.text).trim(), s: c.timestamp[0], e: c.timestamp[1] ?? c.timestamp[0] + 0.3 }))
        .filter((w) => w.w && Number.isFinite(w.s));
}

/** Source ranges covered by filler words (for removal). */
export function fillerRanges(words, pad = 0.02) {
    return words.filter((w) => !w.hidden && isFiller(w.w)).map((w) => [Math.max(0, w.s - pad), w.e + pad]);
}

/** Text of a transcript (for search and the script view). */
export const transcriptText = (words) => words.filter((w) => !w.hidden).map((w) => w.w).join(' ');
