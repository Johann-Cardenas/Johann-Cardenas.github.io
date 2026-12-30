/* ============================================================
   Stride Lab — two legs, followed through the whole clip.

   fuse.js settles each leg on its own. That is enough while both can
   be seen. Behind a treadmill's post or rail it is not: the model puts
   both names on the leg it can see, swaps them, or bends the hidden
   leg to end where the picture does, and each of those looks fine
   from one leg's point of view.

   Three things are known about a runner that no single frame shows.
   There are two legs, and they are not the same one. A leg goes on
   the way it was going. And a runner repeats: the leg that is behind
   the post now was in the open at this point of some other stride, or
   was a moment before and a moment after.

   So:
     1. every look proposes legs, without their names;
     2. a beam search follows two legs through them together;
     3. the rhythm of the run gives every frame its place in the
        stride, and each leg its own average stride;
     4. the search runs again knowing that stride, which settles the
        names and throws out the legs that were bent to fit;
     5. a foot the pose model lost may still be in plain sight; its colors
        find it (feet.js), and the knee follows from the lengths;
     6. where a leg was not seen at all, it is PREDICTED: the average
        stride, carried on from where the leg was last and will be next.

   A predicted point is never passed off as a seen one. Every one is
   marked in `guessed`, and what is measured from them says so.
   ============================================================ */

import { CANONICAL, VISIBILITY_GATE, median } from '../types.js';
import { learnFeet } from './feet.js';

const K = CANONICAL.length;
const at = Object.fromEntries(CANONICAL.map((n, i) => [n, i]));
/** The points of a leg, from the middle of the hips; the first two carry it. */
const LEG = ['knee', 'ankle', 'heel', 'toe', 'footOuter'];
/** In `guessed`: nothing showed the point; or its foot was placed by its colors, and points the way it does at that moment of the stride. */
export const PREDICTED = 1, TURNED = 2;
const D = 8;                    // coordinates followed: knee, ankle, heel, toe

export const FOLLOW = {
    beam: 240,
    /** Looks this close (in leg lengths) saw the same leg. */
    same: 0.10,
    /** Not seen, per 1/30 s; both legs in one place; a look without support. */
    unseen: 3.2, together: 4, alone: 1.2, unsure: 1.6, hidden: 0.8,
    /** What a leg does beyond carrying on, in leg lengths per (1/30 s)^2. */
    surprise: 0.11,
    /** How far a stride departs from the average one, in leg lengths. */
    vary: 0.075,
    /** Harmonics of the average stride, and how firmly the high ones are held. */
    harmonics: 6, hold: 0.002,
    /** Strides a clip must hold before one says anything about another. */
    minStrides: 4,
    /** A clip where this share of the legs was never seen is not repaired. */
    minSeen: 0.35,
    /** Below this share of changed frames, what fuse.js made is left alone. */
    needed: 0.08
};

/**
 * @param {{xy:Float64Array, vis:Float64Array}[]} looks  as in fuse.js
 * @param {{n:number, t:Float64Array, width:number, height:number}} meta
 * @param {{xy:Float64Array, vis:Float64Array}} fused  what fuse.js made of them: hips and trunk are taken from it
 * @returns {null|{xy, vis, guessed:Uint8Array, stats}}  null where the clip does not hold a rhythm to follow
 */
export function followLegs(looks, clip, fused, opts) {
    return atOnce(following(looks, clip, fused, opts));
}

/** The same, with room for a page to breathe; null when it was canceled. */
export function followLegsInTurns(looks, clip, fused, opts, canceled) {
    return inTurns(following(looks, clip, fused, opts), canceled);
}

function* following(looks, meta, fused, opts = {}) {
    const o = { ...FOLLOW, ...opts }, { n, t, width: W, height: H } = meta;
    if (n < 30) return null;
    const hip = hips(fused, meta);
    if (!hip) return null;

    /* ---- 1. legs without names ---- */
    const raw = Array.from({ length: n }, () => []);
    const upper = [], lower = [];
    for (let f = 0; f < n; f++) looks.forEach((look, l) => {
        for (const s of ['L', 'R']) {
            const p = new Float64Array(D + 2), v = new Float64Array(LEG.length), on = new Float64Array(LEG.length).fill(1);
            let ok = true;
            LEG.forEach((name, j) => {
                const i = f * K + at[name + s], x = look.xy[i * 2] * W - hip.x[f], y = look.xy[i * 2 + 1] * H - hip.y[f];
                if (look.vis[i] > 0 && Number.isFinite(x + y)) { p[2 * j] = x; p[2 * j + 1] = y; v[j] = look.vis[i]; if (Number.isFinite(look.shown?.[i])) on[j] = look.shown[i]; }
                else { p[2 * j] = p[2 * j + 1] = NaN; if (j < 4) ok = false; }
            });
            if (!ok) continue;
            const thigh = Math.hypot(p[0], p[1]), shank = Math.hypot(p[2] - p[0], p[3] - p[1]);
            if (Math.min(v[0], v[1]) >= 0.8 && Math.min(on[1], on[2], on[3]) > 0.5) { upper.push(thigh); lower.push(shank); }
            raw[f].push({ p, v, on, side: s, look: l, conf: 0.4 * v[0] + 0.6 * v[1], thigh, shank });
        }
    });
    if (upper.length < 20) return null;
    const thigh = median(upper), shank = median(lower), leg = thigh + shank;
    /* how much a length really varies on its way round, in a camera that was
       not quite square; a bone shorter than that was bent to fit */
    const about1 = (v, m) => 1.48 * median(v.map(x => Math.abs(Math.log(x / m))));
    const give = Math.min(0.14, Math.max(0.06, 1.5 * Math.max(about1(upper, thigh), about1(lower, shank))));
    const step = median(Array.from({ length: n - 1 }, (_, f) => t[f + 1] - t[f])), unit = Math.min(1.5, step * 30);
    const legs = raw.map(r => cluster(r, { thigh, shank, leg, give }, o));

    /* ---- 2. two legs through all of it ---- */
    const about = repeats(legs, t, leg);
    if (!about) return null;
    let path = yield* search(legs, t, leg, unit, o, null);
    let rhythm = null, seen = null;
    for (let round = 0; round < 3; round++) {
        const tracks = [0, 1].map(k => path.map((c, f) => c[k] >= 0 ? legs[f][c[k]] : null));
        tracks.forEach(halves);
        const beat = findRhythm(tracks, t, leg, about);
        if (!beat || (t[n - 1] - t[0]) * beat.hz < o.minStrides) break;
        rename(tracks, beat, t, leg);
        /* ---- 3. where in the stride, and the average one ---- */
        yield;
        const strides = tracks.map(track => averageStride(track, beat.phase, t, leg, o));
        if (strides.some(s => !s)) break;
        rhythm = { ...beat, strides };
        seen = tracks;
        /* ---- 4. again, knowing it ---- */
        if (round < 2) path = yield* search(legs, t, leg, unit, o, rhythm);
    }
    if (!rhythm) return null;

    /* ---- 5. feet in plain sight ---- */
    const sights = yield* lookForFeet(seen, rhythm, meta, hip, leg, o);

    /* ---- 6. and the rest is predicted ---- */
    const sided = legs.reduce((sum, here, f) => sum + [0, 1].reduce((v, k) => { const c = seen[k][f]; return c ? v + (k ? -1 : 1) * (c.votes.L - c.votes.R) : v; }, 0), 0);
    const names = sided >= 0 ? ['L', 'R'] : ['R', 'L'];
    const xy = Float64Array.from(fused.xy), vis = Float64Array.from(fused.vis), guessed = new Uint8Array(n * K);
    const stats = { hz: rhythm.hz, strides: (t[n - 1] - t[0]) * rhythm.hz, sided: Math.abs(sided), seen: {}, byColor: {}, spread: {} };
    names.forEach((side, k) => {
        const line = carryOn(sights.tracks[k], rhythm, k, t, leg);
        let known = 0, colored = 0;
        for (let f = 0; f < n; f++) {
            const c = sights.tracks[k][f];
            if (c) known++;
            if (c?.byColor) colored++;
            for (let j = 0; j < 4; j++) {
                const i = f * K + at[LEG[j] + side], real = c && c.ok[j];
                xy[i * 2] = (hip.x[f] + line[f][2 * j]) / W; xy[i * 2 + 1] = (hip.y[f] + line[f][2 * j + 1]) / H;
                /* a point the rhythm agrees with is worth more than the model,
                   which saw one picture, thought it was */
                vis[i] = real ? Math.max(0.6, c.v[j]) : VISIBILITY_GATE;
                guessed[i] = !real ? PREDICTED : j > 1 && c.byColor ? TURNED : 0;
            }
        }
        stats.seen[side] = known / n; stats.byColor[side] = colored / n; stats.spread[side] = Array.from(rhythm.strides[k].spread);
    });
    if (Math.max(stats.seen.L, stats.seen.R) < o.minSeen) return null;
    stats.arms = followArms(fused, rhythm.phase, meta, leg, { xy, vis, guessed });
    /* how often following two legs together says something else than settling
       each on its own did: the measure of whether it was needed */
    stats.changed = {};
    for (const side of ['L', 'R']) {
        let other = 0;
        for (let f = 0; f < n; f++) {
            const i = f * K + at['ankle' + side];
            if (!(fused.vis[i] >= VISIBILITY_GATE) || !(Math.hypot((fused.xy[2 * i] - xy[2 * i]) * W, (fused.xy[2 * i + 1] - xy[2 * i + 1]) * H) < 0.2 * leg)) other++;
        }
        stats.changed[side] = other / n;
    }
    return { xy, vis, guessed, stats, ...(o.debug && { debug: { legs, path, rhythm, leg, hip, names, sights } }) };
}

