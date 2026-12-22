/* ============================================================
   Cutline — the project document.

   One plain JSON object holds an edit: canvas, tracks, clips,
   markers, media metadata and notes. Media BYTES are never in it
   (they live in IndexedDB keyed by media id), so the document is a
   few kilobytes, which is what makes full-snapshot undo, autosave on
   every change and version history cheap.

   Coordinates and units, fixed here once:
     time        seconds (float), snapped to the frame grid on edit
     position    transform.x / transform.y as a fraction of canvas
                 width / height, 0 = centre, +-0.5 = the edges
     size        "design pixels": 1 unit = min(canvasW, canvasH)/1080,
                 so text and stroke widths read the same in 9:16, 1:1
                 and 16:9 and a batch export keeps its proportions
     media fit   media is drawn at its cover (or contain) size for the
                 canvas, then multiplied by transform.scale
   ============================================================ */

import { uid, deepClone, isNum } from './util.js';

export const SCHEMA = 'cutline/1';

export const ASPECTS = {
    '9:16': [1080, 1920],
    '4:5': [1080, 1350],
    '1:1': [1080, 1080],
    '16:9': [1920, 1080]
};

export const FPS_CHOICES = [24, 25, 30, 50, 60];

export const TRACK_KINDS = ['main', 'video', 'text', 'effect', 'audio'];

/** Which clip kinds may sit on which track kind. */
export const TRACK_ACCEPTS = {
    main: ['video', 'image', 'color'],
    video: ['video', 'image', 'color', 'sticker', 'shape', 'gif'],
    text: ['text', 'caption', 'sticker', 'shape', 'progress', 'countdown'],
    effect: ['effect', 'adjustment'],
    audio: ['audio']
};

export const VISUAL_KINDS = new Set(['video', 'image', 'color', 'sticker', 'shape', 'gif', 'text', 'caption', 'progress', 'countdown']);
export const MEDIA_KINDS = new Set(['video', 'image', 'audio', 'gif']);

export function trackKindFor(clipKind) {
    if (clipKind === 'audio') return 'audio';
    if (clipKind === 'effect' || clipKind === 'adjustment') return 'effect';
    if (['text', 'caption', 'progress', 'countdown'].includes(clipKind)) return 'text';
    return 'video';
}

export const HSL_BANDS = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'];

export function defaultColor() {
    return {
        exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
        saturation: 0, vibrance: 0, temperature: 0, tint: 0,
        sharpness: 0, vignette: 0, grain: 0, fade: 0,
        skinProtect: true,
        hsl: HSL_BANDS.map(() => ({ h: 0, s: 0, l: 0 })),
        curves: { rgb: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] },
        wheels: { lift: [0, 0, 0], gamma: [0, 0, 0], gain: [0, 0, 0], offset: [0, 0, 0] },
        lut: null,       // { id, name, intensity }
        look: null       // { id, intensity }
    };
}

export function defaultTransform() {
    return {
        x: 0, y: 0, scale: 1, rotation: 0, rotX: 0, rotY: 0, perspective: 0.6,
        flipH: false, flipV: false, opacity: 1,
        crop: { l: 0, t: 0, r: 0, b: 0 },
        fit: 'cover', lens: 0
    };
}

export function defaultAudio() {
    return {
        volume: 1, pan: 0, mute: false, fadeIn: 0, fadeOut: 0,
        eq: { low: 0, mid: 0, high: 0 }, compressor: 0,
        voiceFx: 'none', denoise: 0, enhance: false, karaoke: false, detached: false
    };
}

export function defaultText() {
    return {
        content: 'Your text', font: 'Inter', weight: 800, size: 84, italic: false,
        color: '#ffffff', fill: { type: 'solid', colors: ['#ffffff', '#22d3d1'], angle: 90 },
        stroke: { color: '#000000', width: 0 },
        shadow: { color: '#000000', blur: 0, x: 0, y: 4, opacity: 0.6 },
        glow: { color: '#22d3d1', size: 0 },
        bg: { color: '#000000', opacity: 0, pad: 18, radius: 14, mode: 'block' },
        align: 'center', letterSpacing: 0, lineHeight: 1.15, curve: 0,
        maxWidth: 0.86, uppercase: false,
        // v1.8 (D46, D47): letter case, extra outlines, *accented* words, text on a path, per-unit animator
        case: 'none', strokes: [],
        accent: { color: '#facc15', mode: 'color' },
        path: { type: 'none', bend: 0.5, radius: 320, start: 0, amp: 40, wavelength: 520, phase: 0 },
        animator: { type: 'none', unit: 'char', stagger: 0.04, duration: 0.45, order: 'forward', ease: 'out', exit: false }
    };
}

