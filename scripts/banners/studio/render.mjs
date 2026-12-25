// Renders the E-Labs card miniatures.
//   node scripts/banners/studio/render.mjs [--stills] [scene ...]
// Needs Chrome and ffmpeg (FFMPEG=path), and Playwright (PLAYWRIGHT=path to the module, or
// e-labs/stride-lab/node_modules). Serves the repository itself on a free port.
// Writes images/e-labs/cards/<scene>.{webp,mp4} (picture only: E-Labs.html sets the lettering
// over it in HTML) and images/e-labs/<banner> (1310x790 with the lettering, for link previews).
import { createServer } from 'node:http';
import { readFile, mkdir, rm, writeFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || path.join(ROOT, 'e-labs/stride-lab/node_modules/playwright'));
const FF = process.env.FFMPEG || 'ffmpeg';
// scene: [link-preview file, frames in the loop at 30 fps]
const SCENES = {
  'road-bike': [null, 75], gear3d: ['E-Labs_Gear3D.webp', 120], leaps: ['E-Labs_LEAPS.webp', 120], 'cross-section-studio': ['E-Labs_Cross-Section-Studio.webp', 120],
  aircrafter: ['E-Labs_Aircrafter.png', 120], asphera: ['E-Labs_Asphera.png', 120], 'pdf-studio': ['E-Labs_PDF-Studio.webp', 120], cutline: ['E-Labs_Cutline.png', 120],
  'qr-studio': ['E-Labs_QR-Studio.webp', 120], 'stride-lab': ['E-Labs_Stride-Lab.png', 60], 'first-ranger': ['E-Labs_First-Ranger.webp', 120],
};
const args = process.argv.slice(2), stills = args.includes('--stills'), want = args.filter((a) => !a.startsWith('--')), list = want.length ? want : Object.keys(SCENES);
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2' };
const server = createServer(async (q, r) => { try { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!f.startsWith(ROOT)) throw 0; const b = await readFile(f); r.writeHead(200, { 'content-type': TYPE[path.extname(f).toLowerCase()] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}/scripts/banners/studio/index.html?scene=`, out = path.join(ROOT, 'images/e-labs/cards'), tmp = path.join(tmpdir(), 'e-labs-studio-' + process.pid);
await mkdir(out, { recursive: true });
const ff = (a) => new Promise((ok, no) => { const p = spawn(FF, ['-y', '-hide_banner', '-loglevel', 'error', ...a], { stdio: ['ignore', 'inherit', 'inherit'] }); p.on('error', no); p.on('exit', (c) => (c ? no(new Error('ffmpeg ' + c)) : ok())); });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
async function open(query, dpr) {
  const page = await browser.newPage({ viewport: { width: 1310, height: 790 }, deviceScaleFactor: dpr });
  page.on('pageerror', (e) => console.error(query, e.message));
  await page.goto(base + query); await page.waitForFunction(() => window.READY || window.FAIL, null, { timeout: 180000 });
  const fail = await page.evaluate(() => window.FAIL); if (fail) throw new Error(query + ': ' + fail);
  return page;
}
async function render(name) {
  const [banner, frames] = SCENES[name], dir = path.join(tmp, name), t0 = Date.now(); await mkdir(dir, { recursive: true });
  let p = await open(name, 1.5); const card = await p.evaluate(() => window.CARD), png = path.join(dir, 'still.png');
  await p.screenshot({ path: png }); await p.close(); await ff(['-i', png, '-c:v', 'libwebp', '-quality', '86', path.join(out, name + '.webp')]);
  if (banner) { p = await open(name + '&text=app', 1); const f = path.join(dir, 'text.png'); await p.screenshot({ path: f }); await p.close(); await ff(['-i', f, ...(banner.endsWith('.png') ? ['-pix_fmt', 'rgb24'] : ['-c:v', 'libwebp', '-quality', '88']), path.join(ROOT, 'images/e-labs', banner)]); }
  if (!stills) {
    p = await open(name + '&n=40', 1);                          // photographed scenes: fewer lamps a frame than the still
    for (let i = 0; i < frames; i++) { await p.evaluate((t) => window.frame(t), i / frames); await p.screenshot({ path: path.join(dir, String(i).padStart(4, '0') + '.jpg'), type: 'jpeg', quality: 96 }); }
    await p.close();
    const src = ['-framerate', '30', '-i', path.join(dir, '%04d.jpg'), '-vf', 'scale=1048:632:flags=lanczos:in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-an'];
    await ff([...src, '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-movflags', '+faststart', path.join(out, name + '.mp4')]);
  }
  const kb = async (f) => Math.round((await stat(path.join(out, name + f)).catch(() => ({ size: 0 }))).size / 1024);
  console.log(name, JSON.stringify(card.specs), `webp ${await kb('.webp')} mp4 ${await kb('.mp4')} KB`, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  return [name, card];
}
const cards = {}, queue = [...list]; let bad = 0;
await Promise.all([0, 1, 2].map(async () => { for (let n; (n = queue.shift());) { try { const [k, c] = await render(n); cards[k] = c; } catch (e) { bad++; console.error(n, 'FAILED', e.message); } } }));
if (list.length === Object.keys(SCENES).length && !bad) await writeFile(path.join(out, 'cards.json'), JSON.stringify(Object.fromEntries(Object.keys(SCENES).map((k) => [k, cards[k]])), null, 2) + '\n');
await browser.close(); server.close(); await rm(tmp, { recursive: true, force: true }); process.exitCode = bad ? 1 : 0;
