// Map data questions with a cache on disk, for route.mjs and reground.mjs. The Overpass servers are free and shared:
// at most two questions at a time, and a long wait when one says "too many".
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
export const CACHE = process.env.FR_CACHE || path.join(os.tmpdir(), 'first-ranger-cache'); mkdirSync(CACHE, { recursive: true });
export const OVERPASS = 'https://overpass-api.de/api/interpreter';
const MIRRORS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'], FIRST = Number(process.env.FR_MIRROR) || 0; // FR_MIRROR=1 or 2 starts with another server
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Answer to a question (POST), once `ok` accepts it. The Overpass servers take turns when one is down. */
export async function get(url, body, ok) {
  const f = path.join(CACHE, createHash('sha1').update(url + body).digest('hex') + '.txt'); if (existsSync(f)) return readFileSync(f, 'utf8');
  for (let i = 0; ; i++) {
    let s = '', st = 0;
    try { const r = await fetch(url === OVERPASS ? [url, ...MIRRORS][(i + FIRST) % 3] : url, { method: 'POST', body, headers: { 'User-Agent': 'first-ranger-build', 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(100000) }); st = r.status; s = await r.text(); } catch (e) { s = String(e.message); }
    if (st === 200 && ok(s)) { writeFileSync(f, s); return s; }
    if (i >= 6 || st === 400) throw new Error(`${st} ${s.trim().slice(0, 120)}`);
    await sleep(st === 403 || st === 429 ? 60000 : 3000 * (i + 1));
  }
}
