// The owner on the bike, sculpted: every garment and the head, hands and shoes are separate blended signed-distance
// shapes, so hems, cuffs and collars are real edges. Metres; +X forward, +Y up, +Z the right side; joints as baked in
// First Ranger's pack. Build and details follow the owner's fit film, taken in a little (owner request).
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => add(a, b, -1);
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(a[0], a[1], a[2]), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }, smax = (a, b, k) => -smin(-a, -b, k);
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const Z = [0, 0, 1];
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
const egg = (c, r, [f, u, s]) => (p) => { const d = sub(p, c), x = dot(d, f), y = dot(d, u), z = dot(d, s), a = Math.hypot(x / r[0], y / r[1], z / r[2]), b = Math.hypot(x / r[0] ** 2, y / r[1] ** 2, z / r[2] ** 2); return b < 1e-9 ? -Math.min(...r) : a * (a - 1) / b; };
const box = (c, r, [f, u, s], o) => (p) => { const d = sub(p, c), q = [Math.abs(dot(d, f)) - r[0], Math.abs(dot(d, u)) - r[1], Math.abs(dot(d, s)) - r[2]]; return Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(...q), 0) - o; };
const disc = (c, ax, r, h, o) => (p) => { const d = sub(p, c), y = dot(d, ax), x = Math.sqrt(Math.max(0, dot(d, d) - y * y)), a = Math.abs(y) - h, b = x - r; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - o; };

/** A thin plate with round corners, wider at the top by `taper`: one rim of the shades. */
const slab = (c, [f, u, s], hy, hz, rc, ht, o, taper = 0) => (p) => { const d = sub(p, c), y = dot(d, u), z = dot(d, s), a = Math.abs(y) - hy + rc, b = Math.abs(z) - hz - taper * y + rc, q = Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - rc, t = Math.abs(dot(d, f) + 7 * z * z) - ht; return Math.hypot(Math.max(q, 0), Math.max(t, 0)) + Math.min(Math.max(q, t), 0) - o; };

export const BONES = ['pelvis', 'chest', 'head', 'uarmL', 'farmL', 'uarmR', 'farmR', 'thighL', 'shankL', 'footL', 'thighR', 'shankR', 'footR'];
const NEXT = { pelvis: ['chest', 'thighL', 'thighR'], chest: ['pelvis', 'head', 'uarmL', 'uarmR'], head: ['chest'], uarmL: ['chest', 'farmL'], farmL: ['uarmL'], uarmR: ['chest', 'farmR'], farmR: ['uarmR'], thighL: ['pelvis', 'shankL'], shankL: ['thighL', 'footL'], footL: ['shankL'], thighR: ['pelvis', 'shankR'], shankR: ['thighR', 'footR'], footR: ['shankR'] };

/** Every frame the shapes and the paint need: of the trunk, the head and each limb (a start, d along, f front, o outward, l length). */
export function frames(J) {
  const spine = (a, b) => { const u = unit(sub(b, a)); return [unit(cross(u, Z)), u, Z]; }, [pf, pu, ps] = spine(J.hip, J.waist), [cf, cu, cs] = spine(J.waist, J.neck), [hf, hu, hs] = spine(J.neck, J.headTop);
  const limb = (a, c, z) => { const d = unit(sub(c, a)); return { a, b: c, d, f: unit(cross(d, Z).map((v) => -v)), o: unit(sub([0, 0, z], d.map((v) => v * d[2] * z))), l: len(sub(c, a)), z }; }, L = {};
  for (const [s, z] of [['L', -1], ['R', 1]]) {
    L['uarm' + s] = limb(J['shoulder' + s], J['elbow' + s], z); L['farm' + s] = limb(J['elbow' + s], J['wrist' + s], z); L['thigh' + s] = limb(J['hipJ' + s], J['knee' + s], z); L['shank' + s] = limb(J['knee' + s], J['ankle' + s], z);
    const at = unit(J['sole' + s]), up = unit(cross(Z, at)); L['foot' + s] = { a: J['ankle' + s], d: at, f: up, o: [0, 0, z], l: 0.175, z };
    const hd = unit(sub(J['hand' + s], J['wrist' + s])), hz = unit(sub([0, 0, z], hd.map((v) => v * hd[2] * z))); L['hand' + s] = { a: J['wrist' + s], d: hd, o: hz, f: unit(cross(Z, hd)), z };
  }
  const W = J.waist, N = J.neck, C = add(add(J.headTop, hu, -0.112), hf, 0.012), a = 0.17, hem = unit(add(pu.map((v) => v * 0.83), pf, -0.54));
  return { J, W, N, C, hipC: J.hip, pf, pu, ps, cf, cu, cs, hf, hu, hs, L, top: len(sub(N, W)), hem, HEM: 0.106, neckDir: unit(mix(cu, hu, 0.72)), a };
}
export const at3 = (o, fr, v) => add(add(add(o, fr[0], v[0]), fr[1], v[1]), fr[2], v[2]);

