/* ============================================================
   Cutline — application state: the project, selection, playhead,
   history, autosave, playback clock and the edit entry point.

   Every edit goes through commit(label, fn): snapshot, mutate,
   push undo, then one 'change' broadcast that the timeline,
   inspector, preview and mixer all react to.
   ============================================================ */

import { createProject, createClip, projectDuration, clipById, trackById, mainTrack, migrate, validateProject } from '../engine/project.js';
import { insertOnMain, placeClip, relayout, addTrack, timelineBeats } from '../engine/timeline.js';
import { captionPagesFor } from '../engine/frameplan.js';
import { History } from '../engine/history.js';
import { toFrame } from '../engine/util.js';
import { MediaLibrary } from '../media/library.js';
import { PreviewSources } from '../media/preview-sources.js';
import { AudioEngine } from '../audio/engine.js';
import { store } from '../media/store.js';
import { toast } from './dom.js';

export class App {
    constructor() {
        this.lib = new MediaLibrary();
        this.audio = new AudioEngine(this.lib);
        this.sources = new PreviewSources(this.lib, () => this.p);
        this.history = new History(300);
        this.p = createProject();
        this.sel = new Set();
        this.T = 0;
        this.playing = false;
        this.rev = 0;
        this.cache = {};
        this.listeners = new Map();
        this.settings = {
            snap: true, snapBeats: true, trimMode: 'normal', quality: 'auto', grid: false, loop: false,
            zoom: 80, scopes: 'off', theme: 'dark', haptics: true, reducedMotion: false, account: 'personal', showWaveforms: true
        };
        this.saveTimer = null;
        this.lastSnapshot = 0;
        this.renderPending = false;
        this.sources.onFrame = () => { if (!this.playing) this.requestRender(); };
        this.audio.on((type) => { if (type === 'mix') { this.emit('mix'); this.requestRender(); } });
        this.lib.on((type) => { if (type === 'strip') this.emit('strips'); });
    }

    /* ---------- events ---------- */
    on(evt, fn) { if (!this.listeners.has(evt)) this.listeners.set(evt, new Set()); this.listeners.get(evt).add(fn); return () => this.listeners.get(evt).delete(fn); }
    emit(evt, data) { const s = this.listeners.get(evt); if (s) for (const fn of s) { try { fn(data); } catch (e) { console.error(evt, e); } } }

    /* ---------- edits ---------- */
    commit(label, fn, { coalesce = null, remix = true } = {}) {
        const before = JSON.stringify(this.p);
        let r;
        try { r = fn(this.p); } catch (e) {
            this.p = JSON.parse(before);
            console.error(e);
            toast(e.message || String(e), 'error');
            return undefined;
        }
        this.history.push(before, label, coalesce);
        this.changed({ remix });
        return r;
    }

    /** Continuous edits (slider drags, gizmo drags): mutate live, one undo step on release. */
    live(label, fn, final = false) {
        if (!this.liveBefore) this.liveBefore = JSON.stringify(this.p);
        try { fn(this.p); } catch (e) { console.error(e); }
        this.rev++;
        this.cache = {};
        this.emit('live');
        this.requestRender();
        if (final) this.endLive(label);
    }
    endLive(label) {
        if (!this.liveBefore) return;
        this.history.push(this.liveBefore, label);
        this.liveBefore = null;
        this.changed();
    }

    changed({ remix = true } = {}) {
        this.rev++;
        this.cache = {};
        this.p.modified = Date.now();
        for (const id of [...this.sel]) if (!clipById(this.p, id)) this.sel.delete(id);
        this.emit('change');
        if (remix) this.audio.requestMix(this.p, this.duration());
        this.scheduleSave();
        this.requestRender();
    }

    undo() {
        const e = this.history.undo(JSON.stringify(this.p));
        if (!e) return;
        this.p = JSON.parse(e.snapshot);
        this.changed();
        toast(`Undo: ${e.label}`, 'info', 1400);
    }

    redo() {
        const e = this.history.redo(JSON.stringify(this.p));
        if (!e) return;
        this.p = JSON.parse(e.snapshot);
        this.changed();
        toast(`Redo: ${e.label}`, 'info', 1400);
    }

