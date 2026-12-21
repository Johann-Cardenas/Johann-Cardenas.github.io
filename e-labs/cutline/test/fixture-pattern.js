/* Cutline — the test pattern used by the camera-like export fixtures.

   A pure function (no canvas), so Node can render frames for ffmpeg
   (test/make-fixtures.mjs) and the browser harness can draw the exact
   same frame as the ideal reference. Every frame carries its index as a
   barcode in the same place as the harness's own pattern, so
   readBarcode() works on both. */

export const BITS = 14;

/** Frame k at w×h as RGB (3 bytes/pixel) or RGBA. */
export function renderFrame(k, w, h, rgba = false) {
    const ch = rgba ? 4 : 3;
    const px = new Uint8ClampedArray(w * h * ch);
    const ph = k * 0.07;
    // background: a slow diagonal colour wave that moves every frame
    for (let y = 0; y < h; y++) {
        const fy = y / h;
        for (let x = 0; x < w; x++) {
            const fx = x / w, o = (y * w + x) * ch;
            const t = fx * 2.1 + fy * 3.3 + ph;
            px[o] = 70 + 50 * Math.sin(t);
            px[o + 1] = 80 + 45 * Math.sin(t + 2.1);
            px[o + 2] = 95 + 50 * Math.sin(t + 4.2);
            if (rgba) px[o + 3] = 255;
        }
    }
    const fill = (x0, y0, x1, y1, r, g, b) => {
        x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(w, Math.round(x1)); y1 = Math.min(h, Math.round(y1));
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = (y * w + x) * ch; px[o] = r; px[o + 1] = g; px[o + 2] = b; }
    };
    // barcode: guard pair then BITS bits, as in export-harness.js
    const bw = w / (BITS + 2), by0 = h * 0.03, bh = h * 0.05;
    fill(0, by0, bw, by0 + bh, 255, 255, 255);
    fill(bw, by0, 2 * bw, by0 + bh, 0, 0, 0);
    for (let i = 0; i < BITS; i++) { const on = (k >> (BITS - 1 - i)) & 1; fill((i + 2) * bw, by0, (i + 3) * bw, by0 + bh, on ? 255 : 0, on ? 255 : 0, on ? 255 : 0); }
    // detail band: fixed fine stripes on the left (scaling/aliasing), a moving fine sinusoid on the right (motion detail)
    const dy0 = Math.round(h * 0.32), dy1 = Math.round(h * 0.58), third = (dy1 - dy0) / 3;
    for (let y = dy0; y < dy1; y++) {
        const period = y < dy0 + third ? 4 : y < dy0 + 2 * third ? 8 : 16;
        for (let x = 0; x < w; x++) {
            const o = (y * w + x) * ch;
            let v;
            if (x < w / 2) v = Math.floor(x / (period / 2)) % 2 ? 230 : 25;
            else v = 128 + 100 * Math.sin((x * 0.35 + y * 0.2) - k * 0.9);
            px[o] = px[o + 1] = px[o + 2] = v;
        }
    }
    // a box moving 1/60 of the width per frame: judders if frames repeat or skip
    const bx = ((k * w) / 60) % w;
    fill(bx, h * 0.82, bx + w * 0.08, h * 0.9, 255, 212, 0);
    return px;
}
