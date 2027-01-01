// Pedalling mechanics in the side view: what each leg does through the turn, from the rider's size and mass,
// the position, the power and the cadence. Pure functions, no DOM. SI units in here (m, kg, N, Nm, W).
//
// Motion is known from the linkage in bikefit.js at a steady cadence. The pedal force is not measured, so it is
// the one that keeps the squared joint moments smallest while the cranks still receive the power: the
// moment-based cost function of Redfield and Hull (1986) and Hull and Gonzalez (1988). A foot can push on the
// pedal but not pull it. Joint moments then follow by inverse dynamics.
import { leg, upperBody } from './bikefit.js';

export const G = 9.80665;
const GRIP = 0.5;                   // friction of a flat sole on the pedal, assumed
/** Mass share, centre of mass from the near joint, radius of gyration about it (Winter, Table 4.1), as in Stride Lab. */
export const BODY = { head: [0.081, 1], trunk: [0.497, 0.5], upper: [0.028, 0.436], fore: [0.016, 0.43], hand: [0.006, 0.506], thigh: [0.1, 0.433, 0.323], shank: [0.0465, 0.433, 0.302], foot: [0.0145, 0.5, 0.475] };
const HEAD_NECK = 0.262;            // neck to head centre line, as a share of the trunk it sits on
const cross = (a, b) => a[0] * b[1] - a[1] * b[0], sub = (a, b) => [a[0] - b[0], a[1] - b[1]], dot = (a, b) => a[0] * b[0] + a[1] * b[1], mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const mm = (p) => [p[0] / 1000, p[1] / 1000];

/** One leg through the turn: joints, segment centres, and the moments that motion and weight alone ask for. */
function swing(pos, r, crank, mass, w, n) {
  const at = Array.from({ length: n }, (_, i) => { const l = leg(i * 360 / n, pos, r, crank), ball = [l.P[0] + l.up[0] * (r.stack + 12), l.P[1] + l.up[1] * (r.stack + 12)]; return { H: mm(l.H), K: mm(l.K), A: mm(l.A), P: mm(l.P), ball: mm(ball), sole: l.at, up: l.up }; });
  const seg = (a, b, k) => { const c = at.map((q) => mix(q[a], q[b], BODY[k][1])), t = at.map((q) => Math.atan2(q[b][1] - q[a][1], q[b][0] - q[a][0])), L = Math.hypot(...sub(at[0][b], at[0][a])); return { k, c, t, m: BODY[k][0] * mass, I: BODY[k][0] * mass * (BODY[k][2] * L) ** 2 }; };
  const S = [seg('A', 'ball', 'foot'), seg('K', 'A', 'shank'), seg('H', 'K', 'thigh')], h = 2 * Math.PI / n, ix = (i) => (i + n) % n, turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  for (const s of S) { // steady cadence: time derivatives are crank-angle derivatives times w
    s.a = s.c.map((c, i) => [0, 1].map((q) => (s.c[ix(i + 1)][q] - 2 * c[q] + s.c[ix(i - 1)][q]) / h / h * w * w));
    s.om = s.t.map((_, i) => turn(s.t[ix(i + 1)] - s.t[ix(i - 1)]) / 2 / h * w); s.al = s.t.map((t, i) => (turn(s.t[ix(i + 1)] - t) - turn(t - s.t[ix(i - 1)])) / h / h * w * w);
  }
  // moment that the near segment must give at joint J: inertia and weight of everything beyond it
  const need = (i, J, k) => S.slice(0, k).reduce((q, s) => q + s.I * s.al[i] + cross(sub(s.c[i], J), [s.m * s.a[i][0], s.m * (s.a[i][1] + G)]), 0);
  return { at, S, base: at.map((q, i) => [need(i, q.A, 1), need(i, q.K, 2), need(i, q.H, 3)]) };
}

/**
 * The whole turn. `o`: { mass, power, cadence, flat } (flat: shoes without cleats, held by friction only).
 * Returns per crank position the force on the pedal, the joint moments (extension positive) and joint powers,
 * and the cycle means: work per joint and through the moving hip, and what saddle, hands and feet carry.
 */
