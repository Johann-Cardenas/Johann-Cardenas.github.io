// The rider's kit, drawn: lettering and blocks on one sheet, seams and folds on a second one that bends the light.
// Each cell of the sheet wraps one limb (tools/rider/bake.js, cells()); a place is an angle around the limb, in
// degrees from the middle of the cell, and a distance along it, in mm. The lettering is set in Archivo, close to
// the owner's 2026 UAE Team Emirates-XRG long sleeve jersey and tights, not traced from it.
import * as T from 'three';

const W = 4096, RED = '#e5262b', INK = '#101114', WHITE = '#e6e8e9', NAVY = '#1b2b57';
// x, y, width, height on the sheet; mean radius in mm; first and last mm along the limb
const CELL = [[0, 0, 4096, 1536, 128, -420, 160], ...[0, 1024].map((x) => [x, 1536, 1024, 1024, 47, -59, 322]), ...[2048, 3072].map((x) => [x, 1536, 1024, 1024, 37, -25, 250]), ...[0, 1024].map((x) => [x, 2560, 1024, 1536, 74, -143, 445]), ...[2048, 3072].map((x) => [x, 2560, 1024, 1024, 46, 82, 437])];
export const RECTS = CELL.map(([x, y, w, h]) => new T.Vector4(x / W, y / W, w / W, h / W));
export const cellRange = (regions) => regions.forEach((r, i) => { CELL[i][5] = r.t0 * 1000; CELL[i][6] = r.t1 * 1000; });

/** Draw in mm around a place of a cell. `r` is the distance from the limb's axis there. */
function place(g, scale, cell, deg, along, turn, draw, r = CELL[cell][4]) {
  const [x, y, w, h, , a, b] = CELL[cell]; g.save(); g.scale(scale, scale); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.translate(x + w * (deg / 360 + 0.5), y + h * (along - a) / (b - a)); g.scale(w / (2 * Math.PI * r), h / (b - a)); g.rotate(turn * Math.PI / 180); draw(g); g.restore();
}
const font = (g, size, weight = 700, stretch = 'normal', family = 'Archivo, Arial, sans-serif') => { g.font = `${weight} ${size}px ${family}`; g.fontStretch = stretch; g.textAlign = 'center'; g.textBaseline = 'middle'; };
const text = (g, s, size, color, { weight = 700, width, family, track = 0, stretch } = {}) => { font(g, size, weight, stretch, family); g.letterSpacing = track + 'px'; g.fillStyle = color; if (width) { const k = width / g.measureText(s).width; g.save(); g.scale(k, 1); g.fillText(s, 0, 0); g.restore(); } else g.fillText(s, 0, 0); g.letterSpacing = '0px'; };
const emirates = (w, h) => (g) => { g.fillStyle = RED; g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, 1.2); g.fill(); g.translate(0, h * 0.03); text(g, 'Emirates', h * 0.58, '#fff', { weight: 500, width: w * 0.82, family: 'Georgia, "Times New Roman", serif' }); };
const xrg = (size) => (g) => { const s = size; for (const [c, x, k] of [['X', -0.82, INK], ['R', 0, RED], ['G', 0.84, INK]]) { g.save(); g.translate(x * s, 0); text(g, c, s, k, { weight: 800, stretch: 'expanded' }); g.restore(); } };
const fab = (size, ink, tip) => (g) => { text(g, 'FAB', size, ink, { weight: 800 }); g.fillStyle = tip; g.beginPath(); g.moveTo(size * 1.02, -size * 0.36); g.quadraticCurveTo(size * 1.16, -size * 0.7, size * 1.08, -size * 1.06); g.quadraticCurveTo(size * 1.56, -size * 0.66, size * 1.62, -size * 0.04); g.quadraticCurveTo(size * 1.36, -size * 0.34, size * 1.02, -size * 0.36); g.fill(); };
const adq = (size) => (g) => { g.strokeStyle = WHITE; g.lineWidth = size * 0.17; g.lineJoin = 'miter'; g.beginPath(); g.moveTo(-size * 1.2, size * 0.36); g.lineTo(-size * 0.8, -size * 0.32); g.lineTo(-size * 0.42, size * 0.36); g.stroke(); g.beginPath(); g.moveTo(-size * 0.24, -size * 0.28); g.lineTo(0, -size * 0.28); g.arc(0, 0, size * 0.28, -Math.PI / 2, Math.PI / 2); g.lineTo(-size * 0.24, size * 0.28); g.closePath(); g.stroke(); g.beginPath(); g.arc(size * 0.72, 0, size * 0.28, 0, 7); g.moveTo(size * 0.78, size * 0.06); g.lineTo(size * 1.06, size * 0.38); g.stroke(); };
const pissei = (size, ink) => (g) => { text(g, 'PISSEI', size, ink, { weight: 600, track: size * 0.22 }); const x = -size * 3.1, s = size * 0.55; g.strokeStyle = ink; g.lineWidth = size * 0.15; g.beginPath(); g.moveTo(x, s); g.bezierCurveTo(x - s * 2, -s * 0.2, x - s * 0.9, -s * 1.5, x, -s * 0.5); g.bezierCurveTo(x + s * 0.9, -s * 1.5, x + s * 2, -s * 0.2, x, s * 0.35); g.stroke(); };
const poly = (color, pts) => (g) => { g.fillStyle = color; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill(); };

