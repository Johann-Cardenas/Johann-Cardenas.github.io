// The runner and the rider of the fly-along: round cones and ellipsoids blended into one signed-distance
// surface, meshed by surface nets, painted by where each point lies on its bone, and weighted to the bones.
// Metres; +X forward, +Y up, +Z the right side.
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => add(a, b, -1);
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a), unit = (a) => { const l = len(a) || 1; return a.map((v) => v / l); };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Round cone from a to b, after Inigo Quilez. */
function cone(a, b, ra, rb) {
  const ba = sub(b, a), l2 = dot(ba, ba), rr = ra - rb, a2 = l2 - rr * rr, il2 = 1 / l2;
  return (p) => {
    const pa = sub(p, a), y = dot(pa, ba), z = y - l2, q = [pa[0] * l2 - ba[0] * y, pa[1] * l2 - ba[1] * y, pa[2] * l2 - ba[2] * y], x2 = dot(q, q), y2 = y * y * l2, z2 = z * z * l2, k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
    if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - ra;
  };
}
/** Ellipsoid with axes f, u, s (forward, up, side) and radii r. */
function egg(c, r, f = [1, 0, 0], u = [0, 1, 0]) {
  const s = cross(f, u); return (p) => { const d = sub(p, c), v = [dot(d, f), dot(d, u), dot(d, s)], a = Math.hypot(v[0] / r[0], v[1] / r[1], v[2] / r[2]), b = Math.hypot(v[0] / r[0] ** 2, v[1] / r[1] ** 2, v[2] / r[2] ** 2); return b < 1e-9 ? -Math.min(...r) : a * (a - 1) / b; };
}

/** Bones as [name, from, to, lateral direction]. */
export const BONES = ['pelvis', 'chest', 'head', 'uarmL', 'farmL', 'uarmR', 'farmR', 'thighL', 'shankL', 'footL', 'thighR', 'shankR', 'footR'];
const NEXT = { pelvis: ['chest', 'thighL', 'thighR'], chest: ['pelvis', 'head', 'uarmL', 'uarmR'], head: ['chest'], uarmL: ['chest', 'farmL'], farmL: ['uarmL'], uarmR: ['chest', 'farmR'], farmR: ['uarmR'], thighL: ['pelvis', 'shankL'], shankL: ['thighL', 'footL'], footL: ['shankL'], thighR: ['pelvis', 'shankR'], shankR: ['thighR', 'footR'], footR: ['shankR'] };
/** Bones from joints. J: hip, waist, neck, headTop (middle) and shoulder, elbow, wrist, hipJ, knee, ankle, toe with L/R. */
export function bones(J) {
  const side = unit(sub(J.shoulderR, J.shoulderL)), hips = unit(sub(J.hipJR, J.hipJL)), Z = [0, 0, 1];
  const B = { pelvis: [J.hip, J.waist, hips], chest: [J.waist, J.neck, side], head: [J.neck, J.headTop, unit(mix(side, Z, 0.7))] };
  for (const s of ['L', 'R']) Object.assign(B, { ['uarm' + s]: [J['shoulder' + s], J['elbow' + s], side], ['farm' + s]: [J['elbow' + s], J['wrist' + s], side], ['thigh' + s]: [J['hipJ' + s], J['knee' + s], hips], ['shank' + s]: [J['knee' + s], J['ankle' + s], Z], ['foot' + s]: [J['ankle' + s], J['toe' + s], Z] });
  return BONES.map((n) => B[n]);
}

const COL = { skin: 0xb98158, hair: 0x17120f, black: 0x15181d, dark: 0x23272e, white: 0xf2f3f4, sole: 0xf4f4f2, shoe: 0xff5a26, glove: 0x1b1e24, lens: 0x0f1a24, helmet: 0xf4f5f6, vent: 0x14161a, tint: 0xffffff, seam: 0xd9dbde, grip: 0x2c3038 };
const ROUGH = { skin: 0.58, hair: 0.75, helmet: 0.26, lens: 0.12, shoe: 0.5, sole: 0.6, vent: 0.7, white: 0.7 };

