/* ============================================================
   Stride Lab — what this runner's feet look like.

   Dark tights in front of a dark machine leave the pose model nothing
   to hold a leg by, and it lets go of the foot as well, although the
   shoe is the brightest thing in the picture. In the frames where a
   foot was placed without doubt, the picture shows its colors. Those
   colors, moving, near where the foot should be, are the foot.

   Learned from the clip, for the clip, and thrown away with it. It
   answers only for a color that sets the feet apart from the rest of
   the runner and from the room; black shoes on a black belt give no
   answer, and the caller goes on without one.
   ============================================================ */

const BITS = 4, SIDE = 1 << BITS, BINS = SIDE ** 3;
const WIDE = 0.46;
const bin = (r, g, b) => ((r >> (8 - BITS)) << (2 * BITS)) | ((g >> (8 - BITS)) << BITS) | (b >> (8 - BITS));

/**
 * @param {ReturnType<import('./witness.js').createWitness>} witness
 * @param {{f:number, x:number, y:number}[]} sure  feet placed without doubt, px of the small frames
 * @param {(f:number) => {x:number, y:number}[]} where  every foot of a frame, sure or not
 * @param {number} leg  leg length, same px
 * @param {number} ahead  1 where the runner goes to the right of the picture, -1 to the left
 * @returns {null|{find:Function}}
 */
