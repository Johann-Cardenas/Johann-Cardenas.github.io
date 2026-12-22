/* ============================================================
   Cutline — the frame plan.

   planFrame(project, T) answers "what is on screen at time T" as a
   list of draw operations, bottom to top, with every keyframe,
   modulation, animation, transition window, tracked attachment and
   caption page already resolved to plain numbers. The WebGL
   compositor executes the list and decides nothing itself, which is
   why the preview and the export cannot disagree, and why all of the
   timing logic is tested here in Node.
   ============================================================ */

import { renderOrder, projectDuration } from './project.js';
import { evalParam, animState, easeFn } from './keyframes.js';
import { sourceTime, speedAt, blendFrames } from './time.js';
import { EFFECTS, LOOKS } from './catalog.js';
import { timelineWords, paginate, isFiller, censor, isEmphasis, emojiFor } from './captions.js';
import { fitSize, layerH, applyH } from './geometry.js';
import { clamp, lastLE } from './util.js';
import { animatorFrame, textCase } from './textlayout.js';

const GRADE_KEYS = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'saturation', 'vibrance', 'temperature', 'tint', 'sharpness', 'vignette', 'grain', 'fade'];
const TRANSFORM_KEYS = ['x', 'y', 'scale', 'rotation', 'rotX', 'rotY', 'perspective', 'opacity', 'lens'];
const BEAT_FX = new Set(['beatZoom', 'beatFlash', 'beatShake', 'beatColor']);

export const DIRS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/** Active clips of a track at T (start <= T < end). */
function activeOn(p, trackId, T) {
    return p.clips.filter((c) => c.trackId === trackId && T >= c.start - 1e-9 && T < c.start + c.duration - 1e-9);
}

/** Time since the last beat at or before T (Infinity if none). */
export function sinceBeat(beats, T) {
    const i = lastLE(beats || [], T + 1e-9);
    return i < 0 ? Infinity : T - beats[i];
}

/** Grade with keyframes and the look merged in. */
export function resolveGrade(c, tau, ctx) {
    const g = c.grade;
    if (!g) return null;
    const out = { ...g, wheels: { lift: [...g.wheels.lift], gamma: [...g.wheels.gamma], gain: [...g.wheels.gain], offset: [...g.wheels.offset] }, hsl: g.hsl.map((b) => ({ ...b })) };
    for (const k of GRADE_KEYS) out[k] = evalParam(c, `grade.${k}`, tau, ctx) ?? 0;
    const look = g.look && LOOKS[g.look.id];
    if (look) {
        const k = g.look.intensity ?? 1;
        for (const [key, v] of Object.entries(look.grade)) {
            if (key === 'wheels') for (const [w, arr] of Object.entries(v)) out.wheels[w] = out.wheels[w].map((x, i) => x + arr[i] * k);
            else out[key] = (out[key] || 0) + v * k;
        }
    }
    out.active = GRADE_KEYS.some((k) => Math.abs(out[k]) > 1e-6) || !!out.lut ||
        Object.values(out.wheels).some((a) => a.some((x) => Math.abs(x) > 1e-6)) ||
        out.hsl.some((b) => b.h || b.s || b.l) ||
        Object.values(out.curves).some((pts) => pts.length !== 2 || pts[0][0] !== 0 || pts[0][1] !== 0 || pts[1][0] !== 1 || pts[1][1] !== 1);
    return out;
}

/** Effects resolved to packed values in catalog parameter order. */
export function resolveEffects(c, tau, T, ctx) {
    const out = [];
    (c.effects || []).forEach((e, i) => {
        const def = EFFECTS[e.id];
        if (!def || e.enabled === false) return;
        const names = Object.keys(def.params);
        const v = names.map((n) => {
            const x = evalParam(c, `effects.${i}.params.${n}`, tau, ctx);
            return x ?? def.params[n].def;
        });
        while (v.length < 7) v.push(0);
        let dyn = 0;
        if (BEAT_FX.has(e.id)) dyn = Math.min(60, sinceBeat(ctx.beats, T));
        if (e.id === 'audioGlow' && ctx.env) dyn = ctx.env(T, ['level', 'bass', 'mid', 'high'][Math.round(v[1]) || 0]) || 0;
        out.push({ id: e.id, pass: def.pass, v, dyn });
    });
    return out;
}

