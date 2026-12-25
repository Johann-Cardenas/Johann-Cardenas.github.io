// Sheets being reorganised: a finished stack, and three real-looking pages lifted off it with the
// things PDF Studio does to a page (highlight, sign, redact, number).
import { T, W, H, place, TAU } from '../studio.js';
export const size = 260;
export const card = { app: 'PDF Studio', eyebrow: 'Documents', title: '35 PDF Tools', sub: 'Merge · Sign · Redact', specs: [['UPLOADS', 'None'], ['ACCOUNT', 'None'], ['RUNS', 'In the browser']] };
const PW = 210, PH = 297, K = 5, INK = '#17212b', MUTE = '#4d5b6a', INDIGO = '#4f46e5', RED = '#e4572e';
const TEXT = 'Contact stresses between a tire and the pavement are neither uniform nor purely vertical. The tread ribs carry different shares of the load, and the edges of the footprint often carry the most. Measured fields are therefore used to drive layered and finite element models, whose strains at the bottom of the asphalt and at the top of the subgrade are then related to pavement life. '.repeat(4).split(' ');
function sheet(draw) {
  const c = document.createElement('canvas'); c.width = PW * K; c.height = PH * K; const x = c.getContext('2d'); x.scale(K, K); x.fillStyle = '#fff'; x.fillRect(0, 0, PW, PH); draw(x);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 16; return t;
}
const font = (x, w, s, st = 100) => { x.font = `${w} ${s}px Archivo`; x.fontStretch = 'normal'; };
function para(x, X, Y, w, lines, o = {}) { font(x, 480, 4.2); let i = o.from || 0; for (let l = 0; l < lines; l++) { let s = ''; while (x.measureText(s + TEXT[i % TEXT.length] + ' ').width < w) s += TEXT[i++ % TEXT.length] + ' '; if (o.mark?.includes(l)) { x.fillStyle = '#ffe27a'; x.fillRect(X - 1, Y + l * 6.4 - 4.3, w + 1, 6); } if (o.bar?.includes(l)) { x.fillStyle = INK; x.fillRect(X + w * (l % 2 ? .1 : .32), Y + l * 6.4 - 4, w * .52, 5.4); } x.fillStyle = '#17212b'; if (!o.bar?.includes(l)) x.fillText(s.trim(), X, Y + l * 6.4); else { x.save(); x.beginPath(); x.rect(X, Y + l * 6.4 - 6, w * (l % 2 ? .09 : .31), 8); x.clip(); x.fillText(s.trim(), X, Y + l * 6.4); x.restore(); } } }
const foot = (x, n) => { x.fillStyle = MUTE; font(x, 500, 4); x.textAlign = 'right'; x.fillText(String(n), PW - 20, PH - 14); x.textAlign = 'left'; x.fillText('Pavement mechanics', 20, PH - 14); };
const report = (x) => {
  x.fillStyle = INDIGO; x.fillRect(20, 20, 26, 3); x.fillStyle = INK; font(x, 780, 15); x.fillText('Tire contact stress', 20, 44); x.fillText('and pavement life', 20, 60); x.fillStyle = MUTE; font(x, 450, 5.4); x.fillText('Technical note · 12 pages', 20, 71);
  para(x, 20, 88, 170, 5, { mark: [2, 3] });
  // chart
  x.fillStyle = '#f4f5fa'; x.fillRect(20, 124, 170, 84); x.strokeStyle = '#dfe2ec'; x.lineWidth = .4; for (let i = 1; i < 5; i++) { x.beginPath(); x.moveTo(30, 124 + i * 16.8); x.lineTo(182, 124 + i * 16.8); x.stroke(); }
  [[INDIGO, 58, 1], [RED, 40, .8], ['#18a9a8', 24, 1.1]].forEach(([c, h, n]) => { x.strokeStyle = c; x.lineWidth = 1.5; x.beginPath(); for (let i = 0; i <= 80; i++) { const u = -1 + i / 40, y = 200 - h * Math.max(0, 1 - Math.pow(Math.abs(u), 2.6 * n)); i ? x.lineTo(32 + i * 1.86, y) : x.moveTo(32, y); } x.stroke(); });
  para(x, 20, 222, 170, 3, { from: 60 });
  // signature
  x.strokeStyle = '#1f2fae'; x.lineWidth = 1.3; x.lineCap = 'round'; x.beginPath(); x.moveTo(112, 262); x.bezierCurveTo(118, 236, 126, 240, 121, 262); x.bezierCurveTo(118, 276, 108, 272, 116, 262); x.bezierCurveTo(126, 250, 130, 256, 130, 262); x.bezierCurveTo(134, 252, 138, 254, 138, 262); x.bezierCurveTo(142, 246, 146, 246, 145, 262); x.bezierCurveTo(150, 254, 154, 254, 154, 262); x.bezierCurveTo(160, 252, 166, 254, 186, 256); x.stroke();
  x.strokeStyle = '#b9c1ca'; x.lineWidth = .5; x.beginPath(); x.moveTo(108, 268); x.lineTo(190, 268); x.stroke(); foot(x, 1);
};
const redact = (x) => { x.fillStyle = INK; font(x, 750, 9); x.fillText('Agreement', 20, 34); para(x, 20, 50, 170, 14, { from: 20, bar: [2, 5, 9] }); x.fillStyle = '#f4f5fa'; x.fillRect(20, 146, 170, 58); for (let r = 0; r < 5; r++) { x.fillStyle = r ? '#8b97a4' : INK; for (let c = 0; c < 4; c++) x.fillRect(27 + c * 42, 154 + r * 10.5, r ? 20 + (r * 7 + c * 5) % 12 : 26, 2.2); } para(x, 20, 220, 170, 8, { from: 90 }); foot(x, 2); };
const photo = (x) => { const g = x.createLinearGradient(0, 0, 0, 150); g.addColorStop(0, '#312e81'); g.addColorStop(.6, '#4f46e5'); g.addColorStop(1, '#f97352'); x.fillStyle = g; x.fillRect(0, 0, PW, 168); x.fillStyle = 'rgba(255,255,255,.92)'; x.beginPath(); x.arc(148, 118, 21, 0, TAU); x.fill(); x.fillStyle = '#1e1b4b'; x.beginPath(); x.moveTo(0, 168); x.lineTo(0, 138); x.bezierCurveTo(50, 104, 80, 140, 116, 134); x.bezierCurveTo(150, 128, 170, 112, PW, 128); x.lineTo(PW, 168); x.fill(); x.fillStyle = INK; font(x, 780, 13); x.fillText('Annual report', 20, 194); para(x, 20, 210, 170, 9, { from: 40 }); foot(x, 3); };

