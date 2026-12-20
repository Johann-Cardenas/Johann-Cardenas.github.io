/* ============================================================
   Cutline — timeline editing operations.

   Every function here mutates a project in place and is meant to run
   inside one undoable commit. They are pure in the sense that matters:
   no DOM, no clock, no I/O — so every edit can be exercised by the
   test suite exactly as the UI performs it.

   The main track is MAGNETIC by default: its clips are packed end to
   end from zero, so deleting or trimming closes the gap ("ripple") and
   inserting pushes later clips right. Clips on other tracks can be
   LINKED to a main-track clip (music, captions, stickers); a linked
   clip keeps its offset from that clip, so it moves when footage
   before it is removed instead of drifting out of sync.
   With p.magnetic = false the main track behaves like any other track.
   ============================================================ */

import { clamp, deepClone, uid, toFrame } from './util.js';
import { createClip, createTrack, trackById, clipById, mainTrack, TRACK_ACCEPTS, trackKindFor } from './project.js';
import { retime, durationFor, meanSpeed, isCurve, curveIntegral, curveValue, localTimeForSource, hasSourceRange } from './time.js';
import { splitKeyframes } from './keyframes.js';

const frame = (p) => 1 / (p.canvas.fps || 30);

export function clipsOn(p, trackId) {
    return p.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
}

export const mainClips = (p) => clipsOn(p, mainTrack(p).id);

export function mediaDuration(p, clip) {
    const m = clip.mediaId && p.media[clip.mediaId];
    if (!m || clip.kind === 'image' || clip.kind === 'gif' && !m.duration) return Infinity;
    return m.duration || Infinity;
}

/** Re-derive a media clip's duration from range and speed, snapped to the
    frame grid. The source range is then nudged to match the snapped
    duration, so duration and range never disagree by a fraction of a frame
    (a fractional duration would leave a one-frame gap on the main track). */
export function retimeSnapped(p, clip) {
    if (!hasSourceRange(clip) || clip.freeze || clip.kind === 'image' || clip.kind === 'color') {
        clip.duration = Math.max(frame(p), toFrame(clip.duration, p.canvas.fps));
        return clip;
    }
    const D = Math.max(frame(p), toFrame(durationFor(clip), p.canvas.fps));
    const span = D * meanSpeed(clip);
    if (clip.reverse) clip.in = clip.out - span; else clip.out = clip.in + span;
    clip.duration = D;
    return clip;
}

/** Pack the main track (when magnetic) and move linked clips with it. */
export function relayout(p) {
    const main = mainTrack(p);
    if (p.magnetic) {
        let t = 0;
        for (const c of clipsOn(p, main.id)) {
            c.start = toFrame(t, p.canvas.fps);
            t = c.start + c.duration;
        }
    }
    for (const c of p.clips) {
        if (!c.linkTo) continue;
        const anchor = clipById(p, c.linkTo);
        if (!anchor || anchor.trackId !== main.id) { c.linkTo = null; continue; }
        c.start = Math.max(0, toFrame(anchor.start + c.linkOffset, p.canvas.fps));
    }
    return p;
}

/* ---------- tracks and lanes ---------- */

export function addTrack(p, kind, name) {
    const t = createTrack(kind, name);
    if (kind === 'audio') p.tracks.push(t);
    else {
        // new visual tracks go above everything of a lower layer:
        // text above overlays above main; effects on top of all
        const order = { effect: 0, text: 1, video: 2 };
        let at = p.tracks.findIndex((x) => x.kind !== 'audio' && (order[x.kind] ?? 3) >= order[kind]);
        if (at < 0) at = p.tracks.findIndex((x) => x.kind === 'main');
        p.tracks.splice(Math.max(0, at), 0, t);
    }
    return t;
}

export function isFree(p, trackId, start, end, ignore = new Set()) {
    for (const c of p.clips) {
        if (c.trackId !== trackId || ignore.has(c.id)) continue;
        if (start < c.start + c.duration - 1e-6 && end > c.start + 1e-6) return false;
    }
    return true;
}

/** A track that can hold `kind` in [start, end), creating one if needed. */
export function findLane(p, kind, start, end, prefer, ignore) {
    const tk = trackKindFor(kind);
    const ok = (t) => !t.locked && TRACK_ACCEPTS[t.kind].includes(kind) && t.kind !== 'main';
    if (prefer) {
        const t = trackById(p, prefer);
        if (t && ok(t) && isFree(p, t.id, start, end, ignore)) return t.id;
    }
    // nearest-to-main first for visual kinds
    const candidates = p.tracks.filter(ok);
    const ordered = tk === 'audio' ? candidates : [...candidates].reverse();
    for (const t of ordered) if (t.kind === tk && isFree(p, t.id, start, end, ignore)) return t.id;
    return addTrack(p, tk).id;
}

/* ---------- adding clips ---------- */

/** Index on the main track for a drop at time `at` (nearest boundary). */
export function mainIndexAt(p, at) {
    const list = mainClips(p);
    for (let i = 0; i < list.length; i++) {
        if (at < list[i].start + list[i].duration / 2) return i;
    }
    return list.length;
}

