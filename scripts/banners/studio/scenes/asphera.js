// The Arterial Section at true layer thickness with the longitudinal strain of Asphera's own
// 13 animation frames on its cut face, and the dual truck wheel that causes it.
import { T, ROOT, place, TAU } from '../studio.js';
import { untone8 } from '../photo.js';
import { tire, rib, truckArt } from '../tires.js';
import { pack, makeMaterials, dual, reflect } from '../cad.js';
import { pavement } from '../materials.js';
export const size = 900, photo = { span: 1150, centre: [0, 720, 0], turn: -.35, floorSpan: 2.6 };
const data = await fetch(new URL('e-labs/asphera/data/TK_P1/mini.json', ROOT)).then((r) => r.json());
const [lo, hi] = data.range;
export const card = { app: 'Asphera', eyebrow: 'Finite elements', title: 'Arterial Section', sub: 'Strain under a moving wheel', specs: [['PEAK STRAIN', `${hi.toFixed(0)} µε`], ['LOAD STEPS', '16'], ['ASPHALT', `${data.layers[1].bottom} mm`], ['DEPTH', `${data.depth} mm`]] };
const STOPS = [[0, [20, 32, 160]], [.2, [58, 108, 226]], [.317, [214, 222, 232]], [.5, [250, 205, 150]], [.72, [236, 120, 66]], [1, [172, 18, 36]]].map(([t, c]) => [t, untone8(...c)]);   // white sits at zero strain
const col = (t) => { t = Math.min(1, Math.max(0, t)); for (let i = 1; i < STOPS.length; i++) if (t <= STOPS[i][0]) { const [a, p] = STOPS[i - 1], [b, q] = STOPS[i], f = (t - a) / (b - a); return p.map((v, k) => v + (q[k] - v) * f); } return STOPS.at(-1)[1]; };

export async function build({ scene, camera, probe }) {
  const P = await pavement(), C = await pack('wheels', makeMaterials()), w = dual(C, tire({ spec: 'truck', pattern: rib, pitches: 96, art: truckArt('ASPHERA'), q: +(new URLSearchParams(location.search).get('q') || 1.5) }), 'trailer');
  const Lx = data.x[1] - data.x[0], D = data.depth, Wz = 820, keys = ['p401', 'p403', 'p209', 'subgrade'];
  data.layers.forEach((l, i) => { const b = P.box(keys[i] in P.MATERIALS ? keys[i] : 'p401', Lx, l.bottom - l.top, Wz); b.position.y = D - (l.top + l.bottom) / 2; scene.add(b); });
  // the field, resampled smoothly
  const NX = 880, NZ = 466, px = new Float32Array(NX * NZ * 4), tex = new T.DataTexture(px, NX, NZ, T.RGBAFormat, T.FloatType); tex.magFilter = tex.minFilter = T.LinearFilter; tex.flipY = true;
  const ink = new Float32Array(NX * NZ);                                                    // element edges and layer interfaces
  for (let i = 1; i < 44; i++) for (let j = 0; j < NZ; j++) ink[j * NX + Math.round(i / 44 * NX)] = .16;
  for (let j = 1; j < 23; j++) for (let i = 0; i < NX; i++) ink[Math.round(j / 23 * NZ) * NX + i] = .16;
  data.layers.slice(1).forEach((l) => { const a = Math.round(l.top / D * NZ); for (let i = 0; i < NX; i++) { ink[a * NX + i] = .8; ink[(a - 1) * NX + i] = .5; } });
  const cub = (a, b, d, e, f) => b + .5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a)));
  const at = (A, B, f, i, j) => { i = Math.min(data.nx - 1, Math.max(0, i)); j = Math.min(data.nz - 1, Math.max(0, j)); const k = j * data.nx + i; return A[k] * (1 - f) + B[k] * f; };
  const paint = (A, B, f) => {
    for (let j = 0; j < NZ; j++) { const v = j / (NZ - 1) * (data.nz - 1), j0 = Math.floor(v), fv = v - j0;
      for (let i = 0; i < NX; i++) { const u = i / (NX - 1) * (data.nx - 1), i0 = Math.floor(u), fu = u - i0, r = [];
        for (let m = -1; m < 3; m++) r.push(cub(at(A, B, f, i0 - 1, j0 + m), at(A, B, f, i0, j0 + m), at(A, B, f, i0 + 1, j0 + m), at(A, B, f, i0 + 2, j0 + m), fu));
        const e = cub(...r, fv), q = col((e - lo) / (hi - lo)), k = j * NX + i, g = 1 - ink[k]; px[k * 4] = q[0] * g; px[k * 4 + 1] = q[1] * g; px[k * 4 + 2] = q[2] * g; px[k * 4 + 3] = 1; } }
    tex.needsUpdate = true;
  };
  const face = new T.Mesh(new T.PlaneGeometry(Lx, D), new T.MeshBasicMaterial({ map: tex, toneMapped: false })); face.position.set(0, D / 2, Wz / 2 + 1); scene.add(face);
  const R = 497, F = data.frames, n = F.length - 1; w.load(R); w.group.position.set(0, D + R, Wz / 2 - 330); scene.add(w.group); reflect(w.metal, probe([0, D + R, Wz / 2 - 60], [w.metal]));
  return { update(t) {
    const pos = Math.min(n - 1e-6, n * (.5 - .5 * Math.cos(TAU * (t + .27)))), i = Math.floor(pos), f = pos - i;   // there and back; the still is just past the middle
    paint(F[i].e11, F[i + 1].e11, f); const X = F[i].wheelX * (1 - f) + F[i + 1].wheelX * f;
    w.group.position.set(X, D + R, Wz / 2 - 330); w.roll(.9 - X / R);
    place(camera, { az: -.52 + .05 * Math.sin(TAU * t), ph: 1.22, r: 4700, at: [0, 780, 0], shift: [195, 12] });
  } };
}
