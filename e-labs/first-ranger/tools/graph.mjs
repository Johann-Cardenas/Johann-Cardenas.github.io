// Best way between two points on OpenStreetMap ways loaded once per route. For route.mjs.
//   ride   road bike: bike paths, bike lanes, quiet streets and signed bike routes first. No motorways or trunk
//          roads, no stairs; busy, fast and unpaved roads only when nothing else connects.
//   run    running in a city: paths, sidewalks and quiet streets first.
//   trail  running in a park reached by car: trails first, then park roads.
import { OVERPASS } from './net.mjs';
const M = 111320, SOFT = /^(unpaved|gravel|ground|dirt|earth|grass|sand|mud|woodchips|pebblestone|rock)$/, FIRM = /^(compacted|fine_gravel)$/;
const TRAIL = { path: 1, footway: 1, cycleway: 1, track: 1.05, bridleway: 1.4, pedestrian: 1, steps: 1.3, service: 1.5, living_street: 1.5, residential: 1.7, unclassified: 1.9, tertiary: 2.6, secondary: 6 };
const RUN = { path: 1, footway: 1, cycleway: 1, pedestrian: 1, track: 1.3, bridleway: 1.8, steps: 4, living_street: 1.15, service: 1.6, residential: 1.25, unclassified: 1.5, tertiary: 1.7, secondary: 2.6, primary: 3.6 }, WALK = /^(both|left|right|yes)$/;
const LANE = /^(lane|track|opposite_lane|opposite_track|separate|buffered_lane)$/;
const ROAD = { living_street: [1.3, 1.3], residential: [1.35, 1.15], unclassified: [1.35, 1.15], road: [1.6, 1.3], tertiary: [1.75, 1.2], secondary: [3.6, 1.5], primary: [7, 2.1], service: [1.9, 1.5] };
/** Cost of one metre on a way, 0 when it may not be used. */
function rate(t, mode, signed) {
  const h = (t.highway || '').replace('_link', ''), b = t.bicycle || '', ok = /^(yes|designated|permissive|official)$/.test(b);
  if (mode === 'trail') return /^(private|no)$/.test(t.foot || t.access || '') ? 0 : TRAIL[h] || 0;
  if (mode === 'run') { const c = /^(private|no|customers)$/.test(t.foot || t.access || '') || t.construction ? 0 : RUN[h] || 0; return c > 1.2 && ['sidewalk', 'sidewalk:both', 'sidewalk:right', 'sidewalk:left'].some((k) => WALK.test(t[k] || '')) ? 1.2 : c * (SOFT.test(t.surface || '') ? 1.25 : 1); }
  if (/^(no|use_sidepath)$/.test(b) || (/^(private|no|customers)$/.test(t.access || '') && !ok) || t.construction || h === 'steps') return 0;
  let c;
  if (h === 'cycleway') c = 1;
  else if (/^(path|footway|pedestrian|track|bridleway)$/.test(h)) c = ok ? (h === 'pedestrian' ? 1.5 : 1.08) : h === 'track' ? 3 : 5; // 5: walk the bike
  else if (ROAD[h]) {
    const lane = ['cycleway', 'cycleway:right', 'cycleway:left', 'cycleway:both'].some((k) => LANE.test(t[k] || '')) || t.bicycle_road === 'yes' || t.cyclestreet === 'yes', mph = parseInt(t.maxspeed) * (/mph/.test(t.maxspeed || '') ? 1 : 0.62);
    c = ROAD[h][lane ? 1 : 0]; if (!lane && mph >= 45 && !/^(residential|unclassified|service)$/.test(h)) c *= 1.5; if (h === 'service' && /^(parking_aisle|driveway|drive-through)$/.test(t.service || '')) c = 3.5;
  } else return /^(motorway|trunk)$/.test(h) && b === 'designated' ? 4 : 0;
  if (SOFT.test(t.surface || '') || (h === 'track' && !t.surface)) c *= 4; else if (FIRM.test(t.surface || '')) c *= 1.7; else if (/cobble|^sett$/.test(t.surface || '')) c *= 1.8;
  return signed ? c * 0.72 : c;
}
/** `join`: gates and plazas the map shows without a way through, as [lat, lon, lat, lon] of the two way ends. */
export async function graph(via, get, mode, wide, join = []) {
  // how far from the straight line between waypoints to look: further when they lie far apart, because trails follow rivers
  const p = via.filter(Array.isArray), leg = Math.max(...p.slice(1).map((v, i) => Math.hypot((v[0] - p[i][0]) * M, (v[1] - p[i][1]) * M * Math.cos(v[0] * Math.PI / 180))));
  const reach = wide || (mode === 'ride' ? Math.min(2200, Math.max(900, Math.round(leg * 0.0024) * 100)) : mode === 'run' ? Math.min(1400, Math.max(800, Math.round(leg * 0.0025) * 100)) : 1100), pad = wide ? 0.03 : Math.max(0.012, reach / 75000);
  const line = p.map((v) => v[0].toFixed(4) + ',' + v[1].toFixed(4)).join(','), ride = mode === 'ride', box = [0, 1].map((i) => Math.min(...p.map((v) => v[i])) - pad).concat([0, 1].map((i) => Math.max(...p.map((v) => v[i])) + pad)).map((v) => v.toFixed(3)).join(',');
  const where = `(around:${reach},${line})`;
  const q = ride ? `[out:json][timeout:90][maxsize:400000000];(way[highway][highway!~"^(motorway|motorway_link|trunk|trunk_link|footway|proposed|construction|platform|corridor|elevator|steps|raceway)$"]${where};way[highway~"^(motorway|trunk)$"][bicycle=designated]${where};way[highway=footway][footway!=sidewalk]${where};way[highway=footway][bicycle~"yes|designated"]${where};)->.w;.w out geom qt;rel[route=bicycle](${box});way(r)${where};out ids qt;`
    : `[out:json][timeout:60];way[highway]${where};out geom qt;`;
  const d = JSON.parse(await get(OVERPASS, 'data=' + encodeURIComponent(q), (s) => s.startsWith('{') && !/"remark": "runtime error/.test(s)));
  const signed = new Set(d.elements.filter((e) => !e.geometry).map((e) => e.id)), ix = new Map(), la = [], lo = [], F = [], T = [], L = [], C = [], W = [], text = [];
  const kx = Math.cos(p[0][0] * Math.PI / 180) * M, node = (id, a, b) => { let i = id == null ? undefined : ix.get(id); if (i === undefined) { i = la.push(a) - 1; lo.push(b); if (id != null) ix.set(id, i); } return i; };
  const len = (a, b) => Math.hypot((la[a] - la[b]) * M, (lo[a] - lo[b]) * kx), cheap = [];
  for (const w of d.elements) {
    if (!w.geometry) continue; const t = w.tags || {}, c = rate(t, mode, signed.has(w.id)); if (!c) continue;
    const one = !ride || t['oneway:bicycle'] === 'no' || /opposite/.test(t.cycleway || '') ? 0 : /^(yes|1|true)$/.test(t.oneway || '') || t.junction === 'roundabout' ? 1 : t.oneway === '-1' ? -1 : 0;
    const k = text.push(Object.entries(t).filter(([k]) => /^(highway|surface|cycleway.*|bicycle|foot|bridge|maxspeed|name)$/.test(k)).map(([k, v]) => `${k}=${String(v).replace(/ /g, '_')}`).join(' ') + (signed.has(w.id) ? ' signed=yes' : '') + (one ? ' one=yes' : '')) - 1;
    let last = node(w.nodes[0], w.geometry[0].lat, w.geometry[0].lon);
    for (let i = 1; i < w.nodes.length; i++) { // points at most 60 m apart (25 on trails), so a waypoint always finds one close by
      const A = w.geometry[i - 1], B = w.geometry[i], n = Math.max(1, Math.ceil(Math.hypot((A.lat - B.lat) * M, (A.lon - B.lon) * kx) / (ride ? 60 : 25)));
      for (let j = 1; j <= n; j++) {
        const v = j < n ? node(null, A.lat + (B.lat - A.lat) * j / n, A.lon + (B.lon - A.lon) * j / n) : node(w.nodes[i], B.lat, B.lon), l = len(last, v);
        if (one >= 0) { F.push(last); T.push(v); L.push(l); C.push(c); W.push(k); } if (one <= 0) { F.push(v); T.push(last); L.push(l); C.push(c); W.push(k); }
        cheap[v] = Math.min(cheap[v] ?? 99, c); cheap[last] = Math.min(cheap[last] ?? 99, c); last = v;
      }
    }
  }
  for (const [a, b, c, d] of join) { const by = (x, y) => la.reduce((m, v, i) => { const l = Math.hypot((v - x) * M, (lo[i] - y) * kx); return l < m[0] ? [l, i] : m; }, [30, -1])[1], u = by(a, b), v = by(c, d), k = text.push('highway=footway') - 1; if (u < 0 || v < 0) throw new Error(`join: no way end near ${u < 0 ? [a, b] : [c, d]}`); for (const [x, y] of [[u, v], [v, u]]) { F.push(x); T.push(y); L.push(len(u, v)); C.push(1); W.push(k); } }
  const N = la.length, E = F.length, head = new Int32Array(N + 1), out = new Int32Array(E);
  for (const f of F) head[f + 1]++; for (let i = 0; i < N; i++) head[i + 1] += head[i]; { const at = head.slice(); F.forEach((f, e) => { out[at[f]++] = e; }); }
  const dir = F.map((f, e) => Math.atan2((la[T[e]] - la[f]) * M, (lo[T[e]] - lo[f]) * kx));
  // the largest connected part: a waypoint must not land on an island
  const part = new Int32Array(N).fill(-1); let main = 0, most = 0;
  { const adj = Array.from({ length: N }, () => []); F.forEach((f, e) => { adj[f].push(T[e]); adj[T[e]].push(f); }); for (let i = 0; i < N; i++) if (part[i] < 0) { let n = 0; const s = [i]; part[i] = i; while (s.length) { const u = s.pop(); n++; for (const v of adj[u]) if (part[v] < 0) { part[v] = i; s.push(v); } } if (n > most) { most = n; main = i; } } }
  /** Where an island comes closest to the network, to see what is missing between them. */
  const gaps = (k) => { const isle = [], land = new Map(), key = (i, a, b) => `${Math.floor(la[i] / 0.003) + a},${Math.floor(lo[i] / 0.003) + b}`; for (let i = 0; i < N; i++) if (part[i] === part[k]) isle.push(i); else if (part[i] === main) { const c = key(i, 0, 0); if (!land.has(c)) land.set(c, []); land.get(c).push(i); }
    const all = []; for (const i of isle) { let m = 1e9, j = -1; for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) for (const n of land.get(key(i, a, b)) || []) { const l = len(i, n); if (l < m) { m = l; j = n; } } if (j >= 0) all.push([m, i, j]); }
    return all.sort((p, q) => p[0] - q[0]).filter((x, i, s) => s.findIndex((y) => len(y[1], x[1]) < 150) === i).slice(0, 3).map(([m, i, j]) => `${m.toFixed(1)} m at ${la[i].toFixed(5)},${lo[i].toFixed(5)} and ${la[j].toFixed(5)},${lo[j].toFixed(5)}`).join('; '); };
  const snap = (v) => { let top = -1, m = 1e9; for (let i = 0; i < N; i++) { if (part[i] !== main) continue; const l = Math.hypot((la[i] - v[0]) * M, (lo[i] - v[1]) * kx); if (l < 400) { const s = l + 14 * (cheap[i] - 1); if (s < m) { m = s; top = i; } } } if (top < 0) { let k = -1, m = 1e9; for (let i = 0; i < N; i++) { const l = Math.hypot((la[i] - v[0]) * M, (lo[i] - v[1]) * kx); if (l < m) { m = l; k = i; } } throw new Error(`no way near ${v}: network of ${most} of ${N} points; the closest way is ${Math.round(m)} m off, on an island of ${part.filter((p) => p === part[k]).length}, at ${la[k]},${lo[k]}; gaps ${gaps(k)}`); } return top; };
  const TURN = ride ? 30 : mode === 'run' ? 12 : 6;
  return (a, b) => {
    const s = snap(a), e = snap(b), best = new Float64Array(E).fill(1e15), from = new Int32Array(E).fill(-1), done = new Uint8Array(E), heap = [];
    const push = (k, v) => { let i = heap.push([k, v]) - 1; while (i) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
    const pop = () => { const o = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; for (let i = 0; ;) { let j = 2 * i + 1; if (j >= heap.length) break; if (j + 1 < heap.length && heap[j + 1][0] < heap[j][0]) j++; if (heap[i][0] <= heap[j][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } } return o; };
    const rest = (n) => Math.hypot((la[n] - la[e]) * M, (lo[n] - lo[e]) * kx) * 0.72;
    for (let i = head[s]; i < head[s + 1]; i++) { const k = out[i]; best[k] = L[k] * C[k]; push(best[k] + rest(T[k]), k); }
    let end = -1;
    while (heap.length) {
      const k = pop()[1]; if (done[k]) continue; done[k] = 1; const u = T[k]; if (u === e) { end = k; break; }
      for (let i = head[u]; i < head[u + 1]; i++) {
        const n = out[i]; if (done[n]) continue; const back = T[n] === F[k]; let turn = Math.abs(dir[n] - dir[k]); if (turn > Math.PI) turn = 2 * Math.PI - turn;
        const c = best[k] + L[n] * C[n] + (back ? 400 : turn > 0.9 ? TURN : 0) + (C[n] > C[k] * 1.6 ? 10 : 0); if (c < best[n]) { best[n] = c; from[n] = k; push(c + rest(T[n]), n); }
      }
    }
    if (s === e) return [[la[s], lo[s], 0, '']]; if (end < 0) throw new Error(`no way from ${a} to ${b}`);
    const r = []; for (let k = end; k >= 0; k = from[k]) r.unshift([+la[T[k]].toFixed(6), +lo[T[k]].toFixed(6), 0, text[W[k]]]); r.unshift([+la[s].toFixed(6), +lo[s].toFixed(6), 0, r[0][3]]); return r;
  };
}
