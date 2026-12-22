/* ============================================================
   Cutline — templates: beat-timed slot structures, text kits and
   whole-edit starters. A template is a description; "filling" one
   turns it into ordinary clips the user can edit freely afterwards.
   ============================================================ */

import { createClip, createProject, defaultText } from './project.js';
import { insertOnMain, placeClip, retimeSnapped, mainClips, relayout } from './timeline.js';
import { deepClone, uid, toFrame } from './util.js';
import { CAPTION_PRESETS, TEXT_PRESETS } from './catalog.js';

/* Slot patterns in beats. With no song on the timeline a 120 BPM grid is
   assumed, which the user can replace by adding music and re-filling. */
export const BEAT_TEMPLATES = {
    everyBeat: { label: 'Every beat', pattern: [1], slots: 16 },
    everyTwo: { label: 'Every 2 beats', pattern: [2], slots: 12 },
    bars: { label: 'Every bar', pattern: [4], slots: 8 },
    buildUp: { label: 'Build-up', pattern: [4, 4, 2, 2, 1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5, 4], slots: 13 },
    dropHit: { label: 'Drop hit', pattern: [8, 1, 1, 1, 1, 2, 2, 4], slots: 8 },
    slowFast: { label: 'Slow then fast', pattern: [4, 4, 4, 1, 1, 1, 1, 1, 1, 1, 1], slots: 11 }
};

/** Slot durations in seconds for a pattern on a beat grid (or a BPM). */
export function slotDurations(pattern, slots, beats, bpm = 120) {
    const out = [];
    if (beats && beats.length > 2) {
        let b = 0;
        for (let i = 0; i < slots; i++) {
            const n = pattern[i % pattern.length];
            const startT = beatAt(beats, b), endT = beatAt(beats, b + n);
            if (!(endT > startT)) break;
            out.push(endT - startT);
            b += n;
        }
        return out;
    }
    const beat = 60 / bpm;
    for (let i = 0; i < slots; i++) out.push(pattern[i % pattern.length] * beat);
    return out;
}

/** Beat time at a fractional beat index (interpolates, extrapolates). */
function beatAt(beats, idx) {
    const i = Math.floor(idx), f = idx - i;
    const per = beats.length > 1 ? (beats[beats.length - 1] - beats[0]) / (beats.length - 1) : 0.5;
    const at = (k) => (k < beats.length ? beats[k] : beats[beats.length - 1] + (k - beats.length + 1) * per);
    return at(i) + (at(i + 1) - at(i)) * f;
}

/** Fill a beat template: replace the main track with slots cut from the
    given media (cycled), starting at `startAt` on the beat grid. */
export function fillBeatTemplate(p, key, mediaIds, beats) {
    const T = BEAT_TEMPLATES[key];
    if (!T || !mediaIds.length) return [];
    const startBeat = beats && beats.length ? 0 : 0;
    const durs = slotDurations(T.pattern, T.slots, beats && beats.slice(startBeat));
    const main = p.tracks.find((t) => t.kind === 'main');
    p.clips = p.clips.filter((c) => c.trackId !== main.id);
    const cursor = new Map();
    const made = durs.map((d, i) => {
        const id = mediaIds[i % mediaIds.length];
        const m = p.media[id];
        const kind = m && m.kind === 'image' ? 'image' : 'video';
        const c = createClip(kind, { mediaId: id, label: m ? m.name : '' });
        if (kind === 'image') { c.in = 0; c.out = 0; c.duration = d; }
        else {
            let from = cursor.get(id) || 0;
            if (m && from + d > m.duration) from = 0;
            c.in = from; c.out = Math.min(m ? m.duration : from + d, from + d);
            cursor.set(id, c.out);
        }
        return c;
    });
    insertOnMain(p, made);
    // when footage is shorter than a slot, retimeSnapped shortened it; keep the
    // grid by stretching the clip's speed down to fill its slot
    made.forEach((c, i) => {
        if (c.kind !== 'video') return;
        const want = durs[i];
        if (c.duration < want - 1e-3) {
            c.speed = { ...c.speed, mode: 'constant', value: Math.max(0.25, (c.out - c.in) / want) };
            retimeSnapped(p, c);
        }
    });
    relayout(p);
    return made;
}

