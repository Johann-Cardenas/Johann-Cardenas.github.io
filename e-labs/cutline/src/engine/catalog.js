/* ============================================================
   Cutline — catalogues: effects, transitions, looks, blend modes,
   text and caption styles. Pure data: the renderer implements each
   id, and the test suite checks that every id listed here has an
   implementation in the shader source, so the menus cannot offer
   something that silently does nothing.
   ============================================================ */

/* Effects. `pass`: 'uv' (warps where the clip is sampled), 'color'
   (per-pixel, same pass), 'multi' (extra full-frame passes),
   'transform' (folded into the layer's position/scale by the frame plan).
   Params are 0..1 unless a range says otherwise. */
export const EFFECTS = {
    blur: { label: 'Gaussian blur', group: 'Blur', pass: 'multi', params: { amount: { def: 0.35 } } },
    zoomBlur: { label: 'Zoom blur', group: 'Blur', pass: 'multi', params: { amount: { def: 0.4 }, x: { def: 0.5 }, y: { def: 0.5 } } },
    radialBlur: { label: 'Spin blur', group: 'Blur', pass: 'multi', params: { amount: { def: 0.35 }, x: { def: 0.5 }, y: { def: 0.5 } } },
    tiltShift: { label: 'Tilt-shift', group: 'Blur', pass: 'multi', params: { amount: { def: 0.6 }, focus: { def: 0.5 }, width: { def: 0.18 } } },
    regionBlur: { label: 'Privacy blur', group: 'Blur', pass: 'multi', params: { amount: { def: 0.8 }, x: { def: 0.5 }, y: { def: 0.4 }, w: { def: 0.3 }, h: { def: 0.2 }, pixelate: { def: 0 } } },
    glow: { label: 'Glow', group: 'Light', pass: 'multi', params: { amount: { def: 0.5 }, threshold: { def: 0.6 } } },
    sharpen: { label: 'Sharpen', group: 'Detail', pass: 'multi', params: { amount: { def: 0.5 } } },
    denoise: { label: 'Denoise', group: 'Detail', pass: 'multi', params: { amount: { def: 0.5 } } },
    lightLeak: { label: 'Light leak', group: 'Light', pass: 'color', params: { amount: { def: 0.55 }, hue: { def: 0.08 }, speed: { def: 0.3 } } },
    flare: { label: 'Lens flare', group: 'Light', pass: 'color', params: { amount: { def: 0.6 }, x: { def: 0.75 }, y: { def: 0.2 } } },
    sparkles: { label: 'Sparkles', group: 'Particles', pass: 'color', params: { amount: { def: 0.5 }, size: { def: 0.4 } } },
    snow: { label: 'Snow', group: 'Particles', pass: 'color', params: { amount: { def: 0.5 }, speed: { def: 0.4 } } },
    bokeh: { label: 'Bokeh', group: 'Particles', pass: 'color', params: { amount: { def: 0.5 }, hue: { def: 0.1 } } },
    vhs: { label: 'VHS', group: 'Retro', pass: 'uv', params: { amount: { def: 0.6 } } },
    crt: { label: 'CRT scanlines', group: 'Retro', pass: 'color', params: { amount: { def: 0.5 }, density: { def: 0.5 } } },
    filmBurn: { label: 'Film burn', group: 'Retro', pass: 'color', params: { amount: { def: 0.6 }, speed: { def: 0.4 } } },
    scratches: { label: 'Film scratches', group: 'Retro', pass: 'color', params: { amount: { def: 0.5 } } },
    dust: { label: 'Dust', group: 'Retro', pass: 'color', params: { amount: { def: 0.5 } } },
    rgbSplit: { label: 'RGB split', group: 'Glitch', pass: 'uv', params: { amount: { def: 0.3 }, angle: { def: 0 } } },
    glitch: { label: 'Glitch', group: 'Glitch', pass: 'uv', params: { amount: { def: 0.5 }, speed: { def: 0.5 } } },
    pixelate: { label: 'Pixelate', group: 'Glitch', pass: 'uv', params: { amount: { def: 0.4 } } },
    wave: { label: 'Wave', group: 'Distort', pass: 'uv', params: { amount: { def: 0.3 }, freq: { def: 0.4 }, speed: { def: 0.4 } } },
    fisheye: { label: 'Fisheye', group: 'Distort', pass: 'uv', params: { amount: { def: 0.5 } } },
    kaleidoscope: { label: 'Kaleidoscope', group: 'Distort', pass: 'uv', params: { segments: { def: 0.3 }, spin: { def: 0.2 } } },
    mirror: { label: 'Mirror', group: 'Distort', pass: 'uv', params: { mode: { def: 0, options: ['Left to right', 'Right to left', 'Top to bottom', 'Quad'] } } },
    swirl: { label: 'Swirl', group: 'Distort', pass: 'uv', params: { amount: { def: 0.4 }, radius: { def: 0.5 } } },
    shake: { label: 'Camera shake', group: 'Motion', pass: 'transform', params: { amount: { def: 0.4 }, speed: { def: 0.5 } } },
    beatZoom: { label: 'Beat zoom', group: 'Beat', pass: 'transform', params: { amount: { def: 0.5 }, decay: { def: 0.35 } } },
    beatFlash: { label: 'Beat flash', group: 'Beat', pass: 'color', params: { amount: { def: 0.5 }, decay: { def: 0.3 } } },
    beatShake: { label: 'Beat shake', group: 'Beat', pass: 'transform', params: { amount: { def: 0.5 }, decay: { def: 0.3 } } },
    beatColor: { label: 'Beat color pulse', group: 'Beat', pass: 'color', params: { amount: { def: 0.5 }, hue: { def: 0.55 }, decay: { def: 0.35 } } },
    audioGlow: { label: 'Audio-reactive glow', group: 'Beat', pass: 'color', params: { amount: { def: 0.6 }, band: { def: 0, options: ['Level', 'Bass', 'Mid', 'High'] } } },
    posterize: { label: 'Posterize', group: 'Stylize', pass: 'color', params: { levels: { def: 0.3 } } },
    duotone: { label: 'Duotone', group: 'Stylize', pass: 'color', params: { amount: { def: 1 }, hueA: { def: 0.6 }, hueB: { def: 0.08 } } },
    invert: { label: 'Invert', group: 'Stylize', pass: 'color', params: { amount: { def: 1 } } },
    edges: { label: 'Outline sketch', group: 'Stylize', pass: 'color', params: { amount: { def: 0.7 } } },
    halftone: { label: 'Halftone', group: 'Stylize', pass: 'color', params: { amount: { def: 0.7 }, size: { def: 0.3 } } }
};

