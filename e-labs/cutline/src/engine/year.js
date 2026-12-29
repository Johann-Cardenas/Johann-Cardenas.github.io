/* ============================================================
   Cutline — "Year in sport": a year of activities as one reel.
   Pure: no DOM, no network.

   Every number on screen is a sum over the activities, computed here
   and nowhere else; every picture is a function of time, so a still, the
   preview and the exported frame are the same frame.

   1. readActivities()  any Strava-shaped JSON to one record per activity
   2. sumYear()         totals and per-sport counts
   3. buildYear()       routes as unit shapes, everything on a schedule
   4. yearAt(t)         counters, route progress and the pulse at time t
   5. bassHits(), suggestExtracts()  where the sound puts the pulse
   ============================================================ */

import { clamp, lerp, rng } from './util.js';
import { mixToMono, biquad, applyBiquad } from './dsp.js';

/** Timing and size of the reel (seconds, pixels). */
export const REEL = { W: 1080, H: 1920, fps: 30, seconds: 30, from: 0.35, to: 25.5, pulse: 26.3, attack: 0.1, fade: 1.5, pulseMin: 25.7, pulseMax: 28.3 };

/* ---------------- 1. reading activities ---------------- */

const num = (...v) => { for (const x of v) if (typeof x === 'number' && Number.isFinite(x)) return x; return 0; };

/** One activity in the shape used here, from Strava's API, its connector, or a Cutline year file. Null when unusable. */
export function readActivity(a) {
    if (!a || typeof a !== 'object') return null;
    const s = a.summary && typeof a.summary === 'object' ? a.summary : a;
    const start = a.start_date_local || a.start_local || a.start || a.start_date;
    if (typeof start !== 'string' || !/^\d{4}-\d\d-\d\d/.test(start)) return null;
    const poly = a.polyline || a.reduced_polyline || (a.map && (a.map.summary_polyline || a.map.polyline)) || null;
    return {
        id: String(a.id ?? `${start}|${num(s.distance)}`),
        sport: String(a.sport_type || a.sport || a.type || 'Workout'),
        start: start.slice(0, 19),
        distance: Math.max(0, num(s.distance)),
        movingTime: Math.max(0, num(s.moving_time, s.movingTime)),
        elevation: Math.max(0, num(s.total_elevation_gain, s.elevation_gain, s.elevation)),
        polyline: typeof poly === 'string' && poly.length > 1 ? poly : null
    };
}

/**
 * Activities from any number of parsed JSON documents: an array, or an
 * object with an `activities` array. Joined, each id once, in order of
 * start. `year` keeps one calendar year by the athlete's local date.
 */
export function readActivities(docs, year = null) {
    const byId = new Map();
    let unreadable = 0;
    for (const d of Array.isArray(docs) && docs.every((x) => Array.isArray(x) || (x && Array.isArray(x.activities))) ? docs : [docs]) {
        const list = Array.isArray(d) ? d : d && Array.isArray(d.activities) ? d.activities : null;
        if (!list) throw new Error('No activities in this file. Expected a Cutline year file or JSON from the Strava API.');
        for (const raw of list) { const a = readActivity(raw); if (a) byId.set(a.id, a); else unreadable++; }
    }
    const all = [...byId.values()].sort((p, q) => (p.start < q.start ? -1 : p.start > q.start ? 1 : p.id < q.id ? -1 : 1));
    const list = year ? all.filter((a) => +a.start.slice(0, 4) === +year) : all;
    return { activities: list, unreadable, years: [...new Set(all.map((a) => +a.start.slice(0, 4)))].sort() };
}

/* ---------------- 2. totals ---------------- */

export function sumYear(activities) {
    const t = { count: 0, routes: 0, distance: 0, movingTime: 0, elevation: 0, sports: [] };
    const by = new Map();
    for (const a of activities) {
        const s = by.get(a.sport) || { sport: a.sport, count: 0, routes: 0, distance: 0, movingTime: 0, elevation: 0 };
        for (const o of [t, s]) { o.count++; if (a.polyline) o.routes++; o.distance += a.distance; o.movingTime += a.movingTime; o.elevation += a.elevation; }
        by.set(a.sport, s);
    }
    t.sports = [...by.values()].sort((a, b) => b.count - a.count || b.movingTime - a.movingTime);
    return t;
}

