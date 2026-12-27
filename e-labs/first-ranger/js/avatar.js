/**
 * First Ranger: the figures of the fly-along, a runner and a rider on the Cannondale Synapse of the
 * Road Bike Project. Loaded on demand by app.js; draws on a small transparent canvas that a map marker carries.
 * The models are baked by tools/avatar/bake.mjs. Metres; the figure faces +X, up is +Y, its right side is +Z.
 */
import * as T from 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js';

const RAD = Math.PI / 180, BONES = 13, SIZE = 150, PX = { run: 47, ride: 50 };   // CSS pixels: canvas side, and length of a metre
const packs = {};

async function pack(name) {
  const r = await fetch(new URL(`../assets/avatar/${name}.bin.gz`, import.meta.url)); if (!r.ok) throw new Error(name + ' ' + r.status);
  const b = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), hl = new DataView(b).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, hl))), at = 4 + hl;
  for (const m of Object.values(head.mesh)) {
    const g = new T.BufferGeometry(), n = m.n, set = (k, A, o, size, norm) => g.setAttribute(k, new T.BufferAttribute(new A(b, at + o, n * size), size, norm));
    const p = new Float32Array(n * 3), q = new Int16Array(b, at + m.pos, n * 4); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) p[i * 3 + c] = q[i * 4 + c] / 16000; g.setAttribute('position', new T.BufferAttribute(p, 3));
    set('normal', Int8Array, m.nor, 4, true); set('paint', Uint8Array, m.col, 4, true); set('look', Uint8Array, m.mr, 4, true);
    if (m.bi != null) { set('skinIndex', Uint8Array, m.bi, 4, false); set('skinWeight', Uint8Array, m.bw, 4, true); }
    g.setIndex(new T.BufferAttribute(new Uint16Array(b, at + m.idx, m.i), 1)); m.geo = g;
  }
  return head;
}
const load = (n) => packs[n] || (packs[n] = pack(n).catch((e) => { delete packs[n]; throw e; }));

/** Paint, roughness and metal per vertex; `tint` colours the jersey or singlet. */
function material(tint) {
  const m = new T.MeshStandardMaterial();
  m.onBeforeCompile = (s) => {
    s.uniforms.uTint = tint;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 paint, look; varying vec3 vPaint, vLook;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint.rgb * paint.rgb; vLook = look.rgb;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uTint; varying vec3 vPaint, vLook;').replace('#include <color_fragment>', 'diffuseColor.rgb = vPaint * mix(vec3(1.0), uTint, vLook.z);').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vLook.y;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vLook.x;');
  };
  return m;
}

/** Bone frames from the packed joints: 9 integers per bone, from, to and the direction to the right. */
function frames(v, out) {
  const y = new T.Vector3(), z = new T.Vector3(), x = new T.Vector3();
  for (let i = 0; i < BONES; i++) { const o = i * 9; y.set(v[o + 3] - v[o], v[o + 4] - v[o + 1], v[o + 5] - v[o + 2]).normalize(); z.set(v[o + 6], v[o + 7], v[o + 8]); z.addScaledVector(y, -z.dot(y)).normalize(); x.crossVectors(y, z); out[i].makeBasis(x, y, z).setPosition(v[o] / 1e4, v[o + 1] / 1e4, v[o + 2] / 1e4); }
  return out;
}
const mats = () => Array.from({ length: BONES }, () => new T.Matrix4());
class Body {
  constructor(p, mat) {
    this.poses = p.poses; this.v = new Float32Array(BONES * 9);
    const inv = frames(p.bind, mats()).map((m) => m.invert()), bones = inv.map(() => { const b = new T.Bone(); b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; return b; });
    this.mesh = new T.SkinnedMesh(p.mesh.body.geo, mat); this.mesh.bindMode = T.DetachedBindMode; this.mesh.bind(new T.Skeleton(bones, inv), new T.Matrix4()); this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.world = bones.map((b) => b.matrixWorld); this.pose(0);
  }
  /** `u`: how far through the stride or the pedal turn, 0 to 1. */
  pose(u) {
    const n = this.poses.length, f = (((u % 1) + 1) % 1) * n, i = Math.floor(f) % n, k = f - Math.floor(f), a = this.poses[i], b = this.poses[(i + 1) % n], v = this.v;
    for (let j = 0; j < v.length; j++) v[j] = a[j] + (b[j] - a[j]) * k; frames(v, this.world);
  }
}

/** The runner alone, for another scene (the E-Labs card): `mesh`, and `pose(u)` for a point of the stride. */
export async function runner(color) { const b = new Body(await load('runner'), material({ value: new T.Color(color) })); return { mesh: b.mesh, pose: (u) => b.pose(u) }; }

