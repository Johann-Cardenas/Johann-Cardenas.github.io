// KOM targets around Champaign-Urbana: which Strava segments the owner could win, best chance first.
// build.mjs writes the result to data/kom.json from tools/source/_kom.json, which holds the owner's best efforts
// (`me`) and what each segment's public page says: record time and date, his own times, line and heights.
// Names of other athletes are not stored.
import { createRequire } from 'node:module';
const G = createRequire(import.meta.url)('../js/geo.js');

/** Time for a distance from a list of [metres, seconds], straight between them on log scales. */
export function curve(list, m) {
  let i = 1; while (i < list.length - 1 && list[i][0] < m) i++;
  const [a, s] = list[i - 1], [b, t] = list[i], k = Math.log(t / s) / Math.log(b / a);
  return s * (m / a) ** k;
}
/** Energy cost of running on a slope against flat ground (Minetti 2002), with little credit downhill, as in races. */
export function cost(i) {
  i = Math.max(-0.2, Math.min(0.25, i));
  const c = (155.4 * i ** 5 - 30.4 * i ** 4 - 43.3 * i ** 3 + 46.3 * i ** 2 + 19.5 * i + 3.6) / 3.6;
  return i < 0 ? 1 + (c - 1) * 0.55 : c;
}
/** The profile in steps of ~60 m: [length, slope, heading]. Heights are smoothed first: GPS and maps are noisy. */
function steps(t, z) {
  const n = Math.max(2, Math.round(t.len / 60)), h = [], l = t.len / n;
  for (let i = 0; i <= n; i++) h.push((G.height(z, t.len, Math.max(0, i * l - 40)) + G.height(z, t.len, i * l) + G.height(z, t.len, Math.min(t.len, i * l + 40))) / 3);
  return h.slice(1).map((v, i) => [l, (v - h[i]) / l, G.bearing(G.at(t, i * l), G.at(t, (i + 1) * l))]);
}
const RHO = 1.2, CRR = 0.0045, KG = 84, LOSS = 0.97;
const power = (v, slope, tail, cda) => (KG * 9.81 * (CRR + slope) + 0.5 * RHO * cda * (v - tail) * Math.abs(v - tail)) * v / LOSS;
function speed(p, slope, tail, cda) { let a = 1, b = 22; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (power(m, slope, tail, cda) > p) b = m; else a = m; } return Math.min(a, 18); }
/** How much of the segment points one way (1 a straight line, 0 a loop) and that heading. */
export function heading(t) {
  let x = 0, y = 0; for (let i = 1; i < t.xy.length; i++) { const b = G.bearing(t.xy[i - 1], t.xy[i]) * Math.PI / 180, l = t.m[i] - t.m[i - 1]; x += Math.sin(b) * l; y += Math.cos(b) * l; }
  return [Math.hypot(x, y) / t.len, (Math.atan2(x, y) * 180 / Math.PI + 360) % 360];
}
/** Seconds a rider loses braking for corners: about 3 s for a right angle, nothing for a gentle bend. */
export function corners(t) {
  const turn = (d) => { const b = G.bearing(G.at(t, d - 25), G.at(t, d)), c = G.bearing(G.at(t, d), G.at(t, d + 25)); return Math.abs((c - b + 540) % 360 - 180); };
  let sec = 0, top = 0, end = -1;
  for (let d = 30; d <= t.len - 30; d += 5) { const a = turn(d); if (a > 40) { top = Math.max(top, a); end = d; } else if (top && d - end > 15) { sec += Math.min(5, top / 30); top = 0; } }
  return sec + (top ? Math.min(5, top / 30) : 0);
}
/** Best time he can hope for on a good day, in seconds. Runs: flat equivalent of the climb. Rides: even power, helpful wind, corners. */
export function predict(s, me) {
  const t = G.track(s.g.map((p) => [p[1], p[0]])), list = steps(t, s.z), k = s.m / t.len;
  if (s.sport === 'run') return curve(me.run.good, list.reduce((a, [l, i]) => a + l * cost(i), 0) * k);
  const [one, dir] = heading(t), wind = one > 0.6 ? me.ride.tail : 0; let sec = curve(me.ride.good, s.m);
  for (let i = 0; i < 12; i++) { // the power he can hold for as long as the segment takes
    let m = 1000; for (let j = 0; j < 30; j++) m *= sec / curve(me.ride.good, m);
    const p = power(m / sec, 0, 0, me.ride.cda), now = list.reduce((a, [l, slope, b]) => a + l / speed(p, slope, wind * Math.cos((b - dir) * Math.PI / 180), me.ride.cda), 0) * k;
    sec = (sec + now) / 2;
  }
  return sec + corners(t);
}
const bell = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), p = 0.3989423 * Math.exp(-x * x / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
/** Chance that one all-out attempt on a good day beats the record. Short segments are less certain: a few seconds of GPS decide them. */
export function chance(best, kom, ride) { return bell(Math.log((kom - 0.5) / best) / Math.hypot(ride ? 0.09 : 0.05, 2.5 / kom)); }

/** data/kom.json: { checked, me, segments: [...] } in order of chance. */
export function targets(src, floor = 0.03) {
  const list = [];
  for (const s of src.segments) {
    const t = G.track(s.g.map((p) => [p[1], p[0]])), guess = predict(s, src.me), est = Math.min(guess, s.pr ? s.pr[0] : 1e9), p = s.pr && s.pr[0] <= s.kom[0] ? 1 : chance(est, s.kom[0], s.sport === 'ride');
    if (p < floor) continue;
    const [one, dir] = heading(t);
    list.push({ id: s.id, n: s.n, sport: s.sport, at: s.at, by: s.by, m: s.m, up: Math.round(G.climb(s.z, 2)), gr: +((s.z[s.z.length - 1] - s.z[0]) / s.m * 100).toFixed(1), kom: s.kom, est: Math.round(est), p: +p.toFixed(3), n1: s.athletes, n2: s.efforts,
      ...(s.pr ? { pr: s.pr, tries: s.tries, last: s.last } : {}), ...(one > 0.6 && s.m >= 300 ? { wind: Math.round((dir + 180) % 360) } : {}), ...(s.note ? { note: s.note } : {}), line: G.encode(t.xy) });
  }
  list.sort((a, b) => b.p - a.p || a.est / a.kom[0] - b.est / b.kom[0]);
  return { checked: src.checked, read: src.read, me: { run: src.me.run.shown, ride: src.me.ride.shown }, segments: list };
}