const SPORT_NAMES = {
    Run: ['Run', 'Runs'], TrailRun: ['Trail run', 'Trail runs'], VirtualRun: ['Virtual run', 'Virtual runs'],
    Ride: ['Ride', 'Rides'], VirtualRide: ['Virtual ride', 'Virtual rides'], GravelRide: ['Gravel ride', 'Gravel rides'],
    MountainBikeRide: ['MTB ride', 'MTB rides'], EBikeRide: ['E-bike ride', 'E-bike rides'], Walk: ['Walk', 'Walks'], Hike: ['Hike', 'Hikes'],
    Swim: ['Swim', 'Swims'], WeightTraining: ['Strength', 'Strength'], HighIntensityIntervalTraining: ['HIIT', 'HIIT'],
    Rowing: ['Row', 'Rows'], StairStepper: ['Stairs', 'Stairs'], Workout: ['Workout', 'Workouts'], Yoga: ['Yoga', 'Yoga']
};
/** "Runs", "Virtual ride", … ; unknown sports are split at their capitals. */
export function sportName(sport, count = 2) {
    const n = SPORT_NAMES[sport];
    if (n) return n[count === 1 ? 0 : 1];
    const s = String(sport).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
}

/** The kinds of route told apart in the picture. Indoor and virtual rides are rides, a trail run is a run. */
export const GROUPS = { run: ['run', 'runs'], ride: ['ride', 'rides'], walk: ['walk', 'walks'], more: ['other', 'other'] };
export const sportGroup = (sport) => (/Run$/.test(sport) ? 'run' : /Ride$|^Velomobile$|^Handcycle$/.test(sport) ? 'ride' : /^(Walk|Hike|Snowshoe)$/.test(sport) ? 'walk' : 'more');

/** The screen's own numbers. Distance and height are rounded, time is cut to the minute (a minute not finished is not claimed). */
export function formatTotals({ distance, movingTime, elevation }, units = 'km') {
    const group = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, ',');
    const mi = units === 'mi';
    const min = Math.floor(movingTime / 60 + 1e-9);
    return {
        distance: [[group(distance / (mi ? 1609.344 : 1000)), mi ? 'mi' : 'km']],
        time: [[group(Math.floor(min / 60)), 'h'], [String(min % 60).padStart(2, '0'), 'min']],
        elevation: [[group(elevation / (mi ? 0.3048 : 1)), mi ? 'ft' : 'm']]
    };
}