    /* ---------- derived, cached per revision ---------- */
    duration() { return this.cache.dur ??= projectDuration(this.p); }
    beats() { return this.cache.beats ??= timelineBeats(this.p); }
    captionPages() { return this.cache.pages ??= captionPagesFor(this.p); }
    frame() { return 1 / this.p.canvas.fps; }

    /* ---------- selection ---------- */
    select(ids, { add = false, toggle = false } = {}) {
        if (!add && !toggle) this.sel.clear();
        for (const id of [].concat(ids || [])) {
            if (toggle && this.sel.has(id)) this.sel.delete(id); else this.sel.add(id);
        }
        this.emit('select');
        this.requestRender();
    }
    primary() { const id = [...this.sel].pop(); return id ? clipById(this.p, id) : null; }
    selected() { return [...this.sel].map((id) => clipById(this.p, id)).filter(Boolean); }

    /* ---------- playback ---------- */
    play() {
        if (this.playing) return;
        const back = this.audio.rate < 0;
        if (!back && this.T >= this.duration() - 1e-3) this.T = 0;
        if (back && this.T <= 1e-3) this.T = this.duration();
        this.playing = true;
        this.sources.playing = true;
        this.audio.play(this.T);
        this.emit('play', true);
        const loop = () => {
            if (!this.playing) return;
            let T = this.audio.time();
            const end = this.duration();
            if (T >= end) {
                if (this.settings.loop && end > 0) { this.audio.play(0); T = 0; }
                else { this.T = end; this.pause(); return; }
            }
            if (T <= 0 && this.audio.rate < 0) { this.T = 0; this.pause(); return; }
            this.T = T;
            this.sources.preroll(T);
            this.emit('time', T);
            this.emit('render');
            this.raf = requestAnimationFrame(loop);
        };
        this.raf = requestAnimationFrame(loop);
    }
    pause() {
        if (!this.playing) return;
        this.T = Math.max(0, Math.min(this.audio.pause(), this.duration()));
        this.playing = false;
        this.setRate(1);    // a stop ends the shuttle, as K does in other editors
        this.sources.playing = false;
        this.sources.pauseAll();
        cancelAnimationFrame(this.raf);
        this.T = toFrame(this.T, this.p.canvas.fps);
        this.emit('play', false);
        this.emit('time', this.T);
        this.requestRender();
    }
    toggle() { this.playing ? this.pause() : this.play(); }
    /** Shuttle speed: 1, 2, 4 forward; -1, -2, -4 backward (silent). */
    setRate(r) {
        if (r === this.audio.rate) return;
        this.audio.setRate(r);
        this.sources.rate = r;
        this.emit('rate', r);
    }
    /** L: play forward, faster on each press. J: the same backwards. */
    shuttle(dir) {
        const r = this.audio.rate;
        const next = !this.playing || Math.sign(r) !== dir ? dir : Math.max(-4, Math.min(4, r * 2));
        this.setRate(next);
        if (!this.playing) this.play();
    }
    seek(T, { snap = true } = {}) {
        T = Math.max(0, Math.min(T, Math.max(0, this.duration())));
        if (snap) T = toFrame(T, this.p.canvas.fps);
        this.T = T;
        if (this.playing) this.audio.play(T); else this.audio.offset = T;
        this.emit('time', T);
        this.requestRender();
    }
    step(frames) { if (this.playing) this.pause(); this.seek(this.T + frames / this.p.canvas.fps); }

    requestRender() {
        if (this.renderPending) return;
        this.renderPending = true;
        requestAnimationFrame(() => { this.renderPending = false; if (!this.playing) this.emit('render'); });
    }

    /* ---------- media on the timeline ---------- */
    fitFor(m) {
        if (!m.width || !m.height) return 'cover';
        const a = m.width / m.height, c = this.p.canvas.width / this.p.canvas.height;
        return Math.abs(Math.log(a / c)) > 0.15 ? 'contain' : 'cover';
    }

    clipForMedia(m) {
        const kind = m.kind === 'audio' ? 'audio' : m.kind;
        const c = createClip(kind, { mediaId: m.id, label: m.name.replace(/\.[^.]+$/, '') });
        if (kind === 'video' || kind === 'audio') { c.in = 0; c.out = m.duration; c.duration = m.duration; }
        if (kind === 'image') { c.in = 0; c.out = 0; c.duration = 3; }
        if (kind === 'gif') { c.in = 0; c.out = 0; c.duration = Math.max(1, Math.min(6, m.duration || 3)); }
        if (c.transform) c.transform.fit = this.fitFor(m);
        return c;
    }

