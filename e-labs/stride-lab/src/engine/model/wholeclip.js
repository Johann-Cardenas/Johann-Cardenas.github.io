/* ============================================================
   Stride Lab — one fit for the whole clip.

   Fitting a skeleton frame by frame throws away what is known best
   about a body: it cannot be somewhere else a moment later. With 26
   degrees of freedom that is no longer a refinement but a need,
   because a single picture does not hold enough to tell a turned
   pelvis from a mislabeled hip. So every frame is solved together:

     minimize   landmark misses, each in units of its own noise
              + angular ACCELERATION, in units of what runners produce
              + for the small freedoms, their distance from neutral
                (for the others next to nothing, enough to hold still
                what was never seen)

   Penalizing acceleration, not velocity, leaves a steady swing free.
   The result is the most probable movement given all the pictures (a
   Kalman smoother computes the same thing), and the matrix that gives
   it also says how well each freedom is known.

   Neighboring frames touch only two frames apart, so the system is a
   narrow band and the cost grows with the length of the clip, not
   with its square.
   ============================================================ */

/**
 * A point is a sum of parts, each driven by its own coordinates. Absolute
 * orientations keep every derivative a quarter turn of the part itself.
 *   turn: { a, b, x, y, reach }  vector (x, y) turned by q[a] + q[b], length times 1 + q[reach]
 *   side: { t, l, w }            offset (w sin q[t], w sin q[l])
 * @typedef {{name:string, x:number, y:number, turns:Array, sides:Array}} ModelPoint
 */
export function compile(points, m) {
    const turns = [], key = new Map();
    const compiled = points.map(p => ({
        ...p,
        turns: p.turns.map(q => {
            const id = q.a + ':' + (q.b ?? -1);
            if (!key.has(id)) { key.set(id, turns.length); turns.push([q.a, q.b ?? -1]); }
            return { ...q, b: q.b ?? -1, reach: q.reach ?? -1, trig: key.get(id) };
        })
    }));
    const cos = new Float64Array(turns.length), sin = new Float64Array(turns.length);
    const col = new Int32Array(m), jx = new Float64Array(m), jy = new Float64Array(m), at = new Float64Array(2);
    const pose = (q, o) => {
        for (let k = 0; k < turns.length; k++) {
            const [a, b] = turns[k], th = q[o + a] + (b < 0 ? 0 : q[o + b]);
            cos[k] = Math.cos(th); sin[k] = Math.sin(th);
        }
    };
    /** Position of a point in the pose set last. */
    const place = (p, q, o) => {
        let x = q[o] + p.x, y = q[o + 1] + p.y;
        for (const s of p.sides) { x += s.w * Math.sin(q[o + s.t]); y += s.w * Math.sin(q[o + s.l]); }
        for (const t of p.turns) {
            const r = t.reach < 0 ? 1 : 1 + q[o + t.reach], c = cos[t.trig], s = sin[t.trig];
            x += r * (c * t.x - s * t.y); y += r * (s * t.x + c * t.y);
        }
        at[0] = x; at[1] = y;
        return at;
    };
    /** Columns of the Jacobian of a point; returns how many. */
    const slope = (p, q, o) => {
        let k = 2;
        col[0] = 0; jx[0] = 1; jy[0] = 0; col[1] = 1; jx[1] = 0; jy[1] = 1;
        for (const s of p.sides) {
            col[k] = s.t; jx[k] = s.w * Math.cos(q[o + s.t]); jy[k++] = 0;
            col[k] = s.l; jx[k] = 0; jy[k++] = s.w * Math.cos(q[o + s.l]);
        }
        const first = k;
        for (const t of p.turns) {
            const r = t.reach < 0 ? 1 : 1 + q[o + t.reach], c = cos[t.trig], s = sin[t.trig];
            const x = c * t.x - s * t.y, y = s * t.x + c * t.y;
            for (const a of [t.a, t.b]) {
                if (a < 0) continue;
                let j = first;
                while (j < k && col[j] !== a) j++;
                if (j === k) { col[k] = a; jx[k] = 0; jy[k++] = 0; }
                jx[j] -= r * y; jy[j] += r * x;
            }
            if (t.reach >= 0) { col[k] = t.reach; jx[k] = x; jy[k++] = y; }
        }
        return k;
    };
    return { points: compiled, pose, place, slope, col, jx, jy };
}

