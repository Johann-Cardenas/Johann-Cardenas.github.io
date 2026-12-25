// Tires, modelled in millimetres: a cross-section swept round the axle and carved by a tread pattern,
// with raised sidewall lettering. The axle runs along z, the outside of the wheel faces +z.
// A loaded tire is not round: the vertex shader rolls it and then presses it onto the ground, so the
// contact patch is flat and the sidewalls bulge above it (`load`, `roll` below).
import * as T from 'three';
import { TAU } from './studio.js';

const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const lin8 = (c) => 255 * (c / 255 <= .04045 ? c / 255 / 12.92 : Math.pow((c / 255 + .055) / 1.055, 2.4));
const tri = (s) => { s -= Math.floor(s); return 4 * Math.abs(s - .5) - 1; };                     // +1 at 0, -1 at 1/2
const wrap = (s) => s - Math.round(s);
const groove = (dist, w, depth, draft = 1.5) => depth * ss(-.45, draft, w / 2 - dist);

/* Tread patterns: depth in mm at s (0..1 along one pitch) and v (mm across, 0 on the centreline). */
/** Drive axle: zigzag grooves, four rows of siped blocks, open shoulders. */
export function drive(s, v, P) {
  if (v < 0) { v = -v; s += .5; }
  const c = 4.5 * tri(s), m = 53 + 6.5 * tri(s + .3); let d = groove(Math.abs(v - c), 5.5, 15);
  d = Math.max(d, groove(Math.abs(v - m), 13, 22, 2));
  if (v > c - 1 && v < m + 1) {
    const t = v / 53, bar = ss(.2, .34, t) * (1 - ss(.66, .8, t));
    d = Math.max(d, groove(Math.abs(wrap(s - .12 - .42 * t)) * P * .9, 8.5, 21 - 10 * bar));
    if (v > c + 6 && v < m - 9.5) d = Math.max(d, groove(Math.abs(wrap(s - .62 - .42 * t - .03 * tri(v / 9))) * P * .9, 1.5, 8, .7));
  } else if (v >= m) {
    const t = (v - 53) / 62, end = 1 - ss(126, 158, v);
    d = Math.max(d, groove(Math.abs(wrap(s - .62 - .07 * t)) * P, 14 + 6 * t, 22 * end, 2.4));
    if (v > m + 9.5 && v < 106) d = Math.max(d, groove(Math.abs(wrap(s - .13 - .07 * t - .028 * tri(v / 10))) * P, 1.5, 8, .7));
    d = Math.max(d, groove(Math.abs(wrap(s - .13)) * P, 7, 5 * ss(112, 118, v) * (1 - ss(134, 146, v)), 2));
  }
  return d;
}
/** Steer and trailer axles: five ribs, edge sipes, a thin decoupling groove at the shoulder. */
export function rib(s, v, P) {
  const a = Math.abs(v), side = v < 0 ? .5 : 0; let d = 0;
  for (const [c, o] of [[27, 0], [75, .5]]) {
    const q = Math.abs(a - c - 1.8 * tri(s + o + side)); d = Math.max(d, groove(q, 12, 15.5, 2.2));
    if (q > 5 && q < 13.5) d = Math.max(d, groove(Math.abs(wrap(s * 3 + .5)) * P / 3, 1.3, 5, .6));
    if (q < 3) d = Math.max(0, d - 3.5 * ss(3, 1.5, q) * ss(.18, .1, Math.abs(wrap(s + .5))));       // stone ejectors
  }
  d = Math.max(d, groove(Math.abs(a - 106.5), 2.6, 9, .9));
  return d;
}
/** Aircraft: plain grooves between ribs of the given widths. */
export function ribs(widths, gap) {
  const total = widths.reduce((q, b) => q + b, 0) + gap * (widths.length - 1), at = []; let z = -total / 2;
  widths.slice(0, -1).forEach((b) => { z += b; at.push(z + gap / 2); z += gap; });
  return (s, v) => { let d = 0; for (const c of at) d = Math.max(d, 12 * ss(gap / 2 + .5, gap / 2 - 2.6, Math.abs(v - c))); return d; };
}

