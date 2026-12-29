/* ============================================================
   Cutline — command palette (Ctrl+K). Fuzzy search over every
   command, plus a small rule-based parser for plain instructions
   ("speed 2x", "zoom on beats", "make it 1:1", "captions bold",
   "remove pauses", "add text Hello"). It is pattern matching over a
   fixed vocabulary, not a language model, and says so.
   ============================================================ */

import { h, icon, clear } from './dom.js';
import { ASPECTS, clipById, createClip } from '../engine/project.js';
import { EFFECTS, TRANSITIONS, LOOKS, CAPTION_PRESETS } from '../engine/catalog.js';
import { SPEED_PRESETS, applyPresetOnBeat } from '../engine/time.js';
import { retimeSnapped, relayout, mainClips, setTransitionAll, placeClip } from '../engine/timeline.js';
import { applyCaptionPreset } from '../engine/templates.js';
import { uid } from '../engine/util.js';

export function commands(app) {
    const sel = () => (app.selected().length ? app.selected() : mainClips(app.p));
    const C = [
        ['Export…', 'download', () => app.emit('export')],
        ['Projects…', 'folder-open', () => app.emit('projects')],
        ['Version history…', 'history', () => app.emit('versions')],
        ['Year in sport reel…', 'running', () => app.emit('year-reel')],
        ['Import media…', 'file-import', () => app.emit('import')],
        ['Record with camera…', 'video', () => app.emit('capture')],
        ['Record voiceover…', 'microphone', () => app.emit('voiceover')],
        ['Text to speech…', 'comment-dots', () => app.emit('tts')],
        ['Undo', 'undo', () => app.undo()], ['Redo', 'redo', () => app.redo()],
        ['Split at playhead', 'cut', () => app.emit('split')],
        ['Add text', 'font', () => app.emit('add-text')],
        ['Add marker', 'map-marker-alt', () => app.emit('marker')],
        ['Auto captions…', 'closed-captioning', () => app.emit('panel', { tab: 'captions' })],
        ['Remove pauses', 'compress', () => app.emit('tool-run', 'silence')],
        ['Remove filler words', 'filter', () => app.emit('tool-run', 'fillers')],
        ['Check the hook', 'clipboard-check', () => app.emit('tool-run', 'hook')],
        ['Measure loudness', 'tachometer-alt', () => app.emit('loudness')],
        ['Keyboard shortcuts', 'keyboard', () => app.emit('shortcuts')],
        ['Toggle safe zones (TikTok)', 'mobile-alt', () => { app.p.safeZone = app.p.safeZone === 'tiktok' ? 'none' : 'tiktok'; app.requestRender(); app.emit('change'); }],
        ['Toggle magnetic main track', 'magnet', () => app.commit('Magnetic', (q) => { q.magnetic = !q.magnetic; relayout(q); })],
        ...Object.keys(ASPECTS).map((a) => [`Canvas ${a}`, 'crop', () => app.commit('Aspect ratio', (q) => { const [w, hh] = ASPECTS[a]; q.canvas.aspect = a; q.canvas.width = w; q.canvas.height = hh; }, { remix: false })]),
        ...Object.entries(LOOKS).map(([k, L]) => [`Filter: ${L.label}`, 'palette', () => app.commit(`Filter: ${L.label}`, (q) => { for (const c of sel()) { const x = clipById(q, c.id); if (x.grade) x.grade.look = { id: k, intensity: 1 }; } })]),
        ...Object.entries(EFFECTS).map(([k, E]) => [`Effect: ${E.label}`, 'magic', () => addFx(app, sel(), k)]),
        ...Object.entries(TRANSITIONS).map(([k, T]) => [`Transition on all cuts: ${T.label}`, 'exchange-alt', () => app.commit('Transitions', (q) => setTransitionAll(q, { type: k, duration: 0.5 }))]),
        ...Object.entries(SPEED_PRESETS).map(([k, P]) => [`Speed ramp: ${P.label}`, 'tachometer-alt', () => app.commit(`Speed ramp ${P.label}`, (q) => { for (const c of sel()) { const x = clipById(q, c.id); if (x.speed && x.kind === 'video') applyPresetOnBeat(x, k, null); } relayout(q); })]),
        ...Object.entries(CAPTION_PRESETS).map(([k, P]) => [`Caption style: ${P.label}`, 'closed-captioning', () => app.commit('Caption style', (q) => { q.captions.style = applyCaptionPreset(q.captions.style, k); q.captions.enabled = true; }, { remix: false })])
    ];
    return C.map(([label, ic, run]) => ({ label, icon: ic, run }));
}

