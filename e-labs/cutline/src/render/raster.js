/* ============================================================
   Cutline — Canvas 2D rasters for text, captions, stickers, shapes,
   progress bars and countdowns. Drawn at OUTPUT resolution (design
   pixels x min(W,H)/1080) so text is sharp in a 4K export and cheap
   in a half-size preview. Each raster is cached by a key of what it
   shows; the compositor uploads it once per key.
   ============================================================ */

import { FONTS, fontDef, nearestWeight, googleFontsUrl } from '../engine/catalog.js';
import { parseRich, layoutText, placeOnPath, graphemes, unitProgress, unitState, textCase } from '../engine/textlayout.js';

let fontEpoch = 0;
const requested = new Set();
const listeners = new Set();
export const onFontsChanged = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const currentFontEpoch = () => fontEpoch;

/** Make sure a web font is requested; returns true if it is ready. Every weight the catalogue lists for the family is
    requested in one stylesheet, so switching weight later needs no second download. */
/** The family's Google Fonts stylesheet: a promise that settles once its @font-face rules exist. Loading a face
    before then resolves to nothing, which is how a title ends up drawn (and cached) in the fallback font. */
const sheets = new Map();
function fontSheet(def) {
    if (!def || def.system || def.user || typeof document === 'undefined') return Promise.resolve(true);
    if (sheets.has(def.name)) return sheets.get(def.name);
    const job = new Promise((resolve) => {
        let l = document.querySelector(`link[data-font="${def.name}"]`);
        if (l && l.sheet) { resolve(true); return; }
        if (!l) {
            l = document.createElement('link');
            l.rel = 'stylesheet';
            l.href = googleFontsUrl(def);
            l.dataset.font = def.name;
            document.head.appendChild(l);
        }
        l.addEventListener('load', () => resolve(true), { once: true });
        l.addEventListener('error', () => resolve(false), { once: true });   // offline: the face stays missing and is reported
    });
    sheets.set(def.name, job);
    return job;
}
const faceSpec = (family, weight, italic) => {
    const def = fontDef(family);
    return `${italic ? 'italic ' : ''}${def ? nearestWeight(def, weight) : weight} 32px "${family}"`;
};
const notify = () => { fontEpoch++; listeners.forEach((fn) => fn()); };

/** Load one face. Chrome adds a stylesheet's @font-face rules to document.fonts at the next style recalculation,
    not at the link's load event, so a load in between finds no face and resolves empty: flush styles, and retry
    briefly while the rules land. Resolves true once the face is loaded. */
async function loadFace(def, spec, timeoutMs) {
    const end = performance.now() + timeoutMs;
    const sheetOk = await fontSheet(def);
    if (!sheetOk) return false;
    for (;;) {
        void document.documentElement.offsetWidth;
        const fs = await document.fonts.load(spec);
        if (fs.length && document.fonts.check(spec)) return true;
        if (!def || def.user || performance.now() > end) return false;
        await new Promise((r) => setTimeout(r, 50));
    }
}

/** Make sure a web font is requested; returns true if it is ready. Listeners hear when it arrives. */
export function ensureFont(family, weight = 400, italic = false) {
    if (typeof document === 'undefined') return true;
    const def = fontDef(family);
    const spec = faceSpec(family, weight, italic);
    try { if (document.fonts.check(spec) && (!def || def.system || def.user || sheets.has(def.name))) return true; } catch { return true; }
    if (requested.has(spec)) return false;
    requested.add(spec);
    loadFace(def, spec, 15000).then((ok) => { if (ok) notify(); else requested.delete(spec); }, () => requested.delete(spec));
    return false;
}

/** Everything a project's text needs, loaded before an export draws its first frame (no fallback-font frames).
    Resolves to the list of faces that could not be loaded (offline, blocked), which the export reports. */
export async function prepareFonts(faces, timeoutMs = 10000) {
    if (typeof document === 'undefined') return [];
    const missing = [];
    await Promise.all(faces.map(async ({ family, weight = 400, italic = false }) => {
        const def = fontDef(family);
        if (def && def.system) return;
        const spec = faceSpec(family, weight, italic);
        const name = spec.replace(/ 32px "(.*)"$/, ' $1').replace(/^(italic )?(\d+) (.*)$/, (m, it, w, f) => `${f} ${w}${it ? ' italic' : ''}`);
        try {
            const ok = await Promise.race([loadFace(def, spec, timeoutMs), new Promise((r) => setTimeout(() => r(false), timeoutMs + 500))]);
            if (!ok) missing.push(name);
        } catch { missing.push(name); }
    }));
    if (faces.length) notify();
    return missing;
}

const fontStack = (family) => {
    const def = fontDef(family);
    if (def && def.system) return def.system;
    return `"${family}", ${def && def.fallback ? def.fallback + ', ' : ''}"Inter", system-ui, -apple-system, "Segoe UI", sans-serif`;
};

