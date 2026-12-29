/* Cutline — Tools (assisted editing), Templates and Notes panels. */

import { h, icon, btn, clear, section, select, slider, toggle, toast, modal, promptBox, pickFiles, menu } from './dom.js';
import { clipById, mainTrack, createClip } from '../engine/project.js';
import { mainClips, addTrack, placeClip, addMarker, relayout } from '../engine/timeline.js';
import { BEAT_TEMPLATES, fillBeatTemplate, projectToTemplate, projectFromTemplate, STARTERS } from '../engine/templates.js';
import { removeSilence, removeFillers, detectScenes, stabilize, autoReframe, autoZoom, matchCut, hookReport, autoEdit, syncAngles, trackFrom } from '../ai/ops.js';
import { store } from '../media/store.js';
import { uid } from '../engine/util.js';
import { tagAngles } from '../engine/multicam.js';

/* ---------------- tools ---------------- */
export function toolsPanel(app, root) {
    const c = app.primary();
    const vid = c && c.kind === 'video' && app.p.media[c.mediaId] ? c : null;
    const speechIds = [...new Set(app.p.clips.filter((x) => x.mediaId && (app.p.media[x.mediaId]?.hasAudio)).map((x) => x.mediaId))];
    const need = (ok, what) => (ok ? null : h('p.cl-note', null, what));
    const cleanup = [
        h('div.cl-row', null,
            btn('Remove pauses', async () => { for (const id of targetSpeech(app, speechIds)) await removeSilence(app, id); }, { icon: 'compress', disabled: !speechIds.length, title: 'Cut silences longer than 0.45 s from the selected clip (or every clip with sound)' }),
            btn('Remove filler words', () => { for (const id of targetSpeech(app, speechIds)) removeFillers(app, id); }, { icon: 'filter', disabled: !speechIds.length })),
        h('p.cl-note', null, 'Pauses: an energy threshold that adapts to the clip\'s noise floor. Fillers need a transcript (Captions). Every cut is one undo step.')
    ];
    const shot = [
        need(vid, 'Select a video clip for these.'),
        h('div.cl-row', null,
            btn('Split at scene cuts', () => detectScenes(app, vid), { icon: 'columns', disabled: !vid }),
            btn('Stabilize', () => stabilize(app, vid, 0.6), { icon: 'hand-paper', disabled: !vid, title: 'Global-motion stabilization by phase correlation, smoothed path, auto zoom to hide borders' })),
        vid && vid.stab ? h('div', null, slider({ label: 'Stabilization', min: 0, max: 1, value: vid.stab.strength ?? 1, onInput: (v, f) => app.live('Stabilization', (q) => { clipById(q, vid.id).stab.strength = v; }, f) }), btn('Remove stabilization', () => app.commit('Remove stabilization', (q) => { clipById(q, vid.id).stab = null; }), { icon: 'times' })) : null,
        h('div.cl-row', null,
            btn('Auto reframe', () => autoReframe(app, vid), { icon: 'crop-alt', disabled: !vid, title: 'Keep the face (or person) in frame when a wide clip is shown in a vertical canvas' }),
            btn('Auto zoom', () => autoZoom(app, vid), { icon: 'search-plus', disabled: !vid, title: 'Punch-ins on emphasised words (with a transcript) or on beats' })),
        h('div.cl-row', null,
            btn('Track a point…', () => startTracking(app, vid), { icon: 'crosshairs', disabled: !vid, title: 'Click a point in the preview; the selected overlay (or a new label) follows it' }),
            btn('Match cut', () => { const list = mainClips(app.p); const i = list.findIndex((x) => x.id === vid.id); if (i > 0) matchCut(app, list[i - 1], vid); else toast('Select the clip after a cut.', 'info'); }, { icon: 'link', disabled: !vid, title: 'Slip this clip so its first frame matches the previous clip\'s last frame' })),
        btn('Cut out the person', () => app.emit('cutout', { id: vid.id, on: true }), { icon: 'user', disabled: !vid })
    ];
    const assist = [
        btn('Check the hook', async () => {
            const r = await hookReport(app);
            modal(`Hook checklist: ${r.score}/100`, h('div', null, h('ul.cl-checklist', null, r.items.map((it) => h('li', { class: it.ok ? 'ok' : 'no' }, icon(it.ok ? 'check-circle' : 'exclamation-circle'), h('div', null, h('strong', null, it.text), h('p.cl-note', null, it.hint))))),
                h('p.cl-note', null, 'A checklist of measurable things in the first three seconds (cuts, text, first word, motion, zoom). It is not a prediction of views.')));
        }, { icon: 'clipboard-check' }),
        btn('Auto edit to the music', () => {
            const ids = [...new Set(app.selected().filter((x) => x.mediaId && ['video', 'image'].includes(x.kind)).map((x) => x.mediaId))];
            const pool = ids.length ? ids : Object.values(app.p.media).filter((m) => m.kind === 'video' || m.kind === 'image').map((m) => m.id);
            if (!pool.length) { toast('Import some video first.', 'warn'); return; }
            autoEdit(app, pool);
        }, { icon: 'film', title: 'Score shots by motion and contrast, keep the best moment of each, cut them to the beat grid' }),
        btn('Command palette (Ctrl+K)', () => app.emit('palette'), { icon: 'terminal' }),
        h('p.cl-note', null, 'The command palette understands plain instructions such as "zoom on beats", "remove pauses", "captions bold", "speed 2x" or "make it 9:16". It is a rule-based parser, not a chat model.')
    ];
    const multicam = [
        h('p.cl-note', null, 'Select the clips of one moment and sync them by their sound. Then play and press 1 to 4 to cut to that angle; each press is a cut on the Program track and one undo step.'),
        btn('Sync by audio', () => syncSelected(app), { icon: 'video', disabled: app.selected().filter((x) => x.kind === 'video').length < 2 })
    ];
    clear(root).append(
        section('Clean up speech', cleanup),
        section('Shot tools', shot),
        section('Assistants', assist),
        section('Multicam', multicam, { open: false }));
}

