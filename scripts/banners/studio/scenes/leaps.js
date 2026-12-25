// Vertical stress under a dual wheel, solved on load by LEAPS's own engine (solver.js) and laid over
// the layers: one axisymmetric wheel, added twice, so the bulbs merge as the wheels close in.
import { T, ROOT, place, shadows, TAU } from '../studio.js';
import { wheel } from '../wheels.js';
import { pavement } from '../materials.js';
export const size = 1000;
export const card = { app: 'LEAPS', eyebrow: 'Layered elastic', title: 'Dual Wheel', sub: 'Vertical stress in four layers', specs: [['WHEEL LOAD', '2 × 20 kN'], ['PRESSURE', '0.70 MPa'], ['SURFACE', '100 mm HMA'], ['ENGINE CHECKS', '112']] };
const p = .7, a = 95.37;
export async function build({ scene, camera }) {
  await new Promise((ok, no) => { const s = document.createElement('script'); s.src = new URL('e-labs/leaps/solver.js', ROOT); s.onload = ok; s.onerror = no; document.head.append(s); });
  const RR = 1500, D = 760, nr = 76, nz = 46, pts = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nr; i++) pts.push({ x: RR * Math.pow(i / (nr - 1), 1.6), y: 0, z: Math.max(.5, D * Math.pow(j / (nz - 1), 1.35)) });
  const out = window.LEAPS.solve({ layers: [{ h: 100, E: 3000, nu: .35 }, { h: 200, E: 300, nu: .35 }, { h: 300, E: 150, nu: .35 }, { h: 0, E: 60, nu: .4 }], interfaces: [{ bond: 'bonded' }, { bond: 'bonded' }, { bond: 'bonded' }], loads: [{ x: 0, y: 0, p, a }], points: pts });
  const rows = out.points || out.results || out, S = rows.map((r) => -r.sig.zz); if (!(Math.abs(S[0] - p) < .02)) throw new Error('surface stress is ' + S[0] + ' ' + JSON.stringify(rows[0]).slice(0, 300));
  const one = (r, z) => { const u = Math.min(nr - 1.001, Math.pow(Math.min(1, r / RR), 1 / 1.6) * (nr - 1)), v = Math.min(nz - 1.001, Math.pow(z / D, 1 / 1.35) * (nz - 1)), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, k = j * nr + i; return (S[k] * (1 - f) + S[k + 1] * f) * (1 - g) + (S[k + nr] * (1 - f) + S[k + nr + 1] * f) * g; };
  const P = await pavement(), L = 1700, Wz = 760, hs = [['p401', 100], ['p209', 200], ['p154', 300], ['subgrade', D - 600]]; let y = D;
  hs.forEach(([k, h]) => { const b = P.box(k, L, h, Wz); y -= h; b.position.y = y + h / 2; scene.add(b); });
  const NX = 680, NZ = 304, c = document.createElement('canvas'); c.width = NX; c.height = NZ; const x = c.getContext('2d'), im = x.createImageData(NX, NZ), tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 16;
  const lev = [.02, .035, .06, .1, .16, .25, .38, .55], cols = [[44, 96, 178], [36, 132, 196], [24, 169, 168], [92, 190, 120], [196, 208, 84], [246, 186, 66], [240, 118, 48], [200, 34, 40]], al = [.34, .5, .62, .72, .8, .86, .92, .95];
  const paint = (half) => { for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const X = (i + .5) / NX * L - L / 2, z = (j + .5) / NZ * D, s = one(Math.abs(X - half), z) + one(Math.abs(X + half), z), k = (j * NX + i) * 4; let n = -1; while (n < 7 && s > lev[n + 1]) n++; const q = n < 0 ? [0, 0, 0] : cols[n]; im.data[k] = q[0]; im.data[k + 1] = q[1]; im.data[k + 2] = q[2]; im.data[k + 3] = n < 0 ? 0 : al[n] * 255; } x.putImageData(im, 0, 0); tex.needsUpdate = true; };
  const face = new T.Mesh(new T.PlaneGeometry(L, D), new T.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false })); face.position.set(0, D / 2, Wz / 2 + 1); scene.add(face);
  const wheels = []; for (const s of [-1, 1]) { const w = await wheel('fhwa-c09-3S2', (o) => /A2-R-out/.test(o.id)); w.group.rotation.y = s > 0 ? 0 : Math.PI; w.s = s; scene.add(shadows(w.group)); wheels.push(w); }
  const R = wheels[0].geometry.staticLoadedRadius;
  return { update(t) { const half = 175 + 95 * (.5 - .5 * Math.cos(TAU * t)); paint(half); wheels.forEach((w) => w.group.position.set(w.s * half, D + R, Wz / 2 - R - 20)); place(camera, { az: -.42 + .05 * Math.sin(TAU * t), ph: 1.24, r: 5000, at: [0, 780, 0], shift: [185, 10] }); } };
}
