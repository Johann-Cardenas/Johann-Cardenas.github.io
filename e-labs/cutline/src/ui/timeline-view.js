/* ============================================================
   Cutline — the timeline: ruler, tracks, clips, trims, moves,
   snapping, marquee, markers, beats, transitions, zoom.
   Pointer Events throughout (touch works; touch-action: none on
   drag surfaces). Drags preview locally and commit once on release.
   ============================================================ */

import { h, icon, iconBtn, clear, menu, select, promptBox, toast } from './dom.js';
import { clipById, trackById, mainTrack, TRACK_ACCEPTS } from '../engine/project.js';
import {
    arrangeLayer, fadeClips, loopToFill,
    splitClip, trimClip, rollEdit, slipEdit, slideEdit, moveClip, deleteClips, duplicateClips, freezeFrame,
    detachAudio, linkToMain, setMagnetic, groupClips, ungroupClips, addTrack, snapCandidates, snapTime, addMarker,
    copyAttributes, pasteAttributes, mainClips, setTransition, clipsOn, addEffect, clearEffects, fadeState
} from '../engine/timeline.js';
import { EFFECTS, TRANSITIONS } from '../engine/catalog.js';
import { timecode } from '../engine/util.js';

const HEAD_W = 132;
// Track-head width; styles.css narrows it to 92px on handhelds. Read through
// the same media query so the playhead and the ruler agree with the heads.
const NARROW = typeof matchMedia === 'function' ? matchMedia('(max-width: 719px)') : null;
const headW = () => (NARROW && NARROW.matches ? 92 : HEAD_W);
const RULER_H = 26;
const KIND_LABEL = { video: 'Video', image: 'Image', gif: 'GIF', color: 'Colour', audio: 'Audio', text: 'Text', caption: 'Caption', sticker: 'Sticker', shape: 'Shape', progress: 'Progress', countdown: 'Countdown', effect: 'Effect', adjustment: 'Adjust' };

export class TimelineView {
    constructor(app, root) {
        this.app = app;
        this.root = root;
        this.pps = app.settings.zoom; // pixels per second
        this.clipboardAttrs = null;
        this.build();
        app.on('change', () => this.schedule());
        app.on('select', () => this.schedule());
        app.on('time', () => this.placePlayhead());
        app.on('strips', () => this.drawVisible());
        app.on('mix', () => this.drawRuler());
        // a timeline that showed the whole edit keeps showing it when the window (or the panel split) resizes
        let lastW = 0;
        new ResizeObserver(() => {
            const w = this.scroll.clientWidth, d = this.app.duration();
            const wasAll = lastW > 0 && w !== lastW && d > 0.01 && this.scroll.scrollLeft < 1 && d * this.pps <= lastW - headW() - 30;
            lastW = w;
            if (wasAll) this.fit();
            this.drawRuler(); this.drawVisible();
        }).observe(this.scroll);
        this.render();
    }