/** Points of a half section, [z, r, corner radius], turned into a dense polyline. */
function section(R, tw, drop, corners) {
  const pts = [], n = 60, zc = corners[0][0]; for (let i = 0; i < n; i++) { const z = zc * i / n; pts.push([z, R - drop * Math.pow(z / (tw / 2), 2)]); }
  const C = [[pts[n - 1][0], pts[n - 1][1], 0], ...corners];
  for (let i = 1; i < C.length - 1; i++) {                    // quadratic corner between tangent points
    const [bx, by, r] = C[i], a = C[i - 1], c = C[i + 1], la = Math.hypot(a[0] - bx, a[1] - by), lc = Math.hypot(c[0] - bx, c[1] - by), t = Math.min(r, la * .5, lc * .5);
    const p = [bx + (a[0] - bx) / la * t, by + (a[1] - by) / la * t], q = [bx + (c[0] - bx) / lc * t, by + (c[1] - by) / lc * t];
    for (let k = 0; k <= 24; k++) { const f = k / 24, g = 1 - f; pts.push([g * g * p[0] + 2 * g * f * bx + f * f * q[0], g * g * p[1] + 2 * g * f * by + f * f * q[1]]); }
  }
  pts.push(C.at(-1).slice(0, 2));
  const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { length: s.at(-1), at(v) { let i = 1; while (i < s.length - 1 && s[i] < v) i++; const f = (v - s[i - 1]) / Math.max(1e-6, s[i] - s[i - 1]), a = pts[i - 1], b = pts[i]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; } };
}

/** Sidewall artwork on a strip: x runs along the circumference, y from the bead (0) to the shoulder. Red is height, green is red paint. */
function artwork(sp) {
  const [r0, r1] = sp.wall, ref = (r0 + r1) / 2, px = 2.6, c = document.createElement('canvas'); c.width = 8192; c.height = Math.ceil((r1 - r0) * px);
  const x = c.getContext('2d', { willReadFrequently: true }), kx = c.width / TAU, Y = (r) => (r1 - r) * px; x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
  const ring = (r, w, h = 255) => { x.fillStyle = `rgb(${h},0,0)`; x.fillRect(0, Y(r + w / 2), c.width, w * px); };
  const text = (str, deg, r, size, { weight = 800, stretch = 'expanded', space = 0, h = 255 } = {}) => {
    x.save(); x.translate(deg / 360 * c.width, Y(r)); x.scale(kx / r / px, 1); x.fillStyle = `rgb(${h},0,0)`; x.font = `${weight} ${size * px / .7}px Archivo`; x.fontStretch = stretch; x.letterSpacing = space * px + 'px'; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; const w = c.width / (kx / r / px); for (const o of [-w, 0, w]) x.fillText(str, o, size * px / 2); x.restore();
  };
  const hatch = (r, w, step, h = 200) => { x.fillStyle = `rgb(${h},0,0)`; const n = Math.round(TAU * r / step); for (let i = 0; i < n; i++) x.fillRect(i / n * c.width, Y(r + w / 2), c.width / n * .45, w * px); };
  sp.art({ x, c, ring, text, hatch, Y, kx, px });
  const d = x.getImageData(0, 0, c.width, c.height).data, w = c.width, hgt = c.height;
  const get = (i, j, k) => d[(Math.min(hgt - 1, Math.max(0, j)) * w + ((i % w) + w) % w) * 4 + k];
  return (th, r, k) => { const u = th / TAU * w - .5, v = Y(r) - .5; if (v < -1 || v > hgt) return 0; const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j; return ((get(i, j, k) * (1 - f) + get(i + 1, j, k) * f) * (1 - g) + (get(i, j + 1, k) * (1 - f) + get(i + 1, j + 1, k) * f) * g) / 255; };
}

