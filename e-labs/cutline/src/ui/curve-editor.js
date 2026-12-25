/* Cutline — point-curve editor (colour curves, speed curves).
   Points [x, y]; x in 0..1; y mapped through yMap (linear 0..1 or a
   log speed axis). Drag to move, tap empty space to add, double-tap a
   point to remove. Pointer Events + touch-action: none. */

import { h } from './dom.js';
import { curveLUT } from '../engine/vision.js';
import { curveValue } from '../engine/time.js';

export function curveEditor({ points, onChange, kind = 'color', stroke = '#22d3d1', height = 150, ymin = 0.1, ymax = 10, extra }) {
    const cv = h('canvas.cl-curve', { height, 'aria-label': kind === 'speed' ? 'Speed curve editor' : 'Tone curve editor', role: 'img' });
    cv.style.touchAction = 'none';
    let pts = points.map((p) => [...p]);
    const yTo = kind === 'speed' ? (v) => (Math.log(v) - Math.log(ymin)) / (Math.log(ymax) - Math.log(ymin)) : (v) => v;
    const yFrom = kind === 'speed' ? (f) => Math.exp(Math.log(ymin) + f * (Math.log(ymax) - Math.log(ymin))) : (f) => f;
    const pad = 8;
    const draw = () => {
        const w = cv.clientWidth || 260;
        const dpr = Math.min(2, devicePixelRatio || 1);
        cv.width = w * dpr; cv.height = height * dpr;
        const ctx = cv.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const W = w - 2 * pad, H = height - 2 * pad;
        const X = (x) => pad + x * W, Y = (f) => pad + (1 - f) * H;
        ctx.clearRect(0, 0, w, height);
        ctx.strokeStyle = 'rgba(148,163,184,0.18)'; ctx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) { ctx.beginPath(); ctx.moveTo(X(i / 4), Y(0)); ctx.lineTo(X(i / 4), Y(1)); ctx.moveTo(X(0), Y(i / 4)); ctx.lineTo(X(1), Y(i / 4)); ctx.stroke(); }
        if (kind === 'speed') {
            ctx.fillStyle = 'rgba(148,163,184,0.7)'; ctx.font = '10px Archivo, system-ui, sans-serif';
            for (const v of [0.1, 0.5, 1, 2, 5, 10]) { const f = yTo(v); ctx.fillText(v + 'x', X(0) + 2, Y(f) - 2); }
            ctx.strokeStyle = 'rgba(148,163,184,0.45)'; ctx.setLineDash([3, 3]);
            ctx.beginPath(); ctx.moveTo(X(0), Y(yTo(1))); ctx.lineTo(X(1), Y(yTo(1))); ctx.stroke(); ctx.setLineDash([]);
        } else {
            ctx.strokeStyle = 'rgba(148,163,184,0.35)'; ctx.setLineDash([3, 3]);
            ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(1), Y(1)); ctx.stroke(); ctx.setLineDash([]);
        }
        if (extra) extra(ctx, X, Y, yTo);
        ctx.strokeStyle = stroke; ctx.lineWidth = 2;
        ctx.beginPath();
        if (kind === 'speed') {
            for (let i = 0; i <= 120; i++) { const u = i / 120; const f = yTo(curveValue(pts, u)); i ? ctx.lineTo(X(u), Y(f)) : ctx.moveTo(X(u), Y(f)); }
        } else {
            const lut = curveLUT(pts);
            for (let i = 0; i < 256; i++) { const f = lut[i] / 255; i ? ctx.lineTo(X(i / 255), Y(f)) : ctx.moveTo(X(0), Y(f)); }
        }
        ctx.stroke();
        ctx.fillStyle = '#fff';
        for (const p of pts) { ctx.beginPath(); ctx.arc(X(p[0]), Y(yTo(p[1])), 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    };
    const toPt = (e) => {
        const r = cv.getBoundingClientRect();
        const x = Math.min(1, Math.max(0, (e.clientX - r.left - pad) / (r.width - 2 * pad)));
        const f = Math.min(1, Math.max(0, 1 - (e.clientY - r.top - pad) / (r.height - 2 * pad)));
        return [x, yFrom(f)];
    };
    const nearest = (e) => {
        const r = cv.getBoundingClientRect();
        let best = -1, bd = 14;
        pts.forEach((p, i) => {
            const px = pad + p[0] * (r.width - 2 * pad), py = pad + (1 - yTo(p[1])) * (r.height - 2 * pad);
            const d = Math.hypot(px - (e.clientX - r.left), py - (e.clientY - r.top));
            if (d < bd) { bd = d; best = i; }
        });
        return best;
    };
    let dragging = -1, lastTap = 0, lastIdx = -1;
    cv.addEventListener('pointerdown', (e) => {
        cv.setPointerCapture(e.pointerId);
        let i = nearest(e);
        const now = performance.now();
        if (i >= 0 && i === lastIdx && now - lastTap < 350 && i > 0 && i < pts.length - 1) {
            pts.splice(i, 1); draw(); onChange(pts.map((p) => [...p]), true); lastIdx = -1; return;
        }
        lastTap = now; lastIdx = i;
        if (i < 0) {
            const p = toPt(e);
            pts.push(p); pts.sort((a, b) => a[0] - b[0]);
            i = pts.indexOf(p);
        }
        dragging = i;
        draw();
    });
    cv.addEventListener('pointermove', (e) => {
        if (dragging < 0) return;
        const p = toPt(e);
        const lo = dragging > 0 ? pts[dragging - 1][0] + 0.01 : 0, hi = dragging < pts.length - 1 ? pts[dragging + 1][0] - 0.01 : 1;
        if (dragging === 0 && kind === 'speed') p[0] = 0;
        else if (dragging === pts.length - 1 && kind === 'speed') p[0] = 1;
        else p[0] = Math.min(hi, Math.max(lo, p[0]));
        pts[dragging] = p;
        draw();
        onChange(pts.map((q) => [...q]), false);
    });
    const up = () => { if (dragging >= 0) { dragging = -1; onChange(pts.map((q) => [...q]), true); } };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    new ResizeObserver(draw).observe(cv);
    cv.set = (p) => { pts = p.map((q) => [...q]); draw(); };
    setTimeout(draw, 0);
    return cv;
}

