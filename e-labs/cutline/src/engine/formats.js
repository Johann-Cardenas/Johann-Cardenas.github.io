/* ============================================================
   Cutline — small file formats written by hand:
   GIF89a (animated), WAV (PCM), ZIP (stored), .cube LUTs.

   Each is a few dozen lines when written to its specification, and
   each is checked by the suite against an independent reader or a
   published check value (CRC-32 of "123456789" is 0xCBF43926).
   ============================================================ */

/* ---------------- CRC-32 / ZIP ---------------- */

const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    return t;
})();

export function crc32(bytes, crc = 0) {
    let c = crc ^ 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

/** Store-only ZIP. files: [{name, data:Uint8Array}] */
export function zipStore(files, date = new Date()) {
    const enc = new TextEncoder();
    const dosTime = ((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)) & 0xffff;
    const dosDate = (((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff;
    const parts = [], central = [];
    let offset = 0;
    for (const f of files) {
        const name = enc.encode(f.name);
        const crc = crc32(f.data);
        const lh = new DataView(new ArrayBuffer(30));
        lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
        lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true);
        lh.setUint32(14, crc, true); lh.setUint32(18, f.data.length, true); lh.setUint32(22, f.data.length, true);
        lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
        parts.push(new Uint8Array(lh.buffer), name, f.data);
        const ch = new DataView(new ArrayBuffer(46));
        ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
        ch.setUint16(10, 0, true); ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true);
        ch.setUint32(16, crc, true); ch.setUint32(20, f.data.length, true); ch.setUint32(24, f.data.length, true);
        ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
        central.push(new Uint8Array(ch.buffer), name);
        offset += 30 + name.length + f.data.length;
    }
    const cdSize = central.reduce((s, b) => s + b.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return concatBytes([...parts, ...central, new Uint8Array(end.buffer)]);
}

export function concatBytes(list) {
    const n = list.reduce((s, b) => s + b.length, 0);
    const out = new Uint8Array(n);
    let p = 0;
    for (const b of list) { out.set(b, p); p += b.length; }
    return out;
}

/* ---------------- WAV ---------------- */

/** 16-bit PCM WAV from float channels (clipped, TPDF-dithered). */
export function encodeWAV(channels, sr) {
    const n = channels[0].length, ch = channels.length;
    const buf = new ArrayBuffer(44 + n * ch * 2);
    const dv = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); dv.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true);
    dv.setUint32(24, sr, true); dv.setUint32(28, sr * ch * 2, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true);
    str(36, 'data'); dv.setUint32(40, n * ch * 2, true);
    let p = 44, seed = 22222;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < n; i++) {
        for (let c = 0; c < ch; c++) {
            const d = (rnd() - rnd()) / 32768;
            const v = Math.max(-1, Math.min(1, channels[c][i] + d));
            dv.setInt16(p, Math.round(v < 0 ? v * 32768 : v * 32767), true);
            p += 2;
        }
    }
    return new Uint8Array(buf);
}

export function decodeWAV(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let p = 12, fmt = null, data = null;
    while (p + 8 <= bytes.length) {
        const id = String.fromCharCode(...bytes.subarray(p, p + 4));
        const size = dv.getUint32(p + 4, true);
        if (id === 'fmt ') fmt = { ch: dv.getUint16(p + 10, true), sr: dv.getUint32(p + 12, true), bits: dv.getUint16(p + 22, true) };
        if (id === 'data') data = { start: p + 8, size };
        p += 8 + size + (size & 1);
    }
    const n = data.size / (fmt.ch * 2);
    const chans = Array.from({ length: fmt.ch }, () => new Float32Array(n));
    for (let i = 0; i < n; i++) for (let c = 0; c < fmt.ch; c++) chans[c][i] = dv.getInt16(data.start + (i * fmt.ch + c) * 2, true) / 32768;
    return { channels: chans, sr: fmt.sr };
}

/* ---------------- GIF89a ---------------- */

/** Median-cut palette from RGBA pixels (sampled). */
export function medianCut(pixels, maxColors = 256, sampleStep = 4) {
    const pts = [];
    for (let i = 0; i < pixels.length; i += 4 * sampleStep) pts.push([pixels[i], pixels[i + 1], pixels[i + 2]]);
    if (!pts.length) return [[0, 0, 0]];
    const boxes = [pts];
    while (boxes.length < maxColors) {
        // split the box with the widest channel range (weighted by count)
        let bi = -1, bestScore = 0, bestCh = 0;
        boxes.forEach((b, i) => {
            if (b.length < 2) return;
            for (let c = 0; c < 3; c++) {
                let lo = 255, hi = 0;
                for (const p of b) { if (p[c] < lo) lo = p[c]; if (p[c] > hi) hi = p[c]; }
                const s = (hi - lo) * Math.sqrt(b.length);
                if (s > bestScore) { bestScore = s; bi = i; bestCh = c; }
            }
        });
        if (bi < 0 || bestScore === 0) break;
        const b = boxes[bi].sort((x, y) => x[bestCh] - y[bestCh]);
        const mid = b.length >> 1;
        boxes.splice(bi, 1, b.slice(0, mid), b.slice(mid));
    }
    return boxes.map((b) => {
        const s = [0, 0, 0];
        for (const p of b) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; }
        return s.map((v) => Math.round(v / b.length));
    });
}