const SPECS = {
  // 11R22.5: 1 054 mm overall, 279 mm section (Gear3D's tire table), 22.5 x 8.25 rim
  truck: { R: 527, tw: 229, drop: 6.5, relief: 1.5, wall: [306, 500], treadV: 162, hub: 296, corners: [[96, 522.4, 1], [113.5, 520, 9], [118.5, 495, 26], [134, 470, 40], [139.5, 408, 60], [131, 345, 40], [121, 318, 14], [119, 303, 10], [106, 297, 8], [102, 284, 0]] },
  // 52x21.0R22: 1 321 mm overall, 533 mm section
  aircraft: { R: 660.4, tw: 410, drop: 17, relief: 1.9, wall: [334, 590], treadV: 226, hub: 322, corners: [[182, 646.8, 1], [208, 641, 34], [240, 606, 70], [264, 545, 90], [267, 470, 90], [250, 390, 70], [232, 345, 26], [222, 325, 12], [208, 318, 8], [204, 296, 0]] },
};

/** Builds a tire. `q` scales the mesh: 1 is about half a millimetre in the tread, 3 is enough for a whole truck. */
export function tire({ spec, pattern, pitches, art, q = 1, color }) {
  const sp = { ...SPECS[spec], art }, prof = section(sp.R, sp.tw, sp.drop, sp.corners), P = TAU * sp.R / pitches, per = Math.max(3, Math.round(P / (.6 * q))), nu = pitches * per;
  const vs = []; for (let v = 0; v < sp.treadV; v += .68 * q) vs.push(v); for (let v = sp.treadV; v < prof.length; v += .85 * Math.max(1, q)) vs.push(v); vs.push(prof.length);
  const V = [...vs.slice(1).reverse().map((v) => -v), ...vs], nv = V.length, rows = V.map((v) => { const a = Math.abs(v), [z, r] = prof.at(a), p = prof.at(Math.max(0, a - .8)), n = prof.at(Math.min(prof.length, a + .8)); let tz = n[0] - p[0], tr = n[1] - p[1]; if (a < .8) { tz = 1; tr = 0; } const l = Math.hypot(tz, tr), g = v < 0 ? -1 : 1; return { v, z: z * g, r, nz: -tr / l * g, nr: tz / l }; });
  const look = art ? artwork(sp) : null, pos = new Float32Array(nu * nv * 3), aux = new Float32Array(nu * nv * 3), col = new Uint16Array(nu * nv * 4), [cTop, cLow, cSide] = (color || [[66, 66, 67], [30, 30, 31], [46, 46, 48]]).map((c) => c.map(lin8)), paint = [176, 22, 20].map(lin8);
  const tab = new Float32Array(per * nv); for (let j = 0; j < nv; j++) if (Math.abs(V[j]) < sp.treadV) for (let i = 0; i < per; i++) tab[j * per + i] = pattern((i + .5) / per, V[j], P);
  const rs = prof.at(prof.length * 0 + 118)[1], Rsh = sp.R - sp.drop;
  for (let j = 0; j < nv; j++) {
    const { v, z, r, nz, nr } = rows[j], a = Math.abs(v), tread = a < sp.tw / 2 + 4, f = tread ? 1 : Math.pow(ss(sp.hub - 4, Rsh + 4, r), .8), rho = Math.min(1, Math.max(0, (r - sp.hub) / (Rsh - sp.hub))), bulge = tread ? 0 : Math.sin(Math.PI * Math.pow(rho, .8)) * Math.sign(v);
    for (let i = 0; i < nu; i++) {
      const th = (i + .5) / nu * TAU, k = j * nu + i; let d = tab[j * per + i % per], red = 0;
      if (look && r > sp.wall[0] && r < sp.wall[1] && !tread) { const u = v > 0 ? TAU - th : th; d -= sp.relief * look(u, r, 0); red = look(u, r, 1); }
      const R = r - nr * d; pos[k * 3] = R * Math.cos(th); pos[k * 3 + 1] = R * Math.sin(th); pos[k * 3 + 2] = z - nz * d;
      aux[k * 3] = tread ? Math.max(r, Rsh) : Rsh; aux[k * 3 + 1] = f; aux[k * 3 + 2] = bulge;
      const low = Math.min(1, Math.max(0, d) / 3), t = tread ? 1 : 1 - ss(sp.tw / 2, sp.tw / 2 + 26, a), up = d < 0 ? -d / sp.relief : 0;
      for (let m = 0; m < 3; m++) { let c = cSide[m] + (cTop[m] - cSide[m]) * t; c += (cLow[m] - c) * low; c += up * 5; c += (paint[m] - c) * red; col[k * 4 + m] = c * 257; } col[k * 4 + 3] = 65535 * t;
    }
  }
  const nor = new Int16Array(nu * nv * 4), idx = new Uint32Array(nu * (nv - 1) * 6);
  for (let j = 0; j < nv; j++) { const j0 = Math.max(0, j - 1) * nu, j1 = Math.min(nv - 1, j + 1) * nu; for (let i = 0; i < nu; i++) {
    const a = (j * nu + (i + 1) % nu) * 3, b = (j * nu + (i + nu - 1) % nu) * 3, c = (j1 + i) * 3, d = (j0 + i) * 3;
    const ux = pos[a] - pos[b], uy = pos[a + 1] - pos[b + 1], uz = pos[a + 2] - pos[b + 2], vx = pos[c] - pos[d], vy = pos[c + 1] - pos[d + 1], vz = pos[c + 2] - pos[d + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = 32767 / (Math.hypot(x, y, z) || 1), k = (j * nu + i) * 4; nor[k] = x * l; nor[k + 1] = y * l; nor[k + 2] = z * l;
  } }
  let n = 0; for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu; i++) { const a = j * nu + i, b = j * nu + (i + 1) % nu, c = a + nu, d = b + nu; if ((i + j) & 1) { idx[n++] = a; idx[n++] = b; idx[n++] = c; idx[n++] = b; idx[n++] = d; idx[n++] = c; } else { idx[n++] = a; idx[n++] = b; idx[n++] = d; idx[n++] = a; idx[n++] = d; idx[n++] = c; } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 4, true)); g.setAttribute('color', new T.BufferAttribute(col, 4, true)); g.setAttribute('aPress', new T.BufferAttribute(aux, 3)); g.setIndex(new T.BufferAttribute(idx, 1));
  g.boundingSphere = new T.Sphere(new T.Vector3(), sp.R * 1.25); g.userData = { R: sp.R, width: sp.corners[4][0] * 2, vertices: nu * nv };
  // state shared by every tire built from this geometry
  const U = { uRoll: { value: 0 }, uRL: { value: sp.R }, uBulge: { value: spec === 'aircraft' ? 26 : 10 }, uDown: { value: new T.Vector2(0, -1) } };
  const soft = spec === 'aircraft' ? '5.' : '2.5';
  const press = (m) => { m.onBeforeCompile = (h) => {
    Object.assign(h.uniforms, U); h.vertexShader = h.vertexShader.replace('#include <common>', `#include <common>
      attribute vec3 aPress; uniform float uRoll, uRL, uBulge; uniform vec2 uDown; varying vec3 vRub;
      vec3 rollTire(vec3 p){ float c = cos(uRoll), s = sin(uRoll); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = rollTire(vec3(normal));').replace('#include <begin_vertex>', `vRub = position; vec3 transformed = rollTire(position); {
        float rr = length(transformed.xy), cb = dot(transformed.xy, uDown) / rr, e = 0.;
        if (cb > .3) { float x = aPress.x - uRL / cb, k = ${soft}; e = x > 16. * k ? x : k * log(1. + exp(x / k)); }
        transformed.xy *= (rr - e * aPress.y) / rr; transformed.z += aPress.z * uBulge * min(1.4, e / max(1., ${sp.R.toFixed(1)} - uRL)); }`);
    if (h.fragmentShader.includes('#include <roughnessmap_fragment>')) h.fragmentShader = h.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRub; float rh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float rn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(rh(i), rh(i + vec3(1,0,0)), f.x), mix(rh(i + vec3(0,1,0)), rh(i + vec3(1,1,0)), f.x), f.y), mix(mix(rh(i + vec3(0,0,1)), rh(i + vec3(1,0,1)), f.x), mix(rh(i + vec3(0,1,1)), rh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      float dusty = .55 * rn(vRub * .021) + .3 * rn(vRub * .09) + .15 * rn(vRub * .6); roughnessFactor *= (.84 + .3 * dusty) * mix(.7, 1., vColor.a); diffuseColor.rgb *= .78 + .46 * dusty;`);
  }; return m; };
  const mat = press(new T.MeshStandardMaterial({ vertexColors: true, roughness: .74, metalness: 0 })), depth = press(new T.MeshDepthMaterial({ side: T.DoubleSide }));
  const light = q < 5 ? tire({ spec, pattern, pitches, q: 7 }) : null;
  const make = () => { const o = new T.Group(), m = new T.Mesh(g, mat); m.customDepthMaterial = depth; m.castShadow = m.receiveShadow = true; o.add(m);
    if (q < 5) { const p = new T.Mesh(light.geometry, mat); p.customDepthMaterial = depth; p.castShadow = true; p.visible = false; m.userData.proxy = p; o.add(p); } return o; };
  return { make, geometry: g, material: mat, roll: (a) => { U.uRoll.value = a; }, load: (rl) => { U.uRL.value = rl; }, R: sp.R };
}