export async function build({ scene, camera }) {
  const paper = (map) => new T.MeshStandardMaterial({ map, color: 0xc9c9c9, roughness: .9, side: T.FrontSide, envMapIntensity: .8 }), back = new T.MeshStandardMaterial({ color: 0xf4f4f2, roughness: .85, side: T.BackSide });
  const stack = new T.Group(); for (let i = 0; i < 16; i++) { const m = new T.Mesh(new T.BoxGeometry(PW, 1.1, PH), new T.MeshStandardMaterial({ color: i % 5 === 2 ? 0x4f46e5 : 0xfbfbfa, roughness: .85 })); m.position.set(Math.sin(i * 7.3) * 1.6, .55 + i * 1.5, Math.cos(i * 4.1) * 1.6); m.rotation.y = Math.sin(i * 3.7) * .012; m.castShadow = m.receiveShadow = true; stack.add(m); }
  const top = new T.Mesh(new T.PlaneGeometry(PW, PH), paper(sheet(redact))); top.rotation.x = -Math.PI / 2; top.position.y = 24.4; top.receiveShadow = true; stack.add(top); stack.rotation.y = -.5; stack.position.set(-20, 0, 20); scene.add(stack);
  const page = (draw) => { const g = new T.PlaneGeometry(PW, PH, 40, 56), rest = g.attributes.position.array.slice(), a = new T.Mesh(g, paper(sheet(draw))), b = new T.Mesh(g, back), s = new T.Group(); a.castShadow = true; a.receiveShadow = true; b.receiveShadow = true; s.add(a, b); scene.add(s);
    return { s, bend(k, tw, ph) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = rest[i * 3], y = rest[i * 3 + 1]; p.setZ(i, k * (x / 105) ** 2 + tw * (x / 105) * (y / 148) + 2.2 * Math.sin(y / 60 + ph)); } p.needsUpdate = true; g.computeVertexNormals(); } }; };
  const A = page(report), B = page(redact), C = page(photo);
  return { update(t) { const s = Math.sin(TAU * t), c = Math.cos(TAU * t);
    B.s.position.set(-112 - 7 * s, 235 + 6 * c, -62); B.s.rotation.set(-.1, .3, .17 + .03 * s); B.bend(14, 10, TAU * t);
    C.s.position.set(132 + 7 * s, 232 - 6 * c, -28); C.s.rotation.set(-.1, -.42, -.15 - .03 * s); C.bend(16, -10, TAU * t + 2);
    A.s.position.set(8, 226 + 8 * s, 66); A.s.rotation.set(-.14, -.03 + .04 * c, .015); A.bend(-10, 7, TAU * t + 4);
    place(camera, { az: .17 + .06 * s, ph: 1.31, r: 1130, at: [0, 186, 0], shift: [222, 6] }); } };
}
