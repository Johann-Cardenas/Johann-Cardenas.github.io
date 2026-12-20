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
import { createProject, createClip, mainTrack } from '../src/engine/project.js';
import { insertOnMain, retimeSnapped, relayout } from '../src/engine/timeline.js';
import { exportVideo } from '../src/export/exporter.js';
import { muxMP4 } from '../src/engine/mp4mux.js';
import { parseMp4 } from '../../stride-lab/src/engine/decode/mp4.js';
import { yieldNow } from '../src/export/pace.js';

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

async function makeSource({ w, h, fps, seconds, gop = 1, grain = 0 }) {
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

/* ---------- reading the export back ---------- */

async function decodeAll(blob, onFrame) {
    const r = parseMp4(await blob.arrayBuffer());
    if (!r.ok) throw new Error('export did not parse: ' + r.reason);
    const t = r.track, bytes = new Uint8Array(await blob.arrayBuffer());
    let err = null, count = 0;
    // analyse and close each frame as it arrives: decoders have a small pool of output frames
    const dec = new VideoDecoder({ output: (f) => { try { onFrame(f); } catch (e) { err = e; } finally { f.close(); count++; } }, error: (e) => { err = e; } });
    dec.configure({ codec: t.codec, codedWidth: t.width, codedHeight: t.height, description: t.description, hardwareAcceleration: 'prefer-software' });   // an independent reader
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
    const head = log(`▶ ${c.name}`, 'case');
    const lib = new MediaLibrary();
    const stage = log('  making the source clip…', 'json');
    const file = await makeSource(c.src);
    stage.textContent = '  importing…';
    const { media: m } = await lib.importFile(file, { store: false });
    if (c.forceElement) lib.probes.set(m.id, null);    // no demux: the export decodes through a <video> element
    const p = createProject();
    p.canvas.fps = c.projectFps || 30;
    p.media[m.id] = m;
    for (const cl of c.clips) {
        const x = createClip('video', { mediaId: m.id, in: cl.in, out: cl.out });
        if (cl.speed) x.speed = { mode: 'constant', value: cl.speed, points: null, preservePitch: true };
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
    const res = await exportVideo(p, lib, { resolution: c.resolution || 1080, fps, mix, bitrate: c.bitrate || null, encoder: c.encoder, quantizer: c.quantizer, onProgress: (e) => { stage.textContent = `  export ${e.stage} ${e.done}/${e.total}`; } });
    stage.textContent = '  decoding the export…';
    const secs = (performance.now() - t0) / 1000;
    const W = res.width, H = res.height, N = Math.round(dur * fps);
    const cv = new OffscreenCanvas(W, H), cx = cv.getContext('2d', { willReadFrequently: true });
    const ref = new OffscreenCanvas(c.src.w, c.src.h), rx = ref.getContext('2d');
    const refOut = new OffscreenCanvas(W, H), ro = refOut.getContext('2d', { willReadFrequently: true });
    ro.imageSmoothingQuality = 'high';
    const issues = []; let worst = 99, worstDetail = 99, sumP = 0, sumD = 0, bad = 0, sampled = 0;
    // expected source frame for output frame n
    const want = (n) => {
        const T = n / fps;
        const clip = main.find((x) => T >= x.start - 1e-9 && T < x.start + x.duration - 1e-9) || main.at(-1);
        const s = clip.in + (T - clip.start) * (clip.speed ? clip.speed.value : 1);
        return Math.min(Math.round(m.duration * c.src.fps) - 1, Math.floor(s * c.src.fps + 1e-6));
    };
    const seen = new Set();
    const { count, trackDur } = await decodeAll(res.blob, (f) => {
        const n = Math.round((f.timestamp / 1e6) * fps);
        seen.add(n);
        cx.drawImage(f, 0, 0, W, H);
        const px = cx.getImageData(0, 0, W, H).data;
        const k = readBarcode(px, W, H), e = want(n);
        if (k !== e) { bad++; if (issues.length < 8) issues.push(`frame ${n}: shows source ${k}, expected ${e}`); }
        if (n % c.sampleEvery === 0) {
            // ideal: the expected source frame drawn straight at the output size
            pattern(rx, c.src.w, c.src.h, e, c.src.grain || 0);
            ro.clearRect(0, 0, W, H); ro.drawImage(ref, 0, 0, W, H);
            const rp = ro.getImageData(0, 0, W, H).data;
            const a = psnr(px, rp, W, H), d = psnr(px, rp, W, H, DETAIL.y0, DETAIL.y1);
            worst = Math.min(worst, a); worstDetail = Math.min(worstDetail, d); sumP += a; sumD += d; sampled++;
        }
    });
    const frames = { length: count };
    if (seen.size !== count) issues.push(`${count - seen.size} frames share a timestamp`);
    stage.remove();
    const r = {
        name: c.name, W, H, fps, frames: frames.length, expected: N, trackDur: +trackDur.toFixed(4), timelineDur: +dur.toFixed(4),
        wrongFrames: bad, psnrMean: +(sumP / sampled).toFixed(2), psnrMin: +worst.toFixed(2), detailMean: +(sumD / sampled).toFixed(2), detailMin: +worstDetail.toFixed(2),
        method: res.method, codec: res.codec, encoder: res.encoder, retried: res.retried || undefined, targetMbps: res.bitrate ? +(res.bitrate / 1e6).toFixed(1) : null, mbps: +((res.blob.size * 8) / trackDur / 1e6).toFixed(1), exportSeconds: +secs.toFixed(1), issues
    };
    const ok = r.frames === N && Math.abs(r.trackDur - N / fps) < 0.5 / fps && bad === 0 && r.psnrMin >= (c.minPsnr ?? 30) && r.detailMin >= (c.minDetail ?? 24);
    r.ok = ok;
    head.textContent = `${ok ? 'PASS' : 'FAIL'} ${c.name}`;
    head.className = ok ? 'case pass' : 'case fail';
    log(JSON.stringify(r, null, 1), 'json');
    return r;
}

export const CASES = [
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
    { name: '1080 source exported at 4K', src: { w: 1080, h: 1920, fps: 30, seconds: 2 }, clips: [{ in: 0, out: 2 }], resolution: 2160, sampleEvery: 6, minDetail: 20 }
];

export async function runAll(filter) {
    const report = [];
    for (const c of CASES) {
        if (filter && !c.name.includes(filter)) continue;
        try { report.push(await runCase(c)); }
        catch (e) { log(`FAIL ${c.name}: ${e.message}`, 'case fail'); console.error(e); report.push({ name: c.name, ok: false, error: e.message }); }
    }
    window.__exportReport = report;
    log(`${report.filter((r) => r.ok).length}/${report.length} cases pass`, 'case');
    // a constant-quality (QP) encode stalled the hardware H.264 encoder at frame ~110 in Chrome 159 on
    // Windows; the exporter now detects a stalled encoder in 8 s and retries in software
    return report;
}
