// The rider of the Fit tab: First Ranger's figure (same body, same kit), sculpted finer because here it is seen up
// close. The joints it is sculpted in are read back from First Ranger's own pack. Runs in bake.html.
import { MeshoptSimplifier as S } from 'https://cdn.jsdelivr.net/npm/meshoptimizer@0.25.0/meshopt_simplifier.module.js';
import { sculpt } from '../../../first-ranger/tools/avatar/body.js';

const FINE = 0.0034, LOSS = 0.0005;                        // metres: spacing of the sculpted points, and what simplifying may move them
const BONES = ['pelvis', 'chest', 'head', 'uarmL', 'farmL', 'uarmR', 'farmR', 'thighL', 'shankL', 'footL', 'thighR', 'shankR', 'footR'];

async function joints() {
  const r = await fetch('../../../first-ranger/assets/avatar/rider.bin.gz'), b = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const { bind } = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, new DataView(b).getUint32(0, true)))), p = (bone, end) => [0, 1, 2].map((c) => bind[BONES.indexOf(bone) * 9 + end * 3 + c] / 1e4);
  const J = { hip: p('pelvis', 0), waist: p('pelvis', 1), neck: p('chest', 1), headTop: p('head', 1) }, l = Math.hypot(1, 0.12);
  for (const [s, z] of [['L', -1], ['R', 1]]) Object.assign(J, { ['shoulder' + s]: p('uarm' + s, 0), ['elbow' + s]: p('uarm' + s, 1), ['wrist' + s]: p('farm' + s, 1), ['hand' + s]: [0.418, 0.93, 0.205 * z], ['hipJ' + s]: p('thigh' + s, 0), ['knee' + s]: p('thigh' + s, 1), ['ankle' + s]: p('shank' + s, 1), ['toe' + s]: p('foot' + s, 1), ['sole' + s]: [1 / l, -0.12 / l, 0] });
  return { J, bind };
}
/** Fewer triangles where nothing changes; edges between colours count as shape. */
function simplify(g) {
  const key = new Map(), map = new Uint32Array(g.pos.length / 3), src = [];
  for (let i = 0; i < map.length; i++) { const k = [0, 1, 2].map((c) => Math.round(g.pos[i * 3 + c] * 2e4)).join() + '|' + [0, 1, 2].map((c) => Math.round(g.nor[i * 3 + c] * 1.6)).join(); let j = key.get(k); if (j === undefined) { j = src.length; key.set(k, j); src.push(i); } map[i] = j; }
  const n = src.length, pick = (a, k) => { const o = new Float32Array(n * k); src.forEach((s, i) => { for (let c = 0; c < k; c++) o[i * k + c] = a[s * k + c]; }); return o; }, pos = pick(g.pos, 3), nor = pick(g.nor, 3), col = pick(g.col, 3), attr = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { attr[i * 6 + c] = nor[i * 3 + c]; attr[i * 6 + 3 + c] = Math.sqrt(col[i * 3 + c]); }
  const [idx] = S.simplifyWithAttributes(Uint32Array.from(g.idx, (v) => map[v]), pos, 3, attr, 6, [0.002, 0.002, 0.002, 0.3, 0.3, 0.3], null, 3000, LOSS, ['ErrorAbsolute']), [re, m] = S.compactMesh(idx);
  const take = (a, k, A = Float32Array) => { const o = new A(m * k); for (let i = 0; i < re.length; i++) if (re[i] !== 0xffffffff) for (let c = 0; c < k; c++) o[re[i] * k + c] = a[src[i] * k + c]; return o; };
  return { n: m, pos: take(g.pos, 3), nor: take(g.nor, 3), col: take(g.col, 3), mr: take(g.mr, 3), bi: take(g.bi, 4, Uint8Array), bw: take(g.bw, 4), idx };
}
/** Same layout as First Ranger's packs. */
function pack(g, bind) {
  const { n } = g, pos = new Int16Array(n * 4), nor = new Int8Array(n * 4), col = new Uint8Array(n * 4), mr = new Uint8Array(n * 4), bufs = []; let off = 0; if (n > 65535) throw new Error('too many points: ' + n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { pos[i * 4 + c] = Math.round(g.pos[i * 3 + c] * 16000); nor[i * 4 + c] = Math.round(g.nor[i * 3 + c] * 127); col[i * 4 + c] = Math.round(Math.sqrt(Math.min(1, g.col[i * 3 + c])) * 255); mr[i * 4 + c] = Math.round(g.mr[i * 3 + c] * 255); }
  const put = (a) => { const at = off, b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), pad = (4 - b.length % 4) % 4; bufs.push(b, new Uint8Array(pad)); off += b.length + pad; return at; };
  const head = { bind, mesh: { body: { n, i: g.idx.length, pos: put(pos), nor: put(nor), col: put(col), mr: put(mr), bi: put(g.bi), bw: put(Uint8Array.from(g.bw, (v) => Math.round(v * 255))), idx: put(Uint16Array.from(g.idx)) } } };
  const h = new TextEncoder().encode(JSON.stringify(head)), hl = h.length + (4 - h.length % 4) % 4, all = new Uint8Array(4 + hl + off); new DataView(all.buffer).setUint32(0, hl, true); all.fill(32, 4, 4 + hl); all.set(h, 4); let at = 4 + hl; for (const b of bufs) { all.set(b, at); at += b.length; } return all;
}
export async function bake(fine = FINE) {
  await S.ready; S.useExperimentalFeatures = true; const { J, bind } = await joints(), t = performance.now(), raw = sculpt(J, 'ride', fine), t1 = performance.now(), g = simplify(raw), u = pack(g, bind); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return { data: btoa(s), log: `${raw.pos.length / 3} points sculpted, ${g.n} kept, ${g.idx.length / 3} triangles, sculpted in ${Math.round((t1 - t) / 1000)} s, packed in ${Math.round((performance.now() - t1) / 1000)} s` };
}
