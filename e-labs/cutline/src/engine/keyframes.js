/* ============================================================
   Cutline — keyframes, easing and parameter modulation.

   Any numeric property of a clip can be keyframed by its dotted path
   ('transform.x', 'grade.exposure', 'audio.volume', 'effects.<id>.amount').
   A keyframe holds the easing used to travel to the NEXT keyframe.
   Times are clip-local seconds, so moving a clip moves its animation.

   Easing curves are the CSS / Penner families. A custom curve is a CSS
   cubic-bezier(x1, y1, x2, y2), solved for x by Newton iteration with a
   bisection fallback: the same definition the browser uses, so a curve
   drawn in the graph editor means what it would in CSS.
   ============================================================ */

import { clamp, getPath, lerp } from './util.js';

/** cubic-bezier(x1,y1,x2,y2) as a function of progress t in [0,1]. */
export function cubicBezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const sx = (t) => ((ax * t + bx) * t + cx) * t;
    const sy = (t) => ((ay * t + by) * t + cy) * t;
    const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return function (x) {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        let t = x;
        for (let i = 0; i < 8; i++) {
            const e = sx(t) - x;
            if (Math.abs(e) < 1e-7) return sy(t);
            const d = dx(t);
            if (Math.abs(d) < 1e-6) break;
            t -= e / d;
        }
        let lo = 0, hi = 1;
        t = x;
        for (let i = 0; i < 40; i++) {
            const v = sx(t);
            if (Math.abs(v - x) < 1e-7) break;
            if (v < x) lo = t; else hi = t;
            t = (lo + hi) / 2;
        }
        return sy(t);
    };
}

function bounceOut(t) {
    const n = 7.5625, d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) { t -= 1.5 / d; return n * t * t + 0.75; }
    if (t < 2.5 / d) { t -= 2.25 / d; return n * t * t + 0.9375; }
    t -= 2.625 / d; return n * t * t + 0.984375;
}

function elasticOut(t) {
    if (t === 0 || t === 1) return t;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI) / 3) + 1;
}

function backOut(t) {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export const EASINGS = {
    linear: { label: 'Linear', fn: (t) => t },
    in: { label: 'Ease in', fn: cubicBezier(0.42, 0, 1, 1) },
    out: { label: 'Ease out', fn: cubicBezier(0, 0, 0.58, 1) },
    inOut: { label: 'Ease in-out', fn: cubicBezier(0.42, 0, 0.58, 1) },
    smooth: { label: 'Smooth', fn: cubicBezier(0.65, 0, 0.35, 1) },
    back: { label: 'Overshoot', fn: backOut },
    bounce: { label: 'Bounce', fn: bounceOut },
    elastic: { label: 'Elastic', fn: elasticOut },
    hold: { label: 'Hold', fn: (t) => (t >= 1 ? 1 : 0) }
};

const bezierCache = new Map();
/** Resolve an easing spec: a name, or [x1, y1, x2, y2]. */
export function easeFn(spec) {
    if (Array.isArray(spec) && spec.length === 4) {
        const key = spec.join(',');
        if (!bezierCache.has(key)) bezierCache.set(key, cubicBezier(...spec.map(Number)));
        return bezierCache.get(key);
    }
    return (EASINGS[spec] || EASINGS.linear).fn;
}

/** Interpolate a sorted keyframe list at time t. */
export function evalKeyframes(kfs, t) {
    if (!kfs || !kfs.length) return undefined;
    if (t <= kfs[0].t) return kfs[0].v;
    const last = kfs[kfs.length - 1];
    if (t >= last.t) return last.v;
    let lo = 0, hi = kfs.length - 1;
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (kfs[mid].t <= t) lo = mid; else hi = mid;
    }
    const a = kfs[lo], b = kfs[hi];
    const u = (t - a.t) / (b.t - a.t || 1);
    const e = easeFn(a.ease || 'linear')(clamp(u, 0, 1));
    if (Array.isArray(a.v)) return a.v.map((x, i) => lerp(x, b.v[i], e));
    return lerp(a.v, b.v, e);
}

