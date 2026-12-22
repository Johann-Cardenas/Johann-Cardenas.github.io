/* Cutline — creative panels: Text, Stickers & shapes, Effects,
   Transitions, Filters. Each item adds an ordinary clip or edits the
   selection; nothing here is a special case in the renderer. */

import { h, icon, btn, clear, section, select, slider, toast, toggle, pickFiles } from './dom.js';
import { createClip, mainTrack, clipById } from '../engine/project.js';
import { placeClip, mainClips, setTransition, setTransitionAll, addTrack } from '../engine/timeline.js';
import { TEXT_TEMPLATES, placeTextTemplate, applyTextStyle } from '../engine/templates.js';
import { titlePreview } from './font-picker.js';
import { EFFECTS, TRANSITIONS, LOOKS, TEXT_PRESETS, STICKER_EMOJI, SHAPES } from '../engine/catalog.js';
import { EASINGS } from '../engine/keyframes.js';
import { ensureFont } from '../render/raster.js';
import { uid, deepClone } from '../engine/util.js';
import { store } from '../media/store.js';

function addAt(app, c, label, dur) {
    app.commit(label, (q) => { c.duration = dur ?? c.duration; placeClip(q, c, app.T); app.sel = new Set([c.id]); });
}

/* ---------------- text ---------------- */
export function textPanel(app, root) {
    // each tile is drawn by the export's own text raster: the tile is what the clip will look like (D46)
    const quick = h('div.cl-tiles.cl-tiles--titles', null, Object.entries(TEXT_PRESETS).map(([k, P]) => {
        ensureFont(P.text.font, P.text.weight || 400, !!P.text.italic);
        const sample = P.sample || P.label;
        return h('button.cl-tile.cl-tile--title', {
            type: 'button', title: `Add "${P.label}" text at the playhead`, 'aria-label': `Add ${P.label} text`,
            onclick: () => {
                const c = createClip('text', { label: P.label });
                c.text = applyTextStyle(c.text, k);
                c.text.content = P.sample || 'Your text';
                if (!P.text.animator) c.anim.in = { type: 'pop', duration: 0.35 };
                addAt(app, c, 'Add text', 3);
            }
        }, titlePreview({ ...P.text, content: sample }, { w: 132, h: 64 }));
    }));
    const kits = h('div.cl-chips', null, Object.entries(TEXT_TEMPLATES).map(([k, T]) => h('button.cl-chip', { type: 'button', onclick: () => app.commit(`Text: ${T.label}`, (q) => { const made = placeTextTemplate(q, k, app.T); app.sel = new Set(made.map((c) => c.id)); made.forEach((c) => ensureFont(c.text.font)); }) }, T.label)));
    const brand = app.brand || { fonts: [], colors: [], styles: [], logos: [] };
    const brandBody = [
        brand.styles.length ? h('div.cl-chips', null, brand.styles.map((s, i) => h('button.cl-chip', { type: 'button', title: 'Add text in this saved style', onclick: () => { ensureFont(s.text.font); const c = createClip('text', { label: s.name }); c.text = { ...deepClone(s.text), content: 'Your text' }; addAt(app, c, 'Add brand text', 3); } }, s.name))) : h('p.cl-note', null, 'Save a styled text from the inspector ("Save to brand kit") to reuse it here.'),
        brand.colors.length ? h('div.cl-swatches', null, brand.colors.map((col) => h('button.cl-swatch', { type: 'button', title: `Apply ${col} to the selected text`, style: { background: col }, onclick: () => app.commit('Brand colour', (q) => { for (const id of app.sel) { const x = clipById(q, id); if (x && x.text) x.text.color = col; } }) }))) : null,
        h('div.cl-row', null,
            btn('Add colour', async () => { const inp = h('input', { type: 'color' }); inp.click(); inp.addEventListener('change', async () => { brand.colors.push(inp.value); app.brand = brand; await store.set('brand', brand); app.emit('panel-refresh'); }); }, { icon: 'palette' }),
            btn('Add logo', async () => { const [f] = await pickFiles({ accept: 'image/*', multiple: false }); if (!f) return; const [m] = await app.importFiles([f], { place: false }); if (m) { brand.logos.push(m.id); app.brand = brand; await store.set('brand', brand); app.emit('panel-refresh'); } }, { icon: 'copyright' })),
        brand.logos.length ? h('div.cl-row', null, brand.logos.filter((id) => app.p.media[id] || app.lib.images.get(id)).map((id) => btn('Logo', () => addLogo(app, id), { icon: 'stamp', title: 'Add as a watermark in the corner' }))) : null
    ];
    clear(root).append(
        section('Add text', [btn('Plain text', () => addAt(app, createClip('text', { label: 'Text' }), 'Add text', 3), { icon: 'font', primary: true }), quick]),
        section('Text templates', [kits, h('p.cl-note', null, 'Hooks, lower thirds, lists and end cards. They are ordinary text clips: edit freely.')]),
        section('Brand kit', brandBody, { open: false }),
        section('Captions', [btn('Open captions', () => app.emit('panel', { tab: 'captions' }), { icon: 'closed-captioning' })], { open: false }));
}