/** Index an RGBA frame against a palette with a 5-5-5 lookup cache and
    optional Floyd–Steinberg (serpentine) dithering. */
export function indexFrame(rgba, w, h, palette, dither = true) {
    const out = new Uint8Array(w * h);
    const cache = new Int16Array(32768).fill(-1);
    const nearest = (r, g, b) => {
        const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        if (!dither && cache[key] >= 0) return cache[key];
        let bi = 0, bd = Infinity;
        for (let i = 0; i < palette.length; i++) {
            const p = palette[i];
            const d = (p[0] - r) ** 2 * 0.3 + (p[1] - g) ** 2 * 0.59 + (p[2] - b) ** 2 * 0.11;
            if (d < bd) { bd = d; bi = i; }
        }
        if (!dither) cache[key] = bi;
        return bi;
    };
    if (!dither) {
        for (let i = 0; i < w * h; i++) out[i] = nearest(rgba[4 * i], rgba[4 * i + 1], rgba[4 * i + 2]);
        return out;
    }
    const err = new Float32Array(w * h * 3);
    const near = new Map();
    for (let y = 0; y < h; y++) {
        const ltr = y % 2 === 0;
        for (let k = 0; k < w; k++) {
            const x = ltr ? k : w - 1 - k;
            const i = y * w + x;
            const r = Math.max(0, Math.min(255, rgba[4 * i] + err[3 * i]));
            const g = Math.max(0, Math.min(255, rgba[4 * i + 1] + err[3 * i + 1]));
            const b = Math.max(0, Math.min(255, rgba[4 * i + 2] + err[3 * i + 2]));
            const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
            let idx = near.get(key);
            if (idx === undefined) { idx = nearest(r, g, b); near.set(key, idx); }
            out[i] = idx;
            const p = palette[idx];
            const er = r - p[0], eg = g - p[1], eb = b - p[2];
            const spread = (dx, dy, f) => {
                const xx = x + (ltr ? dx : -dx), yy = y + dy;
                if (xx < 0 || xx >= w || yy >= h) return;
                const j = 3 * (yy * w + xx);
                err[j] += er * f; err[j + 1] += eg * f; err[j + 2] += eb * f;
            };
            spread(1, 0, 7 / 16); spread(-1, 1, 3 / 16); spread(0, 1, 5 / 16); spread(1, 1, 1 / 16);
        }
    }
    return out;
}

function lzw(indices, minCode = 8) {
    const clear = 1 << minCode, eoi = clear + 1;
    const out = [];
    let cur = 0, bits = 0;
    let size = minCode + 1;
    const emit = (code) => {
        cur |= code << bits; bits += size;
        while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; }
    };
    let dict = new Map();
    let next = eoi + 1;
    emit(clear);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
        const k = indices[i];
        const key = prefix * 4096 + k;
        const hit = dict.get(key);
        if (hit !== undefined) { prefix = hit; continue; }
        emit(prefix);
        if (next < 4096) {
            dict.set(key, next++);
            if (next > (1 << size) && size < 12) size++;
        } else {
            emit(clear);
            dict = new Map(); next = eoi + 1; size = minCode + 1;
        }
        prefix = k;
    }
    emit(prefix);
    emit(eoi);
    if (bits > 0) out.push(cur & 255);
    return out;
}

/**
 * frames: [{ rgba, delay }] (delay in seconds), all w x h.
 * @returns {Uint8Array}
 */
export function encodeGIF(frames, w, h, { loop = 0, dither = true, colors = 256 } = {}) {
    // one global palette from a sample of every frame keeps colors stable
    const sample = [];
    const stride = Math.max(1, Math.floor(frames.length / 12));
    for (let f = 0; f < frames.length; f += stride) {
        const px = frames[f].rgba;
        for (let i = 0; i < px.length; i += 4 * 7) sample.push(px[i], px[i + 1], px[i + 2], 255);
    }
    let palette = medianCut(Uint8Array.from(sample), colors, 1);
    while (palette.length < 256) palette.push([0, 0, 0]);
    palette = palette.slice(0, 256);
    const bytes = [];
    const u16 = (v) => bytes.push(v & 255, (v >> 8) & 255);
    for (const c of 'GIF89a') bytes.push(c.charCodeAt(0));
    u16(w); u16(h); bytes.push(0xf7, 0, 0);
    for (const p of palette) bytes.push(p[0], p[1], p[2]);
    bytes.push(0x21, 0xff, 0x0b); for (const c of 'NETSCAPE2.0') bytes.push(c.charCodeAt(0));
    bytes.push(3, 1); u16(loop); bytes.push(0);
    let carry = 0;
    for (const fr of frames) {
        const exact = fr.delay * 100 + carry;
        const cs = Math.max(2, Math.round(exact));
        carry = exact - cs;
        bytes.push(0x21, 0xf9, 4, 0x04, cs & 255, (cs >> 8) & 255, 0, 0);
        bytes.push(0x2c); u16(0); u16(0); u16(w); u16(h); bytes.push(0);
        const idx = indexFrame(fr.rgba, w, h, palette, dither);
        bytes.push(8);
        const data = lzw(idx, 8);
        for (let i = 0; i < data.length; i += 255) {
            const n = Math.min(255, data.length - i);
            bytes.push(n);
            for (let k = 0; k < n; k++) bytes.push(data[i + k]);
        }
        bytes.push(0);
    }
    bytes.push(0x3b);
    return Uint8Array.from(bytes);
}

