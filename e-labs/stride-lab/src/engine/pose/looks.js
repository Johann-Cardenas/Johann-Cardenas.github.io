/* ============================================================
   Stride Lab — where to look, and how often.

   The pose model works on a small square picture. Handed the whole
   frame it first has to find a person in 224 pixels: a runner who
   fills a third of a 1080p frame is lost in nine frames out of ten,
   and one who is found is placed from a handful of pixels.

   So the runner is searched for, then followed with a crop taken
   from the full-resolution frame. Every frame gets a second look in
   the mirror (the model's errors there are different ones; without a
   GPU, only the frames that look doubtful), and a
   frame where the two disagree about the legs gets two more: a
   wider crop and a tilted one. pose/fuse.js decides between them.

   No browser code here. `see(view)` does the drawing and inference.
   ============================================================ */

import { MIRROR_PAIRS, legIndices } from './skeleton.js';

/** The whole frame, as filmed. */
export const FULL = Object.freeze({ full: true });

const CROP_PAD = 1.3;          // crop side over the runner's height
const FOLLOW_S = 0.5;          // how long a lost runner is looked for where last seen
const SCAN_S = [0.25, 1];      // how often to search the frame: coarse, fine
const SMALL_PX = 420;          // below this many pixels tall, place the runner from a crop of the original
const TINY_PX = 280;           // the same when looks are dear: the model sees 256
const DISAGREE = 0.12;         // of leg length, as in fuse.js

/**
 * @param {Object} o
 * @param {(view:Object) => Promise<{xy:Float32Array, vis:Float32Array}[]>} o.see
 *        poses in one view, in that view's own normalized coordinates
 * @param {string} o.backendId
 * @param {number} o.width   the upright frame, original pixels
 * @param {number} o.height
 * @param {number} [o.fullScale]  pixels of the full view per original pixel
 * @param {'always'|'doubt'} [o.mirror]  the mirrored look on every frame, or
 *        only where the first one puts the legs together or somewhere new
 * @param {number} [o.extra]      further looks when the first two disagree
 */
export function createLooker(o) {
    const { see, width: W, height: H, backendId } = o;
    const always = o.mirror !== 'doubt', extra = o.extra ?? 2, fullScale = o.fullScale || 1;
    let last = null, before = null, frame = 0, misses = 0, scanned = [-Infinity, -Infinity];
    const stats = { looks: 0, frames: 0, found: 0, scans: 0 };

    const inView = async view => {
        stats.looks++;
        const poses = await see(view) || [];
        return view.full ? poses : poses.map(p => fromView(p, view, W, H, backendId));
    };
    const cropOf = (box, more = 1) => ({
        cx: (box.x0 + box.x1) / 2 * W, cy: (box.y0 + box.y1) / 2 * H,
        side: Math.max((box.x1 - box.x0) * W, (box.y1 - box.y0) * H) * CROP_PAD * more
    });
    /** The pose nearest to where the runner was; none if they are all elsewhere. */
    const nearest = (poses, box) => {
        const size = Math.max((box.x1 - box.x0) * W, (box.y1 - box.y0) * H);
        let best = null, bestD = 0.6;
        for (const p of poses) {
            const b = extent(p);
            if (!b) continue;
            const d = Math.hypot((b.x0 + b.x1 - box.x0 - box.x1) / 2 * W, (b.y0 + b.y1 - box.y0 - box.y1) / 2 * H) / size
                + 0.3 * Math.abs(Math.log(Math.max((b.x1 - b.x0) * W, (b.y1 - b.y0) * H) / size));
            if (d < bestD) { bestD = d; best = p; }
        }
        return best;
    };
    const most = poses => {
        let best = null, bestS = -Infinity;
        for (const p of poses) {
            const b = extent(p);
            if (!b) continue;
            const s = Math.min(1, (b.y1 - b.y0) * (b.x1 - b.x0) * 4)
                - 0.7 * Math.hypot((b.x0 + b.x1) / 2 - 0.5, (b.y0 + b.y1) / 2 - 0.5);
            if (s > bestS) { bestS = s; best = p; }
        }
        return best;
    };

    async function search(t) {
        for (let level = 0; level < 2; level++) {
            if (t - scanned[level] < SCAN_S[level]) continue;
            scanned[level] = t;
            stats.scans++;
            const found = [];
            for (const view of tiles(W, H, level ? 0.55 : 1)) found.push(...await inView(view));
            if (found.length) return found;
        }
        return [];
    }

    return {
        stats,
        /**
         * @param {number} t  seconds
         * @returns {Promise<Object[]>} everybody found. The runner followed
         *          comes first and carries `looks`, all in frame coordinates.
         */
        async at(t) {
            stats.frames++;
            const following = last && t - last.t <= FOLLOW_S;
            /* once the full view has proved blind to this runner, only check
               it now and then for somebody else */
            const blind = following && misses > 5 && frame % 12 !== 0;
            frame++;
            let people = blind ? [] : await inView(FULL);
            let target = following ? nearest(people, last.box) : most(people);
            let cropped = false;
            if (!target && following) {
                const near = await inView(cropOf(last.box, 1.25));
                target = nearest(near, last.box);
                if (target) { people = [...near, ...people]; cropped = true; if (!blind) misses++; }
            } else if (target) misses = 0;
            if (!target && !following) {
                const found = await search(t);
                target = most(found);
                if (target) { people = [...found, ...people]; cropped = true; }
            }
            if (!target) return distinct(people);

            let box = extent(target);
            const tall = Math.max((box.x1 - box.x0) * W, (box.y1 - box.y0) * H);
            const looks = [];
            const again = async view => {
                const p = nearest(await inView(view), box);
                if (p) looks.push(p);
            };
            /* a small runner, or one only just caught at the edge of a crop,
               is placed again from a crop centered on them */
            if (cropped || (tall * fullScale < (always ? SMALL_PX : TINY_PX) && fullScale < 0.99)) await again(cropOf(box));
            if (!looks.length) looks.push(target);
            else box = extent(looks[0]) || box;
            if (always || doubtful(looks[0], before, t, backendId, W, H)) {
                await again({ ...cropOf(box), flip: true });
                if (extra > 0 && (looks.length < 2 || disagree(looks[0], looks[1], backendId, W, H))) {
                    const more = [{ ...cropOf(box, 1.25) }, { ...cropOf(box, 1.05), angle: 12 }, { ...cropOf(box, 1.05), angle: -12 }];
                    for (const view of more.slice(0, extra)) await again(view);
                }
            }
            last = { t, box };
            before = { t, pose: looks[0] };
            stats.found++;
            const chosen = { ...looks[0], worldXY: target.worldXY, looks };
            return distinct([chosen, ...people.filter(p => p !== target)]);
        }
    };
}

