// The rider on the bike: First Ranger's figure (its kit is the owner's choice; tools/rider/bake.mjs), posed here by the
// bike-fit model instead of a recipe, so the body on the stage has the angles written in the panel.
// The pack is in metres; everything posed here is in the bike's millimetres (BB origin, +X forward, +Z drive side).
import * as T from 'three';
import { leg, upperBody } from '../model/bikefit.js';

const PACK = new URL('../../assets/rider/rider.bin.gz', import.meta.url);
const N = 13, PELVIS = 0, CHEST = 1, HEAD = 2, ARM = { L: 3, R: 5 }, LEG = { L: 7, R: 10 };
const BIND_HEIGHT = 1715;                                       // the height whose limb shares match the baked limbs
const HAND_Z = { hoods: 204, tops: 96, drops: 207 };            // distance of the wrist from the middle of the bike

async function load() {
  const r = await fetch(PACK); if (!r.ok) throw new Error(`rider ${r.status}`);
  const b = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), hl = new DataView(b).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, hl))), at = 4 + hl, m = head.mesh.body, g = new T.BufferGeometry(), n = m.n;
  const set = (k, A, o, norm) => g.setAttribute(k, new T.BufferAttribute(new A(b, at + o, n * 4), 4, norm));
  const p = new Float32Array(n * 3), q = new Int16Array(b, at + m.pos, n * 4);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) p[i * 3 + c] = q[i * 4 + c] / 16000;
  g.setAttribute('position', new T.BufferAttribute(p, 3));
  set('normal', Int8Array, m.nor, true); set('paint', Uint8Array, m.col, true); set('look', Uint8Array, m.mr, true); set('skinIndex', Uint8Array, m.bi, false); set('skinWeight', Uint8Array, m.bw, true);
  g.setIndex(new T.BufferAttribute(new Uint16Array(b, at + m.idx, m.i), 1));
  return { geo: g, bind: head.bind };
}
/** Paint, roughness and metal come with the vertices. */
function skin() {
  const m = new T.MeshStandardMaterial();
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 paint, look; varying vec3 vPaint; varying vec2 vLook;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint.rgb * paint.rgb; vLook = look.rg;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPaint; varying vec2 vLook;').replace('#include <color_fragment>', 'diffuseColor.rgb *= vPaint;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vLook.y;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vLook.x;');
  };
  return m;
}

export async function createRider() {
  const { geo, bind } = await load(), group = new T.Group(), mat = skin();
  const X = new T.Vector3(), Y = new T.Vector3(), Z = new T.Vector3(), lens = [];
  /** A bone frame: y runs along the bone. `side` points to the right of the body; `w`, `l`, `d` scale its three axes. */
  const frame = (out, a, b, side, w = 1, l = 1, d = w) => { Y.subVectors(b, a).normalize(); Z.copy(side).addScaledVector(Y, -side.dot(Y)).normalize(); X.crossVectors(Y, Z); return out.makeBasis(X.multiplyScalar(w), Y.multiplyScalar(l), Z.multiplyScalar(d)).setPosition(a); };
  const at = (i) => new T.Vector3(bind[i], bind[i + 1], bind[i + 2]).multiplyScalar(1e-4), inv = [], bones = [];
  for (let i = 0; i < N; i++) {
    const a = at(i * 9), b = at(i * 9 + 3); lens.push(a.distanceTo(b));
    inv.push(frame(new T.Matrix4(), a, b, new T.Vector3(bind[i * 9 + 6], bind[i * 9 + 7], bind[i * 9 + 8])).invert());
    const o = new T.Bone(); o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false; bones.push(o);
  }
  // where the waist and the neck sit beside the line from hip to shoulder, as shares of its length
  const hip = at(0), sh = at(ARM.R * 9), u = new T.Vector2(sh.x - hip.x, sh.y - hip.y), L0 = u.length(); u.normalize();
  const local = (p) => { const x = p.x - hip.x, y = p.y - hip.y; return [(x * u.x + y * u.y) / L0, (-x * u.y + y * u.x) / L0]; };
  const waist = local(at(PELVIS * 9 + 3)), neck = local(at(CHEST * 9 + 3)), headDir = at(HEAD * 9 + 3).sub(at(HEAD * 9)).normalize();

  const skeleton = new T.Skeleton(bones, inv), bodies = [new T.MeshBasicMaterial({ colorWrite: false, transparent: true }), mat].map((m, i) => {
    const s = new T.SkinnedMesh(geo, m); s.bindMode = T.DetachedBindMode; s.bind(skeleton, new T.Matrix4()); s.frustumCulled = false; s.raycast = () => {}; s.renderOrder = i + 1; group.add(s); return s;
  });
  const [veil, body] = bodies; veil.visible = false; body.castShadow = body.receiveShadow = true; // the veil hides the far side of the body while it is see-through

  const RIGHT = new T.Vector3(0, 0, 1), P = (p, z) => new T.Vector3(p[0], p[1], z);
  /** Puts the body at crank angle `th` (right pedal, from the top). Returns the joints of the right side, for drawing. */
  function pose(th, pos, r, crank, grip = 'hoods') {
    const hand = r.grips?.[grip]?.hand ?? grip, s = r.height / BIND_HEIGHT, w = 1000 * s, up = upperBody(pos, r, grip), T0 = Math.hypot(up.S[0] - up.H[0], up.S[1] - up.H[1]), ux = (up.S[0] - up.H[0]) / T0, uy = (up.S[1] - up.H[1]) / T0;
    const on = ([a, b]) => new T.Vector3(up.H[0] + T0 * (a * ux - b * uy), up.H[1] + T0 * (a * uy + b * ux), 0);
    const put = (i, a, b, sx = 1, sz = sx) => frame(bones[i].matrixWorld, a, b, RIGHT, w * sx, a.distanceTo(b) / lens[i], w * sz);
    const H = P(up.H, 0), W = on(waist), K = on(neck); put(PELVIS, H, W); put(CHEST, W, K); put(HEAD, K, K.clone().addScaledVector(headDir, lens[HEAD] * w));
    const out = { sides: {} };
    for (const [k, z] of [['L', -1], ['R', 1]]) {
      const S = P(up.S, 178 * s * z), E = P(up.E, (hand === 'tops' ? 212 : 232) * s * z), G = P(up.W, HAND_Z[hand] * z); put(ARM[k], S, E); put(ARM[k] + 1, E, G);
      const l = leg(th + (z < 0 ? 180 : 0), pos, r, crank), hj = P(l.H, 88 * s * z), kn = P(l.K, 104 * z), an = P(l.A, 112 * z);
      const toe = P([l.A[0] + l.at[0] * 168 * s - l.up[0] * 50 * s, l.A[1] + l.at[1] * 168 * s - l.up[1] * 50 * s], 112 * z);
      put(LEG[k], hj, kn); put(LEG[k] + 1, kn, an); put(LEG[k] + 2, an, toe, (r.ankleUp + r.stack - 12.5) / (80.5 * s), 1); // the sole reaches the pedal whatever its thickness
      out.sides[k] = { H: hj, K: kn, A: an, P: P(l.P, 112 * z), toe, S, E, W: G, leg: l }; if (z > 0) Object.assign(out, out.sides[k], { upper: up });
    }
    return out;
  }
  return {
    group, pose,
    /** 1 = solid; below that the limbs' lines read through the body. */
    opacity(v) { const clear = v < 1; mat.transparent = clear; mat.opacity = v; veil.visible = clear; mat.needsUpdate = true; },
  };
}
