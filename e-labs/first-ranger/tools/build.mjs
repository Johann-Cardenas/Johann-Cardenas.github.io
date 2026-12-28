// Builds data/ and gpx/ from tools/source/<city>.json (running) and tools/source/ride/<city>.json (cycling).
//   node e-labs/first-ranger/tools/build.mjs [--check]
// Source files hold the routed lines ([lat, lon, height]), the stops and the notes. Heights come
// from terrain data (ground.mjs).
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { targets } from './kom.mjs';
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), SRC = path.join(HERE, 'tools/source');
const G = createRequire(import.meta.url)('../js/geo.js'), check = process.argv.includes('--check');
const ORDER = JSON.parse(readFileSync(path.join(SRC, '_order.json'), 'utf8'));
// the page of each route on the owner's Strava with the segments it lists: { "run/city/route": { id, km, seg: [[id, name, from km, to km]] } }
const STRAVA = existsSync(path.join(SRC, '_strava.json')) ? JSON.parse(readFileSync(path.join(SRC, '_strava.json'), 'utf8')) : {};
// Strava segments on the courses (segments.mjs): { "run/city/route": [{ id, n, a, b, d }] }
const SEG = existsSync(path.join(SRC, '_segments.json')) ? JSON.parse(readFileSync(path.join(SRC, '_segments.json'), 'utf8')) : {};
const x = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const out = new Map();
/** The Strava page of a course, and all segments known on it: those the page lists run the way of the course. */
function onStrava(k, t, z) {
  // rides: no timed segments down steep hills (3 % and more on average)
  const len = t.len / 1000, h = (km) => z[Math.round(Math.min(1, Math.max(0, km / len)) * (z.length - 1))], down = (g) => k.startsWith('ride/') && (h(g.b) - h(g.a)) / ((g.b - g.a) * 1000) < -0.03;
  const s = STRAVA[k], seg = (s?.seg || []).map(([id, n, a, b]) => ({ id: String(id), n, a: +(a * len / s.km).toFixed(2), b: +Math.min(len, b * len / s.km).toFixed(2), d: 1 })).filter((g) => g.b > g.a && !down(g)), own = new Set(seg.map((g) => g.id));
  for (const g of SEG[k] || []) if (g.d < 0 || !own.has(String(g.id))) seg.push(g);
  return { ...(seg.length ? { seg } : {}), ...(s ? { strava: 'https://www.strava.com/routes/' + s.id } : {}) };
}

/** Height every ~50 m from the 10 m ground data that route.mjs and reground.mjs store, smoothed twice. `even`: evenly spaced. */
export function ground(t, z, even) {
  const n = Math.max(12, Math.round(t.len / 50)), raw = [];
  let k = 0;
  for (let i = 0; i <= n; i++) {
    const d = i / n * t.len; if (even) { raw.push(G.height(z, t.len, d)); continue; }
    while (k < t.m.length - 2 && t.m[k + 1] < d) k++;
    const f = (d - t.m[k]) / (t.m[k + 1] - t.m[k] || 1); raw.push(z[k] + (z[k + 1] - z[k]) * Math.min(1, Math.max(0, f)));
  }
  const soft = (a) => a.map((_, i) => { const w = a.slice(Math.max(0, i - 1), i + 2); return w.reduce((s, v) => s + v, 0) / w.length; });
  return soft(soft(raw));
}
/** Where a stop comes up first, in km: the earliest pass that is about as close as the closest one. */
function pass(t, ll) {
  const p = [ll[1], ll[0]], d = []; for (let m = 0; m <= t.len; m += 10) d.push(G.dist(G.at(t, m), p));
  const near = Math.min(...d) + 25; let i = d.findIndex((v) => v <= near); while (i + 1 < d.length && d[i + 1] < d[i]) i++;
  return +(i / 100).toFixed(2);
}
const PAVED = /^(asphalt|concrete|concrete:.*|paved|paving_stones|paving_stones:.*|sett|cobblestone|bricks?|chipseal|metal|wood|unhewn_cobblestone|stone|rubber|tartan|acrylic)$/;
const SOFT = /^(unpaved|gravel|fine_gravel|compacted|ground|dirt|earth|grass|sand|pebblestone|mud|woodchips|dirt.sand|crushed_limestone|grass_paver)$/;
const FOOT = /^(footway|path|cycleway|pedestrian|steps|track|corridor|bridleway|living_street|platform|\?)$/;

