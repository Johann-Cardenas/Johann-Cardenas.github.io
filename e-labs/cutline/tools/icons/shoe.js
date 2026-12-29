// A road racing shoe with a tall, rockered foam sole: the adidas Adizero Adios Pro 4, white with
// black stripes. Modelled from published photos and lab figures (39 mm heel, 33 mm forefoot), for
// a miniature: right in outline, stripes and proportions, not a scan.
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
// side view
const soleTop = curve([[0, 47], [30, 45], [70, 41], [120, 39], [170, 37], [215, 38], [250, 43], [280, 50], [300, 55]]);
const soleLow = curve([[0, 27], [6, 17], [16, 9], [34, 3], [60, 0.5], [100, 0], [180, 0], [212, 2.5], [240, 9], [264, 17], [284, 27], [294, 35], [300, 45]]);
const ridge = curve([[150, 109], [165, 107], [180, 101], [200, 91], [222, 83], [245, 78], [268, 75], [288, 70]]);
const collar = curve([[8, 112], [20, 101], [36, 93], [60, 86], [85, 85], [110, 90], [135, 100], [152, 107]]);
// plan: how far the sole reaches to the outside and the inside, and a centre line that bends to the big toe
const out = curve([[0, 0], [2, 13], [8, 25], [20, 35], [45, 41], [90, 40], [130, 41], [170, 49], [205, 55], [235, 53], [262, 45], [282, 33], [294, 19], [300, 0]]);
const inn = curve([[0, 0], [2, 13], [8, 25], [20, 34], [45, 39], [90, 33], [130, 33], [170, 43], [205, 51], [235, 52], [262, 47], [282, 36], [294, 21], [300, 0]]);
const bend = curve([[0, 0], [120, 0], [220, -3], [300, -11]]);

/** Stations along the length, close together at the round ends. */
const NX = 110, NV = 26, st = Array.from({ length: NX + 1 }, (_, i) => 150 - 150 * Math.cos((Math.PI * i) / NX));
/** The outline, once around: outside heel to toe, then inside back to the heel. */
const LOOP = [...st.map((x) => ({ x, s: 1 })), ...st.slice(1, -1).reverse().map((x) => ({ x, s: -1 }))];
const edge = ({ x, s }, inset = 0) => { const w = Math.max(0, (s > 0 ? out(x) : inn(x)) - inset * step(0, 14, Math.min(x, 300 - x))); return [mix(x, 150, (inset / 150) * step(16, 0, Math.min(x, 300 - x))), bend(x) + s * w]; };

/** Rows of points around the loop to a closed surface; u,v = side view, so one drawing per side can be projected. */
function skin(rows, mats, { flip = false } = {}) {
  const n = LOOP.length, pos = [], uv = [], idx = [[], []];
  for (const row of rows) for (const [x, y, z] of row) { pos.push(x, y, z); uv.push(x / 300, y / 130); }
  for (let r = 0; r + 1 < rows.length; r++) for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = r * n + i, b = r * n + j, c = a + n, d = b + n, side = i < NX ? 0 : 1;
    idx[side].push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex([...idx[0], ...idx[1]]); g.addGroup(0, idx[0].length, 0); g.addGroup(idx[0].length, idx[1].length, 1); g.computeVertexNormals();
  const m = new T.Mesh(g, mats); m.castShadow = m.receiveShadow = true; return m;
}

