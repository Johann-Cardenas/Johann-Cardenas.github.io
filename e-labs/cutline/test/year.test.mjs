/* Year in sport: reading activities, totals, route shapes, the schedule, the
   counters, the pulse, and finding the bass hit. No real activities here:
   everything is made up in this file. */
import { group, check, checkNear, throwsCheck } from './harness.mjs';
import { REEL, readActivities, sumYear, formatTotals, decodePolyline, enclosingCircle, routeShape, buildYear, yearAt, pulseAt, stillTimes, bassHits, pulseFor, suggestExtracts, cutSound, yearFraction, sunflower, sportName, sportGroup, packCircles, ringProfile } from '../src/engine/year.js';
import { FACES, faceOf, longestRoute } from '../src/render/year-faces.js';
import { THEMES } from '../src/render/year-themes.js';
import { countryFinder, countriesOf } from '../src/engine/countries.js';
import { readFileSync } from 'node:fs';
import { fetchYear } from '../src/media/strava.js';
import { rng } from '../src/engine/util.js';
import { kick, generateTrack } from '../src/engine/music.js';

/** Encoder (the inverse of the decoder under test), so shapes can be made from known points. */
function encode(pts) {
    let out = '', la = 0, lo = 0;
    const one = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 32) { s += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
    for (const [a, b] of pts) { const x = Math.round(a * 1e5), y = Math.round(b * 1e5); out += one(x - la) + one(y - lo); la = x; lo = y; }
    return out;
}
const loop = (R, size = 0.02) => { const n = 24, p = []; for (let i = 0; i <= n; i++) { const a = (i / n) * 2 * Math.PI, r = size * (0.6 + 0.4 * R()); p.push([12 + r * Math.cos(a), -71 + r * Math.sin(a)]); } return encode(p); };
export function madeUpYear(n = 200, seed = 3) {
    const R = rng(seed), list = [];
    for (let i = 0; i < n; i++) {
        const day = new Date(Date.UTC(2026, 0, 1 + Math.floor((i / n) * 364), 7, i % 60)).toISOString().slice(0, 19);
        const gps = i % 4 !== 0;
        list.push({ id: 1000 + i, sport_type: gps ? (i % 3 ? 'Run' : 'Ride') : 'WeightTraining', start_date_local: day + 'Z', distance: gps ? 3000 + 9000 * R() : 0, moving_time: 1200 + Math.floor(3000 * R()), total_elevation_gain: gps ? 80 * R() : 0, map: { summary_polyline: gps ? loop(R) : '' } });
    }
    return list;
}