/** Effects that need more than one pass, in the order they run. */
export const MULTI_PASS = Object.keys(EFFECTS).filter((k) => EFFECTS[k].pass === 'multi');

/* Transitions between consecutive main-track clips. */
export const TRANSITIONS = {
    dissolve: { label: 'Dissolve', group: 'Basic' },
    fadeBlack: { label: 'Dip to black', group: 'Basic' },
    fadeWhite: { label: 'Dip to white', group: 'Basic' },
    slide: { label: 'Slide', group: 'Motion', directional: true },
    push: { label: 'Push', group: 'Motion', directional: true },
    whip: { label: 'Whip pan', group: 'Motion', directional: true },
    zoomIn: { label: 'Zoom in', group: 'Motion' },
    zoomOut: { label: 'Zoom out', group: 'Motion' },
    spin: { label: 'Spin', group: 'Motion' },
    bounce: { label: 'Bounce', group: 'Motion', directional: true },
    swipe: { label: 'Swipe', group: 'Motion', directional: true },
    glitch: { label: 'Glitch', group: 'Stylized' },
    flash: { label: 'Flash', group: 'Stylized' },
    blur: { label: 'Blur', group: 'Stylized' },
    rgbSplit: { label: 'RGB split', group: 'Stylized' },
    filmBurn: { label: 'Film burn', group: 'Stylized' },
    lightLeak: { label: 'Light leak', group: 'Stylized' },
    shake: { label: 'Shake', group: 'Stylized' },
    wipe: { label: 'Linear wipe', group: 'Shape', directional: true },
    circle: { label: 'Circle', group: 'Shape' },
    diamond: { label: 'Diamond', group: 'Shape' },
    heart: { label: 'Heart', group: 'Shape' },
    clock: { label: 'Clock wipe', group: 'Shape' },
    luma: { label: 'Luma fade', group: 'Shape' },
    cube: { label: 'Cube', group: '3D', directional: true },
    flip: { label: 'Flip', group: '3D', directional: true },
    pageTurn: { label: 'Page fold', group: '3D' }
};

