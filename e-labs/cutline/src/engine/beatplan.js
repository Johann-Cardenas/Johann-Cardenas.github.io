/* ============================================================
   Cutline — beat layouts: from a chosen extract of a song, propose how
   many clips to use and how long each one runs so that every cut lands
   on a beat, then lay that out on the timeline.

   Everything is in whole beats of the DETECTED beat grid, not a BPM
   grid: a live drummer drifts, and cutting on the measured beats follows
   the drift. A layout is a list of beat counts per clip ("units"), e.g.
   [4,4,4,4] = four clips of one bar each.

   Frame rounding. Video cuts can only sit on frame boundaries; beats do
   not. The song is shifted by a fraction of a frame (chosen by search)
   so the worst cut-to-beat offset is as small as it can be, and that
   offset is reported. At 30 fps it is never more than half a frame
   (16.7 ms) and usually a few milliseconds.
   ============================================================ */

import { createClip, mainTrack } from './project.js';
import { addTrack, relayout, retimeSnapped, isFree } from './timeline.js';
import { toFrame } from './util.js';

/** Pacing targets: the mean clip length a layout is ranked against. */
export const PACES = {
    calm: { label: 'Calm', target: 3.0 },
    balanced: { label: 'Balanced', target: 1.8 },
    energetic: { label: 'Energetic', target: 0.9 }
};

const SLOT_COLORS = ['#1f3b4d', '#2a3550', '#203f3a', '#3a2f4a', '#3b3324', '#273a2b'];

function median(xs) { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; }
const diffs = (xs) => xs.slice(1).map((x, i) => x - xs[i]);

/**
 * The analysed beats as a list: time, downbeat flag, position in the bar
 * (0 = downbeat) and accent strength 0..1. Without measured strengths a
 * downbeat counts 1, an onset-backed beat 0.6, the rest 0.35.
 */
export function beatGrid(a) {
    const times = (a && a.times) || [];
    const downSet = new Set((a && a.downbeats) || []);
    const st = a && a.strength && a.strength.length === times.length ? a.strength : null;
    const onsets = (a && a.onsets) || [];
    let pos = -1, seenDown = false;
    return times.map((t, i) => {
        const down = downSet.has(t);
        if (down) { pos = 0; seenDown = true; } else pos = seenDown ? pos + 1 : -1;
        let s = st ? st[i] : (down ? 1 : onsets.some((o) => Math.abs(o - t) < 0.05) ? 0.6 : 0.35);
        return { t, down, pos, s };
    });
}

/**
 * Snap a wanted extract to whole bars: it starts on the downbeat nearest
 * `start` and runs the whole number of bars nearest `length`.
 * Falls back to beats (4 per "bar") when there are no downbeats.
 * @returns {{start, end, b0, b1, bars, barLen, beats}} b0/b1 index the beat grid
 */
export function snapExtract(a, start, length) {
    const grid = beatGrid(a);
    if (grid.length < 3) return null;
    let anchors = grid.map((g, i) => (g.down ? i : -1)).filter((i) => i >= 0);
    let per = 1;                                         // anchors per bar
    if (anchors.length < 2) { anchors = grid.map((_, i) => i); per = 4; }
    const at = anchors.map((i) => grid[i].t);
    const barLen = median(diffs(at)) * per;
    let i0 = 0;
    for (let k = 1; k < at.length; k++) if (Math.abs(at[k] - start) < Math.abs(at[i0] - start)) i0 = k;
    const steps = Math.max(1, Math.round(length / barLen)) * per;
    let i1 = Math.min(at.length - 1, i0 + steps);
    if (i1 - i0 < steps) i0 = Math.max(0, i1 - steps);   // near the end: slide back rather than shrink
    if (i1 === i0) return null;
    const b0 = anchors[i0], b1 = anchors[i1];
    return { start: grid[b0].t, end: grid[b1].t, b0, b1, bars: (i1 - i0) / per, barLen, beats: b1 - b0 };
}

/**
 * Places worth starting an extract: the strongest section, the window whose
 * beats hit hardest, the other sections by loudness, and the song's start.
 * @returns {{label, start, kind}[]} unsnapped starts, nearest bar first
 */
