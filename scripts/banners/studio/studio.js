// The studio behind the E-Labs card miniatures: Road Bike's light (js/viewer.js), stage and
// lettering, with softer shadows. A scene module exports `size` (half the width of the subject, in
// its own units), `card` (the lettering) and `build(ctx)`, which returns { camera, update(t) } with
// t in [0, 1) running once around a seamless loop; t = 0 is the still.
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export { T };
export const W = 1310, H = 790, TAU = Math.PI * 2;
export const ROOT = new URL('../../../', import.meta.url).href;

/** Camera on a sphere: azimuth and polar angle in radians, `shift` moves the subject on the frame in pixels. */
export function place(camera, { az, ph, r, at, shift = [0, 0], fov = 28 }) {
  camera.fov = fov; camera.aspect = W / H;
  camera.near = r / 60; camera.far = r * 12;
  camera.position.set(at[0] + r * Math.sin(ph) * Math.sin(az), at[1] + r * Math.cos(ph), at[2] + r * Math.sin(ph) * Math.cos(az));
  camera.lookAt(at[0], at[1], at[2]);
  camera.setViewOffset(W, H, -shift[0], -shift[1], W, H);
  camera.updateProjectionMatrix();
}

export function clayMaterial(color, o = {}) { return new T.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.02, ...o }); }

/** Vertex or texture colours that must reach the screen as given, whatever the tone mapping does. */
export function srgb(r, g, b) { const c = new T.Color().setRGB(r / 255, g / 255, b / 255, T.SRGBColorSpace); return [c.r, c.g, c.b]; }

export function ramp(stops) {
  return (t) => {
    t = Math.min(1, Math.max(0, t));
    for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) {
      const [a, ca] = stops[i - 1], [b, cb] = stops[i], f = (t - a) / (b - a);
      return ca.map((v, k) => v + (cb[k] - v) * f);
    }
    return stops[stops.length - 1][1].slice();
  };
}

function makeScene(canvas, size) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(window.devicePixelRatio); renderer.setSize(W, H, false);
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = .86;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene(), pm = new T.PMREMGenerator(renderer), room = new RoomEnvironment();
  scene.environment = pm.fromScene(room, 0.03).texture; scene.environmentIntensity = 0.85;
  const k = size / 860;                            // Road Bike's bike is 1 720 mm long
  // the key light is eight lamps in a ring, so shadows soften with distance
  const lamps = 8;
  for (let i = 0; i < lamps; i++) {
    const a = (i / lamps) * TAU, key = new T.DirectionalLight(0xffffff, 2.6 / lamps);
    key.position.set((900 + 330 * Math.cos(a)) * k, 2400 * k, (1500 + 330 * Math.sin(a)) * k); key.castShadow = true;
    Object.assign(key.shadow.camera, { left: -1500 * k, right: 1500 * k, top: 1500 * k, bottom: -900 * k, near: 100 * k, far: 6500 * k });
    key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0003; key.shadow.normalBias = 1.6 * k; key.shadow.radius = 7;
    key.target.position.set(0, 300 * k, 0); scene.add(key, key.target);
  }
  const fill = new T.DirectionalLight(0xcfe0ff, 0.7); fill.position.set(-1500 * k, 700 * k, -1200 * k);
  const rim = new T.DirectionalLight(0xffffff, 1.1); rim.position.set(-700 * k, 1400 * k, -1800 * k);
  scene.add(fill, rim, new T.HemisphereLight(0xffffff, 0x8a8f96, 0.5));
  const catcher = new T.Mesh(new T.PlaneGeometry(14000 * k, 14000 * k), new T.ShadowMaterial({ opacity: 0.2 }));
  catcher.rotation.x = -Math.PI / 2; catcher.receiveShadow = true; scene.add(catcher);
  return { renderer, scene, catcher, k };
}

export function shadows(o, cast = true, receive = true) { o.traverse((m) => { if (m.isMesh) { m.castShadow = cast; m.receiveShadow = receive; } }); return o; }

export async function run() {
  const q = new URLSearchParams(location.search), name = q.get('scene');
  const mod = await import(`./scenes/${name}.js`);
  const canvas = document.querySelector('#c');
  await document.fonts.load('800 58px Archivo'); await document.fonts.ready;
  let frame;
  if (mod.own) frame = await mod.own(canvas);        // Road Bike brings its own viewer
  else if (mod.photo) {                              // the detailed models, see photo.js
    const { makePhoto } = await import('./photo.js'), P = makePhoto(canvas, { size: mod.size, ...mod.photo, samples: +(q.get('n') || 96) }), camera = new T.PerspectiveCamera(28, W / H, 1, 1e5);
    const s = await mod.build({ ...P, T, camera });
    frame = (t) => { s.update(t); P.shoot(camera); };
  } else {
    const S = makeScene(canvas, mod.size), camera = new T.PerspectiveCamera(28, W / H, 1, 1e5);
    const s = await mod.build({ ...S, T, camera });
    frame = (t) => { s.update(t); S.renderer.render(S.scene, camera); };
  }
  const card = typeof mod.card === 'function' ? await mod.card() : mod.card;
  if (q.get('text')) document.querySelector('#text').innerHTML = `<div class="t"><small>E-Labs / ${q.get('text') === 'app' ? card.app : card.eyebrow}</small><b>${card.title}</b><span>${card.sub}</span></div><div class="specs">${card.specs.map(([a, b]) => `<div>${a}<b>${b}</b></div>`).join('')}</div>`;
  window.CARD = card; window.frame = frame;
  frame(+q.get('t') || 0);
  await new Promise((r) => setTimeout(r, 150)); frame(+q.get('t') || 0);
  window.READY = true;
}