/** Interpolate a tracked path [{s, x, y}] (source seconds, uv) at s. */
export function pathAt(points, s) {
    if (!points || !points.length) return null;
    if (s <= points[0].s) return [points[0].x, points[0].y];
    const last = points[points.length - 1];
    if (s >= last.s) return [last.x, last.y];
    const i = lastLE(points.map((q) => q.s), s);
    const a = points[i], b = points[i + 1];
    const f = (s - a.s) / (b.s - a.s || 1);
    return [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f];
}

function mediaSize(p, c) {
    const m = c.mediaId && p.media[c.mediaId];
    return m && m.width ? [m.width, m.height] : [1080, 1920];
}

/** Resolve one clip into a layer. */
export function resolveLayer(p, c, T, ctx, W, H) {
    const tau = T - c.start;
    const a = animState(c, tau);
    const t = c.transform || {};
    const tr = { cell: t.cell || null, flipH: !!t.flipH, flipV: !!t.flipV, fit: t.fit || 'cover' };
    for (const k of TRANSFORM_KEYS) tr[k] = evalParam(c, `transform.${k}`, tau, ctx) ?? (k === 'scale' || k === 'opacity' ? 1 : 0);
    tr.crop = {};
    for (const k of ['l', 't', 'r', 'b']) tr.crop[k] = clamp(evalParam(c, `transform.crop.${k}`, tau, ctx) ?? 0, 0, 0.95);
    tr.x += a.dx; tr.y += a.dy; tr.scale *= a.scale; tr.rotation += a.rot; tr.rotX += a.rx || 0; tr.rotY += a.ry || 0;
    const L = {
        clipId: c.id, kind: c.kind, tau, transform: tr, opacity: clamp(tr.opacity * a.opacity, 0, 1),
        blend: c.blend || 'normal', animBlur: a.blur, reveal: a.reveal, wipe: a.wipe,
        grade: resolveGrade(c, tau, ctx), effects: resolveEffects(c, tau, T, ctx),
        key: c.key && c.key.type !== 'none' ? { ...c.key } : null,
        mask: null, segment: c.segment && c.segment.enabled ? { ...c.segment } : null,
        stab: null, source: null, raster: null, size: null
    };
    // shake / beat zoom / beat shake are transform-level: fold them in here
    for (const e of L.effects) {
        if (e.id === 'beatZoom') { const k = e.v[0] * Math.exp(-e.dyn / Math.max(0.03, e.v[1] * 0.6)); tr.scale *= 1 + 0.18 * k; }
        if (e.id === 'beatShake') { const k = e.v[0] * Math.exp(-e.dyn / Math.max(0.03, e.v[1] * 0.6)); tr.x += 0.02 * k * Math.sin(T * 91.7); tr.y += 0.02 * k * Math.cos(T * 77.3); tr.rotation += 2.5 * k * Math.sin(T * 53.1); }
        if (e.id === 'shake') { const sp = 4 + 20 * e.v[1]; tr.x += 0.012 * e.v[0] * (Math.sin(T * sp * 1.3) + 0.5 * Math.sin(T * sp * 2.9)); tr.y += 0.012 * e.v[0] * (Math.cos(T * sp * 1.1) + 0.5 * Math.sin(T * sp * 3.7)); tr.rotation += 1.2 * e.v[0] * Math.sin(T * sp * 0.7); }
    }
    if (c.mask && c.mask.type !== 'none') {
        const m = { ...c.mask };
        for (const k of ['x', 'y', 'w', 'h', 'rotation', 'feather']) m[k] = evalParam(c, `mask.${k}`, tau, ctx) ?? m[k];
        L.mask = m;
    }
    const media = c.mediaId && p.media[c.mediaId];
    if (c.kind === 'video' || c.kind === 'image' || c.kind === 'gif' || (c.kind === 'sticker' && c.sticker.mediaId)) {
        const mid = c.kind === 'sticker' ? c.sticker.mediaId : c.mediaId;
        const mm = p.media[mid];
        let s = c.kind === 'video' ? sourceTime(c, tau) : tau;
        if (mm && mm.duration) s = clamp(s, 0, Math.max(0, mm.duration - 1e-3));
        L.source = { kind: mm ? mm.kind : c.kind, mediaId: mid, time: s };
        // smooth slow motion: the two source frames around s and the weight of the second (D45)
        if (c.kind === 'video' && c.smooth === 'blend') {
            const b = blendFrames(s, (mm && mm.fps) || 30, speedAt(c, tau), mm && mm.duration);
            if (b) L.source.blend = b;
        }
        L.size = mm && mm.width ? [mm.width, mm.height] : [1080, 1920];
        if (c.kind === 'sticker') {
            const k = (c.sticker.size || 200) / Math.max(L.size[0], L.size[1]);
            L.size = [L.size[0] * k * unit(W, H), L.size[1] * k * unit(W, H)];
            tr.fit = 'none';
        }
        if (c.stab && c.stab.corr && media) {
            const i = clamp(Math.round((s - (c.stab.s0 || 0)) * (c.stab.rate || 10)), 0, c.stab.corr.length - 1);
            const k = c.stab.strength ?? 1;
            L.stab = { shift: [c.stab.corr[i][0] * k, c.stab.corr[i][1] * k], zoom: 1 + ((c.stab.zoom || 1) - 1) * k };
        }
        if (L.mask && c.mask.follow && c.mask.follow.points) {
            const q = pathAt(c.mask.follow.points, s);
            if (q) { L.mask.x = q[0] - 0.5 + (c.mask.follow.dx || 0); L.mask.y = q[1] - 0.5 + (c.mask.follow.dy || 0); }
        }
    } else if (c.kind === 'color') {
        L.source = { kind: 'color', color: c.fill || '#000000' };
        L.size = [W, H];
        tr.fit = 'cover';
    } else {
        L.raster = rasterSpec(p, c, tau, T, ctx, a);
        tr.fit = 'none';
    }
    if (c.follow && c.follow.points) applyFollow(p, c, L, T, W, H);
    return L;
}