function targetSpeech(app, all) {
    const sel = app.selected().filter((x) => x.mediaId && app.p.media[x.mediaId]?.hasAudio).map((x) => x.mediaId);
    return sel.length ? [...new Set(sel)] : all;
}

function startTracking(app, vid) {
    toast('Click the point to follow in the preview (Esc cancels).', 'info', 5000);
    app.emit('pick-point', async ({ u, v }) => {
        let overlay = app.selected().find((x) => x.id !== vid.id && x.transform);
        if (!overlay) {
            app.commit('Tracking label', (q) => {
                const c = createClip('sticker', { label: 'Tracked' });
                c.sticker.emoji = '👉'; c.duration = Math.max(1, vid.start + vid.duration - app.T);
                placeClip(q, c, app.T);
                overlay = c;
            });
        }
        await trackFrom(app, vid, u, v, app.T, { targetId: overlay.id });
    }, vid.id);
}

async function syncSelected(app) {
    const vids = app.selected().filter((x) => x.kind === 'video');
    const ids = vids.map((v) => v.mediaId);
    const off = await syncAngles(app, ids);
    app.commit('Sync angles', (q) => {
        const ref = clipById(q, vids[0].id);
        // each angle gets a track of its own (D48): live switching hides them once the program plays
        vids.slice(1).forEach((v, i) => {
            const x = clipById(q, v.id);
            const o = off[v.mediaId] || 0;                 // seconds b lags a
            const lane = addTrack(q, 'video', `Angle ${i + 2}`);
            x.trackId = lane.id;
            x.start = Math.max(0, ref.start - ref.in + x.in - o);
            if (x.audio) x.audio.mute = true;
            x.linkTo = null;
        });
        relayout(q);
        tagAngles(q, vids.map((v) => v.id));
    });
    toast(`Synced ${vids.length} angles. Play and press 1 to ${Math.min(4, vids.length)} to cut between them.`, 'success', 6000);
}