/** The garments and body parts: { name, h (grid), loss, prims, planes }. A plane keeps the side where dot(p, n) < w; with a ball [centre, radius] it cuts only inside it. */
export function parts(B) {
  const { J, W, N, C, hipC, pf, pu, ps, cf, cu, cs, hf, hu, hs, L, top, hem, HEM, neckDir } = B, PF = [pf, pu, ps], CF = [cf, cu, cs], HF = [hf, hu, hs], out = [];
  const make = (name, h, loss, build, planes = [], k = 0.0025) => {
    const prims = [], put = (bone, kind, k0, f, c, r, op = 1) => prims.push({ bone, kind, k: k0, f, c, r, op });
    build({ cone: (bone, kind, k0, a, b, ra, rb, op) => put(bone, kind, k0, cone(a, b, ra, rb), mix(a, b, 0.5), len(sub(b, a)) / 2 + Math.max(ra, rb), op), egg: (bone, kind, k0, c, r, fr, op) => put(bone, kind, k0, egg(c, r, fr), c, Math.max(...r), op), box: (bone, kind, k0, c, r, fr, o, op) => put(bone, kind, k0, box(c, r, fr, o), c, Math.hypot(...r) + o, op), slab: (bone, kind, k0, c, fr, hy, hz, rc, ht, o, taper, op) => put(bone, kind, k0, slab(c, fr, hy, hz, rc, ht, o, taper), c, Math.hypot(hy, hz * 1.2, ht) + o + 0.004, op), disc: (bone, kind, k0, c, ax, r, hh, o, op) => put(bone, kind, k0, disc(c, ax, r, hh, o), c, Math.hypot(r, hh) + o, op) });
    out.push({ name, h, loss, prims, planes, k });
  };
  const S2 = [['L', -1], ['R', 1]], plane = (n, at, flip = 1, ball = null) => ({ n: n.map((v) => v * flip), w: dot(n, at) * flip, ball }), on = (m, t, f = 0, o = 0) => add(add(add(m.a, m.d, m.l * t), m.f, f), m.o, o), lf = (m) => [m.f, m.d, m.o];

  const trunk = (q, e) => {
    q.egg('pelvis', 'low', 0.09, at3(hipC, PF, [-0.012, 0.02, 0]), [0.103 + e, 0.103 + e, 0.149 + e], PF);
    for (const s of [-1, 1]) q.egg('pelvis', 'low', 0.05, at3(hipC, PF, [-0.046, -0.02, 0.06 * s]), [0.084 + e, 0.09 + e, 0.078 + e], PF);
    q.egg('pelvis', 'top', 0.1, at3(W, PF, [0.006, -0.02, 0]), [0.094 + e, 0.12 + e, 0.124 + e], PF);
    q.egg('pelvis', 'top', 0.09, at3(W, PF, [0.032, -0.025, 0]), [0.08 + e, 0.1 + e, 0.11 + e], PF);
  };
  const chest = (q, e) => {
    q.egg('chest', 'top', 0.1, at3(W, CF, [0.008, top * 0.42, 0]), [0.107 + e, 0.17, 0.143 + e], CF);
    q.egg('chest', 'top', 0.09, at3(W, CF, [0.014, top * 0.68, 0]), [0.108 + e, 0.13, 0.155 + e], CF);
    for (const s of [-1, 1]) {
      q.egg('chest', 'top', 0.06, at3(W, CF, [-0.03, top * 0.74, 0.082 * s]), [0.077 + e, 0.12, 0.078 + e], CF);
      q.egg('chest', 'top', 0.05, at3(W, CF, [0.072, top * 0.72, 0.066 * s]), [0.04 + e, 0.062, 0.066], CF);
    }
    q.cone('chest', 'top', 0.06, add(mix(J.shoulderL, N, 0.12), cu, 0.01), add(mix(J.shoulderR, N, 0.12), cu, 0.01), 0.051 + e, 0.051 + e);
    for (const s of [-1, 1]) q.cone('chest', 'top', 0.05, at3(N, CF, [-0.02, -0.02, 0.1 * s]), at3(N, CF, [-0.016, 0.022, 0.03 * s]), 0.036 + e, 0.034 + e); // trapezius
  };
  const arm = (q, s, e) => {
    const u = L['uarm' + s], m = L['farm' + s], U = 'uarm' + s, F = 'farm' + s;
    q.egg(U, 'arm', 0.055, add(u.a, u.o, -0.003), [0.055 + e, 0.062 + e, 0.05 + e], lf(u));
    q.cone(U, 'arm', 0.04, on(u, 0), on(u, 0.55), 0.045 + e, 0.041 + e); q.cone(U, 'arm', 0.03, on(u, 0.45), on(u, 1), 0.041 + e, 0.036 + e);
    q.egg(U, 'arm', 0.03, on(u, 0.5, -0.015), [0.034 + e, 0.085, 0.036 + e], lf(u)); q.egg(U, 'arm', 0.03, on(u, 0.56, 0.016), [0.031 + e, 0.075, 0.033 + e], lf(u));
    q.cone(F, 'arm', 0.03, on(m, 0), on(m, 0.32), 0.0365 + e, 0.0385 + e); q.cone(F, 'arm', 0.03, on(m, 0.28), on(m, 1.02), 0.0385 + e, 0.026 + e);
    q.egg(F, 'arm', 0.03, on(m, 0.24, 0.01, 0.008), [0.03 + e, 0.07, 0.031 + e], lf(m));
  };
  const thigh = (q, s, e, hip = false) => {
    const m = L['thigh' + s], T = 'thigh' + s; q.cone(T, 'leg', 0.06, on(m, 0), on(m, 0.55), 0.085 + e, 0.069 + e); if (hip) return;
    q.cone(T, 'leg', 0.05, on(m, 0.45), on(m, 1), 0.07 + e, 0.05 + e);
    q.egg(T, 'leg', 0.05, on(m, 0.42, 0.021, 0.004), [0.06 + e, m.l * 0.4, 0.064 + e], lf(m)); q.egg(T, 'leg', 0.04, on(m, 0.5, 0.008, 0.027), [0.05 + e, m.l * 0.33, 0.042 + e], lf(m));
    q.egg(T, 'leg', 0.04, on(m, 0.5, -0.022, 0), [0.048 + e, m.l * 0.35, 0.054 + e], lf(m)); q.egg(T, 'leg', 0.03, on(m, 0.83, 0.024, -0.024), [0.026 + e, 0.045, 0.026 + e], lf(m));
  };
  const shank = (q, s, e) => {
    const m = L['shank' + s], T = 'shank' + s, h = L['thigh' + s], kf = unit(add(m.f, h.f)); q.egg(T, 'leg', 0.025, add(m.a, kf, 0.01), [0.046 + e, 0.05 + e, 0.046 + e], [kf, unit(cross(Z, kf)), Z]); q.egg(T, 'leg', 0.014, add(m.a, kf, 0.041), [0.0145 + e, 0.026 + e, 0.023 + e], [kf, unit(cross(Z, kf)), Z]);
    q.cone(T, 'leg', 0.03, on(m, 0.02), on(m, 0.6), 0.046 + e, 0.037 + e); q.cone(T, 'leg', 0.03, on(m, 0.5), on(m, 1), 0.0385 + e, 0.0305 + e);
    for (const c of [-1, 1]) q.egg(T, 'leg', 0.03, on(m, c < 0 ? 0.3 : 0.27, -0.024, 0.016 * c), [0.039 + e, m.l * (c < 0 ? 0.235 : 0.21), 0.034 + e], lf(m));
  };

  make('jersey', 0.0031, 0.0004, (q) => {
    trunk(q, 0.003); chest(q, 0.003); for (const [s] of S2) { arm(q, s, 0.0028); thigh(q, s, 0.003, true); }
    q.cone('chest', 'collar', 0.018, add(N, neckDir, -0.03), add(N, neckDir, 0.052), 0.07, 0.0578);
  }, [plane(hem, add(hipC, hem, HEM), -1, [hipC, 0.37]), plane(L.farmR.d, on(L.farmR, 0.95), 1, [L.farmR.b, 0.13]), plane(L.farmL.d, on(L.farmL, 0.85), 1, [L.farmL.b, 0.13]), plane(unit(add(neckDir, cf, 0.28)), add(N, neckDir, 0.05))]);
  make('tights', 0.0032, 0.00042, (q) => { trunk(q, 0); q.egg('chest', 'top', 0.1, at3(W, CF, [0.008, top * 0.3, 0]), [0.103, 0.1, 0.136], CF); for (const [s] of S2) { thigh(q, s, 0); shank(q, s, 0); } },
    [plane(hem, add(hipC, hem, HEM + 0.05)), plane(L.shankR.d, on(L.shankR, 0.42)), plane(L.shankL.d, on(L.shankL, 0.42))]);

  const H = (x, y, z = 0) => at3(C, HF, [x, y, z]);
  make('head', 0.0018, 0.00013, (q) => {
    q.cone('chest', 'neck', 0.04, add(N, neckDir, -0.05), add(N, neckDir, 0.01), 0.053, 0.0525); q.cone('head', 'neck', 0.04, add(N, neckDir, 0.005), H(-0.018, -0.045), 0.0525, 0.05);
    q.egg('head', 'skin', 0.03, H(-0.01, 0.022), [0.1, 0.104, 0.077], HF); q.egg('head', 'skin', 0.035, H(0.03, -0.03), [0.067, 0.072, 0.056], HF); q.egg('head', 'skin', 0.03, H(0.04, -0.08), [0.05, 0.036, 0.034], HF); q.egg('head', 'skin', 0.016, H(0.0815, -0.1115), [0.0155, 0.0135, 0.0165], HF); q.egg('head', 'skin', 0.022, H(0.066, -0.08), [0.0285, 0.027, 0.029], HF);
    for (const s of [-1, 1]) {
      q.cone('head', 'neck', 0.022, H(-0.03, -0.052, 0.06 * s), at3(N, CF, [0.03, -0.035, 0.02 * s]), 0.0125, 0.011);
      q.egg('head', 'skin', 0.022, H(0.062, -0.031, 0.044 * s), [0.024, 0.0125, 0.0145], HF); q.egg('head', 'skin', 0.02, H(-0.002, -0.068, 0.05 * s), [0.0165, 0.02, 0.0105], HF); q.cone('head', 'skin', 0.018, H(0.002, -0.08, 0.0475 * s), H(0.072, -0.1135, 0.013 * s), 0.0095, 0.0105);
      q.egg('head', 'skin', 0.014, H(0.101, -0.014, 0.033 * s), [0.014, 0.013, 0.018], HF, -1);
      q.egg('head', 'ear', 0.006, H(-0.01, -0.014, 0.0815 * s), [0.0185, 0.0305, 0.0085], HF); q.egg('head', 'ear', 0.008, H(-0.002, -0.039, 0.079 * s), [0.009, 0.011, 0.007], HF); q.egg('head', 'ear', 0.006, H(-0.0045, -0.012, 0.0915 * s), [0.0105, 0.0195, 0.0068], HF, -1); q.egg('head', 'ear', 0.004, H(0.0045, -0.018, 0.085 * s), [0.005, 0.0075, 0.006], HF);
    }
    q.cone('head', 'skin', 0.018, H(0.09, 0.01, -0.03), H(0.09, 0.01, 0.03), 0.0125, 0.0125);
    q.cone('head', 'nose', 0.014, H(0.0985, 0.0), H(0.1195, -0.042), 0.0062, 0.0066); q.egg('head', 'nose', 0.007, H(0.1185, -0.0465), [0.0092, 0.0072, 0.0078], HF); for (const s of [-1, 1]) { q.egg('head', 'nose', 0.006, H(0.105, -0.0505, 0.0104 * s), [0.0112, 0.0066, 0.005], HF); q.egg('head', 'nose', 0.003, H(0.111, -0.057, 0.0058 * s), [0.005, 0.0035, 0.0032], HF, -1); }
    q.cone('head', 'lip', 0.009, H(0.091, -0.0768, -0.0155), H(0.091, -0.0768, 0.0155), 0.0034, 0.0034); q.egg('head', 'lip', 0.008, H(0.0925, -0.0768), [0.0052, 0.0034, 0.0135], HF); q.egg('head', 'lip', 0.009, H(0.0905, -0.0848), [0.0068, 0.0044, 0.018], HF);
    q.cone('head', 'lip', 0.003, H(0.0982, -0.0807, -0.013), H(0.0982, -0.0807, 0.013), 0.0013, 0.0013, -1);
    q.egg('head', 'hair', 0.008, H(-0.019, 0.02), [0.1, 0.1, 0.086], HF); q.egg('head', 'hair', 0.02, H(-0.072, -0.045), [0.036, 0.05, 0.054], HF);
  }, [plane(neckDir, add(N, neckDir, -0.035), -1)]);

  // helmet: a shell with real vents. Each vent: place on the shell (x, y), tilt, half length, half width
  const sh = [0.1325, 0.0965, 0.107], so = [-0.006, 0.052], VENTS = [[-0.056, 0.099, 10, 0.037, 0.0125], [0.06, 0.082, -3, 0.044, 0.0095], [0.087, 0.113, -38, 0.033, 0.0085], [0.05, 0.116, -12, 0.026, 0.0062], [0.0, 0.139, 6, 0.03, 0.006], [-0.118, 0.084, 50, 0.026, 0.0085], [-0.088, 0.123, 32, 0.022, 0.006], [-0.1, 0.034, 20, 0.026, 0.0085], [-0.118, 0.006, 24, 0.018, 0.0065]];
  make('helmet', 0.0017, 0.00022, (q) => {
    q.egg('head', 'shell', 0.02, H(...so), sh, HF); q.egg('head', 'shell', 0.05, H(-0.08, 0.016), [0.062, 0.058, 0.082], HF); q.egg('head', 'shell', 0.03, H(0.06, 0.05), [0.07, 0.0125, 0.082], HF);
    q.egg('head', 'inner', 0.004, H(-0.012, 0.022), [0.112, 0.108, 0.0885], HF, -1); q.egg('head', 'inner', 0.01, H(-0.07, -0.01), [0.056, 0.06, 0.07], HF, -1); q.egg('head', 'inner', 0.006, H(0.06, -0.01), [0.09, 0.048, 0.08], HF, -1);
    const dig = (x, y, z, tilt, a, b) => { const g = unit(add(add(hf.map((v) => v * (x - so[0]) / sh[0] ** 2), hu, (y - so[1]) / sh[1] ** 2), hs, z / sh[2] ** 2)), r = tilt * Math.PI / 180, t0 = add(hf.map((v) => v * Math.cos(r)), hu, Math.sin(r)), t = unit(add(t0, g, -dot(t0, g))); q.egg('head', 'vent', 0.003, H(x, y, z), [a, 0.017, b], [t, g, cross(t, g)], -1); };
    for (const [x, y, tilt, a, b] of VENTS) { const c = 1 - ((x - so[0]) / sh[0]) ** 2 - ((y - so[1]) / sh[1]) ** 2, z = x < -0.085 ? Math.max(0.045, sh[2] * Math.sqrt(Math.max(0, c + 0.12))) : sh[2] * Math.sqrt(Math.max(0.02, c)); for (const s of [-1, 1]) dig(x, y, z * s, tilt, a, b); }
    for (const [x, t] of [[0.072, -33], [0.0, 3], [-0.07, 32]]) dig(x, so[1] + sh[1] * Math.sqrt(1 - ((x - so[0]) / sh[0]) ** 2), 0, t, 0.026, 0.0068);
  }, [plane(unit(add(hu, hf, -0.34)), H(0, 0.006), -1)], 0.004);
  make('shades', 0.001, 0.00008, (q) => {
    for (const s of [-1, 1]) {
      const a = 0.3 * s, f = unit(add(add(hf.map((v) => v * Math.cos(a)), hs, Math.sin(a)), hu, -0.1)), w = unit(cross(f, hu)).map((v) => -v), u = cross(w, f), fr = [f, u, w], c = H(0.1075, -0.0185, 0.0335 * s); q.slab('head', 'frame', 0.002, c, fr, 0.0205, 0.0245, 0.0105, 0.0016, 0.0014, 0.09); for (const e of [-1, 1]) q.slab('head', 'lens', 0.0008, add(c, f, 0.0038 * e), fr, 0.017, 0.021, 0.009, 0.0016, 0, 0.09, -1);
      q.cone('head', 'temple', 0.004, H(0.097, -0.004, 0.057 * s), H(0.087, -0.001, 0.0755 * s), 0.0038, 0.0036); q.cone('head', 'temple', 0.003, H(0.088, -0.001, 0.0752 * s), H(-0.004, 0.004, 0.0868 * s), 0.0038, 0.0032);
    }
    q.cone('head', 'frame', 0.006, H(0.1115, -0.008, -0.012), H(0.1115, -0.008, 0.012), 0.0028, 0.0028);
  }, [], 0.001);
  make('strap', 0.0015, 0.0002, (q) => { for (const s of [-1, 1]) { const j = H(0.016, -0.072, 0.0725 * s); q.cone('head', 'strap', 0.004, H(0.03, 0.045, 0.0935 * s), j, 0.0042, 0.0042); q.cone('head', 'strap', 0.004, H(-0.062, 0.0, 0.088 * s), j, 0.0042, 0.0042); q.egg('head', 'buckle', 0.003, j, [0.008, 0.0095, 0.005], HF); q.cone('head', 'strap', 0.004, j, H(0.046, -0.122, 0.035 * s), 0.0042, 0.0042); q.cone('head', 'strap', 0.004, H(0.046, -0.122, 0.035 * s), H(0.05, -0.1275), 0.0042, 0.005); } q.egg('head', 'buckle', 0.003, H(0.048, -0.128, 0.012), [0.007, 0.006, 0.013], HF); });

  for (const [s, z] of S2) {
    const m = L['hand' + s], F = 'farm' + s, w = L[F], P = (x, y, c) => add(add(add(m.a, m.d, x), m.f, y), m.o, c), HFR = [m.d, m.f, m.o];
    make('hand' + s, 0.0016, 0.0002, (q) => {
      q.cone(F, 'skin', 0.02, on(w, 0.7), on(w, 1), 0.0275, 0.0235); q.egg(F, 'skin', 0.02, P(0.0, 0.002, 0.014), [0.012, 0.012, 0.012], HFR);
      q.cone(F, 'skin', 0.02, P(-0.01, 0, 0), P(0.03, 0, 0.004), 0.0215, 0.0235); q.box(F, 'skin', 0.02, P(0.048, -0.004, 0.01), [0.026, 0.004, 0.018], [unit(add(m.d, m.f, -0.18)), unit(add(m.f, m.d, 0.18)), m.o], 0.0125);
      [[0.09, -0.006, -0.01, 0.0098], [0.088, -0.012, 0.012, 0.0102], [0.079, -0.019, 0.031, 0.0098], [0.065, -0.026, 0.045, 0.0088]].forEach(([x, y, c, r], i) => { // index to little finger, wrapped over the outside of the hood
        const k = P(x, y, c), a = P(x + [0.026, 0.02, 0.01, 0.002][i], y - 0.03, c + [-0.002, 0.004, 0.006, 0.007][i]), b = P(x + [0.022, 0.014, 0.004, -0.005][i], y - 0.054, c - 0.008), t = P(x + [0.01, 0.002, -0.007, -0.014][i], y - 0.064, c - 0.026);
        q.cone(F, 'skin', 0.012, P(0.04, -0.006, 0.002 + i * 0.009), k, 0.012, r + 0.001); q.egg(F, 'skin', 0.008, add(k, m.f, 0.002), [r * 1.1, r * 1.08, r * 1.08], HFR); q.cone(F, 'skin', 0.004, k, a, r, r * 0.92); q.cone(F, 'skin', 0.0035, a, b, r * 0.94, r * 0.84); q.cone(F, 'nail', 0.003, b, t, r * 0.86, r * 0.76);
      });
      const t0 = P(0.018, -0.006, -0.012), t1 = P(0.05, -0.014, -0.031), t2 = P(0.078, -0.026, -0.036), t3 = P(0.097, -0.04, -0.029); q.cone(F, 'skin', 0.018, t0, t1, 0.0145, 0.0122); q.cone(F, 'skin', 0.005, t1, t2, 0.0118, 0.0105); q.cone(F, 'nail', 0.004, t2, t3, 0.0106, 0.0088);
    }, [plane(w.d, on(w, 0.78), -1)]);
  }
  { const w = L.farmL, c = on(w, 0.915); make('watch', 0.0013, 0.0002, (q) => { q.disc('farmL', 'band', 0.002, c, w.d, 0.0268, 0.0075, 0.0022); q.disc('farmL', 'band', 0.002, c, w.d, 0.0262, 0.03, 0, -1); const n = unit(add(w.f, w.o, 0.5)); q.disc('farmL', 'case', 0.002, add(c, n, 0.0285), n, 0.0165, 0.0028, 0.0016); }); }

  for (const [s, z] of S2) {
    const m = L['shank' + s], F = 'foot' + s, g = L[F], P = (a, b, c = 0) => add(add(add(g.a, g.d, a), g.f, b), g.o, c), FR = [g.d, g.f, g.o];
    make('sock' + s, 0.0026, 0.0003, (q) => { shank(q, s, 0.0045); q.cone(F, 'sock', 0.03, on(m, 0.94), P(0.0, -0.012), 0.0345, 0.035); q.cone(F, 'sock', 0.03, P(-0.012, -0.016), P(0.05, -0.036), 0.033, 0.028); for (const c of [-1, 1]) q.egg(F, 'sock', 0.014, P(-0.004, -0.002, 0.03 * c), [0.011, 0.012, 0.009], FR); }, [plane(m.d, on(m, 0.262), -1), plane(g.f, P(0, -0.045), -1)]);
    const upper = (q) => {
      q.egg(F, 'shoe', 0.02, P(-0.051, -0.042), [0.031, 0.041, 0.031], FR); q.cone(F, 'shoe', 0.03, P(-0.035, -0.045), P(0.06, -0.053), 0.033, 0.033); q.egg(F, 'shoe', 0.03, P(0.1, -0.054, 0.003), [0.066, 0.0245, 0.0435], FR); q.egg(F, 'shoe', 0.03, P(0.15, -0.0585, -0.002), [0.041, 0.0185, 0.0345], FR);
      q.cone(F, 'shoe', 0.03, P(0.004, -0.018), P(0.085, -0.042), 0.0335, 0.0235); q.cone(F, 'shoe', 0.014, P(-0.022, -0.03), P(-0.012, 0.01), 0.0375, 0.0385);
    };
    make('shoe' + s, 0.0019, 0.00013, (q) => { upper(q); q.box(F, 'strap', 0.006, P(0.028, -0.0085, 0.002), [0.0075, 0.0005, 0.02], [unit(add(g.d, g.f, -0.3)), unit(add(g.f, g.d, 0.3)), g.o], 0.003); for (const [a, b, c] of [[0.03, -0.0165, 0.026], [0.066, -0.0295, 0.0245]]) { const ax = unit(add(add(g.f.map((v) => v * 0.72), g.o, 0.66), g.d, 0.12)); q.disc(F, 'dial', 0.0015, add(P(a, b, c), ax, 0.0065), ax, 0.0098, 0.0042, 0.0012); } },
      [plane(g.f, P(0, -0.0725), -1), plane(unit(add(g.f, g.d, 0.16)), P(-0.012, 0.009))]);
    make('sole' + s, 0.0019, 0.00025, (q) => { q.egg(F, 'sole', 0.02, P(-0.048, -0.075), [0.0375, 0.03, 0.0325], FR); q.egg(F, 'sole', 0.03, P(0.025, -0.075), [0.075, 0.03, 0.0265], FR); q.egg(F, 'sole', 0.03, P(0.112, -0.075, 0.002), [0.08, 0.03, 0.0455], FR); }, [plane(g.f, P(0, -0.0712)), plane(unit(add(g.f, g.d, 0.0)), P(0, -0.0805), -1)], 0.004);
  }
  return out;
}

