/* ============================================================
   Cutline — the single DOM controller. Builds the workspace, owns
   the side panels, wires app-level events, keyboard shortcuts, drag
   and drop, the clipboard, and startup (restore the last project).
   Editing logic lives in src/engine (pure, tested); this file only
   routes user intent to it.
   ============================================================ */

import { App } from './src/ui/app-state.js';
import { h, icon, btn, iconBtn, clear, toast, menu, pickFiles, download, modal } from './src/ui/dom.js';
import { TimelineView } from './src/ui/timeline-view.js';
import { Preview } from './src/ui/preview.js';
import { Inspector } from './src/ui/inspector.js';
import { mediaPanel, ACCEPT, importLink } from './src/ui/panels-media.js';
import { audioPanel } from './src/ui/panels-audio.js';
import { textPanel, stickerPanel, effectsPanel, transitionsPanel, filtersPanel } from './src/ui/panels-create.js';
import { captionsPanel } from './src/ui/panels-captions.js';
import { motionPanel } from './src/ui/panels-motion.js';
import { toolsPanel, templatesPanel, notesPanel } from './src/ui/panels-tools.js';
import { exportDialog, projectsDialog, versionsDialog, loudnessDialog, shortcutsDialog } from './src/ui/dialogs.js';
import { captureDialog, voiceoverDialog, ttsDialog } from './src/ui/capture.js';
import { openPalette } from './src/ui/palette.js';
import { clipById, createClip, mainTrack, trackById, createProject, migrate, validateProject } from './src/engine/project.js';
import { duplicateClips, addMarker, placeClip, insertOnMain, trimClip, relayout, retimeSnapped, copyAttributes, arrangeLayer } from './src/engine/timeline.js';
import { mat3inv, applyH } from './src/engine/geometry.js';
import { store } from './src/media/store.js';
import { buildProjectFile, inspectProjectFile, saveBlobAs } from './src/media/project-file.js';
import { restoreFonts } from './src/media/fonts.js';
import { angleGroup, switchAngle, checkSwitch } from './src/engine/multicam.js';
import { task } from './src/ai/ops.js';
import { deepClone, uid } from './src/engine/util.js';
import { makePreviewSegmenter, applyAutoColor, applyColorMatch, removeSilence, removeFillers, hookReport, trackFrom } from './src/ai/ops.js';

const TABS = [
    ['media', 'Media', 'photo-video', mediaPanel],
    ['audio', 'Audio', 'music', audioPanel],
    ['text', 'Text', 'font', textPanel],
    ['captions', 'Captions', 'closed-captioning', captionsPanel],
    ['stickers', 'Stickers', 'smile', stickerPanel],
    ['effects', 'Effects', 'magic', effectsPanel],
    ['motion', 'Motion', 'running', motionPanel],
    ['transitions', 'Transitions', 'exchange-alt', transitionsPanel],
    ['filters', 'Filters', 'palette', filtersPanel],
    ['templates', 'Templates', 'th-large', templatesPanel],
    ['tools', 'Tools', 'wand-magic', toolsPanel],
    ['notes', 'Notes', 'sticky-note', notesPanel]
];
// FA5 has no wand-magic; use the FA5 name
TABS.find((t) => t[0] === 'tools')[2] = 'hat-wizard';

const app = new App();
window.cutline = app; // handy in the console; not an API

/* ---------------- layout ---------------- */
const root = document.getElementById('cl-root');
const handheld = () => matchMedia('(max-width: 719px)').matches;

const nameInput = h('input.cl-pname', { type: 'text', spellcheck: false, 'aria-label': 'Project name' });
const saveState = h('span.cl-savestate', { title: 'Saved in this browser' }, icon('check'), ' Saved');
const undoBtn = iconBtn('undo', 'Undo (Ctrl+Z)', () => app.undo());
const redoBtn = iconBtn('redo', 'Redo (Ctrl+Shift+Z)', () => app.redo());
const toggleTheme = () => { if (window.ThemeToggle) window.ThemeToggle.toggle(); };
const focusBtn = iconBtn('expand', 'Focus on the video: hide the panels and fold the timeline (`)', () => layout.focus(!layout.state.focus), { cls: 'cl-focus-btn' });
const top = h('div.cl-top', { role: 'toolbar', 'aria-label': 'Project' },
    h('div.cl-top__side', null, h('div.cl-top__group.cl-top__project', null,
        iconBtn('folder-open', 'Projects in this browser', () => projectsDialog(app)),
        nameInput, saveState,
        btn('Save', (e) => { const r = e.currentTarget.getBoundingClientRect(); fileMenu(r.left, r.bottom + 4); }, { icon: 'save', title: 'Save the project to a file, or open one (Ctrl+Shift+S saves with media)', cls: 'cl-save-btn' })),
    h('div.cl-top__group.cl-top__group--tools', null,
        undoBtn, redoBtn,
        iconBtn('history', 'Version history', () => versionsDialog(app)))),
    h('a.wb-brand', { href: '../../E-Labs.html', title: 'Back to E-Labs', 'aria-label': 'Cutline, back to E-Labs' }, h('b', null, 'Cutline')),
    h('div.cl-top__side.cl-top__side--end', null, h('div.cl-top__group.cl-top__group--tools', null,
        iconBtn('terminal', 'Command palette (Ctrl+K)', () => openPalette(app)),
        iconBtn('keyboard', 'Keyboard shortcuts (?)', () => shortcutsDialog(), { cls: 'cl-top__keys' }),
        iconBtn('adjust', 'Light or dark theme', toggleTheme),
        focusBtn),
    h('div.cl-top__group', null,
        btn('Export', () => exportDialog(app), { icon: 'download', primary: true, cls: 'cl-export-btn' }))));

