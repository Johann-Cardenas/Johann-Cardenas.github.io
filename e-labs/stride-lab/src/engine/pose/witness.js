/* ============================================================
   Stride Lab — is that the runner, or something in front?

   The pose model reports a comfortable confidence for an ankle it has
   put on a treadmill's post. The picture itself knows better: with a
   camera on a stand, a post never changes and a runner always does.

   So a small copy of every frame is kept. The middle value of each
   pixel over the clip is the gym without the runner, and a landmark on
   a spot that shows the gym is not on the runner, whatever its
   confidence. Nothing here says where the foot is instead; that is for
   follow.js.

   It only works for a camera that stands still, and it says so itself:
   when most of the picture changes, there is no answer (null).
   ============================================================ */

const LONG = 224;               // long side of a kept frame, px
const MOST_BYTES = 96e6;        // and what all of them may take
const FRAMES_FOR_SCENE = 61;    // enough for a middle value
const PATCH = 0.008;            // half width of the spot looked at, share of the long side
const STILL = 6;                // median change of the whole picture (0..255) that is always a still camera
const NOISY = 14;               // and with a dark room's noise, up to this
const EDGES = 1.8;              // if the edges change no more than this many times as much as the plain parts
const CHANGED = 4;              // times the clip's own flicker
const CHANGED_MIN = 2.5;        // and never less than this many levels

/**
 * @param {number} W  upright frame, any unit   @param {number} H
 * @param {number} expected  frames to come, to choose a size that fits
 */
export function createWitness(W, H, expected = 600) {
    const long = Math.min(LONG, Math.sqrt(MOST_BYTES / 3 / Math.max(1, expected) * Math.max(W, H) / Math.min(W, H)));
    const w = Math.max(16, Math.round(W * long / Math.max(W, H))), h = Math.max(16, Math.round(H * long / Math.max(W, H)));
    const frames = [];
    let scene = null, limit = NaN, still = false;

    function settle() {
        const n = frames.length, size = w * h * 3, step = Math.max(1, n / FRAMES_FOR_SCENE);
        const picked = [];
        for (let k = 0; k < n; k += step) if (frames[Math.floor(k)]) picked.push(frames[Math.floor(k)]);
        if (picked.length < 9) return;
        scene = new Uint8Array(size);
        const v = new Uint8Array(picked.length), mid = picked.length >> 1;
        for (let i = 0; i < size; i++) {
            for (let k = 0; k < v.length; k++) v[k] = picked[k][i];
            v.sort();
            scene[i] = v[mid];
        }
        /* how much a spot that is only gym flickers: the calm half of the picture */
        const spots = [];
        for (let y = 4; y < h - 4; y += 9) for (let x = 4; x < w - 4; x += 9) spots.push({ x, y, edge: steepness(x, y), of: picked.map(fr => change(fr, x, y)) });
        const middleOf = list => { const all = list.flatMap(q => q.of).sort((a, b) => a - b); return all[all.length >> 1]; };
        const middle = middleOf(spots);
        /* noise is everywhere; a camera that moves changes the edges */
        spots.sort((a, b) => a.edge - b.edge);
        const third = Math.floor(spots.length / 3), plain = middleOf(spots.slice(0, third)), steep = middleOf(spots.slice(-third));
        still = middle < STILL || (middle < NOISY && steep < EDGES * plain);
        limit = Math.max(CHANGED_MIN, CHANGED * middle);
    }

    /** How much the empty scene changes around a spot. */
    function steepness(x, y) {
        let sum = 0;
        for (const [a, b] of [[(y * w + x - 2) * 3, (y * w + x + 2) * 3], [((y - 2) * w + x) * 3, ((y + 2) * w + x) * 3]]) for (let c = 0; c < 3; c++) sum += Math.abs(scene[a + c] - scene[b + c]);
        return sum;
    }

    /** Mean change of a spot against the empty scene, strongest channel. */
    function change(fr, cx, cy) {
        const r = Math.max(1, Math.round(PATCH * Math.max(w, h)));
        let sum = 0, count = 0;
        for (let y = Math.max(0, cy - r); y <= Math.min(h - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(w - 1, cx + r); x++) {
            const i = (y * w + x) * 3;
            sum += Math.max(Math.abs(fr[i] - scene[i]), Math.abs(fr[i + 1] - scene[i + 1]), Math.abs(fr[i + 2] - scene[i + 2]));
            count++;
        }
        return count ? sum / count : 0;
    }

    return {
        width: w, height: h,
        /** @param {Uint8ClampedArray} rgba  one frame at `width` x `height`, or null */
        add(rgba) {
            scene = null;
            if (!rgba) { frames.push(null); return; }
            const fr = new Uint8Array(w * h * 3);
            for (let i = 0, j = 0; j < fr.length; i += 4) { fr[j++] = rgba[i]; fr[j++] = rgba[i + 1]; fr[j++] = rgba[i + 2]; }
            frames.push(fr);
        },
        /**
         * How surely the runner is seen at a point of a frame (normalized):
         * 0 the empty scene, 1 clearly something else. Null where nobody can say.
         */
        seen(f, x, y) {
            if (!scene) settle();
            if (!scene || !still || !frames[f]) return null;
            const px = Math.round(x * w - 0.5), py = Math.round(y * h - 0.5);
            if (!(px >= 0 && py >= 0 && px < w && py < h)) return 0;
            return Math.min(1, Math.max(0, change(frames[f], px, py) / limit - 0.5));
        },
        /** One kept frame and the empty scene, RGB rows; null where there is no answer. */
        frame(f) {
            if (!scene) settle();
            return scene && still && frames[f] ? { rgb: frames[f], scene, limit } : null;
        },
        get steady() { if (!scene) settle(); return !!scene && still; },
        get flicker() { return limit / CHANGED; }
    };
}
