/* ============================================================
   Cutline — the preview: WebGL compositor canvas, an overlay for the
   transform gizmo, safe zones, grid and scopes, and the transport.
   ============================================================ */

import { angleGroup, programAngleAt } from '../engine/multicam.js';
import { h, icon, iconBtn, btn, clear, toast, menu } from './dom.js';
import { Compositor } from '../render/compositor.js';
import { onFontsChanged } from '../render/raster.js';
import { drawScope } from '../render/scopes.js';
import { planFrame } from '../engine/frameplan.js';
import { applyH, layerCorners, hitLayer, layerBounds } from '../engine/geometry.js';
import { clipById, trackById } from '../engine/project.js';
import { SAFE_ZONES, SAFE_ALL, safeRect } from '../engine/platform.js';
import { timecode, parseTimecode } from '../engine/util.js';

export class Preview {
    constructor(app, root) {
        this.app = app;
        this.root = root;
        this.build();
        try {
            this.comp = new Compositor(this.canvas);
        } catch (e) {
            this.failed = e;
            this.stage.appendChild(h('div.cl-preview__error', null, icon('exclamation-triangle'), h('p', null, 'The preview needs WebGL2, which this browser did not provide. ', e.message)));
        }
        app.on('render', () => this.render());
        app.on('time', () => this.updateTime());
        app.on('play', (on) => this.updateTransport(on));
        app.on('select', () => this.drawOverlay());
        app.on('change', () => this.updateTransport(app.playing));
        onFontsChanged(() => app.requestRender());
        new ResizeObserver(() => { this.layout(); app.requestRender(); }).observe(this.stageWrap);
        app.thumbnail = () => this.thumbnail();
        this.bindGizmo();
        this.layout();
    }

    build() {
        const app = this.app, s = app.settings;
        this.canvas = h('canvas.cl-preview__gl', { 'aria-label': 'Video preview' });
        this.overlay = h('canvas.cl-preview__overlay', { 'aria-hidden': 'true' });
        this.scopeCv = h('canvas.cl-preview__scope', { width: 220, height: 130, 'aria-hidden': 'true' });
        this.stage = h('div.cl-preview__stage', null, this.canvas, this.overlay, this.scopeCv);
        // an empty project: one quiet card instead of a black canvas (drop targets still work everywhere)
        this.welcome = h('div.cl-welcome', { hidden: true },
            h('p.cl-welcome__title', null, 'Start a reel'),
            h('p.cl-welcome__sub', null, 'Drop clips, photos or music anywhere, or'),
            h('div.cl-welcome__acts', null,
                btn('Import', () => app.emit('import'), { icon: 'file-import', primary: true }),
                btn('Record', () => app.emit('capture'), { icon: 'video' }),
                btn('Templates', () => app.emit('panel', { tab: 'templates' }), { icon: 'th-large' }),
                btn('Year in sport', () => app.emit('year-reel'), { icon: 'running', title: 'A 30 s reel of your year, from your Strava activities' })),
            h('p.cl-welcome__note', null, icon('lock'), ' Files stay in this browser.'));
        this.stageWrap = h('div.cl-preview__wrap', null, this.stage, this.welcome);
        this.playBtn = iconBtn('play', 'Play / pause (Space)', () => app.toggle(), { cls: 'cl-transport__play' });
        this.timeEl = h('button.cl-transport__time', { type: 'button', title: 'Go to a time: 12.5, 1:04, 1:04.15 (frames), 90f, +2, -0.5', onclick: () => this.editTime() }, '00:00:00');
        this.meter = h('canvas.cl-transport__meter', { width: 40, height: 14, title: 'Output level' });
        this.rateEl = h('span.cl-transport__rate', { title: 'Shuttle speed (J / K / L)', hidden: true });
        this.angleEl = h('span.cl-transport__rate.cl-transport__angle', { title: 'Program angle: press 1 to 4 to cut', hidden: true });
        this.viewBtn = iconBtn('eye', 'View: safe zones, grid, scopes, preview quality', (e) => { const r = e.currentTarget.getBoundingClientRect(); this.viewMenu(r.left, r.top); }, { cls: 'cl-transport__view' });
        this.transport = h('div.cl-transport', { role: 'toolbar', 'aria-label': 'Transport' },
            iconBtn('step-backward', 'Go to start (Home)', () => app.seek(0)),
            iconBtn('chevron-left', 'Previous frame (Left)', () => app.step(-1)),
            this.playBtn,
            iconBtn('chevron-right', 'Next frame (Right)', () => app.step(1)),
            iconBtn('step-forward', 'Go to end (End)', () => app.seek(app.duration())),
            this.timeEl,
            this.rateEl, this.angleEl,
            h('span.cl-grow'),
            this.meter,
            iconBtn('redo-alt', 'Loop playback', (e) => { s.loop = !s.loop; e.currentTarget.setAttribute('aria-pressed', s.loop); }, { pressed: s.loop }),
            this.viewBtn,
            iconBtn('expand', 'Full screen preview', () => this.fullscreen()));
        app.on('rate', (r) => this.showRate(r));
        this.markView();
        clear(this.root).append(this.stageWrap, this.transport);
    }