/** The blended distance to one part at any point. */
export function field(part) {
  return (p) => { let d = 1; for (const q of part.prims) { if (len(sub(p, q.c)) > q.r + q.k + 0.03) continue; const e = q.f(p); d = q.op > 0 ? (d > 0.5 ? e : smin(d, e, q.k)) : smax(d, -e, q.k); } for (const w of part.planes) { const s = dot(p, w.n) - w.w; d = smax(d, w.ball ? Math.min(s, w.ball[1] - len(sub(p, w.ball[0]))) : s, part.k); } return d; };
}
/** Surface nets over the part's own grid. Returns points and triangles. */
export function mesh(part) {
  const h = part.h, P = part.prims, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of P) if (p.op > 0) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p.c[c] - p.r - 0.02); hi[c] = Math.max(hi[c], p.c[c] + p.r + 0.02); }
  const n = lo.map((v, c) => Math.ceil((hi[c] - v) / h) + 1), [nx, ny, nz] = n, F = new Float32Array(nx * ny * nz).fill(1), id = (i, j, k) => (k * ny + j) * nx + i, L = nx * ny;
  for (const p of P) { const R = p.r + p.k + h * 2, a = lo.map((v, c) => Math.max(0, Math.floor((p.c[c] - R - v) / h))), b = lo.map((v, c) => Math.min(n[c] - 1, Math.ceil((p.c[c] + R - v) / h))); for (let k = a[2]; k <= b[2]; k++) for (let j = a[1]; j <= b[1]; j++) for (let i = a[0]; i <= b[0]; i++) { const q = id(i, j, k); if (p.op < 0 && F[q] > 0.03) continue; const d = p.f([lo[0] + i * h, lo[1] + j * h, lo[2] + k * h]); F[q] = p.op > 0 ? (F[q] > 0.5 ? d : smin(F[q], d, p.k)) : smax(F[q], -d, p.k); } }
  for (const w of part.planes) for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) { const b = (lo[1] + j * h) * w.n[1] + (lo[2] + k * h) * w.n[2] - w.w + lo[0] * w.n[0]; for (let i = 0; i < nx; i++) { const q = id(i, j, k); if (F[q] < 0.05) { const s = b + i * h * w.n[0]; F[q] = smax(F[q], w.ball ? Math.min(s, w.ball[1] - len(sub([lo[0] + i * h, lo[1] + j * h, lo[2] + k * h], w.ball[0]))) : s, part.k); } } }
  const V = new Int32Array(nx * ny * nz).fill(-1), pos = [], idx = [], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = id(i, j, k), v = [F[c], F[c + 1], F[c + nx], F[c + nx + 1], F[c + L], F[c + L + 1], F[c + L + nx], F[c + L + nx + 1]]; let m = 0; for (let q = 0; q < 8; q++) if (v[q] < 0) m |= 1 << q; if (!m || m === 255) continue;
    let x = 0, y = 0, z = 0, w = 0; for (const [a, b] of E) if ((v[a] < 0) !== (v[b] < 0)) { const f = v[a] / (v[a] - v[b]); x += (a & 1) + f * ((b & 1) - (a & 1)); y += (a >> 1 & 1) + f * ((b >> 1 & 1) - (a >> 1 & 1)); z += (a >> 2) + f * ((b >> 2) - (a >> 2)); w++; }
    V[c] = pos.length / 3; pos.push(lo[0] + (i + x / w) * h, lo[1] + (j + y / w) * h, lo[2] + (k + z / w) * h);
  }
  const quad = (a, b, c, d, flip) => { if (Math.min(a, b, c, d) < 0) return; flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const c = id(i, j, k), s = F[c] < 0; if (s !== F[c + 1] < 0) quad(V[c - nx - L], V[c - L], V[c], V[c - nx], !s); if (s !== F[c + nx] < 0) quad(V[c - 1 - L], V[c - 1], V[c], V[c - L], !s); if (s !== F[c + L] < 0) quad(V[c - 1 - nx], V[c - nx], V[c], V[c - 1], !s); }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}

