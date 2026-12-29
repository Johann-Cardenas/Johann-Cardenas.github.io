// node --test e-labs/first-ranger/tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { predict, chance, curve, corners, targets } from '../tools/kom.mjs';
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), G = createRequire(import.meta.url)('../js/geo.js');
const read = (f) => JSON.parse(readFileSync(path.join(HERE, f), 'utf8')), src = read('tools/source/_kom.json'), out = read('data/kom.json'), me = src.me;
const line = (sport, m, rise, turn) => ({ sport, m, g: turn ? [[40.1, -88.2], [40.1 + m / 2 / 111195, -88.2], [40.1, -88.2]] : [[40.1, -88.2], [40.1 + m / 111195, -88.2]], z: [220, 220 + rise / 2, 220 + rise] });

test('the estimate follows the distance, the climb and the wind', () => {
  for (const sport of ['run', 'ride']) {
    const flat = predict(line(sport, 1000, 0), me);
    assert.ok(predict(line(sport, 1000, 20), me) > flat * 1.05, sport + ' uphill'); assert.ok(predict(line(sport, 1000, -20), me) < flat, sport + ' downhill');
    assert.ok(predict(line(sport, 5000, 0), me) > flat * 5, sport + ' further is slower');
  }
  assert.ok(Math.abs(predict(line('run', 1000, 0), me) - curve(me.run.good, 1000)) < 1);
  assert.ok(predict(line('ride', 2000, 0, true), me) > predict(line('ride', 2000, 0), me), 'no helpful wind there and back');
});
test('corners cost a rider time, bends do not', () => {
  const L = (g) => G.track(g.map((p) => [p[1], p[0]]));
  assert.equal(corners(L([[40.1, -88.2], [40.11, -88.2]])), 0); const c = corners(L([[40.1, -88.2], [40.105, -88.2], [40.105, -88.19]])); assert.ok(c > 2 && c < 4, String(c));
  assert.ok(corners(L([[40.1, -88.2], [40.105, -88.2], [40.108, -88.199]])) < 1);
});
test('the chance is a half when the estimate equals the record, and less certain on short segments', () => {
  assert.ok(Math.abs(chance(299.5, 300) - 0.5) < 0.01); assert.ok(chance(280, 300) > 0.9); assert.ok(chance(330, 300) < 0.05);
  assert.ok(chance(28, 30) < chance(280, 300));
});
test('the optimistic times are ahead of his best efforts, but not by much', () => {
  for (const sport of ['run', 'ride']) for (const [m, s] of me[sport].real) { const r = curve(me[sport].good, m) / s; assert.ok(r > 0.8 && r <= 1.03, `${sport} ${m} m ${r.toFixed(2)}`); }
});
test('KOM targets are ranked, near town and complete', () => {
  assert.equal(JSON.stringify(out), JSON.stringify(targets(src)));
  for (const sport of ['run', 'ride']) {
    const list = out.segments.filter((s) => s.sport === sport); assert.ok(list.length >= 15, sport + ' ' + list.length);
    list.forEach((s, i) => {
      const id = `${sport} ${s.id} ${s.n}`, t = G.track(G.decode(s.line));
      assert.ok(!i || s.p <= list[i - 1].p, id + ' order'); assert.ok(s.p >= 0.03 && s.p <= 1, id);
      assert.ok(Math.abs(t.len / s.m - 1) < 0.12, `${id} line ${Math.round(t.len)} for ${s.m} m`);
      assert.ok(G.dist(t.xy[0], [-88.22, 40.11]) < 45000, id + ' is far away');
      assert.ok(s.n && s.at && s.kom[0] > 0 && /^20\d\d-\d\d-\d\d$/.test(s.kom[1]), id);
      const v = s.m / s.kom[0]; assert.ok(sport === 'run' ? v < 10 : v < 20, `${id} ${v.toFixed(1)} m/s`);
      if (s.pr) { assert.ok(s.tries >= 1 && s.est <= s.pr[0], id + ' own time'); }
    });
  }
  assert.equal(new Set(out.segments.map((s) => s.id)).size, out.segments.length);
});
test('no names of other athletes are kept', () => {
  const keys = new Set(['id', 'n', 'sport', 'at', 'by', 'm', 'kom', 'athletes', 'efforts', 'pr', 'tries', 'last', 'g', 'z', 'note']);
  for (const s of src.segments) for (const k of Object.keys(s)) assert.ok(keys.has(k), k);
});
