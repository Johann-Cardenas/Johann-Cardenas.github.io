/* ============================================================
   Cutline — fonts the user brings (D46). An uploaded TTF/OTF/WOFF/WOFF2
   is registered with the FontFace API under its file name, kept in
   IndexedDB so it is there next time, listed in the picker under
   "Yours", and carried inside a saved project file (fonts/<name>.<ext>)
   so the project opens with it on another computer.

   Picker previews: each catalogue family is shown in its own face from a
   Google Fonts stylesheet limited to the letters of its name, loaded
   under an alias (cl-pv-<name>) so a 6-letter preview face can never
   stand in for the real family when a title is drawn.
   ============================================================ */

import { FONTS, fontDef, googleFontsUrl } from '../engine/catalog.js';
import { store } from './store.js';

const FONT_RE = /\.(ttf|otf|woff2?)$/i;
export const fontNameOf = (fileName) => String(fileName || 'Font').replace(FONT_RE, '').replace(/[^\w\- ]+/g, ' ').trim() || 'Font';

function addToCatalogue(name) {
    if (!FONTS.some((f) => f.name === name)) FONTS.push({ name, cat: 'Yours', w: [400], i: false, user: true });
}

/** Register a font file (Blob/File) under `name` (default: from its file name). Resolves to the family name. */
export async function registerFont(blob, name = fontNameOf(blob.name), { persist = true } = {}) {
    // one face for every weight: the file is drawn as it is, never synthesized bolder
    const face = new FontFace(name, await blob.arrayBuffer(), { weight: '1 1000', style: 'normal' });
    await face.load();
    document.fonts.add(face);
    addToCatalogue(name);
    if (persist) {
        await store.set('font:' + name, blob);
        const list = await store.get('fonts', []);
        if (!list.includes(name)) await store.set('fonts', [...list, name]);
    }
    return name;
}

/** Re-register every uploaded font at startup. */
export async function restoreFonts() {
    const list = await store.get('fonts', []).catch(() => []);
    for (const n of list || []) {
        try { const f = await store.get('font:' + n); if (f) await registerFont(f, n, { persist: false }); } catch { /* a damaged entry is skipped */ }
    }
}

/** The stored file of an uploaded font, or null. */
export async function fontFile(name) {
    if (!fontDef(name) || !fontDef(name).user) return null;
    return (await store.get('font:' + name).catch(() => null)) || null;
}

const previews = new Map();   // name -> 'cl-pv-...' once loaded, or a promise
/** A CSS font-family that shows `name` in its own face in the picker (its own glyphs only). */
export function previewFamily(name, onReady) {
    const def = fontDef(name);
    if (!def) return 'inherit';
    if (def.system) return def.system;
    if (def.user) return `"${name}"`;
    const alias = 'cl-pv-' + name.replace(/\W+/g, '-');
    const st = previews.get(name);
    if (st === true) return `"${alias}", ${def.fallback || 'sans-serif'}`;
    if (!st) {
        const job = fetch(googleFontsUrl(def, name)).then((r) => (r.ok ? r.text() : '')).then((css) => {
            if (!css) return;
            const el = document.createElement('style');
            el.dataset.fontPreview = name;
            el.textContent = css.replace(/font-family:\s*'[^']*'/g, `font-family: '${alias}'`);
            document.head.appendChild(el);
            return document.fonts.load(`400 20px "${alias}"`);
        }).catch(() => {}).then(() => { previews.set(name, true); onReady && onReady(); });
        previews.set(name, job);
    } else if (onReady) st.then(onReady);
    return `${def.fallback || 'sans-serif'}`;
}

/** Project-file support: { path, blob } for each uploaded font the project's titles use. */
export async function projectFontFiles(p, usedFamilies) {
    const out = [];
    for (const fam of new Set(usedFamilies)) {
        const f = await fontFile(fam);
        if (f) out.push({ path: `fonts/${fam}${(String(f.name || '').match(FONT_RE) || ['.ttf'])[0].toLowerCase()}`, blob: f });
    }
    return out;
}
