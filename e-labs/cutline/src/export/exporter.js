/* ============================================================
   Cutline — export. Renders every frame through the same frame plan
   and compositor as the preview, at the output size, from frame-exact
   decoded sources; encodes with WebCodecs and muxes MP4 here.
   Falls back to real-time MediaRecorder capture where WebCodecs
   encoding is missing.
   ============================================================ */

import { Compositor } from '../render/compositor.js';
import { prepareFonts } from '../render/raster.js';
import { usedFonts } from '../engine/textlayout.js';
import { planFrame, planSources, captionPagesFor } from '../engine/frameplan.js';
import { projectDuration, ASPECTS } from '../engine/project.js';
import { timelineBeats } from '../engine/timeline.js';
import { muxMP4, aacConfig } from '../engine/mp4mux.js';
import { outputSize, avcCodecFor, hevcCodecFor, recommendedBitrate } from '../engine/platform.js';
import { encodeGIF, encodeWAV, zipStore } from '../engine/formats.js';
import { FrameServer } from '../media/decoder.js';
import { deepClone } from '../engine/util.js';
import { yieldNow, until } from './pace.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Change a project's canvas for a different aspect (multi-format export). */
export function withAspect(p, aspect) {
    const q = deepClone(p);
    if (aspect && ASPECTS[aspect]) { const [w, h] = ASPECTS[aspect]; q.canvas.aspect = aspect; q.canvas.width = w; q.canvas.height = h; }
    return q;
}

export function capabilities() {
    return {
        webcodecs: typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined',
        audioEncoder: typeof AudioEncoder !== 'undefined',
        mediaRecorder: typeof MediaRecorder !== 'undefined',
        offscreen: typeof OffscreenCanvas !== 'undefined'
    };
}

/**
 * Choose an encoder configuration. Rate control is CONSTANT bitrate by
 * default: in variable mode hardware H.264 encoders (Media Foundation on
 * Windows in particular) undershoot the target by 3-4x and starve
 * detailed or moving footage, which is what reads as "pixelated". CBR
 * spends the bitrate the user chose on every second of the video.
 * `force` (tests, advanced) pins hardwareAcceleration / bitrateMode.
 */
export async function pickVideoConfig(W, H, fps, bitrate, codecPref, force = {}) {
    const cands = [];
    if (codecPref === 'hevc') cands.push({ codec: hevcCodecFor(W, H, fps, bitrate), kind: 'hevc', hevc: { format: 'hevc' } });
    cands.push({ codec: avcCodecFor(W, H, fps, bitrate), kind: 'avc', avc: { format: 'avc' } });
    cands.push({ codec: 'avc1.640034', kind: 'avc', avc: { format: 'avc' } });
    cands.push({ codec: 'avc1.4d0034', kind: 'avc', avc: { format: 'avc' } });
    const hws = force.hardwareAcceleration ? [force.hardwareAcceleration] : ['prefer-hardware', 'no-preference', 'prefer-software'];
    const modes = force.bitrateMode ? [force.bitrateMode] : ['constant', 'variable'];
    for (const c of cands) {
        for (const mode of modes) {
            for (const hw of hws) {
                const cfg = { codec: c.codec, width: W, height: H, framerate: fps, hardwareAcceleration: hw, latencyMode: 'quality', bitrateMode: mode };
                if (mode !== 'quantizer') cfg.bitrate = bitrate;
                if (c.avc) cfg.avc = c.avc;
                if (c.hevc) cfg.hevc = c.hevc;
                try { const s = await VideoEncoder.isConfigSupported(cfg); if (s.supported) return { cfg, kind: c.kind }; } catch { /* next */ }
            }
        }
    }
    return null;
}

async function pickAudioConfig() {
    if (typeof AudioEncoder === 'undefined') return null;
    for (const c of [{ codec: 'mp4a.40.2', kind: 'aac' }, { codec: 'opus', kind: 'opus' }]) {
        const cfg = { codec: c.codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 };
        try { const s = await AudioEncoder.isConfigSupported(cfg); if (s.supported) return { cfg, kind: c.kind }; } catch { /* */ }
    }
    return null;
}

