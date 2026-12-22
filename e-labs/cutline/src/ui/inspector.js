/* ============================================================
   Cutline — inspector. Declarative-ish: a list of sections per clip
   kind, each built from keyframe-aware fields (fields.js). With
   nothing selected it shows the project (canvas, background, mix).
   ============================================================ */

import { h, icon, btn, iconBtn, clear, section, select, toggle, segmented, tip, menu, toast, slider } from './dom.js';
import { num, bool, choice, color, labeled, valueAt, tauOf } from './fields.js';
import { curveEditor, colorWheel } from './curve-editor.js';
import { clipById, mainTrack, ASPECTS, FPS_CHOICES, HSL_BANDS, defaultColor, createClip } from '../engine/project.js';
import { EFFECTS, BLEND_MODES, LOOKS, TEXT_PRESETS, FONTS, SHAPES, STICKER_EMOJI } from '../engine/catalog.js';
import { ANIM_IN, ANIM_LABELS, ANIM_OUT, ANIM_LOOP, EASINGS } from '../engine/keyframes.js';
import { SPEED_PRESETS, applyPresetOnBeat, SPEED_MIN, SPEED_MAX } from '../engine/time.js';
import { retimeSnapped, relayout, LAYOUTS, applyLayout, ATTRIBUTE_GROUPS, pasteAttributes, addEffect as addEffectTo } from '../engine/timeline.js';
import { VOICE_FX } from '../engine/mixer.js';
import { uid, deepClone, getPath, setPath, timecode } from '../engine/util.js';
import { ensureFont } from '../render/raster.js';

/** An explanation for a section: shown behind the (i) in its head, not as body text (Inspector.sec). */
const info = (text) => ({ __info: text });

const PRETTY = (s) => s.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
const VISUAL_MEDIA = new Set(['video', 'image', 'gif', 'color']);

export class Inspector {
    constructor(app, root) {
        this.app = app;
        this.root = root;
        this.open = new Map();
        this.tab = 'edit';
        // Rebuilds are batched to one per frame: a commit that also changes the
        // selection used to rebuild the whole inspector twice, synchronously.
        app.on('select', () => this.schedule(true));
        app.on('change', () => this.schedule(false));
        app.on('media', () => this.schedule(true));
        app.on('time', () => { if (!app.playing && this.hasKeyframes()) this.soon(); });
        app.on('play', (on) => { if (!on) this.soon(); });
        app.on('paste-attributes', (ids) => this.pasteDialog(ids));
        this.render();
    }

    hasKeyframes() { const c = this.app.primary(); return !!(c && Object.keys(c.keyframes || {}).length); }
    soon() { clearTimeout(this.t); this.t = setTimeout(() => this.render(true), 60); }
    schedule(force) {
        this.force = this.force || force;
        if (this.raf) return;
        this.raf = requestAnimationFrame(() => { this.raf = 0; const f = this.force; this.force = false; this.render(f); });
    }
    /** What the inspector shows, as a string: an edit elsewhere does not rebuild it. */
    viewKey() {
        const app = this.app, p = app.p, c = app.primary();
        if (!c) return 'p' + JSON.stringify({ ...p, clips: p.clips.length, modified: 0, media: Object.keys(p.media) });
        return 'c' + [...app.sel].join(',') + JSON.stringify([app.selected(), c.mediaId && p.media[c.mediaId], this.tab, app.beats().beats.length]);
    }

    sec(title, body, opts = {}) {
        const key = (this.kindKey || '') + ':' + title;
        // explanations ride in the section head as one (i) tip; the body keeps only controls
        const notes = [];
        if (Array.isArray(body)) body = body.filter((x) => (x && x.__info ? (notes.push(x.__info), false) : true));
        const actions = notes.length ? [...[opts.actions || []].flat(), tip(notes.join(' '))] : opts.actions;
        const s = section(title, body, { ...opts, actions, open: this.open.has(key) ? this.open.get(key) : opts.open !== false });
        s.addEventListener('toggle', () => this.open.set(key, s.open));
        return s;
    }

    render(force = true) {
        if (this.root.contains(document.activeElement) && document.activeElement.matches('input[type=text],textarea,input[type=number]')) return;
        const key = this.viewKey();
        if (!force && key === this.lastKey) return;
        this.lastKey = key;
        const scroll = this.root.scrollTop;
        const app = this.app;
        const c = app.primary();
        clear(this.root);
        if (!c) { this.kindKey = 'project'; this.root.append(...this.projectSections()); }
        else {
            this.kindKey = c.kind;
            const n = app.sel.size;
            this.root.appendChild(this.header(c, n));
            for (const s of this.sectionsFor(c)) if (s) this.root.appendChild(s);
        }
        if (scroll) this.root.scrollTop = scroll;
    }

    header(c, n) {
        const app = this.app;
        const m = c.mediaId && app.p.media[c.mediaId];
        const name = h('input.cl-input.cl-insp__name', { type: 'text', value: c.label || (m && m.name) || PRETTY(c.kind), 'aria-label': 'Clip name' });
        name.addEventListener('change', () => app.commit('Rename clip', (q) => { clipById(q, c.id).label = name.value; }, { remix: false }));
        const tl = timecode(tauOf(app, c), app.p.canvas.fps);
        const durEditable = !['video', 'audio'].includes(c.kind) || c.freeze;
        const dur = h('input.cl-num.cl-insp__dur', { type: 'number', min: 0.04, step: 0.1, value: c.duration.toFixed(2), disabled: !durEditable, title: durEditable ? 'Duration (s)' : 'Duration follows the trimmed range and speed', 'aria-label': 'Duration in seconds' });
        dur.addEventListener('change', () => app.commit('Duration', (q) => { const x = clipById(q, c.id); x.duration = Math.max(1 / q.canvas.fps, +dur.value || x.duration); retimeSnapped(q, x); relayout(q); }));
        return h('div.cl-insp__head', null,
            h('div.cl-insp__kind', null, icon(KIND_ICON[c.kind] || 'square'), h('span', null, PRETTY(c.kind)), n > 1 ? h('span.cl-pill', { title: 'Static edits apply to every selected clip' }, `${n} selected`) : null),
            name,
            h('div.cl-insp__meta', null,
                h('span.cl-insp__kv', { title: 'Where the clip starts on the timeline' }, h('span.cl-insp__k', null, 'Start'), timecode(c.start, app.p.canvas.fps)),
                h('span.cl-insp__kv', null, h('span.cl-insp__k', null, 'Length'), dur, h('span.cl-unit', null, 's')),
                h('span.cl-grow'),
                h('span.cl-insp__kv', { title: 'Playhead within the clip: keyframes are set here' }, h('span.cl-insp__k', null, 'At'), tl)),
            m && m.missing ? h('p.cl-warn', null, icon('exclamation-triangle'), ' Media is missing. Relink it in the Media panel.') : null);
    }

