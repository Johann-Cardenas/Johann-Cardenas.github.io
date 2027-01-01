// Six muscle groups per leg as spindles that follow the joints, coloured by the joint moment they answer for.
// Schematic: one body per group, placed on the side of the limb where the group lies. Millimetres.
import * as T from 'three';

const RINGS = 16, SIDES = 10;
/** control points: [bone, share along it, distance to the front]; r: thickest radius; of: moment it works for (+ straightens) */
const GROUPS = {
  glutes: { of: ['hip', 1], r: 33, z: 6, pts: [['trunk', 0.2, -58], ['trunk', 0.0, -88], ['thigh', 0.24, -46]] },
  hipflex: { of: ['hip', -1], r: 15, z: -14, pts: [['trunk', 0.3, 26], ['trunk', 0.05, 50], ['thigh', 0.17, 20]] },
  quads: { of: ['knee', 1], r: 27, z: 4, pts: [['thigh', 0.1, 38], ['thigh', 0.42, 56], ['thigh', 0.84, 44], ['shank', 0.0, 50], ['shank', 0.13, 34]] },
  hams: { of: ['knee', -1], r: 22, z: 0, pts: [['thigh', 0.04, -58], ['thigh', 0.45, -50], ['thigh', 0.9, -40], ['shank', 0.13, -28]] },
  calf: { of: ['ankle', 1], r: 25, z: 0, pts: [['thigh', 0.95, -36], ['shank', 0.28, -42], ['shank', 0.66, -24], ['foot', -0.3, -6]] },
  shin: { of: ['ankle', -1], r: 11, z: 6, pts: [['shank', 0.1, 27], ['shank', 0.35, 29], ['shank', 0.84, 20], ['foot', 0.42, 6]] },
};
export const MUSCLES = { glutes: 'Glutes', hipflex: 'Hip flexors', quads: 'Quads', hams: 'Hamstrings', calf: 'Calf', shin: 'Shin' };
const REST = new T.Color(0x9aa4af), MID = new T.Color(0xe3a12f), HARD = new T.Color(0xd23a2c);
/** 0 to 1: how hard each group works, against its own peak in the turn (groups that stay under 12 Nm stay pale). */
export function activity(step, peak) { return Object.fromEntries(Object.entries(GROUPS).map(([k, g]) => [k, Math.max(0, step[g.of[0]] * g.of[1]) / Math.max(12, peak[k])])); }
export function peaks(steps) { return Object.fromEntries(Object.entries(GROUPS).map(([k, g]) => [k, Math.max(...steps.map((s) => s[g.of[0]] * g.of[1]))])); }

export function createMuscles() {
  const group = new T.Group(), legs = {}, c = new T.Vector3(), t = new T.Vector3(), e = new T.Vector3(), Z = new T.Vector3(0, 0, 1), v = new T.Vector3();
  for (const side of ['L', 'R']) {
    legs[side] = {};
    for (const [k, g] of Object.entries(GROUPS)) {
      const geo = new T.BufferGeometry(), n = (RINGS + 1) * SIDES, idx = []; geo.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3)); geo.setAttribute('normal', new T.BufferAttribute(new Float32Array(n * 3), 3));
      for (let i = 0; i < RINGS; i++) for (let j = 0; j < SIDES; j++) { const a = i * SIDES + j, b = i * SIDES + (j + 1) % SIDES; idx.push(a, a + SIDES, b, b, a + SIDES, b + SIDES); }
      geo.setIndex(idx); const m = new T.Mesh(geo, new T.MeshStandardMaterial({ roughness: 0.48, side: T.DoubleSide })); m.frustumCulled = false; m.raycast = () => {}; group.add(m);
      legs[side][k] = { m, g, curve: new T.CatmullRomCurve3(g.pts.map(() => new T.Vector3()), false, 'centripetal') };
    }
  }
  /** `j`: joints of both legs from rider.pose; `act`: { L, R } from activity(). `s`: body scale. */
  function update(j, act, s = 1) {
    for (const side of ['L', 'R']) {
      const q = j.sides[side], bone = (a, b) => { const x = b.x - a.x, y = b.y - a.y, l = Math.hypot(x, y); return { a, b, d: [x / l, y / l], l }; };
      const B = { thigh: bone(q.H, q.K), shank: bone(q.K, q.A), trunk: bone(q.H, { x: j.S.x, y: j.S.y, z: q.H.z }), foot: { a: q.A, d: q.leg.at, l: 130 * s } };
      const place = ([b, u, f], out) => { const o = B[b], front = b === 'trunk' ? [o.d[1], -o.d[0]] : [-o.d[1], o.d[0]], z = o.b ? o.a.z + (o.b.z - o.a.z) * u : o.a.z; out.set(o.a.x + o.d[0] * o.l * u + front[0] * f * s, o.a.y + o.d[1] * o.l * u + front[1] * f * s - (b === 'foot' ? 22 * s : 0), z); };
      for (const [k, { m, g, curve }] of Object.entries(legs[side])) {
        const a = Math.min(1, act[side][k]), sz = Math.sign(q.H.z); g.pts.forEach((p, i) => { place(p, curve.points[i]); curve.points[i].z += sz * g.z * s; });
        const P = m.geometry.attributes.position, N = m.geometry.attributes.normal;
        for (let i = 0; i <= RINGS; i++) {
          const u = i / RINGS, r = s * (2.5 + g.r * (0.94 + 0.16 * a) * Math.sin(Math.PI * Math.min(1, Math.max(0, u))) ** 0.8); curve.getPoint(u, c); curve.getTangent(u, t); e.crossVectors(Z, t).normalize();
          for (let w = 0; w < SIDES; w++) { const h = 2 * Math.PI * w / SIDES; v.copy(e).multiplyScalar(Math.cos(h)).addScaledVector(Z, Math.sin(h)); const o = i * SIDES + w; N.setXYZ(o, v.x, v.y, v.z); P.setXYZ(o, c.x + v.x * r, c.y + v.y * r, c.z + v.z * r); }
        }
        P.needsUpdate = N.needsUpdate = true; const col = m.material.color; if (a < 0.5) col.lerpColors(REST, MID, a * 2); else col.lerpColors(MID, HARD, a * 2 - 1);
      }
    }
  }
  return { group, update };
}