async function encodeAudio(channels, sr, conf) {
    const chunks = [];
    let description = null;
    const enc = new AudioEncoder({
        output: (chunk, meta) => {
            const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
            chunks.push({ data, pts: chunk.timestamp, duration: chunk.duration || Math.round(1024 / sr * 1e6), key: true });
            if (meta && meta.decoderConfig && meta.decoderConfig.description && !description) description = new Uint8Array(meta.decoderConfig.description);
        },
        error: (e) => { throw e; }
    });
    enc.configure(conf.cfg);
    const n = channels[0].length, block = 4800;
    for (let i = 0; i < n; i += block) {
        const len = Math.min(block, n - i);
        const buf = new Float32Array(len * 2);
        buf.set(channels[0].subarray(i, i + len), 0);
        buf.set(channels[1].subarray(i, i + len), len);
        const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: len, numberOfChannels: 2, timestamp: Math.round((i / sr) * 1e6), data: buf });
        enc.encode(ad); ad.close();
        if (enc.encodeQueueSize > 20) await until(() => enc.encodeQueueSize <= 8);
    }
    await enc.flush();
    enc.close();
    return { codec: conf.kind, sampleRate: sr, channels: 2, description: description || (conf.kind === 'aac' ? aacConfig(sr, 2) : null), bitrate: 192000, samples: chunks };
}

/**
 * Shared frame loop. render(T) draws frame T into comp.canvas.
 * env: { project, lib, cutout (optional: async (L, image) -> mask) }
 */
class FrameRenderer {
    constructor(p, lib, { W, H, fps, transparent, cutout, mix }) {
        this.p = p; this.lib = lib; this.W = W; this.H = H; this.fps = fps;
        this.canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
        this.comp = new Compositor(this.canvas, { preserveDrawingBuffer: true });
        this.server = new FrameServer({ getProbe: async (id) => lib.probes.get(id) || null, getUrl: (id) => lib.url(id), getFps: (id) => (p.media[id] && p.media[id].fps) || 30 });
        this.beats = timelineBeats(p).beats;
        this.pages = captionPagesFor(p);
        this.duration = projectDuration(p);
        this.transparent = transparent;
        this.cutout = cutout;
        this.mix = mix;
        // every font the titles use is loaded before the first frame is drawn: no frame in a fallback font (D46)
        this.fontsReady = prepareFonts(usedFonts(p)).then((m) => { this.fontsMissing = m; }, () => { this.fontsMissing = []; });
    }
    env(T, band) {
        const e = this.mix && this.mix.env && this.mix.env[band || 'level'];
        if (!e) return 0;
        const i = Math.round(T * 60);
        return i >= 0 && i < e.length ? e[i] : 0;
    }
    async render(T) {
        if (this.fontsReady) { await this.fontsReady; this.fontsReady = null; }
        const plan = planFrame(this.p, T, { W: this.W, H: this.H, beats: this.beats, env: (t, b) => this.env(t, b), captionPages: this.pages, duration: this.duration, transparent: this.transparent });
        const frames = new Map(), frames2 = new Map(), masks = new Map(), opened = [];
        const layers = [];
        for (const op of plan.ops) { if (op.op === 'layer') layers.push(op.layer); if (op.op === 'transition') { if (op.a) layers.push(op.a); layers.push(op.b); } }
        for (const L of layers) {
            if (!L.source || L.source.kind !== 'video') continue;
            // frame blending reads the two frames around the source time; the second has its own decoder lane,
            // so each lane still only moves forward (D45)
            const bl = L.source.blend;
            const f = await this.server.frame(L.clipId, L.source.mediaId, bl ? bl.a : L.source.time);
            if (f && bl) {
                f.blendA = true;
                if (bl.w > 0) { const g = await this.server.frame(L.clipId + '#b', L.source.mediaId, bl.b); if (g) { frames2.set(L.clipId, g); opened.push(g.image); } }
            }
            if (f) {
                frames.set(L.clipId, f); opened.push(f.image);
                if (L.segment && this.cutout) { const m = await this.cutout(L, f.image).catch(() => null); if (m) masks.set(L.clipId, { ...m, stamp: T }); }
            }
        }
        for (const L of layers) {
            if (L.segment && this.cutout && L.source && L.source.kind === 'image' && !masks.has(L.clipId)) {
                const b = this.lib.images.get(L.source.mediaId);
                const m = b ? await this.cutout(L, b).catch(() => null) : null;
                if (m) masks.set(L.clipId, { ...m, stamp: 'img' });
            }
        }
        const lib = this.lib;
        const src = {
            frame(L, second = false) {
                const s = L.source;
                if (s.kind === 'video') {
                    const f = (second ? frames2 : frames).get(L.clipId);
                    if (!f) return null;
                    const img = f.image;
                    return { key: (second ? 'x2:' : 'x:') + L.clipId, image: img, w: img.displayWidth || img.width, h: img.displayHeight || img.height, stamp: T + ':' + L.clipId, rot: f.kind === 'codec' ? f.rot : 0, mirror: f.kind === 'codec' ? f.mirror : false, blendA: !!f.blendA };
                }
                if (s.kind === 'image') { const b = lib.images.get(s.mediaId); return b ? { key: 'i:' + s.mediaId, image: b, w: b.width, h: b.height, stamp: 1 } : null; }
                if (s.kind === 'gif') { const g = lib.gifFrame(s.mediaId, s.time); return g ? { key: 'g:' + s.mediaId, image: g.bmp, w: g.bmp.width, h: g.bmp.height, stamp: g.index } : null; }
                return null;
            },
            seg: (L) => masks.get(L.clipId) || null,
            lut: (id) => lib.luts.get(id) || null,
            image: (id) => lib.images.get(id) || null
        };
        // the background blur layer reuses the main clip's frame
        if (plan.background && plan.background.layer) {
            const id = plan.background.layer.clipId;
            if (!frames.has(id) && plan.background.layer.source && plan.background.layer.source.kind === 'video') {
                const f = await this.server.frame(id, plan.background.layer.source.mediaId, plan.background.layer.source.time);
                if (f) { frames.set(id, f); opened.push(f.image); }
            }
        }
        this.comp.render(plan, src, { toScreen: true });
        this.server.trim(3000);
        return () => opened.forEach((im) => im.close && im.close());
    }
    close() { this.server.close(); this.comp.dispose(); }
}

