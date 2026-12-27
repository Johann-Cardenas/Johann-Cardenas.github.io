// Bakes the models of the fly-along marker: the Synapse from the Road Bike Project's own geometry, simplified and
// with its paint sampled into the vertices, and the two bodies of body.js with their poses. Runs in bake.html.
import * as T from 'three';
import { MeshoptSimplifier as S } from 'https://cdn.jsdelivr.net/npm/meshoptimizer@0.25.0/meshopt_simplifier.module.js';
import { buildBike } from '../../../road-bike/js/geo/bike.js';
import { decodeParams } from '../../../road-bike/js/state.js';
import { synthGait } from '../../../stride-lab/src/synth/gait.js';
import { CANONICAL } from '../../../stride-lab/src/engine/types.js';
import { sculpt, bones, add, sub, mix, unit, len } from './body.js';

const MID = 83.3, GROUND = 265, rad = Math.PI / 180;                       // bike millimetres → metres on the ground, wheelbase centred
const m3 = (p) => [(p[0] - MID) / 1000, (p[1] + GROUND) / 1000, p[2] / 1000];
await S.ready; S.useExperimentalFeatures = true; // simplifyWithAttributes

/** Fewer triangles for the same shape and colours. `err` in metres. */
function simplify(g, err, target = 0.02) {
  const key = new Map(), map = new Uint32Array(g.pos.length / 3), P = [], N = [], C = [], M = [], src = [];
  for (let i = 0; i < map.length; i++) {
    const k = [0, 1, 2].map((c) => Math.round(g.pos[i * 3 + c] * 2e4)).join() + '|' + [0, 1, 2].map((c) => Math.round(g.nor[i * 3 + c] * 1.6)).join();
    let j = key.get(k); if (j === undefined) { j = P.length / 3; key.set(k, j); src.push(i); for (let c = 0; c < 3; c++) { P.push(g.pos[i * 3 + c]); N.push(g.nor[i * 3 + c]); C.push(g.col[i * 3 + c]); M.push(g.mr[i * 3 + c]); } } map[i] = j;
  }
  const idx = new Uint32Array(g.idx.length); for (let i = 0; i < idx.length; i++) idx[i] = map[g.idx[i]];
  const pos = new Float32Array(P), attr = new Float32Array(P.length / 3 * 7); for (let i = 0; i < P.length / 3; i++) { for (let c = 0; c < 3; c++) { attr[i * 7 + c] = N[i * 3 + c]; attr[i * 7 + 3 + c] = Math.sqrt(C[i * 3 + c]); } attr[i * 7 + 6] = M[i * 3 + 2]; }
  const w = g.weights || [0.003, 0.003, 0.003, 0.05, 0.05, 0.05, 0.05]; let [out] = S.simplifyWithAttributes(idx, pos, 3, attr, 7, w, null, Math.min(idx.length, Math.max(12, Math.floor(idx.length * target / 3) * 3)), err, ['ErrorAbsolute']);
  if (g.rough && out.length > 600) { const [o] = S.simplifySloppy(out, pos, 3, null, 450, 0.007 / S.getScale(pos, 3)); if (o.length > 30) out = o; } // toothed and cut-out parts: only their mass counts at this size
  if (!out.length) return { pos: new Float32Array(0), nor: new Float32Array(0), col: new Float32Array(0), mr: new Float32Array(0), idx: new Uint32Array(0) };
  const [re, n] = S.compactMesh(out), take = (a, k) => { const o = new Float32Array(n * k); for (let i = 0; i < re.length; i++) if (re[i] !== 0xffffffff) for (let c = 0; c < k; c++) o[re[i] * k + c] = a[i * k + c]; return o; };
  const r = { pos: take(pos, 3), nor: take(new Float32Array(N), 3), col: take(new Float32Array(C), 3), mr: take(new Float32Array(M), 3), idx: out };
  if (g.bi) { r.bi = new Uint8Array(n * 4); r.bw = new Float32Array(n * 4); for (let i = 0; i < re.length; i++) if (re[i] !== 0xffffffff) for (let c = 0; c < 4; c++) { r.bi[re[i] * 4 + c] = g.bi[src[i] * 4 + c]; r.bw[re[i] * 4 + c] = g.bw[src[i] * 4 + c]; } }
  return r;
}
function join(list) {
  const n = list.reduce((s, g) => s + g.pos.length / 3, 0), o = { pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), col: new Float32Array(n * 3), mr: new Float32Array(n * 3), idx: new Uint32Array(list.reduce((s, g) => s + g.idx.length, 0)) }; let v = 0, i = 0;
  for (const g of list) { for (const k of ['pos', 'nor', 'col', 'mr']) o[k].set(g[k], v * 3); for (let j = 0; j < g.idx.length; j++) o.idx[i + j] = g.idx[j] + v; v += g.pos.length / 3; i += g.idx.length; } return o;
}