/** Value of a clip property at clip-local time t, honouring keyframes and
    modulators. ctx: { beats:[timeline s], env:{level,bass,mid,high}(t) }. */
export function evalParam(clip, path, t, ctx) {
    const kfs = clip.keyframes && clip.keyframes[path];
    let v = kfs && kfs.length ? evalKeyframes(kfs, t) : getPath(clip, path);
    if (clip.mods && clip.mods.length && ctx && typeof v === 'number') {
        for (const m of clip.mods) if (m.path === path) v += modulation(m, clip.start + t, ctx);
    }
    return v;
}

/** Beat- or audio-driven offset for a parameter at timeline time T. */
export function modulation(m, T, ctx) {
    if (m.source === 'beat') {
        const beats = ctx.beats || [];
        // most recent beat at or before T
        let lo = 0, hi = beats.length - 1, idx = -1;
        while (lo <= hi) { const mid = (lo + hi) >> 1; if (beats[mid] <= T) { idx = mid; lo = mid + 1; } else hi = mid - 1; }
        if (idx < 0) return 0;
        if (m.every > 1 && idx % m.every !== 0) return 0;
        const dt = T - beats[idx];
        const decay = m.decay || 0.18;
        return m.amount * Math.exp(-dt / decay);
    }
    if (m.source === 'audio' && ctx.env) {
        const level = ctx.env(T, m.band || 'level');
        return m.amount * level;
    }
    return 0;
}

export function setKeyframe(clip, path, t, v, ease = 'inOut') {
    clip.keyframes = clip.keyframes || {};
    const list = clip.keyframes[path] || (clip.keyframes[path] = []);
    const tol = 1e-4;
    const hit = list.find((k) => Math.abs(k.t - t) < tol);
    if (hit) { hit.v = v; if (ease) hit.ease = hit.ease || ease; }
    else list.push({ t, v, ease });
    list.sort((a, b) => a.t - b.t);
    return list;
}

export function removeKeyframe(clip, path, t) {
    const list = clip.keyframes && clip.keyframes[path];
    if (!list) return;
    const i = list.findIndex((k) => Math.abs(k.t - t) < 1e-3);
    if (i >= 0) list.splice(i, 1);
    if (!list.length) delete clip.keyframes[path];
}

export const keyframeAt = (clip, path, t, tol = 1e-3) =>
    ((clip.keyframes && clip.keyframes[path]) || []).find((k) => Math.abs(k.t - t) < tol) || null;

/** Split keyframes at local time t: returns [left, right], each with a
    boundary key so the animation is continuous across the cut. */
export function splitKeyframes(keyframes, t, rightDuration) {
    const left = {}, right = {};
    for (const [path, list] of Object.entries(keyframes || {})) {
        if (!list.length) continue;
        const v = evalKeyframes(list, t);
        const l = list.filter((k) => k.t < t - 1e-6).map((k) => ({ ...k }));
        const r = list.filter((k) => k.t > t + 1e-6).map((k) => ({ ...k, t: k.t - t }));
        const ease = (list.find((k) => k.t > t) || list[list.length - 1]).ease;
        if (l.length) l.push({ t, v, ease: 'linear' });
        if (r.length) r.unshift({ t: 0, v, ease: ease || 'linear' });
        if (!l.length && !r.length) { l.push({ t, v, ease: 'linear' }); r.push({ t: 0, v, ease: 'linear' }); }
        if (l.length) left[path] = l;
        if (r.length) right[path] = r.filter((k) => k.t <= rightDuration + 1e-6 || r.length === 1);
    }
    return [left, right];
}

/* ---------- motion presets (in / out / loop) ----------
   Evaluated procedurally, not stored as keyframes, so changing a clip's
   length keeps the in-animation at the start and the out at the end. */
