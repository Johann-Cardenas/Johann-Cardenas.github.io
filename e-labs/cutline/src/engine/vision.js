/* ============================================================
   Cutline — image analysis on small frames: curves, auto colour,
   colour matching, shot detection, point tracking, stabilization.

   Everything here works on plain RGBA / grey arrays at analysis size
   (a few hundred pixels wide), so it is testable in Node and cheap in
   the browser. The browser side only decodes and downsizes frames.
   ============================================================ */

import { fft } from './fft.js';
import { clamp } from './util.js';

/* ---------------- curves ---------------- */

/** Monotone cubic (Fritsch–Carlson) through control points; returns a
    256-entry lookup table. Monotone so a curve never folds back and
    inverts tones between two points. */
export function curveLUT(points, size = 256) {
    const pts = [...points].map(([x, y]) => [clamp(x, 0, 1), clamp(y, 0, 1)]).sort((a, b) => a[0] - b[0]);
    if (pts[0][0] > 0) pts.unshift([0, pts[0][1]]);
    if (pts[pts.length - 1][0] < 1) pts.push([1, pts[pts.length - 1][1]]);
    const n = pts.length;
    const dx = [], dy = [], m = [];
    for (let i = 0; i < n - 1; i++) { dx.push(pts[i + 1][0] - pts[i][0] || 1e-9); dy.push(pts[i + 1][1] - pts[i][1]); m.push(dy[i] / dx[i]); }
    const t = new Array(n);
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
        if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
        const a = t[i] / m[i], b = t[i + 1] / m[i];
        const h = a * a + b * b;
        if (h > 9) { const s = 3 / Math.sqrt(h); t[i] = s * a * m[i]; t[i + 1] = s * b * m[i]; }
    }
    const out = new Float32Array(size);
    let seg = 0;
    for (let k = 0; k < size; k++) {
        const x = k / (size - 1);
        while (seg < n - 2 && x > pts[seg + 1][0]) seg++;
        const h = dx[seg], u = (x - pts[seg][0]) / h;
        const h00 = 2 * u ** 3 - 3 * u ** 2 + 1, h10 = u ** 3 - 2 * u ** 2 + u, h01 = -2 * u ** 3 + 3 * u ** 2, h11 = u ** 3 - u ** 2;
        out[k] = clamp(h00 * pts[seg][1] + h10 * h * t[seg] + h01 * pts[seg + 1][1] + h11 * h * t[seg + 1], 0, 1);
    }
    return out;
}

/* ---------------- statistics ---------------- */

export function channelStats(rgba) {
    const n = rgba.length / 4;
    const mean = [0, 0, 0], sq = [0, 0, 0];
    const hist = new Uint32Array(256);
    for (let i = 0; i < rgba.length; i += 4) {
        for (let c = 0; c < 3; c++) { const v = rgba[i + c] / 255; mean[c] += v; sq[c] += v * v; }
        hist[Math.round(0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2])]++;
    }
    const std = [0, 0, 0];
    for (let c = 0; c < 3; c++) { mean[c] /= n; std[c] = Math.sqrt(Math.max(0, sq[c] / n - mean[c] ** 2)); }
    const pct = (p) => { let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= p * n) return i / 255; } return 1; };
    return { mean, std, lo: pct(0.005), hi: pct(0.995), median: pct(0.5) };
}

/** One-tap enhance: stretch levels to the 0.5–99.5 percentiles and pull the
    average toward neutral grey (grey-world white balance, half strength).
    Returns per-channel gain/offset suitable for the grade's wheels. */
export function autoColor(rgba) {
    const s = channelStats(rgba);
    const range = Math.max(0.15, s.hi - s.lo);
    const g = 1 / range;
    const lum = (s.mean[0] + s.mean[1] + s.mean[2]) / 3;
    const gains = s.mean.map((m) => clamp(1 + 0.5 * ((lum / Math.max(1e-3, m)) - 1), 0.75, 1.33) * g);
    const offsets = gains.map((gg) => -s.lo * gg);
    return { gains, offsets, exposureHint: clamp(Math.log2(0.45 / Math.max(0.05, s.median)) * 0.5, -1, 1) };
}

/** Statistical colour match (per-channel mean and standard deviation, a
    Reinhard-style transfer done in RGB). out = (in - μs) σt/σs + μt  */
export function colorMatch(sourceRGBA, targetRGBA) {
    const s = channelStats(sourceRGBA), t = channelStats(targetRGBA);
    const gains = [0, 1, 2].map((c) => clamp(t.std[c] / Math.max(1e-3, s.std[c]), 0.4, 2.5));
    const offsets = [0, 1, 2].map((c) => t.mean[c] - s.mean[c] * gains[c]);
    return { gains, offsets };
}

export function applyGainOffset(rgba, { gains, offsets }) {
    const out = new Uint8ClampedArray(rgba.length);
    for (let i = 0; i < rgba.length; i += 4) {
        for (let c = 0; c < 3; c++) out[i + c] = Math.round(clamp((rgba[i + c] / 255) * gains[c] + offsets[c], 0, 1) * 255);
        out[i + 3] = rgba[i + 3];
    }
    return out;
}