export function* learnFeet(witness, sure, where, leg, ahead) {
    const { width: w, height: h } = witness, near = 0.13 * leg;
    if (sure.length < 24 || !witness.steady || !(leg > 12)) return null;
    const foot = new Float64Array(BINS), rest = new Float64Array(BINS);
    const step = Math.max(1, Math.floor(sure.length / 160));
    for (let i = 0; i < sure.length; i += step) {
        yield;
        const { f, x, y } = sure[i], fr = witness.frame(f);
        if (!fr) continue;
        const feet = where(f), x0 = Math.max(0, Math.floor(x - 1.4 * leg)), x1 = Math.min(w - 1, Math.ceil(x + 1.4 * leg));
        const y0 = Math.max(0, Math.floor(y - 1.5 * leg)), y1 = Math.min(h - 1, Math.ceil(y + 0.6 * leg));
        for (let v = y0; v <= y1; v++) for (let u = x0; u <= x1; u++) {
            const j = (v * w + u) * 3, c = bin(fr.rgb[j], fr.rgb[j + 1], fr.rgb[j + 2]), moved = changed(fr, j) > fr.limit;
            const d = Math.min(...feet.map(q => Math.hypot(u - q.x, v - q.y)));
            if (Math.hypot(u - x, v - y) < near) { if (moved) foot[c]++; }
            else if (d > 2.6 * near) rest[c] += moved ? 1 : 0.15;
        }
    }
    const P = soften(foot), Q = soften(rest);
    const like = new Float32Array(BINS);
    for (let c = 0; c < BINS; c++) {
        const odds = P[c] / (Q[c] + 2e-5);
        like[c] = P[c] < 1e-5 ? 0 : Math.max(0, Math.min(1, (Math.log(odds) - 0.7) / 1.6));
    }
    const sigma = 0.13 * leg;

    /**
     * The foot's colors around (x, y): their middle and how much there is of
     * them. `other` is where the other foot is; what lies nearer to it is not
     * counted.
     */
    const find = (f, x, y, other) => {
        const fr = witness.frame(f);
        if (!fr) return null;
        let cx = x, cy = y, mass = 0;
        for (let round = 0; round < 12; round++) {
            const wide = round < 4 ? 1.7 * sigma : sigma, R = 2.4 * wide;
            let sx = 0, sy = 0, sw = 0;
            for (let v = Math.max(0, Math.floor(cy - R)); v <= Math.min(h - 1, cy + R); v++) for (let u = Math.max(0, Math.floor(cx - R)); u <= Math.min(w - 1, cx + R); u++) {
                const j = (v * w + u) * 3, l = like[bin(fr.rgb[j], fr.rgb[j + 1], fr.rgb[j + 2])];
                if (!l || changed(fr, j) <= fr.limit) continue;
                if (other && Math.hypot(u - other.x, v - other.y) < Math.hypot(u - cx, v - cy)) continue;
                const g = l * Math.exp(-0.5 * ((u - cx) ** 2 + (v - cy) ** 2) / wide ** 2);
                sx += g * u; sy += g * v; sw += g;
            }
            if (!(sw > 0.5)) return null;
            const mx = sx / sw, my = sy / sw, moved = Math.hypot(mx - cx, my - cy);
            cx = mx; cy = my; mass = sw;
            if (Math.hypot(cx - x, cy - y) > 0.45 * leg) return null;
            if (round > 4 && moved < 0.05) break;
        }
        /* the middle of what shows sits at one end of a shoe that is half
           hidden: slide along until both ends are inside */
        let tip = ends(fr, cx, cy, other), at = cx;
        for (let round = 0; round < 4 && tip.front && tip.back; round++) {
            const next = (tip.front.x + tip.back.x) / 2;
            if (Math.abs(next - at) < 0.02 * leg) break;
            const more = ends(fr, next, cy, other);
            if (!more.front || !more.back || more.total < tip.total) break;
            tip = more; at = next;
        }
        return { x: cx, y: cy, mass, ...tip };
    };

    /**
     * The two ends of the foot's colors: where they stop in front and behind,
     * and how high they are there. With a post across the middle of a shoe,
     * its toe is still a toe.
     */
    const ends = (fr, cx, cy, other) => {
        /* a shoe is a third of a leg long, and the middle of what shows of
           it may be at either end */
        const R = WIDE * leg, n = 2 * Math.ceil(R) + 1, at0 = Math.floor(cx - R), sum = new Float64Array(n), high = new Float64Array(n);
        let total = 0;
        for (let v = Math.max(0, Math.floor(cy - 0.29 * leg)); v <= Math.min(h - 1, cy + 0.29 * leg); v++) for (let i = 0; i < n; i++) {
            const u = at0 + i;
            if (u < 0 || u >= w) continue;
            const j = (v * w + u) * 3, l = like[bin(fr.rgb[j], fr.rgb[j + 1], fr.rgb[j + 2])];
            if (l < 0.3 || changed(fr, j) <= fr.limit) continue;
            if (other && Math.hypot(u - other.x, v - other.y) < Math.hypot(u - cx, v - cy)) continue;
            sum[i] += l; high[i] += l * v; total += l;
        }
        const end = dir => {
            /* a few stray pixels are not an end */
            const least = 0.012 * leg * leg * 0.3, deep = Math.max(2, Math.round(0.1 * leg));
            let got = 0, i = dir > 0 ? n - 1 : 0;
            for (; i >= 0 && i < n; i -= dir) { got += sum[i]; if (got >= least) break; }
            if (!(got >= least)) return null;
            let m = 0, y = 0;
            for (let k = 0; k < deep; k++) { const q = i - dir * k; if (q < 0 || q >= n) break; m += sum[q]; y += high[q]; }
            return m ? { x: at0 + i, y: y / m } : null;
        };
        return { front: end(ahead), back: end(-ahead), total };
    };
    return { find, like };
}

const changed = (fr, j) => Math.max(Math.abs(fr.rgb[j] - fr.scene[j]), Math.abs(fr.rgb[j + 1] - fr.scene[j + 1]), Math.abs(fr.rgb[j + 2] - fr.scene[j + 2]));

/** Share of each color, spread a little to its neighbors. */
function soften(count) {
    let total = 0;
    for (const c of count) total += c;
    const out = new Float64Array(BINS);
    if (!total) return out;
    for (let r = 0; r < SIDE; r++) for (let g = 0; g < SIDE; g++) for (let b = 0; b < SIDE; b++) {
        const c = count[(r << (2 * BITS)) | (g << BITS) | b];
        if (!c) continue;
        for (let dr = -1; dr <= 1; dr++) for (let dg = -1; dg <= 1; dg++) for (let db = -1; db <= 1; db++) {
            const R = r + dr, G = g + dg, B = b + db;
            if (R < 0 || G < 0 || B < 0 || R >= SIDE || G >= SIDE || B >= SIDE) continue;
            out[(R << (2 * BITS)) | (G << BITS) | B] += c / total * 0.5 ** (Math.abs(dr) + Math.abs(dg) + Math.abs(db)) / 8;
        }
    }
    return out;
}