function colours(g, k) {
  const at = (...a) => place(g, k, ...a);
  // back
  at(0, 0, -285, 0, (c) => text(c, 'UAE', 40, INK, { weight: 800, stretch: 'expanded' }), 112); at(0, 0, -246, 0, emirates(86, 27), 112); at(0, 0, -214, 0, xrg(19), 112);
  for (const s of [-1, 1]) {
    at(0, 62 * s, -300, -84 * s, (c) => { text(c, 'WHOOSH', 12.5, INK, { weight: 800, stretch: 'expanded' }); c.strokeStyle = INK; c.lineWidth = 1.2; c.beginPath(); c.arc(4, -8, 3.4, 0, 7); c.moveTo(18, -8); c.arc(14.5, -8, 3.4, 0, 7); c.stroke(); }, 125);
    at(0, 47 * s, -170, 0, poly(INK, [[30 * s, -46], [52 * s, -22], [20 * s, 4], [12 * s, 34], [-10 * s, 38], [-4 * s, 10], [-34 * s, 30], [-58 * s, 22], [-30 * s, -2], [6 * s, -14]]), 125); at(0, 26 * s, -96, 0, poly(INK, [[44 * s, -30], [30 * s, 4], [0, 14], [-28 * s, 34], [-46 * s, 30], [-22 * s, 2], [12 * s, -12]]), 120); at(0, 20 * s, -128, 0, poly(RED, [[26 * s, -7], [20 * s, 3], [-14 * s, 12], [-9 * s, 3]]), 120);
    at(0, 96 * s, -118, s > 0 ? -38 : 38, fab(19, NAVY, RED), 148); at(0, 128 * s, -402, 0, (c) => { c.fillStyle = RED; c.fillRect(-5, -16, 10, 15); }, 62);
  }
  // front, on both sides of the zip, which is where the cell closes
  for (const e of [-180, 180]) { at(0, e, -262, 0, (c) => text(c, 'UAE', 34, INK, { weight: 800, stretch: 'expanded' }), 118); at(0, e, -230, 0, emirates(74, 23), 118); at(0, e, -200, 0, xrg(20), 118); at(0, e, -130, 0, (c) => { c.fillStyle = '#c9ccce'; c.fillRect(-1.6, -270, 3.2, 520); c.fillStyle = '#8f9496'; for (let y = -262; y < 240; y += 2.6) c.fillRect(-1.1, y, 2.2, 1); }, 110); }
  for (const l of [0, 1]) {
    const s = l ? -1 : 1;
    at(1 + l, 20 * s, 88, -3 * s, fab(22, WHITE, WHITE)); at(1 + l, 18 * s, 134, -3 * s, adq(22)); at(1 + l, 16 * s, 184, -3 * s, emirates(60, 24)); at(1 + l, -52 * s, 22, -76 * s, pissei(8.5, INK));
    at(3 + l, 4 * s, 118, 0, (c) => { c.fillStyle = INK; c.beginPath(); c.moveTo(-5 * s, -112); c.lineTo(5 * s, -100); c.lineTo(4.5 * s, 92); c.lineTo(-3 * s, 104); c.lineTo(-5 * s, 90); c.closePath(); c.fill(); c.rotate(Math.PI / 2 * s); text(c, 'UAE TEAM EMIRATES XRG', 6, '#e9ebec', { weight: 600, width: 128 }); });
    at(5 + l, 3 * s, 205, 90 * s, (c) => text(c, 'UAE', 62, WHITE, { weight: 600, width: 124 })); at(5 + l, 4 * s, 322, 0, emirates(108, 46)); at(5 + l, -26 * s, 14, 26 * s, pissei(12, '#d9dbdc'), 105);
    at(7 + l, 12 * s, 138, 0, (c) => { c.fillStyle = INK; for (const [x, h] of [[-7, 4.5], [0, 8.5], [7, 12.5]]) { c.beginPath(); c.moveTo(x - 3.4, 6); c.lineTo(x + 2.4, 6); c.lineTo(x + 2.4 - h * 0.58, 6 - h); c.lineTo(x - 3.4 - h * 0.58 + 1, 6 - h + 2); c.closePath(); c.fill(); } });
  }
}
/** Height sheet: mid grey is flat, lighter stands out. Folds follow where the cloth is pulled. */
function relief(g, k) {
  g.fillStyle = '#808080'; g.fillRect(0, 0, W * k, W * k); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const at = (...a) => place(g, k, ...a), fold = (cell, deg, along, turn, l, w, a) => { for (const e of [-360, 0, 360]) at(cell, deg + e, along, turn, (c) => { const b = (rnd() - 0.5) * l * 0.3; c.lineCap = 'round'; for (const [o, tone] of [[w * 0.75, `rgba(0,0,0,${a * 0.8})`], [0, `rgba(255,255,255,${a})`]]) for (const q of [1, 0.66, 0.36]) { c.strokeStyle = tone.replace(/[\d.]+\)$/, (v) => parseFloat(v) * 0.36 + ')'); c.lineWidth = w * q; c.beginPath(); c.moveTo(-l / 2 * (0.7 + 0.3 * q), o); c.quadraticCurveTo(0, o + b, l / 2 * (0.7 + 0.3 * q), o); c.stroke(); } }); };
  const seam = (cell, pts, r) => pts.forEach(([d0, a0, d1, a1]) => { for (const e of [-360, 0, 360]) at(cell, 0, 0, 0, (c) => { const m = Math.PI * 2 * (r ?? CELL[cell][4]) / 360; c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = 1.3; c.beginPath(); c.moveTo((d0 + e) * m, a0); c.lineTo((d1 + e) * m, a1); c.stroke(); c.strokeStyle = 'rgba(255,255,255,.3)'; c.setLineDash([2, 1.4]); c.lineWidth = 0.7; c.beginPath(); c.moveTo((d0 + e) * m, a0 + 2.2); c.lineTo((d1 + e) * m, a1 + 2.2); c.stroke(); }); });
  g.filter = `blur(${5 * k}px)`;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) fold(0, (72 + rnd() * 50) * s, -186 + i * 18 + rnd() * 10, (-34 + i * 5 + rnd() * 8) * s, 70 + rnd() * 70, 7 + rnd() * 5, 0.3); // from the armpit down the side
    for (let i = 0; i < 9; i++) fold(0, (105 + rnd() * 70) * s, -70 + i * 15, (-16 + rnd() * 22) * s, 80 + rnd() * 80, 8 + rnd() * 5, 0.34); // the belly, where the trunk bends
    for (let i = 0; i < 5; i++) fold(0, (12 + rnd() * 50) * s, -60 + i * 26, (8 + rnd() * 12) * s, 60 + rnd() * 50, 8, 0.16);
  }
  for (const l of [0, 1]) {
    const s = l ? -1 : 1; for (let i = 0; i < 7; i++) fold(1 + l, -100 * s + rnd() * 60, 215 + i * 13, (rnd() - 0.5) * 30, 50 + rnd() * 50, 5 + rnd() * 3, 0.34); for (let i = 0; i < 6; i++) fold(1 + l, 150 + rnd() * 70, 40 + i * 20, (rnd() - 0.5) * 50, 50 + rnd() * 30, 6, 0.28);
    for (let i = 0; i < 7; i++) fold(3 + l, 170 + rnd() * 40, 4 + i * 9, (rnd() - 0.5) * 26, 50 + rnd() * 40, 5 + rnd() * 2, 0.34); for (let i = 0; i < 9; i++) fold(3 + l, rnd() * 360 - 180, 172 + i * 7.5, (rnd() - 0.5) * 16, 46 + rnd() * 60, 4.5, 0.32); // gathered at the cuff
    for (let i = 0; i < 6; i++) fold(5 + l, 150 * s + rnd() * 60, 340 + i * 14, (rnd() - 0.5) * 24, 60 + rnd() * 50, 5, 0.24); for (let i = 0; i < 6; i++) fold(5 + l, 120 * s + rnd() * 50, -40 + i * 16, (-30 + rnd() * 20) * s, 70 + rnd() * 50, 6, 0.24); for (let i = 0; i < 6; i++) fold(7 + l, rnd() * 360 - 180, 372 + i * 8, (rnd() - 0.5) * 14, 50 + rnd() * 50, 5, 0.3);
  }
  g.filter = `blur(${0.8 * k}px)`;
  seam(0, [[-62, 30, -24, 18], [-24, 18, 24, 18], [24, 18, 62, 30], [-24, 18, -24, 140], [24, 18, 24, 140], [-62, 30, -60, 140], [62, 30, 60, 140], [-180, 128, 180, 128], [-98, -230, -94, 150], [98, -230, 94, 150], [-180, -368, 180, -368]], 125);
  for (const l of [0, 1]) { const s = l ? -1 : 1; seam(1 + l, [[165 * s, -50, 165 * s, 320]]); seam(3 + l, [[150 * s, -20, 150 * s, 246], [-180, 216, 180, 216]]); seam(5 + l, [[-64 * s, -130, -40 * s, 250], [-40 * s, 250, -60 * s, 440], [62 * s, -130, 80 * s, 440]]); seam(7 + l, [[-180, 122, 180, 122]]); }
  g.filter = 'none';
}
/** Both sheets, ready for the shader. `size` is the side of the colour sheet in pixels. */
export async function livery(size = W) {
  try { await Promise.all(['800 40px Archivo', '600 40px Archivo', '700 40px Archivo'].map((f) => document.fonts.load(f, 'UAE'))); } catch { /* falls back to Arial */ }
  const make = (s, draw) => { const c = document.createElement('canvas'); c.width = c.height = s; draw(c.getContext('2d'), s / W); const t = new T.CanvasTexture(c); t.flipY = false; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 8; return t; }, color = make(size, colours); color.premultiplyAlpha = true;
  return { color, height: make(size / 2, relief) };
}