/**
 * A shoe is as long behind a post as beside it. Where heel and toe came out
 * too close together the pose model took the half it saw for all of it, and
 * put the foot in the middle of that half. Such a foot has not been seen: it
 * teaches the average stride nothing, and is found again by its visible end.
 */
function halves(track) {
    const long = c => Math.hypot(c.p[6] - c.p[4], c.p[7] - c.p[5]);
    const flat = c => Math.abs(c.p[7] - c.p[5]) < FLAT * Math.abs(c.p[6] - c.p[4]);
    const all = track.flatMap(c => c && Math.min(c.on[2], c.on[3]) > 0.5 ? [long(c)] : []).sort((a, b) => a - b);
    if (all.length < 20) return;
    const whole = all[Math.floor(0.8 * all.length)];
    for (const c of track) if (c && !c.half && flat(c) && long(c) < HALF * whole) { c.half = true; c.on = Float64Array.from(c.on, (v, j) => j > 1 ? 0 : v); }
}
const HALF = 0.72, FLAT = 0.6;

/**
 * A shoe is a stiff thing: its two ends are always at the same place on it.
 * Learned from the feet that were seen whole and about flat; from then on one
 * end that shows, and the way a foot points at that moment of the stride, put
 * the whole shoe where it is, and two ends do so without anything else.
 */
function learnShoe(track, found, phase, trusted, middle) {
    const TURN = 2 * Math.PI, seen = [], good = [];
    track.forEach((c, f) => {
        /* one cut short still points the way it does, if most of it was seen */
        if (!trusted(c) && !(c?.half && c.on[1] > 0.4 && c.holds > 0.5)) return;
        const x = c.p[6] - c.p[4], y = c.p[7] - c.p[5], l = Math.hypot(x, y), m = middle(c.p), q = found[f];
        good.push({ ph: phase[f], x: x / l, y: y / l, l });
        if (c.half) return;
        if (!q?.front || !q.back || Math.abs(y) > FLAT * Math.abs(x)) return;
        const on = p => [((p.x - m.x) * x + (p.y - m.y) * y) / l, ((p.y - m.y) * x - (p.x - m.x) * y) / l];
        seen.push({ front: on(q.front), back: on(q.back), long: Math.hypot(q.front.x - q.back.x, q.front.y - q.back.y), foot: l, mid: [((c.p[4] + c.p[6]) / 2 - m.x) * x / l + ((c.p[5] + c.p[7]) / 2 - m.y) * y / l, (((c.p[5] + c.p[7]) / 2 - m.y) * x - ((c.p[4] + c.p[6]) / 2 - m.x) * y) / l] });
    });
    if (seen.length < 24) return null;
    /* whole ones only: the longest half of them */
    const size = seen.map(s => s.long).sort((a, b) => a - b)[Math.floor(0.75 * seen.length)], whole = seen.filter(s => Math.abs(s.long - size) < 0.12 * size);
    if (whole.length < 12) return null;
    const mid = pick => [0, 1].map(i => median(whole.map(s => pick(s)[i]))), front = mid(s => s.front), back = mid(s => s.back), centre = mid(s => s.mid), foot = median(whole.map(s => s.foot)), long = good.filter(g => g.l > 0.68 * foot);
    /** Which way it points: a gentle curve through the feet seen before and after. */
    const aim = ph => {
        const near = long.flatMap(g => { let d = (g.ph - ph) % TURN; if (d > Math.PI) d -= TURN; if (d < -Math.PI) d += TURN;
            return Math.abs(d) < 2 ? [{ d, x: g.x, y: g.y, w: Math.exp(-0.5 * (d / 0.7) ** 2) * Math.min(1, Math.max(0.05, (g.l / foot - 0.65) / 0.25)) }] : []; });
        if ([-1, 1].some(side => near.filter(q => Math.sign(q.d) === side && Math.abs(q.d) < Math.PI / 2).length < 4)) return null;
        const fit = key => {
            const good = near.map(() => 1);
            let y = null;
            for (let round = 0; round < 5; round++) {
                const A = new Float64Array(9); y = new Float64Array(3);
                near.forEach((q, i) => { const u = [1, q.d, q.d * q.d], w = q.w * good[i]; for (let a = 0; a < 3; a++) { y[a] += w * u[a] * q[key]; for (let b = 0; b < 3; b++) A[a * 3 + b] += w * u[a] * u[b]; } });
                A[8] += 1e-2;
                solveSmall(A, y, 3);
                near.forEach((q, i) => { good[i] = 1 / (1 + ((q[key] - y[0] - y[1] * q.d - y[2] * q.d * q.d) / 0.08) ** 2); });
            }
            return y[0];
        };
        const x = fit('x'), y = fit('y'), l = Math.hypot(x, y);
        return l > 0.8 ? { x: x / l, y: y / l } : null;
    };
    return {
        size,
        place(q, ph, about, leg) {
            const a = aim(ph);
            if (!a || Math.abs(a.y) > FLAT * Math.abs(a.x)) return null;
            const from = (end, on) => ({ x: end.x - on[0] * a.x + on[1] * a.y, y: end.y - on[0] * a.y - on[1] * a.x });
            const f = q.front && from(q.front, front), b = q.back && from(q.back, back);
            const span = f && b ? Math.hypot(q.front.x - q.back.x, q.front.y - q.back.y) : 0;
            let at = null, tips = 0;
            if (f && b && Math.abs(span - size) < 0.17 * size) { at = { x: (f.x + b.x) / 2, y: (f.y + b.y) / 2 }; tips = 2; }
            else if (span < size) {
                const off = p => (p ? Math.hypot(p.x - about.x, p.y - about.y) : Infinity);
                at = off(f) < off(b) ? f : b; tips = 1;
                if (!(off(at) < 0.3 * leg)) return null;
            }
            if (!at) return null;
            const cx = at.x + centre[0] * a.x - centre[1] * a.y, cy = at.y + centre[0] * a.y + centre[1] * a.x, h = foot / 2;
            return { ...at, ends: tips, foot: [cx - h * a.x, cy - h * a.y, cx + h * a.x, cy + h * a.y] };
        }
    };
}

