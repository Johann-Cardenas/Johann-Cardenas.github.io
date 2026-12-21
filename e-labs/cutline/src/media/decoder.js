/* ============================================================
   Cutline — frame-exact video decoding for export and analysis.

   MP4/MOV: demuxed by hand (Stride Lab's parser, shared) and decoded
   with WebCodecs, so frame N of the export is the frame whose
   presentation time is at or before N/fps — not whatever a <video>
   element happened to show. Anything else (WebM) falls back to
   seeking a <video> element, which is slower and accurate to the
   frame the browser chooses for that time.
   ============================================================ */

import { parseMp4, measuredFps, displaySize } from '../../../stride-lab/src/engine/decode/mp4.js';
import { waitMs } from '../export/pace.js';

export async function probeMp4(blob) {
    try {
        const buf = await blob.arrayBuffer();
        // phones write an edit list into every clip with B-frames (and Photos trims with one): accept the simple forms
        const r = parseMp4(buf, { simpleEdits: true });
        if (!r.ok) return null;
        const d = displaySize(r.track);
        return { buffer: buf, track: r.track, fps: measuredFps(r.track), width: d.width, height: d.height, rotationDeg: r.track.rotationDeg, mirrored: r.track.mirrored };
    } catch { return null; }
}

/** Decoded-but-unused plus submitted frames one lane may hold (see frameAtOnce). */
const MAX_AHEAD = 4;

/** WebCodecs source for one clip lane. */
export class CodecSource {
    static async create(probe) {
        if (typeof VideoDecoder === 'undefined' || !probe) return null;
        const t = probe.track;
        const config = { codec: t.codec, codedWidth: t.width, codedHeight: t.height, description: t.description, optimizeForLatency: false };
        try {
            const s = await VideoDecoder.isConfigSupported(config);
            if (!s.supported) return null;
        } catch { return null; }
        return new CodecSource(probe, config);
    }

    constructor(probe, config) {
        this.probe = probe;
        this.config = config;
        const t = probe.track;
        this.bytes = new Uint8Array(probe.buffer);
        // presentation time as a player computes it: the edit's start is time 0 (after any empty lead-in);
        // without an edit, the earliest frame is time 0
        const e = t.edit;
        const zero = e ? e.mediaTime : Math.min(...t.samples.map((s) => s.cts));
        const lead = e ? e.delay : 0;
        this.samples = t.samples.map((s) => ({ ...s, pts: (s.cts - zero) / t.timescale + lead, dur: s.duration / t.timescale }));
        this.frameDur = 1 / (probe.fps || 30);
        this.ptsSorted = this.samples.map((x) => x.pts).sort((a, b) => a - b);
        this.queue = [];
        this.next = 0;
        this.waiters = [];
        this.error = null;
        this.rot = probe.rotationDeg || 0;
        this.mirror = !!probe.mirrored;
        this.reset(0);
    }

    makeDecoder() {
        if (this.dec && this.dec.state !== 'closed') try { this.dec.close(); } catch { /* */ }
        this.dec = new VideoDecoder({
            output: (f) => {
                this.lastOut = performance.now();
                const pts = f.timestamp / 1e6;
                this.queue.push({ f, pts });
                this.queue.sort((a, b) => a.pts - b.pts);
                // frames still inside the decoder keep arriving after feeding stops; one already behind the last
                // request can never be shown (requests move forward; a step back restarts at a keyframe), so it is
                // released at once rather than held, keeping the decoder's small output pool free (D38)
                if (this.reqT !== undefined) while (this.queue.length > 1 && this.queue[1].pts <= this.reqT + 1e-6) this.queue.shift().f.close();
                this.wake();
            },
            error: (e) => { this.error = e; this.wake(); }
        });
        this.dec.configure(this.config);
        this.lastOut = performance.now();
    }

    wake() { const w = this.waiters; this.waiters = []; w.forEach((fn) => fn()); }
    /** Until the decoder outputs something, or about `ms` (paced so a hidden tab does not stretch it to seconds). */
    waitOutput(ms = 400) {
        // a waiter left behind by the timeout just resolves a settled promise on the next output
        return Promise.race([new Promise((res) => this.waiters.push(res)), waitMs(ms)]);
    }

    reset(fromIndex) {
        for (const q of this.queue) q.f.close();
        this.queue = [];
        this.makeDecoder();
        this.next = fromIndex;
        this.ended = false;
    }

    keyIndexFor(t) {
        let k = 0;
        for (let i = 0; i < this.samples.length; i++) {
            const s = this.samples[i];
            if (s.sync && s.pts <= t + 1e-6) k = i;
        }
        return k;
    }

