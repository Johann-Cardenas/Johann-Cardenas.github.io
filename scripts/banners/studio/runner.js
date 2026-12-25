// A runner's body around Stride Lab's 25 landmarks: round cones and ellipsoids blended into one
// signed-distance surface and meshed by surface nets, as Road Bike's frame is.
import { T } from './studio.js';
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
const cone = (a, b, ra, rb) => {   // round cone, after Inigo Quilez
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], l2 = bx * bx + by * by + bz * bz, rr = ra - rb, a2 = l2 - rr * rr, il2 = 1 / l2;
  return (x, y, z) => { const px = x - a[0], py = y - a[1], pz = z - a[2], yy = px * bx + py * by + pz * bz, zz = yy - l2, qx = px * l2 - bx * yy, qy = py * l2 - by * yy, qz = pz * l2 - bz * yy, x2 = qx * qx + qy * qy + qz * qz, y2 = yy * yy * l2, z2 = zz * zz * l2, k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb; if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra; return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra; };
};
const mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f), add = (a, b) => a.map((v, i) => v + b[i]);
/** Ellipsoid with its long axis along `u` in the sagittal plane. */
const egg = (c, r, u = [0, 1]) => { const l = Math.hypot(...u), s = u[0] / l, k = u[1] / l; return (x, y, z) => { const dx = x - c[0], dy = y - c[1], dz = z - c[2], p = dx * k - dy * s, q = dx * s + dy * k, a = Math.hypot(p / r[0], q / r[1], dz / r[2]), b = Math.hypot(p / (r[0] * r[0]), q / (r[1] * r[1]), dz / (r[2] * r[2])); return b < 1e-9 ? -Math.min(...r) : a * (a - 1) / b; }; };

/** J: landmark name -> [forward, up, lateral] in metres. */
export function bodyParts(J) {
  const hip = mix(J.hipL, J.hipR, .5), sh = mix(J.shoulderL, J.shoulderR, .5), up = [sh[0] - hip[0], sh[1] - hip[1]], ear = mix(J.earL, J.earR, .5), P = [];
  const part = (kind, k, f, c, r) => P.push({ kind, k, f, c, r });
  const ball = (a, b, r) => [mix(a, b, .5), Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 2 + r];
  const seg = (kind, k, a, b, ra, rb) => part(kind, k, cone(a, b, ra, rb), ...ball(a, b, Math.max(ra, rb)));
  const e = (kind, k, c, r, u) => part(kind, k, egg(c, r, u), c, Math.max(...r));
  e('top', .09, add(mix(hip, sh, .74), [.012, 0, 0]), [.112, .175, .158], up); e('top', .1, mix(hip, sh, .36), [.092, .17, .125], up);
  e('shorts', .08, add(hip, [-.012, .02, 0]), [.112, .115, .152], up);
  const head = add(ear, [.018, .03, 0]);
  seg('skin', .05, mix(hip, sh, .97), add(ear, [-.004, -.05, 0]), .058, .05); e('skin', .03, head, [.092, .118, .076], [.12, 1]); e('skin', .03, add(head, [.05, -.058, 0]), [.042, .05, .046], [.2, 1]);
  for (const s of ['L', 'R']) {
    const z = Math.sign(J['hip' + s][2]), [H, K, A, HE, TO, S, E, W, HA] = ['hip', 'knee', 'ankle', 'heel', 'toe', 'shoulder', 'elbow', 'wrist', 'hand'].map((n) => J[n + s]);
    const shin = [A[0] - K[0], A[1] - K[1]], L = Math.hypot(...shin), back = [shin[1] / L, -shin[0] / L];      // behind the shank
    seg('shorts', .05, H, mix(H, K, .52), .088, .072); seg('skin', .04, mix(H, K, .45), K, .066, .05); e('skin', .03, add(K, [.008, 0, 0]), [.05, .056, .046]);
    seg('skin', .03, K, A, .047, .03); e('skin', .04, add(mix(K, A, .3), [back[0] * .02, back[1] * .02, 0]), [.047, .105, .045], [-shin[0], -shin[1]]);
    seg('sock', .012, mix(K, A, .82), A, .0355, .036);
    const f = [TO[0] - HE[0], TO[1] - HE[1]], fl = Math.hypot(...f), n = [-f[1] / fl, f[0] / fl], q = (u, v, w = 0) => [HE[0] + f[0] * u + n[0] * v, HE[1] + f[1] * u + n[1] * v, A[2] + w * z];
    seg('shoe', .035, q(.06, .05), q(.62, .043), .044, .037); seg('shoe', .03, q(.55, .038), q(1.02, .03), .04, .026); seg('shoe', .03, q(.2, .07), mix(A, q(.3, .08), .3), .044, .04);
    seg('sole', .008, q(-.02, .013), q(1.04, .013), .021, .017); seg('sole', .008, q(0, .013, .022), q(.8, .013, .03), .02, .018); seg('sole', .008, q(0, .013, -.02), q(.82, .013, -.022), .02, .018);
    e('top', .06, add(S, [0, .005, -.012 * z]), [.058, .062, .058]); seg('top', .04, S, mix(S, E, .4), .054, .047); seg('skin', .03, mix(S, E, .3), E, .044, .035); seg('skin', .03, E, W, .037, .026); seg('skin', .03, W, mix(W, HA, .8), .025, .03); e('skin', .03, mix(W, HA, .85), [.034, .05, .026], [HA[0] - W[0], HA[1] - W[1]]);
  }
  return P;
}
const COL = { top: 0x0a7675, shorts: 0x141c26, skin: 0xb9b3ab, sock: 0xf3f4f5, shoe: 0xd9481c, sole: 0xe9e9e6 };
const RGB = Object.fromEntries(Object.entries(COL).map(([k, v]) => { const c = new T.Color(v); return [k, [c.r, c.g, c.b]]; }));