/**
 * The far arm of a runner seen from the side is behind the body half of the
 * time, at the same half of every stride. What shows of it is kept; the rest
 * follows the average swing of that arm, and where no stride ever showed it,
 * of the near arm half a stride earlier. All relative to its own shoulder.
 */
function followArms(fused, phase, { n, width: W, height: H }, leg, out) {
    const ARM = ['elbow', 'wrist', 'hand'], share = {}, seen = (s, m, f) => fused.vis[f * K + at[m + s]] >= VISIBILITY_GATE;
    const rel = (s, m, f) => { const i = f * K + at[m + s], j = f * K + at['shoulder' + s]; return { x: (fused.xy[2 * i] - fused.xy[2 * j]) * W, y: (fused.xy[2 * i + 1] - fused.xy[2 * j + 1]) * H }; };
    const count = s => ARM.reduce((a, m) => { for (let f = 0; f < n; f++) if (seen(s, m, f)) a++; return a; }, 0) / (3 * n);
    const known = { L: count('L'), R: count('R') }, near = known.L >= known.R ? 'L' : 'R';
    for (const s of ['L', 'R']) {
        const other = s === 'L' ? 'R' : 'L';
        share[s] = known[s];
        if (known[s] > 0.97 || Math.max(known[s], s === near ? 0 : known[other]) < 0.6) continue;
        for (const m of ARM) {
            /* the near arm's swing, half a stride later: rough, but it is the
               right arm. The model likes to give the hidden arm's name to the
               one it can see, and is sure of it */
            const near1 = [];
            for (let f = 0; f < n; f++) if (seen(other, m, f) && seen(other, 'shoulder', f)) near1.push({ ph: phase[f] + Math.PI, ...rel(other, m, f), w: 1 });
            const mirror = s !== near && near1.length >= 24 ? harmonics(near1, 3, 0.02, 0.08 * leg) : null;
            const wrong = f => {
                if (!mirror) return false;
                const i = f * K + at[m + s], j = f * K + at[m + other], own = rel(s, m, f), q = mirror.at(phase[f]);
                return Math.hypot((fused.xy[2 * i] - fused.xy[2 * j]) * W, (fused.xy[2 * i + 1] - fused.xy[2 * j + 1]) * H) < 0.2 * leg && Math.hypot(own.x - q[0], own.y - q[1]) > 0.25 * leg;
            };
            const points = near1.map(q => ({ ...q, w: mirror ? 0.2 : 0 })).filter(q => q.w);
            for (let f = 0; f < n; f++) {
                if (!seen(s, 'shoulder', f)) continue;
                if (wrong(f)) continue;
                const own = rel(s, m, f), v = fused.vis[f * K + at[m + s]];
                /* a point the model only guessed at still counts a little */
                if (Number.isFinite(own.x + own.y) && v > 0) points.push({ ph: phase[f], ...own, w: v >= VISIBILITY_GATE ? 1 : 0.1 * v });
            }
            if (points.length < 24) continue;
            const swing = harmonics(points, 3, 0.02, 0.08 * leg);
            for (let f = 0; f < n; f++) {
                const i = f * K + at[m + s], j = f * K + at['shoulder' + s];
                if ((seen(s, m, f) && !wrong(f)) || !seen(s, 'shoulder', f)) continue;
                const q = swing.at(phase[f]);
                out.xy[2 * i] = fused.xy[2 * j] + q[0] / W; out.xy[2 * i + 1] = fused.xy[2 * j + 1] + q[1] / H;
                out.vis[i] = VISIBILITY_GATE; out.guessed[i] = PREDICTED;
            }
        }
    }
    return share;
}

/**
 * Settle every frame of both legs: the pose model's point where it can be
 * trusted, the foot's colors where they show it better. The average stride is
 * made again from what that brings in, and used to look again.
 */
