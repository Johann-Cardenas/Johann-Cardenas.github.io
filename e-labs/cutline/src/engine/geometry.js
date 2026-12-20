/* ============================================================
   Cutline — layer geometry.

   A layer is a unit square of content (u, v in 0..1) placed on the
   canvas by fit, scale, a Z rotation, X/Y rotations under a
   perspective camera, and a position. All of that is ONE projective
   map, so it is carried as a 3x3 homography H (uv -> canvas pixels).
   The shader uses H^-1 per pixel; the gizmo, hit testing, tracking
   and the safe-zone check use H. One source, so the handles cannot
   drift from what is drawn.
   ============================================================ */

const D2R = Math.PI / 180;

/** Displayed size (canvas px, before scale) of a source of srcW x srcH. */
export function fitSize(srcW, srcH, crop, fit, W, H, cell) {
    const cw0 = cell ? cell.w * W : W, ch0 = cell ? cell.h * H : H;
    const c = crop || { l: 0, t: 0, r: 0, b: 0 };
    const sw = Math.max(1, srcW * (1 - c.l - c.r)), sh = Math.max(1, srcH * (1 - c.t - c.b));
    if (fit === 'none') return [sw, sh];
    if (fit === 'stretch') return [cw0, ch0];
    const sa = sw / sh, ca = cw0 / ch0;
    const cover = fit !== 'contain';
    if ((sa > ca) === cover) return [ch0 * sa, ch0];
    return [cw0, cw0 / sa];
}

export function mat3mul(a, b) {
    const o = new Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    return o;
}

export function mat3inv(m) {
    const [a, b, c, d, e, f, g, h, i] = m;
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) return null;
    const k = 1 / det;
    return [A * k, -(b * i - c * h) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, -(a * f - c * d) * k, C * k, -(a * h - b * g) * k, (a * e - b * d) * k];
}

export function applyH(m, x, y) {
    const X = m[0] * x + m[1] * y + m[2], Y = m[3] * x + m[4] * y + m[5], Z = m[6] * x + m[7] * y + m[8];
    return [X / Z, Y / Z, Z];
}

/**
 * Homography uv -> canvas px for a resolved layer.
 * t: { x, y, scale, rotation, rotX, rotY, perspective, cell }
 * size: [cw, ch] displayed size before scale (from fitSize)
 */
export function layerH(t, size, W, H) {
    const s = t.scale ?? 1;
    const cw = size[0] * s, ch = size[1] * s;
    const cell = t.cell;
    const ox = cell ? (cell.x + cell.w / 2) * W : W / 2, oy = cell ? (cell.y + cell.h / 2) * H : H / 2;
    const cx = ox + (t.x || 0) * W, cy = oy + (t.y || 0) * H;
    const rz = (t.rotation || 0) * D2R, rx = (t.rotX || 0) * D2R, ry = (t.rotY || 0) * D2R;
    // R = Rz * Rx * Ry  (applied to a point on the layer plane, z = 0)
    const cz = Math.cos(rz), sz = Math.sin(rz), cX = Math.cos(rx), sX = Math.sin(rx), cY = Math.cos(ry), sY = Math.sin(ry);
    const Ry = [cY, 0, sY, 0, 1, 0, -sY, 0, cY];
    const Rx = [1, 0, 0, 0, cX, -sX, 0, sX, cX];
    const Rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
    const R = mat3mul(Rz, mat3mul(Rx, Ry));
    // camera distance: perspective 0..1 -> from very far (flat) to 1.2 x the long side
    const persp = t.perspective ?? 0.6;
    const d = Math.max(W, H) * (1.2 + (1 - persp) * 8);
    const a1 = R[0] * cw, b1 = R[1] * ch, c1 = -0.5 * (a1 + b1);
    const a2 = R[3] * cw, b2 = R[4] * ch, c2 = -0.5 * (a2 + b2);
    const a3 = R[6] * cw, b3 = R[7] * ch, c3 = -0.5 * (a3 + b3);
    const flat = !rx && !ry;
    if (flat) return [a1, b1, c1 + cx, a2, b2, c2 + cy, 0, 0, 1];
    return [
        a1 + (cx * a3) / d, b1 + (cx * b3) / d, c1 + cx + (cx * c3) / d,
        a2 + (cy * a3) / d, b2 + (cy * b3) / d, c2 + cy + (cy * c3) / d,
        a3 / d, b3 / d, 1 + c3 / d
    ];
}

/** Canvas-px corners of the layer [tl, tr, br, bl]. */
export function layerCorners(Hm) {
    return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => applyH(Hm, u, v).slice(0, 2));
}

/** Point-in-layer test (canvas px). */
export function hitLayer(Hm, x, y) {
    const inv = mat3inv(Hm);
    if (!inv) return false;
    const [u, v, z] = applyH(inv, x, y);
    return z > 0 && u >= 0 && u <= 1 && v >= 0 && v <= 1;
}

/** Axis-aligned bounds of the layer, as canvas fractions [x0,y0,x1,y1]. */
export function layerBounds(Hm, W, H) {
    const pts = layerCorners(Hm);
    const xs = pts.map((p) => p[0] / W), ys = pts.map((p) => p[1] / H);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