export function defaultCaptionStyle() {
    return {
        preset: 'bold-pop',
        ...defaultText(),
        content: '',
        size: 72, weight: 900,
        stroke: { color: '#000000', width: 10 },
        highlight: { color: '#facc15', mode: 'color', scale: 1.12 },
        emphasis: { enabled: true, color: '#22d3d1' },
        anim: 'pop', maxChars: 18, maxLines: 2, maxWords: 4,
        position: 0.28, emoji: false, filterFillers: true, censor: false
    };
}

export function createTrack(kind, name) {
    return { id: uid('t'), kind, name: name || defaultTrackName(kind), locked: false, hidden: false, muted: false, solo: false, volume: 1, pan: 0 };
}

function defaultTrackName(kind) {
    return { main: 'Main', video: 'Overlay', text: 'Text', effect: 'Effects', audio: 'Audio' }[kind] || kind;
}

export function createProject(opts = {}) {
    const aspect = opts.aspect && ASPECTS[opts.aspect] ? opts.aspect : '9:16';
    const [w, h] = ASPECTS[aspect];
    const now = Date.now();
    const main = createTrack('main');
    main.id = 't_main';
    return {
        schema: SCHEMA,
        id: opts.id || uid('p'),
        name: opts.name || 'Untitled reel',
        created: now,
        modified: now,
        canvas: {
            aspect, width: w, height: h, fps: opts.fps || 30,
            background: { type: 'blur', color: '#000000', color2: '#0f172a', angle: 160, blur: 0.6, mediaId: null }
        },
        magnetic: true,
        tracks: [main, createTrack('audio', 'Audio')],
        clips: [],
        markers: [],
        manualBeats: [],
        media: {},
        captions: { enabled: false, mediaIds: [], style: defaultCaptionStyle(), offset: 0 },
        notes: { script: '', shots: [] },
        mix: { normalize: true, target: -14, truePeak: -1, ducking: { enabled: false, amount: 12, voiceTracks: [] } },
        export: { preset: 'tiktok', resolution: 1080, fps: null, bitrate: 'recommended', codec: 'avc', customBitrate: 12 },
        safeZone: 'none',
        version: 1
    };
}

/** Defaults by kind. Clips are stored complete so the inspector never has
    to guess whether a missing field means "default" or "corrupt". */
export function createClip(kind, fields = {}) {
    const base = {
        id: uid('c'), kind, trackId: null, start: 0, duration: 3,
        label: '', color: null, group: null, linkTo: null, linkOffset: 0,
        transform: defaultTransform(), blend: 'normal',
        effects: [], keyframes: {}, mods: [],
        anim: { in: { type: 'none', duration: 0.4 }, out: { type: 'none', duration: 0.4 }, loop: { type: 'none', period: 1.2 } },
        transitionIn: null
    };
    if (kind === 'video' || kind === 'image' || kind === 'gif' || kind === 'color') {
        Object.assign(base, {
            mediaId: null, in: 0, out: 3,
            speed: { mode: 'constant', value: 1, points: null, preservePitch: true },
            reverse: false, freeze: false,
            grade: defaultColor(),
            key: { type: 'none', color: '#00ff00', similarity: 0.32, smoothness: 0.08, spill: 0.5, low: 0, high: 0.25, invert: false },
            mask: { type: 'none', x: 0, y: 0, w: 0.6, h: 0.6, rotation: 0, feather: 0.05, invert: false, round: 0 },
            segment: { enabled: false, invert: false, threshold: 0.5 },
            stab: null, fill: '#0f172a'
        });
        if (kind === 'video') { base.audio = defaultAudio(); base.smooth = 'none'; }
    }
    if (kind === 'audio') {
        Object.assign(base, {
            mediaId: null, in: 0, out: 3,
            speed: { mode: 'constant', value: 1, points: null, preservePitch: true },
            reverse: false, audio: defaultAudio()
        });
        delete base.transform;
    }
    if (kind === 'text') base.text = defaultText();
    if (kind === 'caption') { base.text = defaultCaptionStyle(); base.words = []; }
    if (kind === 'sticker') base.sticker = { emoji: '✨', mediaId: null, size: 200 };
    if (kind === 'shape') base.shape = {
        type: 'arrow', stroke: '#ffffff', fill: '#22d3d1', fillOpacity: 0, width: 10, w: 360, h: 220, radius: 24,
        // v1.8: second fill colour (a diagonal gradient when it differs), image fill, polygon sides, star points and
        // depth, arrowheads, bubble tail, dashes, drop shadow
        fill2: null, fillImage: null, sides: 6, points: 5, inner: 0.45, head: 'end', tail: 'left', dash: 0,
        shadow: { color: '#000000', blur: 18, x: 0, y: 8, opacity: 0 }
    };
    if (kind === 'progress') base.progress = { color: '#22d3d1', track: '#ffffff', trackOpacity: 0.25, height: 12, position: 'bottom', radius: 6 };
    if (kind === 'countdown') base.countdown = { from: 3, format: 'seconds', size: 220, color: '#ffffff' };
    if (kind === 'effect' || kind === 'adjustment') base.grade = defaultColor();
    return Object.assign(base, deepClone(fields));
}

