/* ============================================================
   Cutline — title layout (D46, D47). Everything about a text layer
   that is geometry or timing, as pure functions: which glyphs, words
   and lines there are, where each sits (on lines or on a path), and
   how far along its animation each one is at a moment.

   Widths come from a measure(text) callback, so the browser passes
   canvas measureText and the tests pass a fake font. The raster
   (render/raster.js) only paints what this module places, which is
   why preview and export cannot disagree about a glyph.
   ============================================================ */

import { clamp } from './util.js';
import { EASINGS } from './keyframes.js';

/* ---------------- characters ---------------- */

const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

/** User-perceived characters (an emoji with modifiers, a letter with combining marks, is one). */
export function graphemes(s) {
    s = String(s ?? '');
    return seg ? Array.from(seg.segment(s), (x) => x.segment) : Array.from(s);
}

/** A style's letter case. `uppercase` is the pre-v1.8 switch; `case` wins when it is set to anything but 'none'. */
export const textCase = (st) => (st && st.case && st.case !== 'none' ? st.case : st && st.uppercase ? 'upper' : 'none');

/** Letter case: 'none' | 'upper' | 'lower' | 'title' (first letter of each word). */
export function applyCase(s, mode) {
    s = String(s ?? '');
    if (mode === 'upper') return s.toUpperCase();
    if (mode === 'lower') return s.toLowerCase();
    if (mode === 'title') return s.toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
    return s;
}

/**
 * Rich text: *stars* mark accented words (drawn in the accent style), \* is a literal star.
 * Returns paragraphs of words: [[{ text, accent }]]. Runs of spaces collapse to one, as a title is set,
 * and a word half inside a span is split into accented and plain pieces that stay glued together.
 */
export function parseRich(content, caseMode = 'none') {
    const src = applyCase(String(content ?? ''), caseMode);
    return src.split('\n').map((line) => {
        const words = [];
        let cur = null, accent = false, glued = false;
        const push = () => { if (cur && cur.text) words.push(cur); cur = null; };
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '\\' && line[i + 1] === '*') { if (!cur || cur.accent !== accent) { push(); cur = { text: '', accent, glue: glued }; } cur.text += '*'; glued = true; i++; continue; }
            if (ch === '*') { if (cur) { push(); glued = true; } accent = !accent; continue; }
            if (/\s/.test(ch)) { push(); glued = false; continue; }
            if (!cur || cur.accent !== accent) { push(); cur = { text: '', accent, glue: glued }; }
            cur.text += ch;
            glued = true;
        }
        push();
        // pieces of one word (no space between them) are glued to the piece before
        const out = [];
        for (const w of words) {
            if (w.glue && out.length) out.push({ text: w.text, accent: w.accent, glue: true });
            else out.push({ text: w.text, accent: w.accent });
        }
        return out;
    });
}

/** The plain text a rich string shows (markup removed, case applied). */
export function plainText(content, caseMode = 'none') {
    return parseRich(content, caseMode).map((ws) => ws.reduce((s, w, i) => s + (i && !w.glue ? ' ' : '') + w.text, '')).join('\n');
}

/** How many units an animator steps through: visible characters, words, or (an upper bound) lines. */
export function unitCount(content, unit, caseMode = 'none') {
    const paras = parseRich(content, caseMode);
    if (unit === 'char') return paras.reduce((n, ws) => n + ws.reduce((m, w) => m + graphemes(w.text).length, 0), 0);
    const words = paras.reduce((n, ws) => n + ws.filter((w) => !w.glue).length, 0);
    if (unit === 'word') return words;
    return words + paras.filter((ws) => !ws.length).length;   // an upper bound: a line holds at least one word, or is an empty paragraph
}

/* ---------------- lines ---------------- */

/**
 * Wrap and place a rich paragraph list. measure(text) gives an advance width (letter spacing included).
 * opts: { maxW, lineH, align: 'left'|'center'|'right'|'justify' }.
 * Returns { lines: [{ y, w, words: [{ text, accent, x, w, line, word }] }], glyphs: [{ g, x, w, y, line, word, char, accent }], width, height }
 * x is the left edge of a glyph or word inside the text block (block width = widest line), y the middle of its line.
 */