    build() {
        const app = this.app;
        this.bar = h('div.cl-tl__bar', { role: 'toolbar', 'aria-label': 'Timeline tools' });
        this.scroll = h('div.cl-tl__scroll', { tabindex: '0', 'aria-label': 'Timeline' });
        this.inner = h('div.cl-tl__inner');
        this.rulerRow = h('div.cl-tl__row.cl-tl__row--ruler');
        this.corner = h('div.cl-tl__corner', null);
        this.ruler = h('canvas.cl-tl__ruler', { height: RULER_H });
        this.rulerRow.append(this.corner, this.ruler);
        this.rows = h('div.cl-tl__rows');
        this.playhead = h('div.cl-tl__playhead', null, h('div.cl-tl__playhead-knob'));
        this.snapLine = h('div.cl-tl__snap');
        this.marquee = h('div.cl-tl__marquee');
        // hovering the ruler: a ghost line and the time a click would seek to
        this.hoverLabel = h('span.cl-tl__hover-t');
        this.hoverLine = h('div.cl-tl__hover', { 'aria-hidden': 'true' }, this.hoverLabel);
        this.inner.append(this.rulerRow, this.rows, this.playhead, this.snapLine, this.marquee, this.hoverLine);
        this.scroll.appendChild(this.inner);
        clear(this.root).append(this.bar, this.scroll);
        this.scroll.addEventListener('scroll', () => { this.drawRuler(); this.scheduleDraw(); });
        this.scroll.addEventListener('wheel', (e) => {
            if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX); }
        }, { passive: false });
        this.bindRuler();
        this.bindLanes();
        this.bindPinch();
    }

    /* ---------- toolbar ---------- */
    renderBar() {
        const app = this.app, p = app.p, s = app.settings;
        const sel = app.selected();
        const one = sel.length === 1 ? sel[0] : null;
        const items = [
            iconBtn('cut', 'Split at playhead (S)', () => this.splitAtPlayhead(), { disabled: !this.splittable().length }),
            iconBtn('trash-alt', 'Delete (Del); Shift+Del ripple-deletes', () => this.deleteSel(false), { disabled: !sel.length }),
            iconBtn('clone', 'Duplicate (Ctrl+D)', () => app.commit('Duplicate', (q) => { const d = duplicateClips(q, sel.map((c) => c.id)); app.sel = new Set(d.map((c) => c.id)); }), { disabled: !sel.length }),
            iconBtn('snowflake', 'Freeze frame at playhead', () => app.commit('Freeze frame', (q) => { const f = freezeFrame(q, one.id, app.T, 2); if (f) app.sel = new Set([f.id]); }), { disabled: !(one && one.kind === 'video') }),
            iconBtn('unlink', 'Detach audio from video', () => app.commit('Detach audio', (q) => { const a = detachAudio(q, one.id); if (a) app.sel = new Set([a.id]); }), { disabled: !(one && one.kind === 'video' && p.media[one.mediaId]?.hasAudio && !one.audio?.detached) }),
            h('span.cl-tl__sep'),
            select([['normal', 'Trim: ripple'], ['roll', 'Trim: roll'], ['slip', 'Body: slip'], ['slide', 'Body: slide']], s.trimMode, (v) => { s.trimMode = v; }, { title: 'Trim and drag mode' }),
            iconBtn('magnet', p.magnetic ? 'Magnetic main track (on): gaps close' : 'Free main track (off): clips stay put', () => app.commit('Magnetic main track', (q) => setMagnetic(q, !q.magnetic)), { pressed: p.magnetic }),
            iconBtn('grip-lines-vertical', 'Snap to clips, playhead and markers', () => { s.snap = !s.snap; this.renderBar(); }, { pressed: s.snap }),
            iconBtn('drum', 'Snap to beats', () => { s.snapBeats = !s.snapBeats; this.renderBar(); }, { pressed: s.snapBeats }),
            iconBtn('map-marker-alt', 'Add marker (M)', () => app.commit('Marker', (q) => addMarker(q, app.T, { label: `M${q.markers.length + 1}` }))),
            iconBtn('hand-pointer', 'Tap a beat marker at the playhead (B)', () => this.tapBeat()),
            h('span.cl-tl__sep'),
            iconBtn('object-group', 'Group / ungroup selected', () => app.commit(sel.some((c) => c.group) ? 'Ungroup' : 'Group', (q) => (sel.some((c) => c.group) ? ungroupClips(q, sel.map((c) => c.id)) : groupClips(q, sel.map((c) => c.id)))), { disabled: sel.length < 2 && !(one && one.group) }),
            iconBtn('plus-square', 'Add a track', (e) => {
                const r = e.currentTarget.getBoundingClientRect();
                menu(r.left, r.bottom + 4, [['video', 'Overlay video track', 'layer-group'], ['text', 'Text track', 'font'], ['effect', 'Effect / adjustment track', 'magic'], ['audio', 'Audio track', 'music']].map(([k, l, ic]) => ({ label: l, icon: ic, onClick: () => app.commit('Add track', (q) => addTrack(q, k)) })));
            }),
            h('span.cl-tl__grow'),
            iconBtn('search-minus', 'Zoom out (-)', () => this.zoomAt(1 / 1.4)),
            h('input.cl-range.cl-tl__zoom', { type: 'range', min: 0, max: 1000, value: this.zoomToPos(this.pps), 'aria-label': 'Timeline zoom', oninput: (e) => this.setZoom(this.posToZoom(+e.target.value)) }),
            iconBtn('search-plus', 'Zoom in (+)', () => this.zoomAt(1.4)),
            iconBtn('compress-arrows-alt', 'Fit the whole edit', () => this.fit())
        ];
        clear(this.bar).append(...items);
        this.placePlayhead();
    }

    zoomToPos(z) { return Math.round(((Math.log(z) - Math.log(4)) / (Math.log(900) - Math.log(4))) * 1000); }
    posToZoom(x) { return Math.exp(Math.log(4) + (x / 1000) * (Math.log(900) - Math.log(4))); }
    setZoom(z, anchorClientX) {
        const old = this.pps;
        z = Math.max(4, Math.min(900, z));
        const rect = this.scroll.getBoundingClientRect();
        const ax = anchorClientX !== undefined ? anchorClientX - rect.left - headW() : (this.app.T * old - this.scroll.scrollLeft);
        const tAt = (this.scroll.scrollLeft + ax) / old;
        this.pps = z;
        this.app.settings.zoom = z;
        this.render();
        this.scroll.scrollLeft = Math.max(0, tAt * z - ax);
        const zr = this.bar.querySelector('.cl-tl__zoom');
        if (zr) zr.value = this.zoomToPos(z);
    }
    zoomAt(f, cx) { this.setZoom(this.pps * f, cx); }
    fit() { const w = this.scroll.clientWidth - headW() - 40; this.setZoom(Math.max(4, w / Math.max(1, this.app.duration()))); this.scroll.scrollLeft = 0; }
    /** Whether an edit of length d is wholly in view at the current zoom (so growing it should refit). */
    showsAll(d) { return this.scroll.scrollLeft < 1 && d * this.pps <= this.scroll.clientWidth - headW() - 30; }

    /* ---------- layout ---------- */
    contentWidth() { return Math.max(this.scroll.clientWidth - headW(), (this.app.duration() + 20) * this.pps); }

    /** One rebuild per frame however many edits and selection changes land in it. */
    schedule() {
        if (this.raf) return;
        this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); });
    }

    render() {
        if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
        const app = this.app, p = app.p;
        this.renderBar();
        const W = this.contentWidth();
        this.inner.style.width = headW() + W + 'px';
        clear(this.rows);
        this.laneEls = new Map();
        this.clipEls = new Map();
        this.clipH = new Map();
        for (const t of p.tracks) {
            const ht = t.height || (t.kind === 'main' ? 64 : t.kind === 'audio' ? 48 : 40);
            const head = this.trackHead(t);
            const lane = h('div.cl-tl__lane', { dataset: { track: t.id }, style: { height: ht + 'px', width: W + 'px' }, class: `cl-tl__lane--${t.kind}${t.hidden ? ' is-hidden' : ''}${t.locked ? ' is-locked' : ''}` });
            this.laneEls.set(t.id, lane);
            const row = h('div.cl-tl__row', { style: { height: ht + 'px' } }, head, lane);
            this.rows.appendChild(row);
            for (const c of p.clips.filter((x) => x.trackId === t.id)) { lane.appendChild(this.clipEl(c, t, ht)); this.clipH.set(c.id, ht - 6); }   // box is ht-4 with a 1px border
            if (t.kind === 'main') this.addTransitionButtons(lane, ht);
        }
        // linked-audio guides
        this.drawRuler();
        this.placePlayhead();
        this.drawVisible();
    }

    trackHead(t) {
        const app = this.app;
        const toggle = (key, label, ic, icOff) => iconBtn(t[key] ? ic : (icOff || ic), label, () => app.commit(label, (q) => { const x = trackById(q, t.id); x[key] = !x[key]; }, { remix: key === 'muted' || key === 'solo' }), { pressed: !!t[key], cls: 'cl-tl__hb' });
        const btns = [];
        if (t.kind !== 'audio') btns.push(toggle('hidden', 'Hide track', 'eye-slash', 'eye'));
        btns.push(toggle('locked', 'Lock track', 'lock', 'lock-open'));
        if (t.kind === 'audio' || t.kind === 'main' || t.kind === 'video') btns.push(toggle('muted', 'Mute track', 'volume-mute', 'volume-up'));
        if (t.kind === 'audio' || t.kind === 'main') btns.push(iconBtn('headphones', 'Solo track', () => app.commit('Solo', (q) => { const x = trackById(q, t.id); x.solo = !x.solo; }), { pressed: !!t.solo, cls: 'cl-tl__hb' }));
        const name = h('button.cl-tl__name', { type: 'button', title: 'Track options', onclick: (e) => this.trackMenu(t, e) }, t.name, t.role ? h('span.cl-tl__role', null, t.role) : null);
        return h('div.cl-tl__head', { class: `cl-tl__head--${t.kind}` }, name, h('div.cl-tl__hbtns', null, btns));
    }

    trackMenu(t, e) {
        const app = this.app;
        const idx = app.p.tracks.indexOf(t);
        const items = [
            { label: 'Rename…', icon: 'i-cursor', onClick: async () => { const n = await promptBox('Track name', t.name); if (n) app.commit('Rename track', (q) => { trackById(q, t.id).name = n; }); } },
            { label: 'Taller', icon: 'arrows-alt-v', onClick: () => app.commit('Track height', (q) => { const x = trackById(q, t.id); x.height = Math.min(160, (x.height || 48) + 16); }, { remix: false }) },
            { label: 'Shorter', icon: 'compress-alt', onClick: () => app.commit('Track height', (q) => { const x = trackById(q, t.id); x.height = Math.max(28, (x.height || 48) - 12); }, { remix: false }) }
        ];
        if (t.kind === 'audio') {
            items.push('-', { label: 'Role: voice (ducks music)', icon: 'microphone', onClick: () => app.commit('Track role', (q) => { trackById(q, t.id).role = 'voice'; }) });
            items.push({ label: 'Role: music', icon: 'music', onClick: () => app.commit('Track role', (q) => { trackById(q, t.id).role = 'music'; }) });
            items.push({ label: 'Role: effects', icon: 'bolt', onClick: () => app.commit('Track role', (q) => { trackById(q, t.id).role = 'sfx'; }) });
        }
        if (t.kind !== 'main') {
            items.push('-');
            items.push({ label: 'Move up', icon: 'arrow-up', disabled: idx <= 0, onClick: () => app.commit('Reorder tracks', (q) => this.moveTrack(q, t.id, -1)) });
            items.push({ label: 'Move down', icon: 'arrow-down', disabled: idx >= app.p.tracks.length - 1, onClick: () => app.commit('Reorder tracks', (q) => this.moveTrack(q, t.id, 1)) });
            items.push({ label: 'Delete track and its clips', icon: 'trash-alt', onClick: () => app.commit('Delete track', (q) => { q.clips = q.clips.filter((c) => c.trackId !== t.id); q.tracks = q.tracks.filter((x) => x.id !== t.id); }) });
        }
        menu(e.clientX, e.clientY, items);
    }

    moveTrack(q, id, dir) {
        const i = q.tracks.findIndex((x) => x.id === id);
        const j = i + dir;
        if (j < 0 || j >= q.tracks.length) return;
        const a = q.tracks[i], b = q.tracks[j];
        // audio stays below visual tracks
        if ((a.kind === 'audio') !== (b.kind === 'audio')) return;
        q.tracks[i] = b; q.tracks[j] = a;
    }

    clipEl(c, t, ht) {
        const app = this.app, p = app.p;
        const m = c.mediaId && p.media[c.mediaId];
        const sel = app.sel.has(c.id);
        const label = c.label || (c.kind === 'text' ? c.text.content : c.kind === 'caption' ? (c.words || []).map((w) => w.w).join(' ') : c.kind === 'sticker' ? c.sticker.emoji : (m && m.name) || KIND_LABEL[c.kind]);
        const badges = [];
        if (c.speed && (c.speed.mode === 'curve' || Math.abs((c.speed.value || 1) - 1) > 1e-3)) badges.push(h('span.cl-clip__badge', { title: 'Speed' }, c.speed.mode === 'curve' ? 'curve' : `${(+c.speed.value).toFixed(2).replace(/\.?0+$/, '')}x`));
        if (c.reverse) badges.push(h('span.cl-clip__badge', { title: 'Reversed' }, icon('undo')));
        if (c.freeze) badges.push(h('span.cl-clip__badge', { title: 'Freeze frame' }, icon('snowflake')));
        if (c.linkTo) badges.push(h('span.cl-clip__badge', { title: 'Linked to the main track' }, icon('link')));
        if (c.group) badges.push(h('span.cl-clip__badge', { title: 'Grouped' }, icon('object-group')));
        if (c.effects && c.effects.length) badges.push(h('span.cl-clip__badge', { title: 'Effects' }, icon('magic')));
        if (Object.keys(c.keyframes || {}).length) badges.push(h('span.cl-clip__badge', { title: 'Keyframes' }, icon('gem')));
        if (m && m.missing) badges.push(h('span.cl-clip__badge.cl-clip__badge--warn', { title: 'Media missing — relink in the Media panel' }, icon('exclamation-triangle')));
        if (m && m.license && (m.license.source === 'personal' || m.license.commercial === false)) badges.push(h('span.cl-clip__badge', { title: 'Personal-use licence' }, icon('user-lock')));
        const el = h('div.cl-clip', {
            class: `cl-clip--${c.kind}${sel ? ' is-selected' : ''}${c.audio && c.audio.mute ? ' is-muted' : ''}`,
            dataset: { id: c.id }, tabindex: '-1', role: 'button', 'aria-label': `${KIND_LABEL[c.kind]} clip ${label}, ${c.start.toFixed(2)} to ${(c.start + c.duration).toFixed(2)} seconds`,
            style: { left: c.start * this.pps + 'px', width: Math.max(2, c.duration * this.pps) + 'px', height: ht - 4 + 'px' }
        },
        h('canvas.cl-clip__art'),
        h('div.cl-clip__label', null, h('span.cl-clip__name', null, String(label).slice(0, 80)), badges),
        h('div.cl-clip__h.cl-clip__h--l', { dataset: { edge: 'start' }, title: 'Trim start' }),
        h('div.cl-clip__h.cl-clip__h--r', { dataset: { edge: 'end' }, title: 'Trim end' }));
        if (c.color) el.style.setProperty('--clip-color', c.color);
        // keyframe diamonds
        if (sel) {
            const times = new Set();
            for (const kfs of Object.values(c.keyframes || {})) for (const k of kfs) times.add(+k.t.toFixed(3));
            for (const t of times) el.appendChild(h('span.cl-clip__kf', { style: { left: t * this.pps + 'px' }, title: `Keyframe at ${t.toFixed(2)} s` }));
            if (c.anim) {
                if (c.anim.in && c.anim.in.type !== 'none') el.appendChild(h('span.cl-clip__anim.cl-clip__anim--in', { style: { width: c.anim.in.duration * this.pps + 'px' } }));
                if (c.anim.out && c.anim.out.type !== 'none') el.appendChild(h('span.cl-clip__anim.cl-clip__anim--out', { style: { width: c.anim.out.duration * this.pps + 'px' } }));
            }
        }
        this.clipEls.set(c.id, el);
        return el;
    }

    addTransitionButtons(lane, ht) {
        const app = this.app;
        const list = mainClips(app.p);
        for (let i = 1; i < list.length; i++) {
            const c = list[i], prev = list[i - 1];
            if (Math.abs(prev.start + prev.duration - c.start) > 1e-3) continue;
            const has = !!(c.transitionIn && c.transitionIn.type);
            const b = h('button.cl-tl__tr', {
                type: 'button', class: has ? 'has' : '', title: has ? `Transition: ${c.transitionIn.type} (${c.transitionIn.duration.toFixed(2)} s)` : 'Add a transition',
                style: { left: c.start * this.pps + 'px', top: ht / 2 + 'px' },
                onclick: (e) => { e.stopPropagation(); app.select([c.id]); app.emit('panel', { tab: 'transitions', clipId: c.id }); }
            }, icon(has ? 'exchange-alt' : 'plus'));
            if (has) {
                const w = c.transitionIn.duration * this.pps;
                lane.appendChild(h('div.cl-tl__trzone', { style: { left: c.start * this.pps - w / 2 + 'px', width: w + 'px' } }));
            }
            lane.appendChild(b);
        }
    }

    /* ---------- drawing: filmstrips, waveforms ---------- */
    scheduleDraw() {
        if (this.drawPending) return;
        this.drawPending = true;
        requestAnimationFrame(() => { this.drawPending = false; this.drawVisible(); });
    }

    drawVisible() {
        if (!this.clipEls) return;
        const app = this.app, p = app.p;
        const x0 = this.scroll.scrollLeft - 200, x1 = this.scroll.scrollLeft + this.scroll.clientWidth + 200;
        for (const [id, el] of this.clipEls) {
            const c = clipById(p, id);
            if (!c) continue;
            const L = c.start * this.pps, R = L + c.duration * this.pps;
            if (R < x0 || L > x1) continue;
            const cv = el.querySelector('canvas');
            const vis0 = Math.max(L, x0), vis1 = Math.min(R, x1);
            const w = Math.max(1, Math.round(vis1 - vis0)), hh = this.clipH.get(id) || 40;   // not clientHeight: that forces a layout per clip
            const dpr = Math.min(2, devicePixelRatio || 1);
            cv.width = w * dpr; cv.height = hh * dpr;
            cv.style.width = w + 'px'; cv.style.height = hh + 'px';
            cv.style.left = (vis0 - L) + 'px';
            const ctx = cv.getContext('2d');
            ctx.scale(dpr, dpr);
            const tAt = (x) => (vis0 - L + x) / this.pps; // clip-local seconds
            if (c.kind === 'video' || c.kind === 'image' || c.kind === 'gif') this.drawStrip(ctx, c, w, hh, tAt);
            if (c.kind === 'audio' || (c.kind === 'video' && c.audio && !c.audio.detached && p.media[c.mediaId]?.hasAudio)) this.drawWave(ctx, c, w, hh, tAt, c.kind === 'video');
        }
    }

    drawStrip(ctx, c, w, hh, tAt) {
        const lib = this.app.lib;
        const thumbH = hh;
        const sample = lib.stripAt(c.mediaId, 0);
        if (!sample) return;
        const tw = Math.max(16, Math.round((thumbH * sample.width) / sample.height));
        for (let x = -((tAt(0) * this.pps) % tw); x < w; x += tw) {
            const tl = Math.max(0, tAt(x + tw / 2));
            const s = c.kind === 'video' ? this.sourceTime(c, tl) : 0;
            const bmp = lib.stripAt(c.mediaId, s);
            if (bmp) ctx.drawImage(bmp, x, 0, tw, thumbH);
        }
        ctx.fillStyle = 'rgba(8,14,20,0.18)';
        ctx.fillRect(0, 0, w, hh);
    }

    sourceTime(c, tl) {
        const v = c.speed && c.speed.mode !== 'curve' ? c.speed.value || 1 : 1;
        return c.reverse ? c.out - tl * v : c.in + tl * v;
    }

    drawWave(ctx, c, w, hh, tAt, under) {
        const peaks = this.app.lib.peaks.get(c.mediaId);
        if (!peaks) return;
        const n = peaks.length / 2;
        const y0 = under ? hh * 0.62 : 0, hw = under ? hh * 0.38 : hh;
        const mid = y0 + hw / 2;
        const vol = c.audio ? c.audio.volume ?? 1 : 1;
        ctx.fillStyle = under ? 'rgba(150,200,210,0.55)' : 'rgba(170,180,240,0.75)';
        for (let x = 0; x < w; x++) {
            const s = this.sourceTime(c, tAt(x));
            const s2 = this.sourceTime(c, tAt(x + 1));
            let i0 = Math.floor(Math.min(s, s2) * 50), i1 = Math.ceil(Math.max(s, s2) * 50);
            i0 = Math.max(0, i0); i1 = Math.min(n - 1, Math.max(i0, i1));
            let lo = 0, hi = 0;
            for (let i = i0; i <= i1; i++) { lo = Math.min(lo, peaks[2 * i]); hi = Math.max(hi, peaks[2 * i + 1]); }
            const a = Math.min(1, Math.max(hi, -lo) * vol);
            ctx.fillRect(x, mid - (a * hw) / 2, 1, Math.max(1, a * hw));
        }
        // analysed beats of this media, drawn as ticks
        const m = this.app.p.media[c.mediaId];
        const beats = m && m.analysis && m.analysis.beats && m.analysis.beats.times;
        if (beats && !under) {
            ctx.fillStyle = 'rgba(34,211,209,0.55)';
            const db = new Set(m.analysis.beats.downbeats || []);
            for (const b of beats) {
                if (b < c.in || b > c.out) continue;
                const x = ((b - c.in) / ((c.out - c.in) / c.duration)) * this.pps - (tAt(0) * this.pps);
                if (x >= 0 && x <= w) ctx.fillRect(x, db.has(b) ? 0 : hh * 0.7, 1, db.has(b) ? hh : hh * 0.3);
            }
        }
    }

    drawRuler() {
        const cv = this.ruler;
        const w = Math.max(1, this.scroll.clientWidth - headW());
        const dpr = Math.min(2, devicePixelRatio || 1);
        cv.width = w * dpr; cv.height = RULER_H * dpr; cv.style.width = w + 'px';
        const ctx = cv.getContext('2d');
        ctx.scale(dpr, dpr);
        const sx = this.scroll.scrollLeft;
        // Reading computed style right after a rebuild forces a full style pass
        // (8 ms here), so the two colours are read once per theme.
        const theme = document.documentElement.dataset.theme || '';
        if (!this.inks || this.inks.theme !== theme) {
            const style = getComputedStyle(this.root);
            this.inks = { theme, ink: style.getPropertyValue('--cl-muted').trim() || '#8aa', accent: style.getPropertyValue('--cl-accent').trim() || '#22d3d1' };
        }
        const { ink, accent } = this.inks;
        ctx.clearRect(0, 0, w, RULER_H);
        const steps = [1 / 30, 1 / 10, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
        const major = steps.find((s) => s * this.pps >= 70) || 600;
        const minor = steps.slice().reverse().find((s) => s < major && s * this.pps >= 8) || major / 5;
        ctx.font = '10px Archivo, system-ui, sans-serif';
        ctx.fillStyle = ink; ctx.strokeStyle = ink;
        const t0 = sx / this.pps, t1 = (sx + w) / this.pps;
        ctx.globalAlpha = 0.5;
        for (let t = Math.floor(t0 / minor) * minor; t <= t1; t += minor) { const x = Math.round(t * this.pps - sx) + 0.5; ctx.fillRect(x, RULER_H - 6, 1, 6); }
        ctx.globalAlpha = 1;
        for (let t = Math.floor(t0 / major) * major; t <= t1; t += major) {
            const x = Math.round(t * this.pps - sx) + 0.5;
            ctx.fillRect(x, RULER_H - 12, 1, 12);
            const lab = major < 1 ? timecode(t, this.app.p.canvas.fps) : `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
            ctx.fillText(lab, x + 3, 11);
        }
        // beats
        const { beats, downbeats } = this.app.beats();
        const dbs = new Set(downbeats.map((b) => b.toFixed(3)));
        ctx.fillStyle = accent;
        for (const b of beats) {
            if (b < t0 || b > t1) continue;
            const x = Math.round(b * this.pps - sx);
            const down = dbs.has(b.toFixed(3));
            ctx.globalAlpha = down ? 0.95 : 0.55;
            ctx.beginPath(); ctx.arc(x, RULER_H - 3, down ? 2.6 : 1.6, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;
        // markers
        for (const m of this.app.p.markers) {
            if (m.t < t0 - 1 || m.t > t1) continue;
            const x = Math.round(m.t * this.pps - sx);
            ctx.fillStyle = m.color || accent;
            ctx.beginPath(); ctx.moveTo(x, 2); ctx.lineTo(x + 7, 2); ctx.lineTo(x + 7, 10); ctx.lineTo(x, 14); ctx.closePath(); ctx.fill();
            if (m.label) { ctx.fillStyle = ink; ctx.fillText(m.label, x + 9, 21); }
        }
        // end of edit
        const end = this.app.duration();
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        const ex = end * this.pps - sx;
        if (ex < w) ctx.fillRect(Math.max(0, ex), 0, w - Math.max(0, ex), RULER_H);
    }

    placePlayhead() {
        const x = headW() + this.app.T * this.pps;
        this.playhead.style.transform = `translateX(${x}px)`;
        if (this.app.playing) {
            const vx = x - this.scroll.scrollLeft;
            if (vx > this.scroll.clientWidth - 60 || vx < headW()) this.scroll.scrollLeft = Math.max(0, x - headW() - 80);
        }
    }

    /* ---------- interactions ---------- */
    timeAtClient(clientX) {
        const r = this.scroll.getBoundingClientRect();
        return Math.max(0, (clientX - r.left - headW() + this.scroll.scrollLeft) / this.pps);
    }

    snap(t, exclude, { force = false } = {}) {
        const s = this.app.settings;
        if (!s.snap && !force) return t;
        const beats = s.snapBeats ? this.app.beats().beats : [];
        const cands = snapCandidates(this.app.p, { exclude, playhead: this.app.T, beats });
        const r = snapTime(cands, t, 8 / this.pps);
        if (r.snapped && r.t !== t) {
            this.snapLine.style.transform = `translateX(${headW() + r.t * this.pps}px)`;
            this.snapLine.classList.add('is-on');
            if (this.lastSnap !== r.t && this.app.settings.haptics && navigator.vibrate) navigator.vibrate(6);
            this.lastSnap = r.t;
        } else { this.snapLine.classList.remove('is-on'); this.lastSnap = null; }
        return r.t;
    }

    bindRuler() {
        const scrub = (e) => { this.app.seek(this.snap(this.timeAtClient(e.clientX), new Set())); };
        const hover = (e) => {
            if (e.pointerType === 'touch' || e.buttons) { this.hoverLine.classList.remove('is-on'); return; }
            const fps = this.app.p.canvas.fps, t = Math.round(this.timeAtClient(e.clientX) * fps) / fps;
            this.hoverLine.style.transform = `translateX(${headW() + t * this.pps}px)`;
            this.hoverLabel.textContent = timecode(t, fps);
            this.hoverLine.classList.add('is-on');
        };
        this.ruler.addEventListener('pointermove', hover);
        this.ruler.addEventListener('pointerleave', () => this.hoverLine.classList.remove('is-on'));
        this.ruler.addEventListener('pointerdown', (e) => {
            // marker hit?
            const t = this.timeAtClient(e.clientX);
            const mk = this.app.p.markers.find((m) => Math.abs(m.t - t) * this.pps < 8);
            if (mk && e.button === 2) return;
            if (this.app.playing) this.app.pause();
            this.ruler.setPointerCapture(e.pointerId);
            scrub(e);
            const move = (ev) => scrub(ev);
            const up = () => { this.ruler.removeEventListener('pointermove', move); this.snapLine.classList.remove('is-on'); };
            this.ruler.addEventListener('pointermove', move);
            this.ruler.addEventListener('pointerup', up, { once: true });
        });
        this.ruler.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            const t = this.timeAtClient(e.clientX);
            const mk = this.app.p.markers.find((m) => Math.abs(m.t - t) * this.pps < 10);
            if (!mk) { menu(e.clientX, e.clientY, [{ label: 'Add marker here', icon: 'map-marker-alt', onClick: () => this.app.commit('Marker', (q) => addMarker(q, t, { label: `M${q.markers.length + 1}` })) }]); return; }
            menu(e.clientX, e.clientY, [
                { label: 'Rename / note…', icon: 'i-cursor', onClick: async () => { const n = await promptBox('Marker label', mk.label); if (n !== null) this.app.commit('Marker', (q) => { q.markers.find((x) => x.id === mk.id).label = n; }); } },
                ...['#22d3d1', '#6366f1', '#f59e0b', '#ef4444', '#10b981', '#e5e7eb'].map((col) => ({ label: `Colour ${col}`, icon: 'circle', onClick: () => this.app.commit('Marker colour', (q) => { q.markers.find((x) => x.id === mk.id).color = col; }) })),
                { label: 'Delete marker', icon: 'trash-alt', onClick: () => this.app.commit('Delete marker', (q) => { q.markers = q.markers.filter((x) => x.id !== mk.id); }) }
            ]);
        });
    }

    bindPinch() {
        const pts = new Map();
        let base = null;
        this.scroll.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') pts.set(e.pointerId, e.clientX); });
        this.scroll.addEventListener('pointermove', (e) => {
            if (!pts.has(e.pointerId)) return;
            pts.set(e.pointerId, e.clientX);
            if (pts.size === 2) {
                const [a, b] = [...pts.values()];
                const d = Math.abs(a - b);
                if (!base) base = { d, z: this.pps };
                else if (d > 10) this.setZoom(base.z * (d / base.d), (a + b) / 2);
            }
        });
        const end = (e) => { pts.delete(e.pointerId); if (pts.size < 2) base = null; };
        this.scroll.addEventListener('pointerup', end);
        this.scroll.addEventListener('pointercancel', end);
    }

    bindLanes() {
        this.rows.addEventListener('pointerdown', (e) => this.onDown(e));
        this.rows.addEventListener('contextmenu', (e) => {
            const el = e.target.closest('.cl-clip');
            if (!el) return;
            e.preventDefault();
            this.clipMenu(el.dataset.id, e.clientX, e.clientY);
        });
        // media dragged from the library: onto a beat slot fills it, elsewhere adds it
        const MT = 'application/x-cutline-media';
        let hot = null;
        const mark = (el) => { if (hot === el) return; hot?.classList.remove('is-drop-target'); hot = el; hot?.classList.add('is-drop-target'); };
        this.rows.addEventListener('dragover', (e) => {
            if (![...e.dataTransfer.types].includes(MT)) return;
            e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
            const el = e.target.closest('.cl-clip');
            const c = el && clipById(this.app.p, el.dataset.id);
            mark(c && c.slot ? el : null);
        });
        this.rows.addEventListener('dragleave', (e) => { if (!this.rows.contains(e.relatedTarget)) mark(null); });
        this.rows.addEventListener('drop', (e) => {
            const id = e.dataTransfer.getData(MT);
            if (!id) return;
            e.preventDefault();
            mark(null);
            const m = this.app.p.media[id];
            if (!m) return;
            const el = e.target.closest('.cl-clip');
            const c = el && clipById(this.app.p, el.dataset.id);
            if (c && c.slot) this.app.emit('fill-slot-with', { slotId: c.id, mediaId: id });
            else this.app.addMedia(m, 'main', this.timeAtClient(e.clientX));
        });
        // on the scroller: pointer capture on it retargets the clicks there
        this.scroll.addEventListener('dblclick', (e) => {
            // the first click may have rebuilt the clip element: look under the pointer
            const el = e.target.closest('.cl-clip') || document.elementFromPoint(e.clientX, e.clientY)?.closest('.cl-clip');
            if (!el) return;
            const c = clipById(this.app.p, el.dataset.id);
            if (c && c.slot) this.app.emit('fill-slots', c.id);       // a beat slot: open the slot filler on it
            else this.app.emit('panel', { tab: 'inspector' });
        });
    }

    onDown(e) {
        if (e.button === 2) return;
        if (e.target.closest('.cl-tl__head') || e.target.closest('.cl-tl__tr')) return;
        const app = this.app;
        const clipEl = e.target.closest('.cl-clip');
        const lane = e.target.closest('.cl-tl__lane');
        if (!lane) return;
        const t0 = this.timeAtClient(e.clientX);
        if (!clipEl) { this.marqueeStart(e, lane); return; }
        const id = clipEl.dataset.id;
        const c = clipById(app.p, id);
        const track = trackById(app.p, c.trackId);
        if (track.locked) { app.select([id]); toast('Track is locked', 'info', 1200); return; }
        const additive = e.shiftKey || e.ctrlKey || e.metaKey;
        if (additive) { app.select([id], { toggle: true }); return; }
        if (!app.sel.has(id)) app.select([id]);
        const edge = e.target.dataset.edge;
        const startX = e.clientX, startY = e.clientY;
        let moved = false, longPress = null;
        if (e.pointerType === 'touch') longPress = setTimeout(() => { if (!moved) { cleanup(); this.clipMenu(id, startX, startY); } }, 550);
        this.scroll.setPointerCapture?.(e.pointerId);
        const mode = edge ? (app.settings.trimMode === 'roll' ? 'roll' : 'trim') : (app.settings.trimMode === 'slip' ? 'slip' : app.settings.trimMode === 'slide' ? 'slide' : 'move');
        const sel = app.selected().filter((x) => !trackById(app.p, x.trackId).locked);
        const orig = new Map(sel.map((x) => [x.id, { start: x.start, trackId: x.trackId }]));
        let lastT = t0, targetTrack = c.trackId;
        const exclude = new Set(sel.map((x) => x.id));
        const move = (ev) => {
            const dx = ev.clientX - startX, dy = ev.clientY - startY;
            if (!moved && Math.hypot(dx, dy) < 4) return;
            moved = true;
            clearTimeout(longPress);
            let t = this.timeAtClient(ev.clientX);
            if (mode === 'move') {
                let ns = orig.get(id).start + (t - t0);
                const snappedStart = this.snap(ns, exclude);
                const snappedEnd = this.snap(ns + c.duration, exclude);
                ns = Math.abs(snappedStart - ns) <= Math.abs(snappedEnd - (ns + c.duration)) ? snappedStart : snappedEnd - c.duration;
                const dt = Math.max(-Math.min(...sel.map((x) => orig.get(x.id).start)), ns - orig.get(id).start);
                const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.cl-tl__lane');
                const tt = under ? trackById(app.p, under.dataset.track) : null;
                targetTrack = tt && TRACK_ACCEPTS[tt.kind].includes(c.kind) && !tt.locked ? tt.id : c.trackId;
                for (const x of sel) {
                    const el = this.clipEls.get(x.id);
                    if (!el) continue;
                    el.style.left = (orig.get(x.id).start + dt) * this.pps + 'px';
                    el.classList.add('is-dragging');
                }
                if (targetTrack !== c.trackId) {
                    const el = this.clipEls.get(id), ln = this.laneEls.get(targetTrack);
                    if (el && ln && el.parentNode !== ln) ln.appendChild(el);
                }
                lastT = dt;
            } else if (mode === 'trim' || mode === 'roll') {
                t = this.snap(t, new Set([id]));
                const el = this.clipEls.get(id);
                if (edge === 'start') { el.style.left = t * this.pps + 'px'; el.style.width = Math.max(2, (c.start + c.duration - t) * this.pps) + 'px'; }
                else el.style.width = Math.max(2, (t - c.start) * this.pps) + 'px';
                lastT = t;
                app.seek(t, { snap: true });
            } else {
                lastT = t - t0;
                const el = this.clipEls.get(id);
                el.classList.add('is-dragging');
                if (mode === 'slide') el.style.left = (c.start + lastT) * this.pps + 'px';
                if (mode === 'slip') el.style.setProperty('--slip', lastT * this.pps + 'px');
            }
        };
        const cleanup = () => {
            this.scroll.removeEventListener('pointermove', move);
            this.scroll.removeEventListener('pointerup', up);
            this.scroll.removeEventListener('pointercancel', up);
            this.snapLine.classList.remove('is-on');
        };
        const up = () => {
            cleanup();
            clearTimeout(longPress);
            if (!moved) { if (!app.playing && mode === 'move' && !edge) { /* plain click selects only */ } return; }
            if (mode === 'move') {
                const dt = lastT;
                app.commit(sel.length > 1 ? 'Move clips' : 'Move clip', (q) => {
                    const ordered = [...sel].sort((a, b) => (dt > 0 ? b.start - a.start : a.start - b.start));
                    for (const x of ordered) {
                        if (x.group && x.id !== id && sel.some((y) => y.id !== x.id && y.group === x.group && y.id === id)) continue;
                        moveClip(q, x.id, orig.get(x.id).start + dt, x.id === id ? targetTrack : x.trackId);
                    }
                });
            } else if (mode === 'trim') {
                app.commit('Trim', (q) => trimClip(q, id, edge, lastT));
            } else if (mode === 'roll') {
                const list = mainClips(app.p);
                const i = list.findIndex((x) => x.id === id);
                const left = edge === 'start' ? list[i - 1] : c, right = edge === 'start' ? c : list[i + 1];
                if (left && right && c.trackId === mainTrack(app.p).id) app.commit('Roll edit', (q) => rollEdit(q, left.id, right.id, lastT));
                else app.commit('Trim', (q) => trimClip(q, id, edge, lastT));
            } else if (mode === 'slip') {
                app.commit('Slip', (q) => slipEdit(q, id, -lastT * ((c.speed && c.speed.value) || 1)));
            } else if (mode === 'slide') {
                app.commit('Slide', (q) => slideEdit(q, id, lastT));
            }
        };
        this.scroll.addEventListener('pointermove', move);
        this.scroll.addEventListener('pointerup', up);
        this.scroll.addEventListener('pointercancel', up);
    }

    marqueeStart(e, lane) {
        const app = this.app;
        const r0 = this.inner.getBoundingClientRect();
        const sx = e.clientX - r0.left, sy = e.clientY - r0.top;
        let moved = false;
        const mq = this.marquee;
        const move = (ev) => {
            const x = ev.clientX - r0.left, y = ev.clientY - r0.top;
            if (!moved && Math.hypot(x - sx, y - sy) < 5) return;
            moved = true;
            Object.assign(mq.style, { left: Math.min(x, sx) + 'px', top: Math.min(y, sy) + 'px', width: Math.abs(x - sx) + 'px', height: Math.abs(y - sy) + 'px', display: 'block' });
        };
        const up = (ev) => {
            this.scroll.removeEventListener('pointermove', move);
            mq.style.display = 'none';
            if (!moved) { app.select([]); if (!app.playing) app.seek(this.snap(this.timeAtClient(ev.clientX), new Set())); return; }
            const mr = mq.getBoundingClientRect();
            const ids = [];
            for (const [id, el] of this.clipEls) {
                const r = el.getBoundingClientRect();
                if (r.right > mr.left && r.left < mr.right && r.bottom > mr.top && r.top < mr.bottom) ids.push(id);
            }
            app.select(ids, { add: ev.shiftKey });
        };
        this.scroll.addEventListener('pointermove', move);
        this.scroll.addEventListener('pointerup', up, { once: true });
    }

    /* ---------- commands ---------- */
    splittable() {
        const app = this.app;
        const T = app.T, f = app.frame();
        const sel = app.selected();
        const pool = sel.length ? sel : app.p.clips.filter((c) => trackById(app.p, c.trackId).kind === 'main');
        return pool.filter((c) => T > c.start + f / 2 && T < c.start + c.duration - f / 2 && !trackById(app.p, c.trackId).locked);
    }
    splitAtPlayhead() {
        const targets = this.splittable();
        if (!targets.length) return;
        this.app.commit('Split', (q) => { for (const c of targets) splitClip(q, c.id, this.app.T); });
    }
    deleteSel(ripple) {
        const ids = this.app.selected().filter((c) => !trackById(this.app.p, c.trackId).locked).map((c) => c.id);
        if (!ids.length) return;
        this.app.commit(ripple ? 'Ripple delete' : 'Delete', (q) => deleteClips(q, ids, { ripple }));
    }
    tapBeat() {
        this.app.commit('Tap beat', (q) => { q.manualBeats = [...(q.manualBeats || []), +this.app.T.toFixed(4)].sort((a, b) => a - b); }, { remix: false });
    }

    clipMenu(id, x, y) {
        const app = this.app;
        if (!app.sel.has(id)) app.select([id]);
        const c = clipById(app.p, id);
        if (!c) return;
        const sel = app.selected();
        const ids = sel.map((s) => s.id);
        const onMain = c.trackId === mainTrack(app.p).id;
        const media = c.mediaId ? app.p.media[c.mediaId] : null;
        const many = sel.length > 1 ? ` (${sel.length} clips)` : '';
        const items = [
            { label: 'Split at playhead', icon: 'cut', key: 'S', disabled: !this.splittable().length, onClick: () => this.splitAtPlayhead() },
            { label: 'Duplicate', icon: 'clone', key: 'Ctrl+D', onClick: () => app.commit('Duplicate', (q) => duplicateClips(q, ids)) },
            { label: 'Delete', icon: 'trash-alt', key: 'Del', onClick: () => this.deleteSel(false) },
            { label: 'Ripple delete', icon: 'trash', key: 'Shift+Del', onClick: () => this.deleteSel(true) }
        ];

        // footage: what is in the clip, and which part of it
        const src = [];
        if (c.slot) {
            src.push({ label: `Fill slot ${c.slot.index + 1} from the library…`, icon: 'th', key: 'Dbl-click', title: 'All slots and your clips side by side; choose the part of each clip', onClick: () => app.emit('fill-slots', id) });
            if (media && media.kind === 'video') src.push({ label: 'Change the part used…', icon: 'crop-alt', title: `Choose which ${c.duration.toFixed(2)} s of ${media.name} plays in this slot`, onClick: () => app.emit('retrim-slot', id) });
            src.push({ label: 'Fill from a file…', icon: 'file-import', title: 'Import a clip or photo and put it in this slot', onClick: () => app.emit('replace-media', id) });
        } else if (media) {
            if (media.kind === 'video') src.push({ label: 'Choose the part used…', icon: 'crop-alt', title: 'Pick the segment of the source this clip plays', onClick: () => app.emit('choose-segment', id) });
            src.push({ label: 'Replace media…', icon: 'exchange-alt', onClick: () => app.emit('replace-media', id) });
        }
        if (src.length) items.push('-', ...src);

        // fades, effects, transitions, motion
        const look = [];
        if (c.anim || c.audio) {
            const fs = fadeState(c);
            const lens = [0.25, 0.5, 1, 2];
            const cap = (sec) => Math.min(sec, c.duration / 2);
            const fadeMenu = (which) => () => [
                ...lens.map((sec) => ({
                    label: `${sec} s`, disabled: sec > c.duration / 2 + 1e-9 && sec !== lens[0],
                    checked: which === 'both' ? Math.abs(fs.in - cap(sec)) < 1e-3 && Math.abs(fs.out - cap(sec)) < 1e-3 : Math.abs(fs[which] - cap(sec)) < 1e-3,
                    onClick: () => app.commit(which === 'in' ? 'Fade in' : which === 'out' ? 'Fade out' : 'Fade in and out', (q) => fadeClips(q, ids, { fadeIn: which !== 'out', fadeOut: which !== 'in', seconds: sec }))
                })),
                '-',
                { label: 'None', icon: 'times', onClick: () => app.commit('Remove fade', (q) => { for (const s of ids) { const x = clipById(q, s); if (!x) continue; const f = fadeState(x); if (which !== 'out' && f.in) fadeClips(q, [s], { fadeIn: true, fadeOut: false, seconds: 0 }); if (which !== 'in' && f.out) fadeClips(q, [s], { fadeIn: false, fadeOut: true, seconds: 0 }); } }) }
            ];
            look.push(
                { label: `Fade in${fs.in ? ` · ${+fs.in.toFixed(2)} s` : ''}${many}`, icon: 'sign-in-alt', submenu: fadeMenu('in') },
                { label: `Fade out${fs.out ? ` · ${+fs.out.toFixed(2)} s` : ''}${many}`, icon: 'sign-out-alt', submenu: fadeMenu('out') },
                { label: 'Fade in and out', icon: 'adjust', submenu: fadeMenu('both') });
        }
        if (Array.isArray(c.effects)) {
            look.push({ label: `Effects${c.effects.length ? ` · ${c.effects.length}` : ''}`, icon: 'magic', submenu: () => {
                const groups = {};
                for (const [k, d] of Object.entries(EFFECTS)) (groups[d.group] = groups[d.group] || []).push([k, d]);
                const add = (k, d) => app.commit(`Effect: ${d.label}`, (q) => addEffect(q, ids, k, EFFECTS));
                return [
                    ...Object.entries(groups).map(([g, list]) => ({ label: g, submenu: list.map(([k, d]) => ({ label: d.label, checked: c.effects.some((e) => e.id === k), onClick: () => add(k, d) })) })),
                    '-',
                    { label: 'Edit effects…', icon: 'sliders-h', onClick: () => app.emit('panel', { tab: 'inspector' }) },
                    { label: 'Remove all effects', icon: 'times', disabled: !sel.some((s) => s.effects && s.effects.length), onClick: () => app.commit('Clear effects', (q) => clearEffects(q, ids)) }
                ];
            } });
        }
        const list = onMain ? mainClips(app.p) : [];
        if (onMain && list.length > 1 && list[0].id !== id) {
            look.push({ label: `Transition in${c.transitionIn ? ` · ${TRANSITIONS[c.transitionIn.type]?.label || c.transitionIn.type}` : ''}`, icon: 'exchange-alt', submenu: () => {
                const groups = {};
                for (const [k, d] of Object.entries(TRANSITIONS)) (groups[d.group] = groups[d.group] || []).push([k, d]);
                const set = (spec, label) => app.commit(label, (q) => { for (const s of ids) setTransition(q, s, spec); });
                return [
                    { label: 'None (hard cut)', icon: 'times', checked: !c.transitionIn, onClick: () => set(null, 'Remove transition') },
                    '-',
                    ...Object.entries(groups).map(([g, gl]) => ({ label: g, submenu: gl.map(([k, d]) => ({ label: d.label, checked: c.transitionIn?.type === k, onClick: () => set({ type: k, duration: c.transitionIn?.duration || 0.4 }, `Transition: ${d.label}`) })) }))
                ];
            } });
        }
        if (c.anim) look.push({ label: 'Animate…', icon: 'running', onClick: () => app.emit('panel', { tab: 'motion' }) });
        if (look.length) items.push('-', ...look);

        const more = [];
        if (c.kind === 'video') {
            more.push({ label: 'Video', icon: 'film', submenu: [
                { label: 'Freeze frame', icon: 'snowflake', onClick: () => app.commit('Freeze frame', (q) => freezeFrame(q, id, app.T, 2)) },
                { label: c.reverse ? 'Un-reverse' : 'Reverse', icon: 'undo', onClick: () => app.commit('Reverse', (q) => { clipById(q, id).reverse = !c.reverse; }) },
                { label: 'Detach audio', icon: 'unlink', disabled: !media?.hasAudio || c.audio?.detached, onClick: () => app.commit('Detach audio', (q) => detachAudio(q, id)) },
                { label: 'Extract frame (PNG)', icon: 'image', onClick: () => app.emit('extract-frame') }
            ] });
        }
        if (!onMain && c.transform) {
            const arr = (op, label) => () => app.commit(label, (q) => arrangeLayer(q, ids, op));
            more.push({ label: 'Arrange', icon: 'layer-group', submenu: [
                { label: 'Bring to front', icon: 'angle-double-up', key: 'Ctrl+Shift+]', onClick: arr('front', 'Bring to front') },
                { label: 'Bring forward', icon: 'angle-up', key: 'Ctrl+]', onClick: arr('forward', 'Bring forward') },
                { label: 'Send backward', icon: 'angle-down', key: 'Ctrl+[', onClick: arr('backward', 'Send backward') },
                { label: 'Send to back', icon: 'angle-double-down', key: 'Ctrl+Shift+[', onClick: arr('back', 'Send to back') }
            ] });
        }
        if (!onMain && (c.kind === 'audio' || c.kind === 'video' || c.kind === 'text' || c.kind === 'sticker')) {
            more.push({ label: c.linkTo ? 'Unlink from main track' : 'Link to main track (moves with it)', icon: 'link', onClick: () => app.commit('Link', (q) => { const x = clipById(q, id); if (x.linkTo) x.linkTo = null; else linkToMain(q, id); }) });
        }
        if (!onMain && c.mediaId && (c.kind === 'audio' || c.kind === 'video')) {
            more.push({ label: 'Loop to the end of the video', icon: 'redo', title: 'Repeats the clip end to end until the edit ends', onClick: () => {
                let n = 0;
                app.commit('Loop to fill', (q) => { n = loopToFill(q, id, Math.max(app.duration(), c.start + c.duration)).length; });
                if (!n) toast('Nothing to fill: the clip already reaches the end, or the next clip on its row is in the way.', 'info', 3000);
            } });
        }
        if (more.length) items.push('-', ...more);
        items.push('-',
            { label: 'Copy attributes', icon: 'copy', key: 'Ctrl+Alt+C', onClick: () => { this.clipboardAttrs = copyAttributes(c); app.attrClipboard = this.clipboardAttrs; toast('Attributes copied', 'info', 1200); } },
            { label: 'Paste attributes…', icon: 'paste', key: 'Ctrl+Alt+V', disabled: !app.attrClipboard, onClick: () => app.emit('paste-attributes', ids) },
            { label: sel.length > 1 ? 'Group' : (c.group ? 'Ungroup' : 'Group (select 2+)'), icon: 'object-group', disabled: sel.length < 2 && !c.group, onClick: () => app.commit('Group', (q) => (c.group && sel.length < 2 ? ungroupClips(q, ids) : groupClips(q, ids))) },
            { label: 'Add marker at playhead', icon: 'map-marker-alt', onClick: () => app.commit('Marker', (q) => addMarker(q, app.T)) },
            { label: 'Clip colour', icon: 'palette', submenu: [null, '#2f6f73', '#4b5ba8', '#7a5c2e', '#6b3a4a', '#3f6b45'].map((col) => ({ label: col || 'Default', icon: 'circle', checked: (c.color || null) === col, onClick: () => app.commit('Clip colour', (q) => { for (const s of ids) clipById(q, s).color = col; }, { remix: false }) })) });
        menu(x, y, items);
    }
}

export { HEAD_W };