/** A canvas with one figure on it. `o`: { ride, tint, ring }. */
export async function create(o) {
  const names = o.ride ? ['rider', 'bike'] : ['runner'], got = await Promise.all(names.map(load));
  const canvas = document.createElement('canvas'), dpr = Math.min(2, window.devicePixelRatio || 1) * (window.devicePixelRatio > 1 ? 1 : 1.5);
  const gl = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  gl.setPixelRatio(dpr); gl.setSize(SIZE, SIZE, false); gl.toneMapping = T.NeutralToneMapping; gl.toneMappingExposure = 1.05; gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(), tint = { value: new T.Color() }, mat = material(tint), turn = new T.Group(), lean = new T.Group(); scene.add(turn); turn.add(lean);
  // light: a studio of three soft panels for the reflections, and the sun of the map
  const env = new T.Scene(), panel = (c, k, x, y, z, w, h) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
  env.background = new T.Color(0x8d99a6); panel(0xffffff, 5, 0, 9, 0, 12, 12); panel(0xeaf2ff, 3, -9, 4, 3, 7, 7); panel(0xfff4e6, 3, 9, 3, 4, 6, 7); panel(0x3b3a36, 1, 0, -6, 0, 30, 30);
  const pm = new T.PMREMGenerator(gl); scene.environment = pm.fromScene(env, 0.03).texture; scene.environmentIntensity = 0.62; pm.dispose();
  const sun = new T.DirectionalLight(0xffffff, 2.6); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -1.7, right: 1.7, top: 1.9, bottom: -1.7, near: 1, far: 12 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.012; sun.shadow.radius = 3; scene.add(sun, sun.target); sun.target.position.y = 0.6;
  const floor = new T.Mesh(new T.PlaneGeometry(6, 6).rotateX(-Math.PI / 2), new T.ShadowMaterial({ opacity: 0.34 })); floor.receiveShadow = true; scene.add(floor);
  // the ground ring keeps the exact place on the course readable
  const R = o.ride ? 0.66 : 0.52, flat = (g, op) => { const m = new T.Mesh(g.rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ transparent: true, opacity: op, depthWrite: false, toneMapped: false })); m.position.y = 0.002; scene.add(m); return m; };
  const disc = flat(new T.CircleGeometry(R, 72), 0.2), rim = flat(new T.RingGeometry(R - 0.035, R + 0.015, 96), 1), edge = flat(new T.RingGeometry(R + 0.015, R + 0.045, 96), 0.9); edge.material.color.set(0xffffff);
  const body = new Body(got[0], mat); lean.add(body.mesh);
  const part = {}; if (o.ride) for (const [k, m] of Object.entries(got[1].mesh)) { const x = new T.Mesh(m.geo, mat), g = new T.Group(); g.position.set(...m.at); x.castShadow = x.receiveShadow = true; g.add(x); (k.startsWith('pedal') ? part.crank : lean).add(g); part[k] = g; if (k.startsWith('pedal')) g.position.sub(part.crank.position); }

  const cam = new T.PerspectiveCamera(18, 1, 1, 40), dist = SIZE / PX[o.ride ? 'ride' : 'run'] / 2 / Math.tan(9 * RAD), base = 0.73; // the ground point sits at 73 % of the height
  cam.setViewOffset(SIZE, SIZE, 0, -SIZE * (base - 0.5), SIZE, SIZE);
  let u = 0, wheel = 0, roll = 0, nose = 0, last = null;
  const api = {
    canvas, size: SIZE, base, get turns() { return u; },
    paint(route) { tint.value.set(route); disc.material.color.set(route); rim.material.color.set(route); },
    /** One picture. s: heading and view bearing (degrees), pitch, slope (rise over run), bend (degrees a second), dt (s), sun { az, alt }, still, dark. */
    draw(s) {
      const dt = Math.min(0.1, s.dt || 0), soft = (a, b, k) => a + (b - a) * (1 - Math.exp(-dt * k)), first = last === null; last = 1;
      const pitch = Math.max(48, Math.min(72, s.pitch)) * RAD; cam.position.set(0, Math.cos(pitch) * dist, Math.sin(pitch) * dist); cam.lookAt(0, 0, 0);
      turn.rotation.y = (90 - (s.heading - s.bearing)) * RAD; const slope = Math.max(-0.14, Math.min(0.14, s.slope || 0));
      const want = Math.max(-1, Math.min(1, (s.bend || 0) / 60)) * (o.ride ? 15 : 5) * RAD; roll = first ? 0 : soft(roll, want, 4); nose = first ? Math.atan(slope) : soft(nose, Math.atan(slope) * (o.ride ? 1.2 : 0.5), 5); lean.rotation.set(roll, 0, nose);
      if (!s.still) {
        if (o.ride) { // pedals: slower uphill, resting on a steep way down
          const cad = slope < -0.025 ? 0 : slope > 0.03 ? 72 : 88, back = u - Math.floor(u); u += cad ? cad / 60 * dt : Math.min(dt * 0.9, Math.max(0, 1 - back)); wheel += 1.15 * dt;
        } else u += dt / got[0].stride;
      }
      body.pose(u); if (o.ride) { part.crank.rotation.z = -u * 2 * Math.PI; for (const k of ['R', 'L']) { const a = u * 2 * Math.PI + (k === 'L' ? Math.PI : 0); part['pedal' + k].rotation.z = u * 2 * Math.PI + (-14 - 9 * Math.cos(a) - 6 * Math.sin(a - 0.6)) * RAD; } part.rear.rotation.z = part.front.rotation.z = -wheel * 2 * Math.PI; }
      const az = ((s.sun ? s.sun.az : 215) - s.bearing) * RAD, alt = Math.max(34, Math.min(66, s.sun ? s.sun.alt : 50)) * RAD; sun.position.set(Math.sin(az) * Math.cos(alt) * 6, Math.sin(alt) * 6 + 0.6, -Math.cos(az) * Math.cos(alt) * 6);
      floor.material.opacity = s.dark ? 0.5 : 0.34; gl.toneMappingExposure = s.dark ? 0.9 : 1.05; gl.render(scene, cam);
    }
  };
  return api;
}