export const unit = (W, H) => Math.min(W, H) / 1080;

/** Attach a layer to a tracked point on another clip: the point is
    stored in that clip's source uv, so it survives trims and speed changes. */
function applyFollow(p, c, L, T, W, H) {
    const target = p.clips.find((x) => x.id === c.follow.clipId);
    if (!target || T < target.start || T >= target.start + target.duration) return;
    const s = target.kind === 'video' ? sourceTime(target, T - target.start) : T - target.start;
    const q = pathAt(c.follow.points, s);
    if (!q) return;
    const tt = target.transform;
    const crop = tt.crop || { l: 0, t: 0, r: 0, b: 0 };
    const size = fitSize(...mediaSize(p, target), crop, tt.fit, W, H, tt.cell);
    const Hm = layerH(tt, size, W, H);
    // uv in source -> uv in the cropped layer
    let u = (q[0] - crop.l) / (1 - crop.l - crop.r), v = (q[1] - crop.t) / (1 - crop.t - crop.b);
    if (tt.flipH) u = 1 - u;
    if (tt.flipV) v = 1 - v;
    const [X, Y] = applyH(Hm, u, v);
    L.transform.x += X / W - 0.5 - (L.transform.cell ? (L.transform.cell.x + L.transform.cell.w / 2 - 0.5) : 0) + (c.follow.dx || 0) - (c.follow.baseX || 0);
    L.transform.y += Y / H - 0.5 - (L.transform.cell ? (L.transform.cell.y + L.transform.cell.h / 2 - 0.5) : 0) + (c.follow.dy || 0) - (c.follow.baseY || 0);
}

/* ---------------- rasters (text, captions, stickers, shapes) ---------------- */