/* ---------------- shot detection ---------------- */

/** 4x4x4 RGB histogram, normalized. */
export function colorHistogram(rgba) {
    const h = new Float32Array(64);
    let n = 0;
    for (let i = 0; i < rgba.length; i += 4) { h[((rgba[i] >> 6) << 4) | ((rgba[i + 1] >> 6) << 2) | (rgba[i + 2] >> 6)]++; n++; }
    for (let i = 0; i < 64; i++) h[i] /= n || 1;
    return h;
}

const chi2 = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i], m = a[i] + b[i]; if (m > 0) s += (d * d) / m; } return s / 2; };

/**
 * Cuts from a sequence of sampled frames: [{t, rgba}] at a fixed rate.
 * A cut is a frame-to-frame histogram distance that stands well above its
 * neighbourhood (mean + k·σ over ±1 s) and above an absolute floor, with a
 * minimum shot length. Returns cut times (the first frame of each new shot).
 */
export function detectShots(frames, { threshold = 0.35, k = 3, minShot = 0.6 } = {}) {
    if (frames.length < 3) return [];
    const hs = frames.map((f) => colorHistogram(f.rgba));
    const d = [0];
    for (let i = 1; i < hs.length; i++) d.push(chi2(hs[i - 1], hs[i]));
    const dt = frames[1].t - frames[0].t;
    const W = Math.max(2, Math.round(1 / dt));
    const cuts = [];
    let last = -Infinity;
    for (let i = 1; i < d.length; i++) {
        let s = 0, s2 = 0, c = 0;
        for (let j = Math.max(1, i - W); j <= Math.min(d.length - 1, i + W); j++) { if (j === i) continue; s += d[j]; s2 += d[j] * d[j]; c++; }
        const m = s / (c || 1), sd = Math.sqrt(Math.max(0, s2 / (c || 1) - m * m));
        if (d[i] > threshold && d[i] > m + k * sd && frames[i].t - last >= minShot) { cuts.push(frames[i].t); last = frames[i].t; }
    }
    return cuts;
}

/* ---------------- tracking ---------------- */

export function toGray(rgba, w, h) {
    const g = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = 0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2];
    return g;
}

/** Normalized cross-correlation template tracker.
    frames: grey Float32Array[] (w x h). Returns [{x, y, score}] per frame
    in pixels. The template is refreshed slowly (10%) so it follows gradual
    appearance changes without drifting off the target. */
export function trackPoint(frames, w, h, x0, y0, { radius = 10, search = 18 } = {}) {
    const R = radius, S = search;
    const size = 2 * R + 1;
    let tpl = new Float32Array(size * size);
    const grab = (g, cx, cy, out) => {
        for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
            const x = clamp(Math.round(cx) + dx, 0, w - 1), y = clamp(Math.round(cy) + dy, 0, h - 1);
            out[(dy + R) * size + (dx + R)] = g[y * w + x];
        }
        return out;
    };
    grab(frames[0], x0, y0, tpl);
    const path = [{ x: x0, y: y0, score: 1 }];
    let cx = x0, cy = y0, vx = 0, vy = 0;
    const patch = new Float32Array(size * size);
    for (let f = 1; f < frames.length; f++) {
        const g = frames[f];
        let tm = 0; for (const v of tpl) tm += v; tm /= tpl.length;
        let ts = 0; for (const v of tpl) ts += (v - tm) ** 2; ts = Math.sqrt(ts) || 1;
        let best = -2, bx = cx, by = cy;
        const px = cx + vx, py = cy + vy;   // constant-velocity prediction
        const score = (sx, sy) => {
            grab(g, sx, sy, patch);
            let pm = 0; for (const v of patch) pm += v; pm /= patch.length;
            let num = 0, ps = 0;
            for (let i = 0; i < patch.length; i++) { const a = patch[i] - pm; num += a * (tpl[i] - tm); ps += a * a; }
            return num / (Math.sqrt(ps) * ts || 1);
        };
        const grid = [];
        for (let dy = -S; dy <= S; dy += 1) for (let dx = -S; dx <= S; dx += 1) grid.push([dx, dy]);
        for (const [dx, dy] of grid) {
            const s = score(px + dx, py + dy);
            if (s > best) { best = s; bx = Math.round(px + dx); by = Math.round(py + dy); }
        }
        // sub-pixel refinement by fitting parabolas on the NCC surface
        const sxm = score(bx - 1, by), sxp = score(bx + 1, by), sym = score(bx, by - 1), syp = score(bx, by + 1);
        const ox = (sxm - sxp) / (2 * (sxm - 2 * best + sxp) || 1), oy = (sym - syp) / (2 * (sym - 2 * best + syp) || 1);
        const nx = bx + clamp(ox, -0.5, 0.5), ny = by + clamp(oy, -0.5, 0.5);
        vx = nx - cx; vy = ny - cy; cx = nx; cy = ny;
        path.push({ x: cx, y: cy, score: best });
        const fresh = grab(g, cx, cy, new Float32Array(size * size));
        if (best > 0.6) for (let i = 0; i < tpl.length; i++) tpl[i] = 0.9 * tpl[i] + 0.1 * fresh[i];
    }
    return path;
}

