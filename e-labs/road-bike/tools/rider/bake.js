// The rider of the Fit tab, packed for the browser: the shapes of sculpt.js meshed part by part, thinned, and given
// normals, bone weights, base colours and the edges of the coloured panels. Lettering, seams and folds are drawn in
// the browser (js/geo/livery.js). The joints are read back from First Ranger's own pack. Runs in bake.html.
import { MeshoptSimplifier as S } from 'https://cdn.jsdelivr.net/npm/meshoptimizer@0.25.0/meshopt_simplifier.module.js';
import { BONES, frames, parts, mesh, field, weigher, add, sub, dot, len, unit, cross, smooth } from './sculpt.js';

async function joints() {
  const r = await fetch('../../../first-ranger/assets/avatar/rider.bin.gz'), b = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const { bind } = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, new DataView(b).getUint32(0, true)))), p = (bone, end) => [0, 1, 2].map((c) => bind[BONES.indexOf(bone) * 9 + end * 3 + c] / 1e4);
  const J = { hip: p('pelvis', 0), waist: p('pelvis', 1), neck: p('chest', 1), headTop: p('head', 1) }, l = Math.hypot(1, 0.12);
  for (const [s, z] of [['L', -1], ['R', 1]]) Object.assign(J, { ['shoulder' + s]: p('uarm' + s, 0), ['elbow' + s]: p('uarm' + s, 1), ['wrist' + s]: p('farm' + s, 1), ['hand' + s]: [0.418, 0.93, 0.205 * z], ['hipJ' + s]: p('thigh' + s, 0), ['knee' + s]: p('thigh' + s, 1), ['ankle' + s]: p('shank' + s, 1), ['toe' + s]: p('foot' + s, 1), ['sole' + s]: [1 / l, -0.12 / l, 0] });
  return { J, bind };
}

const lin = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2), SKIN = '#a9745a';
// kind: [colour, roughness, metal]
const LOOK = Object.fromEntries(Object.entries({
  top: ['#d2d5d7', 0.82, 0], leg: ['#0c0d10', 0.74, 0], skin: [SKIN, 0.5, 0], neck: ['#a16c50', 0.55, 0], nose: ['#ab7458', 0.46, 0], ear: ['#a2684d', 0.52, 0], lip: ['#a06a55', 0.42, 0], nail: ['#b17f69', 0.42, 0],
  hair: ['#14110f', 0.6, 0], shell: ['#dcdcd9', 0.2, 0], vent: ['#0d0e10', 0.8, 0], inner: ['#0d0e10', 0.85, 0], frame: ['#0b0b0d', 0.2, 0], temple: ['#0b0b0d', 0.22, 0], lens: ['#0a0c12', 0.05, 0.35], strap: ['#101114', 0.8, 0], buckle: ['#08090a', 0.35, 0], band: ['#e9eaea', 0.55, 0], case: ['#15171a', 0.18, 0.3], sock: ['#cfd0cf', 0.9, 0], shoe: ['#d3d3d0', 0.36, 0], dial: ['#85898d', 0.3, 0.45], sole: ['#101114', 0.4, 0],
}).map(([k, [c, r, m]]) => [k, [lin(c), r, m]]));
/** Cloth has one look per garment, whatever shape it covers. */
const CLOTH = { jersey: 'top', tights: 'leg', sockL: 'sock', sockR: 'sock' };
const line = (P, x) => { if (x <= P[0][0]) return P[0][1]; for (let i = 1; i < P.length; i++) if (x <= P[i][0]) { const [a, b] = [P[i - 1], P[i]]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); } return P.at(-1)[1]; };

