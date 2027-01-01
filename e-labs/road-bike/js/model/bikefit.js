// Bike fit: the rider as a linkage in the side view, and the position that puts the joints in range.
// Pure functions, no DOM. Frame: BB origin, +X forward, +Y up, millimetres. Crank angle `th` in degrees
// from the top, clockwise seen from the drive side (90 = pedal forward, 180 = pedal down).
//
// A position is four numbers, all from the bottom bracket, so it means the same on any bike:
//   sx, sy  saddle reference point (top of the saddle, 12 mm behind the middle of its length)
//   bx, by  centre of the handlebar at the stem
import { hardpoints, steerAxes } from './derived.js';

const rad = (d) => d * Math.PI / 180, deg = (r) => r * 180 / Math.PI;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const acosd = (c) => deg(Math.acos(clamp(c, -1, 1)));
export const SADDLE_MID = 12; // the saddle's middle sits this far ahead of its reference point (geo/seat.js)

/** Segment lengths as a share of standing height (Drillis and Contini 1966, in Winter, Biomechanics and Motor Control of Human Movement). */
export const SEGMENTS = { thigh: 0.245, shank: 0.246, ankle: 0.039, trunk: 0.288, upper_arm: 0.186, forearm: 0.146 };
/** Spread of one person around those shares (1 sigma, assumed 4 %), until the video gives the lengths. */
const SEGMENT_SPREAD = 0.04;
/** Wrist from the centre of the bar for each grip, and the handlebar's own shape is a compact 80 x 125 mm. */
export const GRIPS = { hoods: { label: 'Hoods', at: [18, 60] }, tops: { label: 'Tops', at: [-45, 50] }, drops: { label: 'Drops', at: [14, -48] } };
/**
 * Toe-down angle of the sole through the turn: mean + sin·sin(th) + cos·cos(th). One sine wave is enough (Hull and
 * Gonzalez); the toe points down most at 285°, on the way up (Cavanagh and Sanderson 1986, in Timmer 1991). Its
 * mean and size here (20 ± 12°) are assumed until the video shows the owner's.
 */
export const ANKLING = { mean: 20, sin: -11.6, cos: 3.1 };

/** The rider in numbers. Whatever `doc.rider` does not know comes from height; `known` says which is which. */
export function riderOf(doc, shoe = 'cleated', over = {}) {
  const q = (k) => over[k] ?? doc.rider[k]?.value ?? null, H = q('height_mm'), known = {}, sigma = {};
  const take = (out, key, fallback, sFallback) => { const v = q(key); known[out] = v != null; sigma[out] = v != null ? doc.rider[key].sigma : sFallback; return v ?? fallback; };
  const seg = (k) => SEGMENTS[k] * H, sh = doc.shoes[shoe];
  const r = {
    height: H,
    thigh: take('thigh', 'thigh_mm', seg('thigh'), seg('thigh') * SEGMENT_SPREAD),
    shank: take('shank', 'shank_mm', seg('shank'), seg('shank') * SEGMENT_SPREAD),
    trunk: take('trunk', 'trunk_mm', seg('trunk'), seg('trunk') * SEGMENT_SPREAD),
    upper: take('upper', 'upper_arm_mm', seg('upper_arm'), seg('upper_arm') * SEGMENT_SPREAD),
    fore: take('fore', 'forearm_mm', seg('forearm'), seg('forearm') * SEGMENT_SPREAD),
    elbow: take('elbow', 'elbow_deg', 20, 8),
    footFore: sh.fore_mm ?? 0.07 * H,
    hipBack: take('hipBack', 'hip_back_mm', 25, 15),
    hipUp: take('hipUp', 'hip_up_mm', 0.049 * H, 10),
    ankleUp: SEGMENTS.ankle * H + 3,
    kneeFront: 0.025 * H, // joint centre to the front of the shin below the kneecap
    stack: sh.stack_mm, ankling: doc.rider.ankling ?? ANKLING,
  };
  const a = doc.rider.elbow_by_grip; r.elbows = a ? { ...a } : null;                    // habit of each hand position, where it was filmed
  r.wave = doc.rider.hip_wave_mm ?? null;                                               // the hip's own small circle: [sin, cos] of the crank angle, x and y
  sigma.stack = sh.sigma; sigma.footFore = sh.fore_sigma ?? 12; known.footFore = sh.fore_mm != null; known.ankling = !!doc.rider.ankling;
  return Object.assign(r, { known, sigma });
}

