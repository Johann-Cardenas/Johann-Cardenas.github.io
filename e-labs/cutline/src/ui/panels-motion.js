/* Cutline — Motion library: entrance, exit and loop animations, fades,
   and layer order, for the selected clips. Tile previews are driven by
   the engine's own animState, so what a tile shows is what renders. */

import { h, icon, btn, clear, section, select, slider, segmented, toast } from './dom.js';
import { clipById, mainTrack } from '../engine/project.js';
import { mainClips, arrangeLayer, fadeClips } from '../engine/timeline.js';
import { animState, ANIM_GROUPS, ANIM_LABELS, ANIM_LOOP } from '../engine/keyframes.js';
import { BLEND_MODES } from '../engine/catalog.js';
import { TEXT_ANIMATORS, animatorFrame, animatorTotal, unitCount } from '../engine/textlayout.js';
import { titlePreview } from './font-picker.js';

const PRETTY = (s) => s.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Clip kinds that can animate (have a transform). */
const animatable = (c) => !!(c && c.anim && c.transform);

export function motionPanel(app, root) {
    const st = app.motionUi = app.motionUi || { slot: 'in', length: 0.5, period: 1.2, fade: 0.5 };
    const sel = app.selected().filter(animatable);
    const first = sel[0];
    const cur = first ? first.anim[st.slot] : null;

    const apply = (type) => {
        if (!sel.length) { toast('Select one or more clips on the timeline first.', 'info'); return; }
        const label = type === 'none' ? `Remove ${st.slot === 'in' ? 'entrance' : st.slot === 'out' ? 'exit' : 'loop'}` : `${st.slot === 'in' ? 'Entrance' : st.slot === 'out' ? 'Exit' : 'Loop'}: ${ANIM_LABELS[type]}`;
        app.commit(label, (q) => {
            for (const s of sel) {
                const x = clipById(q, s.id);
                if (!x || !x.anim) continue;
                if (st.slot === 'loop') x.anim.loop = { type, period: st.period };
                else x.anim[st.slot] = { type, duration: Math.min(st.length, Math.max(0.1, x.duration / 2)) };
            }
        });
    };

    const target = h('p.cl-note.cl-mo__target', null, sel.length
        ? [icon('crosshairs'), ` ${sel.length === 1 ? `"${first.label || PRETTY(first.kind)}"` : `${sel.length} clips`}`, cur && cur.type !== 'none' ? h('span.cl-mo__cur', null, ` · ${ANIM_LABELS[cur.type]}`) : null]
        : 'Select clips on the timeline, then pick a motion. Text, stickers, overlays and footage can all animate.');

    const slotSeg = segmented([['in', 'Entrance', 'sign-in-alt'], ['out', 'Exit', 'sign-out-alt'], ['loop', 'Loop', 'redo']], st.slot, (v) => { st.slot = v; app.emit('panel-refresh'); });
    const timing = st.slot === 'loop'
        ? slider({ label: 'Period', min: 0.2, max: 4, step: 0.05, value: cur && cur.type !== 'none' ? cur.period : st.period, unit: 's', onInput: (v, f) => { st.period = v; if (f && sel.length && cur && cur.type !== 'none') app.commit('Loop period', (q) => { for (const s of sel) { const x = clipById(q, s.id); if (x.anim.loop.type !== 'none') x.anim.loop.period = v; } }); } })
        : slider({ label: 'Length', min: 0.1, max: 3, step: 0.05, value: cur && cur.type !== 'none' ? cur.duration : st.length, unit: 's', onInput: (v, f) => { st.length = v; if (f && sel.length && cur && cur.type !== 'none') app.commit('Animation length', (q) => { for (const s of sel) { const x = clipById(q, s.id); const a = x.anim[st.slot]; if (a.type !== 'none') a.duration = Math.min(v, Math.max(0.1, x.duration / 2)); } }); } });

    const tiles = (list) => h('div.cl-tiles.cl-mo__tiles', null, list.map((k) => tile(k, st, cur, apply)));
    const groups = st.slot === 'loop'
        ? [section('Loops', [tiles(ANIM_LOOP.filter((k) => k !== 'none'))])]
        : Object.entries(ANIM_GROUPS).map(([g, list]) => section(g, [tiles(list.filter((k) => st.slot === 'in' || k !== 'typewriter'))]));

    // fades
    const fadeBody = [
        slider({ label: 'Fade length', min: 0, max: 3, step: 0.05, value: st.fade, unit: 's', onInput: (v) => { st.fade = v; } }),
        h('div.cl-row', null,
            btn('Fade in', () => doFade(app, sel, { fadeIn: true, fadeOut: false, seconds: st.fade }), { icon: 'sign-in-alt', disabled: !sel.length }),
            btn('Fade out', () => doFade(app, sel, { fadeIn: false, fadeOut: true, seconds: st.fade }), { icon: 'sign-out-alt', disabled: !sel.length }),
            btn('Both', () => doFade(app, sel, { seconds: st.fade }), { icon: 'arrows-alt-h', disabled: !sel.length })),
        h('div.cl-row', null,
            btn('Fade whole video in/out', () => {
                const m = mainClips(app.p);
                if (!m.length) { toast('The main track is empty.', 'info'); return; }
                app.commit('Fade from and to black', (q) => { const mm = mainClips(q); fadeClips(q, [mm[0].id], { fadeOut: false, seconds: st.fade || 0.5 }); fadeClips(q, [mm.at(-1).id], { fadeIn: false, seconds: st.fade || 0.5 }); });
            }, { icon: 'film', title: 'Fades the first main clip in from black and the last one out to black, picture and sound' }),
            btn('Remove fades', () => doFade(app, sel, { seconds: 0 }), { icon: 'times', disabled: !sel.length })),
        h('p.cl-note', null, 'Fades act on the picture and, for clips with sound, on the audio too.')
    ];

    // layering
    const onMain = (c) => c.trackId === mainTrack(app.p).id;
    const layerable = sel.filter((c) => !onMain(c));
    const arrange = (op, label) => {
        if (!layerable.length) { toast(sel.length ? 'Main-track footage is the base layer. Move overlays, text or stickers instead.' : 'Select an overlay, text or sticker first.', 'info'); return; }
        let n = 0;
        app.commit(label, (q) => { n = arrangeLayer(q, layerable.map((c) => c.id), op).length; });
        if (!n) toast(op === 'front' || op === 'forward' ? 'Already in front of everything it overlaps.' : 'Already directly above the main footage.', 'info', 1800);
    };
    const opacity = first ? first.transform.opacity : 1;
    const layerBody = [
        h('div.cl-mo__arrange', null,
            btn('To front', () => arrange('front', 'Bring to front'), { icon: 'angle-double-up', title: 'Bring to front (Ctrl+Shift+])' }),
            btn('Forward', () => arrange('forward', 'Bring forward'), { icon: 'angle-up', title: 'Bring forward (Ctrl+])' }),
            btn('Backward', () => arrange('backward', 'Send backward'), { icon: 'angle-down', title: 'Send backward (Ctrl+[)' }),
            btn('To back', () => arrange('back', 'Send to back'), { icon: 'angle-double-down', title: 'Send to back (Ctrl+Shift+[)' })),
        sel.length ? slider({ label: 'Opacity', min: 0, max: 1, step: 0.01, value: opacity, fmt: (v) => Math.round(v * 100) + '%', onInput: (v, f) => { if (f) app.commit('Opacity', (q) => { for (const s of sel) clipById(q, s.id).transform.opacity = v; }); } }) : null,
        sel.length ? h('div.cl-field', null, h('label.cl-field__label', null, 'Blend'), h('div.cl-field__ctl', null, select(BLEND_MODES.map((b) => [b, PRETTY(b)]), first.blend || 'normal', (v) => app.commit('Blend mode', (q) => { for (const s of sel) clipById(q, s.id).blend = v; })))) : null,
        h('p.cl-note', null, 'Higher timeline rows draw on top. Arranging moves the clip between rows, adding one when there is no room.')
    ];

    clear(root).append(
        target,
        slotSeg,
        timing,
        h('div.cl-row', null,
            btn('None', () => apply('none'), { icon: 'ban', disabled: !sel.length || !cur || cur.type === 'none' }),
            btn('Transitions…', () => app.emit('panel', { tab: 'transitions' }), { icon: 'exchange-alt', title: 'Transitions between two clips on the main track' })),
        ...groups,
        lettersSection(app, sel),
        section('Fades', fadeBody, { open: true }),
        section('Layering', layerBody, { open: true }));
}

