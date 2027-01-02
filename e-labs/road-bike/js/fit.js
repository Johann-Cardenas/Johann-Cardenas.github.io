// The Fit tab: the rider on either bike, the joint angles, and how far to move the saddle and the bar.
// Numbers come from data/fit/bikefit.json and from what is typed in the panel (kept in this browser only);
// the mathematics is js/model/bikefit.js. The owner's video is never part of the app, only the angles read from it.
import * as T from 'three';
import { S, esc, badge, status } from './app.js';
import { lineChart } from './charts.js';
import { ride, centre } from './model/pedal.js';
import { buildTrainer } from './geo/trainer.js';
import { riderOf, relaxed, asFilmed, leg, upperBody, positionOf, measuresOf, stemFor, barAt, evaluate, recommend, spread, crossChecks, turn, GRIPS } from './model/bikefit.js';

const KEY = 'roadbike-fit', rad = (d) => d * Math.PI / 180;
const SIGMA = { C: 2, S: 4, L: 15 }, PHOTO = { nose_behind: 20 };     // one standard deviation of a tape, published or photo figure, mm
const REF = { knee: 180, ankle: 180, knee_front: 90, hip: 0 };        // crank angle each number belongs to
const SCALE = { knee: [10, 70], knee_front: [-60, 80], hip: [35, 105], trunk: [20, 80], elbow: [0, 60], ankle: [-15, 35] };
const MINUS = '−', num = (v, d = 0) => (Math.abs(v) < 0.5 * 10 ** -d ? 0 : v).toFixed(d).replace('-', MINUS);

const F = { doc: null, bike: 'synapse', show: 'now', grip: 'hoods', page: 'position', th: 180, tries: {}, angles: true, dims: true, xray: false, forces: false, muscles: false, ghost: true, paths: false, film: 'hoods', step: 0, user: blank() };
function blank() { return { rider: {}, synapse: {}, trainer: {}, shoe: {}, effort: {} }; }
let rider = null, rig = null, base = null, flesh = null, mus = null, memo = {}, stageOn = false, timer = 0, sync = () => {};
export const view = F;

// ---- numbers ------------------------------------------------------------------------------------
const saveUser = () => { try { localStorage.setItem(KEY, JSON.stringify(F.user)); } catch { /* private mode */ } };
/** One tape measurement: typed here first, then the data file. */
function measure(bike, k) { const u = F.user[bike][k], d = F.doc.bikes[bike].measures[k]; return u != null ? { value: u, c: 'C' } : { value: d.value, c: d.confidence, s: d.sigma }; }
/** The frame of a bike: the trainer bike's own, over the Synapse's for whatever it does not state. */
const GEOM = {}; const geomOf = (bike) => (GEOM[bike] ??= { ...S.geom, ...F.doc.bikes[bike].geometry });
const shoeOf = (bike) => F.user.shoe[bike] ?? F.doc.bikes[bike].shoe;
/** Everything about one bike and the rider on it. Kept until something is changed: the stage asks for it every frame. */
const fresh = () => { memo = {}; };
function numbers(bike = F.bike) {
  if (memo[bike]) return memo[bike];
  const b = F.doc.bikes[bike], q = Object.fromEntries(Object.keys(F.doc.measures).map((k) => [k, measure(bike, k)])), m = Object.fromEntries(Object.entries(q).map(([k, v]) => [k, v.value]));
  const T = F.doc.targets, body = (shoe) => Object.assign(riderOf(F.doc, shoe, F.user.rider), { grips: b.grips, flat: shoe === 'flat' });
  const geom = geomOf(bike), r = body(shoeOf(bike)), rc = b.plan ? body('cleated') : r, rt = relaxed(rc, T), now = positionOf(m, geom, b.saddle_length_mm), target = recommend(now, rc, m.crank, T), sd = spread(now, rc, m.crank, T, F.doc.video?.sigma);
  const known = (...ks) => ks.every((k) => q[k].c !== 'M'), tape = (...ks) => Math.hypot(...ks.map((k) => q[k].s ?? ((q[k].c === 'L' && PHOTO[k]) || (SIGMA[q[k].c] ?? 0))));
  // the plan, one change on top of the other
  let p = { ...now }, soft = false; const plan = (b.plan ?? []).map((s) => { p = { ...p }; for (const k in s.d ?? {}) p[k] += s.d[k]; for (const k of s.to ?? []) p[k] = target[k]; if (s.stem) Object.assign(p, barAt(geom, ...s.stem)); soft ||= !!s.soft; return { ...s, pos: p, r: soft ? rt : rc }; });
  const clip = filmed(bike) && F.page === 'film' ? F.doc.video.positions[F.film] : null, step = F.show === 'step' ? plan[F.step] : null, tr = F.show === 'try' ? F.tries[bike] : null;
  const [shown, rs] = clip ? [now, asFilmed(r, clip, now, clip.hand)] : F.show === 'target' ? [target, rt] : step ? [step.pos, step.r] : tr ? [positionOf(tr, geom, b.saddle_length_mm), r] : [now, r];
  return memo[bike] = { bike, b, geom, q, m, r, rc, rt, rs, now, target, shown, sd, plan, clip, grip: clip ? 'filmed' : F.grip, crank: m.crank, known, tape, over: shown !== now, rides: {},
    targetM: { ...measuresOf(target, geom, b.saddle_length_mm, m.bb_floor), crank: m.crank } };
}
/** True for the bike that was filmed. */
const filmed = (bike) => F.doc.video?.bike === bike;
const effort = (k) => F.user.effort[k] ?? F.doc.effort[k].value, mass = () => F.user.rider.mass_kg ?? F.doc.rider.mass_kg.value;
const load = () => ({ mass: mass(), power: effort('power_w'), cadence: effort('cadence_rpm') });
/** Pedalling mechanics for 'now', 'target' or 'shown', hands on `grip`. */
function mech(n, which = 'shown', grip = n.grip) { const r = { now: n.r, target: n.rt, shown: n.rs }[which], o = { ...load(), flat: r.flat }, q = (n.rides[which + grip] ??= ride(n[which], r, n.crank, o, grip)); if (!q.peak) { q.peak = mus?.peaks(q.steps); q.o = o; } return q; }
/** The turn at any crank angle, between its steps. */
function stepAt(q, th) { const f = (((th % 360) + 360) % 360) / 360 * q.n, i = Math.floor(f) % q.n, k = f - Math.floor(f), a = q.steps[i], b = q.steps[(i + 1) % q.n], m = (x, y) => x + (y - x) * k; return { force: [m(a.force[0], b.force[0]), m(a.force[1], b.force[1])], size: m(a.size, b.size), eff: m(a.eff, b.eff), hip: m(a.hip, b.hip), knee: m(a.knee, b.knee), ankle: m(a.ankle, b.ankle) }; }
/** How far the saddle slides forward on its rails to reach a position: the post itself moves it back as it goes up. */
const rails = (n, p, from = n.now) => p.sx - from.sx + (p.sy - from.sy) / Math.tan(rad(n.geom.seat_angle_deg));
/** What to move, in millimetres: `d` with a 95 % range `e`; `d` is null while the bike's own position is not measured. */
function advice(n) {
  const sin = Math.sin(rad(n.geom.seat_angle_deg)), sa = n.known('saddle_height'), sx = sa && n.known('nose_behind'), ba = n.known('bar_floor', 'bb_floor');
  return [
    { key: 'height', label: 'Saddle height', d: sa ? n.targetM.saddle_height - n.m.saddle_height : null, e: 2 * Math.hypot(n.sd.sy / sin, n.tape('saddle_height')), dir: ['up', 'down'], aim: n.targetM.saddle_height, of: 'crank axle to saddle top' },
    { key: 'setback', label: 'Setback', d: sx ? n.targetM.nose_behind - n.m.nose_behind : null, e: 2 * Math.hypot(n.sd.sx, n.tape('nose_behind')), dir: ['back', 'forward'], aim: n.targetM.nose_behind, of: 'nose behind crank axle', more: n.bike === 'trainer' || sa ? ` The post leans back, so with the new height slide the saddle ${num(rails(n, n.target))} mm forward on its rails.` : '' },
    { key: 'bar', label: 'Bar height', d: ba ? n.targetM.bar_floor - n.m.bar_floor : null, e: 2 * Math.hypot(n.sd.by, n.tape('bar_floor', 'bb_floor')), dir: ['up', 'down'], aim: n.targetM.bar_floor - n.m.bb_floor - n.target.sy, of: 'bar above saddle' },
  ];
}