export function suggestExtracts(a, sections = [], length = 12) {
    const grid = beatGrid(a);
    if (!grid.length) return [];
    const out = [];
    const add = (label, start, kind) => { if (!out.some((o) => Math.abs(o.start - start) < 1)) out.push({ label, start, kind }); };
    const secs = (sections || []).filter((s) => s.end - s.start >= 2);
    const peak = secs.length ? secs.reduce((m, s) => (s.energy > m.energy ? s : m), secs[0]) : null;
    if (peak && peak.label !== 'song') add('Strongest section', peak.start, 'peak');
    // hardest-hitting window, measured on beat strengths
    const n = Math.max(4, Math.round(length / Math.max(0.2, median(diffs(grid.map((g) => g.t))))));
    let best = -1, bestAt = 0, sum = 0;
    for (let i = 0; i < grid.length; i++) {
        sum += grid[i].s;
        if (i >= n) sum -= grid[i - n].s;
        if (i >= n - 1 && sum > best) { best = sum; bestAt = grid[i - n + 1].t; }
    }
    if (best > 0) add('Hardest-hitting part', bestAt, 'hits');
    secs.filter((s) => s !== peak).sort((x, y) => y.energy - x.energy).slice(0, 3).forEach((s) => add(`Section at ${mmss(s.start)}`, s.start, 'section'));
    add('Start of the song', grid[0].t, 'start');
    return out;
}

export const mmss = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/* ---------------- layouts ---------------- */

const unitName = (u) => ({ 1: '1 beat', 2: '2 beats', 4: '1 bar', 8: '2 bars', 16: '4 bars' }[u] || `${u} beats`);

/**
 * Propose layouts for an extract.
 * @param a        beat analysis ({times, downbeats, strength?, onsets?})
 * @param ex       snapExtract() result
 * @param opts     { pace: 'calm'|'balanced'|'energetic', clips: wanted count (0 = any), sections }
 * @returns layouts, best first: { id, name, kind, units, slots[], count, mean, min, max, summary, recommended }
 */