function makeCanvas(w, h) {
    w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h));
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    return c;
}

function rgba(hex, a = 1) {
    const h = String(hex || '#000').replace('#', '');
    const n = h.length === 3 ? h.split('').map((x) => x + x).join('') : h.padEnd(6, '0');
    return `rgba(${parseInt(n.slice(0, 2), 16)},${parseInt(n.slice(2, 4), 16)},${parseInt(n.slice(4, 6), 16)},${a})`;
}

function roundRect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

function fillStyleFor(ctx, st, x0, y0, x1, y1) {
    if (st.fill && st.fill.type === 'linear' && st.fill.colors && st.fill.colors.length > 1) {
        const a = ((st.fill.angle ?? 90) * Math.PI) / 180;
        const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = Math.hypot(x1 - x0, y1 - y0) / 2;
        const g = ctx.createLinearGradient(cx - Math.sin(a) * r, cy + Math.cos(a) * r * -1, cx + Math.sin(a) * r, cy - Math.cos(a) * r * -1);
        st.fill.colors.forEach((c, i) => g.addColorStop(i / (st.fill.colors.length - 1), c));
        return g;
    }
    return st.color || '#ffffff';
}

function setLetterSpacing(ctx, px) {
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`;
}

/** Wrap a paragraph to maxW using the current font. */
function wrap(ctx, text, maxW) {
    const out = [];
    for (const para of String(text).split('\n')) {
        const words = para.split(/(\s+)/).filter((w) => w.length);
        let line = '';
        for (const w of words) {
            const test = line + w;
            if (line && ctx.measureText(test.trimEnd()).width > maxW && w.trim()) { out.push(line.trimEnd()); line = w.trimStart(); }
            else line = test;
        }
        out.push(line.trimEnd());
    }
    return out;
}

/* ---------------- text (D46, D47) ----------------
   The layout module places every glyph (on lines or on a path) and times
   every animated unit; this paints them in one fixed order:
     background boxes -> glow -> drop shadow -> [outer outlines, fill, accents, inner outlines]
   The bracket is painted once into its own canvas, so the glow and the
   shadow are the silhouette of the finished text (outlines included) and
   semi-transparent edges are never painted twice. */

const pathOf = (st) => {
    if (st.path && st.path.type && st.path.type !== 'none') return st.path;
    if (st.curve) return { type: 'arc', bend: st.curve };     // projects before v1.8
    return null;
};
const caseOf = textCase;

/** Outlines in paint order: outer ones widest first, then inner ones. Projects before v1.8 have only `stroke`. */
function outlines(st, u) {
    const all = [st.stroke, ...(Array.isArray(st.strokes) ? st.strokes : [])].filter((x) => x && x.width > 0);
    const outer = all.filter((x) => x.position !== 'inner').sort((a, b) => b.width - a.width);
    const inner = all.filter((x) => x.position === 'inner');
    return { outer, inner, reach: Math.max(0, ...outer.map((x) => x.width)) * u };
}

function textPaint(ctx, st, box, assets) {
    const f = st.fill || {};
    const cols = (f.colors && f.colors.length ? f.colors : [st.color || '#ffffff']).filter(Boolean);
    const { x0, y0, x1, y1 } = box;
    if (f.type === 'linear' && cols.length > 1) {
        const a = ((f.angle ?? 90) * Math.PI) / 180;
        const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = (Math.abs(Math.sin(a)) * (x1 - x0) + Math.abs(Math.cos(a)) * (y1 - y0)) / 2;
        // 90 runs left to right, 0 top to bottom (the convention projects before v1.8 were drawn with)
        const g = ctx.createLinearGradient(cx - Math.sin(a) * r, cy - Math.cos(a) * r, cx + Math.sin(a) * r, cy + Math.cos(a) * r);
        cols.forEach((c, i) => g.addColorStop(i / (cols.length - 1), c));
        return g;
    }
    if (f.type === 'radial' && cols.length > 1) {
        const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(x1 - x0, y1 - y0) / 2);
        cols.forEach((c, i) => g.addColorStop(i / (cols.length - 1), c));
        return g;
    }
    if (f.type === 'image' && f.mediaId && assets && assets.image) {
        const img = assets.image(f.mediaId);
        if (img && img.width) {
            const pat = ctx.createPattern(img, 'repeat');
            // cover the text block, then scale by the fill's own scale around its centre
            const k = Math.max((x1 - x0) / img.width, (y1 - y0) / img.height) * (f.scale || 1);
            const tx = (x0 + x1) / 2 - (img.width * k) / 2, ty = (y0 + y1) / 2 - (img.height * k) / 2;
            if (pat && pat.setTransform && typeof DOMMatrix !== 'undefined') pat.setTransform(new DOMMatrix([k, 0, 0, k, tx, ty]));
            if (pat) return pat;
        }
    }
    return st.color || cols[0] || '#ffffff';
}

/** Lay a text spec out: { items, layout, px, lineH, box, font } in text-block coordinates. */
function layoutSpec(spec, W, H) {
    const st = spec.style;
    const u = Math.min(W, H) / 1080;
    const def = fontDef(st.font);
    const weight = def ? nearestWeight(def, st.weight || 400) : st.weight || 400;
    const px = Math.max(4, (st.size || 84) * u);
    ensureFont(st.font, weight, !!st.italic);
    const font = `${st.italic ? 'italic ' : ''}${weight} ${px}px ${fontStack(st.font)}`;
    const meas = makeCanvas(8, 8).getContext('2d');
    meas.font = font;
    // letter spacing is in em (fractions of the size), as before v1.8
    const ls = (st.letterSpacing || 0) * px;
    setLetterSpacing(meas, ls);
    const memo = new Map();
    const measure = (t) => { let w = memo.get(t); if (w === undefined) { w = meas.measureText(t).width; memo.set(t, w); } return w; };
    const lineH = px * (st.lineHeight || 1.15);
    let paras = parseRich(spec.content ?? st.content ?? '', caseOf(st));
    const path = pathOf(st);
    if (path) paras = [paras.flatMap((ws, i) => (i ? ws.map((w, j) => (j ? w : { ...w, glue: false })) : ws))];   // one run along the path
    const L = layoutText(paras, measure, { maxW: path ? Infinity : (st.maxWidth || 0.86) * W, lineH, align: path ? 'left' : st.align || 'center' });
    // drawing units: whole words keep the font's ligatures and kerning; single glyphs when each moves on its own
    const anim = spec.anim;
    const perGlyph = !!path || (anim && anim.unit === 'char') || (spec.reveal !== undefined && spec.reveal < 1);
    let items;
    if (perGlyph) items = L.glyphs.map((g) => ({ text: g.g, x: g.x, w: g.w, cx: g.x + g.w / 2, cy: g.y, rot: 0, line: g.line, word: g.word, char: g.char, accent: g.accent }));
    else {
        items = [];
        let ci = 0;
        for (const ln of L.lines) for (const wd of ln.words) { items.push({ text: wd.text, x: wd.x, w: wd.w, cx: wd.x + wd.w / 2, cy: ln.y, rot: 0, line: wd.line, word: wd.word, char: ci, accent: wd.accent }); ci += graphemes(wd.text).length; }
    }
    if (path) {
        const total = L.width;
        const scale = u;   // path sizes (radius, amplitude, wavelength) are design pixels
        const P = { ...path, radius: (path.radius || 300) * scale, amp: (path.amp ?? 40) * scale, wavelength: (path.wavelength || 500) * scale };
        const pos = placeOnPath(items.map((it) => it.cx - total / 2), total, P);
        items.forEach((it, i) => { it.cx = pos[i].x; it.cy = pos[i].y; it.rot = pos[i].angle; });
    }
    // block bounds in layout coordinates (rotated glyphs: a circle around their centre)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const it of items) {
        const rx = it.rot ? Math.hypot(it.w, lineH) / 2 : it.w / 2, ry = it.rot ? rx : lineH / 2;
        x0 = Math.min(x0, it.cx - rx); x1 = Math.max(x1, it.cx + rx); y0 = Math.min(y0, it.cy - ry); y1 = Math.max(y1, it.cy + ry);
    }
    if (!items.length) { x0 = 0; y0 = 0; x1 = 1; y1 = lineH; }
    if (!path) { x0 = Math.min(x0, 0); x1 = Math.max(x1, L.width); y0 = 0; y1 = Math.max(y1, L.height); }
    return { items, L, px, lineH, u, font, ls, box: { x0, y0, x1, y1 }, path };
}

export function rasterText(spec, W, H, assets = {}) {
    const st = spec.style;
    const { items, L, px, lineH, u, font, ls, box, path } = layoutSpec(spec, W, H);
    const lines = outlines(st, u);
    const glow = st.glow && st.glow.size > 0 && (st.glow.opacity ?? 1) > 0 ? st.glow.size * u : 0;
    const sh = st.shadow && (st.shadow.opacity ?? 0) > 0 && (st.shadow.blur > 0 || st.shadow.x || st.shadow.y) ? st.shadow : null;
    const shReach = sh ? (sh.blur * 1.2 + Math.max(Math.abs(sh.x || 0), Math.abs(sh.y || 0))) * u : 0;
    const bgOn = st.bg && st.bg.opacity > 0;
    const pad = bgOn ? (st.bg.pad || 0) * u : 0;
    const anim = spec.anim;
    // room for animated units to move and overshoot, the same at every moment so the layer never jumps
    const allow = anim ? px * 1.1 + (/(pop|bounce|blurIn)/.test(anim.type) && anim.unit !== 'char' ? 0.12 * Math.max(...items.map((i) => i.w), 0) : 0) : 0;
    const margin = Math.ceil(lines.reach + glow * 1.6 + shReach + pad + allow + 4);
    const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
    const cw = Math.ceil(bw + 2 * margin), ch = Math.ceil(bh + 2 * margin);
    const ox = margin - box.x0, oy = margin - box.y0;
    const canvas = makeCanvas(cw, ch);
    const out = canvas.getContext('2d');
    // per-unit animation state
    const nUnits = anim ? (anim.unit === 'char' ? L.chars : anim.unit === 'word' ? L.words : L.lines.length) : 0;
    const visibleChars = spec.reveal !== undefined && spec.reveal < 1 ? Math.ceil(L.chars * Math.max(0, spec.reveal)) : Infinity;
    for (const it of items) {
        it.s = { dx: 0, dy: 0, scale: 1, rot: 0, opacity: 1, blur: 0 };
        if (anim) {
            const idx = anim.unit === 'char' ? it.char : anim.unit === 'word' ? it.word : it.line;
            const p = anim.done ? 1 : unitProgress(idx, nUnits, anim.t ?? 0, anim, anim.D);
            it.s = unitState(anim.type, p, anim.t ?? 0, idx, anim);
        }
        if (it.char >= visibleChars) it.s.opacity = 0;
    }
    const setup = (ctx) => { ctx.font = font; setLetterSpacing(ctx, ls); ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.lineJoin = 'round'; ctx.miterLimit = 2; };
    /** Run fn(ctx, item) for each visible item with its transform, opacity and blur applied. */
    const each = (ctx, fn, filter = null) => {
        for (const it of items) {
            if (it.s.opacity <= 0.001 || it.s.scale <= 0.001 || (filter && !filter(it))) continue;
            ctx.save();
            ctx.translate(ox + it.cx + it.s.dx * px, oy + it.cy + it.s.dy * px);
            if (it.rot || it.s.rot) ctx.rotate(it.rot + (it.s.rot * Math.PI) / 180);
            if (it.s.scale !== 1) ctx.scale(it.s.scale, it.s.scale);
            ctx.globalAlpha *= it.s.opacity;
            if (it.s.blur > 0.002 && 'filter' in ctx) ctx.filter = `blur(${(it.s.blur * px).toFixed(2)}px)`;
            fn(ctx, it);
            ctx.restore();
        }
    };
    const drawText = (mode) => (ctx, it) => { if (mode === 'stroke') ctx.strokeText(it.text, -it.w / 2, 0); else ctx.fillText(it.text, -it.w / 2, 0); };

    // 1. background: one block, one box per line, or one per word; pill = fully round ends
    if (bgOn) {
        out.fillStyle = rgba(st.bg.color, st.bg.opacity);
        const radius = (hgt) => (st.bg.pill ? hgt / 2 : (st.bg.radius || 0) * u);
        const mode = path ? 'block' : st.bg.mode || 'block';
        if (mode === 'line') {
            for (const ln of L.lines) { if (!ln.words.length) continue; const hh = lineH + pad * 0.7; roundRect(out, ox + ln.x - pad, oy + ln.y - hh / 2, ln.w + 2 * pad, hh, radius(hh)); out.fill(); }
        } else if (mode === 'word') {
            const words = new Map();
            for (const it of items) { const w = words.get(it.word) || { x0: Infinity, x1: -Infinity, y: it.cy, a: 0, s: it.s }; w.x0 = Math.min(w.x0, it.x); w.x1 = Math.max(w.x1, it.x + it.w); w.a = Math.max(w.a, it.s.opacity); words.set(it.word, w); }
            for (const w of words.values()) {
                if (w.a <= 0.001) continue;
                const hh = lineH * 0.9 + pad * 0.5;
                out.save(); out.globalAlpha = w.a;
                const sc = anim && anim.unit !== 'char' ? w.s.scale : 1, cx = ox + (w.x0 + w.x1) / 2 + (anim && anim.unit !== 'char' ? w.s.dx * px : 0), cy = oy + w.y + (anim && anim.unit !== 'char' ? w.s.dy * px : 0);
                out.translate(cx, cy); out.scale(sc, sc);
                roundRect(out, -(w.x1 - w.x0) / 2 - pad * 0.6, -hh / 2, w.x1 - w.x0 + pad * 1.2, hh, radius(hh)); out.fill();
                out.restore();
            }
        } else {
            const hh = bh + pad;
            roundRect(out, ox + box.x0 - pad, oy + box.y0 - pad / 2, bw + 2 * pad, hh, radius(hh)); out.fill();
        }
    }
    // accent boxes sit behind their words
    const acc = st.accent || { mode: 'color', color: '#facc15' };
    if (acc.mode === 'box' && items.some((i) => i.accent)) {
        out.fillStyle = acc.color || '#facc15';
        each(out, (ctx, it) => { roundRect(ctx, -it.w / 2 - px * 0.12, -lineH * 0.46, it.w + px * 0.24, lineH * 0.92, px * 0.16); ctx.fill(); }, (it) => it.accent);
    }

    // 2. the styled text, painted once
    const T = makeCanvas(cw, ch), tc = T.getContext('2d');
    setup(tc);
    for (const o of lines.outer) {
        tc.strokeStyle = rgba(o.color, o.opacity ?? 1); tc.lineWidth = o.width * u * 2;
        each(tc, drawText('stroke'));
    }
    // fill: glyph silhouettes, then the paint kept only where they are (gradients and images span the block)
    const M = makeCanvas(cw, ch), mc = M.getContext('2d');
    setup(mc);
    mc.fillStyle = '#ffffff';
    each(mc, drawText('fill'));
    const F = makeCanvas(cw, ch), fc = F.getContext('2d');
    fc.drawImage(M, 0, 0);
    fc.globalCompositeOperation = 'source-in';
    fc.fillStyle = textPaint(fc, st, { x0: ox + box.x0, y0: oy + box.y0, x1: ox + box.x1, y1: oy + box.y1 }, assets);
    fc.fillRect(0, 0, cw, ch);
    tc.drawImage(F, 0, 0);
    if (acc.mode === 'color' && items.some((i) => i.accent)) { tc.fillStyle = acc.color || '#facc15'; each(tc, drawText('fill'), (it) => it.accent); }
    if (acc.mode === 'underline') { tc.fillStyle = acc.color || '#facc15'; each(tc, (ctx, it) => ctx.fillRect(-it.w / 2, px * 0.42, it.w, Math.max(2, px * 0.09)), (it) => it.accent); }
    for (const o of lines.inner) {
        const I = makeCanvas(cw, ch), ic = I.getContext('2d');
        setup(ic);
        ic.strokeStyle = rgba(o.color, o.opacity ?? 1); ic.lineWidth = o.width * u * 2;
        each(ic, drawText('stroke'));
        ic.globalCompositeOperation = 'destination-in';
        ic.drawImage(M, 0, 0);
        tc.drawImage(I, 0, 0);
    }

    // 3. glow and shadow are silhouettes of that, drawn off-canvas so only the shadow lands
    const far = cw + ch + 4096;
    if (glow) {
        out.save();
        out.shadowColor = rgba(st.glow.color, st.glow.opacity ?? 1); out.shadowBlur = glow; out.shadowOffsetX = far;
        out.drawImage(T, -far, 0); out.drawImage(T, -far, 0);
        out.restore();
    }
    if (sh) {
        out.save();
        out.shadowColor = rgba(sh.color, sh.opacity); out.shadowBlur = (sh.blur || 0) * u;
        out.shadowOffsetX = far + (sh.x || 0) * u; out.shadowOffsetY = (sh.y || 0) * u;
        out.drawImage(T, -far, 0);
        out.restore();
    }
    out.drawImage(T, 0, 0);
    return { canvas, w: canvas.width, h: canvas.height };
}

/* ---------------- captions ---------------- */

export function rasterCaption(spec, W, H) {
    const st = spec.style;
    const u = Math.min(W, H) / 1080;
    const px = Math.max(4, st.size * u);
    ensureFont(st.font, st.weight, st.italic);
    const meas = makeCanvas(8, 8).getContext('2d');
    const font = `${st.italic ? 'italic ' : ''}${st.weight || 700} ${px}px ${fontStack(st.font)}`;
    meas.font = font;
    const words = (spec.words || []).map((w) => (st.uppercase ? String(w).toUpperCase() : String(w)));
    const space = meas.measureText(' ').width;
    const ww = words.map((w) => meas.measureText(w).width);
    const lines = spec.lines && spec.lines.length ? spec.lines : [words.map((_, i) => i)];
    const lineW = lines.map((ln) => ln.reduce((s, k, j) => s + ww[k] + (j ? space : 0), 0));
    const lh = px * (st.lineHeight || 1.15);
    const hl = st.highlight || { mode: 'none' };
    const scaleMax = hl.mode === 'scale' || (hl.scale && hl.scale > 1) ? hl.scale || 1.12 : 1;
    const stroke = st.stroke && st.stroke.width ? st.stroke.width * u : 0;
    const glow = st.glow && st.glow.size ? st.glow.size * u : 0;
    const bgOn = st.bg && st.bg.opacity > 0;
    const pad = bgOn ? (st.bg.pad || 0) * u : 0;
    const shOn = st.shadow && st.shadow.opacity > 0 && st.shadow.blur > 0;
    const margin = Math.ceil(stroke + glow * 1.5 + pad + px * (scaleMax - 1) + (shOn ? st.shadow.blur * u + 6 * u : 0) + 8 * u + 4);
    const maxLine = Math.max(1, ...lineW);
    const cw = maxLine + 2 * margin, ch = lines.length * lh + 2 * margin;
    const canvas = makeCanvas(cw, ch);
    const ctx = canvas.getContext('2d');
    ctx.font = font;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    const typed = spec.typed ?? words.length;
    if (bgOn) {
        ctx.fillStyle = rgba(st.bg.color, st.bg.opacity);
        const r = (st.bg.radius || 0) * u;
        if (st.bg.mode === 'line') lines.forEach((ln, i) => { roundRect(ctx, (cw - lineW[i]) / 2 - pad, margin + i * lh - pad * 0.3, lineW[i] + 2 * pad, lh + pad * 0.6, r); ctx.fill(); });
        else { roundRect(ctx, (cw - maxLine) / 2 - pad, margin - pad * 0.4, maxLine + 2 * pad, lines.length * lh + pad * 0.8, r); ctx.fill(); }
    }
    const pop = spec.pop ?? 1;
    const popScale = (k) => {
        if (k !== spec.active) return 1;
        const target = hl.mode === 'scale' ? (hl.scale || 1.15) : (st.anim === 'pop' || st.anim === 'bounce' ? (hl.scale || 1.08) : 1);
        const e = pop < 1 ? 1 - Math.pow(1 - pop, 3) : 1;
        const over = st.anim === 'bounce' ? Math.sin(Math.min(1, pop) * Math.PI) * 0.12 : 0;
        return 1 + (target - 1) * e + over;
    };
    const place = [];
    lines.forEach((ln, i) => {
        let x = (cw - lineW[i]) / 2;
        const y = margin + i * lh + lh / 2;
        ln.forEach((k, j) => { if (j) x += space; place.push({ k, x, y, w: ww[k] }); x += ww[k]; });
    });
    // active-word box / underline behind text
    for (const pl of place) {
        if (pl.k !== spec.active || pl.k >= typed) continue;
        const s = popScale(pl.k);
        if (hl.mode === 'box') {
            ctx.fillStyle = hl.color || '#0d9488';
            const bw = pl.w * s + px * 0.36, bh = lh * 0.92 * s;
            roundRect(ctx, pl.x + pl.w / 2 - bw / 2, pl.y - bh / 2, bw, bh, px * 0.18); ctx.fill();
        }
        if (hl.mode === 'underline') {
            ctx.fillStyle = hl.color || '#22d3d1';
            ctx.fillRect(pl.x, pl.y + px * 0.48, pl.w * Math.min(1, pop * 1.4), Math.max(2, px * 0.09));
        }
    }
    const drawWord = (pl, mode) => {
        if (pl.k >= typed) return;
        const s = popScale(pl.k);
        ctx.save();
        ctx.translate(pl.x + pl.w / 2, pl.y);
        ctx.scale(s, s);
        if (mode === 'stroke') ctx.strokeText(words[pl.k], -pl.w / 2, 0); else ctx.fillText(words[pl.k], -pl.w / 2, 0);
        ctx.restore();
    };
    if (glow) { ctx.save(); ctx.shadowColor = st.glow.color; ctx.shadowBlur = glow; ctx.fillStyle = st.glow.color; place.forEach((pl) => drawWord(pl, 'fill')); ctx.restore(); }
    if (shOn) {
        ctx.save(); ctx.shadowColor = rgba(st.shadow.color, st.shadow.opacity); ctx.shadowBlur = st.shadow.blur * u; ctx.shadowOffsetX = (st.shadow.x || 0) * u; ctx.shadowOffsetY = (st.shadow.y || 0) * u;
        ctx.fillStyle = '#000'; place.forEach((pl) => drawWord(pl, 'fill')); ctx.restore();
    }
    if (stroke) { ctx.strokeStyle = st.stroke.color; ctx.lineWidth = stroke * 2; place.forEach((pl) => drawWord(pl, 'stroke')); }
    for (const pl of place) {
        let color = st.color || '#fff';
        if (spec.emphasis && spec.emphasis[pl.k] && st.emphasis && st.emphasis.enabled) color = st.emphasis.color;
        if (pl.k === spec.active && hl.mode === 'color') color = hl.color;
        if (pl.k === spec.active && hl.mode === 'box') color = st.color || '#fff';
        ctx.fillStyle = color;
        drawWord(pl, 'fill');
    }
    return { canvas, w: canvas.width, h: canvas.height };
}

/* ---------------- stickers, shapes, progress, countdown ---------------- */

export function rasterSticker(spec, W, H) {
    const u = Math.min(W, H) / 1080;
    const px = (spec.size || 200) * u;
    const canvas = makeCanvas(px * 1.3, px * 1.3);
    const ctx = canvas.getContext('2d');
    ctx.font = `${px}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.emoji || '✨', canvas.width / 2, canvas.height / 2 + px * 0.06);
    return { canvas, w: canvas.width, h: canvas.height };
}

