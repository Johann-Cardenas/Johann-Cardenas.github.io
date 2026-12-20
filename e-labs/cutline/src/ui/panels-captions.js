/* Cutline — Captions: Whisper auto-captions, an editable transcript that
   doubles as a text-based editor (delete words = cut the video), style
   presets, filler/profanity handling, SRT/VTT import and export. */

import { h, icon, btn, clear, section, select, slider, toggle, toast, pickFiles, download, promptBox } from './dom.js';
import { CAPTION_PRESETS } from '../engine/catalog.js';
import { applyCaptionPreset } from '../engine/templates.js';
import { isFiller, toSRT, toVTT, parseSubtitles } from '../engine/captions.js';
import { ASR_MODELS_META } from './captions-meta.js';
import { createClip } from '../engine/project.js';
import { placeClip, addTrack } from '../engine/timeline.js';
import { localTimeForSource } from '../engine/time.js';
import { autoCaptions, cutWords, removeFillers, removeSilence } from '../ai/ops.js';
import { ensureFont } from '../render/raster.js';

const LANGS = [['', 'Detect'], ['english', 'English'], ['spanish', 'Spanish'], ['portuguese', 'Portuguese'], ['french', 'French'], ['german', 'German'], ['italian', 'Italian'], ['dutch', 'Dutch'], ['japanese', 'Japanese'], ['korean', 'Korean'], ['chinese', 'Chinese'], ['hindi', 'Hindi'], ['arabic', 'Arabic'], ['russian', 'Russian'], ['turkish', 'Turkish'], ['polish', 'Polish'], ['indonesian', 'Indonesian'], ['vietnamese', 'Vietnamese']];