export const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'softLight', 'hardLight', 'darken', 'lighten', 'colorDodge', 'colorBurn', 'add', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];

/* Looks: named grades. Applied on top of the clip's own adjustments,
   scaled by intensity. Values use the same units as the colour panel. */
export const LOOKS = {
    clean: { label: 'Clean boost', grade: { contrast: 0.12, vibrance: 0.25, highlights: -0.1, shadows: 0.08 } },
    tealOrange: { label: 'Teal & orange', grade: { contrast: 0.15, saturation: 0.1, temperature: 0.08, wheels: { lift: [-0.02, 0.01, 0.04], gain: [0.05, 0.01, -0.04] } } },
    warmFilm: { label: 'Warm film', grade: { temperature: 0.25, contrast: 0.1, fade: 0.12, grain: 0.25, saturation: -0.05 } },
    coolFilm: { label: 'Cool film', grade: { temperature: -0.22, tint: 0.04, contrast: 0.1, fade: 0.1, grain: 0.2 } },
    mono: { label: 'Mono', grade: { saturation: -1, contrast: 0.2 } },
    noir: { label: 'Noir', grade: { saturation: -1, contrast: 0.45, blacks: -0.15, vignette: 0.45, grain: 0.3 } },
    faded: { label: 'Faded', grade: { fade: 0.3, contrast: -0.15, saturation: -0.2 } },
    vintage: { label: 'Vintage', grade: { temperature: 0.18, tint: 0.06, fade: 0.22, saturation: -0.25, vignette: 0.35, grain: 0.35 } },
    bleach: { label: 'Bleach bypass', grade: { saturation: -0.55, contrast: 0.35, highlights: 0.1 } },
    crossProcess: { label: 'Cross process', grade: { contrast: 0.2, saturation: 0.2, wheels: { lift: [0, 0.03, 0.06], gain: [0.06, 0.04, -0.08] } } },
    summer: { label: 'Summer', grade: { temperature: 0.2, vibrance: 0.35, exposure: 0.08, highlights: -0.15 } },
    winter: { label: 'Winter', grade: { temperature: -0.3, saturation: -0.15, exposure: 0.05, whites: 0.1 } },
    matte: { label: 'Matte', grade: { blacks: 0.12, contrast: -0.1, saturation: -0.1 } },
    vivid: { label: 'Vivid', grade: { vibrance: 0.5, saturation: 0.15, contrast: 0.15 } },
    moody: { label: 'Moody', grade: { exposure: -0.12, contrast: 0.2, saturation: -0.3, vignette: 0.4, temperature: -0.08 } },
    golden: { label: 'Golden hour', grade: { temperature: 0.35, tint: 0.05, highlights: -0.1, vibrance: 0.2, wheels: { gain: [0.05, 0.02, -0.03] } } }
};