const tabBar = h('nav.cl-tabs', { role: 'tablist', 'aria-label': 'Panels' });
const panelBody = h('div.cl-panel', { role: 'tabpanel' });
const side = h('aside.cl-side', null, tabBar, panelBody);
const previewEl = h('section.cl-preview', { 'aria-label': 'Preview' });
const inspEl = h('div.cl-insp__body');
const insp = h('aside.cl-insp', { 'aria-label': 'Inspector' }, h('div.cl-insp__title', null, icon('sliders-h'), ' Inspector', h('span.cl-grow'), iconBtn('chevron-down', 'Collapse', () => insp.classList.toggle('is-collapsed'), { cls: 'cl-collapse' })), inspEl);
const tlEl = h('section.cl-tl', { 'aria-label': 'Timeline' });
const work = h('div.cl-work', null, side, previewEl, insp);
const splitBtn = iconBtn('chevron-down', 'Fold the timeline (double-click the bar)', () => layout.fold(!layout.state.folded), { cls: 'cl-split__btn' });
const split = h('div.cl-split', { role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': 'Timeline height: drag, arrow keys, or double-click to fold', tabindex: '0' }, h('span.cl-split__grip'), splitBtn);
const shell = h('div.cl-shell', null, top, work, split, tlEl);
clear(root).append(shell);

/* ---------------- layout: timeline height, fold, focus (desktop) ----------------
   The preview takes whatever the timeline does not. The timeline is resized by dragging the bar above it,
   folds to its toolbar (double-click the bar, or its chevron), and Focus hides the side panels as well.
   Kept per browser, not per project. */
const layout = (() => {
    const KEY = 'cutline-layout';
    const state = Object.assign({ tlH: 0.34, folded: false, focus: false }, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ } };
    const MIN = 150;                                   // a ruler and two tracks
    const maxH = () => Math.max(MIN, shell.clientHeight - top.offsetHeight - 220);   // keep 220px of preview
    const apply = () => {
        const px = Math.round(Math.min(maxH(), Math.max(MIN, state.tlH * shell.clientHeight)));
        shell.style.setProperty('--cl-tl-h', px + 'px');
        shell.classList.toggle('is-folded', state.folded || state.focus);
        shell.classList.toggle('is-focus', state.focus);
        split.setAttribute('aria-valuenow', String(px));
        splitBtn.title = state.folded || state.focus ? 'Show the timeline' : 'Fold the timeline (double-click the bar)';
        focusBtn.setAttribute('aria-pressed', state.focus ? 'true' : 'false');
        focusBtn.title = state.focus ? 'Leave focus: show the panels and the timeline (`)' : 'Focus on the video: hide the panels and fold the timeline (`)';
    };
    const fold = (on) => { state.folded = on; if (!on) state.focus = false; apply(); save(); };
    const focus = (on) => { state.focus = on; apply(); save(); };
    const setH = (px) => { state.tlH = Math.min(maxH(), Math.max(MIN, px)) / shell.clientHeight; state.folded = false; state.focus = false; apply(); };
    split.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('button')) return;
        e.preventDefault();
        split.setPointerCapture(e.pointerId);
        const bottom = shell.getBoundingClientRect().bottom;
        split.classList.add('is-drag');
        const move = (ev) => setH(bottom - ev.clientY - split.offsetHeight / 2);
        const up = () => { split.classList.remove('is-drag'); split.removeEventListener('pointermove', move); save(); };
        split.addEventListener('pointermove', move);
        split.addEventListener('pointerup', up, { once: true });
        split.addEventListener('pointercancel', up, { once: true });
    });
    split.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) fold(!(state.folded || state.focus)); });
    split.addEventListener('keydown', (e) => {
        const cur = tlEl.offsetHeight;
        if (e.key === 'ArrowUp') { setH(cur + 40); save(); e.preventDefault(); }
        else if (e.key === 'ArrowDown') { setH(cur - 40); save(); e.preventDefault(); }
        else if (e.key === 'Enter' || e.key === ' ') { fold(!(state.folded || state.focus)); e.preventDefault(); }
    });
    new ResizeObserver(apply).observe(shell);
    apply();
    return { state, fold, focus };
})();

