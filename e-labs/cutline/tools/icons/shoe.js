// adidas Adizero Adios Pro 4, white with black stripes and a red collar (JR1094), size 300 mm.
// The outlines, the stripes, the collar and the eyelets were read off the maker's side views on a
// millimetre grid; the widths from the top and sole views and published lab figures. Drawn from
// scratch here: no photo is used. Fine detail is simplified, since it is shown 140 pixels wide.
// Millimetres; x heel 0 to toe 300, y up from the ground, z towards the outside of a right shoe.
import * as T from 'three';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const step = (a, b, v) => { const u = clamp((v - a) / (b - a)); return u * u * (3 - 2 * u); };
/** Smooth curve through points (monotone cubic). */
function curve(pts) {
  const n = pts.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  return (x) => {
    if (x <= pts[0][0]) return pts[0][1]; if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0; while (x > pts[i + 1][0]) i++;
    const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * pts[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * pts[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}
// side view: foam above and below, the edge of the upper (collar, then the edge along the laces, then the toe box)
const soleTop = curve([[0, 55], [10, 58.5], [20, 57], [58, 52.5], [110, 49], [155, 45], [190, 41.5], [215, 42], [245, 48], [270, 55], [285, 61], [300, 69]]);
const soleLow = curve([[0, 28], [3, 21], [10, 13], [20, 7], [35, 3], [55, 1], [80, 0], [195, 0], [215, 3], [230, 8], [250, 16], [270, 27], [285, 37.5], [294, 48], [300, 62]]);
const rimY = curve([[33, 131], [45, 126], [55, 119], [62, 112], [70, 106.5], [80, 103], [88, 103], [95, 106], [103, 111], [115, 117], [126, 121], [136, 121], [146, 117.5], [156, 112], [166, 106.5], [176, 100.5], [186, 95], [196, 91], [208, 88.5], [222, 87.5], [240, 88], [262, 88], [280, 87], [291, 83]]);
const heelX = curve([[57, 14], [75, 13], [90, 15.5], [104, 20], [110, 22], [131, 33]]), toeX = curve([[66, 298], [75, 297], [82, 292], [87, 284]]);
const tongueY = curve([[107, 137], [131, 137], [140, 130], [150, 122], [160, 115], [170, 108], [180, 101.5], [190, 96], [200, 92], [212, 89], [226, 87]]);
// plan: how far the foam reaches to the outside and the inside, the half width of the opening, and a centre line that bends to the big toe
const out = curve([[0, 0], [2, 13], [8, 26], [20, 37], [45, 42], [90, 40], [125, 42], [165, 51], [200, 58], [232, 56], [260, 47], [280, 34.5], [293, 20], [298, 10], [300, 0]]);
const inn = curve([[0, 0], [2, 13], [8, 26], [20, 36], [45, 40], [90, 35], [125, 37], [165, 48], [200, 55], [232, 55], [260, 48], [280, 37], [293, 22], [298, 11], [300, 0]]);
const gap = curve([[0, 0], [2, 7], [8, 14], [20, 21], [45, 26], [70, 26], [100, 22], [125, 16.5], [150, 13], [180, 11], [205, 9.5], [218, 6], [226, 0], [300, 0]]);
const boxy = curve([[0, 2.3], [60, 2.1], [110, 1.75], [150, 1.5], [195, 1.65], [235, 2.1], [300, 2.5]]);      // section of the upper: 2 is an ellipse
const bend = curve([[0, 0], [120, 0], [220, -3], [300, -11]]);

/** Stations along the length, close together at the round ends, once around: outside heel to toe, inside back to the heel. */
const NX = 130, NV = 34, st = Array.from({ length: NX + 1 }, (_, i) => 150 - 150 * Math.cos((Math.PI * i) / NX));
const LOOP = [...st.map((x) => ({ x, s: 1 })), ...st.slice(1, -1).reverse().map((x) => ({ x, s: -1 }))];
const wide = (x, s) => (s > 0 ? out(x) : inn(x));

/** Rows of points around the loop to a surface; u, v = side view, so one drawing per side can be projected. */
function skin(rows, mats, { flip = false } = {}) {
  const n = LOOP.length, pos = [], uv = [], idx = [[], []];
  for (const row of rows) for (const [x, y, z] of row) { pos.push(x, y, z); uv.push(x / 300, y / 150); }
  for (let r = 0; r + 1 < rows.length; r++) for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = r * n + i, b = r * n + j, c = a + n, d = b + n, side = i < NX ? 0 : 1;
    idx[side].push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex([...idx[0], ...idx[1]]); g.addGroup(0, idx[0].length, 0); g.addGroup(idx[0].length, idx[1].length, 1); g.computeVertexNormals();
  const m = new T.Mesh(g, mats); m.castShadow = m.receiveShadow = true; return m;
}

const RED = '#ee3338', BLACK = '#131416';
const STRIPES = {
  1: [[[43, 43.5], [60, 53.5], [130, 94], [138, 98.5], [167, 92.5], [165, 90], [110, 58], [91, 48], [77, 39]], [[98, 36.5], [110, 45], [119, 49], [175, 82], [185, 89.5], [214, 84.5], [212, 82], [157, 46], [148, 43], [133, 32]], [[154, 29.5], [168, 41], [175, 43], [230, 81], [235, 83.5], [271, 84], [257, 75], [240, 64], [213, 43], [206, 38], [188, 25.5]]],
  [-1]: [[[59, 51], [100, 77], [113, 83], [120, 88.5], [153, 85], [151, 81], [125, 66], [115, 61], [96, 48]], [[113, 47], [126, 56], [145, 62], [172, 80], [175, 82], [207, 78.5], [205, 75], [178, 56], [165, 50], [153, 44]], [[173, 42], [190, 50], [210, 65], [227, 78], [262, 79], [250, 71], [216, 41], [200, 40]]]
};
/* one drawing per side, for the upper and for the foam: the outside stripes run down onto the foam, the inside ones stop at it */
function drawing(s, foam) {
  const W = 3000, H = 1500, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), X = (x) => (x / 300) * W, Y = (y) => H - (y / 150) * H;
  const path = (p) => { g.beginPath(); p.forEach(([x, y]) => g.lineTo(X(x), Y(y))); g.closePath(); }, line = (p, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineJoin = 'round'; g.beginPath(); p.forEach(([x, y]) => g.lineTo(X(x), Y(y))); g.stroke(); };
  g.fillStyle = foam ? '#f3f1e4' : '#ebebf0'; g.fillRect(0, 0, W, H);
  if (!foam) {
    g.strokeStyle = 'rgba(96,100,118,.26)'; g.lineWidth = 2; for (let i = -H; i < W + H; i += 20) { g.beginPath(); g.moveTo(i, H); g.lineTo(i + H * 0.6, 0); g.moveTo(i, 0); g.lineTo(i + H * 0.6, H); g.stroke(); }      // ripstop mesh
    const glow = (x, y, rx, ry, a) => { g.save(); g.translate(X(x), Y(y)); g.scale(X(rx), (ry / 150) * H); const q = g.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, `rgba(196,246,150,${a})`); q.addColorStop(1, 'rgba(196,246,150,0)'); g.fillStyle = q; g.fillRect(-1, -1, 2, 2); g.restore(); };
    glow(96, 93, 46, 11, 0.55); glow(116, 113, 20, 9, 0.55); glow(168, 88, 26, 10, 0.45); glow(212, 84, 20, 7, 0.45);
    g.fillStyle = '#e6e5e4'; path([[22, 111], [50, 119], [66, 104], [90, 72], [67, 56], [59, 54]]); g.fill(); line([[25, 108], [35, 99], [60, 54]], 5, 'rgba(90,92,100,.55)');      // smooth heel panel
    g.save(); g.translate(X(41), Y(101)); g.rotate(Math.atan2(37 * H / 150, 23 * W / 300)); g.fillStyle = 'rgba(40,42,48,.85)'; g.font = '700 42px Archivo, Arial, sans-serif'; if (s > 0) g.fillText('ADIZERO ADIOS PRO 4', 0, 0); g.restore();
    g.fillStyle = '#f2f2ef'; path([[120, 116], [124, 109], [136, 108], [156, 100], [168, 93], [186, 88], [204, 83], [226, 82], [230, 90], [150, 125], [128, 126]]); g.fill(); line([[120, 116], [124, 109], [136, 108], [156, 100], [168, 93], [186, 88], [204, 83], [226, 82]], 4, 'rgba(110,112,120,.4)');      // eyestay
    g.fillStyle = '#33351c'; g.beginPath(); g.arc(X(126.5), Y(114.5), 13, 0, 7); g.fill();
    g.fillStyle = RED; path([[0, 150], [0, 109], [21, 109.5], [30, 115.5], [40, 118], [50, 118], [57, 116], [57, 150]]); g.fill();      // the red collar, folded over the heel
  }
  g.fillStyle = BLACK; for (const q of STRIPES[s]) if (!foam || s > 0) { path(q); g.fill(); }
  if (!foam && s > 0) { g.strokeStyle = '#e9e9ec'; g.lineWidth = 5; g.beginPath(); for (let k = 0; k <= 22; k++) g.lineTo(X(138 + k), Y(88 + (k % 2 ? 1.4 : -1.4))); g.stroke(); }
  if (foam) {
    line([[0, 53], [8, 51], [40, 37], [70, 28], [100, 18]], 5, 'rgba(96,92,70,.5)');                                     // the two layers
    if (s > 0) { line([[82, 43], [99, 24], [117, 4]], 16, 'rgba(84,80,58,.55)'); g.fillStyle = 'rgba(38,40,42,.9)'; g.font = 'italic 700 50px Archivo, Arial, sans-serif'; g.fillText('LIGHTSTRIKE PRO', X(123), Y(12)); for (const x of [169, 180]) { g.strokeStyle = 'rgba(110,106,84,.5)'; g.lineWidth = 4; g.beginPath(); g.arc(X(x), Y(11), 32, 0, 7); g.stroke(); } }
    else { g.fillStyle = 'rgba(110,106,84,.2)'; g.font = '800 250px Archivo, Arial, sans-serif'; g.save(); g.translate(X(79), Y(9)); g.scale(-1, 1); g.fillText('39', 0, 0); g.restore(); line([[190, 11], [220, 13], [250, 24], [286, 48]], 5, 'rgba(96,92,70,.45)'); }
  }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 16; return t;
}

export function buildShoe() {
  const root = new T.Group(), std = (o) => new T.MeshStandardMaterial({ roughness: 0.75, metalness: 0, side: T.DoubleSide, ...o });
  const cloth = [1, -1].map((s) => std({ map: drawing(s, false), roughness: 0.82 })), foam = [1, -1].map((s) => std({ map: drawing(s, true), roughness: 0.85 }));
  const white = std({ color: 0xf6f6f7 }), red = std({ color: RED, roughness: 0.95 }), lace = std({ color: 0xe9e9f1, roughness: 0.9 }), rubber = std({ color: 0xc9cbc6, roughness: 0.45 });

  /* foam: leans forward at the heel, bulges, a front slab standing proud of the heel one, and the arch cut out on the inside */
  const wall = [];
  for (let v = 0; v <= 18; v++) {
    const f = v / 18;
    wall.push(LOOP.map(({ x, s }) => {
      const arch = s < 0 ? 22.5 * step(106, 118, x) * step(146.5, 143.5, x) : 0, y = mix(soleLow(x) + arch, soleTop(x), f), end = step(0, 14, Math.min(x, 300 - x));
      const proud = s > 0 ? 2.8 * step(-2.5, 2.5, (x - 98) * 0.73 + (y - 25) * 0.69) * step(300, 250, x) : 0;
      const w = Math.max(0, wide(x, s) - (2.5 - 3.5 * Math.sin(Math.PI * clamp(f * 0.95 + 0.05)) + 6 * Math.pow(1 - f, 5) - proud) * end);
      return [x + step(46, 0, x) * 10 * Math.pow(f, 2.6) - step(270, 300, x) * 3 * Math.pow(1 - f, 2), y, bend(x) + s * w * (1 - 0.1 * step(40, 0, x) * f)];
    }));
  }
  root.add(skin(wall, foam));
  const under = [wall[0]]; for (let v = 1; v <= 10; v++) under.push(LOOP.map(({ x, s }, i) => { const [X, y, z] = wall[0][i], q = 1 - v / 10; return [X, (s < 0 ? mix(soleLow(x), y, step(0, 0.75, q)) : y) - 0.8 * (1 - q), mix(bend(x), z, q)]; }));
  root.add(skin(under, [rubber, rubber], { flip: true }));

  /* upper: each section goes from the foam to the edge of the opening, or over the toe box */
  const top = LOOP.map(({ x }) => { const u = x / 300; let X = mix(33, 291, u); for (let k = 0; k < 8; k++) { const Y = rimY(X); X = mix(heelX(Y), toeX(Y), u); } return [X, rimY(X)]; });
  const at = (i, f) => {
    const { x, s } = LOOP[i], u = x / 300, [Xk, Yk] = top[i], xb = mix(15, 297, u), n = boxy(x), a = (f * Math.PI) / 2, y0 = soleTop(xb) - 1.5;
    const y = mix(y0, Yk, Math.pow(Math.sin(a), 2 / n)), base = Math.max(0, wide(x, s) - 4.5 * step(0, 14, Math.min(x, 300 - x))), z = mix(gap(x), base, Math.pow(Math.max(0, Math.cos(a)), 2 / n));
    const hx = mix(heelX(y), toeX(y), u), fix = Xk - mix(heelX(Yk), toeX(Yk), u);
    return [hx + fix * f, y, bend(x) + s * (z + 1.5 * Math.sin(Math.PI * f) * step(120, 60, x))];
  };
  const upper = []; for (let v = 0; v <= NV; v++) upper.push(LOOP.map((_, i) => at(i, v / NV)));
  root.add(skin(upper, cloth));
  const rim = upper[NV], lining = [rim];
  for (let v = 1; v <= 8; v++) lining.push(rim.map(([x, y, z], i) => { const p = LOOP[i], f = v / 8, c = bend(p.x); return p.x < 120 ? [mix(x, 86, 0.05 + 0.2 * f), mix(y, 60, f), c + (z - c) * (0.9 + 0.12 * f)] : [x, y - 5 * f, c + (z - c) * (1 + 0.25 * f)]; }));
  {
    const m = skin(lining, [red, red], { flip: true }), P = m.geometry.attributes.position, c = new Float32Array(P.count * 3), a = new T.Color(RED), b = new T.Color('#eef0ea');
    for (let i = 0; i < P.count; i++) (LOOP[i % LOOP.length].x < 92 ? a : b).toArray(c, 3 * i);                 // red as far as the collar goes, light behind the laces
    m.geometry.setAttribute('color', new T.BufferAttribute(c, 3)); m.material = [std({ vertexColors: true, roughness: 0.95 }), std({ vertexColors: true, roughness: 0.95 })]; root.add(m);
  }
  const bed = new T.Mesh(new T.CircleGeometry(1, 40), std({ color: 0xd9e34a })); bed.rotation.x = -Math.PI / 2; bed.scale.set(74, 30, 1); bed.position.set(94, 64, 0); root.add(bed);

  const add = (m) => { m.castShadow = m.receiveShadow = true; root.add(m); return m; };
  const tube = (pts, r, mat) => add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p))), pts.length * 4, r, 8), mat));
  const half = (s, a, b) => LOOP.map((p, i) => [p, rim[i]]).filter(([p, q]) => p.s === s && q[0] >= a && q[0] < b).map(([, q]) => q).sort((p, q) => p[0] - q[0]);
  tube([...half(-1, 33.2, 101).reverse(), ...half(1, 33, 101)].filter((_, i) => i % 2 === 0), 2.3, red);       // padded collar
  for (const s of [1, -1]) tube(half(s, 100, 224).filter((_, i) => i % 2 === 0), 1.3, white);

  /* tongue: under the laces, then standing up and wrapping back around the ankle */
  const TN = 36, TM = 14, tg = [];
  for (let i = 0; i <= TN; i++) for (let j = 0; j <= TM; j++) { const f = i / TN, u = (j / TM) * 2 - 1, x = mix(226, 131, f), w = mix(8, 24, step(0, 1, f)), k = step(0.45, 1, f), roll = f > 0.93 ? 3 * ((f - 0.93) / 0.07) ** 2 : 0; tg.push(x - 23 * k * (1 - (1 - Math.abs(u)) ** 2), tongueY(x) + 0.5 - roll - mix(4, 21, k) * Math.abs(u) ** mix(2, 2.8, k), bend(x) + u * w); }
  const ti = []; for (let i = 0; i < TN; i++) for (let j = 0; j < TM; j++) { const a = i * (TM + 1) + j, b = a + TM + 1; ti.push(a, a + 1, b, a + 1, b + 1, b); }
  const tgeo = new T.BufferGeometry(); tgeo.setAttribute('position', new T.Float32BufferAttribute(tg, 3)); tgeo.setIndex(ti); tgeo.computeVertexNormals(); add(new T.Mesh(tgeo, white));
  tube(Array.from({ length: TM + 1 }, (_, j) => tg.slice(3 * (TN * (TM + 1) + j), 3 * (TN * (TM + 1) + j) + 3)), 2.4, white);

  /* flat bands: the grey tag on the tongue, and the laces crossing from eyelet to eyelet */
  const band = (pts, w, h, mat) => {
    const c = new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p))), N = 28, M = 10, pos = [], ix = [], along = new T.Vector3(1, -0.55, 0).normalize();
    for (let i = 0; i <= N; i++) { const p = c.getPoint(i / N), t = c.getTangent(i / N), wd = along.clone().addScaledVector(t, -along.dot(t)).normalize(), nn = new T.Vector3().crossVectors(t, wd); for (let j = 0; j < M; j++) { const a = (j / M) * 2 * Math.PI; const q = p.clone().addScaledVector(wd, w * Math.cos(a)).addScaledVector(nn, h * Math.sin(a)); pos.push(q.x, q.y, q.z); } }
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * M + j, b = i * M + ((j + 1) % M); ix.push(a, b, a + M, b, b + M, a + M); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); add(new T.Mesh(g, mat));
  };
  const tag = []; for (let k = 0; k <= 6; k++) { const x = mix(182, 157, k / 6); tag.push([x, tongueY(x) + 1.4, bend(x)]); }
  const tagM = new T.Mesh(new T.BufferGeometry(), std({ color: 0xb4b7bb, roughness: 0.4 })); { const pos = [], ix = []; tag.forEach(([x, y, z], i) => { for (const u of [-1, 0, 1]) pos.push(x, y - 1.6 * u * u, z + 11 * u); if (i) for (const j of [0, 1]) { const a = (i - 1) * 3 + j; ix.push(a, a + 1, a + 3, a + 1, a + 4, a + 3); } }); tagM.geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); tagM.geometry.setIndex(ix); tagM.geometry.computeVertexNormals(); add(tagM); }
  // an eyelet sits on the outside of the upper, a little below its edge
  const eye = (x, s) => { let best = null; upper.forEach((row, v) => row.forEach((q, i) => { if (LOOP[i].s !== s || v < NV * 0.5) return; const e = Math.abs(q[0] - x) + Math.abs(rimY(x) - 7 - q[1]) * 1.2; if (!best || e < best.e) best = { e, q, r: rim[i] }; })); const [a, b] = [best.q, best.r]; return { hole: [a[0], a[1] + 0.6, a[2] + s * 0.8], edge: [b[0], b[1] + 2.2, b[2] + s * 0.6] }; };
  const X = [138, 152, 170, 187, 204, 221];
  const run = (xa, sa, xb, sb) => { const a = eye(xa, sa), b = eye(xb, sb), xm = (xa + xb) / 2, y = tongueY(xm) + 3.4; band([a.hole, a.edge, [xm, Math.max(y, (a.edge[1] + b.edge[1]) / 2 + 1.5), bend(xm)], b.edge, b.hole], 2.7, 1, lace); };
  for (let i = 0; i < X.length - 1; i++) { run(X[i], 1, X[i + 1], -1); run(X[i], -1, X[i + 1], 1); }
  run(X[5], 1, X[5], -1); run(X[0], 1, X[0], -1);
  return root;
}