/** Sculpts a body in its bind joints. `kit`: 'run' or 'ride'. */
export function sculpt(J, kit, h = 0.007) {
  const B = Object.fromEntries(bones(J).map((b, i) => [BONES[i], b])), P = [], ride = kit === 'ride';
  const part = (bone, kind, k, f, c, r) => P.push({ bone, kind, k, f, c, r }), seg = (bone, kind, k, a, b, ra, rb) => part(bone, kind, k, cone(a, b, ra, rb), mix(a, b, 0.5), len(sub(b, a)) / 2 + Math.max(ra, rb)), ball = (bone, kind, k, c, r, f, u) => part(bone, kind, k, egg(c, r, f, u), c, Math.max(...r));
  // trunk: up runs along the spine, fwd toward the chest
  const spine = (b) => { const u = unit(sub(b[1], b[0])), s = b[2], f = unit(cross(u, s)); return [f, unit(cross(s, f)), s]; };
  const [pf, pu, ps] = spine(B.pelvis), [cf, cu, cs] = spine(B.chest), hipC = J.hip, W = J.waist, N = J.neck, chestL = len(sub(N, W));
  ball('pelvis', 'low', 0.09, add(add(hipC, pf, -0.012), pu, 0.02), [0.1, 0.1, 0.148], pf, pu);
  for (const s of [-1, 1]) ball('pelvis', 'low', 0.06, add(add(add(hipC, pf, -0.045), pu, -0.02), ps, 0.058 * s), [0.082, 0.088, 0.076], pf, pu); // glutes
  ball('pelvis', 'top', 0.1, add(add(W, pf, 0.004), pu, -0.02), [0.084, 0.12, 0.118], pf, pu);
  ball('chest', 'top', 0.1, add(add(W, cu, chestL * 0.42), cf, 0.004), [0.098, 0.17, 0.14], cf, cu);
  ball('chest', 'top', 0.09, add(add(W, cu, chestL * 0.68), cf, 0.012), [0.104, 0.13, 0.156], cf, cu);
  for (const s of [-1, 1]) ball('chest', 'top', 0.06, add(add(add(W, cu, chestL * 0.74), cf, -0.03), cs, 0.082 * s), [0.075, 0.12, 0.078], cf, cu); // shoulder blades and lats
  seg('chest', 'top', 0.06, add(mix(J.shoulderL, N, 0.12), cu, 0.01), add(mix(J.shoulderR, N, 0.12), cu, 0.01), 0.05, 0.05);
  // head
  const [hf, hu, hs] = spine(B.head), top = J.headTop, C = add(add(top, hu, -0.118), hf, 0.012);
  seg('head', 'skin', 0.05, add(N, cu, -0.03), add(C, hu, -0.055), 0.056, 0.05);
  ball('head', 'skin', 0.03, C, [0.094, 0.112, 0.076], hf, hu); ball('head', 'skin', 0.03, add(add(C, hf, 0.045), hu, -0.062), [0.044, 0.046, 0.046], hf, hu); ball('head', 'skin', 0.012, add(add(C, hf, 0.094), hu, -0.018), [0.018, 0.024, 0.014], hf, hu);
  for (const s of [-1, 1]) { ball('head', 'skin', 0.008, add(add(C, hs, 0.076 * s), hu, -0.016), [0.018, 0.03, 0.01], hf, hu); if (!ride) ball('head', 'lens', 0.004, add(add(add(C, hf, 0.079), hs, 0.034 * s), hu, 0.006), [0.017, 0.021, 0.034], hf, hu); }
  if (ride) {
    ball('head', 'helmet', 0.02, add(add(C, hu, 0.052), hf, -0.006), [0.134, 0.089, 0.1], hf, hu); ball('head', 'helmet', 0.04, add(add(C, hu, 0.036), hf, -0.085), [0.074, 0.06, 0.078], hf, hu);
    seg('head', 'lens', 0.006, add(add(add(C, hf, 0.083), hs, -0.044), hu, 0.0), add(add(add(C, hf, 0.083), hs, 0.044), hu, 0.0), 0.023, 0.023);
    for (const s of [-1, 1]) seg('head', 'strap', 0.004, add(add(add(C, hs, 0.08 * s), hu, 0.02), hf, 0.02), add(add(add(C, hs, 0.05 * s), hu, -0.1), hf, 0.035), 0.0065, 0.0065);
  } else { ball('head', 'hair', 0.012, add(add(C, hu, 0.026), hf, -0.018), [0.1, 0.103, 0.087], hf, hu); ball('head', 'hair', 0.02, add(add(C, hu, -0.028), hf, -0.062), [0.05, 0.062, 0.066], hf, hu); }
  for (const s of ['L', 'R']) {
    const S = J['shoulder' + s], E = J['elbow' + s], A = J['wrist' + s], H = J['hipJ' + s], K = J['knee' + s], F = J['ankle' + s], T = J['toe' + s], z = s === 'R' ? 1 : -1;
    // arm
    ball('uarm' + s, 'arm', 0.055, add(S, cs, -0.004 * z), [0.054, 0.056, 0.05], cf, cu);
    seg('uarm' + s, 'arm', 0.04, S, mix(S, E, 0.5), 0.046, 0.042); seg('uarm' + s, 'arm', 0.03, mix(S, E, 0.4), E, 0.041, 0.034);
    seg('farm' + s, 'arm', 0.03, E, mix(E, A, 0.35), 0.035, 0.037); seg('farm' + s, 'arm', 0.03, mix(E, A, 0.3), A, 0.037, 0.024);
    const hd = unit(J['hand' + s] ? sub(J['hand' + s], A) : sub(A, E)), hs2 = unit(cross(hd, [0, 1, 0]));
    if (ride) { // a fist over the hood
      ball('farm' + s, 'hand', 0.03, add(A, hd, 0.045), [0.05, 0.03, 0.04], hd, unit(cross(hs2, hd))); seg('farm' + s, 'hand', 0.012, add(add(A, hd, 0.075), [0, -0.012, 0.026 * z]), add(add(A, hd, 0.06), [0, -0.05, 0.02 * z]), 0.016, 0.012); seg('farm' + s, 'hand', 0.012, add(add(A, hd, 0.05), [0, 0.0, -0.026 * z]), add(add(A, hd, 0.078), [0, -0.03, -0.026 * z]), 0.013, 0.011);
    } else { ball('farm' + s, 'hand', 0.03, add(A, hd, 0.05), [0.047, 0.036, 0.027], hd, unit(cross(hs2, hd))); seg('farm' + s, 'hand', 0.012, add(add(A, hd, 0.03), [0, 0.022, -0.01 * z]), add(add(A, hd, 0.07), [0, 0.03, -0.008 * z]), 0.012, 0.01); if (s === 'L') { const w = mix(E, A, 0.93), n = unit([0, 0.35, z]); seg('farm' + s, 'watch', 0.004, add(w, n, 0.012), add(w, n, 0.028), 0.021, 0.017); } }
    // leg: td runs down the bone, kf toward the front of it
    const td = unit(sub(K, H)), tf = unit(cross(td, ps).map((v) => -v)), sd = unit(sub(F, K)), sf = unit(cross(sd, [0, 0, 1]).map((v) => -v)), tl = len(sub(K, H)), sl = len(sub(F, K));
    const fr = (d, f) => [f, d.map((v) => -v)];
    seg('thigh' + s, 'leg', 0.06, H, mix(H, K, 0.55), 0.081, 0.067); seg('thigh' + s, 'leg', 0.05, mix(H, K, 0.45), K, 0.068, 0.049);
    ball('thigh' + s, 'leg', 0.05, add(mix(H, K, 0.45), tf, 0.02), [0.06, tl * 0.42, 0.066], ...fr(td, tf)); ball('thigh' + s, 'leg', 0.02, add(K, tf, 0.012), [0.045, 0.05, 0.043], ...fr(td, tf));
    seg('shank' + s, 'leg', 0.03, K, mix(K, F, 0.6), 0.046, 0.036); seg('shank' + s, 'leg', 0.03, mix(K, F, 0.5), F, 0.038, 0.03);
    ball('shank' + s, 'leg', 0.045, add(add(mix(K, F, 0.3), sf, -0.021), [0, 0, 0.004 * z]), [0.045, sl * 0.27, 0.046], ...fr(sd, sf));
    // shoe: fd along the sole, fu up from it; the ankle is 0.075 above the sole
    const fd = unit(sub(T, F)), at = J['sole' + s] ? unit(J['sole' + s]) : fd, fu = unit(cross([0, 0, 1], at)), heel = add(add(F, at, -0.045), fu, -0.044), toe = add(add(F, at, 0.168), fu, -0.05);
    if (!ride) for (const w of [-1, 1]) seg('thigh' + s, 'leg', 0.03, add(H, [0, 0, 0.012 * z]), add(add(mix(H, K, 0.4), tf, 0.004 * w), [0, 0, 0.008 * w]), 0.086, 0.081); // loose shorts
    seg('foot' + s, 'shoe', 0.03, heel, mix(heel, toe, 0.55), 0.034, 0.034); seg('foot' + s, 'shoe', 0.03, mix(heel, toe, 0.5), toe, 0.035, 0.025); seg('foot' + s, 'shoe', 0.03, add(heel, fu, 0.02), F, 0.035, 0.033); seg('foot' + s, 'shoe', 0.02, F, mix(heel, toe, 0.6), 0.03, 0.028);
    const sole = ride ? 0.009 : 0.015, so = (u, w) => add(add(mix(heel, toe, u), fu, -0.024 - (ride ? 0 : 0.004)), [0, 0, w]);
    seg('foot' + s, 'sole', 0.006, so(-0.08, -0.012), so(1.02, -0.008), sole, sole); seg('foot' + s, 'sole', 0.006, so(-0.08, 0.012), so(1.02, 0.008), sole, sole); seg('foot' + s, 'sole', 0.006, so(0.35, 0.024 * z), so(0.86, 0.022 * z), sole, sole); seg('foot' + s, 'sole', 0.006, so(0.35, -0.02 * z), so(0.86, -0.02 * z), sole, sole);
  }

  // grid
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of P) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p.c[c] - p.r - 0.03); hi[c] = Math.max(hi[c], p.c[c] + p.r + 0.03); }
  const n = lo.map((v, c) => Math.ceil((hi[c] - v) / h) + 1), [nx, ny, nz] = n, F = new Float32Array(nx * ny * nz).fill(1), id = (i, j, k) => (k * ny + j) * nx + i;
  for (const p of P) {
    const R = p.r + p.k + h * 2, a = lo.map((v, c) => Math.max(0, Math.floor((p.c[c] - R - v) / h))), b = lo.map((v, c) => Math.min(n[c] - 1, Math.ceil((p.c[c] + R - v) / h)));
    for (let k = a[2]; k <= b[2]; k++) for (let j = a[1]; j <= b[1]; j++) for (let i = a[0]; i <= b[0]; i++) { const q = id(i, j, k), d = p.f([lo[0] + i * h, lo[1] + j * h, lo[2] + k * h]); F[q] = F[q] > 0.5 ? d : smin(F[q], d, p.k); }
  }
  const V = new Int32Array(nx * ny * nz).fill(-1), pos = [], idx = [], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = id(i, j, k), v = [F[c], F[c + 1], F[c + nx], F[c + nx + 1], F[c + nx * ny], F[c + nx * ny + 1], F[c + nx * ny + nx], F[c + nx * ny + nx + 1]]; let m = 0; for (let q = 0; q < 8; q++) if (v[q] < 0) m |= 1 << q; if (!m || m === 255) continue;
    let x = 0, y = 0, z = 0, w = 0; for (const [a, b] of E) if ((v[a] < 0) !== (v[b] < 0)) { const f = v[a] / (v[a] - v[b]); x += (a & 1) + f * ((b & 1) - (a & 1)); y += (a >> 1 & 1) + f * ((b >> 1 & 1) - (a >> 1 & 1)); z += (a >> 2) + f * ((b >> 2) - (a >> 2)); w++; }
    V[c] = pos.length / 3; pos.push(lo[0] + (i + x / w) * h, lo[1] + (j + y / w) * h, lo[2] + (k + z / w) * h);
  }
  const quad = (a, b, c, d, flip) => { if (Math.min(a, b, c, d) < 0) return; flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const c = id(i, j, k), s = F[c] < 0, L = nx * ny; if (s !== F[c + 1] < 0) quad(V[c - nx - L], V[c - L], V[c], V[c - nx], !s); if (s !== F[c + nx] < 0) quad(V[c - 1 - L], V[c - 1], V[c], V[c - L], !s); if (s !== F[c + L] < 0) quad(V[c - 1 - nx], V[c - nx], V[c], V[c - 1], !s); }

  // paint, normals and weights
  const count = pos.length / 3, nor = new Float32Array(count * 3), col = new Float32Array(count * 3), mr = new Float32Array(count * 3), bi = new Uint8Array(count * 4), bw = new Float32Array(count * 4);
  const field = (p) => { let d = 1; for (const q of P) { if (len(sub(p, q.c)) > q.r + q.k + 0.02) continue; const e = q.f(p); d = d > 0.5 ? e : smin(d, e, q.k); } return d; };
  const rad = { pelvis: 0.13, chest: 0.13, head: 0.1, uarm: 0.045, farm: 0.036, thigh: 0.08, shank: 0.045, foot: 0.045 }, segs = BONES.map((b) => { const [a, c] = B[b], ab = sub(c, a); return { b, a, ab, l2: dot(ab, ab), r: rad[b.replace(/[LR]$/, '')] }; });
  const along = (p, s) => { const t = dot(sub(p, s.a), s.ab) / s.l2; return [t, len(sub(p, add(s.a, s.ab, Math.min(1, Math.max(0, t))))) / s.r]; };
  function paint(p, near, L) {
    const t = L.t, b = near.bone.replace(/[LR]$/, ''), kind = near.kind, d = sub(p, C), y = dot(d, hu), x = dot(d, hf), z = dot(d, hs);
    if (['hair', 'lens', 'sole', 'watch', 'strap'].includes(kind)) return { watch: 'black', strap: 'black' }[kind] || (kind === 'sole' && ride ? 'black' : kind);
    if (kind === 'helmet') return y > 0.05 && Math.abs(z) < 0.088 && x > -0.13 && x < 0.095 && Math.abs(((Math.abs(z) + 0.0165) / 0.033) % 1 - 0.5) < 0.23 && Math.abs(((x + 0.02 * Math.abs(z / 0.05) + 0.2) / 0.085) % 1 - 0.5) < 0.4 ? 'vent' : 'helmet';
    if (kind === 'shoe') return ride ? 'black' : 'shoe';
    if (kind === 'hand') return ride ? 'glove' : 'skin';
    if (b === 'head') return 'skin';
    if (ride) {
      if (b === 'thigh') return t < 0.7 ? 'black' : t < 0.74 ? 'grip' : 'skin'; if (b === 'shank') return t > 0.66 ? 'white' : 'skin'; if (b === 'uarm') return t < 0.62 ? 'tint' : t < 0.68 ? 'white' : 'skin'; if (b === 'farm') return t > 0.93 ? 'glove' : 'skin';
      const q = sub(p, hipC), up = dot(q, pu), back = dot(sub(p, W), cf) < -0.03, v = dot(sub(p, W), cu); if (b === 'pelvis' && kind === 'low' && up < 0.075) return 'black'; if (len(sub(p, N)) < 0.082) return 'white';
      if (back && Math.abs(dot(q, ps)) < 0.1) { const w = dot(q, unit(mix(pu, cu, 0.5))); if (Math.abs(w - 0.205) < 0.005 || (w < 0.2 && w > 0.09 && Math.abs(Math.abs(dot(q, ps)) - 0.034) < 0.004)) return 'seam'; } return 'tint';
    }
    if (b === 'thigh') return t < 0.44 ? 'black' : 'skin'; if (b === 'shank') return t > 0.8 ? 'white' : 'skin'; if (b === 'uarm' || b === 'farm') return 'skin';
    const q = sub(p, hipC), up = dot(q, pu), v = dot(sub(p, W), cu), w = Math.abs(dot(sub(p, W), cs)); if (kind === 'low' || up < 0.07) return 'black'; if (v > chestL * 0.86 && w > 0.115) return 'skin'; if (v > chestL * 0.97 && w < 0.07) return 'skin'; if (v > chestL * 0.8 && dot(sub(p, W), cf) > 0.05 && w < 0.055) return 'skin'; if (Math.abs(up - 0.076) < 0.006) return 'white'; return 'tint';
  }
  const lin = (c) => [16, 8, 0].map((s) => { const v = (c >> s & 255) / 255; return v < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  for (let i = 0; i < count; i++) {
    const p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], e = 0.004, g = unit([0, 1, 2].map((c) => { const a = [...p], b = [...p]; a[c] += e; b[c] -= e; return field(a) - field(b); })); nor.set(g, i * 3);
    let near = P[0], m = 1e9; for (const q of P) { if (len(sub(p, q.c)) > q.r + 0.06) continue; const d = q.f(p); if (d < m - 1e-4) { m = d; near = q; } }
    const sb = segs[BONES.indexOf(near.bone)], name = paint(p, near, { t: along(p, sb)[0] }); col.set(lin(COL[name]), i * 3); mr.set([0, ROUGH[name] ?? 0.82, name === 'tint' ? 1 : 0], i * 3);
    // weights: the bone of the closest part and its neighbours, by distance in units of their thickness
    const list = [near.bone, ...NEXT[near.bone]].map((b) => { const s = segs[BONES.indexOf(b)], [t, d] = along(p, s); return [BONES.indexOf(b), Math.max(0, d) + (b === near.bone ? 0 : 0.12), t]; }), best = Math.min(...list.map((l) => l[1]));
    const w = list.map(([b, d]) => [b, Math.exp(-(d * d - best * best) * 3.2)]).sort((a, b) => b[1] - a[1]).slice(0, 4).filter((l) => l[1] > 0.03), sum = w.reduce((s, l) => s + l[1], 0); w.forEach(([b, v], c) => { bi[i * 4 + c] = b; bw[i * 4 + c] = v / sum; });
  }
  return { pos: new Float32Array(pos), nor, col, mr, bi, bw, idx: new Uint32Array(idx) };
}