export function layoutText(paras, measure, opts = {}) {
    const maxW = opts.maxW ?? Infinity, lineH = opts.lineH ?? 1, align = opts.align || 'center';
    const space = measure(' ');
    const lines = [];
    for (const ws of paras) {
        // a word = a run of glued pieces; it wraps as a whole
        const words = [];
        for (const piece of ws) {
            if (piece.glue && words.length) words[words.length - 1].pieces.push(piece);
            else words.push({ pieces: [piece] });
        }
        for (const wd of words) wd.w = measure(wd.pieces.map((x) => x.text).join(''));
        let cur = { words: [], w: 0 };
        for (const wd of words) {
            const add = (cur.words.length ? space : 0) + wd.w;
            if (cur.words.length && cur.w + add > maxW + 1e-6) { lines.push(cur); cur = { words: [], w: 0 }; }
            cur.w += (cur.words.length ? space : 0) + wd.w;
            cur.words.push(wd);
        }
        lines.push(cur);
    }
    const width = Math.max(0, ...lines.map((l) => l.w));
    const outLines = [], glyphs = [];
    let wordIdx = 0, charIdx = 0;
    lines.forEach((ln, li) => {
        const y = li * lineH + lineH / 2;
        const n = ln.words.length;
        const justify = align === 'justify' && li < lines.length - 1 && n > 1;
        const gap = justify ? space + (width - ln.w) / (n - 1) : space;
        let x = align === 'right' ? width - ln.w : align === 'center' ? (width - ln.w) / 2 : 0;
        const placed = [];
        ln.words.forEach((wd, wi) => {
            if (wi) x += gap;
            let px = x;
            for (const piece of wd.pieces) {
                const pw = measure(piece.text);
                placed.push({ text: piece.text, accent: piece.accent, x: px, w: pw, line: li, word: wordIdx });
                // glyph left edges from prefix widths: keeps the font's kerning between neighbours
                const gs = graphemes(piece.text);
                let prefix = '';
                let prev = 0;
                for (const g of gs) {
                    prefix += g;
                    const end = measure(prefix);
                    glyphs.push({ g, x: px + prev, w: end - prev, y, line: li, word: wordIdx, char: charIdx++, accent: piece.accent });
                    prev = end;
                }
                px += pw;
            }
            x += wd.w;
            wordIdx++;
        });
        outLines.push({ y, w: ln.w, x: align === 'right' ? width - ln.w : align === 'center' ? (width - ln.w) / 2 : 0, words: placed });
    });
    return { lines: outLines, glyphs, width, height: lines.length * lineH, words: wordIdx, chars: charIdx };
}

/* ---------------- text on a path ---------------- */

/**
 * Place glyph centres along a path, the run centred on the path's middle.
 * mids: each glyph's centre as a distance along the run from the run's middle (spaces included in the spacing);
 * total: the run's length. path: { type: 'arc'|'circle'|'wave', bend, radius, start, amp, wavelength, phase }.
 *   arc     bend in [-1, 1]: the run covers |bend| x 180 degrees of a circle; positive arches up, negative sags.
 *   circle  radius (px): the run wraps a circle clockwise, centred on `start` degrees (0 = top), reading outward.
 *   wave    amp and wavelength (px), phase in cycles: a sine baseline, glyphs turned along its slope.
 * Returns [{ x, y, angle }] (angle in radians, 0 = upright) relative to the path's centre point.
 */