/** The same rider with soft elbows: a straight arm passes every bump to the shoulders. */
export function relaxed(r, T) { const up = (v) => Math.max(v, T.elbow.lo); return { ...r, elbow: up(r.elbow), elbows: r.elbows && Object.fromEntries(Object.entries(r.elbows).map(([k, v]) => [k, up(v)])) }; }
/**
 * The rider exactly as filmed in one clip, with the grip that puts the hands where they were. The knee curve rules: off
 * the saddle the hips wander from turn to turn, and a leg drawn through averaged places is straighter than the average leg.
 */
export function asFilmed(r, f, pos, hand) {
  return { ...r, knees: f.curves.knee, trunk: f.trunk_mm, upper: f.upper_mm, fore: f.fore_mm, elbow: f.elbow, elbows: null, hipBack: pos.sx - f.hip_x[0], hipUp: f.hip_y[0] - pos.sy, wave: { x: f.hip_x.slice(1), y: f.hip_y.slice(1) },
    ankling: { mean: f.toe[0], sin: f.toe[1], cos: f.toe[2] }, grips: { filmed: { at: [f.wrist[0] - pos.bx, f.wrist[1] - pos.by], hand } } };
}

// ---- kinematics ---------------------------------------------------------------------------------
export const toeDown = (th, a) => a.mean + a.sin * Math.sin(rad(th)) + a.cos * Math.cos(rad(th));
const angleAt = (b, a, c) => { const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]]; return acosd((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v))); };

/** A curve known every 360/n degrees, read between its points (periodic Catmull-Rom). */
function read(c, th) { const n = c.length, x = ((th % 360 + 360) % 360) / 360 * n, i = Math.floor(x), t = x - i, [a, b, d, e] = [-1, 0, 1, 2].map((k) => c[(i + k + n) % n]); return b + t / 2 * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a))); }

/** One leg at crank angle `th`: hip, knee, ankle, pedal axle, sole direction, and the joint angles. */
export function leg(th, pos, r, crank) {
  const sn = Math.sin(rad(th)), cs = Math.cos(rad(th)), w = r.wave, P = [crank * sn, crank * cs];
  const H = [pos.sx - r.hipBack + (w ? w.x[0] * sn + w.x[1] * cs : 0), pos.sy + r.hipUp + (w ? w.y[0] * sn + w.y[1] * cs : 0)];
  const phi = rad(toeDown(th, r.ankling)), at = [Math.cos(phi), -Math.sin(phi)], up = [-at[1], at[0]];
  const A = [P[0] - at[0] * r.footFore + up[0] * (r.ankleUp + r.stack), P[1] - at[1] * r.footFore + up[1] * (r.ankleUp + r.stack)];
  if (r.knees) { const k = Math.sqrt(r.thigh ** 2 + r.shank ** 2 + 2 * r.thigh * r.shank * Math.cos(rad(read(r.knees, th)))); H[1] = A[1] + Math.sqrt(Math.max(0, k * k - (A[0] - H[0]) ** 2)); } // as filmed: the hip sits where the knee has its measured bend
  const d = Math.hypot(A[0] - H[0], A[1] - H[1]), max = r.thigh + r.shank, over = d >= max;
  const aim = Math.atan2(A[1] - H[1], A[0] - H[0]), open = over ? 0 : Math.acos(clamp((r.thigh ** 2 + d * d - r.shank ** 2) / (2 * r.thigh * d), -1, 1));
  const K = [H[0] + r.thigh * Math.cos(aim + open), H[1] + r.thigh * Math.sin(aim + open)];
  return { H, K, A, P, at, up, over, knee: over ? 0 : 180 - angleAt(K, H, A), ankle: angleAt(A, K, [A[0] + at[0], A[1] + at[1]]) - 90 };
}

/** Trunk and arm for a hand position: shoulder and elbow placed so that the elbow keeps its bend. */
export function upperBody(pos, r, grip = 'hoods') {
  const H = [pos.sx - r.hipBack, pos.sy + r.hipUp], g = (r.grips?.[grip] ?? GRIPS[grip]).at, W = [pos.bx + g[0], pos.by + g[1]];
  const D = Math.hypot(W[0] - H[0], W[1] - H[1]);
  let bend = r.elbows?.[grip] ?? r.elbow, arm = Math.sqrt(r.upper ** 2 + r.fore ** 2 + 2 * r.upper * r.fore * Math.cos(rad(bend)));
  const stretched = D > (r.trunk + arm) * 0.995; if (stretched) { bend = 0; arm = r.upper + r.fore; }
  const a = Math.acos(clamp((r.trunk ** 2 + D * D - arm * arm) / (2 * r.trunk * D), -1, 1)), t = Math.atan2(W[1] - H[1], W[0] - H[0]) + a;
  const S = [H[0] + r.trunk * Math.cos(t), H[1] + r.trunk * Math.sin(t)];
  const line = Math.atan2(W[1] - S[1], W[0] - S[0]), b = Math.acos(clamp((r.upper ** 2 + arm * arm - r.fore ** 2) / (2 * r.upper * arm), -1, 1));
  const E = [S[0] + r.upper * Math.cos(line - b), S[1] + r.upper * Math.sin(line - b)]; // the elbow drops below the line
  return { H, S, E, W, trunk: deg(t), elbow: bend, shoulder: angleAt(S, H, E), stretched };
}