export function planLayouts(a, ex, { pace = 'balanced', clips = 0, sections = [] } = {}) {
    if (!ex) return [];
    const grid = beatGrid(a);
    const seg = grid.slice(ex.b0, ex.b1 + 1);
    const N = seg.length - 1;
    if (N < 2) return [];
    const target = (PACES[pace] || PACES.balanced).target;
    const beatDur = (seg[N].t - seg[0].t) / N;
    const minUnit = beatDur < 0.3 ? 2 : 1;                       // never cut faster than ~0.3 s
    const bars = Math.round(N / 4);
    const cands = [];
    const push = (id, name, kind, units) => {
        if (!units || !units.length || units.reduce((s, u) => s + u, 0) !== N || units.some((u) => u < 1)) return;
        cands.push({ id, name, kind, units });
    };

    // 1. one length throughout
    for (const u of [1, 2, 4, 8, 16]) if (u >= minUnit && u < N && N % u === 0) push(`every-${u}`, `Every ${unitName(u)}`, 'uniform', Array(N / u).fill(u));

    // 2. build-up: halve the clip length phase by phase, ending fast
    {
        let u = [8, 4, 2].find((x) => x >= minUnit && N / x >= 4) || Math.max(minUnit, 2);
        const units = [];
        let rem = N;
        while (rem > 0) {
            if (u <= minUnit) { while (rem >= minUnit) { units.push(minUnit); rem -= minUnit; } if (rem) units[units.length - 1] += rem; rem = 0; break; }
            let take = Math.floor(rem / 2 / u) * u;
            if (take < u) take = Math.min(rem, u);
            for (let k = 0; k < take / u; k++) units.push(u);
            rem -= take; u = Math.max(minUnit, u / 2);
        }
        push('build', 'Build-up', 'build', units);
        // 3. the mirror: a burst of fast cuts as the hook, then longer shots
        push('hook', 'Fast hook, then longer shots', 'hook', [...units].reverse());
    }

    // 4. bars with a stutter in the last bar
    if (bars >= 2 && N % 4 === 0) {
        const tail = minUnit === 1 ? [1, 1, 1, 1] : [2, 2];
        push('stutter', 'Bars, stutter at the end', 'stutter', [...Array(bars - 1).fill(4), ...tail]);
    }

    // 5. follow the accents (strongest beats), at the chosen pace
    {
        const units = accentCuts(seg, target, minUnit);
        if (units) push('accents', 'Follow the accents', 'accents', units);
    }

    // 6. change of section inside the extract: hold before it, cut fast after
    for (const s of sections || []) {
        if (s.start <= ex.start + ex.barLen * 0.99 || s.start >= ex.end - ex.barLen * 0.99) continue;
        let m = 0;
        for (let i = 0; i <= N; i++) if (seg[i].down && Math.abs(seg[i].t - s.start) < Math.abs(seg[m].t - s.start)) m = i;
        if (m < 4 || N - m < 2) continue;
        const after = beatDur >= 0.4 && minUnit === 1 ? 1 : 2;
        const before = [];
        let r = m; while (r >= 4) { before.push(4); r -= 4; } if (r) before.push(r);
        const aft = []; r = N - m; while (r >= after) { aft.push(after); r -= after; } if (r) aft[aft.length - 1] += r;
        push(`change-${m}`, `Change at ${mmss(seg[m].t)}`, 'change', [...before, ...aft]);
    }

    // 7. exactly the number of clips the user has
    if (clips > 0) {
        const units = fitCount(seg, Math.min(clips, Math.floor(N / minUnit)), minUnit);
        if (units) push(`clips-${clips}`, `${units.length} clips (what you have)`, 'count', units);
    }

    // realise, filter, dedupe, rank
    const seen = new Map();
    const out = [];
    for (const c of cands) {
        const key = c.units.join(',');
        if (seen.has(key)) {                                    // same cuts: keep the first name, note the user's count
            if (c.kind === 'count') seen.get(key).yours = true;
            continue;
        }
        const slots = realise(seg, c.units);
        const d = slots.map((s) => s.dur);
        const L = { ...c, slots, count: slots.length, mean: d.reduce((x, y) => x + y, 0) / d.length, min: Math.min(...d), max: Math.max(...d) };
        if (L.count < 2 || L.count > 48 || L.min < 0.22) continue;
        L.uniform = c.kind === 'uniform';
        L.summary = L.uniform
            ? `${L.count} clips × ${unitName(c.units[0])} (${L.max - L.min > 0.02 ? '≈' : ''}${L.mean.toFixed(2)} s each)`
            : `${L.count} clips, ${L.min.toFixed(2)}–${L.max.toFixed(2)} s`;
        L.fit = Math.abs(Math.log(L.mean / target));
        L.yours = c.kind === 'count';
        seen.set(key, L);
        out.push(L);
    }
    out.sort((x, y) => (y.yours - x.yours) || x.fit - y.fit);   // the user's own count first
    if (out.length) out[0].recommended = true;
    return out;
}

/** Slots in seconds from the extract start. */
function realise(seg, units) {
    const slots = [];
    let b = 0;
    units.forEach((u, i) => {
        const t0 = seg[b].t - seg[0].t, t1 = seg[b + u].t - seg[0].t;
        slots.push({ index: i, b0: b, b1: b + u, beats: u, t0, t1, dur: t1 - t0, onDown: seg[b].down });
        b += u;
    });
    return slots;
}

/**
 * Cut points chosen by dynamic programming: each cut earns its beat's
 * strength (more on a downbeat), each clip pays for straying from the
 * target length (squared log ratio). Clip lengths stay within
 * [0.45 target, 2.5 target] and at least `minUnit` beats.
 */
function accentCuts(seg, target, minUnit) {
    const N = seg.length - 1;
    const gain = (j) => (j === N ? 0 : seg[j].s + (seg[j].down ? 0.35 : seg[j].pos === 2 ? 0.1 : 0));
    const run = (lo, hi) => {
        const best = new Float64Array(N + 1).fill(-Infinity), from = new Int32Array(N + 1).fill(-1);
        best[0] = 0;
        for (let j = 1; j <= N; j++) for (let i = Math.max(0, j - 64); i <= j - minUnit; i++) {
            if (best[i] === -Infinity) continue;
            const d = seg[j].t - seg[i].t;
            if (d < lo || d > hi) continue;
            const v = best[i] + gain(j) - 0.6 * Math.log(d / target) ** 2;
            if (v > best[j]) { best[j] = v; from[j] = i; }
        }
        if (from[N] < 0) return null;
        const cuts = [];
        for (let j = N; j > 0; j = from[j]) cuts.unshift(j);
        return cuts.map((c, k) => c - (k ? cuts[k - 1] : 0));
    };
    return run(Math.max(0.35, target * 0.45), target * 2.5) || run(0.25, Infinity);
}