/**
 * @param {Object} s
 * @param {number} s.n  frames          @param {number} s.m  coordinates per frame
 * @param {Float64Array} s.q            start, n*m; not changed
 * @param {ReturnType<typeof compile>} s.body
 * @param {Array<{x:Float64Array, y:Float64Array}>} s.seen  what each point was seen at, NaN where not
 * @param {Float64Array} s.noise        per point, px, the least it can be
 * @param {Float64Array} s.smooth       per coordinate: penalty on a squared second difference
 * @param {Float64Array} s.neutral      per coordinate: penalty on a squared distance from the start
 * @param {number} s.repeat             frames that share one independent error
 * @param {number} s.outlier            px beyond which a miss counts less and less
 */
export function solveWholeClip(s) {
    const { n, m, body, seen, smooth, neutral, repeat, outlier, q: home } = s, K = body.points.length;
    let q = Float64Array.from(s.q), trial = new Float64Array(n * m);
    const trust = (k, f) => (seen[k].trust ? seen[k].trust[f] : 1);
    const weight = new Float64Array(n * K), sigma = Float64Array.from(s.noise), miss = new Float64Array(n * K).fill(NaN);
    for (let k = 0; k < K; k++) for (let f = 0; f < n; f++) weight[f * K + k] = Number.isFinite(seen[k].x[f] + seen[k].y[f]) ? trust(k, f) / (repeat * sigma[k] ** 2) : 0;

    const cost = v => {
        let sum = 0;
        for (let f = 0; f < n; f++) {
            const o = f * m;
            body.pose(v, o);
            for (let k = 0; k < K; k++) {
                const w = weight[f * K + k];
                if (!w) continue;
                const p = body.place(body.points[k], v, o), dx = p[0] - seen[k].x[f], dy = p[1] - seen[k].y[f];
                sum += w * (dx * dx + dy * dy);
            }
            for (let i = 0; i < m; i++) {
                sum += neutral[i] * (v[o + i] - home[o + i]) ** 2;
                if (f > 1) { const d = v[o + i] - 2 * v[o - m + i] + v[o - 2 * m + i]; sum += smooth[i] * d * d; }
            }
        }
        return sum;
    };

    /** Normal equations of frames from..to-1 as a lower band, `width` = 2m + 1 per row. */
    const band = 2 * m, width = band + 1;
    const assemble = (v, from, to, H, g, picture = true) => {
        H.fill(0, 0, (to - from) * m * width); if (g) g.fill(0, 0, (to - from) * m);
        const { col, jx, jy } = body;
        for (let f = from; f < to; f++) {
            const o = f * m, r0 = (f - from) * m;
            if (picture) {
                body.pose(v, o);
                for (let k = 0; k < K; k++) {
                    const w = weight[f * K + k];
                    if (!w) continue;
                    const p = body.place(body.points[k], v, o), dx = p[0] - seen[k].x[f], dy = p[1] - seen[k].y[f];
                    const c = body.slope(body.points[k], v, o);
                    for (let a = 0; a < c; a++) {
                        const i = col[a], wx = w * jx[a], wy = w * jy[a], row = (r0 + i) * width + band - i;
                        if (g) g[r0 + i] += wx * dx + wy * dy;
                        for (let b = 0; b < c; b++) if (col[b] <= i) H[row + col[b]] += wx * jx[b] + wy * jy[b];
                    }
                }
            }
            for (let i = 0; i < m; i++) {
                const r = r0 + i, u = smooth[i];
                H[r * width + band] += neutral[i];
                if (g) g[r] += neutral[i] * (v[o + i] - home[o + i]);
                if (f - from < 2) continue;
                const d = v[o + i] - 2 * v[o - m + i] + v[o - 2 * m + i];
                if (g) { g[r] += u * d; g[r - m] -= 2 * u * d; g[r - 2 * m] += u * d; }
                H[r * width + band] += u; H[(r - m) * width + band] += 4 * u; H[(r - 2 * m) * width + band] += u;
                H[r * width + band - m] -= 2 * u; H[(r - m) * width + band - m] -= 2 * u;
                H[r * width + band - 2 * m] += u;
            }
        }
    };

    const N = n * m, H = new Float64Array(N * width), g = new Float64Array(N);
    let rounds = 0, rejected = 0, damping = 0;
    for (let round = 0; round < 12; round++) {
        rounds++;
        const before = cost(q);
        let after = Infinity;
        for (let k = 0; k < 6; k++) {
            assemble(q, 0, n, H, g);
            /* a step that made things worse is asked for again, shorter and more
               along the slope */
            for (let i = 0; i < N; i++) H[i * width + band] *= 1 + damping;
            if (factor(H, N, band)) {
                solve(H, N, band, g);
                /* no joint moves by more than this at once: one bad moment must
                   not hold back the rest of the clip */
                for (let i = 0; i < N; i++) trial[i] = q[i] - (i % m > 1 ? Math.max(-0.8, Math.min(0.8, g[i])) : g[i]);
                after = cost(trial);
                if (after <= before * (1 + 1e-9)) { damping *= 0.1; if (damping < 1e-5) damping = 0; break; }
            }
            damping = Math.max(1e-3, damping * 10);
            rejected++;
        }
        if (!(after <= before * (1 + 1e-9))) break;
        [q, trial] = [trial, q];

        /* what each point really misses by, and which misses are mistakes */
        for (let f = 0; f < n; f++) {
            body.pose(q, f * m);
            for (let k = 0; k < K; k++) {
                if (!weight[f * K + k]) continue;
                const p = body.place(body.points[k], q, f * m);
                miss[f * K + k] = Math.hypot(p[0] - seen[k].x[f], p[1] - seen[k].y[f]);
            }
        }
        /* A point held by a flexible joint always looks accurate, and trusting it
           more makes it look more so, until a few points carry the whole body.
           So half of each estimate is what the points miss by together. */
        const own = seen.map((_, k) => {
            const all = [];
            for (let f = 0; f < n; f++) if (Number.isFinite(miss[f * K + k])) all.push(miss[f * K + k]);
            return all.length ? middle(all) : NaN;
        });
        const together = middle(own.filter(Number.isFinite));
        let drift = 0;
        for (let k = 0; k < K; k++) {
            const was = sigma[k];
            /* a median miss is 1.18 sigma, and the fit hides about a third of it */
            if (round > 0 && Number.isFinite(own[k])) sigma[k] = Math.max(s.noise[k], 1.15 * Math.sqrt(together * own[k]));
            drift = Math.max(drift, Math.abs(sigma[k] / was - 1));
            const far = Math.max(outlier, 3 * sigma[k]);
            for (let f = 0; f < n; f++) if (weight[f * K + k])
                weight[f * K + k] = trust(k, f) / (repeat * sigma[k] ** 2 * (1 + (miss[f * K + k] / far) ** 2));
        }
        if (round > 1 && before - after < 1e-3 * before && drift < 0.05) break;
    }

    /**
     * How well each freedom is known at a frame: its variance given the pictures
     * around it (or given none), and how many freedoms that frame's picture used.
     */
    const known = (frame, picture = true) => {
        const from = Math.max(0, frame - s.reach), to = Math.min(n, frame + s.reach + 1), M = (to - from) * m, o = (frame - from) * m;
        const A = new Float64Array(M * width), e = new Float64Array(M), own = new Float64Array(m * m), variance = new Float64Array(m);
        const { col, jx, jy } = body;
        body.pose(q, frame * m);
        for (let k = 0; k < K; k++) {
            const w = weight[frame * K + k];
            if (!w) continue;
            const c = body.slope(body.points[k], q, frame * m);
            for (let a = 0; a < c; a++) for (let b = 0; b < c; b++) own[col[a] * m + col[b]] += w * (jx[a] * jx[b] + jy[a] * jy[b]);
        }
        assemble(q, from, to, A, null, picture);
        /* without pictures nothing holds the main freedoms at all */
        for (let i = 0; i < M; i++) A[i * width + band] += 1e-9;
        if (!factor(A, M, band)) return null;
        let used = 0;
        for (let i = 0; i < m; i++) {
            e.fill(0); e[o + i] = 1;
            solve(A, M, band, e);
            variance[i] = e[o + i];
            for (let j = 0; j < m; j++) used += own[i * m + j] * e[o + j];
        }
        /* an error that lasts several frames is followed in each of them */
        return { variance, used: Math.min(m, used * repeat) };
    };
    return { q, miss, sigma, rounds, rejected, known };
}

