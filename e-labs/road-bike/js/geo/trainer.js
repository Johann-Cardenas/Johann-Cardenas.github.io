// The indoor trainer under the second bike of the Fit tab: the owner's CycleOps Hammer, a direct-drive unit in place
// of the rear wheel, and the front disc rotor. The side outline is read from the owner's video (about 5 mm), the
// widths from product photos and the maker's overall size (787 x 470 x 495 mm with the legs out).
import * as T from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { V, rod, merge } from './kit.js';

// Outlines in mm from the rear axle, +x forward, +y up. REAR and FAR match point by point: the housing is the skin between them.
const ARC = Array.from({ length: 30 }, (_, i) => { const a = (120 - i * 147 / 29) * Math.PI / 180; return [143 * Math.cos(a), 143 * Math.sin(a)]; });
const BACK = [[-320, -339], [-306, -245], [-286, -145], [-240, -45], [-155, 62]];
const PLATE = [...ARC, [85, -130], [98, -200], [120, -300], [104, -318], [-268, -318], [-275, -339], ...BACK];
const NEAR = [[-72, 122], [-155, 62], [-240, -45], [-286, -145], [-306, -245], [-320, -339], [-275, -339], [-268, -318], [104, -318], [120, -300], [98, -200], [85, -130], [60, -50], [0, 70]];
const FAR = [[-150, 0], [-187, -32], [-245, -95], [-284, -170], [-304, -255], [-318, -339], [-272, -339], [-265, -318], [96, -318], [112, -300], [84, -215], [50, -165], [-20, -115], [-90, -45]];
const GRIP = [[-146, 50], [-138, 40], [-141, -4], [-164, -44], [-222, -85], [-238, -84], [-244, -68], [-207, -6], [-160, 46]], GRIP_FAR = GRIP.map(([x, y]) => [x * 0.75 - 55, y * 0.75 - 85]);
const Z0 = -45, Z1 = -160, FACE = 8;

const area = (a) => T.ShapeUtils.area(a.map((q) => new T.Vector2(...q)));
/** Skin between two matching outlines at two depths, closed at the far end, with a tunnel for the grip. `round` bulges it and eases the corners. */
function loft(a, b, za, zb, ha, hb, round = 0) {
  const p = [], tri = (...v) => v.forEach((q) => p.push(...q)), N = round ? 9 : 1;
  /** The same number of points on every side of both outlines, along a curve through them where the turn is small. */
  const fine = (o) => !round ? o : o.flatMap((q, i) => { const n = o.length, [p0, p1, p2, p3] = [o[(i + n - 1) % n], q, o[(i + 1) % n], o[(i + 2) % n]], turn = (u, v, w) => { const x = [v[0] - u[0], v[1] - u[1]], y = [w[0] - v[0], w[1] - v[1]]; return (x[0] * y[0] + x[1] * y[1]) / (Math.hypot(...x) * Math.hypot(...y)) > 0.8; }, L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]); // soft corners only
    const tan = (u, v, w, ok) => { if (!ok) return null; const l = Math.hypot(w[0] - u[0], w[1] - u[1]); return [(w[0] - u[0]) / l * L, (w[1] - u[1]) / l * L]; }, m1 = tan(p0, p1, p2, turn(p0, p1, p2)) ?? [p2[0] - p1[0], p2[1] - p1[1]], m2 = tan(p1, p2, p3, turn(p1, p2, p3)) ?? [p2[0] - p1[0], p2[1] - p1[1]];
    return Array.from({ length: 6 }, (_, k) => { const t = k / 6, t2 = t * t, t3 = t2 * t; return [0, 1].map((c) => (2 * t3 - 3 * t2 + 1) * p1[c] + (t3 - 2 * t2 + t) * m1[c] + (3 * t2 - 2 * t3) * p2[c] + (t3 - t2) * m2[c]); }); });
  const ring = (A, B, flip, full) => { const at = (k) => { const t = k / N, s = full ? 1 - Math.sqrt(1 - t * t * 0.96) : t; return A.map((q, i) => [q[0] + (B[i][0] - q[0]) * (full ? s / 0.8 : t), q[1] + (B[i][1] - q[1]) * (full ? s / 0.8 : t), za + (zb - za) * t]); }; for (let k = 0; k < N; k++) { const U = at(k), W = at(k + 1); U.forEach((_, i) => { const j = (i + 1) % U.length, q = [U[i], U[j], W[j], W[i]]; flip ? tri(q[0], q[2], q[1], q[0], q[3], q[2]) : tri(q[0], q[1], q[2], q[0], q[2], q[3]); }); } };
  const A = fine(a), B = fine(b); ring(A, B, area(a) > 0 === zb < za, !!round); if (ha) ring(ha, hb, area(ha) > 0 !== zb < za, false);
  const all = [...B, ...(hb ?? [])], up = zb > za; for (const [i, j, k] of T.ShapeUtils.triangulateShape(B.map((q) => new T.Vector2(...q)), hb ? [hb.map((q) => new T.Vector2(...q))] : [])) { const s = [all[i], all[j], all[k]].map((q) => [...q, zb]), n = (s[1][0] - s[0][0]) * (s[2][1] - s[0][1]) - (s[1][1] - s[0][1]) * (s[2][0] - s[0][0]); (n > 0) === up ? tri(...s) : tri(s[0], s[2], s[1]); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return round ? toCreasedNormals(g, 0.6) : g;
}
/** A bar with a rectangular section that changes along z. Each end: [z, x0, x1, y0, y1]. */
const beam = (a, b) => { const r = ([, x0, x1, y0, y1]) => { const c = Math.min(x1 - x0, y1 - y0) * 0.22; return [[x0, y0], [x1, y0], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c]]; }; return loft(r(a), r(b), a[0], b[0]); };