/**
 * Exactly `n` clips: lengths as even as possible, cuts on downbeats where
 * they can be, else on the bar's middle beat, else anywhere (dynamic
 * programming over beat boundaries).
 */
function fitCount(seg, n, minUnit) {
    const N = seg.length - 1;
    if (n < 1 || n * minUnit > N) return null;
    const mean = (seg[N].t - seg[0].t) / n;
    const pen = (j) => (j === N ? 0 : seg[j].down ? 0 : seg[j].pos === 2 ? 0.08 : 0.3);
    const dp = Array.from({ length: n + 1 }, () => new Float64Array(N + 1).fill(Infinity));
    const from = Array.from({ length: n + 1 }, () => new Int32Array(N + 1).fill(-1));
    dp[0][0] = 0;
    for (let k = 1; k <= n; k++) for (let j = k * minUnit; j <= N; j++) for (let i = (k - 1) * minUnit; i <= j - minUnit; i++) {
        if (dp[k - 1][i] === Infinity) continue;
        const d = seg[j].t - seg[i].t;
        const v = dp[k - 1][i] + ((d - mean) / mean) ** 2 + pen(j);
        if (v < dp[k][j]) { dp[k][j] = v; from[k][j] = i; }
    }
    if (dp[n][N] === Infinity) return null;
    const cuts = [];
    for (let k = n, j = N; k > 0; j = from[k][j], k--) cuts.unshift(j);
    return cuts.map((c, k) => c - (k ? cuts[k - 1] : 0));
}

/* ---------------- frame alignment ---------------- */

/** ITU-R BT.1359 detectability: sound 45 ms ahead of picture, picture 125 ms ahead of sound. */
export const SYNC_DETECT = { soundFirst: 0.045, pictureFirst: 0.125 };

/**
 * Put cut times (absolute song seconds, first = extract start) on the
 * frame grid. Cuts can only sit on frames, so each one is somewhat off its
 * beat. Viewers notice sound arriving before the picture far sooner than
 * the reverse (ITU-R BT.1359: 45 ms against 125 ms), so a cut that lands
 * AFTER its beat costs 125/45 times more than one that lands before. The
 * song is started `phi` seconds before the extract (0 <= phi < 1 frame)
 * and each cut takes the frame on either side of its beat, so the worst
 * weighted offset is as small as it can be: at 30 fps cuts land up to
 * ~9 ms after or ~25 ms before their beats, instead of +/-17 ms.
 * @returns {{ cuts: number[] (timeline seconds, cuts[0] = 0), phi, musicIn,
 *            late: worst cut after its beat (s), early: worst cut before (s), maxErr }}
 */
export function alignCuts(times, fps, { soundFirst = SYNC_DETECT.soundFirst, pictureFirst = SYNC_DETECT.pictureFirst } = {}) {
    const f = 1 / fps;
    const rel = times.map((t) => t - times[0]);
    const maxPhi = Math.max(0, Math.min(f - 1e-9, times[0]));
    const cost = (e) => (e > 0 ? e / soundFirst : -e / pictureFirst);   // e > 0: cut after the beat
    let best = null;
    const steps = 128;
    for (let k = 0; k <= steps; k++) {
        const phi = (maxPhi * k) / steps;
        if (k && phi === best.phi) break;
        const cuts = [0], errs = [0];
        let worst = 0;
        for (let i = 1; i < rel.length; i++) {
            const x = (rel[i] + phi) * fps;
            const lo = Math.floor(x) / fps, hi = Math.ceil(x) / fps, b = rel[i] + phi;
            const c = cost(lo - b) <= cost(hi - b) ? lo : hi;
            cuts.push(c); errs.push(c - b);
            worst = Math.max(worst, cost(c - b));
        }
        // the first cut is the start of the edit: the song starts phi before it
        const e0 = -phi; errs[0] = e0; worst = Math.max(worst, cost(e0));
        if (!best || worst < best.worst - 1e-12) best = { cuts, phi, worst, errs };
    }
    const late = Math.max(0, ...best.errs), early = Math.max(0, ...best.errs.map((e) => -e));
    return { cuts: best.cuts, phi: best.phi, musicIn: times[0] - best.phi, late, early, maxErr: Math.max(late, early) };
}

