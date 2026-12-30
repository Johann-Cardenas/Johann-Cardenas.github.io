// Builds the flags of the year reel: node e-labs/cutline/tools/flags/build.mjs <countries-50m.json> <flag-icons folder>
//   countries-50m.json  from the npm package world-atlas 2.0.2 (Natural Earth borders, public domain)
//   flag-icons folder   the npm package flag-icons 7.10.0, unpacked (MIT)
// Writes assets/flags/flags.webp (square flags, COLS to a row) and flags.json: { size, cols, borders: { code: rings } },
// in the order of the sheet. Rings are encoded polylines (as Strava's) of thousandths of a degree, a space between them.
// Needs Chrome, ffmpeg (FFMPEG=path) and Playwright (e-labs/stride-lab/node_modules).
import { readFile, writeFile, mkdir, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..'), OUT = path.join(ROOT, 'e-labs/cutline/assets/flags');
const [atlas, flags] = process.argv.slice(2), SIZE = 72, COLS = 16;
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || path.join(ROOT, 'e-labs/stride-lab/node_modules/playwright'));

// ISO 3166-1: numeric to two letters
const ISO = Object.fromEntries('004af 008al 010aq 012dz 016as 020ad 024ao 028ag 031az 032ar 036au 040at 044bs 048bh 050bd 051am 052bb 056be 060bm 064bt 068bo 070ba 072bw 076br 084bz 086io 090sb 092vg 096bn 100bg 104mm 108bi 112by 116kh 120cm 124ca 132cv 136ky 140cf 144lk 148td 152cl 156cn 158tw 170co 174km 178cg 180cd 184ck 188cr 191hr 192cu 196cy 203cz 204bj 208dk 212dm 214do 218ec 222sv 226gq 231et 232er 233ee 234fo 238fk 239gs 242fj 246fi 248ax 250fr 258pf 260tf 262dj 266ga 268ge 270gm 275ps 276de 288gh 296ki 300gr 304gl 308gd 316gu 320gt 324gn 328gy 332ht 334hm 336va 340hn 344hk 348hu 352is 356in 360id 364ir 368iq 372ie 376il 380it 384ci 388jm 392jp 398kz 400jo 404ke 408kp 410kr 414kw 417kg 418la 422lb 426ls 428lv 430lr 434ly 438li 440lt 442lu 446mo 450mg 454mw 458my 462mv 466ml 470mt 478mr 480mu 484mx 492mc 496mn 498md 499me 500ms 504ma 508mz 512om 516na 520nr 524np 528nl 531cw 533aw 534sx 540nc 548vu 554nz 558ni 562ne 566ng 570nu 574nf 578no 580mp 583fm 584mh 585pw 586pk 591pa 598pg 600py 604pe 608ph 612pn 616pl 620pt 624gw 626tl 630pr 634qa 642ro 643ru 646rw 652bl 654sh 659kn 660ai 662lc 663mf 666pm 670vc 674sm 678st 682sa 686sn 688rs 690sc 694sl 702sg 703sk 704vn 705si 706so 710za 716zw 724es 728ss 729sd 732eh 740sr 748sz 752se 756ch 760sy 762tj 764th 768tg 776to 780tt 784ae 788tn 792tr 795tm 796tc 798tv 800ug 804ua 807mk 818eg 826gb 831gg 832je 833im 834tz 840us 850vi 854bf 858uy 860uz 862ve 876wf 882ws 887ye 894zm'.split(' ').map((s) => [s.slice(0, 3), s.slice(3)]));
// areas without a number of their own go with the country ISO lists them under
const NAMED = { Somaliland: 'so', Kosovo: 'xk', 'N. Cyprus': 'cy', 'Indian Ocean Ter.': 'au' };

const topo = JSON.parse(await readFile(atlas, 'utf8')), { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
const arcs = topo.arcs.map((arc) => { let x = 0, y = 0; return arc.map(([dx, dy]) => [(x += dx) * sx + tx, (y += dy) * sy + ty]); });
const ring = (ids) => ids.flatMap((i, n) => { const a = i < 0 ? [...arcs[~i]].reverse() : arcs[i]; return n ? a.slice(1) : a; });
const num = (v) => { let s = '', u = v < 0 ? ~(v << 1) : v << 1; while (u >= 32) { s += String.fromCharCode((32 | (u & 31)) + 63); u >>>= 5; } return s + String.fromCharCode(u + 63); };
const encode = (pts) => { let la = 0, lo = 0, n = 0, s = ''; for (const [x, y] of pts) { const a = Math.round(y * 1000), o = Math.round(x * 1000); if (n && a === la && o === lo) continue; s += num(a - la) + num(o - lo); la = a; lo = o; n++; } return n > 3 ? s : ''; };

const by = {}, skipped = [], names = {};
for (const g of topo.objects.countries.geometries) {
  const code = ISO[g.id] || NAMED[g.properties.name]; if (!code) { skipped.push(g.properties.name); continue; }
  (names[code] ||= []).push(g.properties.name);
  (by[code] ||= []).push(...(g.type === 'Polygon' ? [g.arcs] : g.arcs).flat().map((r) => encode(ring(r))).filter(Boolean));
}
const codes = Object.keys(by).sort(), borders = Object.fromEntries(codes.map((c) => [c, by[c].join(' ')]));
const known = Object.fromEntries(JSON.parse(await readFile(path.join(flags, 'country.json'), 'utf8')).map((c) => [c.code, c.name]));
console.log(codes.length, 'countries; left out:', skipped.join(', '));
console.log('names to compare:', codes.filter((c) => !names[c].includes(known[c])).map((c) => `${c} ${names[c].join('/')} = ${known[c]}`).join('; '));

const svg = await Promise.all(codes.map(async (c) => 'data:image/svg+xml;base64,' + (await readFile(path.join(flags, 'flags/1x1', c + '.svg'))).toString('base64')));
const browser = await chromium.launch({ channel: 'chrome' }), p = await browser.newPage();
const png = path.join(tmpdir(), `reel-flags-${process.pid}.png`), out = path.join(OUT, 'flags.webp');
await mkdir(OUT, { recursive: true });
await writeFile(png, Buffer.from((await p.evaluate(async ([list, S, C]) => {
  const c = document.createElement('canvas'); c.width = C * S; c.height = Math.ceil(list.length / C) * S; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
  await Promise.all(list.map(async (u, i) => { const m = new Image(); m.src = u; await m.decode(); g.drawImage(m, (i % C) * S, Math.floor(i / C) * S, S, S); }));
  return c.toDataURL('image/png');
}, [svg, SIZE, COLS])).split(',')[1], 'base64'));
await browser.close();
execFileSync(process.env.FFMPEG || 'ffmpeg', ['-y', '-v', 'error', '-i', png, '-c:v', 'libwebp', '-quality', '88', '-compression_level', '6', out]); await rm(png);
await writeFile(path.join(OUT, 'flags.json'), JSON.stringify({ size: SIZE, cols: COLS, borders }) + '\n');
for (const f of ['flags.webp', 'flags.json']) console.log(f, Math.round((await stat(path.join(OUT, f))).size / 1024) + ' KB');
