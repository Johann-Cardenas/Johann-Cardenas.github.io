/* ============================================================
   Cutline — draws the "Year in sport" reel. draw(ctx, t) paints the
   whole frame at time t from the plan in src/engine/year.js; nothing
   depends on the frame before it, so stills, preview and export agree.

   The designs share one page (header, year, totals, legend, line):
     stack    every route on the same centre, thin black lines piling up
     dial     the same pile as a calendar: every route starts in the middle
              and points at its own day, January at the top
     field    every route in its own place, from the middle outwards; the
              view draws back as the year fills up
     sports   one pile per sport, sized by its number of routes
     months   the whole year in the middle, each month's own pile around it
     rings    every route wrapped once around the year, like a tree's ring:
              further out where the athlete was further from the start
     mandala  every route from the middle, six times around

   Colours come from a theme (year-themes.js). Lines have one colour, or one
   per kind of sport with a legend; rides then also carry a different dot.

   Layout is in 1080 x 1920. Everything stays between y 240 and 1680 (the
   3:4 crop of the profile grid), what must be read above 1570 (clear of
   Instagram's caption) and left of x 945 in the lower part (its buttons).
   About 55 px of air separate the header, the circle, the title and the
   miniatures of the bike and the shoe at the bottom. Without those the
   circle is 4% larger and what is below moves down.
   ============================================================ */

import { REEL, MONTHS, yearAt, travel, pulseAt, formatTotals, sportName, sportGroup, sunflower, packCircles, ringProfile, GROUPS } from '../engine/year.js';
import { clamp, lerp, rng } from '../engine/util.js';
import { drawFace } from './year-faces.js';
import { themeOf, css, blend } from './year-themes.js';
import { countryFinder } from '../engine/countries.js';

export const DESIGNS = {
    stack: { label: 'Stack', note: 'Every route on one centre, the lines piling up.', sports: false },
    dial: { label: 'Dial', note: 'Every route starts in the middle and points at its day of the year.', sports: true },
    field: { label: 'Field', note: 'Every route in its own place; the view draws back as the year fills.', sports: true },
    sports: { label: 'Sports', note: 'A circle for each sport, sized by its number of routes.', sports: false, lines: 'sport' },
    months: { label: 'Months', note: 'The year in the middle, each month in its own circle around it.', sports: false },
    rings: { label: 'Rings', note: 'Every route is one ring, January inside; it bulges where you were far from the start.', sports: true },
    mandala: { label: 'Mandala', note: 'Every route starts in the middle and is repeated six times around.', sports: false }
};

const TAU = Math.PI * 2;
const { W, H } = REEL;
const L = 84, RIGHT = W - 84;                 // margins
const CX = W / 2, R = 358, TOP = 388, CY = TOP + R;          // the circle

/* the miniatures: their ground line in the picture, and the frame shown at the pulse */
const ICONS = { ride: { file: 'bike', ground: 0.93, pose: 214 }, run: { file: 'shoe', ground: 0.93, pose: 214 } };
const LARGE = 1.04;

/** Loads the turntables of the bike and the shoe (tools/icons): { ride: { image, w, h, frames, cols }, run }. */
export async function loadYearIcons() {
    const at = (f) => new URL(`../../assets/icons/${f}`, import.meta.url), need = async (u) => { const x = await fetch(u); if (!x.ok) throw new Error(`${u.pathname}: ${x.status}`); return x; };
    const meta = await (await need(at('icons.json'))).json();
    return Object.fromEntries(await Promise.all(Object.entries(ICONS).map(async ([g, { file }]) => [g, { ...meta[file], image: await createImageBitmap(await (await need(at(`${file}.webp`))).blob()) }])));
}

/** Loads the flags and the borders (tools/flags): { image, size, cols, index: { code: place in the sheet }, find: (lat, lon) => code }. */
export async function loadYearFlags() {
    const at = (f) => new URL(`../../assets/flags/${f}`, import.meta.url), need = async (f) => { const x = await fetch(at(f)); if (!x.ok) throw new Error(`${f}: ${x.status}`); return x; };
    const [m, image] = await Promise.all([need('flags.json').then((x) => x.json()), need('flags.webp').then((x) => x.blob()).then(createImageBitmap)]);
    return { image, size: m.size, cols: m.cols, index: Object.fromEntries(Object.keys(m.borders).map((c, i) => [c, i])), find: countryFinder(m.borders) };
}

/** Loads the one type family used (variable: weight and width). */
export async function loadYearFonts() {
    const need = ['900 expanded 100px Archivo', '700 100px Archivo', '600 100px Archivo'];
    const got = await Promise.all(need.map((f) => document.fonts.load(f, '2026 km').catch(() => [])));
    return got.every((g) => g.length);
}

const makeCanvas = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));

/* ---------------- type ---------------- */

function setFont(ctx, weight, px, wide = 0) {
    const w = wide === 2 ? 'expanded' : wide === 1 ? 'semi-expanded' : 'normal';
    ctx.font = `${weight} ${w} ${px}px Archivo, "Helvetica Neue", Arial, sans-serif`;
    if ('fontStretch' in ctx) ctx.fontStretch = w;
}

