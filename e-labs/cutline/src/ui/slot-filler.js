/* Cutline — Slot filler. After a beat layout, put footage from the
   library into its slots one at a time: pick a slot (its length is
   shown), pick a clip, choose the part to use in the segment picker, and
   the next empty slot comes up. Photos go straight in. */

import { h, icon, btn, clear, toast, modal, pickFiles } from './dom.js';
import { mainTrack, clipById } from '../engine/project.js';
import { replaceSlot, fillSlots, emptySlots, segmentSpeed } from '../engine/beatplan.js';
import { shortDuration } from '../engine/util.js';
import { segmentPicker } from './segment-picker.js';

const slotsOf = (p) => { const main = mainTrack(p); return p.clips.filter((c) => c.trackId === main.id && c.slot).sort((a, b) => a.start - b.start); };
const visual = (app) => Object.values(app.p.media).filter((m) => (m.kind === 'video' || m.kind === 'image') && !m.missing).sort((a, b) => (b.favorite - a.favorite) || b.created - a.created);

/** Where a source was last read up to, so the next slot starts after it. */
function cursorFor(p, mediaId) {
    let t = 0;
    for (const c of slotsOf(p)) if (c.mediaId === mediaId && c.out > t) t = c.out;
    return t;
}

/**
 * Fill one slot from a media record: the segment picker for a video, at
 * once for a photo. Resolves true when the slot was filled.
 */
export async function fillSlotFrom(app, slotId, m, { start } = {}) {
    const s = clipById(app.p, slotId);
    if (!s || !s.slot) return false;
    const dur = s.slot.duration || s.duration;
    let src = { mediaId: m.id };
    if (m.kind === 'video') {
        const from = start ?? (s.mediaId === m.id ? s.in : cursorFor(app.p, m.id));
        const seg = await segmentPicker(app, m, {
            target: dur, start: from >= (m.duration || 0) - 0.05 ? 0 : from,
            title: `Slot ${s.slot.index + 1} · ${dur.toFixed(2)} s · ${m.name}`,
            okLabel: `Put in slot ${s.slot.index + 1}`
        });
        if (!seg) return false;
        src = { mediaId: m.id, in: seg.in, out: seg.out, exact: true };
    }
    app.commit(`Fill slot ${s.slot.index + 1}`, (q) => { q.media[m.id] = q.media[m.id] || m; replaceSlot(q, slotId, src, { fitFor: (mm) => app.fitFor(mm) }); });
    return true;
}

/** Re-pick the segment of a slot that already holds a video. */
export async function retrimSlot(app, slotId) {
    const s = clipById(app.p, slotId);
    const m = s && app.p.media[s.mediaId];
    if (!m || m.kind !== 'video') return false;
    const dur = s.slot.duration || s.duration;
    const seg = await segmentPicker(app, m, { target: dur, start: s.in, len: s.out - s.in, title: `Slot ${s.slot.index + 1} · ${dur.toFixed(2)} s · ${m.name}`, okLabel: 'Use this part' });
    if (!seg) return false;
    app.commit(`Slot ${s.slot.index + 1}: new part`, (q) => replaceSlot(q, slotId, { mediaId: m.id, in: seg.in, out: seg.out, exact: true }, { fitFor: (mm) => app.fitFor(mm) }));
    return true;
}