/**
 * Export the project as MP4 (WebCodecs) or WebM/MP4 (MediaRecorder fallback).
 * opts: { aspect, resolution, fps, bitrate (bps|null), codec ('avc'|'hevc'), range:[a,b], mix (from audio engine fullMix), onProgress, signal, cutout, comment }
 */
export async function exportVideo(p0, lib, opts) {
    const p = withAspect(p0, opts.aspect);
    const { width: W, height: H } = outputSize(p.canvas.aspect, opts.resolution || 1080);
    const fps = opts.fps || p.canvas.fps;
    const dur = projectDuration(p);
    const [a, b] = opts.range || [0, dur];
    const bitrate = opts.bitrate || recommendedBitrate(W, H, fps);
    const caps = capabilities();
    if (!caps.webcodecs) return exportRealtime(p, lib, { ...opts, W, H, fps, a, b, bitrate });
    const N = Math.max(1, Math.round((b - a) * fps));
    const t0 = performance.now();
    let vconf = await pickVideoConfig(W, H, fps, bitrate, opts.codec, opts.encoder || {});
    // never slip into real-time recording when the browser HAS an encoder: a recording drops frames whenever
    // the machine is busy, which is exactly a file that does not play smoothly. Say what to change instead.
    if (!vconf && opts.allowRealtime) return exportRealtime(p, lib, { ...opts, W, H, fps, a, b, bitrate });
    if (!vconf) throw new Error(`This browser's video encoder does not accept ${W}x${H} at ${fps} fps and ${(bitrate / 1e6).toFixed(1)} Mbps. Lower the resolution, frame rate or bitrate.`);
    let video;
    try { video = await encodeFrames(p, lib, { ...opts, W, H, fps, a, N, vconf }); }
    catch (e) {
        if (opts.signal && opts.signal.aborted) throw e;
        // a hardware encoder that fails mid-way (driver reset, codec reclaimed): once more in software
        // the safest settings: software encoder, bitrate rate control
        const sw = await pickVideoConfig(W, H, fps, bitrate, opts.codec, { hardwareAcceleration: 'prefer-software' });
        if (!sw || (sw.cfg.hardwareAcceleration === vconf.cfg.hardwareAcceleration && sw.cfg.bitrateMode === vconf.cfg.bitrateMode)) throw e;
        opts.onProgress && opts.onProgress({ stage: 'retrying in software', done: 0, total: N });
        console.warn('export: encoder failed, retrying in software', e);
        vconf = sw;
        video = await encodeFrames(p, lib, { ...opts, W, H, fps, a, N, vconf });
        video.retried = String(e.message || e);
    }
    opts.onProgress && opts.onProgress({ stage: 'audio', done: 0, total: 1 });
    let audio = null;
    if (opts.mix && opts.mix.channels) {
        const aconf = await pickAudioConfig();
        // exactly as long as the video: N frames, not the rounded range
        const s0 = Math.round(a * 48000), s1 = s0 + Math.round((N / fps) * 48000);
        const ch = opts.mix.channels.map((c) => { const out = new Float32Array(s1 - s0); out.set(c.subarray(s0, Math.min(c.length, s1))); return out; });
        if (aconf) audio = await encodeAudio(ch, 48000, aconf);
    }
    opts.onProgress && opts.onProgress({ stage: 'mux', done: 0, total: 1 });
    const bytes = muxMP4({ video: { codec: vconf.kind, width: W, height: H, description: video.description, colorSpace: video.colorSpace, samples: video.samples }, audio, comment: opts.comment || '' });
    return {
        blob: new Blob([bytes], { type: 'video/mp4' }), ext: 'mp4', width: W, height: H, fps, codec: vconf.cfg.codec, audioCodec: audio ? audio.codec : null,
        frames: N, seconds: (performance.now() - t0) / 1000, method: 'WebCodecs', encoder: `${vconf.cfg.hardwareAcceleration}, ${vconf.cfg.bitrateMode}`, retried: !!video.retried,
        bitrate: vconf.cfg.bitrate || null, checked: video.checked, sources: video.sources
    };
}