/* ---------------- on the timeline ---------------- */

/**
 * Lay a layout out: the main track becomes one clip per slot (placeholders
 * unless `sources` are given) and the song extract goes on a music track,
 * starting at 0 so every cut falls on its beat.
 * @param p      project (mutated; run inside one commit)
 * @param opts   { media (song record), analysis, extract, layout, sources?: [{mediaId,in?,out?}], fitFor?(m) }
 * @returns {{ slotIds, musicId, maxErr, phi, cuts }}
 */
export function buildBeatLayout(p, { media, analysis, extract, layout, sources = [], fitFor, muteFootage = true }) {
    const grid = beatGrid(analysis);
    const seg = grid.slice(extract.b0, extract.b1 + 1);
    const times = [seg[0].t, ...layout.slots.map((s) => seg[s.b1].t)];
    const al = alignCuts(times, p.canvas.fps);
    const main = mainTrack(p);
    p.clips = p.clips.filter((c) => c.trackId !== main.id);
    const slotIds = [];
    layout.slots.forEach((s, k) => {
        const dur = toFrame(al.cuts[k + 1] - al.cuts[k], p.canvas.fps);
        const c = createClip('color', { label: `Slot ${k + 1} · ${dur.toFixed(2)} s`, duration: dur });
        c.fill = SLOT_COLORS[k % SLOT_COLORS.length];
        c.slot = { index: k, beats: s.beats, duration: dur, layout: layout.id };
        c.trackId = main.id;
        c.start = toFrame(al.cuts[k], p.canvas.fps);
        p.clips.push(c);
        slotIds.push(c.id);
    });
    relayout(p);

    // the song: replace an earlier layout's music, keep anything else
    let tr = p.tracks.find((t) => t.kind === 'audio' && t.role === 'music');
    if (!tr) { tr = addTrack(p, 'audio', 'Music'); tr.role = 'music'; }
    p.clips = p.clips.filter((c) => !(c.trackId === tr.id && c.fromLayout));
    if (!isFree(p, tr.id, 0, al.cuts.at(-1))) { tr = addTrack(p, 'audio', 'Music'); tr.role = 'music'; }
    const total = toFrame(al.cuts.at(-1), p.canvas.fps);
    const m = createClip('audio', { mediaId: media.id, label: `${media.name.replace(/\.[^.]+$/, '')} · ${mmss(extract.start)}`, in: al.musicIn, out: al.musicIn + total, duration: total });
    m.audio.fadeIn = 0.005;
    m.audio.fadeOut = Math.min(0.12, total / 10);
    m.fromLayout = true;
    m.trackId = tr.id;
    retimeSnapped(p, m);
    m.start = 0;
    p.clips.push(m);
    p.media[media.id] = p.media[media.id] || media;

    if (sources.length) fillSlots(p, sources, { fitFor, muteFootage });
    return { slotIds, musicId: m.id, maxErr: al.maxErr, late: al.late, early: al.early, phi: al.phi, cuts: al.cuts };
}

/**
 * Put footage into the layout's slots in order (cycled), keeping every
 * slot's length. Each source is read from where the last slot using it
 * stopped; footage too short for its slot is slowed down to fit (never
 * below 0.1x). Images fill their slot as stills. The footage's own sound
 * is muted unless `muteFootage` is false: the song carries the edit.
 * `onlyEmpty` leaves slots that already hold footage alone.
 * @param sources [{mediaId, in?, out?}]
 */
