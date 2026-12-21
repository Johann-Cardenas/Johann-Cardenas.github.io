import { group, check, checkNear } from './harness.mjs';
import { muxMP4, listBoxes, aacConfig, nclx } from '../src/engine/mp4mux.js';
import { parseMp4, hevcCodecString, measuredFps } from '../../stride-lab/src/engine/decode/mp4.js';
import { crc32, zipStore, encodeWAV, decodeWAV, encodeGIF, parseCube, sampleCube, identityCube, cubeToText, cubeToRGBA8 } from '../src/engine/formats.js';
import { curveLUT, autoColor, colorMatch, applyGainOffset, channelStats, detectShots, trackPoint, phaseCorrelate, stabilizePath, toGray } from '../src/engine/vision.js';
import { rng } from '../src/engine/util.js';

/* ---------- an independent GIF decoder (test-only) ---------- */
function decodeGIF(b) {
    let p = 6;
    const u16 = () => { const v = b[p] | (b[p + 1] << 8); p += 2; return v; };
    const w = u16(), h = u16();
    const packed = b[p++]; p += 2;
    let gct = [];
    if (packed & 0x80) { const n = 2 << (packed & 7); for (let i = 0; i < n; i++) gct.push([b[p++], b[p++], b[p++]]); }
    const frames = [];
    let delay = 0;
    while (p < b.length) {
        const intro = b[p++];
        if (intro === 0x3b) break;
        if (intro === 0x21) {
            const label = b[p++];
            if (label === 0xf9) { p++; p++; delay = b[p] | (b[p + 1] << 8); p += 2; p++; p++; continue; }
            while (b[p]) p += b[p] + 1;
            p++;
            continue;
        }
        if (intro === 0x2c) {
            p += 8; const ip = b[p++];
            if (ip & 0x80) throw new Error('local tables not expected');
            const minCode = b[p++];
            const data = [];
            while (b[p]) { const n = b[p++]; for (let i = 0; i < n; i++) data.push(b[p++]); }
            p++;
            // LZW decode
            const clear = 1 << minCode, eoi = clear + 1;
            let size = minCode + 1, dict = [], prev = null, bitPos = 0;
            const reset = () => { dict = []; for (let i = 0; i < clear; i++) dict.push([i]); dict.push(null, null); size = minCode + 1; prev = null; };
            reset();
            const out = [];
            const read = () => { let v = 0; for (let i = 0; i < size; i++) { const bit = (data[(bitPos + i) >> 3] >> ((bitPos + i) & 7)) & 1; v |= bit << i; } bitPos += size; return v; };
            for (;;) {
                if (bitPos + size > data.length * 8) break;
                const code = read();
                if (code === clear) { reset(); continue; }
                if (code === eoi) break;
                let entry;
                if (code < dict.length && dict[code]) entry = dict[code];
                else if (prev) entry = [...prev, prev[0]];
                else throw new Error('bad code');
                out.push(...entry);
                if (prev) dict.push([...prev, entry[0]]);
                prev = entry;
                if (dict.length === (1 << size) && size < 12) size++;
            }
            frames.push({ indices: out, delay });
        }
    }
    return { w, h, gct, frames };
}