/** Insert clips on the main track at the boundary nearest `at`. */
export function insertOnMain(p, clips, at = Infinity) {
    const main = mainTrack(p);
    const list = mainClips(p);
    if (p.magnetic) {
        const idx = mainIndexAt(p, at);
        let t = idx < list.length ? list[idx].start - 1e-4 : Infinity;
        // fractional provisional starts keep the inserted run in order
        clips.forEach((c, k) => {
            c.trackId = main.id;
            c.start = (Number.isFinite(t) ? t : 1e9) + k * 1e-6;
            retimeSnapped(p, c);
            p.clips.push(c);
        });
    } else {
        let t = Number.isFinite(at) ? at : list.reduce((e, c) => Math.max(e, c.start + c.duration), 0);
        for (const c of clips) {
            c.trackId = main.id;
            retimeSnapped(p, c);
            while (!isFree(p, main.id, t, t + c.duration)) {
                const blocker = clipsOn(p, main.id).find((x) => t < x.start + x.duration && t + c.duration > x.start);
                t = blocker.start + blocker.duration;
            }
            c.start = toFrame(t, p.canvas.fps);
            t = c.start + c.duration;
            p.clips.push(c);
        }
    }
    relayout(p);
    return clips;
}

/** Place a clip on a non-main track at `at`. */
export function placeClip(p, clip, at, trackId) {
    retimeSnapped(p, clip);
    clip.start = Math.max(0, toFrame(at, p.canvas.fps));
    clip.trackId = findLane(p, clip.kind, clip.start, clip.start + clip.duration, trackId);
    p.clips.push(clip);
    return clip;
}

/* ---------- split ---------- */

function splitCurve(points, u) {
    const left = [], right = [];
    for (const [x, v] of points) {
        if (x < u) left.push([x / u, v]);
        if (x > u) right.push([(x - u) / (1 - u), v]);
    }
    const vu = curveValue(points, u);
    left.push([1, vu]);
    right.unshift([0, vu]);
    if (left[0][0] > 0) left.unshift([0, points[0][1]]);
    return [left, right];
}

/** Split a clip at timeline time t; returns the new right-hand clip. */
export function splitClip(p, id, t) {
    const c = clipById(p, id);
    if (!c) return null;
    t = toFrame(t, p.canvas.fps);
    const local = t - c.start;
    if (local < frame(p) - 1e-9 || local > c.duration - frame(p) + 1e-9) return null;
    const r = deepClone(c);
    r.id = uid('c');
    r.start = t;
    r.duration = c.duration - local;
    r.transitionIn = null;
    if (c.anim) { c.anim.out = { ...c.anim.out, type: 'none' }; r.anim.in = { ...r.anim.in, type: 'none' }; }
    if (hasSourceRange(c) && !c.freeze && c.kind !== 'image' && c.kind !== 'color') {
        const u = local / c.duration;
        if (isCurve(c)) {
            const pts = c.speed.points;
            const cut = c.duration * curveIntegral(pts, u);   // source consumed at the cut
            const [lp, rp] = splitCurve(pts, u);
            c.speed = { ...c.speed, points: lp };
            r.speed = { ...r.speed, points: rp };
            if (c.reverse) { r.out = c.out - cut; c.in = r.out; } else { r.in = c.in + cut; c.out = r.in; }
        } else {
            const cut = local * c.speed.value;
            if (c.reverse) { r.out = c.out - cut; c.in = r.out; } else { r.in = c.in + cut; c.out = r.in; }
        }
    }
    c.duration = local;
    const [lk, rk] = splitKeyframes(c.keyframes, local, r.duration);
    c.keyframes = lk; r.keyframes = rk;
    if (c.kind === 'caption' && c.words) {
        r.words = c.words.filter((w) => w.t0 >= local).map((w) => ({ ...w, t0: w.t0 - local, t1: w.t1 - local }));
        c.words = c.words.filter((w) => w.t0 < local).map((w) => ({ ...w, t1: Math.min(w.t1, local) }));
    }
    p.clips.push(r);
    // re-anchor linked clips to whichever half now holds them
    for (const x of p.clips) if (x.linkTo === c.id && x.start >= t) { x.linkTo = r.id; x.linkOffset = x.start - r.start; }
    relayout(p);
    return r;
}

/* ---------- trim, roll, slip, slide ---------- */