function addFx(app, clips, id) {
    const d = EFFECTS[id];
    app.commit(`Effect: ${d.label}`, (q) => {
        for (const c of clips) {
            const x = clipById(q, c.id);
            if (!x || !x.effects || x.kind === 'audio') continue;
            x.effects.push({ id, uid: uid('e'), enabled: true, params: Object.fromEntries(Object.entries(d.params).map(([n, p]) => [n, p.def])) });
        }
    });
}

/** Plain-language rules. Each returns {label, run} or null. */
export function parseInstruction(app, text) {
    const s = text.toLowerCase().trim();
    const sel = () => (app.selected().length ? app.selected() : mainClips(app.p));
    let m;
    if ((m = s.match(/^(?:speed|make it|set speed)?\s*(\d+(?:\.\d+)?)\s*x(?:\s*speed)?$/)) || (m = s.match(/speed (?:to )?(\d+(?:\.\d+)?)/))) {
        const v = Math.min(100, Math.max(0.1, +m[1]));
        return { label: `Set speed to ${v}x on ${app.selected().length ? 'the selection' : 'all main clips'}`, run: () => app.commit(`Speed ${v}x`, (q) => { for (const c of sel()) { const x = clipById(q, c.id); if (x.speed && (x.kind === 'video' || x.kind === 'audio')) { x.speed = { ...x.speed, mode: 'constant', value: v }; retimeSnapped(q, x); } } relayout(q); }) };
    }
    if (/slow ?mo|slow motion|slower/.test(s)) return { label: 'Slow the selection to 0.5x', run: () => app.commit('Slow motion', (q) => { for (const c of sel()) { const x = clipById(q, c.id); if (x.speed && (x.kind === 'video' || x.kind === 'audio')) { x.speed = { ...x.speed, mode: 'constant', value: 0.5 }; retimeSnapped(q, x); } } relayout(q); }) };
    if ((m = s.match(/(?:make it|canvas|aspect|format)\s*(9:16|1:1|4:5|16:9|vertical|square|landscape|portrait)/)) || (m = s.match(/^(9:16|1:1|4:5|16:9)$/))) {
        const a = { vertical: '9:16', square: '1:1', landscape: '16:9', portrait: '4:5' }[m[1]] || m[1];
        return { label: `Canvas ${a}`, run: () => app.commit('Aspect ratio', (q) => { const [w, hh] = ASPECTS[a]; q.canvas.aspect = a; q.canvas.width = w; q.canvas.height = hh; }, { remix: false }) };
    }
    if (/zoom.*beat|beat.*zoom|punch/.test(s)) return { label: 'Add beat zoom to the main clips', run: () => addFx(app, mainClips(app.p), 'beatZoom') };
    if (/shake/.test(s)) return { label: 'Add beat shake', run: () => addFx(app, sel(), /beat/.test(s) ? 'beatShake' : 'shake') };
    if (/flash/.test(s)) return { label: 'Add beat flash', run: () => addFx(app, sel(), 'beatFlash') };
    if (/punchier|more energy|faster cuts/.test(s)) return { label: 'Punchier: beat zoom on every clip and flash transitions on beats', run: () => { addFx(app, mainClips(app.p), 'beatZoom'); app.commit('Flash on beats', (q) => setTransitionAll(q, { type: 'flash', duration: 0.25 }, { onlyOnBeats: app.beats().beats })); } };
    if (/(remove|cut|delete).*(pause|silence|dead air)/.test(s)) return { label: 'Remove pauses', run: () => app.emit('tool-run', 'silence') };
    if (/(remove|cut|delete).*(filler|um|uh)/.test(s)) return { label: 'Remove filler words', run: () => app.emit('tool-run', 'fillers') };
    if (/caption|subtitle/.test(s)) {
        const k = Object.keys(CAPTION_PRESETS).find((x) => s.includes(x.split('-')[0]) || s.includes(CAPTION_PRESETS[x].label.toLowerCase()));
        if (/off|hide|remove/.test(s)) return { label: 'Hide captions', run: () => app.commit('Captions off', (q) => { q.captions.enabled = false; }, { remix: false }) };
        return { label: k ? `Captions on, style ${CAPTION_PRESETS[k].label}` : 'Open captions', run: () => (k ? app.commit('Caption style', (q) => { q.captions.style = applyCaptionPreset(q.captions.style, k); q.captions.enabled = true; }, { remix: false }) : app.emit('panel', { tab: 'captions' })) };
    }
    if ((m = text.match(/^(?:add )?(?:text|title)[: ]+(.+)$/i))) return { label: `Add text "${m[1]}"`, run: () => app.commit('Add text', (q) => { const c = createClip('text', { label: m[1] }); c.text.content = m[1]; c.anim.in = { type: 'pop', duration: 0.35 }; placeClip(q, c, app.T); app.sel = new Set([c.id]); }) };
    const look = Object.entries(LOOKS).find(([, L]) => s.includes(L.label.toLowerCase()));
    if (look) return { label: `Filter: ${look[1].label}`, run: () => app.commit('Filter', (q) => { for (const c of sel()) { const x = clipById(q, c.id); if (x.grade) x.grade.look = { id: look[0], intensity: 1 }; } }) };
    if (/black and white|b&w|mono/.test(s)) return { label: 'Filter: Mono', run: () => app.commit('Filter', (q) => { for (const c of sel()) { const x = clipById(q, c.id); if (x.grade) x.grade.look = { id: 'mono', intensity: 1 }; } }) };
    if (/warmer|warm/.test(s)) return { label: 'Warmer (+0.2 temperature)', run: () => app.commit('Warmer', (q) => { for (const c of sel()) { const x = clipById(q, c.id); if (x.grade) x.grade.temperature = Math.min(1, x.grade.temperature + 0.2); } }) };
    if (/cooler|cold/.test(s)) return { label: 'Cooler (-0.2 temperature)', run: () => app.commit('Cooler', (q) => { for (const c of sel()) { const x = clipById(q, c.id); if (x.grade) x.grade.temperature = Math.max(-1, x.grade.temperature - 0.2); } }) };
    if (/brighter/.test(s)) return { label: 'Brighter (+0.2 exposure)', run: () => app.commit('Brighter', (q) => { for (const c of sel()) { const x = clipById(q, c.id); if (x.grade) x.grade.exposure = Math.min(1, x.grade.exposure + 0.2); } }) };
    if (/darker/.test(s)) return { label: 'Darker (-0.2 exposure)', run: () => app.commit('Darker', (q) => { for (const c of sel()) { const x = clipById(q, c.id); if (x.grade) x.grade.exposure = Math.max(-1, x.grade.exposure - 0.2); } }) };
    if (/louder|quieter|volume/.test(s)) {
        const f = /quieter|lower/.test(s) ? 0.7 : 1.4;
        return { label: `${f > 1 ? 'Louder' : 'Quieter'} selection (${f > 1 ? '+3' : '-3'} dB)`, run: () => app.commit('Volume', (q) => { for (const c of sel()) { const x = clipById(q, c.id); if (x.audio) x.audio.volume = Math.min(4, x.audio.volume * f); } }) };
    }
    return null;
}