export function bodyGeometry(J, h = .0085) {
  const P = bodyParts(J), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of P) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p.c[c] - p.r - .03); hi[c] = Math.max(hi[c], p.c[c] + p.r + .03); }
  const N = lo.map((v, c) => Math.ceil((hi[c] - v) / h) + 1), [nx, ny, nz] = N, F = new Float32Array(nx * ny * nz).fill(1), id = (i, j, k) => (k * ny + j) * nx + i;
  for (const p of P) { const R = p.r + p.k + h * 2, a = lo.map((v, c) => Math.max(0, Math.floor((p.c[c] - R - v) / h))), b = lo.map((v, c) => Math.min(N[c] - 1, Math.ceil((p.c[c] + R - v) / h)));
    for (let k = a[2]; k <= b[2]; k++) for (let j = a[1]; j <= b[1]; j++) for (let i = a[0]; i <= b[0]; i++) { const q = id(i, j, k), d = p.f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h); F[q] = F[q] > .5 ? d : smin(F[q], d, p.k); } }
  const V = new Int32Array(nx * ny * nz).fill(-1), pos = [], idx = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { let m = 0, sx = 0, sy = 0, sz = 0, n = 0; const c = id(i, j, k), v = [F[c], F[c + 1], F[c + nx], F[c + nx + 1], F[c + nx * ny], F[c + nx * ny + 1], F[c + nx * ny + nx], F[c + nx * ny + nx + 1]]; for (let q = 0; q < 8; q++) if (v[q] < 0) m |= 1 << q; if (!m || m === 255) continue;
    for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) if ((v[a] < 0) !== (v[b] < 0)) { const f = v[a] / (v[a] - v[b]); sx += (a & 1) + f * ((b & 1) - (a & 1)); sy += (a >> 1 & 1) + f * ((b >> 1 & 1) - (a >> 1 & 1)); sz += (a >> 2) + f * ((b >> 2) - (a >> 2)); n++; }
    V[c] = pos.length / 3; pos.push(lo[0] + (i + sx / n) * h, lo[1] + (j + sy / n) * h, lo[2] + (k + sz / n) * h); }
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const c = id(i, j, k), s = F[c] < 0; if (s !== F[c + 1] < 0) quad(V[c - nx - nx * ny], V[c - nx * ny], V[c], V[c - nx], !s); if (s !== F[c + nx] < 0) quad(V[c - 1 - nx * ny], V[c - 1], V[c], V[c - nx * ny], !s); if (s !== F[c + nx * ny] < 0) quad(V[c - 1 - nx], V[c - nx], V[c], V[c - 1], !s); }
  // paint and normals come from the field itself
  const n = pos.length / 3, col = new Float32Array(n * 3), nor = new Float32Array(n * 3), field = (x, y, z) => { let d = 1; for (const p of P) { if (Math.hypot(x - p.c[0], y - p.c[1], z - p.c[2]) > p.r + p.k + .02) continue; const e = p.f(x, y, z); d = d > .5 ? e : smin(d, e, p.k); } return d; };
  for (let i = 0; i < n; i++) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], e = .004; const D = {}; for (const p of P) { if (Math.hypot(x - p.c[0], y - p.c[1], z - p.c[2]) > p.r + .06) continue; const d = p.f(x, y, z) - (p.kind === 'top' || p.kind === 'shorts' || p.kind === 'sole' ? .006 : p.kind === 'skin' ? -.002 : .002); if (d < (D[p.kind] ?? 1e9)) D[p.kind] = d; }
    const m = Math.min(...Object.values(D)), c = [0, 0, 0]; let W = 0; for (const k in D) { const w = Math.max(0, 1 - (D[k] - m) / .005) ** 2; W += w; for (let q = 0; q < 3; q++) c[q] += RGB[k][q] * w; }
    col.set(W ? c.map((v) => v / W) : RGB.skin, i * 3); const g = [field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)], l = Math.hypot(...g) || 1; nor.set(g.map((v) => v / l), i * 3); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setIndex(idx); return g;
}