/* Text style presets (applied over the text object). */
export const TEXT_PRESETS = {
    classic: { label: 'Classic', text: { font: 'Inter', weight: 800, color: '#ffffff', stroke: { color: '#000000', width: 0 }, shadow: { color: '#000000', blur: 12, x: 0, y: 4, opacity: 0.55 }, bg: { opacity: 0 } } },
    outline: { label: 'Bold outline', text: { font: 'Anton', weight: 400, color: '#ffffff', stroke: { color: '#000000', width: 12 }, uppercase: true } },
    boxed: { label: 'Boxed', text: { font: 'Inter', weight: 700, color: '#0f172a', bg: { color: '#ffffff', opacity: 1, pad: 18, radius: 12, mode: 'line' } } },
    neon: { label: 'Neon', text: { font: 'Inter', weight: 800, color: '#e0fffe', glow: { color: '#22d3d1', size: 28 }, stroke: { width: 0 } } },
    gradient: { label: 'Gradient', text: { font: 'Archivo Black', weight: 400, fill: { type: 'linear', colors: ['#22d3d1', '#6366f1'], angle: 90 }, stroke: { color: '#0f172a', width: 6 } } },
    typewriter: { label: 'Typewriter', text: { font: 'Courier Prime', weight: 400, color: '#f8fafc', bg: { color: '#0f172a', opacity: 0.75, pad: 14, radius: 6, mode: 'block' }, animator: { type: 'typewriter', unit: 'char', stagger: 0.05 } } },
    handwritten: { label: 'Handwritten', text: { font: 'Caveat', weight: 700, color: '#ffffff', shadow: { color: '#000000', blur: 8, x: 0, y: 2, opacity: 0.5 } } },
    news: { label: 'Lower third', text: { font: 'Inter', weight: 700, color: '#ffffff', bg: { color: '#0d9488', opacity: 1, pad: 16, radius: 4, mode: 'block' }, align: 'left' } },
    serif: { label: 'Editorial serif', text: { font: 'Playfair Display', weight: 700, color: '#ffffff', italic: true, shadow: { color: '#000000', blur: 18, x: 0, y: 6, opacity: 0.5 } } },
    // v1.8 (D46-D47): built only from the title features: layered outlines, accented words, pills, paths, animators
    hook: { label: 'Bold hook', sample: 'The *one* trick', text: { font: 'Archivo Black', weight: 400, color: '#ffffff', case: 'upper', stroke: { color: '#000000', width: 10 }, accent: { color: '#facc15', mode: 'color' }, animator: { type: 'pop', unit: 'word', stagger: 0.12, duration: 0.35, ease: 'out' } } },
    sticker: { label: 'Sticker', text: { font: 'Bungee', weight: 400, color: '#ffffff', stroke: { color: '#111827', width: 10 }, strokes: [{ color: '#ffffff', width: 28, position: 'outer', opacity: 1 }], shadow: { color: '#000000', blur: 0, x: 0, y: 10, opacity: 0.35 } } },
    pill: { label: 'Caption pill', text: { font: 'Inter', weight: 700, color: '#0f172a', bg: { color: '#ffffff', opacity: 1, pad: 18, radius: 14, mode: 'line', pill: true } } },
    subtitle: { label: 'Subtitle', text: { font: 'Inter', weight: 600, color: '#ffffff', bg: { color: '#000000', opacity: 0.6, pad: 10, radius: 6, mode: 'line' } } },
    highlight: { label: 'Highlight', sample: 'Watch *this*', text: { font: 'Inter', weight: 800, color: '#ffffff', shadow: { color: '#000000', blur: 14, x: 0, y: 4, opacity: 0.5 }, accent: { color: '#e11d48', mode: 'box' }, animator: { type: 'rise', unit: 'word', stagger: 0.1, duration: 0.4, ease: 'out' } } },
    retro: { label: 'Retro', text: { font: 'Righteous', weight: 400, fill: { type: 'linear', colors: ['#fde047', '#f97316'], angle: 0 }, stroke: { color: '#7c2d12', width: 6 }, shadow: { color: '#7c2d12', blur: 0, x: 8, y: 8, opacity: 1 } } },
    badge: { label: 'Arc badge', text: { font: 'Bebas Neue', weight: 400, color: '#ffffff', letterSpacing: 0.08, stroke: { color: '#000000', width: 6 }, path: { type: 'arc', bend: 0.45 } } },
    wavy: { label: 'Wavy', text: { font: 'Pacifico', weight: 400, color: '#ffffff', glow: { color: '#ec4899', size: 22, opacity: 0.9 }, animator: { type: 'wave', unit: 'char', stagger: 0.08, period: 1.2 } } },
    marker: { label: 'Marker', sample: 'Hand *drawn*', text: { font: 'Permanent Marker', weight: 400, color: '#ffffff', accent: { color: '#22d3d1', mode: 'underline' }, shadow: { color: '#000000', blur: 6, x: 0, y: 3, opacity: 0.6 }, animator: { type: 'fade', unit: 'char', stagger: 0.03, duration: 0.25, ease: 'out' } } }
};

