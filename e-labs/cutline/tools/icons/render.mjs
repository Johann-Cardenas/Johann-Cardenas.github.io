// Bakes the miniatures of the year reel: node e-labs/cutline/tools/icons/render.mjs
// Writes assets/icons/{bike,shoe}.webp (a full turn, FRAMES pictures in COLS columns) and icons.json.
// Needs Chrome, ffmpeg (FFMPEG=path) and Playwright (e-labs/stride-lab/node_modules).
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..'), OUT = path.join(ROOT, 'e-labs/cutline/assets/icons');
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || path.join(ROOT, 'e-labs/stride-lab/node_modules/playwright'));
const FRAMES = 225, COLS = 15, TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = createServer(async (q, r) => { try { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!f.startsWith(ROOT)) throw 0; const b = await readFile(f); r.writeHead(200, { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }), meta = {};
await Promise.all(['bike', 'shoe'].map(async (name) => {
  const p = await browser.newPage(); p.on('pageerror', (e) => console.error(name, e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/e-labs/cutline/tools/icons/index.html`); await p.waitForFunction(() => window.READY, null, { timeout: 60000 });
  const png = path.join(tmpdir(), `reel-icon-${process.pid}-${name}.png`), out = path.join(OUT, name + '.webp');
  await writeFile(png, Buffer.from((await p.evaluate(([n, f, c]) => window.sheet(n, f, c), [name, FRAMES, COLS])).split(',')[1], 'base64'));
  execFileSync(process.env.FFMPEG || 'ffmpeg', ['-y', '-v', 'error', '-i', png, '-c:v', 'libwebp', '-pix_fmt', 'yuva420p', '-quality', '82', '-compression_level', '6', out]); await rm(png);
  const { w, h } = await p.evaluate((n) => window.ICONS[n], name); meta[name] = { w, h, frames: FRAMES, cols: COLS };
  console.log(name, Math.round((await stat(out)).size / 1024) + ' KB');
}));
await writeFile(path.join(OUT, 'icons.json'), JSON.stringify({ bike: meta.bike, shoe: meta.shoe }) + '\n');
await browser.close(); server.close();