/** Bounding box of every landmark, seen or guessed: the crop must not cut a foot. */
function extent(pose) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < pose.vis.length; k++) {
        const x = pose.xy[k * 2], y = pose.xy[k * 2 + 1];
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
}

/** One entry per person, the first one kept. */
function distinct(poses) {
    const out = [];
    for (const p of poses) {
        const a = extent(p);
        if (!a) continue;
        const same = out.some(q => {
            const b = extent(q);
            const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
            if (!(w > 0) || !(h > 0)) return false;
            return w * h > 0.5 * Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
        });
        if (!same) out.push(p);
    }
    return out;
}

/** Do two looks put the legs in different places, or both legs in one? */
export function disagree(a, b, backendId, W, H) {
    const legs = legIndices(backendId);
    const gap = (p, i, q, j) => Math.hypot((p.xy[i * 2] - q.xy[j * 2]) * W, (p.xy[i * 2 + 1] - q.xy[j * 2 + 1]) * H);
    const size = Math.max(...[a, b].flatMap(p => legs.map(l => gap(p, l.hip, p, l.knee) + gap(p, l.knee, p, l.ankle))));
    if (!(size > 0)) return true;
    return legs.some(l => Math.max(gap(a, l.knee, b, l.knee), gap(a, l.ankle, b, l.ankle)) > DISAGREE * size)
        || [a, b].some(p => gap(p, legs[0].ankle, p, legs[1].ankle) < 0.1 * size);
}

/**
 * Is this look worth checking? Both legs on one leg, or a knee or ankle that
 * moved faster than a leg swings since the frame before.
 */
export function doubtful(pose, before, t, backendId, W, H) {
    const legs = legIndices(backendId);
    const gap = (p, i, q, j) => Math.hypot((p.xy[i * 2] - q.xy[j * 2]) * W, (p.xy[i * 2 + 1] - q.xy[j * 2 + 1]) * H);
    const size = Math.max(...legs.map(l => gap(pose, l.hip, pose, l.knee) + gap(pose, l.knee, pose, l.ankle)));
    if (!(size > 0) || !before || t - before.t > 0.2) return true;
    if (gap(pose, legs[0].ankle, pose, legs[1].ankle) < 0.2 * size) return true;
    const reach = (0.05 + 7 * (t - before.t)) * size;
    return legs.some(l => gap(pose, l.knee, before.pose, l.knee) > 0.6 * reach || gap(pose, l.ankle, before.pose, l.ankle) > reach);
}

/** Overlapping squares that cover the frame, `share` of the short side each. */
export function tiles(W, H, share = 1) {
    const side = Math.min(W, H) * share, out = [];
    const steps = length => Math.max(1, Math.ceil((length - side) / (side * 0.5)) + 1);
    const nx = steps(W), ny = steps(H);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        out.push({
            cx: nx > 1 ? side / 2 + (W - side) * i / (nx - 1) : W / 2,
            cy: ny > 1 ? side / 2 + (H - side) * j / (ny - 1) : H / 2, side
        });
    }
    return out;
}

/**
 * A pose found in a view, in the frame's normalized coordinates. A mirrored
 * view shows a left leg as a right one, so the names are swapped back too.
 */
export function fromView(pose, view, W, H, backendId) {
    const n = pose.vis.length, xy = new Float32Array(n * 2), vis = Float32Array.from(pose.vis);
    const a = -(view.angle || 0) * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
    for (let k = 0; k < n; k++) {
        let x = (pose.xy[k * 2] - 0.5) * view.side;
        const y = (pose.xy[k * 2 + 1] - 0.5) * view.side;
        if (view.flip) x = -x;
        xy[k * 2] = (x * cos - y * sin + view.cx) / W;
        xy[k * 2 + 1] = (x * sin + y * cos + view.cy) / H;
    }
    if (view.flip) for (const [i, j] of MIRROR_PAIRS[backendId] || []) {
        [xy[i * 2], xy[j * 2]] = [xy[j * 2], xy[i * 2]];
        [xy[i * 2 + 1], xy[j * 2 + 1]] = [xy[j * 2 + 1], xy[i * 2 + 1]];
        [vis[i], vis[j]] = [vis[j], vis[i]];
    }
    return { xy, vis };
}
