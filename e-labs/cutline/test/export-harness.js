/* Cutline — export harness (browser). Open test/export-harness.html.

   The Node suite cannot see pixels or a real encoder, so this page runs
   the REAL export (exportVideo: frame plan → compositor → VideoEncoder →
   muxMP4) on generated footage whose every frame carries its own number
   as a barcode, decodes the MP4 it wrote with an independent sequential
   decoder, and checks, per case:

   - frames: the file holds exactly round(duration × fps) frames and its
     track duration matches (nothing truncated, nothing padded);
   - timing: each output frame shows the source frame the timeline asks
     for (no duplicate, skipped or late frame: "smooth frame by frame");
   - fidelity: PSNR of each frame against an ideal reference (the same
     pattern drawn straight at the output size) and the fine-detail
     region's error, which is where aliasing/pixelation shows;
   - preview = export: the preview compositor's frame (what the editor
     shows) against the exported frame.

   Results go to the page and to window.__exportReport. */

import { MediaLibrary } from '../src/media/library.js';
import { createProject, createClip, mainTrack, projectDuration } from '../src/engine/project.js';
import { insertOnMain, retimeSnapped, relayout, placeClip } from '../src/engine/timeline.js';
import { applyTextStyle } from '../src/engine/templates.js';
import { exportVideo } from '../src/export/exporter.js';
import { muxMP4 } from '../src/engine/mp4mux.js';
import { parseMp4 } from '../../stride-lab/src/engine/decode/mp4.js';
import { yieldNow } from '../src/export/pace.js';
import { PreviewSources } from '../src/media/preview-sources.js';
import { planFrame } from '../src/engine/frameplan.js';
import { Compositor } from '../src/render/compositor.js';
import { renderFrame } from './fixture-pattern.js';

const params = new URLSearchParams(location.search);

/* Frame accounting: every VideoFrame a decoder outputs or a clone makes is tracked until close(). A frame
   left open holds a slot of the hardware decoder's small output pool; enough of them stall the next decode. */
const live = new Map();   // frame -> where it was made
const owner = new Map();  // frame -> the decoder whose output pool it occupies (clones share the buffer)
let peakOpen = 0;
const track = (f, w, dec) => {
    live.set(f, w); owner.set(f, dec);
    let n = 0; for (const d of owner.values()) if (d === dec) n++;
    peakOpen = Math.max(peakOpen, n);
};
{
    const where = () => (new Error().stack || '').split('\n').slice(2, 5).map((l) => l.trim().replace(/^at /, '').replace(/\(?https?:\/\/[^/]+/, '(')).join(' < ');
    const close0 = VideoFrame.prototype.close, clone0 = VideoFrame.prototype.clone;
    VideoFrame.prototype.close = function () { live.delete(this); owner.delete(this); return close0.call(this); };
    VideoFrame.prototype.clone = function () { const f = clone0.call(this); track(f, 'clone: ' + where(), owner.get(this) || 'canvas'); return f; };
    const VD = window.VideoDecoder;
    window.VideoDecoder = class extends VD {
        constructor(init) { const out = init.output, me = {}; super({ ...init, output: (f) => { track(f, 'decoder output: ' + where(), me); out(f); } }); }
    };
}
export const openFrames = () => { const c = new Map(); for (const w of live.values()) c.set(w, (c.get(w) || 0) + 1); return [...c].map(([w, n]) => `${n}x ${w}`); };

const BITS = 14;
const out = document.getElementById('out');
const log = (s, cls = '') => { const d = document.createElement('div'); d.className = cls; d.textContent = s; out.appendChild(d); return d; };

/* ---------- the test pattern ---------- */

/** Draw source frame k at w×h. Same function draws the reference at the output size. */
const grainTiles = [];
function grainTile(i) {
    if (grainTiles[i]) return grainTiles[i];
    const c = new OffscreenCanvas(256, 256), x = c.getContext('2d'), im = x.createImageData(256, 256);
    let seed = 1234567 + i * 7919;
    for (let j = 0; j < im.data.length; j += 4) { seed = (seed * 1103515245 + 12345) >>> 0; const v = seed >>> 24; im.data[j] = im.data[j + 1] = im.data[j + 2] = v; im.data[j + 3] = 255; }
    x.putImageData(im, 0, 0);
    return (grainTiles[i] = c);
}

export function pattern(ctx, w, h, k, grain = 0) {
    ctx.save();
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, `hsl(${(k * 3) % 360} 55% 38%)`);
    g.addColorStop(1, `hsl(${(k * 3 + 140) % 360} 55% 28%)`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // barcode: BITS blocks, frame number in binary, with a white/black guard pair
    const bw = w / (BITS + 2), y0 = h * 0.03, bh = h * 0.05;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, y0, bw, bh);
    ctx.fillStyle = '#000'; ctx.fillRect(bw, y0, bw, bh);
    for (let i = 0; i < BITS; i++) { ctx.fillStyle = (k >> (BITS - 1 - i)) & 1 ? '#fff' : '#000'; ctx.fillRect((i + 2) * bw, y0, bw, bh); }
    // fine detail: stripes at 1/8, 1/16, 1/32 of the width, a zone plate, text
    const dy = h * 0.32, dh = h * 0.26;
    for (const [j, n] of [[0, 8], [1, 16], [2, 32]]) {
        const yy = dy + (j * dh) / 3, step = w / 2 / (n * 4);
        for (let x = 0; x < w / 2; x += 2 * step) { ctx.fillStyle = '#eee'; ctx.fillRect(x, yy, step, dh / 3 - 2); ctx.fillStyle = '#111'; ctx.fillRect(x + step, yy, step, dh / 3 - 2); }
    }
    const zx = w * 0.5, zw = w * 0.5, img = ctx.createImageData(Math.round(zw), Math.round(dh));
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
        const u = (x - img.width / 2) / img.width, v = (y - img.height / 2) / img.width;
        const val = 128 + 110 * Math.cos(90 * (u * u + v * v));
        const o = (y * img.width + x) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = val; img.data[o + 3] = 255;
    }
    ctx.putImageData(img, Math.round(zx), Math.round(dy));
    ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.round(h * 0.06)}px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(`FRAME ${k}`, w / 2, h * 0.75);
    // a box moving 1/60 of the width per frame: judders if frames repeat or skip
    ctx.fillStyle = '#ffd400'; ctx.fillRect(((k * w) / 60) % w, h * 0.82, w * 0.08, h * 0.08);
    if (grain) {
        // camera-like grain that changes every frame, over everything but the barcode
        ctx.globalAlpha = grain; ctx.globalCompositeOperation = 'overlay';
        const pat = ctx.createPattern(grainTile(k % 7), 'repeat');
        ctx.translate((k * 37) % 256, (k * 91) % 256);
        ctx.fillStyle = pat; ctx.fillRect(-256, h * 0.1 - 256, w + 512, h * 0.9 + 512);
    }
    ctx.restore();
}
export const DETAIL = { y0: 0.32, y1: 0.58 };