    /** Guides, grid, scopes and preview resolution: one menu instead of four controls on the bar. */
    viewMenu(x, y) {
        const app = this.app, s = app.settings;
        const pick = (list, cur, set) => list.map(([v, label]) => ({ label, checked: String(cur) === String(v), onClick: () => { set(v); this.markView(); } }));
        const el = menu(x, y, [
            { label: 'Safe zone', icon: 'mobile-alt', submenu: () => pick([['none', 'None'], ['tiktok', 'TikTok'], ['reels', 'Reels'], ['shorts', 'Shorts'], ['all', 'All three']], app.p.safeZone || 'none', (v) => { app.p.safeZone = v; this.drawOverlay(); }) },
            { label: 'Rule-of-thirds grid', icon: 'border-all', checked: !!s.grid, onClick: () => { s.grid = !s.grid; this.drawOverlay(); this.markView(); } },
            { label: 'Scope', icon: 'chart-area', submenu: () => pick([['off', 'Off'], ['histogram', 'Histogram'], ['waveform', 'Waveform'], ['vectorscope', 'Vectorscope']], s.scopes, (v) => { s.scopes = v; this.render(); }) },
            '-',
            { label: 'Preview quality', icon: 'tv', submenu: () => pick([['auto', 'Auto'], ['full', 'Full'], ['half', 'Half'], ['quarter', 'Quarter']], s.quality, (v) => { s.quality = v; app.requestRender(); }) }
        ]);
        // open upward: the bar sits at the bottom of the preview
        const r = el.getBoundingClientRect();
        el.style.top = Math.max(8, y - r.height - 4) + 'px';
    }