export const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** Day of the year as a fraction 0…1 (Jan 1 = 0), from a local date string. */
export function yearFraction(start) {
    const y = +start.slice(0, 4), m = +start.slice(5, 7) - 1, d = +start.slice(8, 10);
    const day = (Date.UTC(y, m, d) - Date.UTC(y, 0, 1)) / 864e5;
    return day / ((Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / 864e5);
}

/* ---------------- 3. routes ---------------- */

/** Google's encoded polyline, as used by Strava: [lat, lon, lat, lon, …] in degrees. Stops at damaged input. */
export function decodePolyline(str) {
    const out = [];
    let i = 0, lat = 0, lon = 0;
    const next = () => {
        let shift = 0, r = 0, b;
        do {
            if (i >= str.length) return null;
            b = str.charCodeAt(i++) - 63;
            if (b < 0 || b > 63) return null;
            r += (b & 31) * 2 ** shift; shift += 5;
        } while (b >= 32);
        return r % 2 ? -(r + 1) / 2 : r / 2;
    };
    while (i < str.length) {
        const a = next(), b = a === null ? null : next();
        if (b === null) break;
        lat += a; lon += b;
        out.push(lat / 1e5, lon / 1e5);
    }
    return out;
}

/** Degrees to metres east and north (y down, as on screen) around the route's middle latitude. */
export function projectRoute(deg) {
    const n = deg.length >> 1, out = new Float64Array(n * 2);
    if (!n) return out;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { lo = Math.min(lo, deg[2 * i]); hi = Math.max(hi, deg[2 * i]); }
    const k = 111320, c = Math.cos(((lo + hi) / 2) * Math.PI / 180);
    for (let i = 0; i < n; i++) {
        let d = deg[2 * i + 1] - deg[1];
        if (d > 180) d -= 360; else if (d < -180) d += 360;       // across the date line
        out[2 * i] = d * k * c;
        out[2 * i + 1] = -(deg[2 * i] - deg[0]) * k;
    }
    return out;
}

/** Smallest circle that holds every point (Welzl, iterative, seeded order). */
export function enclosingCircle(xy) {
    const n = xy.length >> 1;
    if (!n) return { x: 0, y: 0, r: 0 };
    const idx = Array.from({ length: n }, (_, i) => i), R = rng(11);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    const X = (i) => xy[2 * idx[i]], Y = (i) => xy[2 * idx[i] + 1];
    const two = (a, b) => ({ x: (X(a) + X(b)) / 2, y: (Y(a) + Y(b)) / 2, r: Math.hypot(X(a) - X(b), Y(a) - Y(b)) / 2 });
    const three = (a, b, c) => {
        const bx = X(b) - X(a), by = Y(b) - Y(a), cx = X(c) - X(a), cy = Y(c) - Y(a), d = 2 * (bx * cy - by * cx);
        if (Math.abs(d) < 1e-9) return [two(a, b), two(a, c), two(b, c)].sort((p, q) => q.r - p.r)[0];
        const ux = (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d, uy = (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d;
        return { x: X(a) + ux, y: Y(a) + uy, r: Math.hypot(ux, uy) };
    };
    const out = (c, i) => Math.hypot(X(i) - c.x, Y(i) - c.y) > c.r * (1 + 1e-9) + 1e-9;
    let c = { x: X(0), y: Y(0), r: 0 };
    for (let i = 1; i < n; i++) {
        if (!out(c, i)) continue;
        c = { x: X(i), y: Y(i), r: 0 };
        for (let j = 0; j < i; j++) {
            if (!out(c, j)) continue;
            c = two(i, j);
            for (let k = 0; k < j; k++) if (out(c, k)) c = three(i, j, k);
        }
    }
    return c;
}

/** Below this radius the "route" is a watch drifting on a treadmill or a mat, not a route. */
export const MIN_ROUTE_RADIUS = 25;

/**
 * A route as a unit shape, with its running length (0…1 at each point).
 *   shape  centred on its smallest enclosing circle, radius 1: every route touches the same circle, which is
 *          what makes the pile round (a bounding box would leave corners)
 *   ray    starts at 0,0 and its farthest point is at 0,-1 (12 o'clock)
 */
export function routeShape(polyline) {
    const xy = projectRoute(decodePolyline(polyline || ''));
    const n = xy.length >> 1;
    if (n < 2) return null;
    const c = enclosingCircle(xy);
    if (!(c.r >= MIN_ROUTE_RADIUS)) return null;
    const shape = new Float32Array(n * 2), ray = new Float32Array(n * 2), s = new Float32Array(n);
    let len = 0, far = 0, fi = 0;
    for (let i = 0; i < n; i++) {
        shape[2 * i] = (xy[2 * i] - c.x) / c.r; shape[2 * i + 1] = (xy[2 * i + 1] - c.y) / c.r;
        if (i) len += Math.hypot(xy[2 * i] - xy[2 * i - 2], xy[2 * i + 1] - xy[2 * i - 1]);
        s[i] = len;
        const d = Math.hypot(xy[2 * i] - xy[0], xy[2 * i + 1] - xy[1]);
        if (d > far) { far = d; fi = i; }
    }
    if (!(len > 0)) return null;
    for (let i = 0; i < n; i++) s[i] /= len;
    const ux = (xy[2 * fi] - xy[0]) / far, uy = (xy[2 * fi + 1] - xy[1]) / far;    // turn (ux,uy) onto (0,-1)
    for (let i = 0; i < n; i++) {
        const x = (xy[2 * i] - xy[0]) / far, y = (xy[2 * i + 1] - xy[1]) / far;
        ray[2 * i] = -uy * x + ux * y;
        ray[2 * i + 1] = -ux * x - uy * y;
    }
    return { shape, ray, s, n, radius: c.r };
}

/* ---------------- 4. schedule ---------------- */

/** Easing along a route: leaves and arrives gently, steady in between. */
export const travel = (u) => { u = clamp(u, 0, 1); return 0.4 * u + 0.6 * u * u * (3 - 2 * u); };

/**
 * Put a year on the clock.
 * Routes start one after another, in order of date, a little apart; each is
 * under way long enough that several are always drawing. An activity without
 * a route takes its turn in the counters only, between its neighbours.
 * `beats` (seconds in the reel) moves each start to the nearest quarter beat.
 */
export function buildYear(activities, { from = REEL.from, to = REEL.to, pulse = REEL.pulse, beats = null, virtual = true } = {}) {
    const totals = sumYear(activities);
    const items = activities.map((a, i) => {
        const g = a.polyline && (virtual || !/^Virtual/.test(a.sport)) ? routeShape(a.polyline) : null;
        return { i, a, date: yearFraction(a.start), month: +a.start.slice(5, 7) - 1, route: g, t0: 0, dur: 0, t1: 0 };
    });
    const routes = items.filter((x) => x.route);
    const R = routes.length, span = to - from;
    // about ten at once, each long enough to follow; in a thin year they take longer, so there are still several
    const base = R ? clamp((10 * span) / (R + 10), 1.7, Math.min(6, span * 0.5)) : 0.6;
    const longest = Math.max(1, ...routes.map((x) => x.a.distance));
    for (const x of routes) x.dur = base * (0.8 + 0.4 * Math.sqrt(x.a.distance / longest));
    if (R) {
        const last = routes[R - 1].dur;
        const grid = quarterBeats(beats, from, to);
        routes.forEach((x, k) => {
            const u = R > 1 ? k / (R - 1) : 1;
            let t = R > 1 ? from + (span - last) * Math.pow(u, 0.9) : from;       // a slightly wider spacing at the start: the first lines are seen one by one
            if (grid && k > 0 && k < R - 1) t = nearest(grid, t);
            x.t0 = Math.max(t, k ? routes[k - 1].t0 : 0);
            x.dur = Math.min(x.dur, to - x.t0);
            x.t1 = x.t0 + x.dur;
        });
        routes[R - 1].t1 = to; routes[R - 1].dur = to - routes[R - 1].t0;
    }
    // counters-only activities share the gap between the routes around them
    const quick = 0.5;
    for (let i = 0; i < items.length;) {
        if (items[i].route) { i++; continue; }
        let j = i; while (j < items.length && !items[j].route) j++;
        const a = i ? items[i - 1].t0 : from, b = j < items.length ? items[j].t0 : R ? to - quick : to - quick;
        for (let k = i; k < j; k++) {
            const x = items[k];
            x.t0 = R ? lerp(a, b, (k - i + 1) / (j - i + 1)) : lerp(from, to - quick, items.length > 1 ? k / (items.length - 1) : 1);
            x.dur = Math.min(quick, to - x.t0); x.t1 = x.t0 + x.dur;
        }
        i = j;
    }
    routes.forEach((x, k) => { x.k = k; x.cool = Math.max(0.5, Math.min(1.25, pulse - 0.15 - x.t1)); });
    // which kinds are drawn, the most frequent first
    const drawn = {};
    for (const x of routes) { x.group = sportGroup(x.a.sport); drawn[x.group] = (drawn[x.group] || 0) + 1; }
    const groups = Object.keys(drawn).sort((a, b) => drawn[b] - drawn[a]);
    return { items, routes, totals, groups, drawn, from, to, pulse };
}

function quarterBeats(beats, from, to) {
    if (!beats || beats.length < 4) return null;
    const g = [];
    for (let i = 0; i + 1 < beats.length; i++) for (let q = 0; q < 4; q++) { const t = lerp(beats[i], beats[i + 1], q / 4); if (t >= from && t <= to) g.push(t); }
    return g.length > 8 ? g : null;
}
function nearest(g, t) {
    let lo = 0, hi = g.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (g[m] <= t) lo = m; else hi = m; }
    return t - g[lo] <= g[hi] - t ? g[lo] : g[hi];
}

/** 0…1…0: up in `attack` seconds, full at the pulse, back to nothing exactly `fade` seconds later. */
export function pulseAt(t, pulse = REEL.pulse, { attack = REEL.attack, fade = REEL.fade } = {}) {
    if (t <= pulse - attack || t >= pulse + fade) return 0;
    if (t < pulse) { const u = 1 - (pulse - t) / attack; return u * u * (3 - 2 * u); }
    const u = (t - pulse) / fade;
    return (1 - u) * (1 - u) * (1 + 2 * u) * (1 - 0.35 * u);
}

/** Everything the picture needs at time t. The counters add each activity in proportion to what has been drawn of it. */
export function yearAt(y, t) {
    let count = 0, distance = 0, movingTime = 0, elevation = 0, launched = 0, date = 0, month = -1, active = 0;
    const sports = new Map(), groups = {};
    for (const x of y.items) {
        if (t < x.t0) continue;
        const p = t >= x.t1 ? 1 : travel((t - x.t0) / x.dur);
        distance += x.a.distance * p; movingTime += x.a.movingTime * p; elevation += x.a.elevation * p;
        const g = groups[sportGroup(x.a.sport)] ||= { count: 0, distance: 0 };
        g.distance += x.a.distance * p;
        if (p >= 0.5) { g.count++; count++; sports.set(x.a.sport, (sports.get(x.a.sport) || 0) + 1); }
        if (x.route) { launched++; if (p < 1) active++; }
        date = Math.max(date, x.date); month = Math.max(month, x.month);
    }
    const first = y.items.length ? y.items[0].month : 0;
    return { count, distance, movingTime, elevation, sports, groups, launched, active, date, months: month < 0 ? '' : month === first ? MONTHS[first] : `${MONTHS[first]}–${MONTHS[month]}`, pulse: pulseAt(t, y.pulse) };
}

/** Moments worth a still: a few routes in, halfway, the peak of the pulse, the last frame. */
export function stillTimes(y) {
    const f = (t) => Math.round(t * REEL.fps) / REEL.fps;
    return [['start', 'Start', f(1.6)], ['middle', 'Middle', f(13)], ['pulse', 'Pulse', f(y.pulse)], ['end', 'End', REEL.seconds - 1 / REEL.fps]];
}

/** Centres for n small routes in a disc of radius 1, from the middle outwards (sunflower order), and the radius each may use. */
export function sunflower(n) {
    const golden = Math.PI * (3 - Math.sqrt(5)), pts = [];
    for (let k = 0; k < n; k++) { const r = Math.sqrt(k + 0.5), a = k * golden; pts.push([r * Math.sin(a), -r * Math.cos(a)]); }
    return pts;          // in units where the disc of n seeds has radius sqrt(n)
}

/**
 * Circles of the given sizes packed together, as large as they go in a box that
 * reaches w / 2 and h / 2 from its middle: each next one touches two others, then
 * the group is turned to its best angle. Returns [{ x, y, r }] in the order given
 * (largest first packs best).
 */
export function packCircles(sizes, w, h, gap = 0.04) {
    if (!sizes.length) return [];
    const out = [];
    for (const r of sizes) {
        if (!out.length) { out.push({ x: 0, y: 0, r }); continue; }
        if (out.length === 1) { out.push({ x: out[0].r + r, y: 0, r }); continue; }
        let best = null;
        for (let i = 0; i < out.length; i++) for (let j = 0; j < out.length; j++) {
            if (i === j) continue;
            const a = out[i], b = out[j], d = Math.hypot(b.x - a.x, b.y - a.y), p = a.r + r, q = b.r + r;
            if (d > p + q || d < 1e-9) continue;
            const u = (p * p - q * q + d * d) / (2 * d), v = Math.sqrt(Math.max(0, p * p - u * u)), ex = (b.x - a.x) / d, ey = (b.y - a.y) / d;
            const c = { x: a.x + u * ex - v * ey, y: a.y + u * ey + v * ex, r };
            if (out.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < o.r + r - 1e-6)) continue;
            const far = Math.max(...[...out, c].map((o) => Math.hypot(o.x - out[0].x / 2 - c.x / 2, o.y - out[0].y / 2 - c.y / 2) + o.r));
            if (!best || far < best.far) best = { c, far };
        }
        out.push(best.c);
    }
    // turned to the angle at which they come out largest in the box, then centred in it
    let best = null;
    for (let d = 0; d < 180; d += 2) {
        const a = (d * Math.PI) / 180, c = Math.cos(a), q = Math.sin(a), P = out.map((o) => [o.x * c - o.y * q, o.x * q + o.y * c, o.r]);
        const x0 = Math.min(...P.map((o) => o[0] - o[2])), x1 = Math.max(...P.map((o) => o[0] + o[2])), y0 = Math.min(...P.map((o) => o[1] - o[2])), y1 = Math.max(...P.map((o) => o[1] + o[2]));
        const k = Math.min(w / (x1 - x0), h / (y1 - y0));
        if (!best || k > best.k * 1.0001) best = { k, P, x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    }
    return best.P.map(([x, y, r]) => ({ x: (x - best.x) * best.k, y: (y - best.y) * best.k, r: r * best.k * (1 - gap) }));
}

/** A route as a ring: how far it was from its start, all the way round (0 at both ends, whatever the route). `m` points. */
export function ringProfile(route, m = 180) {
    const { ray, s, n } = route, d = new Float32Array(m + 1);
    for (let i = 0, k = 0; i <= m; i++) {
        const p = i / m;
        while (k < n - 2 && s[k + 1] < p) k++;
        const f = s[k + 1] > s[k] ? clamp((p - s[k]) / (s[k + 1] - s[k]), 0, 1) : 0;
        d[i] = lerp(Math.hypot(ray[2 * k], ray[2 * k + 1]), Math.hypot(ray[2 * k + 2], ray[2 * k + 3]), f);
    }
    const end = d[m];
    for (let i = 0; i <= m; i++) d[i] = Math.max(0, d[i] - end * (i / m));
    return d;
}

/* ---------------- 5. sound ---------------- */

/**
 * Bass hits: sudden rises of the band under 130 Hz. `strength` is relative
 * to the strongest of the piece (1). Times are put on the steepest rise.
 */
export function bassHits(channels, sr, { from = 0, to = Infinity } = {}) {
    const a = Math.max(0, Math.floor((from - 0.5) * sr)), b = Math.min(channels[0].length, Math.ceil((to + 0.5) * sr));
    if (b - a < sr * 0.2) return [];
    let x = mixToMono(channels.map((c) => c.subarray(a, b))).slice();
    x = applyBiquad(x, biquad('lowpass', 130, sr)) || x;
    x = applyBiquad(x, biquad('lowpass', 130, sr)) || x;
    const rate = 200, hop = sr / rate, n = Math.floor(x.length / hop), e = new Float32Array(n);
    for (let i = 0; i < n; i++) { let s = 0; const p = Math.floor(i * hop), q = Math.floor((i + 1) * hop); for (let k = p; k < q; k++) s += x[k] * x[k]; e[i] = Math.sqrt(s / (q - p)); }
    const mean = (i, j) => { let s = 0, c = 0; for (let k = Math.max(0, i); k < Math.min(n, j); k++) { s += e[k]; c++; } return c ? s / c : 0; };
    // energy just after minus just before: a kick or a drop scores high, a held bass note scores nothing
    const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = Math.max(0, mean(i, i + 24) - 1.1 * mean(i - 14, i - 1));
    const hits = [];
    let top = 0;
    for (let i = 1; i < n - 1; i++) {
        if (!(f[i] > 0)) continue;
        let peak = true;
        for (let k = Math.max(0, i - 24); k <= Math.min(n - 1, i + 24) && peak; k++) if (f[k] > f[i] || (f[k] === f[i] && k < i)) peak = false;
        if (!peak) continue;
        let at = i, rise = -1;
        for (let k = Math.max(1, i - 4); k <= Math.min(n - 1, i + 10); k++) if (e[k] - e[k - 1] > rise) { rise = e[k] - e[k - 1]; at = k; }
        const t = a / sr + at / rate;
        if (t < from || t > to) continue;
        hits.push({ t, strength: f[i] }); top = Math.max(top, f[i]);
    }
    return hits.map((h) => ({ t: h.t, strength: h.strength / (top || 1) }));
}

/** The pulse for an extract that starts at `start`: the strongest bass hit near the end, or the default when there is none. */
export function pulseFor(channels, sr, start) {
    const h = bassHits(channels, sr, { from: start + REEL.pulseMin, to: start + REEL.pulseMax });
    if (!h.length) return { t: REEL.pulse, hit: false };
    const best = h.reduce((p, q) => (q.strength > p.strength ? q : p));
    return { t: best.t - start, hit: true };
}

/**
 * Good places to start a song: on a bar, with a strong bass hit where the
 * pulse belongs, and preferably with the music opening up at that hit.
 */
export function suggestExtracts(channels, sr, { downbeats = [], count = 3 } = {}) {
    const dur = channels[0].length / sr;
    if (dur < REEL.seconds) return [{ start: 0, ...pulseFor(channels, sr, 0) }];
    const hits = bassHits(channels, sr);
    const starts = downbeats.length > 4 ? downbeats.filter((t) => t + REEL.seconds <= dur) : [];
    if (!starts.length) for (let t = 0; t + REEL.seconds <= dur; t += 1) starts.push(t);
    const level = (t0, t1) => { let s = 0; const a = Math.max(0, Math.floor(t0 * sr)), b = Math.min(channels[0].length, Math.floor(t1 * sr)); let c = 0; for (let i = a; i < b; i += 16) { s += channels[0][i] * channels[0][i]; c++; } return c ? Math.sqrt(s / c) : 0; };
    let k = 0;
    const cand = [];
    for (const s of starts) {
        while (k < hits.length && hits[k].t < s + REEL.pulseMin) k++;
        let best = null;
        for (let i = k; i < hits.length && hits[i].t <= s + REEL.pulseMax; i++) if (!best || hits[i].strength > best.strength) best = hits[i];
        if (!best) continue;
        const before = level(best.t - 4, best.t - 0.05), after = level(best.t, best.t + 2);
        const opens = clamp((after - before) / (after + before + 1e-6), -0.5, 0.5);
        cand.push({ start: s, t: best.t - s, hit: true, score: best.strength + 0.8 * opens - 0.12 * Math.abs(best.t - s - REEL.pulse) });
    }
    cand.sort((a, b) => b.score - a.score);
    const out = [];
    for (const c of cand) { if (out.every((o) => Math.abs(o.start - c.start) >= 12)) out.push(c); if (out.length >= count) break; }
    return out.length ? out : [{ start: 0, ...pulseFor(channels, sr, 0) }];
}

/** The 30 s of sound: cut at `start`, padded with silence if the piece is shorter, soft at both ends. */
export function cutSound(channels, sr, start, { seconds = REEL.seconds, fadeIn = 0.04, fadeOut = 1.4 } = {}) {
    const n = Math.round(seconds * sr), a = Math.max(0, Math.round(start * sr));
    const have = Math.min(n, Math.max(0, channels[0].length - a));
    const fi = Math.max(1, Math.round((a ? fadeIn : 0.005) * sr)), fo = Math.max(1, Math.round(fadeOut * sr));
    return [0, 1].map((c) => {
        const src = channels[Math.min(c, channels.length - 1)], out = new Float32Array(n);
        out.set(src.subarray(a, a + have));
        for (let i = 0; i < fi && i < have; i++) out[i] *= i / fi;
        for (let i = 0; i < fo && i < have; i++) { const u = i / fo; out[have - 1 - i] *= u * u * (3 - 2 * u); }
        return out;
    });
}
