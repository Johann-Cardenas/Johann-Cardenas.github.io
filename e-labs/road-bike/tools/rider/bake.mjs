// Writes assets/rider/rider.bin.gz.   node e-labs/road-bike/tools/rider/bake.mjs
// Run it after sculpt.js, bake.js or First Ranger's rider pack changed. Needs Chrome and Playwright
// A number as argument (2 = half the detail) makes a quick trial in the scratch file given as second argument, or only reports. (PLAYWRIGHT=path to the module, or e-labs/stride-lab/node_modules).
import { createServer } from 'node:http'; import { readFile, writeFile, mkdir } from 'node:fs/promises'; import { createRequire } from 'node:module'; import { gzipSync } from 'node:zlib'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../../../..'), OUT = path.resolve(HERE, '../../assets/rider'), { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || path.join(ROOT, 'e-labs/stride-lab/node_modules/playwright'));
const t0 = Date.now(), step = (t) => console.error(`${((Date.now() - t0) / 1000).toFixed(0)} s  ${t}`);
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (q, r) => { try { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!f.startsWith(ROOT)) throw 0; const b = await readFile(f); r.writeHead(200, { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream' }).end(b); } catch { r.writeHead(404).end(); } }).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
const browser = await chromium.launch({ channel: 'chrome' }); step('browser open'); const page = await browser.newPage(); page.on('requestfailed', (q) => step('failed ' + q.url())); page.on('pageerror', (e) => console.error(e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/e-labs/road-bike/tools/rider/bake.html${process.argv[2] ? '?fine=' + process.argv[2] : ''}`, { waitUntil: 'commit' }); // the page does not finish loading until the figure is sculpted, about half a minute
step('page open, sculpting'); await page.waitForFunction(() => window.OUT || window.FAIL, null, { timeout: 180000 });
step('sculpted'); const fail = await page.evaluate(() => window.FAIL), r = await page.evaluate(() => window.OUT); if (fail) console.error(fail);
else { const z = gzipSync(Buffer.from(r.data, 'base64'), { level: 9 }); await mkdir(OUT, { recursive: true }); const to = process.argv[2] ? process.argv[3] : path.join(OUT, "rider.bin.gz"); if (to) await writeFile(to, z); console.log(r.log, `${Math.round(z.length / 1024)} KB`); }
// closing Chrome can take minutes on a busy computer: the pack is already written, so give it a moment and leave (Playwright ends its browser on exit)
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]); process.exit(fail ? 1 : 0);