const preview = new Preview(app, previewEl);
const timeline = new TimelineView(app, tlEl);
const inspector = new Inspector(app, inspEl);
app.preview = preview;
app.sources.segmenter = makePreviewSegmenter(app);

/* ---------------- side panels ---------------- */
let currentTab = 'media', panelOpts = {};
function renderTabs() {
    clear(tabBar).append(...TABS.map(([k, label, ic]) => h('button.cl-tab', {
        type: 'button', role: 'tab', 'aria-selected': k === currentTab ? 'true' : 'false', title: label,
        onclick: () => showPanel(k)
    }, icon(ic), h('span', null, label))));
}
function showPanel(tab, opts = {}) {
    if (side.classList.contains('is-collapsed') && handheld()) side.classList.remove('is-collapsed');
    currentTab = tab; panelOpts = opts;
    renderTabs();
    renderPanel();
}
function renderPanel() {
    const t = TABS.find((x) => x[0] === currentTab);
    if (!t) return;
    const scroll = panelBody.scrollTop;
    try { t[3](app, panelBody, panelOpts); } catch (e) { console.error(e); clear(panelBody).append(h('p.cl-warn', null, 'This panel failed to draw: ', e.message)); }
    panelBody.scrollTop = scroll;
    panelOpts = {};
}
let refreshT = 0;
const refreshPanel = () => {
    if (panelBody.contains(document.activeElement) && document.activeElement.matches('input[type=text],input[type=search],textarea')) return;
    clearTimeout(refreshT); refreshT = setTimeout(renderPanel, 80);
};
renderTabs();

app.on('panel', (o) => { if (o.tab === 'inspector') { insp.classList.remove('is-collapsed'); return; } showPanel(o.tab, o); });
app.on('panel-refresh', renderPanel);
app.on('change', refreshPanel);
app.on('media', refreshPanel);
app.on('select', () => { if (['effects', 'motion', 'transitions', 'filters', 'tools'].includes(currentTab)) refreshPanel(); });
app.on('strips', () => { if (currentTab === 'media') refreshPanel(); });

/* ---------------- top bar state ---------------- */
function syncTop() {
    if (document.activeElement !== nameInput) nameInput.value = app.p.name;
    undoBtn.disabled = !app.history.canUndo;
    redoBtn.disabled = !app.history.canRedo;
}
nameInput.addEventListener('change', () => app.commit('Rename project', (q) => { q.name = nameInput.value.trim() || 'Untitled reel'; }, { remix: false }));
app.on('change', syncTop);
// first footage into an empty edit: show all of it
let lastDur = 0;
// fit the first clips, and keep fitting while the whole edit was in view (a batch import lands clip by clip);
// a zoom set by hand is left alone
app.on('change', () => { const d = app.duration(); if (d > 0.01 && (lastDur < 0.01 || (d > lastDur + 1e-3 && timeline.showsAll(lastDur)))) requestAnimationFrame(() => timeline.fit()); lastDur = d; });
app.on('dirty', (d) => { saveState.className = 'cl-savestate' + (d ? ' is-dirty' : ''); clear(saveState).append(icon(d ? 'circle' : 'check'), d ? ' Editing' : ' Saved'); });

/* ---------------- project files ---------------- */
function fileMenu(x, y) {
    menu(x, y, [
        { label: 'Save in this browser now', icon: 'check', key: 'Ctrl+S', onClick: () => app.saveNow(`Saved ${new Date().toLocaleTimeString()}`).then(() => toast('Saved in this browser (also kept as a version).', 'success', 1600)) },
        { label: 'Save project to a file, with media…', icon: 'save', key: 'Ctrl+Shift+S', onClick: () => app.saveToFile(true) },
        { label: 'Save project to a file, without media', icon: 'file-alt', title: 'Small. Opening it on another device asks you to relink the media.', onClick: () => app.saveToFile(false) },
        '-',
        { label: 'Open a project file…', icon: 'folder-open', onClick: async () => { const [f] = await pickFiles({ accept: '.zip,.json,.cutline', multiple: false }); if (f) app.importAny([f]); } },
        { label: 'Projects in this browser…', icon: 'th-large', onClick: () => projectsDialog(app) }
    ]);
}

