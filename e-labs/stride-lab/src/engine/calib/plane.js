/* ============================================================
   Stride Lab — a camera that did not stand square to the runner.

   Seen from a little behind and above, the plane the runner moves in
   is squeezed sideways and slanted, and with it every angle. A thigh
   has one length however it swings, so the lengths it SEEMS to have
   on its way round say how the plane was squeezed. For a true offset
   d and the picture of it, d' = A d, one matrix M = inv(A)' inv(A)
   has to give every segment one length: d'M d' = L^2, linear in M.

   Lengths cannot say which way is up, so the upright of the picture
   is taken to be upright (a level phone; a tilted one is leveled
   before this, see ground.js). That leaves two numbers: how much the
   direction of travel is shortened, and how it slants.
   ============================================================ */
import { DEG, median } from '../types.js';

const LIMBS = ['L', 'R'].flatMap(s => [['hip' + s, 'knee' + s], ['knee' + s, 'ankle' + s]]);
/** Limb lengths must become steadier by this share, or the camera is taken as square. */
const GAIN = 0.12;
/** Below both of these there is nothing worth correcting. */
const SHORTER = 0.96, SLANT_DEG = 3;
/** Beyond these it is not a side view any more. */
const SHORTEST = 0.6, STEEPEST_DEG = 35;
const SQUARE = Object.freeze({ applied: false, shorten: 1, slantDeg: 0, scale: 1, slope: 0, before: NaN, after: NaN });

/**
 * @param {import('../signal/condition.js').Conditioned} cond
 * @returns {{applied:boolean, shorten:number, slantDeg:number, slope:number, scale:number, before:number, after:number}}
 *   `before` and `after`: spread of the limb lengths, share of the length
 */
export function travelPlane(cond) {
    const rows = LIMBS.map(([a, b], limb) => {
        const p = cond.kp[a], q = cond.kp[b], out = [];
        for (let f = 0; f < cond.n; f++) {
            const x = q.x[f] - p.x[f], y = q.y[f] - p.y[f];
            if (Number.isFinite(x + y)) out.push({ x, y, limb, f });
        }
        return out;
    });
    if (rows.some(r => r.length < 40)) return SQUARE;
    const all = rows.flat(), whole = fit(all);
    if (!whole) return SQUARE;
    const seen = { ...SQUARE, shorten: whole.a, slantDeg: whole.slantDeg, before: spread(rows, 1, 0), after: spread(rows, whole.a, whole.slope) };
    /* the two halves of the clip have to tell the same story */
    const parts = [all.filter(r => r.f < cond.n / 2), all.filter(r => r.f >= cond.n / 2)].map(fit);
    const agree = parts.every(p => p && Math.abs(p.a - whole.a) < 0.08 && Math.abs(p.slantDeg - whole.slantDeg) < 5);
    const matters = whole.a < SHORTER || Math.abs(whole.slantDeg) > SLANT_DEG;
    if (!agree || !matters || whole.a < SHORTEST || Math.abs(whole.slantDeg) > STEEPEST_DEG
        || !(seen.after < (1 - GAIN) * seen.before)) return seen;
    /* one scale for the clip: legs keep the length they have in the picture */
    const shorten = Math.min(1, whole.a), length = (a, slope) => rows.reduce((s, r) => s + median(r.map(d => Math.hypot(d.x / a, d.y - slope * d.x))), 0);
    return { ...seen, applied: true, shorten, slope: whole.slope, scale: length(1, 0) / length(shorten, whole.slope) };
}

function fit(rows) {
    const N = 2 + LIMBS.length, count = new Array(LIMBS.length).fill(0);
    for (const r of rows) count[r.limb]++;
    if (count.some(c => c < 15)) return null;
    let v = null, w = rows.map(() => 1);
    const size = median(rows.map(r => r.x * r.x + r.y * r.y));
    for (let pass = 0; pass < 12; pass++) {
        const A = Array.from({ length: N }, () => new Float64Array(N + 1));
        rows.forEach((r, i) => {
            const c = [r.x * r.x / size, 2 * r.x * r.y / size, -1], at = [0, 1, 2 + r.limb], y = -r.y * r.y / size;
            for (let a = 0; a < 3; a++) {
                for (let b = 0; b < 3; b++) A[at[a]][at[b]] += w[i] * c[a] * c[b];
                A[at[a]][N] += w[i] * c[a] * y;
            }
        });
        v = eliminate(A, N);
        if (!v || v.slice(2).some(q => !(q > 0))) return null;
        const e = rows.map(r => (v[0] * r.x * r.x + 2 * v[1] * r.x * r.y + r.y * r.y) / size / v[2 + r.limb] - 1);
        const far = 3 * 1.48 * median(e.map(Math.abs)) + 1e-9;
        w = e.map((q, i) => 1 / ((1 + (q / far) ** 2) * v[2 + rows[i].limb] ** 2));
    }
    const d = v[0] - v[1] * v[1];
    return d > 0 ? { a: 1 / Math.sqrt(d), slope: -v[1], slantDeg: Math.atan(-v[1]) * DEG } : null;
}

function spread(rows, a, slope) {
    return rows.reduce((sum, r) => {
        const l = r.map(d => Math.hypot(d.x / a, d.y - slope * d.x)), m = median(l);
        return sum + 1.48 * median(l.map(q => Math.abs(q - m))) / m;
    }, 0) / rows.length;
}

function eliminate(A, n) {
    for (let i = 0; i < n; i++) {
        let p = i;
        for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
        [A[i], A[p]] = [A[p], A[i]];
        if (Math.abs(A[i][i]) < 1e-12) return null;
        for (let r = 0; r < n; r++) if (r !== i) {
            const m = A[r][i] / A[i][i];
            for (let c = i; c <= n; c++) A[r][c] -= m * A[i][c];
        }
    }
    return A.map((r, i) => r[n] / r[i]);
}

/** Picture to plane of travel, engine pixels, about the point (x0, y0). */
export const toPlane = (c, x, y, x0, y0) => ({ x: x0 + c.scale * (x - x0) / c.shorten, y: y0 + c.scale * (y - y0 - c.slope * (x - x0)) });
/** And back. */
export const toImage = (c, x, y) => {
    if (!c || !c.applied) return { x, y };
    const dx = c.shorten * (x - c.x0) / c.scale;
    return { x: c.x0 + dx, y: c.y0 + (y - c.y0) / c.scale + c.slope * dx };
};
