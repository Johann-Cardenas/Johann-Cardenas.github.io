// node --test e-labs/first-ranger/tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), G = createRequire(import.meta.url)('../js/geo.js');
const seen = new Map(), read = (f) => { if (!seen.has(f)) seen.set(f, JSON.parse(readFileSync(path.join(HERE, f), 'utf8'))); return seen.get(f); };
const K = createRequire(import.meta.url)('../js/sky.js'), index = read('data/cities.json');
const open = (list, sport, dir) => list.flatMap((c) => read(`data/${dir}${c.id}.json`).routes.map((r) => ({ c, r, sport, t: G.track(G.decode(r.line)) })));
const runs = open(index.cities, 'run', ''), rides = open(index.ride.cities, 'ride', 'ride/'), all = [...runs, ...rides];
const source = (x) => read(`tools/source/${x.sport === 'ride' ? 'ride/' : ''}${x.c.id}.json`).routes.find((r) => r.id === x.r.id);

test('line format survives a round trip', () => {
  const p = [[-77.02395, 38.90205], [-77.03, 38.9], [-122.4783, 37.81991]];
  assert.deepEqual(G.decode(G.encode(p)), p);
});
test('distance, position and nearest agree', () => {
  const t = G.track([[-77, 38.9], [-77, 38.91], [-76.99, 38.91]]);
  assert.ok(Math.abs(t.len - 1977) < 5, String(t.len));
  const p = G.at(t, 700), n = G.nearest(t, p);
  assert.ok(Math.abs(n.d - 700) < 1 && n.off < 0.5);
  assert.equal(G.climb([0, 1, 0, 1, 0], 3), 0);
  assert.equal(G.climb([0, 10, 4, 12], 3), 18);
});
test('runs are 5 to 21.2 km, rides 17.5 to 130 km, and all return to their start unless they say otherwise', () => {
  for (const { c, r, t, sport } of all) {
    const id = `${sport}/${c.id}/${r.id}`, [min, max] = sport === 'ride' ? [17500, 130000] : [5000, 21200];
    assert.ok(t.len >= min && t.len <= max, `${id} ${t.len}`);
    assert.ok(Math.abs(t.len / 1000 - r.km) < Math.max(0.02, r.km * 0.004), `${id} length`); // stored to 1 m, which adds a little on lines with many points
    const gap = G.dist(t.xy[0], t.xy[t.xy.length - 1]);
    assert.ok(gap < 130 || /point to point/i.test(r.tag + r.note), `${id} ends ${Math.round(gap)} m from its start`);
  }
});
test('no jumps in the line', () => {
  for (const { c, r, t } of all) for (let i = 1; i < t.m.length; i++) assert.ok(t.m[i] - t.m[i - 1] < 2000, `${c.id}/${r.id} jumps ${Math.round(t.m[i] - t.m[i - 1])} m at km ${(t.m[i] / 1000).toFixed(1)}`);
});
test('stops lie on the route, in order, with notes', () => {
  for (const { c, r, t } of all) {
    const id = `${c.id}/${r.id}`;
    assert.ok(r.stops.length >= 3, `${id} has ${r.stops.length} stops`);
    assert.ok(r.name && r.tag && r.best && r.note && r.get, `${id} is missing text`);
    let last = -1;
    for (const s of r.stops) {
      const off = G.nearest(t, [s.ll[1], s.ll[0]]).off;
      assert.ok(off <= 260, `${id} ${s.n} is ${Math.round(off)} m away`);
      assert.ok(s.km >= last - 0.001, `${id} ${s.n} is out of order`); last = s.km;
    }
  }
});
test('routes of a city differ from each other', () => {
  for (const c of [...index.cities, ...index.ride.cities]) {
    const list = all.filter((x) => x.c === c);
    for (const a of list) for (const b of list) {
      if (a === b) continue;
      let same = 0, n = 0;
      for (let d = 0; d < a.t.len; d += 100) { n++; if (G.nearest(b.t, G.at(a.t, d)).off < 25) same++; }
      // a longer route may contain most of a shorter one, not the other way round
      if (a.t.len >= b.t.len) assert.ok(same / n < 0.7, `${c.id}: ${Math.round(same / n * 100)}% of ${a.r.id} is on ${b.r.id}`);
    }
  }
});
test('every GPX file exists, is well formed and matches its route', () => {
  const files = new Set(readdirSync(path.join(HERE, 'gpx')));
  const both = all.flatMap((x) => x.r.back ? [x, { ...x, r: { ...x.r, file: x.r.back.file }, t: G.track(G.decode(x.r.back.line)) }] : [x]);
  for (const { r, t, sport } of both) {
    assert.ok(files.delete(r.file), r.file);
    const s = readFileSync(path.join(HERE, 'gpx', r.file), 'utf8'), pts = [...s.matchAll(/<trkpt lat="([-\d.]+)" lon="([-\d.]+)"><ele>[-\d.]+<\/ele>/g)].map((m) => [+m[2], +m[1]]);
    assert.ok(Math.abs(G.track(pts).len - t.len) < 25, `${r.file} length`);
    assert.equal((s.match(/<wpt /g) || []).length, r.stops.length);
    assert.match(s, sport === 'ride' ? /<type>cycling<\/type>/ : /<type>running<\/type>/, r.file);
    assert.ok(s.trimEnd().endsWith('</gpx>') && !/&(?!amp;|lt;|gt;|quot;)/.test(s), r.file);
  }
  assert.equal(files.size, 0, 'extra files: ' + [...files]);
});
test('generated files are current', () => {
  assert.ok(existsSync(path.join(HERE, 'tools/source/_order.json')));
  execFileSync(process.execPath, [path.join(HERE, 'tools/build.mjs'), '--check'], { stdio: 'pipe' });
});
test('no course uses a freeway or an expressway', () => {
  // some runs follow the sidewalk of a wide avenue or bridge, which counts as `trunk`
  for (const x of all) { const hw = source(x).hw; if (hw) assert.deepEqual(Object.keys(hw).filter((k) => (x.sport === 'ride' ? /motorway|trunk/ : /motorway/).test(k)), [], `${x.c.id}/${x.r.id}`); }
  for (const x of rides) assert.ok(source(x).hw && x.r.way, `${x.c.id}/${x.r.id} has no road types`);
});
test('rides stay off busy roads: 11% at most', () => {
  for (const { c, r } of rides) { let from = 0, busy = 0; for (const [k, to] of r.way) { if (k === 'b') busy += to - from; from = to; } assert.ok(busy / r.km <= 0.11, `${c.id}/${r.id} ${(busy / r.km * 100).toFixed(1)}%`); }
});
test('the way back of a ride is a real way back', () => {
  assert.ok(rides.some((x) => x.r.back));
  for (const { c, r, t } of rides) {
    if (!r.back) continue;
    const id = `${c.id}/${r.id}`, b = G.track(G.decode(r.back.line)), sides = G.sides(t);
    assert.ok(sides && !r.only, id); assert.ok(b.len < t.len * 1.25 && b.len > t.len * 0.8, `${id} ${b.len}`);
    assert.ok(G.dist(b.xy[0], t.xy[0]) < 130 && G.dist(b.xy[b.xy.length - 1], t.xy[0]) < 130, id);
    assert.equal(r.back.stops.length, r.stops.length); assert.ok(r.back.file.includes('_' + sides[1].toLowerCase().replace(/ /g, '_') + '_'), r.back.file);
    if (G.spin(t) && G.spin(b)) assert.equal(G.spin(b), -G.spin(t), id);
  }
});
test('Strava segments lie within their course', () => {
  const lists = all.flatMap((x) => [[x, x.r.seg, x.r.km], ...(x.r.back ? [[x, x.r.back.seg, x.r.back.km]] : [])]).filter((l) => l[1]);
  assert.ok(lists.length >= 10);
  for (const [x, seg, km] of lists) for (const s of seg) assert.ok(/^\d+$/.test(s.id) && s.n && s.a >= 0 && s.b > s.a && s.b <= km + 0.05 && Math.abs(s.d) === 1, `${x.c.id}/${x.r.id} ${s.n}`);
});
test('parks reached by car say how far they are', () => {
  const far = runs.filter((x) => x.r.drive); assert.ok(far.length >= 8);
  for (const { r } of far) { assert.ok(r.drive >= 10 && r.drive <= 90, r.id); assert.match(r.get, /by car/, r.id); }
});
test('directions, climbs and a GPX file turned round', () => {
  const sq = [[-88, 40], [-88, 40.01], [-87.99, 40.01], [-87.99, 40], [-88, 40]], line = [[-88, 40], [-88, 40.05], [-88, 40]];
  assert.deepEqual(G.sides(G.track(sq)), ['Clockwise', 'Counterclockwise']); assert.deepEqual(G.sides(G.track([...sq].reverse())), ['Counterclockwise', 'Clockwise']);
  assert.equal(G.sides(G.track(line)), null); assert.deepEqual(G.sides(G.track([[-88, 40], [-88, 40.03], [-88, 40], [-88, 39.97], [-88, 40]])), ['North first', 'South first']);
  const z = Array.from({ length: 101 }, (_, i) => i < 40 ? 0 : i < 60 ? (i - 40) * 2 : 40), up = G.climbs(z, 5000);
  assert.equal(up.length, 1); assert.ok(Math.abs(up[0][0] - 2000) < 150 && Math.abs(up[0][1] - 3000) < 150 && Math.abs(up[0][2] - 4) < 0.6, String(up));
  const x = rides.find((q) => !q.r.back && !q.r.only) || runs[0], s = readFileSync(path.join(HERE, 'gpx', x.r.file), 'utf8'), pts = (q) => [...q.matchAll(/<trkpt lat="([-\d.]+)" lon="([-\d.]+)"/g)].map((m) => m[1] + ' ' + m[2]);
  assert.deepEqual(pts(G.reverseGpx(s, 'reversed', x.r.km)), pts(s).reverse());
});
test('the sun stands where it should', () => {
  const at = (iso, lat, lon) => K.sun(new Date(iso), lat, lon), noon = at('2026-06-21T17:52:00Z', 41.88, -87.63), dawn = at('2026-12-25T13:17:00Z', 41.88, -87.63);
  assert.ok(Math.abs(noon.alt - 71.6) < 1 && Math.abs(noon.az - 180) < 4, JSON.stringify(noon)); assert.ok(Math.abs(dawn.alt) < 1.5 && dawn.az > 115 && dawn.az < 127, JSON.stringify(dawn));
});