// ---- panel --------------------------------------------------------------------------------------
const seg = (attr, items, cur) => `<div class="rb-seg" style="display:flex">${items.map(([k, l, t]) => `<button style="flex:1" data-${attr}="${k}" aria-pressed="${String(k) === String(cur)}"${t ? ` title="${esc(t)}"` : ''}>${l}</button>`).join('')}</div>`;
function adviceHTML(n) {
  return `<div class="kpis three">${advice(n).map((a) => {
    const open = a.d == null, sure = !open && Math.abs(a.d) > a.e, none = !open && Math.abs(a.d) < 1;
    const tip = `Target: ${num(a.aim)} mm, ${a.of}. ± is the 95 % range, from how the bike was measured and ${F.doc.video ? 'the error of the filmed angles' : 'the body lengths that the video has not given yet'}.${a.more ?? ''}${!open && !sure && !none ? ' The change is smaller than that: do not move anything yet.' : ''}`;
    return `<div class="kpi fitk ${open ? 'open' : sure ? 'sure' : none ? '' : 'loose'}" title="${esc(tip)}"><span>${a.label}</span><b>${open ? 'Measure' : none ? 'Keep' : `${Math.round(Math.abs(a.d))} <i>mm ${a.dir[a.d > 0 ? 0 : 1]}</i>`}</b><small>${open ? `aim ${num(a.aim)} mm` : `± ${Math.round(a.e)} mm${sure || none ? '' : ', open'}`}</small></div>`;
  }).join('')}</div>`;
}
function anglesHTML(n) {
  const a = evaluate(n.now, n.r, n.crank, F.grip), b = evaluate(n.shown, n.rs, n.crank, F.grip), t = F.doc.targets;
  return Object.entries(t).map(([k, d]) => {
    const [lo, hi] = SCALE[k], x = (v) => Math.max(0, Math.min(100, (v - lo) / (hi - lo) * 100)), v = b[k], ok = v >= d.lo - 0.5 && v <= (d.hi ?? Infinity) + 0.5;
    const range = d.hi == null ? `from ${num(d.lo)}${d.unit}` : `${num(d.lo)} to ${num(d.hi)}${d.unit}`;
    return `<button class="frow" ${REF[k] != null ? `data-fth="${REF[k]}"` : ''} title="${esc(`Range ${range}. ${d.source}`)}"><span>${d.label}</span><i class="ftrack"><u style="left:${x(d.lo)}%;right:${100 - x(d.hi ?? hi)}%"></u>${n.over ? `<s style="left:${x(a[k])}%"></s>` : ''}<em class="${ok ? 'ok' : 'off'}" style="left:${x(v)}%"></em></i><b class="${ok ? '' : 'off'}">${num(v)}${d.unit.trim() === 'mm' ? '' : d.unit}</b></button>`;
  }).join('');
}
function gripHTML(n) {
  return `<div class="gain fitg">${Object.entries(GRIPS).map(([k, g]) => { const u = evaluate(n.shown, n.rs, n.crank, k), h = mech(n, 'shown', k).mean; return `<button data-fgrip="${k}" aria-pressed="${k === F.grip}" title="${esc(`Trunk from horizontal, and the push on both hands together (${num(100 * h.hands / h.weight)} % of body weight) at ${effort('power_w')} W. Less on the hands is easier to hold for long.`)}"><span>${g.label}</span><b>${num(u.trunk)}°</b><small>${num(h.hands)} N hands</small></button>`; }).join('')}</div>`;
}
const SHORT = { saddle_height: 'Saddle height', nose_behind: 'Nose behind axle', nose_to_bar: 'Nose to bar', bar_floor: 'Bar from floor' };
function dimsHTML(n) {
  const own = (k) => badge(n.q[k].c), rows = ['saddle_height', 'nose_behind', 'nose_to_bar', 'bar_floor'].map((k) => [SHORT[k], `${F.doc.measures[k].label}. ${F.doc.measures[k].how}`, n.m[k], n.targetM[k], own(k), n.q[k].c]);
  rows.push(['Bar above saddle', 'Height of the bar centre over the saddle top; negative is a drop.', n.now.by - n.now.sy, n.target.by - n.target.sy, '', n.known('bar_floor', 'bb_floor', 'saddle_height') ? 'L' : 'M']);
  const stem = (p) => { const s = stemFor(p, n.geom, n.b.stem_deg ?? 6, n.b.spacers_mm); return `${s.spacers_mm} + ${Math.round(s.stem_length_mm)}<br>${num(s.stem_angle_deg)}°`; };
  return `<table class="study fitt"><thead><tr><th>mm</th><th>Now</th><th>Target</th><th>Change</th></tr></thead><tbody>${rows.map(([l, how, a, b, tag, c]) => {
    const open = c === 'M', d = b - a;
    return `<tr title="${esc(how)}"><td>${l} ${tag}</td><td>${open ? '—' : num(a)}</td><td>${num(b)}</td><td class="${!open && Math.abs(d) >= 1 ? 'chg' : ''}">${open ? '—' : (d >= 0.5 ? '+' : '') + num(d)}</td></tr>`;
  }).join('')}<tr title="Headset spacers, stem length and stem angle that put the bar there on this frame. Worked out from the position, not read from the parts."><td>Spacers + stem</td><td>${n.known('bar_floor', 'nose_to_bar') ? stem(n.now) : '—'}</td><td>${stem(n.target)}</td><td></td></tr></tbody></table>`;
}
const LINES = { knee: ['var(--accent)', 'Knee bend'], hip: ['var(--indigo)', 'Hip opening'], ankle: ['var(--ink3)', 'Toe down'] };
const legend = (extra = '') => `<div class="legendrow">${Object.values(LINES).map(([c, l]) => `<span><i style="background:${c}"></i>${l}</span>`).join('')}<span title="${F.doc.targets.knee.lo} to ${F.doc.targets.knee.hi}° with the pedal down"><i style="background:var(--accent);opacity:.3;height:8px"></i>Knee range</span>${extra}</div>`;
const KNEE_BOX = () => ({ x0: 165, x1: 195, y0: F.doc.targets.knee.lo, y1: F.doc.targets.knee.hi, color: 'var(--accent)' });
function strokeHTML(n) {
  const p = turn(n.shown, n.rs, n.crank, F.grip), q = turn(n.now, n.r, n.crank, F.grip), x = ((F.th % 360) + 360) % 360, at = (k) => p[Math.round(x / 5)][k];
  const line = (src, k, color, o = {}) => ({ pts: src.map((v) => [v.th, v[k]]), color, ...o }), film = filmed(n.bike) && !n.over ? F.doc.video.positions[F.grip] : null;
  return `${seg('fth', [[0, 'Up'], [90, 'Forward'], [180, 'Down'], [270, 'Back']], String(x))}
    <div style="margin-top:8px">${lineChart({ w: 360, h: 190, xMin: 0, xMax: 360, yMin: -30, yMax: 140, xLabel: 'Right pedal from the top, °', yLabel: 'Joint angle, °', boxes: [KNEE_BOX()],
      series: [...(n.over ? [line(q, 'knee', 'var(--accent)', { dash: '3 4', width: 1.2 }), line(q, 'hip', 'var(--indigo)', { dash: '3 4', width: 1.2 })] : []), line(p, 'knee', 'var(--accent)'), line(p, 'hip', 'var(--indigo)'), line(p, 'ankle', 'var(--ink3)', { width: 1.5 })],
      marks: [...(film ? Object.keys(LINES).flatMap((k) => film.curves[k].map((y, i) => ({ x: i * 15, y, color: LINES[k][0], r: 2.2 }))) : []), ...Object.keys(LINES).map((k) => ({ x, y: at(k), color: LINES[k][0], r: k === 'ankle' ? 3 : 4 }))] })}</div>
    ${legend(film ? '<span title="Measured in the video, average of all turns. The line is the model.">Dots: filmed</span>' : n.over ? '<span>Dashed: now</span>' : '')}`;
}
/** The changes in the order to make them. A click puts the bike and the rider there. */
function planHTML(n) {
  if (!n.plan.length) return '';
  return `<div class="sec"><h2>Steps<em>${n.plan.length} changes</em></h2>${n.plan.map((s, i) => {
    const e = evaluate(s.pos, s.r, n.crank, 'hoods'), prev = i ? n.plan[i - 1].pos : n.now, dy = s.pos.sy - prev.sy, rest = s.key === 'saddle2';
    return `<button class="fstep" data-fstep="${i}" aria-pressed="${F.show === 'step' && F.step === i}" title="${esc(s.why)}"><i>${i + 1}</i><span><b>${rest ? `Saddle up ${num(dy)} mm more` : esc(s.do)}</b><small>${rest ? `5 mm at a time, ${num(rails(n, s.pos, prev))} mm forward on the rails` : esc(s.small)}</small></span><em>Knee ${num(e.knee)}°<br>Trunk ${num(e.trunk)}°</em></button>`;
  }).join('')}</div>`;
}
/** Ranges are for riding seated; trunk and elbow ranges are for the hands on top. Elsewhere a number is only a number. */
const JUDGE = { trunk: ['tops', 'hoods'], elbow: ['tops', 'hoods'], knee: ['tops', 'hoods', 'drops', 'aero'], hip: ['tops', 'hoods', 'drops', 'aero', 'off_saddle'] };
const ok = (k, v) => { const d = F.doc.targets[k]; return v >= d.lo - 0.5 && v <= (d.hi ?? Infinity) + 0.5; };
/** What the video shows, each line with the number behind it. */
function findings() {
  const v = F.doc.video, p = v.positions, T = F.doc.targets, seated = ['tops', 'hoods', 'drops'].map((k) => p[k]), span = (k, f = num) => { const x = seated.map((q) => q[k]); return `${f(Math.min(...x))} to ${f(Math.max(...x))}`; }, sh = F.doc.shoes;
  return [
    ['Saddle too low', `${span('knee')}°`, false, `Knee bend with the pedal down, tops, hoods and drops. The range is ${T.knee.lo} to ${T.knee.hi}°. The error is ± ${num(2 * v.sigma.knee)}° (95 %), so the hoods stay above ${T.knee.hi}° even at ${num(p.hoods.knee - 1.7 * v.sigma.knee)}°, the edge of a 90 % range. Three rules from leg length ask for a higher saddle too.`],
    ['Arms nearly straight', `${num(p.hoods.elbow)}°`, false, `Elbow bend on the hoods; the range is ${T.elbow.lo} to ${T.elbow.hi}°. Straight arms send the road into the hands and the neck. The bar is a little far and low.`],
    ['Foot not held', `${sh.cleated.fore_mm - sh.flat.fore_mm} mm`, false, 'The pedal axle sits this far behind the ball of the foot, and the pedals hang loose under the shoes: no cleats engaged.'],
    ['Cadence low', `${span('rpm')} rpm`, false, `At the same power, 85 rpm instead of ${effort('cadence_rpm')} takes ${num(100 * (1 - effort('cadence_rpm') / 85))} % off the average turning force at the pedals.`],
    ['Trunk, hoods', `${num(p.hoods.trunk)}°`, ok('trunk', p.hoods.trunk), `From horizontal. Inside the recreational range of ${T.trunk.lo} to ${T.trunk.hi}°, near its low end. A higher saddle alone would lower it by 3°, so the bar goes up with it.`],
    ['Shoulders steady', `± ${num(p.hoods.shoulder_move)} mm`, true, 'Up and down movement of the shoulder through the turn, hands on the hoods. Rocking from side to side cannot be seen from the side.'],
    ['Aero closes the hip', `${num(p.aero.hip)}°`, false, `Hip opening with the pedal up; from ${T.hip.lo}° is easy to hold. Both aero clips close it below 35°, and in the second the body leaves the saddle. Not a position for long rides.`],
  ];
}
function filmHTML() {
  const v = F.doc.video, p = v.positions, c = p[F.film], T = F.doc.targets, wrap = (a) => [...a, a[0]].map((y, i) => [i * 15, y]), x = ((F.th % 360) + 360) % 360, cell = (k, y, at) => `<td class="${!JUDGE[k].includes(at) ? '' : ok(k, y) ? 'in' : 'out'}">${num(y)}°</td>`;
  return `<div class="sec"><h2>Positions<em>${v.turns} turns filmed</em></h2>
      <table class="study ffilm"><thead><tr><th></th>${[['Trunk', 'trunk'], ['Hip', 'hip'], ['Knee', 'knee'], ['Elbow', 'elbow']].map(([l, k]) => `<th title="${esc(`${T[k].label}. Range ${T[k].hi == null ? `from ${T[k].lo}` : `${T[k].lo} to ${T[k].hi}`}°${k === 'trunk' || k === 'elbow' ? ', hands on the hoods or tops' : ', seated'}. ${T[k].source}`)}">${l}</th>`).join('')}<th>rpm</th></tr></thead>
      <tbody>${Object.entries(p).map(([k, q]) => `<tr class="${k === F.film ? 'sel' : ''}"><td><button data-ffilm="${k}" aria-pressed="${k === F.film}">${esc(q.label)}</button></td>${['trunk', 'hip', 'knee', 'elbow'].map((a) => cell(a, q[a], k)).join('')}<td>${q.rpm}</td></tr>`).join('')}</tbody></table></div>
    <div class="sec"><h2>Joint angles<em>${esc(c.label)}, ${c.turns} turns</em></h2>
      <div class="fcur"><i id="fitCur" style="left:${curX(x)}%"></i>${lineChart({ w: 360, h: 210, xMin: 0, xMax: 360, yMin: -30, yMax: 140, xLabel: 'Right pedal from the top, °', yLabel: 'Joint angle, °', boxes: [KNEE_BOX()],
        ribbons: Object.keys(LINES).map((k) => ({ color: LINES[k][0], pts: wrap(c.curves[k]).map(([a, y], i) => [a, y - 2 * c.spread[k][i % 24], y + 2 * c.spread[k][i % 24]]) })), series: Object.keys(LINES).map((k) => ({ pts: wrap(c.curves[k]), color: LINES[k][0], width: k === 'ankle' ? 1.5 : 2 })) })}</div>
      ${legend('<span title="95 % of the turns">Shade: turn to turn</span>')}</div>
    <div class="sec"><h2>What it shows</h2>${findings().map(([l, n, good, why]) => `<div class="ffind" title="${esc(why)}"><i class="${good ? 'in' : 'out'}"></i><span>${l}</span><b>${n}</b></div>`).join('')}</div>
    <div class="sec"><h2>Accuracy<em>95 %</em></h2><div class="gain fitg acc">${[['Knee', v.sigma.knee, '°'], ['Trunk', v.sigma.trunk, '°'], ['Hip', v.sigma.hip, '°'], ['Elbow', v.sigma.elbow, '°']].map(([l, e, u]) => `<div><span>${l}</span><b>± ${num(2 * e)}${u}</b></div>`).join('')}</div>
      <p class="foot"><abbr title="${esc(v.method)}">${v.clips} clips, ${v.frames.toLocaleString('en-US')} frames</abbr> · right leg only · the video is not stored here</p></div>`;
}
const TRY = [['saddle_height', 'Saddle height', 60], ['nose_behind', 'Nose behind axle', 60], ['bar_floor', 'Bar from floor', 90], ['nose_to_bar', 'Nose to bar', 70]];
function tryHTML(n) {
  const t = F.tries[n.bike]; if (F.show !== 'try' || !t) return '';
  return `<div style="margin-top:10px">${TRY.map(([k, l, w]) => { const c = Math.round(n.m[k]); return `<div class="row"><label for="f_${k}">${l}</label><input id="f_${k}" type="range" data-ftry="${k}" min="${c - w}" max="${c + w}" step="1" value="${Math.round(t[k])}"><span class="val" data-fv="${k}">${Math.round(t[k])} mm</span></div>`; }).join('')}<div class="btnrow"><button data-fact="trytarget">Start from target</button><button data-fact="trynow">Start from now</button></div></div>`;
}
function measureHTML(n) {
  const field = (scope, k, d, v, c, lo, hi) => `<label class="fin2" title="${esc(d.how)}"><span>${d.label} ${badge(c)}</span><input type="number" inputmode="decimal" data-fm="${scope}.${k}" min="${lo}" max="${hi}" step="1" value="${v ?? ''}" placeholder="—"></label>`;
  const ri = (k, lo, hi) => { const d = F.doc.rider[k], u = F.user.rider[k]; return field('rider', k, d, u ?? d.value, u != null ? 'C' : d.confidence, lo, hi); };
  return `<h3>Rider, mm</h3><div class="fin2s">${ri('height_mm', 1400, 2100)}${ri('inseam_mm', 600, 1050)}${ri('mass_kg', 35, 160)}</div>
    <h3>${esc(n.b.label)}, mm</h3><div class="fin2s">${Object.entries(F.doc.measures).map(([k, d]) => field(n.bike, k, d, F.user[n.bike][k] ?? (n.q[k].c === 'M' ? null : n.q[k].value), n.q[k].c, d.min, d.max)).join('')}</div>
    <div class="row two" title="${esc(F.doc.shoes[shoeOf(n.bike)].note)}"><label>Shoes</label>${seg('fshoe', Object.entries(F.doc.shoes).map(([k, v]) => [k, v.label]), shoeOf(n.bike))}</div>
    <div class="btnrow"><button data-fact="copy" title="Copies what you typed, ready to paste in a message">Copy measurements</button><button data-fact="clear">Clear mine</button></div>
    <p class="foot">Kept in this browser only.</p>`;
}
const row = (label, v, share, unit, title, color = 'var(--accent)') => `<div class="barrow" style="cursor:help" title="${esc(title)}"><span>${label}</span><i style="width:${Math.max(1, share)}%;background:${color};animation:none"></i><b>${v}${unit}</b></div>`;
/** The pedal force around the crank circle, one arrow every 15 degrees: what turns the crank in teal, the rest in grey. */
function clockHTML(q) {
  const C = 130, R = 62, k = 50 / Math.max(...q.steps.map((a) => a.size)),  P = (th, r = R) => [C + r * Math.sin(rad(th)), C - r * Math.cos(rad(th))]; let s = `<svg class="chart" viewBox="40 54 184 186" role="img" aria-label="Pedal force around the crank circle"><circle cx="${C}" cy="${C}" r="${R}" fill="none" class="ax"/>`;
  for (let th = 0; th < 360; th += 15) { const a = stepAt(q, th), [x, y] = P(th), t = [Math.cos(rad(th)), Math.sin(rad(th))], f = [a.force[0] * k, -a.force[1] * k]; s += `<line x1="${x}" y1="${y}" x2="${x + f[0]}" y2="${y + f[1]}" stroke="var(--ink3)" stroke-width="1.4"/><line x1="${x}" y1="${y}" x2="${x + t[0] * a.eff * k}" y2="${y + t[1] * a.eff * k}" stroke="${a.eff >= 0 ? 'var(--accent)' : 'var(--err)'}" stroke-width="3" stroke-linecap="round"/>`; }
  for (const [th, l] of [[0, 'Up'], [90, 'Forward'], [180, 'Down'], [270, 'Back']]) { const [x, y] = P(th, R - 16); s += `<text x="${x}" y="${y + 3.5}" text-anchor="${th === 90 ? 'end' : th === 270 ? 'start' : 'middle'}" style="font-size:7px">${l}</text>`; }
  return s + `<g id="fitHand" transform="rotate(${F.th} ${C} ${C})"><circle cx="${C}" cy="${C - R}" r="5" fill="var(--ink)" stroke="var(--bg2)" stroke-width="1.5"/></g></svg>`;
}
function momentHTML(q) {
  const line = (k, color) => ({ pts: [...q.steps, { ...q.steps[0], th: 360 }].map((s) => [s.th, s[k]]), color }), all = q.steps.flatMap((s) => [s.hip, s.knee, s.ankle]);
  return `<div class="fcur"><i id="fitCur" style="left:${curX(F.th)}%"></i>${lineChart({ w: 360, h: 190, xMin: 0, xMax: 360, yMin: Math.floor(Math.min(...all) / 10) * 10, yMax: Math.ceil(Math.max(...all) / 10) * 10, zero: true, xLabel: 'Right pedal from the top, °', yLabel: 'Joint moment, Nm', series: [line('hip', 'var(--indigo)'), line('knee', 'var(--accent)'), line('ankle', 'var(--ink3)')] })}</div>
    <div class="legendrow" title="Above zero the muscles straighten the joint, below zero they bend it."><span><i style="background:var(--indigo)"></i>Hip</span><span><i style="background:var(--accent)"></i>Knee</span><span><i style="background:var(--ink3)"></i>Ankle</span></div>`;
}
const curX = (th) => (48 + (((th % 360) + 360) % 360) / 360 * (360 - 62)) / 3.6;
function mechBody(n) {
  const q = mech(n), m = q.mean, W = m.weight, tot = m.work.hip + m.work.knee + m.work.ankle + m.work.body, wk = (k) => 100 * m.work[k] / tot, pct = (v) => 100 * v / W, a = mech(n, 'now').mean, b = mech(n, 'target').mean, top = (w, k) => Math.max(...mech(n, w).steps.map((s) => s[k]));
  const open = !n.known('saddle_height', 'nose_behind', 'bar_floor'), cmp = [['Hands', 'Push on both hands, average of the turn.', a.hands, b.hands, ' N'], ['Lower back and hips', 'Moment about the hip that holds the upper body up: its weight, less what the hands take.', a.back, b.back, ' Nm'], ['Saddle', 'Average of the turn.', a.saddle, b.saddle, ' N'], ['Knee, peak', 'Largest moment that straightens the knee.', top('now', 'knee'), top('target', 'knee'), ' Nm'], ['Hip, peak', 'Largest moment that straightens the hip.', top('now', 'hip'), top('target', 'hip'), ' Nm']];
  return `<div class="sec"><h2>Weight on<em>${num(W / 9.80665)} kg</em></h2><div class="bars fitb">${row('Saddle', num(pct(m.saddle)), pct(m.saddle), ' %', `${num(m.saddle)} N, average of the turn`)}${row('Feet', num(pct(m.feet)), pct(m.feet), ' %', `${num(m.feet)} N downward on both pedals, average of the turn`)}${row('Hands', num(pct(m.handsUp)), pct(m.handsUp), ' %', `${num(m.hands)} N along the arms, average of the turn`)}</div>
      <div id="fitGrip">${gripHTML(n)}</div></div>
    <div class="sec"><h2>Work by joint<em>${effort('power_w')} W</em></h2><div class="bars fitb">${row('Hip', num(wk('hip')), wk('hip'), ' %', `${num(m.work.hip)} W, both legs`, 'var(--indigo)')}${row('Knee', num(wk('knee')), wk('knee'), ' %', `${num(m.work.knee)} W, both legs`)}${row('Ankle', num(wk('ankle')), wk('ankle'), ' %', `${num(m.work.ankle)} W, both legs`, 'var(--ink3)')}${Math.abs(wk('body')) >= 1 ? row('Body', num(wk('body')), Math.max(0, wk('body')), ' %', `${num(m.work.body)} W passed from the upper body to the legs as the hips rise and fall, ${num(Math.hypot(...n.rs.wave.y) * 2)} mm in each turn`, 'var(--ink3)') : ''}</div></div>
    <div class="sec"><h2>Pedal force<em id="fitNow"></em></h2><div class="fclock">${clockHTML(q)}</div><div class="legendrow"><span><i style="background:var(--accent)"></i>Turns the crank</span><span><i style="background:var(--err)"></i>Holds it back</span><span><i style="background:var(--ink3)"></i>Whole force</span></div></div>
    <div class="sec"><h2>Joint moments</h2>${seg('fth', [[0, 'Up'], [90, 'Forward'], [180, 'Down'], [270, 'Back']], String(((F.th % 360) + 360) % 360))}<div style="margin-top:8px">${momentHTML(q)}</div></div>
    <div class="sec"><h2>Now and target</h2><table class="study fitt"><thead><tr><th></th><th>Now</th><th>Target</th></tr></thead><tbody>${cmp.map(([l, t, x, y, u]) => `<tr title="${esc(t)}"><td>${l}</td><td>${open ? '—' : num(x) + u}</td><td>${num(y)}${u}</td></tr>`).join('')}</tbody></table>
      <p class="foot"><abbr title="No force is measured. The pedal force is the one that keeps the squared joint moments smallest for this power, cadence, body mass and position (Redfield and Hull 1986; Hull and Gonzalez 1988). Its costs were tuned towards the joint moments measured on ten amateurs at 170 to 310 W (Martin-Sosa et al. 2025): against them it gives the ankle in full, about 70 % of the hip, and only a third to a half of the knee. Good for comparing positions, not for absolute knee loads.">Modelled, not measured</abbr> · <a href="https://doi.org/10.3389/fbioe.2025.1657558" target="_blank" rel="noopener">calibration data</a> · <a href="https://pubmed.ncbi.nlm.nih.gov/3745225/" target="_blank" rel="noopener">method</a> · <a href="https://pubmed.ncbi.nlm.nih.gov/23346556/" target="_blank" rel="noopener" title="Forces measured inside living knees were lowest at low power, high cadence and with a high saddle.">forces measured in knees</a></p></div>`;
}
function mechHTML(n) {
  const sl = (k, l, lo, hi, step, u) => `<div class="row"><label for="e_${k}">${l}</label><input id="e_${k}" type="range" data-feff="${k}" min="${lo}" max="${hi}" step="${step}" value="${effort(k)}"><span class="val" data-fv="${k}">${effort(k)} ${u}</span></div>`;
  return `<div class="sec" title="${esc(F.doc.effort.note)}">${sl('power_w', 'Power', 50, 300, 5, 'W')}${sl('cadence_rpm', 'Cadence', 50, 110, 1, 'rpm')}</div><div id="fitMech">${mechBody(n)}</div>`;
}
const counts = (n) => { const ks = Object.keys(n.q), r = ['height_mm', 'inseam_mm', 'mass_kg']; return [ks.filter((k) => n.q[k].c === 'C').length + r.filter((k) => F.user.rider[k] != null || F.doc.rider[k].confidence === 'C').length, ks.length + r.length]; };