    /** The View button lights while any overlay is on, so a hidden guide is never a mystery. */
    markView() {
        const s = this.app.settings, on = (this.app.p.safeZone && this.app.p.safeZone !== 'none') || s.grid || s.scopes !== 'off';
        this.viewBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    /** The multicam program angle at the playhead (D48), shown while the project has synced angles. */
    showAngle(n) {
        if (n === undefined) {
            if (this._mcRev !== this.app.rev) { this._mcRev = this.app.rev; this._mc = !!angleGroup(this.app.p, this.app.T); }
            n = this._mc ? programAngleAt(this.app.p, this.app.T) : null;
        }
        this.angleEl.hidden = !n;
        if (n) this.angleEl.textContent = `Cam ${n}`;
    }

    showRate(r) {
        this.rateEl.hidden = r === 1;
        this.rateEl.textContent = `${r < 0 ? '◂ ' : ''}${Math.abs(r)}×`;
    }

    layout() {
        const p = this.app.p;
        const r = this.stageWrap.getBoundingClientRect();
        const ar = p.canvas.width / p.canvas.height;
        let w = r.width - 16, hh = r.height - 16;
        if (w / Math.max(1, hh) > ar) w = hh * ar; else hh = w / ar;
        w = Math.max(40, Math.floor(w)); hh = Math.max(40, Math.floor(hh));
        Object.assign(this.stage.style, { width: w + 'px', height: hh + 'px' });
        this.cssW = w; this.cssH = hh;
        const dpr = Math.min(2, devicePixelRatio || 1);
        this.overlay.width = Math.round(w * dpr); this.overlay.height = Math.round(hh * dpr);
    }

    renderSize() {
        const p = this.app.p, q = this.app.settings.quality;
        const dpr = Math.min(2, devicePixelRatio || 1);
        let scale;
        if (q === 'full') scale = 1;
        else if (q === 'half') scale = 0.5;
        else if (q === 'quarter') scale = 0.25;
        else scale = Math.min(1, (this.cssW * dpr) / p.canvas.width, 1080 / Math.min(p.canvas.width, p.canvas.height));
        if (this.app.playing && q === 'auto' && this.slow) scale *= 0.7;
        let W = Math.max(64, Math.round(p.canvas.width * scale)), H = Math.max(64, Math.round(p.canvas.height * scale));
        W -= W % 2; H -= H % 2;
        return [W, H];
    }

    render() {
        const empty = !this.app.p.clips.length;
        if (this.welcome && this.welcome.hidden !== !empty) { this.welcome.hidden = !empty; this.stage.classList.toggle('is-empty', empty); }
        if (!this.comp) return;
        const app = this.app, p = app.p;
        if (Math.abs(this.cssW / this.cssH - p.canvas.width / p.canvas.height) > 0.01) this.layout();
        const [W, H] = this.renderSize();
        const t0 = performance.now();
        const plan = planFrame(p, app.T, { W, H, beats: app.beats().beats, env: (T, b) => app.audio.env(T, b), captionPages: app.captionPages(), duration: app.duration() });
        app.sources.sync(plan, app.playing, p.canvas.fps);
        this.plan = plan;
        this.comp.render(plan, app.sources, { checker: p.canvas.background.type === 'none' });
        const ms = performance.now() - t0;
        this.slow = ms > 28;
        if (app.settings.scopes !== 'off') this.drawScopes(); else this.scopeCv.style.display = 'none';
        this.drawOverlay();
        this.drawMeter();
    }

    drawScopes() {
        this.scopeCv.style.display = 'block';
        const sw = 96, sh = Math.round((96 * this.comp.H) / this.comp.W);
        if (!this.scopeTmp) { this.scopeTmp = document.createElement('canvas'); }
        this.scopeTmp.width = sw; this.scopeTmp.height = sh;
        const c = this.scopeTmp.getContext('2d', { willReadFrequently: true });
        c.drawImage(this.canvas, 0, 0, sw, sh);
        const data = c.getImageData(0, 0, sw, sh).data;
        drawScope(this.scopeCv.getContext('2d'), this.app.settings.scopes, data, sw, sh);
    }

    drawMeter() {
        const [l, r] = this.app.playing ? this.app.audio.levels() : [0, 0];
        const ctx = this.meter.getContext('2d');
        const w = this.meter.width, hh = this.meter.height;
        ctx.clearRect(0, 0, w, hh);
        // two hairline bars (L, R); the empty track is a faint line so the meter reads as a meter at rest
        const track = getComputedStyle(this.meter).getPropertyValue('--cl-line').trim() || 'rgba(127,127,127,0.25)';
        [l, r].forEach((v, i) => {
            const db = 20 * Math.log10(Math.max(1e-5, v));
            const f = Math.max(0, Math.min(1, (db + 48) / 48));
            const y = i * 8 + 2;
            ctx.fillStyle = track; ctx.fillRect(0, y, w, 3);
            ctx.fillStyle = db > -1 ? '#ef4444' : db > -9 ? '#f59e0b' : '#22d3d1';
            ctx.fillRect(0, y, w * f, 3);
        });
    }

    /* ---------- overlay ---------- */
    toCss(pt) { return [(pt[0] / this.comp.W) * this.cssW, (pt[1] / this.comp.H) * this.cssH]; }

    drawOverlay() {
        this.markView && this.viewBtn && this.markView();
        const ctx = this.overlay.getContext('2d');
        const dpr = this.overlay.width / Math.max(1, this.cssW);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, this.cssW, this.cssH);
        const app = this.app, W = this.cssW, H = this.cssH;
        if (app.settings.grid) {
            ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1;
            for (const f of [1 / 3, 2 / 3]) { ctx.beginPath(); ctx.moveTo(W * f, 0); ctx.lineTo(W * f, H); ctx.moveTo(0, H * f); ctx.lineTo(W, H * f); ctx.stroke(); }
        }
        const zk = app.p.safeZone;
        if (zk && zk !== 'none') {
            const z = zk === 'all' ? SAFE_ALL : SAFE_ZONES[zk];
            const [x0, y0, x1, y1] = safeRect(zk).map((f, i) => f * (i % 2 ? H : W));
            ctx.fillStyle = 'rgba(239,68,68,0.16)';
            ctx.fillRect(0, 0, W, y0); ctx.fillRect(0, y1, W, H - y1);
            ctx.fillRect(0, y0, x0, y1 - y0); ctx.fillRect(x1, y0, W - x1, y1 - y0);
            ctx.strokeStyle = 'rgba(239,68,68,0.7)'; ctx.setLineDash([4, 3]);
            ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
            ctx.setLineDash([]);
            ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = '10px Archivo, system-ui, sans-serif';
            ctx.fillText(`${z.label} UI (approx.)`, x0 + 4, y1 + 13);
        }
        if (this.guides) {
            ctx.strokeStyle = 'rgba(99,102,241,0.9)'; ctx.lineWidth = 1;
            if (this.guides.x) { ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke(); }
            if (this.guides.y) { ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke(); }
        }
        if (!this.comp) return;
        for (const id of app.sel) {
            const box = this.comp.boxes.find((b) => b.clipId === id);
            if (!box) continue;
            const pts = layerCorners(box.H).map((p) => this.toCss(p));
            ctx.strokeStyle = '#22d3d1'; ctx.lineWidth = 1.5;
            ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.stroke();
            if (id === [...app.sel].pop()) {
                ctx.fillStyle = '#fff';
                for (const p of pts) { ctx.beginPath(); ctx.rect(p[0] - 5, p[1] - 5, 10, 10); ctx.fill(); ctx.stroke(); }
                const top = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
                const c = this.toCss(applyH(box.H, 0.5, 0.5));
                const dx = top[0] - c[0], dy = top[1] - c[1], L = Math.hypot(dx, dy) || 1;
                const rp = [top[0] + (dx / L) * 22, top[1] + (dy / L) * 22];
                ctx.beginPath(); ctx.moveTo(top[0], top[1]); ctx.lineTo(rp[0], rp[1]); ctx.stroke();
                ctx.beginPath(); ctx.arc(rp[0], rp[1], 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                this.handles = { pts, rot: rp, center: c, box };
            }
        }
    }

    /** Type a time to jump to it (parseTimecode); Enter jumps, Esc or leaving the field cancels. */
    editTime() {
        const app = this.app, fps = app.p.canvas.fps;
        if (app.playing) app.pause();
        const inp = h('input.cl-transport__timein', { type: 'text', value: timecode(app.T, fps), spellcheck: false, 'aria-label': 'Go to time', autocomplete: 'off' });
        let done = false;
        const close = () => { if (done) return; done = true; inp.replaceWith(this.timeEl); this.updateTime(); };
        inp.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Escape') { e.preventDefault(); close(); this.timeEl.focus(); }
            if (e.key === 'Enter') {
                e.preventDefault();
                const t = parseTimecode(inp.value, fps, app.T);
                if (t === null) { inp.classList.add('is-bad'); inp.select(); return; }
                app.seek(t); close(); this.timeEl.focus();
            }
        });
        inp.addEventListener('input', () => inp.classList.remove('is-bad'));
        inp.addEventListener('blur', close);
        this.timeEl.replaceWith(inp);
        inp.focus(); inp.select();
    }

    updateTime() { this.timeEl.textContent = `${timecode(this.app.T, this.app.p.canvas.fps)} / ${timecode(this.app.duration(), this.app.p.canvas.fps)}`; this.showAngle(); }
    updateTransport(on) {
        const i = this.playBtn.querySelector('i');
        i.className = `fas fa-${on ? 'pause' : 'play'}`;
        this.playBtn.setAttribute('aria-label', on ? 'Pause' : 'Play');
        this.updateTime();
    }

    /* ---------- gizmo ---------- */
    bindGizmo() {
        const ov = this.overlay;
        ov.style.touchAction = 'none';
        const pointers = new Map();
        let drag = null;
        const local = (e) => { const r = ov.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
        const toPlan = (pt) => [(pt[0] / this.cssW) * this.comp.W, (pt[1] / this.cssH) * this.comp.H];
        ov.addEventListener('pointerdown', (e) => {
            if (!this.comp) return;
            if (this.picker) {
                const pt = local(e), cb = this.picker;
                this.picker = null; ov.classList.remove('is-picking');
                cb({ css: pt, px: toPlan(pt) });
                return;
            }
            pointers.set(e.pointerId, local(e));
            ov.setPointerCapture(e.pointerId);
            const app = this.app;
            const pt = local(e);
            if (pointers.size === 2 && drag && drag.c) {
                const [a, b] = [...pointers.values()];
                drag = { ...drag, mode: 'pinch', d0: Math.hypot(a[0] - b[0], a[1] - b[1]), a0: Math.atan2(b[1] - a[1], b[0] - a[0]), s0: drag.c.transform.scale, r0: drag.c.transform.rotation };
                return;
            }
            // handles of the selected layer first
            const hd = this.handles;
            const prim = app.primary();
            if (hd && prim && hd.box.clipId === prim.id && prim.transform) {
                if (Math.hypot(pt[0] - hd.rot[0], pt[1] - hd.rot[1]) < 12) { drag = { mode: 'rotate', c: prim, start: pt, r0: prim.transform.rotation, a0: Math.atan2(pt[1] - hd.center[1], pt[0] - hd.center[0]) }; return; }
                const ci = hd.pts.findIndex((q) => Math.hypot(pt[0] - q[0], pt[1] - q[1]) < 12);
                if (ci >= 0) { drag = { mode: 'scale', c: prim, start: pt, s0: prim.transform.scale, d0: Math.hypot(pt[0] - hd.center[0], pt[1] - hd.center[1]) }; return; }
            }
            // hit test top-down
            const pp = toPlan(pt);
            const hit = [...this.comp.boxes].reverse().find((b) => b.clipId !== '__captions' && hitLayer(b.H, pp[0], pp[1]));
            if (!hit) { if (!e.shiftKey) app.select([]); drag = null; return; }
            const c = clipById(app.p, hit.clipId);
            if (!c || !c.transform) return;
            if (trackById(app.p, c.trackId)?.locked) { app.select([c.id]); return; }
            if (!app.sel.has(c.id)) app.select([c.id], { add: e.shiftKey });
            drag = { mode: 'move', c, start: pt, x0: c.transform.x, y0: c.transform.y, moved: false };
        });
        ov.addEventListener('pointermove', (e) => {
            if (!pointers.has(e.pointerId)) return;
            pointers.set(e.pointerId, local(e));
            if (!drag || !drag.c) return;
            const app = this.app, pt = local(e);
            const id = drag.c.id;
            const kfAware = (q, path, v) => {
                const c = clipById(q, id);
                const kfs = c.keyframes && c.keyframes[path];
                if (kfs && kfs.length) {
                    const tl = app.T - c.start;
                    const k = kfs.find((x) => Math.abs(x.t - tl) < 1e-3);
                    if (k) k.v = v; else { kfs.push({ t: +tl.toFixed(4), v, ease: 'inOut' }); kfs.sort((a, b) => a.t - b.t); }
                } else {
                    const parts = path.split('.');
                    let o = c; for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
                    o[parts[parts.length - 1]] = v;
                }
            };
            if (drag.mode === 'move') {
                let nx = drag.x0 + (pt[0] - drag.start[0]) / this.cssW;
                let ny = drag.y0 + (pt[1] - drag.start[1]) / this.cssH;
                this.guides = { x: Math.abs(nx) < 0.012, y: Math.abs(ny) < 0.008 };
                if (this.guides.x) nx = 0;
                if (this.guides.y) ny = 0;
                drag.moved = true;
                app.live('Move on canvas', (q) => { kfAware(q, 'transform.x', +nx.toFixed(4)); kfAware(q, 'transform.y', +ny.toFixed(4)); });
            } else if (drag.mode === 'scale') {
                const hd = this.handles;
                const d = Math.hypot(pt[0] - hd.center[0], pt[1] - hd.center[1]);
                app.live('Scale on canvas', (q) => kfAware(q, 'transform.scale', +Math.max(0.02, (drag.s0 * d) / Math.max(1, drag.d0)).toFixed(4)));
            } else if (drag.mode === 'rotate') {
                const hd = this.handles;
                const a = Math.atan2(pt[1] - hd.center[1], pt[0] - hd.center[0]);
                let r = drag.r0 + ((a - drag.a0) * 180) / Math.PI;
                if (e.shiftKey) r = Math.round(r / 15) * 15;
                else for (const s of [0, 90, -90, 180, -180]) if (Math.abs(r - s) < 2.5) r = s;
                app.live('Rotate on canvas', (q) => kfAware(q, 'transform.rotation', +r.toFixed(2)));
            } else if (drag.mode === 'pinch' && pointers.size === 2) {
                const [a, b] = [...pointers.values()];
                const d = Math.hypot(a[0] - b[0], a[1] - b[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
                app.live('Pinch on canvas', (q) => { kfAware(q, 'transform.scale', +Math.max(0.02, (drag.s0 * d) / drag.d0).toFixed(4)); kfAware(q, 'transform.rotation', +(drag.r0 + ((ang - drag.a0) * 180) / Math.PI).toFixed(2)); });
            }
        });
        const end = (e) => {
            pointers.delete(e.pointerId);
            if (pointers.size) return;
            this.guides = null;
            if (drag && drag.c) this.app.endLive(drag.mode === 'move' ? 'Move on canvas' : drag.mode === 'scale' ? 'Scale on canvas' : 'Rotate on canvas');
            drag = null;
            this.drawOverlay();
        };
        ov.addEventListener('pointerup', end);
        ov.addEventListener('pointercancel', end);
        ov.addEventListener('dblclick', () => { const c = this.app.primary(); if (c && (c.kind === 'text' || c.kind === 'caption')) this.app.emit('edit-text', c.id); });
        ov.addEventListener('wheel', (e) => {
            const c = this.app.primary();
            if (!c || !c.transform || !(e.altKey)) return;
            e.preventDefault();
            this.app.live('Scale', (q) => { const x = clipById(q, c.id); x.transform.scale = Math.max(0.02, x.transform.scale * (e.deltaY < 0 ? 1.05 : 1 / 1.05)); });
            clearTimeout(this.wheelT); this.wheelT = setTimeout(() => this.app.endLive('Scale'), 400);
        }, { passive: false });
    }

    /** Next click on the preview goes to cb({css, px}) instead of the gizmo. Esc cancels. */
    pickOnce(cb) {
        this.picker = cb;
        this.overlay.classList.add('is-picking');
        const esc = (e) => { if (e.key === 'Escape') { this.picker = null; this.overlay.classList.remove('is-picking'); document.removeEventListener('keydown', esc, true); } };
        document.addEventListener('keydown', esc, true);
    }

    /** Colour of the composited frame at plan px (renders first, reads in the same task). */
    sampleColor(x, y) {
        if (!this.comp) return null;
        this.render();
        const c = document.createElement('canvas'); c.width = 1; c.height = 1;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(this.canvas, Math.floor(x), Math.floor(y), 1, 1, 0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
    }

    /** Boxes of text-like layers at the middle of each such clip, as canvas fractions (preflight). */
    measureBoxes() {
        if (!this.comp) return [];
        const app = this.app, p = app.p;
        const W = 540, H = Math.round((540 * p.canvas.height) / p.canvas.width);
        const out = [];
        const kinds = new Set(['text', 'caption', 'sticker']);
        const times = p.clips.filter((c) => kinds.has(c.kind)).map((c) => ({ c, T: c.start + c.duration / 2 }));
        for (const pg of app.captionPages().slice(0, 60)) times.push({ c: { id: '__captions', kind: 'caption', label: 'Captions' }, T: (pg.t0 + pg.t1) / 2 });
        for (const { c, T } of times) {
            const plan = planFrame(p, T, { W, H, beats: app.beats().beats, captionPages: app.captionPages(), duration: app.duration() });
            this.comp.render(plan, app.sources, { toScreen: false });
            const b = this.comp.boxes.find((x) => x.clipId === c.id);
            if (b) out.push({ clipId: c.id === '__captions' ? null : c.id, rect: layerBounds(b.H, W, H), label: c.kind === 'caption' ? 'Captions' : (c.label || (c.text && c.text.content) || c.kind).slice(0, 30), t: T });
        }
        this.render();
        return out;
    }

    fullscreen() {
        const el = this.stageWrap;
        if (document.fullscreenElement) document.exitFullscreen();
        else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
    }

    thumbnail() {
        if (!this.comp || !this.canvas.width) return null;
        try {
            const c = document.createElement('canvas');
            const w = 120, hh = Math.round((120 * this.canvas.height) / this.canvas.width);
            c.width = w; c.height = hh;
            this.render();
            c.getContext('2d').drawImage(this.canvas, 0, 0, w, hh);
            return c.toDataURL('image/jpeg', 0.7);
        } catch { return null; }
    }
}