/* ---------- the bicycle ---------- */
const pixels = new Map();
function texel(map, u, v) {
  let p = pixels.get(map); if (!p) { const im = map.image, c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); p = { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data }; pixels.set(map, p); }
  u = u * map.repeat.x + map.offset.x; v = v * map.repeat.y + map.offset.y; u -= Math.floor(u); v -= Math.floor(v); if (map.flipY) v = 1 - v;
  const i = (Math.min(p.h - 1, Math.floor(v * p.h)) * p.w + Math.min(p.w - 1, Math.floor(u * p.w))) * 4; return [p.d[i], p.d[i + 1], p.d[i + 2]].map((c) => { c /= 255; return c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
}
/** One mesh of the bike in ground coordinates, colours sampled from its texture. */
function lift(m, at, inst) {
  const g = m.geometry, p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, mat = Array.isArray(m.material) ? m.material[0] : m.material, W = m.matrixWorld.clone(); if (inst != null) { const I = new T.Matrix4(); m.getMatrixAt(inst, I); W.multiply(I); }
  const nm = new T.Matrix3().getNormalMatrix(W), a = new T.Vector3(), k = p.count, o = { pos: new Float32Array(k * 3), nor: new Float32Array(k * 3), col: new Float32Array(k * 3), mr: new Float32Array(k * 3) }, flat = [mat.color.r, mat.color.g, mat.color.b];
  for (let i = 0; i < k; i++) {
    a.fromBufferAttribute(p, i).applyMatrix4(W); o.pos.set(sub(m3([a.x, a.y, a.z]), at), i * 3); a.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); o.nor.set([a.x, a.y, a.z], i * 3);
    o.col.set(mat.map && uv ? texel(mat.map, uv.getX(i), uv.getY(i)).map((c, j) => c * flat[j]) : flat, i * 3); o.mr.set([Math.min(0.92, mat.metalness ?? 0), mat.roughness ?? 0.6, 0], i * 3);
  }
  o.idx = g.index ? new Uint32Array(g.index.array) : Uint32Array.from({ length: k }, (_, i) => i); return o;
}
/** A thin square rod, for spokes: true ones would be a fifth of a pixel wide. */
function rod(a, b, r, col, mr) {
  const d = unit(sub(b, a)), u = unit([-d[1], d[0], 0]), v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], pos = [], nor = [], idx = [];
  for (const e of [a, b]) for (const [x, y] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { const n = add(u.map((c) => c * x), v, y); pos.push(...add(e, n, r)); nor.push(...n); }
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; idx.push(i, j, i + 4, j, j + 4, i + 4); } const f = (c) => new Float32Array(Array.from({ length: 8 }, () => c).flat());
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), col: f(col), mr: f(mr), idx: new Uint32Array(idx) };
}
/** A sprocket seen from afar: a thin steel ring at z, radius r, in millimetres. */
function disc(z, r) {
  const n = 28, pos = [], nor = [], idx = [], c = [0.42, 0.42, 0.44], f = (v, k) => new Float32Array(Array.from({ length: k }, () => v).flat());
  for (let i = 0; i <= n; i++) { const a = i / n * 2 * Math.PI, x = Math.cos(a), y = Math.sin(a); for (const [q, zz, w] of [[0.55, 0.9, 0.9], [1, 0.9, 0.5], [1, -0.9, -0.5], [0.55, -0.9, -0.9]]) { pos.push(x * r * q / 1000, y * r * q / 1000, (z + zz) / 1000); nor.push(...unit([x * (q - 0.5), y * (q - 0.5), w])); } }
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const a = i * 4 + k; idx.push(a, a + 1, a + 4, a + 1, a + 5, a + 4); } const k = pos.length / 3;
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), col: f(c, k), mr: f([0.9, 0.35, 0], k), idx: new Uint32Array(idx) };
}
async function bicycle() {
  const [geo, cat] = await Promise.all(['geometry', 'components'].map((n) => fetch(new URL(`../../../road-bike/data/${n}.json`, import.meta.url)).then((r) => r.json())));
  const P = { ...decodeParams('', geo.fit_defaults), crank_deg: 0, steer_deg: 0 }, bike = buildBike(geo, cat.default_config, cat, P); bike.updateMatrixWorld(true);
  const list = [], was = new Map(); bike.traverse((m) => { if (m.isMesh) { list.push(m); was.set(m, m.matrixWorld.clone()); } });
  bike.userData.setCrank(77); bike.updateMatrixWorld(true); const moved = new Set(list.filter((m) => !m.isInstancedMesh && m.matrixWorld.elements.some((v, i) => Math.abs(v - was.get(m).elements[i]) > 1e-4) || m.isInstancedMesh && /spoke/i.test(m.userData.part || ''))); bike.userData.setCrank(0); bike.updateMatrixWorld(true);
  const heavy = [], hp = bike.userData.hp, len0 = P.crank_length_mm, C = { frame: [0, 0, 0], rear: m3([hp.ra.x, hp.ra.y, 0]), front: m3([hp.fa.x, hp.fa.y, 0]), crank: m3([hp.bb.x, hp.bb.y, 0]), pedalR: m3([hp.bb.x + len0, hp.bb.y, 0]), pedalL: m3([hp.bb.x - len0, hp.bb.y, 0]) }, bin = Object.fromEntries(Object.keys(C).map((k) => [k, []]));
  const SKIP = /adapter|mount$|barrel|adjusting|spring|cover|spacer|shield|decal|print|graphic|bolt|bore|screw|pin|rivet|indicator|wordmark|nipple|spoke head|hole|wire|valve|spacers|groove|USB|pushbutton|channel|bearing|carrier/i;
  for (const m of list) {
    const name = m.userData.part || '', mat = Array.isArray(m.material) ? m.material[0] : m.material; let slot = m; while (slot && !slot.userData.slot) slot = slot.parent; slot = slot?.userData.slot; if (SKIP.test(name) || (slot === 'cables' && /guide|stop/i.test(name))) continue;
    const box = new T.Box3().setFromObject(m), mid = box.getCenter(new T.Vector3()), size = box.getSize(new T.Vector3()); if (Math.max(size.x, size.y, size.z) < 9) continue;
    const body = !moved.has(m) ? 'frame' : slot === 'pedals' ? (mid.z > 0 ? 'pedalR' : 'pedalL') : slot === 'crankset' ? 'crank' : mid.distanceTo(hp.ra) < mid.distanceTo(hp.fa) ? 'rear' : 'front', at = C[body];
    if (/spokes$/.test(name)) { for (let i = 0; i < m.count; i++) { const g = lift(m, at, i); let a = [0, 0, 0], b = a, best = 0; const n = g.pos.length / 3, q = (j) => [g.pos[j * 3], g.pos[j * 3 + 1], g.pos[j * 3 + 2]]; for (let j = 0; j < n; j++) { const l = len(sub(q(j), q(0))); if (l > best) { best = l; a = q(0); b = q(j); } } bin[body].push(rod(a, b, 0.0022, [0.16, 0.165, 0.175], [0.4, 0.45, 0])); } continue; }
    if (slot === 'chain') { if (/roller/.test(mat.name)) continue; if (/inner/.test(mat.name)) continue; const at2 = [], g0 = lift(m, at, 0); void g0; for (let i = 0; i < m.count; i++) { const g = lift(m, at, i), c = [0, 1, 2].map((k) => { let s = 0; for (let j = k; j < g.pos.length; j += 3) s += g.pos[j]; return s / (g.pos.length / 3); }); at2.push(c); } at2.forEach((c, i) => { const d = at2[(i + 1) % at2.length]; if (len(sub(c, d)) < 0.04) bin.frame.push(rod(c, d, 0.0042, [0.2, 0.2, 0.21], [0.85, 0.4, 0])); }); continue; }
    if (name === 'Cassette sprockets') { for (let i = 0; i < 10; i++) bin[body].push(disc(mid.z - size.z / 2 + size.z * i / 9, 57 - 34 * (i / 9) ** 0.8)); continue; }
    for (let i = 0; i < (m.isInstancedMesh ? m.count : 1); i++) { const g = lift(m, at, m.isInstancedMesh ? i : null), tube = slot === 'frameset' && mat.map; g.rough = !tube && !/^(wheels|tires|tape|saddle|handlebar)$/.test(slot); if (tube) g.weights = [0.002, 0.002, 0.002, 0.012, 0.012, 0.012, 0]; const lite = simplify(g, tube ? 0.0018 : /tyre|rim/i.test(name) ? 0.0015 : /sprocket|pulley/i.test(name) ? 0.006 : 0.003); bin[body].push(lite); heavy.push([lite.idx.length / 3, slot + ' ' + name, lite.pos.length / 3]); }
  }
  const out = {}; for (const k in bin) out[k] = { ...join(bin[k]), at: C[k] }; return { out, crank: len0 / 1000, heavy: heavy.sort((a, b) => b[0] - a[0]).slice(0, 24).map((h) => h[1] + ' ' + h[0] + '/' + h[2]).join(', ') };
}

