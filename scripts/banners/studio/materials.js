// Pavement materials: Cross-Section Studio's own procedural textures, read out of its app.js so the
// miniatures and the app cannot drift apart. Fails loudly if the file no longer has these sections.
import * as THREE from 'three';
import { ROOT } from './studio.js';

export async function pavement() {
  const src = await fetch(new URL('e-labs/cross-section-studio/app.js', ROOT)).then((r) => r.text());
  const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('app.js section not found: ' + a); return src.slice(i, j); };
  const body = cut('function xmur3', '/* ========================================================\n       3. State'.replace(/\n/g, src.includes('\r\n') ? '\r\n' : '\n')) + cut('function cloneTex', 'function rebuildSection');
  const make = new Function('THREE', 'renderer', body + '\nreturn { MATERIALS, generateMaterial, faceMaterial };');
  const m = make(THREE, { capabilities: { getMaxAnisotropy: () => 16 } });
  /** Six face materials for a box of w x h x d millimetres. */
  const faces = (key, w, h, d) => {
    const t = m.generateMaterial(key), def = m.MATERIALS[key], L = { material: key, offsetX: 0, offsetY: 0 };
    const f = (a, b, top) => m.faceMaterial(t, def, L, a, b, top);
    const six = [f(d, h), f(d, h), f(w, d, true), f(w, d), f(w, h), f(w, h)];
    if (/^(p401|sma|binder)$/.test(key)) six.forEach((q) => { q.roughness = .95; q.color.multiplyScalar(.62); q.envMapIntensity = .55; });   // asphalt is matte: no sky in it
    return six;
  };
  const box = (key, w, h, d) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), faces(key, w, h, d)); b.castShadow = b.receiveShadow = true; return b; };
  return { ...m, faces, box };
}