export function captionsPanel(app, root, opts = {}) {
    const p = app.p;
    const st = app.capUi = app.capUi || { model: 'base', language: '', task: 'transcribe', sel: new Set() };
    const speech = Object.values(p.media).filter((m) => (m.hasAudio || m.kind === 'audio') && p.clips.some((c) => c.mediaId === m.id));
    if (opts.transcribe) st.sel = new Set([opts.transcribe]);
    if (!st.sel.size) speech.filter((m) => m.kind === 'video' || /voice/i.test(m.name)).forEach((m) => st.sel.add(m.id));
    const gen = [
        h('div.cl-checks', null, speech.length ? speech.map((m) => toggle(`${m.name}${m.analysis?.transcript ? ' (done)' : ''}`, st.sel.has(m.id), (on) => (on ? st.sel.add(m.id) : st.sel.delete(m.id)))) : h('p.cl-note', null, 'No clip with sound on the timeline yet.')),
        h('div.cl-row', null,
            select(Object.entries(ASR_MODELS_META).map(([k, v]) => [k, v.label]), st.model, (v) => { st.model = v; }, { title: 'Speech model' }),
            select(LANGS, st.language, (v) => { st.language = v; }, { title: 'Spoken language' })),
        select([['transcribe', 'Captions in the spoken language'], ['translate', 'Translate to English captions']], st.task, (v) => { st.task = v; }, { title: 'Task' }),
        btn('Generate captions', () => { if (!st.sel.size) { toast('Choose at least one clip.', 'warn'); return; } autoCaptions(app, [...st.sel], { model: st.model, language: st.language || null, task: st.task }); }, { icon: 'closed-captioning', primary: true, disabled: !speech.length }),
        h('p.cl-note', null, 'Whisper (OpenAI, MIT licence) running in this browser through transformers.js. The model downloads once (about 80 MB) and audio never leaves the page. Translated captions have phrase timing only, so word highlighting is approximate.'),
        h('div.cl-row', null,
            btn('Import SRT / VTT', async () => { const [f] = await pickFiles({ accept: '.srt,.vtt', multiple: false }); if (f) importSubs(app, parseSubtitles(await f.text()), f.name); }, { icon: 'file-import' }))
    ];
    const s = p.captions.style;
    const set = (label, fn) => app.commit(label, (q) => fn(q.captions.style), { remix: false });
    const style = [
        toggle('Show captions', p.captions.enabled, (on) => app.commit('Captions', (q) => { q.captions.enabled = on; }, { remix: false })),
        h('div.cl-tiles', null, Object.entries(CAPTION_PRESETS).map(([k, P]) => h('button.cl-tile.cl-tile--text', { type: 'button', 'aria-pressed': s.preset === k ? 'true' : 'false', style: { fontFamily: P.style.font, fontWeight: P.style.weight }, onclick: () => { ensureFont(P.style.font); app.commit(`Caption style: ${P.label}`, (q) => { q.captions.style = applyCaptionPreset(q.captions.style, k); }, { remix: false }); } }, P.label))),
        slider({ label: 'Position', min: -0.45, max: 0.45, value: s.position, title: 'Vertical position (0 = centre, positive is lower)', onInput: (v, f) => app.live('Caption position', (q) => { q.captions.style.position = v; }, f) }),
        slider({ label: 'Size', min: 24, max: 180, step: 1, value: s.size, onInput: (v, f) => app.live('Caption size', (q) => { q.captions.style.size = v; }, f) }),
        slider({ label: 'Words per page', min: 1, max: 12, step: 1, value: s.maxWords, onInput: (v, f) => { if (f) set('Words per page', (x) => { x.maxWords = Math.round(v); }); } }),
        slider({ label: 'Characters per line', min: 8, max: 42, step: 1, value: s.maxChars, onInput: (v, f) => { if (f) set('Line length', (x) => { x.maxChars = Math.round(v); }); } }),
        slider({ label: 'Lines', min: 1, max: 3, step: 1, value: s.maxLines, onInput: (v, f) => { if (f) set('Lines', (x) => { x.maxLines = Math.round(v); }); } }),
        h('div.cl-row', null,
            select([['color', 'Highlight: colour'], ['box', 'Highlight: box'], ['scale', 'Highlight: scale'], ['underline', 'Highlight: underline'], ['none', 'No highlight']], s.highlight?.mode || 'color', (v) => set('Highlight', (x) => { x.highlight = { ...x.highlight, mode: v }; })),
            select([['none', 'No animation'], ['pop', 'Pop'], ['bounce', 'Bounce'], ['typewriter', 'Typewriter']], s.anim || 'pop', (v) => set('Caption animation', (x) => { x.anim = v; }))),
        h('div.cl-row', null,
            colorInput('Text', s.color, (v) => set('Caption colour', (x) => { x.color = v; })),
            colorInput('Highlight', s.highlight?.color || '#facc15', (v) => set('Highlight colour', (x) => { x.highlight = { ...x.highlight, color: v }; })),
            colorInput('Emphasis', s.emphasis?.color || '#22d3d1', (v) => set('Emphasis colour', (x) => { x.emphasis = { ...x.emphasis, color: v }; }))),
        toggle('Emphasise key words', !!s.emphasis?.enabled, (on) => set('Emphasis', (x) => { x.emphasis = { ...x.emphasis, enabled: on }; }), { title: 'Numbers, ALL-CAPS and words from a short emphasis list get the emphasis colour (a rule, not a language model)' }),
        toggle('Add emoji', !!s.emoji, (on) => set('Emoji', (x) => { x.emoji = on; }), { title: 'From a small keyword-to-emoji table' }),
        toggle('Hide filler words', !!s.filterFillers, (on) => set('Filler words', (x) => { x.filterFillers = on; })),
        toggle('Censor profanity', !!s.censor, (on) => set('Censor', (x) => { x.censor = on; })),
        slider({ label: 'Sync offset', min: -1, max: 1, step: 0.01, value: p.captions.offset || 0, unit: 's', onInput: (v, f) => { if (f) app.commit('Caption offset', (q) => { q.captions.offset = v; }, { remix: false }); } }),
        h('div.cl-row', null,
            btn('Export SRT', () => exportSubs(app, 'srt'), { icon: 'file-export' }),
            btn('Export VTT', () => exportSubs(app, 'vtt'), { icon: 'file-export', title: 'WebVTT with per-word timestamps' }))
    ];
    const tr = transcripts(app);
    clear(root).append(
        section('Auto captions', gen, { open: !Object.values(p.media).some((m) => m.analysis?.transcript) }),
        section('Transcript editor', tr, { open: true }),
        section('Caption style', style, { open: p.captions.enabled }));
}

function colorInput(label, value, onChange) {
    const i = h('input.cl-color', { type: 'color', value, title: label, 'aria-label': label });
    i.addEventListener('change', () => onChange(i.value));
    return h('label.cl-colorlab', null, i, h('span', null, label));
}

/* ---------- transcript editor (text-based editing) ---------- */