/** Glyph positions: kerning kept, tracking added, and figures on equal widths so a running counter does not shake. */
function layout(ctx, str, track = 0, tab = false) {
    const xs = [];
    let x = 0;
    const cell = tab ? Math.max(...'0123456789'.split('').map((d) => ctx.measureText(d).width)) : 0;
    for (let i = 0; i < str.length; i++) {
        const c = str[i], w = ctx.measureText(c).width;
        if (tab && c >= '0' && c <= '9') { xs.push(x + (cell - w) / 2); x += cell; }
        else { const pair = i + 1 < str.length && !tab ? ctx.measureText(c + str[i + 1]).width - ctx.measureText(str[i + 1]).width : w; xs.push(x); x += pair; }
        if (i < str.length - 1) x += track;
    }
    return { xs, width: x };
}
function put(ctx, str, x, y, { track = 0, tab = false, align = 'left' } = {}) {
    const g = layout(ctx, str, track, tab), x0 = align === 'right' ? x - g.width : align === 'center' ? x - g.width / 2 : x;
    for (let i = 0; i < str.length; i++) if (str[i] !== ' ') ctx.fillText(str[i], x0 + g.xs[i], y);
    return g.width;
}
/** Largest size up to `px` at which the text fits. */
function fit(ctx, str, weight, px, wide, max, track = 0) {
    setFont(ctx, weight, px, wide);
    const w = layout(ctx, str, track * px).width;
    const size = w > max ? px * (max / w) : px;
    setFont(ctx, weight, size, wide);
    return size;
}

/* ---------------- painter ---------------- */

export class YearPainter {
    /** scale: output pixels per layout pixel (1 = 1080 x 1920). */
    constructor(scale = 1) { this.s = scale; this.cache = {}; }

    /**
     * year: from buildYear(); look: { design, theme, lines: 'one' | 'sport', name, label, line, units, title, sports, face, icons (from loadYearIcons) | null, flags (from loadYearFlags) | null, countries (from countriesOf), picture: { image, x, y, size } | null }
     * Only the design's own layers are rebuilt when a text changes.
     */
    set(year, look) {
        const lines = DESIGNS[look.design].lines || look.lines || 'one', all = year.totals.sports, icons = look.icons ? ['run', 'ride'].filter((g) => all.some((x) => sportGroup(x.sport) === g)) : [], z = icons.length ? 1 : LARGE, key = `${look.design}|${look.theme}|${lines}|${z}`;
        const same = this.year === year && this.key === key;
        this.year = year; this.look = look; this.key = key; this.lines = lines; this.icons = icons; this.z = z;
        if (same) return this;
        this.settled = null; this.gold = null;
        const T = this.T = themeOf(look.theme);
        this.ink = css(T.ink); this.orange = css(T.hot);
        this.lift = T.lift * (lines === 'sport' ? 1.35 : 1);
        this.tones = Object.fromEntries(Object.entries(T.sport).map(([k, c]) => [k, { hot: css(c), cold: css(blend(c, T.ink, 0.22)) }]));
        const plain = { hot: this.orange, cold: this.ink };
        this.tone = year.routes.map((x) => (lines === 'sport' ? this.tones[x.group] : plain));
        this.layout = this[`${look.design}Layout`] ? this[`${look.design}Layout`]() : null;
        this.paths = year.routes.map((x, k) => (look.design === 'rings' ? this.ringPath(x, k) : toPath(look.design === 'dial' || look.design === 'mandala' ? x.route.ray : x.route.shape, x.route.n)));
        if (look.design === 'field') this.seeds = sunflower(year.routes.length);
        return this;
    }

    draw(ctx, t) {
        const y = this.year, now = yearAt(y, t), s = this.s;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(this.background(), 0, 0);
        ctx.setTransform(s, 0, 0, s, 0, 0);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.setTransform(s * this.z, 0, 0, s * this.z, s * CX * (1 - this.z), s * TOP * (1 - this.z));
        this[this.look.design](ctx, t, now);
        if (this.look.flags) this.flags(ctx, t);
        ctx.setTransform(s, 0, 0, s, 0, 0);
        this.page(ctx, t, now);
        return now;
    }

    /* the theme's gradient, with a breath of paper grain: a plain 8-bit gradient this light shows bands */
    background() {
        if (this.cache.bg && this.cache.theme === this.T) return this.cache.bg;
        this.cache.theme = this.T;
        const w = Math.round(W * this.s), h = Math.round(H * this.s), c = makeCanvas(w, h), ctx = c.getContext('2d');
        const im = ctx.createImageData(w, h), d = im.data, rand = rng(5);
        const { stops, glow: G } = this.T;
        for (let j = 0, p = 0; j < h; j++) {
            for (let i = 0; i < w; i++, p += 4) {
                const u = clamp((j / h) * 0.92 + (i / w) * 0.08, 0, 1), k = u < stops[1][0] ? 0 : 1, a = stops[k], b = stops[k + 1];
                const f = (u - a[0]) / (b[0] - a[0]);
                const dx = (i / w - 0.5) * W / R, dy = ((j / h) * H - CY) / R, glow = Math.exp(-(dx * dx + dy * dy) * 0.9);     // a little more light behind the circle
                const g = (rand() + rand() - 1) * 2.2;
                for (let q = 0; q < 3; q++) d[p + q] = lerp(a[q + 1], b[q + 1], f) + glow * G[q] + g;
                d[p + 3] = 255;
            }
        }
        ctx.putImageData(im, 0, 0);
        return (this.cache.bg = c);
    }