function* lookForFeet(tracks, rhythm, meta, hip, leg, o) {
    const n = tracks[0].length, w = meta.witness, sx = w ? w.width / meta.width : 0, sy = w ? w.height / meta.height : 0;
    const middle = p => ({ x: (p[2] + p[4] + p[6]) / 3, y: (p[3] + p[5] + p[7]) / 3 });
    const trusted = c => c && c.on[1] > 0.4 && c.on[2] + c.on[3] > 0.8 && c.holds > 0.5 && c.conf >= 0.5;
    let out = tracks.map(track => track.map(c => c && {
        p: Float64Array.from(c.p), v: c.v, conf: c.conf, holds: c.holds, on: c.on,
        ok: [c.on[0] > 0.1 || c.v[0] > 0.7, c.on[1] > 0.3 && c.holds > 0.3, c.on[2] > 0.3 && c.holds > 0.3, c.on[3] > 0.3 && c.holds > 0.3]
    }));
    const clean = k => { out[k] = out[k].map((c, f) => far(c, rhythm.strides[k], rhythm.phase[f], leg) ? null : c); };
    [0, 1].forEach(clean);
    if (!w || !w.steady) return { tracks: out, colors: null };

    const toSmall = (f, m) => ({ x: (hip.x[f] + m.x) * sx, y: (hip.y[f] + m.y) * sy }), small = leg * (sx + sy) / 2;
    const place = (k, f) => toSmall(f, middle(out[k][f]?.tips ? out[k][f].p : trusted(tracks[k][f]) ? tracks[k][f].p : rhythm.strides[k].at(rhythm.phase[f])));
    const sure = [];
    for (let f = 0; f < n; f++) {
        const at = [place(0, f), place(1, f)];
        /* a foot beside the other one teaches nothing */
        if (Math.hypot(at[0].x - at[1].x, at[0].y - at[1].y) < 0.45 * small) continue;
        for (const k of [0, 1]) if (trusted(tracks[k][f])) sure.push({ f, ...at[k] });
    }
    const ahead = Math.sign(median(tracks.flat().filter(trusted).map(c => c.p[6] - c.p[4]))) || 1;
    const colors = yield* learnFeet(w, sure, f => [place(0, f), place(1, f)], small, ahead);
    if (!colors) return { tracks: out, colors: null };

    /* the leg is long enough to put a foot there; one that reaches toward the
       camera looks longer than it is on average */
    const reaches = (x, y, e) => Math.hypot(x + e[2] - middle(e).x, y + e[3] - middle(e).y) < 1.2 * leg;
    let report = null, ends = 0;
    /* the pose model holds on to a knee longer than to a foot; a knee it did
       not see is worked out, and teaches nothing */
    const withKnee = (c, p, e, tips, base = null) => {
        const own = c && c.on[0] > 0.1 && Math.abs(Math.log(Math.hypot(c.p[0], c.p[1]) / Math.hypot(e[0], e[1]))) < 0.2
            && Math.hypot(c.p[0] - e[0], c.p[1] - e[1]) < 0.15 * leg;
        if (own) { p[0] = c.p[0]; p[1] = c.p[1]; }
        else if (!base) { const knee = bend(p, e); p[0] = knee.x; p[1] = knee.y; }
        return { p, v: [own ? c.v[0] : 0, 0.6, 0.6, 0.6], conf: 0.6, on: [own ? c.on[0] : 0, 1, 1, 1], holds: 1, ok: [!!own || !!base, true, true, true], byColor: !base, tips };
    };
    for (let round = 0; round < 3; round++) {
        const found = [[], []];
        for (const k of [0, 1]) for (let f = 0; f < n; f++) {
            if (f % 24 === 23) yield;
            const a = place(k, f), b = toSmall(f, middle(rhythm.strides[k].at(rhythm.phase[f])));
            const other = place(1 - k, f), look = p => colors.find(f, p.x, p.y, other);
            const q = look(a) || (Math.hypot(a.x - b.x, a.y - b.y) > 0.05 * small ? look(b) : null);
            const up = p => p && { x: p.x / sx - hip.x[f], y: p.y / sy - hip.y[f] };
            found[k][f] = q && { ...up(q), mass: q.mass, front: up(q.front), back: up(q.back) };
        }
        report = []; ends = 0;
        for (const k of [0, 1]) {
            /* what the colors' middle has to do with the pose model's foot, and
               how much color a whole foot has, both over the stride */
            const both = [];
            for (let f = 0; f < n; f++) if (trusted(tracks[k][f]) && found[k][f]) { const m = middle(tracks[k][f].p); both.push({ ph: rhythm.phase[f], x: found[k][f].x - m.x, y: found[k][f].y - m.y, w: 1, mass: found[k][f].mass }); }
            if (both.length < 24) { report.push(null); continue; }
            const shift = harmonics(both, 3, 0.02, 0.05 * leg), full = harmonics(both.map(b => ({ ...b, x: b.mass, y: 0 })), 3, 0.02, 0.3 * median(both.map(b => b.mass)));
            /* where the stride never showed a whole foot, the harmonics only
               guess how much there is of one */
            const usual = median(both.map(b => b.mass)), whole1 = ph => Math.max(0.8 * usual, full.at(ph)[0]);
            /* the same for its two ends, from whole feet only */
            const tip = {};
            for (const which of ['front', 'back']) {
                const whole = [];
                for (let f = 0; f < n; f++) { const c = tracks[k][f], q = found[k][f]; if (trusted(c) && q?.[which] && q.mass > 0.75 * whole1(rhythm.phase[f])) { const m = middle(c.p); whole.push({ ph: rhythm.phase[f], x: q[which].x - m.x, y: q[which].y - m.y, w: 1 }); } }
                if (whole.length >= 24) tip[which] = harmonics(whole, 2, 0.03, 0.05 * leg);
            }
            report.push({ miss: shift.spread / leg, front: tip.front?.spread / leg, back: tip.back?.spread / leg, from: both.length });
            if (shift.spread > 0.06 * leg) continue;
            const stride = rhythm.strides[k], shoe = learnShoe(tracks[k], found[k], rhythm.phase, trusted, middle);
            report[k].shoe = shoe && shoe.size / leg;
            out[k] = tracks[k].map((c, f) => {
                const ph = rhythm.phase[f], e = stride.at(ph), q = found[k][f];
                const good = q && q.mass > 0.62 * whole1(ph) && reaches(q.x - shift.at(ph)[0], q.y - shift.at(ph)[1], e);
                const own = out[k][f];
                const pose = own && !own.byColor ? own : null;
                const put = shoe && q && shoe.place(q, ph, middle(e), leg);
                if (put && reaches(put.x, put.y, e) && (put.ends === 2 || !trusted(c))) {
                    const p = Float64Array.from(e), m = middle(e);
                    p[2] += put.x - m.x; p[3] += put.y - m.y;
                    [p[4], p[5], p[6], p[7]] = put.foot;
                    if (put.ends === 2) ends++;
                    /* the pose model says the same: it saw more than the ends */
                    if (trusted(c) && Math.hypot(...[2, 4, 6].map(j => Math.max(Math.abs(c.p[j] - p[j]), Math.abs(c.p[j + 1] - p[j + 1])))) < 0.12 * leg) return pose;
                    return withKnee(c, p, e, put.ends);
                }
                let d = shift.at(ph), foot = q && { x: q.x - d[0], y: q.y - d[1] };
                if (!good) {
                    /* half a foot: one of its ends is a real one, and the other
                       is where the post begins. The real one fits the stride */
                    if (!q) return pose;
                    let best = null;
                    /* both ends, a post across the middle: where they put the
                       foot between them is where it is, whatever the pose
                       model made of the half it looked at */
                    const [a, b] = ['front', 'back'].map(which => q[which] && tip[which] && tip[which].spread < 0.07 * leg
                        ? { x: q[which].x - tip[which].at(ph)[0], y: q[which].y - tip[which].at(ph)[1] } : null);
                    if (a && b && Math.abs(a.x - b.x) < 0.16 * leg && Math.abs(a.y - b.y) < 0.08 * leg && reaches((a.x + b.x) / 2, (a.y + b.y) / 2, e)) {
                        best = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
                        ends++;
                    } else if (trusted(c)) return pose;
                    else
                    for (const which of ['front', 'back']) {
                        if (!q[which] || !tip[which] || tip[which].spread > 0.07 * leg) continue;
                        d = tip[which].at(ph);
                        const m = middle(e), try1 = { x: q[which].x - d[0], y: q[which].y - d[1] };
                        const miss = Math.hypot(try1.x - m.x, try1.y - m.y);
                        if (miss < 0.35 * leg && reaches(try1.x, try1.y, e) && (!best || miss < best.miss)) best = { ...try1, miss };
                    }
                    if (!best) return pose;
                    foot = best;
                }
                const base = good && own && !own.byColor && trusted(c) ? own.p : null;
                const m = middle(base || e), g = base ? 0.5 : 1;
                if (base && Math.hypot(foot.x - m.x, foot.y - m.y) < 0.03 * leg) return own;
                const p = Float64Array.from(base || e), dx = g * (foot.x - m.x), dy = g * (foot.y - m.y);
                for (const j of [2, 4, 6]) { p[j] += dx; p[j + 1] += dy; }
                return withKnee(c, p, e, 0, base);
            });
            clean(k);
        }
        const again = [0, 1].map(k => averageStride(out[k], rhythm.phase, null, leg, o));
        if (again.every(Boolean)) rhythm.strides = again;
    }
    return { tracks: out, colors, report, ends };
}