export function panel() {
  if (!F.doc) return '<div class="pending"><span class="rb-spin"></span></div>';
  if (F.page === 'film' && !filmed(F.bike)) { F.page = 'position'; fresh(); } const n = numbers(), [have, all] = counts(n), x = crossChecks(F.doc, n.r, n.crank, F.user.rider), film = !!F.doc.video;
  const src = filmed(n.bike) ? '' : Object.values(n.q).some((q) => q.c === 'L') ? 'Bike read from a photo, ± 15 mm. Measure it to trust the changes' : '';
  return `<div class="sec">
      ${seg('fbike', Object.entries(F.doc.bikes).map(([k, b]) => [k, b.label]), F.bike)}
      ${n.clip ? '' : `<div style="height:6px"></div>${seg('fshow', [['now', 'Now'], ['target', 'Target'], ['try', 'Try', 'Move the saddle and the bar by hand']], F.show)}`}
      ${film && !src ? '' : `<div class="issue warn" title="${esc(`${n.b.note} ${film ? '' : 'Body lengths, ankle movement and elbow bend are typical for the height until the video is measured.'}`)}">${[src, film ? '' : 'Body estimated from height, video pending'].filter(Boolean).join('. ')}.</div>`}
      <div id="fitTry">${tryHTML(n)}</div>
      <div style="height:${F.show === 'try' ? 10 : 6}px"></div>${seg('fpage', [['position', 'Position'], ...(filmed(n.bike) ? [['film', 'Film', 'What the video of the owner shows']] : []), ['pedalling', 'Pedalling', 'Forces, joint moments and muscles through the stroke'], ['measure', 'Measure', `${have} of ${all} measured with a tape`]], F.page)}
    </div>
    ${F.page === 'pedalling' ? mechHTML(n) : F.page === 'film' ? filmHTML() : F.page === 'measure' ? `<div class="slot" style="padding-top:12px">${measureHTML(n)}</div>` : `<div class="sec"><h2>Adjust<em>${esc(n.b.label)}</em></h2><div id="fitAdvice">${adviceHTML(n)}</div></div>
    ${planHTML(n)}
    <div class="sec"><h2>Body angles<em title="${esc(F.doc.profile_note)}">Recreational rider</em></h2><div id="fitAngles">${anglesHTML(n)}</div>
      <div id="fitGrip">${gripHTML(n)}</div></div>
    <div class="sec"><h2>Dimensions<em>${F.doc.shoes[shoeOf(n.bike)].label}</em></h2><div id="fitDims">${dimsHTML(n)}</div>
      <p class="foot">${x.map((c) => `<abbr title="${esc(c.source)}">${esc(c.label)}</abbr> ${c.lo == null ? '—' : c.hi - c.lo < 1 ? num(c.lo) : `${num(c.lo)} to ${num(c.hi)}`}`).join(' · ')}</p></div>
    <div class="sec"><h2>Pedal stroke</h2><div id="fitStroke">${strokeHTML(n)}</div></div>
    <div class="sec"><p class="foot" style="margin:0">Sources: <a href="${F.doc.targets.knee.url}" target="_blank" rel="noopener">knee range</a> · <a href="${F.doc.targets.trunk.url}" target="_blank" rel="noopener">posture ranges</a>. Not medical advice: stop a change that hurts.</p></div>`}`;
}
/** While a slider moves: the numbers follow, the slider itself is left alone. */
function soft() { fresh(); const n = numbers(), put = (id, h) => { const el = document.getElementById(id); if (el) el.innerHTML = h; }; put('fitAngles', anglesHTML(n)); put('fitGrip', gripHTML(n)); put('fitStroke', strokeHTML(n)); put('fitMech', mechBody(n)); pose(n); }