export function ride(pos, r, crank, o, grip = 'hoods', n = 72) {
  const w = o.cadence * 2 * Math.PI / 60, { at, S, base } = swing(pos, r, crank, o.mass, w, n), Lc = crank / 1000, goal = o.power / 2 / w; // mean torque of one leg
  // joint moment = base − (P − J) × F, with F the force of the pedal on the foot
  const rows = at.map((q, i) => { const A = [q.A, q.K, q.H].map((J) => { const d = sub(q.P, J); return [d[1], -d[0]]; }), th = 2 * Math.PI * i / n; return { A, b: base[i], t: [Math.cos(th), -Math.sin(th)], up: q.up, sole: q.sole }; });
  const solve = (q, lam) => { // least cost of the moments, less the value of turning the crank
    let F = [0, 0], key = '';
    for (let it = 0; it < 8; it++) { // the cost of a joint depends on which way it works: settle the signs first
      const m = q.A.map((a, j) => q.b[j] + dot(a, F)), W = [-m[0] >= 0 ? COST.ankle[0] : COST.ankle[1], m[1] >= 0 ? COST.knee[0] : COST.knee[1], -m[2] >= 0 ? COST.hip[0] : COST.hip[1]], k = W.join();
      if (k === key) break; key = k;
      let xx = 0, xy = 0, yy = 0, vx = -lam * Lc * q.t[0], vy = -lam * Lc * q.t[1];
      for (let j = 0; j < 3; j++) { const a = q.A[j], w2 = 2 * W[j]; xx += w2 * a[0] * a[0]; xy += w2 * a[0] * a[1]; yy += w2 * a[1] * a[1]; vx -= w2 * a[0] * q.b[j]; vy -= w2 * a[1] * q.b[j]; }
      const D = xx * yy - xy * xy; F = [(vx * yy - vy * xy) / D, (vy * xx - vx * xy) / D];
      // the foot rests on the pedal, it does not lift it. A cleat still takes any push along the sole; a flat shoe only what friction allows
      const N = dot(F, q.up), sh = dot(F, q.sole), line = (d) => { const f = Math.max(0, (vx * d[0] + vy * d[1]) / (xx * d[0] * d[0] + 2 * xy * d[0] * d[1] + yy * d[1] * d[1])); return [f * d[0], f * d[1]]; }, sg = Math.sign(sh) || 1;
      if (o.flat ? Math.abs(sh) > GRIP * N : N < 0) F = line(o.flat ? [q.up[0] + sg * GRIP * q.sole[0], q.up[1] + sg * GRIP * q.sole[1]] : [sg * q.sole[0], sg * q.sole[1]]);
    }
    return F;
  };
  const torque = (lam) => rows.reduce((q, x) => q + Lc * -dot(solve(x, lam), x.t), 0) / n;
  let a = 0, b = 2000; while (torque(b) < goal && b < 1e7) b *= 2;
  for (let i = 0; i < 26; i++) { const m = (a + b) / 2; if (torque(m) < goal) a = m; else b = m; }
  const raw = rows.map((q) => solve(q, (a + b) / 2)), [foot, shank, thigh] = S, k = Math.max(1, Math.round(n / 40)); // a leg cannot switch its force on and off: blend over about 20 degrees
  let F = raw.map((_, i) => { let x = 0, y = 0, c = 0; for (let j = -2 * k; j <= 2 * k; j++) { const g = Math.exp(-0.5 * (j / k) ** 2), f = raw[(i + j + n) % n]; x += g * f[0]; y += g * f[1]; c += g; } return [x / c, y / c]; });
  const push = (g) => F.reduce((q, f, i) => q - g * Lc * dot(f, rows[i].t), 0) / n, lack = (goal - push(1)) / Lc, drive = rows.map((q) => Math.max(0, q.t[1] * -1)), sum = drive.reduce((x, y) => x + y, 0) / n;
  F = F.map((f, i) => { const e = lack * drive[i] / sum; return [f[0] - e * rows[i].t[0], f[1] - e * rows[i].t[1]]; }); // the little power lost by blending goes back into the downstroke
  const vH = at.map((_, i) => { const d = sub(at[(i + 1) % n].H, at[(i + n - 1) % n].H), t = n * w / 4 / Math.PI; return [d[0] * t, d[1] * t]; }); // the hip moves too: the upper body works through the joint itself
  const out = rows.map((q, i) => {
    const M = q.A.map((c, j) => q.b[j] + dot(c, F[i])), f = [-F[i][0], -F[i][1]], eff = dot(f, q.t);
    return { th: i * 360 / n, force: f, size: Math.hypot(...f), eff, torque: eff * Lc, ankle: -M[0], knee: M[1], hip: -M[2], pw: { ankle: M[0] * (foot.om[i] - shank.om[i]), knee: M[1] * (shank.om[i] - thigh.om[i]), hip: M[2] * thigh.om[i], body: S.reduce((e, s) => e + s.m * (s.a[i][0] * vH[i][0] + (s.a[i][1] + G) * vH[i][1]), dot(f, vH[i])) } };
  });
  return { n, steps: out, mean: means(pos, r, crank, o, grip, out, S), segs: S };
}
/**
 * Cost of a squared joint moment when it straightens and when it bends the joint. Tuned towards the peak moments
 * measured on ten amateurs at 90 rpm and 170, 240 and 310 W (Martin-Sosa et al. 2025, Table 1). What it reaches:
 * the ankle in full, about 70 % of the hip, a third (straightening) to a half (bending) of the knee. Squared costs
 * cannot give more at the knee without muscles that work against each other. Lifting the leg with the hip is dear,
 * which is why the rising foot keeps resting on the pedal.
 */
