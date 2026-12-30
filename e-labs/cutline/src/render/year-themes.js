/* Cutline: colour themes of the year reel. Pure data and two small helpers.

   stops  background, top to bottom: [position, r, g, b]
   glow   light added behind the circle (r, g, b)
   ink    text and finished lines; hot: lines being drawn, the pulse, accents
   core   the light middle of the moving dot
   lift   how much stronger finished lines must be on this background
   sport  colours when runs and rides are told apart: runs orange, rides near-black
          (white on a dark page), walks a quiet grey between them. Lightness alone
          tells runs from rides, so it holds for colour-blind readers too. */

export const THEMES = {
    apricot: { label: 'Apricot', stops: [[0, 255, 252, 246], [0.45, 255, 243, 228], [1, 255, 214, 176]], glow: [0, 3, 6], ink: [20, 17, 14], hot: [252, 100, 18], core: [255, 248, 236], lift: 1, sport: { run: [252, 100, 18], ride: [24, 22, 22], walk: [168, 146, 126], more: [138, 52, 140] } },
    paper: { label: 'Paper', stops: [[0, 255, 255, 255], [0.5, 250, 249, 247], [1, 232, 229, 224]], glow: [2, 2, 2], ink: [20, 18, 16], hot: [252, 100, 18], core: [255, 255, 255], lift: 1, sport: { run: [252, 100, 18], ride: [22, 22, 24], walk: [160, 156, 150], more: [138, 52, 140] } },
    sky: { label: 'Sky', stops: [[0, 248, 252, 255], [0.45, 226, 240, 252], [1, 164, 203, 236]], glow: [6, 4, 0], ink: [12, 24, 40], hot: [244, 84, 8], core: [255, 250, 244], lift: 1, sport: { run: [244, 84, 8], ride: [14, 24, 38], walk: [126, 150, 176], more: [126, 42, 140] } },
    blaze: { label: 'Blaze', stops: [[0, 255, 138, 62], [0.45, 252, 110, 28], [1, 230, 74, 4]], glow: [0, 14, 14], ink: [26, 12, 4], hot: [255, 246, 230], core: [214, 62, 0], lift: 1.25, sport: { run: [255, 246, 230], ride: [28, 12, 6], walk: [255, 190, 120], more: [86, 0, 70] } },
    black: { label: 'Black', dark: true, stops: [[0, 9, 9, 10], [0.5, 14, 14, 15], [1, 22, 22, 24]], glow: [10, 9, 8], ink: [246, 245, 243], hot: [255, 104, 22], core: [255, 252, 246], lift: 1.15, sport: { run: [255, 110, 28], ride: [250, 250, 250], walk: [136, 136, 140], more: [226, 130, 236] } },
    night: { label: 'Night', dark: true, stops: [[0, 14, 12, 12], [0.5, 22, 17, 15], [1, 58, 28, 12]], glow: [20, 10, 5], ink: [255, 243, 228], hot: [255, 108, 26], core: [255, 250, 240], lift: 1.15, sport: { run: [255, 116, 36], ride: [255, 250, 242], walk: [150, 138, 126], more: [226, 130, 236] } },
    dusk: { label: 'Dusk', dark: true, stops: [[0, 18, 16, 44], [0.55, 58, 28, 74], [1, 158, 60, 50]], glow: [18, 6, 16], ink: [255, 240, 230], hot: [255, 138, 56], core: [255, 250, 240], lift: 1.15, sport: { run: [255, 142, 62], ride: [255, 246, 240], walk: [170, 146, 176], more: [255, 128, 186] } },
    tide: { label: 'Tide', dark: true, stops: [[0, 4, 20, 30], [0.5, 6, 36, 48], [1, 12, 78, 88]], glow: [0, 14, 16], ink: [232, 247, 246], hot: [255, 122, 40], core: [255, 250, 240], lift: 1.15, sport: { run: [255, 130, 52], ride: [240, 252, 252], walk: [110, 160, 166], more: [240, 160, 220] } }
};
export const DEFAULT_THEME = 'apricot';
export const themeOf = (key) => THEMES[key] || THEMES[DEFAULT_THEME];

export const css = (c) => (a) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
export const blend = (a, b, p) => a.map((v, i) => v + (b[i] - v) * p);
/** A swatch for the picker. */
export const swatch = (T) => `radial-gradient(circle at 50% 42%, ${css(T.hot)(1)} 0 26%, transparent 28%), linear-gradient(${T.stops.map(([p, ...c]) => `${css(c)(1)} ${p * 100}%`).join(', ')})`;