export function fillSlots(p, sources, { fitFor, muteFootage = true, onlyEmpty = false } = {}) {
    const main = mainTrack(p);
    const slots = p.clips.filter((c) => c.trackId === main.id && c.slot && !(onlyEmpty && c.mediaId)).sort((a, b) => a.start - b.start);
    if (!slots.length || !sources.length) return [];
    const cursor = new Map();
    const made = [];
    slots.forEach((s, k) => {
        const c = slotFrom(p, s, sources[k % sources.length], cursor, { fitFor, muteFootage });
        if (c) made.push(c.id);
    });
    relayout(p);
    return made;
}

/** How far a picked segment may be sped up or slowed to fill its slot. */
export const SEGMENT_SPEED = { min: 0.1, max: 4 };

/**
 * A segment of `len` seconds starting near `start`, kept inside a source of
 * `mediaDur` seconds (shortened to the source if the source is shorter).
 */
export function clampSegment(start, len, mediaDur) {
    const D = Number.isFinite(mediaDur) && mediaDur > 0 ? mediaDur : Infinity;
    const L = Math.max(1e-3, Math.min(Number.isFinite(len) ? len : D, D));
    const a = Math.max(0, Math.min(Number.isFinite(start) ? start : 0, D - L));
    return { in: a, out: a + L };
}

/** Playback speed that makes `segLen` seconds of source fill `slotDur` seconds. */
export function segmentSpeed(segLen, slotDur) {
    if (!(slotDur > 0)) return 1;
    return Math.max(SEGMENT_SPEED.min, Math.min(SEGMENT_SPEED.max, segLen / slotDur));
}

/** The empty slots on the main track, in order. */
export function emptySlots(p) {
    const main = mainTrack(p);
    return p.clips.filter((c) => c.trackId === main.id && c.slot && !c.mediaId).sort((a, b) => a.start - b.start);
}

/** Put one source into one slot (the clip menu's "Replace media" on a slot).
    `source.exact` uses source.in..out as picked, retimed to the slot. */
export function replaceSlot(p, slotId, source, opts = {}) {
    const s = p.clips.find((c) => c.id === slotId);
    if (!s || !s.slot) return null;
    const c = slotFrom(p, s, source, new Map(), { muteFootage: true, ...opts });
    relayout(p);
    return c;
}

function slotFrom(p, s, src, cursor, { fitFor, muteFootage }) {
    const m = p.media[src.mediaId];
    if (!m) return null;
    const dur = s.slot.duration || s.duration;
    const kind = m.kind === 'image' ? 'image' : 'video';
    const c = createClip(kind, { mediaId: m.id, label: m.name.replace(/\.[^.]+$/, '') });
    c.slot = { ...s.slot, duration: dur };
    if (kind === 'image') { c.in = 0; c.out = 0; c.duration = dur; }
    else if (src.exact) {
        // a segment the user picked in the trimmer: used exactly, sped up or
        // slowed so it fills the slot (SEGMENT_SPEED bounds the change)
        const seg = clampSegment(src.in || 0, (src.out ?? m.duration) - (src.in || 0), m.duration);
        const speed = segmentSpeed(seg.out - seg.in, dur);
        c.in = seg.in; c.out = seg.in + dur * speed;
        c.speed = { mode: 'constant', value: +speed.toFixed(6), points: null, preservePitch: true };
    } else {
        const lo = src.in || 0, hi = Math.min(m.duration || Infinity, src.out ?? m.duration ?? Infinity);
        let from = cursor.has(src.mediaId) ? cursor.get(src.mediaId) : lo;
        if (hi - from < dur * 0.5) from = lo;                            // used up: start again
        const avail = Math.max(1e-3, hi - from);
        const speed = Math.max(0.1, Math.min(1, avail / dur));
        c.in = from; c.out = from + dur * speed;
        c.speed = { mode: 'constant', value: +speed.toFixed(6), points: null, preservePitch: true };
        cursor.set(src.mediaId, c.out);
    }
    if (c.transform && fitFor) c.transform.fit = fitFor(m);
    if (c.audio && muteFootage) c.audio.mute = true;                     // the song carries the sound
    c.trackId = s.trackId;
    retimeSnapped(p, c);
    c.duration = dur;                                                   // the slot, exactly
    c.start = s.start;
    p.clips[p.clips.indexOf(s)] = c;
    return c;
}
