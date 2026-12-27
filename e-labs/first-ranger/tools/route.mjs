// Routes the courses of plan.mjs and writes tools/source/<city>.json (running) and tools/source/ride/<city>.json.
//   node e-labs/first-ranger/tools/route.mjs [run|ride] [city[/route] ...]
// Routing happens here (graph.mjs) on map data from Overpass, also asked for water and restrooms. Answers are kept in
// FR_CACHE (a folder outside the repository), so a second run only asks for what changed.
// Prints what a rider should know: busy roads, unpaved parts, stairs, ferries, turn-backs.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RIDE, RUN } from './plan.mjs';
import { heights, decks, PEAKS } from './ground.mjs';
import { get, CACHE, OVERPASS } from './net.mjs';
import { graph } from './graph.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), G = createRequire(import.meta.url)('../js/geo.js');
let want = process.argv.slice(2); const sport = want.filter((w) => /^(run|ride)$/.test(w)); want = want.filter((w) => !/^(run|ride)$/.test(w));
const tag = (s, k) => (s.match(new RegExp(`(?:^| )${k}=(\\S+)`)) || [])[1];
const BUSY = /^(trunk|primary|secondary)(_link)?$/, OWN = /^(cycleway|path|footway|pedestrian|track|bridleway|steps|corridor|platform)$/;
const SOFT = /^(unpaved|gravel|fine_gravel|compacted|ground|dirt|earth|grass|sand|pebblestone|mud|woodchips)$/;
/** p: path or sidewalk, l: road with a bike lane, q: quiet road, b: busy road, f: ferry. */
function kind(w) {
  const h = tag(w, 'highway') || '';
  if (/route=ferry/.test(w)) return 'f';
  if (OWN.test(h)) return 'p';
  if (/(?:^| )cycleway(?::(?:right|left|both))?=(lane|track|opposite_lane|opposite_track|separate)/.test(w)) return 'l';
  return BUSY.test(h) || /^motorway/.test(h) ? 'b' : 'q';
}