    /* ---- one route, drawing or cooling. ctx is already in the route's own unit space; px = one layout pixel there ---- */
    route(ctx, k, t, px, { hot, thin, dark }) {
        const x = this.year.routes[k], P = this.paths[k], C = this.tone[k];
        const u = (t - x.t0) / x.dur, p = travel(u);
        if (u < 1) ctx.setLineDash([Math.max(1e-4, p * P.len), P.len * 2]);
        const cool = u < 1 ? 1 : 1 - clamp((t - x.t1) / x.cool, 0, 1), heat = cool * cool * (3 - 2 * cool);
        if (heat < 1) { ctx.lineWidth = thin * px; ctx.strokeStyle = C.cold(Math.min(1, dark * this.lift) * (1 - heat)); ctx.stroke(P.path); }
        if (heat > 0) {
            for (const [w, a] of GLOW) { ctx.lineWidth = (hot + w) * px; ctx.strokeStyle = C.hot(a * heat); ctx.stroke(P.path); }
            ctx.lineWidth = lerp(thin, hot, heat) * px; ctx.strokeStyle = C.hot(heat); ctx.stroke(P.path);
        }
        ctx.setLineDash([]);
        if (u < 1) return pointAt(P, P.xy, p);
        const after = (t - x.t1) / 0.35;                           // the dot goes out where the route ends
        return after < 1 ? [...pointAt(P, P.xy, 1), 1 - after] : null;
    }