/** Move one edge of a clip to timeline time t. Main-track trims ripple. */
export function trimClip(p, id, edge, t) {
    const c = clipById(p, id);
    if (!c) return;
    const f = frame(p);
    t = toFrame(t, p.canvas.fps);
    const media = hasSourceRange(c) && !c.freeze && c.kind !== 'image' && c.kind !== 'color';
    const mdur = mediaDuration(p, c);
    const onMain = c.trackId === mainTrack(p).id;
    if (edge === 'start') {
        let delta = t - c.start;                         // >0 shortens
        delta = Math.min(delta, c.duration - f);
        if (media) {
            const v = meanSpeed(c);
            if (!c.reverse) delta = Math.max(delta, -c.in / v);
            else delta = Math.max(delta, -(mdur - c.out) / v);
            const span = (c.duration - delta) * v;
            if (!c.reverse) c.in = c.out - span; else c.out = c.in + span;
        }
        if (!onMain || !p.magnetic) {
            delta = Math.max(delta, -c.start);
            if (!onMain) {
                const prev = clipsOn(p, c.trackId).filter((x) => x.id !== c.id && x.start + x.duration <= c.start + 1e-6).pop();
                if (prev) delta = Math.max(delta, prev.start + prev.duration - c.start);
            }
            c.start = toFrame(c.start + delta, p.canvas.fps);
        }
        c.duration = toFrame(c.duration - delta, p.canvas.fps);
        shiftKeyframes(c, -delta);
        if (c.kind === 'caption' && c.words) {
            c.words = c.words.map((w) => ({ ...w, t0: w.t0 - delta, t1: w.t1 - delta })).filter((w) => w.t1 > 0);
        }
    } else {
        let dur = Math.max(f, t - c.start);
        if (media) {
            const v = meanSpeed(c);
            const avail = c.reverse ? c.out : mdur - c.in;
            dur = Math.min(dur, avail / v);
            const span = dur * v;
            if (!c.reverse) c.out = c.in + span; else c.in = c.out - span;
        }
        if (!onMain) {
            const next = clipsOn(p, c.trackId).find((x) => x.id !== c.id && x.start >= c.start + c.duration - 1e-6);
            if (next) dur = Math.min(dur, next.start - c.start);
        }
        c.duration = Math.max(f, toFrame(dur, p.canvas.fps));
    }
    clampTransition(p, c);
    relayout(p);
}

function shiftKeyframes(c, dt) {
    if (!c.keyframes) return;
    for (const list of Object.values(c.keyframes)) for (const k of list) k.t += dt;
}

/** Roll the cut between two adjacent main-track clips to time t. */
export function rollEdit(p, leftId, rightId, t) {
    const L = clipById(p, leftId), R = clipById(p, rightId);
    if (!L || !R) return;
    const cut = L.start + L.duration;
    let d = toFrame(t, p.canvas.fps) - cut;
    const f = frame(p);
    d = clamp(d, -(L.duration - f), R.duration - f);
    const vl = meanSpeed(L), vr = meanSpeed(R);
    if (hasSourceRange(L) && !L.freeze && L.kind === 'video') d = Math.min(d, (mediaDuration(p, L) - L.out) / vl);
    if (hasSourceRange(R) && !R.freeze && R.kind === 'video') d = Math.max(d, -R.in / vr);
    if (hasSourceRange(L) && L.kind === 'video' && !L.freeze) L.out += d * vl;
    if (hasSourceRange(R) && R.kind === 'video' && !R.freeze) R.in += d * vr;
    L.duration = toFrame(L.duration + d, p.canvas.fps);
    R.duration = toFrame(R.duration - d, p.canvas.fps);
    R.start = toFrame(R.start + d, p.canvas.fps);
    shiftKeyframes(R, -d);
    relayout(p);
    return d;
}

/** Slip: show different footage in the same slot. ds is in source seconds. */
export function slipEdit(p, id, ds) {
    const c = clipById(p, id);
    if (!c || !hasSourceRange(c) || c.kind === 'image') return 0;
    const span = c.out - c.in;
    const mdur = mediaDuration(p, c);
    const nin = clamp(c.in + ds, 0, Number.isFinite(mdur) ? Math.max(0, mdur - span) : Infinity);
    const moved = nin - c.in;
    c.in = nin; c.out = nin + span;
    if (c.freeze) c.out = c.in;
    return moved;
}

/** Slide: move a main-track clip between its neighbours, which give and
    take the difference so nothing else moves. */
export function slideEdit(p, id, dt) {
    const list = mainClips(p);
    const i = list.findIndex((c) => c.id === id);
    if (i <= 0 || i >= list.length - 1) return 0;
    const prev = list[i - 1], next = list[i + 1];
    const f = frame(p);
    let d = toFrame(dt, p.canvas.fps);
    d = clamp(d, -(prev.duration - f), next.duration - f);
    if (prev.kind === 'video' && !prev.freeze) d = Math.min(d, (mediaDuration(p, prev) - prev.out) / meanSpeed(prev));
    if (next.kind === 'video' && !next.freeze) d = Math.max(d, -next.in / meanSpeed(next));
    if (prev.kind === 'video' && !prev.freeze) prev.out += d * meanSpeed(prev);
    if (next.kind === 'video' && !next.freeze) next.in += d * meanSpeed(next);
    prev.duration = toFrame(prev.duration + d, p.canvas.fps);
    next.duration = toFrame(next.duration - d, p.canvas.fps);
    shiftKeyframes(next, -d);
    relayout(p);
    return d;
}

/* ---------- move, delete, duplicate ---------- */

