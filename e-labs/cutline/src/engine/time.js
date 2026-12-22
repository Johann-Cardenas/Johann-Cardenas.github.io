/* ============================================================
   Cutline — clip time: where in the SOURCE a clip is at a given
   moment of the TIMELINE.

   A media clip keeps its source range [in, out] fixed and derives
   its timeline duration from its speed:

       constant speed v          D = (out - in) / v
       speed curve v(u), u=τ/D   D = (out - in) / ∫₀¹ v(u) du

   so drawing a speed curve re-times the clip without changing which
   footage it shows, the way every phone editor behaves. The source
   position at local time τ is the integral of the speed:

       s(τ) = in + D · V(τ/D),   V(u) = ∫₀ᵘ v

   which for a piecewise-linear curve is a sum of trapezoids, exact
   in closed form — no numeric integration, no drift at the cut.
   ============================================================ */

import { clamp } from './util.js';

export const SPEED_MIN = 0.1;
export const SPEED_MAX = 100;
export const CURVE_MIN = 0.1;
export const CURVE_MAX = 10;

/** Speed at normalized position u on a piecewise-linear curve. */
export function curveValue(points, u) {
    if (!points || !points.length) return 1;
    if (u <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
        const [u1, v1] = points[i];
        if (u <= u1) {
            const [u0, v0] = points[i - 1];
            const k = u1 > u0 ? (u - u0) / (u1 - u0) : 1;
            return v0 + (v1 - v0) * k;
        }
    }
    return points[points.length - 1][1];
}

/** ∫₀ᵘ v(x) dx for a piecewise-linear curve (exact trapezoids). */
export function curveIntegral(points, u) {
    if (!points || !points.length) return u;
    let acc = 0;
    let prevU = 0, prevV = curveValue(points, 0);
    for (let i = 0; i < points.length; i++) {
        const pu = points[i][0];
        if (pu <= prevU) continue;
        const segEnd = Math.min(pu, u);
        const vEnd = curveValue(points, segEnd);
        acc += (segEnd - prevU) * (prevV + vEnd) / 2;
        if (pu >= u) return acc;
        prevU = pu; prevV = points[i][1];
    }
    if (u > prevU) acc += (u - prevU) * prevV;
    return acc;
}

export function isCurve(clip) {
    return !!(clip.speed && clip.speed.mode === 'curve' && clip.speed.points && clip.speed.points.length >= 2);
}

/** Average speed over the clip: the factor between source span and duration. */
export function meanSpeed(clip) {
    if (!clip.speed) return 1;
    if (isCurve(clip)) return curveIntegral(clip.speed.points, 1);
    return clip.speed.value || 1;
}

export const hasSourceRange = (clip) => clip.in !== undefined && clip.out !== undefined;

/** The duration a media clip should have for its range and speed. */
export function durationFor(clip) {
    if (!hasSourceRange(clip) || clip.freeze || clip.kind === 'image' || clip.kind === 'color') return clip.duration;
    return Math.max(1e-3, (clip.out - clip.in) / meanSpeed(clip));
}

/** Re-derive duration after a speed or range change. */
export function retime(clip) {
    clip.duration = durationFor(clip);
    return clip;
}

/** Source seconds consumed by local time τ. Outside [0, D] the edge speed
    is extended: that is what transitions use as "handles". */
export function consumed(clip, tau) {
    const D = clip.duration;
    if (!isCurve(clip)) return tau * ((clip.speed && clip.speed.value) || 1);
    const pts = clip.speed.points;
    if (tau <= 0) return tau * curveValue(pts, 0);
    if (tau >= D) return D * curveIntegral(pts, 1) + (tau - D) * curveValue(pts, 1);
    return D * curveIntegral(pts, tau / D);
}

/** Source time shown at local time τ. Not clamped to the media: callers
    clamp to [0, media.duration] because only they know it. */
export function sourceTime(clip, tau) {
    if (!hasSourceRange(clip)) return tau;
    if (clip.freeze) return clip.in;
    const f = consumed(clip, tau);
    return clip.reverse ? clip.out - f : clip.in + f;
}

/** Signed instantaneous playback rate at local time τ. */
export function speedAt(clip, tau) {
    if (clip.freeze) return 0;
    let v = 1;
    if (isCurve(clip)) v = curveValue(clip.speed.points, clamp(tau / clip.duration, 0, 1));
    else if (clip.speed) v = clip.speed.value || 1;
    return clip.reverse ? -v : v;
}

