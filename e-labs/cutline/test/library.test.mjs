/* Motion library, layering, fades and loop-to-fill. */
import { group, check, checkNear } from './harness.mjs';
import { createProject, createClip, createMedia, renderOrder, mainTrack, clipById } from '../src/engine/project.js';
import { animState, ANIM_IN, ANIM_OUT, ANIM_LOOP, ANIM_GROUPS, ANIM_LABELS } from '../src/engine/keyframes.js';
import { planFrame } from '../src/engine/frameplan.js';
import * as TL from '../src/engine/timeline.js';

function base() {
    const p = createProject();
    const m = createMedia({ name: 'v', kind: 'video', duration: 20, width: 1080, height: 1920, fps: 30 });
    p.media[m.id] = m;
    TL.insertOnMain(p, [createClip('video', { mediaId: m.id, in: 0, out: 10 })]);
    return p;
}
const layerIds = (p, T) => planFrame(p, T, { width: 1080, height: 1920 }).ops.filter((o) => o.op === 'layer').map((o) => o.layer.clipId);

export default function run() {
    group('library: animation presets');
    {
        const every = new Set([...ANIM_IN, ...ANIM_OUT, ...ANIM_LOOP]);
        check('every preset has a label', [...every].every((k) => ANIM_LABELS[k]));
        const grouped = Object.values(ANIM_GROUPS).flat();
        check('every in-preset is in a library group', ANIM_IN.filter((k) => k !== 'none').every((k) => grouped.includes(k)));
        check('groups only list known presets', grouped.every((k) => ANIM_IN.includes(k)));
        // At the end of an entrance every preset must be at rest, or clips would jump when it ends.
        let rest = true, moved = true;
        for (const type of ANIM_IN.filter((k) => k !== 'none')) {
            const c = createClip('text', { duration: 4, anim: { in: { type, duration: 0.5 }, out: { type: 'none', duration: 0.4 }, loop: { type: 'none', period: 1.2 } } });
            const a = animState(c, 0.5), z = animState(c, 0.05);
            const atRest = Math.abs(a.dx) < 1e-6 && Math.abs(a.dy) < 1e-6 && Math.abs(a.scale - 1) < 1e-3 && Math.abs(a.rot) < 1e-3 && Math.abs(a.rx) < 1e-3 && Math.abs(a.ry) < 1e-3 && a.opacity > 0.999 && a.blur < 1e-6 && a.reveal >= 1 - 1e-9 && a.wipe >= 1 - 1e-9;
            if (!atRest) { rest = false; console.log('  not at rest:', type, a); }
            const changed = Math.abs(z.dx) + Math.abs(z.dy) + Math.abs(z.scale - 1) + Math.abs(z.rot) + Math.abs(z.rx) + Math.abs(z.ry) + (1 - z.opacity) + z.blur + (1 - z.reveal) + (1 - z.wipe) > 1e-3;
            if (!changed) { moved = false; console.log('  no motion:', type); }
        }
        check('every entrance ends at rest', rest);
        check('every entrance moves something early on', moved);
        let restOut = true;
        for (const type of ANIM_OUT.filter((k) => k !== 'none')) {
            const c = createClip('text', { duration: 4, anim: { in: { type: 'none', duration: 0.4 }, out: { type, duration: 0.5 }, loop: { type: 'none', period: 1.2 } } });
            const a = animState(c, 3.5);
            if (!(Math.abs(a.dx) < 1e-6 && Math.abs(a.scale - 1) < 1e-3 && a.opacity > 0.999 && Math.abs(a.rx) < 1e-3)) { restOut = false; console.log('  exit not at rest at start:', type, a); }
        }
        check('every exit starts at rest', restOut);
        const g = createClip('text', { duration: 4, anim: { in: { type: 'glitch', duration: 1 }, out: { type: 'none', duration: 0.4 }, loop: { type: 'none', period: 1.2 } } });
        check('glitch is deterministic', JSON.stringify(animState(g, 0.37)) === JSON.stringify(animState(g, 0.37)));
        const f = createClip('text', { duration: 4, anim: { in: { type: 'flipY', duration: 1 }, out: { type: 'none', duration: 0.4 }, loop: { type: 'none', period: 1.2 } } });
        f.text.content = 'Hi';
        const p = base(); p.clips.push(f); f.trackId = TL.addTrack(p, 'text').id;
        const L = planFrame(p, 0.25, { width: 1080, height: 1920 }).ops.find((o) => o.op === 'layer' && o.layer.clipId === f.id);
        check('flip reaches the 3D transform', L && Math.abs(L.layer.transform.rotY) > 10);
    }

    group('library: layering');
    {
        const p = base();
        const a = createClip('shape', { duration: 4 }), b = createClip('shape', { duration: 4 });
        TL.placeClip(p, a, 1); TL.placeClip(p, b, 1);
        check('two overlapping shapes sit on two tracks', a.trackId !== b.trackId);
        const top = () => layerIds(p, 2).at(-1);
        const firstTop = top();
        const under = firstTop === a.id ? b : a;
        TL.arrangeLayer(p, [under.id], 'front');
        check('bring to front draws it last', top() === under.id);
        TL.arrangeLayer(p, [under.id], 'back');
        check('send to back puts it under the other', top() !== under.id);
        const ids = layerIds(p, 2);
        check('send to back keeps it above the main clip', ids[0] !== under.id && ids.indexOf(under.id) === 1);
        TL.arrangeLayer(p, [under.id], 'forward');
        check('bring forward swaps one step', top() === under.id);
        const nTracks = p.tracks.length;
        for (let i = 0; i < 6; i++) { TL.arrangeLayer(p, [under.id], 'forward'); TL.arrangeLayer(p, [under.id], 'backward'); }
        check('repeated moves do not pile up empty tracks', p.tracks.length <= nTracks + 1);
        check('no empty visual tracks left besides main', p.tracks.filter((t) => t.kind !== 'audio' && t.kind !== 'main').every((t) => p.clips.some((c) => c.trackId === t.id)));
        const mainClip = p.clips.find((c) => c.trackId === mainTrack(p).id);
        check('main-track clips are not moved', TL.arrangeLayer(p, [mainClip.id], 'front').length === 0 && mainClip.trackId === mainTrack(p).id);
        const t = createClip('text', { duration: 2 }); TL.placeClip(p, t, 1.5);
        TL.arrangeLayer(p, [t.id], 'back');
        check('text can be sent behind a shape', layerIds(p, 2).indexOf(t.id) < layerIds(p, 2).indexOf(a.id) || layerIds(p, 2).indexOf(t.id) < layerIds(p, 2).indexOf(b.id));
        check('render order still has main at the bottom', renderOrder(p)[0].kind === 'main');
        const adj = createClip('adjustment', { duration: 6 }); TL.placeClip(p, adj, 0);
        const fxRow = adj.trackId;
        TL.arrangeLayer(p, [a.id], 'front');
        const ro = renderOrder(p).map((t) => t.id);
        check('bring to front stays under adjustment layers', ro.indexOf(a.trackId) < ro.indexOf(fxRow));
    }

    group('library: fades');
    {
        const p = base();
        const v = p.clips[0];
        TL.fadeClips(p, [v.id], { seconds: 0.8 });
        check('visual fade in and out set', v.anim.in.type === 'fade' && v.anim.out.type === 'fade');
        checkNear('audio fade in matches', v.audio.fadeIn, 0.8, 1e-12);
        checkNear('opacity at clip start is zero', animState(v, 0).opacity, 0, 1e-9);
        const s = createClip('sticker', { duration: 1 }); TL.placeClip(p, s, 0);
        TL.fadeClips(p, [s.id], { seconds: 2, fadeOut: false });
        checkNear('fade capped at half the clip', s.anim.in.duration, 0.5, 1e-12);
        check('fade-in only leaves the exit alone', s.anim.out.type === 'none');
        TL.fadeClips(p, [s.id], { seconds: 0 });
        check('zero seconds removes the fades', s.anim.in.type === 'none' && s.anim.out.type === 'none');
    }

    group('library: loop to fill');
    {
        const p = base();
        const m = Object.values(p.media)[0];
        const am = { ...m, id: 'm_a', kind: 'audio', duration: 3 }; p.media.m_a = am;
        const a = createClip('audio', { mediaId: 'm_a', in: 0, out: 3, duration: 3 });
        TL.placeClip(p, a, 0);
        const made = TL.loopToFill(p, a.id, 10);
        check('copies were made', made.length === 3);
        const all = [a, ...made.map((id) => clipById(p, id))];
        checkNear('loop ends exactly at the target', all.at(-1).start + all.at(-1).duration, 10, 1e-9);
        check('copies are end to end', all.every((c, i) => i === 0 || Math.abs(c.start - (all[i - 1].start + all[i - 1].duration)) < 1e-9));
        check('copies are grouped with the original', all.every((c) => c.group && c.group === a.group));
        checkNear('last copy trimmed in source too', all.at(-1).out - all.at(-1).in, 1, 1e-9);
        check('seams are crossfaded', all.slice(1).every((c) => c.audio.fadeIn > 0) && a.audio.fadeOut > 0);
        const b = createClip('audio', { mediaId: 'm_a', in: 0, out: 3, duration: 3 }); TL.placeClip(p, b, 12, a.trackId);
        const blocked = createClip('audio', { mediaId: 'm_a', in: 0, out: 3, duration: 3 }); TL.placeClip(p, blocked, 16, a.trackId);
        const more = TL.loopToFill(p, b.id, 40);
        const last = clipById(p, more.at(-1));
        check('stops at the next clip on the track', b.trackId === blocked.trackId && last.start + last.duration <= 16 + 1e-9);
        check('main-track clips are not looped', TL.loopToFill(p, p.clips[0].id, 30).length === 0);
    }
}