/* Per-letter / word animators for the selected titles (D47). Each tile is the text raster itself, played on hover. */
function lettersSection(app, sel) {
    const texts = sel.filter((c) => c.kind === 'text');
    if (!texts.length) return null;
    const cur = texts[0].text.animator || { type: 'none' };
    const apply = (type) => app.commit(type === 'none' ? 'Remove text animator' : `Text animator: ${TEXT_ANIMATORS[type].label}`, (q) => {
        for (const s of texts) {
            const x = clipById(q, s.id);
            if (x && x.text) x.text.animator = { unit: 'char', stagger: 0.04, duration: 0.45, order: 'forward', ease: 'out', exit: false, ...(x.text.animator || {}), type };
        }
    });
    const tiles = Object.entries(TEXT_ANIMATORS).filter(([k]) => k !== 'none').map(([k, d]) => {
        const a = { type: k, unit: k === 'typewriter' ? 'char' : cur.unit || 'char', stagger: 0.06, duration: 0.45, ease: 'out', period: 1.2 };
        const sample = 'Hello';
        const cv = titlePreview({ font: texts[0].text.font, weight: texts[0].text.weight, color: '#ffffff', stroke: { color: '#000000', width: 4 } }, { w: 104, h: 52, content: sample, anim: animatorFrame(a, sample, d.loop ? 0.3 : 99, 3) });
        const el = h('button.cl-tile.cl-tile--title.cl-mo__tile', { type: 'button', 'aria-pressed': cur.type === k ? 'true' : 'false', title: d.label, onclick: () => apply(k) }, cv, h('span', null, d.label));
        let raf = 0, t0 = 0;
        const D = d.loop ? 2.4 : animatorTotal(unitCount(sample, a.unit), a) + 0.8;
        const loop = (now) => { cv.setAnim(animatorFrame(a, sample, ((now - t0) / 1000) % D, 3)); raf = requestAnimationFrame(loop); };
        const start = () => { if (raf || reduced()) return; t0 = performance.now(); raf = requestAnimationFrame(loop); };
        const rest = () => { cancelAnimationFrame(raf); raf = 0; cv.setAnim(animatorFrame(a, sample, d.loop ? 0.3 : 99, 3)); };
        el.addEventListener('pointerenter', start); el.addEventListener('focus', start);
        el.addEventListener('pointerleave', rest); el.addEventListener('blur', rest);
        return el;
    });
    return section('Letters & words', [
        h('div.cl-tiles.cl-tiles--titles', null, tiles),
        h('div.cl-row', null, btn('None', () => apply('none'), { icon: 'ban', disabled: cur.type === 'none' }), btn('Timing…', () => app.emit('panel', { tab: 'inspector' }), { icon: 'sliders-h', title: 'Unit, order, stagger and easing are in the inspector under Letters & words' }))
    ], { open: true });
}