function rasterSpec(p, c, tau, T, ctx, a) {
    switch (c.kind) {
        case 'text': {
            const st = c.text;
            // per-letter / word / line animator (D47): its moment, or done once every unit has arrived
            const anim = animatorFrame(st.animator, st.content, tau, c.duration, textCase(st));
            return { type: 'text', style: st, content: st.content, reveal: a.reveal, wipe: a.wipe, anim };
        }
        case 'caption': return captionClipSpec(c, tau);
        case 'sticker': return { type: 'sticker', emoji: c.sticker.emoji, size: c.sticker.size };
        case 'shape': return { type: 'shape', shape: c.shape, reveal: a.reveal };
        case 'progress': {
            const D = ctx.duration ?? projectDuration(p);
            return { type: 'progress', style: c.progress, fraction: clamp(D > 0 ? T / D : 0, 0, 1) };
        }
        case 'countdown': {
            const from = c.countdown.from || 3;
            const left = c.duration - tau;
            const value = c.countdown.format === 'clock'
                ? `${Math.floor(Math.ceil(left) / 60)}:${String(Math.ceil(left) % 60).padStart(2, '0')}`
                : String(Math.max(1, Math.ceil(from * (left / c.duration))));
            return { type: 'countdown', style: c.countdown, value };
        }
        default: return null;
    }
}

function captionClipSpec(c, tau) {
    const words = (c.words || []).map((w) => ({ w: w.w, t0: w.s, t1: w.e }));
    const style = c.text;
    const lines = layoutWords(words.map((w) => w.w), style.maxChars || 24);
    const active = words.length && words.some((w) => w.t1 > w.t0) ? lastLE(words.map((w) => w.t0), tau) : -1;
    return { type: 'caption', style, lines, active, pop: active >= 0 ? clamp((tau - words[active].t0) / 0.16, 0, 1) : 1, emphasis: words.map((w) => isEmphasis(w.w)) };
}

/** Greedy line layout: returns [[wordIndex...], ...] */
export function layoutWords(words, maxChars) {
    const lines = [[]];
    let len = 0;
    words.forEach((w, i) => {
        const add = (len ? 1 : 0) + w.length;
        if (len && len + add > maxChars) { lines.push([]); len = 0; }
        lines[lines.length - 1].push(i);
        len += (len ? 1 : 0) + w.length;
    });
    return lines.filter((l) => l.length);
}

/** Caption pages for the whole timeline (cache by project revision). */
export function captionPagesFor(p) {
    if (!p.captions || !p.captions.enabled) return [];
    const st = p.captions.style;
    const off = p.captions.offset || 0;
    let words = timelineWords(p).map((w) => ({ ...w, t0: w.t0 + off, t1: w.t1 + off }));
    if (st.filterFillers) words = words.filter((w) => !isFiller(w.w));
    words = words.map((w) => {
        let text = st.censor ? censor(w.w) : w.w;
        if (st.emoji) { const e = emojiFor(w.w); if (e) text = `${text} ${e}`; }
        return { ...w, w: text, emph: !!(st.emphasis && st.emphasis.enabled && isEmphasis(w.w)) };
    });
    return paginate(words, { maxChars: st.maxChars, maxLines: st.maxLines, maxWords: st.maxWords });
}

function captionLayer(p, pages, T, W, H) {
    if (!pages.length) return null;
    const i = lastLE(pages.map((pg) => pg.t0), T);
    if (i < 0) return null;
    const pg = pages[i];
    if (T >= pg.t1) return null;
    const st = p.captions.style;
    const words = pg.words.map((w) => w.w);
    const active = lastLE(pg.words.map((w) => w.t0), T);
    const lines = layoutWords(words, st.maxChars || 18);
    const pageIn = clamp((T - pg.t0) / 0.14, 0, 1);
    return {
        clipId: '__captions', kind: 'caption', tau: T - pg.t0,
        transform: { x: 0, y: st.position ?? 0.28, scale: st.anim === 'pop' ? 0.92 + 0.08 * easeFn('back')(pageIn) : 1, rotation: 0, rotX: 0, rotY: 0, perspective: 0.6, opacity: 1, lens: 0, crop: { l: 0, t: 0, r: 0, b: 0 }, fit: 'none', cell: null, flipH: false, flipV: false },
        opacity: st.anim === 'none' ? 1 : clamp(pageIn * 2, 0, 1), blend: 'normal', animBlur: 0, reveal: 1, wipe: 1,
        grade: null, effects: [], key: null, mask: null, segment: null, stab: null, source: null, size: null,
        raster: {
            type: 'caption', style: st, lines: lines.map((ln) => ln.map((k) => k)), words, active,
            pop: active >= 0 ? clamp((T - pg.words[active].t0) / 0.16, 0, 1) : 1,
            emphasis: pg.words.map((w) => !!w.emph),
            typed: st.anim === 'typewriter' ? active + 1 : words.length
        }
    };
}