/**
 * So far from the average stride that it is no stride at all? Where the average
 * itself was only carried across a hole it is not the judge of what is found
 * there.
 */
function far(c, stride, ph, leg) {
    if (!c) return false;
    const e = stride.at(ph), least = 0.2 + 0.22 * Math.max(0, 1 - 2 * stride.support(ph));
    return [0, 2].some(j => Math.hypot(c.p[j] - e[j], c.p[j + 1] - e[j + 1]) > Math.max(least, 5 * stride.spread[j / 2]) * leg);
}

/**
 * The knee for an ankle that is not where the average stride has it: the
 * average knee, moved as little as the two lengths ask for. A leg that reaches
 * farther than both lengths comes toward the camera, and both grow alike.
 */
function bend(p, e) {
    let x = e[0], y = e[1];
    const a = Math.hypot(x, y), b = Math.hypot(e[2] - x, e[3] - y), g = Math.max(1, Math.hypot(p[2], p[3]) / (0.985 * (a + b)));
    for (let round = 0; round < 12; round++) {
        const d1 = Math.hypot(x, y) || 1, k1 = 0.5 * (g * a / d1 - 1);
        const ux = x - p[2], uy = y - p[3], d2 = Math.hypot(ux, uy) || 1, k2 = 0.5 * (g * b / d2 - 1);
        x += k1 * x + k2 * ux; y += k1 * y + k2 * uy;
    }
    return { x, y };
}

/**
 * One leg without holes. In a hole, the average stride plus what this stride
 * had of its own before and after, which fades with the time from either.
 */
function carryOn(track, rhythm, k, t, leg) {
    const n = track.length, stride = rhythm.strides[k], out = Array.from({ length: n }, (_, f) => stride.at(rhythm.phase[f]));
    const own = (f, j) => { const c = track[f]; return c && c.ok[j >> 1] ? c.p[j] : NaN; };
    for (let j = 0; j < D; j++) {
        const d = Float64Array.from({ length: n }, (_, f) => own(f, j) - out[f][j]);
        let before = -1;
        for (let f = 0; f < n; f++) {
            if (Number.isFinite(d[f])) { before = f; out[f][j] += d[f]; continue; }
            let after = f + 1;
            while (after < n && !Number.isFinite(d[after])) after++;
            const part = g => { if (g < 0 || g >= n) return [0, 0]; const w = Math.exp(-Math.abs(t[g] - t[f]) / 0.12); return [w * d[g], w]; };
            const [x, u] = part(before), [y, v] = part(after);
            /* two witnesses are averaged, one alone fades out */
            out[f][j] += (x + y) / Math.max(1, u + v);
        }
    }
    return out;
}

/** Middle of the hips, px, without holes; null if it was hardly ever seen. */
function hips(fused, { n, width: W, height: H }) {
    const x = new Float64Array(n).fill(NaN), y = new Float64Array(n).fill(NaN);
    let seen = 0;
    for (let f = 0; f < n; f++) {
        const l = f * K + at.hipL, r = f * K + at.hipR;
        if (!(fused.vis[l] >= VISIBILITY_GATE) || !(fused.vis[r] >= VISIBILITY_GATE)) continue;
        x[f] = (fused.xy[l * 2] + fused.xy[r * 2]) / 2 * W; y[f] = (fused.xy[l * 2 + 1] + fused.xy[r * 2 + 1]) / 2 * H;
        seen++;
    }
    if (seen < 0.6 * n) return null;
    for (const v of [x, y]) bridge(v);
    return { x, y };
}

function bridge(v) {
    let last = -1;
    for (let f = 0; f < v.length; f++) {
        if (!Number.isFinite(v[f])) continue;
        for (let k = last + 1; k < f; k++) v[k] = last < 0 ? v[f] : v[last] + (v[f] - v[last]) * (k - last) / (f - last);
        last = f;
    }
    for (let k = last + 1; k < v.length; k++) v[k] = v[last];
}

const gap = (a, b) => Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(a[2] - b[2], a[3] - b[3]));

/** Looks at one frame that show the same leg become one leg. */
function cluster(raw, size, o) {
    const looksHere = new Set(raw.map(r => r.look)).size, out = [];
    for (const r of raw.slice().sort((a, b) => b.conf - a.conf)) {
        const home = out.find(c => gap(c.members[0].p, r.p) < o.same * size.leg);
        if (home) home.members.push(r); else out.push({ members: [r] });
    }
    return out.map(c => {
        const p = new Float64Array(D + 2), v = new Float64Array(LEG.length), on = new Float64Array(LEG.length), votes = { L: 0, R: 0 };
        for (let j = 0; j < LEG.length; j++) {
            let x = 0, y = 0, w = 0, best = 0;
            for (const m of c.members) if (m.v[j] > 0) {
                const g = (0.05 + m.v[j]) * (0.1 + m.on[j]); x += g * m.p[2 * j]; y += g * m.p[2 * j + 1]; w += g; on[j] += g * m.on[j]; best = Math.max(best, m.v[j]);
            }
            p[2 * j] = w ? x / w : NaN; p[2 * j + 1] = w ? y / w : NaN; v[j] = best; on[j] = w ? on[j] / w : 0;
        }
        /* an ankle right beside a hidden shoe was put there to end the leg */
        on[1] = Math.min(on[1], 0.25 + Math.max(on[2], on[3]));
        for (const m of c.members) votes[m.side] += m.conf;
        const conf = 0.4 * v[0] + 0.6 * v[1], support = new Set(c.members.map(m => m.look)).size / looksHere;
        const off = (len, full) => Math.max(0, Math.abs(Math.log(Math.max(1e-3, len / full))) - size.give) / size.give;
        const thighOff = off(Math.hypot(p[0], p[1]), size.thigh), shankOff = off(Math.hypot(p[2] - p[0], p[3] - p[1]), size.shank);
        const odd = Math.min(4, 0.35 * thighOff ** 2) + Math.min(4, 0.35 * shankOff ** 2);
        /* a shin of the wrong length has its foot in the wrong place */
        const holds = Math.exp(-2 * shankOff ** 2);
        return { p, v, on, holds, conf, support, votes, odd, cost: o.unsure * (1 - conf) + o.alone * (1 - support) + o.hidden * (1 - on[1]) + odd };
    });
}

