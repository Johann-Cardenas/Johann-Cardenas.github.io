// Stride Lab's synthetic runner (the physical gait model its tests are marked against) as a body on
// a treadmill, with the landmarks the engine tracks. One loop is one stride.
import { T, place, TAU } from '../studio.js';
import { bodyGeometry } from '../runner.js';
import { synthGait } from '../../../../e-labs/stride-lab/src/synth/gait.js';
import { CANONICAL } from '../../../../e-labs/stride-lab/src/engine/types.js';
export const size = 1.05;
export const card = { app: 'Stride Lab', eyebrow: 'Gait analysis', title: 'Running Form', sub: 'One phone clip, 55 measurements', specs: [['CADENCE', '170 spm'], ['CONTACT', '226 ms'], ['BOUNCE', '7.4 cm'], ['STIFFNESS', '28 kN/m']] };
const PER = 60, stride = 120 / 170, Z = { hip: .088, knee: .082, ankle: .07, heel: .07, toe: .078, shoulder: .172, elbow: .235, wrist: .175, hand: .15, ear: .07 };
export async function build({ scene, camera }) {
  const { series, params: p } = synthGait({ physical: true, cadenceSpm: 170, fps: PER / stride, durationS: stride * 4 }), K = CANONICAL.length, ppm = p.fillFrac * p.imageH / p.heightM;
  const pose = (f) => { const J = {}; CANONICAL.forEach((n, c) => { const m = n.match(/^(\w+?)([LR])$/), i = (((f % PER) + PER) % PER + PER) * K + c; if (!m || !(m[1] in Z)) return; J[n] = [(series.xy[i * 2] - .5) * p.imageW / ppm, (p.imageH * .955 - series.xy[i * 2 + 1] * p.imageH) / ppm + .135, Z[m[1]] * (m[2] === 'L' ? -1 : 1)]; }); return J; };
  const mat = new T.MeshPhysicalMaterial({ vertexColors: true, roughness: .55, clearcoat: .12, clearcoatRoughness: .5 }), body = new T.Mesh(new T.BufferGeometry(), mat); body.castShadow = body.receiveShadow = true; scene.add(body);
  // treadmill: a low deck with a moving belt
  const deck = new T.Mesh(new T.BoxGeometry(1.9, .1, .74), new T.MeshPhysicalMaterial({ color: 0xe8ebee, roughness: .4, clearcoat: .5 })); deck.position.y = .05; const rubber = new T.MeshStandardMaterial({ color: 0x14181d, roughness: .9 }), belt = new T.Mesh(new T.BoxGeometry(1.84, .035, .56), rubber); belt.position.y = .1175; for (const m of [deck, belt]) { m.castShadow = m.receiveShadow = true; scene.add(m); }
  const gap = p.speedMs * stride / 8, marks = Array.from({ length: 8 }, () => { const m = new T.Mesh(new T.BoxGeometry(.012, .002, .56), new T.MeshStandardMaterial({ color: 0x55616d, roughness: .8 })); m.position.y = .136; m.receiveShadow = true; scene.add(m); return m; });
  // the near side's landmarks and the chain the engine measures between them
  const dot = new T.MeshBasicMaterial({ color: 0xffffff, depthTest: false }), rimM = new T.MeshBasicMaterial({ color: 0x0b7675, depthTest: false }), chain = [['shoulderR', 'elbowR'], ['elbowR', 'wristR'], ['shoulderR', 'hipR'], ['hipR', 'kneeR'], ['kneeR', 'ankleR'], ['ankleR', 'toeR']], pts = ['earR', 'shoulderR', 'elbowR', 'wristR', 'hipR', 'kneeR', 'ankleR', 'toeR'];
  const lines = chain.map(() => { const m = new T.Mesh(new T.CylinderGeometry(.0065, .0065, 1, 10), rimM); m.renderOrder = 5; scene.add(m); return m; }), dots = pts.map(() => { const g = new T.Group(), a = new T.Mesh(new T.SphereGeometry(.021, 20, 14), rimM), b = new T.Mesh(new T.SphereGeometry(.0125, 20, 14), dot); a.renderOrder = 6; b.renderOrder = 7; g.add(a, b); scene.add(g); return g; });
  const up = new T.Vector3(0, 1, 0), cache = new Map();
  return { update(t) {
    const f = Math.round(t * PER + 21) % PER, J = pose(f); if (!cache.has(f)) cache.set(f, bodyGeometry(J)); body.geometry = cache.get(f);
    const v = (n) => new T.Vector3(...J[n]).add(new T.Vector3(0, 0, .03));
    dots.forEach((d, i) => d.position.copy(v(pts[i]))); lines.forEach((l, i) => { const a = v(chain[i][0]), b = v(chain[i][1]), d = b.clone().sub(a); l.position.copy(a).addScaledVector(d, .5); l.scale.y = d.length(); l.quaternion.setFromUnitVectors(up, d.normalize()); });
    marks.forEach((m, i) => { const w = gap * 8; let x = ((i * gap - t * p.speedMs * stride) % w + w) % w - w / 2; m.position.x = x; m.visible = Math.abs(x) < .9; });
    place(camera, { az: .5 + .07 * Math.sin(TAU * t), ph: 1.42, r: 4.5, at: [.03, .85, 0], shift: [225, 8] });
  } };
}