app.saveToFile = async (withMedia = true) => {
    await app.saveNow();
    const job = task(withMedia ? 'Preparing the project file…' : 'Saving the project file…');
    try {
        const r = await buildProjectFile(deepClone(app.p), app.lib, { withMedia, signal: job.signal, onProgress: (f) => job.progress(f, `Preparing the project file: ${Math.round(f * 100)}%`) });
        job.done();
        const how = await saveBlobAs(r.blob, r.name, download);
        if (how === 'cancelled') return;
        const mb = (r.bytes / 1048576).toFixed(r.bytes > 1048576 * 10 ? 0 : 1);
        toast(`${how === 'saved' ? 'Saved' : 'Downloaded'} ${r.name} (${mb} MB${withMedia ? `, ${r.media} file${r.media === 1 ? '' : 's'}` : ''}). Open it later with Save > Open a project file.` + (r.missing.length ? ` ${r.missing.length} media file(s) were not in this browser and are not included.` : ''), r.missing.length ? 'warn' : 'success', 7000);
    } catch (e) {
        job.done(/cancel/i.test(e.message) ? 'Cancelled.' : 'Could not save the project file: ' + e.message, /cancel/i.test(e.message) ? 'info' : 'error');
    }
};

/* ---------------- app methods used by panels ---------------- */
app.importAny = async (files) => {
    const media = [];
    for (const f of files) {
        if (/\.zip$/i.test(f.name)) { await importBundle(f); continue; }
        if (/\.(json|cutline)$/i.test(f.name) && !/template/i.test(f.name)) {
            try {
                const p = JSON.parse(await f.text());
                if (p.schema && String(p.schema).startsWith('cutline/')) { p.id = uid('p'); await app.newProject(migrate(p)); toast(`Opened ${p.name}. Relink media in the Media panel if needed.`, 'info', 5000); continue; }
            } catch { /* not a project */ }
        }
        const rs = await app.importFiles([f], { where: 'main', at: Infinity, place: true });
        for (const r of rs) {
            if (r.type === 'subtitles') { showPanel('captions'); toast('Use "Import SRT / VTT" in Captions to place subtitles.', 'info'); }
            else if (r.type === 'lut') toast(`LUT "${r.name}" added. Pick it under Colour > LUT.`, 'success');
            else if (r.type === 'font') { toast(`Font "${r.name}" added. Pick it under Font > Yours.`, 'success'); app.emit('change'); }
            else if (r.id) media.push(r);
        }
    }
    if (media.length) store.persist().catch(() => {});
    return media;
};

async function importBundle(file) {
    let job = task('Opening the project file…');
    try {
        // read only the project first; nothing is written until the user has decided (Cancel leaves no trace)
        const r = await inspectProjectFile(file);
        const p = r.project;
        job.done(); job = null;
        // the same project is already in this browser: replace it with the file, or keep both
        const here = await store.listProjects().then((l) => l.find((x) => x.id === p.id)).catch(() => null);
        if (here) {
            const choice = await new Promise((res) => modal('This project is already in this browser', h('p', null,
                `"${here.name}" was last changed here on ${new Date(here.modified).toLocaleString()}. The file you opened is "${p.name}".`), {
                actions: [{ label: 'Cancel', onClick: () => res(null) }, { label: 'Keep both', onClick: () => res('both') }, { label: 'Replace with the file', primary: true, onClick: () => res('replace') }],
                onClose: () => res(null) }));
            if (!choice) return;
            if (choice === 'both') { p.id = uid('p'); p.name = `${p.name} (from file)`; }
        }
        job = task('Opening the project file…');
        await r.store({ onProgress: (f) => job.progress(f, `Copying the media into this browser: ${Math.round(f * 100)}%`) });
        job.done(); job = null;
        // replacing the project that is open: load the file straight over it (newProject would save the open copy first)
        if (app.p.id === p.id) { await app.load(p); await app.saveNow(); }
        else await app.newProject(p);
        store.persist().catch(() => {});
        toast(`Opened "${p.name}"${r.withMedia ? ` with ${r.media} media file${r.media === 1 ? '' : 's'}` : ''}. It is saved in this browser too.`, 'success', 5000);
    } catch (e) {
        if (job) job.done(e.message, 'error'); else toast(e.message, 'error', 12000);
    }
}

app.analyzeMusic = async (id) => {
    const t = toast('Analysing tempo, beats, key and sections…', 'info', 60000);
    try {
        const r = await app.audio.analyze(id, { sensitivity: 0.5 });
        if (r.error) throw new Error(r.error);
        app.commit('Analyse music', (q) => { const m = q.media[id]; if (!m) return; m.analysis.beats = r.beats; m.analysis.key = r.key; m.analysis.sections = r.sections; }, { remix: false });
        t.remove();
        toast(`${r.beats.bpm.toFixed(1)} BPM, ${r.key.key}, ${r.beats.times.length} beats${r.sections.length ? `, ${r.sections.length} sections` : ''}.`, 'success');
    } catch (e) { t.remove(); toast('Analysis failed: ' + e.message, 'error'); }
};

app.addMediaRange = (m, from) => app.commit(`Add ${m.name}`, (q) => {
    const c = app.clipForMedia(m);
    if (c.in !== undefined && m.duration) { c.in = from; c.out = Math.min(m.duration, from + 8); c.duration = c.out - c.in; }
    insertOnMain(q, [c], Infinity);
    app.sel = new Set([c.id]);
});