/** Lettering for the truck tire; the size and ratings are the real ones for an 11R22.5 load range G. */
export const truckArt = (name) => ({ ring, text, hatch }) => {
  ring(488, 2.2); ring(492, 1); ring(318, 3); ring(326, 1.2); hatch(476, 13, 3.4, 150); ring(467.5, 1);
  for (const o of [0, 180]) {
    text(name, o + 90, 425, 36, { weight: 900, space: 5 }); text('11R22.5', o, 432, 21, { space: 2 }); text('TUBELESS', o + 25, 425, 9, { space: 1 }); text('RADIAL', o - 23, 425, 9, { space: 1 });
    text('LOAD RANGE G', o, 402, 7.5, { space: .6 }); text('MAX LOAD SINGLE 2800 kg AT 720 kPa COLD', o + 90, 387, 5.2, { weight: 600, space: .3 }); text('REGROOVABLE', o + 142, 425, 9, { space: 1 });
  }
};
/** Lettering for the 777's tire, with the red balance mark and the slippage mark painted at the bead. */
export const aircraftArt = (name) => ({ ring, text, x, c, Y, px, kx }) => {
  ring(578, 2); ring(570, 1); ring(352, 3); ring(361, 1.2);
  for (const o of [0, 180]) { text(name, o + 90, 505, 40, { weight: 900, space: 7 }); text('52x21.0R22', o, 512, 30, { space: 2 }); text('36 PR', o + 24, 505, 17, { space: 2 }); text('TUBELESS', o - 26, 505, 15, { space: 1 }); text('AIRCRAFT', o, 472, 10, { space: 2 }); text('RADIAL', o + 140, 505, 15, { space: 1 }); }
  x.globalCompositeOperation = 'lighter'; x.fillStyle = 'rgb(0,255,0)'; x.beginPath(); x.ellipse(c.width * .16, Y(392), 11 * kx / 392, 11 * px, 0, 0, TAU); x.fill(); x.fillRect(c.width * .33, Y(376), 26 * kx / 350, 44 * px); x.globalCompositeOperation = 'source-over';
};
