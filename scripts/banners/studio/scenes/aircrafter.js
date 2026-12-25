// B777-300ER main-gear tire rolling off its own footprint: AirCrafter's generalized parabola over the
// seven ribs, height and colour both to scale, each ridge in line with the rib that makes it.
import { T, place, srgb, ramp, TAU } from '../studio.js';
import { glossy } from '../photo.js';
import { tire, ribs, aircraftArt } from '../tires.js';
import { pack, makeMaterials, aircraft, reflect } from '../cad.js';
const qs = new URLSearchParams(location.search);
export const size = 1000, photo = { span: 1300, centre: [-60, 560, 0], turn: -.35, floorSpan: 2.4 };
// the row AirCrafter reads out of aircraft.xlsx (same values as assets/js/e-labs-miniatures.js)
const row = { bi: [50, 35, 40, 90, 40, 35, 50], al: [.24, .08, .08, .20, .08, .08, .24], sig: [1.8, 1.1, 1.1, 1.1, 1.1, 1.1, 1.8], g: 10, P: 266305.367727, TiP: 1.524, L: 608.9791076660156 };
const sz = (i, xn, f) => {
  const P = row.P * f, den = (row.L * row.bi[i] * row.sig[i] * row.TiP) / (row.al[i] * P) - 1, n = Math.abs(1 / (2 * den));
  return (row.al[i] * P) / (row.L * row.bi[i]) * (1 + 1 / (2 * n)) * (1 - Math.pow(xn * xn, n));
};
const peak = Math.max(...row.bi.map((_, i) => sz(i, 0, 1)));
if (Math.abs(peak - 2.74) > .01) throw new Error('peak stress is ' + peak);
export const card = { app: 'AirCrafter', eyebrow: 'Contact stress', title: 'B777-300ER', sub: 'One main-gear tire, seven ribs', specs: [['WHEEL LOAD', '266 kN'], ['TIRE PRESSURE', '1.52 MPa'], ['PEAK STRESS', '2.74 MPa'], ['AIRCRAFT', '284']] };
const TURBO = ramp([[0, [28, 40, 140]], [.16, [20, 96, 190]], [.34, [0, 150, 150]], [.52, [70, 172, 62]], [.68, [232, 180, 20]], [.84, [232, 84, 14]], [1, [172, 10, 20]]]);

export async function build({ scene, camera, probe }) {
  const M = makeMaterials(), C = await pack('wheels', M), w = aircraft(C, tire({ spec: 'aircraft', pattern: ribs(row.bi, row.g), pitches: 60, art: aircraftArt('AIRCRAFTER'), q: +(qs.get('q') || 1.5) }));
  const R = w.R, X0 = 420, Hs = 330, NX = 120, NC = 3, W = row.bi.reduce((a, b) => a + b, 0) + row.g * 6;
  // the axle sits where a circle of the tire's radius meets the ground over the app's contact length
  const RL = f => Math.sqrt(R * R - (row.L * Math.sqrt(f) / 2) ** 2); w.load(RL(1)); w.group.position.set(X0, RL(1), 0); scene.add(w.group);
  reflect(w.metal, probe([X0, RL(1), 330], [w.metal]));
  const mat = glossy(new T.MeshPhysicalMaterial({ vertexColors: true, roughness: .55, clearcoat: .35, clearcoatRoughness: .35, side: T.DoubleSide })), group = new T.Group(), list = []; let z = -W / 2;
  row.bi.forEach((bw, r) => {                                               // a ridge: flat top, corners rounded over NC steps, walls to the ground
    const c = 4, cols = [[0, 0]]; for (let k = 0; k <= NC; k++) { const a = k / NC * Math.PI / 2; cols.push([c - c * Math.cos(a), 1 - Math.sin(a)]); } for (let k = NC; k >= 0; k--) { const a = k / NC * Math.PI / 2; cols.push([bw - c + c * Math.cos(a), 1 - Math.sin(a)]); } cols.push([bw, 0]);
    const nc = cols.length, g = new T.BufferGeometry(), idx = []; g.setAttribute('position', new T.BufferAttribute(new Float32Array((NX + 1) * nc * 3), 3)); g.setAttribute('color', new T.BufferAttribute(new Float32Array((NX + 1) * nc * 3), 3));
    for (let i = 0; i < NX; i++) for (let j = 0; j < nc - 1; j++) { const a = i * nc + j; idx.push(a, a + 1, a + nc, a + 1, a + nc + 1, a + nc); } g.setIndex(idx);
    const m = new T.Mesh(g, mat); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; group.add(m); list.push({ r, g, cols, z, c }); z += bw + row.g;
  });
  const plate = new T.Mesh(new T.BoxGeometry(row.L + 60, 8, W + 60), new T.MeshStandardMaterial({ color: 0x1d242b, roughness: .6 })); plate.position.y = 4; plate.receiveShadow = plate.castShadow = true; group.add(plate); group.position.set(-600, 0, 0); scene.add(group);
  const paint = (f) => list.forEach(({ r, g, cols, z, c }) => {
    const p = g.attributes.position.array, q = g.attributes.color.array, nc = cols.length;
    for (let i = 0; i <= NX; i++) { const xn = -Math.cos(Math.PI * i / NX), s = sz(r, xn, f), h = s / peak * Hs, top = srgb(...TURBO(s / (peak * 1.02)));
      for (let j = 0; j < nc; j++) { const k = (i * nc + j) * 3, wall = j === 0 || j === nc - 1, e = wall ? srgb(...TURBO(0)) : top; p[k] = xn * row.L / 2; p[k + 1] = 8 + (wall ? 0 : Math.max(0, h - Math.min(c, h) * cols[j][1])); p[k + 2] = z + cols[j][0]; q[k] = e[0]; q[k + 1] = e[1]; q[k + 2] = e[2]; } }
    g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true; g.computeVertexNormals();
  });
  return { update(t) { const s = Math.sin(TAU * t), f = 1 - .16 * (1 - Math.cos(TAU * t)), a = s * .16, rl = RL(f); paint(f); w.load(rl); w.roll(.55 - a); w.group.position.set(X0 + a * rl, rl, 0); place(camera, { az: -.66 + .06 * s, ph: 1.22, r: 4150, at: [0, 560, 0], shift: [205, 25] }); } };
}