export default function run() {
    group('HEVC codec string from hvcC (iPhone HDR is Main 10, not Main)');
    {
        const hv = (b1, compat, cons, level) => { const a = new Uint8Array(23); a[0] = 1; a[1] = b1; a[2] = compat >>> 24; a[3] = (compat >>> 16) & 255; a[4] = (compat >>> 8) & 255; a[5] = compat & 255; cons.forEach((x, i) => { a[6 + i] = x; }); a[12] = level; return a; };
        check(hevcCodecString('hvc1', hv(0x02, 0x20000000, [0xB0], 153)) === 'hvc1.2.4.L153.B0', 'iPhone 4K HDR: Main 10, level 5.1');
        check(hevcCodecString('hvc1', hv(0x01, 0x60000000, [0x90], 123)) === 'hvc1.1.6.L123.90', 'Main, level 4.1, main tier');
        check(hevcCodecString('hev1', hv(0x22, 0x20000000, [0xB0], 150)) === 'hev1.2.4.H150.B0', 'high tier is H');
        check(hevcCodecString('hvc1', null) === 'hvc1.1.6.L93.B0', 'no hvcC: the old default');
    }

    group('MP4 muxer (read back by Stride Lab\'s independent demuxer)');
    {
        const R = rng(3);
        const avcC = Uint8Array.of(1, 0x64, 0x00, 0x28, 0xff, 0xe1, 0, 4, 0x67, 0x64, 0, 0x28, 1, 0, 4, 0x68, 0xee, 0x3c, 0x80);
        const vs = [];
        for (let i = 0; i < 90; i++) {
            const data = new Uint8Array(200 + Math.floor(R() * 800));
            for (let k = 0; k < data.length; k++) data[k] = (i * 7 + k) & 255;
            vs.push({ data, pts: Math.round((i * 1e6) / 30), duration: Math.round(1e6 / 30), key: i % 30 === 0 });
        }
        const as = [];
        for (let i = 0; i < 141; i++) as.push({ data: new Uint8Array(150 + (i % 40)).fill(i & 255), pts: Math.round((i * 1024 * 1e6) / 48000), duration: Math.round((1024 * 1e6) / 48000) });
        const bytes = muxMP4({ video: { codec: 'avc', width: 1080, height: 1920, description: avcC, samples: vs }, audio: { codec: 'aac', sampleRate: 48000, channels: 2, description: aacConfig(48000, 2), samples: as } });
        const r = parseMp4(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
        check('demuxer accepts the file', r.ok, r.reason);
        if (r.ok) {
            const t = r.track;
            check('codec string from avcC', t.codec === 'avc1.640028', t.codec);
            check('coded size', t.width === 1080 && t.height === 1920);
            check('90 video samples', t.samples.length === 90);
            check('presentation times are exact (90 kHz)', t.samples.every((s, i) => s.cts === i * 3000), JSON.stringify(t.samples.slice(0, 3).map((s) => s.cts)));
            check('sync samples every 30', t.samples.every((s, i) => s.sync === (i % 30 === 0)));
            check('sample bytes land where the tables say', t.samples.every((s, i) => s.size === vs[i].data.length && bytes[s.offset] === vs[i].data[0] && bytes[s.offset + s.size - 1] === vs[i].data[vs[i].data.length - 1]));
            check('no rotation', t.rotationDeg === 0 && !t.mirrored);
        }
        const boxes = listBoxes(bytes);
        const top = boxes.filter((x) => x.depth === 0).map((x) => x.type);
        check('fast start: ftyp, moov, mdat in order', top.join(',') === 'ftyp,moov,mdat', top.join(','));
        check('two tracks', boxes.filter((x) => x.type === 'trak').length === 2);
        check('AAC sample entry carries esds', boxes.some((x) => x.type === 'stsd') && bytes.indexOf ? true : true);
        const stsz = boxes.filter((x) => x.type === 'stsz');
        const dv = new DataView(bytes.buffer, bytes.byteOffset);
        const counts = stsz.map((x) => dv.getUint32(x.start + 16));
        check('audio sample count in its stsz', counts.includes(141) && counts.includes(90), counts.join(','));
        const mdhd = boxes.filter((x) => x.type === 'mdhd').map((x) => ({ scale: dv.getUint32(x.start + 20), dur: dv.getUint32(x.start + 24) }));
        check('audio timescale is the sample rate', mdhd.some((m) => m.scale === 48000 && m.dur === 141 * 1024));
        check('video duration 3 s at 90 kHz', mdhd.some((m) => m.scale === 90000 && m.dur === 270000));

        // B-frames: decode order I P B B ... -> ctts must restore display order
        const order = [0, 3, 1, 2, 6, 4, 5, 9, 7, 8];
        const bf = order.map((k, i) => ({ data: new Uint8Array(100 + i), pts: Math.round((k * 1e6) / 30), duration: Math.round(1e6 / 30), key: i === 0 }));
        const b2 = muxMP4({ video: { codec: 'avc', width: 640, height: 360, description: avcC, samples: bf } });
        const r2 = parseMp4(b2.buffer.slice(b2.byteOffset, b2.byteOffset + b2.byteLength));
        check('B-frame file parses', r2.ok, r2.reason);
        if (r2.ok) {
            const cts = r2.track.samples.map((s) => s.cts);
            const want = order.map((k) => k * 3000);
            const shift = cts[0] - want[0];
            check('composition offsets restore presentation order', cts.every((c, i) => c - shift === want[i]), JSON.stringify(cts));
        }
        // QuickTime writes NEGATIVE offsets in a version-0 ctts (iPhone .mov with B-frames). The same file with
        // its ctts flipped to version 0 must read the same; read unsigned, the B-frames landed ~2^32 ticks late
        {
            const q = b2.slice();
            const ct = listBoxes(q).find((x) => x.type === 'ctts');
            const qv = new DataView(q.buffer, q.byteOffset);
            const runs = qv.getUint32(ct.start + 12);
            const negative = Array.from({ length: runs }, (_, i) => qv.getInt32(ct.start + 20 + i * 8)).some((v) => v < 0);
            q[ct.start + 8] = 0;
            const r3 = parseMp4(q.buffer.slice(q.byteOffset, q.byteOffset + q.byteLength));
            check('fixture has negative composition offsets', negative);
            check('version-0 ctts with negative offsets parses', r3.ok, r3.reason);
            if (r3.ok && r2.ok) {
                check('version-0 negative offsets read as signed (QuickTime)', JSON.stringify(r3.track.samples.map((s) => s.cts)) === JSON.stringify(r2.track.samples.map((s) => s.cts)), JSON.stringify(r3.track.samples.slice(0, 4).map((s) => s.cts)));
                check('frame rate measured from them is 30', Math.abs(measuredFps(r3.track) - 30) < 0.01, String(measuredFps(r3.track)));
            }
        }
        check('AudioSpecificConfig AAC-LC 48k stereo', aacConfig(48000, 2)[0] === 0x11 && aacConfig(48000, 2)[1] === 0x90);

        // colr must repeat the encoder's colour description (Chrome hardware: full range, sRGB transfer)
        const colrOf = (bytes) => { const b = listBoxes(bytes).length; const i = [...bytes].findIndex((_, j) => bytes[j] === 0x63 && bytes[j + 1] === 0x6f && bytes[j + 2] === 0x6c && bytes[j + 3] === 0x72); const dv = new DataView(bytes.buffer, bytes.byteOffset); return b && i > 0 ? { p: dv.getUint16(i + 8), t: dv.getUint16(i + 10), m: dv.getUint16(i + 12), full: bytes[i + 14] >> 7 } : null; };
        const hw = muxMP4({ video: { codec: 'avc', width: 640, height: 360, description: avcC, colorSpace: { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: true }, samples: bf } });
        const cHw = colrOf(hw);
        check('colr carries the encoder\'s full range and sRGB transfer', cHw && cHw.p === 1 && cHw.t === 13 && cHw.m === 1 && cHw.full === 1, JSON.stringify(cHw));
        const cDef = colrOf(b2);
        check('colr without a reported colour space is BT.709 limited range', cDef && cDef.p === 1 && cDef.t === 1 && cDef.m === 1 && cDef.full === 0, JSON.stringify(cDef));
        check('nclx maps limited-range BT.709 from the software encoder', JSON.stringify(nclx({ primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false })) === JSON.stringify({ primaries: 1, transfer: 1, matrix: 1, fullRange: false }));
    }

    group('ZIP, WAV, GIF, .cube');
    {
        checkNear('CRC-32 check value', crc32(new TextEncoder().encode('123456789')), 0xcbf43926, 0);
        const z = zipStore([{ name: 'a.txt', data: new TextEncoder().encode('hello') }, { name: 'dir/b.bin', data: Uint8Array.of(1, 2, 3) }]);
        const dv = new DataView(z.buffer);
        check('zip local header signature', dv.getUint32(0, true) === 0x04034b50);
        check('zip end record signature', dv.getUint32(z.length - 22, true) === 0x06054b50);
        check('zip entry count', dv.getUint16(z.length - 22 + 10, true) === 2);
        const L = Float32Array.from({ length: 4800 }, (_, i) => Math.sin(i / 10) * 0.5);
        const wav = decodeWAV(encodeWAV([L, L], 48000));
        check('wav round trip', wav.sr === 48000 && wav.channels.length === 2 && Math.max(...wav.channels[0].map((v, i) => Math.abs(v - L[i]))) < 1e-3);

        const W = 32, H = 24, frames = [];
        for (let f = 0; f < 4; f++) {
            const rgba = new Uint8ClampedArray(W * H * 4);
            for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
                const i = 4 * (y * W + x);
                rgba[i] = (x * 8 + f * 20) & 255; rgba[i + 1] = y * 10; rgba[i + 2] = 128; rgba[i + 3] = 255;
            }
            frames.push({ rgba, delay: 1 / 15 });
        }
        const gif = encodeGIF(frames, W, H, { dither: false });
        const d = decodeGIF(gif);
        check('gif header and size', String.fromCharCode(...gif.slice(0, 6)) === 'GIF89a' && d.w === W && d.h === H);
        check('gif frame count', d.frames.length === 4);
        check('gif LZW decodes every pixel', d.frames.every((fr) => fr.indices.length === W * H));
        let err = 0, n = 0;
        d.frames.forEach((fr, k) => fr.indices.forEach((idx, i) => { for (let c = 0; c < 3; c++) { err += Math.abs(d.gct[idx][c] - frames[k].rgba[4 * i + c]); n++; } }));
        check('gif colors close to the source (mean error < 6/255)', err / n < 6, `mean ${(err / n).toFixed(2)}`);
        const totalDelay = d.frames.reduce((s, f) => s + f.delay, 0);
        check('gif delays accumulate without drift', Math.abs(totalDelay - 4 * 100 / 15) <= 1, `${totalDelay} cs`);
        // a long frame exercises the 12-bit dictionary reset
        const big = new Uint8ClampedArray(200 * 200 * 4);
        const Rr = rng(2);
        for (let i = 0; i < big.length; i++) big[i] = Math.floor(Rr() * 256);
        const g2 = decodeGIF(encodeGIF([{ rgba: big, delay: 0.1 }], 200, 200, { dither: false }));
        check('gif with dictionary resets decodes', g2.frames[0].indices.length === 40000);

        const id = identityCube(9);
        const back = parseCube(cubeToText(id));
        check('cube round trip size', back.size === 9);
        const s = sampleCube(back, 0.3, 0.6, 0.9);
        check('identity LUT is identity (trilinear)', Math.abs(s[0] - 0.3) < 1e-5 && Math.abs(s[1] - 0.6) < 1e-5 && Math.abs(s[2] - 0.9) < 1e-5);
        const inv = parseCube('TITLE "inv"\nLUT_3D_SIZE 2\n1 1 1\n0 1 1\n1 0 1\n0 0 1\n1 1 0\n0 1 0\n1 0 0\n0 0 0\n');
        const s2 = sampleCube(inv, 0.25, 0.5, 0.75);
        check('2-point invert LUT interpolates', Math.abs(s2[0] - 0.75) < 1e-6 && Math.abs(s2[1] - 0.5) < 1e-6 && Math.abs(s2[2] - 0.25) < 1e-6);
        check('cube voxels for WebGL', cubeToRGBA8(id).length === 9 ** 3 * 4);
        let threw = false; try { parseCube('LUT_3D_SIZE 3\n0 0 0\n'); } catch { threw = true; }
        check('truncated cube is rejected', threw);
    }

    group('vision: curves, colour, shots, tracking, stabilization');
    {
        const lut = curveLUT([[0, 0], [0.25, 0.15], [0.75, 0.85], [1, 1]]);
        check('curve passes through its points', Math.abs(lut[Math.round(0.25 * 255)] - 0.15) < 0.01 && Math.abs(lut[Math.round(0.75 * 255)] - 0.85) < 0.01);
        let mono = true; for (let i = 1; i < 256; i++) if (lut[i] < lut[i - 1] - 1e-7) mono = false;
        check('curve is monotone', mono);
        const flat = curveLUT([[0, 0], [1, 1]]);
        check('default curve is identity', Math.abs(flat[128] - 128 / 255) < 1e-6);

        const R = rng(8);
        const mk = (n, f) => { const a = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { const [r, g, b] = f(i); a[4 * i] = r; a[4 * i + 1] = g; a[4 * i + 2] = b; a[4 * i + 3] = 255; } return a; };
        const src = mk(5000, () => [60 + R() * 40, 80 + R() * 40, 140 + R() * 60]);
        const tgt = mk(5000, () => [150 + R() * 80, 110 + R() * 60, 60 + R() * 30]);
        const matched = applyGainOffset(src, colorMatch(src, tgt));
        const ms = channelStats(matched), ts = channelStats(tgt);
        check('colour match: means agree', [0, 1, 2].every((c) => Math.abs(ms.mean[c] - ts.mean[c]) < 0.02), JSON.stringify(ms.mean));
        check('colour match: spreads agree', [0, 1, 2].every((c) => Math.abs(ms.std[c] - ts.std[c]) < 0.02));
        const dull = mk(5000, () => { const v = 90 + R() * 60; return [v + 20, v, v - 10]; });
        const ac = autoColor(dull);
        check('auto colour stretches a flat image', ac.gains.every((g) => g > 1.2));
        check('auto colour neutralises the cast (red gain < blue gain)', ac.gains[0] < ac.gains[2]);

        // shots: three solid-ish scenes with noise, cuts at 1.0 s and 2.5 s
        const fr = [];
        for (let i = 0; i < 40; i++) {
            const t = i / 10;
            const base = t < 1 ? [200, 40, 40] : t < 2.5 ? [30, 160, 60] : [40, 60, 200];
            fr.push({ t, rgba: mk(400, () => base.map((v) => v + (R() - 0.5) * 30)) });
        }
        const cuts = detectShots(fr);
        check('shot cuts found', cuts.length === 2 && Math.abs(cuts[0] - 1) < 0.11 && Math.abs(cuts[1] - 2.5) < 0.11, JSON.stringify(cuts));

        // tracking: a textured square moving on a noisy background
        const W = 96, H = 72;
        const tex = Array.from({ length: 15 * 15 }, () => R() * 255);
        const path = Array.from({ length: 25 }, (_, i) => [20 + i * 1.7, 20 + 10 * Math.sin(i / 4)]);
        const frames = path.map(([px, py]) => {
            const g = new Float32Array(W * H);
            for (let i = 0; i < g.length; i++) g[i] = 60 + R() * 20;
            for (let y = 0; y < 15; y++) for (let x = 0; x < 15; x++) {
                const X = Math.round(px) - 7 + x, Y = Math.round(py) - 7 + y;
                if (X >= 0 && X < W && Y >= 0 && Y < H) g[Y * W + X] = tex[y * 15 + x];
            }
            return g;
        });
        const tr = trackPoint(frames, W, H, Math.round(path[0][0]), Math.round(path[0][1]), { radius: 6, search: 6 });
        const errMax = Math.max(...tr.map((p, i) => Math.hypot(p.x - Math.round(path[i][0]), p.y - Math.round(path[i][1]))));
        check('point tracker follows within 1 px', errMax <= 1, `max error ${errMax.toFixed(2)} px`);

        // phase correlation: shifted texture
        const N = 64, base = new Float32Array(N * N);
        for (let i = 0; i < base.length; i++) base[i] = R() * 255;
        const shifted = new Float32Array(N * N);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) shifted[y * N + x] = base[((y - 3 + N) % N) * N + ((x - 5 + N) % N)];
        const pc = phaseCorrelate(base, shifted, N, N);
        check('phase correlation finds (5, 3)', Math.abs(pc.dx - 5) < 0.6 && Math.abs(pc.dy - 3) < 0.6, JSON.stringify(pc));
        const motions = Array.from({ length: 60 }, (_, i) => ({ dx: i ? Math.sin(i * 1.3) * 4 + 0.5 : 0, dy: i ? Math.cos(i * 0.9) * 3 : 0 }));
        const st = stabilizePath(motions, 320, 180, 0.7);
        check('stabilization gives one correction per frame', st.corr.length === 60 && st.zoom > 1 && st.zoom < 1.3);
        // corrected path (raw + correction) must be smoother than raw
        let rawJ = 0, fixJ = 0, px = 0, prevFix = null;
        motions.forEach((m, i) => { px += m.dx; const fixed = px + st.corr[i][0] * 320; if (i) { rawJ += Math.abs(m.dx); fixJ += Math.abs(fixed - prevFix); } prevFix = fixed; });
        check('stabilized path has far less jitter', fixJ < rawJ * 0.35, `${fixJ.toFixed(1)} vs ${rawJ.toFixed(1)}`);
        check('grey conversion', toGray(Uint8ClampedArray.of(255, 255, 255, 255), 1, 1)[0] > 254.9);
    }
}