    /* the moving dot: light with a coloured rim; a ride's, when sports are told apart, coloured with a light rim */
    tip(ctx, [x, y, a = 1], r, k = -1, glow = true) {
        const C = k < 0 ? { hot: this.orange } : this.tone[k];
        ctx.globalAlpha = a;
        if (glow) {
            const g = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 3.4);
            g.addColorStop(0, C.hot(0.55)); g.addColorStop(1, C.hot(0));
            ctx.fillStyle = g; disc(ctx, x, y, r * 3.4);
        }
        this.dot(ctx, x, y, r, C, this.lines === 'sport' && k >= 0 && this.year.routes[k].group === 'ride');
        ctx.globalAlpha = 1;
    }
    dot(ctx, x, y, r, C, ride) {
        const core = css(this.T.core)(1);
        ctx.fillStyle = C.hot(1); disc(ctx, x, y, r * 1.45);
        ctx.fillStyle = core; disc(ctx, x, y, ride ? r * 1.12 : r);
        if (ride) { ctx.fillStyle = C.hot(1); disc(ctx, x, y, r * 0.62); }
    }

    /* ---- routes that stay where they are drawn: finished ones live in a layer.
       place(x, k): where route k goes, [{ x, y, r, a }] around the centre; the first is the one with the moving dot ---- */
    pile(ctx, t, now, { place, thin, dark, hot, dot, gold }) {
        const { routes } = this.year, s = this.s * this.z, half = Math.ceil((R + 60) * this.z) / this.z, size = Math.ceil(half * 2 * s);     // whole pixels, so the layer stays sharp
        const into = (g, p) => { g.setTransform(s, 0, 0, s, half * s, half * s); g.translate(p.x, p.y); g.rotate(p.a || 0); g.scale(p.r, p.r); g.lineCap = g.lineJoin = 'round'; };
        if (!this.settled || t < this.settled.t) this.settled = { c: makeCanvas(size, size), done: new Set(), t: 0 };
        const S = this.settled, sc = S.c.getContext('2d');
        S.t = t;
        const live = [];
        for (let k = 0; k < routes.length; k++) {
            const x = routes[k];
            if (t < x.t0) break;
            if (t < x.t1 + x.cool) { live.push(k); continue; }
            if (S.done.has(k)) continue;
            S.done.add(k);
            for (const p of place(x, k)) { into(sc, p); sc.lineWidth = (p.thin || thin) / p.r; sc.strokeStyle = this.tone[k].cold(Math.min(1, dark * this.lift)); sc.stroke(this.paths[k].path); }
        }
        const pulse = now.pulse, grow = 1 + 0.028 * pulse, box = (g, c, a, z = grow) => { if (a <= 0) return; g.globalAlpha = a; g.drawImage(c, CX - half * z, CY - half * z, 2 * half * z, 2 * half * z); g.globalAlpha = 1; };
        box(ctx, S.c, 1 - pulse);
        if (pulse > 0) {
            if (!this.gold) {
                const c = makeCanvas(size, size), g = c.getContext('2d');
                routes.forEach((x, k) => { for (const p of place(x, k)) { into(g, p); g.lineWidth = gold.width / p.r; g.strokeStyle = this.tone[k].hot(gold.alpha); g.stroke(this.paths[k].path); } });
                this.gold = { c, b: softCopy(c, size) };
            }
            this.halo(ctx, pulse, R);
            ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
            box(ctx, this.gold.b, 0.6 * pulse, grow * 1.02);
            box(ctx, this.gold.c, pulse);
        }
        const tips = [];
        for (const k of live) place(routes[k], k).forEach((o, i) => {
            ctx.save();
            ctx.translate(CX, CY); ctx.scale(grow, grow); ctx.translate(o.x, o.y); const a = o.a || 0; ctx.rotate(a); ctx.scale(o.r, o.r);
            ctx.globalAlpha = 1 - pulse;
            const z = o.hot || 1, p = this.route(ctx, k, t, 1 / o.r, { hot: hot * z, thin: o.thin || thin, dark });
            ctx.restore();
            if (p) { const c = Math.cos(a), q = Math.sin(a); tips.push([[CX + o.x + o.r * (p[0] * c - p[1] * q), CY + o.y + o.r * (p[0] * q + p[1] * c), p[2]], dot * (i ? Math.max(0.6, z * 0.8) : 1), k]); }
        });
        for (const [p, r, k] of tips) this.tip(ctx, p, r, k);
    }

    halo(ctx, a, r) {
        const { orange } = this;
        const g = ctx.createRadialGradient(CX, CY, r * 0.2, CX, CY, r * 1.45);
        g.addColorStop(0, orange(0.2 * a)); g.addColorStop(0.6, orange(0.13 * a)); g.addColorStop(1, orange(0));
        ctx.fillStyle = g; ctx.fillRect(0, CY - r * 1.45, W, r * 2.9);
    }

    rim(ctx, now, r, x = CX, y = CY) {
        ctx.lineWidth = 1.5; ctx.strokeStyle = now.pulse ? this.orange(0.1 + 0.6 * now.pulse) : this.ink(0.1);
        ring(ctx, x, y, r * (1 + 0.028 * now.pulse));
    }

    /** A small round flag for each country, on an arc at the lower left of the circle; each appears as the first route there starts. */
    flags(ctx, t) {
        const F = this.look.flags, list = (this.look.countries || []).filter((c) => c.code in F.index && this.year.items[c.i]), n = list.length;
        if (!n) return;
        const o = this.look.design === 'sports' && this.layout[this.year.groups[0]] || { x: 0, y: 0, r: R }, r = o.r + 42;
        const step = Math.min(48 / r, 1.7 / n), d = Math.min(38, step * r * 0.8), a0 = Math.max(0.77 * Math.PI + ((n - 1) / 2) * step, 0.65 * Math.PI + (n - 1) * step);      // many go further up the side, never down into the title
        list.forEach((c, i) => {
            const u = clamp((t - this.year.items[c.i].t0) / 0.45, 0, 1);
            if (u <= 0) return;
            const k = F.index[c.code], a = a0 - i * step, q = u - 1, z = 1 + 2.7 * q * q * q + 1.7 * q * q;      // past its size a little, then back
            ctx.save(); ctx.translate(CX + o.x + r * Math.cos(a), CY + o.y + r * Math.sin(a)); ctx.scale(z, z);
            ctx.save(); ctx.beginPath(); ctx.arc(0, 0, d / 2, 0, TAU); ctx.clip();
            ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(F.image, (k % F.cols) * F.size, Math.floor(k / F.cols) * F.size, F.size, F.size, -d / 2, -d / 2, d, d); ctx.restore();
            ctx.lineWidth = d * 0.065; ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ring(ctx, 0, 0, d / 2);
            ctx.lineWidth = 1.2; ctx.strokeStyle = this.ink(0.22); ring(ctx, 0, 0, d / 2 + d * 0.045);
            ctx.restore();
        });
    }

    stack(ctx, t, now) {
        this.rim(ctx, now, R);
        this.pile(ctx, t, now, { place: () => [{ x: 0, y: 0, r: R - 2 }], thin: 1.7, dark: 0.23, hot: 4.4, dot: 6.5, gold: { width: 2.3, alpha: 0.34 } });
    }

    sportsLayout() {
        const { groups, drawn } = this.year;
        if (!groups.length) return {};
        const c = packCircles(groups.map((g) => Math.max(0.42, Math.sqrt(drawn[g] / drawn[groups[0]]))), 900, 2 * R - 12, groups.length > 1 ? 0.05 : 0);
        return Object.fromEntries(groups.map((g, i) => [g, { x: -c[i].x, y: c[i].y, r: c[i].r }]));      // the largest on the left, where reading starts
    }
    sports(ctx, t, now) {
        const at = this.layout, k = 1 + 0.028 * now.pulse;
        for (const [g, c] of Object.entries(at)) {
            ctx.lineWidth = 2; ctx.strokeStyle = this.tones[g].hot(0.3 + 0.5 * now.pulse);
            ring(ctx, CX + c.x * k, CY + c.y * k, (c.r + 6) * k);
        }
        this.pile(ctx, t, now, { place: (x) => [at[x.group]], thin: 1.6, dark: 0.26, hot: 4, dot: 6, gold: { width: 2.2, alpha: 0.4 } });
    }

    monthsLayout() {
        return MONTHS.map((_, i) => { const a = ((i + 0.5) / 12) * TAU - Math.PI / 2; return { a, x: 0.81 * R * Math.cos(a), y: 0.81 * R * Math.sin(a), r: 0.182 * R }; });
    }
    months(ctx, t, now) {
        const at = this.layout, k = 1 + 0.028 * now.pulse, all = t >= this.year.to, cur = now.launched ? this.year.routes[now.launched - 1].month : -1;
        this.rim(ctx, now, R / 2);
        at.forEach((c, i) => {
            const live = i === cur && !all;
            ctx.lineWidth = live ? 2.5 : 1.5; ctx.strokeStyle = live ? this.orange(0.9) : now.pulse ? this.orange(0.1 + 0.6 * now.pulse) : this.ink(i <= cur ? 0.16 : 0.09);
            ring(ctx, CX + c.x * k, CY + c.y * k, (c.r + 4) * k);
            setFont(ctx, live ? 800 : 700, 18, 1); ctx.fillStyle = live ? this.orange(1) : this.ink(i <= cur ? 0.72 : 0.34);
            ctx.save(); ctx.translate(CX + 0.558 * R * Math.cos(c.a), CY + 0.558 * R * Math.sin(c.a));
            ctx.rotate(c.a + (Math.sin(c.a) > 0.05 ? -Math.PI / 2 : Math.PI / 2));
            put(ctx, MONTHS[i], 0, 6, { track: 1.4, align: 'center' }); ctx.restore();
        });
        this.pile(ctx, t, now, { place: (x) => [{ ...at[x.month], a: 0, thin: 1.5, hot: 0.72 }, { x: 0, y: 0, r: 0.49 * R, hot: 0.72 }], thin: 1.3, dark: 0.3, hot: 4.2, dot: 5, gold: { width: 1.9, alpha: 0.42 } });
    }

    /* January inside, December outside; each ring starts at its own day, so the bulges wander around the year */
    ringPath(x, k) {
        const n = this.year.routes.length, d = ringProfile(x.route), m = d.length - 1, inner = 0.13, reach = 0.115;
        const base = inner + (1 - reach - inner) * (n > 1 ? Math.sqrt((k + 0.4) / n) * 0.55 + (k / (n - 1)) * 0.45 : 1), a0 = x.date * TAU - Math.PI / 2, xy = new Float32Array(2 * (m + 1));
        for (let i = 0; i <= m; i++) { const r = base + reach * d[i], a = a0 + (i / m) * TAU; xy[2 * i] = r * Math.cos(a); xy[2 * i + 1] = r * Math.sin(a); }
        return toPath(xy, m + 1);
    }
    rings(ctx, t, now) {
        this.rim(ctx, now, R + 4);
        this.pile(ctx, t, now, { place: () => [{ x: 0, y: 0, r: R - 2 }], thin: 1.6, dark: 0.5, hot: 3.8, dot: 6, gold: { width: 1.9, alpha: 0.7 } });
    }

    mandala(ctx, t, now) {
        this.rim(ctx, now, R);
        const six = [0, 1, 2, 3, 4, 5];
        this.pile(ctx, t, now, { place: (x) => six.map((i) => ({ x: 0, y: 0, r: R - 3, a: ((i + x.date) / 6) * TAU })), thin: 1.3, dark: 0.11, hot: 3.2, dot: 5, gold: { width: 1.7, alpha: 0.2 } });
    }

    dial(ctx, t, now) {
        const { ink, orange } = this, rr = R - 34, on = (a) => (now.pulse ? css(blend(this.T.ink, this.T.hot, now.pulse))(lerp(a, Math.max(a, 0.8), now.pulse)) : ink(a)), at = (f) => f * TAU - Math.PI / 2;
        ctx.lineWidth = 2; ctx.strokeStyle = on(0.14); ring(ctx, CX, CY, rr);
        const all = t >= this.year.to;
        if (now.date > 0) {
            const settle = clamp((t - this.year.to) / 0.7, 0, 1);
            ctx.lineWidth = 4; ctx.strokeStyle = orange(1 - settle * (1 - now.pulse));
            ctx.beginPath(); ctx.arc(CX, CY, rr, at(0), at(now.date)); ctx.stroke();
        }
        // month names sit at the middle of their month; the current one is orange
        const starts = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365].map((d) => d / 365), m = MONTHS.map((_, i) => i).filter((i) => now.date >= starts[i]).pop() ?? 0;
        for (let i = 0; i < 12; i++) {
            const a = at(starts[i]), c = Math.cos(a), q = Math.sin(a);
            ctx.lineWidth = 2; ctx.strokeStyle = on(0.35); ctx.beginPath(); ctx.moveTo(CX + (rr + 5) * c, CY + (rr + 5) * q); ctx.lineTo(CX + (rr + 14) * c, CY + (rr + 14) * q); ctx.stroke();
            const f = at((starts[i] + starts[i + 1]) / 2), live = i === m && !all && t > this.year.from;
            setFont(ctx, live ? 800 : 600, 19, 1);
            ctx.fillStyle = live ? orange(1) : on(i <= m && t > this.year.from ? 0.72 : 0.34);
            ctx.save(); ctx.translate(CX + (R - 10) * Math.cos(f), CY + (R - 10) * Math.sin(f));
            const flip = Math.sin(f) > 0.05; ctx.rotate(f + (flip ? -Math.PI / 2 : Math.PI / 2));       // readable all the way round
            put(ctx, MONTHS[i], 0, 7, { track: 1.6, align: 'center' });
            ctx.restore();
        }
        this.pile(ctx, t, now, { place: (x) => [{ x: 0, y: 0, r: rr - 8, a: x.date * TAU }], thin: 1.7, dark: 0.26, hot: 4.4, dot: 6, gold: { width: 2.3, alpha: 0.4 } });
    }

    field(ctx, t, now) {
        const y = this.year, routes = y.routes, n = routes.length;
        this.rim(ctx, now, R + 6);
        if (!n) return;
        // the view: seeds in use grow smoothly with the schedule, and the disc that holds them always fills the circle
        const used = clamp(frac(routes, t), 0, n), open = 0.75, unit = (R - 4) / (Math.sqrt(used + open) + CELL * 0.72);     // few routes fill their own circle, so the outer ones may lean on the rim
        const grow = 1 + 0.028 * now.pulse, scale = unit * grow, rim = Math.sqrt(n);
        const thin = clamp(unit * 0.06, 2.3, 5), hot = clamp(unit * 0.11, 3.8, 8), dot = clamp(unit * 0.14, 4.6, 11), tips = [];
        if (now.pulse) this.halo(ctx, now.pulse, R);
        for (let k = 0; k < n; k++) {
            const x = routes[k];
            if (t < x.t0) break;
            const [sx, sy] = this.seeds[k], px = 1 / (scale * CELL);
            const X = CX + sx * scale, Y = CY + sy * scale;
            ctx.save(); ctx.translate(X, Y); ctx.scale(scale * CELL, scale * CELL);
            // the wave leaves the middle early and reaches the rim exactly at the pulse; all fade together
            const early = 0.34 * (1 - Math.hypot(sx, sy) / rim), w = t < y.pulse ? pulseAt(t + early, y.pulse, { fade: 10 }) : now.pulse;
            const p = this.route(ctx, k, t, px, { hot, thin, dark: 0.86 * (1 - w) });
            if (w > 0 && !p) { for (const [g, a] of GLOW) { ctx.lineWidth = (thin + g * 0.45) * px; ctx.strokeStyle = this.tone[k].hot(a * w); ctx.stroke(this.paths[k].path); } ctx.lineWidth = (thin + 0.9 * w) * px; ctx.strokeStyle = this.tone[k].hot(w); ctx.stroke(this.paths[k].path); }
            ctx.restore();
            if (p) tips.push([[X + p[0] * scale * CELL, Y + p[1] * scale * CELL, p[2]], k]);
        }
        for (const [p, k] of tips) this.tip(ctx, p, dot, k);
    }

    /* ---------------- the page ---------------- */
    page(ctx, t, now) {
        const { look, year, ink, orange } = this, legend = this.lines === 'sport' && year.groups.length > 0, sports = look.sports || legend;
        ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';

        /* header */
        const ay = 290, ar = 44;
        ctx.save(); ctx.beginPath(); ctx.arc(L + ar, ay, ar, 0, TAU); ctx.clip();
        const pic = look.picture;
        if (pic && pic.image) { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(pic.image, pic.x, pic.y, pic.size, pic.size, L, ay - ar, 2 * ar, 2 * ar); }
        else yearFace(ctx, look, year, L + ar, ay, ar);
        ctx.restore();
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ring(ctx, L + ar, ay, ar);
        ctx.lineWidth = 2; ctx.strokeStyle = ink(0.12); ring(ctx, L + ar, ay, ar + 2.5);
        let left = RIGHT;
        if (look.label) {
            const str = look.label.toUpperCase(), px = fit(ctx, str, 700, 23, 1, 380, 0.09), w = layout(ctx, str, 0.09 * px).width, pad = 24;
            left = RIGHT - w - 2 * pad;
            ctx.lineWidth = 2; ctx.strokeStyle = ink(0.85); pill(ctx, left, ay - 26, w + 2 * pad, 52); ctx.stroke();
            ctx.fillStyle = ink(0.92); put(ctx, str, left + pad, ay + px * 0.35, { track: 0.09 * px });
        }
        if (look.name) { const px = fit(ctx, look.name, 700, 38, 0, left - 28 - (L + 2 * ar + 22)); ctx.fillStyle = ink(1); put(ctx, look.name, L + 2 * ar + 22, ay + px * 0.345); }

        /* the year: title and months, then the number and the count */
        const mini = this.icons.length > 0, base = mini ? 1346 : 1378, EDGE = L + 860;
        fit(ctx, (look.title || 'YEAR IN SPORT').toUpperCase(), 800, 42, 2, 600, 0.057); ctx.fillStyle = orange(1);
        put(ctx, (look.title || 'YEAR IN SPORT').toUpperCase(), L, base - 157, { track: 2.4 });
        setFont(ctx, 800, 27, 1); ctx.fillStyle = t < year.to ? orange(1) : ink(0.92);
        put(ctx, now.months || MONTHS[0], EDGE, base - 157, { track: 1.6, align: 'right' });
        const nx = L + this.big(ctx, String(look.year), L - 6, base, 582) + 26;
        fit(ctx, String(year.totals.count), 800, 94, 1, EDGE - nx); ctx.fillStyle = ink(1);
        put(ctx, String(now.count), nx, base - 54, { tab: true });
        setFont(ctx, 600, 25, 1); ctx.fillStyle = ink(0.62);
        put(ctx, now.count === 1 ? 'ACTIVITY' : 'ACTIVITIES', nx + 3, base - 1, { track: 1.6 });

        /* totals */
        const T = formatTotals(now, look.units), y0 = base + 36, v0 = y0 + 90;
        ctx.fillStyle = ink(0.16); ctx.fillRect(L, y0, 860, 2);
        [['TOTAL DISTANCE', T.distance], ['MOVING TIME', T.time], ['ELEVATION GAIN', T.elevation]].forEach(([k, parts], i) => {
            const x = L + i * 304;
            setFont(ctx, 600, 20, 1); ctx.fillStyle = ink(0.6); put(ctx, k, x, v0 - 50, { track: 1.4 });
            let q = x;
            for (const [v, u] of parts) {
                setFont(ctx, 800, 46, 1); ctx.fillStyle = ink(1); q += put(ctx, v, q, v0, { tab: true }) + 7;
                setFont(ctx, 700, 25, 1); ctx.fillStyle = ink(0.62); q += put(ctx, u, q, v0) + 13;
            }
        });

        if (mini) this.miniatures(ctx, t, sports ? 1684 : 1650);

        /* per-sport counts */
        let yy = v0;
        if (legend) { yy += 56; this.legend(ctx, now, yy); }
        else if (sports) {
            yy += 56;
            const top = year.totals.sports.slice(0, 4), rest = year.totals.sports.slice(4), run = top.map((x) => { const c = now.sports.get(x.sport) || 0; return [c, sportName(x.sport, c).toLowerCase()]; });
            if (rest.length) run.push([rest.reduce((a, x) => a + (now.sports.get(x.sport) || 0), 0), 'more']);
            const width = (px) => run.reduce((a, [c, w], i) => { setFont(ctx, 800, px, 0); a += layout(ctx, String(c), 0, true).width + px * 0.26; setFont(ctx, 500, px, 0); return a + layout(ctx, w).width + (i < run.length - 1 ? px * 0.95 : 0); }, 0);
            const px = Math.min(25, 25 * (860 / width(25)));
            let q = L;
            run.forEach(([c, w]) => { setFont(ctx, 800, px, 0); ctx.fillStyle = ink(0.92); q += put(ctx, String(c), q, yy, { tab: true }) + px * 0.26; setFont(ctx, 500, px, 0); ctx.fillStyle = ink(0.62); q += put(ctx, w, q, yy) + px * 0.95; });
        }
    }

    /** One entry per kind of sport drawn: its line and dot, how many, how far. */
    legend(ctx, now, y) {
        const rows = this.year.groups.map((g) => { const v = now.groups[g] || { count: 0, distance: 0 }, [[km, u]] = formatTotals({ distance: v.distance, movingTime: 0, elevation: 0 }, this.look.units).distance; return { g, a: String(v.count), b: GROUPS[g][v.count === 1 ? 0 : 1], c: `${km} ${u}` }; });
        const parts = (r, px) => [[800, r.a, 0.26, 1, true], [500, r.b, 0.5, 0.66, false], [700, r.c, 1.25, 0.92, true]];
        const each = (px, fn) => rows.forEach((r) => { fn(r, null); for (const p of parts(r, px)) { setFont(ctx, p[0], px, 0); fn(r, p); } });
        let w = 0; each(25, (r, p) => { w += p ? layout(ctx, p[1], 0, p[4]).width + 25 * p[2] : 46; });
        const k = Math.min(1, 860 / (w - 25 * 1.25)), px = 25 * k;
        let q = L;
        each(px, (r, p) => {
            if (p) { ctx.fillStyle = this.ink(p[3]); q += put(ctx, p[1], q, y, { tab: p[4] }) + px * p[2]; return; }
            const C = this.tones[r.g], my = y - px * 0.35;
            ctx.lineWidth = 5 * k; ctx.lineCap = 'round'; ctx.strokeStyle = C.hot(1); ctx.beginPath(); ctx.moveTo(q + 3, my); ctx.lineTo(q + 24 * k, my); ctx.stroke();
            this.dot(ctx, q + 26 * k, my, 5.6 * k, C, r.g === 'ride');
            q += 46 * k;
        });
    }

    /** The bike and the shoe on their turntables, side by side in the middle; `y` is the ground. They turn all year, and come to rest facing the viewer at the pulse. */
    miniatures(ctx, t, y) {
        const set = this.icons.map((g) => ({ g, ...ICONS[g], ...this.look.icons[g] })), gap = 34, wide = set.reduce((a, m) => a + m.w, 0) + gap * (set.length - 1), dark = this.T.dark;
        const left = Math.max(0, this.year.pulse - t), ease = 1.6, back = left < ease ? (left * left) / (2 * ease) : left - ease / 2;      // seconds of turning still to come
        let x = Math.round(CX - wide / 2);
        for (const m of set) {
            const { w, h } = m, n = m.frames, i = (((m.pose - Math.round(back * REEL.fps)) % n) + n) % n;
            ctx.save(); ctx.translate(x + w / 2, y); ctx.scale(1, 0.13);                      // its shadow; on a dark page, a pool of light
            const r = w * 0.54, g = ctx.createRadialGradient(0, 0, 0, 0, 0, r), C = dark ? css([255, 255, 255]) : this.ink;
            g.addColorStop(0, C(dark ? 0.34 : 0.3)); g.addColorStop(1, C(0)); ctx.fillStyle = g; disc(ctx, 0, 0, r); ctx.restore();
            if (dark && m.g === 'ride') {                                                     // black tires on a black page: a soft light behind the bike
                ctx.save(); ctx.translate(x + w / 2, y - h * 0.44); ctx.scale(1, 0.72); const q = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.68);
                [[0, 0.3], [0.35, 0.25], [0.6, 0.14], [0.8, 0.05], [1, 0]].forEach(([o, a]) => q.addColorStop(o, `rgba(255,255,255,${a})`)); ctx.fillStyle = q; disc(ctx, 0, 0, w * 0.68); ctx.restore();
            }
            ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(m.image, (i % m.cols) * m.w, Math.floor(i / m.cols) * m.h, m.w, m.h, x, Math.round(y - h * m.ground), w, h);
            x += w + gap;
        }
    }

    /** The year, as wide as the type goes and a little further. */
    big(ctx, str, x, y, width) {
        const { ink } = this;
        setFont(ctx, 900, 200, 2);
        const w = layout(ctx, str, -4).width, k = 1.1, px = (width / (w * k)) * 200;
        ctx.save(); ctx.translate(x, y); ctx.scale(k, 1);
        setFont(ctx, 900, px, 2); ctx.fillStyle = ink(1);
        put(ctx, str, 0, 0, { track: -4 * (px / 200) });
        ctx.restore();
        return width;
    }
}