function readBarcode(data, w, h) {
    const bw = w / (BITS + 2), y = Math.round(h * 0.055);
    const lum = (x) => { const o = (y * w + Math.round(x)) * 4; return 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]; };
    if (lum(bw * 0.5) < 160 || lum(bw * 1.5) > 95) return -1;     // guard pair missing: unreadable frame
    let k = 0;
    for (let i = 0; i < BITS; i++) k = (k << 1) | (lum((i + 2.5) * bw) > 128 ? 1 : 0);
    return k;
}

function psnr(a, b, w, h, y0 = 0, y1 = 1) {
    let se = 0, n = 0;
    for (let y = Math.floor(y0 * h); y < Math.floor(y1 * h); y++) for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) { const d = a[o + c] - b[o + c]; se += d * d; }
        n += 3;
    }
    const mse = se / n;
    return mse === 0 ? 99 : 10 * Math.log10((255 * 255) / mse);
}

/* ---------- making the source clip ---------- */

export async function makeSource({ w, h, fps, seconds, gop = 1, grain = 0 }) {
    const n = Math.round(seconds * fps), cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d');
    const samples = []; let description = null, err = null;
    const enc = new VideoEncoder({
        output: (c, meta) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); samples.push({ data: d, pts: c.timestamp, duration: c.duration, key: c.type === 'key' }); if (meta?.decoderConfig?.description && !description) description = new Uint8Array(meta.decoderConfig.description); },
        error: (e) => { err = e; }
    });
    const codec = w * h > 1920 * 1088 ? 'avc1.640033' : 'avc1.640028';
    enc.configure({ codec, width: w, height: h, bitrate: Math.round(w * h * fps * 0.6), framerate: fps, avc: { format: 'avc' }, hardwareAcceleration: 'prefer-software' });   // keep the hardware encoder for the export under test
    for (let k = 0; k < n; k++) {
        pattern(ctx, w, h, k, grain);
        const vf = new VideoFrame(cv, { timestamp: Math.round((k / fps) * 1e6), duration: Math.round(1e6 / fps) });
        enc.encode(vf, { keyFrame: k % Math.round(fps * gop) === 0 }); vf.close();
        while (enc.encodeQueueSize > 4) await yieldNow();
        if (err) throw err;
    }
    await enc.flush(); enc.close();
    const bytes = muxMP4({ video: { codec: 'avc', width: w, height: h, description, samples } });
    return new File([bytes], `src_${w}x${h}_${fps}.mp4`, { type: 'video/mp4' });
}

/** A camera-like clip made by test/make-fixtures.mjs, with its real presentation times (first frame = 0). */
async function loadFixture(name) {
    const man = await (await fetch('fixtures/manifest.json')).json();
    const f = man.find((x) => x.name === name);
    if (!f) throw new Error(`fixture ${name} missing: run node test/make-fixtures.mjs`);
    const buf = await (await fetch('fixtures/' + f.file)).arrayBuffer();
    const r = parseMp4(buf, { simpleEdits: true });
    if (!r.ok) throw new Error('fixture did not parse: ' + r.reason);
    // the barcode is the frame's index in presentation order; time 0 is the first frame shown
    const pts = r.track.samples.map((x) => x.cts / r.track.timescale).sort((a, b) => a - b);
    const t0 = pts[0];
    return { file: new File([buf], f.file, { type: /\.mov$/i.test(f.file) ? 'video/quicktime' : 'video/mp4' }), info: f, pts: pts.map((x) => x - t0), edit: r.track.edit || null };
}

/** The source frame nearest to media time s (as ffmpeg's fps filter and a mid-frame seek choose); [frame, tie alternative]. */
function frameAtTime(pts, s) {
    let lo = 0, hi = pts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (pts[mid] <= s) lo = mid; else hi = mid - 1; }
    if (lo + 1 < pts.length && pts[lo + 1] - s < s - pts[lo]) lo = lo + 1;
    // a tie within 0.5 ms either way is not a fault
    const other = [lo - 1, lo + 1].find((j) => j >= 0 && j < pts.length && Math.abs(Math.abs(pts[j] - s) - Math.abs(pts[lo] - s)) <= 5e-4);
    return [lo, other ?? lo];
}

/* ---------- playing the export like a viewer ---------- */

/** How often this page repaints (a background or throttled test browser can be 30 Hz or less). */
let displayHz = 0;
export async function measureDisplay() {
    // measured before every playback, never cached: under load this machine's repaint rate sags by a few percent,
    // and a playback paced to a stale rate skips one frame in ~20, at regular intervals, in ffmpeg's files too
    displayHz = await new Promise((r) => { let n = 0, t0 = 0; const f = (t) => { if (!t0) t0 = t; if (++n < 31) requestAnimationFrame(f); else r(30000 / (t - t0)); }; requestAnimationFrame(f); });
    return displayHz;
}