/* ---------------- .cube 3D LUTs ---------------- */

/** Parse an Adobe/Resolve .cube file (3D only). Red varies fastest. */
export function parseCube(text) {
    let size = 0, title = '', dmin = [0, 0, 0], dmax = [1, 1, 1];
    const vals = [];
    for (const raw of String(text).split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const parts = line.split(/\s+/);
        const key = parts[0].toUpperCase();
        if (key === 'TITLE') { title = line.slice(5).trim().replace(/^"|"$/g, ''); continue; }
        if (key === 'LUT_3D_SIZE') { size = +parts[1]; continue; }
        if (key === 'LUT_1D_SIZE') throw new Error('1D LUTs are not supported; export a 3D .cube');
        if (key === 'DOMAIN_MIN') { dmin = parts.slice(1, 4).map(Number); continue; }
        if (key === 'DOMAIN_MAX') { dmax = parts.slice(1, 4).map(Number); continue; }
        if (/^[A-Z_]+$/.test(key)) continue;
        const v = parts.slice(0, 3).map(Number);
        if (v.length === 3 && v.every(Number.isFinite)) vals.push(...v);
    }
    if (!(size >= 2 && size <= 256)) throw new Error('missing or invalid LUT_3D_SIZE');
    if (vals.length !== size * size * size * 3) throw new Error(`expected ${size ** 3} entries, found ${vals.length / 3}`);
    return { title, size, domainMin: dmin, domainMax: dmax, data: Float32Array.from(vals) };
}

/** Trilinear lookup (inputs 0..1 in the domain). */
export function sampleCube(lut, r, g, b) {
    const n = lut.size;
    const norm = (v, i) => Math.max(0, Math.min(1, (v - lut.domainMin[i]) / (lut.domainMax[i] - lut.domainMin[i])));
    const fx = norm(r, 0) * (n - 1), fy = norm(g, 1) * (n - 1), fz = norm(b, 2) * (n - 1);
    const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
    const x1 = Math.min(n - 1, x0 + 1), y1 = Math.min(n - 1, y0 + 1), z1 = Math.min(n - 1, z0 + 1);
    const dx = fx - x0, dy = fy - y0, dz = fz - z0;
    const at = (x, y, z, c) => lut.data[3 * (x + n * (y + n * z)) + c];
    const out = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
        const c00 = at(x0, y0, z0, c) * (1 - dx) + at(x1, y0, z0, c) * dx;
        const c10 = at(x0, y1, z0, c) * (1 - dx) + at(x1, y1, z0, c) * dx;
        const c01 = at(x0, y0, z1, c) * (1 - dx) + at(x1, y0, z1, c) * dx;
        const c11 = at(x0, y1, z1, c) * (1 - dx) + at(x1, y1, z1, c) * dx;
        out[c] = (c00 * (1 - dy) + c10 * dy) * (1 - dz) + (c01 * (1 - dy) + c11 * dy) * dz;
    }
    return out;
}

/** RGBA8 voxel data for a WebGL2 3D texture (same R-fastest order). */
export function cubeToRGBA8(lut) {
    const n = lut.size ** 3, out = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
        for (let c = 0; c < 3; c++) out[4 * i + c] = Math.round(Math.max(0, Math.min(1, lut.data[3 * i + c])) * 255);
        out[4 * i + 3] = 255;
    }
    return out;
}

export function identityCube(size = 17) {
    const data = new Float32Array(size ** 3 * 3);
    let k = 0;
    for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
        data[k++] = r / (size - 1); data[k++] = g / (size - 1); data[k++] = b / (size - 1);
    }
    return { title: 'identity', size, domainMin: [0, 0, 0], domainMax: [1, 1, 1], data };
}

export function cubeToText(lut) {
    const lines = [`TITLE "${lut.title || 'Cutline'}"`, `LUT_3D_SIZE ${lut.size}`];
    for (let i = 0; i < lut.data.length; i += 3) lines.push(`${lut.data[i].toFixed(6)} ${lut.data[i + 1].toFixed(6)} ${lut.data[i + 2].toFixed(6)}`);
    return lines.join('\n') + '\n';
}