export const ANIM_IN = ['none', 'fade', 'rise', 'slideUp', 'slideDown', 'slideLeft', 'slideRight', 'whip', 'zoomIn', 'zoomOut', 'pop', 'bounceIn', 'elastic', 'spin', 'roll', 'swing', 'flipX', 'flipY', 'blur', 'glitch', 'drop', 'typewriter', 'wipe'];
export const ANIM_OUT = ['none', 'fade', 'rise', 'slideUp', 'slideDown', 'slideLeft', 'slideRight', 'whip', 'zoomIn', 'zoomOut', 'pop', 'bounceIn', 'elastic', 'spin', 'roll', 'swing', 'flipX', 'flipY', 'blur', 'glitch', 'drop', 'wipe'];
export const ANIM_LOOP = ['none', 'pulse', 'heartbeat', 'float', 'sway', 'wiggle', 'tilt3d', 'spin', 'flicker', 'blink', 'breathe', 'shake'];
/** Library grouping and display names (the UI reads these; the engine does not). */
export const ANIM_GROUPS = {
    Basic: ['fade', 'rise', 'blur', 'wipe', 'typewriter'],
    Slide: ['slideUp', 'slideDown', 'slideLeft', 'slideRight', 'whip'],
    Scale: ['zoomIn', 'zoomOut', 'pop', 'bounceIn', 'elastic'],
    Rotate: ['spin', 'roll', 'swing', 'flipX', 'flipY'],
    Stylized: ['glitch', 'drop']
};
export const ANIM_LABELS = {
    fade: 'Fade', rise: 'Rise', slideUp: 'Slide up', slideDown: 'Slide down', slideLeft: 'Slide left', slideRight: 'Slide right', whip: 'Whip',
    zoomIn: 'Zoom in', zoomOut: 'Zoom out', pop: 'Pop', bounceIn: 'Bounce', elastic: 'Elastic', spin: 'Spin', roll: 'Roll', swing: 'Swing',
    flipX: 'Flip X', flipY: 'Flip Y', blur: 'Blur', glitch: 'Glitch', drop: 'Drop', typewriter: 'Typewriter', wipe: 'Wipe',
    pulse: 'Pulse', heartbeat: 'Heartbeat', float: 'Float', sway: 'Sway', wiggle: 'Wiggle', tilt3d: '3D tilt', flicker: 'Flicker', blink: 'Blink', breathe: 'Breathe', shake: 'Shake', none: 'None'
};

/** Additive/multiplicative modifiers from presets at clip-local t.
    Returns { dx, dy, scale, rot, opacity, blur, reveal }. */
/** Presets that carry their own easing curve. */
const RAW_ANIM = new Set(['pop', 'drop', 'bounceIn', 'elastic', 'swing']);

