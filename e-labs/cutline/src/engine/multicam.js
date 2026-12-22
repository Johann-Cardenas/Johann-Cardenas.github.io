/* ============================================================
   Cutline — multicam (v1.8, D48). "Sync by audio" stacks the angles of
   one moment on their own tracks and tags them { group, angle }. Live
   switching writes the PROGRAM: a video track above the angles, made of
   ordinary clips cut from the angles' own media at their synced source
   times. Switching to angle k at time t trims the program at t and plays
   angle k from t to the end of the group (a later switch trims it in
   turn), so a pass recorded while playing is a row of plain cuts that
   trim, roll and delete like any other. Each switch is one undo step.
   The angle tracks are hidden once a program exists; the main track's
   angle (the reference, angle 1) keeps the sound.
   ============================================================ */

import { clipById, createTrack } from './project.js';
import { trimClip, relayout } from './timeline.js';
import { deepClone, uid, toFrame } from './util.js';

const EPS = 1e-6;

/** Tag the synced clips of one moment as a group: angle numbers follow the order given (the first is angle 1). */
export function tagAngles(p, ids) {
    const group = uid('mc');
    ids.forEach((id, i) => { const c = clipById(p, id); if (c) c.multicam = { group, angle: i + 1 }; });
    return group;
}

/** The group playing at T (or the first group), with its angles and span. null when the project has none. */
export function angleGroup(p, T = 0, group = null) {
    const tagged = p.clips.filter((c) => c.multicam && !c.multicam.program && (!group || c.multicam.group === group));
    if (!tagged.length) return null;
    const here = tagged.find((c) => T >= c.start - EPS && T < c.start + c.duration - EPS) || tagged[0];
    const gid = here.multicam.group;
    const clips = tagged.filter((c) => c.multicam.group === gid);
    const angles = new Map();
    for (const c of clips) { if (!angles.has(c.multicam.angle)) angles.set(c.multicam.angle, []); angles.get(c.multicam.angle).push(c); }
    for (const list of angles.values()) list.sort((a, b) => a.start - b.start);
    const start = Math.min(...clips.map((c) => c.start)), end = Math.max(...clips.map((c) => c.start + c.duration));
    return { group: gid, angles, count: Math.max(...angles.keys()), start, end, program: p.tracks.find((t) => t.program === gid) || null };
}

/** Source time of clip c at timeline time t (constant speed; angles are never retimed by the sync). */
function sourceAt(c, t) {
    const v = (c.speed && c.speed.value) || 1;
    return c.reverse ? c.out - (t - c.start) * v : c.in + (t - c.start) * v;
}

/**
 * Cut the program to `angle` at timeline time t. Returns the program clip made, or { error } (nothing changed)
 * when t is outside the group or the angle has no footage there.
 */
export function switchAngle(p, angle, t, group = null) {
    const chk = checkSwitch(p, angle, t, group);
    if (chk.error) return chk;
    const { g, src } = chk;
    t = chk.t;
    let prog = g.program;
    if (!prog) {
        // a fresh program track directly above the highest angle track; before the first switch it plays angle 1
        prog = createTrack('video', 'Program');
        prog.program = g.group;
        const angleTracks = new Set([...g.angles.values()].flat().map((c) => c.trackId));
        const top = p.tracks.findIndex((tr) => angleTracks.has(tr.id));
        p.tracks.splice(Math.max(0, top), 0, prog);
        // angle tracks that hold nothing but this group's angles stop drawing: the program is what plays
        for (const tr of p.tracks) {
            if (!angleTracks.has(tr.id) || tr.kind === 'main') continue;
            if (p.clips.every((c) => c.trackId !== tr.id || (c.multicam && c.multicam.group === g.group))) tr.hidden = true;
        }
        const first = (g.angles.get(1) || []).find((c) => g.start >= c.start - EPS && g.start < c.start + c.duration - EPS);
        if (first && t > g.start + EPS) p.clips.push(programClip(p, first, 1, g, prog, g.start));
    }
    // overwrite the program from t on: later program cuts go, the one playing at t ends at t
    const onProg = p.clips.filter((c) => c.trackId === prog.id);
    const drop = new Set(onProg.filter((c) => c.start >= t - EPS).map((c) => c.id));
    p.clips = p.clips.filter((c) => !drop.has(c.id));
    const cur = onProg.find((c) => !drop.has(c.id) && t > c.start + EPS && t < c.start + c.duration - EPS);
    if (cur) trimClip(p, cur.id, 'end', t);
    const made = programClip(p, src, angle, g, prog, t);
    p.clips.push(made);
    relayout(p);
    return made;
}

/** Whether a switch to `angle` at t can be made: { error } or { g, src, t } (t on the frame grid). Changes nothing. */
export function checkSwitch(p, angle, t, group = null) {
    const fps = p.canvas.fps;
    t = toFrame(t, fps);
    const g = angleGroup(p, t, group);
    if (!g) return { error: 'No synced angles here. Select the clips of one moment and use Sync by audio first.' };
    if (t < g.start - EPS || t > g.end - 1 / fps + EPS) return { error: 'The playhead is outside the synced angles.' };
    const src = (g.angles.get(angle) || []).find((c) => t >= c.start - EPS && t < c.start + c.duration - EPS);
    if (!src) return { error: g.angles.has(angle) ? `Angle ${angle} has no footage at this moment.` : `There is no angle ${angle} (this group has ${g.count}).` };
    return { g, src, t };
}

/** A program clip: angle `angle`'s media from timeline time t to the end of that angle's footage (or the group). */
function programClip(p, src, angle, g, prog, t) {
    const c = deepClone(src);
    c.id = uid('c');
    c.trackId = prog.id;
    c.linkTo = null;
    c.transitionIn = null;
    c.keyframes = {};
    c.label = `Angle ${angle}`;
    c.multicam = { group: g.group, angle, program: true };
    const end = Math.min(src.start + src.duration, g.end);
    const v = (src.speed && src.speed.value) || 1;
    c.start = t;
    c.duration = toFrame(end - t, p.canvas.fps);
    if (c.reverse) { c.out = sourceAt(src, t); c.in = c.out - c.duration * v; }
    else { c.in = sourceAt(src, t); c.out = c.in + c.duration * v; }
    if (c.audio) c.audio.mute = true;          // the sound stays on the reference angle
    if (c.anim) { c.anim.in = { ...c.anim.in, type: 'none' }; c.anim.out = { ...c.anim.out, type: 'none' }; }
    return c;
}

/** The angle the program shows at T (null before the first switch or outside a program). */
export function programAngleAt(p, T, group = null) {
    const g = angleGroup(p, T, group);
    if (!g || !g.program) return null;
    const c = p.clips.find((x) => x.trackId === g.program.id && T >= x.start - EPS && T < x.start + x.duration - EPS);
    return c ? c.multicam.angle : null;
}
