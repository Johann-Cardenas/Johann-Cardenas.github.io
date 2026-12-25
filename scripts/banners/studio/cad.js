// Loads the CAD mesh packs written by cad/*.py and dresses them in the studio's materials.
import * as T from 'three';
import { glossy } from './photo.js';

const metal = (color, roughness) => glossy(new T.MeshStandardMaterial({ color, metalness: 1, roughness }));
const paint = (color, o = {}) => glossy(new T.MeshPhysicalMaterial({ color, roughness: .5, clearcoat: 1, clearcoatRoughness: .06, ...o }));
const matte = (color, roughness = .7) => new T.MeshStandardMaterial({ color, roughness });
/** Deep dishes see less of the studio: reflections fade with depth below the rim, and turned metal keeps faint tool marks. */
const dished = (m, { deep = -165, rim = 60, least = .3, marks = 0, mark = 0 } = {}) => {
  m.onBeforeCompile = (h) => {
    h.uniforms.uPartC = { value: new T.Vector3() }; h.vertexShader = h.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPart; attribute vec3 aPart;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = aPart;');
    h.fragmentShader = h.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPart;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float pr = length(vPart.xy); float cut0 = sin(pr * 2.1 + vPart.z * 1.7) * sin(pr * .73 - vPart.z * .9 + 1.); roughnessFactor = clamp(roughnessFactor + ${marks.toFixed(3)} * cut0, .03, 1.);
        ${mark ? `float pa = atan(vPart.y, vPart.x); if (pr > 268. && vPart.z > 150. && abs(pa - ${mark.toFixed(4)}) < 13. / pr) diffuseColor.rgb = vec3(.42, .012, .01);` : ''}`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        float deepOcc = mix(${least.toFixed(2)}, 1., smoothstep(${deep.toFixed(1)}, ${rim.toFixed(1)}, vPart.z + 40. * smoothstep(250., 170., length(vPart.xy)))); radiance *= deepOcc;
        #ifdef USE_CLEARCOAT
        clearcoatRadiance *= deepOcc;
        #endif`);
  }; return m; };
export const makeMaterials = () => ({
  aluminium: dished(metal(0xd9dcdf, .17), { marks: .02, least: .34 }), chrome: metal(0xeceef0, .05), steel: metal(0xa9adb1, .34), zinc: metal(0xc3c7cb, .3), cadmium: metal(0xcdb98a, .36), brushed: metal(0xc6c9cc, .38),
  castiron: matte(0x73797e, .5), drum: matte(0x3d3733, .8), rubber: matte(0x17181a, .75), carbon: matte(0x17181a, .85), black: matte(0x1a1c1f, .6),
  aeropaint: dished(paint(0xb9bfc3, { clearcoat: .5, clearcoatRoughness: .3 }), { deep: 40, rim: 215, least: .4, mark: Math.PI * 2 * (1 - (.33 + 13 / (Math.PI * 2 * 350))) - Math.PI * 2 }), aerocap: paint(0x8d9499, { clearcoat: .5, clearcoatRoughness: .3 }), oil: paint(0x5c1f0c),
});