export function moveClip(p, id, newStart, newTrackId) {
    const c = clipById(p, id);
    if (!c) return null;
    const main = mainTrack(p);
    const target = trackById(p, newTrackId || c.trackId);
    if (!target || target.locked || !TRACK_ACCEPTS[target.kind].includes(c.kind)) return c;
    newStart = Math.max(0, toFrame(newStart, p.canvas.fps));
    const delta = newStart - c.start;

    if (target.id === main.id) {
        c.trackId = main.id;
        c.linkTo = null;
        if (p.magnetic) {
            // reorder by where the clip's leading edge lands among the
            // others: past a neighbour's centre means "after it"
            const others = mainClips(p).filter((x) => x.id !== c.id);
            let idx = others.findIndex((x) => newStart < x.start + x.duration / 2);
            if (idx < 0) idx = others.length;
            const order = [...others.slice(0, idx), c, ...others.slice(idx)];
            order.forEach((x, k) => { x.start = k * 1e-3 - 1; });
        } else {
            const end = newStart + c.duration;
            c.start = isFree(p, main.id, newStart, end, new Set([c.id])) ? newStart : c.start;
        }
        relayout(p);
        return c;
    }

    const ignore = new Set([c.id]);
    const members = c.group ? p.clips.filter((x) => x.group === c.group && x.id !== c.id && x.trackId !== main.id) : [];
    members.forEach((m) => ignore.add(m.id));
    c.trackId = findLane(p, c.kind, newStart, newStart + c.duration, target.id, ignore);
    c.start = newStart;
    if (c.linkTo) {
        const a = clipById(p, c.linkTo);
        if (a) c.linkOffset = c.start - a.start;
    }
    for (const m of members) {
        const s = Math.max(0, toFrame(m.start + delta, p.canvas.fps));
        m.trackId = findLane(p, m.kind, s, s + m.duration, m.trackId, ignore);
        m.start = s;
        if (m.linkTo) { const a = clipById(p, m.linkTo); if (a) m.linkOffset = m.start - a.start; }
    }
    relayout(p);
    return c;
}

export function deleteClips(p, ids, { ripple = false } = {}) {
    const set = new Set(ids);
    const removed = p.clips.filter((c) => set.has(c.id));
    if (ripple) {
        for (const r of removed) {
            if (r.trackId === mainTrack(p).id && p.magnetic) continue; // packing handles main
            for (const c of p.clips) {
                if (c.trackId === r.trackId && !set.has(c.id) && c.start >= r.start + r.duration - 1e-6) c.start = toFrame(c.start - r.duration, p.canvas.fps);
            }
        }
    }
    p.clips = p.clips.filter((c) => !set.has(c.id));
    for (const c of p.clips) if (c.linkTo && set.has(c.linkTo)) c.linkTo = null;
    relayout(p);
    return removed;
}

export function duplicateClips(p, ids) {
    const out = [];
    for (const id of ids) {
        const c = clipById(p, id);
        if (!c) continue;
        const d = deepClone(c);
        d.id = uid('c');
        d.group = null;
        if (c.trackId === mainTrack(p).id) {
            d.start = c.start + c.duration / 2 + 1e-4;
            d.trackId = c.trackId;
            p.clips.push(d);
            relayout(p);
        } else {
            placeClip(p, d, c.start + c.duration, c.trackId);
        }
        out.push(d);
    }
    return out;
}

/* ---------- special clips ---------- */

/** Insert a freeze frame of the main-track frame at time t. */
export function freezeFrame(p, id, t, holdSeconds = 2) {
    const c = clipById(p, id);
    if (!c || c.kind !== 'video') return null;
    const local = clamp(t - c.start, 0, c.duration);
    const s = sourceAt(c, local);
    const fz = deepClone(c);
    fz.id = uid('c');
    fz.freeze = true; fz.in = s; fz.out = s; fz.duration = toFrame(holdSeconds, p.canvas.fps);
    fz.transitionIn = null; fz.keyframes = {};
    if (fz.audio) fz.audio.mute = true;
    if (c.trackId === mainTrack(p).id) {
        const right = local > frame(p) && local < c.duration - frame(p) ? splitClip(p, id, t) : null;
        fz.trackId = c.trackId;
        fz.start = right ? right.start - 1e-4 : (local <= frame(p) ? c.start - 1e-4 : c.start + c.duration - 1e-4);
        p.clips.push(fz);
        relayout(p);
    } else {
        placeClip(p, fz, t, c.trackId);
    }
    return fz;
}

function sourceAt(c, local) {
    const v = meanSpeed(c);
    if (c.freeze) return c.in;
    if (!isCurve(c)) return c.reverse ? c.out - local * v : c.in + local * v;
    const consumed = c.duration * curveIntegral(c.speed.points, clamp(local / c.duration, 0, 1));
    return c.reverse ? c.out - consumed : c.in + consumed;
}

/** Move a video clip's sound to its own clip on an audio track. */
export function detachAudio(p, id) {
    const c = clipById(p, id);
    if (!c || c.kind !== 'video' || !c.audio || c.audio.detached) return null;
    const a = createClip('audio', {
        mediaId: c.mediaId, in: c.in, out: c.out, reverse: c.reverse,
        speed: deepClone(c.speed), audio: { ...deepClone(c.audio), detached: false }, label: `${c.label || 'Clip'} audio`
    });
    a.duration = c.duration;
    a.start = c.start;
    a.trackId = findLane(p, 'audio', c.start, c.start + c.duration);
    if (c.trackId === mainTrack(p).id) { a.linkTo = c.id; a.linkOffset = 0; }
    p.clips.push(a);
    c.audio.detached = true;
    return a;
}