export function animState(clip, t) {
    const out = { dx: 0, dy: 0, scale: 1, rot: 0, rx: 0, ry: 0, opacity: 1, blur: 0, reveal: 1, wipe: 1 };
    const a = clip.anim;
    if (!a) return out;
    const D = clip.duration;
    const apply = (type, p, dir) => {
        // p goes 0 -> 1 as the element becomes fully visible
        const q = 1 - p;
        switch (type) {
            case 'fade': out.opacity *= p; break;
            case 'slideUp': out.dy += 0.12 * q * dir; out.opacity *= Math.min(1, p * 1.6); break;
            case 'slideDown': out.dy -= 0.12 * q * dir; out.opacity *= Math.min(1, p * 1.6); break;
            case 'slideLeft': out.dx += 0.25 * q * dir; out.opacity *= Math.min(1, p * 1.6); break;
            case 'slideRight': out.dx -= 0.25 * q * dir; out.opacity *= Math.min(1, p * 1.6); break;
            case 'zoomIn': out.scale *= 0.6 + 0.4 * p; out.opacity *= p; break;
            case 'zoomOut': out.scale *= 1 + 0.5 * q; out.opacity *= p; break;
            case 'pop': out.scale *= EASINGS.back.fn(p) * 0.999 + 0.001; break;
            case 'spin': out.rot += 180 * q * dir; out.scale *= 0.5 + 0.5 * p; out.opacity *= p; break;
            case 'blur': out.blur = Math.max(out.blur, q); out.opacity *= Math.min(1, p * 1.4); break;
            case 'drop': out.dy -= 0.3 * (1 - EASINGS.bounce.fn(p)) * dir; break;
            case 'typewriter': out.reveal = Math.min(out.reveal, p); break;
            case 'rise': out.dy += 0.04 * q * dir; out.opacity *= p; break;
            case 'whip': out.dx += 0.6 * q * q * dir; out.blur = Math.max(out.blur, q); out.opacity *= Math.min(1, p * 2); break;
            case 'bounceIn': out.scale *= Math.max(0.001, EASINGS.bounce.fn(p)); break;
            case 'elastic': out.scale *= Math.max(0.001, EASINGS.elastic.fn(p)); out.opacity *= Math.min(1, p * 3); break;
            case 'roll': out.rot -= 120 * q * dir; out.dx -= 0.35 * q * dir; out.opacity *= Math.min(1, p * 1.6); break;
            case 'swing': out.rot += 25 * (1 - EASINGS.elastic.fn(p)) * dir; out.opacity *= Math.min(1, p * 2.5); break;
            case 'flipX': out.rx += 90 * q * dir; out.opacity *= Math.min(1, p * 2); break;
            case 'flipY': out.ry += 90 * q * dir; out.opacity *= Math.min(1, p * 2); break;
            case 'glitch': {
                // deterministic jitter: a hash of the progress step, so preview and export agree
                const k = Math.floor(p * 14), r = Math.sin(k * 91.7) * 43758.5453, j = (r - Math.floor(r)) - 0.5;
                out.dx += 0.08 * j * q; out.opacity *= p < 1 && (k % 3 === 1) ? 0.35 : Math.min(1, 0.4 + p); break;
            }
            case 'wipe': out.wipe = Math.min(out.wipe, p); break;
        }
    };
    if (a.in && a.in.type !== 'none' && a.in.duration > 0 && t < a.in.duration) {
        const p = clamp(t / a.in.duration, 0, 1);
        apply(a.in.type, RAW_ANIM.has(a.in.type) ? p : EASINGS.out.fn(p), 1);
    }
    if (a.out && a.out.type !== 'none' && a.out.duration > 0 && t > D - a.out.duration) {
        const p = clamp((D - t) / a.out.duration, 0, 1);
        apply(a.out.type, RAW_ANIM.has(a.out.type) ? p : EASINGS.out.fn(p), -1);
    }
    if (a.loop && a.loop.type !== 'none') {
        const per = Math.max(0.1, a.loop.period || 1.2);
        const ph = (t / per) * Math.PI * 2;
        switch (a.loop.type) {
            case 'pulse': out.scale *= 1 + 0.06 * Math.sin(ph); break;
            case 'float': out.dy += 0.012 * Math.sin(ph); break;
            case 'wiggle': out.rot += 4 * Math.sin(ph * 2); break;
            case 'spin': out.rot += (t / per) * 360; break;
            case 'flicker': out.opacity *= 0.75 + 0.25 * Math.abs(Math.sin(ph * 3.3) * Math.cos(ph * 1.7)); break;
            case 'breathe': out.scale *= 1 + 0.03 * Math.sin(ph); out.opacity *= 0.9 + 0.1 * Math.sin(ph); break;
            case 'shake': out.dx += 0.006 * Math.sin(ph * 7.1); out.dy += 0.006 * Math.cos(ph * 5.3); break;
            case 'heartbeat': { const u = (t / per) % 1; out.scale *= 1 + 0.07 * (Math.exp(-((u - 0.1) ** 2) / 0.002) + 0.7 * Math.exp(-((u - 0.3) ** 2) / 0.002)); break; }
            case 'sway': out.rot += 6 * Math.sin(ph); break;
            case 'tilt3d': out.ry += 18 * Math.sin(ph); out.rx += 8 * Math.cos(ph); break;
            case 'blink': out.opacity *= Math.sin(ph) > -0.6 ? 1 : 0.15; break;
        }
    }
    return out;
}
