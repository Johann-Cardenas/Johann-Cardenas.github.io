/* ============================================================
   Cutline — draws the "Year in sport" reel. draw(ctx, t) paints the
   whole frame at time t from the plan in src/engine/year.js; nothing
   depends on the frame before it, so stills, preview and export agree.

   Three designs share one page (header, year, totals, line):
     stack  every route on the same centre, thin black lines piling up
     dial   the same pile as a calendar: every route starts in the middle
            and points at its own day, January at the top
     field  every route in its own place, from the middle outwards; the
            view draws back as the year fills up

   Layout is in 1080 x 1920. What must be read stays between y 250 and
   1620 (clear of Instagram's caption, and inside the 3:4 crop of the
   profile grid) and left of x 945 in the lower part (its buttons).
   ============================================================ */

import { REEL, MONTHS, yearAt, travel, pulseAt, formatTotals, sportName, sunflower } from '../engine/year.js';
import { clamp, lerp, rng } from '../engine/util.js';
import { drawFace } from './year-faces.js';

export const DESIGNS = {
    stack: { label: 'Stack', note: 'Every route on one centre, black lines piling up.', sports: false },
    dial: { label: 'Dial', note: 'Every route starts in the middle and points at its day of the year.', sports: true },
    field: { label: 'Field', note: 'Every route in its own place; the view draws back as the year fills.', sports: true }
};