async function addLogo(app, mediaId) {
    let m = app.p.media[mediaId];
    if (!m) { toast('Import the logo into this project first.', 'warn'); return; }
    app.commit('Watermark', (q) => {
        const c = createClip('image', { mediaId, label: 'Logo', in: 0, out: 0, duration: Math.max(1, app.duration()) });
        c.transform.fit = 'contain'; c.transform.scale = 0.18; c.transform.x = 0.36; c.transform.y = -0.42; c.transform.opacity = 0.85;
        placeClip(q, c, 0);
    });
}

/* ---------------- stickers & shapes ---------------- */
export function stickerPanel(app, root) {
    const st = app.stickerUi = app.stickerUi || { q: '' };
    const emoji = h('div.cl-emoji-grid', null, STICKER_EMOJI.map((e) => h('button.cl-emoji', { type: 'button', title: 'Add sticker', onclick: () => { const c = createClip('sticker', { label: e }); c.sticker.emoji = e; c.anim.in = { type: 'pop', duration: 0.3 }; addAt(app, c, 'Add sticker', 2.5); } }, e)));
    const custom = h('input.cl-input', { type: 'text', maxlength: 8, placeholder: 'Any emoji or symbol', 'aria-label': 'Custom sticker' });
    const shapes = h('div.cl-tiles', null, Object.entries(SHAPES).map(([k, label]) => h('button.cl-tile', { type: 'button', onclick: () => { const c = createClip('shape', { label }); c.shape.type = k; if (k === 'highlight') { c.shape.fill = '#facc15'; c.shape.fillOpacity = 0.35; c.shape.width = 0; } addAt(app, c, 'Add shape', 3); } }, icon(SHAPE_ICON[k] || 'shapes'), h('span', null, label))));
    clear(root).append(
        section('Stickers', [emoji, h('div.cl-row', null, custom, btn('Add', () => { if (!custom.value.trim()) return; const c = createClip('sticker', { label: custom.value }); c.sticker.emoji = custom.value.trim(); addAt(app, c, 'Add sticker', 2.5); }, { icon: 'plus' })),
            h('div.cl-row', null, btn('Image or GIF sticker…', async () => { const fs = await pickFiles({ accept: 'image/*', multiple: true }); if (fs.length) app.importFiles(fs, { where: 'overlay', at: app.T }); }, { icon: 'image' })),
            h('p.cl-note', null, 'Emoji render with this device\'s emoji font. Animated GIF and transparent PNG stickers import as overlays.')]),
        section('Shapes & callouts', [shapes]),
        section('Progress & countdown', [h('div.cl-row', null,
            btn('Progress bar', () => { const c = createClip('progress', { label: 'Progress' }); app.commit('Progress bar', (q) => { c.duration = Math.max(1, app.duration()); placeClip(q, c, 0); app.sel = new Set([c.id]); }); }, { icon: 'minus' }),
            btn('Countdown', () => { const c = createClip('countdown', { label: 'Countdown' }); addAt(app, c, 'Countdown', 3); }, { icon: 'stopwatch' }))]),
        section('Overlay packs', [h('div.cl-chips', null, OVERLAYS.map((o) => h('button.cl-chip', { type: 'button', title: o.title, onclick: () => addOverlay(app, o) }, o.label))),
            h('p.cl-note', null, 'Procedural overlays as adjustment layers over the clips below: no stock footage.')], { open: false }));
}

const SHAPE_ICON = { arrow: 'long-arrow-alt-right', circle: 'circle', rect: 'square', polygon: 'stop-circle', highlight: 'highlighter', line: 'minus', star: 'star', heart: 'heart', bubble: 'comment', check: 'check' };