/** Colour wheel: drag a point in a disc; returns an RGB offset triple
    (hue/saturation of the point) scaled by `range`. */
export function colorWheel({ value, onChange, label, range = 0.25 }) {
    const size = 92;
    const cv = h('canvas.cl-wheel', { width: size * 2, height: size * 2, title: `${label}: drag to tint, double-tap to reset`, 'aria-label': label });
    cv.style.width = cv.style.height = size + 'px';
    cv.style.touchAction = 'none';
    // map rgb offset -> 2D point via a chroma projection (inverse is linear)
    const toXY = ([r, g, b]) => [(r - (g + b) / 2) / range, ((g - b) * 0.866) / range];
    const fromXY = (x, y) => {
        // r = x*2/3, g = -x/3 + y/(sqrt3), b = -x/3 - y/sqrt3 ; zero-mean triple
        const k = range;
        return [(2 / 3) * x * k, (-x / 3 + y / 1.732) * k, (-x / 3 - y / 1.732) * k];
    };
    let v = [...value];
    const draw = () => {
        const ctx = cv.getContext('2d');
        const R = size - 4;
        ctx.clearRect(0, 0, cv.width, cv.height);
        for (let a = 0; a < 360; a += 3) {
            ctx.beginPath(); ctx.moveTo(size, size); ctx.arc(size, size, R, ((a - 1.6) * Math.PI) / 180, ((a + 1.6) * Math.PI) / 180); ctx.closePath();
            ctx.fillStyle = `hsl(${-a},70%,48%)`; ctx.fill();
        }
        const g = ctx.createRadialGradient(size, size, 0, size, size, R);
        g.addColorStop(0, 'rgba(30,41,59,1)'); g.addColorStop(1, 'rgba(30,41,59,0.15)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(size, size, R, 0, Math.PI * 2); ctx.fill();
        const [x, y] = toXY(v);
        const px = size + Math.max(-1, Math.min(1, x)) * R, py = size - Math.max(-1, Math.min(1, y)) * R;
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px, py, 8, 0, Math.PI * 2); ctx.stroke();
    };
    let drag = false, last = 0;
    const set = (e, final) => {
        const r = cv.getBoundingClientRect();
        let x = ((e.clientX - r.left) / r.width) * 2 - 1, y = -(((e.clientY - r.top) / r.height) * 2 - 1);
        const L = Math.hypot(x, y); if (L > 1) { x /= L; y /= L; }
        v = fromXY(x, y);
        draw();
        onChange(v, final);
    };
    cv.addEventListener('pointerdown', (e) => {
        const now = performance.now();
        if (now - last < 330) { v = [0, 0, 0]; draw(); onChange(v, true); return; }
        last = now;
        drag = true; cv.setPointerCapture(e.pointerId); set(e, false);
    });
    cv.addEventListener('pointermove', (e) => { if (drag) set(e, false); });
    cv.addEventListener('pointerup', (e) => { if (drag) { drag = false; set(e, true); } });
    draw();
    return h('div.cl-wheel-wrap', null, cv, h('span', null, label));
}
