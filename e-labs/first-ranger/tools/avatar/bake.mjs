// Writes the models of the fly-along marker, assets/avatar/{bike,rider,runner}.bin.gz.
//   node e-labs/first-ranger/tools/avatar/bake.mjs
// Run it after changing the bike's geometry (Road Bike Project), the gait model (Stride Lab) or body.js.
// Needs Chrome and Playwright (PLAYWRIGHT=path to the module, or e-labs/stride-lab/node_modules).
import { createServer } from 'node:http'; import { readFile, writeFile, mkdir } from 'node:fs/promises'; import { createRequire } from 'node:module'; import { gzipSync } from 'node:zlib'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../../../..'), OUT = path.resolve(HERE, '../../assets/avatar'), { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || path.join(ROOT, 'e-labs/stride-lab/node_modules/playwright'));
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (q, r) => { try { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!f.startsWith(ROOT)) throw 0; const b = await readFile(f); r.writeHead(200, { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); } }); await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ channel: 'chrome' }), page = await browser.newPage(); page.on('pageerror', (e) => console.error(e.message)); page.on('console', (m) => m.type() === 'error' && console.error(m.text()));
await page.goto(`http://127.0.0.1:${server.address().port}/e-labs/first-ranger/tools/avatar/bake.html`); await page.waitForFunction(() => window.OUT || window.FAIL, null, { timeout: 180000 });
const fail = await page.evaluate(() => window.FAIL), r = await page.evaluate(() => window.OUT); await browser.close(); server.close(); if (fail) { console.error(fail); process.exit(1); }
await mkdir(OUT, { recursive: true }); console.log(r.log.join('\n')); for (const [k, v] of Object.entries(r.out)) { const z = gzipSync(Buffer.from(v, 'base64'), { level: 9 }); await writeFile(path.join(OUT, k + '.bin.gz'), z); console.log(`${k}.bin.gz ${(z.length / 1024).toFixed(0)} KB`); }
