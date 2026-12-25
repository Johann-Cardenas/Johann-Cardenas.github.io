// An airfield section in Cross-Section Studio's own materials, stepped as the app draws it.
import { T, place, TAU } from '../studio.js';
import { pavement } from '../materials.js';
export const size = 1000;
export const card = { app: 'Cross-Section Studio', eyebrow: 'Pavement figures', title: 'Flexible Section', sub: 'P-401 · P-209 · P-154', specs: [['SURFACE', '125 mm'], ['BASE', '200 mm'], ['SUBBASE', '300 mm'], ['MATERIALS', '18']] };
export async function build({ scene, camera }) {
  const P = await pavement(), L = 1750, W = 1250, st = 170, layers = [['p401', 125], ['p209', 200], ['p154', 300], ['subgrade', 380]], total = layers.reduce((s, l) => s + l[1], 0);
  let y = total; const boxes = layers.map(([k, h], i) => { const l = L - (layers.length - 1 - i) * st, d = W - (layers.length - 1 - i) * st, b = P.box(k, l, h, d); y -= h; b.position.set(-(L - l) / 2, y + h / 2, -(W - d) / 2); b.userData.y = b.position.y; scene.add(b); return b; });
  return { update(t) { const e = .5 - .5 * Math.cos(TAU * t); boxes.forEach((b, i) => { b.position.y = b.userData.y + (boxes.length - 1 - i) * 135 * e; }); place(camera, { az: .72 + .06 * Math.sin(TAU * t), ph: 1.1, r: 5000, at: [0, 480, 0], shift: [190, 25] }); } };
}