/** Frame blending for slow motion (D45). Below 1x a source frame would be
    shown several times in a row; instead the output mixes the two source
    frames either side of the source time s, weighted by where s falls
    between them. This is frame BLENDING (a cross-fade), not optical flow:
    nothing in between is invented, a fast edge shows as a double image.
    Frames are on the media's nominal grid k / fps (the grid the frame
    servers' nearest-frame pick lands on). Returns null where nothing is
    blended: rate >= 1, a freeze (rate 0) or an unknown frame rate.
    { a, b } are source times of the two frames, w the weight of b (0 on an
    exact frame, where only a is drawn). */
export function blendFrames(s, fps, rate, duration = Infinity) {
    const r = Math.abs(rate);
    if (!(fps > 0) || !(r > 1e-6) || r >= 1 - 1e-9 || !Number.isFinite(s)) return null;
    const f = Math.max(0, s) * fps;
    let i = Math.floor(f + 1e-6);
    let w = f - i;
    if (w < 1e-3) w = 0;                                   // on a frame (within 1/1000 of one): that frame alone
    else if (w > 1 - 1e-3) { i += 1; w = 0; }
    const last = Number.isFinite(duration) && duration > 0 ? Math.max(0, Math.floor(duration * fps - 1e-6)) : Infinity;
    if (i >= last) { i = Math.min(i, last); w = 0; }      // past the last frame: nothing to blend towards
    return { a: i / fps, b: (i + 1) / fps, w: +w.toFixed(4) };
}

/** Inverse map: the local time at which source time s is shown, or null when
    s is not inside the clip's range. Used to place source-time analysis
    (beats, transcript words, silences) on the timeline. */
export function localTimeForSource(clip, s) {
    if (!hasSourceRange(clip) || clip.freeze) return null;
    if (s < clip.in - 1e-9 || s > clip.out + 1e-9) return null;
    const f = clip.reverse ? clip.out - s : s - clip.in;
    if (!isCurve(clip)) return f / ((clip.speed && clip.speed.value) || 1);
    let lo = 0, hi = clip.duration;
    for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2;
        if (consumed(clip, mid) < f) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
}

/* ---------- speed-ramp presets ("velocity" edits) ----------
   Points are [u, speed]. The shapes are the common creator ramps; the
   exact numbers are a matter of taste, not a standard. */
export const SPEED_PRESETS = {
    montage: { label: 'Montage', points: [[0, 0.7], [0.38, 0.7], [0.5, 3.2], [0.62, 0.7], [1, 0.7]] },
    hero: { label: 'Hero', points: [[0, 1.6], [0.34, 1.6], [0.44, 0.3], [0.6, 0.3], [0.7, 1.6], [1, 1.6]] },
    bullet: { label: 'Bullet', points: [[0, 2.2], [0.26, 2.2], [0.4, 0.18], [0.6, 0.18], [0.74, 2.2], [1, 2.2]] },
    jumpcut: { label: 'Jump cut', points: [[0, 1], [0.4, 1], [0.43, 5], [0.57, 5], [0.6, 1], [1, 1]] },
    flashIn: { label: 'Flash in', points: [[0, 4], [0.3, 4], [0.5, 1], [1, 1]] },
    flashOut: { label: 'Flash out', points: [[0, 1], [0.5, 1], [0.7, 4], [1, 4]] }
};

/** The preset's "event": the stretch that deviates most from its mean
    speed (the slow-motion window of Hero, the burst of Montage). */
export function presetEvent(points) {
    const mean = curveIntegral(points, 1);
    let best = [0.4, 0.6], dev = -1;
    for (let i = 0; i < points.length - 1; i++) {
        const u = (points[i][0] + points[i + 1][0]) / 2;
        const d = Math.abs(curveValue(points, u) - mean);
        if (d > dev + 1e-9) { dev = d; best = [points[i][0], points[i + 1][0]]; }
    }
    return best;
}

/** Warp a preset so its event is CENTRED on a beat at timeline time `beat`
    inside `clip`. The event window is translated, not rescaled, so its
    length and shape survive; the stretches either side absorb the shift.
    Re-timing moves the beat's position in the clip, so this iterates to
    a fixed point. Mutates clip. */
export function applyPresetOnBeat(clip, presetKey, beat) {
    const base = SPEED_PRESETS[presetKey].points;
    const [a, b] = presetEvent(base);
    const c = (a + b) / 2;
    let target = c;
    for (let iter = 0; iter < 6; iter++) {
        const d = clamp(target - c, 0.02 - a, 0.98 - b);
        const warp = (x) => x <= a ? x * (a + d) / a
            : x <= b ? x + d
                : (b + d) + (x - b) * (1 - b - d) / (1 - b);
        clip.speed = { ...clip.speed, mode: 'curve', points: base.map(([x, v]) => [warp(x), v]) };
        retime(clip);
        if (beat === undefined || beat === null) break;
        target = (beat - clip.start) / clip.duration;
    }
    return clip;
}
