import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { riderOf, positionOf, recommend, GRIPS } from '../js/model/bikefit.js';
import { ride, centre, BODY, G } from '../js/model/pedal.js';
import { SEGMENTS } from '../../stride-lab/src/engine/types.js';

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url))), doc = json('../data/fit/bikefit.json'), geom = json('../data/geometry.json');
/** The same file before the rider was filmed: body lengths from height alone. */
const bare = structuredClone(doc); for (const k of ['thigh_mm', 'shank_mm', 'trunk_mm', 'upper_arm_mm', 'forearm_mm', 'elbow_deg', 'hip_back_mm', 'hip_up_mm']) Object.assign(bare.rider[k], { value: null }); Object.assign(bare.rider, { elbow_by_grip: null, hip_wave_mm: null, ankling: null });
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m ?? ''} ${a} vs ${b}`), max = (q, k) => Math.max(...q.steps.map((s) => s[k])), min = (q, k) => Math.min(...q.steps.map((s) => s[k]));
const on = (over = {}, shoe = 'cleated', from = doc) => { const b = doc.bikes.synapse, m = { ...Object.fromEntries(Object.entries(b.measures).map(([k, v]) => [k, v.value])), ...over.m }; return { r: riderOf(from, shoe, over.rider), pos: positionOf(m, geom, b.saddle_length_mm) }; };
const me = (o = {}) => ({ mass: 75, power: 150, cadence: 80, ...o });

test('pedal: the cranks receive the power asked for, and the joints produce it', () => {
  const { r, pos } = on();
  for (const power of [50, 150, 300]) for (const cadence of [50, 80, 110]) for (const flat of [false, true]) { const m = ride(pos, r, 170, me({ power, cadence, flat })).mean, t = `${power} W ${cadence} rpm ${flat}`; near(m.power, power, 0.5, t); near(m.work.hip + m.work.knee + m.work.ankle + m.work.body, power, 0.03 * power + 1.5, 'joints ' + t); assert.ok(Math.abs(m.work.body) < 0.12 * power + 3, 'little passes through the hip ' + m.work.body); }
});
test('pedal: saddle, feet and hands carry exactly the body weight', () => {
  const { r, pos } = on();
  for (const g in GRIPS) { const m = ride(pos, r, 170, me(), g).mean; near(m.saddle + m.feet + m.handsUp, 75 * G, 1e-6, g); assert.ok(m.saddle > 0 && m.feet > 0 && m.hands >= 0); }
});
test('pedal: peak joint moments against ten measured amateurs: ankle near, hip about 70 %, knee a third to a half', () => {
  // Martin-Sosa et al. 2025, Table 1, 67.9 kg, 1.74 m, 90 rpm: largest hip extension, knee extension, knee flexion and plantarflexion moment. The shares are what the app states.
  const data = { 170: [60.35, 32.43, 30.84, 21.16], 240: [81.19, 51.07, 41.91, 28.76], 310: [110.98, 58.55, 53.9, 40] }, share = [[0.62, 0.85], [0.28, 0.5], [0.42, 0.65], [0.75, 1.1]];
  const { r, pos } = on({ rider: { height_mm: 1740 }, m: { saddle_height: 690 } }, 'cleated', bare), p = recommend(pos, r, 170, doc.targets); let last = 0;
  for (const P in data) { const q = ride(p, r, 170, { mass: 67.9, power: +P, cadence: 90 }), v = [max(q, 'hip'), max(q, 'knee'), -min(q, 'knee'), max(q, 'ankle')]; v.forEach((x, i) => assert.ok(x / data[P][i] >= share[i][0] && x / data[P][i] <= share[i][1], `${P} W, moment ${i}: ${x} against ${data[P][i]}`)); assert.ok(min(q, 'hip') > -6, 'the hip does not pull the leg up'); assert.ok(v[0] > last); last = v[0]; }
});
test('pedal: the push is down and forward of the top, and the rising foot rests on the pedal', () => {
  const { r, pos } = on(), q = ride(pos, r, 170, me()), top = q.steps.reduce((a, b) => (b.eff > a.eff ? b : a));
  assert.ok(top.th >= 80 && top.th <= 120, `best push at ${top.th}`); for (const s of q.steps) { if (s.size > 60) assert.ok(s.force[1] < 0, `pushes down at ${s.th}`); if (s.th > 270 && s.th < 330) assert.ok(s.eff < 0); }
  const jump = q.steps.map((s, i) => Math.abs(s.size - q.steps[(i + 1) % q.n].size)); assert.ok(Math.max(...jump) < 40, 'no steps in the force');
});
test('pedal: a more upright grip takes load off the hands', () => {
  const { r, pos } = on(), h = (g) => ride(pos, r, 170, me(), g).mean.hands; assert.ok(h('tops') < h('hoods') && h('hoods') < h('drops'));
});
test('pedal: more power moves weight from the saddle to the feet', () => { const { r, pos } = on(), a = ride(pos, r, 170, me({ power: 80 })).mean, b = ride(pos, r, 170, me({ power: 250 })).mean; assert.ok(b.feet > a.feet && b.saddle < a.saddle); });
test('pedal: the body is the one Stride Lab weighs', () => {
  const of = (id) => SEGMENTS.filter((s) => s.id === id || s.id === id + 'L')[0];
  for (const k of ['thigh', 'shank', 'foot']) { const s = of(k); assert.ok(s, k); near(BODY[k][0], s.mass, 1e-9, k); near(BODY[k][1], s.com, 1e-9, k); }
  near(BODY.head[0] + BODY.trunk[0] + 2 * ['upper', 'fore', 'hand', 'thigh', 'shank', 'foot'].reduce((q, k) => q + BODY[k][0], 0), 1, 1e-9, 'whole body');
});
test('pedal: the centre of mass sits over the saddle and the cranks', () => { const { r, pos } = on(), q = ride(pos, r, 170, me()), c = centre(pos, r, me(), q.segs, 0).body.map((v) => v * 1000); assert.ok(c[0] > pos.sx && c[0] < 100 && c[1] > pos.sy && c[1] < pos.sy + 350, c.join()); });
test('pedal: the owner\'s own numbers are marked as his, the effort as assumed', () => {
  assert.deepEqual([doc.rider.height_mm, doc.rider.inseam_mm, doc.rider.mass_kg].map((v) => [v.value, v.confidence]), [[1670, 'C'], [790, 'C'], [75, 'C']]); assert.deepEqual([doc.effort.power_w.confidence, doc.effort.cadence_rpm.confidence], ['M', 'L'], 'power is assumed, cadence was filmed');
});