/** Draw a shape's outline path at (0,0)-(w,h). Returns whether the path can be filled (open lines cannot). */
function shapePath(ctx, s, w, h, u, lw) {
    ctx.beginPath();
    switch (s.type) {
        case 'arrow': case 'line': {
            const head = s.type === 'arrow' ? Math.min(h * 0.9, w * 0.35, Math.max(lw * 3, 24 * u)) : 0;
            const both = s.type === 'arrow' && s.head === 'both';
            ctx.moveTo(both ? lw : 0, h / 2); ctx.lineTo(head ? w - lw : w, h / 2);
            if (head) {
                ctx.moveTo(w - head, h / 2 - head * 0.6); ctx.lineTo(w - lw, h / 2); ctx.lineTo(w - head, h / 2 + head * 0.6);
                if (both) { ctx.moveTo(head, h / 2 - head * 0.6); ctx.lineTo(lw, h / 2); ctx.lineTo(head, h / 2 + head * 0.6); }
            }
            return false;
        }
        case 'check': ctx.moveTo(w * 0.08, h * 0.55); ctx.lineTo(w * 0.38, h * 0.88); ctx.lineTo(w * 0.94, h * 0.1); return false;
        case 'circle': ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); return true;
        case 'rect': roundRect(ctx, 0, 0, w, h, (s.radius || 0) * u); return true;
        case 'highlight': roundRect(ctx, 0, h * 0.2, w, h * 0.6, h * 0.08); return true;
        case 'polygon': {
            const n = Math.max(3, Math.min(12, Math.round(s.sides || 6)));
            for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; ctx.lineTo(w / 2 + (w / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a)); }
            ctx.closePath(); return true;
        }
        case 'star': {
            const n = Math.max(3, Math.min(16, Math.round(s.points || 5))), k = Math.max(0.1, Math.min(0.95, s.inner ?? 0.45));
            for (let i = 0; i < 2 * n; i++) { const a = -Math.PI / 2 + (i * Math.PI) / n, rr = i % 2 ? k : 1; ctx.lineTo(w / 2 + (w / 2) * rr * Math.cos(a), h / 2 + (h / 2) * rr * Math.sin(a)); }
            ctx.closePath(); return true;
        }
        case 'heart': {
            const x = w / 2, k = Math.min(w, h);
            ctx.moveTo(x, h * 0.3);
            ctx.bezierCurveTo(x, h * 0.05, x - k * 0.5, h * 0.05, x - k * 0.5, h * 0.35);
            ctx.bezierCurveTo(x - k * 0.5, h * 0.62, x, h * 0.8, x, h * 0.98);
            ctx.bezierCurveTo(x, h * 0.8, x + k * 0.5, h * 0.62, x + k * 0.5, h * 0.35);
            ctx.bezierCurveTo(x + k * 0.5, h * 0.05, x, h * 0.05, x, h * 0.3);
            ctx.closePath(); return true;
        }
        case 'bubble': {
            // one outline (box + tail), so fill and stroke have no seam
            const bh = h * 0.78, r = Math.min(Math.min(w, bh) / 2, (s.radius ?? 40) * u);
            const tx = s.tail === 'right' ? 0.72 : s.tail === 'center' ? 0.44 : 0.16, tw = Math.min(w * 0.16, 90 * u);
            const t0 = w * tx, t1 = t0 + tw, tip = s.tail === 'right' ? t1 + tw * 0.2 : s.tail === 'center' ? t0 + tw / 2 : t0 - tw * 0.2;
            ctx.moveTo(r, 0); ctx.arcTo(w, 0, w, bh, r); ctx.arcTo(w, bh, 0, bh, r);
            ctx.lineTo(t1, bh); ctx.lineTo(tip, h); ctx.lineTo(t0, bh);
            ctx.arcTo(0, bh, 0, 0, r); ctx.arcTo(0, 0, w, 0, r);
            ctx.closePath(); return true;
        }
        default: ctx.rect(0, 0, w, h); return true;
    }
}