export const ORANGE = '#FC6412';
const INK = '20,17,14';
const ink = (a) => `rgba(${INK},${a})`;
const orange = (a) => `rgba(252,100,18,${a})`;
const TAU = Math.PI * 2;
const { W, H } = REEL;
const L = 84, RIGHT = W - 84;                 // margins
const CX = W / 2, CY = 770, R = 400;          // the circle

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
     * year: from buildYear(); look: { design, name, label, line, units, title, sports, face, picture: { image, x, y, size } | null }
     * Only the design's own layers are rebuilt when a text changes.
     */
    set(year, look) {
        const same = this.year === year && this.look && this.look.design === look.design;
        this.year = year; this.look = look;
        if (!same) { this.settled = null; this.gold = null; this.paths = null; }
        if (!this.paths) this.paths = year.routes.map((x) => toPath(look.design === 'dial' ? x.route.ray : x.route.shape, x.route));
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
        this[this.look.design](ctx, t, now);
        ctx.setTransform(s, 0, 0, s, 0, 0);
        this.page(ctx, t, now);
        return now;
    }

    /* cream to apricot, with a breath of paper grain: a plain 8-bit gradient this light shows bands */
    background() {
        if (this.cache.bg) return this.cache.bg;
        const w = Math.round(W * this.s), h = Math.round(H * this.s), c = makeCanvas(w, h), ctx = c.getContext('2d');
        const im = ctx.createImageData(w, h), d = im.data, rand = rng(5);
        const stops = [[0, 255, 252, 246], [0.45, 255, 243, 228], [1, 255, 214, 176]];
        for (let j = 0, p = 0; j < h; j++) {
            for (let i = 0; i < w; i++, p += 4) {
                const u = clamp((j / h) * 0.92 + (i / w) * 0.08, 0, 1), k = u < stops[1][0] ? 0 : 1, a = stops[k], b = stops[k + 1];
                const f = (u - a[0]) / (b[0] - a[0]);
                const dx = (i / w - 0.5) * W / R, dy = ((j / h) * H - CY) / R, glow = 6 * Math.exp(-(dx * dx + dy * dy) * 0.9);     // a little more light behind the circle
                const g = (rand() + rand() - 1) * 2.2;
                d[p] = 255; d[p + 1] = lerp(a[2], b[2], f) + glow * 0.5 + g; d[p + 2] = lerp(a[3], b[3], f) + glow + g * 1.2; d[p + 3] = 255;
            }
        }
        ctx.putImageData(im, 0, 0);
        return (this.cache.bg = c);
    }

    /* ---- one route, drawing or cooling. ctx is already in the route's own unit space; px = one layout pixel there ---- */
    route(ctx, k, t, px, { hot, thin, dark }) {
        const x = this.year.routes[k], P = this.paths[k];
        const u = (t - x.t0) / x.dur, p = travel(u);
        if (u < 1) ctx.setLineDash([Math.max(1e-4, p * P.len), P.len * 2]);
        const cool = u < 1 ? 1 : 1 - clamp((t - x.t1) / x.cool, 0, 1), heat = cool * cool * (3 - 2 * cool);
        if (heat < 1) { ctx.lineWidth = thin * px; ctx.strokeStyle = ink(dark * (1 - heat)); ctx.stroke(P.path); }
        if (heat > 0) {
            for (const [w, a] of GLOW) { ctx.lineWidth = (hot + w) * px; ctx.strokeStyle = orange(a * heat); ctx.stroke(P.path); }
            ctx.lineWidth = lerp(thin, hot, heat) * px; ctx.strokeStyle = orange(heat); ctx.stroke(P.path);
        }
        ctx.setLineDash([]);
        if (u < 1) return pointAt(x.route, P.xy, p);
        const after = (t - x.t1) / 0.35;                           // the dot goes out where the route ends
        return after < 1 ? [...pointAt(x.route, P.xy, 1), 1 - after] : null;
    }

    tip(ctx, [x, y, a = 1], r) {
        ctx.globalAlpha = a;
        const g = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 3.4);
        g.addColorStop(0, orange(0.55)); g.addColorStop(1, orange(0));
        ctx.fillStyle = g; disc(ctx, x, y, r * 3.4);
        ctx.fillStyle = ORANGE; disc(ctx, x, y, r * 1.45);
        ctx.fillStyle = '#FFF8EC'; disc(ctx, x, y, r);
        ctx.globalAlpha = 1;
    }

    /* ---- routes on one centre (stack, dial): finished ones live in a layer ---- */
    pile(ctx, t, now, { radius, turn, thin, dark, hot, dot, gold }) {
        const { routes } = this.year, s = this.s, half = radius + 60, size = Math.ceil(half * 2 * s);
        const into = (g, k) => { g.setTransform(s * radius, 0, 0, s * radius, half * s, half * s); if (turn) g.rotate(turn(routes[k])); g.lineCap = g.lineJoin = 'round'; };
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
            into(sc, k); sc.lineWidth = thin / radius; sc.strokeStyle = ink(dark); sc.stroke(this.paths[k].path);
        }
        const pulse = now.pulse, grow = 1 + 0.028 * pulse, box = (g, c, a, z = grow) => { if (a <= 0) return; g.globalAlpha = a; g.drawImage(c, CX - half * z, CY - half * z, 2 * half * z, 2 * half * z); g.globalAlpha = 1; };
        box(ctx, S.c, 1 - pulse);
        if (pulse > 0) {
            if (!this.gold) {
                const c = makeCanvas(size, size), g = c.getContext('2d');
                for (let k = 0; k < routes.length; k++) { into(g, k); g.lineWidth = gold.width / radius; g.strokeStyle = orange(gold.alpha); g.stroke(this.paths[k].path); }
                this.gold = { c, b: softCopy(c, size) };
            }
            this.halo(ctx, pulse, radius);
            ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
            box(ctx, this.gold.b, 0.6 * pulse, grow * 1.02);
            box(ctx, this.gold.c, pulse);
        }
        const tips = [];
        for (const k of live) {
            ctx.save();
            ctx.translate(CX, CY); const a = turn ? turn(routes[k]) : 0; ctx.rotate(a); ctx.scale(radius * grow, radius * grow);
            ctx.globalAlpha = 1 - pulse;
            const p = this.route(ctx, k, t, 1 / radius, { hot, thin, dark });
            ctx.restore();
            if (p) { const c = Math.cos(a), q = Math.sin(a); tips.push([CX + radius * (p[0] * c - p[1] * q), CY + radius * (p[0] * q + p[1] * c), p[2]]); }
        }
        for (const p of tips) this.tip(ctx, p, dot);
    }

    halo(ctx, a, r) {
        const g = ctx.createRadialGradient(CX, CY, r * 0.2, CX, CY, r * 1.45);
        g.addColorStop(0, orange(0.2 * a)); g.addColorStop(0.6, orange(0.13 * a)); g.addColorStop(1, orange(0));
        ctx.fillStyle = g; ctx.fillRect(0, CY - r * 1.45, W, r * 2.9);
    }

    stack(ctx, t, now) {
        ctx.lineWidth = 1.5; ctx.strokeStyle = now.pulse ? orange(0.1 + 0.6 * now.pulse) : ink(0.1);
        ring(ctx, CX, CY, R * (1 + 0.028 * now.pulse));
        this.pile(ctx, t, now, { radius: R - 2, thin: 1.7, dark: 0.23, hot: 4.4, dot: 6.5, gold: { width: 2.3, alpha: 0.34 } });
    }

    dial(ctx, t, now) {
        const rr = R - 34, on = (a) => (now.pulse ? mix(a, now.pulse) : ink(a)), at = (f) => f * TAU - Math.PI / 2;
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
            ctx.fillStyle = live ? ORANGE : on(i <= m && t > this.year.from ? 0.72 : 0.34);
            ctx.save(); ctx.translate(CX + (R - 10) * Math.cos(f), CY + (R - 10) * Math.sin(f));
            const flip = Math.sin(f) > 0.05; ctx.rotate(f + (flip ? -Math.PI / 2 : Math.PI / 2));       // readable all the way round
            put(ctx, MONTHS[i], 0, 7, { track: 1.6, align: 'center' });
            ctx.restore();
        }
        this.pile(ctx, t, now, { radius: rr - 8, turn: (x) => x.date * TAU, thin: 1.7, dark: 0.26, hot: 4.4, dot: 6, gold: { width: 2.3, alpha: 0.4 } });
    }

    field(ctx, t, now) {
        const y = this.year, routes = y.routes, n = routes.length;
        ctx.lineWidth = 1.5; ctx.strokeStyle = now.pulse ? orange(0.1 + 0.5 * now.pulse) : ink(0.1);
        ring(ctx, CX, CY, (R + 6) * (1 + 0.028 * now.pulse));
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
            if (w > 0 && !p) { for (const [g, a] of GLOW) { ctx.lineWidth = (thin + g * 0.45) * px; ctx.strokeStyle = orange(a * w); ctx.stroke(this.paths[k].path); } ctx.lineWidth = (thin + 0.9 * w) * px; ctx.strokeStyle = orange(w); ctx.stroke(this.paths[k].path); }
            ctx.restore();
            if (p) tips.push([X + p[0] * scale * CELL, Y + p[1] * scale * CELL, p[2]]);
        }
        for (const p of tips) this.tip(ctx, p, dot);
    }

    /* ---------------- the page ---------------- */
    page(ctx, t, now) {
        const { look, year } = this, sports = look.sports;
        ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';

        /* header */
        const ay = 300, ar = 48;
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

        /* the year */
        const lift = sports ? 0 : 12, base = 1404 + lift;
        setFont(ctx, 800, 42, 2); ctx.fillStyle = ORANGE;
        put(ctx, (look.title || 'YEAR IN SPORT').toUpperCase(), L, 1238 + lift, { track: 2.4 });
        const yr = String(look.year);
        const yw = this.big(ctx, yr, L - 6, base, 620);
        const nx = L + yw + 26;
        setFont(ctx, 800, 74, 1); ctx.fillStyle = ink(1);
        put(ctx, String(now.count), nx, base - 76, { tab: true });
        setFont(ctx, 600, 23, 1); ctx.fillStyle = ink(0.62);
        put(ctx, now.count === 1 ? 'ACTIVITY' : 'ACTIVITIES', nx + 3, base - 38, { track: 1.6 });
        setFont(ctx, 700, 23, 1); ctx.fillStyle = t < year.to ? ORANGE : ink(0.92);
        put(ctx, now.months || MONTHS[0], nx + 3, base - 3, { track: 1.6 });

        /* totals */
        const T = formatTotals(now, look.units), y0 = base + 38;
        ctx.fillStyle = ink(0.16); ctx.fillRect(L, y0, 860, 2);
        [['TOTAL DISTANCE', T.distance], ['MOVING TIME', T.time], ['ELEVATION GAIN', T.elevation]].forEach(([k, parts], i) => {
            const x = L + i * 304;
            setFont(ctx, 600, 20, 1); ctx.fillStyle = ink(0.6); put(ctx, k, x, y0 + 40, { track: 1.4 });
            let q = x;
            for (const [v, u] of parts) {
                setFont(ctx, 800, 46, 1); ctx.fillStyle = ink(1); q += put(ctx, v, q, y0 + 90, { tab: true }) + 7;
                setFont(ctx, 700, 25, 1); ctx.fillStyle = ink(0.62); q += put(ctx, u, q, y0 + 90) + 13;
            }
        });

        /* per-sport counts */
        let yy = y0 + 90;
        if (sports) {
            yy += 46;
            const top = year.totals.sports.slice(0, 4), rest = year.totals.sports.slice(4), run = top.map((x) => { const c = now.sports.get(x.sport) || 0; return [c, sportName(x.sport, c).toLowerCase()]; });
            if (rest.length) run.push([rest.reduce((a, x) => a + (now.sports.get(x.sport) || 0), 0), 'more']);
            const width = (px) => run.reduce((a, [c, w], i) => { setFont(ctx, 800, px, 0); a += layout(ctx, String(c), 0, true).width + px * 0.26; setFont(ctx, 500, px, 0); return a + layout(ctx, w).width + (i < run.length - 1 ? px * 0.95 : 0); }, 0);
            const px = Math.min(25, 25 * (860 / width(25)));
            let q = L;
            run.forEach(([c, w]) => { setFont(ctx, 800, px, 0); ctx.fillStyle = ink(0.92); q += put(ctx, String(c), q, yy, { tab: true }) + px * 0.26; setFont(ctx, 500, px, 0); ctx.fillStyle = ink(0.62); q += put(ctx, w, q, yy) + px * 0.95; });
        }

        /* the closing line */
        if (look.line) {
            const px = fit(ctx, look.line, 700, 31, 0, 860), ly = yy + (sports ? 56 : 66);
            ctx.fillStyle = ORANGE; pill(ctx, L, ly - px * 0.42, 34, 5); ctx.fill();
            fit(ctx, look.line, 700, 31, 0, 812); ctx.fillStyle = ink(0.95); put(ctx, look.line, L + 48, ly);
        }
    }

    /** The year, as wide as the type goes and a little further. */
    big(ctx, str, x, y, width) {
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
const mix = (a, p) => `rgba(${Math.round(lerp(20, 252, p))},${Math.round(lerp(17, 100, p))},${Math.round(lerp(14, 18, p))},${lerp(a, Math.max(a, 0.8), p)})`;
function pill(ctx, x, y, w, h) { const r = h / 2; ctx.beginPath(); ctx.arc(x + r, y + r, r, Math.PI / 2, Math.PI * 1.5); ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2); ctx.closePath(); }
const initials = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase()).filter((_, i, a) => i === 0 || i === a.length - 1).join('');

