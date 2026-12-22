/* ============================================================
   Cutline — preview frame sources: one <video> element per visible
   clip (so a transition between two halves of the same file shows
   two different moments), kept in step with the audio clock.
   ============================================================ */

import { FrameServer } from './decoder.js';

const MAX_ELEMENTS = 10;

export class PreviewSources {
    constructor(lib, getProject) {
        this.lib = lib;
        this.getProject = getProject;
        this.els = new Map();   // clipId -> { v, mediaId, frames, last }
        this.segmenter = null;  // set by the cutout module: (L, image) -> mask|null
        this.playing = false;
        this.rate = 1;          // the editor's shuttle speed; elements play only forward, so reverse is drawn by seeking
        this.onFrame = null;
        // paused or scrubbing: the export's own frame-exact decoder, so a still preview IS the exported frame
        // (a <video> seek can land a few frames off; measured 3 frames on a 24 fps export)
        this.exact = typeof VideoDecoder !== 'undefined' ? new FrameServer({ getProbe: async (id) => lib.probes.get(id) || null, getUrl: (id) => lib.url(id), getFps: (id) => (getProject().media[id] && getProject().media[id].fps) || 30 }) : null;
        this.stills = new Map();   // clipId -> { time, image (ImageBitmap), rot, mirror, pending, want }
        this.blends = new Map();   // clipId -> { mediaId, frames: Map(timeKey -> {image, time, rot, mirror}), pending }
    }

    /** Frame blending (D45): the two source frames a blended layer mixes, decoded exactly (as the export does) and
        kept as bitmaps, a few frames ahead while playing. { a, b } (either may still be null) or null without a demux. */
    blendPair(clipId, mediaId, bl) {
        if (!this.exact || !this.lib.probes.get(mediaId)) return null;
        let c = this.blends.get(clipId);
        if (c && c.mediaId !== mediaId) { this.dropBlend(clipId); c = null; }
        if (!c) { c = { mediaId, frames: new Map(), pending: false, want: [] }; this.blends.set(clipId, c); }
        const k = (t) => t.toFixed(6);
        const step = bl.b - bl.a;
        const want = [bl.a];
        if (bl.w > 0) want.push(bl.b);
        if (this.playing && step > 0) want.push(bl.b + step * (this.rate < 0 ? -2 : 1));
        c.want = want;
        // keep the frames in use and the next one; release the rest
        for (const [key, f] of c.frames) if (!want.some((t) => k(t) === key) && c.frames.size > 4) { f.image.close(); c.frames.delete(key); }
        if (!c.pending) {
            const missing = want.filter((t) => t >= 0 && !c.frames.has(k(t))).sort((x, y) => x - y);
            if (missing.length) {
                c.pending = true;
                (async () => {
                    for (const t of missing) {
                        if (!c.want.some((x) => k(x) === k(t))) continue;   // the playhead moved on
                        try {
                            const f = await this.exact.frame(clipId + '#blend', mediaId, t);
                            if (!f) continue;
                            const bmp = await createImageBitmap(f.image);
                            f.image.close();
                            const old = c.frames.get(k(t)); if (old) old.image.close();
                            c.frames.set(k(t), { image: bmp, time: t, rot: f.kind === 'codec' ? f.rot : 0, mirror: f.kind === 'codec' ? f.mirror : false });
                        } catch { c.failed = true; break; }
                    }
                    c.pending = false;
                    this.exact.trim(8000);
                    if (this.blends.get(clipId) === c) this.onFrame && this.onFrame();
                })();
            }
        }
        return { a: c.frames.get(k(bl.a)) || null, b: bl.w > 0 ? c.frames.get(k(bl.b)) || null : null };
    }

    dropBlend(clipId) {
        const c = this.blends.get(clipId);
        if (!c) return;
        for (const f of c.frames.values()) f.image.close();
        this.blends.delete(clipId);
    }