/** Anchor a clip to the main-track clip under its start. */
export function linkToMain(p, id) {
    const c = clipById(p, id);
    if (!c || c.trackId === mainTrack(p).id) return null;
    const anchor = mainClips(p).find((m) => c.start >= m.start - 1e-6 && c.start < m.start + m.duration) || mainClips(p)[0];
    if (!anchor) return null;
    c.linkTo = anchor.id;
    c.linkOffset = c.start - anchor.start;
    return anchor;
}

export function setMagnetic(p, on) {
    p.magnetic = !!on;
    relayout(p);
}

/* ---------- groups ---------- */
export function groupClips(p, ids) {
    const g = uid('g');
    for (const c of p.clips) if (ids.includes(c.id)) c.group = g;
    return g;
}
export function ungroupClips(p, ids) {
    const groups = new Set(p.clips.filter((c) => ids.includes(c.id)).map((c) => c.group).filter(Boolean));
    for (const c of p.clips) if (groups.has(c.group)) c.group = null;
}

/* ---------- transitions ---------- */

export function clampTransition(p, c) {
    if (!c.transitionIn) return;
    const prev = mainClips(p).filter((x) => x.start < c.start - 1e-6).pop();
    if (!prev) { c.transitionIn = null; return; }
    const max = Math.min(prev.duration, c.duration, 3);
    c.transitionIn.duration = clamp(c.transitionIn.duration, frame(p) * 2, max);
}

/** Set (or clear with null) the transition into a main-track clip. */
export function setTransition(p, id, spec) {
    const c = clipById(p, id);
    if (!c || c.trackId !== mainTrack(p).id) return;
    const list = mainClips(p);
    if (list[0] && list[0].id === id) { c.transitionIn = null; return; }
    c.transitionIn = spec ? { type: spec.type, duration: spec.duration ?? 0.5, easing: spec.easing || 'inOut', direction: spec.direction || 'left' } : null;
    clampTransition(p, c);
}

export function setTransitionAll(p, spec, { onlyOnBeats = null, tolerance = 0.06, random = null } = {}) {
    const list = mainClips(p);
    for (let i = 1; i < list.length; i++) {
        const cut = list[i].start;
        if (onlyOnBeats && !onlyOnBeats.some((b) => Math.abs(b - cut) <= tolerance)) continue;
        const s = random ? { ...spec, type: random[Math.floor(Math.random() * random.length)] } : spec;
        setTransition(p, list[i].id, s);
    }
}

/* ---------- snapping ---------- */

export function snapCandidates(p, { exclude = new Set(), playhead = null, beats = [], useMarkers = true } = {}) {
    const out = [0];
    for (const c of p.clips) {
        if (exclude.has(c.id)) continue;
        out.push(c.start, c.start + c.duration);
    }
    if (playhead !== null) out.push(playhead);
    if (useMarkers) for (const m of p.markers) out.push(m.t);
    for (const b of beats) out.push(b);
    return out.sort((a, b) => a - b);
}

/** Nearest candidate within `threshold` seconds, or the time itself. */
export function snapTime(cands, t, threshold) {
    let best = t, bd = threshold;
    let lo = 0, hi = cands.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cands[mid] < t) lo = mid + 1; else hi = mid; }
    for (const i of [lo - 1, lo, lo + 1]) {
        if (i < 0 || i >= cands.length) continue;
        const d = Math.abs(cands[i] - t);
        if (d <= bd) { bd = d; best = cands[i]; }
    }
    return { t: best, snapped: best !== t || bd === 0 };
}

/* ---------- beats on the timeline ---------- */

/** Beat (and downbeat) times on the timeline, from every audio-bearing clip
    whose media has a beat analysis, plus beats tapped by hand. */
export function timelineBeats(p) {
    const beats = [], downbeats = [];
    for (const c of p.clips) {
        const m = c.mediaId && p.media[c.mediaId];
        const a = m && m.analysis && m.analysis.beats;
        if (!a || !a.times) continue;
        const track = trackById(p, c.trackId);
        if (track && track.muted) continue;
        const db = new Set(a.downbeats || []);
        for (const s of a.times) {
            const loc = localTimeForSource(c, s);
            if (loc === null || loc < 0 || loc > c.duration) continue;
            const T = c.start + loc;
            beats.push(T);
            if (db.has(s)) downbeats.push(T);
        }
    }
    for (const b of p.manualBeats || []) beats.push(b);
    beats.sort((a, b) => a - b);
    downbeats.sort((a, b) => a - b);
    // merge near-duplicates (two analysed copies of one song)
    const merged = [];
    for (const b of beats) if (!merged.length || b - merged[merged.length - 1] > 0.03) merged.push(b);
    return { beats: merged, downbeats };
}

/** Rebuild the main track so each cut lands on a beat.
    sources: [{mediaId, in, out}] in play order; beats: timeline seconds;
    pattern: beats per slot, cycled (e.g. [1] or [4,4,2,2,1,1,1,1]).
    Footage too short for its slot is slowed down (to 0.5x at most). */