export function rasterShape(spec, W, H, assets = {}) {
    const s = spec.shape;
    const u = Math.min(W, H) / 1080;
    const w = (s.w || 300) * u, h = (s.h || 200) * u, lw = (s.width ?? 8) * u;
    const sh = s.shadow && (s.shadow.opacity ?? 0) > 0 ? s.shadow : null;
    const shReach = sh ? ((sh.blur || 0) * 1.2 + Math.max(Math.abs(sh.x || 0), Math.abs(sh.y || 0))) * u : 0;
    const m = Math.ceil(lw * 2 + 6 + shReach);
    const canvas = makeCanvas(w + 2 * m, h + 2 * m);
    const T = makeCanvas(w + 2 * m, h + 2 * m), ctx = T.getContext('2d');
    ctx.translate(m, m);
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (s.dash > 0 && ctx.setLineDash) ctx.setLineDash([s.dash * u, (s.dash * 0.8 + s.width) * u]);
    const closed = shapePath(ctx, s, w, h, u, lw);
    const fillA = s.type === 'highlight' ? Math.max(0.35, s.fillOpacity || 0.45) : s.fillOpacity ?? 0;
    if (closed && fillA > 0) {
        const img = s.fillImage && assets.image ? assets.image(s.fillImage) : null;
        if (img && img.width) {
            const pat = ctx.createPattern(img, 'repeat'), k = Math.max(w / img.width, h / img.height);
            if (pat.setTransform && typeof DOMMatrix !== 'undefined') pat.setTransform(new DOMMatrix([k, 0, 0, k, (w - img.width * k) / 2, (h - img.height * k) / 2]));
            ctx.fillStyle = pat; ctx.globalAlpha = fillA;
        } else if (s.fill2 && s.fill2 !== s.fill) {
            const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, s.fill || '#22d3d1'); g.addColorStop(1, s.fill2);
            ctx.fillStyle = g; ctx.globalAlpha = fillA;
        } else ctx.fillStyle = rgba(s.fill || (s.type === 'highlight' ? '#facc15' : '#22d3d1'), fillA);
        ctx.fill();
        ctx.globalAlpha = 1;
    }
    if (lw > 0 && s.type !== 'highlight') { ctx.strokeStyle = s.stroke || '#fff'; ctx.stroke(); }
    const out = canvas.getContext('2d');
    if (sh) {
        const far = canvas.width + canvas.height + 4096;
        out.save();
        out.shadowColor = rgba(sh.color || '#000000', sh.opacity); out.shadowBlur = (sh.blur || 0) * u;
        out.shadowOffsetX = far + (sh.x || 0) * u; out.shadowOffsetY = (sh.y || 0) * u;
        out.drawImage(T, -far, 0);
        out.restore();
    }
    out.drawImage(T, 0, 0);
    return { canvas, w: canvas.width, h: canvas.height };
}