/** Bone weights: by distance to the bones around the closest shape, in units of their thickness. */
export function weigher(B) {
  const { J, W, pu, cu, L } = B, rad = { pelvis: 0.13, chest: 0.13, head: 0.1, uarm: 0.045, farm: 0.036, thigh: 0.08, shank: 0.045, foot: 0.045 }, ends = { pelvis: [J.hip, W], chest: [W, J.neck], head: [J.neck, J.headTop] };
  const segs = BONES.map((b) => { const k = b.replace(/[LR]$/, ''), [a, c] = ends[b] ?? (k === 'foot' ? [J['ankle' + b.at(-1)], J['toe' + b.at(-1)]] : [L[b].a, L[b].b]), ab = sub(c, a); return { a, ab, l2: dot(ab, ab), r: rad[k] }; });
  return (p, bone, name) => {
    if (/helmet|shades|strap/.test(name)) return [[2, 1]]; if (/hand|watch/.test(name)) return [[BONES.indexOf(bone), 1]]; if (/shoe|sole/.test(name)) return [[BONES.indexOf(bone), 1]];
    if (name === 'head') { const k = smooth(-0.03, 0.05, dot(sub(p, J.neck), B.neckDir)); return [[1, 1 - k], [2, k]].filter((v) => v[1] > 0.01); }
    const list = [bone, ...NEXT[bone]].map((b) => { const i = BONES.indexOf(b), s = segs[i], t = Math.min(1, Math.max(0, dot(sub(p, s.a), s.ab) / s.l2)); return [i, Math.max(0, len(sub(p, add(s.a, s.ab, t))) / s.r) + (b === bone ? 0 : 0.12)]; }).filter(([i]) => name !== 'jersey' || i !== 2), best = Math.min(...list.map((l) => l[1]));
    const raw = list.map(([b, d]) => [b, Math.exp(-(d * d - best * best) * 3.2)]); if (bone.startsWith('shank')) { const s = segs[BONES.indexOf(bone)], k = smooth(0.24, 0.08, dot(sub(p, s.a), s.ab) / s.l2); for (const l of raw) if (BONES[l[0]].startsWith('thigh')) l[1] *= k; } // below the knee the cloth and the sock over it move as one
    const ip = raw.find((l) => l[0] === 0), ic = raw.find((l) => l[0] === 1); if (ip && ic) { const d = sub(p, W), k = smooth(-0.1, 0.1, (dot(d, pu) + dot(d, cu)) / 2), sum = ip[1] + ic[1]; ip[1] = sum * (1 - k); ic[1] = sum * k; }
    const w = raw.sort((a, b) => b[1] - a[1]).slice(0, 4).filter((l) => l[1] > 0.03), sum = w.reduce((a, l) => a + l[1], 0); return w.map(([b, v]) => [b, v / sum]);
  };
}