export function autoCutToBeats(p, sources, beats, { pattern = [1], startBeat = 0, maxSlots = 64, mediaFor } = {}) {
    if (!sources.length || beats.length < 2) return [];
    const main = mainTrack(p);
    p.clips = p.clips.filter((c) => c.trackId !== main.id);
    const made = [];
    let b = startBeat, k = 0, si = 0;
    const cursor = new Map();          // per media, where the next slot reads from
    while (b + 1 < beats.length && made.length < maxSlots) {
        const n = pattern[k % pattern.length];
        const e = Math.min(beats.length - 1, b + n);
        const slot = beats[e] - beats[b];
        if (slot <= frame(p)) break;
        const src = sources[si % sources.length];
        const m = mediaFor ? mediaFor(src.mediaId) : p.media[src.mediaId];
        const isStill = m && m.kind === 'image';
        const clip = createClip(isStill ? 'image' : 'video', { mediaId: src.mediaId, label: m ? m.name : '' });
        if (isStill) {
            clip.in = 0; clip.out = 0; clip.duration = slot;
        } else {
            const from = cursor.has(src.mediaId) ? cursor.get(src.mediaId) : (src.in || 0);
            const end = src.out ?? (m ? m.duration : from + slot);
            let start = from;
            if (end - start < slot * 0.5) start = src.in || 0;          // wrap to the start
            const avail = Math.max(frame(p), end - start);
            const speed = clamp(avail / slot, 0.5, 1);
            clip.in = start;
            clip.speed = { mode: 'constant', value: speed, points: null, preservePitch: true };
            clip.out = start + Math.min(avail, slot * speed);
            cursor.set(src.mediaId, clip.out);
        }
        clip.trackId = main.id;
        retimeSnapped(p, clip);
        clip.start = beats[b];
        p.clips.push(clip);
        made.push(clip);
        b = e; k++; si++;
    }
    // the first cut may not be at zero: pad with the first beat's offset
    relayout(p);
    return made;
}

/* ---------- source-range removal (silence, fillers, text edits) ---------- */

/** Remove source-time ranges of one media from every clip that shows it.
    Clips are split into the parts that remain; with a magnetic main track
    the gaps close, and captions (which follow source time) stay in sync.
    Constant-speed clips only: a curve's timing would be redistributed. */
export function removeSourceRanges(p, mediaId, ranges, { minKeep } = {}) {
    const f = frame(p);
    minKeep = minKeep ?? f;
    const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
    let removedTime = 0;
    const targets = p.clips.filter((c) => c.mediaId === mediaId && hasSourceRange(c) && !c.freeze && !isCurve(c) && c.kind !== 'image');
    for (const c of targets) {
        // Cut edges go onto this clip's own frame grid (in source seconds),
        // so every piece is a whole number of frames and retimeSnapped
        // leaves it alone; otherwise the last piece would run past c.out.
        const step = f * (c.speed.value || 1), anchor = c.reverse ? c.out : c.in;
        const snap = (x) => clamp(anchor + Math.round((x - anchor) / step) * step, c.in, c.out);
        const keeps = [];
        let cur = c.in;
        for (const [a0, b0] of sorted) {
            if (b0 <= c.in || a0 >= c.out) continue;
            const a = snap(a0), b = snap(b0);
            if (b - a < 1e-9) continue;
            if (a > cur) keeps.push([cur, Math.min(a, c.out)]);
            cur = Math.max(cur, b);
        }
        if (cur < c.out) keeps.push([cur, c.out]);
        const kept = keeps.filter(([a, b]) => b - a >= minKeep);
        const before = c.duration;
        if (kept.length === 1 && Math.abs(kept[0][0] - c.in) < 1e-9 && Math.abs(kept[0][1] - c.out) < 1e-9) continue;
        const v = c.speed.value || 1;
        const pieces = (c.reverse ? kept.reverse() : kept).map(([a, b], k) => {
            const d = deepClone(c);
            d.id = k === 0 ? c.id : uid('c');
            d.in = a; d.out = b;
            d.duration = (b - a) / v;
            retimeSnapped(p, d);
            if (k > 0) d.transitionIn = null;
            d.keyframes = k === 0 ? d.keyframes : {};
            return d;
        });
        const idx = p.clips.indexOf(c);
        p.clips.splice(idx, 1);
        let t = c.start;
        pieces.forEach((d, k) => { d.start = t + k * 1e-6; t += d.duration; });
        p.clips.push(...pieces);
        removedTime += before - pieces.reduce((s, d) => s + d.duration, 0);
    }
    relayout(p);
    return removedTime;
}

/* ---------- attributes ---------- */

export const ATTRIBUTE_GROUPS = {
    color: ['grade'], effects: ['effects'], transform: ['transform', 'blend'], speed: ['speed', 'reverse'],
    audio: ['audio'], animation: ['anim'], keyframes: ['keyframes'], mask: ['mask'], key: ['key'], text: ['text']
};

export function copyAttributes(clip) {
    const out = {};
    for (const [g, keys] of Object.entries(ATTRIBUTE_GROUPS)) {
        const part = {};
        let any = false;
        for (const k of keys) if (clip[k] !== undefined) { part[k] = deepClone(clip[k]); any = true; }
        if (any) out[g] = part;
    }
    return out;
}