    sectionsFor(c) {
        const out = [];
        if (c.kind === 'text') out.push(this.textSection(c));
        if (c.kind === 'caption') out.push(this.captionClipSection(c));
        if (c.kind === 'sticker') out.push(this.stickerSection(c));
        if (c.kind === 'shape') out.push(this.shapeSection(c));
        if (c.kind === 'progress') out.push(this.progressSection(c));
        if (c.kind === 'countdown') out.push(this.countdownSection(c));
        if (c.kind === 'color') out.push(this.sec('Colour clip', [color(this.app, c, 'fill', 'Fill')]));
        if (c.transform) out.push(this.transformSection(c));
        if (c.transform) out.push(this.animSection(c));
        if (c.kind === 'video' || c.kind === 'audio') out.push(this.speedSection(c));
        if (c.grade) out.push(this.colorSection(c));
        if (c.effects && c.kind !== 'audio') out.push(this.effectsSection(c));
        if (c.key) out.push(this.keySection(c));
        if (c.audio && (c.kind === 'audio' || (this.app.p.media[c.mediaId]?.hasAudio && !c.audio.detached))) out.push(this.audioSection(c));
        if (c.kind !== 'audio') out.push(this.modsSection(c));
        out.push(this.keyframesSection(c));
        return out;
    }

    /* ---------------- transform ---------------- */
    transformSection(c) {
        const app = this.app, t = c.transform;
        const isMedia = VISUAL_MEDIA.has(c.kind);
        const onMain = c.trackId === mainTrack(app.p).id;
        const body = [
            num(app, c, 'transform.x', 'Position X', { min: -1, max: 1, step: 0.001, def: 0 }),
            num(app, c, 'transform.y', 'Position Y', { min: -1, max: 1, step: 0.001, def: 0 }),
            num(app, c, 'transform.scale', 'Scale', { min: 0.05, max: 5, step: 0.01, def: 1, log: true }),
            num(app, c, 'transform.rotation', 'Rotation', { min: -360, max: 360, step: 0.5, unit: '°', def: 0 }),
            num(app, c, 'transform.opacity', 'Opacity', { min: 0, max: 1, step: 0.01, def: 1 }),
            h('div.cl-row', null,
                bool(app, c, 'transform.flipH', 'Flip H'), bool(app, c, 'transform.flipV', 'Flip V'),
                btn('Reset', () => app.commit('Reset transform', (q) => { const x = clipById(q, c.id); Object.assign(x.transform, { x: 0, y: 0, scale: 1, rotation: 0, rotX: 0, rotY: 0, opacity: 1, flipH: false, flipV: false }); for (const k of Object.keys(x.keyframes)) if (k.startsWith('transform.')) delete x.keyframes[k]; }), { icon: 'undo' })),
            choice(app, c, 'blend', BLEND_MODES.map((b) => [b, PRETTY(b)]), 'Blend mode')
        ];
        if (isMedia && c.kind !== 'color') {
            body.push(segmented([['cover', 'Fill'], ['contain', 'Fit'], ['stretch', 'Stretch']], t.fit, (v) => app.commit('Fit', (q) => { clipById(q, c.id).transform.fit = v; })));
        }
        const d3 = [
            num(app, c, 'transform.rotX', 'Tilt X', { min: -85, max: 85, step: 0.5, unit: '°', def: 0 }),
            num(app, c, 'transform.rotY', 'Tilt Y', { min: -85, max: 85, step: 0.5, unit: '°', def: 0 }),
            num(app, c, 'transform.perspective', 'Perspective', { min: 0, max: 1, def: 0.6, title: 'Camera depth: higher is a closer camera with stronger foreshortening' })
        ];
        const crop = isMedia ? [
            num(app, c, 'transform.crop.l', 'Crop left', { min: 0, max: 0.45, kf: false, def: 0 }),
            num(app, c, 'transform.crop.r', 'Crop right', { min: 0, max: 0.45, kf: false, def: 0 }),
            num(app, c, 'transform.crop.t', 'Crop top', { min: 0, max: 0.45, kf: false, def: 0 }),
            num(app, c, 'transform.crop.b', 'Crop bottom', { min: 0, max: 0.45, kf: false, def: 0 }),
            num(app, c, 'transform.lens', 'Lens correction', { min: -1, max: 1, kf: false, def: 0, title: 'Negative values pull in a fisheye (barrel) image; positive values correct pincushion' })
        ] : [];
        const layout = !onMain ? h('div.cl-chips', null, Object.entries(LAYOUTS).map(([k, L]) => h('button.cl-chip', {
            type: 'button', title: `Place the selected clips in the "${L.label}" layout (in selection order)`,
            onclick: () => app.commit('Layout', (q) => applyLayout(q, [...app.sel], k))
        }, L.label))) : null;
        const cell = t.cell ? h('p.cl-note', null, 'In a layout cell. ', h('button.cl-linkbtn', { type: 'button', onclick: () => app.commit('Leave layout', (q) => { clipById(q, c.id).transform.cell = null; }) }, 'Free it')) : null;
        return h('div', null,
            this.sec('Transform', [...body, cell]),
            this.sec('3D', d3, { open: false }),
            crop.length ? this.sec('Crop & lens', crop, { open: false }) : null,
            layout ? this.sec('Layout', [layout, info('Select several overlay clips, then pick a layout. The main-track clip stays full frame unless you select it too.')], { open: false }) : null);
    }

    /* ---------------- animation ---------------- */
    animSection(c) {
        const app = this.app;
        const row = (key, list, label) => {
            const a = c.anim[key];
            return h('div.cl-anim', null,
                labeled(label, select(list.map((x) => [x, ANIM_LABELS[x] || PRETTY(x)]), a.type, (v) => app.commit(`${label} animation`, (q) => { for (const id of app.sel) { const x = clipById(q, id); if (x && x.anim) x.anim[key].type = v; } }))),
                key === 'loop'
                    ? num(app, c, 'anim.loop.period', 'Period', { min: 0.2, max: 4, step: 0.05, unit: 's', kf: false, def: 1.2 })
                    : num(app, c, `anim.${key}.duration`, 'Length', { min: 0.1, max: Math.max(0.2, Math.min(3, c.duration)), step: 0.05, unit: 's', kf: false, def: 0.4 }));
        };
        return this.sec('Animation', [row('in', ANIM_IN, 'In'), row('out', ANIM_OUT, 'Out'), row('loop', ANIM_LOOP, 'Loop'), h('button.cl-linkbtn', { type: 'button', onclick: () => app.emit('panel', { tab: 'motion' }) }, icon('running'), ' Browse the motion library')], { open: c.kind === 'text' || c.kind === 'sticker' });
    }