/* Caption looks. Highlight modes: color | box | scale | underline. */
export const CAPTION_PRESETS = {
    'bold-pop': { label: 'Bold pop', style: { font: 'Inter', weight: 900, size: 72, uppercase: true, color: '#ffffff', stroke: { color: '#000000', width: 10 }, highlight: { color: '#facc15', mode: 'color', scale: 1.12 }, anim: 'pop', bg: { opacity: 0 } } },
    'karaoke-box': { label: 'Karaoke box', style: { font: 'Inter', weight: 800, size: 64, uppercase: false, color: '#ffffff', stroke: { color: '#000000', width: 0 }, shadow: { color: '#000000', blur: 10, x: 0, y: 3, opacity: 0.6 }, highlight: { color: '#0d9488', mode: 'box', scale: 1 }, anim: 'none' } },
    'clean-subtitle': { label: 'Clean subtitle', style: { font: 'Inter', weight: 600, size: 52, uppercase: false, color: '#ffffff', stroke: { width: 0 }, bg: { color: '#000000', opacity: 0.6, pad: 12, radius: 8, mode: 'line' }, highlight: { color: '#ffffff', mode: 'none', scale: 1 }, anim: 'none', maxWords: 8, maxChars: 32 } },
    'one-word': { label: 'One word', style: { font: 'Anton', weight: 400, size: 120, uppercase: true, color: '#ffffff', stroke: { color: '#000000', width: 12 }, highlight: { color: '#22d3d1', mode: 'color', scale: 1 }, anim: 'bounce', maxWords: 1 } },
    'underline': { label: 'Underline', style: { font: 'Archivo Black', weight: 400, size: 66, uppercase: false, color: '#ffffff', stroke: { color: '#000000', width: 6 }, highlight: { color: '#22d3d1', mode: 'underline', scale: 1 }, anim: 'none' } },
    'typewriter': { label: 'Typewriter', style: { font: 'Courier Prime', weight: 700, size: 58, uppercase: false, color: '#ffffff', stroke: { width: 0 }, bg: { color: '#0f172a', opacity: 0.8, pad: 12, radius: 4, mode: 'block' }, highlight: { mode: 'none' }, anim: 'typewriter' } },
    'glow': { label: 'Soft glow', style: { font: 'Inter', weight: 800, size: 68, uppercase: false, color: '#ffffff', glow: { color: '#6366f1', size: 26 }, stroke: { width: 0 }, highlight: { color: '#a5b4fc', mode: 'scale', scale: 1.18 }, anim: 'pop' } }
};

/* Fonts offered in the picker (D46). Web fonts are Google Fonts (SIL Open
   Font License), loaded on first use with exactly the weights listed, so a
   weight the picker offers is a weight the export can draw. `cat` groups the
   picker; `w` the weights; `i` an italic exists. System stacks need no
   download. Fonts a user uploads are added at run time with cat 'Yours'. */
