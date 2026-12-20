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
    typewriter: { label: 'Typewriter', text: { font: 'Courier Prime', weight: 400, color: '#f8fafc', bg: { color: '#0f172a', opacity: 0.75, pad: 14, radius: 6, mode: 'block' } } },
    handwritten: { label: 'Handwritten', text: { font: 'Caveat', weight: 700, color: '#ffffff', shadow: { color: '#000000', blur: 8, x: 0, y: 2, opacity: 0.5 } } },
    news: { label: 'Lower third', text: { font: 'Inter', weight: 700, color: '#ffffff', bg: { color: '#0d9488', opacity: 1, pad: 16, radius: 4, mode: 'block' }, align: 'left' } },
    serif: { label: 'Editorial serif', text: { font: 'Playfair Display', weight: 700, color: '#ffffff', italic: true, shadow: { color: '#000000', blur: 18, x: 0, y: 6, opacity: 0.5 } } }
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

/* Fonts offered in the picker. Web fonts load from Google Fonts on first
   use (Open Font License); the rest are system stacks. */
export const FONTS = [
    { name: 'Inter', web: 'Inter:wght@400;600;700;800;900' },
    { name: 'Anton', web: 'Anton' },
    { name: 'Archivo Black', web: 'Archivo+Black' },
    { name: 'Bebas Neue', web: 'Bebas+Neue' },
    { name: 'Montserrat', web: 'Montserrat:wght@400;700;900' },
    { name: 'Poppins', web: 'Poppins:wght@400;600;800' },
    { name: 'Playfair Display', web: 'Playfair+Display:ital,wght@0,700;1,700' },
    { name: 'Caveat', web: 'Caveat:wght@700' },
    { name: 'Permanent Marker', web: 'Permanent+Marker' },
    { name: 'Courier Prime', web: 'Courier+Prime:wght@400;700' },
    { name: 'Space Grotesk', web: 'Space+Grotesk:wght@500;700' },
    { name: 'Georgia', system: 'Georgia, serif' },
    { name: 'System UI', system: 'system-ui, sans-serif' }
];

export const STICKER_EMOJI = ['✨', '🔥', '❤️', '😂', '😮', '👀', '💯', '👉', '👇', '⭐', '🎉', '💡', '✅', '❌', '⚡', '🚀', '📌', '🎯', '💪', '🙌', '👏', '🤯', '😎', '🥳', '😍', '🤔', '😭', '🙏', '☀️', '🌙', '🌈', '🍕', '☕', '🎵', '🎬', '📷', '📈', '💰', '🏆', '⏰', '📍', '🔔', '💬', '❓', '❗', '➡️', '⬆️', '🔄', '🆕', '🎁'];

export const SHAPES = { arrow: 'Arrow', circle: 'Circle', rect: 'Box', highlight: 'Highlight', line: 'Line', star: 'Star', heart: 'Heart', bubble: 'Speech bubble', check: 'Check' };
