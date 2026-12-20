/* ============================================================
   Cutline — Canvas 2D rasters for text, captions, stickers, shapes,
   progress bars and countdowns. Drawn at OUTPUT resolution (design
   pixels x min(W,H)/1080) so text is sharp in a 4K export and cheap
   in a half-size preview. Each raster is cached by a key of what it
   shows; the compositor uploads it once per key.
   ============================================================ */

import { FONTS } from '../engine/catalog.js';

let fontEpoch = 0;
const requested = new Set();
const listeners = new Set();
export const onFontsChanged = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const currentFontEpoch = () => fontEpoch;

/** Make sure a web font is requested; returns true if it is ready. */
export function ensureFont(family, weight = 400, italic = false) {
    if (typeof document === 'undefined') return true;
    const spec = `${italic ? 'italic ' : ''}${weight} 32px "${family}"`;
    try { if (document.fonts.check(spec)) return true; } catch { return true; }
    const key = `${family}|${weight}|${italic}`;
    if (requested.has(key)) return false;
    requested.add(key);
    const def = FONTS.find((f) => f.name === family);
    if (def && def.web && !document.querySelector(`link[data-font="${def.name}"]`)) {
        const l = document.createElement('link');
        l.rel = 'stylesheet';
        l.href = `https://fonts.googleapis.com/css2?family=${def.web}&display=swap`;
        l.dataset.font = def.name;
        document.head.appendChild(l);
    }
    document.fonts.load(spec).then(() => { fontEpoch++; listeners.forEach((fn) => fn()); }).catch(() => {});
    return false;
}