/**
 * Encode frames drawn by something other than a project (the Year in sport
 * reel): same encoder choice, checks and software retry as exportVideo.
 * opts: { W, H, fps, seconds, renderer: () => { canvas, render(T) -> release, server: { stats }, close }, sound: [L, R] at 48 kHz or null, bitrate, onProgress, signal, comment }
 * With sound, two files come back from ONE encode, so their pictures are identical: { silent, sound }.
 */
export async function exportFrames(opts) {
    const { W, H, fps } = opts, N = Math.round(opts.seconds * fps), bitrate = opts.bitrate || recommendedBitrate(W, H, fps);
    if (!capabilities().webcodecs) throw new Error('This browser cannot encode video (no WebCodecs). Use a current Chrome, Edge, Safari or Firefox.');
    const t0 = performance.now();
    let vconf = await pickVideoConfig(W, H, fps, bitrate, 'avc', opts.encoder || {});
    if (!vconf) throw new Error(`This browser's video encoder does not accept ${W}x${H} at ${fps} fps.`);
    const o = { ...opts, a: 0, N };
    let video;
    try { video = await encodeFrames(null, null, { ...o, vconf }); }
    catch (e) {
        if (opts.signal && opts.signal.aborted) throw e;
        const sw = await pickVideoConfig(W, H, fps, bitrate, 'avc', { hardwareAcceleration: 'prefer-software' });
        if (!sw || (sw.cfg.hardwareAcceleration === vconf.cfg.hardwareAcceleration && sw.cfg.bitrateMode === vconf.cfg.bitrateMode)) throw e;
        console.warn('export: encoder failed, retrying in software', e);
        vconf = sw;
        video = await encodeFrames(null, null, { ...o, vconf });
    }
    let audio = null;
    if (opts.sound) {
        const aconf = await pickAudioConfig();
        if (!aconf) throw new Error('This browser cannot encode audio (AAC or Opus).');
        const n = Math.round((N / fps) * 48000);
        audio = await encodeAudio(opts.sound.map((c) => { const x = new Float32Array(n); x.set(c.subarray(0, n)); return x; }), 48000, aconf);
    }
    const v = { codec: vconf.kind, width: W, height: H, description: video.description, colorSpace: video.colorSpace, samples: video.samples };
    const file = (a) => new Blob([muxMP4({ video: v, audio: a, comment: opts.comment || '' })], { type: 'video/mp4' });
    return { silent: file(null), sound: audio ? file(audio) : null, width: W, height: H, fps, frames: N, audioCodec: audio ? audio.codec : null, codec: vconf.cfg.codec, encoder: `${vconf.cfg.hardwareAcceleration}, ${vconf.cfg.bitrateMode}`, colorSpace: video.colorSpace, bitrate, seconds: (performance.now() - t0) / 1000 };
}