export async function pack(name, mats) {
  const at = (f) => new URL(`./assets/${name}${f}`, import.meta.url), [head, buf] = await Promise.all([fetch(at('.json')).then((r) => r.json()), fetch(at('.bin.gz')).then((r) => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())]), geo = {};
  for (const [k, p] of Object.entries(head)) {
    const g = new T.BufferGeometry(), ib = new T.InterleavedBuffer(new Int16Array(buf, p.at, p.v * 8), 8);
    g.setAttribute('position', new T.InterleavedBufferAttribute(ib, 3, 0, true)); g.setAttribute('normal', new T.InterleavedBufferAttribute(ib, 3, 4, true)); g.setIndex(new T.BufferAttribute(p.v < 65536 ? new Uint16Array(buf, p.at + p.v * 16, p.i) : new Uint32Array(buf, p.at + p.v * 16, p.i), 1));
    if (/wheel|inner/.test(k)) { const a = g.attributes.position, q = new Float32Array(p.v * 3); for (let i = 0; i < p.v; i++) for (let j = 0; j < 3; j++) q[i * 3 + j] = a.array.at ? a.getComponent(i, j) * p.s + p.c[j] : 0; g.setAttribute('aPart', new T.BufferAttribute(q, 3)); }
    g.boundingSphere = new T.Sphere(new T.Vector3(), 1.75); geo[k] = g;
  }
  /** A group with the named parts; repeated parts (nuts, bolts) are placed round the axle. */
  return { head, make(names = Object.keys(head), swap = {}) {
    const out = new T.Group();
    for (const k of names) {
      const p = head[k]; if (!p) throw new Error('no part ' + k); const m = swap[k] || swap[p.m] || mats[p.m]; if (!m) throw new Error('no material ' + p.m);
      const [n, start] = p.ring || [1, 0], sides = p.both ? [1, -1] : [1];
      for (const side of sides) for (let i = 0; i < n; i++) { const o = new T.Mesh(geo[k], m), h = new T.Group(); o.name = k; o.position.fromArray(p.c); o.scale.setScalar(p.s); o.castShadow = o.receiveShadow = true; h.add(o); h.rotation.z = (start + 360 * i / n) * Math.PI / 180; h.scale.y = side; out.add(h); }
    }
    return out;
  } };
}

/** What sits in each kind of truck wheel, and which way round the disc goes. */
export const WHEEL = {
  drive: ['truck-wheel', 'valve', 'lug-nuts', 'drive-hub', 'drive-shaft', 'drive-studs', 'drum'],
  trailer: ['truck-wheel', 'valve', 'lug-nuts', 'trailer-hub', 'trailer-cap', 'trailer-window', 'trailer-plug', 'trailer-bolts', 'drum'],
  steer: ['lug-nuts-steer', 'steer-cap'], bare: ['truck-wheel'],
  aircraft: ['aero-wheel', 'aero-ties', 'aero-inner', 'aero-brake', 'aero-cap', 'aero-capbolts', 'aero-capring', 'aero-valve', 'aero-plugs'],
};

/**
 * A dual assembly with its hub, the way it sits on an axle: axle along z, the outside facing +z, two
 * tires 330 mm apart. `load(rl)` sets the loaded radius of both tires, `roll(a)` turns everything.
 */
export function dual(C, t, kind) {
  const out = new T.Group(), hubs = new T.Group();
  for (const s of [1, -1]) { const m = t.make(); m.position.z = 165 * s; out.add(m); }
  const w = C.make(['truck-wheel', 'valve']), inner = C.make(['truck-wheel']), rest = C.make(WHEEL[kind].filter((n) => !['truck-wheel', 'valve', 'drum'].includes(n))), drum = C.make(['drum']);
  w.position.z = rest.position.z = 165; inner.rotation.y = Math.PI; inner.position.z = -165; drum.position.z = 117; hubs.add(w, inner, rest, drum); out.add(hubs);
  return { group: out, metal: hubs, roll: (a) => { t.roll(a); hubs.rotation.z = a; }, load: t.load, R: t.R };
}
/** One wheel on a steer axle: the disc faces out. */
export function steer(C, t) {
  const out = new T.Group(), hubs = new T.Group(), w = C.make(['truck-wheel']), rest = C.make(WHEEL.steer), drum = C.make(['drum']); w.rotation.y = Math.PI; drum.position.z = 283; hubs.add(w, rest, drum); out.add(t.make(), hubs);
  return { group: out, metal: hubs, roll: (a) => { t.roll(a); hubs.rotation.z = a; }, load: t.load, R: t.R };
}
export function aircraft(C, t) {
  const out = new T.Group(), hubs = C.make(WHEEL.aircraft); out.add(t.make(), hubs);
  return { group: out, metal: hubs, roll: (a) => { t.roll(a); hubs.rotation.z = a; }, load: t.load, R: t.R };
}
/** Gives every mirror in `o` the reflections seen from `at`. */
export function reflect(o, env, intensity = 1) { o.traverse((m) => { if (m.isMesh && m.material.defines?.GLOSSY !== undefined) { m.material.envMap = env; m.material.envMapIntensity = intensity; } }); }