/** The round picture when there is no photo: a drawn background with the initials on it. */
export function yearFace(ctx, look, year, x, y, r) {
    const c = drawFace(ctx, look.face, x, y, r, year);
    if (c) { setFont(ctx, 800, r * 0.75, 1); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.fillStyle = c; put(ctx, initials(look.name), x, y + r * 0.27, { align: 'center', track: r / 48 }); }
}

/* ---------------- helpers ---------------- */

const GLOW = [[26, 0.035], [18, 0.05], [11, 0.08], [5, 0.12]];
/** Radius of one route in the field, in seed units (neighbours are about 1.75 apart). */
const CELL = 0.97;

const disc = (ctx, x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); };
const ring = (ctx, x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke(); };
function pill(ctx, x, y, w, h) { const r = h / 2; ctx.beginPath(); ctx.arc(x + r, y + r, r, Math.PI / 2, Math.PI * 1.5); ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2); ctx.closePath(); }
const initials = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase()).filter((_, i, a) => i === 0 || i === a.length - 1).join('');

/** A small, blurred copy (three box passes, close to a Gaussian): drawn large it is the light around the lines. */
function softCopy(src, size) {
    const m = 150, c = makeCanvas(m, m), g = c.getContext('2d', { willReadFrequently: true });
    let step = src, w = size;                                  // halve on the way down, or the thin lines alias
    while (w > m * 2) { const n = Math.ceil(w / 2), q = makeCanvas(n, n), qg = q.getContext('2d'); qg.imageSmoothingQuality = 'high'; qg.drawImage(step, 0, 0, w, w, 0, 0, n, n); step = q; w = n; }
    g.imageSmoothingQuality = 'high'; g.drawImage(step, 0, 0, w, w, 0, 0, m, m);
    const im = g.getImageData(0, 0, m, m), d = im.data, ch = [0, 1, 2, 3].map((q) => { const v = new Float32Array(m * m); for (let i = 0; i < m * m; i++) v[i] = q < 3 ? (d[4 * i + q] * d[4 * i + 3]) / 255 : d[4 * i + 3]; return v; }), b = new Float32Array(m * m), k = 3;     // colours weighted by their alpha, or the edges darken
    const pass = (from, to, dx, dy) => { for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { let s = 0; for (let q = -k; q <= k; q++) { const x = i + q * dx, y = j + q * dy; if (x >= 0 && y >= 0 && x < m && y < m) s += from[y * m + x]; } to[j * m + i] = s / (2 * k + 1); } };
    for (const a of ch) for (let q = 0; q < 3; q++) { pass(a, b, 1, 0); pass(b, a, 0, 1); }
    for (let i = 0; i < m * m; i++) { const A = ch[3][i]; for (let q = 0; q < 3; q++) d[4 * i + q] = A > 0.01 ? (ch[q][i] / A) * 255 : 0; d[4 * i + 3] = Math.min(255, A * 1.25); }
    g.putImageData(im, 0, 0);
    return c;
}