/** Constant-quality QP for H.264/HEVC (0-51, lower is better; ~18 is visually lossless). */
export const QUALITY_QP = 18;

/** No output from the encoder for this long, with frames waiting, means it has stalled. */
const ENCODER_STALL_MS = 8000;

/** Render and encode N frames; verifies the encoder returned every one of them. */
async function encodeFrames(p, lib, o) {
    const { W, H, fps, a, N, vconf } = o;
    const renderer = o.renderer ? o.renderer() : new FrameRenderer(p, lib, { W, H, fps, cutout: o.cutout, mix: o.mix });
    let sources = null;
    const samples = [];
    let description = null, colorSpace = null, encError = null, lastOut = performance.now();
    const enc = new VideoEncoder({
        output: (chunk, meta) => {
            lastOut = performance.now();
            const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
            samples.push({ data, pts: chunk.timestamp, duration: Math.round(1e6 / fps), key: chunk.type === 'key' });
            if (meta && meta.decoderConfig && meta.decoderConfig.description && !description) description = new Uint8Array(meta.decoderConfig.description);
            // what the encoder wrote into the stream (Chrome: hardware full range, software limited range);
            // the container must say the same or Apple players and some transcoders show the wrong levels
            if (meta && meta.decoderConfig && meta.decoderConfig.colorSpace && !colorSpace) { const c = meta.decoderConfig.colorSpace; colorSpace = c.toJSON ? c.toJSON() : { ...c }; }
        },
        error: (e) => { encError = e; }
    });
    enc.configure(vconf.cfg);
    const gop = Math.max(1, Math.round(fps));      // a keyframe every second: clean seeking and trimming on upload
    const t0 = performance.now();
    try {
        for (let n = 0; n < N; n++) {
            if (o.signal && o.signal.aborted) throw new Error('Export cancelled');
            if (encError) throw encError;
            const T = a + n / fps;
            const release = await renderer.render(T);
            const vf = new VideoFrame(renderer.canvas, { timestamp: Math.round((n / fps) * 1e6), duration: Math.round(1e6 / fps) });
            const eo = { keyFrame: n % gop === 0 };
            if (vconf.cfg.bitrateMode === 'quantizer') eo[vconf.kind] = { quantizer: o.quantizer ?? QUALITY_QP };   // constant quality
            enc.encode(vf, eo);
            vf.close();
            release();
            // back-pressure without timers: a hidden tab clamps setTimeout to 1 s or worse
            if (enc.encodeQueueSize > 4) {
                // an encoder that stops returning frames is broken, not slow: fail and let the caller retry elsewhere
                await until(() => enc.encodeQueueSize <= 2 || !!encError || performance.now() - lastOut > ENCODER_STALL_MS, 120000);
                if (enc.encodeQueueSize > 2 && !encError) throw new Error(`The video encoder stopped responding at frame ${n + 1} of ${N}.`);
            }
            if (n % 3 === 0) {
                const el = (performance.now() - t0) / 1000;
                o.onProgress && o.onProgress({ stage: 'video', done: n + 1, total: N, eta: (el / (n + 1)) * (N - n - 1), fpsRate: (n + 1) / el });
                await yieldNow();
            }
        }
        const flushed = await Promise.race([enc.flush().then(() => true), new Promise((r) => { const iv = setInterval(() => { if (performance.now() - lastOut > ENCODER_STALL_MS * 2) { clearInterval(iv); r(false); } }, 500); })]);
        if (encError) throw encError;
        if (!flushed) throw new Error('The video encoder did not finish (flush timed out).');
    } finally {
        if (enc.state !== 'closed') try { enc.close(); } catch { /* */ }
        sources = { ...renderer.server.stats, fontsMissing: renderer.fontsMissing || [] }; renderer.close();
    }
    // every frame in, every frame out, each at its own time
    const pts = new Set(samples.map((s) => s.pts));
    if (samples.length !== N || pts.size !== N) throw new Error(`The encoder returned ${samples.length} of ${N} frames (${pts.size} distinct times).`);
    if (!description && vconf.kind !== 'vp9') throw new Error('The encoder gave no decoder configuration.');
    if (!samples[0].key) throw new Error('The first encoded frame is not a keyframe.');
    return { samples, description, colorSpace, checked: true, sources };
}

