// Finds which Strava segments lie on the courses and writes tools/source/_segments.json for build.mjs.
//   node e-labs/first-ranger/tools/segments.mjs <segments.json>
// The input stays out of the repository: [{ id, n, sport: "run" | "ride", line: [[lat, lon], ...] }], lines in riding
// direction. A segment counts when the course follows it from end to end; d is 1 in the direction of the course,
// -1 when it runs the other way. Positions belong to the current lines: run again after route.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'source'), G = createRequire(import.meta.url)('../js/geo.js');
const ORDER = JSON.parse(readFileSync(path.join(SRC, '_order.json'), 'utf8')), NEAR = 38, STEP = 20;
const segments = JSON.parse(readFileSync(process.argv[2], 'utf8')).map((s) => ({ ...s, t: G.track(s.line.map((p) => [p[1], p[0]])) })), out = {};
/** Follows segment s on track t from metre `from` in direction d; [from, to] in metres, or null. */
function follow(t, s, from, d) {
  let at = from, miss = 0, n = 0;
  for (let m = 0; m <= s.t.len; m += STEP) {
    const p = G.at(s.t, m); let best = 1e9, pos = at;
    for (let q = at - 40; q <= at + 90; q += 5) { const e = from + d * (q - from); if (e < 0 || e > t.len) continue; const o = G.dist(G.at(t, e), p); if (o < best - 0.5) { best = o; pos = q; } }
    n++; if (best > NEAR) miss++; at = pos;
  }
  const len = at - from, end = G.dist(G.at(t, Math.min(t.len, Math.max(0, from + d * len))), G.at(s.t, s.t.len));
  return miss / n < 0.08 && end < 55 && Math.abs(len / s.t.len - 1) < 0.12 ? (d > 0 ? [from, from + len] : [from - len, from]) : null;
}
for (const [sport, id] of [...ORDER.cities.map((c) => ['run', c]), ...ORDER.ride.map((c) => ['ride', c])]) {
  const src = JSON.parse(readFileSync(path.join(SRC, sport === 'ride' ? 'ride' : '', id + '.json'), 'utf8'));
  for (const r of src.routes) for (const [key, g] of [[`${sport}/${id}/${r.id}`, r.g], ...(r.back ? [[`${sport}/${id}/${r.id}/back`, r.back.g]] : [])]) {
    const t = G.track(g.map((p) => [p[1], p[0]])), hits = [];
    for (const s of segments) {
      if (s.sport !== sport) continue;
      // a full lap: the segment and the course are the same loop, wherever each one starts
      if (G.dist(G.at(s.t, 0), G.at(s.t, s.t.len)) < 150 && G.dist(G.at(t, 0), G.at(t, t.len)) < 100 && Math.abs(s.t.len / t.len - 1) < 0.06) {
        let on = 0, n = 0; for (let m = 0; m <= s.t.len; m += 40, n++) if (G.nearest(t, G.at(s.t, m)).off < NEAR) on++;
        if (on / n > 0.9) { hits.push({ id: s.id, n: s.n, a: 0, b: +(t.len / 1000).toFixed(2), d: G.spin(s.t) === G.spin(t) ? 1 : -1 }); continue; }
      }
      if (s.t.len > t.len * 1.02) continue; const p = G.at(s.t, 0), found = [];
      for (let q = 0, best = null; q <= t.len + 10; q += 10) { // every pass by the start of the segment
        const o = q <= t.len ? G.dist(G.at(t, q), p) : 1e9; if (o < NEAR + 10) { if (!best || o < best[1]) best = [q, o]; continue; }
        if (best) for (const d of [1, -1]) { const w = follow(t, s, best[0], d); if (w && !found.some((f) => f.d === d)) found.push({ id: s.id, n: s.n, a: +(w[0] / 1000).toFixed(2), b: +(w[1] / 1000).toFixed(2), d }); } best = null;
      }
      hits.push(...found);
    }
    if (hits.length) { out[key] = hits.sort((a, b) => a.a - b.a || a.b - b.b); console.log(`${key} ${(t.len / 1000).toFixed(1)} km: ` + hits.map((h) => `${h.n} ${h.a}-${h.b}${h.d < 0 ? ' (reverse)' : ''}`).join('; ')); }
  }
}
writeFileSync(path.join(SRC, '_segments.json'), JSON.stringify(out, null, 1) + '\n');
