// A real code for this site, from QR Studio's own encoder, raised off its card module by module.
import { T, ROOT, place, TAU } from '../studio.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
export const size = 20;
export const card = { app: 'QR Studio', eyebrow: 'Code generator', title: 'Designed Codes', sub: 'Shapes · Frames · Logos', specs: [['MODULE SHAPES', '8'], ['FRAMES', '9'], ['CONTENT TYPES', '6'], ['EXPORT', 'SVG · PNG']] };
export async function build({ scene, camera }) {
  await new Promise((ok, no) => { const s = document.createElement('script'); s.src = new URL('e-labs/qr-studio/qrcode.js', ROOT); s.onload = ok; s.onerror = no; document.head.append(s); });
  const code = window.QRCodeEngine.encode('https://www.johanncardenas.com', { ecl: 'M', errorCorrection: 'M' }), n = code.size, M = code.modules || code.matrix;
  const on = (x, y) => { const r = M[y]; return !!(r && r.length ? r[x] : M[y * n + x]); };
  const root = new T.Group(), pad = 3, tile = new T.Mesh(new RoundedBoxGeometry(n + pad * 2, n + pad * 2, 1.6, 6, .8), new T.MeshPhysicalMaterial({ color: 0xf7f8f9, roughness: .45, clearcoat: .4 }));
  tile.position.z = -.8; tile.castShadow = tile.receiveShadow = true; root.add(tile);
  const dark = new T.MeshPhysicalMaterial({ color: 0x0d141b, roughness: .5, clearcoat: .5 }), teal = new T.MeshPhysicalMaterial({ color: 0x087271, roughness: .45, clearcoat: .7 });
  const eye = (x, y) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7), cells = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (on(x, y) && !eye(x, y)) cells.push([x, y]);
  const inst = new T.InstancedMesh(new RoundedBoxGeometry(.96, .96, 1.6, 4, .22), dark, cells.length); inst.castShadow = inst.receiveShadow = true; root.add(inst);
  const ring = (r0, r1, cr0, cr1) => { const rr = (p, r, c) => { p.moveTo(-r + c, -r); p.lineTo(r - c, -r); p.quadraticCurveTo(r, -r, r, -r + c); p.lineTo(r, r - c); p.quadraticCurveTo(r, r, r - c, r); p.lineTo(-r + c, r); p.quadraticCurveTo(-r, r, -r, r - c); p.lineTo(-r, -r + c); p.quadraticCurveTo(-r, -r, -r + c, -r); return p; }; const s = rr(new T.Shape(), r1, cr1); if (r0) s.holes.push(rr(new T.Path(), r0, cr0)); return new T.ExtrudeGeometry(s, { depth: 1.1, bevelEnabled: true, bevelSize: .06, bevelThickness: .08, bevelSegments: 3, curveSegments: 14 }); };
  for (const [x, y] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (const [g, m] of [[ring(2.5, 3.44, 1.2, 1.9), dark], [ring(0, 1.44, 0, .7), teal]]) { const e = new T.Mesh(g, m); e.position.set(x - n / 2 + .5, n / 2 - y - .5, 0); e.castShadow = e.receiveShadow = true; root.add(e); }
  root.rotation.x = -.3; root.position.y = (n / 2 + pad) * Math.cos(.3) + .3; scene.add(root);
  const o = new T.Object3D();
  return { update(t) { cells.forEach(([x, y], i) => { const w = Math.max(0, Math.sin(TAU * (t - (x + y) / (2 * n)))) ** 3; o.position.set(x - n / 2 + .5, n / 2 - y - .5, .15 + 1.1 * w); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); }); inst.instanceMatrix.needsUpdate = true;
    place(camera, { az: -.52 + .09 * Math.sin(TAU * t), ph: 1.33, r: 104, at: [0, 15.2, -3], shift: [240, 28] }); } };
}