// ---- stage --------------------------------------------------------------------------------------
const TEAL = 0x18a9a8, INDIGO = 0x6366f1, SLATE = 0x8b95a1;
/** Lines and angles drawn over the rider. Meshes flagged isLine are skipped by the ambient-occlusion pass. */
function makeRig() {
  const g = new T.Group(), flat = (c, o = 1) => new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthTest: false, depthWrite: false, toneMapped: false, side: T.DoubleSide });
  const body = new T.Group(), dims = new T.Group(); g.add(body, dims);
  const mesh = (geo, m, to, o = 20) => { const q = new T.Mesh(geo, m); q.isLine = true; q.renderOrder = o; q.raycast = () => {}; q.frustumCulled = false; to.add(q); return q; };
  const bar = new T.CylinderGeometry(1, 1, 1, 10), ball = new T.SphereGeometry(1, 18, 12), line = flat(0xffffff, 0.95), dark = flat(0x17212b, 0.95), up = new T.Vector3(0, 1, 0), d = new T.Vector3();
  const stick = (m, r, to, o) => { const q = mesh(bar, m, to, o); return (a, b) => { d.subVectors(b, a); const l = d.length(); q.visible = l > 1; q.position.copy(a).addScaledVector(d, 0.5); q.quaternion.setFromUnitVectors(up, d.normalize()); q.scale.set(r, l, r); }; };
  const limb = () => { const a = stick(dark, 5.5, body, 20), b = stick(line, 3.5, body, 22); return (p, q) => { a(p, q); b(p, q); }; };
  const joint = (c) => { const a = mesh(ball, dark, body, 23), b = mesh(ball, flat(c), body, 24); a.scale.setScalar(13); b.scale.setScalar(10); return (p) => { a.position.copy(p); b.position.copy(p); }; };
  const fan = (c, r) => {
    const n = 28, geo = new T.BufferGeometry(), pos = new Float32Array((n + 2) * 3), idx = []; for (let i = 0; i < n; i++) idx.push(0, i + 1, i + 2);
    geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setIndex(idx); const q = mesh(geo, flat(c, 0.42), body, 21);
    return (p, a, b) => { while (b - a > Math.PI) b -= 2 * Math.PI; while (b - a < -Math.PI) b += 2 * Math.PI; pos.set([p.x, p.y, p.z]); for (let i = 0; i <= n; i++) { const t = a + (b - a) * i / n; pos.set([p.x + r * Math.cos(t), p.y + r * Math.sin(t), p.z], (i + 1) * 3); } geo.attributes.position.needsUpdate = true; };
  };
  const dimM = new T.LineBasicMaterial({ color: TEAL, transparent: true, depthTest: false }), dimG = new T.BufferGeometry(), dimL = new T.LineSegments(dimG, dimM); dimL.renderOrder = 18; dimL.frustumCulled = false; dims.add(dimL);
  // forces: arrows from the point they act on, and the centre of mass as the usual quartered ball
  const force = new T.Group(), cone = new T.ConeGeometry(1, 1, 16); g.add(force);
  const arrow = (c) => { const s = stick(flat(c), 5, force, 26), h = mesh(cone, flat(c), force, 27), b = new T.Vector3(); return (p, x, y) => { const l = Math.hypot(x, y), on = l > 14; h.visible = on; if (!on) { s(p, p); return; } const k = Math.min(30, l * 0.45); b.set(p.x + x * (1 - k / l), p.y + y * (1 - k / l), p.z); s(p, b); h.scale.set(12, k, 12); h.position.set(p.x + x * (1 - k / 2 / l), p.y + y * (1 - k / 2 / l), p.z); h.quaternion.setFromUnitVectors(up, d.set(x / l, y / l, 0)); }; };
  const quarter = document.createElement('canvas'); quarter.width = quarter.height = 128; { const c = quarter.getContext('2d'); c.translate(64, 64); c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 56, 0, 7); c.fill(); c.fillStyle = '#17212b'; for (const a of [0, 2]) { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 56, a * Math.PI / 2, (a + 1) * Math.PI / 2); c.fill(); } c.lineWidth = 10; c.strokeStyle = '#17212b'; c.beginPath(); c.arc(0, 0, 56, 0, 7); c.stroke(); }
  const qt = new T.CanvasTexture(quarter); qt.colorSpace = T.SRGBColorSpace; const com = mesh(new T.CircleGeometry(29, 40), new T.MeshBasicMaterial({ map: qt, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }), force, 28); com.onBeforeRender = (_, __, cam) => { com.quaternion.copy(cam.quaternion); com.updateMatrixWorld(); }; // always faces the viewer
  const F_ = { R: arrow(TEAL), L: arrow(0x6fb9b8), saddle: arrow(INDIGO), hands: arrow(INDIGO), com };
  const limbs = Array.from({ length: 6 }, limb), ext = stick(flat(SLATE, 0.9), 1.8, body, 21), ext2 = stick(flat(SLATE, 0.9), 1.8, body, 21), level = stick(flat(SLATE, 0.9), 1.8, body, 21), plumb = stick(flat(TEAL), 2.2, body, 21);
  const J = { H: joint(INDIGO), K: joint(TEAL), A: joint(SLATE), S: joint(SLATE), E: joint(SLATE), W: joint(SLATE) }, fans = { knee: fan(TEAL, 95), hip: fan(INDIGO, 80), trunk: fan(SLATE, 150), elbow: fan(SLATE, 70) };
  // the other position as an outline, and the joints' paths through a turn
  const ghost = new T.Group(), paths = new T.Group(), ink = flat(INDIGO, 0.85), gs = Array.from({ length: 8 }, () => stick(ink, 2.6, ghost, 17)), gj = Array.from({ length: 6 }, () => { const q = mesh(ball, ink, ghost, 17); q.scale.setScalar(7); return q; }); g.add(ghost, paths);
  const loops = { hip: INDIGO, knee: TEAL, ankle: SLATE, pedal: 0xffffff }; for (const k in loops) loops[k] = mesh(new T.BufferGeometry(), flat(loops[k], k === 'pedal' ? 0.45 : 0.9), paths, 19);
  return { g, body, dims, force, ghost, gs, gj, paths, loops, arrows: F_, dimG, dimM, limbs, ext, ext2, level, plumb, J, fans };
}
const dir = (a, b) => Math.atan2(b.y - a.y, b.x - a.x), along = (p, t, l) => new T.Vector3(p.x + l * Math.cos(t), p.y + l * Math.sin(t), p.z);
/** Stick figure, saddle and bar of the position that is not on the stage. */
function ghostAt(n, th, j) {
  const on = rig.ghost.visible = F.ghost && F.page === 'position'; if (!on) return;
  const [p, r] = n.over ? [n.now, n.r] : [n.target, n.rt], l = leg(th, p, r, n.crank), u = upperBody(p, r, F.grip), z = (q, a) => new T.Vector3(q[0], q[1], a.z), P = [z(l.H, j.H), z(l.K, j.K), z(l.A, j.A), z(l.P, j.P)], U = [P[0], z(u.S, j.S), z(u.E, j.E), z(u.W, j.W)];
  for (let i = 0; i < 3; i++) { rig.gs[i](P[i], P[i + 1]); rig.gs[i + 3](U[i], U[i + 1]); }
  [P[0], P[1], P[2], U[1], U[2], U[3]].forEach((q, i) => rig.gj[i].position.copy(q));
  const L = n.b.saddle_length_mm / 2; rig.gs[6](new T.Vector3(p.sx + 12 - L, p.sy + 3, 0), new T.Vector3(p.sx + 12 + L, p.sy, 0)); rig.gs[7](new T.Vector3(p.bx, p.by, -60), new T.Vector3(p.bx, p.by, 60));
}
/** Where the joints travel in one turn. Redrawn only when the position changes. */
function tracePaths(n) {
  rig.paths.visible = F.paths; if (!F.paths || rig.pathOf === n) return; rig.pathOf = n;
  const s = n.r.height / 1715, Z = { hip: 88 * s, knee: 104, ankle: 112, pedal: 112 }, at = Array.from({ length: 120 }, (_, i) => leg(i * 3, n.shown, n.rs, n.crank));
  for (const [k, q] of [['hip', 'H'], ['knee', 'K'], ['ankle', 'A'], ['pedal', 'P']]) { rig.loops[k].geometry.dispose(); rig.loops[k].geometry = new T.TubeGeometry(new T.CatmullRomCurve3(at.map((l) => new T.Vector3(l[q][0], l[q][1], Z[k])), true), 180, k === 'pedal' ? 1.4 : 2.4, 6, true); }
}
/** Body, lines and labels for the present crank angle. */
function pose(n = numbers(), deg = S.viewer.crank) {
  if (!rider || !stageOn) return;
  const th = deg + 90, v = S.viewer, j = rider.pose(th, n.shown, n.rs, n.crank, n.grip), on = F.angles, kin = F.forces, note = (k, t, p, dx = 0, dy = 0, cls = '') => v.note(k, t, p.x + dx, p.y + dy, p.z, cls);
  const q = kin || F.muscles || F.page === 'pedalling' ? mech(n) : null, now = q && stepAt(q, th), Nm = (k) => (kin ? `${num(now[k])} Nm` : ''), two = (name, a, b) => (on && b ? `${name} ${a} · ${b}` : on ? `${name} ${a}` : `${name} ${b}`);
  rig.force.visible = kin; flesh.group.visible = F.muscles; ghostAt(n, th, j); tracePaths(n);
  if (F.muscles) flesh.update(j, { R: mus.activity(now, q.peak), L: mus.activity(stepAt(q, th + 180), q.peak) }, n.r.height / 1715);
  if (kin) {
    const A = rig.arrows, k = 0.62, far = stepAt(q, th + 180), m = q.mean, z = 130, seat = new T.Vector3(n.shown.sx - 5, n.shown.sy, z), c = centre(n.shown, n.rs, q.o, q.segs, Math.round((((th % 360) + 360) % 360) / 360 * q.n) % q.n, n.grip).body;
    A.R(j.P, now.force[0] * k, now.force[1] * k); A.L(j.sides.L.P, far.force[0] * k, far.force[1] * k); A.saddle(seat, 0, -m.saddle * k * 0.5); A.hands(new T.Vector3(j.W.x, j.W.y, z + 90), -m.armDir[0] * m.hands * k, -m.armDir[1] * m.hands * k); A.com.position.set(c[0] * 1000, c[1] * 1000, 0);
    v.note('f_p', `Pedal ${num(now.size)} N`, j.P.x + now.force[0] * k + 60, j.P.y + now.force[1] * k - 42, j.P.z); v.note('f_s', `Saddle ${num(m.saddle)} N`, seat.x - 150, seat.y - 100, z); v.note('f_h', `Hands ${num(m.hands)} N`, j.W.x + 165, j.W.y + 40, z + 90); v.note('f_c', 'Centre of mass', c[0] * 1000 + 190, c[1] * 1000 + 12, 0);
  } else for (const k of ['f_p', 'f_s', 'f_h', 'f_c']) v.note(k, null);
  live(th, now);
  rig.body.visible = on;
  if (on) {
    [[j.H, j.K], [j.K, j.A], [j.A, j.toe], [j.H, j.S], [j.S, j.E], [j.E, j.W]].forEach(([a, b], i) => rig.limbs[i](a, b));
    for (const k in rig.J) rig.J[k](j[k]);
    const thigh = dir(j.H, j.K), shank = dir(j.K, j.A), trunk = dir(j.H, j.S), arm = dir(j.S, j.E), fore = dir(j.E, j.W);
    rig.ext(j.K, along(j.K, thigh, 150)); rig.ext2(j.E, along(j.E, arm, 105)); rig.level(j.H, along(j.H, 0, 230));
    rig.fans.knee(j.K, thigh, shank); rig.fans.hip(j.H, thigh, trunk); rig.fans.trunk(j.H, 0, trunk); rig.fans.elbow(j.E, arm, fore);
    const t = ((th % 360) + 360) % 360, fwd = Math.abs(t - 90) < 1.5, front = new T.Vector3(j.K.x + n.r.kneeFront, j.K.y, j.K.z);
    note('trunk', `Trunk ${num(j.upper.trunk)}°`, along(j.H, trunk, 260), -130, 60);
    note('elbow', `Elbow ${num(j.upper.elbow)}°`, j.E, -10, -74);
    rig.plumb(front, fwd ? new T.Vector3(front.x, j.P.y, front.z) : front); v.note('plumb', on && fwd ? `Knee ${num(Math.abs(front.x - j.P.x))} ${front.x > j.P.x ? 'ahead' : 'behind'}` : null, front.x + 20, j.P.y - 62, front.z);
  } else for (const k of ['trunk', 'elbow', 'plumb']) v.note(k, null);
  const l = j.leg, hip = Math.abs((dir(j.H, j.S) - dir(j.H, j.K)) * 180 / Math.PI), any = on || kin;
  note('knee', any ? two('Knee', `${num(l.knee)}°`, Nm('knee')) : null, j.K, 130, 34); note('hip', any ? two('Hip', `${num(hip)}°`, Nm('hip')) : null, j.H, -150, 66); note('ankle', any ? (on ? two('Toe down', `${num(l.ankle)}°`, Nm('ankle')) : `Ankle ${Nm('ankle')}`) : null, j.A, -150, 10);
}
/** The panel's cursors follow the cranks. */
function live(th, now) {
  const a = document.getElementById('fitCur'), b = document.getElementById('fitHand'), c = document.getElementById('fitNow'), t = ((th % 360) + 360) % 360;
  for (const e of document.querySelectorAll('[data-fth]')) { const p = String(Math.abs(t - e.dataset.fth) < 0.5); if (e.getAttribute('aria-pressed') !== p) e.setAttribute('aria-pressed', p); }
  if (a) a.style.left = `${curX(t)}%`; if (b) b.setAttribute('transform', `rotate(${t} 130 130)`); if (c && now) c.textContent = `${num(now.size)} N, ${num(now.eff)} N useful`;
}
/** Saddle height, setback, reach and bar height, and what to change. Redrawn when the position changes. */
function measureLines(n) {
  const v = S.viewer, p = n.shown, b = n.b, nose = p.sx + 12 + b.saddle_length_mm / 2, sa = rad(n.geom.seat_angle_deg), h = p.sy / Math.sin(sa), on = F.dims, seg = [], L = (x0, y0, x1, y1) => seg.push(x0, y0, 0, x1, y1, 0);
  const keys = ['d_h', 'd_s', 'd_r', 'd_b', 't_s', 't_b'];
  if (on) {
    const top = [-h * Math.cos(sa), p.sy], ox = -250 * Math.sin(sa), oy = -250 * Math.cos(sa), bx = p.bx + 205, up = p.by - p.sy;
    L(ox, oy, top[0] + ox, top[1] + oy); L(0, 0, ox * 1.05, oy * 1.05); L(...top, top[0] + ox * 1.05, top[1] + oy * 1.05);
    L(nose, p.sy, nose, p.sy - 215); L(0, 0, 0, p.sy - 185); L(nose, p.sy - 200, 0, p.sy - 200); L(nose, p.sy, p.bx, p.by);
    L(p.bx, p.by, bx + 12, p.by); L(nose, p.sy, bx + 12, p.sy); L(bx, p.sy, bx, p.by);
    const M = measuresOf(p, n.geom, b.saddle_length_mm, n.m.bb_floor), q = (k) => (n.over || n.q[k].c !== 'M' ? '' : ' ?');
    v.note('d_h', `Saddle ${num(h)}${q('saddle_height')}`, ox + top[0] * 0.3, oy + top[1] * 0.3, 0); v.note('d_s', `Nose ${num(Math.abs(nose))} ${nose > 0 ? 'ahead' : 'behind'}${q('nose_behind')}`, Math.min(nose, 0) - 165, p.sy - 200, 0);
    v.note('d_r', `Nose to bar ${num(M.nose_to_bar)}${q('nose_to_bar')}`, (nose + p.bx) / 2 + 30, (p.sy + p.by) / 2 - 34, 0); v.note('d_b', `Bar ${num(Math.abs(up))} ${up >= 0 ? 'above' : 'below'}${q('bar_floor')}`, bx + 20, Math.min(p.by, p.sy) - 34, 0);
    const a = F.show === 'now' ? advice(n) : [], word = (x) => (x.d != null && Math.abs(x.d) >= Math.max(1, x.e) ? `${Math.round(Math.abs(x.d))} ${x.dir[x.d > 0 ? 0 : 1]}` : null), sad = a.length ? [word(a[0]), word(a[1])].filter(Boolean).join(' · ') : '', bar = a.length ? word(a[2]) : '';
    v.note('t_s', sad ? `Move ${sad}` : null, p.sx - 230, p.sy + 8, 0, 'tgt'); v.note('t_b', bar ? `Move ${bar}` : null, p.bx + 120, p.by + 130, 0, 'tgt');
  } else for (const k of keys) v.note(k, null);
  rig.dimG.setAttribute('position', new T.BufferAttribute(new Float32Array(seg), 3)); rig.dims.visible = on;
}
/** The bike as it stands in the chosen position, each on its own frame. The trainer bike stands on its trainer: no rear wheel, disc brakes. */
function buildStage() {
  const n = numbers(), p = n.shown, sa = rad(n.geom.seat_angle_deg), h = p.sy / Math.sin(sa), tr = F.bike === 'trainer', st = stemFor(p, n.geom, n.b.stem_deg ?? 6, n.b.spacers_mm), cfg = { ...S.catalog.default_config, ...n.b.config };
  if (tr) for (const k of ['light', 'computer', 'rear_light', 'cages', 'aerobar']) if (k in cfg) cfg[k] = null;
  const P = { ...S.P, ...st, saddle_height_mm: h, saddle_setback_mm: -p.sx - h * Math.cos(sa), crank_length_mm: n.crank, steer_deg: 0, bottles: false, crank_deg: S.viewer.crank };
  if (tr) Object.assign(P, { paint: 'custom', c1: '#3d3b36', c2: '#3d3b36', c3: '#3d3b36', decals: false, tape: '#161618' });
  const u = S.viewer.setConfig(cfg, S.catalog, P, n.geom);
  if (base) { rider.group.remove(base); base.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); base = null; }
  if (tr) {
    for (const o of u.holders) { const k = o.userData.slot; if (k === 'brakes' || k === 'brake_pads' || k === 'cables' || ((k === 'wheels' || k === 'tires') && o.userData.base.x < 0)) { o.userData.absent = true; o.visible = false; } }
    base = buildTrainer(u.hp, u.groundY); rider.group.add(base);
  }
  measureLines(n); pose(n);
}
function restage(now = false) { clearTimeout(timer); if (!stageOn) return; if (now) buildStage(); else timer = setTimeout(buildStage, 90); }