/* ---------- the rider ---------- */
const ik = (H, F, a, b, dir) => { const d = sub(F, H), l = Math.min(len(d), (a + b) * 0.9995), u = unit(d), x = (a * a - b * b + l * l) / (2 * l), h = Math.sqrt(Math.max(0, a * a - x * x)), n = unit(sub(dir, u.map((v) => v * (dir[0] * u[0] + dir[1] * u[1] + dir[2] * u[2])))); return add(add(H, u, x), n, h); };
const TH = 0.42, SH = 0.412, UA = 0.293, FA = 0.25;
function rider(deg, crank) {
  const c = Math.cos(deg * rad), s = Math.sin(deg * rad), sway = 0.006 * s, hip = [-0.3, 1.02, sway * 0.6], tilt = 44 * rad, sp = [Math.cos(tilt), Math.sin(tilt), 0], waist = add(hip, [Math.cos(62 * rad), Math.sin(62 * rad), 0], 0.175), neck = add(add(hip, sp, 0.53), [0.0, 0.0, sway]);
  const J = { hip, waist, neck, headTop: add(neck, unit([0.2, 1, 0]), 0.262) }, fwd = [sp[1], -sp[0], 0];
  for (const [k, z] of [['L', -1], ['R', 1]]) {
    J['shoulder' + k] = add(add(add(neck, sp, -0.045), fwd, 0.028), [0, 0, 0.178 * z]); const grip = [0.418, 0.93, 0.205 * z]; J['hand' + k] = grip; J['wrist' + k] = [0.375, 0.952, 0.204 * z];
    J['elbow' + k] = ik(J['shoulder' + k], J['wrist' + k], UA, FA, [-0.5, -1, 0.75 * z]);
    const a = (deg + (z < 0 ? 180 : 0)) * rad, px = -MID / 1000 + crank * Math.cos(a), py = GROUND / 1000 - crank * Math.sin(a), pitch = (-14 - 9 * Math.cos(a) - 6 * Math.sin(a - 0.6)) * rad, at = [Math.cos(pitch), Math.sin(pitch), 0], up = [-at[1], at[0], 0];
    J['hipJ' + k] = add(hip, [0, 0.004 * -Math.sin(a), 0.088 * z]); J['ankle' + k] = add(add([px, py, 0.112 * z], at, -0.118), up, 0.093); J['toe' + k] = add(add(J['ankle' + k], at, 0.168), up, -0.05); J['sole' + k] = at;
    J['knee' + k] = ik(J['hipJ' + k], J['ankle' + k], TH, SH, [1, 0.35, -0.02 * z]);
  }
  return J;
}
/** Legs hanging free of the trunk and of each other, so nothing melts together while sculpting. */
function riderBind(crank) { const J = rider(0, crank); for (const [k, z] of [['L', -1], ['R', 1]]) { const H = J['hipJ' + k], K = add(H, unit([0.62, -0.78, 0.13 * z]), TH), A = add(K, unit([-0.2, -1, 0]), SH), at = unit([1, -0.12, 0]), up = [-at[1], at[0], 0]; Object.assign(J, { ['knee' + k]: K, ['ankle' + k]: A, ['sole' + k]: at, ['toe' + k]: add(add(A, at, 0.168), up, -0.05) }); } return J; }