    /* ---------------- speed ---------------- */
    speedSection(c) {
        const app = this.app;
        const sp = c.speed;
        const set = (fn, label, final = true) => app.commit(label, (q) => { for (const id of app.sel.size ? app.sel : [c.id]) { const x = clipById(q, id); if (!x || !x.speed) continue; fn(x); retimeSnapped(q, x); } relayout(q); });
        const body = [segmented([['constant', 'Constant'], ['curve', 'Curve']], sp.mode, (v) => set((x) => { x.speed.mode = v; if (v === 'curve' && !x.speed.points) x.speed.points = [[0, x.speed.value || 1], [1, x.speed.value || 1]]; }, 'Speed mode'))];
        if (sp.mode !== 'curve') {
            body.push(slider({ label: 'Speed', min: SPEED_MIN, max: SPEED_MAX, value: sp.value || 1, log: true, unit: 'x', fmt: (v) => (+v).toFixed(v < 1 ? 2 : 1),
                onInput: (v, final) => { if (final) set((x) => { x.speed.value = +(+v).toFixed(3); }, 'Speed'); } }));
            body.push(h('div.cl-chips', null, [0.25, 0.5, 1, 1.5, 2, 4, 10].map((v) => h('button.cl-chip', { type: 'button', onclick: () => set((x) => { x.speed.value = v; }, 'Speed') }, v + 'x'))));
        } else {
            body.push(curveEditor({ points: sp.points || [[0, 1], [1, 1]], kind: 'speed', onChange: (pts, final) => { if (final) set((x) => { x.speed.points = pts.map(([a, b]) => [+a.toFixed(4), +b.toFixed(3)]); }, 'Speed curve'); } }));
            body.push(info('Tap to add a point, drag to shape the ramp, double-tap a point to remove it. The source range stays fixed, so a faster section shortens the clip.'));
        }
        const beats = app.beats().beats;
        body.push(h('div.cl-sub', null, 'Speed-ramp presets'));
        body.push(h('div.cl-chips', null, Object.entries(SPEED_PRESETS).map(([k, P]) => h('button.cl-chip', {
            type: 'button', title: beats.length ? `${P.label}: the ramp's peak lands on the beat nearest the playhead` : P.label,
            onclick: () => set((x) => {
                const near = beats.length ? beats.reduce((b, v) => (Math.abs(v - app.T) < Math.abs(b - app.T) ? v : b), beats[0]) : null;
                const inClip = near !== null && near > x.start && near < x.start + x.duration ? near : null;
                applyPresetOnBeat(x, k, inClip);
            }, `Speed ramp: ${P.label}`)
        }, P.label))));
        body.push(h('div.cl-row', null,
            bool(app, c, 'reverse', 'Reverse', { remix: true }),
            bool(app, c, 'speed.preservePitch', 'Keep voice pitch', { remix: true, title: 'Time-stretch (WSOLA) instead of varispeed when the speed is constant' })));
        if (c.kind === 'video') body.push(info('Smooth slow motion: Cutline blends neighbouring frames rather than inventing new ones (no optical-flow model).'));
        return this.sec('Speed', body, { open: false });
    }

    /* ---------------- colour ---------------- */
    colorSection(c) {
        const app = this.app, g = c.grade;
        const look = h('div.cl-looks', null, [['', 'None'], ...Object.entries(LOOKS).map(([k, L]) => [k, L.label])].map(([k, label]) => h('button.cl-look', {
            type: 'button', 'aria-pressed': (g.look ? g.look.id : '') === k ? 'true' : 'false',
            onclick: () => app.commit('Look', (q) => { for (const id of app.sel) { const x = clipById(q, id); if (x && x.grade) x.grade.look = k ? { id: k, intensity: x.grade.look?.intensity ?? 1 } : null; } })
        }, label)));
        const basic = [
            ['exposure', 'Exposure', -1, 1], ['contrast', 'Contrast', -1, 1], ['highlights', 'Highlights', -1, 1], ['shadows', 'Shadows', -1, 1],
            ['whites', 'Whites', -1, 1], ['blacks', 'Blacks', -1, 1], ['saturation', 'Saturation', -1, 1], ['vibrance', 'Vibrance', -1, 1],
            ['temperature', 'Temperature', -1, 1], ['tint', 'Tint', -1, 1], ['sharpness', 'Sharpness', 0, 1], ['vignette', 'Vignette', -1, 1], ['grain', 'Grain', 0, 1], ['fade', 'Fade', 0, 1]
        ].map(([k, l, a, b]) => num(app, c, `grade.${k}`, l, { min: a, max: b, def: 0 }));
        const band = this.hslBand ?? 0;
        const hsl = [
            h('div.cl-swatches', null, HSL_BANDS.map((b, i) => h('button.cl-swatch', { type: 'button', title: PRETTY(b), 'aria-pressed': i === band ? 'true' : 'false', style: { background: `hsl(${[0, 30, 58, 120, 180, 225, 275, 315][i]},70%,52%)` }, onclick: () => { this.hslBand = i; this.render(); } }))),
            num(app, c, `grade.hsl.${band}.h`, 'Hue', { min: -1, max: 1, kf: false, def: 0 }),
            num(app, c, `grade.hsl.${band}.s`, 'Saturation', { min: -1, max: 1, kf: false, def: 0 }),
            num(app, c, `grade.hsl.${band}.l`, 'Luminance', { min: -1, max: 1, kf: false, def: 0 })
        ];
        const ch = this.curveCh || 'rgb';
        const curves = [
            segmented([['rgb', 'RGB'], ['r', 'R'], ['g', 'G'], ['b', 'B']], ch, (v) => { this.curveCh = v; this.render(); }),
            curveEditor({ points: g.curves[ch], stroke: { rgb: '#e2e8f0', r: '#ef4444', g: '#22c55e', b: '#3b82f6' }[ch], onChange: (pts, final) => app.live('Curves', (q) => { for (const id of app.sel) { const x = clipById(q, id); if (x && x.grade) x.grade.curves[ch] = pts.map(([a, b]) => [+a.toFixed(4), +b.toFixed(4)]); } }, final) }),
            btn('Reset curve', () => app.commit('Reset curve', (q) => { clipById(q, c.id).grade.curves[ch] = [[0, 0], [1, 1]]; }), { icon: 'undo' })
        ];
        const wheels = h('div.cl-wheels', null, ['lift', 'gamma', 'gain', 'offset'].map((w) => {
            const v = g.wheels[w];
            const mean = (v[0] + v[1] + v[2]) / 3;
            const chroma = v.map((x) => x - mean);
            return h('div.cl-wheel-col', null,
                colorWheel({ value: chroma, label: PRETTY(w), onChange: (nv, final) => app.live(`${w} wheel`, (q) => { const x = clipById(q, c.id); const m = (x.grade.wheels[w].reduce((a, b) => a + b, 0)) / 3; x.grade.wheels[w] = nv.map((k) => +(k + m).toFixed(4)); }, final) }),
                slider({ label: 'Master', min: -0.5, max: 0.5, value: mean, onInput: (m, final) => app.live(`${w} master`, (q) => { const x = clipById(q, c.id); const cur = x.grade.wheels[w]; const cm = (cur[0] + cur[1] + cur[2]) / 3; x.grade.wheels[w] = cur.map((k) => +(k - cm + m).toFixed(4)); }, final) }));
        }));
        const lutIds = [...app.lib.luts.keys()];
        const lut = [
            h('div.cl-row', null,
                select([['', 'No LUT'], ...lutIds.map((id) => [id, app.lib.lutNames.get(id) || id])], g.lut ? g.lut.id : '', (v) => app.commit('LUT', (q) => { clipById(q, c.id).grade.lut = v ? { id: v, name: app.lib.lutNames.get(v) || v, intensity: 1 } : null; })),
                btn('Import .cube', () => app.emit('import-lut', c.id), { icon: 'file-import' })),
            g.lut ? num(app, c, 'grade.lut.intensity', 'LUT intensity', { min: 0, max: 1, kf: false, def: 1 }) : null
        ];
        const tools = h('div.cl-row', null,
            btn('Auto colour', () => app.emit('auto-color', c.id), { icon: 'magic', title: 'Stretch levels and neutralize the colour cast from the frame at the playhead' }),
            btn('Match to…', (e) => app.emit('color-match', { id: c.id, x: e.clientX, y: e.clientY }), { icon: 'eye-dropper', title: 'Match this clip\'s colour statistics to another clip' }),
            btn('Apply to all', () => app.commit('Copy grade to all', (q) => { for (const x of q.clips) if (x.grade && x.id !== c.id && VISUAL_MEDIA.has(x.kind)) x.grade = deepClone(c.grade); }), { icon: 'clone', title: 'Copy this grade to every video and image clip' }),
            btn('Reset', () => app.commit('Reset colour', (q) => { const x = clipById(q, c.id); x.grade = defaultColor(); for (const k of Object.keys(x.keyframes)) if (k.startsWith('grade.')) delete x.keyframes[k]; }), { icon: 'undo' }));
        return h('div', null,
            this.sec('Filter / look', [look, g.look ? num(app, c, 'grade.look.intensity', 'Intensity', { min: 0, max: 1.5, kf: false, def: 1 }) : null], { open: true }),
            this.sec('Adjust', [tools, ...basic, bool(app, c, 'grade.skinProtect', 'Protect skin tones', { title: 'Reduces saturation and hue changes in the skin-tone range (a hue-band rule, not a face model)' })], { open: false }),
            this.sec('HSL', hsl, { open: false }),
            this.sec('Curves', curves, { open: false }),
            this.sec('Colour wheels', [wheels], { open: false }),
            this.sec('LUT', lut, { open: false }));
    }

