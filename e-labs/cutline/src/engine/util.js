/* ============================================================
   Cutline — small shared helpers. Pure; runs in the browser and
   under Node for the test suite.
   ============================================================ */

export const EPS = 1e-6;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

let counter = 0;
/** Short, collision-safe ids: a random part plus a per-session counter. */
export function uid(prefix = 'id') {
    counter = (counter + 1) % 1679616;
    const rnd = Math.floor(Math.random() * 2176782336).toString(36).padStart(6, '0');
    return `${prefix}_${rnd}${counter.toString(36).padStart(4, '0')}`;
}

export const deepClone = (o) => (o === undefined ? undefined : structuredClone(o));

/** Read a dotted path ('transform.x', 'effects.0.params.amount'). */
export function getPath(obj, path) {
    let o = obj;
    for (const k of path.split('.')) {
        if (o == null) return undefined;
        o = o[k];
    }
    return o;
}

/** Write a dotted path, creating plain objects on the way. */
export function setPath(obj, path, value) {
    const keys = path.split('.');
    let o = obj;
    for (let i = 0; i < keys.length - 1; i++) {
        const k = keys[i];
        if (o[k] == null || typeof o[k] !== 'object') o[k] = {};
        o = o[k];
    }
    o[keys[keys.length - 1]] = value;
}

/** Snap a time to the frame grid. Every edit goes through this so cut
    points stay on frame boundaries and the export never lands between
    frames. */
export const toFrame = (t, fps) => Math.round(t * fps) / fps;

/** Format seconds as m:ss.ff (frames) or h:mm:ss for long values. */
export function timecode(t, fps = 30) {
    const neg = t < 0;
    t = Math.abs(t);
    const totalFrames = Math.round(t * fps);
    const f = totalFrames % fps;
    const s = Math.floor(totalFrames / fps);
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    const ss = String(s % 60).padStart(2, '0');
    const ff = String(f).padStart(2, '0');
    const body = h ? `${h}:${String(m % 60).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
    return `${neg ? '-' : ''}${body}.${ff}`;
}

/** Seconds as a short human duration: 7.4 s, 1:05. */
export function shortDuration(t) {
    if (!isNum(t)) return '–';
    if (t < 60) return `${t < 10 ? t.toFixed(1) : Math.round(t)} s`;
    const m = Math.floor(t / 60), s = Math.round(t % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
}

export const dbToGain = (db) => Math.pow(10, db / 20);
export const gainToDb = (g) => (g > 0 ? 20 * Math.log10(g) : -Infinity);

/** Binary search: index of the last element <= x in a sorted array, or -1. */
export function lastLE(arr, x, key = (v) => v) {
    let lo = 0, hi = arr.length - 1, ans = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (key(arr[mid]) <= x) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
}

/** Deterministic PRNG (mulberry32) — procedural music, grain seeds, tests. */
export function rng(seed = 1) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function hexToRgb(hex) {
    const h = String(hex || '#000').replace('#', '');
    const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
    const n = parseInt(v, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex(r, g, b) {
    const c = (x) => Math.round(clamp(x, 0, 1) * 255).toString(16).padStart(2, '0');
    return `#${c(r)}${c(g)}${c(b)}`;
}