function middle(v) {
    v.sort((a, b) => a - b);
    return v[v.length >> 1];
}

/**
 * Cholesky in place on a lower band stored by rows, diagonal last. Column by
 * column, four rows at a time: most of the work of the whole fit is in the
 * innermost loop, and it reads the shared row once for all four.
 */
export function factor(H, N, band) {
    const width = band + 1;
    for (let c = 0; c < N; c++) {
        const top = c * width + band - c, c0 = Math.max(0, c - band);
        let d = H[top + c];
        for (let k = c0; k < c; k++) d -= H[top + k] * H[top + k];
        if (!(d > 0)) return false;
        d = Math.sqrt(d);
        H[top + c] = d;
        const last = Math.min(N - 1, c + band);
        let r = c + 1;
        for (; r + 3 <= last; r += 4) {
            const r0 = r * width + band - r, r1 = r0 + band, r2 = r1 + band, r3 = r2 + band;
            let s0 = H[r0 + c], s1 = H[r1 + c], s2 = H[r2 + c], s3 = H[r3 + c];
            const from = Math.max(0, r + 3 - band);
            for (let k = Math.max(0, r - band); k < from && k < c; k++) {
                const x = H[top + k];
                s0 -= x * H[r0 + k];
                if (k >= r + 1 - band) s1 -= x * H[r1 + k];
                if (k >= r + 2 - band) s2 -= x * H[r2 + k];
            }
            for (let k = from; k < c; k++) {
                const x = H[top + k];
                s0 -= x * H[r0 + k]; s1 -= x * H[r1 + k]; s2 -= x * H[r2 + k]; s3 -= x * H[r3 + k];
            }
            H[r0 + c] = s0 / d; H[r1 + c] = s1 / d; H[r2 + c] = s2 / d; H[r3 + c] = s3 / d;
        }
        for (; r <= last; r++) {
            const row = r * width + band - r;
            let v = H[row + c];
            for (let k = Math.max(0, r - band); k < c; k++) v -= H[top + k] * H[row + k];
            H[row + c] = v / d;
        }
    }
    return true;
}

/** Solve with that factor; the right side becomes the answer. */
export function solve(H, N, band, g) {
    const width = band + 1;
    for (let r = 0; r < N; r++) {
        const row = r * width + band - r;
        let v = g[r];
        for (let k = Math.max(0, r - band); k < r; k++) v -= H[row + k] * g[k];
        g[r] = v / H[row + r];
    }
    for (let r = N - 1; r >= 0; r--) {
        const row = r * width + band - r, v = g[r] /= H[row + r];
        for (let k = Math.max(0, r - band); k < r; k++) g[k] -= H[row + k] * v;
    }
}