    /* ---------------- effects ---------------- */
    effectsSection(c) {
        const app = this.app;
        const add = btn('Add effect', (e) => {
            const groups = {};
            for (const [k, d] of Object.entries(EFFECTS)) (groups[d.group] = groups[d.group] || []).push([k, d]);
            const r = e.currentTarget.getBoundingClientRect();
            menu(r.left, r.bottom + 4, Object.entries(groups).flatMap(([g, list], gi) => [...(gi ? ['-'] : []), ...list.map(([k, d]) => ({ label: `${g}: ${d.label}`, onClick: () => this.addEffect(c, k) }))]));
        }, { icon: 'plus' });
        const list = (c.effects || []).map((e, i) => {
            const d = EFFECTS[e.id];
            if (!d) return null;
            const params = Object.entries(d.params).map(([n, pd]) => pd.options
                ? labeled(PRETTY(n), select(pd.options.map((o, k) => [k, o]), e.params?.[n] ?? pd.def, (v) => app.commit(d.label, (q) => { setPath(clipById(q, c.id), `effects.${i}.params.${n}`, +v); })))
                : num(app, c, `effects.${i}.params.${n}`, PRETTY(n), { min: 0, max: 1, def: pd.def }));
            return h('div.cl-fx', { class: e.enabled === false ? 'is-off' : '' },
                h('div.cl-fx__head', null,
                    toggle('', e.enabled !== false, (on) => app.commit('Toggle effect', (q) => { clipById(q, c.id).effects[i].enabled = on; }), { title: 'Enable' }),
                    h('span.cl-fx__name', null, d.label, h('small', null, ` ${d.group}`)),
                    iconBtn('arrow-up', 'Move up', () => app.commit('Reorder effects', (q) => { const x = clipById(q, c.id); if (i > 0) [x.effects[i - 1], x.effects[i]] = [x.effects[i], x.effects[i - 1]]; this.remapFxKeys(x, i, i - 1); }), { disabled: i === 0 }),
                    iconBtn('trash-alt', 'Remove', () => app.commit('Remove effect', (q) => { const x = clipById(q, c.id); x.effects.splice(i, 1); this.dropFxKeys(x, i); }))),
                params);
        });
        return this.sec(c.kind === 'effect' || c.kind === 'adjustment' ? 'Effects on everything below' : 'Effects', [h('div.cl-row', null, add, c.effects.length ? btn('Clear', () => app.commit('Clear effects', (q) => { const x = clipById(q, c.id); x.effects = []; for (const k of Object.keys(x.keyframes)) if (k.startsWith('effects.')) delete x.keyframes[k]; }), { icon: 'times' }) : null), ...list], { open: c.kind === 'effect' || c.kind === 'adjustment' || c.effects.length > 0 });
    }

    addEffect(c, id) {
        const d = EFFECTS[id];
        this.app.commit(`Effect: ${d.label}`, (q) => addEffectTo(q, this.app.sel.size ? [...this.app.sel] : [c.id], id, EFFECTS));
    }
    remapFxKeys(x, a, b) {
        const ka = `effects.${a}.`, kb = `effects.${b}.`;
        const out = {};
        for (const [k, v] of Object.entries(x.keyframes)) out[k.startsWith(ka) ? kb + k.slice(ka.length) : k.startsWith(kb) ? ka + k.slice(kb.length) : k] = v;
        x.keyframes = out;
    }
    dropFxKeys(x, i) {
        const out = {};
        for (const [k, v] of Object.entries(x.keyframes)) {
            const m = /^effects\.(\d+)\.(.*)$/.exec(k);
            if (!m) { out[k] = v; continue; }
            const j = +m[1];
            if (j === i) continue;
            out[j > i ? `effects.${j - 1}.${m[2]}` : k] = v;
        }
        x.keyframes = out;
        x.mods = (x.mods || []).filter((md) => !md.path.startsWith(`effects.${i}.`));
    }