/**
 * Follow two legs at once. A state remembers, for each leg, its last two
 * sightings; what is charged is the departure from carrying on (and, once
 * known, from the average stride), so the legs may cross without trading
 * places. Kept: the cheapest `beam` states that differ in what they remember.
 */
function* search(legs, t, leg, unit, o, rhythm) {
    const n = legs.length, none = { f: -1, i: -1, back: null };
    let states = [{ cost: 0, a: none, b: none, prev: null, pick: [-1, -1] }];
    const expect = rhythm && rhythm.strides.map(s => Array.from({ length: n }, (_, f) => s.at(rhythm.phase[f])));
    const arrive = (last, f, i, k) => {
        const p = legs[f][i].p;
        let c = legs[f][i].cost * unit;
        if (last.f >= 0) {
            const q = legs[last.f][last.i].p, dt = t[f] - t[last.f];
            if (dt > 0.35) c += rhythm ? 0 : 1;
            else {
                const m = dt * 30, before = last.back;
                let worst = 0;
                for (const j of [0, 2]) {
                    let x = q[j], y = q[j + 1];
                    let sigma = 0.16 * m;
                    if (before) {
                        const r = legs[before.f][before.i].p, h = dt / (t[last.f] - t[before.f]), g = Math.min(h, 3);
                        x += g * (q[j] - r[j]); y += g * (q[j + 1] - r[j + 1]);
                        sigma = o.surprise * m * (1 + m) / 2 + 0.03 * (1 + g);
                    }
                    if (rhythm) {
                        /* carry on along the average stride instead */
                        const e1 = expect[k][f], e0 = expect[k][last.f];
                        x = q[j] + e1[j] - e0[j]; y = q[j + 1] + e1[j + 1] - e0[j + 1];
                        sigma = 0.05 + 0.03 * Math.min(m, 4);
                    }
                    worst = Math.max(worst, Math.hypot(p[j] - x, p[j + 1] - y) / (sigma * leg));
                }
                c += Math.min(9, 0.5 * worst * worst);
            }
        } else c += 0.5;
        if (rhythm) {
            const e = expect[k][f], s = rhythm.strides[k].spread;
            for (const j of [0, 2]) {
                const d = Math.hypot(p[j] - e[j], p[j + 1] - e[j + 1]) / (Math.max(o.vary, 1.5 * s[j / 2]) * leg);
                c += Math.min(5, 0.5 * d * d);
            }
        }
        return c;
    };
    for (let f = 0; f < n; f++) {
        if (f % 12 === 11) yield;
        const here = legs[f], next = [], memo = [new Map(), new Map()];
        const cost = (last, i, k) => {
            let row = memo[k].get(last);
            if (!row) memo[k].set(last, row = new Float64Array(here.length).fill(-1));
            return row[i] >= 0 ? row[i] : (row[i] = arrive(last, f, i, k));
        };
        const node = [new Map(), new Map()];
        const make = (last, i, k) => {
            const key = last;
            let row = node[k].get(key);
            if (!row) node[k].set(key, row = []);
            return row[i] || (row[i] = { f, i, back: last.f >= 0 && t[f] - t[last.f] <= 0.2 ? { f: last.f, i: last.i } : null });
        };
        for (const s of states) for (let i = -1; i < here.length; i++) {
            const ca = i < 0 ? o.unseen * unit : cost(s.a, i, 0);
            for (let j = -1; j < here.length; j++) {
                let c = s.cost + ca + (j < 0 ? o.unseen * unit : cost(s.b, j, 1));
                if (i >= 0 && j >= 0) {
                    if (i === j) continue;
                    const d = gap(here[i].p, here[j].p) / leg;
                    if (d < 0.2) c += o.together * unit * (1 - d / 0.2);
                }
                next.push({ cost: c, s, i, j });
            }
        }
        next.sort((x, y) => x.cost - y.cost);
        const kept = [], keys = new Set(), limit = next[0].cost + 25;
        for (const q of next) {
            if (kept.length >= o.beam || q.cost > limit) break;
            const a = q.i < 0 ? q.s.a : make(q.s.a, q.i, 0), b = q.j < 0 ? q.s.b : make(q.s.b, q.j, 1);
            const id = e => e.f + ':' + e.i + ':' + (e.back ? e.back.f + ':' + e.back.i : '');
            const key = id(a) + '|' + id(b);
            if (keys.has(key)) continue;
            keys.add(key);
            kept.push({ cost: q.cost, a, b, prev: q.s, pick: [q.i, q.j] });
        }
        states = kept;
    }
    const path = new Array(n);
    for (let s = states[0], f = n - 1; f >= 0; f--) { path[f] = s.pick; s = s.prev; }
    path.cost = states[0].cost;
    return path;
}

/**
 * How often the run repeats, strides per second, before anybody has said which
 * leg is which: the delay after which the surest leg of a frame is found again
 * in the same place.
 */
export function repeats(legs, t, leg) {
    const n = legs.length, step = (t[n - 1] - t[0]) / (n - 1), lead = legs.map(l => l.reduce((a, b) => (a && a.cost <= b.cost ? a : b), null));
    let best = null;
    const all = [];
    for (let T = 0.48; T <= 1.02; T += 0.005) {
        const d = [], m = T / step, g = Math.floor(m), u = m - g;
        for (let f = 0; f + g + 1 < n; f++) {
            if (!lead[f] || !legs[f + g].length || !legs[f + g + 1].length) continue;
            const near = k => Math.min(...legs[k].map(c => gap(c.p, lead[f].p) + 0.03 * leg * c.cost));
            d.push((1 - u) * near(f + g) + u * near(f + g + 1));
        }
        if (d.length < 12) continue;
        const v = median(d) / leg;
        all.push({ v, T });
        if (!best || v < best.v) best = { v, T };
    }
    if (!best || !(best.v < 0.75 * median(all.map(q => q.v)))) return null;
    /* two legs that look alike repeat after three steps as well as after two:
       of delays that are as good, the shortest */
    const good = 1.3 * best.v + 0.005, first = all.findIndex((q, k) => q.v <= good && !(all[k + 1]?.v < q.v));
    return 1 / all[first].T;
}

/**
 * The stride frequency, and the place in the stride of every frame.
 *
 * Read from how far each ankle is from the middle of its swing, whichever side
 * it is on: squared, both legs say the same thing twice a stride. A pair of
 * legs that changed names behind a post cannot add or lose a step this way,
 * and one leg in sight is enough. The pace is one smooth line through the
 * whole clip, so a second that shows nothing is bridged from both ends.
 *
 * `about`: strides per second, roughly, or the lowest and highest to look at.
 */
