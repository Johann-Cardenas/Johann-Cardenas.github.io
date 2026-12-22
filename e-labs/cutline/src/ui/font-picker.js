/* ============================================================
   Cutline — font picker (D46). A field that shows the current family in
   its own face; it opens a searchable list grouped by category, every
   name drawn in its own face, with an "Upload font" row. Also: title
   previews, small canvases drawn by the real text raster, for style and
   template tiles (what a tile shows is what the clip will draw).
   ============================================================ */

import { h, icon, pickFiles, toast } from './dom.js';
import { FONTS, FONT_CATS, fontDef } from '../engine/catalog.js';
import { previewFamily, registerFont } from '../media/fonts.js';
import { rasterText, ensureFont, onFontsChanged } from '../render/raster.js';
import { defaultText } from '../engine/project.js';

let open = null;
function close() {
    if (!open) return;
    open.el.remove();
    document.removeEventListener('pointerdown', open.outside, true);
    open = null;
}

/** A button showing `value` in its face; onPick(family) when the user chooses one (or uploads one). */
export function fontPicker(value, onPick) {
    const face = h('span.cl-fontpick__name', null, value);
    const b = h('button.cl-fontpick', { type: 'button', 'aria-haspopup': 'listbox', title: 'Font' }, face, icon('chevron-down'));
    const paint = () => { face.style.fontFamily = previewFamily(value, paint); };
    paint();
    b.addEventListener('click', () => (open && open.anchor === b ? close() : openList(b, value, onPick)));
    return b;
}

function openList(anchor, value, onPick) {
    close();
    let cat = fontDef(value)?.cat || 'Sans';
    const q = h('input.cl-input.cl-fontpick__search', { type: 'search', placeholder: 'Search fonts', 'aria-label': 'Search fonts' });
    const cats = h('div.cl-fontpick__cats', { role: 'tablist' });
    const list = h('div.cl-fontpick__list', { role: 'listbox', 'aria-label': 'Fonts' });
    const upload = h('button.cl-fontpick__upload', { type: 'button' }, icon('upload'), ' Upload font (TTF, OTF, WOFF)');
    const el = h('div.cl-fontpick__pop', { role: 'dialog', 'aria-label': 'Choose a font' }, q, cats, list, upload);
    const pick = (name) => { close(); ensureFont(name); onPick(name); };
    const renderCats = () => {
        cats.replaceChildren(...FONT_CATS.filter((c) => FONTS.some((f) => f.cat === c)).map((c) => h('button.cl-chip', { type: 'button', role: 'tab', 'aria-selected': !q.value && c === cat ? 'true' : 'false', onclick: () => { cat = c; q.value = ''; render(); } }, c)));
    };
    const render = () => {
        renderCats();
        const term = q.value.trim().toLowerCase();
        const rows = FONTS.filter((f) => (term ? f.name.toLowerCase().includes(term) : f.cat === cat));
        list.replaceChildren(...rows.map((f) => {
            const name = h('span.cl-fontpick__rowname', null, f.name);
            const row = h('button.cl-fontpick__row', { type: 'button', role: 'option', 'aria-selected': f.name === value ? 'true' : 'false', onclick: () => pick(f.name) },
                name, f.user ? h('span.cl-fontpick__meta', null, 'yours') : null);
            const paint = () => { name.style.fontFamily = previewFamily(f.name, paint); };
            paint();
            return row;
        }));
        if (!rows.length) list.append(h('p.cl-note', null, 'No font by that name.'));
    };
    q.addEventListener('input', render);
    el.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); close(); anchor.focus(); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const rows = [...list.querySelectorAll('.cl-fontpick__row')];
            if (!rows.length) return;
            e.preventDefault();
            const i = rows.indexOf(document.activeElement);
            rows[e.key === 'ArrowDown' ? Math.min(rows.length - 1, i + 1) : Math.max(0, i - 1)].focus();
        }
    });
    upload.addEventListener('click', async () => {
        const [f] = await pickFiles({ accept: '.ttf,.otf,.woff,.woff2,font/*', multiple: false });
        if (!f) return;
        try { const name = await registerFont(f); toast(`Font "${name}" added.`, 'success'); pick(name); }
        catch { toast('That font file could not be read.', 'error'); }
    });
    (document.querySelector('.Cutline') || document.body).appendChild(el);
    const r = anchor.getBoundingClientRect();
    const w = Math.min(320, innerWidth - 16);
    el.style.width = w + 'px';
    el.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
    const below = innerHeight - r.bottom;
    if (below > 300 || below > r.top) { el.style.top = r.bottom + 4 + 'px'; el.style.maxHeight = Math.max(220, below - 12) + 'px'; }
    else { el.style.bottom = innerHeight - r.top + 4 + 'px'; el.style.maxHeight = Math.max(220, r.top - 12) + 'px'; }
    const outside = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) close(); };
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    open = { el, anchor, outside };
    render();
    (list.querySelector('[aria-selected="true"]') || q).focus();
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}

/* ---------------- title previews ---------------- */

/**
 * A canvas showing `text` styled as `style` (a partial text style over the defaults), drawn by the export's own
 * text raster at a small size. Redrawn when its fonts arrive. opts: { w, h, content, anim }
 */
export function titlePreview(style, { w = 168, h = 92, content, anim = null, bg = null } = {}) {
    const cv = document.createElement('canvas');
    const dpr = Math.max(2, Math.min(3, window.devicePixelRatio || 1));
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.className = 'cl-titleprev';
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    const st = { ...defaultText(), ...style };
    let cur = anim;
    const draw = () => {
        if (!cv.isConnected && cv.dataset.drawn) { off(); return; }
        const ctx = cv.getContext('2d');
        ctx.clearRect(0, 0, cv.width, cv.height);
        if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, cv.width, cv.height); }
        // measure at design scale, then draw again at the scale that fits: the raster's own pixels, never shrunk
        const spec = { type: 'text', style: st, content: content ?? st.content, anim: cur };
        const r1 = rasterText(spec, 1080, 1080);
        const k = Math.min((cv.width * 0.88) / r1.w, (cv.height * 0.8) / r1.h, 1);
        const r = rasterText(spec, 1080 * k, 1080 * k);
        ctx.drawImage(r.canvas, Math.round((cv.width - r.w) / 2), Math.round((cv.height - r.h) / 2));
        cv.dataset.drawn = '1';
    };
    const off = onFontsChanged(draw);
    draw();
    /** Redraw at another animator moment (Motion tab hover previews). */
    cv.setAnim = (a) => { cur = a; draw(); };
    return cv;
}