const D = (a, b) => G.dist([a[1], a[0]], [b[1], b[0]]);
/** Cuts the detours a waypoint causes when it lies beside the line: out and back over the same ground. */
function despike(g, joints) {
  const cut = new Set();
  for (const j of joints) {
    let a = j, b = j, la = 0, lb = 0;
    while (a > 0 && b < g.length - 1) {
      const pa = g[a - 1], pb = g[b + 1];
      if (D(pa, pb) < 5) { la += D(g[a], pa); lb += D(g[b], pb); a--; b++; }
      else if (D(pa, g[b]) < 5) { la += D(g[a], pa); a--; } else if (D(pb, g[a]) < 5) { lb += D(g[b], pb); b++; }
      else break;
      if (la > 420) break;
    }
    if (la <= 420 && la + lb > 6) for (let k = a + 1; k <= b; k++) cut.add(k);
  }
  return g.filter((_, i) => !cut.has(i));
}
/** Places where the line turns back on itself, in metres from the start. */
function turns(g) { const t = G.track(g.map((p) => [p[1], p[0]])), out = []; for (let d = 60, last = -999; d < t.len - 60; d += 10) if (G.dist(G.at(t, d - 60), G.at(t, d + 60)) < 12 && d - last > 200) { last = d; out.push([d, G.at(t, d)]); } return { t, out }; }
async function route(name, r, run) {
  const find = await graph(r.via, get, !run || r.road ? 'ride' : r.drive ? 'trail' : 'run', r.wide, r.join);
  // `via`: points; a third value 1 keeps the turn-back at that point
  function line(via) {
    let g = [], prev = null; const joints = [];
    for (const v of via) {
      if (prev) { const x = find(prev, v); if (g.length) { if (!prev[2]) joints.push(g.length - 1); x.shift(); } g.push(...x); }
      prev = v;
    }
    g = despike(g, joints); return g.filter((p, i) => !i || p[0] !== g[i - 1][0] || p[1] !== g[i - 1][1]);
  }
  // a point beside the way makes a short spur; leave it out when the course stays the same without it
  async function course(via) {
   let g = line(via);
   for (let more = true; more;) {
    more = false; const now = turns(g), far = (t) => r.stops.map((s) => G.nearest(t, [s.ll[1], s.ll[0]]).off), was = far(now.t);
    for (const [, p] of now.out) {
      const pts = via.slice(1, -1).filter((v) => !v[2]).sort((a, b) => G.dist([a[1], a[0]], p) - G.dist([b[1], b[0]], p)), v = pts[0]; if (!v || G.dist([v[1], v[0]], p) > 900) continue;
      const less = via.filter((q, i) => !i || i === via.length - 1 || q[0] !== v[0] || q[1] !== v[1]); let h; try { h = line(less); } catch { continue; }
      const next = turns(h), away = far(next.t);
      if (next.out.length < now.out.length && Math.abs(next.t.len - now.t.len) < now.t.len * 0.1 && away.every((o, i) => o < Math.max(200, was[i] + 60))) { g = h; via = less; more = true; break; }
    }
   }
   // ground heights; bridges, which the ground data does not know, run straight from end to end
   (await heights(g, CACHE)).forEach((h, i) => { g[i][2] = +h.toFixed(1); });
   decks(g, g.map((p, i) => i > 0 && /(?:^| )bridge=(?!no)/.test(p[3])), D, PEAKS);
   return g;
  }
  const line1 = await describe(name, r, run, await course(r.via)); let back;
  // the other way round, when that would meet one-way streets: a line of its own
  if (line1.one > 100) { back = await describe(name + ' (back)', r, run, await course(r.reverse || [...r.via].reverse()), line1.around); }
  const only = back && back.km > line1.km * 1.25; if (only) back = null; // streets leave no sensible way to turn it round
  const { via, stops, wide, road, reverse, ...text } = r, tidy = ({ one, around, ...o }) => o;
  return { ...text, fine: true, ...tidy(line1), stops, ...(back ? { back: tidy(back) } : {}), ...(only ? { only: true } : {}) };
}
/** Everything the page needs to know about a line. `around`: water and restrooms already asked for. */
async function describe(name, r, run, g, around) {
  const t = G.track(g.map((p) => [p[1], p[0]])), sf = {}, hw = {}, sum = { p: 0, l: 0, q: 0, b: 0, f: 0 }, way = [], bad = {}, warn = []; let steps = 0, one = 0;
  for (let i = 1; i < g.length; i++) {
    const w = g[i][3], d = t.m[i] - t.m[i - 1], h = tag(w, 'highway') || '?', s = tag(w, 'surface') || '?', k = kind(w), at = [t.m[i - 1], t.m[i]];
    hw[h] = (hw[h] || 0) + d; sf[s] = (sf[s] || 0) + d; sum[k] += d; if (h === 'steps') steps += d; if (/one=yes/.test(w)) one += d;
    const last = way[way.length - 1]; if (last && last[0] === k) last[1] = t.m[i]; else way.push([k, t.m[i]]);
    for (const [on, label] of [[k === 'b', 'busy ' + h], [h === 'steps', '!! steps'], [/^(motorway|trunk)/.test(h), '!! ' + h], [k === 'f', '!! ferry'], [SOFT.test(s), 'unpaved ' + s], [/bicycle=(no|dismount)/.test(w) && !run, 'bicycle=no']]) if (on) (bad[label] ||= []).push(at);
  }
  // stretches under 25 m are crossings and drawing noise
  const tidy = []; way.forEach(([k, e], i) => { const from = i ? way[i - 1][1] : 0, l = tidy[tidy.length - 1]; if (l && (e - from < 25 || l[0] === k)) l[1] = e; else tidy.push([k, e]); });
  for (const [k, v] of Object.entries(bad)) { const j = []; for (const [a, b] of v) { const l = j[j.length - 1]; if (l && a - l[1] < 60) l[1] = b; else j.push([a, b]); } const big = j.filter(([a, b]) => b - a > (/!!/.test(k) ? 0 : 150)); if (big.length) warn.push(`${k}: ` + big.map(([a, b]) => { const p = G.at(t, (a + b) / 2); return `${(a / 1000).toFixed(1)}-${(b / 1000).toFixed(1)} (${p[1].toFixed(4)},${p[0].toFixed(4)})`; }).join(' ')); }
  for (const [d, p] of turns(g).out) warn.push(`turn-back ${(d / 1000).toFixed(2)} (${p[1].toFixed(5)},${p[0].toFixed(5)})`);
  for (const s of r.stops) { const o = G.nearest(t, [s.ll[1], s.ll[0]]).off; if (o > 170) warn.push(`stop ${s.n} is ${Math.round(o)} m away`); }
  const gap = G.dist(t.xy[0], t.xy[t.xy.length - 1]); if (gap > 100) warn.push(`ends ${Math.round(gap)} m from the start`);
  const thin = []; for (let d = 0; d <= t.len; d += 180) { const p = G.at(t, d); thin.push(p[1].toFixed(4) + ',' + p[0].toFixed(4)); }
  const q = `[out:json][timeout:50];(node(around:110,${thin.join(',')})[amenity~"^(drinking_water|toilets)$"][access!~"^(private|customers|no)$"];way(around:110,${thin.join(',')})[amenity=toilets][access!~"^(private|customers|no)$"];);out center tags;`;
  let wc = [];
  try {
    const j = around = around || JSON.parse(await get(OVERPASS, 'data=' + encodeURIComponent(q), (s) => s.startsWith('{') && !/"remark": "runtime error/.test(s)));
    wc = j.elements.map((e) => { const la = e.lat ?? e.center.lat, lo = e.lon ?? e.center.lon, n = G.nearest(t, [lo, la]); return [e.tags.amenity === 'toilets' ? 't' : 'w', +la.toFixed(5), +lo.toFixed(5), +(n.d / 1000).toFixed(2), n.off]; }).filter((w) => w[4] <= 70).map((w) => w.slice(0, 4)).sort((a, b) => a[3] - b[3]);
  } catch (e) { warn.push('no water data: ' + e.message.slice(0, 80)); }
  const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]).sort((a, b) => b[1] - a[1])), pc = (v) => Math.round(v / t.len * 100);
  console.log(`${name}  ${(t.len / 1000).toFixed(1)} km  one-way ${Math.round(one)} m  path ${pc(sum.p)}  lane ${pc(sum.l)}  quiet ${pc(sum.q)}  busy ${pc(sum.b)}  water ${wc.filter((w) => w[0] === 'w').length}  wc ${wc.filter((w) => w[0] === 't').length}` + warn.map((w) => '\n    ' + w).join(''));
  return { km: +(t.len / 1000).toFixed(2), sf: round(sf), hw: round(hw), steps: Math.round(steps), way: tidy.map(([k, e]) => [k, +(e / 1000).toFixed(2)]), wc, g: g.map((p) => p.slice(0, 3)), one: Math.round(one), around };
}