app.measureTextBoxes = () => preview.measureBoxes();

/* ---------------- events from panels / inspector ---------------- */
app.on('export', () => exportDialog(app));
app.on('projects', () => projectsDialog(app));
app.on('versions', () => versionsDialog(app));
app.on('loudness', () => loudnessDialog(app));
app.on('shortcuts', () => shortcutsDialog());
app.on('palette', () => openPalette(app));
app.on('capture', (o) => captureDialog(app, o || {}));
app.on('voiceover', () => voiceoverDialog(app));
app.on('beat-layout', async (id) => (await import('./src/ui/beat-layout.js')).beatLayoutDialog(app, id));
app.on('year-reel', async () => (await import('./src/ui/year-reel.js')).yearReelDialog(app));
app.on('fit-timeline', () => requestAnimationFrame(() => timeline.fit()));
app.on('tts', (id) => ttsDialog(app, id));
app.on('import', async () => { const fs = await pickFiles({ accept: ACCEPT }); if (fs.length) app.importAny(fs); });
app.on('split', () => timeline.splitAtPlayhead());
app.on('marker', () => app.commit('Marker', (q) => addMarker(q, app.T, { label: `M${q.markers.length + 1}` }), { remix: false }));
app.on('add-text', () => app.commit('Add text', (q) => { const c = createClip('text', { label: 'Text' }); c.anim.in = { type: 'pop', duration: 0.35 }; placeClip(q, c, app.T); app.sel = new Set([c.id]); }));
app.on('tool-run', async (k) => {
    const ids = [...new Set(app.p.clips.filter((c) => c.mediaId && app.p.media[c.mediaId]?.hasAudio).map((c) => c.mediaId))];
    if (k === 'silence') for (const id of ids) await removeSilence(app, id);
    if (k === 'fillers') for (const id of ids) removeFillers(app, id);
    if (k === 'hook') { showPanel('tools'); const r = await hookReport(app); toast(`Hook checklist: ${r.score}/100. Details under Tools.`, 'info', 5000); }
});
app.on('cutout', async ({ id, on }) => {
    app.commit(on ? 'Remove background' : 'Keep background', (q) => { const x = clipById(q, id); x.segment = { ...(x.segment || {}), enabled: on, threshold: x.segment?.threshold ?? 0.5 }; });
    if (on) {
        const t = toast('Loading the person segmenter (MediaPipe)…', 'info', 60000);
        try { const vm = await import('./src/ai/vision-models.js'); await vm.preload('selfie'); t.remove(); app.requestRender(); }
        catch (e) { t.remove(); toast('Could not load the segmenter: ' + e.message, 'error'); }
    }
});
app.on('auto-color', (id) => { const c = clipById(app.p, id); if (c) applyAutoColor(app, c).catch((e) => toast(e.message, 'error')); });
app.on('color-match', ({ id, x, y }) => {
    const others = app.p.clips.filter((c) => c.id !== id && ['video', 'image'].includes(c.kind));
    if (!others.length) { toast('Add another clip to match against.', 'info'); return; }
    menu(x, y, others.slice(0, 24).map((r) => ({ label: `${r.label || app.p.media[r.mediaId]?.name || r.kind} @ ${r.start.toFixed(1)} s`, icon: 'image', onClick: () => applyColorMatch(app, clipById(app.p, id), r).catch((e) => toast(e.message, 'error')) })));
});
app.on('import-lut', async (id) => {
    const [f] = await pickFiles({ accept: '.cube', multiple: false });
    if (!f) return;
    const r = await app.lib.importFile(f);
    if (r.type === 'lut') app.commit('LUT', (q) => { const c = clipById(q, id); if (c) c.grade.lut = { id: r.id, name: r.name, intensity: 1 }; });
});
app.on('extract-frame', async () => {
    const { exportStill } = await import('./src/export/exporter.js');
    const r = await exportStill(app.p, app.lib, app.T, { resolution: 1080 });
    download(r.blob, `${app.p.name}_${app.T.toFixed(2)}s.png`);
});
app.on('replace-media', async (id) => {
    const c = clipById(app.p, id);
    const [f] = await pickFiles({ accept: c.kind === 'audio' ? 'audio/*' : 'video/*,image/*', multiple: false });
    if (!f) return;
    const [m] = await app.importFiles([f], { place: false });
    if (!m || !m.id) return;
    if (c.slot) { app.emit('fill-slot-with', { slotId: id, mediaId: m.id }); return; }   // keeps the slot's length; pick the part first
    app.commit('Replace media', (q) => {
        const x = clipById(q, id);
        x.mediaId = m.id;
        if (m.kind === 'image') { x.kind = 'image'; x.in = 0; x.out = 0; }
        else if (m.duration) { const span = Math.min(x.out - x.in, m.duration); x.in = Math.min(x.in, m.duration - span); x.out = x.in + span; }
        relayout(q);
    });
});
/* beat slots and segments: pick the part of a clip before it goes in */
const slotUi = () => import('./src/ui/slot-filler.js');
app.on('fill-slots', async (id) => (await slotUi()).slotFillerDialog(app, id || null));
app.on('retrim-slot', async (id) => (await slotUi()).retrimSlot(app, id));
app.on('fill-slot-with', async ({ slotId, mediaId }) => { const m = app.p.media[mediaId]; if (m) (await slotUi()).fillSlotFrom(app, slotId, m); });
app.on('choose-segment', async (id) => {
    const c = clipById(app.p, id), m = c && app.p.media[c.mediaId];
    if (!m || m.kind !== 'video') return;
    if (c.slot) { app.emit('retrim-slot', id); return; }
    if (c.speed && c.speed.mode !== 'constant') { toast('This clip has a speed curve; change its part by slipping it on the timeline (Y).', 'info', 4000); return; }
    const { segmentPicker } = await import('./src/ui/segment-picker.js');
    const seg = await segmentPicker(app, m, { start: c.in, len: c.out - c.in, okLabel: 'Use this part', title: `Part of ${m.name} in this clip` });
    if (!seg) return;
    app.commit('Choose part', (q) => { const x = clipById(q, id); if (!x) return; x.in = seg.in; x.out = seg.out; retimeSnapped(q, x); relayout(q); });
});
app.on('trim-and-add', async ({ mediaId, where = 'main' }) => {
    const m = app.p.media[mediaId];
    if (!m || m.kind !== 'video') return;
    const { segmentPicker } = await import('./src/ui/segment-picker.js');
    const seg = await segmentPicker(app, m, { len: Math.min(m.duration, 3), okLabel: where === 'overlay' ? 'Add as overlay' : 'Add to the main track', title: `Choose the part of ${m.name}` });
    if (!seg) return;
    app.commit(`Add part of ${m.name}`, (q) => {
        const c = app.clipForMedia(m);
        c.in = seg.in; c.out = seg.out; c.duration = seg.out - seg.in;
        retimeSnapped(q, c);
        if (where === 'overlay') { c.transform.scale = 0.5; c.transform.fit = 'contain'; placeClip(q, c, app.T); }
        else insertOnMain(q, [c], Infinity);
        app.sel = new Set([c.id]);
    });
});
app.on('brand-save', async (id) => {
    const c = clipById(app.p, id);
    if (!c || !c.text) return;
    app.brand = app.brand || { fonts: [], colors: [], styles: [], logos: [] };
    app.brand.styles.push({ name: `${c.text.font} ${app.brand.styles.length + 1}`, text: deepClone({ ...c.text, content: '' }) });
    await store.set('brand', app.brand);
    toast('Saved to the brand kit (Text panel).', 'success');
});
app.on('analyze-music', (id) => app.analyzeMusic(id));
app.on('edit-text', () => { insp.classList.remove('is-collapsed'); setTimeout(() => inspEl.querySelector('.cl-text-input')?.focus(), 50); });
app.on('eyedropper', ({ id, path }) => {
    toast('Click the colour to key out in the preview.', 'info', 4000);
    preview.pickOnce(({ px }) => {
        const c = clipById(app.p, id);
        const saved = c.key.type;
        c.key.type = 'none';
        const rgb = preview.sampleColor(px[0], px[1]);
        c.key.type = saved;
        if (rgb) app.commit('Pick key colour', (q) => { const x = clipById(q, id); const parts = path.split('.'); let o = x; for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]]; o[parts[parts.length - 1]] = rgb; });
    });
});
app.on('pick-point', (cb, clipId) => {
    preview.pickOnce(({ px }) => {
        const uv = sourceUV(clipId, px);
        if (!uv) { toast('Click inside the video you want to track.', 'warn'); return; }
        cb(uv);
    });
});
app.on('tool', ({ tool, target, id }) => {
    if (tool === 'track' && target === 'mask') {
        toast('Click the subject the mask should follow.', 'info', 4000);
        preview.pickOnce(({ px }) => { const uv = sourceUV(id, px); if (uv) trackFrom(app, clipById(app.p, id), uv.u, uv.v, app.T, { mask: true }); });
    }
});