/** Play the file in a <video> and record every frame the browser presents. The speed is lowered until the
    display has four repaints per frame (a 30 Hz test browser cannot show a 60 fps file at 1x, and drops frames of
    ffmpeg's own files too): the check is that the player decodes and shows EVERY frame in order; even spacing
    is checked on the file's timestamps (here and with ffmpeg). */
export async function playBack(blob, fps, N) {
    const rate = Math.min(1, (await measureDisplay()) / (4 * fps));
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(blob);
    v.style.cssText = 'position:fixed;right:8px;bottom:8px;width:135px;height:240px;z-index:9';
    document.body.appendChild(v);
    await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(new Error('the exported file does not load in a <video>')); });
    const times = [];
    const cb = (now, meta) => { times.push(meta.mediaTime); if (!v.ended) v.requestVideoFrameCallback(cb); };
    v.requestVideoFrameCallback(cb);
    v.playbackRate = rate;
    await v.play();
    await new Promise((r) => { v.onended = r; setTimeout(r, (N / fps / rate) * 1000 + 8000); });
    const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
    // unload, not just remove: a detached <video> keeps its hardware decoder until it is garbage collected
    const u = v.src; v.pause(); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); v.remove();
    const step = 1 / fps;
    let skips = 0, worstGap = 0; const at = [];
    for (let i = 1; i < times.length; i++) { const d = times[i] - times[i - 1]; worstGap = Math.max(worstGap, d); if (d > step * 1.5) { skips += Math.round(d / step) - 1; at.push(Math.round(times[i - 1] * fps)); } }
    return { rate: +rate.toFixed(3), displayHz: Math.round(displayHz), presented: new Set(times.map((t) => Math.round(t * fps))).size, skipped: skips, skippedAfter: at, firstShown: Math.round((times[0] || 0) * fps), lastShown: Math.round((times.at(-1) || 0) * fps), dropped: q ? q.droppedVideoFrames : null, worstGapMs: +(worstGap * 1000).toFixed(1) };
}

/* ---------- reading the export back ---------- */

async function decodeAll(blob, onFrame) {
    const r = parseMp4(await blob.arrayBuffer());
    if (!r.ok) throw new Error('export did not parse: ' + r.reason);
    const t = r.track, bytes = new Uint8Array(await blob.arrayBuffer());
    let err = null, count = 0;
    // analyse and close each frame as it arrives: decoders have a small pool of output frames
    const dec = new VideoDecoder({ output: (f) => { try { onFrame(f); } catch (e) { err = e; } finally { f.close(); count++; } }, error: (e) => { err = e; } });
    // an independent reader: the software decoder where there is one (Chrome has none for HEVC)
    const base = { codec: t.codec, codedWidth: t.width, codedHeight: t.height, description: t.description };
    const soft = await VideoDecoder.isConfigSupported({ ...base, hardwareAcceleration: 'prefer-software' }).then((x) => x.supported).catch(() => false);
    dec.configure({ ...base, hardwareAcceleration: soft ? 'prefer-software' : 'no-preference' });
    for (const s of t.samples) {
        dec.decode(new EncodedVideoChunk({ type: s.sync ? 'key' : 'delta', timestamp: Math.round((s.cts / t.timescale) * 1e6), duration: Math.round((s.duration / t.timescale) * 1e6), data: bytes.subarray(s.offset, s.offset + s.size) }));
        while (dec.decodeQueueSize > 4) await yieldNow();
        if (err) throw err;
    }
    await dec.flush(); dec.close();
    if (err) throw err;
    const trackDur = t.samples.reduce((s, x) => s + x.duration, 0) / t.timescale;
    return { count, samples: t.samples.length, track: t, trackDur };
}

/* ---------- one case ---------- */