    addMedia(m, where = 'main', at = this.T) {
        return this.commit(`Add ${m.name}`, (p) => {
            p.media[m.id] = p.media[m.id] || m;
            const c = this.clipForMedia(m);
            if (m.kind === 'audio') {
                let t = p.tracks.find((x) => x.kind === 'audio' && !x.locked);
                if (!t) t = addTrack(p, 'audio');
                placeClip(p, c, at, t.id);
            } else if (where === 'overlay' || m.kind === 'gif') {
                c.transform.scale = 0.5; c.transform.fit = 'contain';
                placeClip(p, c, at);
            } else {
                insertOnMain(p, [c], at);
            }
            this.sel = new Set([c.id]);
            return c;
        });
    }

    /** Put only the sound of a video on an audio track (extract audio). */
    addAudioOf(m, at = this.T) {
        return this.commit(`Audio of ${m.name}`, (p) => {
            const c = createClip('audio', { mediaId: m.id, label: m.name.replace(/\.[^.]+$/, '') + ' (audio)' });
            c.in = 0; c.out = m.duration; c.duration = m.duration;
            let t = p.tracks.find((x) => x.kind === 'audio' && !x.locked);
            if (!t) t = addTrack(p, 'audio');
            placeClip(p, c, at, t.id);
            this.sel = new Set([c.id]);
            return c;
        });
    }

    async importFiles(files, { where = 'main', at, place = true } = {}) {
        const out = [];
        let k = 0;
        for (const f of files) {
            k++;
            const t = toast(`Importing ${f.name} (${k}/${files.length})…`, 'info', 60000);
            try {
                const r = await this.lib.importFile(f);
                t.remove();
                if (r.type === 'media') {
                    this.p.media[r.media.id] = r.media;
                    out.push(r.media);
                    if (place) this.addMedia(r.media, where, at ?? (where === 'main' ? Infinity : this.T));
                    else this.changed({ remix: false });
                } else if (r.type === 'unsupported') toast(`${f.name}: unsupported file type`, 'error');
                else out.push(r);
            } catch (e) {
                t.remove();
                console.error(e);
                toast(`${f.name}: ${e.message || 'import failed'}`, 'error', 6000);
            }
        }
        this.emit('media');
        return out;
    }

    /* ---------- projects ---------- */
    async load(p) {
        this.pause();
        p = migrate(p);
        const errs = validateProject(p);
        if (errs.length) console.warn('project issues', errs);
        this.p = p;
        relayout(this.p);
        this.history.clear();
        this.sel.clear();
        this.T = 0;
        this.audio.offset = 0;
        this.changed({ remix: false });
        const t = Object.keys(p.media).length ? toast('Loading media…', 'info', 60000) : null;
        await this.lib.restore(p, (i, n) => { if (t) t.textContent = `Loading media ${i}/${n}…`; });
        if (t) t.remove();
        const missing = Object.values(p.media).filter((m) => m.missing);
        if (missing.length) toast(`${missing.length} media file(s) need relinking (Media panel).`, 'warn', 6000);
        this.changed();
        this.emit('media');
        await store.set('lastProject', p.id);
    }

    async newProject(p) {
        await this.saveNow();
        await this.load(p || createProject());
    }

    scheduleSave() {
        clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => this.saveNow(), 1200);
        this.emit('dirty', true);
    }

    async saveNow(label) {
        clearTimeout(this.saveTimer);
        try {
            const thumb = this.thumbnail ? this.thumbnail() : null;
            await store.saveProject(this.p, thumb);
            const now = Date.now();
            if (label || now - this.lastSnapshot > 180000) {
                await store.addSnapshot(this.p.id, JSON.stringify(this.p), label || 'Auto');
                await store.pruneSnapshots(this.p.id);
                this.lastSnapshot = now;
            }
            this.emit('dirty', false);
            this.emit('saved', now);
        } catch (e) { console.error(e); toast('Autosave failed: ' + e.message, 'error'); }
    }

    trackOf(c) { return trackById(this.p, c.trackId); }
    mainTrack() { return mainTrack(this.p); }
}
