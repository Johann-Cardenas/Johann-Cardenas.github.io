/* ============================================================
   Stride Lab — what the phone wrote about how it filmed.

   A slow-motion clip can be stored two ways. Either every frame
   keeps its real time (240 frames in one second), and nothing is
   needed; or the clip is already stretched, 240 frames laid out
   over eight seconds at 30 fps. In the second kind every time in
   the file is eight times too long, and a runner measures at a
   cadence of 22. Android phones note the filming rate in the
   movie's metadata, so that case can be undone without asking.
   ============================================================ */

/** Child boxes of [start, end): {type, start, end} of each payload. */
function boxes(dv, start, end) {
    const out = [];
    let p = start;
    while (p + 8 <= end) {
        let size = dv.getUint32(p), head = 8;
        if (size === 1 && p + 16 <= end) { size = Number(dv.getBigUint64(p + 8)); head = 16; }
        else if (size === 0) size = end - p;
        if (size < head || p + size > end) break;
        out.push({ type: String.fromCharCode(dv.getUint8(p + 4), dv.getUint8(p + 5), dv.getUint8(p + 6), dv.getUint8(p + 7)), start: p + head, end: p + size });
        p += size;
    }
    return out;
}

/**
 * Frames per second the camera filmed at, if the file says so.
 * @param {ArrayBuffer} buffer
 * @returns {number|null}
 */
export function filmedFps(buffer) {
    try {
        const dv = new DataView(buffer);
        const moov = boxes(dv, 0, dv.byteLength).find(b => b.type === 'moov');
        const meta = moov && boxes(dv, moov.start, moov.end).find(b => b.type === 'meta');
        if (!meta) return null;
        /* QuickTime writes this box plain, ISO files with four extra bytes */
        let kids = boxes(dv, meta.start, meta.end);
        if (!kids.some(b => b.type === 'keys')) kids = boxes(dv, meta.start + 4, meta.end);
        const keys = kids.find(b => b.type === 'keys'), ilst = kids.find(b => b.type === 'ilst');
        if (!keys || !ilst) return null;
        const count = Math.min(256, dv.getUint32(keys.start + 4));
        let p = keys.start + 8, index = 0;
        for (let i = 1; i <= count && p + 8 <= keys.end; i++) {
            const size = dv.getUint32(p);
            if (size < 8 || p + size > keys.end) return null;
            const name = new TextDecoder().decode(new Uint8Array(buffer, p + 8, size - 8));
            if (name === 'com.android.capture.fps') index = i;
            p += size;
        }
        for (p = ilst.start; index && p + 8 <= ilst.end;) {
            const size = dv.getUint32(p);
            if (size < 8 || p + size > ilst.end) return null;
            if (dv.getUint32(p + 4) === index) {
                const data = boxes(dv, p + 8, p + size).find(b => b.type === 'data');
                if (!data || data.end - data.start < 12) return null;
                const type = dv.getUint32(data.start) & 0xffffff;
                const v = type === 23 ? dv.getFloat32(data.start + 8) : type === 24 && data.end - data.start >= 16 ? dv.getFloat64(data.start + 8) : NaN;
                return v >= 10 && v <= 2000 ? v : null;
            }
            p += size;
        }
    } catch { /* a malformed box is the same as no box */ }
    return null;
}

/** How many times slower than life the file plays. 1 when it plays in real time. */
export function slowMotionFactor(filmed, fileFps) {
    if (!(filmed > 0) || !(fileFps > 0)) return 1;
    const ratio = filmed / fileFps;
    return ratio >= 1.8 && ratio <= 64 ? Math.round(ratio * 4) / 4 : 1;
}