const score = (label, q) => {
    const L = label.toLowerCase();
    if (L.includes(q)) return 100 - L.indexOf(q);
    let i = 0, s = 0;
    for (const ch of q) { const j = L.indexOf(ch, i); if (j < 0) return -1; s += j === i ? 3 : 1; i = j + 1; }
    return s;
};

export function openPalette(app) {
    if (document.querySelector('.cl-palette')) return;
    const all = commands(app);
    const input = h('input.cl-palette__input', { type: 'text', placeholder: 'Type a command or an instruction, e.g. "speed 2x", "zoom on beats", "make it 1:1"', 'aria-label': 'Command' });
    const list = h('div.cl-palette__list', { role: 'listbox' });
    let items = [], idx = 0;
    const close = () => back.remove();
    const draw = () => {
        const q = input.value.trim().toLowerCase();
        const parsed = q ? parseInstruction(app, input.value) : null;
        items = (q ? all.map((c) => ({ ...c, s: score(c.label, q) })).filter((c) => c.s >= 0).sort((a, b) => b.s - a.s) : all).slice(0, 40);
        if (parsed) items.unshift({ label: parsed.label, icon: 'magic', run: parsed.run, parsed: true });
        idx = Math.min(idx, Math.max(0, items.length - 1));
        clear(list).append(...items.map((c, i) => h('button.cl-palette__item', { type: 'button', role: 'option', 'aria-selected': i === idx ? 'true' : 'false', onclick: () => { close(); c.run(); } }, icon(c.icon), h('span', null, c.label), c.parsed ? h('span.cl-pill', null, 'instruction') : null)));
        if (!items.length) list.appendChild(h('p.cl-note', null, 'No match. Instructions are matched against a fixed list of phrases (this is not a chat model).'));
    };
    input.addEventListener('input', () => { idx = 0; draw(); });
    input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { idx = Math.min(items.length - 1, idx + 1); draw(); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { idx = Math.max(0, idx - 1); draw(); e.preventDefault(); }
        else if (e.key === 'Enter') { const c = items[idx]; close(); if (c) c.run(); }
        else if (e.key === 'Escape') close();
        e.stopPropagation();
    });
    const back = h('div.cl-modal-back.cl-palette-back', { onclick: (e) => { if (e.target === back) close(); } }, h('div.cl-palette', { role: 'dialog', 'aria-label': 'Command palette' }, input, list));
    (document.querySelector('.Cutline') || document.body).appendChild(back);
    draw();
    input.focus();
}