export function slotFillerDialog(app, focusId = null) {
    if (!slotsOf(app.p).length) { toast('No beat slots on the main track. Build a beat layout first (Audio → My songs).', 'info', 4000); return; }
    let active = focusId && clipById(app.p, focusId)?.slot ? focusId : (emptySlots(app.p)[0] || slotsOf(app.p)[0]).id;
    let busy = false;
    const strip = h('div.cl-sf__slots', { role: 'radiogroup', 'aria-label': 'Slots' });
    const head = h('div.cl-sf__head');
    const grid = h('div.cl-sf__lib', { role: 'list' });
    const body = h('div.cl-sf', null, strip, head, grid);

    const thumbCanvas = (m, t, w, hgt) => {
        const bmp = (m.kind === 'video' ? app.lib.stripAt(m.id, t) || app.lib.thumb(m.id) : app.lib.images.get(m.id)) || null;
        const cv = h('canvas', { width: w, height: hgt });
        if (bmp) { const c = cv.getContext('2d'); const s = Math.max(w / bmp.width, hgt / bmp.height); c.drawImage(bmp, (w - bmp.width * s) / 2, (hgt - bmp.height * s) / 2, bmp.width * s, bmp.height * s); }
        return cv;
    };

    async function pick(m) {
        if (busy) return;
        busy = true;
        try {
            const ok = await fillSlotFrom(app, active, m);
            if (ok) {
                // the clip was replaced: find it again by position, then move on
                const list = slotsOf(app.p);
                const k = list.findIndex((c) => c.slot && c.slot.index === activeIndex());
                const next = emptySlots(app.p)[0];
                active = (next || list[Math.min(list.length - 1, k + 1)] || list[0]).id;
                if (!next) toast('Every slot is filled. Play it back, or right-click a slot to change its part.', 'success', 4000);
            }
        } finally { busy = false; render(); }
    }
    let lastIndex = 0;
    const activeIndex = () => { const c = clipById(app.p, active); if (c && c.slot) lastIndex = c.slot.index; return lastIndex; };

    let closed = false, dlg = null;
    function render() {
        if (closed) return;
        const list = slotsOf(app.p);
        if (!list.length) { dlg && dlg.close(); return; }     // undone back to before the layout
        if (!clipById(app.p, active)) active = (list.find((c) => c.slot.index === lastIndex) || list[0]).id;
        const cur = clipById(app.p, active);
        activeIndex();
        const dur = cur.slot.duration || cur.duration;
        clear(strip).append(...list.map((c) => {
            const m = c.mediaId && app.p.media[c.mediaId];
            const on = c.id === active;
            return h('button.cl-sf__slot', {
                type: 'button', role: 'radio', 'aria-checked': on ? 'true' : 'false', class: m ? 'is-filled' : '',
                style: { flexGrow: String(c.duration) },
                title: `Slot ${c.slot.index + 1}: ${c.duration.toFixed(2)} s${m ? ` · ${m.name}` : ' · empty'}`,
                onclick: () => { active = c.id; render(); }
            }, m ? thumbCanvas(m, c.in, 48, 64) : null, h('span.cl-sf__n', null, String(c.slot.index + 1)), h('span.cl-sf__d', null, c.duration.toFixed(2)));
        }));
        const filled = list.filter((c) => c.mediaId).length;
        const cm = cur.mediaId && app.p.media[cur.mediaId];
        clear(head).append(
            h('div.cl-sf__now', null,
                h('strong', null, `Slot ${cur.slot.index + 1}`), ` · ${dur.toFixed(2)} s · ${cur.slot.beats} beat${cur.slot.beats === 1 ? '' : 's'}`,
                cm ? h('span.cl-sf__has', null, ` · ${cm.name}${cur.speed && Math.abs(cur.speed.value - 1) > 1e-3 ? ` at ${cur.speed.value.toFixed(2)}x` : ''}`) : h('span.cl-sf__has', null, ' · empty'),
                h('span.cl-sf__count', null, `${filled}/${list.length} filled`)),
            h('div.cl-row', null,
                cm && cm.kind === 'video' ? btn('Change the part', async () => { if (busy) return; busy = true; try { await retrimSlot(app, active); } finally { busy = false; render(); } }, { icon: 'cut', title: 'Pick a different part of this clip for the slot' }) : null,
                btn('Import…', async () => {
                    const fs = await pickFiles({ accept: 'video/*,image/*' });
                    if (!fs.length) return;
                    await app.importFiles(fs, { place: false });
                    render();
                }, { icon: 'file-import', title: 'Add clips or photos to the library' }),
                emptySlots(app.p).length && visual(app).length ? btn('Auto-fill the empty ones', () => {
                    const srcs = visual(app).map((m) => ({ mediaId: m.id }));
                    let n = 0;
                    app.commit('Fill empty slots', (q) => { n = fillSlots(q, srcs, { fitFor: (mm) => app.fitFor(mm), onlyEmpty: true }).length; });
                    toast(`${n} empty slot(s) filled in library order, each cut from the start of its clip. Change any part from here or by right-clicking it.`, 'info', 5000);
                    render();
                }, { icon: 'magic', title: 'Fill every empty slot from the library in order, without picking parts' }) : null));
        const lib = visual(app);
        clear(grid).append(...lib.map((m) => {
            const isV = m.kind === 'video';
            const sp = isV ? segmentSpeed(Math.min(m.duration || 0, dur), dur) : 1;
            const short = isV && (m.duration || 0) < dur - 1e-3;
            const uses = list.filter((c) => c.mediaId === m.id).length;
            return h('button.cl-sf__media', { type: 'button', role: 'listitem', title: `${m.name}${isV ? ` · ${shortDuration(m.duration)}` : ''}\n${isV ? 'Choose the part to use' : 'Put this photo in the slot'}`, onclick: () => pick(m) },
                thumbCanvas(m, 0, 120, 160),
                h('span.cl-sf__mname', null, m.name),
                h('span.cl-sf__mmeta', null,
                    isV ? shortDuration(m.duration) : h('span', null, icon('image'), ' photo'),
                    short ? h('span.cl-sf__short', { title: `Shorter than the slot: plays at ${sp.toFixed(2)}x` }, `${sp.toFixed(2)}x`) : null,
                    uses ? h('span.cl-sf__used', { title: `In ${uses} slot(s)` }, `×${uses}`) : null));
        }));
        if (!lib.length) grid.append(h('div.cl-empty', null, icon('photo-video', 'fa-2x'), h('p', null, 'No clips or photos in this project yet. Import some.')));
    }

    // filmstrips for thumbnails
    for (const m of visual(app)) if (m.kind === 'video') app.lib.filmstrip(m);
    const offStrip = app.on('strips', () => { clearTimeout(offStrip.t); offStrip.t = setTimeout(() => { if (!busy) render(); }, 200); });
    const offUndo = app.on('change', () => { if (!busy) { clearTimeout(offUndo.t); offUndo.t = setTimeout(render, 30); } });
    dlg = modal('Fill the beat slots', body, {
        wide: true,
        onClose: () => { closed = true; offStrip(); offUndo(); },
        actions: [{ label: 'Done', primary: true, onClick: () => {} }]
    });
    dlg.el.classList.add('cl-modal--slots');
    render();
}