function doFade(app, sel, opts) {
    if (!sel.length) { toast('Select clips first.', 'info'); return; }
    const what = opts.seconds === 0 ? 'Remove fades' : opts.fadeIn === false ? 'Fade out' : opts.fadeOut === false ? 'Fade in' : 'Fade in and out';
    app.commit(what, (q) => fadeClips(q, sel.map((c) => c.id), opts));
}

/* A tile whose chip plays the real animation on hover or focus. */
function tile(type, st, cur, apply) {
    const chip = h('span.cl-mo__chip', { 'aria-hidden': 'true' }, 'Aa');
    const el = h('button.cl-tile.cl-mo__tile', { type: 'button', 'aria-pressed': cur && cur.type === type ? 'true' : 'false', title: ANIM_LABELS[type], onclick: () => apply(type) },
        h('span.cl-mo__stage', null, chip), h('span', null, ANIM_LABELS[type]));
    let raf = 0, t0 = 0;
    const D = 2.2, len = st.slot === 'loop' ? 0 : Math.min(0.9, Math.max(0.35, st.length));
    const fake = st.slot === 'loop'
        ? { duration: D, anim: { in: { type: 'none', duration: 0.4 }, out: { type: 'none', duration: 0.4 }, loop: { type, period: Math.max(0.4, st.period) } } }
        : { duration: D, anim: { in: { type: st.slot === 'in' ? type : 'none', duration: len }, out: { type: st.slot === 'out' ? type : 'none', duration: len }, loop: { type: 'none', period: 1 } } };
    const draw = (t) => {
        const a = animState(fake, t);
        chip.style.transform = `perspective(120px) translate(${a.dx * 60}px, ${a.dy * 110}px) rotate(${a.rot}deg) rotateX(${a.rx}deg) rotateY(${a.ry}deg) scale(${a.scale})`;
        chip.style.opacity = String(Math.max(0, Math.min(1, a.opacity)));
        chip.style.filter = a.blur > 0.01 ? `blur(${(a.blur * 3).toFixed(2)}px)` : '';
        chip.style.clipPath = a.wipe < 1 ? `inset(0 ${(100 - a.wipe * 100).toFixed(1)}% 0 0)` : a.reveal < 1 ? `inset(0 ${(100 - a.reveal * 100).toFixed(1)}% 0 0)` : '';
    };
    // resting pose: an entrance shows its end state, an exit its start
    const rest = () => { cancelAnimationFrame(raf); raf = 0; chip.style.cssText = ''; };
    const loop = (now) => {
        const t = (((now - t0) / 1000) % (D + 0.5));
        draw(st.slot === 'out' ? Math.min(D, t + (D - len - 0.6)) : Math.min(D, t));
        raf = requestAnimationFrame(loop);
    };
    const start = () => { if (raf || reduced()) return; t0 = performance.now(); raf = requestAnimationFrame(loop); };
    el.addEventListener('pointerenter', start);
    el.addEventListener('focus', start);
    el.addEventListener('pointerleave', rest);
    el.addEventListener('blur', rest);
    return el;
}