const YELLOW = '#f2c70f';
function picture(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return new T.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false }); }
/** The maker's mark: a dot in a ring of brushed arcs. */
function mark(g, x, y, r) {
  g.fillStyle = g.strokeStyle = YELLOW; g.lineCap = 'butt'; g.beginPath(); g.arc(x, y, r * 0.24, 0, 7); g.fill();
  for (const [q, w, a, b] of [[0.6, 0.27, 0, 6.3], [0.83, 0.13, 0.5, 3.5], [0.86, 0.15, 3.9, 6.5], [0.98, 0.05, 1.2, 2.9], [0.99, 0.05, 4.4, 5.9]]) { g.lineWidth = r * w; g.beginPath(); g.arc(x, y, r * q, a, b); g.stroke(); }
}
const word = (g, x, y, size, turn = 0) => { g.save(); g.translate(x, y); g.rotate(turn); g.font = `300 ${size}px Archivo, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#eef0f2'; g.fillText('CycleOps', 0, 0); g.restore(); };

/** `hp` are the frame's hardpoints, `ground` the floor's height; both from the built bike. */
export function buildTrainer(hp, ground) {
  const g = new T.Group(), { ra, fa } = hp, unit = new T.Group(), k = (ra.y - ground) / 339; unit.position.set(ra.x, ra.y, 0); unit.scale.y = k; g.add(unit); // the outline stands on the floor whatever the tyre
  const add = (geo, m, name, to = unit) => { const q = new T.Mesh(geo, m); q.castShadow = q.receiveShadow = true; q.raycast = () => {}; q.name = name; to.add(q); return q; }, flat = (m, w, h, name) => { const q = add(new T.PlaneGeometry(w, h), m, name); q.castShadow = false; return q; };
  const M = (color, roughness, metalness = 0) => new T.MeshStandardMaterial({ color, roughness, metalness });
  const shell = M(0x1b1d21, 0.46, 0.15), leg = M(0x24272c, 0.42, 0.25), dark = M(0x0a0b0d, 0.85), metal = M(0x8f969d, 0.36, 0.85), rubber = M(0x0f1012, 0.9), yellow = M(0xf2c70f, 0.5);
  // drive side plate with the flywheel's round head, and the housing that widens away from it
  const s = new T.Shape(PLATE.map((q) => new T.Vector2(...q))); s.holes.push(new T.Path(GRIP.map((q) => new T.Vector2(...q))));
  const plate = new T.ExtrudeGeometry(s, { depth: FACE - Z0 - 8, bevelEnabled: true, bevelSize: 4, bevelThickness: 4, bevelSegments: 4, bevelOffset: -4 }); plate.translate(0, 0, Z0 + 4); add(plate, shell, 'Flywheel housing');
  add(loft(NEAR, FAR, Z0 + 4, Z1, GRIP, GRIP_FAR, 1), shell, 'Housing');
  // axle: freehub side and the far end cap
  add(merge([rod(V(0, 0, FACE - 1), V(0, 0, 34), 17, 17, 32), rod(V(0, 0, -64), V(0, 0, Z0), 13, 17, 32)]), metal, 'Axle'); add(rod(V(0, 0, FACE - 2), V(0, 0, FACE + 2), 27, 27, 48), dark, 'Bearing cover');
  // folding legs, their pivot block and the feet
  add(beam([-150, 46, 122, -322, -268], [44, 46, 122, -322, -268]), leg, 'Leg pivot'); add(beam([-150, 112, 172, -336, -304], [-62, 112, 150, -336, -296]), leg, 'Front foot');
  for (const z of [-1, 1]) {
    const from = z > 0 ? 38 : -144, end = 236 * z; add(beam([from, 54, 110, -316, -262], [end, 76, 108, -322, -296]), leg, 'Leg');
    add(rod(V(92, -331, 226 * z), V(92, -323, 226 * z), 17, 17, 32), yellow, 'Foot ring'); add(rod(V(92, -339, 226 * z), V(92, -331, 226 * z), 20, 19, 32), rubber, 'Foot pad');
  }
  // markings and vents, drawn
  const W = 480, H = 500, Q = 3, side = (far) => picture(W * Q, H * Q, (c) => {
    c.scale(Q, Q); const X = (x) => far ? 150 - x : x + 330, Y = (y) => 150 - y; c.fillStyle = '#050607';
    for (let j = 0; j < 20; j++) for (let i = 0; i < 40; i++) { const y = -148 - j * 8, x = -236 + i * 9 + (j % 2) * 4.5; if (x < (y + 148) * 0.62 - 120 || x > 74 + (-148 - y) * 0.16 || (far && y > -170)) continue; c.beginPath(); c.ellipse(X(x), Y(y), 3.3, 2.5, 0, 0, 7); c.fill(); }
    if (!far) for (const a of [62, 20, 118]) { c.beginPath(); c.arc(X(128 * Math.cos(a * Math.PI / 180)), Y(128 * Math.sin(a * Math.PI / 180)), 4, 0, 7); c.fill(); }
    mark(c, X(far ? -168 : -160), Y(far ? -146 : -98), far ? 18 : 23); word(c, X(far ? -224 : -222), Y(far ? -234 : -182), far ? 27 : 33, far ? 0.98 : -0.9);
  });
  const near = flat(side(false), W, H, 'Markings'); near.position.set(-90, -100, FACE + 0.5); const away = flat(side(true), W, H, 'Markings'); away.position.set(-90, -100, Z1 - 0.5); away.rotation.y = Math.PI;
  const end = (words) => picture(420, 560, (c) => { mark(c, 235, 250, 190); if (words) word(c, 120, 500, 54); });
  const slope = (m, [x0, y0], [x1, y1], out, z) => { const q = flat(m, 145, Math.hypot(x1 - x0, y1 - y0), 'Markings'), n = V(out * Math.abs(y1 - y0), -out * (x1 - x0) * Math.sign(y1 - y0), 0).normalize(); q.position.set((x0 + x1) / 2, (y0 + y1) / 2, z).addScaledVector(n, 5); q.lookAt(q.position.clone().add(n).applyMatrix4(unit.matrixWorld)); };
  unit.updateMatrixWorld(true); slope(end(true), [-320, -339], [-286, -145], -1, -76); slope(end(false), [98, -200], [85, -130], 1, -76);
  // front disc rotor on the left of the hub
  const r = new T.Shape(); r.absarc(0, 0, 80, 0, 2 * Math.PI); const h = new T.Path(); h.absarc(0, 0, 65, 0, 2 * Math.PI, true); r.holes.push(h);
  const ring = new T.ExtrudeGeometry(r, { depth: 1.8, bevelEnabled: false, curveSegments: 72 }); ring.translate(fa.x, fa.y, -37); add(ring, metal, 'Disc rotor', g);
  add(merge(Array.from({ length: 6 }, (_, i) => { const a = i * Math.PI / 3; return rod(V(fa.x + 20 * Math.cos(a), fa.y + 20 * Math.sin(a), -36), V(fa.x + 67 * Math.cos(a + 0.35), fa.y + 67 * Math.sin(a + 0.35), -36), 2.6, 2, 10); })), metal, 'Rotor arms', g);
  return g;
}