/* The look of a title: everything a style may set. Applying a style resets the look to the defaults first, so a
   sticker's extra outlines or a hook's animator never linger under the next style; content and size are kept. */
const LOOK_KEYS = ['font', 'weight', 'italic', 'color', 'fill', 'stroke', 'strokes', 'shadow', 'glow', 'bg', 'uppercase', 'case', 'align', 'letterSpacing', 'lineHeight', 'curve', 'path', 'accent', 'animator'];
export function applyTextStyle(text, key) {
    const pr = TEXT_PRESETS[key];
    if (!pr) return text;
    const base = defaultText(), out = deepClone(text);
    for (const k of LOOK_KEYS) out[k] = deepClone(base[k]);
    for (const [k, v] of Object.entries(pr.text)) {
        out[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...(out[k] || {}), ...deepClone(v) } : deepClone(v);
    }
    return out;
}

/* Text kits: preset text clips placed at the playhead. */
export const TEXT_TEMPLATES = {
    hook: { label: 'Hook', items: [{ content: 'Wait for the end', y: -0.3, size: 96, preset: 'outline', anim: { in: 'pop', loop: 'pulse' }, duration: 3 }] },
    title: { label: 'Title card', items: [{ content: 'TITLE', y: -0.05, size: 120, preset: 'gradient', anim: { in: 'zoomOut', out: 'fade' }, duration: 2.5 }, { content: 'a short subtitle', y: 0.06, size: 48, preset: 'classic', anim: { in: 'slideUp', out: 'fade' }, duration: 2.5 }] },
    lowerThird: { label: 'Lower third', items: [{ content: 'Your Name', x: -0.12, y: 0.22, size: 56, preset: 'news', anim: { in: 'slideRight', out: 'slideLeft' }, duration: 4 }, { content: 'What you do', x: -0.16, y: 0.27, size: 36, preset: 'classic', anim: { in: 'slideRight', out: 'fade' }, duration: 4 }] },
    list: { label: 'Top 3 list', items: [1, 2, 3].map((n, i) => ({ content: `${n}. Point ${n}`, y: -0.12 + i * 0.09, size: 60, preset: 'boxed', anim: { in: 'slideLeft' }, duration: 6, delay: i * 1.2 })) },
    endCard: { label: 'End card', items: [{ content: 'Follow for part 2', y: 0, size: 80, preset: 'neon', anim: { in: 'pop', loop: 'breathe' }, duration: 3 }] },
    question: { label: 'Question', items: [{ content: 'Would you try this?', y: -0.28, size: 70, preset: 'boxed', anim: { in: 'drop' }, duration: 3 }] },
    beforeAfter: { label: 'Before / after labels', items: [{ content: 'BEFORE', x: -0.25, y: -0.4, size: 56, preset: 'boxed', duration: 4 }, { content: 'AFTER', x: 0.25, y: -0.4, size: 56, preset: 'boxed', duration: 4 }] },
    // v1.8: animated by letter / word rather than as one block
    boldHook: { label: 'Bold hook', items: [{ content: 'Nobody tells you *this*', y: -0.3, size: 92, preset: 'hook', duration: 3 }] },
    pillCaption: { label: 'Caption pill', items: [{ content: 'Say it in one line', y: 0.28, size: 54, preset: 'pill', anim: { in: 'slideUp', out: 'fade' }, duration: 3 }] },
    subtitles: { label: 'Subtitle', items: [{ content: 'A line of dialogue goes here', y: 0.34, size: 46, preset: 'subtitle', duration: 3 }] },
    namePlate: { label: 'Name plate', items: [{ content: 'YOUR NAME', x: -0.14, y: 0.24, size: 58, preset: 'news', anim: { in: 'slideRight', out: 'fade' }, duration: 4 }, { content: 'What you do', x: -0.17, y: 0.29, size: 36, preset: 'subtitle', anim: { in: 'slideRight', out: 'fade' }, duration: 4, delay: 0.25 }] }
};

