// Builds data/*.json and gpx/*.gpx from tools/source/<city>.json.
//   node e-labs/first-ranger/tools/build.mjs [--check]
// Source files hold the routed lines ([lat, lon, height]), the stops and the notes. Heights come
// from terrain data that includes buildings and trees, so they are cleaned here before use.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), SRC = path.join(HERE, 'tools/source');
const G = createRequire(import.meta.url)('../js/geo.js'), check = process.argv.includes('--check');
const ORDER = JSON.parse(readFileSync(path.join(SRC, '_order.json'), 'utf8'));
const x = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const out = new Map();

/** Ground height every ~50 m: a low percentile over 500 m drops towers and bridges, then two smoothing passes.
 *  `terrain` in a city's source file sets the window: "flat" 1.2 km, where towers would otherwise read as
 *  hills, "steep" 300 m, which keeps short climbs. */
export function ground(t, z, terrain) {
  const flat = terrain === 'flat', steep = terrain === 'steep';
  const n = Math.max(12, Math.round(t.len / 50)), raw = [];
  let k = 0;
  for (let i = 0; i <= n; i++) {
    const d = i / n * t.len;
    while (k < t.m.length - 2 && t.m[k + 1] < d) k++;
    const f = (d - t.m[k]) / (t.m[k + 1] - t.m[k] || 1); raw.push(z[k] + (z[k + 1] - z[k]) * Math.min(1, Math.max(0, f)));
  }
  const win = (a, r, f) => a.map((_, i) => f(a.slice(Math.max(0, i - r), i + r + 1)));
  const low = win(raw, flat ? 12 : steep ? 3 : 5, (w) => { const s = [...w].sort((p, q) => p - q); return s[Math.floor((s.length - 1) * (flat ? 0.2 : steep ? 0.45 : 0.35))]; });
  const mean = (w) => w.reduce((s, v) => s + v, 0) / w.length;
  return win(win(low, steep ? 2 : 3, mean), steep ? 1 : 2, mean);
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

const cities = [];
for (const id of ORDER.cities) {
  const src = JSON.parse(readFileSync(path.join(SRC, id + '.json'), 'utf8')), routes = [];
  for (const r of src.routes) {
    const t = G.track(r.g.map((p) => [p[1], p[0]])), z = ground(t, r.g.map((p) => p[2]), src.terrain), sum = (o, re) => Object.entries(o).reduce((s, [k, v]) => s + (re.test(k) ? v : 0), 0);
    const paved = sum(r.sf, PAVED), soft = sum(r.sf, SOFT), all = Object.values(r.hw).reduce((s, v) => s + v, 0), file = `first-ranger_${id}_${r.id}_${Math.round(t.len / 1000)}km.gpx`;
    const stops = r.stops.map((s, i) => ({ n: s.n, ll: s.ll, km: i ? pass(t, s.ll) : 0, ...(s.b ? { b: s.b } : {}) })).sort((a, b) => a.km - b.km), line = G.encode(t.xy);
    routes.push({ id: r.id, name: r.n, tag: r.t, best: r.best, note: r.note, get: r.get, km: +(t.len / 1000).toFixed(2), gain: Math.round(G.climb(z, 3)), off: +(sum(r.hw, FOOT) / all * 100).toFixed(0), paved: paved + soft > all * 0.3 ? +(paved / (paved + soft) * 100).toFixed(0) : null, steps: Math.round(r.steps || 0), file, shape: G.thumb(t.xy, 34, 26, 2), line, z: z.map((v) => +v.toFixed(1)), stops, wc: r.wc.map((w) => [w[0], w[1], w[2], w[3]]) });
    // the file runners take: points at most 40 m apart, stops as waypoints
    const pts = []; for (let i = 0; i < t.xy.length - 1; i++) { const L = t.m[i + 1] - t.m[i], n = Math.max(1, Math.ceil(L / 40)); for (let j = 0; j < n; j++) pts.push([G.at(t, t.m[i] + L * j / n), t.m[i] + L * j / n]); }
    pts.push([t.xy[t.xy.length - 1], t.len]);
    const title = `${r.n}, ${src.name}`;
    out.set(path.join('gpx', file), [`<?xml version="1.0" encoding="UTF-8"?>`, `<gpx version="1.1" creator="First Ranger, johanncardenas.com" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">`,
      `<metadata><name>${x(title)}</name><desc>${x(r.t)}</desc><link href="https://www.johanncardenas.com/e-labs/first-ranger/#${id}/${r.id}"><text>First Ranger</text></link><copyright author="OpenStreetMap contributors"><license>https://www.openstreetmap.org/copyright</license></copyright></metadata>`,
      ...stops.map((s) => `<wpt lat="${s.ll[0].toFixed(5)}" lon="${s.ll[1].toFixed(5)}"><name>${x(s.n)}</name><desc>${x('km ' + s.km.toFixed(1) + (s.b ? '. ' + s.b : ''))}</desc></wpt>`),
      `<trk><name>${x(title)}</name><type>running</type><trkseg>`, ...pts.map(([p, d]) => `<trkpt lat="${p[1].toFixed(5)}" lon="${p[0].toFixed(5)}"><ele>${G.height(z, t.len, d).toFixed(1)}</ele></trkpt>`), `</trkseg></trk>`, `</gpx>`, ``].join('\n'));
  }
  const b = G.bounds(src.routes.flatMap((r) => r.g.map((p) => [p[1], p[0]])));
  cities.push({ id, name: src.name, st: src.st, hub: src.hub, c: [+((b[0] + b[2]) / 2).toFixed(3), +((b[1] + b[3]) / 2).toFixed(3)], routes: routes.map((r) => ({ id: r.id, name: r.name, km: r.km, shape: r.shape, stops: r.stops.map((s) => s.n) })) });
  out.set(path.join('data', id + '.json'), JSON.stringify({ id, routes }) + '\n');
}
out.set(path.join('data', 'cities.json'), JSON.stringify({ checked: ORDER.checked, cities }) + '\n');

let bad = 0;
for (const dir of ['data', 'gpx']) {
  mkdirSync(path.join(HERE, dir), { recursive: true });
  for (const f of readdirSync(path.join(HERE, dir))) if (!out.has(path.join(dir, f))) { if (check) { bad++; console.error('stale', dir + '/' + f); } else rmSync(path.join(HERE, dir, f)); }
}
for (const [f, s] of out) {
  const p = path.join(HERE, f);
  if (!check) writeFileSync(p, s); else if (!existsSync(p) || readFileSync(p, 'utf8').replace(/\r\n/g, '\n') !== s) { bad++; console.error('differs', f); }
}
console.log(`${cities.length} cities, ${cities.reduce((s, c) => s + c.routes.length, 0)} routes, ${out.size} files` + (check ? (bad ? `, ${bad} out of date` : ', all current') : ' written'));
process.exitCode = bad ? 1 : 0;