/* ---------- the runner: Stride Lab's physical gait model on this body ---------- */
const PER = 24, GAIT = 120 / 172;
function runner() {
  const { series, params: p } = synthGait({ physical: true, cadenceSpm: 172, fps: PER / GAIT, durationS: GAIT * 4 }), K = CANONICAL.length, ppm = p.fillFrac * p.imageH / p.heightM, at = (f, n) => { const i = ((f % PER) + PER) * K + CANONICAL.indexOf(n); return [(series.xy[i * 2] - 0.5) * p.imageW / ppm, (p.imageH * 0.955 - series.xy[i * 2 + 1] * p.imageH) / ppm]; };
  const dir = (f, a, b) => { const u = at(f, a), v = at(f, b), l = Math.hypot(v[0] - u[0], v[1] - u[1]); return [(v[0] - u[0]) / l, (v[1] - u[1]) / l, 0]; }, poses = [];
  let floor = 1e9; for (let f = 0; f < PER; f++) for (const s of 'LR') floor = Math.min(floor, at(f, 'heel' + s)[1], at(f, 'toe' + s)[1]);
  for (let f = 0; f < PER; f++) {
    const thigh = { L: dir(f, 'hipL', 'kneeL'), R: dir(f, 'hipR', 'kneeR') }, swing = (thigh.R[0] - thigh.L[0]) / 2, sh = ['L', 'R'].map((s) => at(f, 'shoulder' + s)), hp = ['L', 'R'].map((s) => at(f, 'hip' + s)), lean = unit([(sh[0][0] + sh[1][0] - hp[0][0] - hp[1][0]) / 2, (sh[0][1] + sh[1][1] - hp[0][1] - hp[1][1]) / 2, 0]);
    const hip = [0, 0.93, 0], waist = add(hip, unit([lean[0] * 0.8, 1, 0]), 0.17), neck = add(hip, lean, 0.525), J = { hip, waist, neck, headTop: add(neck, unit([lean[0] + 0.12, 1, 0]), 0.262) }; let low = 1e9;
    for (const [s, z] of [['L', -1], ['R', 1]]) {
      J['hipJ' + s] = add(hip, [z * swing * 0.034, 0, 0.088 * z]); J['knee' + s] = add(J['hipJ' + s], unit(add(thigh[s], [0, 0, -0.035 * z])), TH); J['ankle' + s] = add(J['knee' + s], unit(add(dir(f, 'knee' + s, 'ankle' + s), [0, 0, -0.03 * z])), SH);
      const a = dir(f, 'heel' + s, 'toe' + s), up = [-a[1], a[0], 0]; J['sole' + s] = a; J['toe' + s] = add(add(J['ankle' + s], a, 0.168), up, -0.05);
      low = Math.min(low, add(add(J['ankle' + s], a, -0.055), up, -0.087)[1], add(add(J['ankle' + s], a, 0.17), up, -0.093)[1]);
      J['shoulder' + s] = add(add(neck, lean, -0.05), [-z * swing * 0.075, 0, 0.176 * z]); const u = dir(f, 'shoulder' + s, 'elbow' + s), w = dir(f, 'elbow' + s, 'wrist' + s); J['elbow' + s] = add(J['shoulder' + s], unit(add(u, [0, 0, 0.24 * z])), UA); J['wrist' + s] = add(J['elbow' + s], unit(add(w, [0, 0, -(0.18 + 0.4 * Math.max(0, u[0] + 0.35)) * z])), FA);
    }
    const clear = Math.min(...['L', 'R'].flatMap((s) => [at(f, 'heel' + s)[1], at(f, 'toe' + s)[1]])) - floor; for (const k in J) if (!/^sole/.test(k)) J[k] = add(J[k], [0, clear - low, 0]); poses.push(J);
  }
  const bind = structuredClone(poses[0]), hip = [0, 0.95, 0], up = [0.05, 0.9987, 0]; Object.assign(bind, { hip, waist: add(hip, up, 0.17), neck: add(hip, up, 0.525) }); bind.headTop = add(bind.neck, unit([0.14, 1, 0]), 0.262);
  for (const [s, z] of [['L', -1], ['R', 1]]) {
    bind['hipJ' + s] = add(hip, [0, 0, 0.088 * z]); bind['knee' + s] = add(bind['hipJ' + s], unit([z > 0 ? 0.42 : -0.1, -1, 0.1 * z]), TH); bind['ankle' + s] = add(bind['knee' + s], unit([z > 0 ? -0.35 : -0.75, -1, 0]), SH); const a = z > 0 ? [1, 0, 0] : unit([1, -0.5, 0]), u = [-a[1], a[0], 0]; bind['sole' + s] = a; bind['toe' + s] = add(add(bind['ankle' + s], a, 0.168), u, -0.05);
    bind['shoulder' + s] = add(add(bind.neck, up, -0.05), [0, 0, 0.176 * z]); bind['elbow' + s] = add(bind['shoulder' + s], unit([-0.35, -1, 0.42 * z]), UA); bind['wrist' + s] = add(bind['elbow' + s], unit([1, 0.12, -0.1 * z]), FA);
  }
  return { bind, poses };
}

