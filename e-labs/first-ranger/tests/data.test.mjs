// node --test e-labs/first-ranger/tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), G = createRequire(import.meta.url)('../js/geo.js');
const read = (f) => JSON.parse(readFileSync(path.join(HERE, f), 'utf8'));
const index = read('data/cities.json'), all = index.cities.flatMap((c) => read(`data/${c.id}.json`).routes.map((r) => ({ c, r, t: G.track(G.decode(r.line)) })));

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
test('every route is 5 to 21.2 km and returns to its start unless it says otherwise', () => {
  for (const { c, r, t } of all) {
    const id = `${c.id}/${r.id}`;
    assert.ok(t.len >= 5000 && t.len <= 21200, `${id} ${t.len}`);
    assert.ok(Math.abs(t.len / 1000 - r.km) < 0.02, `${id} length`);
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
    assert.ok(r.stops.length >= 4, `${id} has ${r.stops.length} stops`);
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
  for (const c of index.cities) {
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
  for (const { c, r, t } of all) {
    assert.ok(files.delete(r.file), r.file);
    const s = readFileSync(path.join(HERE, 'gpx', r.file), 'utf8'), pts = [...s.matchAll(/<trkpt lat="([-\d.]+)" lon="([-\d.]+)"><ele>[-\d.]+<\/ele>/g)].map((m) => [+m[2], +m[1]]);
    assert.ok(Math.abs(G.track(pts).len - t.len) < 25, `${r.file} length`);
    assert.equal((s.match(/<wpt /g) || []).length, r.stops.length);
    assert.ok(s.trimEnd().endsWith('</gpx>') && !/&(?!amp;|lt;|gt;|quot;)/.test(s), r.file);
  }
  assert.equal(files.size, 0, 'extra files: ' + [...files]);
});
test('generated files are current', () => {
  assert.ok(existsSync(path.join(HERE, 'tools/source/_order.json')));
  execFileSync(process.execPath, [path.join(HERE, 'tools/build.mjs'), '--check'], { stdio: 'pipe' });
});
