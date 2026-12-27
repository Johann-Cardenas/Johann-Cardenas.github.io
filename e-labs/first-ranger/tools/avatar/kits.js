// What the two figures of the fly-along wear, painted by hand after photographs of the real kits:
//   ride  UAE Team Emirates-XRG, season 2026 (made by Pissei): white, black and red, black bibs, white shoes
//   run   adidas elite marathon kit, London, April 2026: coral singlet, black half tights with a silver band, white shoes
// Each rule answers one question: what colour is the body at this point? Lengths in metres; patterns on the trunk
// are drawn in millimetres, x to the right of the person who looks at it, y down from the collar.
import { add, sub, dot, unit, cross, mix, len } from './body.js';

export const COL = { skin: 0xb98158, hair: 0x17120f, black: 0x14161b, white: 0xf4f5f6, red: 0xe0101f, navy: 0x1c2532, grey: 0x9aa1ab, grip: 0x2a2e36, seam: 0xd3d6da, lens: 0x101a26, glove: 0x1b1e24, orange: 0xff7a3d, coral: 0xff6e63, silver: 0xc6cad3, purple: 0x55408a };
export const ROUGH = { skin: 0.58, hair: 0.75, lens: 0.12, white: 0.62, silver: 0.4 };

const inside = (P, x, y) => { let r = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [a, b] = P[i], [c, d] = P[j]; if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) r = !r; } return r; };
const near = (L, x, y) => { let m = 1e9; for (let i = 1; i < L.length; i++) { const [a, b] = L[i - 1], [c, d] = L[i], ux = c - a, uy = d - b, t = Math.min(1, Math.max(0, ((x - a) * ux + (y - b) * uy) / (ux * ux + uy * uy || 1))); m = Math.min(m, Math.hypot(x - a - ux * t, y - b - uy * t)); } return m; };
const stroke = (S, x, y, w) => S.some((L) => near(L, x, y) < w / 2);
const box = (x, y, a, b, c, d) => x > a && x < c && y > b && y < d;

const UAE = [[[-70, 6], [-70, 44], [-62, 53], [-42, 53], [-34, 44], [-34, 6]], [[-24, 56], [-1, 6], [1, 6], [24, 56]], [[-14, 40], [14, 40]], [[70, 6], [36, 6], [36, 53], [70, 53]], [[36, 29], [66, 29]]];
const XRG = [[[-60, 4], [-24, 32]], [[-24, 4], [-60, 32]], [[-14, 34], [-14, 4], [13, 4], [18, 11], [13, 19], [-12, 19]], [[4, 19], [19, 33]], [[60, 4], [32, 4], [27, 10], [27, 27], [32, 32], [60, 32], [60, 19], [44, 19]]];
const SCRIPT = [[-51, 9, 25], [-44, 9, 9], [-44, 17, 17], [-44, 25, 25], [-33, 13, 25], [-26, 13, 25], [-19, 13, 25], [-10, 13, 25], [-2, 13, 25], [8, 15, 25], [15, 13, 25], [25, 8, 25], [36, 13, 25], [48, 14, 25]];
/** UAE, the red Emirates block and XRG, one under the other from y. */
function words(x, y, top) {
  if (y > top - 4 && y < top + 64) return stroke(UAE, x, y - top, 13) ? 'black' : null;
  if (box(x, y, -68, top + 68, 68, top + 119)) return SCRIPT.some(([a, b, c]) => Math.abs(x - a) < 3.4 && y > top + 68 + b * 1.4 - 4 && y < top + 68 + c * 1.4 + 3) ? 'white' : 'red';
  if (y > top + 142 && y < top + 188) return stroke(XRG, x, y - top - 146, 10) ? 'black' : null;
  return null;
}
/** Three rising bars, the mark of the sports brand; x and y from its lower left corner. */
const bars = (x, y, k) => [0, 1, 2].some((i) => { const h = (15 + 12 * i) * k, u = -y; return u > 0 && u < h && x + u * 0.55 > i * 23 * k && x + u * 0.55 < (i * 23 + 16) * k; });