/** Real-time fallback: draw frames on a timer into a captured canvas. */
async function exportRealtime(p, lib, o) {
    if (!capabilities().mediaRecorder) throw new Error('This browser can neither encode video (WebCodecs) nor record a canvas (MediaRecorder).');
    const canvas = document.createElement('canvas');
    canvas.width = o.W; canvas.height = o.H;
    const renderer = new FrameRenderer(p, lib, { W: o.W, H: o.H, fps: o.fps, cutout: o.cutout, mix: o.mix });
    // the renderer draws into its own canvas; copy each frame into the captured one
    const ctx2 = canvas.getContext('2d');
    const stream = canvas.captureStream(o.fps);
    let actx = null;
    if (o.mix && o.mix.channels) {
        actx = new AudioContext({ sampleRate: 48000 });
        const buf = actx.createBuffer(2, o.mix.channels[0].length, 48000);
        buf.copyToChannel(o.mix.channels[0], 0); buf.copyToChannel(o.mix.channels[1], 1);
        const dest = actx.createMediaStreamDestination();
        const s = actx.createBufferSource(); s.buffer = buf; s.connect(dest);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
        o._audioStart = () => s.start(0, o.a);
    }
    const mime = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: o.bitrate });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((r) => { rec.onstop = r; });
    rec.start(500);
    o._audioStart && o._audioStart();
    const start = performance.now();
    let n = 0;
    const N = Math.round((o.b - o.a) * o.fps);
    while (n < N) {
        if (o.signal && o.signal.aborted) break;
        const want = Math.floor(((performance.now() - start) / 1000) * o.fps);
        if (want < n) { await sleep(2); continue; }
        n = want;
        const release = await renderer.render(o.a + n / o.fps);
        ctx2.drawImage(renderer.canvas, 0, 0);
        release();
        o.onProgress && o.onProgress({ stage: 'video', done: n, total: N, realtime: true });
        n++;
        await sleep(0);
    }
    rec.stop();
    await done;
    renderer.close();
    if (actx) actx.close();
    const type = rec.mimeType || 'video/webm';
    return { blob: new Blob(chunks, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm', width: o.W, height: o.H, fps: o.fps, codec: type, method: 'MediaRecorder (real time)' };
}

/** Animated GIF. */
export async function exportGIF(p0, lib, { aspect, width = 360, fps = 12, range, onProgress, signal, mix, cutout } = {}) {
    const p = withAspect(p0, aspect);
    const H = Math.round((width * p.canvas.height) / p.canvas.width / 2) * 2;
    const r = new FrameRenderer(p, lib, { W: width, H, fps, mix, cutout });
    const [a, b] = range || [0, projectDuration(p)];
    const N = Math.max(1, Math.round((b - a) * fps));
    const frames = [];
    try {
        for (let n = 0; n < N; n++) {
            if (signal && signal.aborted) throw new Error('Export cancelled');
            const rel = await r.render(a + n / fps);
            frames.push({ rgba: r.comp.readPixels(), delay: 1 / fps });
            rel();
            onProgress && onProgress({ stage: 'frames', done: n + 1, total: N });
            if (n % 4 === 0) await yieldNow();
        }
    } finally { r.close(); }
    onProgress && onProgress({ stage: 'encode', done: 0, total: 1 });
    await sleep(0);
    const bytes = encodeGIF(frames, width, H, { dither: true });
    return { blob: new Blob([bytes], { type: 'image/gif' }), ext: 'gif', width, height: H, fps, frames: N, method: 'GIF89a' };
}

/** PNG sequence in a ZIP; transparent=true drops the background (overlays). */
export async function exportPNGSequence(p0, lib, { aspect, resolution = 1080, fps, transparent = true, range, onProgress, signal, mix, cutout } = {}) {
    const p = withAspect(p0, aspect);
    const { width: W, height: H } = outputSize(p.canvas.aspect, resolution);
    fps = fps || p.canvas.fps;
    const r = new FrameRenderer(p, lib, { W, H, fps, transparent, mix, cutout });
    const [a, b] = range || [0, projectDuration(p)];
    const N = Math.max(1, Math.round((b - a) * fps));
    const files = [];
    try {
        for (let n = 0; n < N; n++) {
            if (signal && signal.aborted) throw new Error('Export cancelled');
            const rel = await r.render(a + n / fps);
            const px = r.comp.readPixels(true);
            const c = new OffscreenCanvas(W, H);
            c.getContext('2d').putImageData(new ImageData(px, W, H), 0, 0);
            const blob = await c.convertToBlob({ type: 'image/png' });
            files.push({ name: `frame_${String(n).padStart(5, '0')}.png`, data: new Uint8Array(await blob.arrayBuffer()) });
            rel();
            onProgress && onProgress({ stage: 'frames', done: n + 1, total: N });
        }
    } finally { r.close(); }
    return { blob: new Blob([zipStore(files)], { type: 'application/zip' }), ext: 'zip', width: W, height: H, fps, frames: N, method: transparent ? 'PNG sequence (alpha)' : 'PNG sequence' };
}

/** One still frame as PNG (extract frame). */
export async function exportStill(p0, lib, T, { aspect, resolution = 1080, cutout, mix } = {}) {
    const p = withAspect(p0, aspect);
    const { width: W, height: H } = outputSize(p.canvas.aspect, resolution);
    const r = new FrameRenderer(p, lib, { W, H, fps: p.canvas.fps, cutout, mix });
    try {
        const rel = await r.render(T);
        const px = r.comp.readPixels(true);
        rel();
        const c = new OffscreenCanvas(W, H);
        c.getContext('2d').putImageData(new ImageData(px, W, H), 0, 0);
        return { blob: await c.convertToBlob({ type: 'image/png' }), ext: 'png', width: W, height: H };
    } finally { r.close(); }
}

export async function exportAudio(mix, { format = 'wav', range, onProgress, signal } = {}) {
    let ch = mix.channels;
    if (range) { const s0 = Math.round(range[0] * 48000), s1 = Math.round(range[1] * 48000); ch = ch.map((c) => c.slice(s0, s1)); }
    if (format === 'mp3') {
        const { encodeMP3 } = await import('./mp3.js');
        return { blob: await encodeMP3(ch, 48000, { kbps: 192, onProgress, signal }), ext: 'mp3', method: 'LAME 192 kbps' };
    }
    if (format === 'm4a') {
        const conf = await pickAudioConfig();
        if (conf) {
            const audio = await encodeAudio(ch, 48000, conf);
            return { blob: new Blob([muxMP4({ audio })], { type: 'audio/mp4' }), ext: 'm4a', method: conf.kind.toUpperCase() };
        }
    }
    return { blob: new Blob([encodeWAV(ch, 48000)], { type: 'audio/wav' }), ext: 'wav', method: 'PCM 16-bit' };
}