export async function enter() {
  if (!F.doc) {
    F.doc = await fetch('data/fit/bikefit.json').then((r) => r.json());
    try { const u = JSON.parse(localStorage.getItem(KEY)); for (const k in F.user) Object.assign(F.user[k], u?.[k]); } catch { /* nothing stored */ } fresh();
  }
  if (!rider) { const { createRider } = await import('./geo/rider.js'); mus = await import('./geo/muscles.js'); rider = await createRider(); rig = makeRig(); flesh = mus.createMuscles(); rider.group.add(rig.g, flesh.group); rider.group.userData.bounds = new T.Box3(new T.Vector3(-560, 0, -230), new T.Vector3(720, 1470, 230)); }
}
export function show() {
  const v = S.viewer, first = !stageOn; stageOn = true;
  if (first) { v.explode(0); v.isolate(null); v.companion(rider.group, { pick: false }); v.setCrank(F.th - 90); buildStage(); v.companion(rider.group, { onCrank: (d) => { F.th = Math.round(d + 90); pose(undefined, d); }, pick: false }); v.preset('drive'); }
  rider.opacity(F.xray || F.muscles ? 0.3 : 1, F.muscles && !F.xray); measureLines(numbers()); pose(); v.redraw();
}
export function leave() { if (!stageOn) return false; stageOn = false; clearTimeout(timer); S.viewer.companion(null); return true; }
export const rebuild = () => restage(true);
export const caption = () => (F.doc ? `${F.doc.bikes[F.bike].label} · ${F.page === 'film' ? `filmed, ${F.doc.video.positions[F.film].label.toLowerCase()}` : F.show === 'step' ? `after step ${F.step + 1}` : { now: 'now', target: 'target', try: 'trying' }[F.show]}` : '');
export const onSync = (f) => { sync = f; };