const F = (name, cat, w = [400], i = false, fallback = 'sans-serif') => ({ name, cat, w, i, fallback });
export const FONT_CATS = ['Sans', 'Display', 'Serif', 'Script', 'Mono', 'System', 'Yours'];
export const FONTS = [
    F('Inter', 'Sans', [400, 600, 700, 800, 900], true),
    F('Montserrat', 'Sans', [400, 600, 700, 800, 900], true),
    F('Poppins', 'Sans', [400, 600, 700, 800, 900], true),
    F('DM Sans', 'Sans', [400, 500, 700], true),
    F('Manrope', 'Sans', [400, 600, 800]),
    F('Outfit', 'Sans', [400, 600, 800, 900]),
    F('Rubik', 'Sans', [400, 600, 800, 900], true),
    F('Space Grotesk', 'Sans', [500, 700]),
    F('Barlow Condensed', 'Sans', [500, 700, 900], true),
    F('Anton', 'Display'),
    F('Archivo Black', 'Display'),
    F('Bebas Neue', 'Display'),
    F('Oswald', 'Display', [500, 700]),
    F('Bangers', 'Display'),
    F('Bungee', 'Display'),
    F('Righteous', 'Display'),
    F('Rubik Mono One', 'Display'),
    F('Monoton', 'Display'),
    F('Playfair Display', 'Serif', [400, 700, 900], true, 'serif'),
    F('DM Serif Display', 'Serif', [400], true, 'serif'),
    F('Abril Fatface', 'Serif', [400], false, 'serif'),
    F('Lora', 'Serif', [400, 700], true, 'serif'),
    F('Cormorant Garamond', 'Serif', [500, 700], true, 'serif'),
    F('Merriweather', 'Serif', [400, 700, 900], true, 'serif'),
    F('Caveat', 'Script', [400, 700], false, 'cursive'),
    F('Permanent Marker', 'Script', [400], false, 'cursive'),
    F('Pacifico', 'Script', [400], false, 'cursive'),
    F('Dancing Script', 'Script', [400, 700], false, 'cursive'),
    F('Satisfy', 'Script', [400], false, 'cursive'),
    F('Shadows Into Light', 'Script', [400], false, 'cursive'),
    F('Courier Prime', 'Mono', [400, 700], true, 'monospace'),
    F('JetBrains Mono', 'Mono', [400, 700, 800], true, 'monospace'),
    F('Space Mono', 'Mono', [400, 700], true, 'monospace'),
    { name: 'System UI', cat: 'System', w: [400, 600, 700, 800, 900], i: true, system: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
    { name: 'Georgia', cat: 'System', w: [400, 700], i: true, system: 'Georgia, serif' },
    { name: 'Impact', cat: 'System', w: [400], i: false, system: 'Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif' }
];

/** The font's catalogue entry (uploaded fonts included once registered). */
export const fontDef = (name) => FONTS.find((f) => f.name === name) || null;

/** Google Fonts CSS2 URL for a family with every listed weight (and italics). `text` limits the download to those
    characters: the picker previews each family in its own face with only its name's glyphs. */
export function googleFontsUrl(def, text = '') {
    const fam = def.name.replace(/ /g, '+');
    const w = def.w || [400];
    let axis = '';
    if (def.i) axis = ':ital,wght@' + [...w.map((x) => `0,${x}`), ...w.map((x) => `1,${x}`)].join(';');
    else if (w.length > 1 || w[0] !== 400) axis = ':wght@' + w.join(';');
    return `https://fonts.googleapis.com/css2?family=${fam}${axis}&display=block${text ? '&text=' + encodeURIComponent(text) : ''}`;
}

/** The nearest weight the family has (CSS would synthesize or substitute; Cutline asks for a real one). */
export function nearestWeight(def, weight) {
    const w = (def && def.w) || [400];
    return w.reduce((b, x) => (Math.abs(x - weight) < Math.abs(b - weight) ? x : b), w[0]);
}

export const STICKER_EMOJI = ['✨', '🔥', '❤️', '😂', '😮', '👀', '💯', '👉', '👇', '⭐', '🎉', '💡', '✅', '❌', '⚡', '🚀', '📌', '🎯', '💪', '🙌', '👏', '🤯', '😎', '🥳', '😍', '🤔', '😭', '🙏', '☀️', '🌙', '🌈', '🍕', '☕', '🎵', '🎬', '📷', '📈', '💰', '🏆', '⏰', '📍', '🔔', '💬', '❓', '❗', '➡️', '⬆️', '🔄', '🆕', '🎁'];

export const SHAPES = { rect: 'Box', circle: 'Ellipse', polygon: 'Polygon', star: 'Star', arrow: 'Arrow', line: 'Line', bubble: 'Speech bubble', highlight: 'Highlight', heart: 'Heart', check: 'Check' };