export function placeOnPath(mids, total, path = {}) {
    const type = path.type || 'arc';
    if (type === 'circle') {
        const R = Math.max(1, path.radius || 200);
        const a0 = ((path.start || 0) * Math.PI) / 180;
        // the run is centred on the start angle
        return mids.map((m) => { const th = a0 + m / R; return { x: R * Math.sin(th), y: -R * Math.cos(th), angle: th }; });
    }
    if (type === 'wave') {
        const A = path.amp ?? 30, L = Math.max(1, path.wavelength || 400), ph = (path.phase || 0) * 2 * Math.PI;
        return mids.map((m) => {
            const k = (2 * Math.PI) / L;
            return { x: m, y: -A * Math.sin(k * m + ph), angle: Math.atan(-A * k * Math.cos(k * m + ph)) };
        });
    }
    // arc
    const bend = clamp(path.bend ?? 0, -1, 1);
    if (Math.abs(bend) < 1e-4) return mids.map((m) => ({ x: m, y: 0, angle: 0 }));
    const span = Math.abs(bend) * Math.PI;
    const R = total / span;
    const up = bend > 0;
    return mids.map((m) => {
        const th = m / R;
        // up: centre below the run (a rainbow), the run's middle at y = 0; down: centre above (a smile)
        return up ? { x: R * Math.sin(th), y: R * (1 - Math.cos(th)), angle: th } : { x: R * Math.sin(th), y: -R * (1 - Math.cos(th)), angle: -th };
    });
}

/* ---------------- text animators ---------------- */

/** Per-unit animator types. In-types run 0 -> 1 as each unit arrives; loop types run for the clip's life. */
export const TEXT_ANIMATORS = {
    none: { label: 'None' },
    typewriter: { label: 'Typewriter', units: ['char', 'word'] },
    fade: { label: 'Fade' },
    rise: { label: 'Rise' },
    drop: { label: 'Drop' },
    pop: { label: 'Pop' },
    bounce: { label: 'Bounce' },
    blurIn: { label: 'Blur in' },
    slide: { label: 'Slide' },
    spin: { label: 'Spin' },
    wave: { label: 'Wave', loop: true },
    jiggle: { label: 'Jiggle', loop: true }
};
export const ANIMATOR_UNITS = [['char', 'Letter'], ['word', 'Word'], ['line', 'Line']];
export const ANIMATOR_ORDERS = [['forward', 'In order'], ['backward', 'Reverse'], ['center', 'From centre'], ['random', 'Random']];

/** Deterministic shuffle rank for unit i of n (seeded, so preview and export agree). */
function randomRank(i, n, seed = 1) {
    const key = (k) => { const x = Math.sin((k + 1) * 12.9898 + seed * 78.233) * 43758.5453; return x - Math.floor(x); };
    let r = 0;
    const ki = key(i);
    for (let j = 0; j < n; j++) if (key(j) < ki || (key(j) === ki && j < i)) r++;
    return r;
}

/** Rank of unit i in the reveal order (0 starts first). Centre order ranks by distance from the middle. */
export function unitRank(i, n, order = 'forward', seed = 1) {
    if (order === 'backward') return n - 1 - i;
    if (order === 'center') return Math.floor(Math.abs(i - (n - 1) / 2) + 1e-9);
    if (order === 'random') return randomRank(i, n, seed);
    return i;
}

/** How long an in-animation of n units takes: the last unit starts at (n - 1) x stagger and runs `duration`. */
export const animatorTotal = (n, a) => Math.max(0, n - 1) * Math.max(0, a.stagger ?? 0.05) + Math.max(0.01, a.duration ?? 0.4);

/**
 * Progress of unit i at clip-local time t, 0 (not yet) -> 1 (arrived), eased.
 * a: { type, stagger, duration, order, ease, exit, seed }, n units, D the clip duration (for the exit).
 */
export function unitProgress(i, n, t, a, D = Infinity) {
    const st = Math.max(0, a.stagger ?? 0.05), du = Math.max(0.01, a.duration ?? 0.4);
    const ease = (EASINGS[a.ease] || EASINGS.out).fn;
    const rank = unitRank(i, n, a.order, a.seed);
    const raw = clamp((t - rank * st) / du, 0, 1);
    let p = a.type === 'typewriter' ? (t >= rank * st - 1e-9 ? 1 : 0) : (RAW_EASE.has(a.type) ? raw : ease(raw));
    if (a.exit && Number.isFinite(D)) {
        // the same animation backwards at the end: the first unit in leaves first
        const T = animatorTotal(n, a);
        const tl = t - (D - T);
        if (tl > 0) {
            const r = clamp((tl - rank * st) / du, 0, 1);
            const q = a.type === 'typewriter' ? (tl >= rank * st - 1e-9 ? 0 : 1) : 1 - (RAW_EASE.has(a.type) ? r : ease(r));
            p = Math.min(p, q);
        }
    }
    return p;
}
const RAW_EASE = new Set(['pop', 'bounce', 'drop']);

