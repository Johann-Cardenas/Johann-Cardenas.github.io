// The rider on the bike: the owner in the kit of the fit film (shapes from tools/rider, lettering and folds from livery.js), posed here by the
// bike-fit model instead of a recipe, so the body on the stage has the angles written in the panel.
// The pack is in metres; everything posed here is in the bike's millimetres (BB origin, +X forward, +Z drive side).
import * as T from 'three';
import { leg, upperBody } from '../model/bikefit.js';
import { livery, RECTS, cellRange } from './livery.js';

const PACK = new URL('../../assets/rider/rider.bin.gz', import.meta.url);
const N = 13, PELVIS = 0, CHEST = 1, HEAD = 2, ARM = { L: 3, R: 5 }, LEG = { L: 7, R: 10 };
const BIND_HEIGHT = 1715;                                       // the height whose limb shares match the baked limbs
const HAND_Z = { hoods: 204, tops: 96, drops: 207 };            // distance of the wrist from the middle of the bike

async function load() {
  const r = await fetch(PACK); if (!r.ok) throw new Error(`rider ${r.status}`);
  const b = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), hl = new DataView(b).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, hl))), at = 4 + hl, m = head.mesh.body, g = new T.BufferGeometry(), n = m.n;
  const set = (k, A, o, norm) => g.setAttribute(k, new T.BufferAttribute(new A(b, at + o, n * 4), 4, norm));
  const p = new Float32Array(n * 3), cell = new Float32Array(n), q = new Int16Array(b, at + m.pos, n * 4);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) p[i * 3 + c] = q[i * 4 + c] / 16000, cell[i] = q[i * 4 + 3];
  g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('cell', new T.BufferAttribute(cell, 1));
  set('normal', Int8Array, m.nor, true); set('paint', Uint8Array, m.col, true); set('look', Uint8Array, m.mr, true); set('skinIndex', Uint8Array, m.bi, false); set('skinWeight', Uint8Array, m.bw, true);
  g.setIndex(new T.BufferAttribute(new Uint16Array(b, at + m.idx, m.i), 1));
  return { geo: g, bind: head.bind, regions: head.regions };
}
/** Base colour, roughness, metal and shade come with the vertices, and so does the distance to the edge of a dark panel,
 *  which is cut here per pixel. Lettering and folds come from the sheets, looked up by the place on the unbent limb. */
function skin(regions, sheets, solid) {
  const m = new T.MeshPhysicalMaterial({ sheen: 0.1, sheenRoughness: 0.5, sheenColor: 0xbfc8d6 }), v3 = (k) => regions.map((r) => new T.Vector3(...r[k])), n = regions.length;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { cO: { value: v3('o') }, cD: { value: v3('d') }, cF: { value: v3('f') }, cS: { value: v3('s') }, cT: { value: regions.map((r) => new T.Vector2(r.t0, r.t1)) }, cR: { value: RECTS }, sheet: { value: sheets.color }, relief: { value: sheets.height }, solid });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 paint, look; attribute float cell; varying vec3 vPaint, vAt; varying vec4 vLook; flat varying float vCell;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint.rgb * paint.rgb; vLook = look; vAt = position; vCell = cell;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vPaint, vAt; varying vec4 vLook; flat varying float vCell; uniform vec3 cO[${n}], cD[${n}], cF[${n}], cS[${n}]; uniform vec2 cT[${n}]; uniform vec4 cR[${n}]; uniform sampler2D sheet, relief; uniform float solid;`)
      .replace('#include <color_fragment>', `
      int cell = int(floor(vCell + 0.5)); vec2 cuv = vec2(0.0), cdx = cuv, cdy = cuv; vec4 cr = vec4(0.0); float around = 0.0, along = 0.0, dark = 1.0;
      { float e = vLook.w - 0.5, w = max(fwidth(e), 1e-4) * 0.7; dark = smoothstep(-w, w, e); diffuseColor.rgb *= mix(vec3(0.0042, 0.0044, 0.0054), vPaint, dark); }
      if (cell >= 0) { vec3 d = vAt - cO[cell]; around = atan(dot(d, cS[cell]), dot(d, cF[cell])) / 6.2831853 + 0.5; along = dot(d, cD[cell]); cr = cR[cell];
        vec2 u = vec2(around, (along - cT[cell].x) / (cT[cell].y - cT[cell].x)); cdx = dFdx(u); cdy = dFdy(u); cdx.x -= floor(cdx.x + 0.5); cdy.x -= floor(cdy.x + 0.5); cdx *= cr.zw; cdy *= cr.zw; cuv = cr.xy + clamp(u, vec2(0.0), vec2(1.0, 0.999)) * cr.zw;
        vec4 t = textureGrad(sheet, cuv, cdx, cdy); if (t.a > 0.003) diffuseColor.rgb = mix(diffuseColor.rgb, pow(t.rgb / t.a, vec3(2.2)), t.a); }
      diffuseColor.rgb *= mix(0.72, 1.0, vLook.z);
      if (solid > 0.5 && (vAt.x > 0.2 || abs(vAt.z) > 0.212 || dot(vAt.xy - vec2(-0.3, 1.02), vec2(-0.085, 0.98)) > 0.104)) diffuseColor.a = 1.0; // only the legs are see-through`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(cell < 0 && vLook.y < 0.3 ? 0.55 : vLook.y, vLook.y, dark);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vLook.x;')
      .replace('#include <normal_fragment_maps>', `
      if (cell >= 0) { vec2 h = vec2(textureGrad(relief, cuv + cdx, cdx, cdy).r, textureGrad(relief, cuv + cdy, cdx, cdy).r) - textureGrad(relief, cuv, cdx, cdy).r; h *= 9.0;
        float px = fwidth(along) + 1e-6, near = 1.0 - smoothstep(0.00014, 0.0003, px); // knit, and the ribs of the socks
        if (cell > 6) { float a = around * 62.0, da = length(vec2(dFdx(a), dFdy(a))), q = 1.0 - smoothstep(0.25, 0.7, da > 20.0 ? 0.0 : da); vec2 g = vec2(cdx.x, cdy.x) / cr.z * 62.0 * 6.2831853; h += cos(a * 6.2831853) * g * 0.22 * q; }
        else if (near > 0.0) { float a = around * 300.0 * 6.2831853, b = along * 5200.0; h += near * 0.05 * vec2(cos(a) * cos(b) * cdx.x / cr.z * 1885.0 - sin(a) * sin(b) * dFdx(b), cos(a) * cos(b) * cdy.x / cr.z * 1885.0 - sin(a) * sin(b) * dFdy(b)); }
        vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1) * faceDirection; normal = normalize(abs(det) * normal - sign(det) * (h.x * r1 + h.y * r2)); }`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nif (vLook.y > 0.7) { material.specularF90 *= 0.4; material.specularColor *= 0.5; material.specularColorBlended *= 0.5; }')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= vLook.z; reflectedLight.indirectSpecular *= vLook.z * vLook.z;');
  };
  return m;
}

export async function createRider() {
  const { geo, bind, regions } = await load(); cellRange(regions); const group = new T.Group(), solid = { value: 0 }, mat = skin(regions, await livery(Math.min(screen.width, screen.height) < 720 ? 2048 : 4096), solid);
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
    /** 1 = solid; below that the limbs' lines read through the body, or through the legs only. */
    opacity(v, legs = false) { const clear = v < 1; solid.value = +legs; mat.transparent = clear; mat.opacity = v; veil.visible = clear; mat.needsUpdate = true; },
  };
}