const jobs = [];
for (const [kindOf, list, dir] of [['run', RUN, 'source'], ['ride', RIDE, 'source/ride']]) for (const c of list) {
  if ((sport.length && !sport.includes(kindOf)) || (want.length && !want.some((w) => w.split('/')[0] === c.id))) continue;
  jobs.push(async () => {
    const f = path.join(HERE, dir, c.id + '.json'), old = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).routes : [], routes = c.keep ? old.filter((o) => !c.routes.some((r) => r.id === o.id)) : []; // keep: routes made earlier stay as they are
    for (const r of c.routes) {
      const only = want.filter((w) => w.startsWith(c.id + '/')), keep = old.find((o) => o.id === r.id);
      if (only.length && !only.includes(c.id + '/' + r.id) && keep) { routes.push(keep); continue; }
      try { routes.push(await route(`${kindOf} ${c.id}/${r.id}`, r, kindOf === 'run')); } catch (e) { console.log(`${kindOf} ${c.id}/${r.id}  FAILED ${e.message}`); process.exitCode = 1; if (keep) routes.push(keep); }
    }
    mkdirSync(path.dirname(f), { recursive: true });
    const { routes: _, keep: __, ...head } = c; writeFileSync(f, JSON.stringify({ ...head, routes }) + '\n');
  });
}
await Promise.all([0, 1].map(async () => { while (jobs.length) await jobs.shift()(); }));