/**
 * What a unit looks like at progress p (and loop time t): offsets in em (font sizes), scale, rotation in
 * degrees, opacity, blur in em. Loop types ignore p and move with t and the unit's index.
 */
export function unitState(type, p, t = 0, i = 0, a = {}) {
    const q = 1 - p;
    const s = { dx: 0, dy: 0, scale: 1, rot: 0, opacity: 1, blur: 0 };
    switch (type) {
        case 'typewriter': s.opacity = p > 0 ? 1 : 0; break;
        case 'fade': s.opacity = p; break;
        case 'rise': s.dy = 0.6 * q; s.opacity = p; break;
        case 'drop': s.dy = -0.9 * (1 - EASINGS.bounce.fn(p)); s.opacity = Math.min(1, p * 4); break;
        case 'pop': s.scale = Math.max(0, EASINGS.back.fn(p)); s.opacity = Math.min(1, p * 3); break;
        case 'bounce': s.scale = Math.max(0, EASINGS.elastic.fn(p)); s.opacity = Math.min(1, p * 4); break;
        case 'blurIn': s.blur = 0.35 * q; s.opacity = p; s.scale = 1 + 0.15 * q; break;
        case 'slide': s.dx = -0.8 * q; s.opacity = p; break;
        case 'spin': s.rot = -90 * q; s.scale = 0.4 + 0.6 * p; s.opacity = p; break;
        case 'wave': {
            const per = Math.max(0.2, a.period || 1.2);
            s.dy = -(a.amount ?? 0.22) * Math.sin(((t / per) - i * (a.stagger ?? 0.08) / per) * 2 * Math.PI);
            break;
        }
        case 'jiggle': {
            // a new random tilt every 1/8 s per unit (deterministic hash, like the glitch preset)
            const k = Math.floor(t * 8), r = Math.sin((k + 1) * 91.7 + (i + 1) * 13.1) * 43758.5453;
            s.rot = 10 * (a.amount ?? 1) * ((r - Math.floor(r)) - 0.5);
            break;
        }
    }
    return s;
}

/**
 * What the frame plan passes to the raster for a text animator at local time t: null when there is no animator,
 * { ...a, t } while it moves, and { ...a, done: true } once every unit has arrived (so the raster's cache key stops
 * changing and a finished title is not redrawn every frame).
 */
export function animatorFrame(a, content, t, D, caseMode = 'none') {
    if (!a || !a.type || a.type === 'none' || !TEXT_ANIMATORS[a.type]) return null;
    const def = TEXT_ANIMATORS[a.type];
    const base = { type: a.type, unit: a.unit || 'char', stagger: a.stagger ?? 0.05, duration: a.duration ?? 0.4, order: a.order || 'forward', ease: a.ease || 'out', exit: !!a.exit, seed: a.seed || 1, amount: a.amount, period: a.period };
    if (def.loop) return { ...base, t: Math.round(t * 120) / 120 };
    const n = unitCount(content, base.unit, caseMode);
    const T = animatorTotal(n, base);
    if (t >= T && !(base.exit && t > D - T)) return { ...base, done: true };
    return { ...base, t: Math.round(t * 240) / 240, D };
}

/* ---------------- fonts a project uses ---------------- */

/** Every face (family, weight, italic) the project's titles and captions draw with: what an export loads first. */
export function usedFonts(p) {
    const seen = new Map();
    const add = (st, defWeight = 400) => {
        if (!st || !st.font) return;
        const f = { family: st.font, weight: st.weight || defWeight, italic: !!st.italic };
        seen.set(`${f.family}|${f.weight}|${f.italic}`, f);
    };
    for (const c of p.clips || []) {
        if (c.kind === 'text') add(c.text, 400);
        if (c.kind === 'caption') add(c.text, 700);
        if (c.kind === 'countdown') add({ font: 'Inter', weight: 900 });
    }
    if (p.captions && p.captions.enabled) add(p.captions.style, 700);
    return [...seen.values()];
}