export function placeTextTemplate(p, key, at) {
    const T = TEXT_TEMPLATES[key];
    if (!T) return [];
    const made = [];
    for (const it of T.items) {
        const c = createClip('text');
        if (TEXT_PRESETS[it.preset]) c.text = applyTextStyle(c.text, it.preset);
        c.text.content = it.content;
        c.text.size = it.size;
        c.transform.x = it.x || 0;
        c.transform.y = it.y || 0;
        c.duration = it.duration;
        c.label = it.content;
        if (it.anim) {
            if (it.anim.in) c.anim.in = { type: it.anim.in, duration: 0.45 };
            if (it.anim.out) c.anim.out = { type: it.anim.out, duration: 0.35 };
            if (it.anim.loop) c.anim.loop = { type: it.anim.loop, period: 1.4 };
        }
        placeClip(p, c, at + (it.delay || 0));
        made.push(c);
    }
    return made;
}

/** Turn the current edit into a reusable template: media become numbered
    slots, everything else (text, timing, effects, transitions) is kept. */
export function projectToTemplate(p, name) {
    const t = deepClone(p);
    const slotOf = new Map();
    for (const c of t.clips) {
        if (!c.mediaId) continue;
        if (!slotOf.has(c.mediaId)) slotOf.set(c.mediaId, slotOf.size);
        c.slot = slotOf.get(c.mediaId);
        c.mediaId = null;
    }
    t.media = {};
    t.captions.mediaIds = [];
    return { id: uid('tpl'), name: name || p.name, created: Date.now(), slots: slotOf.size, project: t };
}

/** Make a new project from a template, filling slots with media in order. */
export function projectFromTemplate(tpl, mediaList) {
    const p = deepClone(tpl.project);
    p.id = uid('p');
    p.name = tpl.name;
    p.created = p.modified = Date.now();
    for (const m of mediaList) p.media[m.id] = m;
    for (const c of p.clips) {
        if (c.slot === undefined) continue;
        const m = mediaList[c.slot % Math.max(1, mediaList.length)];
        if (!m) { c.mediaId = null; continue; }
        c.mediaId = m.id;
        if (m.kind === 'video' && m.duration) {
            const span = c.out - c.in;
            if (c.out > m.duration) { c.in = Math.max(0, m.duration - span); c.out = Math.min(m.duration, c.in + span); }
        }
        delete c.slot;
    }
    p.clips = p.clips.filter((c) => !(c.slot !== undefined || (['video', 'image', 'audio', 'gif'].includes(c.kind) && !c.mediaId && c.kind !== 'color')));
    relayout(p);
    return p;
}

export function applyCaptionPreset(style, key) {
    const pr = CAPTION_PRESETS[key];
    if (!pr) return style;
    const s = deepClone(style);
    for (const [k, v] of Object.entries(pr.style)) {
        if (v && typeof v === 'object' && !Array.isArray(v)) s[k] = { ...(s[k] || {}), ...v };
        else s[k] = v;
    }
    s.preset = key;
    return s;
}

export const STARTERS = {
    blank: { label: 'Blank 9:16', make: () => createProject({ name: 'Untitled reel' }) },
    talking: { label: 'Talking head + captions', make: () => { const p = createProject({ name: 'Talking head' }); p.captions.enabled = true; p.mix.ducking.enabled = true; return p; } },
    montage: { label: 'Montage to the beat', make: () => createProject({ name: 'Beat montage' }) },
    square: { label: 'Square post (1:1)', make: () => createProject({ name: 'Square post', aspect: '1:1' }) }
};

export const _internal = { beatAt, toFrame, mainClips };