/** Signed distance (m) to the edge of the dark panel of a part: negative is dark. */
function panel(B, part) {
  const { name } = part;
  const { L, N, C, cf, cu, hf, hu } = B, NONE = 0.02;
  if (name === 'jersey') return (p, kind, bone) => {                       // black over the front of the shoulder, from the collar to a point at the elbow
    const s = p[2] < 0 ? 'L' : 'R', m = L['uarm' + s], d = sub(p, m.a), t = dot(d, m.d) / m.l, x = dot(d, m.f), y = dot(d, m.o), rear = y * 0.97 - x * 0.24 - 0.037 - 0.012 * t, sleeve = Math.max(Math.hypot(x, y) - 0.078, (t - line([[-0.05, 0.94], [0.0, 1.0], [0.05, 1.06]], x)) * m.l, rear, -y * 0.8 - x - 0.004, dot(sub(p, m.b), L['farm' + s].d) - 0.012 + Math.abs(x - 0.02) * 0.4);
    const q = sub(p, N), a = dot(q, cf), h = dot(q, cu), z = Math.abs(p[2]), soft = (u, v, k, g = 1) => { const c = Math.max(k - Math.abs(u - v), 0) / k; return g * (Math.max(g * u, g * v) + c * c * k * 0.25); }, yoke = soft(soft(-a - 0.004 + (z - 0.06) * 0.27, a - 0.05 - (z - 0.06) * 0.3, 0.02), soft(0.063 - z, -h - 0.07, 0.02), 0.02); return Math.max(soft(yoke, Math.max(sleeve, -(t + 0.06) * m.l), 0.03, -1), dot(q, B.neckDir) - 0.014); };
  if (name === 'head') return (p, kind) => { if (kind === 'ear') return NONE; const q = sub(p, C), x = dot(q, hf), y = dot(q, hu), hair = (line([[-0.1, -0.082], [-0.055, -0.078], [-0.034, -0.05], [-0.024, -0.005], [0.004, 0.006], [0.009, -0.006], [0.016, -0.005], [0.022, 0.016], [0.038, 0.036], [0.06, 0.056], [0.12, 0.07]], x) - y) * 0.75; const z = Math.abs(p[2]), c = Math.min(1, Math.max(0, (z - 0.014) / 0.037)), brow = x < 0.05 ? NONE : Math.hypot(y - 0.009 - 0.011 * c + 0.0125 * c * c * c, z - 0.014 - 0.037 * c) - 0.0035 + 0.0007 * c; // the eyebrows, over the shades
    return Math.min(hair, brow); };
  if (name === 'helmet') { const vents = part.prims.filter((q) => q.kind === 'vent'); return (p) => { const q = sub(p, C), x = dot(q, hf), y = dot(q, hu); let e = Math.min(y - line([[-0.14, 0.052], [-0.06, 0.05], [0.13, 0.049]], x), 0.02); for (const v of vents) if (len(sub(p, v.c)) < v.r + 0.01) e = Math.min(e, v.f(p) - 0.0009); return e; }; }
  return () => NONE;
}
/** Texture cells: origin, axis down the limb, and the direction at the middle of the cell. livery.js draws them in this order. */
function cells(B) {
  const { L, W, N, cf, cu } = B, R = [], put = (o, d, f, t0, t1) => { f = unit(sub(f, d.map((v) => v * dot(f, d)))); R.push({ o, d, f, s: cross(d.map((v) => -v), f), t0, t1 }); };
  put(W, cu.map((v) => -v), cf.map((v) => -v), -0.42, 0.16);
  for (const k of ['uarm', 'farm', 'thigh', 'shank']) for (const s of ['R', 'L']) { const m = L[k + s]; put(m.a, m.d, k === 'uarm' ? add(m.o, m.f, 0.75) : k === 'farm' ? add(m.f, m.o, 0.8) : m.o, m.l * { uarm: -0.2, farm: -0.1, thigh: -0.34, shank: 0.2 }[k], m.l * { uarm: 1.1, farm: 1, thigh: 1.06, shank: 1.06 }[k]); }
  return R;
}
const cellOf = (name, bone, z) => { const l = z < 0 ? 1 : 0; if (name === 'jersey') return bone.startsWith('uarm') ? 1 + l : bone.startsWith('farm') ? 3 + l : 0; if (name === 'tights') return bone.startsWith('shank') ? -1 : 5 + l; return name.startsWith('sock') ? 7 + l : -1; };