/** Canvas px of the preview plan -> source uv of a clip (inverse of the layer homography, crop and flips). */
function sourceUV(clipId, px) {
    const box = preview.comp && preview.comp.boxes.find((b) => b.clipId === clipId);
    if (!box) return null;
    const inv = mat3inv(box.H);
    if (!inv) return null;
    let [u, v, z] = applyH(inv, px[0], px[1]);
    if (!(z > 0) || u < 0 || u > 1 || v < 0 || v > 1) return null;
    const c = clipById(app.p, clipId);
    const t = c.transform, cr = t.crop || { l: 0, t: 0, r: 0, b: 0 };
    if (t.flipH) u = 1 - u;
    if (t.flipV) v = 1 - v;
    return { u: cr.l + u * (1 - cr.l - cr.r), v: cr.t + v * (1 - cr.t - cr.b) };
}

/* ---------------- clipboard ---------------- */
let clipBoard = null;
function copyClips() {
    const sel = app.selected();
    if (!sel.length) return;
    const t0 = Math.min(...sel.map((c) => c.start));
    clipBoard = sel.map((c) => ({ ...deepClone(c), _off: c.start - t0, _main: c.trackId === mainTrack(app.p).id }));
    toast(`Copied ${sel.length} clip(s).`, 'info', 1000);
}
function pasteClips() {
    if (!clipBoard) return;
    app.commit('Paste', (q) => {
        const made = [];
        const mains = clipBoard.filter((c) => c._main).map((c) => { const x = { ...deepClone(c), id: uid('c'), group: null, linkTo: null, transitionIn: null }; delete x._off; delete x._main; return x; });
        if (mains.length) { insertOnMain(q, mains, app.T); made.push(...mains); }
        for (const c of clipBoard.filter((x) => !x._main)) {
            const x = { ...deepClone(c), id: uid('c'), group: null, linkTo: null };
            const off = x._off; delete x._off; delete x._main;
            placeClip(q, x, app.T + off, trackById(q, c.trackId) ? c.trackId : undefined);
            made.push(x);
        }
        app.sel = new Set(made.map((c) => c.id));
    });
}