    /* ---------------- key, mask, cutout ---------------- */
    keySection(c) {
        const app = this.app, k = c.key, m = c.mask;
        const keyBody = [segmented([['none', 'Off'], ['chroma', 'Chroma'], ['luma', 'Luma']], k.type, (v) => app.commit('Key type', (q) => { clipById(q, c.id).key.type = v; }))];
        if (k.type === 'chroma') keyBody.push(
            h('div.cl-row', null, color(app, c, 'key.color', 'Key colour'), btn('Pick', () => app.emit('eyedropper', { id: c.id, path: 'key.color' }), { icon: 'eye-dropper', title: 'Click the preview to sample the key colour' })),
            num(app, c, 'key.similarity', 'Intensity', { min: 0, max: 1, kf: false, def: 0.32 }),
            num(app, c, 'key.smoothness', 'Edge feather', { min: 0, max: 0.5, kf: false, def: 0.08 }),
            num(app, c, 'key.spill', 'Spill suppression', { min: 0, max: 1, kf: false, def: 0.5 }));
        if (k.type === 'luma') keyBody.push(
            num(app, c, 'key.low', 'Key out below', { min: 0, max: 1, kf: false, def: 0 }),
            num(app, c, 'key.high', 'Softness to', { min: 0, max: 1, kf: false, def: 0.25 }));
        if (k.type !== 'none') keyBody.push(bool(app, c, 'key.invert', 'Invert'));
        const maskBody = [select([['none', 'No mask'], ['linear', 'Linear'], ['mirror', 'Mirror (band)'], ['circle', 'Circle'], ['rect', 'Rectangle'], ['heart', 'Heart'], ['star', 'Star']], m.type, (v) => app.commit('Mask', (q) => { clipById(q, c.id).mask.type = v; }))];
        if (m.type !== 'none') maskBody.push(
            num(app, c, 'mask.x', 'Centre X', { min: -0.5, max: 0.5, def: 0 }), num(app, c, 'mask.y', 'Centre Y', { min: -0.5, max: 0.5, def: 0 }),
            num(app, c, 'mask.w', 'Width', { min: 0.02, max: 1.5, def: 0.6 }), num(app, c, 'mask.h', 'Height', { min: 0.02, max: 1.5, def: 0.6 }),
            num(app, c, 'mask.rotation', 'Rotation', { min: -180, max: 180, step: 0.5, unit: '°', def: 0 }),
            num(app, c, 'mask.feather', 'Feather', { min: 0, max: 0.5, def: 0.05 }),
            m.type === 'rect' ? num(app, c, 'mask.round', 'Roundness', { min: 0, max: 1, def: 0 }) : null,
            bool(app, c, 'mask.invert', 'Invert'),
            m.follow ? h('p.cl-note', null, icon('crosshairs'), ' Follows a tracked point. ', h('button.cl-linkbtn', { type: 'button', onclick: () => app.commit('Stop mask tracking', (q) => { clipById(q, c.id).mask.follow = null; }) }, 'Stop')) : btn('Track mask to subject…', () => app.emit('tool', { tool: 'track', target: 'mask', id: c.id }), { icon: 'crosshairs' }));
        const seg = c.segment || {};
        const segBody = c.kind === 'video' || c.kind === 'image' ? [
            toggle('Remove background (person)', !!seg.enabled, (on) => app.emit('cutout', { id: c.id, on })),
            seg.enabled ? num(app, c, 'segment.threshold', 'Edge threshold', { min: 0.1, max: 0.9, kf: false, def: 0.5 }) : null,
            seg.enabled ? bool(app, c, 'segment.invert', 'Keep background, remove person') : null,
            info('MediaPipe selfie segmenter, run in this browser on every frame. The model (about 250 kB) downloads on first use.')
        ] : [];
        return h('div', null,
            this.sec('Chroma / luma key', keyBody, { open: k.type !== 'none' }),
            this.sec('Mask', maskBody, { open: m.type !== 'none' }),
            segBody.length ? this.sec('Cutout', segBody, { open: !!seg.enabled }) : null);
    }