const OVERLAYS = [
    { label: 'Dust & scratches', title: 'Film dust and scratches', fx: [['dust', { amount: 0.6 }], ['scratches', { amount: 0.5 }]] },
    { label: 'Light leak', title: 'Moving warm light leak', fx: [['lightLeak', { amount: 0.6, hue: 0.08, speed: 0.3 }]] },
    { label: 'Film burn', title: 'Film burn flicker', fx: [['filmBurn', { amount: 0.5, speed: 0.3 }]] },
    { label: 'VHS', title: 'VHS tracking and colour bleed', fx: [['vhs', { amount: 0.6 }], ['crt', { amount: 0.35, density: 0.5 }]] },
    { label: 'Snow', title: 'Falling snow', fx: [['snow', { amount: 0.5, speed: 0.4 }]] },
    { label: 'Bokeh', title: 'Out-of-focus lights', fx: [['bokeh', { amount: 0.45, hue: 0.1 }]] },
    { label: 'Sparkles', title: 'Twinkling sparkles', fx: [['sparkles', { amount: 0.5, size: 0.4 }]] },
    { label: 'Vignette frame', title: 'Dark rounded vignette', grade: { vignette: 0.6 } }
];

function addOverlay(app, o) {
    app.commit(`Overlay: ${o.label}`, (q) => {
        const c = createClip('adjustment', { label: o.label });
        c.effects = (o.fx || []).map(([id, params]) => ({ id, uid: uid('e'), enabled: true, params: { ...Object.fromEntries(Object.entries(EFFECTS[id].params).map(([n, d]) => [n, d.def])), ...params } }));
        if (o.grade) Object.assign(c.grade, o.grade);
        c.duration = Math.max(2, Math.min(10, app.duration() - app.T || 5));
        placeClip(q, c, app.T);
        app.sel = new Set([c.id]);
    });
}

/* ---------------- effects ---------------- */
export function effectsPanel(app, root) {
    const groups = {};
    for (const [k, d] of Object.entries(EFFECTS)) (groups[d.group] = groups[d.group] || []).push([k, d]);
    const target = app.selected().filter((c) => c.effects && c.kind !== 'audio');
    const head = h('p.cl-note', null, target.length ? `Adds to ${target.length} selected clip(s).` : 'Select clips to add an effect to them, or add it as an effect layer that applies to everything below it.');
    const secs = Object.entries(groups).map(([g, list]) => section(g, [h('div.cl-tiles', null, list.map(([k, d]) => h('button.cl-tile', {
        type: 'button', title: `${d.label}${d.pass === 'multi' ? ' (multi-pass)' : ''}`,
        onclick: () => addEffect(app, k)
    }, icon(FX_ICON[d.group] || 'magic'), h('span', null, d.label))))], { open: g === 'Beat' || g === 'Retro' || g === 'Light' }));
    clear(root).append(head, ...secs);
}

const FX_ICON = { Blur: 'tint', Light: 'sun', Particles: 'snowflake', Retro: 'tv', Glitch: 'bolt', Distort: 'water', Motion: 'arrows-alt', Beat: 'drum', Stylize: 'paint-brush', Detail: 'search-plus' };

function addEffect(app, id) {
    const d = EFFECTS[id];
    const params = Object.fromEntries(Object.entries(d.params).map(([n, pd]) => [n, pd.def]));
    const sel = app.selected().filter((c) => c.effects && c.kind !== 'audio');
    app.commit(`Effect: ${d.label}`, (q) => {
        if (sel.length) {
            for (const s of sel) clipById(q, s.id).effects.push({ id, uid: uid('e'), enabled: true, params: { ...params } });
        } else {
            const c = createClip('effect', { label: d.label });
            c.effects = [{ id, uid: uid('e'), enabled: true, params }];
            c.duration = 3;
            placeClip(q, c, app.T);
            app.sel = new Set([c.id]);
        }
    });
    if (d.group === 'Beat' && !app.beats().beats.length) toast('Beat effects need beats: add music and analyse it, or tap beats with B.', 'warn', 5000);
}