/* ---------------- the plan ---------------- */

/**
 * @param {object} p project
 * @param {number} T timeline seconds
 * @param {{W?:number,H?:number,beats?:number[],env?:Function,captionPages?:object[],duration?:number,transparent?:boolean}} ctx
 */
export function planFrame(p, T, ctx = {}) {
    const W = ctx.W || p.canvas.width, H = ctx.H || p.canvas.height;
    const ops = [];
    let mainLayer = null;
    for (const track of renderOrder(p)) {
        if (track.hidden) continue;
        if (track.kind === 'main') {
            const op = mainOp(p, track, T, ctx, W, H);
            if (op) { ops.push(op); mainLayer = op.op === 'transition' ? op.b : op.layer; }
            continue;
        }
        const clips = activeOn(p, track.id, T).sort((a, b) => a.start - b.start);
        for (const c of clips) {
            if (c.kind === 'effect' || c.kind === 'adjustment') {
                const tau = T - c.start, a = animState(c, tau);
                ops.push({
                    op: 'adjust', clipId: c.id, grade: resolveGrade(c, tau, ctx), effects: resolveEffects(c, tau, T, ctx),
                    opacity: clamp((evalParam(c, 'transform.opacity', tau, ctx) ?? 1) * a.opacity, 0, 1)
                });
                continue;
            }
            const L = resolveLayer(p, c, T, ctx, W, H);
            ops.push({ op: 'layer', layer: L });
        }
    }
    const pages = ctx.captionPages ?? captionPagesFor(p);
    const cap = p.captions && p.captions.enabled ? captionLayer(p, pages, T, W, H) : null;
    if (cap) ops.push({ op: 'layer', layer: cap });
    const bg = { ...p.canvas.background };
    if (ctx.transparent) bg.type = 'none';
    if (bg.type === 'blur' && mainLayer && mainLayer.source && mainLayer.source.kind !== 'color') {
        bg.layer = { ...mainLayer, transform: { ...mainLayer.transform, x: 0, y: 0, scale: 1.08, rotation: 0, rotX: 0, rotY: 0, fit: 'cover', cell: null }, effects: [], key: null, mask: null, segment: null, opacity: 1 };
    }
    return { T, W, H, background: bg, ops };
}

function mainOp(p, track, T, ctx, W, H) {
    const list = p.clips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) {
        const c = list[i], prev = list[i - 1];
        const tr = c.transitionIn;
        if (!tr || !tr.type || Math.abs(prev.start + prev.duration - c.start) > 1e-4) continue;
        const d = tr.duration, w0 = c.start - d / 2;
        if (T >= w0 && T < w0 + d) {
            const lin = (T - w0) / d;
            return {
                op: 'transition', type: tr.type, progress: easeFn(tr.easing || 'inOut')(clamp(lin, 0, 1)), linear: lin,
                dir: DIRS[tr.direction] || DIRS.left,
                a: resolveLayer(p, prev, T, ctx, W, H), b: resolveLayer(p, c, T, ctx, W, H)
            };
        }
    }
    const c = list.find((x) => T >= x.start - 1e-9 && T < x.start + x.duration - 1e-9);
    return c ? { op: 'layer', layer: resolveLayer(p, c, T, ctx, W, H) } : null;
}

/** Every media frame a plan needs: [{mediaId, time}] (for the export frame server). */
export function planSources(plan) {
    const out = [];
    const add = (L) => {
        if (!L || !L.source || !L.source.mediaId || L.source.kind === 'color') return;
        const b = L.source.blend;
        out.push({ mediaId: L.source.mediaId, time: b ? b.a : L.source.time, kind: L.source.kind });
        if (b && b.w > 0) out.push({ mediaId: L.source.mediaId, time: b.b, kind: L.source.kind, blend: true });
    };
    for (const op of plan.ops) {
        if (op.op === 'layer') add(op.layer);
        if (op.op === 'transition') { add(op.a); add(op.b); }
    }
    if (plan.background && plan.background.layer) add(plan.background.layer);
    if (plan.background && plan.background.type === 'image' && plan.background.mediaId) out.push({ mediaId: plan.background.mediaId, time: 0, kind: 'image' });
    return out;
}