/** Every number the Fit tab shows for one position. */
export function evaluate(pos, r, crank, grip = 'hoods') {
  const down = leg(180, pos, r, crank), fwd = leg(90, pos, r, crank), top = leg(0, pos, r, crank), u = upperBody(pos, r, grip);
  return {
    knee: down.knee, ankle: down.ankle, knee_front: fwd.K[0] + r.kneeFront - fwd.P[0],
    hip: angleAt(top.H, u.S, top.K), trunk: u.trunk, elbow: u.elbow, shoulder: u.shoulder,
    lean: Math.cos(rad(u.trunk)), // share of the upper body's weight that back and hands must hold
    drop: pos.sy - pos.by, over: down.over, stretched: u.stretched,
  };
}
/** Knee bend, hip opening and ankle through a whole turn. */
export function turn(pos, r, crank, grip = 'hoods', n = 72) {
  const u = upperBody(pos, r, grip);
  return Array.from({ length: n + 1 }, (_, i) => { const th = i * 360 / n, l = leg(th, pos, r, crank); return { th, knee: l.knee, hip: angleAt(l.H, u.S, l.K), ankle: l.ankle }; });
}

// ---- position from the tape, and back -------------------------------------------------------------
/** Tape measurements to a position. The saddle is taken as level. */
export function positionOf(m, geom, saddleLength) {
  const sy = m.saddle_height * Math.sin(rad(geom.seat_angle_deg)), nose = -m.nose_behind, by = m.bar_floor - m.bb_floor;
  return { sx: nose - SADDLE_MID - saddleLength / 2, sy, bx: nose + Math.sqrt(Math.max(0, m.nose_to_bar ** 2 - (by - sy) ** 2)), by };
}
export function measuresOf(pos, geom, saddleLength, bbFloor) {
  const nose = pos.sx + SADDLE_MID + saddleLength / 2;
  return { saddle_height: pos.sy / Math.sin(rad(geom.seat_angle_deg)), nose_behind: -nose, nose_to_bar: Math.hypot(pos.bx - nose, pos.by - pos.sy), bar_floor: pos.by + bbFloor, bb_floor: bbFloor };
}
/** Spacers, stem length and angle that hold the bar at (bx, by) on this frame, for drawing it. `spacers`: the heights to choose from, mm. */
export function stemFor(pos, geom, prefer = 6, spacers = null) {
  const top = hardpoints(geom).HT_TOP, ax = steerAxes(geom), at = (sp) => { // geometry as in derived.fit
    const rise = 15 + sp + 20, v = [pos.bx - top[0] - ax.up[0] * rise, pos.by - top[1] - ax.up[1] * rise];
    return { spacers_mm: sp, stem_length_mm: Math.hypot(...v), stem_angle_deg: deg(Math.atan2(v[0] * ax.up[0] + v[1] * ax.up[1], v[0] * ax.fwd[0] + v[1] * ax.fwd[1])) };
  };
  const all = (spacers ?? Array.from({ length: 13 }, (_, i) => i * 5)).map(at), cost = (s) => Math.min(Math.abs(s.stem_angle_deg - prefer), Math.abs(s.stem_angle_deg + prefer) + 0.5) + s.spacers_mm * 0.01;
  return all.reduce((a, b) => (cost(b) < cost(a) ? b : a));
}

/** The other way round: where a given stem puts the bar. */
export function barAt(geom, spacers, length, angle) {
  const top = hardpoints(geom).HT_TOP, ax = steerAxes(geom), rise = 15 + spacers + 20, c = length * Math.cos(rad(angle)), h = length * Math.sin(rad(angle));
  return { bx: top[0] + ax.up[0] * (rise + h) + ax.fwd[0] * c, by: top[1] + ax.up[1] * (rise + h) + ax.fwd[1] * c };
}

// ---- recommendation -------------------------------------------------------------------------------
function bisect(f, a, b, n = 44) { let fa = f(a), fb = f(b); if (fa * fb > 0) return Math.abs(fa) < Math.abs(fb) ? a : b; for (let i = 0; i < n; i++) { const m = (a + b) / 2, fm = f(m); if (fm * fa > 0) { a = m; fa = fm; } else b = m; } return (a + b) / 2; }