    feed(n) {
        if (this.dec.decodeQueueSize === 0) this.lastOut = performance.now();   // the stall clock runs only while work is queued
        for (let k = 0; k < n && this.next < this.samples.length; k++) {
            const s = this.samples[this.next++];
            this.dec.decode(new EncodedVideoChunk({ type: s.sync ? 'key' : 'delta', timestamp: Math.round(s.pts * 1e6), duration: Math.round(s.dur * 1e6), data: this.bytes.subarray(s.offset, s.offset + s.size) }));
        }
    }

    /** The frame shown at time t (seconds). Caller must close() the returned clone.
        A decoder error (driver reset, codec reclaimed by the browser) restarts
        decoding from the keyframe before t, twice at most, before giving up. */
    async frameAt(t) {
        for (let attempt = 0; ; attempt++) {
            try { return await this.frameAtOnce(t); }
            catch (e) {
                if (attempt >= 2) throw e;
                console.warn('decoder error, restarting at', t, e);
                this.error = null;
                this.reset(this.keyIndexFor(t));
            }
        }
    }

    async frameAtOnce(t) {
        if (this.error) throw this.error;
        this.reqT = t;
        // the frame NEAREST to t (ties to the earlier one), as a <video> seek to mid-frame and ffmpeg's fps
        // conversion choose. "The last frame started by t" judders on phone clips: a few ms of timestamp jitter
        // flips a frame between repeated and skipped.
        const eps = this.frameDur * 0.5;
        const pick = () => {
            let best = null;
            for (const q of this.queue) if (!best || Math.abs(q.pts - t) < Math.abs(best.pts - t) - 1e-6) best = q;
            return best;
        };
        // settled once a decoded frame lies more than half a frame past t: nothing later can be nearer
        const known = () => this.queue.some((q) => q.pts > t + eps) || (this.ended && this.queue.length);
        const first = this.queue[0];
        const lastFedPts = this.next > 0 ? this.samples[Math.min(this.next, this.samples.length) - 1].pts : -Infinity;
        const keyT = this.samples[this.keyIndexFor(t)].pts;
        if ((first && t + eps < first.pts) || (!first && this.next > 0 && t + eps < lastFedPts - 2) || (keyT > lastFedPts + 1e-6 && t - lastFedPts > 1.5)) {
            this.reset(this.keyIndexFor(t));
        } else if (!first && this.next === 0) {
            this.reset(this.keyIndexFor(t));
        }
        let guard = 0;
        while (!known()) {
            if (this.error) throw this.error;
            if (this.next < this.samples.length) {
                // never hold more than a few decoded frames: a hardware decoder has an output pool of ~10 frames
                // (measured: 12 held open and it stops, and flush() never returns), and every frame this lane
                // keeps plus the clone it hands out takes a slot
                if (this.queue.length + this.dec.decodeQueueSize < MAX_AHEAD) this.feed(1);
                await this.waitOutput(this.dec.decodeQueueSize ? 60 : 5);
            } else if (!this.ended) {
                // a flush that never resolves (a hardware decoder whose output frames are all held) must not
                // hang the export: give it the same 8 s as any other stall, then restart from the keyframe
                const flushed = await Promise.race([this.dec.flush().then(() => true, () => true), waitMs(8000).then(() => false)]);
                if (!flushed) throw new Error('decoder stalled (flush did not finish in 8 s)');
                this.ended = true;
            } else break;
            // drop frames that are certainly behind
            while (this.queue.length > 1 && this.queue[1].pts <= t + 1e-6) this.queue.shift().f.close();
            if (++guard > 20000) throw new Error('decoder stalled');
            if (this.dec.decodeQueueSize > 0 && performance.now() - this.lastOut > 8000) throw new Error('decoder stalled (no output for 8 s)');
        }
        const q = pick() || this.queue[0];
        if (!q) return null;
        while (this.queue.length > 1 && this.queue[0] !== q) this.queue.shift().f.close();
        // which source frame this is (the timestamp it was fed with), for FrameServer's misread/held accounting
        this.shownPts = q.pts;
        return q.f.clone();
    }

    /** The frame the file has nearest to t (ties to the earlier), by its sample table: what frameAt must return. */
    nearestPts(t) {
        const a = this.ptsSorted;
        let lo = 0, hi = a.length - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (a[mid] <= t) lo = mid; else hi = mid - 1; }
        if (lo + 1 < a.length && a[lo + 1] - t < t - a[lo] - 1e-6) lo++;
        return a[lo];
    }

    close() {
        for (const q of this.queue) q.f.close();
        this.queue = [];
        if (this.dec && this.dec.state !== 'closed') try { this.dec.close(); } catch { /* */ }
    }
}