/** Frames of the body; `b`: { J, hipC, W, N, C, pf, pu, ps, cf, cu, cs, hf, hu, hs }. Returns (point, normal, part, t) → colour name. */
export function dress(ride, b) {
  const { J, W, N, C, pf, pu, cf, cu, cs, hf, hu, hs } = b, top = len(sub(N, W)), Z = [0, 0, 1];
  // height on the trunk above the waist, following its curve
  const height = (p) => { const d = sub(p, W), a = dot(d, pu), c = dot(d, cu), k = Math.min(1, Math.max(0, (a + c) / 0.32 + 0.5)); return a + (c - a) * k * k * (3 - 2 * k); };
  const limb = (s, from, to, side) => { const a = J[from + s], c = J[to + s], d = unit(sub(c, a)), f = unit(cross(d, side).map((v) => -v)), z = s === 'R' ? 1 : -1, o = unit(add(side.map((v) => v * z), d, -z * dot(side, d))); return { a, d, l: len(sub(c, a)), f, o, z }; };
  const L = {}; for (const s of ['L', 'R']) { L['uarm' + s] = limb(s, 'shoulder', 'elbow', cs); L['thigh' + s] = limb(s, 'hipJ', 'knee', b.ps); L['shank' + s] = limb(s, 'knee', 'ankle', Z); const at = J['sole' + s] ? unit(J['sole' + s]) : unit(sub(J['toe' + s], J['ankle' + s])), up = unit(cross(Z, at)); L['foot' + s] = { at, up, a: add(add(J['ankle' + s], at, -0.079), up, -0.093), z: s === 'R' ? 1 : -1 }; }

  function head(p, n, kind) {
    const d = sub(p, C), x = dot(d, hf), y = dot(d, hu), z = Math.abs(dot(d, hs));
    if (kind === 'lens') return ride && y > 0.0135 ? 'red' : 'lens';
    if (kind === 'helmet') { // white ribs over black vents, red along the ridge and the brow
      if (y < 0.03 && x > 0.075) return 'red'; if (y < 0.035 || x < -0.145 || x > 0.112) return 'white';
      const row = Math.abs(((z + 0.0165) / 0.033) % 1 - 0.5) < 0.24, gap = Math.abs(((x + 0.4 * z + 0.2) / 0.1) % 1 - 0.5) < 0.42; if (row && z < 0.009 && !gap) return 'red'; return row && gap && z < 0.09 ? 'black' : 'white';
    }
    return { hair: 'hair', strap: 'black' }[kind] || 'skin';
  }

  /* ---------- the rider ---------- */
  const FRONT = [[2, 398], [190, 398], [190, 600], [104, 542]], FRONT_RED = [[2, 440], [56, 440], [116, 552], [72, 530]];
  const BACK = [[-3, 315], [113, 315], [72, 448], [40, 448], [2, 542], [-62, 542], [-50, 522], [-97, 502]], BACK_RED = [[40, 448], [82, 448], [36, 545], [-22, 545]], WEDGE = [[93, 226], [230, 236], [230, 330], [128, 330]];
  function jersey(p, n) {
    const f = unit(mix(pf, cf, 0.6)), h = height(p), lat = dot(sub(p, W), cs) * 1000, y = (top - h) / (top + 0.105) * 550, front = dot(n, f) > 0;
    if (len(sub(p, N)) < 0.078) return front && lat > 18 && lat < 40 ? 'red' : 'white';
    if (front) {
      const x = -lat; if (lat > 0 && lat > 46 + (y - 30) * 0.75 && y < 175) return 'black'; if (lat < 0 && y > 25 && y < 200) { const e = 84 + (y - 35) * 0.62; if (x > e && x < e + 14 + (y - 25) * 0.3) return 'black'; }
      if (inside(FRONT_RED, x, y)) return 'red'; if (inside(FRONT, x, y) || (lat < -100 && y > 408)) return 'black';
      if (box(x, y, 50, 112, 86, 140)) return stroke([[[56, 122], [74, 118], [78, 126], [58, 132], [80, 136]]], x, y, 6) ? 'red' : 'white';
      if (Math.abs(x) < 2.6 && y > 40) return 'seam'; return words(x * 0.95, y, 166) || 'white';
    }
    const x = lat; if (box(x, y, -24, 16, 24, 40)) return stroke([[[-16, 26], [0, 22], [2, 30], [-14, 36], [6, 36]], [[10, 24], [18, 32], [10, 36]]], x, y, 5) ? 'red' : 'white';
    if (inside(BACK_RED, x, y)) return 'red'; if (inside(BACK, x, y)) return box(x, y, -24, 458, 36, 466) ? 'white' : 'black';
    if (inside(WEDGE, x, y) || (x > 122 && y > 300) || (x < -100 && y > 408)) return 'black';
    if (Math.abs(y - 392 - Math.abs(x) * 0.04) < 2.6 || (y > 392 && Math.abs(Math.abs(x) - 46) < 2.4)) return 'seam'; return words(x, y, 84) || 'white';
  }
  function sleeve(p, n, m, t) {
    const f = dot(n, m.f), o = dot(n, m.o); if (t > 0.64) return 'skin';
    if (t > 0.45 && t < 0.57 && o > 0.35 && f > -0.75 && f < 0.75) return Math.abs(t - 0.51) < 0.014 && Math.abs(f) < 0.5 ? 'white' : 'red';
    if (m.z > 0) return f > (o > 0 ? -0.3 : -0.1) && o > -0.62 ? 'black' : 'white'; return f > -0.1 && o < 0.12 && t > -0.2 ? 'black' : 'white';
  }
  function bibs(p, n, m, t) {
    const f = dot(n, m.f), o = dot(n, m.o), x = dot(sub(p, m.a), m.f) * 1000, y = t * m.l * 1000; if (t > 0.735) return 'skin'; if (t > 0.705) return 'grip';
    if (t > 0.585 && t < 0.68 && o > 0.1) return Math.abs(t - 0.632) < 0.014 && o > 0.55 ? 'white' : 'red';
    if (o > 0.45) { if (stroke([[[62, 46], [22, 88]]], x, y, 9)) return 'red'; if (stroke([[[-14, 128], [14, 128], [14, 150], [-14, 150]], [[-20, 172], [-26, 190], [-12, 206], [10, 204], [18, 188], [8, 172], [-2, 172]]], x, y, 7)) return 'grey'; }
    return o > 0.2 && f < 0.75 ? 'navy' : 'black';
  }
  function sock(n, m, t) { const o = dot(n, m.o), f = dot(n, m.f); if (t < 0.66) return 'skin'; if (o > 0.25 && Math.abs(f) < 0.8) { if (t > 0.71 && t < 0.82 && f < 0.95 - (t - 0.71) * 5) return 'black'; if (t >= 0.82 && t < 0.92 && f < 0.4 && f > -0.7) return 'red'; } return 'white'; }

  /* ---------- the runner ---------- */
  function singlet(p, n) {
    const h = height(p), d = sub(p, W), lat = dot(d, cs) * 1000, w = Math.abs(lat), fwd = dot(d, cf) * 1000, front = dot(n, cf) > 0;
    if (h > top * 0.86 && w > 112) return 'skin'; if (!front && w < 78 && h > top * (0.9 + 0.09 * (w / 78) ** 2)) return 'skin'; if (front && h > top * 0.79 && ((w / 62) ** 2 + ((top * 1.02 - h) / (top * 0.23)) ** 2 < 1)) return 'skin';
    if (Math.abs(dot(n, cs)) > 0.62 && h < top * 0.68) { const k = (fwd - 2) / 15; if (Math.abs(k) < 1.5 && Math.abs(k - Math.round(k)) < 0.23) return 'black'; }
    if (front && bars(-lat - 34, (top * 0.70 - h) * 1000, 0.95)) return 'black';
    return 'coral';
  }
  function tights(p, n, m, t) {
    const f = dot(n, m.f), o = dot(n, m.o), x = dot(sub(p, m.a), m.f) * 1000, y = t * m.l * 1000; if (t > 0.8) return 'skin';
    if (f > -0.1) { const c = 0.86 - 1.25 * Math.max(0, t) ** 0.85; if (Math.abs(o - c) < 0.2 - 0.05 * t) return 'silver'; }
    if (m.z < 0 && o > 0.35 && bars(26 - x, y - 300, 1.15)) return 'coral'; return 'black';
  }
  function shoe(p, n, m, kind) {
    const d = sub(p, m.a), x = dot(d, m.at) * 1000, y = dot(d, m.up) * 1000, side = Math.abs(n[2]) > 0.35;
    if (ride) return kind === 'sole' ? 'black' : x > 108 && x < 172 && n[2] * n[2] < 0.3 && dot(n, m.up) > 0.4 && (x / 17) % 1 < 0.42 ? 'orange' : 'white';
    if (kind === 'sole') return dot(n, m.up) < -0.6 || (x > 120 && y < 14) ? 'black' : side && x < 62 && y < 30 - x * 0.35 ? 'coral' : 'white';
    if (side && y > 30) { const k = (x - 78 + (y - 30) * 0.55) / 25; if (k > 0 && k < 2.6 && k % 1 < 0.56) return 'black'; } return 'white';
  }

  return (p, n, part, t) => {
    const { kind, bone } = part, b = bone.replace(/[LR]$/, ''), m = L[bone];
    if (b === 'head') return head(p, n, kind); if (kind === 'watch') return 'black'; if (kind === 'hand') return ride ? 'glove' : 'skin'; if (b === 'foot') return shoe(p, n, m, kind);
    if (ride) { if (b === 'thigh') return bibs(p, n, m, t); if (b === 'shank') return sock(n, m, t); if (b === 'uarm') return sleeve(p, n, m, t); if (b === 'farm') return t > 0.93 ? 'glove' : 'skin'; return kind === 'low' && height(p) < -0.1 ? 'black' : jersey(p, n); }
    if ((b === 'thigh' || b === 'pelvis') && height(p) < -0.158) return b === 'thigh' ? tights(p, n, m, t) : 'black'; if (b === 'thigh') return singlet(p, n); if (b === 'shank') return t > 0.86 ? 'purple' : 'skin'; if (b === 'uarm' || b === 'farm') return 'skin'; return singlet(p, n);
  };
}
