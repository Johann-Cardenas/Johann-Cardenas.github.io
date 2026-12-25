// B777-300ER main-gear tire beside the vertical contact stress it leaves: AirCrafter's generalized
// parabola over the seven ribs, height and colour both to scale.
import { T, place, shadows, srgb, ramp, TAU } from '../studio.js';
import { wheel } from '../wheels.js';
export const size = 1000;
// the row AirCrafter reads out of aircraft.xlsx (same values as assets/js/e-labs-miniatures.js)
const tire = { bi: [50, 35, 40, 90, 40, 35, 50], al: [.24, .08, .08, .20, .08, .08, .24], sig: [1.8, 1.1, 1.1, 1.1, 1.1, 1.1, 1.8], g: 10, P: 266305.367727, TiP: 1.524, L: 608.9791076660156 };
const sz = (i, xn, f) => {
  const P = tire.P * f, den = (tire.L * tire.bi[i] * tire.sig[i] * tire.TiP) / (tire.al[i] * P) - 1, n = Math.abs(1 / (2 * den));
  return (tire.al[i] * P) / (tire.L * tire.bi[i]) * (1 + 1 / (2 * n)) * (1 - Math.pow(xn * xn, n));
};
const peak = Math.max(...tire.bi.map((_, i) => sz(i, 0, 1)));
if (Math.abs(peak - 2.74) > .01) throw new Error('peak stress is ' + peak);
export const card = { app: 'AirCrafter', eyebrow: 'Contact stress', title: 'B777-300ER', sub: 'One main-gear tire, seven ribs', specs: [['WHEEL LOAD', '266 kN'], ['TIRE PRESSURE', '1.52 MPa'], ['PEAK STRESS', '2.74 MPa'], ['AIRCRAFT', '284']] };
const TURBO = ramp([[0, [30, 38, 130]], [.16, [22, 92, 180]], [.34, [10, 140, 140]], [.52, [70, 165, 70]], [.68, [225, 175, 30]], [.84, [225, 85, 20]], [1, [165, 12, 24]]]);

export async function build({ scene, camera }) {
  const w = await wheel('b777-300er', (o, i, all) => o === all.filter((q) => q.y > 3000 && q.geometry.staticLoadedRadius > 600).at(-1));
  window.B = [[w.wheels.length, w.geometry.staticLoadedRadius, 0], [0, 0, 0]];
  const R = w.geometry.staticLoadedRadius;
  w.group.position.set(380, R, -300); scene.add(shadows(w.group));
  const Hs = 400, NX = 72, NY = 6, W = tire.bi.reduce((a, b) => a + b, 0) + 60, group = new T.Group();
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: .6, envMapIntensity: .5, metalness: 0, side: T.DoubleSide });
  const ribs = []; let z = -W / 2;
  tire.bi.forEach((bw, r) => {
    const pos = [], idx = [], id = (i, j) => i * (NY + 3) + j;
    for (let i = 0; i <= NX; i++) for (let j = 0; j < NY + 3; j++) pos.push(-tire.L / 2 + tire.L * i / NX, 0, z + bw * Math.min(NY, Math.max(0, j - 1)) / NY);
    for (let i = 0; i < NX; i++) for (let j = 0; j < NY + 2; j++) idx.push(id(i, j), id(i, j + 1), id(i + 1, j), id(i + 1, j), id(i, j + 1), id(i + 1, j + 1));
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(pos.length), 3)); g.setIndex(idx);
    const m = new T.Mesh(g.toNonIndexed(), mat); m.castShadow = m.receiveShadow = true; group.add(m); ribs.push({ r, m, g });
    z += bw + tire.g;
  });
  const plate = new T.Mesh(new T.BoxGeometry(tire.L + 70, 10, W + 70), new T.MeshStandardMaterial({ color: 0x2a3138, roughness: .8 }));
  plate.position.y = 5; plate.receiveShadow = plate.castShadow = true; group.add(plate);
  group.position.set(-560, 0, 260); scene.add(group);
  const paint = (f) => ribs.forEach(({ r, m, g }) => {
    const p = g.attributes.position.array, c = g.attributes.color.array, n = NY + 3;
    for (let i = 0; i <= NX; i++) {
      const s = sz(r, -1 + 2 * i / NX, f), col = srgb(...TURBO(s / (peak * 1.05)));
      for (let j = 0; j < n; j++) { const k = (i * n + j) * 3, wall = j === 0 || j === n - 1; p[k + 1] = 10 + (wall ? 0 : s / peak * Hs); const q = wall ? srgb(...TURBO(0)) : col; c[k] = q[0]; c[k + 1] = q[1]; c[k + 2] = q[2]; }
    }
    const e = g.toNonIndexed(); m.geometry.dispose(); m.geometry = e; e.computeVertexNormals();
  });
  return { update(t) { const s = Math.sin(TAU * t); paint(1 - .16 * (1 - Math.cos(TAU * t))); w.roll(-s * .22); w.group.position.x = 380 + s * .22 * R; place(camera, { az: -.62 + .07 * s, ph: 1.2, r: 4500, at: [40, 560, 0], shift: [195, 25] }); } };
}
