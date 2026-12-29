/* Cutline: backgrounds for the round picture of the year reel, for when there is
   no photo. Drawn in code in the reel's own colours; each fills the circle of
   radius 1 around 0,0. `text` is the colour of the initials on top (null: none). */

const INK = '#14110E', CREAM = '#FFF8EC', ORANGE = '#FC6412', TAU = Math.PI * 2;

export const FACES = {
    contours: { label: 'Contours', text: CREAM },
    sunrise: { label: 'Sunrise', text: INK },
    ridges: { label: 'Ridges', text: CREAM },
    track: { label: 'Track', text: INK },
    route: { label: 'My longest route', text: null },
    plain: { label: 'Plain', text: CREAM }
};
export const DEFAULT_FACE = 'contours';

/** The route of the longest activity that has one. */
export const longestRoute = (year) => (year ? year.routes : []).reduce((b, x) => (!b || x.a.distance > b.a.distance ? x : b), null);

/** The background really drawn: "My longest route" needs a route. */
export const faceOf = (key, year) => (!FACES[key] || (key === 'route' && !longestRoute(year)) ? DEFAULT_FACE : key);

const fill = (g, c) => { g.fillStyle = c; g.fillRect(-1.05, -1.05, 2.1, 2.1); };

const DRAW = {
    contours(g) {
        fill(g, INK);
        // height lines of one hill: a circle that leans and bends a little more with every step out
        for (let k = 1; k <= 9; k++) {
            const r = k * 0.19, cx = 0.3 - k * 0.035, cy = -0.26 + k * 0.03;
            g.beginPath();
            for (let i = 0; i <= 90; i++) {
                const a = (i / 90) * TAU, q = r * (1 + 0.13 * Math.sin(2 * a + 0.5 + k * 0.12) + 0.07 * Math.sin(3 * a + 1.9 - k * 0.2) + 0.03 * Math.sin(5 * a + k * 0.3));
                g.lineTo(cx + q * Math.cos(a), cy + q * Math.sin(a));
            }
            g.closePath();
            g.lineWidth = k === 5 ? 0.055 : 0.028; g.strokeStyle = k === 5 ? ORANGE : 'rgba(255,248,236,0.34)'; g.stroke();
        }
    },
    sunrise(g) {
        fill(g, '#FFE9CC');
        for (const [r, c] of [[1.72, '#FFD3A3'], [1.36, '#FFB473'], [1.0, '#FF8D42'], [0.64, ORANGE]]) { g.fillStyle = c; g.beginPath(); g.arc(0, 1.02, r, 0, TAU); g.fill(); }
    },
    ridges(g) {
        fill(g, '#FFE3C2');
        g.fillStyle = ORANGE; g.beginPath(); g.arc(0.36, -0.52, 0.2, 0, TAU); g.fill();
        const lines = [['#FFB27A', [-0.28, -0.5, -0.3, -0.44, -0.2, -0.34]], ['#D9500C', [-0.02, -0.2, -0.38, -0.22, -0.3, -0.1]], ['#7A2C08', [-0.1, 0.02, -0.16, 0.0, -0.12, 0.08]], [INK, [0.62, 0.44, 0.5, 0.34, 0.48, 0.4]]];
        for (const [c, ys] of lines) {
            g.fillStyle = c; g.beginPath(); g.moveTo(-1.05, 1.05);
            ys.forEach((y, i) => g.lineTo(-1.05 + (2.1 * i) / (ys.length - 1), y));
            g.lineTo(1.05, 1.05); g.closePath(); g.fill();
        }
    },
    track(g) {
        fill(g, ORANGE);
        g.save(); g.rotate(-0.42);
        // lanes of a running track, straight sides and round ends, the infield left clear for the initials
        for (let k = 0; k < 6; k++) {
            const r = 0.42 + k * 0.15, s = 0.3;
            g.beginPath(); g.arc(s, 0, r, -Math.PI / 2, Math.PI / 2); g.arc(-s, 0, r, Math.PI / 2, Math.PI * 1.5); g.closePath();
            if (!k) { g.fillStyle = '#FFD9B0'; g.fill(); }
            g.lineWidth = 0.032; g.strokeStyle = 'rgba(255,248,236,0.9)'; g.stroke();
        }
        g.restore();
    },
    route(g, year) {
        fill(g, INK);
        const { shape, n } = longestRoute(year).route, q = 0.7;
        g.beginPath();
        for (let i = 0; i < n; i++) g.lineTo(shape[2 * i] * q, shape[2 * i + 1] * q);
        g.lineWidth = 0.075; g.strokeStyle = ORANGE; g.stroke();
    },
    plain(g) { fill(g, INK); }
};

/** Draws a background into the circle at x, y with radius r. Returns the colour for the initials, or null. */
export function drawFace(ctx, key, x, y, r, year) {
    const k = faceOf(key, year);
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
    ctx.translate(x, y); ctx.scale(r, r); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    DRAW[k](ctx, year);
    ctx.restore();
    return FACES[k].text;
}