function build(J, coarse) {
  const B = frames(J), W = weigher(B), all = [], log = []; let raw = 0;
  for (const part of parts(B)) {
    part.h *= coarse; const t = performance.now(), m = mesh(part), n = m.pos.length / 3, f = field(part), edge = panel(B, part); raw += n;
    /** The shape a point of the skin belongs to. */
    const owner = (p) => { let best = null, d = 1e9; for (const q of part.prims) { const e = q.f(p); if (q.op < 0) { if (Math.abs(e) < 0.0007 && q.kind !== 'skin') return [q, best]; } else if (e < d) { d = e; best = q; } } return [best, best]; }, at = (a, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
    const attr = new Float32Array(n); for (let i = 0; i < n; i++) { const p = at(m.pos, i); attr[i] = Math.max(-0.01, Math.min(0.01, edge(p, owner(p)[0].kind, ''))); }
    const [idx] = S.simplifyWithAttributes(m.idx, m.pos, 3, attr, 1, [part.name === 'jersey' ? 2.5 : 1], null, 300, part.loss, ['ErrorAbsolute', 'Prune']), [re, k] = S.compactMesh(idx), P = new Float32Array(k * 3);
    for (let i = 0; i < n; i++) if (re[i] !== 0xffffffff) P.set(m.pos.subarray(i * 3, i * 3 + 3), re[i] * 3);
    const V = []; for (let i = 0; i < k; i++) {
      let p = at(P, i); const e = part.h * 0.35, g = (q) => unit([0, 1, 2].map((c) => { const a = [...q], b = [...q]; a[c] += e; b[c] -= e; return f(a) - f(b); })), nn = g(p), d = f(p); if (Math.abs(d) < part.h) p = add(p, nn, -d);
      const [o, bone0] = owner(p), bone = (bone0 ?? o).bone, [c, r, metal] = LOOK[CLOTH[part.name] ?? o.kind]; let ao = 1; for (const [q, w] of [[0.004, 0.28], [0.009, 0.26], [0.018, 0.22]]) ao -= w * Math.max(0, 1 - Math.max(0, f(add(p, nn, q))) / q);
      V.push({ p, n: nn, c, r, metal, ao: Math.max(0.15, ao), e: edge(p, o.kind, bone), w: W(p, bone, part.name), cell: cellOf(part.name, bone, p[2]) });
    }
    // a triangle has one cell: points between two are doubled
    const seen = new Map(), out = []; for (let i = 0; i < idx.length; i += 3) { const t3 = [idx[i], idx[i + 1], idx[i + 2]], c = V[t3[0]].cell === V[t3[1]].cell ? V[t3[0]].cell : V[t3[2]].cell; for (const v of t3) { const key = v * 16 + c + 1; let j = seen.get(key); if (j === undefined) { j = all.length; seen.set(key, j); all.push({ ...V[v], cell: c }); } out.push(j); } }
    part.out = out; log.push(`${part.name} ${n}>${seen.size} ${((performance.now() - t) / 1000).toFixed(1)}s`); (build.idx ??= []).push(out);
  }
  const idx = build.idx.flat(); build.idx = null; return { V: all, idx, raw, log, regions: cells(B) };
}
/** Same layout as First Ranger's packs; the spare fourth numbers hold the texture cell and the distance to the panel edge. */
function pack({ V, idx, regions }, bind) {
  const n = V.length, pos = new Int16Array(n * 4), nor = new Int8Array(n * 4), col = new Uint8Array(n * 4), mr = new Uint8Array(n * 4), bi = new Uint8Array(n * 4), bw = new Uint8Array(n * 4), bufs = []; let off = 0; if (n > 65535) throw new Error('too many points: ' + n);
  V.forEach((v, i) => {
    for (let c = 0; c < 3; c++) { pos[i * 4 + c] = Math.round(v.p[c] * 16000); nor[i * 4 + c] = Math.round(v.n[c] * 127); col[i * 4 + c] = Math.round(Math.sqrt(v.c[c]) * 255); } pos[i * 4 + 3] = v.cell;
    mr.set([v.metal * 255, v.r * 255, v.ao * 255, Math.max(0, Math.min(255, 127.5 + v.e / 0.02 * 127.5))], i * 4); let left = 255; v.w.forEach(([b, w], k) => { bi[i * 4 + k] = b; const q = k === v.w.length - 1 ? left : Math.round(w * 255); bw[i * 4 + k] = q; left -= q; });
  });
  const put = (a) => { const at = off, b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), pad = (4 - b.length % 4) % 4; bufs.push(b, new Uint8Array(pad)); off += b.length + pad; return at; };
  const head = { bind, regions, mesh: { body: { n, i: idx.length, pos: put(pos), nor: put(nor), col: put(col), mr: put(mr), bi: put(bi), bw: put(bw), idx: put(Uint16Array.from(idx)) } } };
  const h = new TextEncoder().encode(JSON.stringify(head, (k, v) => typeof v === 'number' ? +v.toFixed(5) : v)), hl = h.length + (4 - h.length % 4) % 4, all = new Uint8Array(4 + hl + off); new DataView(all.buffer).setUint32(0, hl, true); all.fill(32, 4, 4 + hl); all.set(h, 4); let at = 4 + hl; for (const b of bufs) { all.set(b, at); at += b.length; } return all;
}
export async function bake(coarse = 1) {
  await S.ready; S.useExperimentalFeatures = true; const { J, bind } = await joints(), t = performance.now(), g = build(J, coarse), u = pack(g, bind); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return { data: btoa(s), log: `${g.log.join('\n')}\n${g.raw} points sculpted, ${g.V.length} kept, ${g.idx.length / 3} triangles, ${Math.round((performance.now() - t) / 1000)} s` };
}
