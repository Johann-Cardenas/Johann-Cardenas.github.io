/* Cutline: which country a point is in, from borders kept on the page
   (assets/flags/flags.json), so no place is ever sent anywhere.
   Pure: no DOM, no fetch. Borders are Natural Earth 1:50m, good to a
   kilometre or so: right next to a border it can name the neighbour, and Vatican City
   is too small for it. */

import { decodePolyline } from './year.js';

/** borders: { code: 'ring ring …' }, rings as encoded polylines of thousandths of a degree. Returns (lat, lon) => code | null. */
export function countryFinder(borders) {
    const list = Object.entries(borders).map(([code, str]) => ({
        code, rings: str.split(' ').map((s) => {
            const p = decodePolyline(s), b = [90, -90, 180, -180];
            for (let i = 0; i < p.length; i++) { p[i] *= 100; const k = i % 2 ? 2 : 0; if (p[i] < b[k]) b[k] = p[i]; if (p[i] > b[k + 1]) b[k + 1] = p[i]; }
            return { p, b };
        })
    }));
    const NEAR = 0.25;                                    // degrees: a route that starts on a pier or a small island off the drawn coast
    return (lat, lon) => {
        let best = null, away = NEAR * NEAR;
        const kx = Math.cos((lat * Math.PI) / 180);
        for (const { code, rings } of list) {
            let inside = false;
            for (const { p, b } of rings) {
                if (lat < b[0] - NEAR || lat > b[1] + NEAR || lon < b[2] - NEAR / kx || lon > b[3] + NEAR / kx) continue;
                for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
                    const y1 = p[j] - lat, x1 = (p[j + 1] - lon) * kx, y2 = p[i] - lat, x2 = (p[i + 1] - lon) * kx;
                    if (y1 > 0 !== y2 > 0 && x1 + ((x2 - x1) * -y1) / (y2 - y1) > 0) inside = !inside;
                    const dx = x2 - x1, dy = y2 - y1, u = Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / (dx * dx + dy * dy || 1))), d = (x1 + u * dx) ** 2 + (y1 + u * dy) ** 2;
                    if (d < away) { away = d; best = code; }
                }
            }
            if (inside) return code;                      // rings of holes flip it back: even-odd
        }
        return best;
    };
}

/** The countries of a year in the order they were first reached: [{ code, count, i }], i = index of that first activity. Virtual rides are not travel. */
export function countriesOf(activities, find) {
    const seen = new Map();
    activities.forEach((a, i) => {
        if (!a.polyline || /^Virtual/.test(a.sport)) return;
        const p = decodePolyline(a.polyline.slice(0, 40)), code = p.length > 1 ? find(p[0], p[1]) : null;
        if (!code) return;
        const c = seen.get(code); if (c) c.count++; else seen.set(code, { code, count: 1, i });
    });
    return [...seen.values()];
}