export default async function run() {
    group('year: activities and totals');
    const raw = madeUpYear();
    const { activities } = readActivities(raw, 2026);
    check('every activity is read', activities.length === raw.length);
    check('pages join, an id counts once', readActivities([{ activities: raw.slice(0, 120) }, raw.slice(100)], 2026).activities.length === raw.length);
    check('order is by start, whatever the pages', readActivities([raw.slice(100), raw.slice(0, 100)]).activities.every((a, i, l) => !i || l[i - 1].start <= a.start));
    const edge = [{ id: 1, start_date_local: '2025-12-31T23:59:00Z', distance: 1 }, { id: 2, start_date_local: '2026-01-01T00:00:10Z', distance: 2 }, { id: 3, start_date_local: '2026-12-31T23:59:59Z', distance: 4 }, { id: 4, start_date_local: '2027-01-01T00:00:00Z', distance: 8 }];
    check('the year is the athlete\'s local year', sumYear(readActivities(edge, 2026).activities).distance === 6);
    const conn = readActivities({ activities: [{ id: '9', sport_type: 'Swim', start_local: '2026-03-01T08:00:00', summary: { distance: 500, moving_time: 600, elevation_gain: 0 }, reduced_polyline: 'abc' }] }).activities[0];
    check('the connector\'s field names are read too', conn.distance === 500 && conn.movingTime === 600 && conn.polyline === 'abc' && conn.sport === 'Swim');
    throwsCheck('another kind of file is refused', () => readActivities({ schema: 'cutline/1' }));
    const T = sumYear(activities), sum = (k) => raw.reduce((a, x) => a + x[k], 0);
    checkNear('distance is the plain sum', T.distance, sum('distance'), 1e-6);
    check('moving time is the plain sum', T.movingTime === sum('moving_time'));
    check('sports add up to the total', T.sports.reduce((a, s) => a + s.count, 0) === T.count && T.sports.length === 3);
    const f = formatTotals({ distance: 2190589, movingTime: 686372, elevation: 11857.4 }, 'km');
    check('numbers as shown', f.distance[0].join(' ') === '2,191 km' && f.time.map((x) => x.join(' ')).join(' ') === '190 h 39 min' && f.elevation[0].join(' ') === '11,857 m', JSON.stringify(f));
    check('miles and feet', formatTotals({ distance: 1609344, movingTime: 60, elevation: 304.8 }, 'mi').distance[0].join(' ') === '1,000 mi' && formatTotals({ distance: 0, movingTime: 60, elevation: 304.8 }, 'mi').elevation[0].join(' ') === '1,000 ft');
    check('unknown sports keep a readable name', sportName('BackcountrySki') === 'Backcountry ski' && sportName('Run', 1) === 'Run');
    check('day of the year', yearFraction('2026-01-01T10:00:00') === 0 && Math.abs(yearFraction('2026-07-02T10:00:00') - 182 / 365) < 1e-9);

    group('year: routes');
    const g = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');      // the example in Google's description of the format
    check('polyline decodes', [38.5, -120.2, 40.7, -120.95, 43.252, -126.453].every((v, i) => Math.abs(g[i] - v) < 1e-9));
    check('a damaged polyline stops, it does not throw', decodePolyline('_p~iF~ps|U_ulL').length === 2 && decodePolyline('\u0001').length === 0);
    const R = rng(8);
    let worst = 0, touch = 0;
    for (let k = 0; k < 200; k++) {
        const n = 3 + Math.floor(R() * 60), p = new Float64Array(n * 2).map(() => R() * 100 - 50), c = enclosingCircle(p);
        let far = 0, on = 0; for (let i = 0; i < n; i++) { const d = Math.hypot(p[2 * i] - c.x, p[2 * i + 1] - c.y); far = Math.max(far, d); if (Math.abs(d - c.r) < 1e-6) on++; }
        worst = Math.max(worst, far - c.r); if (on >= 2) touch++;
    }
    check('the circle holds every point and rests on at least two', worst < 1e-6 && touch === 200, `${worst}, ${touch}`);
    const shapes = activities.filter((a) => a.polyline).map((a) => routeShape(a.polyline));
    check('every route fits the same circle exactly', shapes.every((s) => { let m = 0; for (let i = 0; i < s.n; i++) m = Math.max(m, Math.hypot(s.shape[2 * i], s.shape[2 * i + 1])); return Math.abs(m - 1) < 1e-4; }));
    check('rays start in the middle and reach the top', shapes.every((s) => { let m = 0, at = 0; for (let i = 0; i < s.n; i++) { const d = Math.hypot(s.ray[2 * i], s.ray[2 * i + 1]); if (d > m) { m = d; at = i; } } return s.ray[0] === 0 && s.ray[1] === 0 && Math.abs(s.ray[2 * at]) < 1e-4 && Math.abs(s.ray[2 * at + 1] + 1) < 1e-4; }));
    const north = routeShape(encode([[10, 20], [10.01, 20], [10.01, 20.02]]));
    check('north is up, east is right, nothing is mirrored', north.shape[3] < north.shape[1] && north.shape[4] > north.shape[2]);
    check('a drifting watch is not a route', routeShape(encode([[10, 20], [10.0001, 20], [10, 20.0001]])) === null && routeShape('') === null);

    group('year: the schedule');
    const y = buildYear(activities);
    check('routes start in order of date', y.routes.every((x, i) => !i || (x.t0 >= y.routes[i - 1].t0 && x.a.start >= y.routes[i - 1].a.start)));
    check('everything is drawn at 25.5 s, the last route exactly then', Math.max(...y.items.map((x) => x.t1)) <= REEL.to + 1e-9 && Math.abs(y.routes[y.routes.length - 1].t1 - REEL.to) < 1e-9);
    let few = Infinity, many = 0;
    for (let t = 1; t <= 25; t += 0.1) { const a = yearAt(y, t).active; few = Math.min(few, a); many = Math.max(many, a); }
    check('always several at once', few >= 3 && many <= 20, `${few} to ${many}`);
    const thin = buildYear(readActivities(madeUpYear(16), 2026).activities);
    let least = Infinity; for (let t = 5; t <= 22; t += 0.1) least = Math.min(least, yearAt(thin, t).active);
    check('several at once in a thin year too', least >= 2, String(least));
    check('one route, no route, no activity', buildYear(activities.slice(1, 2)).routes[0].t1 === REEL.to && buildYear(activities.filter((a) => !a.polyline)).routes.length === 0 && yearAt(buildYear([]), 10).count === 0);
    const beats = Array.from({ length: 60 }, (_, i) => 0.13 + i * 0.5), yb = buildYear(activities, { beats });
    const off = yb.routes.slice(1, -1).map((x) => { const u = (x.t0 - 0.13) / 0.125; return Math.abs(u - Math.round(u)) * 0.125; });
    check('with a beat, routes start on it', Math.max(...off) < 1e-6 && yb.routes.every((x, i) => !i || x.t0 >= yb.routes[i - 1].t0));

    group('year: the numbers on screen');
    let mono = true, prev = yearAt(y, 0);
    for (let n = 1; n < 900; n++) { const s = yearAt(y, n / 30); for (const k of ['count', 'distance', 'movingTime', 'elevation', 'date']) if (s[k] < prev[k] - 1e-6) mono = false; prev = s; }
    check('counters only ever go up', mono);
    const end = yearAt(y, 25.5), zero = yearAt(y, 0);
    check('they start at zero', zero.count === 0 && zero.distance === 0 && zero.months === '');
    check('and end on the exact totals', end.count === T.count && end.movingTime === T.movingTime && Math.abs(end.distance - T.distance) < 1e-6 && Math.abs(end.elevation - T.elevation) < 1e-6);
    check('sports end on their exact counts', T.sports.every((s) => end.sports.get(s.sport) === s.count));
    check('the months grow to the last one', yearAt(y, 0.6).months === 'JAN' && end.months === 'JAN–DEC');

    group('year: the pulse');
    check('nothing before, full at the pulse, nothing 1.5 s later', pulseAt(26.19) === 0 && Math.abs(pulseAt(26.3) - 1) < 1e-9 && pulseAt(27.8) === 0);
    let falls = true; for (let t = 26.3; t < 27.8; t += 0.02) if (pulseAt(t + 0.02) > pulseAt(t)) falls = false;
    check('one pulse: it only fades', falls);
    check('every route has cooled before it', y.routes.every((x) => x.t1 + x.cool <= y.pulse + 1e-9));
    check('stills fall on frames', stillTimes(y).every(([, , t]) => Math.abs(t * 30 - Math.round(t * 30)) < 1e-6 && t < REEL.seconds));
    check('the field is a disc', Math.max(...sunflower(158).map(([a, b]) => Math.hypot(a, b))) < Math.sqrt(158));

    check('the longest route is the longest, and its background needs one', longestRoute(y).a.distance === Math.max(...y.routes.map((x) => x.a.distance)) && faceOf('route', y) === 'route' && faceOf('route', buildYear([])) !== 'route' && faceOf('gone', y) in FACES);

    group('year: kinds of sport, layouts and colours');
    check('sports fall into four kinds', ['Run', 'TrailRun', 'VirtualRun', 'Ride', 'GravelRide', 'VirtualRide', 'EBikeRide', 'Walk', 'Hike', 'Swim', 'WeightTraining'].map(sportGroup).join() === 'run,run,run,ride,ride,ride,ride,walk,walk,more,more');
    check('the legend ends on the exact totals', ['count', 'distance'].every((k) => Math.abs(Object.values(end.groups).reduce((a, g) => a + g[k], 0) - T[k]) < 1e-6));
    check('its kinds are those that are drawn, most routes first', y.groups.reduce((a, g) => a + y.drawn[g], 0) === y.routes.length && y.groups.every((g, i) => !i || y.drawn[y.groups[i - 1]] >= y.drawn[g]));
    for (const sizes of [[1], [1, 0.5], [1, 0.6, 0.55], [1, 0.9, 0.5, 0.42], [1, 1, 1, 1]]) {
        const c = packCircles(sizes, 900, 820, 0.05), bad = c.some((a, i) => Math.abs(a.x) + a.r > 450.01 || Math.abs(a.y) + a.r > 410.01 || c.some((b, j) => j > i && Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r));
        const fills = Math.max(...c.map((a) => (Math.abs(a.x) + a.r / 0.95) / 450), ...c.map((a) => (Math.abs(a.y) + a.r / 0.95) / 410));
        check(`${sizes.length} circles fit the box, apart, and touch its edge`, c.length === sizes.length && !bad && Math.abs(fills - 1) < 0.01, fills.toFixed(3));
    }
    check('no circles for no sports', packCircles([], 900, 820).length === 0);
    check('a ring closes and stays between 0 and 1', y.routes.every((x) => { const d = ringProfile(x.route); return Math.abs(d[0]) < 1e-6 && Math.abs(d[d.length - 1]) < 1e-6 && d.every((v) => v >= -1e-6 && v <= 1 + 1e-6); }));

    const lin = (c) => c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)), lum = (c) => { const [r, g, b] = lin(c); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }, ratio = (a, b) => { const [x, z] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (z + 0.05); };
    // red-green colour blindness, complete (Machado et al. 2009); distance in OKLab
    const see = { full: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]], deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]] };
    const lab = (c, M) => { const p = lin(c), [r, g, b] = M.map((q) => Math.max(0, q[0] * p[0] + q[1] * p[1] + q[2] * p[2])), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b); return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; };
    for (const [k, C] of Object.entries(THEMES)) {
        const text = Math.min(...C.stops.map((q) => ratio(C.ink, q.slice(1)))), apart = Math.min(...Object.values(see).map((M) => { const a = lab(C.sport.run, M), b = lab(C.sport.ride, M); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }));
        check(`${k}: text reads on the whole background`, text >= 4.5, text.toFixed(1)); check(`${k}: runs and rides stay apart, colour-blind too`, apart >= 0.18, apart.toFixed(2));
        const bg = C.stops[1].slice(1), away = (q) => ratio(C.sport[q], bg); check(`${k}: rides are the strongest neutral, near-black or white`, away('ride') > away('walk') && (C.dark ? lum(C.sport.ride) > 0.85 : lum(C.sport.ride) < 0.02), away('ride').toFixed(1));
    }
    const icons = JSON.parse(readFileSync(new URL('../assets/icons/icons.json', import.meta.url)));
    for (const [k, m] of Object.entries(icons)) {
        const b = readFileSync(new URL(`../assets/icons/${k}.webp`, import.meta.url)), w = 1 + b.readUIntLE(24, 3), hh = 1 + b.readUIntLE(27, 3);
        check(`the ${k}'s turntable is the size its description says, with transparency`, b.toString('latin1', 12, 16) === 'VP8X' && (b[20] & 16) > 0 && w === m.w * m.cols && hh === m.h * Math.ceil(m.frames / m.cols), `${w} x ${hh}`);
    }

    group('year: countries');
    const flags = JSON.parse(readFileSync(new URL('../assets/flags/flags.json', import.meta.url))), codes = Object.keys(flags.borders), find = countryFinder(flags.borders);
    const places = { us: [40.11, -88.23], si: [46.05, 14.51], it: [41.89, 12.49], pe: [-12.12, -77.03], sm: [43.94, 12.46], ls: [-29.31, 27.6], za: [-33.92, 18.42], ca: [42.28, -82.98], mx: [32.45, -116.95], ch: [46.21, 6.15], sg: [1.3, 103.85], nz: [-36.85, 174.76], fj: [-17.8, 178], no: [68.23, 14.57], jp: [35.68, 139.76], br: [-22.99, -43.2], gb: [51.5, -0.13], is: [64.14, -21.93], xk: [42.66, 21.16], pt: [32.65, -16.91] };
    const wrong = Object.entries(places).filter(([c, [a, o]]) => find(a, o) !== c).map(([c, [a, o]]) => `${c}: ${find(a, o)}`);
    check('twenty places are in their own countries: enclaves, coasts, both sides of a border', !wrong.length, wrong.join(', '));
    check('Trieste is in Italy, Koper in Slovenia, Detroit in the United States', find(45.65, 13.79) === 'it' && find(45.54, 13.74) === 'si' && find(42.35, -83.06) === 'us');
    check('a start just off the coast counts, the open sea does not', find(-12.13, -77.05) === 'pe' && find(41.4, 2.23) === 'es' && find(-30, -120) === null && find(0, 0) === null);
    const sheet = readFileSync(new URL('../assets/flags/flags.webp', import.meta.url)), v8 = sheet.indexOf('VP8 '), sw = sheet.readUInt16LE(v8 + 14) & 16383, sh = sheet.readUInt16LE(v8 + 16) & 16383;
    check('the flag sheet has a place for every country', sw === flags.size * flags.cols && sh === flags.size * Math.ceil(codes.length / flags.cols), `${sw} x ${sh}`);
    const enc = (la, lo) => [la, lo, 0.001, 0.001].map((v) => { let u = Math.round(v * 1e5); u = u < 0 ? ~(u << 1) : u << 1; let q = ''; while (u >= 32) { q += String.fromCharCode((32 | (u & 31)) + 63); u >>>= 5; } return q + String.fromCharCode(u + 63); }).join('');
    const trip = [['Run', 'us'], ['VirtualRide', 'gb'], ['Yoga', null], ['Walk', 'it'], ['Run', 'us'], ['Walk', 'si']].map(([sport, c]) => ({ sport, polyline: c && enc(...places[c]) }));
    check('countries come in the order reached, once each, and virtual rides do not count', JSON.stringify(countriesOf(trip, find)) === JSON.stringify([{ code: 'us', count: 2, i: 0 }, { code: 'it', count: 1, i: 3 }, { code: 'si', count: 1, i: 5 }]), JSON.stringify(countriesOf(trip, find)));

    group('year: finding the bass hit');
    const sr = 48000, K = kick(sr), song = [new Float32Array(sr * 60), new Float32Array(sr * 60)], put = (t, gain) => { const s = Math.round(t * sr); for (let i = 0; i < K.length && s + i < song[0].length; i++) { song[0][s + i] += K[i] * gain; song[1][s + i] += K[i] * gain; } };
    for (let t = 0.25; t < 59; t += 0.5) put(t, 0.25);
    put(37.25, 0.7);                                              // one hit clearly above the rest
    const p = pulseFor(song, sr, 11);
    check('the pulse lands on the strongest hit near the end', p.hit && Math.abs(p.t - 26.25) < 0.02, String(p.t));
    check('hits are found on their attack', bassHits(song, sr, { from: 5, to: 15 }).every((h) => Math.abs((h.t - 0.25) / 0.5 - Math.round((h.t - 0.25) / 0.5)) * 0.5 < 0.02));
    const ideas = suggestExtracts(song, sr, { downbeats: Array.from({ length: 29 }, (_, i) => 0.25 + 2 * i) });
    check('the best extract puts that hit in the pulse window', Math.abs(ideas[0].start + ideas[0].t - 37.25) < 0.03 && ideas[0].t >= REEL.pulseMin && ideas[0].t <= REEL.pulseMax, JSON.stringify(ideas[0]));
    const quiet = [new Float32Array(sr * 40), new Float32Array(sr * 40)];
    check('silence keeps the default pulse', pulseFor(quiet, sr, 2).t === REEL.pulse && !pulseFor(quiet, sr, 2).hit);
    const cut = cutSound(song, sr, 11), short = cutSound([song[0].subarray(0, sr * 10)], sr, 0);
    check('the sound is exactly 30 s, padded if short, and ends in silence', cut[0].length === 30 * sr && short[1].length === 30 * sr && cut[0][30 * sr - 1] === 0 && short[0][20 * sr] === 0);
    const made = generateTrack({ mood: 'house', bars: 33, seed: 7 }), best = suggestExtracts(made.channels, made.sr, { downbeats: made.downbeats })[0];
    check('Cutline\'s own music gives a hit on a beat', best.hit && Math.min(...made.beats.map((b) => Math.abs(b - best.start - best.t))) < 0.03, JSON.stringify(best));

    group('year: paging through Strava');
    const pages = [raw.slice(0, 120), raw.slice(120, 121), raw.slice(121), []], asked = [], real = globalThis.fetch;
    globalThis.fetch = async (url, init) => { asked.push([url, init.headers.Authorization]); const n = +new URL(url).searchParams.get('page'); return new Response(JSON.stringify(pages[n - 1]), { status: 200 }); };
    try {
        const got = await fetchYear('T', 2026);
        check('pages are read until one is empty, short ones do not end it', asked.length === 4 && got.length === raw.length, `${asked.length} pages, ${got.length}`);
        const q = new URL(asked[0][0]).searchParams;
        check('200 a page, the whole year with a day to spare, token in the header only', q.get('per_page') === '200' && +q.get('after') <= Date.UTC(2025, 11, 31) / 1000 && +q.get('before') >= Date.UTC(2027, 0, 1) / 1000 && asked.every(([u, a]) => a === 'Bearer T' && !u.includes('T=') && !/token/.test(u)));
        globalThis.fetch = async () => new Response('{}', { status: 429 });
        let msg = ''; try { await fetchYear('T', 2026); } catch (e) { msg = e.message; }
        check('a full request limit is said, not returned as a short year', /limit/.test(msg));
    } finally { globalThis.fetch = real; }
}