/* ---------------- templates ---------------- */
export function templatesPanel(app, root) {
    const beats = app.beats().beats;
    const mine = app.templates || [];
    const vids = () => {
        const sel = app.selected().filter((x) => ['video', 'image'].includes(x.kind)).map((x) => x.mediaId);
        return sel.length ? [...new Set(sel)] : Object.values(app.p.media).filter((m) => m.kind === 'video' || m.kind === 'image').map((m) => m.id);
    };
    const beatTiles = h('div.cl-tiles', null, Object.entries(BEAT_TEMPLATES).map(([k, T]) => h('button.cl-tile', {
        type: 'button', title: `${T.slots} slots, pattern ${T.pattern.join('-')} beats`,
        onclick: () => {
            const ids = vids();
            if (!ids.length) { toast('Import or select videos and photos to fill the slots.', 'warn'); return; }
            app.commit(`Template: ${T.label}`, (q) => fillBeatTemplate(q, k, ids, beats));
            toast(beats.length ? 'Filled on the music\'s beats.' : 'Filled on a 120 BPM grid; add music and fill again to follow the song.', 'success', 5000);
        }
    }, icon('th'), h('span', null, T.label))));
    const starters = h('div.cl-chips', null, Object.entries(STARTERS).map(([k, S]) => h('button.cl-chip', { type: 'button', onclick: () => app.newProject(S.make()) }, S.label)));
    const mineList = mine.length ? mine.map((t) => h('div.cl-tpl', null, icon('copy'), h('span', null, `${t.name} (${t.slots} slot${t.slots === 1 ? '' : 's'})`), h('span.cl-grow'),
        btn('Use', async () => {
            const fs = t.slots ? await pickFiles({ accept: 'video/*,image/*' }) : [];
            const media = fs.length ? await app.importFiles(fs, { place: false }) : [];
            await app.newProject(projectFromTemplate(t, media.filter((m) => m.kind)));
        }, { icon: 'play' }),
        btn('', async () => { app.templates = mine.filter((x) => x.id !== t.id); await store.set('templates', app.templates); app.emit('panel-refresh'); }, { icon: 'trash-alt', title: 'Delete template' }))) : [h('p.cl-note', null, 'Save the current edit as a template: media become numbered slots; text, timing, effects and transitions are kept.')];
    clear(root).append(
        section('Year in sport', [btn('Make my year reel', () => app.emit('year-reel'), { icon: 'running', primary: true }), h('p.cl-note', null, 'Your Strava year as a 30 s reel: every route draws itself, every number counts up.')]),
        section('Beat-sync templates', [beatTiles, h('p.cl-note', null, 'Replaces the main track with slots cut from the selected (or all) videos and photos, timed to the beats.')]),
        section('My templates', [...mineList, btn('Save this edit as a template', async () => {
            const name = await promptBox('Template name', app.p.name);
            if (!name) return;
            const t = projectToTemplate(app.p, name);
            app.templates = [...mine, t];
            await store.set('templates', app.templates);
            app.emit('panel-refresh');
        }, { icon: 'save' }),
        h('div.cl-row', null,
            btn('Export template', () => { const t = projectToTemplate(app.p, app.p.name); const b = new Blob([JSON.stringify(t)], { type: 'application/json' }); import('./dom.js').then(({ download }) => download(b, `${app.p.name}.cutline-template.json`)); }, { icon: 'file-export' }),
            btn('Import template', async () => { const [f] = await pickFiles({ accept: '.json', multiple: false }); if (!f) return; const t = JSON.parse(await f.text()); if (!t.project) { toast('Not a Cutline template.', 'error'); return; } t.id = uid('tpl'); app.templates = [...mine, t]; await store.set('templates', app.templates); app.emit('panel-refresh'); }, { icon: 'file-import' }))]),
        section('Start a new edit', [starters]));
}

