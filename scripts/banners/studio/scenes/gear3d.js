// FHWA Class 9 at true scale: a CAD tractor and 53 ft van on the axle positions, tracks and dual
// spacing of Gear3D's own vehicle, with its axle spacings laid on the ground as the app dimensions them.
import { T, place, TAU } from '../studio.js';
import { glossy, horizon } from '../photo.js';
import { tire, drive, rib, truckArt } from '../tires.js';
import { pack, makeMaterials, dual, steer, reflect } from '../cad.js';
import { library } from '../library.js';
const qs = new URLSearchParams(location.search), num = (k, d) => +(qs.get(k) || d);
export const size = 8, photo = { span: 12.5, centre: [0, 1.6, 9], turn: 2.6, floorSpan: 1.25, still: true, floorLamps: 520, mirrors: horizon };
export let card;
export async function build({ scene, camera, probe }) {
  const lib = await library(), L = lib.layout('fhwa-c09-3S2'), xs = [...new Set(L.axles.map((a) => a.x))].sort((a, b) => a - b), len = xs.at(-1) - xs[0];
  if (xs.join() !== '0,5486,6797,16200,17511') throw new Error('the CAD truck is built for other axles: ' + xs);
  card = { app: 'Gear3D', eyebrow: 'True to scale', title: 'Class 9 Truck', sub: 'Axles · Tires · Contact patches', specs: [['AXLES', L.axles.length], ['TIRES', L.wheels.length], ['WHEELBASE', (len / 1000).toFixed(1) + ' m'], ['VEHICLES', lib.vehicles]] };
  const M = makeMaterials(), phys = (color, o) => glossy(new T.MeshPhysicalMaterial({ color, roughness: .5, clearcoat: 1, clearcoatRoughness: .05, ...o })), std = (color, roughness = .7) => new T.MeshStandardMaterial({ color, roughness });
  Object.assign(M, {
    paint: phys(0x07686b, { metalness: .25, roughness: .42 }), van: phys(0xe9ebec, { roughness: .6, clearcoat: .45, clearcoatRoughness: .22 }), white: phys(0xf2f3f4), silver: phys(0xd9dde0, { clearcoat: .6 }), glass: phys(0x0a1014, { roughness: .1, clearcoatRoughness: .02 }), mirror: M.chrome, polished: M.aluminium.clone(),
    lens: phys(0x8f9ba2, { roughness: .16, metalness: .85, clearcoatRoughness: .02 }), reflector: M.chrome, amber: phys(0xc65a08, { roughness: .3 }), rail: glossy(new T.MeshStandardMaterial({ color: 0xc3c7ca, metalness: 1, roughness: .36 })), tread: glossy(new T.MeshStandardMaterial({ color: 0x9da2a6, metalness: 1, roughness: .42 })),
    chrome2: glossy(Object.assign(M.chrome.clone(), { side: T.DoubleSide })), paint2: phys(0x07686b, { metalness: .25, roughness: .42, side: T.DoubleSide }), tapered: std(0xb01218, .4), tapewhite: std(0xf4f4f4, .4), wood: std(0x7a5a3a), gearleg: std(0x2b2f33, .5), black: std(0x15171a, .55) });
  M.polished = glossy(new T.MeshStandardMaterial({ color: 0xdde0e2, metalness: 1, roughness: .13 }));
  const cad = await pack('truck', M), C = await pack('wheels', M), root = new T.Group(), body = cad.make();
  // CAD: x rearwards, y to the side, z up. Scene: x to the side, y up, z rearwards.
  body.applyMatrix4(new T.Matrix4().makeBasis(new T.Vector3(0, 0, 1), new T.Vector3(1, 0, 0), new T.Vector3(0, 1, 0))); root.add(body); root.scale.setScalar(.001); scene.add(root);
  const Q = num('q', 3.2), RL = 497, make = { steer: tire({ spec: 'truck', pattern: rib, pitches: 96, art: truckArt('GEAR3D'), q: Q }), drive: tire({ spec: 'truck', pattern: drive, pitches: 54, art: truckArt('GEAR3D'), q: Q }) }; make.trailer = make.steer;
  for (const a of L.axles) for (const s of [1, -1]) {
    const w = L.wheels.filter((v) => v.axleId === a.id && Math.sign(v.y) === s), y = w.reduce((q, v) => q + v.y, 0) / w.length, d = a.role === 'steer' ? steer(C, make.steer) : dual(C, make[a.role], a.role); if (w.length !== (a.role === 'steer' ? 1 : 2)) throw new Error('wheels on ' + a.id);
    d.load(RL); d.roll(.4); d.metal.rotation.z = .4 + a.x * .001; d.group.rotation.y = s * Math.PI / 2; d.group.position.set(y, RL, a.x); root.add(d.group);
  }
  // the van carries the app's name, as the tires do
  const c = document.createElement('canvas'); c.width = 2048; c.height = 400; const x = c.getContext('2d'); x.font = '800 330px Archivo'; x.fontStretch = 'expanded'; x.letterSpacing = '14px'; x.textBaseline = 'middle'; x.fillStyle = '#fff'; x.fillText('GEAR3D', 20, 215); const tw = x.measureText('GEAR3D').width + 40;
  const map = new T.CanvasTexture(c); map.anisotropy = 16; const sign = new T.Mesh(new T.PlaneGeometry(2048 / 330 * 1000, 400 / 330 * 1000), phys(0x07686b, { alphaMap: map, transparent: true, roughness: .6, clearcoat: .45, clearcoatRoughness: .22, polygonOffset: true, polygonOffsetFactor: -2 }));
  sign.rotation.y = Math.PI / 2; sign.position.set(1296.5, 2760, 12200 - (2048 - tw) / 2 / 330 * 1000); sign.receiveShadow = true; root.add(sign);
  // air and power lines from the sleeper to the trailer's nose
  [[-170, 0xb01218], [0, 0x1b1d20], [170, 0x1450a0]].forEach(([y, color], i) => { const pts = []; for (let k = 0; k <= 700; k++) { const f = k / 700, a = f * TAU * 24, r = 26 * Math.min(1, f * 12, (1 - f) * 12); pts.push(new T.Vector3(y + r * Math.cos(a), 1720 - 330 * Math.sin(Math.PI * f) + r * Math.sin(a) - 20 * i, 4470 + 790 * f)); } const m = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 1800, 7, 6), std(color, .45)); m.castShadow = m.receiveShadow = true; root.add(m); });
  const ink = new T.MeshBasicMaterial({ color: 0x0b7675 }), X = 1.95, bar = (x, z, w, l) => { const m = new T.Mesh(new T.BoxGeometry(w, .012, l), ink); m.position.set(x, .008, z); scene.add(m); };
  xs.forEach((z) => bar(X, z / 1000, .5, .035)); for (let i = 1; i < xs.length; i++) bar(X, (xs[i] + xs[i - 1]) / 2000, .035, (xs[i] - xs[i - 1]) / 1000);
  const at = (qs.get('at') || '0,1.7,5').split(',').map(Number), sh = (qs.get('sh') || '212,66').split(',').map(Number);
  return { update(t) { place(camera, { az: num('az', 2.36) + .05 * Math.sin(TAU * t), ph: num('ph', 1.365), r: num('r', 17.2), at, shift: sh, fov: num('fov', 40) }); } };
}
