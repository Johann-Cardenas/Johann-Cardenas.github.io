// Product-photo renderer for the detailed scenes. Every frame is the average of many exposures; each
// one is lit by a single point of the key softbox or of the studio dome, with its own shadow map and
// a sub-pixel camera shift. Shadows, ambient occlusion in tread grooves and antialiasing all come out
// of that average. Mirrors (materials passed through `glossy`) also reflect the studio, or a probe
// taken inside the scene.
import * as T from 'three';
import { W, H, TAU } from './studio.js';

const cut = (s, a, b) => { if (!s.includes(a)) throw new Error('three.js shader chunk changed: ' + a.slice(0, 60)); return s.replace(a, b); };
const C = T.ShaderChunk;
C.lights_fragment_maps = cut(C.lights_fragment_maps, 'iblIrradiance += getIBLIrradiance( geometryNormal );', '');          // diffuse light is sampled, with shadows
C.lights_fragment_maps = cut(C.lights_fragment_maps, '#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )', '#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular ) && defined( GLOSSY )');
C.lights_physical_pars_fragment = cut(C.lights_physical_pars_fragment, 'reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;', '#ifndef GLOSSY\n\treflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;\n\t#endif');
C.lights_physical_pars_fragment = cut(C.lights_physical_pars_fragment, 'clearcoatSpecularDirect += ccIrradiance', 'clearcoatSpecularDirect += 0.0 * ccIrradiance');

/** Marks a material as a mirror: it reflects the studio instead of the sampled lamps. */
export const glossy = (m) => { m.defines = { ...m.defines, GLOSSY: '' }; m.needsUpdate = true; return m; };

const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const band = (x, c, w, s) => ss(c - w - s, c - w, x) * (1 - ss(c + w, c + w + s, x));
/** The studio seen from its middle: grey floor and walls, an overhead softbox, two strips, a dark flag. */
export function studioLight(x, y, z, turn = 0) {
  const c = Math.cos(turn), s = Math.sin(turn), X = x * c - z * s, Z = x * s + z * c, az = Math.atan2(X, Z);
  if (y < 0) { const f = .30 + .34 * Math.pow(1 + y, 2.2); return [f, f, f * 1.01]; }
  let v = .62 - .30 * ss(.0, .75, y);
  v += 5.2 * band(X / Math.max(y, .02), .15, .62, .10) * band(Z / Math.max(y, .02), .35, .34, .08) * ss(.3, .5, y);
  v += 4.2 * band(az, -1.95, .13, .05) * band(y, .36, .30, .06);
  v += 3.0 * band(az, 2.35, .16, .05) * band(y, .32, .26, .06);
  v *= 1 - .78 * band(az, 1.25, .30, .12) * (1 - ss(.55, .75, y));
  return [v * .985, v, v * 1.03];
}

/** The same studio with a dark horizon and a graded sky: what chrome and paint need to look like chrome and paint. Reflections only. */
export function horizon(x, y, z, turn = 0) {
  const c = Math.cos(turn), s = Math.sin(turn), X = x * c - z * s, Z = x * s + z * c, az = Math.atan2(X, Z);
  let v = y < 0 ? (.05 + .30 * ss(.0, .5, -y)) * (.75 + 1.5 * (band(az, -1.2, .16, .3) + band(az, .45, .16, .3) + band(az, 2.0, .16, .3))) : .05 + 1.25 * ss(.03, .16, y) * Math.exp(-1.9 * Math.max(0, y - .16)) + .12 * ss(.3, 1, y);
  if (y > 0) { v += 4.6 * band(X / Math.max(y, .02), .15, .5, .12) * band(Z / Math.max(y, .02), .3, .3, .1) * ss(.35, .6, y); v += 3.2 * band(az, -1.95, .1, .05) * band(y, .42, .26, .06) + 2.4 * band(az, 2.35, .12, .05) * band(y, .4, .24, .06); }
  const warm = y < 0 ? 1.02 : 1 - .10 * ss(.1, .8, y); return [v * warm, v, v * (y < 0 ? .97 : 1.05)];
}