/** Steepest 200 m of a route, up or down, in %. */
function steepest(z, len) { let top = 0; for (let d = 0; d + 200 <= len; d += 50) top = Math.max(top, Math.abs(G.height(z, len, d + 200) - G.height(z, len, d)) / 2); return Math.round(top); }

/** The file for a watch or bike computer: points at most 40 m apart, stops as waypoints. */
function gpx(title, about, link, ride, t, z, stops) {
  const pts = []; for (let i = 0; i < t.xy.length - 1; i++) { const L = t.m[i + 1] - t.m[i], n = Math.max(1, Math.ceil(L / 40)); for (let j = 0; j < n; j++) pts.push([G.at(t, t.m[i] + L * j / n), t.m[i] + L * j / n]); }
  pts.push([t.xy[t.xy.length - 1], t.len]);
  return [`<?xml version="1.0" encoding="UTF-8"?>`, `<gpx version="1.1" creator="First Ranger, johanncardenas.com" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">`,
    `<metadata><name>${x(title)}</name><desc>${x(about)}</desc><link href="https://www.johanncardenas.com/e-labs/first-ranger/#${link}"><text>First Ranger</text></link><copyright author="OpenStreetMap contributors"><license>https://www.openstreetmap.org/copyright</license></copyright></metadata>`,
    ...stops.map((s) => `<wpt lat="${s.ll[0].toFixed(5)}" lon="${s.ll[1].toFixed(5)}"><name>${x(s.n)}</name><desc>${x('km ' + s.km.toFixed(1) + (s.b ? '. ' + s.b : ''))}</desc></wpt>`),
    `<trk><name>${x(title)}</name><type>${ride ? 'cycling' : 'running'}</type><trkseg>`, ...pts.map(([p, d]) => `<trkpt lat="${p[1].toFixed(5)}" lon="${p[0].toFixed(5)}"><ele>${G.height(z, t.len, d).toFixed(1)}</ele></trkpt>`), `</trkseg></trk>`, `</gpx>`, ``].join('\n');
}