/* ---------- packing ---------- */
const flat = (J) => bones(J).flatMap(([a, b, s]) => [...a.map((v) => Math.round(v * 1e4)), ...b.map((v) => Math.round(v * 1e4)), ...s.map((v) => Math.round(v * 1e3))]);
function pack(meshes, extra) {
  const head = { ...extra, mesh: {} }, bufs = []; let off = 0; const put = (a) => { const at = off, b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), pad = (4 - b.length % 4) % 4; bufs.push(b, new Uint8Array(pad)); off += b.length + pad; return at; };
  for (const [k, g] of Object.entries(meshes)) {
    const n = g.pos.length / 3, pos = new Int16Array(n * 4), nor = new Int8Array(n * 4), col = new Uint8Array(n * 4), mr = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { pos[i * 4 + c] = Math.round(g.pos[i * 3 + c] * 16000); nor[i * 4 + c] = Math.round(g.nor[i * 3 + c] * 127); col[i * 4 + c] = Math.round(Math.sqrt(Math.min(1, g.col[i * 3 + c])) * 255); mr[i * 4 + c] = Math.round(g.mr[i * 3 + c] * 255); }
    head.mesh[k] = { n, i: g.idx.length, at: g.at, pos: put(pos), nor: put(nor), col: put(col), mr: put(mr), ...(g.bi ? { bi: put(g.bi), bw: put(Uint8Array.from(g.bw, (v) => Math.round(v * 255))) } : {}), idx: put(Uint16Array.from(g.idx)) }; if (n > 65535) throw new Error(k + ' is too large');
  }
  const h = new TextEncoder().encode(JSON.stringify(head)), hl = h.length + (4 - h.length % 4) % 4, all = new Uint8Array(4 + hl + off); new DataView(all.buffer).setUint32(0, hl, true); all.fill(32, 4, 4 + hl); all.set(h, 4); let at = 4 + hl; for (const b of bufs) { all.set(b, at); at += b.length; } return all;
}
const FINE = 0.0042; // metres between the points of a body: fine enough for the lettering of the kits
const size = (o) => Object.entries(o).map(([k, g]) => `${k} ${g.pos.length / 3}/${g.idx.length / 3}`).join('  '), b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
/** `only`: the packs to make; all of them by default. */
export async function bake(only = ['bike', 'rider', 'runner']) {
  const out = {}, log = [], want = (k) => only.includes(k); let crank = 0.17;
  if (want('bike')) { const b = await bicycle(); crank = b.crank; log.push(b.heavy, 'bike ' + size(b.out)); out.bike = b64(pack(b.out, { crank })); }
  const lightly = { weights: [0.004, 0.004, 0.004, 0.34, 0.34, 0.34, 0] };
  if (want('rider')) { const R = { body: simplify({ ...sculpt(riderBind(crank), 'ride', FINE), ...lightly }, 0.0016) }; log.push('rider ' + size(R)); out.rider = b64(pack(R, { bind: flat(riderBind(crank)), poses: Array.from({ length: 36 }, (_, i) => flat(rider(i * 10, crank))) })); }
  if (want('runner')) { const { bind, poses } = runner(), U = { body: simplify({ ...sculpt(bind, 'run', FINE), ...lightly }, 0.0016) }; log.push('runner ' + size(U)); out.runner = b64(pack(U, { stride: GAIT, bind: flat(bind), poses: poses.map(flat) })); }
  return { out, log };
}
