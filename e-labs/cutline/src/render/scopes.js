/* Cutline — video scopes from a small RGBA readback: RGB histogram,
   luma waveform (Rec. 709 weights) and a CbCr vectorscope. */

export function drawScope(ctx, kind, rgba, w, h) {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    ctx.fillStyle = 'rgba(6,12,18,0.86)';
    ctx.fillRect(0, 0, W, H);
    if (kind === 'histogram') {
        const bins = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
        for (let i = 0; i < rgba.length; i += 4) { bins[0][rgba[i]]++; bins[1][rgba[i + 1]]++; bins[2][rgba[i + 2]]++; }
        let mx = 1;
        for (const b of bins) for (let i = 2; i < 254; i++) mx = Math.max(mx, b[i]);
        ctx.globalCompositeOperation = 'lighter';
        ['rgba(239,68,68,0.7)', 'rgba(34,197,94,0.7)', 'rgba(59,130,246,0.7)'].forEach((col, k) => {
            ctx.fillStyle = col;
            for (let i = 0; i < 256; i++) { const v = Math.min(1, bins[k][i] / mx); const x = (i / 255) * W; ctx.fillRect(x, H - v * H, W / 256 + 0.5, v * H); }
        });
        ctx.globalCompositeOperation = 'source-over';
    } else if (kind === 'waveform') {
        const img = ctx.createImageData(W, H);
        const acc = new Uint16Array(W * H);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const i = 4 * (y * w + x);
            const l = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
            const X = Math.floor((x / w) * W), Y = Math.floor((1 - l / 255) * (H - 1));
            acc[Y * W + X]++;
        }
        for (let i = 0; i < acc.length; i++) { const v = Math.min(255, acc[i] * 40); img.data[4 * i] = v * 0.5; img.data[4 * i + 1] = v; img.data[4 * i + 2] = v * 0.9; img.data[4 * i + 3] = v ? 255 : 0; }
        ctx.putImageData(img, 0, 0);
        ctx.strokeStyle = 'rgba(255,255,255,0.15)';
        for (const g of [0, 0.25, 0.5, 0.75, 1]) { ctx.beginPath(); ctx.moveTo(0, g * (H - 1) + 0.5); ctx.lineTo(W, g * (H - 1) + 0.5); ctx.stroke(); }
    } else if (kind === 'vectorscope') {
        const img = ctx.createImageData(W, H);
        const acc = new Uint16Array(W * H);
        const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.46;
        for (let i = 0; i < rgba.length; i += 4) {
            const r = rgba[i] / 255, g = rgba[i + 1] / 255, b = rgba[i + 2] / 255;
            const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            const cb = (b - Y) / 1.8556, cr = (r - Y) / 1.5748;
            const X = Math.round(cx + cb * 2 * R), Yp = Math.round(cy - cr * 2 * R);
            if (X >= 0 && X < W && Yp >= 0 && Yp < H) acc[Yp * W + X]++;
        }
        for (let i = 0; i < acc.length; i++) { const v = Math.min(255, acc[i] * 30); img.data[4 * i] = v * 0.6; img.data[4 * i + 1] = v; img.data[4 * i + 2] = v; img.data[4 * i + 3] = v ? 255 : 0; }
        ctx.putImageData(img, 0, 0);
        ctx.strokeStyle = 'rgba(255,255,255,0.2)';
        ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
        // skin-tone line (about 123 degrees on a standard scope)
        ctx.strokeStyle = 'rgba(245,158,11,0.5)';
        const a = (123 * Math.PI) / 180;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * R * -1 * -1, cy - Math.sin(a) * R); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '10px system-ui, sans-serif';
    ctx.fillText(kind, 6, 12);
}