const sets = { run: [], ride: [] };
for (const [sport, id] of [...ORDER.cities.map((c) => ['run', c]), ...ORDER.ride.map((c) => ['ride', c])]) {
  const ride = sport === 'ride', cities = sets[sport];
  const src = JSON.parse(readFileSync(path.join(SRC, ride ? 'ride' : '', id + '.json'), 'utf8')), routes = [];
  for (const r of src.routes) {
    const t = G.track(r.g.map((p) => [p[1], p[0]])), z = ground(t, r.h || r.g.map((p) => p[2]), !!r.h), sum = (o, re) => Object.entries(o).reduce((s, [k, v]) => s + (re.test(k) ? v : 0), 0);
    const paved = sum(r.sf, PAVED), soft = sum(r.sf, SOFT), all = Object.values(r.hw).reduce((s, v) => s + v, 0), file = `first-ranger_${ride ? 'ride_' : ''}${id}_${r.id}_${Math.round(t.len / 1000)}km.gpx`;
    const stops = r.stops.map((s, i) => ({ n: s.n, ll: s.ll, km: i ? pass(t, s.ll) : 0, ...(s.b ? { b: s.b } : {}) })).sort((a, b) => a.km - b.km), line = G.encode(t.xy);
    routes.push({ id: r.id, name: r.n, tag: r.t, best: r.best, note: r.note, get: r.get, km: +(t.len / 1000).toFixed(2), gain: Math.round(G.climb(z, 3)), off: +(sum(r.hw, FOOT) / all * 100).toFixed(0), paved: paved + soft > all * 0.3 ? +(paved / (paved + soft) * 100).toFixed(0) : null, steps: Math.round(r.steps || 0), file, shape: G.thumb(t.xy, 34, 26, 2), line, z: z.map((v) => +v.toFixed(1)), stops, wc: r.wc.map((w) => [w[0], w[1], w[2], w[3]]),
      // only for routes made with route.mjs: the type of road along the line, and the steepest part
      ...(r.way ? { way: r.way, steep: steepest(z, t.len) } : {}), ...(r.drive ? { drive: r.drive } : {}), ...(r.only ? { only: true } : {}), ...onStrava(`${sport}/${id}/${r.id}`, t, z) });
    const title = `${r.n}, ${src.name}`, link = `${ride ? 'ride/' : ''}${id}/${r.id}`;
    out.set(path.join('gpx', file), gpx(title, r.t, link, ride, t, z, stops));
    if (r.back && G.sides(t)) { // the other way round has a line of its own: see route.mjs
      const v = r.back, tb = G.track(v.g.map((p) => [p[1], p[0]])), zb = ground(tb, v.g.map((p) => p[2])), fb = file.replace(/_\d+km\.gpx$/, `_${G.sides(t)[1].toLowerCase().replace(/ /g, '_')}_${Math.round(tb.len / 1000)}km.gpx`), km = stops.map((s, i) => i ? pass(tb, s.ll) : 0);
      routes[routes.length - 1].back = { km: +(tb.len / 1000).toFixed(2), gain: Math.round(G.climb(zb, 3)), file: fb, line: G.encode(tb.xy), z: zb.map((h) => +h.toFixed(1)), stops: km, wc: v.wc.map((w) => w.slice(0, 4)), way: v.way, steep: steepest(zb, tb.len), ...(SEG[`${sport}/${id}/${r.id}/back`] ? { seg: SEG[`${sport}/${id}/${r.id}/back`] } : {}) };
      out.set(path.join('gpx', fb), gpx(title, r.t, link + '/reverse', ride, tb, zb, stops.map((s, i) => ({ ...s, km: km[i] })).sort((p, q) => p.km - q.km)));
    }
  }
  // parks out of town do not move the city on the map
  const b = G.bounds(src.routes.filter((r) => !r.drive).flatMap((r) => r.g.map((p) => [p[1], p[0]])));
  cities.push({ id, name: src.name, st: src.st, hub: src.hub, c: [+((b[0] + b[2]) / 2).toFixed(3), +((b[1] + b[3]) / 2).toFixed(3)], routes: routes.map((r) => ({ id: r.id, name: r.name, km: r.km, shape: r.shape, stops: r.stops.map((s) => s.n) })) });
  out.set(path.join('data', ride ? 'ride' : '', id + '.json'), JSON.stringify({ id, routes }) + '\n');
}
out.set(path.join('data', 'cities.json'), JSON.stringify({ checked: ORDER.checked, zones: ORDER.zones, cities: sets.run, ride: { cities: sets.ride } }) + '\n');
if (existsSync(path.join(SRC, '_kom.json'))) out.set(path.join('data', 'kom.json'), JSON.stringify(targets(JSON.parse(readFileSync(path.join(SRC, '_kom.json'), 'utf8')))) + '\n');

let bad = 0;
for (const dir of ['data', path.join('data', 'ride'), 'gpx']) {
  mkdirSync(path.join(HERE, dir), { recursive: true });
  for (const f of readdirSync(path.join(HERE, dir))) if (/\./.test(f) && !out.has(path.join(dir, f))) { if (check) { bad++; console.error('stale', dir + '/' + f); } else rmSync(path.join(HERE, dir, f)); }
}
for (const [f, s] of out) {
  const p = path.join(HERE, f);
  if (existsSync(p) && readFileSync(p, 'utf8').replace(/\r\n/g, '\n') === s) continue;
  bad++; if (check) console.error('differs', f); else writeFileSync(p, s);
}
console.log(Object.entries(sets).map(([k, c]) => `${k}: ${c.length} cities, ${c.reduce((s, v) => s + v.routes.length, 0)} routes`).join('; ') + `; ${out.size} files` + (check ? (bad ? `, ${bad} out of date` : ', all current') : `, ${bad} written`));
process.exitCode = bad ? 1 : 0;