/** Seek-based fallback: exact to whatever frame the browser shows at t. */
export class ElementSource {
    constructor(url, fps = 30) {
        this.half = 0.5 / (fps > 0 ? fps : 30);
        const v = document.createElement('video');
        v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
        v.src = url;
        this.v = v;
        this.ready = new Promise((res, rej) => { v.addEventListener('loadeddata', res, { once: true }); v.addEventListener('error', () => rej(new Error('video failed to load')), { once: true }); });
        this.rot = 0; this.mirror = false;
    }
    async frameAt(t) {
        await this.ready;
        const v = this.v;
        // aim at the middle of the frame: a seek to its exact start can land on the frame before
        const target = Math.min(Math.max(0, t + this.half), Math.max(0, v.duration - this.half));
        if (Math.abs(v.currentTime - target) > 1e-4 || v.readyState < 2) {
            // A seek that has not landed shows the PREVIOUS frame. Taking the picture anyway (the old 3 s timeout)
            // repeated frames on heavy clips (4K HEVC from a phone): wait for the seek, retry it, and if it still
            // does not land, stop with an error rather than put a repeated frame in the video.
            let landed = false;
            for (let attempt = 0; attempt < 3 && !landed; attempt++) {
                landed = await new Promise((res) => {
                    let fin = false;
                    const done = (ok) => { if (fin) return; fin = true; v.removeEventListener('seeked', onSeeked); res(ok); };
                    const onSeeked = () => done(true);
                    v.addEventListener('seeked', onSeeked);
                    v.currentTime = target;
                    waitMs(attempt === 0 ? 5000 : 15000).then(() => done(false));
                });
                if (landed && v.readyState < 2) {
                    landed = await new Promise((res) => { const ok = () => res(true); v.addEventListener('loadeddata', ok, { once: true }); v.addEventListener('canplay', ok, { once: true }); waitMs(5000).then(() => res(v.readyState >= 2)); });
                }
                if (!landed) this.retries = (this.retries || 0) + 1;
            }
            if (!landed) throw new Error(`the browser's player could not show the frame at ${t.toFixed(3)} s`);
            if (v.requestVideoFrameCallback) await new Promise((res) => { v.requestVideoFrameCallback(() => res()); waitMs(120).then(res); });
        }
        this.shownTime = v.currentTime;
        return createImageBitmap(v);
    }
    close() { this.v.removeAttribute('src'); this.v.load(); }
}

/**
 * Per-clip decoder lanes for an export or analysis run.
 * getProbe(mediaId) -> probe|null ; getUrl(mediaId) -> object URL
 */
export class FrameServer {
    constructor({ getProbe, getUrl, getFps }) {
        this.getProbe = getProbe;
        this.getUrl = getUrl;
        this.getFps = getFps || (() => 30);
        this.lanes = new Map();
        // what the export actually read: frames from the exact decoder, from the browser's player, files that had
        // to fall back, and source frames repeated where the timeline had moved on by a whole source frame
        this.stats = { codec: 0, element: 0, fallbacks: [], repeated: 0, repeatedIn: [], repeatedAt: [], held: 0, heldIn: [], heldAt: [], files: {} };
    }
    async lane(key, mediaId) {
        let l = this.lanes.get(key);
        if (l) return l;
        const probe = await this.getProbe(mediaId);
        let src = probe ? await CodecSource.create(probe) : null;
        if (!src) { src = new ElementSource(this.getUrl(mediaId), (probe && probe.fps) || this.getFps(mediaId)); this.noteFallback(mediaId, probe ? 'decoder refused the file' : 'not an MP4/MOV the exact decoder reads'); }
        l = { src, mediaId, used: 0, fps: (probe && probe.fps) || this.getFps(mediaId) || 30, lastT: null, lastId: null };
        if (src instanceof CodecSource && !this.stats.files[mediaId]) this.stats.files[mediaId] = describeSource(src);
        this.lanes.set(key, l);
        return l;
    }
    async frame(key, mediaId, t) {
        const l = await this.lane(key, mediaId);
        l.used = performance.now();
        let image;
        try { image = await l.src.frameAt(t); }
        catch (e) {
            if (!(l.src instanceof CodecSource)) throw e;
            // WebCodecs gave up on this file: the browser's own player decodes it instead
            console.warn('WebCodecs failed, falling back to the video element', e);
            this.noteFallback(mediaId, e.message || 'decoder error');
            l.src.close();
            l.src = new ElementSource(this.getUrl(mediaId), l.src.probe.fps || this.getFps(mediaId));
            image = await l.src.frameAt(t);
        }
        if (!image) return null;
        const codec = l.src instanceof CodecSource;
        this.stats[codec ? 'codec' : 'element']++;
        // Two different things look alike in a file: a frame the DECODER got wrong (Cutline's fault), and a frame
        // held because the CLIP has no newer one there (an iPhone in low light with Auto FPS records 24 fps or less;
        // a 30 fps export shows such frames twice, as the original does). The exact decoder checks against the
        // file's own sample table; the player can only be checked against the previous frame.
        // the player is aimed at mid-frame, so floor (not round: x.5 flips either way) names the frame it shows
        const id = codec ? l.src.shownPts : Math.floor((l.src.shownTime ?? t) * l.fps + 1e-6);
        const advanced = l.lastT !== null && t - l.lastT >= 0.9 / l.fps && t - l.lastT < 2 / l.fps;
        const note = (kind) => {
            this.stats[kind]++;
            const at = kind === 'repeated' ? 'repeatedAt' : 'heldAt';
            if (this.stats[at].length < 12) {
                const want = codec ? l.src.nearestPts(t) : null;
                // got/want in ms: a constant offset means the decoder relabels frames; ~one frame means a real misread
                this.stats[at].push({ mediaId, t: +t.toFixed(4), id: +(+id).toFixed(6), want: want === null ? null : +want.toFixed(6), offMs: want === null ? null : +((id - want) * 1000).toFixed(3) });
            }
            const inn = kind === 'repeated' ? 'repeatedIn' : 'heldIn';
            if (!this.stats[inn].includes(mediaId)) this.stats[inn].push(mediaId);
        };
        if (codec && Math.abs(id - l.src.nearestPts(t)) > 1e-6) note('repeated');
        else if (advanced && id === l.lastId) note(codec ? 'held' : 'repeated');
        l.lastT = t; l.lastId = id;
        return { image, rot: l.src.rot, mirror: l.src.mirror, kind: codec ? 'codec' : 'element' };
    }
    noteFallback(mediaId, why) { if (!this.stats.fallbacks.some((f) => f.mediaId === mediaId)) this.stats.fallbacks.push({ mediaId, why }); }
    /** Close lanes not used in the last `ms` milliseconds. */
    trim(ms = 4000) {
        const now = performance.now();
        for (const [k, l] of this.lanes) if (now - l.used > ms) { l.src.close(); this.lanes.delete(k); }
    }
    close() { for (const l of this.lanes.values()) l.src.close(); this.lanes.clear(); }
}