export function pasteAttributes(p, ids, bundle, groups) {
    const which = groups || Object.keys(bundle);
    for (const id of ids) {
        const c = clipById(p, id);
        if (!c) continue;
        for (const g of which) {
            const part = bundle[g];
            if (!part) continue;
            for (const [k, v] of Object.entries(part)) {
                if (c[k] === undefined && !(g === 'text' && c.text)) continue;
                if (k === 'text' && c.text) {
                    const content = c.text.content;
                    c.text = { ...deepClone(v), content };
                } else c[k] = deepClone(v);
                if (g === 'effects') c.effects = c.effects.map((e) => ({ ...e, id: uid('e') }));
            }
            if (g === 'speed') retimeSnapped(p, c);
        }
    }
    relayout(p);
}

/* ---------- markers ---------- */
export function addMarker(p, t, fields = {}) {
    const m = { id: uid('mk'), t: toFrame(t, p.canvas.fps), label: '', color: '#22d3d1', note: '', status: 'open', ...fields };
    p.markers.push(m);
    p.markers.sort((a, b) => a.t - b.t);
    return m;
}

/* ---------- layouts (split screen, collage, picture-in-picture) ---------- */

export const LAYOUTS = {
    full: { label: 'Full frame', cells: [null] },
    split2: { label: 'Top / bottom', cells: [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 1, h: 0.5 }] },
    side2: { label: 'Side by side', cells: [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }] },
    rows3: { label: 'Three rows', cells: [0, 1, 2].map((i) => ({ x: 0, y: i / 3, w: 1, h: 1 / 3 })) },
    grid4: { label: '2 x 2 grid', cells: [0, 1, 2, 3].map((i) => ({ x: (i % 2) / 2, y: Math.floor(i / 2) / 2, w: 0.5, h: 0.5 })) },
    pip: { label: 'Reaction (PiP)', cells: [null, { x: 0.56, y: 0.06, w: 0.38, h: 0.28, round: 0.12 }] },
    duet: { label: 'Duet', cells: [{ x: 0, y: 0.2, w: 0.5, h: 0.6 }, { x: 0.5, y: 0.2, w: 0.5, h: 0.6 }] },
    beforeAfter: { label: 'Before / after', cells: [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }] }
};

/** Put the given clips into the cells of a layout, stacking overlays. */
export function applyLayout(p, ids, key) {
    const L = LAYOUTS[key];
    if (!L) return;
    ids.forEach((id, i) => {
        const c = clipById(p, id);
        if (!c || !c.transform) return;
        const cell = L.cells[i % L.cells.length];
        c.transform.cell = cell ? { ...cell } : null;
        c.transform.x = 0; c.transform.y = 0; c.transform.scale = 1; c.transform.rotation = 0;
    });
}

/* ---------- layering ---------- */

/** Stacking position of a track among the visual tracks: 0 is the top. */
const visualTracks = (p) => p.tracks.filter((t) => t.kind !== 'audio');

/**
 * Change which layer a clip draws on. Layer order is track order (a track
 * nearer the top of the list draws over the ones below it), so moving a
 * clip forward means moving it just above the next clip it overlaps: onto
 * an existing track when that one accepts the clip and has room, otherwise
 * onto a new track inserted there. Clips that do not overlap in time are
 * not "in the way", so they do not count.
 * Main-track clips are the base layer and stay put. A track the move
 * leaves empty is removed, so repeated presses do not pile up lanes.
 * op: 'front' | 'forward' | 'backward' | 'back'. Returns ids moved.
 */
export function arrangeLayer(p, ids, op) {
    const main = mainTrack(p);
    const moved = [];
    const list = ids.map((id) => clipById(p, id)).filter((c) => c && c.trackId !== main.id && trackKindFor(c.kind) !== 'audio');
    // forward/front: handle the topmost first so clips keep their relative order
    const vi = (c) => visualTracks(p).findIndex((t) => t.id === c.trackId);
    list.sort((a, b) => (op === 'front' || op === 'forward' ? vi(a) - vi(b) : vi(b) - vi(a)));
    for (const c of list) {
        // effect rows (adjustment layers, effects) stay above content: they
        // act on everything under them, so content never jumps over them
        const fx = c.kind === 'effect' || c.kind === 'adjustment';
        const vis = visualTracks(p).filter((t) => fx ? t.kind === 'effect' || t.kind === 'main' : t.kind !== 'effect');
        const from = trackById(p, c.trackId);
        const fi = vis.indexOf(from), mi = vis.indexOf(main);
        const fits = (t) => t && t !== from && t.kind !== 'main' && !t.locked && TRACK_ACCEPTS[t.kind].includes(c.kind) && isFree(p, t.id, c.start, c.start + c.duration, new Set([c.id]));
        // only clips that overlap this one in time are "in the way"
        const blocks = (t) => p.clips.some((x) => x.trackId === t.id && x.id !== c.id && x.start < c.start + c.duration - 1e-6 && x.start + x.duration > c.start + 1e-6);
        const above = vis.slice(0, fi).filter(blocks), below = vis.slice(fi + 1, mi).filter(blocks);
        let target = null, insertAt = -1;
        if (op === 'forward' || op === 'front') {
            if (!above.length) continue;                            // already over everything it touches
            const over = op === 'front' ? above[0] : above.at(-1);  // the blocker to go above
            const bi = vis.indexOf(over);
            if (bi > 0 && fits(vis[bi - 1]) && (op === 'forward' || bi - 1 === 0)) target = vis[bi - 1];
            else insertAt = p.tracks.indexOf(over);
        } else if (op === 'backward' || op === 'back') {
            if (!below.length) continue;
            const under = op === 'back' ? below.at(-1) : below[0];
            const bi = vis.indexOf(under);
            if (bi + 1 < mi && fits(vis[bi + 1]) && (op === 'backward' || bi + 1 === mi - 1)) target = vis[bi + 1];
            else insertAt = p.tracks.indexOf(under) + 1;
        } else continue;
        if (!target) {
            target = createTrack(trackKindFor(c.kind));
            p.tracks.splice(insertAt, 0, target);
        }
        c.trackId = target.id;
        moved.push(c.id);
        if (!p.clips.some((x) => x.trackId === from.id) && !from.locked) p.tracks.splice(p.tracks.indexOf(from), 1);
    }
    return moved;
}

