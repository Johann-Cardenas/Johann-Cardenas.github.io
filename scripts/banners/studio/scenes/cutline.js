// A vertical edit on a phone in front of its own timeline: clips, captions and the beat they are cut
// to. The footage is the Road Bike Project, rendered in this studio (assets/ride-*.webp).
import { T, ROOT, place, TAU } from '../studio.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
export const size = 130;
export const card = { app: 'Cutline', eyebrow: 'Cut on the beat', title: 'Vertical Video', sub: 'Clips · Captions', specs: [['EXPORT', '4K · 60 fps'], ['TITLE FONTS', '33'], ['UPLOADS', 'None'], ['ENGINE CHECKS', '789']] };
const img = (n) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = new URL(`scripts/banners/studio/assets/ride-${n}.webp`, ROOT); });
const LEN = [52, 34, 44, 38], X0 = -LEN.reduce((a, b) => a + b) / 2;
export async function build({ scene, camera }) {
  const pics = await Promise.all([1, 2, 3, 4].map(img)), dark = new T.MeshPhysicalMaterial({ color: 0x0e1217, roughness: .3, metalness: .5, clearcoat: .8 });
  const tex = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 16; return [c.getContext('2d'), t]; };
  const cover = (x, i, X, Y, W, H, z = 1, dx = 0) => { const s = Math.max(W / i.width, H / i.height) * z; x.save(); x.beginPath(); x.rect(X, Y, W, H); x.clip(); x.drawImage(i, X + W / 2 - i.width * s / 2 + dx * W, Y + H / 2 - i.height * s / 2, i.width * s, i.height * s); x.restore(); };
  // phone
  const phone = new T.Group(), shell = new T.Mesh(new RoundedBoxGeometry(76, 156, 8.4, 8, 4.1), dark); shell.castShadow = shell.receiveShadow = true; phone.add(shell);
  const [sx, st] = tex(720, 1504), rr = (w, h, r) => { const s = new T.Shape(); s.moveTo(-w / 2 + r, -h / 2); s.lineTo(w / 2 - r, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r); s.lineTo(w / 2, h / 2 - r); s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); s.lineTo(-w / 2 + r, h / 2); s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); s.lineTo(-w / 2, -h / 2 + r); s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2); return new T.ShapeGeometry(s, 16); };
  const sg = rr(71, 151, 7), uv = sg.attributes.uv, sp = sg.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, sp.getX(i) / 71 + .5, sp.getY(i) / 151 + .5);
  const screen = new T.Mesh(sg, new T.MeshBasicMaterial({ map: st, toneMapped: false })); screen.position.z = 4.3; phone.add(screen); phone.position.set(-78, 84, 26); phone.rotation.set(-.1, .3, 0); scene.add(phone);
  const total = LEN.reduce((a, b) => a + b), frame = (t) => { let u = t * total, i = 0; while (i < 3 && u > LEN[i]) u -= LEN[i++]; const f = u / LEN[i], x = sx; cover(x, pics[i], 0, 0, 720, 1504, 1.06 + .1 * f, .02 - .04 * f);
    const g = x.createLinearGradient(0, 900, 0, 1504); g.addColorStop(0, 'rgba(10,14,20,0)'); g.addColorStop(1, 'rgba(10,14,20,.62)'); x.fillStyle = g; x.fillRect(0, 900, 720, 604);
    const words = [['RIDE', 'day'], ['CLEAN', 'lines'], ['EVERY', 'watt'], ['ONE', 'more']][i]; x.textAlign = 'center'; x.fillStyle = '#fff'; x.font = '860 132px Archivo'; x.fillText(words[0], 360, 1210); x.fillStyle = '#2ee6e3'; x.font = 'italic 600 124px Archivo'; x.fillText(words[1], 360, 1326);
    x.fillStyle = 'rgba(255,255,255,.35)'; x.fillRect(60, 1424, 600, 8); x.fillStyle = '#fff'; x.fillRect(60, 1424, 600 * t, 8); x.fillStyle = '#0e1217'; x.beginPath(); x.roundRect(270, 26, 180, 50, 25); x.fill(); st.needsUpdate = true; };
  // timeline
  const tl = new T.Group(); tl.position.set(46, 0, -26); tl.rotation.y = -.12; scene.add(tl);
  const block = (w, h, d, X, Y, m) => { const b = new T.Mesh(new RoundedBoxGeometry(w, h, d, 5, 1.6), m); b.position.set(X, Y, 0); b.castShadow = b.receiveShadow = true; tl.add(b); return b; };
  let X = X0; LEN.forEach((l, i) => { const w = l - 2, [x, t] = tex(Math.round(w * 14), 34 * 14), n = Math.round(w / 17); for (let k = 0; k < n; k++) cover(x, pics[i], k * x.canvas.width / n, 0, x.canvas.width / n - 2, 34 * 14, 1.1, .08 * (k - n / 2) / n); const edge = new T.MeshPhysicalMaterial({ color: 0x0b6f6e, roughness: .4, clearcoat: .5 }); block(w, 36, 7, X + l / 2, 80, edge); const f = new T.Mesh(new T.PlaneGeometry(w - 2.4, 33.4), new T.MeshBasicMaterial({ map: t, toneMapped: false })); f.position.set(X + l / 2, 80, 3.6); tl.add(f); X += l; });
  const amber = new T.MeshPhysicalMaterial({ color: 0xd9861a, roughness: .45, clearcoat: .4 }), ind = new T.MeshPhysicalMaterial({ color: 0x4a48c8, roughness: .45, clearcoat: .4 }); [[0, 40], [54, 28], [90, 36], [134, 30]].forEach(([a, l]) => block(l, 11, 6, X0 + a + l / 2, 108, amber)); block(58, 11, 6, X0 + 96, 122, ind);
  const bars = 58, step = total / bars, bm = new T.MeshPhysicalMaterial({ color: 0x0f8f8e, roughness: .4, clearcoat: .4 }), wave = new T.InstancedMesh(new RoundedBoxGeometry(1.7, 1, 6, 3, .5), bm, bars); wave.castShadow = wave.receiveShadow = true; tl.add(wave);
  const amp = (i) => 5 + 16 * Math.abs(Math.sin(i * .9) * .55 + Math.sin(i * 2.3 + 1) * .3) + (i % 8 === 0 ? 15 : i % 4 === 0 ? 7 : 0), o = new T.Object3D();
  const head = new T.Group(), hm = new T.MeshStandardMaterial({ color: 0xe5402a, roughness: .4 }), pole = new T.Mesh(new T.BoxGeometry(1, 122, 1), hm), knob = new T.Mesh(new T.SphereGeometry(3.4, 24, 16), hm); pole.position.y = 71; knob.position.y = 133; pole.castShadow = knob.castShadow = true; head.add(pole, knob); head.position.z = 6.4; tl.add(head);
  return { update(t) { const u = (t + .62) % 1; frame(u); head.position.x = X0 + u * total; for (let i = 0; i < bars; i++) { const near = Math.max(0, 1 - Math.abs((i + .5) / bars - u) * 14), h = amp(i) * (1 + .5 * near); o.position.set(X0 + (i + .5) * step, 40, 0); o.scale.set(1, h, 1); o.updateMatrix(); wave.setMatrixAt(i, o.matrix); } wave.instanceMatrix.needsUpdate = true;
    place(camera, { az: .3 + .07 * Math.sin(TAU * t), ph: 1.36, r: 525, at: [18, 80, 0], shift: [196, 34] }); } };
}
