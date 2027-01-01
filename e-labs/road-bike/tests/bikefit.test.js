import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { riderOf, leg, upperBody, evaluate, positionOf, measuresOf, stemFor, recommend, spread, turn, crossChecks, relaxed, asFilmed, barAt, GRIPS } from '../js/model/bikefit.js';
import { fit, } from '../js/model/derived.js';

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const doc = json('../data/fit/bikefit.json'), geom = json('../data/geometry.json'), T = doc.targets;
/** The same file before the rider was filmed: body lengths from height alone. */
const bare = structuredClone(doc); for (const k of ['thigh_mm', 'shank_mm', 'trunk_mm', 'upper_arm_mm', 'forearm_mm', 'elbow_deg', 'hip_back_mm', 'hip_up_mm']) Object.assign(bare.rider[k], { value: null }); Object.assign(bare.rider, { elbow_by_grip: null, hip_wave_mm: null, ankling: null });
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m ?? ''} ${a} vs ${b}`);
const at = (id, over = {}, from = doc) => { const b = doc.bikes[id], m = { ...Object.fromEntries(Object.entries(b.measures).map(([k, v]) => [k, v.value])), ...over }; return { b, m, g: { ...geom, ...b.geometry }, r: Object.assign(riderOf(from, b.shoe), { grips: b.grips }), pos: positionOf(m, { ...geom, ...b.geometry }, b.saddle_length_mm) }; };

test('fit: tape to position and back loses nothing', () => {
  for (const id of ['synapse', 'trainer']) { const { b, m, g, pos } = at(id), q = measuresOf(pos, g, b.saddle_length_mm, m.bb_floor); for (const k in q) near(q[k], m[k], 1e-6, k); }
});
test('fit: limbs keep their length through the whole turn', () => {
  const { r, pos, m } = at('synapse');
  for (let th = 0; th < 360; th += 7) { const l = leg(th, pos, r, m.crank); near(Math.hypot(l.K[0] - l.H[0], l.K[1] - l.H[1]), r.thigh, 1e-6); near(Math.hypot(l.A[0] - l.K[0], l.A[1] - l.K[1]), r.shank, 1e-6); near(Math.hypot(...l.P), m.crank, 1e-9); assert.ok(l.K[0] > Math.min(l.H[0], l.A[0]), 'the knee bends forward'); }
});
test('fit: arm and trunk reach the grip with the wanted elbow bend', () => {
  const { r, pos } = at('synapse');
  for (const g in GRIPS) { const u = upperBody(pos, r, g), d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]); near(d(u.H, u.S), r.trunk, 1e-6); near(d(u.S, u.E), r.upper, 1e-6); near(d(u.E, u.W), r.fore, 1e-6); const c = ((u.S[0] - u.E[0]) * (u.W[0] - u.E[0]) + (u.S[1] - u.E[1]) * (u.W[1] - u.E[1])) / r.upper / r.fore; near(180 - Math.acos(c) * 180 / Math.PI, r.elbows[g], 1e-4); assert.ok(u.E[1] < u.S[1]); }
});
test('fit: every change moves the angles the way a fitter expects', () => {
  const { r, pos, m } = at('synapse'), e = (d) => evaluate({ ...pos, ...d }, r, m.crank), a = e({});
  assert.ok(e({ sy: pos.sy + 10 }).knee < a.knee, 'higher saddle, straighter knee');
  assert.ok(e({ sx: pos.sx - 10 }).knee_front < a.knee_front, 'saddle back, knee back');
  assert.ok(e({ by: pos.by + 20 }).trunk > a.trunk, 'higher bar, more upright');
  assert.ok(e({ by: pos.by + 20 }).hip > a.hip, 'higher bar, more open hip');
  const g = (k) => evaluate(pos, r, m.crank, k).trunk; assert.ok(g('tops') > g('hoods') && g('hoods') > g('drops'));
});
test('fit: the recommendation lands in every range it steers, for riders of any size', () => {
  for (const id of ['synapse', 'trainer']) for (const h of [1550, 1680, 1850]) for (const dy of [-60, 0, 60]) {
    const k = h / 1680, { m, b, g } = at(id), pos = positionOf({ ...m, saddle_height: m.saddle_height * k + dy, bar_floor: m.bar_floor + (k - 1) * 620 }, g, b.saddle_length_mm), r = riderOf(bare, b.shoe, { height_mm: h }), q = recommend(pos, r, m.crank, T), e = evaluate(q, relaxed(r, T), m.crank), t = `${id} ${h} ${dy}`;
    near(e.knee, T.knee.aim, 0.2, `knee ${t}`); assert.ok(e.knee_front >= T.knee_front.lo - 0.5 && e.knee_front <= T.knee_front.hi + 0.5, `knee front ${e.knee_front}`); assert.ok(e.trunk >= T.trunk.lo - 0.2, `trunk ${t} ${e.trunk}`); assert.ok(e.elbow >= T.elbow.lo - 0.1, `elbow ${t} ${e.elbow}`); assert.ok(q.by >= pos.by - 1e-9, 'the bar is never lowered');
  }
});
test('fit: a position already in range is left alone', () => {
  for (const id of ['synapse', 'trainer']) { const { r, pos, m } = at(id), soft = relaxed(r, T), q = recommend(pos, soft, m.crank, T), again = recommend(q, soft, m.crank, T); for (const k in q) near(again[k], q[k], 0.5, `${id} ${k}`); }
});
test('fit: a rider who is upright enough keeps the bar', () => {
  const { pos, m, r } = at('synapse'), high = { ...pos, by: pos.by + 60 }, q = recommend(high, r, m.crank, T); assert.equal(q.by, high.by); assert.equal(q.bx, high.bx); assert.ok(evaluate(q, relaxed(r, T), m.crank).trunk >= T.trunk.aim - 0.1);
});
test('fit: a thicker sole raises the saddle', () => {
  const { pos, m } = at('synapse'), d = structuredClone(doc); d.shoes.thick = { ...d.shoes.cleated, stack_mm: d.shoes.cleated.stack_mm + 8 }; const h = (s) => recommend(pos, riderOf(d, s), m.crank, T).sy;
  near(h('thick') - h('cleated'), 8, 1.5);
});
test('fit: what is not measured widens the answer, and filming narrows it', () => {
  const { pos, m } = at('trainer'), wide = spread(pos, riderOf(bare, 'cleated'), m.crank, T), tight = spread(pos, riderOf(doc, 'cleated'), m.crank, T, doc.video.sigma);
  assert.ok(wide.sy > 20, `${wide.sy}`); assert.ok(tight.sy < wide.sy && tight.sy > 5, `${tight.sy} ${wide.sy}`);
});
test('fit: the rider drawn from the film has the angles that were filmed', () => {
  const { pos, m, r } = at('trainer');
  for (const [k, f] of Object.entries(doc.video.positions)) {
    const q = asFilmed(r, f, pos, f.hand), e = evaluate(pos, q, m.crank, 'filmed'), t = turn(pos, q, m.crank, 'filmed', 24), seat = !['off_saddle', 'standing'].includes(k); near(e.trunk, f.trunk, 0.5, `trunk ${k}`); near(e.elbow, f.elbow, 1, `elbow ${k}`);
    for (let i = 0; i < 24; i++) { near(t[i].knee, f.curves.knee[i], 0.05, `knee ${k} ${i}`); near(t[i].hip, f.curves.hip[i], seat ? 3 : 8, `hip ${k} ${i}`); const a = i * Math.PI / 12; near(leg(i * 15, pos, q, m.crank).H[1], f.hip_y[0] + f.hip_y[1] * Math.sin(a) + f.hip_y[2] * Math.cos(a), seat ? 2 * doc.rider.hip_up_mm.sigma : 20, `hip height ${k} ${i}`); }
  }
  const h = evaluate(pos, r, m.crank), f = doc.video.positions.hoods; near(h.knee, f.knee, 1, 'the tape and the film agree on the knee'); near(h.trunk, f.trunk, 1, 'and on the trunk');
});
test('fit: the first saddle step is right for every knee angle the film allows', () => {
  const { pos, m } = at('trainer'), r = riderOf(doc, 'cleated'), up = doc.bikes.trainer.plan.find((s) => s.key === 'saddle').d.sy, now = evaluate(pos, r, m.crank).knee, then = evaluate({ ...pos, sy: pos.sy + up }, r, m.crank).knee;
  assert.ok(now - 1.96 * doc.video.sigma.knee < T.knee.hi, 'the error reaches into the range, so the first step is a part of the way');
  assert.ok(then < now - 5); assert.ok(then - 1.96 * doc.video.sigma.knee >= T.knee.lo, `never too straight: ${then}`);
  assert.ok(recommend(pos, r, m.crank, T).sy - pos.sy > up, 'the target lies beyond it');
});
test('fit: the real stem of the last step lands near the target', () => {
  const { b: bike, pos, m, g } = at('trainer'), r = Object.assign(riderOf(doc, 'cleated'), { grips: bike.grips }), q = recommend(pos, r, m.crank, T), [sp, len, ang] = doc.bikes.trainer.plan.find((s) => s.stem).stem, b = barAt(g, sp, len, ang), e = evaluate({ ...q, ...b }, relaxed(r, T), m.crank);
  assert.ok([70, 90, 110].includes(len), 'a length that is sold at 35 degrees'); near(b.by, q.by, 15); near(b.bx, q.bx, 15); near(e.trunk, T.trunk.aim, 2);
});
test('fit: the drawn stem puts the bar where the position says', () => {
  for (const id of ['synapse', 'trainer']) { const { pos, g, b } = at(id), s = stemFor(pos, g, b.stem_deg ?? 6, b.spacers_mm), f = fit(g, { ...g.fit_defaults, ...s }); near(f.bar[0], pos.bx, 0.01); near(f.bar[1], pos.by, 0.01); const w = barAt(g, s.spacers_mm, s.stem_length_mm, s.stem_angle_deg); near(w.bx, pos.bx, 0.01); near(w.by, pos.by, 0.01); }
});
test('fit: the data file says what is known and from where', () => {
  for (const t of Object.values(T)) { assert.ok(t.source.length > 20 && /^https:/.test(t.url)); assert.ok(['S', 'M'].includes(t.confidence)); assert.ok(t.hi == null || t.hi > t.lo); }
  for (const b of Object.values(doc.bikes)) { assert.deepEqual(Object.keys(b.measures), Object.keys(doc.measures)); assert.ok(b.note && doc.shoes[b.shoe]); }
  for (const k in doc.rider) if ('value' in doc.rider[k] && doc.rider[k].value == null) assert.equal(doc.rider[k].confidence, 'M', k);
  assert.ok(T.trunk.lo >= 45, 'no aero position for a recreational rider');
  assert.doesNotMatch(JSON.stringify(doc), /\.(mov|mp4|m4v|hevc)\b/i, 'the video never enters the app');
  assert.equal(turn(at('synapse').pos, at('synapse').r, 170).length, 73); 
  assert.ok(!/filename|\/Users\/|IMG_/i.test(JSON.stringify(doc)), 'and neither does its name');
  const none = structuredClone(doc); none.rider.inseam_mm.value = null; const c = crossChecks(none, at('synapse').r, 170), k = crossChecks(doc, at('synapse').r, 170);
  for (const i of [1, 2]) { assert.equal(c[i].lo, null, 'no inseam, no number'); assert.ok(k[i].lo > 600 && k[i].hi < 760); }
});