/** xy to a path with its own running length (s: 0…1 at each point). */
function toPath(xy, n) {
    const path = new Path2D(), s = new Float32Array(n);
    let len = 0;
    path.moveTo(xy[0], xy[1]);
    for (let i = 1; i < n; i++) { path.lineTo(xy[2 * i], xy[2 * i + 1]); len += Math.hypot(xy[2 * i] - xy[2 * i - 2], xy[2 * i + 1] - xy[2 * i - 1]); s[i] = len; }
    for (let i = 1; i < n; i++) s[i] /= len || 1;
    return { path, len, xy, s, n };
}
function pointAt(route, xy, p) {
    const s = route.s;
    let lo = 0, hi = route.n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m] <= p) lo = m; else hi = m; }
    const f = s[hi] > s[lo] ? clamp((p - s[lo]) / (s[hi] - s[lo]), 0, 1) : 1;
    return [lerp(xy[2 * lo], xy[2 * hi], f), lerp(xy[2 * lo + 1], xy[2 * hi + 1], f)];
}
/** How many routes have started, as a smooth number (the camera follows it). */
function frac(routes, t) {
    // average over a second either way, so starts on a beat do not shake the view
    let sum = 0;
    for (const x of routes) { const u = clamp((t - x.t0 + 0.55) / 1.1, 0, 1); if (u <= 0) break; sum += u * u * (3 - 2 * u); }
    return sum;
}