export function findRhythm(tracks, t, leg, about = 1.6) {
    const [low, high] = Array.isArray(about) ? about : [0.86 * about, 1.14 * about];
    const n = t.length, turn = 2 * Math.PI, all = tracks.flatMap(track => track.flatMap((c, f) => c ? [{ t: t[f], x: c.p[2] / leg, w: 0.2 + c.conf }] : []));
    if (tracks.some(track => track.filter(Boolean).length < 12)) return null;
    const xs = all.map(q => q.x).sort((a, b) => a - b), middle = (xs[Math.floor(0.05 * xs.length)] + xs[Math.floor(0.95 * xs.length)]) / 2;
    const pts = all.map(q => ({ t: q.t, x: (q.x - middle) ** 2, w: q.w }));

    /* ---- the pace ---- */
    const KNOT = 0.4, STEP = 0.02, knots = Math.max(2, Math.ceil((t[n - 1] - t[0]) / KNOT) + 1), rates = [];
    for (let hz = low; hz <= high + 1e-9; hz += STEP) rates.push(hz);
    const when = k => t[0] + (t[n - 1] - t[0]) * k / (knots - 1);
    let cost = null;
    const from = [];
    for (let k = 0; k < knots; k++) {
        const power = rates.map(hz => { const a = wave(pts, 2 * hz, when(k), 1 / hz); return Math.hypot(a.c, a.s); });
        const here = rates.map((_, i) => -power[i]), back = new Int32Array(rates.length);
        if (cost) for (let i = 0; i < rates.length; i++) {
            let best = Infinity;
            for (let j = 0; j < rates.length; j++) { const c = cost[j] + CHANGE * ((rates[i] - rates[j]) / (rates[j] * KNOT)) ** 2; if (c < best) { best = c; back[i] = j; } }
            here[i] += best;
        }
        from.push(back); cost = here;
    }
    let i = cost.indexOf(Math.min(...cost));
    const pace = new Float64Array(knots);
    for (let k = knots - 1; k >= 0; k--) { pace[k] = rates[i]; i = from[k][i]; }

    /* ---- the place in the stride: that pace, set right by the frames around ---- */
    const phase = new Float64Array(n);
    for (let f = 1; f < n; f++) {
        const u = ((t[f] + t[f - 1]) / 2 - t[0]) / (t[n - 1] - t[0]) * (knots - 1), k = Math.min(knots - 2, Math.floor(u));
        phase[f] = phase[f - 1] + turn * (pace[k] + (pace[k + 1] - pace[k]) * (u - k)) * (t[f] - t[f - 1]);
    }
    const spots = tracks.flatMap(track => track.flatMap((c, f) => c ? [{ f, t: t[f], x: (c.p[2] / leg - middle) ** 2, w: 0.2 + c.conf }] : []));
    let power = 0;
    for (const wide of [2, 0.7]) {
        const off = new Float64Array(n);
        power = 0;
        for (let f = 0; f < n; f++) {
            const a = swing(spots, phase, t[f], wide / pace[Math.round((knots - 1) * f / (n - 1))]);
            off[f] = Math.atan2(a.s, a.c); power += Math.hypot(a.c, a.s) / n;
            if (f) off[f] -= turn * Math.round((off[f] - off[f - 1]) / turn);
        }
        for (let f = 0; f < n; f++) phase[f] -= off[f] / 2;
    }
    if (!(power > 0.02)) return null;
    /* A runner changes pace slowly. Where it still jumps there is no rhythm. */
    const mean = (phase[n - 1] - phase[0]) / turn / (t[n - 1] - t[0]);
    for (let f = 0, g = 0; f < n; f++) {
        while (g < n && t[g] - t[f] < 1 / mean) g++;
        if (g < n && !(Math.abs((phase[g] - phase[f]) / turn / (t[g] - t[f]) / mean - 1) < SLIP)) return null;
    }
    return { hz: mean, power, phase };
}

/** What a change of pace costs, for all of it within a second. */
const CHANGE = 0.5;
/** Most a runner's rhythm changes within a clip, share; more is a slip. */
const SLIP = 0.15;

/** The part of the points that goes round twice in a turn of `phase`, near `centre`. */
function swing(spots, phase, centre, width) {
    const A = new Float64Array(9), y = new Float64Array(3);
    for (const q of spots) {
        const g = q.w * Math.exp(-0.5 * ((q.t - centre) / width) ** 2);
        if (g < 1e-4) continue;
        const u = [Math.cos(2 * phase[q.f]), Math.sin(2 * phase[q.f]), 1];
        for (let i = 0; i < 3; i++) { y[i] += g * u[i] * q.x; for (let j = 0; j < 3; j++) A[i * 3 + j] += g * u[i] * u[j]; }
    }
    for (let i = 0; i < 3; i++) A[i * 4] += 1e-3;
    solveSmall(A, y, 3);
    return { c: y[0], s: y[1] };
}

/**
 * The first leg is the one in front at the start of every stride. Where the
 * two went on with each other's names, they are given back.
 */
function rename(tracks, rhythm, t, leg) {
    const n = t.length, odd = new Float64Array(n);
    tracks.forEach((track, k) => track.forEach((c, f) => { if (c) { const u = Math.cos(rhythm.phase[f]); odd[f] += (k ? -1 : 1) * c.p[2] / leg * u * (0.2 + c.conf); } }));
    const width = 0.5 / rhythm.hz;
    let turned = 0;
    const flip = Array.from({ length: n }, (_, f) => { let v = 0; for (let g = 0; g < n; g++) { const d = (t[g] - t[f]) / width; if (Math.abs(d) < 3) v += Math.exp(-0.5 * d * d) * odd[g]; } if (v < 0) turned++; return v < 0; });
    if (turned > n / 2) { flip.forEach((v, f) => { flip[f] = !v; }); for (let f = 0; f < n; f++) rhythm.phase[f] += Math.PI; }
    for (let f = 0; f < n; f++) if (flip[f]) [tracks[0][f], tracks[1][f]] = [tracks[1][f], tracks[0][f]];
}

/** Least squares c cos + s sin + offset, near `centre`. */
function wave(p, hz, centre, width) {
    const A = new Float64Array(9), y = new Float64Array(3);
    for (const q of p) {
        const z = (q.t - centre) / width;
        if (z > 4 || z < -4) continue;
        const g = q.w * Math.exp(-0.5 * z * z), a = 2 * Math.PI * hz * q.t, c = Math.cos(a), s = Math.sin(a);
        A[0] += g * c * c; A[1] += g * c * s; A[2] += g * c; A[4] += g * s * s; A[5] += g * s; A[8] += g;
        y[0] += g * c * q.x; y[1] += g * s * q.x; y[2] += g * q.x;
    }
    A[3] = A[1]; A[6] = A[2]; A[7] = A[5];
    for (let i = 0; i < 3; i++) A[i * 4] += 1e-3;
    solveSmall(A, y, 3);
    return { c: y[0], s: y[1] };
}