async function runCase(c) {
    peakOpen = live.size;
    const head = log(`▶ ${c.name}`, 'case');
    const lib = new MediaLibrary();
    const stage = log('  making the source clip…', 'json');
    const fx = c.src.fixture ? await loadFixture(c.src.fixture) : null;
    if (fx) Object.assign(c.src, { w: fx.info.w, h: fx.info.h, fps: fx.info.fps });
    const file = fx ? fx.file : await makeSource(c.src);
    stage.textContent = '  importing…';
    const { media: m } = await lib.importFile(file, { store: false });
    if (c.forceElement) lib.probes.set(m.id, null);    // no demux: the export decodes through a <video> element
    const p = createProject();
    p.canvas.fps = c.projectFps || 30;
    p.media[m.id] = m;
    for (const cl of c.clips) {
        const x = createClip('video', { mediaId: m.id, in: cl.in, out: cl.out });
        if (cl.speed) x.speed = { mode: 'constant', value: cl.speed, points: null, preservePitch: true };
        if (cl.smooth) x.smooth = cl.smooth;
        x.transform.fit = 'cover';
        retimeSnapped(p, x);
        insertOnMain(p, [x], Infinity);
    }
    relayout(p);
    const main = p.clips.filter((x) => x.trackId === mainTrack(p).id).sort((a, b) => a.start - b.start);
    const dur = main.at(-1).start + main.at(-1).duration;
    const fps = c.fps || p.canvas.fps;
    const mix = { channels: [new Float32Array(Math.round(dur * 48000)), new Float32Array(Math.round(dur * 48000))] };
    const t0 = performance.now();
    const res = await exportVideo(p, lib, { resolution: c.resolution || 1080, fps, mix, bitrate: c.bitrate || null, codec: c.codec || 'avc', encoder: c.encoder, quantizer: c.quantizer, onProgress: (e) => { stage.textContent = `  export ${e.stage} ${e.done}/${e.total}`; } });
    stage.textContent = '  decoding the export…';
    const secs = (performance.now() - t0) / 1000;
    const W = res.width, H = res.height, N = Math.round(dur * fps);
    const cv = new OffscreenCanvas(W, H), cx = cv.getContext('2d', { willReadFrequently: true });
    const ref = new OffscreenCanvas(c.src.w, c.src.h), rx = ref.getContext('2d');
    const refOut = new OffscreenCanvas(W, H), ro = refOut.getContext('2d', { willReadFrequently: true });
    ro.imageSmoothingQuality = 'high';
    const issues = []; let worst = 99, worstDetail = 99, sumP = 0, sumD = 0, bad = 0, sampled = 0;
    // expected source frame for output frame n
    const srcTime = (n) => {
        const T = n / fps;
        const clip = main.find((x) => T >= x.start - 1e-9 && T < x.start + x.duration - 1e-9) || main.at(-1);
        return { clip, s: clip.in + (T - clip.start) * (clip.speed ? clip.speed.value : 1) };
    };
    // the source frame a player would show (fixtures: from the file's own timestamps); [expected, also acceptable]
    const wantBoth = (n) => {
        const { s } = srcTime(n);
        if (fx) return frameAtTime(fx.pts, s);
        const k = Math.min(Math.round(m.duration * c.src.fps) - 1, Math.round(s * c.src.fps - 1e-6));
        return [k, k];
    };
    const want = (n) => wantBoth(n)[0];
    // frame blending (D45): the two source frames around s and the weight of the second, computed here
    // independently of the engine: frame k sits at k / fps, the weight is how far s is past it
    const blendOf = (n) => {
        const { clip, s } = srcTime(n);
        const f = s * c.src.fps; let i = Math.floor(f + 1e-6), w = f - i;
        if (w < 1e-3) w = 0; else if (w > 1 - 1e-3) { i++; w = 0; }
        const last = Math.round(m.duration * c.src.fps) - 1;
        if (i >= last) { i = last; w = 0; }
        return { clip, s, ka: i, kb: i + 1, w };
    };
    /** Every barcode block must read as (1 - w)·A + w·B: a frame shown unblended, or blended with the wrong
        neighbour or weight, misses by at least 0.2 of full scale on some bit (consecutive numbers differ). */
    const blendBits = (px, n) => {
        const { ka, kb, w } = blendOf(n);
        const bw = W / (BITS + 2), y = Math.round(H * 0.055);
        const lum = (x) => { const o = (y * W + Math.round(x)) * 4; return 0.299 * px[o] + 0.587 * px[o + 1] + 0.114 * px[o + 2]; };
        let worst = 0;
        for (let i = 0; i < BITS; i++) {
            const bit = (k) => ((k >> (BITS - 1 - i)) & 1) * 255;
            worst = Math.max(worst, Math.abs(lum((i + 2.5) * bw) - ((1 - w) * bit(ka) + w * bit(kb))));
        }
        return { ka, kb, w, worst };
    };
    const drawRef = (k) => {
        if (fx) { const px = renderFrame(k, c.src.w, c.src.h, true); rx.putImageData(new ImageData(px, c.src.w, c.src.h), 0, 0); }
        else pattern(rx, c.src.w, c.src.h, k, c.src.grain || 0);
    };
    const exported = new Map();   // n -> barcode, for the preview comparison
    const seen = new Set();
    const { count, trackDur } = await decodeAll(res.blob, (f) => {
        const n = Math.round((f.timestamp / 1e6) * fps);
        seen.add(n);
        cx.drawImage(f, 0, 0, W, H);
        const px = cx.getImageData(0, 0, W, H).data;
        if (c.blend) {
            const b = blendBits(px, n);
            exported.set(n, b.worst);
            if (b.worst > 38) { bad++; if (issues.length < 8) issues.push(`frame ${n}: barcode off by ${b.worst.toFixed(0)} from ${(1 - b.w).toFixed(2)}·frame ${b.ka} + ${b.w.toFixed(2)}·frame ${b.kb}`); }
            if (n % c.sampleEvery === 0) {
                // ideal: the two source frames mixed at the weight, drawn straight at the output size
                ro.clearRect(0, 0, W, H);
                drawRef(b.ka); ro.globalAlpha = 1; ro.drawImage(ref, 0, 0, W, H);
                if (b.w > 0) { drawRef(b.kb); ro.globalAlpha = b.w; ro.drawImage(ref, 0, 0, W, H); ro.globalAlpha = 1; }
                const rp = ro.getImageData(0, 0, W, H).data;
                const a = psnr(px, rp, W, H), d = psnr(px, rp, W, H, DETAIL.y0, DETAIL.y1);
                worst = Math.min(worst, a); worstDetail = Math.min(worstDetail, d); sumP += a; sumD += d; sampled++;
            }
            return;
        }
        const k = readBarcode(px, W, H), [e, e2] = wantBoth(n);
        exported.set(n, k);
        if (k !== e && k !== e2) { bad++; if (issues.length < 8) issues.push(`frame ${n}: shows source ${k}, expected ${e}`); }
        if (n % c.sampleEvery === 0) {
            // ideal: the expected source frame drawn straight at the output size
            drawRef(k === e2 ? e2 : e);
            ro.clearRect(0, 0, W, H); ro.drawImage(ref, 0, 0, W, H);
            const rp = ro.getImageData(0, 0, W, H).data;
            const a = psnr(px, rp, W, H), d = psnr(px, rp, W, H, DETAIL.y0, DETAIL.y1);
            worst = Math.min(worst, a); worstDetail = Math.min(worstDetail, d); sumP += a; sumD += d; sampled++;
        }
    });
    const frames = { length: count };
    // what the editor shows: the preview pipeline (PreviewSources + the compositor, as on screen) paused at sampled
    // times must show the exported frame
    stage.textContent = '  comparing with the preview…';
    let previewMismatch = 0, previewChecked = 0;
    {
        const ps = new PreviewSources(lib, () => p);
        ps.playing = false;
        const pc = new OffscreenCanvas(W, H), comp = new Compositor(pc, { preserveDrawingBuffer: true });
        const rd = new OffscreenCanvas(W, H), rdx = rd.getContext('2d', { willReadFrequently: true });
        for (let n = 0; n < N; n += Math.max(1, Math.round(N / 24))) {
            const T = n / fps, { clip, s } = srcTime(n);
            const plan = planFrame(p, T, { W, H, duration: dur });
            comp.render(plan, ps, { toScreen: true });
            // the exact frame is decoded asynchronously; the editor redraws when it lands (onFrame)
            const t0 = performance.now();
            const bl = c.blend ? blendOf(n) : null;
            const exactReady = bl
                ? () => { comp.render(plan, ps, { toScreen: true }); const pr = ps.blends.get(clip.id); return !!pr && pr.frames.has((bl.ka / c.src.fps).toFixed(6)) && (bl.w === 0 || pr.frames.has((bl.kb / c.src.fps).toFixed(6))); }
                : () => ps.stills.get(clip.id)?.image && Math.abs(ps.stills.get(clip.id).time - s) < 1e-6;
            // without a demux (WebM) there is no exact frame: the editor redraws when the <video> seek lands
            const elementReady = () => { const e = ps.els.get(clip.id); if (!e) return false; comp.render(plan, ps, { toScreen: true }); return !e.seeking && e.v.readyState >= 2 && Math.abs(e.v.currentTime - (s + e.half)) < 0.02; };
            while (!(lib.probes.get(m.id) ? exactReady() : elementReady()) && performance.now() - t0 < 8000) await new Promise((r) => setTimeout(r, 15));
            comp.render(plan, ps, { toScreen: true });
            rdx.drawImage(pc, 0, 0);
            previewChecked++;
            if (bl) {
                const b = blendBits(rdx.getImageData(0, 0, W, H).data, n);
                if (b.worst > 38) { previewMismatch++; if (issues.length < 10) issues.push(`preview at frame ${n}: barcode off by ${b.worst.toFixed(0)} from the ${b.w.toFixed(2)} blend of ${b.ka} and ${b.kb}`); }
                continue;
            }
            const k = readBarcode(rdx.getImageData(0, 0, W, H).data, W, H);
            if (k !== exported.get(n)) {
                previewMismatch++;
                const st = ps.stills.get(clip.id), Lt = plan.ops.find((o) => o.op === 'layer' && o.layer.clipId === clip.id)?.layer.source?.time;
                if (issues.length < 10) issues.push(`preview at frame ${n} shows source ${k}, export shows ${exported.get(n)} (plan t=${Lt?.toFixed(4)}, harness s=${s.toFixed(4)}, still t=${st?.time?.toFixed(4)} want=${st?.want?.toFixed(4)} pending=${st?.pending} failed=${st?.failed})`);
            }
        }
        for (const id of [...ps.els.keys(), ...ps.stills.keys(), ...ps.blends.keys()]) ps.drop(id);
        ps.exact && ps.exact.close();
        comp.dispose && comp.dispose();
    }
    // played like a viewer would: every frame presented, none skipped or dropped
    stage.textContent = '  playing the export at 1x…';
    // a test machine busy with the analysis can hiccup once; a file that really stutters does it every time
    // Chrome's droppedVideoFrames counts frames composited late in a throttled test browser even when every frame
    // is shown (control: ffmpeg's own files read 178 of 180 'dropped' with 179 shown), so it is reported, not judged
    const isSmooth = (q) => q.skipped === 0 && q.presented >= N - 1;
    let play = params.has('noplay') ? null : await playBack(res.blob, fps, N);
    if (play && !isSmooth(play)) { const again = await playBack(res.blob, fps, N); again.firstTry = play; play = again; }
    if (params.has('upload')) await fetch(`/__exports/${c.name.replace(/[^\w]+/g, '_')}.mp4`, { method: 'PUT', body: res.blob });
    if (seen.size !== count) issues.push(`${count - seen.size} frames share a timestamp`);
    stage.remove();
    const r = {
        name: c.name, W, H, fps, frames: frames.length, expected: N, trackDur: +trackDur.toFixed(4), timelineDur: +dur.toFixed(4),
        wrongFrames: bad, psnrMean: +(sumP / sampled).toFixed(2), psnrMin: +worst.toFixed(2), detailMean: +(sumD / sampled).toFixed(2), detailMin: +worstDetail.toFixed(2),
        method: res.method, codec: res.codec, encoder: res.encoder, retried: res.retried || undefined, targetMbps: res.bitrate ? +(res.bitrate / 1e6).toFixed(1) : null, mbps: +((res.blob.size * 8) / trackDur / 1e6).toFixed(1), exportSeconds: +secs.toFixed(1), previewChecked, previewMismatch, playback: play, issues
    };
    const smooth = !play || isSmooth(play);
    if (play && !smooth) issues.push(`playback: ${play.presented}/${N} frames presented, ${play.skipped} skipped, ${play.dropped} dropped`);
    const ok = r.frames === N && Math.abs(r.trackDur - N / fps) < 0.5 / fps && bad === 0 && previewMismatch === 0 && smooth && r.psnrMin >= (c.minPsnr ?? 30) && r.detailMin >= (c.minDetail ?? 24);
    r.openFrames = openFrames();
    r.peakOpenFrames = peakOpen;
    if (r.openFrames.length) { issues.push(`${live.size} decoded frame(s) never closed: ${r.openFrames.join(' | ')}`); }
    // a hardware decoder stalls at ~10 frames held (decoder.js MAX_AHEAD); keep well under it
    if (peakOpen >= 8) issues.push(`${peakOpen} frames of one decoder were open at once (its output pool stalls near 10)`);
    r.sources = res.sources || null;
    if (r.sources && r.sources.repeated) issues.push(`the exporter itself reported ${r.sources.repeated} misread source frame(s): ${JSON.stringify(r.sources.repeatedAt.slice(0, 4))}`);
    if (r.sources && r.sources.fallbacks.length) issues.push(`fell back to the video element: ${r.sources.fallbacks.map((f) => f.why).join('; ')}`);
    r.ok = ok && !r.openFrames.length && peakOpen < 8 && !(r.sources && r.sources.repeated) && (c.forceElement || !(r.sources && r.sources.fallbacks.length));
    head.textContent = `${r.ok ? 'PASS' : 'FAIL'} ${c.name}`;
    head.className = r.ok ? 'case pass' : 'case fail';
    log(JSON.stringify(r, null, 1), 'json');
    return r;
}