/* ---------------- notes, script, shot list, review ---------------- */
export function notesPanel(app, root) {
    const p = app.p;
    const script = h('textarea.cl-input.cl-script', { rows: 8, placeholder: 'Script, hook ideas, captions to post…', 'aria-label': 'Script' });
    script.value = p.notes.script || '';
    script.addEventListener('change', () => app.commit('Script', (q) => { q.notes.script = script.value; }, { remix: false }));
    const shots = (p.notes.shots || []).map((s, i) => h('div.cl-shot', null,
        h('input', { type: 'checkbox', checked: !!s.done, 'aria-label': 'Done', onchange: (e) => app.commit('Shot list', (q) => { q.notes.shots[i].done = e.target.checked; }, { remix: false }) }),
        h('span', { class: s.done ? 'is-done' : '' }, s.text),
        h('span.cl-grow'),
        btn('', () => app.commit('Shot list', (q) => { q.notes.shots.splice(i, 1); }, { remix: false }), { icon: 'times', title: 'Remove' })));
    const addShot = h('input.cl-input', { type: 'text', placeholder: 'Add a shot (Enter)' });
    addShot.addEventListener('keydown', (e) => { if (e.key === 'Enter' && addShot.value.trim()) { const t = addShot.value.trim(); app.commit('Shot list', (q) => { q.notes.shots = [...(q.notes.shots || []), { text: t, done: false }]; }, { remix: false }); } });
    const marks = p.markers.map((m) => h('div.cl-marker', null,
        h('span.cl-dot', { style: { background: m.color } }),
        h('button.cl-linkbtn', { type: 'button', onclick: () => app.seek(m.t) }, `${m.t.toFixed(2)} s`),
        h('span', null, m.label || ''), m.note ? h('span.cl-note', null, ` ${m.note}`) : null,
        h('span.cl-grow'),
        select([['open', 'Open'], ['fixed', 'Fixed'], ['approved', 'Approved']], m.status || 'open', (v) => app.commit('Marker status', (q) => { q.markers.find((x) => x.id === m.id).status = v; }, { remix: false }), { title: 'Review status' }),
        btn('', async () => { const n = await promptBox('Comment at this time', m.note || '', { multiline: true }); if (n !== null) app.commit('Marker note', (q) => { q.markers.find((x) => x.id === m.id).note = n; }, { remix: false }); }, { icon: 'comment', title: 'Comment' })));
    clear(root).append(
        section('Script', [script, h('div.cl-row', null, btn('Teleprompter', () => app.emit('capture', { teleprompter: true }), { icon: 'scroll' }), btn('Script to text clips', () => scriptToText(app), { icon: 'font', title: 'One text clip per line, timed by reading speed' }))]),
        section('Shot list', [...shots, addShot]),
        section('Markers & review notes', [marks.length ? h('div', null, marks) : h('p.cl-note', null, 'Add markers with M. Each can carry a comment and a review status, exported with the project file.')]));
}

function scriptToText(app) {
    const lines = (app.p.notes.script || '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
    if (!lines.length) { toast('Write a script first.', 'warn'); return; }
    app.commit('Script to text', (q) => {
        let t = app.T;
        const tr = addTrack(q, 'text', 'Script');
        for (const line of lines) {
            const words = line.split(/\s+/).length;
            const d = Math.max(1.2, words / 2.6);       // ~155 words per minute
            const c = createClip('text', { label: line.slice(0, 40) });
            c.text.content = line; c.text.size = 64; c.transform.y = 0.25; c.duration = d;
            c.anim.in = { type: 'fade', duration: 0.2 };
            placeClip(q, c, t, tr.id);
            t += d;
        }
    });
}