/* one drawing per side: stripes run from the upper onto the foam on the outside, and stop at it on the inside */
function side(outside) {
  const W = 2400, H = 1040, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), X = (x) => (x / 300) * W, Y = (y) => H - (y / 130) * H;
  g.fillStyle = '#fbfbfb'; g.fillRect(0, 0, W, H);
  // knit: a fine diagonal weave, a little greyer over the midfoot
  g.strokeStyle = 'rgba(120,128,140,.16)'; g.lineWidth = 1.4; for (let i = -H; i < W; i += 11) { g.beginPath(); g.moveTo(i, H); g.lineTo(i + H, 0); g.stroke(); }
  // smooth heel panel
  g.fillStyle = '#f1f2f4'; g.beginPath(); g.moveTo(X(-2), Y(130)); g.lineTo(X(26), Y(98)); g.lineTo(X(70), Y(45)); g.lineTo(X(-2), Y(40)); g.fill();
  g.strokeStyle = 'rgba(110,118,130,.45)'; g.lineWidth = 4; g.beginPath(); g.moveTo(X(26), Y(98)); g.lineTo(X(70), Y(45)); g.stroke();
  g.fillStyle = '#c9ccd1'; g.beginPath(); g.moveTo(X(-2), Y(130)); g.lineTo(X(20), Y(130)); g.lineTo(X(17), Y(101)); g.lineTo(X(-2), Y(99)); g.fill();      // silver heel tab
  // foam
  g.fillStyle = '#f6f4ee'; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= 300; x += 3) g.lineTo(X(x), Y(soleTop(x) + 0.4)); g.lineTo(W, H); g.fill();
  g.strokeStyle = 'rgba(70,74,82,.5)'; g.lineWidth = 5; g.beginPath(); for (let x = 0; x <= 300; x += 3) g.lineTo(X(x), Y(soleTop(x) + 0.4)); g.stroke();
  const quad = (p) => { g.beginPath(); p.forEach(([x, y]) => g.lineTo(X(x), Y(y))); g.closePath(); g.fill(); };
  g.fillStyle = '#101214';
  if (outside) {
    quad([[146, 84], [177, 81], [88, 30], [46, 33]]); quad([[192, 78], [225, 74], [160, 21], [109, 24]]); quad([[236, 71], [271, 64], [222, 17], [178, 17]]);
    g.fillStyle = 'rgba(30,33,38,.8)'; g.font = '700 46px Archivo, Arial, sans-serif'; g.save(); g.translate(X(132), Y(8)); g.fillText('LIGHTSTRIKE PRO', 0, 0); g.restore();
    g.strokeStyle = 'rgba(90,92,98,.55)'; g.lineWidth = 6; g.beginPath(); g.moveTo(X(86), Y(38)); g.lineTo(X(134), Y(2)); g.stroke();
  } else {
    quad([[153, 82], [116, 79], [46, 44], [96, 40]]); quad([[210, 76], [173, 78], [109, 39], [154, 37]]); quad([[268, 66], [233, 71], [172, 37], [215, 38]]);
  }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 16; return t;
}