/** Gaussian elimination in place; y becomes the answer. */
function solveSmall(A, y, m) {
    for (let c = 0; c < m; c++) {
        let p = c;
        for (let r = c + 1; r < m; r++) if (Math.abs(A[r * m + c]) > Math.abs(A[p * m + c])) p = r;
        if (p !== c) { for (let k = 0; k < m; k++) [A[c * m + k], A[p * m + k]] = [A[p * m + k], A[c * m + k]]; [y[c], y[p]] = [y[p], y[c]]; }
        const d = A[c * m + c] || 1e-12;
        for (let r = c + 1; r < m; r++) {
            const g = A[r * m + c] / d;
            if (!g) continue;
            for (let k = c; k < m; k++) A[r * m + k] -= g * A[c * m + k];
            y[r] -= g * y[c];
        }
    }
    for (let c = m - 1; c >= 0; c--) {
        for (let k = c + 1; k < m; k++) y[c] -= A[c * m + k] * y[k];
        y[c] /= A[c * m + c] || 1e-12;
    }
}

/**
 * One leg's average stride: every coordinate as a few harmonics of the place
 * in the stride, fitted so that single mistakes do not count. High harmonics
 * are held back, which is what carries it smoothly over a part of the stride
 * that was never seen.
 */
export function averageStride(track, phase, t, leg, o = FOLLOW) {
    const M = 2 * o.harmonics + 1, P = D / 2, seen = [];
    /* a point that shows the scene and not the runner says nothing. Dark
       clothes before a dark machine hardly differ from it, so a knee only
       counts less */
    track.forEach((c, f) => { if (c) seen.push({ f, p: c.p, w: Array.from({ length: P }, (_, j) => (0.1 + c.v[j]) * (j ? (c.on[j] > 0.3 && c.holds > 0.3 ? c.on[j] * c.holds : 0) : c.v[0] ? 0.4 + 0.6 * c.on[j] : 0)) }); });
    if (seen.length < 2 * M) return null;
    const basis = ph => { const u = new Float64Array(M); u[0] = 1; for (let h = 1; h <= o.harmonics; h++) { u[2 * h - 1] = Math.cos(h * ph); u[2 * h] = Math.sin(h * ph); } return u; };
    const rows = seen.map(s => basis(phase[s.f])), coef = Array.from({ length: D }, () => new Float64Array(M));
    const good = Array.from({ length: P }, () => new Float64Array(seen.length).fill(1)), spread = new Float64Array(P);
    for (let round = 0; round < 8; round++) {
        for (let j = 0; j < P; j++) {
            const A = new Float64Array(M * M), y = [new Float64Array(M), new Float64Array(M)];
            let total = 0;
            seen.forEach((s, i) => {
                const u = rows[i], g = s.w[j] * good[j][i];
                if (!g) return;
                total += g;
                for (let a = 0; a < M; a++) { for (let b = 0; b < M; b++) A[a * M + b] += g * u[a] * u[b]; y[0][a] += g * u[a] * s.p[2 * j]; y[1][a] += g * u[a] * s.p[2 * j + 1]; }
            });
            for (let a = 1; a < M; a++) { const h = (a + 1) >> 1; A[a * M + a] += o.hold * total * (h / 3) ** 4; }
            for (let c = 0; c < 2; c++) { solveSmall(Float64Array.from(A), y[c], M); coef[2 * j + c].set(y[c]); }
        }
        const miss = seen.map((s, i) => Array.from({ length: P }, (_, j) => {
            let x = 0, z = 0;
            for (let a = 0; a < M; a++) { x += coef[2 * j][a] * rows[i][a]; z += coef[2 * j + 1][a] * rows[i][a]; }
            return Math.hypot(s.p[2 * j] - x, s.p[2 * j + 1] - z) / leg;
        }));
        for (let j = 0; j < P; j++) {
            const all = miss.flatMap((m, i) => seen[i].w[j] > 0.2 ? [m[j]] : []);
            spread[j] = all.length ? median(all) / 1.18 : NaN;
            const far = Math.max(0.03, 1.5 * spread[j]);
            miss.forEach((m, i) => { good[j][i] = 1 / (1 + (Math.max(m[0], m[j]) / far) ** 2) ** 1.5; });
        }
    }
    /* how well the ankle was seen here, against an even share of the stride */
    const BIN = 24, bins = new Float64Array(BIN), wrap = ph => { const u = ph / (2 * Math.PI); return (u - Math.floor(u)) * BIN; };
    let held = 0;
    seen.forEach((s, i) => { const g = Math.min(1, s.w[1]) * good[1][i]; bins[Math.floor(wrap(phase[s.f])) % BIN] += g; held += g; });
    return {
        coef, spread, seen: seen.length,
        support(ph) { const b = Math.floor(wrap(ph)); return Math.min(1, (bins[b % BIN] + bins[(b + 1) % BIN] + bins[(b + BIN - 1) % BIN]) / 3 / Math.max(1e-9, held / BIN)); },
        at(ph) { const u = basis(ph), out = new Float64Array(D); for (let d = 0; d < D; d++) for (let a = 0; a < M; a++) out[d] += coef[d][a] * u[a]; return out; }
    };
}

/** A pair of numbers over the stride as a few harmonics, single mistakes left out. */
export function harmonics(points, H, hold, far) {
    const M = 2 * H + 1, basis = ph => { const u = new Float64Array(M); u[0] = 1; for (let h = 1; h <= H; h++) { u[2 * h - 1] = Math.cos(h * ph); u[2 * h] = Math.sin(h * ph); } return u; };
    const rows = points.map(p => basis(p.ph)), good = new Float64Array(points.length).fill(1);
    let c = null, spread = NaN;
    const value = (u, y) => { let s = 0; for (let a = 0; a < M; a++) s += u[a] * y[a]; return s; };
    for (let round = 0; round < 8; round++) {
        const A = new Float64Array(M * M), y = [new Float64Array(M), new Float64Array(M)];
        let total = 0;
        points.forEach((p, i) => {
            const g = p.w * good[i], u = rows[i];
            total += g;
            for (let a = 0; a < M; a++) { for (let b = 0; b < M; b++) A[a * M + b] += g * u[a] * u[b]; y[0][a] += g * u[a] * p.x; y[1][a] += g * u[a] * p.y; }
        });
        for (let a = 1; a < M; a++) A[a * M + a] += hold * total * ((a + 1) >> 1) ** 2;
        y.forEach(v => solveSmall(Float64Array.from(A), v, M));
        c = y;
        const miss = points.map((p, i) => Math.hypot(p.x - value(rows[i], c[0]), p.y - value(rows[i], c[1])));
        spread = median(miss) / 1.18;
        miss.forEach((m, i) => { good[i] = 1 / (1 + (m / Math.max(far, 1.5 * spread)) ** 2) ** 1.5; });
    }
    return { spread, at: ph => { const u = basis(ph); return [value(u, c[0]), value(u, c[1])]; } };
}

/* ---- long work in short turns ---- */
function atOnce(steps) {
    let turn = steps.next();
    while (!turn.done) turn = steps.next();
    return turn.value;
}

async function inTurns(steps, canceled) {
    let since = performance.now();
    for (let turn = steps.next(); ; turn = steps.next()) {
        if (turn.done) return turn.value;
        if (performance.now() - since < 24) continue;
        /* a message, not a timer: timers of a page in the background are held back */
        await new Promise(go => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); go(); }; c.port2.postMessage(0); });
        if (canceled?.()) return null;
        since = performance.now();
    }
}
