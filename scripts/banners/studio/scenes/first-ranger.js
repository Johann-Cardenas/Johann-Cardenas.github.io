// First Ranger's Washington, D.C. routes over a block model of the National Mall. The lines are the
// app's own data; the ground, water and buildings (assets/dc-mall.txt) are cut from OpenStreetMap
// through OpenFreeMap's tiles, in metres around C. Heights are doubled. One loop runs the route once.
import { T, ROOT, place, TAU } from '../studio.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
export const size = 1650;
const APP = ROOT + 'e-labs/first-ranger/', C = [-77.037, 38.8918], X = 1650, Y = 1400, KY = 111195, KX = KY * Math.cos(C[1] * Math.PI / 180), LOOK = 'monuments';
const COLOR = { capitol: 0x0b38b8, monuments: 0xb52a00, 'rock-creek': 0x02603f, wharf: 0x5a18cf, georgetown: 0x9a3f00 };
const json = (f) => fetch(APP + f).then((r) => r.json());
export async function card() {
  const { cities, ride } = await json('data/cities.json'), dc = cities.find((c) => c.id === 'washington-dc').routes.find((r) => r.id === LOOK), of = (l) => l.flatMap((c) => c.routes), rides = of(ride.cities);
  return { app: 'First Ranger', eyebrow: 'City runs and rides', title: 'National Mall', sub: `Washington, D.C. · ${dc.km.toFixed(1)} km · ${dc.stops.length} stops`, specs: [['CITIES', new Set([...cities, ...ride.cities].map((c) => c.id)).size], ['RUNS', of(cities).length], ['RIDES', rides.length], ['UP TO', Math.max(...rides.map((r) => r.km)).toFixed(0) + ' km']] };
}
export async function build({ scene, camera }) {
  await new Promise((ok, no) => { const s = document.createElement('script'); s.src = APP + 'js/geo.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
  const G = window.FRGeo, rows = (await (await fetch(new URL('../assets/dc-mall.txt', import.meta.url))).text()).split('\n').map((l) => { const [k, r] = l.split(':'); return { k: k[0], v: k.slice(1), r: r.split('|').map((s) => s.split(' ').map((p) => p.split(',').map(Number))) }; });
  const S = 64, top = (g, y) => { g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g; }, shape = (r) => { const s = new T.Shape(r[0].map((p) => new T.Vector2(...p))); s.holes = r.slice(1).map((h) => new T.Path(h.map((p) => new T.Vector2(...p)))); return s; };
  const add = (gs, m, cast = false) => { const o = new T.Mesh(mergeGeometries(gs), m); o.castShadow = cast; o.receiveShadow = true; scene.add(o); return o; }, std = (color, roughness = .85, o = {}) => new T.MeshPhysicalMaterial({ color, roughness, ...o });
  const flat = (k, v, y, m) => add(rows.filter((x) => x.k === k && (!v || x.v === v)).map((x) => top(new T.ShapeGeometry(shape(x.r)), y)), m);
  const base = new T.Mesh(new T.BoxGeometry(2 * X, S, 2 * Y), std(0xf1efe9)); base.position.y = S / 2; base.castShadow = base.receiveShadow = true; scene.add(base);
  flat('g', '1', S + 1.2, std(0x93b975)); flat('g', '2', S + 2.4, std(0x5f9450)); flat('w', '', S + 3.6, std(0x2f86ad, .25, { clearcoat: .6 }));
  // streets as flat strips, wider for bigger roads
  const strip = (p, w, y) => { const v = [], ix = []; p.forEach((q, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1; v.push(q[0] - dy / n * w, y, -(q[1] + dx / n * w), q[0] + dy / n * w, y, -(q[1] - dx / n * w)); if (i) { const k = i * 2; ix.push(k - 2, k - 1, k, k - 1, k + 1, k); } }); const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.setIndex(ix); g.computeVertexNormals(); return g; };
  add(rows.filter((x) => x.k === 'r' && !x.v.endsWith('t') && x.r[0].length > 1).map((x) => strip(x.r[0], [0, 5, 8, 11][+x.v[0]], S + 4 + +x.v[0])), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .9, side: T.DoubleSide }));
  add(rows.filter((x) => x.k === 'b').map((x) => { const h = Math.max(8, Math.min(+x.v, 60)) * 2; return top(new T.ExtrudeGeometry(shape(x.r), { depth: h, bevelEnabled: false }), S); }), std(0xd9dcdf, .75), true);
  // the Washington Monument, which the building data leaves out at this size
  const mon = new T.Mesh(new T.CylinderGeometry(9, 17, 310, 4), std(0xffffff, .5)), tip = new T.Mesh(new T.ConeGeometry(9, 26, 4), std(0xffffff, .5)), at = (ll) => [(ll[0] - C[0]) * KX, (ll[1] - C[1]) * KY], wm = at([-77.03524, 38.88948]);
  mon.position.set(wm[0], S + 155, -wm[1]); tip.position.set(wm[0], S + 323, -wm[1]); for (const m of [mon, tip]) { m.rotation.y = Math.PI / 4; m.castShadow = true; scene.add(m); }
  // routes: tubes just above the ground, cut at the edge of the block
  const { routes } = await json('data/washington-dc.json'); let main;
  for (const r of routes) {
    const p = G.decode(r.line).map(at), hot = r.id === LOOK, t = G.track(G.decode(r.line)), pts = []; let run = [];
    const flush = () => { if (run.length > 3) { const c = new T.CatmullRomCurve3(run, false, 'centripetal'), m = new T.Mesh(new T.TubeGeometry(c, run.length * 2, hot ? 15 : 9, 10), new T.MeshStandardMaterial({ color: COLOR[r.id] || 0x334155, roughness: .45 })); m.castShadow = true; scene.add(m); } run = []; };
    for (let d = 0; d <= t.len; d += 25) { const q = at(G.at(t, d)), v = new T.Vector3(q[0], S + (hot ? 26 : 14), -q[1]); if (Math.abs(q[0]) < X - 10 && Math.abs(q[1]) < Y - 10) { if (!run.length || v.distanceTo(run[run.length - 1]) > 8) run.push(v); } else flush(); pts.push(v); }
    flush(); if (hot) main = { pts, r };
  }
  const white = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .4 }), ink = new T.MeshStandardMaterial({ color: 0x17212b, roughness: .5 });
  for (const s of main.r.stops) { const q = at([s.ll[1], s.ll[0]]), o = new T.Group(), pole = new T.Mesh(new T.CylinderGeometry(4, 4, 150, 10), ink), ball = new T.Mesh(new T.SphereGeometry(30, 28, 20), ink), dot = new T.Mesh(new T.SphereGeometry(13, 20, 14), white); pole.position.y = 75; ball.position.y = 165; dot.position.set(6, 180, 24); o.add(pole, ball, dot); o.position.set(q[0], S, -q[1]); o.traverse((m) => { m.castShadow = true; }); if (!/Washington Monument/.test(s.n)) scene.add(o); }
  // the runner of the app's fly-along, far larger than life, on a ring that marks the place
  const { runner } = await import(APP + 'js/avatar.js'), man = await runner(), who = new T.Group(), ring = new T.Mesh(new T.TorusGeometry(100, 11, 16, 60).rotateX(Math.PI / 2), white), disc = new T.Mesh(new T.CylinderGeometry(95, 95, 6, 60), new T.MeshStandardMaterial({ color: COLOR[LOOK], roughness: .45 }));
  man.mesh.scale.setScalar(255); const suit = man.mesh.material, plain = suit.onBeforeCompile; suit.color.setScalar(.6); suit.onBeforeCompile = (x, r) => { plain(x, r); x.fragmentShader = x.fragmentShader.replace('*= vPaint;', '*= pow(vPaint, vec3(1.45));'); }; // the studio is far brighter than the app: deeper colors, or the coral singlet fades to skin
  who.add(man.mesh, ring, disc); man.mesh.position.y = 6; for (const m of [man.mesh, ring, disc]) m.castShadow = true; scene.add(who);
  const at_ = (f) => { const n = main.pts.length - 1, k = Math.max(0, Math.min(n, f)), i = Math.min(n - 1, Math.floor(k)); return main.pts[i].clone().lerp(main.pts[i + 1], k - i); };
  return { update(t) {
    const f = ((t + .47) % 1) * (main.pts.length - 1), v = at_(f), a = at_(f - 5), b = at_(f + 5);
    who.position.set(v.x, S + 38, v.z); who.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x); man.pose(t * 6);
    place(camera, { az: -.42 + .07 * Math.sin(TAU * t), ph: .86, r: 8050, at: [0, 0, 60], shift: [190, 42] });
  } };
}