/** A small, blurred copy (three box passes, close to a Gaussian): drawn large it is the light around the lines. */
function softCopy(src, size) {
    const m = 150, c = makeCanvas(m, m), g = c.getContext('2d', { willReadFrequently: true });
    let step = src, w = size;                                  // halve on the way down, or the thin lines alias
    while (w > m * 2) { const n = Math.ceil(w / 2), q = makeCanvas(n, n), qg = q.getContext('2d'); qg.imageSmoothingQuality = 'high'; qg.drawImage(step, 0, 0, w, w, 0, 0, n, n); step = q; w = n; }
    g.imageSmoothingQuality = 'high'; g.drawImage(step, 0, 0, w, w, 0, 0, m, m);
    const im = g.getImageData(0, 0, m, m), a = new Float32Array(m * m), b = new Float32Array(m * m), k = 3;
    for (let i = 0; i < m * m; i++) a[i] = im.data[4 * i + 3];
    const pass = (from, to, dx, dy) => { for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { let s = 0; for (let q = -k; q <= k; q++) { const x = i + q * dx, y = j + q * dy; if (x >= 0 && y >= 0 && x < m && y < m) s += from[y * m + x]; } to[j * m + i] = s / (2 * k + 1); } };
    for (let q = 0; q < 3; q++) { pass(a, b, 1, 0); pass(b, a, 0, 1); }
    for (let i = 0; i < m * m; i++) { im.data[4 * i] = 252; im.data[4 * i + 1] = 100; im.data[4 * i + 2] = 18; im.data[4 * i + 3] = Math.min(255, a[i] * 1.25); }
    g.putImageData(im, 0, 0);
    return c;
}

function toPath(xy, route) {
    const path = new Path2D();
    let len = 0;
    path.moveTo(xy[0], xy[1]);
    for (let i = 1; i < route.n; i++) { path.lineTo(xy[2 * i], xy[2 * i + 1]); len += Math.hypot(xy[2 * i] - xy[2 * i - 2], xy[2 * i + 1] - xy[2 * i - 1]); }
    return { path, len, xy };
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
