// Ground heights from the open Terrain Tiles (terrarium PNG, 10 m elevation data in the US, no key), for route.mjs.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import path from 'node:path';
const Z = 14, tiles = new Map();
/** 8-bit RGB(A) PNG to a pixel reader. */
function png(b) {
  let p = 8, w, h, ch, parts = [];
  while (p < b.length) { const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ch = d[9] === 6 ? 4 : 3; if (d[8] !== 8 || (d[9] !== 2 && d[9] !== 6)) throw new Error('png type'); } if (t === 'IDAT') parts.push(d); p += 12 + n; }
  const raw = inflateSync(Buffer.concat(parts)), s = w * ch, o = Buffer.alloc(s * h);
  for (let y = 0, q = 0; y < h; y++) {
    const f = raw[q++];
    for (let i = 0; i < s; i++, q++) {
      const a = i >= ch ? o[y * s + i - ch] : 0, u = y ? o[(y - 1) * s + i] : 0, c = y && i >= ch ? o[(y - 1) * s + i - ch] : 0; let v = 0;
      if (f === 1) v = a; else if (f === 2) v = u; else if (f === 3) v = (a + u) >> 1; else if (f === 4) { const e = a + u - c, x = Math.abs(e - a), yy = Math.abs(e - u), z = Math.abs(e - c); v = x <= yy && x <= z ? a : yy <= z ? u : c; }
      o[y * s + i] = (raw[q] + v) & 255;
    }
  }
  return (x, y) => { const k = Math.min(h - 1, Math.max(0, y)) * s + Math.min(w - 1, Math.max(0, x)) * ch; return o[k] * 256 + o[k + 1] + o[k + 2] / 256 - 32768; };
}
async function tile(x, y, dir) {
  const f = path.join(dir, `terrain-${Z}-${x}-${y}.png`);
  if (!existsSync(f)) for (let i = 0; ; i++) {
    try { const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(r.status); writeFileSync(f, Buffer.from(await r.arrayBuffer())); break; } catch (e) { if (i > 3) throw e; }
  }
  return png(readFileSync(f));
}
/** Heights in metres of [lat, lon] points, between the four nearest pixels. */
export async function heights(points, dir) {
  const at = points.map(([la, lo]) => { const n = 2 ** Z * 256, s = Math.sin(la * Math.PI / 180); return [(lo + 180) / 360 * n - 0.5, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - 0.5]; });
  const need = new Set(at.flatMap(([x, y]) => [0, 1].flatMap((i) => [0, 1].map((j) => `${Math.floor((Math.floor(x) + i) / 256)}/${Math.floor((Math.floor(y) + j) / 256)}`))));
  await Promise.all([...need].map(async (k) => { if (!tiles.has(k)) tiles.set(k, await tile(...k.split('/'), dir)); }));
  const px = (x, y) => tiles.get(`${Math.floor(x / 256)}/${Math.floor(y / 256)}`)(((x % 256) + 256) % 256, ((y % 256) + 256) % 256);
  return at.map(([x, y]) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j; return (px(i, j) * (1 - u) + px(i + 1, j) * u) * (1 - v) + (px(i, j + 1) * (1 - u) + px(i + 1, j + 1) * u) * v; });
}

/** Bridges: the ground data shows the river, not the deck. Points marked in `on` are drawn straight from one end to
 *  the other; `peaks` [[lat, lon, height]] names bridges that rise well above both ends. Changes the heights in g. */
export function decks(g, on, dist, peaks = []) {
  let n = 0;
  for (let i = 1; i < g.length; i++) {
    if (!on[i]) continue; let j = i; while (j + 1 < g.length && (on[j + 1] || on[j + 2])) j++; // i..j: points reached over the bridge
    const a = i - 1, s = [0]; for (let k = i; k <= j; k++) s.push(s[s.length - 1] + dist(g[k - 1], g[k])); const L = s[s.length - 1];
    if (L >= 20) {
      const z0 = g[a][2], z1 = g[j][2], top = peaks.find((p) => { for (let k = i; k <= j; k++) if (dist(g[k], p) < 60) return true; return false; });
      for (let k = a; k <= j; k++) { const f = s[k - a] / L, base = z0 + (z1 - z0) * f; g[k][2] = +(top ? base + (top[2] - (z0 + z1) / 2) * Math.sin(Math.PI * f) ** 1.5 : base).toFixed(1); } n++;
    }
    i = j;
  }
  return n;
}
/** High points of the bridges that climb, from their published clearances. */
export const PEAKS = [[40.7061, -73.9969, 42], [40.7075, -73.9908, 44], [39.9529, -75.1337, 45], [25.7466, -80.1812, 25], [40.8517, -73.9527, 66], [37.8199, -122.4786, 73], [25.7906, -80.1712, 9]];