const fontStack = (family) => {
    const def = FONTS.find((f) => f.name === family);
    if (def && def.system) return def.system;
    return `"${family}", "Inter", system-ui, -apple-system, "Segoe UI", sans-serif`;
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

/* ---------------- text ---------------- */

export function rasterText(spec, W, H) {
    const st = spec.style;
    const u = Math.min(W, H) / 1080;
    const px = Math.max(4, st.size * u);
    ensureFont(st.font, st.weight, st.italic);
    let content = String(spec.content ?? st.content ?? '');
    if (st.uppercase) content = content.toUpperCase();
    const meas = makeCanvas(8, 8).getContext('2d');
    const font = `${st.italic ? 'italic ' : ''}${st.weight || 400} ${px}px ${fontStack(st.font)}`;
    meas.font = font;
    setLetterSpacing(meas, (st.letterSpacing || 0) * u);
    const maxW = (st.maxWidth || 0.86) * W;
    let lines = wrap(meas, content, maxW);
    // typewriter: reveal characters progressively
    if (spec.reveal !== undefined && spec.reveal < 1) {
        const total = lines.reduce((s, l) => s + l.length, 0);
        let left = Math.ceil(total * Math.max(0, spec.reveal));
        lines = lines.map((l) => { const take = Math.max(0, Math.min(l.length, left)); left -= take; return l.slice(0, take); });
    }
    const lh = px * (st.lineHeight || 1.15);
    const widths = lines.map((l) => meas.measureText(l).width);
    const fullWidths = wrap(meas, content, maxW).map((l) => meas.measureText(l).width);
    const textW = Math.max(1, ...fullWidths);
    const stroke = (st.stroke && st.stroke.width) ? st.stroke.width * u : 0;
    const glow = (st.glow && st.glow.size) ? st.glow.size * u : 0;
    const sh = st.shadow && st.shadow.blur + Math.abs(st.shadow.x || 0) + Math.abs(st.shadow.y || 0) > 0 && st.shadow.opacity > 0 ? (st.shadow.blur + Math.max(Math.abs(st.shadow.x), Math.abs(st.shadow.y))) * u : 0;
    const bgOn = st.bg && st.bg.opacity > 0;
    const pad = bgOn ? (st.bg.pad || 0) * u : 0;
    const margin = Math.ceil(stroke + glow * 1.5 + sh + pad + 4);
    const nLines = Math.max(1, wrap(meas, content, maxW).length);
    const curve = st.curve || 0;
    let cw = textW + 2 * margin, ch = nLines * lh + 2 * margin;
    if (curve) { const r = textW / (Math.abs(curve) * Math.PI); ch = Math.max(ch, r * (1 - Math.cos(Math.abs(curve) * Math.PI / 2)) + lh + 2 * margin); cw = Math.max(cw, textW + 2 * margin); }
    const canvas = makeCanvas(cw, ch);
    const ctx = canvas.getContext('2d');
    ctx.font = font;
    setLetterSpacing(ctx, (st.letterSpacing || 0) * u);
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    const align = st.align || 'center';
    const xFor = (w) => (align === 'left' ? margin : align === 'right' ? cw - margin - w : (cw - w) / 2);
    const top = curve ? margin : margin;
    if (bgOn) {
        ctx.fillStyle = rgba(st.bg.color, st.bg.opacity);
        const r = (st.bg.radius || 0) * u;
        if (st.bg.mode === 'line') {
            lines.forEach((l, i) => { if (!l) return; const w = widths[i]; roundRect(ctx, xFor(w) - pad, top + i * lh - pad * 0.35, w + 2 * pad, lh + pad * 0.7, r); ctx.fill(); });
        } else {
            roundRect(ctx, xFor(textW) - pad, top - pad * 0.5, textW + 2 * pad, nLines * lh + pad, r); ctx.fill();
        }
    }
    const drawAll = (mode) => {
        if (curve && lines.length) {
            drawCurved(ctx, lines[0], cw / 2, top, textW, curve, lh, mode);
            return;
        }
        lines.forEach((l, i) => {
            if (!l) return;
            const x = xFor(widths[i]), y = top + i * lh + lh / 2;
            if (mode === 'stroke') ctx.strokeText(l, x, y); else ctx.fillText(l, x, y);
        });
    };
    ctx.textAlign = 'left';
    const fill = fillStyleFor(ctx, st, 0, 0, cw, ch);
    if (glow) {
        ctx.save(); ctx.shadowColor = st.glow.color; ctx.shadowBlur = glow; ctx.fillStyle = st.glow.color;
        drawAll('fill'); drawAll('fill'); ctx.restore();
    }
    if (sh) {
        ctx.save(); ctx.shadowColor = rgba(st.shadow.color, st.shadow.opacity); ctx.shadowBlur = st.shadow.blur * u;
        ctx.shadowOffsetX = (st.shadow.x || 0) * u; ctx.shadowOffsetY = (st.shadow.y || 0) * u;
        ctx.fillStyle = stroke ? st.stroke.color : fill;
        if (stroke) { ctx.strokeStyle = st.stroke.color; ctx.lineWidth = stroke * 2; drawAll('stroke'); } else drawAll('fill');
        ctx.restore();
    }
    if (stroke) { ctx.strokeStyle = st.stroke.color; ctx.lineWidth = stroke * 2; drawAll('stroke'); }
    ctx.fillStyle = fill;
    drawAll('fill');
    return { canvas, w: canvas.width, h: canvas.height };
}

function drawCurved(ctx, text, cx, top, textW, curve, lh, mode) {
    const total = Math.abs(curve) * Math.PI;
    const r = textW / total;
    const up = curve > 0;
    const cy = up ? top + r + lh / 2 : top - r + lh / 2 + r * (1 - Math.cos(total / 2)) ;
    let a = -total / 2;
    for (const ch of text) {
        const w = ctx.measureText(ch).width;
        const da = w / r;
        const mid = a + da / 2;
        ctx.save();
        if (up) { ctx.translate(cx + r * Math.sin(mid), cy - r * Math.cos(mid)); ctx.rotate(mid); }
        else { ctx.translate(cx + r * Math.sin(mid), cy + r * Math.cos(mid) - r * (1 - Math.cos(total / 2)) * 0); ctx.rotate(-mid); }
        if (mode === 'stroke') ctx.strokeText(ch, -w / 2, 0); else ctx.fillText(ch, -w / 2, 0);
        ctx.restore();
        a += da;
    }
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

export function rasterShape(spec, W, H) {
    const s = spec.shape;
    const u = Math.min(W, H) / 1080;
    const w = (s.w || 300) * u, h = (s.h || 200) * u, lw = (s.width || 8) * u;
    const m = lw * 2 + 6;
    const canvas = makeCanvas(w + 2 * m, h + 2 * m);
    const ctx = canvas.getContext('2d');
    ctx.translate(m, m);
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = s.stroke || '#fff';
    ctx.fillStyle = rgba(s.fill || '#22d3d1', s.fillOpacity ?? 0);
    const fillStroke = () => { if ((s.fillOpacity ?? 0) > 0) ctx.fill(); if (lw > 0) ctx.stroke(); };
    ctx.beginPath();
    switch (s.type) {
        case 'arrow': {
            const head = Math.min(h * 0.9, w * 0.35);
            ctx.moveTo(0, h / 2); ctx.lineTo(w - lw, h / 2);
            ctx.moveTo(w - head, h / 2 - head * 0.6); ctx.lineTo(w - lw, h / 2); ctx.lineTo(w - head, h / 2 + head * 0.6);
            ctx.stroke();
            break;
        }
        case 'circle': ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); fillStroke(); break;
        case 'rect': roundRect(ctx, 0, 0, w, h, (s.radius || 0) * u); fillStroke(); break;
        case 'highlight': ctx.fillStyle = rgba(s.fill || '#facc15', Math.max(0.35, s.fillOpacity || 0.45)); roundRect(ctx, 0, h * 0.2, w, h * 0.6, h * 0.08); ctx.fill(); break;
        case 'line': ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke(); break;
        case 'star': {
            const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2, r = R * 0.45;
            for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r : R; ctx.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a)); }
            ctx.closePath(); fillStroke(); break;
        }
        case 'heart': {
            const x = w / 2, k = Math.min(w, h);
            ctx.moveTo(x, h * 0.3);
            ctx.bezierCurveTo(x, h * 0.05, x - k * 0.5, h * 0.05, x - k * 0.5, h * 0.35);
            ctx.bezierCurveTo(x - k * 0.5, h * 0.62, x, h * 0.8, x, h * 0.98);
            ctx.bezierCurveTo(x, h * 0.8, x + k * 0.5, h * 0.62, x + k * 0.5, h * 0.35);
            ctx.bezierCurveTo(x + k * 0.5, h * 0.05, x, h * 0.05, x, h * 0.3);
            fillStroke(); break;
        }
        case 'bubble': {
            const r = Math.min(w, h) * 0.18, bh = h * 0.78;
            roundRect(ctx, 0, 0, w, bh, r);
            ctx.moveTo(w * 0.22, bh - 1); ctx.lineTo(w * 0.16, h); ctx.lineTo(w * 0.38, bh - 1);
            fillStroke(); break;
        }
        case 'check': ctx.moveTo(w * 0.08, h * 0.55); ctx.lineTo(w * 0.38, h * 0.88); ctx.lineTo(w * 0.94, h * 0.1); ctx.stroke(); break;
        default: roundRect(ctx, 0, 0, w, h, 0); fillStroke();
    }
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

export function rasterize(spec, W, H) {
    switch (spec.type) {
        case 'text': return rasterText(spec, W, H);
        case 'caption': return rasterCaption(spec, W, H);
        case 'sticker': return rasterSticker(spec, W, H);
        case 'shape': return rasterShape(spec, W, H);
        case 'progress': return rasterProgress(spec, W, H);
        case 'countdown': return rasterCountdown(spec, W, H);
        default: return null;
    }
}

export const rasterKey = (spec, W, H) => `${W}x${H}|${fontEpoch}|${JSON.stringify(spec)}`;