// ---- events -------------------------------------------------------------------------------------
const startTry = (m) => { F.tries[F.bike] = { ...m }; };
export function click(b) {
  const d = b.dataset, n = numbers(); fresh();
  if (d.fbike) { F.bike = d.fbike; if (F.show === 'step') F.show = 'now'; if (F.show === 'try' && !F.tries[F.bike]) startTry(numbers().m); restage(true); }
  else if (d.fstep != null) { const i = +d.fstep; if (F.show === 'step' && F.step === i) F.show = 'now'; else { F.show = 'step'; F.step = i; } restage(true); }
  else if (d.ffilm) { F.film = d.ffilm; restage(true); }
  else if (d.fshow) { F.show = d.fshow; if (F.show === 'try' && !F.tries[F.bike]) startTry(n.m); restage(true); }
  else if (d.fpage) {
    const was = F.page, big = innerWidth >= 720; F.page = d.fpage; if (F.page === was) return true;
    if (F.page !== 'pedalling' && F.page !== 'film') { F.th = 180; S.viewer?.setCrank(90); }
    const mec = F.page === 'pedalling', film = F.page === 'film'; sync({ angles: !mec, fdims: !mec && !film && big, xray: false, forces: mec, muscles: mec, ghost: F.page === 'position' && big, paths: film, pedal: mec || film });
    if (film || was === 'film') restage(true);
  }
  else if (d.fgrip) { F.grip = d.fgrip; fresh(); pose(); S.viewer?.redraw(); }
  else if (d.fth != null) { F.th = +d.fth; sync('still'); S.viewer?.setCrank(F.th - 90); }
  else if (d.fshoe) { F.user.shoe[F.bike] = d.fshoe; saveUser(); restage(true); }
  else if (d.fact === 'trytarget' || d.fact === 'trynow') { startTry(d.fact === 'trynow' ? n.m : { ...n.m, ...n.targetM }); restage(true); }
  else if (d.fact === 'clear') { F.user = blank(); saveUser(); restage(true); status('Your measurements were cleared.'); }
  else if (d.fact === 'copy') navigator.clipboard?.writeText(JSON.stringify(F.user, null, 1)).then(() => status('Measurements copied.'), () => status('Clipboard unavailable.'));
  else return false;
  return true;
}
export function change(t) {
  if (t.dataset.feff) { saveUser(); return true; }
  if (t.dataset.ftry) { restage(true); return true; }
  if (!t.dataset.fm) return false;
  const [scope, k] = t.dataset.fm.split('.'), lo = +t.min, hi = +t.max; let v = t.value === '' ? null : +t.value;
  if (v != null && (v < lo || v > hi) && v * 10 >= lo && v * 10 <= hi) v *= 10;              // typed in centimetres
  if (v != null && !(v >= lo && v <= hi)) { status(`Expected ${lo} to ${hi} mm.`); return true; }
  if (v == null) delete F.user[scope][k]; else F.user[scope][k] = v;
  saveUser(); fresh(); restage(true); return true;
}
export function input(t) {
  if (t.dataset.feff) { const k = t.dataset.feff; F.user.effort[k] = +t.value; const o = document.querySelector(`[data-fv="${k}"]`); if (o) o.textContent = `${t.value} ${k === 'power_w' ? 'W' : 'rpm'}`; soft(); S.viewer?.redraw(); return true; }
  if (!t.dataset.ftry) return false;
  F.tries[F.bike][t.dataset.ftry] = +t.value; const o = document.querySelector(`[data-fv="${t.dataset.ftry}"]`); if (o) o.textContent = `${t.value} mm`;
  soft(); restage(); return true;
}