export const COST = { hip: [1, 60], knee: [8, 8], ankle: [8, 1] };

/** Centre of mass of the whole body at step i (the left leg is half a turn behind), in metres. */
export function centre(pos, r, o, S, i, grip = 'hoods') {
  const u = upperBody(pos, r, grip), n = S[0].c.length, H = mm(u.H), T = mm(u.S), E = mm(u.E), W = mm(u.W), parts = [];
  const neck = [H[0] + (T[0] - H[0]) * 1.06, H[1] + (T[1] - H[1]) * 1.06 + 0.03], head = [neck[0] + 0.2 * HEAD_NECK * 0.5, neck[1] + HEAD_NECK * 0.55];
  parts.push([BODY.trunk[0], mix(H, T, 0.5)], [BODY.head[0], head], [2 * BODY.upper[0], mix(T, E, BODY.upper[1])], [2 * BODY.fore[0], mix(E, W, BODY.fore[1])], [2 * BODY.hand[0], W]);
  const hat = parts.reduce((q, [m, c]) => [q[0] + m, q[1] + m * c[0], q[2] + m * c[1]], [0, 0, 0]);
  for (const s of S) for (const k of [i, (i + n / 2) % n]) parts.push([s.m / o.mass, s.c[k]]);
  const all = parts.reduce((q, [m, c]) => [q[0] + m, q[1] + m * c[0], q[2] + m * c[1]], [0, 0, 0]);
  return { body: [all[1] / all[0], all[2] / all[0]], hat: [hat[1] / hat[0], hat[2] / hat[0]], hatMass: hat[0] * o.mass, H, T, W };
}

function means(pos, r, crank, o, grip, out, S) {
  const n = out.length, avg = (f) => out.reduce((q, s, i) => q + f(s, i), 0) / n, work = { hip: 2 * avg((s) => s.pw.hip), knee: 2 * avg((s) => s.pw.knee), ankle: 2 * avg((s) => s.pw.ankle), body: 2 * avg((s) => s.pw.body) };
  // the rider as a whole, averaged over the turn: weight, pedals, saddle, and hands pushing along the arms
  const Q = [(pos.sx - r.hipBack + 5) / 1000, pos.sy / 1000], W = o.mass * G, c0 = centre(pos, r, o, S, 0, grip), cx = avg((_, i) => centre(pos, r, o, S, i, grip).body[0]), d = sub(c0.T, c0.W), L = Math.hypot(...d), u = [d[0] / L, d[1] / L];
  const P = (s) => [crank / 1000 * Math.sin(s.th * Math.PI / 180), crank / 1000 * Math.cos(s.th * Math.PI / 180)];
  const feet = [-2 * avg((s) => s.force[0]), -2 * avg((s) => s.force[1])], mFeet = 2 * avg((s) => cross(sub(P(s), Q), [-s.force[0], -s.force[1]])), mBody = (cx - Q[0]) * -W;
  const hands = Math.max(0, -(mFeet + mBody) / cross(sub(c0.W, Q), u)), saddle = W - feet[1] - hands * u[1];
  // what the back and the hip extensors hold: the upper body's weight about the hip, less what the hands take
  const back = c0.hatMass * G * (c0.hat[0] - c0.H[0]) + cross(sub(c0.W, c0.H), [hands * u[0], hands * u[1]]) * -1;
  return { work, feet: feet[1], hands, handsUp: hands * u[1], armDir: u, saddle, weight: W, back, torque: 2 * avg((s) => s.torque), power: 2 * avg((s) => s.torque) * o.cadence * 2 * Math.PI / 60 };
}
