/* Cutline: colour themes of the year reel. Pure data and two small helpers.

   stops  background, top to bottom: [position, r, g, b]
   glow   light added behind the circle (r, g, b)
   ink    text and finished lines; hot: lines being drawn, the pulse, accents
   core   the light middle of the moving dot
   lift   how much stronger finished lines must be on this background
   sport  colours when runs and rides are told apart. Each set was picked to stay
          apart for colour-blind readers too (warm, blue, and neutral or light). */

export const THEMES = {
    apricot: { label: 'Apricot', stops: [[0, 255, 252, 246], [0.45, 255, 243, 228], [1, 255, 214, 176]], glow: [0, 3, 6], ink: [20, 17, 14], hot: [252, 100, 18], core: [255, 248, 236], lift: 1, sport: { run: [252, 100, 18], ride: [0, 104, 190], walk: [120, 98, 82], more: [138, 52, 140] } },
    paper: { label: 'Paper', stops: [[0, 255, 255, 255], [0.5, 250, 249, 247], [1, 232, 229, 224]], glow: [2, 2, 2], ink: [20, 18, 16], hot: [252, 100, 18], core: [255, 255, 255], lift: 1, sport: { run: [252, 100, 18], ride: [0, 104, 190], walk: [128, 122, 116], more: [138, 52, 140] } },
    sky: { label: 'Sky', stops: [[0, 248, 252, 255], [0.45, 226, 240, 252], [1, 164, 203, 236]], glow: [6, 4, 0], ink: [12, 24, 40], hot: [244, 84, 8], core: [255, 250, 244], lift: 1, sport: { run: [244, 84, 8], ride: [0, 76, 178], walk: [84, 98, 114], more: [126, 42, 140] } },
    blaze: { label: 'Blaze', stops: [[0, 255, 138, 62], [0.45, 252, 110, 28], [1, 230, 74, 4]], glow: [0, 14, 14], ink: [26, 12, 4], hot: [255, 246, 230], core: [214, 62, 0], lift: 1.25, sport: { run: [255, 246, 230], ride: [22, 34, 120], walk: [120, 36, 0], more: [86, 0, 70] } },
    night: { label: 'Night', dark: true, stops: [[0, 14, 12, 12], [0.5, 22, 17, 15], [1, 58, 28, 12]], glow: [20, 10, 5], ink: [255, 243, 228], hot: [255, 108, 26], core: [255, 250, 240], lift: 1.15, sport: { run: [255, 116, 36], ride: [64, 180, 255], walk: [206, 196, 184], more: [226, 130, 236] } },
    dusk: { label: 'Dusk', dark: true, stops: [[0, 18, 16, 44], [0.55, 58, 28, 74], [1, 158, 60, 50]], glow: [18, 6, 16], ink: [255, 240, 230], hot: [255, 138, 56], core: [255, 250, 240], lift: 1.15, sport: { run: [255, 142, 62], ride: [104, 204, 255], walk: [222, 206, 216], more: [255, 128, 186] } },
    tide: { label: 'Tide', dark: true, stops: [[0, 4, 20, 30], [0.5, 6, 36, 48], [1, 12, 78, 88]], glow: [0, 14, 16], ink: [232, 247, 246], hot: [255, 122, 40], core: [255, 250, 240], lift: 1.15, sport: { run: [255, 130, 52], ride: [84, 214, 255], walk: [196, 212, 210], more: [240, 160, 220] } }
};
export const DEFAULT_THEME = 'apricot';
export const themeOf = (key) => THEMES[key] || THEMES[DEFAULT_THEME];

export const css = (c) => (a) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
export const blend = (a, b, p) => a.map((v, i) => v + (b[i] - v) * p);
/** A swatch for the picker. */
export const swatch = (T) => `radial-gradient(circle at 50% 42%, ${css(T.hot)(1)} 0 26%, transparent 28%), linear-gradient(${T.stops.map(([p, ...c]) => `${css(c)(1)} ${p * 100}%`).join(', ')})`;
