import { group, check, checkNear } from './harness.mjs';
import { createProject, createClip, createMedia, validateProject, migrate, projectDuration, renderOrder, mainTrack } from '../src/engine/project.js';
import { curveIntegral, curveValue, sourceTime, localTimeForSource, retime, meanSpeed, speedAt, SPEED_PRESETS, applyPresetOnBeat } from '../src/engine/time.js';
import { cubicBezier, evalKeyframes, setKeyframe, splitKeyframes, animState, modulation, EASINGS } from '../src/engine/keyframes.js';
import * as TL from '../src/engine/timeline.js';
import { parseTimecode, timecode } from '../src/engine/util.js';

function project(n = 3, dur = 10) {
    const p = createProject();
    const clips = [];
    for (let i = 0; i < n; i++) {
        const m = createMedia({ name: `m${i}`, kind: 'video', duration: dur, width: 1080, height: 1920, fps: 30 });
        p.media[m.id] = m;
        clips.push(createClip('video', { mediaId: m.id, in: 0, out: 2 + i }));
    }
    TL.insertOnMain(p, clips);
    return { p, clips };
}

export default function run() {
    group('typed timecode (transport jump)');
    {
        const P = (s, now = 10) => parseTimecode(s, 30, now);
        checkNear('seconds', P('12.5'), 12.5, 1e-9);
        checkNear('decimal comma', P('12,5'), 12.5, 1e-9);
        checkNear('m:ss', P('1:04'), 64, 1e-9);
        checkNear('h:mm:ss', P('1:02:04'), 3724, 1e-9);
        checkNear('display form m:ss.ff reads frames', P('1:04.15'), 64.5, 1e-9);
        checkNear('frames', P('90f'), 3, 1e-9);
        checkNear('relative +', P('+2'), 12, 1e-9);
        checkNear('relative -', P('-0.5'), 9.5, 1e-9);
        checkNear('relative frames', P('+15f'), 10.5, 1e-9);
        check('round trip with timecode()', [0, 1 / 30, 7.4, 64.5, 3725 + 29 / 30].every((t) => Math.abs(P(timecode(t, 30)) - Math.round(t * 30) / 30) < 1e-9));
        check('rejects nonsense', [null, '', 'abc', '1:75', '1:04.40', '1::2', '1.2.3'].every((s) => P(s) === null), JSON.stringify([null, '', 'abc', '1:75', '1:04.40', '1::2', '1.2.3'].map((s) => P(s))));
    }

    group('time: speed mapping');
    {
        const pts = [[0, 1], [0.5, 3], [1, 1]];
        checkNear('curve integral (trapezoids)', curveIntegral(pts, 1), 2, 1e-12);
        checkNear('curve integral half', curveIntegral(pts, 0.5), 1, 1e-12);
        checkNear('curve value mid-segment', curveValue(pts, 0.25), 2, 1e-12);
        const c = createClip('video', { in: 2, out: 6, speed: { mode: 'constant', value: 2 } });
        retime(c);
        checkNear('constant 2x halves duration', c.duration, 2, 1e-12);
        checkNear('source at 1s at 2x', sourceTime(c, 1), 4, 1e-12);
        checkNear('inverse map', localTimeForSource(c, 5), 1.5, 1e-12);
        check('inverse outside range is null', localTimeForSource(c, 7) === null);
        c.reverse = true;
        checkNear('reverse starts at out', sourceTime(c, 0), 6, 1e-12);
        checkNear('reverse inverse', localTimeForSource(c, 5), 0.5, 1e-12);
        check('reverse speed is negative', speedAt(c, 0.3) === -2);
        const k = createClip('video', { in: 0, out: 4, speed: { mode: 'curve', points: pts } });
        retime(k);
        checkNear('curve keeps source range: D = span / mean', k.duration, 2, 1e-12);
        checkNear('curve source at end == out', sourceTime(k, k.duration), 4, 1e-12);
        checkNear('curve source at middle', sourceTime(k, 1), 2, 1e-12);
        checkNear('curve inverse (bisection)', localTimeForSource(k, 2), 1, 1e-9);
        // round trip at many points
        let worst = 0;
        for (let i = 1; i < 50; i++) { const t = (i / 50) * k.duration; worst = Math.max(worst, Math.abs(localTimeForSource(k, sourceTime(k, t)) - t)); }
        check('curve forward/inverse round trip < 1 µs', worst < 1e-6, `worst ${worst}`);
        for (const [key, pr] of Object.entries(SPEED_PRESETS)) {
            check(`preset ${key} spans [0,1] with positive speeds`, pr.points[0][0] === 0 && pr.points[pr.points.length - 1][0] === 1 && pr.points.every(([, v]) => v > 0));
        }
        const h = createClip('video', { start: 10, in: 0, out: 6 });
        retime(h);
        applyPresetOnBeat(h, 'hero', 11.5);
        // the slowest stretch of the warped curve should be centred on the beat
        const pts2 = h.speed.points;
        let slow = 0, vmin = Infinity;
        for (let i = 0; i < pts2.length - 1; i++) { const u = (pts2[i][0] + pts2[i + 1][0]) / 2; const v = curveValue(pts2, u); if (v < vmin) { vmin = v; slow = u; } }
        checkNear('ramp event lands on the beat', h.start + slow * h.duration, 11.5, 0.05);
    }

    group('keyframes and easing');
    {
        const ease = cubicBezier(0.42, 0, 0.58, 1);
        checkNear('bezier ease-in-out symmetric at 0.5', ease(0.5), 0.5, 1e-6);
        checkNear('bezier endpoints', ease(0) + ease(1), 1, 1e-12);
        const lin = cubicBezier(0, 0, 1, 1);
        checkNear('bezier (0,0,1,1) is linear', lin(0.3), 0.3, 1e-6);
        // CSS 'ease' (0.25,0.1,0.25,1) at x=0.25 is ~0.4085 (known value)
        checkNear('CSS ease at 0.25', cubicBezier(0.25, 0.1, 0.25, 1)(0.25), 0.4085, 0.002);
        check('bounce ends at 1', Math.abs(EASINGS.bounce.fn(1) - 1) < 1e-9);
        const kfs = [{ t: 0, v: 0, ease: 'linear' }, { t: 2, v: 10, ease: 'hold' }, { t: 4, v: 20 }];
        checkNear('linear segment', evalKeyframes(kfs, 1), 5, 1e-12);
        checkNear('hold segment holds', evalKeyframes(kfs, 3.9), 10, 1e-12);
        checkNear('after last key', evalKeyframes(kfs, 9), 20, 1e-12);
        checkNear('array values interpolate', evalKeyframes([{ t: 0, v: [0, 0], ease: 'linear' }, { t: 1, v: [2, 4] }], 0.5)[1], 2, 1e-12);
        const clip = { keyframes: {} };
        setKeyframe(clip, 'transform.x', 1, 0.2);
        setKeyframe(clip, 'transform.x', 0, 0);
        setKeyframe(clip, 'transform.x', 1, 0.3);
        check('keyframes stay sorted and dedupe', clip.keyframes['transform.x'].length === 2 && clip.keyframes['transform.x'][1].v === 0.3);
        const [L, R] = splitKeyframes({ a: [{ t: 0, v: 0, ease: 'linear' }, { t: 4, v: 8, ease: 'linear' }] }, 1, 3);
        checkNear('split: left boundary value', L.a[L.a.length - 1].v, 2, 1e-12);
        checkNear('split: right starts with same value', R.a[0].v, 2, 1e-12);
        checkNear('split: right keys shifted', R.a[1].t, 3, 1e-12);
        const st = animState({ duration: 2, anim: { in: { type: 'fade', duration: 0.5 }, out: { type: 'none' }, loop: { type: 'none' } } }, 0);
        checkNear('fade-in starts transparent', st.opacity, 0, 1e-9);
        const beat = modulation({ source: 'beat', amount: 1, decay: 0.2 }, 1.0, { beats: [0.5, 1.0] });
        checkNear('beat modulation peaks on beat', beat, 1, 1e-9);
        const later = modulation({ source: 'beat', amount: 1, decay: 0.2 }, 1.2, { beats: [0.5, 1.0] });
        checkNear('beat modulation decays', later, Math.exp(-1), 1e-9);
    }

    group('timeline: magnetic main track');
    {
        const { p, clips } = project(3);
        const main = TL.mainClips(p);
        check('three clips packed', main.length === 3);
        checkNear('second starts where first ends', main[1].start, 2, 1e-9);
        checkNear('project duration', projectDuration(p), 2 + 3 + 4, 1e-9);
        check('valid project', validateProject(p).length === 0, validateProject(p).join('; '));

        const right = TL.splitClip(p, clips[1].id, 3.5);
        check('split creates a clip', !!right);
        checkNear('left keeps start', clips[1].duration, 1.5, 1e-9);
        checkNear('right in = left out', right.in, clips[1].out, 1e-9);
        checkNear('duration preserved by split', projectDuration(p), 9, 1e-9);

        TL.deleteClips(p, [clips[0].id]);
        checkNear('delete ripples', TL.mainClips(p)[0].start, 0, 1e-9);
        checkNear('duration after delete', projectDuration(p), 7, 1e-9);

        // trim the head of the (now) first clip by 0.5s: in moves, later clips pull left
        const first = TL.mainClips(p)[0];
        TL.trimClip(p, first.id, 'start', first.start + 0.5);
        checkNear('head trim moves in point', first.in, 0.5, 1e-9);
        checkNear('head trim ripples (main stays packed)', TL.mainClips(p)[1].start, 1.0, 1e-9);

        // trim the tail beyond the media: clamps to available footage
        const last = TL.mainClips(p).at(-1);
        TL.trimClip(p, last.id, 'end', last.start + 100);
        checkNear('tail trim clamps to media', last.out, 10, 1e-6);

        // roll keeps total duration
        const before = projectDuration(p);
        const [a, b] = TL.mainClips(p);
        TL.rollEdit(p, a.id, b.id, a.start + a.duration + 0.2);
        checkNear('roll keeps total duration', projectDuration(p), before, 1e-9);

        // slip keeps timing
        const s0 = b.start, d0 = b.duration, in0 = b.in;
        TL.slipEdit(p, b.id, 1.0);
        check('slip keeps position and length', b.start === s0 && Math.abs(b.duration - d0) < 1e-9 && Math.abs(b.in - in0 - 1) < 1e-9);
    }

    group('timeline: slide, move, linked clips');
    {
        const { p, clips } = project(3);
        const total = projectDuration(p);
        TL.slideEdit(p, clips[1].id, 0.5);
        checkNear('slide keeps total duration', projectDuration(p), total, 1e-9);
        checkNear('slide moves the clip', clips[1].start, 2.5, 1e-9);
        // move clip 2 to the front
        TL.moveClip(p, clips[2].id, 0);
        check('reorder on magnetic main', TL.mainClips(p)[0].id === clips[2].id);
        // music linked to clip index 1 follows when earlier footage is deleted
        const music = createClip('audio', { mediaId: clips[0].mediaId, in: 0, out: 2 });
        TL.placeClip(p, music, TL.mainClips(p)[1].start + 0.3);
        TL.linkToMain(p, music.id);
        const anchor = p.clips.find((c) => c.id === music.linkTo);
        TL.deleteClips(p, [TL.mainClips(p)[0].id]);
        checkNear('linked clip follows its anchor', music.start - anchor.start, 0.3, 1e-9);
        // overlay placement finds a free lane
        const s1 = createClip('sticker'); s1.duration = 2;
        const s2 = createClip('sticker'); s2.duration = 2;
        TL.placeClip(p, s1, 1); TL.placeClip(p, s2, 1.5);
        check('overlapping overlays go to different tracks', s1.trackId !== s2.trackId);
        check('render order puts main first', renderOrder(p)[0].kind === 'main');
    }

    group('timeline: freeze, detach, transitions, attributes');
    {
        const { p, clips } = project(2);
        const fz = TL.freezeFrame(p, clips[0].id, 1.0, 1.5);
        check('freeze inserted', fz && fz.freeze && Math.abs(fz.in - 1.0) < 1e-9);
        checkNear('freeze adds its duration', projectDuration(p), 2 + 3 + 1.5, 1e-9);
        const a = TL.detachAudio(p, clips[1].id);
        check('detached audio on audio track', a && p.tracks.find((t) => t.id === a.trackId).kind === 'audio');
        check('video marked detached', clips[1].audio.detached === true);
        TL.setTransition(p, clips[1].id, { type: 'dissolve', duration: 10 });
        check('transition clamped to neighbours', clips[1].transitionIn.duration <= Math.min(clips[1].duration, 3) + 1e-9);
        TL.setTransition(p, TL.mainClips(p)[0].id, { type: 'dissolve', duration: 0.5 });
        check('no transition into the first clip', TL.mainClips(p)[0].transitionIn === null);
        clips[0].grade.exposure = 0.7;
        const bundle = TL.copyAttributes(clips[0]);
        TL.pasteAttributes(p, [clips[1].id], bundle, ['color']);
        check('paste color attributes', clips[1].grade.exposure === 0.7);
        check('paste does not touch speed', clips[1].speed.value === 1);
    }

    group('timeline: source-range removal and beats');
    {
        const { p, clips } = project(1, 20);
        const c = clips[0];
        TL.trimClip(p, c.id, 'end', 10);
        const removed = TL.removeSourceRanges(p, c.mediaId, [[2, 3], [5, 5.5]]);
        checkNear('removed time', removed, 1.5, 1 / 30 + 1e-9);
        checkNear('main shrinks by removed time', projectDuration(p), 8.5, 1 / 30 + 1e-9);
        check('three pieces remain', TL.mainClips(p).length === 3);
        const m = p.media[c.mediaId];
        m.analysis.beats = { times: [0, 0.5, 1, 1.5, 2.5, 3.5], downbeats: [0, 2.5] };
        const music = createClip('audio', { mediaId: c.mediaId, in: 0, out: 4 });
        TL.placeClip(p, music, 1);
        const { beats } = TL.timelineBeats(p);
        // the main-track video also carries the analysis; beats from both merge
        check('beats mapped to timeline', beats.includes(1) && beats.includes(3.5));
        const cands = TL.snapCandidates(p, { beats });
        const s = TL.snapTime(cands, 1.52, 0.05);
        checkNear('snaps to nearby beat', s.t, 1.5, 1e-9);
    }

    group('timeline: auto-cut to beats');
    {
        const p = createProject();
        const srcs = [];
        for (let i = 0; i < 3; i++) { const m = createMedia({ kind: 'video', duration: 6 }); p.media[m.id] = m; srcs.push({ mediaId: m.id }); }
        const beats = Array.from({ length: 17 }, (_, i) => i * 0.5);
        const made = TL.autoCutToBeats(p, srcs, beats, { pattern: [2, 1, 1] });
        check('slots created', made.length > 5);
        let onBeat = true;
        for (const c of TL.mainClips(p)) if (!beats.some((b) => Math.abs(b - c.start) < 1 / 60)) onBeat = false;
        check('every cut lands on a beat', onBeat);
        check('migrate keeps a valid project', validateProject(migrate(p)).length === 0);
        check('main track exists', !!mainTrack(p));
    }

    group('timeline: clip menu effects and fades (v1.3)');
    {
        const { p, clips } = project(2);
        const EFX = { blur: { label: 'Blur', group: 'Blur', params: { amount: { def: 0.35 } } } };
        const n = TL.addEffect(p, [clips[0].id, clips[1].id], 'blur', EFX);
        check('effect added to each selected clip', n === 2 && clips.every((c) => c.effects.at(-1).id === 'blur' && c.effects.at(-1).params.amount === 0.35));
        check('unknown effect adds nothing', TL.addEffect(p, [clips[0].id], 'nope', EFX) === 0);
        clips[0].keyframes['effects.0.params.amount'] = [{ t: 0, v: 0.2 }];
        TL.clearEffects(p, [clips[0].id]);
        check('clear removes effects and their keyframes', clips[0].effects.length === 0 && !clips[0].keyframes['effects.0.params.amount'] && clips[1].effects.length === 1);
        check('no fades to start with', TL.fadeState(clips[0]).in === 0 && TL.fadeState(clips[0]).out === 0);
        TL.fadeClips(p, [clips[0].id], { fadeOut: false, seconds: 0.5 });
        const f = TL.fadeState(clips[0]);
        check('fade state reads the fade in', Math.abs(f.in - 0.5) < 1e-9 && f.out === 0, JSON.stringify(f));
        TL.fadeClips(p, [clips[0].id], { fadeIn: false, seconds: 9 });
        checkNear('fade out capped at half the clip', TL.fadeState(clips[0]).out, clips[0].duration / 2, 1e-9);
    }
}
