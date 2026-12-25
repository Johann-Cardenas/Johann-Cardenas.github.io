// The Arterial Section at true layer thickness with the longitudinal strain of Asphera's own
// 13 animation frames on its cut face, and the truck wheel that causes it.
import { T, ROOT, place, shadows, TAU } from '../studio.js';
import { wheel } from '../wheels.js';
import { pavement } from '../materials.js';
export const size = 900;
const data = await fetch(new URL('e-labs/asphera/data/TK_P1/mini.json', ROOT)).then((r) => r.json());
const [lo, hi] = data.range;
export const card = { app: 'Asphera', eyebrow: 'Finite elements', title: 'Arterial Section', sub: 'Strain under a moving wheel', specs: [['PEAK STRAIN', `${hi.toFixed(0)} µε`], ['LOAD STEPS', '16'], ['ASPHALT', `${data.layers[1].bottom} mm`], ['DEPTH', `${data.depth} mm`]] };
const STOPS = [[0, [20, 32, 160]], [.2, [58, 108, 226]], [.317, [214, 222, 232]], [.5, [250, 205, 150]], [.72, [236, 120, 66]], [1, [172, 18, 36]]];   // white sits at zero strain
const col = (t) => { t = Math.min(1, Math.max(0, t)); for (let i = 1; i < STOPS.length; i++) if (t <= STOPS[i][0]) { const [a, p] = STOPS[i - 1], [b, q] = STOPS[i], f = (t - a) / (b - a); return p.map((v, k) => v + (q[k] - v) * f); } return STOPS.at(-1)[1]; };

export async function build({ scene, camera }) {
  const P = await pavement(), w = await wheel('fhwa-c09-3S2', (o) => /A2-R/.test(o.id));
  const Lx = data.x[1] - data.x[0], D = data.depth, Wz = 820, keys = ['p401', 'p403', 'p209', 'subgrade'];
  data.layers.forEach((l, i) => { const b = P.box(keys[i] in P.MATERIALS ? keys[i] : 'p401', Lx, l.bottom - l.top, Wz); b.position.y = D - (l.top + l.bottom) / 2; scene.add(b); });
  // the field, resampled smoothly
  const NX = 660, NZ = 350, c = document.createElement('canvas'); c.width = NX; c.height = NZ; const x = c.getContext('2d'), im = x.createImageData(NX, NZ);
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 16;
  const cub = (a, b, d, e, f) => b + .5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a)));
  const at = (A, B, f, i, j) => { i = Math.min(data.nx - 1, Math.max(0, i)); j = Math.min(data.nz - 1, Math.max(0, j)); const k = j * data.nx + i; return A[k] * (1 - f) + B[k] * f; };
  const paint = (A, B, f) => {
    for (let j = 0; j < NZ; j++) { const v = j / (NZ - 1) * (data.nz - 1), j0 = Math.floor(v), fv = v - j0;
      for (let i = 0; i < NX; i++) { const u = i / (NX - 1) * (data.nx - 1), i0 = Math.floor(u), fu = u - i0, r = [];
        for (let m = -1; m < 3; m++) r.push(cub(at(A, B, f, i0 - 1, j0 + m), at(A, B, f, i0, j0 + m), at(A, B, f, i0 + 1, j0 + m), at(A, B, f, i0 + 2, j0 + m), fu));
        const e = cub(...r, fv), q = col((e - lo) / (hi - lo)), k = (j * NX + i) * 4; im.data[k] = q[0]; im.data[k + 1] = q[1]; im.data[k + 2] = q[2]; im.data[k + 3] = 255; } }
    x.putImageData(im, 0, 0);
    x.strokeStyle = 'rgba(16,24,40,.13)'; x.lineWidth = 1; x.beginPath();
    for (let i = 1; i < 44; i++) { const a = Math.round(i / 44 * NX) + .5; x.moveTo(a, 0); x.lineTo(a, NZ); }
    for (let j = 1; j < 23; j++) { const a = Math.round(j / 23 * NZ) + .5; x.moveTo(0, a); x.lineTo(NX, a); } x.stroke();
    x.strokeStyle = 'rgba(16,24,40,.75)'; x.lineWidth = 2; x.beginPath(); data.layers.slice(1).forEach((l) => { const a = l.top / D * NZ; x.moveTo(0, a); x.lineTo(NX, a); }); x.stroke();
    tex.needsUpdate = true;
  };
  const face = new T.Mesh(new T.PlaneGeometry(Lx, D), new T.MeshBasicMaterial({ map: tex, toneMapped: false })); face.position.set(0, D / 2, Wz / 2 + 1); scene.add(face);
  const R = w.geometry.staticLoadedRadius, F = data.frames, n = F.length - 1;
  scene.add(shadows(w.group));
  return { update(t) {
    const pos = Math.min(n - 1e-6, n * (.5 - .5 * Math.cos(TAU * (t + .27)))), i = Math.floor(pos), f = pos - i;   // there and back; the still is just past the middle
    paint(F[i].e11, F[i + 1].e11, f); const X = F[i].wheelX * (1 - f) + F[i + 1].wheelX * f;
    w.group.position.set(X, D + R, Wz / 2 - 330); w.roll(X / R);
    place(camera, { az: -.52 + .05 * Math.sin(TAU * t), ph: 1.22, r: 4850, at: [0, 780, 0], shift: [195, 12] });
  } };
}