// ACES, inverted, so that data colours (stress, strain) reach the screen exactly as given
const inv3 = (m) => new T.Matrix3().fromArray(m).invert();
const Ai = inv3([.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777]), Ao = inv3([1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602]), EXPO = .86;
export function untone(r, g, b) {                       // display-linear in, scene-linear out
  const v = new T.Vector3(r * .985, g * .985, b * .985).applyMatrix3(Ao);
  const f = (y) => { y = Math.min(.985, y); const A = 1 - .983729 * y, B = .0245786 - .432951 * y, D = -.000090537 - .238081 * y; return (-B + Math.sqrt(Math.max(0, B * B - 4 * A * D))) / (2 * A); };
  v.set(f(v.x), f(v.y), f(v.z)).applyMatrix3(Ai).multiplyScalar(.6 / EXPO); return [v.x, v.y, v.z];
}
const lin = (c) => (c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4));
export const untone8 = (r, g, b) => untone(lin(r / 255), lin(g / 255), lin(b / 255));

export function makePhoto(canvas, { size, span = size * 1.25, centre = [0, size * .5, 0], turn = 0, samples = 96, key = 2.5, dome = 1, floorKey = .30, floorDome = .62, floorLamps = 420, floorSpan = 3.2, still = false, mirrors = studioLight }) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  const dpr = window.devicePixelRatio; renderer.setPixelRatio(dpr); renderer.setSize(W, H, false);
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = EXPO;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.setClearColor(0, 0);
  const scene = new T.Scene(), pm = new T.PMREMGenerator(renderer);
  const EW = 1024, EH = 512, px = new Float32Array(EW * EH * 4);
  for (let j = 0; j < EH; j++) for (let i = 0; i < EW; i++) {
    const v = (j + .5) / EH, u = (i + .5) / EW, th = (v - .5) * Math.PI, ph = (u - .5) * TAU, k = (j * EW + i) * 4;
    const c = mirrors(Math.cos(th) * Math.cos(ph), Math.sin(th), Math.cos(th) * Math.sin(ph), turn); px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; px[k + 3] = 1;
  }
  const sky = new T.DataTexture(px, EW, EH, T.RGBAFormat, T.FloatType); sky.mapping = T.EquirectangularReflectionMapping; sky.minFilter = sky.magFilter = T.LinearFilter; sky.needsUpdate = true;
  scene.environment = pm.fromEquirectangular(sky).texture;

  const lamp = new T.DirectionalLight(0xffffff, 1); lamp.castShadow = true; scene.add(lamp, lamp.target);
  lamp.target.position.fromArray(centre); lamp.shadow.mapSize.set(4096, 4096); lamp.shadow.radius = 1.5;
  Object.assign(lamp.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: span * .2, far: span * 5.8 });
  lamp.shadow.bias = -0.00015; lamp.shadow.normalBias = span * .0011;
  // the floor keeps its own light map: hundreds of lamps, seen from just under the floor so that nothing
  // but the floor is in the picture; heavy meshes can offer a light stand-in (`userData.proxy`)
  const catcher = new T.Mesh(new T.PlaneGeometry(span * 30, span * 30), new T.ShadowMaterial({ opacity: .3, side: T.DoubleSide })); catcher.rotation.x = -Math.PI / 2; catcher.receiveShadow = true; catcher.visible = false; scene.add(catcher);
  const FS = span * floorSpan, under = new T.OrthographicCamera(-FS, FS, FS, -FS, span - span * 2e-4, span + span * 2e-4); under.position.set(centre[0], -span, centre[2]); under.up.set(0, 0, 1); under.lookAt(centre[0], 0, centre[2]);
  const fOne = new T.WebGLRenderTarget(2048, 2048, { type: T.HalfFloatType }), fSum = new T.WebGLRenderTarget(2048, 2048, { type: T.FloatType, depthBuffer: false });
  const floor = new T.Mesh(new T.PlaneGeometry(2 * FS, 2 * FS), new T.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, uniforms: { t: { value: fSum.texture } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 u; uniform sampler2D t; void main(){ vec2 q = abs(u - .5) * 2.; float e = 1. - smoothstep(.8, 1., max(q.x, q.y)); gl_FragColor = vec4(0., 0., 0., min(.92, texture2D(t, vec2(u.x, 1. - u.y)).a) * e); }' }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(centre[0], 0, centre[2]); floor.renderOrder = -1; scene.add(floor);

  // the lamps: a disc for the key, a Fibonacci sphere weighted by the studio's own light for the rest
  const plan = (N) => {
    const nk = Math.round(N * .3), nd = N - nk, K = new T.Vector3(900, 2400, 1500).normalize().applyAxisAngle(new T.Vector3(0, 1, 0), -turn), a = new T.Vector3(0, 1, 0).cross(K).normalize(), b = K.clone().cross(a), L = [];
    for (let i = 0; i < nk; i++) { const r = .17 * Math.sqrt((i + .5) / nk), p = i * 2.39996; L.push({ d: K.clone().addScaledVector(a, r * Math.cos(p)).addScaledVector(b, r * Math.sin(p)).normalize(), key: true, c: [1, 1, .985].map((v) => v * key * N / nk), f: floorKey * N / nk }); }
    const D = []; let sum = 0; const M = nd * 40;                                             // importance: half by light, half even
    for (let i = 0; i < M; i++) { const y = 1 - 2 * (i + .5) / M, r = Math.sqrt(1 - y * y), p = i * 2.399963; const d = new T.Vector3(r * Math.cos(p), y, r * Math.sin(p)), c = studioLight(d.x, d.y, d.z, turn), w = c[1] + .25; D.push({ d, c, w }); sum += w; }
    let acc = 0, floor = 0, n = 0; const pick = [];
    for (const q of D) { acc += q.w; if (acc >= (n + .5) * sum / nd && n < nd) { n++; pick.push(q); } if (q.d.y > 0) floor += q.c[1] * q.d.y / M; }
    for (const q of pick) { const m = 2 * TAU / M * sum / q.w * dome / nd * N; L.push({ d: q.d, c: q.c.map((v) => v * m), f: q.d.y > 0 ? floorDome * q.c[1] * q.d.y / floor * (sum / q.w / M) * N / nd : 0 }); }
    const out = []; for (let i = 0, j = 0; i < N; i++) { out.push(L[j]); j = (j + Math.round(N * .381966)) % N; while (out.length < N && out.includes(L[j])) j = (j + 1) % N; }
    return out;
  };
  let N = samples, lamps = plan(N), below = plan(floorLamps).filter((q) => q.f > 0), lit = false;

  const bw = Math.round(W * dpr), bh = Math.round(H * dpr);
  const one = new T.WebGLRenderTarget(bw, bh, { type: T.HalfFloatType, depthBuffer: true, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
  const sum = new T.WebGLRenderTarget(bw, bh, { type: T.FloatType, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2)), qs = new T.Scene().add(quad), qc = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false;
  const vert = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }';
  const add = new T.ShaderMaterial({ vertexShader: vert, fragmentShader: 'varying vec2 u; uniform sampler2D t; uniform float w; void main(){ vec4 c = texture2D(t, u); gl_FragColor = vec4(min(c.rgb, vec3(6e4)) * w, c.a * w); }', uniforms: { t: { value: one.texture }, w: { value: 1 } }, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
  const show = new T.ShaderMaterial({ vertexShader: vert, fragmentShader: 'varying vec2 u; uniform sampler2D t; void main(){ vec4 c = texture2D(t, u); float a = clamp(c.a, 0., 1.); gl_FragColor = vec4(c.rgb / max(c.a, 1e-5), 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\ngl_FragColor = vec4(gl_FragColor.rgb * a, a); }', uniforms: { t: { value: sum.texture } }, blending: T.NoBlending, depthTest: false, depthWrite: false });
  const pass = (m, to) => { quad.material = m; renderer.setRenderTarget(to); renderer.render(qs, qc); };

  const light = (q) => { lamp.position.copy(lamp.target.position).addScaledVector(q.d, span * 3); lamp.color.setRGB(...q.c); lamp.shadow.radius = q.d.y < 0 ? 14 : q.key ? 1.5 : 4; catcher.material.opacity = q.f; };
  function lightFloor() {
    const swap = []; scene.traverse((o) => { if (o.userData.proxy && o.visible) swap.push(o); }); swap.forEach((o) => { o.visible = false; o.userData.proxy.visible = true; });
    const env = scene.environment; scene.environment = null; catcher.visible = true; floor.visible = false; lamp.shadow.mapSize.set(2048, 2048); if (lamp.shadow.map) { lamp.shadow.map.dispose(); lamp.shadow.map = null; }
    renderer.setRenderTarget(fSum); renderer.setClearColor(0, 0); renderer.clear(); add.uniforms.t.value = fOne.texture; add.uniforms.w.value = 1 / floorLamps;
    for (const q of below) { light(q); renderer.setRenderTarget(fOne); renderer.clear(); renderer.render(scene, under); pass(add, fSum); }
    add.uniforms.t.value = one.texture; lamp.shadow.mapSize.set(4096, 4096); lamp.shadow.map.dispose(); lamp.shadow.map = null;
    scene.environment = env; catcher.visible = false; floor.visible = true; swap.forEach((o) => { o.visible = true; o.userData.proxy.visible = false; }); lit = true;
  }
  /** Renders the scene through `camera` to the canvas. */
  function shoot(camera, n = N) {
    if (n !== N) { N = n; lamps = plan(N); }
    const v = { ...camera.view }; renderer.autoClear = false; if (!lit || !still) lightFloor();
    renderer.setRenderTarget(sum); renderer.setClearColor(0, 0); renderer.clear();
    for (let i = 0; i < N; i++) {
      const g = (a) => { const r = ((i + .5) * a) % 1; return r < .5 ? Math.sqrt(2 * r) - 1 : 1 - Math.sqrt(2 - 2 * r); };      // tent filter
      camera.setViewOffset(W, H, v.offsetX + g(.7548776662) * .85 / dpr, v.offsetY + g(.5698402910) * .85 / dpr, W, H);
      light(lamps[i]); renderer.setRenderTarget(one); renderer.clear(); renderer.render(scene, camera);
      add.uniforms.w.value = 1 / N; pass(add, sum);
    }
    camera.setViewOffset(W, H, v.offsetX, v.offsetY, W, H);
    renderer.setRenderTarget(null); renderer.clear(); pass(show, null);
  }
  /** What the scene looks like from `at`, as an environment for mirrors nearby. */
  function probe(at, hide = [], near = span * .001) {
    const rt = new T.WebGLCubeRenderTarget(512, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }), cam = new T.CubeCamera(near, span * 40, rt), was = hide.map((o) => o.visible);
    const ground = new T.Mesh(new T.PlaneGeometry(span * 60, span * 60), new T.MeshBasicMaterial({ color: new T.Color(.5, .5, .505) })); ground.rotation.x = -Math.PI / 2; ground.position.y = -span * .0005;
    const extra = [ground]; hide.forEach((o) => { o.visible = false; }); lamp.visible = false; floor.visible = false;
    for (const [x, y, z, i] of [[.3, .8, .5, 2.2], [-.7, .5, .5, .9], [.5, .4, -.8, .8], [-.6, .5, -.6, .8], [.1, -1, .1, .7]]) { const l = new T.DirectionalLight(0xffffff, i); l.position.set(x, y, z).applyAxisAngle(new T.Vector3(0, 1, 0), -turn); extra.push(l); }
    scene.add(...extra); scene.background = sky; cam.position.set(...at); renderer.autoClear = true; cam.update(renderer, scene);
    const t = pm.fromCubemap(rt.texture).texture; scene.remove(...extra); scene.background = null; hide.forEach((o, i) => { o.visible = was[i]; }); lamp.visible = floor.visible = true; rt.dispose(); return t;
  }
  return { renderer, scene, catcher, shoot, probe, k: size / 860 };
}