export function createMedia(fields) {
    return Object.assign({
        id: uid('m'), name: 'media', kind: 'video', mime: '', size: 0,
        duration: 0, width: 0, height: 0, fps: 0, hasAudio: false,
        created: Date.now(),
        tags: [], colorTag: null, favorite: false, note: '', folder: '',
        license: { source: 'own', commercial: true, platforms: ['all'], attribution: '', note: '' },
        analysis: {},
        stored: false
    }, fields);
}

/** End time of the last clip. */
export function projectDuration(p) {
    let end = 0;
    for (const c of p.clips) end = Math.max(end, c.start + c.duration);
    return end;
}

export function trackById(p, id) { return p.tracks.find((t) => t.id === id) || null; }
export function clipById(p, id) { return p.clips.find((c) => c.id === id) || null; }
export function mainTrack(p) { return p.tracks.find((t) => t.kind === 'main'); }

/** Visual tracks in RENDER order: the main track first (bottom of the
    stack), then every track drawn above it in the UI, nearest first.
    p.tracks is in UI order, top to bottom. */
export function renderOrder(p) {
    const visual = p.tracks.filter((t) => t.kind !== 'audio');
    const mainIdx = visual.findIndex((t) => t.kind === 'main');
    const below = visual.slice(mainIdx + 1);              // (unusual) tracks under main
    const above = visual.slice(0, mainIdx).reverse();     // nearest to main first
    return [...below.reverse(), visual[mainIdx], ...above].filter(Boolean);
}

/** Problems that would make a loaded document unsafe to edit. */
export function validateProject(p) {
    const errs = [];
    if (!p || typeof p !== 'object') return ['not an object'];
    if (p.schema !== SCHEMA) errs.push(`schema is ${p.schema}, expected ${SCHEMA}`);
    if (!p.canvas || !isNum(p.canvas.width) || !isNum(p.canvas.height)) errs.push('canvas size missing');
    if (!Array.isArray(p.tracks) || !p.tracks.some((t) => t.kind === 'main')) errs.push('no main track');
    if (!Array.isArray(p.clips)) errs.push('clips missing');
    const trackIds = new Set((p.tracks || []).map((t) => t.id));
    const seen = new Set();
    for (const c of p.clips || []) {
        if (seen.has(c.id)) errs.push(`duplicate clip id ${c.id}`);
        seen.add(c.id);
        if (!trackIds.has(c.trackId)) errs.push(`clip ${c.id} on unknown track`);
        if (!isNum(c.start) || !isNum(c.duration) || c.duration <= 0) errs.push(`clip ${c.id} has bad timing`);
        if (c.mediaId && !(p.media || {})[c.mediaId]) errs.push(`clip ${c.id} references missing media`);
        const t = (p.tracks || []).find((x) => x.id === c.trackId);
        if (t && !TRACK_ACCEPTS[t.kind].includes(c.kind)) errs.push(`clip ${c.id} (${c.kind}) not allowed on ${t.kind} track`);
    }
    return errs;
}

/** Fill fields added after a document was written. Never removes data. */
export function migrate(p) {
    const fresh = createProject();
    for (const k of Object.keys(fresh)) if (p[k] === undefined) p[k] = deepClone(fresh[k]);
    p.canvas = Object.assign(deepClone(fresh.canvas), p.canvas);
    p.mix = Object.assign(deepClone(fresh.mix), p.mix);
    p.captions = Object.assign(deepClone(fresh.captions), p.captions);
    p.captions.style = Object.assign(defaultCaptionStyle(), p.captions.style);
    for (const c of p.clips) {
        const d = createClip(c.kind);
        for (const k of Object.keys(d)) if (c[k] === undefined && k !== 'id') c[k] = deepClone(d[k]);
        if (c.grade) c.grade = Object.assign(defaultColor(), c.grade);
        if (c.audio) c.audio = Object.assign(defaultAudio(), c.audio);
        if (c.transform) c.transform = Object.assign(defaultTransform(), c.transform);
        if (c.kind === 'text' && c.text) c.text = Object.assign(defaultText(), c.text);
        if (c.kind === 'shape' && c.shape) c.shape = Object.assign(createClip('shape').shape, c.shape);
    }
    for (const m of Object.values(p.media || {})) {
        if (!m.license) m.license = createMedia({}).license;
        if (!m.analysis) m.analysis = {};
        if (!m.tags) m.tags = [];
    }
    return p;
}

/** Design-pixel unit for a canvas: see the header comment. */
export const unitFor = (w, h) => Math.min(w, h) / 1080;