/* Keys and paste act inside the editor, or with focus parked on a wrapper around it: clicking the preview puts focus
   on the skip-link target .cl-app, which contains the editor but is not inside it. */
const inEditor = (tgt) => root.contains(tgt) || !!(tgt && tgt.contains && tgt.contains(root));

/* Paste: a copied link imports from it, copied files import, otherwise clips. */
document.addEventListener('paste', (e) => {
    const tgt = e.target;
    if (document.querySelector('.cl-modal-back')) return;
    if (tgt.matches && tgt.matches('input, textarea, select, [contenteditable]')) return;
    if (!inEditor(tgt)) return;
    const dt = e.clipboardData;
    const files = dt ? [...dt.files] : [];
    const text = dt ? dt.getData('text/plain').trim() : '';
    e.preventDefault();
    if (files.length) { app.importAny(files); return; }
    if (/^https?:\/\/\S+$/i.test(text)) { importLink(app, text); return; }
    pasteClips();
});

/* ---------------- keyboard ---------------- */
document.addEventListener('keydown', (e) => {
    if (document.querySelector('.cl-modal-back')) return;
    const tgt = e.target;
    if (tgt.matches && tgt.matches('input, textarea, select, [contenteditable]') && !(tgt.type === 'range' && e.key === ' ')) {
        if (e.key === 'Escape') tgt.blur();
        return;
    }
    if (!inEditor(tgt)) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    const fps = app.p.canvas.fps;
    const done = () => e.preventDefault();
    if (mod && k.toLowerCase() === 'z') { e.shiftKey ? app.redo() : app.undo(); return done(); }
    if (mod && k.toLowerCase() === 'y') { app.redo(); return done(); }
    if (mod && k.toLowerCase() === 'k') { openPalette(app); return done(); }
    if (mod && k.toLowerCase() === 'e') { exportDialog(app); return done(); }
    if (mod && e.shiftKey && k.toLowerCase() === 's') { app.saveToFile(true); return done(); }
    if (mod && k.toLowerCase() === 's') { app.saveNow(`Saved ${new Date().toLocaleTimeString()}`).then(() => toast('Version saved.', 'success', 1200)); return done(); }
    if (mod && k.toLowerCase() === 'd') { const ids = app.selected().map((c) => c.id); if (ids.length) app.commit('Duplicate', (q) => { app.sel = new Set(duplicateClips(q, ids).map((c) => c.id)); }); return done(); }
    if (mod && e.altKey && k.toLowerCase() === 'c') { const c = app.primary(); if (c) { app.attrClipboard = timeline.clipboardAttrs = copyAttributes(c); toast('Attributes copied', 'info', 1000); } return done(); }
    if (mod && e.altKey && k.toLowerCase() === 'v') { if (app.attrClipboard && app.sel.size) app.emit('paste-attributes', [...app.sel]); return done(); }
    if (mod && k.toLowerCase() === 'c') { copyClips(); return done(); }
    if (mod && k.toLowerCase() === 'v') return;   // handled by the paste event: clips, files or a link
    if (mod && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
        const fwd = e.code === 'BracketRight', op = e.shiftKey ? (fwd ? 'front' : 'back') : (fwd ? 'forward' : 'backward');
        const ids = app.selected().map((c) => c.id);
        if (ids.length) app.commit({ front: 'Bring to front', back: 'Send to back', forward: 'Bring forward', backward: 'Send backward' }[op], (q) => arrangeLayer(q, ids, op));
        return done();
    }
    if (mod && k.toLowerCase() === 'a') { app.select(app.p.clips.map((c) => c.id)); return done(); }
    if (mod) return;
    switch (k) {
        case ' ': case 'k': case 'K': app.toggle(); return done();
        case 'j': case 'J': app.shuttle(-1); return done();
        case 'l': case 'L': app.shuttle(1); return done();
        case 'ArrowLeft': e.shiftKey ? app.seek(app.T - 1) : app.step(-1); return done();
        case 'ArrowRight': e.shiftKey ? app.seek(app.T + 1) : app.step(1); return done();
        case 'Home': app.seek(0); return done();
        case 'End': app.seek(app.duration()); return done();
        case 's': case 'S': timeline.splitAtPlayhead(); return done();
        case 'Delete': case 'Backspace': timeline.deleteSel(e.shiftKey); return done();
        case 'Escape': app.select([]); return done();
        case 'm': case 'M': app.emit('marker'); return done();
        case 'b': case 'B': timeline.tapBeat(); return done();
        case 't': case 'T': app.emit('add-text'); return done();
        case 'f': case 'F': timeline.fit(); return done();
        case '+': case '=': timeline.zoomAt(1.4); return done();
        case '-': case '_': timeline.zoomAt(1 / 1.4); return done();
        case '?': shortcutsDialog(); return done();
        case '`': layout.focus(!layout.state.focus); return done();
        case '1': case '2': case '3': case '4': {
            // multicam live switching (D48): a cut on the program at the playhead, one undo step per press
            if (!angleGroup(app.p, app.T)) return;
            const n = +k, chk = checkSwitch(app.p, n, app.T);
            if (chk.error) { toast(chk.error, 'warn', 2200); return done(); }
            app.commit(`Angle ${n}`, (q) => switchAngle(q, n, app.T), { remix: false });
            preview.showAngle(n);
            return done();
        }
        case 'i': case 'I': { const c = app.primary(); if (c) app.commit('Trim start', (q) => trimClip(q, c.id, 'start', app.T)); return done(); }
        case 'o': case 'O': { const c = app.primary(); if (c) app.commit('Trim end', (q) => trimClip(q, c.id, 'end', app.T)); return done(); }
        default:
    }
});