/**
 * The nearest position that puts the joints in range. Saddle height aims at the middle of the knee range; the saddle
 * moves fore and aft only as far as its range asks. The bar goes where the trunk reaches its aim with soft elbows and
 * the arms keep their present slope; it only ever goes up, because a recreational rider is not asked to hold a lower one.
 */
export function recommend(now, r, crank, targets) {
  const p = { ...now }, T = targets, soft = relaxed(r, T);
  for (let i = 0; i < 6; i++) {
    p.sy = bisect((y) => leg(180, { ...p, sy: y }, r, crank).knee - T.knee.aim, now.sy - 140, now.sy + 140);
    const kf = (x) => { const l = leg(90, { ...p, sx: x }, r, crank); return l.K[0] + r.kneeFront - l.P[0]; }, at = kf(p.sx), want = clamp(at, T.knee_front.lo, T.knee_front.hi);
    if (Math.abs(want - at) < 0.05) break;
    p.sx = bisect((x) => kf(x) - want, now.sx - 90, now.sx + 90);
  }
  const u = upperBody(now, r), want = T.trunk.aim ?? T.trunk.lo, keep = { ...p, by: now.by }, v = upperBody(keep, soft);
  if (v.trunk >= want - 0.05) return keep; // upright enough already: bending the elbows needs no new parts
  const slope = Math.atan2(u.W[1] - u.S[1], u.W[0] - u.S[0]), e = rad(soft.elbows?.hoods ?? soft.elbow), arm = Math.sqrt(r.upper ** 2 + r.fore ** 2 + 2 * r.upper * r.fore * Math.cos(e));
  const S = [v.H[0] + r.trunk * Math.cos(rad(want)), v.H[1] + r.trunk * Math.sin(rad(want))], g = (r.grips?.hoods ?? GRIPS.hoods).at;
  p.bx = S[0] + arm * Math.cos(slope) - g[0]; p.by = S[1] + arm * Math.sin(slope) - g[1];
  if (p.by < now.by) { p.by = now.by; p.bx = now.bx; }
  return p;
}

/**
 * One-sigma spread of the recommended position. Once the rider was filmed it comes from the angles' own errors, which
 * already hold every length error at once; before that, from what is not known yet about the body.
 */
export function spread(now, r, crank, targets, film = null) {
  const base = recommend(now, r, crank, targets);
  if (film) {
    const soft = relaxed(r, targets), d = (k, f) => Math.abs(evaluate({ ...base, [k]: base[k] + 5 }, soft, crank)[f] - evaluate({ ...base, [k]: base[k] - 5 }, soft, crank)[f]) / 10, sy = film.knee / d('sy', 'knee');
    return { sx: film.knee_front / d('sx', 'knee_front'), sy, by: Math.hypot(sy, film.trunk / d('by', 'trunk')) };
  }
  const sum = { sx: 0, sy: 0, by: 0 }, add = (r2) => { const q = recommend(now, r2, crank, targets); for (const k in sum) sum[k] += (q[k] - base[k]) ** 2; };
  for (const k of ['thigh', 'shank', 'trunk', 'upper', 'fore', 'elbow', 'footFore', 'hipBack', 'hipUp', 'stack']) add({ ...r, [k]: r[k] + r.sigma[k] });
  if (!r.known.ankling) add({ ...r, ankling: { ...r.ankling, mean: r.ankling.mean + 5 } });
  return { sx: Math.sqrt(sum.sx), sy: Math.sqrt(sum.sy), by: Math.sqrt(sum.by) };
}

/** Saddle heights from body length alone, to check the joint-angle answer against. BB to saddle top, mm. */
export function crossChecks(doc, r, crank, over = {}) {
  const inseam = over.inseam_mm ?? doc.rider.inseam_mm?.value ?? null, L = r.thigh + r.shank + r.ankleUp - 3;
  return [
    { label: '95 to 99 % of leg length', lo: 0.95 * L - crank, hi: 0.99 * L - crank, source: 'Saddle height plus crank against hip-to-floor length, Holliday and Swart 2021 (50 trained cyclists).' },
    { label: '106 to 109 % of inseam', lo: inseam == null ? null : 1.06 * inseam - crank, hi: inseam == null ? null : 1.09 * inseam - crank, source: 'Lowest pedal to saddle top, an old rule. Ferrer-Roca et al. 2012 found it can leave the knee out of its range.' },
    { label: '0.883 × inseam', lo: inseam == null ? null : 0.883 * inseam, hi: inseam == null ? null : 0.883 * inseam, source: 'The LeMond rule, a rule of thumb. Needs the inseam.' },
  ];
}
