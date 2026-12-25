// A dual drive assembly pressing on four layers. The stress is solved on load by LEAPS's own engine
// (solver.js) for a range of wheel loads at constant pressure, so the bulbs grow as the tires squash.
import { T, ROOT, place, TAU } from '../studio.js';
import { untone8 } from '../photo.js';
import { tire, drive, truckArt } from '../tires.js';
import { pack, makeMaterials, dual, reflect } from '../cad.js';
import { pavement } from '../materials.js';
const q = new URLSearchParams(location.search);
export const size = 1000, photo = { span: 1250, centre: [0, 720, 0], turn: -.35, floorSpan: 2.6 };
export const card = { app: 'LEAPS', eyebrow: 'Layered elastic', title: 'Dual Wheel', sub: 'Vertical stress in four layers', specs: [['WHEEL LOAD', '2 × 20 kN'], ['PRESSURE', '0.70 MPa'], ['SURFACE', '100 mm HMA'], ['ENGINE CHECKS', '112']] };
const p = .7, HALF = 165, D = 760, L = 1700, Wz = 800, LOADS = [6, 9, 12, 16, 20].map((kN) => kN * 1000);
const sunk = (P) => 527 - 34 * Math.pow(P / 28000, .85);                   // 34 mm at the 11R22.5's rated 28 kN
const RAMP = [[0, [38, 78, 178]], [.18, [26, 122, 200]], [.36, [20, 166, 170]], [.52, [92, 190, 108]], [.66, [214, 208, 70]], [.8, [246, 160, 48]], [.91, [232, 84, 38]], [1, [186, 22, 34]]].map(([t, c]) => [t, untone8(...c)]);
const ramp = (t) => { t = Math.min(1, Math.max(0, t)); let i = 1; while (i < RAMP.length - 1 && t > RAMP[i][0]) i++; const [a, u] = RAMP[i - 1], [b, v] = RAMP[i], f = (t - a) / (b - a); return u.map((x, k) => x + (v[k] - x) * f); };

export async function build({ scene, camera, probe }) {
  await new Promise((ok, no) => { const s = document.createElement('script'); s.src = new URL('e-labs/leaps/solver.js', ROOT); s.onload = ok; s.onerror = no; document.head.append(s); });
  const RR = 1500, nr = 76, nz = 46, pts = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nr; i++) pts.push({ x: RR * Math.pow(i / (nr - 1), 1.6), y: 0, z: Math.max(.5, D * Math.pow(j / (nz - 1), 1.35)) });
  const solved = LOADS.map((P) => { const r = window.LEAPS.solve({ layers: [{ h: 100, E: 3000, nu: .35 }, { h: 200, E: 300, nu: .35 }, { h: 300, E: 150, nu: .35 }, { h: 0, E: 60, nu: .4 }], interfaces: [{ bond: 'bonded' }, { bond: 'bonded' }, { bond: 'bonded' }], loads: [{ x: 0, y: 0, p, a: Math.sqrt(P / Math.PI / p) }], points: pts }), S = (r.points || r.results || r).map((o) => -o.sig.zz); if (!(Math.abs(S[0] - p) < .02)) throw new Error('surface stress is ' + S[0]); return S; });
  const NX = 1020, NZ = 456, field = solved.map((S) => { const f = new Float32Array(NX * NZ), one = (r, z) => { const u = Math.min(nr - 1.001, Math.pow(Math.min(1, r / RR), 1 / 1.6) * (nr - 1)), v = Math.min(nz - 1.001, Math.pow(z / D, 1 / 1.35) * (nz - 1)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * nr + i; return (S[k] * (1 - a) + S[k + 1] * a) * (1 - b) + (S[k + nr] * (1 - a) + S[k + nr + 1] * a) * b; };
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const X = (i + .5) / NX * L - L / 2, z = (j + .5) / NZ * D; f[j * NX + i] = one(Math.abs(X - HALF), z) + one(Math.abs(X + HALF), z); } return f; });
  const P = await pavement(), hs = [['p401', 100], ['p209', 200], ['p154', 300], ['subgrade', D - 600]]; let y = D;
  hs.forEach(([k, h]) => { const b = P.box(k, L, h, Wz); y -= h; b.position.y = y + h / 2; scene.add(b); });
  const px = new Float32Array(NX * NZ * 4), tex = new T.DataTexture(px, NX, NZ, T.RGBAFormat, T.FloatType); tex.magFilter = tex.minFilter = T.LinearFilter; tex.flipY = true;
  const lo = Math.log(.018), hi = Math.log(.72), LEV = [.02, .035, .06, .1, .16, .25, .38, .55].map((v) => (Math.log(v) - lo) / (hi - lo)), g = new Float32Array(NX * NZ);
  const paint = (load) => {
    let i = 1; while (i < LOADS.length - 1 && load > LOADS[i]) i++; const f = (load - LOADS[i - 1]) / (LOADS[i] - LOADS[i - 1]), A = field[i - 1], B = field[i];
    for (let k = 0; k < g.length; k++) g[k] = (Math.log(Math.max(1e-5, A[k] + (B[k] - A[k]) * f)) - lo) / (hi - lo);
    for (let j = 0; j < NZ; j++) for (let n = 0; n < NX; n++) {
      const k = j * NX + n, t = g[k], c = ramp(t), gx = (g[j * NX + Math.min(NX - 1, n + 1)] - g[j * NX + Math.max(0, n - 1)]) / 2, gy = (g[Math.min(NZ - 1, j + 1) * NX + n] - g[Math.max(0, j - 1) * NX + n]) / 2, w = Math.hypot(gx, gy) + 1e-6;
      let line = 0; for (const l of LEV) line = Math.max(line, 1 - Math.min(1, Math.max(0, Math.abs(t - l) / w - .55)));                      // thin iso-lines, about one pixel
      const a = Math.min(1, Math.max(0, (t - .02) / .1)) * (.62 + .34 * Math.min(1, t * 1.4)), u = line * .5 * Math.min(1, a * 3); px[k * 4] = c[0] * (1 - u); px[k * 4 + 1] = c[1] * (1 - u); px[k * 4 + 2] = c[2] * (1 - u); px[k * 4 + 3] = a + (1 - a) * u * .5;
    } tex.needsUpdate = true;
  };
  const face = new T.Mesh(new T.PlaneGeometry(L, D), new T.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false })); face.position.set(0, D / 2, Wz / 2 + 1); scene.add(face);
  const M = makeMaterials(), C = await pack('wheels', M), d = dual(C, tire({ spec: 'truck', pattern: drive, pitches: 54, art: truckArt('LEAPS'), q: +(q.get('q') || 1.5) }), 'drive');
  const Z = Wz / 2 - 300, G = new T.Group(); d.group.rotation.y = -Math.PI / 2; G.add(d.group); G.position.set(0, D + 500, Z); scene.add(G); d.roll(.42);
  reflect(d.metal, probe([-230, D + 500, Z], [d.metal]));
  return { update(t) { const load = LOADS[0] + (LOADS.at(-1) - LOADS[0]) * (.5 + .5 * Math.cos(TAU * t)), RL = sunk(load); paint(load); d.load(RL); G.position.y = D + RL; place(camera, { az: -.56 + .05 * Math.sin(TAU * t), ph: 1.24, r: 5000, at: [0, 860, 0], shift: [185, -4] }); } };
}