/* ---------- fades ---------- */

/**
 * Fade clips in and/or out: a visual fade through the clip's in/out
 * animation and, for clips with sound, the audio fade. `seconds` is capped
 * at half the clip so an in and an out fade never overlap.
 */
export function fadeClips(p, ids, { fadeIn = true, fadeOut = true, seconds = 0.5 } = {}) {
    for (const id of ids) {
        const c = clipById(p, id);
        if (!c) continue;
        const d = Math.max(0, Math.min(seconds, c.duration / 2));
        if (c.anim) {
            if (fadeIn) c.anim.in = { ...c.anim.in, type: d > 0 ? 'fade' : 'none', duration: d || c.anim.in.duration };
            if (fadeOut) c.anim.out = { ...c.anim.out, type: d > 0 ? 'fade' : 'none', duration: d || c.anim.out.duration };
        }
        if (c.audio) {
            if (fadeIn) c.audio.fadeIn = d;
            if (fadeOut) c.audio.fadeOut = d;
        }
    }
}

/** Add an effect (catalogue defaults) to every clip in `ids` that takes effects. */
export function addEffect(p, ids, effectId, catalog) {
    const d = catalog[effectId];
    if (!d) return 0;
    let n = 0;
    for (const id of ids) {
        const x = clipById(p, id);
        if (!x || !Array.isArray(x.effects)) continue;
        const params = {};
        for (const [k, pd] of Object.entries(d.params)) params[k] = pd.def;
        x.effects.push({ id: effectId, uid: uid('e'), enabled: true, params });
        n++;
    }
    return n;
}

/** Remove every effect (and the effects' keyframes) from the clips. */
export function clearEffects(p, ids) {
    for (const id of ids) {
        const x = clipById(p, id);
        if (!x || !Array.isArray(x.effects)) continue;
        x.effects = [];
        for (const k of Object.keys(x.keyframes || {})) if (k.startsWith('effects.')) delete x.keyframes[k];
    }
}

/** Current fade lengths of a clip (0 = none), visual fade first, else audio. */
export function fadeState(c) {
    const v = (a) => (a && a.type === 'fade' ? a.duration : 0);
    return {
        in: c.anim ? v(c.anim.in) : (c.audio ? c.audio.fadeIn || 0 : 0),
        out: c.anim ? v(c.anim.out) : (c.audio ? c.audio.fadeOut || 0 : 0)
    };
}

/* ---------- loop to fill ---------- */

/**
 * Extend a media clip past the end of its source by repeating it: copies of
 * the clip go end to end on the same track until `until` (seconds on the
 * timeline), the last one trimmed to fit, all grouped with the original so
 * they move together. Stops early at the next clip on the track. Each seam
 * gets a short audio crossfade so the loop point does not click.
 * Returns the ids of the copies.
 */
export function loopToFill(p, id, until, { seam = 0.02 } = {}) {
    const c = clipById(p, id);
    if (!c || !hasSourceRange(c) || c.freeze || c.trackId === mainTrack(p).id) return [];
    const f = frame(p);
    const next = clipsOn(p, c.trackId).find((x) => x.id !== c.id && x.start >= c.start + c.duration - 1e-6);
    const limit = Math.min(until, next ? next.start : Infinity);
    if (limit - (c.start + c.duration) < f) return [];
    c.group = c.group || uid('g');
    if (c.audio) c.audio.fadeOut = Math.max(c.audio.fadeOut || 0, seam);
    const made = [];
    let at = c.start + c.duration;
    while (limit - at >= f && made.length < 500) {
        const k = deepClone(c);
        k.id = uid('c');
        k.start = toFrame(at, p.canvas.fps);
        k.transitionIn = null;
        if (k.linkTo) k.linkOffset = (c.linkOffset || 0) + (k.start - c.start);
        if (k.audio) { k.audio.fadeIn = seam; k.audio.fadeOut = seam; }
        const room = limit - k.start;
        if (room < k.duration - 1e-6) {
            const v = meanSpeed(k);
            k.duration = toFrame(room, p.canvas.fps);
            if (!k.reverse) k.out = k.in + k.duration * v; else k.in = k.out - k.duration * v;
            if (k.anim) k.anim.out = { ...k.anim.out };
        }
        if (k.duration < f) break;
        p.clips.push(k);
        made.push(k.id);
        at = k.start + k.duration;
    }
    return made;
}