/** What a bug report needs to know about a clip the exact decoder read: its timing table, not its pixels. */
function describeSource(src) {
    const t = src.probe.track, steps = new Map();
    for (const x of t.samples) steps.set(x.duration, (steps.get(x.duration) || 0) + 1);
    return {
        codec: src.config.codec, size: `${t.width}x${t.height}`, fps: +(src.probe.fps || 0).toFixed(3), timescale: t.timescale, frames: t.samples.length,
        keyframes: t.samples.filter((x) => x.sync).length, edit: t.edit || null, firstPts: +src.ptsSorted[0].toFixed(6),
        // sample durations in track units and how often each occurs (phones jitter; ffmpeg does not)
        durations: [...steps].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([d, n]) => `${d}x${n}`).join(' ')
    };
}

/** Sample frames for analysis (shots, stabilization, tracking, thumbnails). */
export async function* sampleFrames({ probe, url, duration, fps = 5, width = 160, from = 0, to = Infinity, signal }) {
    let src = probe ? await CodecSource.create(probe) : null;
    if (!src) src = new ElementSource(url, probe && probe.fps);
    const end = Math.min(duration, to);
    const dims = probe ? [probe.width, probe.height] : null;
    let canvas = null, ctx = null;
    try {
        for (let t = from; t < end - 1e-6; t += 1 / fps) {
            if (signal && signal.aborted) return;
            const img = await src.frameAt(t);
            if (!img) continue;
            const iw = img.displayWidth || img.width, ih = img.displayHeight || img.height;
            const rot = src.rot || 0;
            const dw = rot % 180 ? ih : iw, dh = rot % 180 ? iw : ih;
            const w = width, h = Math.max(2, Math.round((width * (dims ? dims[1] / dims[0] : dh / dw))));
            if (!canvas) { canvas = new OffscreenCanvas(w, h); ctx = canvas.getContext('2d', { willReadFrequently: true }); }
            ctx.save();
            ctx.clearRect(0, 0, w, h);
            if (rot === 90) { ctx.translate(w, 0); ctx.rotate(Math.PI / 2); ctx.drawImage(img, 0, 0, h, w); }
            else if (rot === 180) { ctx.translate(w, h); ctx.rotate(Math.PI); ctx.drawImage(img, 0, 0, w, h); }
            else if (rot === 270) { ctx.translate(0, h); ctx.rotate(-Math.PI / 2); ctx.drawImage(img, 0, 0, h, w); }
            else ctx.drawImage(img, 0, 0, w, h);
            ctx.restore();
            img.close && img.close();
            yield { t, w, h, rgba: ctx.getImageData(0, 0, w, h).data };
        }
    } finally { src.close(); }
}