    /* ---------------- audio ---------------- */
    audioSection(c) {
        const app = this.app, a = c.audio;
        const fx = Object.entries(VOICE_FX);
        const body = [
            num(app, c, 'audio.volume', 'Volume', { min: 0, max: 4, step: 0.01, def: 1, fmt: (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-inf'), unit: 'dB', title: 'Linear gain shown in dB. Keyframe it for rubber-band volume.' }),
            num(app, c, 'audio.pan', 'Pan', { min: -1, max: 1, kf: false, def: 0 }),
            h('div.cl-row', null, bool(app, c, 'audio.mute', 'Mute', { remix: true })),
            num(app, c, 'audio.fadeIn', 'Fade in', { min: 0, max: Math.min(10, c.duration / 2), step: 0.05, unit: 's', kf: false, def: 0 }),
            num(app, c, 'audio.fadeOut', 'Fade out', { min: 0, max: Math.min(10, c.duration / 2), step: 0.05, unit: 's', kf: false, def: 0 })
        ];
        const proc = [
            labeled('Voice effect', select(fx, a.voiceFx, (v) => app.commit('Voice effect', (q) => { clipById(q, c.id).audio.voiceFx = v; }))),
            num(app, c, 'audio.denoise', 'Noise reduction', { min: 0, max: 1, kf: false, def: 0, title: 'Spectral subtraction against a noise profile learned from the quietest 10% of the clip (DSP, not a neural model)' }),
            bool(app, c, 'audio.enhance', 'Voice enhance', { remix: true, title: 'High-pass, presence EQ, de-ess and gentle compression' }),
            bool(app, c, 'audio.karaoke', 'Remove centre vocal', { remix: true, title: 'Centre-channel cancellation: removes what is panned dead centre (usually the lead vocal) from a stereo mix. Not stem separation.' }),
            num(app, c, 'audio.eq.low', 'EQ low', { min: -12, max: 12, step: 0.5, unit: 'dB', kf: false, def: 0 }),
            num(app, c, 'audio.eq.mid', 'EQ mid', { min: -12, max: 12, step: 0.5, unit: 'dB', kf: false, def: 0 }),
            num(app, c, 'audio.eq.high', 'EQ high', { min: -12, max: 12, step: 0.5, unit: 'dB', kf: false, def: 0 }),
            num(app, c, 'audio.compressor', 'Compressor', { min: 0, max: 1, kf: false, def: 0 })
        ];
        const tools = [];
        if (c.kind === 'audio') tools.push(btn('Analyse beats', () => app.emit('analyze-music', c.mediaId), { icon: 'drum' }));
        tools.push(btn('Audition', () => app.audio.audition(c.mediaId, c.in), { icon: 'headphones' }));
        return h('div', null,
            this.sec('Audio', [...body, h('div.cl-row', null, tools)]),
            this.sec('Audio processing', proc, { open: !!(a.denoise || a.enhance || a.karaoke || a.voiceFx !== 'none') }));
    }

    /* ---------------- modulation (beat / audio reactive) ---------------- */
    modsSection(c) {
        const app = this.app;
        const paths = this.numericPaths(c);
        const list = (c.mods || []).map((md, i) => h('div.cl-mod', null,
            h('div.cl-mod__head', null, h('strong', null, paths.find((p) => p[0] === md.path)?.[1] || md.path), h('span', null, md.source === 'beat' ? ' on beats' : ` from ${md.band || 'level'}`),
                h('span.cl-grow'), iconBtn('trash-alt', 'Remove', () => app.commit('Remove modulation', (q) => { clipById(q, c.id).mods.splice(i, 1); }))),
            slider({ label: 'Amount', min: -2, max: 2, value: md.amount, onInput: (v, f) => app.live('Modulation', (q) => { clipById(q, c.id).mods[i].amount = v; }, f) }),
            md.source === 'beat' ? slider({ label: 'Decay', min: 0.03, max: 1, value: md.decay || 0.18, unit: 's', onInput: (v, f) => app.live('Modulation', (q) => { clipById(q, c.id).mods[i].decay = v; }, f) }) : null,
            md.source === 'beat' ? labeled('Every', select([[1, 'beat'], [2, '2nd beat'], [4, 'bar (4)']], md.every || 1, (v) => app.commit('Modulation', (q) => { clipById(q, c.id).mods[i].every = +v; }))) : labeled('Band', select(['level', 'bass', 'mid', 'high'], md.band || 'level', (v) => app.commit('Modulation', (q) => { clipById(q, c.id).mods[i].band = v; })))));
        const addBtn = btn('Link a parameter…', (e) => {
            const r = e.currentTarget.getBoundingClientRect();
            menu(r.left, r.bottom + 4, paths.flatMap(([p, label]) => [
                { label: `${label}: pulse on beats`, icon: 'drum', onClick: () => app.commit('Beat modulation', (q) => { const x = clipById(q, c.id); x.mods = x.mods || []; x.mods.push({ path: p, source: 'beat', amount: p.endsWith('scale') ? 0.12 : p.endsWith('rotation') ? 6 : 0.3, decay: 0.18, every: 1 }); }) },
                { label: `${label}: follow audio level`, icon: 'wave-square', onClick: () => app.commit('Audio modulation', (q) => { const x = clipById(q, c.id); x.mods = x.mods || []; x.mods.push({ path: p, source: 'audio', band: 'bass', amount: p.endsWith('scale') ? 0.2 : 0.5 }); }) }
            ]));
        }, { icon: 'link' });
        return this.sec('Beat & audio reactive', [info('Drive any numeric parameter from the beat grid or the mix\'s level in a frequency band.'), addBtn, ...list], { open: !!(c.mods && c.mods.length) });
    }

    numericPaths(c) {
        const out = [];
        if (c.transform) out.push(['transform.scale', 'Scale'], ['transform.x', 'Position X'], ['transform.y', 'Position Y'], ['transform.rotation', 'Rotation'], ['transform.opacity', 'Opacity']);
        if (c.grade) out.push(['grade.exposure', 'Exposure'], ['grade.saturation', 'Saturation'], ['grade.contrast', 'Contrast'], ['grade.vignette', 'Vignette']);
        (c.effects || []).forEach((e, i) => { const d = EFFECTS[e.id]; if (d) for (const [n, pd] of Object.entries(d.params)) if (!pd.options) out.push([`effects.${i}.params.${n}`, `${d.label} ${n}`]); });
        return out;
    }

    /* ---------------- keyframes list ---------------- */
    keyframesSection(c) {
        const app = this.app;
        const rows = Object.entries(c.keyframes || {}).filter(([, k]) => k && k.length).map(([path, kfs]) => h('div.cl-kfrow', null,
            h('div.cl-kfrow__head', null, h('strong', null, path.replace(/^(transform|grade|audio)\./, '').replace(/^effects\.(\d+)\.params\./, (m, i) => (EFFECTS[c.effects[+i]?.id]?.label || 'Effect') + ' ')),
                h('span.cl-grow'), iconBtn('trash-alt', 'Delete all keyframes on this parameter', () => app.commit('Clear keyframes', (q) => { delete clipById(q, c.id).keyframes[path]; }))),
            h('div.cl-kfrow__list', null, kfs.map((k, i) => h('div.cl-kf-item', null,
                h('button.cl-linkbtn', { type: 'button', title: 'Go to this keyframe', onclick: () => app.seek(c.start + k.t) }, `${k.t.toFixed(2)} s`),
                h('span', null, typeof k.v === 'number' ? k.v.toFixed(3) : String(k.v)),
                select(Object.entries(EASINGS).map(([e, E]) => [e, E.label]), typeof k.ease === 'string' ? k.ease : 'custom', (v) => app.commit('Easing', (q) => { clipById(q, c.id).keyframes[path][i].ease = v; }), { title: 'Easing into the next keyframe' }),
                btn('', () => this.bezierDialog(c, path, i), { icon: 'bezier-curve', title: 'Custom Bézier velocity curve' }))))));
        return this.sec('Keyframes', rows.length ? [
            h('div.cl-row', null,
                btn('Previous', () => this.jumpKf(c, -1), { icon: 'step-backward' }),
                btn('Next', () => this.jumpKf(c, 1), { icon: 'step-forward' })),
            ...rows] : [h('p.cl-note', null, 'Press the diamond next to a slider to set a keyframe at the playhead. Change the value somewhere else on the clip to animate it.')], { open: rows.length > 0 });
    }

    jumpKf(c, dir) {
        const ts = [...new Set(Object.values(c.keyframes).flat().map((k) => +(c.start + k.t).toFixed(4)))].sort((a, b) => a - b);
        const T = this.app.T;
        const t = dir > 0 ? ts.find((x) => x > T + 1e-3) : [...ts].reverse().find((x) => x < T - 1e-3);
        if (t !== undefined) this.app.seek(t);
    }

    bezierDialog(c, path, i) {
        const k = c.keyframes[path][i];
        const cur = Array.isArray(k.ease) ? k.ease : [0.42, 0, 0.58, 1];
        const pts = [[0, 0], [cur[0], cur[1]], [cur[2], cur[3]], [1, 1]];
        const cv = h('canvas.cl-bez', { width: 480, height: 480 });
        cv.style.touchAction = 'none';
        const draw = () => {
            const ctx = cv.getContext('2d'), S = 480, P = 60, W = S - 2 * P;
            const X = (x) => P + x * W, Y = (y) => S - P - y * W;
            ctx.clearRect(0, 0, S, S);
            ctx.strokeStyle = 'rgba(148,163,184,0.3)'; ctx.strokeRect(P, P, W, W);
            ctx.strokeStyle = 'rgba(148,163,184,0.6)'; ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(pts[1][0]), Y(pts[1][1])); ctx.moveTo(X(1), Y(1)); ctx.lineTo(X(pts[2][0]), Y(pts[2][1])); ctx.stroke();
            ctx.strokeStyle = '#22d3d1'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.bezierCurveTo(X(pts[1][0]), Y(pts[1][1]), X(pts[2][0]), Y(pts[2][1]), X(1), Y(1)); ctx.stroke(); ctx.lineWidth = 1;
            ctx.fillStyle = '#fff'; for (const p of [pts[1], pts[2]]) { ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 12, 0, Math.PI * 2); ctx.fill(); }
        };
        let d = -1;
        const at = (e) => { const r = cv.getBoundingClientRect(); const sx = 480 / r.width; return [((e.clientX - r.left) * sx - 60) / 360, (480 - (e.clientY - r.top) * sx - 60) / 360]; };
        cv.addEventListener('pointerdown', (e) => { const p = at(e); d = Math.hypot(p[0] - pts[1][0], p[1] - pts[1][1]) < Math.hypot(p[0] - pts[2][0], p[1] - pts[2][1]) ? 1 : 2; cv.setPointerCapture(e.pointerId); });
        cv.addEventListener('pointermove', (e) => { if (d < 0) return; const p = at(e); pts[d] = [Math.min(1, Math.max(0, p[0])), Math.min(2, Math.max(-1, p[1]))]; draw(); });
        cv.addEventListener('pointerup', () => { d = -1; });
        draw();
        import('./dom.js').then(({ modal }) => modal('Velocity curve', h('div', null, cv, h('p.cl-note', null, 'Drag the two handles. Values above 1 overshoot.')), {
            actions: [{ label: 'Cancel', onClick: () => {} }, { label: 'Apply', primary: true, onClick: () => this.app.commit('Bézier easing', (q) => { clipById(q, c.id).keyframes[path][i].ease = [pts[1][0], pts[1][1], pts[2][0], pts[2][1]].map((v) => +v.toFixed(3)); }) }]
        }));
    }

    /* ---------------- text ---------------- */
    textSection(c) {
        const app = this.app, t = c.text;
        const ta = h('textarea.cl-input.cl-text-input', { rows: 3, 'aria-label': 'Text content' });
        ta.value = t.content;
        ta.addEventListener('input', () => app.live('Edit text', (q) => { clipById(q, c.id).text.content = ta.value; }));
        ta.addEventListener('change', () => app.endLive('Edit text'));
        const fonts = select(FONTS.map((f) => [f.name, f.name]), t.font, (v) => { ensureFont(v); app.commit('Font', (q) => { for (const id of app.sel) { const x = clipById(q, id); if (x && x.text) x.text.font = v; } }); });
        const presets = h('div.cl-chips', null, Object.entries(TEXT_PRESETS).map(([k, P]) => h('button.cl-chip', { type: 'button', onclick: () => { ensureFont(P.text.font); app.commit(`Style: ${P.label}`, (q) => { for (const id of app.sel) { const x = clipById(q, id); if (x && x.text) x.text = mergeDeep(x.text, P.text); } }); } }, P.label)));
        const style = [
            labeled('Font', fonts),
            num(app, c, 'text.size', 'Size', { min: 12, max: 400, step: 1, kf: false, def: 84 }),
            labeled('Weight', select([[300, 'Light'], [400, 'Regular'], [600, 'Semibold'], [700, 'Bold'], [800, 'Extra bold'], [900, 'Black']], t.weight, (v) => app.commit('Weight', (q) => { clipById(q, c.id).text.weight = +v; }))),
            h('div.cl-row', null, bool(app, c, 'text.italic', 'Italic'), bool(app, c, 'text.uppercase', 'Caps')),
            segmented([['left', '', 'align-left'], ['center', '', 'align-center'], ['right', '', 'align-right']], t.align, (v) => app.commit('Align', (q) => { clipById(q, c.id).text.align = v; })),
            color(app, c, 'text.color', 'Colour'),
            labeled('Fill', select([['solid', 'Solid'], ['linear', 'Gradient']], t.fill?.type || 'solid', (v) => app.commit('Fill', (q) => { const x = clipById(q, c.id); x.text.fill = { ...(x.text.fill || { colors: ['#ffffff', '#22d3d1'], angle: 90 }), type: v }; }))),
            t.fill?.type === 'linear' ? h('div', null, color(app, c, 'text.fill.colors.0', 'From'), color(app, c, 'text.fill.colors.1', 'To'), num(app, c, 'text.fill.angle', 'Angle', { min: 0, max: 360, step: 1, kf: false, unit: '°' })) : null,
            num(app, c, 'text.letterSpacing', 'Letter spacing', { min: -0.1, max: 0.5, step: 0.005, kf: false, def: 0 }),
            num(app, c, 'text.lineHeight', 'Line height', { min: 0.8, max: 2.2, step: 0.01, kf: false, def: 1.15 }),
            num(app, c, 'text.maxWidth', 'Wrap width', { min: 0.2, max: 1, kf: false, def: 0.86 }),
            num(app, c, 'text.curve', 'Curve', { min: -1, max: 1, kf: false, def: 0, title: 'Bend the line along an arc (text on a path)' })
        ];
        const deco = [
            color(app, c, 'text.stroke.color', 'Outline'), num(app, c, 'text.stroke.width', 'Outline width', { min: 0, max: 40, step: 0.5, kf: false, def: 0 }),
            color(app, c, 'text.shadow.color', 'Shadow'), num(app, c, 'text.shadow.blur', 'Shadow blur', { min: 0, max: 60, step: 1, kf: false, def: 0 }),
            num(app, c, 'text.shadow.y', 'Shadow offset', { min: -40, max: 40, step: 1, kf: false, def: 4 }), num(app, c, 'text.shadow.opacity', 'Shadow opacity', { min: 0, max: 1, kf: false, def: 0.6 }),
            color(app, c, 'text.glow.color', 'Glow'), num(app, c, 'text.glow.size', 'Glow size', { min: 0, max: 80, step: 1, kf: false, def: 0 }),
            labeled('Background', select([['block', 'Block'], ['line', 'Per line']], t.bg.mode, (v) => app.commit('Background', (q) => { clipById(q, c.id).text.bg.mode = v; }))),
            color(app, c, 'text.bg.color', 'Background colour'), num(app, c, 'text.bg.opacity', 'Background opacity', { min: 0, max: 1, kf: false, def: 0 }),
            num(app, c, 'text.bg.pad', 'Padding', { min: 0, max: 80, step: 1, kf: false, def: 18 }), num(app, c, 'text.bg.radius', 'Corner radius', { min: 0, max: 60, step: 1, kf: false, def: 14 })
        ];
        return h('div', null,
            this.sec('Text', [ta, h('div.cl-row', null,
                btn('Read aloud', () => app.emit('tts', c.id), { icon: 'volume-up', title: 'Text to speech: renders a voice track under this text' }),
                btn('Save to brand kit', () => app.emit('brand-save', c.id), { icon: 'bookmark' })), h('div.cl-sub', null, 'Styles'), presets]),
            this.sec('Font & layout', style, { open: false }),
            this.sec('Outline, shadow, background', deco, { open: false }));
    }

    captionClipSection(c) {
        const app = this.app;
        const words = c.words || [];
        return this.sec('Caption', [
            h('p.cl-note', null, `${words.length} word(s). Edit timing and wording in the Captions panel.`),
            btn('Open captions panel', () => app.emit('panel', { tab: 'captions' }), { icon: 'closed-captioning' }),
            num(app, c, 'text.size', 'Size', { min: 20, max: 200, step: 1, kf: false }),
            color(app, c, 'text.color', 'Colour'), color(app, c, 'text.highlight.color', 'Highlight'),
            labeled('Highlight', select([['color', 'Colour'], ['box', 'Box'], ['scale', 'Scale'], ['underline', 'Underline'], ['none', 'None']], c.text.highlight?.mode || 'color', (v) => app.commit('Highlight', (q) => { clipById(q, c.id).text.highlight.mode = v; })))
        ]);
    }

    stickerSection(c) {
        const app = this.app;
        return this.sec('Sticker', [
            h('div.cl-emoji-grid', null, STICKER_EMOJI.map((e) => h('button.cl-emoji', { type: 'button', 'aria-pressed': c.sticker.emoji === e ? 'true' : 'false', onclick: () => app.commit('Sticker', (q) => { const x = clipById(q, c.id); x.sticker.emoji = e; x.sticker.mediaId = null; }) }, e))),
            num(app, c, 'sticker.size', 'Size', { min: 40, max: 900, step: 1, kf: false, def: 200 })
        ]);
    }

    shapeSection(c) {
        const app = this.app;
        return this.sec('Shape', [
            choice(app, c, 'shape.type', Object.entries(SHAPES), 'Shape'),
            color(app, c, 'shape.stroke', 'Stroke'), num(app, c, 'shape.width', 'Stroke width', { min: 0, max: 60, step: 1, kf: false }),
            color(app, c, 'shape.fill', 'Fill'), num(app, c, 'shape.fillOpacity', 'Fill opacity', { min: 0, max: 1, kf: false }),
            num(app, c, 'shape.w', 'Width', { min: 20, max: 1800, step: 1, kf: false }), num(app, c, 'shape.h', 'Height', { min: 20, max: 1800, step: 1, kf: false }),
            num(app, c, 'shape.radius', 'Corner radius', { min: 0, max: 200, step: 1, kf: false })
        ]);
    }

    progressSection(c) {
        const app = this.app;
        return this.sec('Progress bar', [
            choice(app, c, 'progress.position', [['top', 'Top'], ['bottom', 'Bottom']], 'Position'),
            color(app, c, 'progress.color', 'Bar'), color(app, c, 'progress.track', 'Track'),
            num(app, c, 'progress.trackOpacity', 'Track opacity', { min: 0, max: 1, kf: false }),
            num(app, c, 'progress.height', 'Thickness', { min: 2, max: 60, step: 1, kf: false }),
            info('Fills from the clip\'s start to its end. Stretch the clip over the whole edit for a video progress bar.')
        ]);
    }

    countdownSection(c) {
        const app = this.app;
        return this.sec('Countdown', [
            num(app, c, 'countdown.from', 'From', { min: 1, max: 600, step: 1, kf: false }),
            choice(app, c, 'countdown.format', [['seconds', '3, 2, 1'], ['clock', '0:03']], 'Format'),
            num(app, c, 'countdown.size', 'Size', { min: 40, max: 800, step: 1, kf: false }),
            color(app, c, 'countdown.color', 'Colour')
        ]);
    }

    /* ---------------- project ---------------- */
    projectSections() {
        const app = this.app, p = app.p;
        const bg = p.canvas.background;
        const setBg = (fn, label) => app.commit(label, (q) => fn(q.canvas.background), { remix: false });
        const canvas = [
            labeled('Aspect', segmented(Object.keys(ASPECTS).map((k) => [k, k]), p.canvas.aspect, (v) => app.commit('Aspect ratio', (q) => { const [w, hh] = ASPECTS[v]; q.canvas.aspect = v; q.canvas.width = w; q.canvas.height = hh; }, { remix: false }))),
            labeled('Frame rate', select(FPS_CHOICES.map((f) => [f, `${f} fps`]), p.canvas.fps, (v) => app.commit('Frame rate', (q) => { q.canvas.fps = +v; relayout(q); }))),
            info(`Nothing is selected, so these are the project settings. ${p.canvas.width} × ${p.canvas.height} design canvas; export renders 720p to 4K from it.`)
        ];
        const bgBody = [
            segmented([['blur', 'Blurred'], ['color', 'Solid'], ['gradient', 'Gradient'], ['image', 'Image'], ['none', 'Transparent']], bg.type, (v) => setBg((b) => { b.type = v; }, 'Background')),
            bg.type === 'blur' ? slider({ label: 'Blur', min: 0, max: 1, value: bg.blur ?? 0.6, onInput: (v, f) => app.live('Background blur', (q) => { q.canvas.background.blur = v; }, f) }) : null,
            bg.type === 'color' || bg.type === 'gradient' ? h('div', null,
                colorFieldP(app, 'canvas.background.color', bg.type === 'gradient' ? 'From' : 'Colour'),
                bg.type === 'gradient' ? colorFieldP(app, 'canvas.background.color2', 'To') : null,
                bg.type === 'gradient' ? slider({ label: 'Angle', min: 0, max: 360, step: 1, value: bg.angle ?? 160, unit: '°', onInput: (v, f) => app.live('Gradient angle', (q) => { q.canvas.background.angle = v; }, f) }) : null) : null,
            bg.type === 'image' ? labeled('Image', select([['', '(choose)'], ...Object.values(p.media).filter((m) => m.kind === 'image').map((m) => [m.id, m.name])], bg.mediaId || '', (v) => setBg((b) => { b.mediaId = v || null; }, 'Background image'))) : null,
            bg.type === 'none' ? info('Transparent: shown as a checkerboard. Export as a PNG sequence (ZIP) to keep the alpha channel.') : null
        ];
        const mix = [
            toggle('Normalize loudness on export', p.mix.normalize, (on) => app.commit('Normalize', (q) => { q.mix.normalize = on; })),
            slider({ label: 'Target', min: -24, max: -9, step: 0.5, value: p.mix.target, unit: 'LUFS', onInput: (v, f) => { if (f) app.commit('Loudness target', (q) => { q.mix.target = v; }); } }),
            slider({ label: 'True-peak ceiling', min: -3, max: 0, step: 0.1, value: p.mix.truePeak, unit: 'dBTP', onInput: (v, f) => { if (f) app.commit('True peak', (q) => { q.mix.truePeak = v; }); } }),
            toggle('Duck music under voice', p.mix.ducking.enabled, (on) => app.commit('Auto-ducking', (q) => { q.mix.ducking.enabled = on; })),
            p.mix.ducking.enabled ? slider({ label: 'Duck by', min: 3, max: 24, step: 0.5, value: p.mix.ducking.amount, unit: 'dB', onInput: (v, f) => { if (f) app.commit('Ducking amount', (q) => { q.mix.ducking.amount = v; }); } }) : null,
            info('Voice is the main track plus any audio track whose role is "voice" (track name menu). -14 LUFS / -1 dBTP is what TikTok, Instagram and YouTube normalize to.'),
            btn('Measure the mix', () => app.emit('loudness'), { icon: 'tachometer-alt' })
        ];
        return [this.sec('Canvas', canvas), this.sec('Background', bgBody), this.sec('Mix & loudness', mix)];
    }

    /* ---------------- paste attributes ---------------- */
    pasteDialog(ids) {
        const app = this.app, bundle = app.attrClipboard;
        if (!bundle) return;
        const picks = new Set(Object.keys(bundle).filter((g) => g !== 'keyframes'));
        const body = h('div.cl-checks', null, Object.keys(ATTRIBUTE_GROUPS).filter((g) => bundle[g]).map((g) => toggle(PRETTY(g), picks.has(g), (on) => (on ? picks.add(g) : picks.delete(g)))));
        import('./dom.js').then(({ modal }) => modal('Paste attributes', body, {
            actions: [{ label: 'Cancel', onClick: () => {} }, { label: 'Paste', primary: true, onClick: () => app.commit('Paste attributes', (q) => pasteAttributes(q, ids, bundle, [...picks])) }]
        }));
    }
}

function colorFieldP(app, path, label) {
    const v = getPath(app.p, path);
    const inp = h('input.cl-color', { type: 'color', value: v || '#000000' });
    inp.addEventListener('input', () => app.live(label, (q) => setPath(q, path, inp.value)));
    inp.addEventListener('change', () => app.endLive(label));
    return labeled(label, inp);
}

function mergeDeep(a, b) {
    const out = deepClone(a);
    for (const [k, v] of Object.entries(b)) {
        if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object') out[k] = mergeDeep(out[k], v);
        else out[k] = deepClone(v);
    }
    return out;
}

const KIND_ICON = { video: 'film', image: 'image', gif: 'images', color: 'square', audio: 'music', text: 'font', caption: 'closed-captioning', sticker: 'smile', shape: 'shapes', progress: 'minus', countdown: 'stopwatch', effect: 'magic', adjustment: 'sliders-h' };

export { PRETTY, mergeDeep };
