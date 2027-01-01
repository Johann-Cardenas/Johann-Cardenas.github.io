// The indoor trainer under the second bike of the Fit tab: a direct-drive unit in place of the rear wheel, and the
// front disc rotor. Side-view sizes are read from the owner's video; the rest is plain shape, not a product drawing.
import * as T from 'three';
import { V, rod, lathe, merge, place } from './kit.js';

/** `hp` are the frame's hardpoints, `ground` the floor's height; both from the built bike. */
export function buildTrainer(hp, ground) {
  const g = new T.Group(), { ra, fa } = hp, add = (geo, m, name) => { const q = new T.Mesh(geo, m); q.castShadow = q.receiveShadow = true; q.raycast = () => {}; q.name = name; g.add(q); return q; };
  const body = new T.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.62, metalness: 0.1 }), metal = new T.MeshStandardMaterial({ color: 0x8f969d, roughness: 0.38, metalness: 0.85 }), rubber = new T.MeshStandardMaterial({ color: 0x0f1012, roughness: 0.9 });
  const at = (x, y, z) => V(ra.x + x, ra.y + y, z), Z = V(0, 0, 1), floor = ground + 14;
  // flywheel housing on the far side, its bright rim, and the hub that carries the cassette
  add(place(lathe([[0, -17], [146, -17], [156, -12], [158, 0], [156, 12], [146, 17], [0, 17]], 96), at(0, 0, -62), Z), body, 'Flywheel cover');
  add(place(lathe([[150, -18.4], [158.6, -13], [158.6, -9], [150, -14.4]], 96), at(0, 0, -62), Z), metal, 'Flywheel rim');
  add(place(lathe([[0, 15], [52, 17.6], [56, 21], [0, 23]], 64), at(0, 0, -62), Z), metal, 'Flywheel hub');
  add(rod(at(0, 0, -48), at(0, 0, 30), 17, 17, 32), metal, 'Axle body');
  // upright and the two cross feet
  const post = new T.Shape(); post.moveTo(-64, 20); post.lineTo(58, 20); post.lineTo(96, floor - ra.y + 34); post.lineTo(96, floor - ra.y); post.lineTo(-150, floor - ra.y); post.lineTo(-150, floor - ra.y + 30); post.closePath();
  const plate = new T.ExtrudeGeometry(post, { depth: 52, bevelEnabled: true, bevelSize: 5, bevelThickness: 5, bevelSegments: 3 }); plate.translate(ra.x, ra.y, -118); add(plate, body, 'Stand');
  for (const [x, w] of [[74, 265], [-138, 215]]) { add(rod(at(x, floor - ra.y + 12, -w), at(x, floor - ra.y + 12, w), 13, 13, 24), body, 'Foot'); add(merge([-w, w].map((z) => rod(at(x, floor - ra.y + 12, z - 16), at(x, floor - ra.y + 12, z + 16), 17, 17, 24))), rubber, 'Foot pad'); }
  // front disc rotor on the left of the hub
  const r = new T.Shape(); r.absarc(0, 0, 80, 0, 2 * Math.PI); const h = new T.Path(); h.absarc(0, 0, 65, 0, 2 * Math.PI, true); r.holes.push(h);
  const ring = new T.ExtrudeGeometry(r, { depth: 1.8, bevelEnabled: false, curveSegments: 72 }); ring.translate(fa.x, fa.y, -37); add(ring, metal, 'Disc rotor');
  add(merge(Array.from({ length: 6 }, (_, i) => { const a = i * Math.PI / 3; return rod(V(fa.x + 20 * Math.cos(a), fa.y + 20 * Math.sin(a), -36), V(fa.x + 67 * Math.cos(a + 0.35), fa.y + 67 * Math.sin(a + 0.35), -36), 2.6, 2, 10); })), metal, 'Rotor arms');
  return g;
}
