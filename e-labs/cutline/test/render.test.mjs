/* Render-layer checks that can run without a GPU: every catalogue id has
   a shader case (or a frame-plan / post-chain case), the GLSL is shaped
   like GLSL ES 3.00, and the frame plan resolves transitions, hidden
   tracks, keyframes, follow attachments, beat effects and captions to
   the numbers the compositor will draw. */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { group, check, checkNear } from './harness.mjs';
import { EFFECTS, TRANSITIONS, BLEND_MODES } from '../src/engine/catalog.js';
import * as SH from '../src/render/shaders.js';
import { planFrame, planSources, captionPagesFor } from '../src/engine/frameplan.js';
import { fitSize, layerH, mat3inv, applyH, layerBounds, hitLayer } from '../src/engine/geometry.js';
import { createProject, createClip, createMedia } from '../src/engine/project.js';
import * as TL from '../src/engine/timeline.js';
import { setKeyframe } from '../src/engine/keyframes.js';
import { speechWindows } from '../src/ai/whisper.js';
import { blendFrames } from '../src/engine/time.js';

const src = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

/** Body of a shader with the generated #define block removed. */
const body = (s) => s.split('\n').filter((l) => !/^#define (FX|TR|BM|PO)_/.test(l)).join('\n');

function project(n = 3) {
    const p = createProject();
    const clips = [];
    for (let i = 0; i < n; i++) {
        const m = createMedia({ name: `m${i}`, kind: 'video', duration: 20, width: 1920, height: 1080, fps: 30, hasAudio: true });
        p.media[m.id] = m;
        clips.push(createClip('video', { mediaId: m.id, in: 0, out: 4 }));
    }
    TL.insertOnMain(p, clips);
    return { p, clips };
}

export default function run() {
    group('render: shader coverage of the catalogue');
    {
        const layer = body(SH.LAYER_FRAG), trans = body(SH.TRANSITION_FRAG), blend = body(SH.BLEND_FRAG);
        const comp = src('../src/render/compositor.js'), plan = src('../src/engine/frameplan.js');
        for (const [id, d] of Object.entries(EFFECTS)) {
            if (d.pass === 'uv' || d.pass === 'color') check(`effect ${id} (${d.pass}) has a shader case`, new RegExp(`\\bFX_${id}\\b`).test(layer));
            else if (d.pass === 'multi') check(`effect ${id} (multi) has a post-chain case`, comp.includes(`case '${id}'`));
            else if (d.pass === 'transform') check(`effect ${id} (transform) is folded in by the frame plan`, plan.includes(`e.id === '${id}'`));
            else check(`effect ${id} has a known pass`, false, d.pass);
        }
        for (const id of Object.keys(TRANSITIONS)) check(`transition ${id} has a shader case`, new RegExp(`\\bTR_${id}\\b`).test(trans));
        for (const id of BLEND_MODES.filter((b) => b !== 'normal')) check(`blend ${id} has a shader case`, new RegExp(`\\bBM_${id}\\b`).test(blend));
        check('ids are unique and 1-based for effects', new Set(Object.values(SH.FX_CODE)).size === Object.keys(EFFECTS).length && Math.min(...Object.values(SH.FX_CODE)) === 1);
        check('ids are unique for transitions', new Set(Object.values(SH.TR_CODE)).size === Object.keys(TRANSITIONS).length);
        for (const k of Object.keys(SH.POST_CODE)) check(`post op ${k} used by the shader`, new RegExp(`\\bPO_${k}\\b`).test(body(SH.POST_FRAG)));
    }

    group('render: GLSL shape');
    for (const name of ['VERT', 'LAYER_FRAG', 'BLEND_FRAG', 'TRANSITION_FRAG', 'POST_FRAG', 'BG_FRAG', 'OUT_FRAG']) {
        const s = SH[name];
        check(`${name} starts with #version 300 es`, s.startsWith('#version 300 es'));
        const open = (s.match(/\{/g) || []).length, close = (s.match(/\}/g) || []).length;
        check(`${name} braces balance`, open === close, `${open} vs ${close}`);
        const po = (s.match(/\(/g) || []).length, pc = (s.match(/\)/g) || []).length;
        check(`${name} parentheses balance`, po === pc, `${po} vs ${pc}`);
        check(`${name} uses no GLSL 1.0 builtins`, !/\btexture2D\b|\bgl_FragColor\b|\bvarying\b|\battribute\b/.test(s));
        if (name !== 'VERT') check(`${name} declares precision and an out colour`, /precision (highp|mediump) float/.test(s) && /\bout vec4 \w+;/.test(s));
    }

    group('render: geometry');
    {
        const W = 1080, H = 1920;
        const cover = fitSize(1920, 1080, null, 'cover', W, H);
        checkNear('cover 16:9 into 9:16 fills height', cover[1], H, 1e-9);
        checkNear('cover keeps aspect', cover[0] / cover[1], 16 / 9, 1e-9);
        const contain = fitSize(1920, 1080, null, 'contain', W, H);
        checkNear('contain 16:9 into 9:16 fills width', contain[0], W, 1e-9);
        const stretch = fitSize(1920, 1080, null, 'stretch', W, H);
        check('stretch fills the canvas exactly', stretch[0] === W && stretch[1] === H);
        const none = fitSize(400, 300, { l: 0.25, t: 0, r: 0.25, b: 0 }, 'none', W, H);
        check('none keeps cropped native pixels', none[0] === 200 && none[1] === 300);
        const cell = fitSize(1080, 1920, null, 'cover', W, H, { x: 0, y: 0, w: 1, h: 0.5 });
        checkNear('cover inside a half-height cell', cell[0], W, 1e-9);

        const Hm = layerH({ x: 0.1, y: -0.05, scale: 0.5, rotation: 30 }, [W, H], W, H);
        const [cx, cy] = applyH(Hm, 0.5, 0.5);
        checkNear('layer centre x', cx, W / 2 + 0.1 * W, 1e-9);
        checkNear('layer centre y', cy, H / 2 - 0.05 * H, 1e-9);
        const inv = mat3inv(Hm);
        const [u, v] = applyH(inv, ...applyH(Hm, 0.2, 0.7).slice(0, 2));
        checkNear('inverse homography round-trips u', u, 0.2, 1e-9);
        checkNear('inverse homography round-trips v', v, 0.7, 1e-9);
        const P = layerH({ x: 0, y: 0, scale: 0.6, rotY: 35, perspective: 0.8 }, [W, H], W, H);
        const [pu, pv] = applyH(mat3inv(P), ...applyH(P, 0.9, 0.1).slice(0, 2));
        checkNear('perspective layer round-trips', Math.hypot(pu - 0.9, pv - 0.1), 0, 1e-9);
        check('perspective layer: near edge is taller than far edge', (() => { const a = applyH(P, 0, 1)[1] - applyH(P, 0, 0)[1], b = applyH(P, 1, 1)[1] - applyH(P, 1, 0)[1]; return Math.abs(a - b) > 1; })());
        check('hit test inside / outside', hitLayer(Hm, cx, cy) && !hitLayer(Hm, 2, 2));
        const full = layerBounds(layerH({ x: 0, y: 0, scale: 1 }, [W, H], W, H), W, H);
        check('full-frame layer bounds are the unit rect', full.every((x, i) => Math.abs(x - [0, 0, 1, 1][i]) < 1e-9));
    }

    group('render: frame plan');
    {
        const { p, clips } = project(3);
        let plan = planFrame(p, 1);
        check('one main layer at 1 s', plan.ops.length === 1 && plan.ops[0].op === 'layer' && plan.ops[0].layer.clipId === clips[0].id);
        checkNear('source time follows the clip', plan.ops[0].layer.source.time, 1, 1e-9);
        check('plan sources list the media frame', planSources(plan).length >= 1 && planSources(plan)[0].mediaId === clips[0].mediaId);
        check('blurred background reuses the main source', plan.background.type === 'blur' ? !!plan.background.layer : true);

        TL.setTransition(p, clips[1].id, { type: 'dissolve', duration: 1 });
        plan = planFrame(p, 4);
        const op = plan.ops.find((o) => o.op === 'transition');
        check('transition window is centred on the cut', !!op && op.a.clipId === clips[0].id && op.b.clipId === clips[1].id);
        checkNear('transition is half-way at the cut', op ? op.linear : NaN, 0.5, 1e-9);
        check('no transition outside its window', !planFrame(p, 3.4).ops.some((o) => o.op === 'transition'));

        const text = createClip('text', { label: 'Hello' });
        text.text.content = 'Hello';
        TL.placeClip(p, text, 0.5);
        plan = planFrame(p, 1);
        const order = plan.ops.map((o) => o.layer && o.layer.kind);
        check('text draws above the main track', order[0] === 'video' && order[order.length - 1] === 'text');
        check('text layer carries a raster spec', !!plan.ops[plan.ops.length - 1].layer.raster);
        const tt = p.tracks.find((t) => t.id === text.trackId);
        tt.hidden = true;
        check('hidden track is skipped', !planFrame(p, 1).ops.some((o) => o.layer && o.layer.kind === 'text'));
        tt.hidden = false;

        setKeyframe(text, 'transform.opacity', 0, 0, 'linear');
        setKeyframe(text, 'transform.opacity', 1, 1, 'linear');
        const L = planFrame(p, 1).ops.find((o) => o.layer && o.layer.kind === 'text').layer;
        checkNear('keyframed opacity at the midpoint', L.transform.opacity, 0.5, 1e-6);

        const fx = createClip('effect', { label: 'Look' });
        fx.effects.push({ id: 'vhs', uid: 'e1', enabled: true, params: Object.fromEntries(Object.entries(EFFECTS.vhs.params).map(([k, d]) => [k, d.def])) });
        TL.placeClip(p, fx, 0);
        const adj = planFrame(p, 1).ops.find((o) => o.op === 'adjust');
        check('effect clip becomes an adjust op', !!adj && adj.effects.some((e) => e.id === 'vhs'));

        const v = clips[0];
        v.effects.push({ id: 'beatZoom', uid: 'e2', enabled: true, params: { amount: 1, decay: 0.35 } });
        const onBeat = planFrame(p, 1, { beats: [1] }).ops[0].layer.transform.scale;
        const later = planFrame(p, 1.9, { beats: [1] }).ops[0].layer.transform.scale;
        check('beat zoom peaks on the beat and decays', onBeat > 1.1 && later < onBeat && later >= 1, `${onBeat} -> ${later}`);
        v.effects.pop();

        const tracked = createClip('sticker', { label: 'pin' });
        TL.placeClip(p, tracked, 0);
        tracked.follow = { clipId: v.id, points: [{ s: 0, x: 0.25, y: 0.5 }, { s: 3, x: 0.75, y: 0.5 }], dx: 0, dy: 0, baseX: 0, baseY: 0 };
        const fA = planFrame(p, 0.2).ops.find((o) => o.layer && o.layer.clipId === tracked.id).layer.transform.x;
        const fB = planFrame(p, 2.8).ops.find((o) => o.layer && o.layer.clipId === tracked.id).layer.transform.x;
        check('follow moves the sticker with the tracked point', fB > fA + 0.05, `${fA} -> ${fB}`);
    }

    group('render: frame blending (slow motion, D45)');
    {
        const fps = 30;
        check('speed 1x is never blended', blendFrames(1.0167, fps, 1) === null);
        check('speed 2x is never blended', blendFrames(1.0167, fps, 2) === null);
        check('a freeze (rate 0) is never blended', blendFrames(1.0167, fps, 0) === null);
        check('unknown frame rate is never blended', blendFrames(1, 0, 0.5) === null);
        const on = blendFrames(10 / fps, fps, 0.5);
        check('on an exact frame the weight is 0', !!on && on.w === 0 && Math.abs(on.a - 10 / fps) < 1e-9, JSON.stringify(on));
        const q = blendFrames((10 + 0.25) / fps, fps, 0.25);
        check('between frames: the frame before and after', !!q && Math.abs(q.a - 10 / fps) < 1e-9 && Math.abs(q.b - 11 / fps) < 1e-9, JSON.stringify(q));
        checkNear('between frames: the weight is the fraction past the first', q ? q.w : NaN, 0.25, 1e-4);
        checkNear('three quarters of the way: weight 0.75', blendFrames((10 + 0.75) / fps, fps, 0.5).w, 0.75, 1e-4);
        check('a hair before the next frame rounds to it', blendFrames((11 - 1e-5) / fps, fps, 0.5).w === 0 && Math.abs(blendFrames((11 - 1e-5) / fps, fps, 0.5).a - 11 / fps) < 1e-9);
        check('reverse slow motion blends too (|rate| < 1)', blendFrames(10.5 / fps, fps, -0.5)?.w === 0.5);
        const end = blendFrames(3.99, fps, 0.5, 4);
        check('past the last frame nothing is blended towards', end.w === 0 && end.a <= 4 - 1 / fps + 1e-9, JSON.stringify(end));
        // weights over a 0.25x clip step 0, 0.25, 0.5, 0.75 and repeat
        const ws = [0, 1, 2, 3, 4, 5].map((n) => blendFrames(1 + (n / fps) * 0.25, fps, 0.25).w);
        check('a 0.25x clip steps the weight by a quarter frame', ws.join() === '0,0.25,0.5,0.75,0,0.25', ws.join());

        const { p, clips } = project(1);
        const v = clips[0];
        v.speed.value = 0.5; TL.retimeSnapped(p, v); TL.relayout(p);
        const at = (T) => planFrame(p, T).ops[0].layer.source;
        check('blending is off by default', !at(0.05).blend);
        v.smooth = 'blend';
        const s1 = at(1 / 30);    // timeline frame 1 at 0.5x: source frame 0.5
        check('blend on: the plan carries both frames', !!s1.blend && Math.abs(s1.blend.a - 0) < 1e-9 && Math.abs(s1.blend.b - 1 / 30) < 1e-9);
        checkNear('blend on: half-way weight at 0.5x', s1.blend ? s1.blend.w : NaN, 0.5, 1e-4);
        check('blend on: exact frames carry weight 0', at(2 / 30).blend.w === 0);
        const ps = planSources(planFrame(p, 1 / 30));
        check('plan sources list both frames of a blend', ps.filter((x) => x.mediaId === v.mediaId).length >= 2 && ps.some((x) => x.blend));
        v.speed.value = 1; TL.retimeSnapped(p, v); TL.relayout(p);
        check('blend on at 1x changes nothing', !at(0.5).blend);
        v.speed = { mode: 'curve', value: 1, points: [[0, 0.5], [1, 2]], preservePitch: true }; TL.retimeSnapped(p, v); TL.relayout(p);
        check('a ramp blends where it is below 1x', !!at(1 / 30).blend && at(1 / 30).blend.w > 0, JSON.stringify(at(1 / 30)));
        check('a ramp is not blended where it runs above 1x', !at(v.duration - 0.05).blend);
    }

    group('render: captions');
    {
        const { p, clips } = project(1);
        const m = p.media[clips[0].mediaId];
        m.analysis = m.analysis || {};
        m.analysis.transcript = { words: ['so', 'this', 'is', 'um', 'the', 'big', 'idea'].map((w, i) => ({ id: 'w' + i, w, s: 0.3 + i * 0.4, e: 0.6 + i * 0.4 })) };
        p.captions.enabled = true;
        p.captions.mediaIds = [m.id];
        p.captions.style.hideFillers = true;
        const pages = captionPagesFor(p);
        check('caption pages exist', pages.length >= 1);
        const words = pages.flatMap((pg) => pg.words.map((w) => w.w.toLowerCase()));
        check('filler hidden from captions', !words.includes('um'));
        const plan = planFrame(p, 1.0, { captionPages: pages });
        const cap = plan.ops.find((o) => o.layer && o.layer.kind === 'caption');
        check('caption layer drawn at 1 s', !!cap);
        check('caption layer is above the video', plan.ops.indexOf(cap) === plan.ops.length - 1);
        check('no caption before the first word', !planFrame(p, 0.05, { captionPages: pages }).ops.some((o) => o.layer && o.layer.kind === 'caption'));
        const at = (pg, w) => pg.flatMap((x) => x.words).find((x) => x.w === w);
        const idea0 = at(pages, 'idea').t0;
        const removed = TL.removeSourceRanges(p, m.id, [[0.25, 0.65]]);
        const after = captionPagesFor(p);
        check('a cut word leaves the captions', !at(after, 'so'));
        checkNear('later words move earlier by the removed time', idea0 - at(after, 'idea').t0, removed, 1e-6);
    }

    group('speech windows for Whisper');
    {
        const w = speechWindows(70, [[20, 21], [26, 27], [50, 50.6]], 28);
        check('windows cover the whole clip', w[0][0] === 0 && Math.abs(w[w.length - 1][1] - 70) < 1e-9);
        check('windows are contiguous', w.every((x, i) => i === 0 || Math.abs(x[0] - w[i - 1][1]) < 1e-9));
        check('no window longer than 28 s', w.every(([a, b]) => b - a <= 28 + 1e-9));
        checkNear('first window ends inside the last silence before 28 s', w[0][1], 26.5, 1e-9);
        const hard = speechWindows(60, [], 28);
        check('without silences it cuts at the limit', hard.length === 3 && hard[0][1] === 28);
        check('short clip is one window', speechWindows(5, [], 28).length === 1);
    }
}
