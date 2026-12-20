/* ============================================================
   Cutline — preview frame sources: one <video> element per visible
   clip (so a transition between two halves of the same file shows
   two different moments), kept in step with the audio clock.
   ============================================================ */

const MAX_ELEMENTS = 10;

export class PreviewSources {
    constructor(lib, getProject) {
        this.lib = lib;
        this.getProject = getProject;
        this.els = new Map();   // clipId -> { v, mediaId, frames, last }
        this.segmenter = null;  // set by the cutout module: (L, image) -> mask|null
        this.playing = false;
        this.onFrame = null;
    }

    element(clipId, mediaId) {
        let e = this.els.get(clipId);
        if (e && e.mediaId !== mediaId) { this.drop(clipId); e = null; }
        if (e) { e.last = performance.now(); return e; }
        const url = this.lib.url(mediaId);
        if (!url) return null;
        const v = document.createElement('video');
        v.muted = true; v.playsInline = true; v.preload = 'auto'; v.disableRemotePlayback = true;
        v.src = url;
        // seeks aim at the middle of a source frame: a seek to its exact start can show the frame
        // before it, so a paused preview would disagree with the export (which decodes exactly)
        const mf = this.getProject().media[mediaId]?.fps;
        e = { v, mediaId, frames: 0, last: performance.now(), seeking: false, want: 0, half: 0.5 / (mf > 0 ? mf : 30) };
        const tick = () => { e.frames++; this.onFrame && this.onFrame(); if (v.requestVideoFrameCallback && e.alive) v.requestVideoFrameCallback(tick); };
        e.alive = true;
        if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(tick);
        v.addEventListener('seeked', () => { e.seeking = false; e.frames++; this.onFrame && this.onFrame(); });
        v.addEventListener('loadeddata', () => { e.frames++; this.onFrame && this.onFrame(); });
        this.els.set(clipId, e);
        if (this.els.size > MAX_ELEMENTS) {
            const oldest = [...this.els.entries()].sort((a, b) => a[1].last - b[1].last)[0];
            if (oldest && oldest[0] !== clipId) this.drop(oldest[0]);
        }
        return e;
    }

    drop(clipId) {
        const e = this.els.get(clipId);
        if (!e) return;
        e.alive = false;
        e.v.pause(); e.v.removeAttribute('src'); e.v.load();
        this.els.delete(clipId);
    }

    seek(e, t) {
        const v = e.v;
        const at = t + e.half;
        e.want = at;
        if (v.readyState < 1) return;
        if (e.seeking) return;
        if (Math.abs(v.currentTime - at) > 0.01) { e.seeking = true; v.currentTime = at; }
    }

    /** Keep elements aligned with the plan. */
    sync(plan, playing, fps) {
        const p = this.getProject();
        const seen = new Set();
        const visit = (L) => {
            if (!L || !L.source || L.source.kind !== 'video') return;
            const c = p.clips.find((x) => x.id === L.clipId);
            const e = this.element(L.clipId, L.source.mediaId);
            if (!e) return;
            seen.add(L.clipId);
            const v = e.v;
            const t = L.source.time;
            const smooth = playing && c && c.kind === 'video' && !c.reverse && !c.freeze && (!c.speed || c.speed.mode !== 'curve') && (c.speed?.value ?? 1) >= 0.0625 && (c.speed?.value ?? 1) <= 16;
            if (smooth) {
                const rate = c.speed?.value ?? 1;
                if (Math.abs(v.playbackRate - rate) > 1e-3) v.playbackRate = rate;
                if (v.paused && v.readyState >= 2) v.play().catch(() => {});
                if (Math.abs(v.currentTime - t) > 0.25 && !e.seeking) { e.seeking = true; v.currentTime = t; }
            } else {
                if (!v.paused) v.pause();
                if (Math.abs(v.currentTime - (t + e.half)) > 0.5 / (fps || 30)) this.seek(e, t);
            }
        };
        for (const op of plan.ops) {
            if (op.op === 'layer') visit(op.layer);
            if (op.op === 'transition') { visit(op.a); visit(op.b); }
        }
        if (plan.background && plan.background.layer) { /* reuses the main clip's element */ }
        for (const [id, e] of this.els) {
            if (!seen.has(id) && !e.v.paused) e.v.pause();
            if (!seen.has(id) && performance.now() - e.last > 8000) this.drop(id);
        }
    }

    /** Pre-roll clips that start in the next second so cuts do not flash. */
    preroll(T) {
        const p = this.getProject();
        for (const c of p.clips) {
            if (c.kind !== 'video' || c.start < T || c.start > T + 1.2) continue;
            const e = this.element(c.id, c.mediaId);
            if (e && e.v.paused && Math.abs(e.v.currentTime - c.in) > 0.05 && !e.seeking) this.seek(e, c.reverse ? c.out : c.in);
        }
    }

    pauseAll() { for (const e of this.els.values()) if (!e.v.paused) e.v.pause(); }

    /* ---------- compositor interface ---------- */

    frame(L) {
        const s = L.source;
        if (!s) return null;
        if (s.kind === 'video') {
            const e = this.element(L.clipId === '__bg' ? '__bg' : L.clipId, s.mediaId);
            if (!e) return null;
            if (!this.playing && Math.abs(e.v.currentTime - (s.time + e.half)) > 0.02) this.seek(e, s.time);
            if (e.v.readyState < 2) {
                const strip = this.lib.stripAt(s.mediaId, s.time);
                return strip ? { key: 'strip:' + s.mediaId, image: strip, w: strip.width, h: strip.height, stamp: s.time.toFixed(1) } : null;
            }
            return { key: 'v:' + L.clipId, image: e.v, w: e.v.videoWidth, h: e.v.videoHeight, stamp: e.frames + ':' + e.v.currentTime };
        }
        if (s.kind === 'image') {
            const b = this.lib.images.get(s.mediaId);
            return b ? { key: 'i:' + s.mediaId, image: b, w: b.width, h: b.height, stamp: 1 } : null;
        }
        if (s.kind === 'gif') {
            const g = this.lib.gifFrame(s.mediaId, s.time);
            return g ? { key: 'g:' + s.mediaId, image: g.bmp, w: g.bmp.width, h: g.bmp.height, stamp: g.index } : null;
        }
        return null;
    }

    seg(L) { return this.segmenter ? this.segmenter(L, this) : null; }

    lut(id) { return this.lib.luts.get(id) || null; }

    /** The <video> currently showing a clip (for live segmentation). */
    videoFor(clipId) { const e = this.els.get(clipId); return e ? e.v : null; }
}