/* ---------------- drag and drop ---------------- */
let dragDepth = 0;
const dropHint = h('div.cl-drop', null, icon('file-import', 'fa-2x'), h('p', null, 'Drop to import'));
shell.appendChild(dropHint);
shell.addEventListener('dragenter', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { dragDepth++; dropHint.classList.add('is-on'); e.preventDefault(); } });
shell.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
shell.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dropHint.classList.remove('is-on'); });
shell.addEventListener('drop', (e) => {
    e.preventDefault(); dragDepth = 0; dropHint.classList.remove('is-on');
    const files = [...(e.dataTransfer.files || [])];
    if (!files.length) return;
    const overTl = tlEl.contains(e.target);
    const slotEl = overTl && e.target.closest && e.target.closest('.cl-clip');
    const slot = slotEl && clipById(app.p, slotEl.dataset.id);
    if (slot && slot.slot) {     // a file dropped on a beat slot fills that slot
        app.importFiles(files.slice(0, 1), { place: false }).then(([m]) => { if (m && m.id && (m.kind === 'video' || m.kind === 'image')) app.emit('fill-slot-with', { slotId: slot.id, mediaId: m.id }); });
        return;
    }
    if (overTl) app.importFiles(files, { where: 'main', at: Infinity });
    else app.importAny(files);
});

/* ---------------- responsive bits ---------------- */
if (handheld()) { side.classList.add('is-collapsed'); insp.classList.add('is-collapsed'); }
tabBar.addEventListener('dblclick', () => side.classList.toggle('is-collapsed'));

/* ---------------- startup ---------------- */
(async function boot() {
    try {
        const [lastId, templates, brand] = await Promise.all([store.get('lastProject'), store.get('templates', []), store.get('brand', null)]);
        app.templates = templates || [];
        app.brand = brand || { fonts: [], colors: [], styles: [], logos: [] };
        await restoreFonts();
        const p = lastId ? await store.loadProject(lastId) : null;
        if (p && !validateProject(migrate(p)).some((x) => /main track|canvas/.test(x))) await app.load(p);
        else await app.load(createProject());
    } catch (e) {
        console.error(e);
        toast('Local storage is unavailable (private window?). Work will not be kept after you close the tab.', 'warn', 8000);
        await app.load(createProject()).catch(() => {});
    }
    syncTop();
    showPanel('media');
    if (!app.p.clips.length) timeline.fit();
    if (location.hash === '#year') app.emit('year-reel');        // a link straight to the year reel
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();

window.addEventListener('beforeunload', () => { app.saveNow(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') app.saveNow(); });