/* Titles (v1.8, D46-D47): web fonts this page has never loaded, layered outlines, a per-word animator and text on
   an arc, exported and compared frame by frame with the preview compositor drawing the same plan. A title drawn in
   the fallback font, or an animator that differs between the two pipelines, misses by far more than the encoder's
   loss; the control render (every title in a missing font) shows how far. */
async function runTitleCase(c) {
    const head = log(`▶ ${c.name}`, 'case');
    const stage = log('  building the titles…', 'json');
    const lib = new MediaLibrary();
    const p = createProject();
    p.canvas.fps = 30;
    const bg = createClip('color', { label: 'BG', in: 0, out: c.seconds });
    bg.fill = '#1e293b'; bg.duration = c.seconds;
    insertOnMain(p, [bg], 0);
    for (const t of c.titles) {
        const x = createClip('text', { label: t.style });
        x.text = applyTextStyle(x.text, t.style);
        x.text.content = t.content; x.text.size = t.size || 110;
        x.transform.y = t.y; x.duration = c.seconds;
        placeClip(p, x, 0);
    }
    relayout(p);
    const dur = projectDuration(p), fps = 30, N = Math.round(dur * fps);
    const mix = { channels: [new Float32Array(Math.round(dur * 48000)), new Float32Array(Math.round(dur * 48000))] };
    const faces = c.titles.map((t) => applyTextStyle(createClip('text').text, t.style).font);
    const loadedBefore = faces.filter((f) => document.fonts.check(`400 32px "${f}"`) && [...document.fonts].some((ff) => ff.family.replace(/"/g, '') === f && ff.status === 'loaded'));
    stage.textContent = '  exporting…';
    const res = await exportVideo(p, lib, { resolution: 1080, fps, mix, codec: 'avc' });
    const W = res.width, H = res.height;
    const cx = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
    const want = new Set(c.sample), got = new Map();
    stage.textContent = '  decoding the export…';
    const { count } = await decodeAll(res.blob, (f) => {
        const n = Math.round((f.timestamp / 1e6) * fps);
        if (!want.has(n)) return;
        cx.drawImage(f, 0, 0, W, H);
        got.set(n, cx.getImageData(0, 0, W, H).data);
    });
    stage.textContent = '  comparing with the preview…';
    const pc = new OffscreenCanvas(W, H), comp = new Compositor(pc, { preserveDrawingBuffer: true });
    const rd = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
    const ps = new PreviewSources(lib, () => p);
    const draw = (q, T) => { comp.render(planFrame(q, T, { W, H, duration: dur }), ps, { toScreen: true }); rd.drawImage(pc, 0, 0); return rd.getImageData(0, 0, W, H).data; };
    const issues = [], per = {};
    let worst = 99;
    for (const n of c.sample) {
        if (!got.has(n)) { issues.push(`frame ${n} missing from the export`); continue; }
        const v = psnr(got.get(n), draw(p, n / fps), W, H);
        per[n] = +v.toFixed(1);
        worst = Math.min(worst, v);
        if (v < c.minPsnr) issues.push(`frame ${n}: preview and export differ (PSNR ${v.toFixed(1)} dB)`);
    }
    // control: the same titles in a font that does not exist (the fallback stack)
    const q = JSON.parse(JSON.stringify(p));
    for (const x of q.clips) if (x.kind === 'text') x.text.font = 'No Such Font';
    const nCtl = c.sample.at(-1);
    const control = got.has(nCtl) ? +psnr(got.get(nCtl), draw(q, nCtl / fps), W, H).toFixed(1) : null;
    if (control !== null && control > c.minPsnr - 6) issues.push(`control: a fallback-font render scores ${control} dB, too close to the bound to tell fonts apart`);
    comp.dispose && comp.dispose();
    const missing = (res.sources && res.sources.fontsMissing) || [];
    if (missing.length) issues.push(`fonts the export could not load: ${missing.join(', ')}`);
    const r = { name: c.name, frames: count, expected: N, psnrMin: +worst.toFixed(2), perFrame: per, control, fontsLoadedBeforeExport: loadedBefore, fontsMissing: missing, issues };
    r.ok = count === N && !issues.length;
    head.textContent = `${r.ok ? 'PASS' : 'FAIL'} ${c.name}`;
    head.className = r.ok ? 'case pass' : 'case fail';
    log(JSON.stringify(r, null, 1), 'json');
    return r;
}

export const CASES = [
    { name: 'titles: web fonts from frame 0, per-word animator and arc, preview = export', run: runTitleCase, seconds: 2, minPsnr: 34,
        titles: [{ style: 'sticker', content: 'Sticker', y: -0.3 }, { style: 'hook', content: 'The *one* trick', y: 0, size: 96 }, { style: 'badge', content: 'On an arc', y: 0.3 }],
        sample: [0, 2, 4, 6, 8, 12, 30, 59] },
    { name: '1080x1920@30 source, 1080p30 export', src: { w: 1080, h: 1920, fps: 30, seconds: 4 }, clips: [{ in: 0, out: 4 }], sampleEvery: 3 },
    { name: '4K source (2160x3840@30) downscaled to 1080p', src: { w: 2160, h: 3840, fps: 30, seconds: 3 }, clips: [{ in: 0, out: 3 }], sampleEvery: 3 },
    { name: '60 fps source into a 30 fps export', src: { w: 1080, h: 1920, fps: 60, seconds: 4 }, clips: [{ in: 0, out: 4 }], sampleEvery: 3 },
    { name: '30 fps source, 60 fps export', src: { w: 1080, h: 1920, fps: 30, seconds: 3 }, clips: [{ in: 0, out: 3 }], fps: 60, sampleEvery: 6 },
    { name: 'trimmed clips, a cut, 2x speed, sparse keyframes', src: { w: 1080, h: 1920, fps: 30, seconds: 8, gop: 4 }, clips: [{ in: 1.5, out: 3.5 }, { in: 5, out: 7, speed: 2 }, { in: 0.2, out: 1.2 }], sampleEvery: 4 },
    // grain is incompressible and the generated source is itself lossy, so PSNR against the pristine pattern is
    // capped near 25 dB by the source (24 Mbps export adds only 0.9 dB): the bound checks nothing collapses
    { name: 'grainy footage, default encoder', src: { w: 1080, h: 1920, fps: 30, seconds: 4, grain: 0.35 }, clips: [{ in: 0, out: 4 }], sampleEvery: 3, minPsnr: 22, minDetail: 23 },
    { name: 'grainy footage, variable bitrate (old setting)', src: { w: 1080, h: 1920, fps: 30, seconds: 4, grain: 0.35 }, clips: [{ in: 0, out: 4 }], sampleEvery: 3, encoder: { bitrateMode: 'variable' }, minPsnr: 0, minDetail: 0, info: true },
    { name: 'grainy footage, constant bitrate', src: { w: 1080, h: 1920, fps: 30, seconds: 4, grain: 0.35 }, clips: [{ in: 0, out: 4 }], sampleEvery: 3, encoder: { bitrateMode: 'constant' }, minPsnr: 0, minDetail: 0, info: true },
    { name: 'grainy footage, constant bitrate 24 Mbps', src: { w: 1080, h: 1920, fps: 30, seconds: 4, grain: 0.35 }, clips: [{ in: 0, out: 4 }], sampleEvery: 3, encoder: { bitrateMode: 'constant' }, bitrate: 24e6, minPsnr: 0, minDetail: 0, info: true },
    { name: 'stalled hardware encoder (forced QP mode) recovers in software', src: { w: 1080, h: 1920, fps: 30, seconds: 4 }, clips: [{ in: 0, out: 4 }], sampleEvery: 6, encoder: { bitrateMode: 'quantizer', hardwareAcceleration: 'prefer-hardware' } },
    { name: 'fallback decoder (video element, as for WebM): mid-frame seeks', src: { w: 1080, h: 1920, fps: 30, seconds: 3 }, clips: [{ in: 0, out: 1.5 }, { in: 2, out: 3 }], sampleEvery: 6, forceElement: true },
    // camera-like sources from test/make-fixtures.mjs (ffmpeg): B-frames, 29.97, VFR, HEVC, rotation, long GOP
    { name: 'iPhone-style H.264 29.97 fps with B-frames, 30 fps project', src: { fixture: 'iphone_h264_2997_bframes' }, clips: [{ in: 0, out: 5.5 }], sampleEvery: 5 },
    { name: 'iPhone-style H.264 29.97 fps, trimmed into three cuts', src: { fixture: 'iphone_h264_2997_bframes' }, clips: [{ in: 2.1, out: 3.3 }, { in: 0.4, out: 1.0 }, { in: 4.0, out: 5.6 }], sampleEvery: 5 },
    { name: 'variable frame rate with jitter and dropped frames', src: { fixture: 'vfr_jitter_drops' }, clips: [{ in: 0, out: 5.8 }], sampleEvery: 6 },
    { name: 'HEVC 60 fps with B-frames into a 30 fps export', src: { fixture: 'hevc_60_bframes' }, clips: [{ in: 0, out: 3.9 }], sampleEvery: 5 },
    { name: 'HEVC 60 fps with B-frames, 60 fps project', src: { fixture: 'hevc_60_bframes' }, clips: [{ in: 0.5, out: 3.5 }], projectFps: 60, sampleEvery: 8 },
    { name: 'H.264 60 fps with B-frames at half speed (slow motion)', src: { fixture: 'h264_60_bframes' }, clips: [{ in: 1, out: 3, speed: 0.5 }], projectFps: 30, sampleEvery: 8 },
    { name: 'portrait phone clip stored landscape with rotation', src: { fixture: 'portrait_stored_landscape_rot90' }, clips: [{ in: 0, out: 3.9 }], sampleEvery: 5 },
    // HDR: the export is SDR, so colours are tone-mapped and PSNR against the SDR reference means little; frames must still be exact
    { name: 'iPhone HDR: HEVC Main 10 HLG .mov, portrait, 30 fps project', src: { fixture: 'iphone_hevc10_hlg_portrait' }, clips: [{ in: 0, out: 4.9 }], sampleEvery: 5, minPsnr: 0, minDetail: 0 },
    { name: 'iPhone 4K60 HDR (HEVC Main 10 HLG .mov) into a 1080p30 export', src: { fixture: 'iphone_4k60_hevc10_hlg' }, clips: [{ in: 0, out: 2.9 }], sampleEvery: 5, minPsnr: 0, minDetail: 0 },
    { name: 'iPhone 4K60 HDR, 60 fps project, cuts', src: { fixture: 'iphone_4k60_hevc10_hlg' }, clips: [{ in: 1.2, out: 2.4 }, { in: 0.2, out: 0.9 }], projectFps: 60, sampleEvery: 6, minPsnr: 0, minDetail: 0 },
    { name: 'iPhone HDR, trimmed into three cuts', src: { fixture: 'iphone_hevc10_hlg_portrait' }, clips: [{ in: 2.1, out: 3.3 }, { in: 0.4, out: 1.0 }, { in: 3.6, out: 4.8 }], sampleEvery: 5, minPsnr: 0, minDetail: 0 },
    // what a beat layout + slot filler builds: many short cuts, mid-GOP, each retimed to its slot, 60 fps project
    { name: 'beat slots: iPhone HDR 30 fps, retimed short cuts, 60 fps project', src: { fixture: 'iphone_hevc10_hlg_portrait' }, clips: [{ in: 0.3, out: 0.95, speed: 1.13 }, { in: 2.2, out: 2.7, speed: 0.87 }, { in: 1.05, out: 1.8, speed: 1.29 }, { in: 3.1, out: 3.5, speed: 0.71 }, { in: 4.0, out: 4.85, speed: 1.41 }, { in: 0.6, out: 1.1, speed: 0.93 }, { in: 2.9, out: 3.6, speed: 1.07 }], projectFps: 60, sampleEvery: 8, minPsnr: 0, minDetail: 0 },
    { name: 'beat slots: H.264 29.97 B-frames, retimed short cuts, 60 fps project', src: { fixture: 'iphone_h264_2997_bframes' }, clips: [{ in: 0.3, out: 0.95, speed: 1.13 }, { in: 2.2, out: 2.7, speed: 0.87 }, { in: 1.05, out: 1.8, speed: 1.29 }, { in: 3.1, out: 3.5, speed: 0.71 }, { in: 4.0, out: 4.85, speed: 1.41 }], projectFps: 60, sampleEvery: 8 },
    { name: '25 fps, 10 s GOP, cuts far from keyframes, 25 fps project', src: { fixture: 'pal25_long_gop' }, clips: [{ in: 6.2, out: 7.4 }, { in: 3.1, out: 4.5 }, { in: 8.0, out: 9.8 }], projectFps: 25, sampleEvery: 5 },
    // smooth slow motion: every output frame is the weighted mix of the two source frames around its moment
    { name: 'frame blend: 0.4x slow motion, 30 fps source and project', src: { w: 1080, h: 1920, fps: 30, seconds: 3 }, clips: [{ in: 0.5, out: 1.7, speed: 0.4, smooth: 'blend' }], blend: true, sampleEvery: 3 },
    { name: 'frame blend: H.264 60 fps B-frames at 0.3x into 30 fps', src: { fixture: 'h264_60_bframes' }, clips: [{ in: 1, out: 1.9, speed: 0.3, smooth: 'blend' }], blend: true, sampleEvery: 4 },
    { name: '1080 source exported at 4K', src: { w: 1080, h: 1920, fps: 30, seconds: 2 }, clips: [{ in: 0, out: 2 }], resolution: 2160, sampleEvery: 6, minDetail: 20 }
];

/* Quality matrix: every frame must be present, in order, exactly once, whatever the quality setting.
   Picture thresholds are loose here on purpose (2 Mbps at 4K is meant to look soft); timing is not. */
const SRC30 = { w: 1080, h: 1920, fps: 30, seconds: 3 };
const M = (name, o) => ({ name: 'matrix: ' + name, src: SRC30, clips: [{ in: 0, out: 3 }], sampleEvery: 10, minPsnr: 20, minDetail: 12, ...o });
CASES.push(
    M('1080p30 H.264 2 Mbps (lowest)', { bitrate: 2e6 }),
    M('1080p30 H.264 6 Mbps', { bitrate: 6e6 }),
    M('1080p30 H.264 40 Mbps', { bitrate: 40e6 }),
    M('1080p30 H.264 80 Mbps (highest)', { bitrate: 80e6 }),
    M('1080p30 H.264 80 Mbps variable', { bitrate: 80e6, encoder: { bitrateMode: 'variable' } }),
    M('1080p30 H.264 software encoder', { encoder: { hardwareAcceleration: 'prefer-software' } }),
    M('1080p30 H.264 software 40 Mbps', { bitrate: 40e6, encoder: { hardwareAcceleration: 'prefer-software' } }),
    M('720p30 H.264', { resolution: 720 }),
    M('1440p30 H.264', { resolution: 1440 }),
    M('2160p30 H.264 (4K)', { resolution: 2160 }),
    M('2160p30 H.264 80 Mbps', { resolution: 2160, bitrate: 80e6 }),
    M('2160p30 H.264 4 Mbps', { resolution: 2160, bitrate: 4e6, minPsnr: 18 }),
    M('1080p24 from 30 fps', { fps: 24, projectFps: 24 }),
    M('1080p25 from 30 fps', { fps: 25, projectFps: 25 }),
    M('1080p50 from 30 fps', { fps: 50, projectFps: 50 }),
    M('1080p60 from 30 fps', { fps: 60, projectFps: 60 }),
    M('2160p60 H.264', { resolution: 2160, fps: 60, projectFps: 60 }),
    M('1080p30 HEVC', { codec: 'hevc' }),
    M('2160p30 HEVC', { codec: 'hevc', resolution: 2160 }),
    M('1080p60 HEVC 40 Mbps', { codec: 'hevc', fps: 60, projectFps: 60, bitrate: 40e6 }),
    M('60 fps phone source, 2160p60 export', { src: { fixture: 'h264_60_bframes' }, clips: [{ in: 0, out: 3 }], resolution: 2160, fps: 60, projectFps: 60 }),
    M('29.97 phone source, 720p30 at 2 Mbps', { src: { fixture: 'iphone_h264_2997_bframes' }, clips: [{ in: 0, out: 3 }], resolution: 720, bitrate: 2e6 })
);

export async function runAll(filter) {
    const report = [];
    for (const c of CASES) {
        if (filter && !c.name.includes(filter)) continue;
        try { report.push(await (c.run || runCase)(c)); }
        catch (e) { log(`FAIL ${c.name}: ${e.message}`, 'case fail'); console.error(e); report.push({ name: c.name, ok: false, error: e.message }); }
    }
    window.__exportReport = report;
    log(`${report.filter((r) => r.ok).length}/${report.length} cases pass`, 'case');
    // a constant-quality (QP) encode stalled the hardware H.264 encoder at frame ~110 in Chrome 159 on
    // Windows; the exporter now detects a stalled encoder in 8 s and retries in software
    return report;
}