export function buildShoe() {
  const root = new T.Group(), std = (o) => new T.MeshStandardMaterial({ roughness: 0.72, metalness: 0, side: T.DoubleSide, ...o });
  const paint = [side(true), side(false)], cloth = paint.map((map) => std({ map, roughness: 0.8 })), foam = paint.map((map) => std({ map, roughness: 0.62 }));
  const shade = std({ color: 0xaeb2b8, roughness: 0.95 }), rubber = std({ color: 0xc4c7c8, roughness: 0.5 }), lace = std({ color: 0xffffff, roughness: 0.85 });

  /* foam: walls that bulge, a front slab standing proud of the heel one, and the arch cut out on the inside */
  const wall = [];
  for (let v = 0; v <= 14; v++) {
    const f = v / 14;
    wall.push(LOOP.map((p) => {
      const arch = 23 * step(98, 116, p.x) * step(160, 142, p.x) * (p.s < 0 ? 1 : 0), lo = soleLow(p.x) + arch, y = mix(lo, soleTop(p.x), f);
      const proud = p.s > 0 ? 2.6 * step(-3, 3, (p.x - 88) * 0.6 + (y - 38) * 0.8) * step(300, 250, p.x) : 0;
      const [x, z] = edge(p, 1.5 - 3.4 * Math.sin(Math.PI * clamp(f * 0.95 + 0.05)) + 6 * Math.pow(1 - f, 5) - proud); return [x, y, z];
    }));
  }
  root.add(skin(wall, foam));
  // tread
  const under = [wall[0]]; for (let v = 1; v <= 10; v++) under.push(LOOP.map((p, i) => { const [x, y, z] = wall[0][i], q = 1 - v / 10, c = bend(x); const arch = p.s < 0 ? mix(soleLow(p.x), y, step(0, 0.75, q)) : y; return [x, arch - 0.8 * (1 - q), mix(c, z, q)]; }));
  root.add(skin(under, [rubber, rubber], { flip: true }));

  /* upper: from the foam's edge to the collar at the back, to the ridge of the laces and toe box in front */
  const open = (x) => 27 * Math.sqrt(clamp(x / 34)) * (1 - 0.18 * step(60, 110, x)) * (1 - step(118, 166, x));
  const top = (p) => {
    const front = step(140, 166, p.x), tab = 17 * Math.exp(-(((p.x - 0) / 13) ** 2));
    const xc = 7 + p.x * 0.96, xk = p.x < 160 ? xc : mix(161, 287, (p.x - 160) / 140);
    return { front, x: xk - tab * 0.42, y: mix(collar(xk) + tab, ridge(xk), front), z: bend(p.x) + p.s * open(xk) };
  };
  const upper = [], NU = NV;
  for (let v = 0; v <= NU; v++) {
    const f = v / NU;
    upper.push(LOOP.map((p) => {
      const [x0, z0] = edge(p, 5), y0 = soleTop(p.x) - 1.5, k = top(p);
      const round = Math.sin((f * Math.PI) / 2), over = 1 - Math.cos((f * Math.PI) / 2);
      const fh = mix(Math.pow(f, 1.5), over, k.front), fv = mix(f, round, k.front), puff = 2.4 * Math.sin(Math.PI * f) * (1 - k.front);
      return [mix(x0, k.x, mix(fh, Math.pow(f, 1.15), step(30, 0, p.x))), mix(y0, k.y, fv), mix(z0, k.z, fh) + p.s * puff];
    }));
  }
  root.add(skin(upper, cloth));
  // inside of the collar, down to the footbed
  const rim = upper[NU], lining = [rim];
  for (let v = 1; v <= 8; v++) lining.push(rim.map(([x, y, z], i) => { const p = LOOP[i], f = v / 8, c = bend(p.x); return p.x < 166 ? [mix(x, 84, 0.02 + 0.14 * f), mix(y, 52, f), c + (z - c) * 0.96] : [x, y - 0.6 * f, z]; }));
  root.add(skin(lining, [shade, shade], { flip: true }));
  const bed = new T.Mesh(new T.CircleGeometry(1, 40), std({ color: 0xdfe2e5 })); bed.rotation.x = -Math.PI / 2; bed.scale.set(80, 30, 1); bed.position.set(88, 54, 0); root.add(bed);

  /* rounded edge of the collar */
  const tube = (pts, r, mat, closed = false) => { const m = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p)), closed), pts.length * 6, r, 8, closed), mat); m.castShadow = m.receiveShadow = true; root.add(m); };
  const edgeOf = (s) => LOOP.map((p, i) => [p, rim[i]]).filter(([p]) => p.s === s && p.x > 3 && p.x < 158).map(([, q]) => q);
  tube([...edgeOf(-1), ...edgeOf(1)].filter((_, i) => i % 3 === 0), 1.9, std({ color: 0xe9ebee }));

  /* tongue, standing out of the opening */
  const tg = [], TN = 14, TM = 10;
  for (let i = 0; i <= TN; i++) for (let j = 0; j <= TM; j++) { const f = i / TN, u = (j / TM) * 2 - 1, x = mix(188, 141, f), w = mix(15, 21, f) * (f > 0.9 ? Math.sqrt(1 - ((f - 0.9) / 0.1) ** 2 * 0.5) : 1); tg.push(x - 5 * u * u * f, mix(ridge(188) + 1, 121, Math.pow(f, 0.9)) - 9 * u * u, bend(x) + u * w); }
  const ti = []; for (let i = 0; i < TN; i++) for (let j = 0; j < TM; j++) { const a = i * (TM + 1) + j, b = a + TM + 1; ti.push(a, a + 1, b, a + 1, b + 1, b); }
  const tgeo = new T.BufferGeometry(); tgeo.setAttribute('position', new T.Float32BufferAttribute(tg, 3)); tgeo.setIndex(ti); tgeo.computeVertexNormals();
  const tm = new T.Mesh(tgeo, std({ color: 0xf3f4f6 })); tm.castShadow = tm.receiveShadow = true; root.add(tm);

  /* laces: six bars and a bow */
  const over = (x, z) => ridge(x) + 2.6 - (z * z) / 62;
  for (let i = 0; i < 6; i++) { const x = 164 + i * 11.5, w = 17 - i * 0.8, d = i % 2 ? 6 : -6, c = bend(x), P = []; for (let k = -4; k <= 4; k++) { const z = (k / 4) * w; P.push([x + (d * k) / 8, over(x + (d * k) / 8, z), c + z]); } tube(P, 1.75, lace); }
  tube([[166, 111, 0], [158, 118, 9], [150, 118, 20], [153, 108, 25], [162, 108, 14], [166, 111, 2]], 1.6, lace); tube([[166, 111, 0], [160, 118, -9], [153, 118, -20], [156, 108, -25], [164, 108, -14], [166, 111, -2]], 1.6, lace);
  tube([[166, 111, 1], [174, 107, 14], [181, 95, 23], [184, 86, 27]], 1.4, lace); tube([[166, 111, -1], [175, 107, -13], [183, 95, -22], [187, 85, -26]], 1.4, lace);
  return root;
}
