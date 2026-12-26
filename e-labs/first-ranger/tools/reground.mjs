// Heights for the first running routes, whose lines came without them: ground data every 25 m, bridges drawn
// straight from end to end. Writes `h` (evenly spaced heights) into tools/source/<city>.json. Run once per new line.
//   node e-labs/first-ranger/tools/reground.mjs [city ...]     FR_CACHE as in route.mjs
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { heights, decks, PEAKS } from './ground.mjs';
import { get, OVERPASS } from './net.mjs';
const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'source'), G = createRequire(import.meta.url)('../js/geo.js');
const CACHE = process.env.FR_CACHE || path.join(os.tmpdir(), 'first-ranger-cache'); mkdirSync(CACHE, { recursive: true });
const want = process.argv.slice(2), D = (a, b) => G.dist([a[1], a[0]], [b[1], b[0]]);
const todo = readdirSync(SRC).filter((f) => /^[a-z].*\.json$/.test(f) && (!want.length || want.includes(f.slice(0, -5))));
await Promise.all([0, 1].map(async () => { while (todo.length) {
  const f = path.join(SRC, todo.shift()), src = JSON.parse(readFileSync(f, 'utf8')), list = src.routes.filter((r) => !r.fine); if (!list.length) continue;
  // bridges near any of the routes, one question per city
  const near = new Set(); for (const r of list) { const t = G.track(r.g.map((p) => [p[1], p[0]])); for (let d = 0; d <= t.len; d += 150) { const p = G.at(t, d); near.add(p[1].toFixed(3) + ',' + p[0].toFixed(3)); } }
  const q = `[out:json][timeout:60];(${[...near].reduce((a, p, i) => { if (i % 60 === 0) a.push([]); a[a.length - 1].push(p); return a; }, []).map((c) => `way[highway][bridge][bridge!=no](around:130,${c.join(',')});`).join('')});out geom qt;`;
  const ways = JSON.parse(await get(OVERPASS, 'data=' + encodeURIComponent(q), (s) => s.startsWith('{') && !/"remark": "runtime error/.test(s))).elements.filter((e) => e.geometry).map((e) => G.track(e.geometry.map((p) => [p.lon, p.lat]))).filter((t) => t.len > 12);
  for (const r of list) {
    const t = G.track(r.g.map((p) => [p[1], p[0]])), n = Math.max(24, Math.round(t.len / 25)), pts = Array.from({ length: n + 1 }, (_, i) => { const p = G.at(t, i / n * t.len); return [+p[1].toFixed(6), +p[0].toFixed(6), 0]; });
    (await heights(pts, CACHE)).forEach((h, i) => { pts[i][2] = h; });
    const on = pts.map((p, i) => { if (!i) return false; const a = G.bearing([pts[i - 1][1], pts[i - 1][0]], [p[1], p[0]]); return ways.some((w) => { if (Math.abs(w.xy[0][1] - p[0]) > 0.03) return false; const o = G.nearest(w, [p[1], p[0]]); if (o.off > 9) return false; const b = G.bearing(G.at(w, o.d - 8), G.at(w, o.d + 8)); return Math.abs(((a - b + 270) % 180) - 90) < 30; }); });
    const k = decks(pts, on, D, PEAKS); r.h = pts.map((p) => +p[2].toFixed(1)); r.g = r.g.map((p) => [p[0], p[1]]);
    console.log(`${src.name}, ${r.n}: ${Math.min(...r.h).toFixed(0)} to ${Math.max(...r.h).toFixed(0)} m, ${k} bridges`);
  }
  delete src.terrain; writeFileSync(f, JSON.stringify(src) + '\n');
} }));
