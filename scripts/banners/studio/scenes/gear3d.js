// FHWA Class 9 at true scale: Gear3D's own tractor-semitrailer, wheels, axles and frame, with its
// axle spacings laid on the ground as the app dimensions them.
import { T, place, shadows, TAU } from '../studio.js';
import { vehicle, count } from '../wheels.js';
export const size = 8;
export let card;
export async function build({ scene, camera }) {
  const v = await vehicle('fhwa-c09-3S2', { body: true, chassis: true });
  const L = v.layout, len = Math.max(...L.axles.map((a) => a.x)) - Math.min(...L.axles.map((a) => a.x));
  card = { app: 'Gear3D', eyebrow: 'True to scale', title: 'Class 9 Truck', sub: 'Axles · Tires · Contact patches', specs: [['AXLES', L.axles.length], ['TIRES', L.wheels.length], ['WHEELBASE', (len / 1000).toFixed(1) + ' m'], ['VEHICLES', (await count()).vehicles]] };
  v.styleBody({ surface: 'solid', color: '#3a4550', finish: 'satin', opacity: .8 });
  const paint = new T.MeshPhysicalMaterial({ color: 0x0b7978, roughness: .42, metalness: 0, clearcoat: .8, clearcoatRoughness: .2, side: T.DoubleSide });
  const white = new T.MeshPhysicalMaterial({ color: 0xf1f3f5, roughness: .5, clearcoat: .3, side: T.DoubleSide }), glass = new T.MeshPhysicalMaterial({ color: 0x10181f, roughness: .08, metalness: .2, clearcoat: 1, side: T.DoubleSide });
  const names = [];
  v.root.traverse((o) => { if (!/^vehicle-body:/.test(o.name)) return; const n = o.name.slice(13), hex = o.material.userData.bodyBaseColor; names.push(n + ':' + hex.toString(16));
    if (hex === 0x294859) o.material = glass; else if (/^(hood|tractor|fender|sleeper|roof|visor|fairing)/.test(n)) o.material = paint; else if (/trailer|van|box/.test(n) && hex !== 0x536a78 && hex !== 0x435765) o.material = white; });
  window.NAMES = [...new Set(names)].join(' ');
  scene.add(v.root); shadows(v.root);
  const ink = new T.MeshBasicMaterial({ color: 0x0b7675 }), X = 1.95, xs = [...new Set(v.layout.axles.map((a) => a.x / 1000))].sort((a, b) => a - b);
  const bar = (x, z, w, l) => { const m = new T.Mesh(new T.BoxGeometry(w, .012, l), ink); m.position.set(x, .012, z); scene.add(m); };
  xs.forEach((z) => bar(X, z, .5, .035));
  for (let i = 1; i < xs.length; i++) bar(X, (xs[i] + xs[i - 1]) / 2, .035, xs[i] - xs[i - 1]);
  return { update(t) { place(camera, { az: 2.42 + .06 * Math.sin(TAU * t), ph: 1.29, r: 28.5, at: [0, 1.75, 7.1], shift: [135, 50] }); } };
}