/* ---------------- transitions ---------------- */
export function transitionsPanel(app, root, opts = {}) {
    const st = app.trUi = app.trUi || { duration: 0.5, easing: 'inOut', direction: 'left' };
    const list = mainClips(app.p);
    const selCut = app.selected().find((c) => list.indexOf(c) > 0) || (opts.clipId && clipById(app.p, opts.clipId));
    const cur = selCut && selCut.transitionIn;
    const groups = {};
    for (const [k, d] of Object.entries(TRANSITIONS)) (groups[d.group] = groups[d.group] || []).push([k, d]);
    const apply = (type) => {
        const spec = { type, duration: st.duration, easing: st.easing, direction: st.direction };
        if (selCut) app.commit(`Transition: ${TRANSITIONS[type].label}`, (q) => setTransition(q, selCut.id, spec));
        else toast('Select the clip after a cut (or tap a + between clips on the timeline).', 'info');
    };
    const head = [
        h('p.cl-note', null, selCut ? `Cut into "${selCut.label || 'clip'}" at ${selCut.start.toFixed(2)} s${cur ? `: ${TRANSITIONS[cur.type]?.label}` : ''}.` : 'Select the clip after a cut, then pick a transition.'),
        slider({ label: 'Duration', min: 0.1, max: 3, step: 0.05, value: cur ? cur.duration : st.duration, unit: 's', onInput: (v, f) => { st.duration = v; if (f && cur) app.commit('Transition duration', (q) => setTransition(q, selCut.id, { ...cur, duration: v })); } }),
        h('div.cl-row', null,
            select(Object.entries(EASINGS).filter(([k]) => k !== 'hold').map(([k, e]) => [k, e.label]), cur ? cur.easing : st.easing, (v) => { st.easing = v; if (cur) app.commit('Transition easing', (q) => setTransition(q, selCut.id, { ...cur, easing: v })); }, { title: 'Easing' }),
            select([['left', 'From right'], ['right', 'From left'], ['up', 'From bottom'], ['down', 'From top']], cur ? cur.direction : st.direction, (v) => { st.direction = v; if (cur) app.commit('Transition direction', (q) => setTransition(q, selCut.id, { ...cur, direction: v })); }, { title: 'Direction (directional transitions)' })),
        h('div.cl-row', null,
            cur ? btn('Remove', () => app.commit('Remove transition', (q) => { clipById(q, selCut.id).transitionIn = null; }), { icon: 'times' }) : null,
            btn('Apply to all cuts', () => app.commit('Transition on all cuts', (q) => setTransitionAll(q, { type: (cur && cur.type) || 'dissolve', duration: st.duration, easing: st.easing, direction: st.direction })), { icon: 'clone' }),
            btn('Randomize', () => app.commit('Random transitions', (q) => setTransitionAll(q, { duration: st.duration, easing: st.easing, direction: st.direction }, { random: Object.keys(TRANSITIONS) })), { icon: 'random' }),
            btn('None anywhere', () => app.commit('Clear transitions', (q) => { for (const c of q.clips) c.transitionIn = null; }), { icon: 'ban' }))
    ];
    const secs = Object.entries(groups).map(([g, items]) => section(g, [h('div.cl-tiles', null, items.map(([k, d]) => h('button.cl-tile', { type: 'button', 'aria-pressed': cur && cur.type === k ? 'true' : 'false', onclick: () => apply(k) }, icon(TR_ICON[g]), h('span', null, d.label))))]));
    clear(root).append(...head, ...secs, h('p.cl-note', null, 'Transitions are centred on the cut and use the clips\' extra footage as handles. Duration is capped by the shorter clip.'));
}

const TR_ICON = { Basic: 'adjust', Motion: 'arrows-alt-h', Stylized: 'bolt', Shape: 'shapes', '3D': 'cube' };

/* ---------------- filters ---------------- */
export function filtersPanel(app, root) {
    const sel = app.selected().filter((c) => c.grade);
    const cur = sel[0] && sel[0].grade.look;
    const grid = h('div.cl-looks.cl-looks--grid', null, [['', 'None'], ...Object.entries(LOOKS).map(([k, L]) => [k, L.label])].map(([k, label]) => h('button.cl-look', {
        type: 'button', 'aria-pressed': (cur ? cur.id : '') === k ? 'true' : 'false',
        onclick: () => {
            if (!sel.length) { applyLookLayer(app, k); return; }
            app.commit(`Filter: ${label}`, (q) => { for (const s of sel) clipById(q, s.id).grade.look = k ? { id: k, intensity: cur?.intensity ?? 1 } : null; });
        }
    }, label)));
    clear(root).append(
        h('p.cl-note', null, sel.length ? `Applies to ${sel.length} selected clip(s). Intensity and the full colour controls are in the inspector.` : 'No clip selected: a filter becomes an adjustment layer at the playhead.'),
        grid,
        h('div.cl-row', null,
            btn('Apply to all clips', () => app.commit('Filter on all', (q) => { const k = cur ? cur.id : null; for (const c of q.clips) if (c.grade && ['video', 'image', 'gif'].includes(c.kind)) c.grade.look = k ? { id: k, intensity: cur.intensity ?? 1 } : null; }), { icon: 'clone', disabled: !sel.length }),
            btn('Adjustment layer', () => applyLookLayer(app, cur ? cur.id : ''), { icon: 'layer-group' })));
}

function applyLookLayer(app, k) {
    app.commit('Adjustment layer', (q) => {
        const c = createClip('adjustment', { label: k ? LOOKS[k].label : 'Adjustment' });
        if (k) c.grade.look = { id: k, intensity: 1 };
        c.duration = Math.max(2, app.duration() - app.T || 5);
        placeClip(q, c, app.T);
        app.sel = new Set([c.id]);
    });
}