/** Global translation between two grey frames by phase correlation.
    Frames are cropped/padded to a power-of-two square. Returns {dx, dy}
    such that b(x) ≈ a(x - d). */
export function phaseCorrelate(a, b, w, h) {
    const N = 1 << Math.floor(Math.log2(Math.min(w, h)));
    const ox = (w - N) >> 1, oy = (h - N) >> 1;
    const ar = new Float64Array(N * N), ai = new Float64Array(N * N), br = new Float64Array(N * N), bi = new Float64Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const win = (0.5 - 0.5 * Math.cos(2 * Math.PI * x / N)) * (0.5 - 0.5 * Math.cos(2 * Math.PI * y / N));
        ar[y * N + x] = a[(y + oy) * w + x + ox] * win;
        br[y * N + x] = b[(y + oy) * w + x + ox] * win;
    }
    fft2(ar, ai, N, false); fft2(br, bi, N, false);
    for (let i = 0; i < N * N; i++) {
        // cross-power spectrum B * conj(A), normalized
        const re = br[i] * ar[i] + bi[i] * ai[i];
        const im = bi[i] * ar[i] - br[i] * ai[i];
        const m = Math.hypot(re, im) || 1;
        ar[i] = re / m; ai[i] = im / m;
    }
    fft2(ar, ai, N, true);
    let best = 0, bv = -Infinity;
    for (let i = 0; i < N * N; i++) if (ar[i] > bv) { bv = ar[i]; best = i; }
    let px = best % N, py = Math.floor(best / N);
    const at = (x, y) => ar[((y + N) % N) * N + ((x + N) % N)];
    const sx = (at(px - 1, py) - at(px + 1, py)) / (2 * (at(px - 1, py) - 2 * bv + at(px + 1, py)) || 1);
    const sy = (at(px, py - 1) - at(px, py + 1)) / (2 * (at(px, py - 1) - 2 * bv + at(px, py + 1)) || 1);
    let dx = px + clamp(sx, -0.5, 0.5), dy = py + clamp(sy, -0.5, 0.5);
    if (dx > N / 2) dx -= N;
    if (dy > N / 2) dy -= N;
    return { dx, dy, peak: bv / (N * N) };
}

function fft2(re, im, N, inverse) {
    const rr = new Float64Array(N), ii = new Float64Array(N);
    for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) { rr[x] = re[y * N + x]; ii[x] = im[y * N + x]; }
        fft(rr, ii, inverse);
        for (let x = 0; x < N; x++) { re[y * N + x] = rr[x]; im[y * N + x] = ii[x]; }
    }
    for (let x = 0; x < N; x++) {
        for (let y = 0; y < N; y++) { rr[y] = re[y * N + x]; ii[y] = im[y * N + x]; }
        fft(rr, ii, inverse);
        for (let y = 0; y < N; y++) { re[y * N + x] = rr[y]; im[y * N + x] = ii[y]; }
    }
}

/** Stabilization from per-frame global motion: integrate the shake into a
    camera path, smooth it with a Gaussian (sigma grows with strength), and
    return the correction for each frame plus the zoom that hides the
    borders the correction reveals. Units: fractions of frame width/height. */
export function stabilizePath(motions, w, h, strength = 0.6) {
    const n = motions.length;
    const px = new Float64Array(n), py = new Float64Array(n);
    for (let i = 1; i < n; i++) { px[i] = px[i - 1] + motions[i].dx; py[i] = py[i - 1] + motions[i].dy; }
    const sigma = 2 + 18 * clamp(strength, 0, 1);
    const R = Math.ceil(3 * sigma);
    const smooth = (p) => {
        const out = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            let s = 0, ws = 0;
            for (let k = -R; k <= R; k++) {
                const j = clamp(i + k, 0, n - 1);
                const g = Math.exp(-(k * k) / (2 * sigma * sigma));
                s += p[j] * g; ws += g;
            }
            out[i] = s / ws;
        }
        return out;
    };
    const sx = smooth(px), sy = smooth(py);
    const corr = [];
    let maxX = 0, maxY = 0;
    for (let i = 0; i < n; i++) {
        const cx = (sx[i] - px[i]) / w, cy = (sy[i] - py[i]) / h;
        corr.push([+cx.toFixed(5), +cy.toFixed(5)]);
        maxX = Math.max(maxX, Math.abs(cx)); maxY = Math.max(maxY, Math.abs(cy));
    }
    const zoom = 1 + 2 * Math.max(maxX, maxY) + 0.01;
    return { corr, zoom: +zoom.toFixed(4) };
}