    /** The exact frame for a paused clip, or null while it is being decoded (the <video> frame shows meanwhile). */
    exactFrame(clipId, mediaId, t) {
        if (!this.exact || !this.lib.probes.get(mediaId)) return null;   // no demux (WebM): the element is all there is
        let st = this.stills.get(clipId);
        if (!st) { st = { time: NaN, image: null, pending: false, want: t, mediaId }; this.stills.set(clipId, st); }
        st.want = t;
        if (st.image && st.mediaId === mediaId && Math.abs(st.time - t) < 1e-6) return st;
        if (!st.pending) {
            st.pending = true;
            const run = async () => {
                const at = st.want, mid = mediaId;
                try {
                    const f = await this.exact.frame(clipId, mid, at);
                    if (f) {
                        const bmp = await createImageBitmap(f.image);
                        f.image.close();
                        if (st.image) st.image.close();
                        Object.assign(st, { image: bmp, time: at, mediaId: mid, rot: f.kind === 'codec' ? f.rot : 0, mirror: f.kind === 'codec' ? f.mirror : false });
                    }
                } catch { st.failed = true; }
                if (!st.failed && Math.abs(st.want - at) > 1e-6 && !this.playing) return run();   // the playhead moved on: newest only
                st.pending = false;
                this.exact.trim(8000);
                this.onFrame && this.onFrame();
            };
            run();
        }
        return st.image && st.mediaId === mediaId && Math.abs(st.time - t) < 1e-6 ? st : null;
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
        this.dropBlend(clipId);
        const st = this.stills.get(clipId);
        if (st && !st.pending) { if (st.image) st.image.close(); this.stills.delete(clipId); }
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
            const rate = (c?.speed?.value ?? 1) * this.rate;
            const smooth = playing && this.rate > 0 && c && c.kind === 'video' && !c.reverse && !c.freeze && (!c.speed || c.speed.mode !== 'curve') && rate >= 0.0625 && rate <= 16;
            if (smooth) {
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

    /** Give back every hardware decoder (before an export); everything is recreated on the next frame. */
    releaseAll() {
        for (const id of [...this.els.keys()]) this.drop(id);
        for (const [id, st] of [...this.stills]) if (!st.pending) { if (st.image) st.image.close(); this.stills.delete(id); }
        for (const id of [...this.blends.keys()]) this.dropBlend(id);
        if (this.exact) this.exact.close();
    }

    /* ---------- compositor interface ---------- */

    frame(L, second = false) {
        const s = L.source;
        if (!s) return null;
        if (s.kind === 'video') {
            const id = L.clipId === '__bg' ? '__bg' : L.clipId;
            if (s.blend) {
                const pair = this.blendPair(id, s.mediaId, s.blend);
                if (pair && pair.a) {
                    const f = second ? pair.b : pair.a;
                    if (!f) return null;
                    return { key: (second ? 'bb:' : 'ba:') + id, image: f.image, w: f.image.width, h: f.image.height, stamp: 'blend:' + f.time, rot: f.rot, mirror: f.mirror, blendA: !second };
                }
                if (second) return null;
                if (pair) {
                    // decoding: the <video> element's frame meanwhile (onFrame redraws when the pair lands)
                    const e = this.element(id, s.mediaId);
                    if (!e) return null;
                    if (!this.playing && Math.abs(e.v.currentTime - (s.time + e.half)) > 0.02) this.seek(e, s.time);
                    return e.v.readyState >= 2 ? { key: 'v:' + L.clipId, image: e.v, w: e.v.videoWidth, h: e.v.videoHeight, stamp: e.frames + ':' + e.v.currentTime } : null;
                }
            }
            if (second) return null;
            if (!this.playing) {
                const st = this.exactFrame(id, s.mediaId, s.time);
                if (st) return { key: 'x:' + id, image: st.image, w: st.image.width, h: st.image.height, stamp: 'exact:' + st.time, rot: st.rot, mirror: st.mirror };
            }
            const e = this.element(id, s.mediaId);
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

    /** A still image by media id (image-filled titles and shapes). */
    image(id) { return this.lib.images.get(id) || null; }

    /** The <video> currently showing a clip (for live segmentation). */
    videoFor(clipId) { const e = this.els.get(clipId); return e ? e.v : null; }
}