export function rasterProgress(spec, W, H) {
    const s = spec.style;
    const u = Math.min(W, H) / 1080;
    const bh = Math.max(2, (s.height || 12) * u);
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext('2d');
    const y = s.position === 'top' ? bh * 1.5 : H - bh * 2.5;
    const x0 = W * 0.04, x1 = W * 0.96, r = (s.radius || 0) * u;
    ctx.fillStyle = rgba(s.track || '#ffffff', s.trackOpacity ?? 0.25);
    roundRect(ctx, x0, y, x1 - x0, bh, r); ctx.fill();
    ctx.fillStyle = s.color || '#22d3d1';
    const fw = (x1 - x0) * spec.fraction;
    if (fw > 0.5) { roundRect(ctx, x0, y, Math.max(bh, fw), bh, r); ctx.fill(); }
    return { canvas, w: W, h: H };
}

export function rasterCountdown(spec, W, H) {
    const s = spec.style;
    const u = Math.min(W, H) / 1080;
    const px = (s.size || 220) * u;
    ensureFont('Inter', 900);
    const canvas = makeCanvas(px * 1.6, px * 1.6);
    const ctx = canvas.getContext('2d');
    const c = canvas.width / 2;
    ctx.strokeStyle = rgba(s.color || '#fff', 0.85);
    ctx.lineWidth = px * 0.06;
    ctx.beginPath(); ctx.arc(c, c, px * 0.68, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = s.color || '#fff';
    ctx.font = `900 ${px * (spec.value.length > 2 ? 0.5 : 0.75)}px ${fontStack('Inter')}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(spec.value, c, c + px * 0.04);
    return { canvas, w: canvas.width, h: canvas.height };
}

export function rasterize(spec, W, H, assets = {}) {
    switch (spec.type) {
        case 'text': return rasterText(spec, W, H, assets);
        case 'caption': return rasterCaption(spec, W, H);
        case 'sticker': return rasterSticker(spec, W, H);
        case 'shape': return rasterShape(spec, W, H, assets);
        case 'progress': return rasterProgress(spec, W, H);
        case 'countdown': return rasterCountdown(spec, W, H);
        default: return null;
    }
}

/** Media a raster paints with (an image-filled title or shape): its id, if the image is loaded yet. */
export function rasterMedia(spec) {
    const f = spec.style && spec.style.fill, sf = spec.shape && spec.shape.fillImage;
    return (f && f.type === 'image' && f.mediaId) || sf || null;
}

export const rasterKey = (spec, W, H, ready = '') => `${W}x${H}|${fontEpoch}|${ready}|${JSON.stringify(spec)}`;
