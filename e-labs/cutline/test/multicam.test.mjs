/* Multicam live switching (v1.8, D48): a switch is a cut on the program track,
   cut from the angle's own media at its synced source time; later switches
   trim earlier ones; a re-pass overwrites from where it starts; the plan
   draws the program angle. */

import { group, check, checkNear } from './harness.mjs';
import { createProject, createClip, mainTrack } from '../src/engine/project.js';
import { insertOnMain, placeClip, addTrack, relayout } from '../src/engine/timeline.js';
import { tagAngles, angleGroup, switchAngle, programAngleAt } from '../src/engine/multicam.js';
import { planFrame } from '../src/engine/frameplan.js';

/** Angle 1 on main (0..10 s of m1), angle 2 starts 0.5 s into its file, angle 3 covers 1..8 s of the timeline. */
function scene() {
    const p = createProject();
    p.canvas.fps = 30;
    for (const [id, d] of [['m1', 10], ['m2', 12], ['m3', 9]]) p.media[id] = { id, kind: 'video', name: id, duration: d, fps: 30, width: 1080, height: 1920, hasAudio: true };
    const a1 = createClip('video', { mediaId: 'm1', in: 0, out: 10 }); a1.duration = 10;
    insertOnMain(p, [a1], 0);
    const t2 = addTrack(p, 'video', 'Angle 2'), t3 = addTrack(p, 'video', 'Angle 3');
    const a2 = createClip('video', { mediaId: 'm2', in: 0.5, out: 10.5 }); a2.duration = 10; placeClip(p, a2, 0, t2.id);
    const a3 = createClip('video', { mediaId: 'm3', in: 2, out: 9 }); a3.duration = 7; placeClip(p, a3, 1, t3.id);
    relayout(p);
    tagAngles(p, [a1.id, a2.id, a3.id]);
    return { p, a1, a2, a3, t2, t3 };
}
const prog = (p) => p.clips.filter((c) => c.multicam && c.multicam.program).sort((a, b) => a.start - b.start);
const shown = (p, T) => {
    const ops = planFrame(p, T).ops.filter((o) => o.op === 'layer' && o.layer.source);
    const top = ops.at(-1);
    return top ? { media: top.layer.source.mediaId, time: top.layer.source.time } : null;
};

export default function run() {
    group('multicam: live switching (D48)');
    {
        const { p, t2, t3 } = scene();
        const g = angleGroup(p, 2);
        check('sync tags a group of three angles', g && g.count === 3 && g.start === 0 && g.end === 10 && !g.program);
        const r = switchAngle(p, 2, 2.01);
        check('first switch makes a program track above the angles', !r.error && !!angleGroup(p, 2).program);
        const pt = angleGroup(p, 2).program;
        check('the program track sits above every angle track', p.tracks.indexOf(pt) < p.tracks.indexOf(t2) && p.tracks.indexOf(pt) < p.tracks.indexOf(t3));
        check('angle tracks stop drawing; main keeps playing', t2.hidden && t3.hidden && !mainTrack(p).hidden);
        let P = prog(p);
        check('before the switch the program plays angle 1, then angle 2', P.length === 2 && P[0].multicam.angle === 1 && P[1].multicam.angle === 2, P.map((c) => c.multicam.angle).join());
        checkNear('the switch lands on a frame', P[1].start, 2, 1e-9);
        checkNear('angle 2 enters at its synced source time', P[1].in, 2.5, 1e-9);
        check('program clips are silent (sound stays on the reference)', P.every((c) => c.audio.mute));
        switchAngle(p, 3, 4);
        P = prog(p);
        check('a later switch trims the earlier cut', P.length === 3 && Math.abs(P[1].start + P[1].duration - 4) < 1e-9 && P[2].multicam.angle === 3);
        checkNear('angle 3 enters at its synced source time', P[2].in, 2 + 3, 1e-9);
        checkNear('angle 3 runs to the end of its footage', P[2].start + P[2].duration, 8, 1e-9);
        check('the plan draws the program angle', shown(p, 3).media === 'm2' && shown(p, 5).media === 'm3' && shown(p, 1).media === 'm1');
        checkNear('...at the synced moment', shown(p, 5).time, 6, 1e-6);
        check('programAngleAt reads the cut', programAngleAt(p, 1) === 1 && programAngleAt(p, 3) === 2 && programAngleAt(p, 6) === 3);
        // a second pass starting earlier records over what follows
        switchAngle(p, 1, 3);
        P = prog(p);
        check('a re-pass overwrites from where it starts', P.length === 3 && P[2].multicam.angle === 1 && Math.abs(P[1].start + P[1].duration - 3) < 1e-9, P.map((c) => `${c.multicam.angle}@${c.start}`).join());
        checkNear('back on angle 1 to the end of the group', P[2].start + P[2].duration, 10, 1e-9);
        const before = JSON.stringify(p);
        const bad = switchAngle(p, 3, 9);
        check('an angle without footage at the playhead is refused', !!bad.error && /no footage/.test(bad.error) && JSON.stringify(p) === before);
        check('a missing angle number is refused', !!switchAngle(p, 4, 2).error && JSON.stringify(p) === before);
        check('outside the group is refused', !!switchAngle(p, 2, 11).error);
        const none = createProject();
        check('no group: a clear refusal', /Sync by audio/.test(switchAngle(none, 1, 0).error));
        const q = scene().p;
        switchAngle(q, 2, 0);
        check('a switch at the very start needs no angle 1 lead-in', prog(q).length === 1 && prog(q)[0].start === 0);
    }
}
