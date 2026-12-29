// The bike is the Road Bike Project's own model (your configuration, colours and parts); the shoe is shoe.js.
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildBike } from '../../../road-bike/js/geo/bike.js';
import { decodeParams } from '../../../road-bike/js/state.js';
import { buildShoe } from './shoe.js';

// w, h: one frame in reel pixels; span: millimetres across the frame; turns: cranks per turntable turn (2:1 gear, so the loop closes)
export const ICONS = { bike: { w: 192, h: 132, span: 1850, mid: 478, tilt: 0.13, turns: 2 }, shoe: { w: 166, h: 95, span: 352, mid: 62, tilt: 0.2, turns: 0 } };
const SS = 6;

async function stage(name) {
  const I = ICONS[name], r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setSize(I.w * SS, I.h * SS); r.setClearColor(0, 0); r.outputColorSpace = T.SRGBColorSpace; r.toneMapping = T.NeutralToneMapping; r.toneMappingExposure = 1;
  r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(), pm = new T.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; scene.environmentIntensity = name === 'shoe' ? 0.62 : 1;
  const k = I.span, key = new T.DirectionalLight(0xffffff, name === 'shoe' ? 1.7 : 2.8); key.position.set(0.55 * k, 1.3 * k, 1.1 * k); key.castShadow = true; key.target.position.set(0, I.mid, 0);
  Object.assign(key.shadow.camera, { left: -k * 0.6, right: k * 0.6, top: k * 0.6, bottom: -k * 0.6, near: 0.1 * k, far: 4 * k }); key.shadow.mapSize.set(4096, 4096); key.shadow.normalBias = k * 0.0012; key.shadow.radius = 4;
  const rim = new T.DirectionalLight(0xffffff, 0.9); rim.position.set(-0.8 * k, 0.9 * k, -1.2 * k); scene.add(key, key.target, rim);
  const turn = new T.Group(); scene.add(turn);
  let crank = () => {};
  if (name === 'bike') {
    const [geo, cat] = await Promise.all(['geometry', 'components'].map((n) => fetch(new URL(`../../../road-bike/data/${n}.json`, import.meta.url)).then((x) => x.json())));
    const bike = buildBike(geo, cat.default_config, cat, { ...decodeParams('', geo.fit_defaults), crank_deg: 0, steer_deg: 0, ring: 'small', cog: 5 }); bike.updateMatrixWorld(true);
    bike.position.y = -bike.userData.groundY; const b = new T.Box3().setFromObject(bike), c = b.getCenter(new T.Vector3()); bike.position.x -= c.x; turn.add(bike);
    const L = bike.userData.layout; console.log('bike', b.getSize(new T.Vector3()).toArray().map(Math.round).join(' x '), 'gear', L.rings[L.ri], L.cogs[L.ci]); crank = (d) => bike.userData.setCrank(d);
  } else { const s = buildShoe(); s.position.x = -150; turn.add(s); }
  // a long lens a little above, aimed at the middle
  const f = 14, d = k / (2 * Math.tan((f * Math.PI) / 360) * (I.w / I.h)), cam = new T.PerspectiveCamera(f, I.w / I.h, d * 0.3, d * 3);
  cam.position.set(0, I.mid + d * Math.sin(I.tilt), d * Math.cos(I.tilt)); cam.lookAt(0, I.mid, 0);
  // slow on the side views, quick when it is edge on
  return (u) => { const a = u * 2 * Math.PI; turn.rotation.y = a - 0.36 * Math.sin(2 * a); crank(32 + 360 * I.turns * u); r.render(scene, cam); return r.domElement; };
}
await document.fonts.load('700 40px Archivo');
/** n frames of a full turn in a grid of `cols`, as a PNG data URL. */
window.sheet = async (name, n, cols) => {
  const I = ICONS[name], at = await stage(name), c = document.createElement('canvas'); c.width = I.w * cols; c.height = I.h * Math.ceil(n / cols); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
  const half = document.createElement('canvas'); half.width = I.w * 3; half.height = I.h * 3; const hg = half.getContext('2d'); hg.imageSmoothingQuality = 'high';
  for (let i = 0; i < n; i++) { hg.clearRect(0, 0, half.width, half.height); hg.drawImage(at(i / n), 0, 0, half.width, half.height); g.drawImage(half, (i % cols) * I.w, Math.floor(i / cols) * I.h, I.w, I.h); }
  return c.toDataURL('image/png');
};
window.shot = async (name, u) => { const at = await stage(name); return at(u).toDataURL('image/png'); };
window.ICONS = ICONS; window.READY = true;