function transcripts(app) {
    const p = app.p;
    const ms = Object.values(p.media).filter((m) => m.analysis?.transcript);
    if (!ms.length) return [h('p.cl-note', null, 'Generate captions to get an editable transcript. Then select words and delete them to cut the video at those words.')];
    const ui = app.trUi2 = app.trUi2 || { sel: new Set(), anchor: null };
    const out = [];
    for (const m of ms) {
        const tr = m.analysis.transcript;
        const clips = p.clips.filter((c) => c.mediaId === m.id);
        const timeOf = (w) => { for (const c of clips) { const tl = localTimeForSource(c, w.s); if (tl !== null && tl >= 0 && tl <= c.duration) return c.start + tl; } return null; };
        const box = h('div.cl-transcript', { tabindex: '0', 'aria-label': `Transcript of ${m.name}` });
        const words = tr.words;
        words.forEach((w, i) => {
            const T = timeOf(w);
            const el = h('span.cl-word', {
                class: `${w.cut ? 'is-cut' : ''}${w.hidden ? ' is-hidden' : ''}${isFiller(w.w) ? ' is-filler' : ''}${ui.sel.has(w.id) ? ' is-sel' : ''}${T === null && !w.cut ? ' is-off' : ''}`,
                title: `${w.s.toFixed(2)}–${w.e.toFixed(2)} s in the source${T !== null ? `, ${T.toFixed(2)} s on the timeline` : w.cut ? ' (cut)' : ' (not on the timeline)'}`,
                dataset: { i }
            }, w.w + ' ');
            el.addEventListener('click', (e) => {
                if (e.shiftKey && ui.anchor !== null) {
                    const a = Math.min(ui.anchor, i), b = Math.max(ui.anchor, i);
                    ui.sel = new Set(words.slice(a, b + 1).map((x) => x.id));
                } else if (e.ctrlKey || e.metaKey) { ui.sel.has(w.id) ? ui.sel.delete(w.id) : ui.sel.add(w.id); ui.anchor = i; }
                else { ui.sel = new Set([w.id]); ui.anchor = i; if (T !== null) app.seek(T); }
                app.emit('panel-refresh');
            });
            el.addEventListener('dblclick', async () => {
                const v = await promptBox('Correct this word (captions only; the audio is unchanged)', w.w);
                if (v !== null && v.trim()) app.commit('Correct word', (q) => { const x = q.media[m.id].analysis.transcript.words.find((y) => y.id === w.id); x.w = v.trim(); }, { remix: false });
            });
            box.appendChild(el);
        });
        box.addEventListener('keydown', (e) => {
            if ((e.key === 'Delete' || e.key === 'Backspace') && ui.sel.size) { e.preventDefault(); e.stopPropagation(); cutWords(app, m.id, [...ui.sel], 'Delete words'); ui.sel.clear(); }
        });
        const selIds = [...ui.sel].filter((id) => words.some((w) => w.id === id));
        out.push(h('div.cl-trbox', null,
            h('div.cl-trbox__head', null, icon('file-alt'), ' ', h('strong', null, m.name), h('span.cl-note', null, ` ${words.length} words, ${tr.model || ''}${tr.approximate ? ' (approximate timing)' : ''}`)),
            h('div.cl-row', null,
                btn('Delete selected', () => { cutWords(app, m.id, selIds, 'Delete words'); ui.sel.clear(); }, { icon: 'cut', disabled: !selIds.length, title: 'Cut the video at these words (Delete key)' }),
                btn('Hide in captions', () => app.commit('Hide words', (q) => { for (const x of q.media[m.id].analysis.transcript.words) if (ui.sel.has(x.id)) x.hidden = !x.hidden; }, { remix: false }), { icon: 'eye-slash', disabled: !selIds.length }),
                btn('Remove fillers', () => removeFillers(app, m.id), { icon: 'filter', title: 'Cut "um", "uh" and similar from the video' }),
                btn('Remove pauses', () => removeSilence(app, m.id), { icon: 'compress', title: 'Cut silences longer than 0.45 s (threshold adapts to the clip\'s noise floor)' })),
            box,
            h('p.cl-note', null, 'Click a word to jump to it. Shift-click selects a range; Delete cuts it from the video. Double-click corrects a word in the captions. Faded words are not on the timeline.')));
    }
    return out;
}

/* ---------- import / export ---------- */

function importSubs(app, cues, name) {
    if (!cues.length) { toast('No cues found in that file.', 'warn'); return; }
    app.commit(`Import ${name}`, (q) => {
        const tr = addTrack(q, 'text', 'Subtitles');
        for (const cue of cues) {
            const c = createClip('caption', { label: cue.text.slice(0, 40) });
            c.text = { ...q.captions.style, ...c.text, position: q.captions.style.position };
            c.words = cue.words.map((w) => ({ w: w.w, t0: w.t0 - cue.t0, t1: w.t1 - cue.t0 }));
            c.duration = Math.max(0.2, cue.t1 - cue.t0);
            placeClip(q, c, cue.t0, tr.id);
        }
    });
    toast(`${cues.length} subtitle cue(s) imported as caption clips.`, 'success');
}

function exportSubs(app, kind) {
    const pages = app.captionPages();
    const clipCues = app.p.clips.filter((c) => c.kind === 'caption' && c.words?.length).map((c) => ({ t0: c.start, t1: c.start + c.duration, text: c.words.map((w) => w.w).join(' '), words: c.words.map((w) => ({ w: w.w, t0: c.start + w.t0, t1: c.start + w.t1 })) }));
    const cues = [...pages.map((pg) => ({ t0: pg.t0, t1: pg.t1, text: pg.lines.map((ln) => ln.map((w) => w.w).join(' ')).join('\n'), words: pg.words })), ...clipCues].sort((a, b) => a.t0 - b.t0);
    if (!cues.length) { toast('No captions to export. Turn captions on or import subtitles.', 'warn'); return; }
    const text = kind === 'srt' ? toSRT(cues) : toVTT(cues, { words: true });
    download(new Blob([text], { type: kind === 'srt' ? 'application/x-subrip' : 'text/vtt' }), `${app.p.name.replace(/[^\w-]+/g, '_')}.${kind}`);
}
