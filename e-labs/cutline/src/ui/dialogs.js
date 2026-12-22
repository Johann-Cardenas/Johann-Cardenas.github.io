/* ============================================================
   Cutline — dialogs: export (presets, preflight, batch, formats,
   share), project library, version history, loudness report,
   keyboard shortcuts.
   ============================================================ */

import { h, icon, btn, clear, modal, select, toggle, slider, toast, download, promptBox, confirmBox, fmtBytes, pickFiles } from './dom.js';
import { EXPORT_PRESETS, DURATION_LIMITS, outputSize, recommendedBitrate, preflight, licenseCheck, SAFE_ZONES } from '../engine/platform.js';
import { ASPECTS, projectDuration, createProject } from '../engine/project.js';
import { toFCPXML } from '../engine/fcpxml.js';
import { layerBounds } from '../engine/geometry.js';
import { planFrame } from '../engine/frameplan.js';
import { store } from '../media/store.js';
import { uid, deepClone, shortDuration } from '../engine/util.js';
import { task, exportSegmenter } from '../ai/ops.js';
import { STARTERS } from '../engine/templates.js';

/* ---------------- export ---------------- */

const FORMATS = [
    ['mp4', 'Video (MP4)'], ['gif', 'Animated GIF'], ['png-seq', 'PNG sequence with alpha (ZIP)'], ['still', 'Still frame (PNG)'],
    ['wav', 'Audio (WAV)'], ['mp3', 'Audio (MP3)'], ['m4a', 'Audio (AAC .m4a)'], ['fcpxml', 'Final Cut Pro XML (.fcpxml)'], ['project', 'Project file without media (.cutline.zip)'], ['bundle', 'Project file with media (.cutline.zip)']
];

export async function exportDialog(app) {
    const p = app.p;
    // start from a preset with the project's own aspect: any other one reframes the picture
    const fitting = (k) => EXPORT_PRESETS[k] && EXPORT_PRESETS[k].aspect === p.canvas.aspect;
    const startPreset = fitting(p.export.preset) ? p.export.preset : (Object.keys(EXPORT_PRESETS).find(fitting) || 'custom');
    const st = app.exportUi = app.exportUi || { preset: startPreset, format: 'mp4', resolution: 1080, fps: 0, bitrate: 0, codec: 'avc', range: 'all', batch: new Set(), ai: false, a: 0, b: 0 };
    const caps = (await import('../export/exporter.js')).capabilities();
    const hevc = typeof VideoEncoder !== 'undefined' ? await VideoEncoder.isConfigSupported({ codec: 'hvc1.1.6.L123.B0', width: 1080, height: 1920, bitrate: 8e6, framerate: 30 }).then((r) => r.supported).catch(() => false) : false;
    const body = h('div.cl-export');
    const checks = h('div.cl-preflight', { 'aria-live': 'polite' }, h('p.cl-note', null, icon('spinner', 'fa-spin'), ' Checking…'));
    const draw = () => {
        const P = EXPORT_PRESETS[st.preset];
        const aspect = P ? P.aspect : p.canvas.aspect;
        const fps = st.fps || p.canvas.fps;    // the project's rate: a preset never converts it (24/25 -> 30 repeats frames)
        const { width: W, height: H } = outputSize(aspect, st.resolution);
        const mbps = st.bitrate || (recommendedBitrate(W, H, fps, P ? P.mbps : 16) / 1e6);
        const dur = projectDuration(p);
        const isVideo = ['mp4', 'gif', 'png-seq'].includes(st.format);
        clear(body).append(
            h('div.cl-form', null,
                h('label', null, 'Format'), select(FORMATS, st.format, (v) => { st.format = v; draw(); }),
                h('label', null, 'Preset'), select([...Object.entries(EXPORT_PRESETS).map(([k, v]) => [k, `${v.label} (${v.aspect}, ${v.resolution === 2160 ? '4K' : v.resolution + 'p'})`]), ['custom', `Project canvas (${p.canvas.aspect})`]], st.preset, (v) => { st.preset = v; const Q = EXPORT_PRESETS[v]; if (Q) { st.resolution = Q.resolution; st.fps = 0; st.bitrate = 0; } draw(); runChecks(); }),
                isVideo || st.format === 'still' ? [h('label', null, 'Resolution'), select([[720, '720p'], [1080, '1080p'], [1440, '2K (1440p)'], [2160, '4K (2160p)']], st.resolution, (v) => { st.resolution = +v; st.bitrate = 0; draw(); })] : null,
                st.format === 'mp4' || st.format === 'png-seq' ? [h('label', null, 'Frame rate'), select([[0, `${p.canvas.fps} fps (project)`], [24, '24'], [25, '25'], [30, '30'], [50, '50'], [60, '60']], st.fps, (v) => { st.fps = +v; st.bitrate = 0; draw(); })] : null,
                st.format === 'mp4' ? [h('label', null, 'Codec'), select([['avc', 'H.264 (most compatible)'], ...(hevc ? [['hevc', 'HEVC / H.265 (smaller)']] : [])], st.codec, (v) => { st.codec = v; })] : null,
                st.format === 'mp4' ? [h('label', null, 'Bitrate'), slider({ label: `${W}x${H}`, min: 2, max: 80, step: 0.5, value: mbps, unit: 'Mbps', onInput: (v) => { st.bitrate = v; } })] : null,
                ['mp4', 'gif', 'png-seq', 'wav', 'mp3', 'm4a'].includes(st.format) ? [h('label', null, 'Range'), select([['all', `Whole edit (${shortDuration(dur)})`], ['markers', 'Between the first two markers'], ['playhead', 'From the playhead to the end']], st.range, (v) => { st.range = v; })] : null),
            isVideo && aspect !== p.canvas.aspect ? h('p.cl-note.cl-warn', null, icon('exclamation-triangle'), ` This preset is ${aspect}; the project is ${p.canvas.aspect}. The picture will be reframed and will not match the preview. Choose "Project canvas" to export exactly what you see.`) : null,
            isVideo && st.fps && st.fps !== p.canvas.fps && !(st.fps % p.canvas.fps === 0) ? h('p.cl-note.cl-warn', null, icon('exclamation-triangle'), ` ${st.fps} fps from a ${p.canvas.fps} fps project repeats or drops frames at regular intervals (judder). Keep the project rate for smooth motion.`) : null,
            st.format === 'mp4' ? h('div.cl-batch', null, h('div.cl-sub', null, 'Also export'), h('div.cl-row', null, Object.keys(ASPECTS).filter((a) => a !== aspect).map((a) => toggle(a, st.batch.has(a), (on) => (on ? st.batch.add(a) : st.batch.delete(a)))))) : null,
            st.format === 'mp4' ? toggle('This video contains AI-generated or AI-altered content', st.ai, (on) => { st.ai = on; }, { title: 'Written into the file\'s comment and reminds you to switch on the platform\'s AI label when posting' }) : null,
            h('div.cl-sub', null, 'Checks'), checks,
            h('p.cl-note', null, caps.webcodecs ? 'Every frame is rendered and encoded one by one (not recorded in real time), and the file is checked for every frame before you get it. You can keep editing or switch tabs; progress shows in the corner.' : 'This browser has no WebCodecs encoder: Cutline records the canvas in real time with MediaRecorder instead (WebM or MP4, whichever it offers).'));
    };
    const runChecks = async () => {
        clear(checks).append(h('p.cl-note', null, icon('spinner', 'fa-spin'), ' Checking…'));
        const P = EXPORT_PRESETS[st.preset];
        const platform = P && P.limit ? P.limit : null;
        let loud = null;
        try { const r = await app.audio.report(p, projectDuration(p)); loud = r.report; } catch { /* no audio */ }
        const boxes = platform && SAFE_ZONES[platform] ? app.measureTextBoxes() : [];
        const items = preflight(p, { platform, loudness: loud, textBoxes: boxes, account: app.settings.account });
        clear(checks).append(
            loud && Number.isFinite(loud.integrated) ? h('p.cl-note', null, `Mix before normalization: ${loud.integrated.toFixed(1)} LUFS integrated, true peak ${loud.truePeak.toFixed(1)} dBTP${p.mix.normalize ? `; export is normalized to ${p.mix.target} LUFS / ${p.mix.truePeak} dBTP` : ''}.`) : null,
            h('ul.cl-checklist', null, items.map((it) => h('li', { class: it.level }, icon({ error: 'times-circle', warn: 'exclamation-triangle', info: 'info-circle', ok: 'check-circle' }[it.level]), h('span', null, it.msg),
                it.clipId ? h('button.cl-linkbtn', { type: 'button', onclick: () => { app.select([it.clipId]); } }, 'Select') : null))),
            platform && DURATION_LIMITS[platform] ? h('p.cl-note', null, `${DURATION_LIMITS[platform].label}: up to ${Math.round(DURATION_LIMITS[platform].max / 60)} min. ${DURATION_LIMITS[platform].note} (checked ${DURATION_LIMITS[platform].checked}).`) : null,
            h('div.cl-row', null, h('span.cl-note', null, 'Account type:'), select([['personal', 'Personal / creator'], ['business', 'Business']], app.settings.account, (v) => { app.settings.account = v; runChecks(); })));
    };
    draw();
    const m = modal('Export', body, {
        wide: true,
        actions: [
            { label: 'Close', onClick: () => {} },
            { label: 'Export', primary: true, icon: 'download', onClick: () => { startExport(app, st); } }
        ]
    });
    runChecks();
    return m;
}

function rangeFor(app, st) {
    const dur = projectDuration(app.p);
    if (st.range === 'playhead') return [Math.min(app.T, dur - 0.1), dur];
    if (st.range === 'markers' && app.p.markers.length >= 2) return [app.p.markers[0].t, app.p.markers[1].t];
    return [0, dur];
}

/** What the export read from the clips: exact decoder or the browser's player, and any repeated source frame. */
function sourceNote(app, st) {
    if (!st || !(st.codec + st.element)) return null;
    const name = (id) => (app.p.media[id] && app.p.media[id].name) || 'a clip';
    if (st.repeated) {
        // what was asked for and what came back, per file: the details a bug report needs (see sourceDetails)
        const details = sourceDetails(app, st);
        console.warn('Cutline export: source frames misread', details);
        const offs = (st.repeatedAt || []).filter((r) => r.offMs !== null).map((r) => r.offMs);
        return h('div', null,
            h('p.cl-note.cl-warn', null, icon('exclamation-triangle'),
                ` ${st.repeated} source frame${st.repeated === 1 ? ' was' : 's were'} repeated (in ${st.repeatedIn.map(name).join(', ')}), so motion there is not smooth.` +
                (st.fallbacks.length ? ` ${st.fallbacks.map((f) => `${name(f.mediaId)}: ${f.why}`).join('; ')}.` : '') +
                (offs.length ? ` Decoder frame vs. file: ${offs.slice(0, 6).map((o) => `${o > 0 ? '+' : ''}${o} ms`).join(', ')}.` : '') +
                ' Copy the details for the bug report.'),
            btn('Copy details', async () => {
                const text = JSON.stringify(details, null, 1);
                try { await navigator.clipboard.writeText(text); toast('Export details copied', 'ok'); }
                catch { download(new Blob([text], { type: 'application/json' }), 'cutline-export-details.json'); }
            }, { icon: 'clipboard', title: 'Per-file timing tables and the first misread frames, as JSON' }));
    }
    const held = st.held ? h('p.cl-note', null, icon('info-circle'),
        ` ${st.held} frame${st.held === 1 ? '' : 's'} repeat the one before because the clip itself has no frame there (${st.heldIn.map(name).join(', ')}). ` +
        'Phones record fewer frames in low light (on an iPhone: the Auto FPS setting under Settings > Camera > Record Video); the export matches the original.') : null;
    if (held) return h('div', null, st.element ? sourceNote(app, { ...st, held: 0 }) : h('p.cl-note.cl-ok', null, icon('check-circle'), ` Every source frame read exactly (${st.codec} frames).`), held);
    if (st.element) return h('p.cl-note', null, icon('info-circle'),
        ` ${st.element} of ${st.codec + st.element} source frames were read through the browser's player, which is slower but still frame-exact (${st.fallbacks.map((f) => `${name(f.mediaId)}: ${f.why}`).join('; ')}).`);
    return h('p.cl-note.cl-ok', null, icon('check-circle'), ` Every source frame read exactly (${st.codec} frames, no repeats).`);
}

/** Export source stats with clip names in place of media ids, for a bug report. */
function sourceDetails(app, st) {
    const name = (id) => (app.p.media[id] && app.p.media[id].name) || id;
    const files = {};
    for (const [id, f] of Object.entries(st.files || {})) files[name(id)] = f;
    return {
        app: 'Cutline', browser: navigator.userAgent, fps: app.p.canvas.fps,
        read: { exact: st.codec, player: st.element, misread: st.repeated, held: st.held },
        fallbacks: st.fallbacks.map((f) => ({ file: name(f.mediaId), why: f.why })),
        misreads: (st.repeatedAt || []).map((r) => ({ ...r, mediaId: undefined, file: name(r.mediaId) })),
        files
    };
}

async function startExport(app, st) {
    const p = deepClone(app.p);
    const P = EXPORT_PRESETS[st.preset];
    const aspect = P ? P.aspect : p.canvas.aspect;
    const fps = st.fps || p.canvas.fps;
    const range = rangeFor(app, st);
    const name = p.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'cutline';
    const ex = await import('../export/exporter.js');
    if (st.format === 'project') { app.saveToFile(false); return; }
    if (st.format === 'fcpxml') {
        const names = Object.fromEntries(Object.values(p.media).map((m) => [m.id, m.name]));
        download(new Blob([toFCPXML(p, { fileNames: names })], { type: 'application/xml' }), `${name}.fcpxml`);
        toast('FCPXML written. Put the media files in the same folder and relink them in Final Cut Pro or DaVinci Resolve.', 'info', 7000);
        return;
    }
    if (st.format === 'bundle') { app.saveToFile(true); return; }
    const job = task('Preparing export…');
    // hand the hardware decoders to the export: paused preview elements and exact-frame lanes each hold one,
    // and a machine has only a few (the preview reloads what it needs on the next frame)
    if (app.playing) app.pause();
    if (app.sources && app.sources.releaseAll) app.sources.releaseAll();
    // keep the screen on: a sleeping screen hides the page and the browser slows it down
    let wake = null;
    try { wake = navigator.wakeLock ? await navigator.wakeLock.request('screen') : null; } catch { /* not allowed: fine */ }
    try {
        const needsMix = ['mp4', 'gif', 'png-seq', 'wav', 'mp3', 'm4a'].includes(st.format);
        const mix = needsMix ? await app.audio.fullMix(p, projectDuration(p), p.mix.normalize).catch(() => null) : null;
        const cutout = p.clips.some((c) => c.segment && c.segment.enabled) ? await exportSegmenter() : null;
        const prog = (label) => (e) => job.progress(e.total ? e.done / e.total : 0, `${label}: ${e.stage}${e.total ? ` ${e.done}/${e.total}` : ''}${e.eta !== undefined ? `, ${Math.ceil(e.eta)} s left` : ''}`);
        const results = [];
        if (st.format === 'mp4') {
            const aspects = [aspect, ...st.batch];
            for (const a of aspects) {
                const comment = `Made with Cutline (johann-cardenas.github.io e-labs).${st.ai ? ' Contains AI-generated or AI-altered content.' : ''}${licenseCheck(p, {}).commercialOK ? '' : ' Contains personal-use assets.'}`;
                const r = await ex.exportVideo(p, app.lib, { aspect: a, resolution: st.resolution, fps, bitrate: st.bitrate ? st.bitrate * 1e6 : null, codec: st.codec, range, mix, cutout, comment, signal: job.signal, onProgress: prog(`${a}`) });
                results.push({ ...r, name: `${name}_${a.replace(':', 'x')}.${r.ext}` });
            }
        } else if (st.format === 'gif') {
            const r = await ex.exportGIF(p, app.lib, { aspect, width: Math.min(540, outputSize(aspect, st.resolution).width), fps: 12, range, mix, cutout, signal: job.signal, onProgress: prog('GIF') });
            results.push({ ...r, name: `${name}.gif` });
        } else if (st.format === 'png-seq') {
            const r = await ex.exportPNGSequence(p, app.lib, { aspect, resolution: Math.min(st.resolution, 1080), fps, range, mix, cutout, signal: job.signal, onProgress: prog('PNG') });
            results.push({ ...r, name: `${name}_png.zip` });
        } else if (st.format === 'still') {
            const r = await ex.exportStill(p, app.lib, app.T, { aspect, resolution: st.resolution, cutout, mix });
            results.push({ ...r, name: `${name}_${app.T.toFixed(2)}s.png` });
        } else if (st.format === 'wav' || st.format === 'm4a' || st.format === 'mp3') {
            if (!mix) throw new Error('There is no sound in this edit.');
            const r = await ex.exportAudio(mix, { format: st.format, range, signal: job.signal, onProgress: (f) => job.progress(f, `MP3: ${Math.round(f * 100)}%`) });
            results.push({ ...r, name: `${name}.${r.ext}` });
        }
        job.done();
        resultDialog(app, results);
    } catch (e) {
        console.error(e);
        job.done(/cancel/i.test(e.message) ? 'Export cancelled.' : 'Export failed: ' + e.message, /cancel/i.test(e.message) ? 'info' : 'error');
    } finally {
        if (wake) wake.release().catch(() => {});
    }
}

function resultDialog(app, results) {
    const rows = results.map((r) => {
        const file = new File([r.blob], r.name, { type: r.blob.type });
        const url = URL.createObjectURL(r.blob);
        const canShare = navigator.canShare && navigator.canShare({ files: [file] });
        return h('div.cl-result', null,
            r.blob.type.startsWith('video') ? h('video', { src: url, controls: true, playsinline: true, muted: true, class: 'cl-result__video' }) : r.blob.type.startsWith('image') ? h('img', { src: url, alt: 'Export preview', class: 'cl-result__video' }) : null,
            h('div', null,
                h('strong', null, r.name),
                h('p.cl-note', null, `${fmtBytes(r.blob.size)}${r.width ? `, ${r.width}x${r.height}` : ''}${r.fps ? ` @ ${r.fps} fps` : ''}${r.codec ? `, ${r.codec}` : ''}${r.audioCodec ? ` + ${r.audioCodec}` : ''}${r.method ? ` (${r.method}` : ''}${r.seconds ? `, ${r.seconds.toFixed(1)} s` : ''}${r.method ? ')' : ''}`),
                r.checked ? h('p.cl-note.cl-ok', null, icon('check-circle'), ` All ${r.frames} frames encoded, each at its own time${r.encoder ? ` (${r.encoder}${r.bitrate ? `, up to ${(r.bitrate / 1e6).toFixed(1)} Mbps` : ''})` : ''}.`) : null,
                sourceNote(app, r.sources),
                r.retried ? h('p.cl-note', null, `The hardware encoder failed (${r.retried}); this file was encoded again in software.`) : null,
                r.method && /real time/i.test(r.method) ? h('p.cl-note.cl-warn', null, icon('exclamation-triangle'), ' Recorded in real time: frames can be dropped if the computer is busy. Use Chrome or Edge for frame-exact export.') : null,
                h('div.cl-row', null,
                    btn('Download', () => download(r.blob, r.name), { icon: 'download', primary: true }),
                    canShare ? btn('Share…', () => navigator.share({ files: [file], title: app.p.name }).catch(() => {}), { icon: 'share-alt', title: 'Opens the system share sheet; on a phone, TikTok, Instagram and YouTube appear there if installed' }) : null)));
    });
    modal('Export finished', h('div', null, rows, h('p.cl-note', null, 'Cutline does not post for you (that needs each platform\'s developer API and your login). Share or upload the file in the platform\'s app, where you also set the cover, the caption and any AI-content label.')), { wide: true });
}

/* ---------------- project library ---------------- */

export async function projectsDialog(app) {
    const list = await store.listProjects();
    const st = { sort: 'modified', q: '' };
    const grid = h('div.cl-projects');
    const draw = () => {
        const q = st.q.toLowerCase();
        const items = list.filter((x) => !q || x.name.toLowerCase().includes(q)).sort((a, b) => st.sort === 'name' ? a.name.localeCompare(b.name) : st.sort === 'duration' ? b.duration - a.duration : b.modified - a.modified);
        clear(grid).append(...items.map((x) => h('div.cl-project', { class: x.id === app.p.id ? 'is-current' : '' },
            h('button.cl-project__thumb', { type: 'button', title: 'Open', onclick: async () => { m.close(); await app.saveNow(); const pj = await store.loadProject(x.id); if (pj) app.load(pj); } },
                x.thumb ? h('img', { src: x.thumb, alt: '' }) : icon('film', 'fa-2x')),
            h('div.cl-project__meta', null, h('strong', null, x.name), h('span.cl-note', null, `${x.aspect || ''} · ${shortDuration(x.duration || 0)} · ${new Date(x.modified).toLocaleString()}`)),
            h('div.cl-row', null,
                btn('', async () => { const n = await promptBox('Rename', x.name); if (n) { await store.renameProject(x.id, n); x.name = n; if (x.id === app.p.id) app.commit('Rename project', (q2) => { q2.name = n; }, { remix: false }); draw(); } }, { icon: 'i-cursor', title: 'Rename' }),
                btn('', async () => { const pj = await store.loadProject(x.id); if (!pj) return; pj.id = uid('p'); pj.name = `${pj.name} (copy)`; await store.saveProject(pj, x.thumb); list.unshift({ ...x, id: pj.id, name: pj.name, modified: Date.now() }); draw(); }, { icon: 'clone', title: 'Duplicate' }),
                btn('', async () => { if (x.id === app.p.id) { toast('That project is open.', 'warn'); return; } if (await confirmBox('Delete project', `Delete "${x.name}" and its version history? Media files stay until you clean up.`, 'Delete')) { await store.deleteProject(x.id); list.splice(list.indexOf(x), 1); draw(); } }, { icon: 'trash-alt', title: 'Delete' })))));
        if (!items.length) grid.appendChild(h('p.cl-note', null, 'No projects yet.'));
    };
    const search = h('input.cl-input', { type: 'search', placeholder: 'Search projects' });
    search.addEventListener('input', () => { st.q = search.value; draw(); });
    const m = modal('Projects', h('div', null,
        h('div.cl-row', null,
            h('div.cl-chips', null, Object.entries(STARTERS).map(([k, S]) => h('button.cl-chip', { type: 'button', onclick: async () => { m.close(); await app.newProject(S.make()); } }, icon('plus'), ' ', S.label))),
            h('span.cl-grow'),
            btn('Open a project file…', async () => { const [f] = await pickFiles({ accept: '.json,.cutline,.zip', multiple: false }); if (f) { m.close(); app.importAny([f]); } }, { icon: 'folder-open' }),
            btn('Save current to a file…', () => { m.close(); app.saveToFile(true); }, { icon: 'save', title: 'Project + media in one .cutline.zip, to keep it safe outside this browser' })),
        h('div.cl-row', null, search, select([['modified', 'Recent'], ['name', 'Name'], ['duration', 'Length']], st.sort, (v) => { st.sort = v; draw(); })),
        grid,
        h('p.cl-note', null, 'Projects and media live in this browser\'s storage on this device. Export a project + media ZIP to move or back one up.')), { wide: true });
    draw();
}

/* ---------------- version history ---------------- */

export async function versionsDialog(app) {
    const snaps = await store.listSnapshots(app.p.id);
    const body = h('div', null,
        h('div.cl-row', null, btn('Save a version now', async () => { const l = await promptBox('Version name', `Version ${new Date().toLocaleTimeString()}`); if (l) { await app.saveNow(l); m.close(); versionsDialog(app); } }, { icon: 'save', primary: true })),
        snaps.length ? h('ul.cl-versions', null, snaps.map((s) => h('li', null,
            h('span', null, new Date(s.time).toLocaleString()), h('span.cl-pill', null, s.label), h('span.cl-note', null, fmtBytes(s.size)), h('span.cl-grow'),
            btn('Restore', async () => {
                const pj = await store.getSnapshot(s.sid);
                if (!pj) return;
                await app.saveNow('Before restore');
                const keepMedia = app.p.media;
                pj.media = { ...keepMedia, ...pj.media };
                m.close();
                await app.load(pj);
                toast(`Restored the version from ${new Date(s.time).toLocaleTimeString()}. The state before it is saved as "Before restore".`, 'success', 6000);
            }, { icon: 'history' })))) : h('p.cl-note', null, 'No saved versions yet. Cutline keeps an automatic version every 3 minutes while you edit, up to 30.'));
    const m = modal('Version history', body, { wide: false });
}

/* ---------------- loudness ---------------- */

export async function loudnessDialog(app) {
    const m = modal('Loudness', h('p.cl-note', null, icon('spinner', 'fa-spin'), ' Measuring (ITU-R BS.1770-4)…'));
    try {
        const r = await app.audio.report(app.p, projectDuration(app.p));
        const L = r.report;
        clear(m.body).append(h('table.cl-table', null,
            h('tr', null, h('th', null, 'Integrated'), h('td', null, Number.isFinite(L.integrated) ? `${L.integrated.toFixed(1)} LUFS` : 'silent')),
            h('tr', null, h('th', null, 'True peak'), h('td', null, `${L.truePeak.toFixed(1)} dBTP`)),
            h('tr', null, h('th', null, 'Loudness range'), h('td', null, `${(L.range || 0).toFixed(1)} LU`)),
            h('tr', null, h('th', null, 'Short-term max'), h('td', null, Number.isFinite(L.shortTermMax) ? `${L.shortTermMax.toFixed(1)} LUFS` : '-'))),
        h('p.cl-note', null, `This is the mix before export normalization. With normalization on, the export is brought to ${app.p.mix.target} LUFS integrated and limited at ${app.p.mix.truePeak} dBTP (4x oversampled true peak).`));
    } catch (e) { clear(m.body).append(h('p', null, 'No audio to measure.')); }
}

/* ---------------- shortcuts ---------------- */

export const SHORTCUTS = [
    ['Space / K', 'Play / pause'], ['L / J', 'Play forward / backward; press again for 2x, 4x'], ['Click the time', 'Type a time to jump: 12.5, 1:04, 1:04.15 (frames), 90f, +2'], ['Left / Right', 'Previous / next frame'], ['Shift+Left / Right', 'Back / forward 1 s'],
    ['Home / End', 'Start / end'], ['S', 'Split at the playhead'], ['Delete', 'Delete selection'], ['Shift+Delete', 'Ripple delete'],
    ['Ctrl+S', 'Save in this browser (and keep a version)'], ['Ctrl+Shift+S', 'Save the project to a file, with media'], ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'], ['Ctrl+D', 'Duplicate'], ['Ctrl+C / Ctrl+V', 'Copy / paste clips (paste a link or a file to import it)'], ['Ctrl+] / Ctrl+[', 'Bring forward / send backward'], ['Ctrl+Shift+] / [', 'Bring to front / send to back'], ['Ctrl+Alt+C / V', 'Copy / paste attributes'],
    ['Ctrl+A', 'Select all'], ['Esc', 'Clear selection'], ['M', 'Add marker'], ['B', 'Tap a beat'], ['T', 'Add text'], ['I / O', 'Trim clip start / end to the playhead'], ['1 - 4', 'Multicam: cut the program to that angle (after Sync by audio)'],
    ['+ / -', 'Zoom the timeline'], ['Ctrl+K', 'Command palette'], ['Ctrl+E', 'Export'], ['F', 'Fit the timeline'], ['?', 'This list'], ['`', 'Focus on the video (hide panels, fold the timeline)'],
    ['Alt+wheel on the preview', 'Scale the selected layer'], ['Pinch (touch)', 'Zoom the timeline / scale and rotate a layer']
];

export function shortcutsDialog() {
    modal('Keyboard shortcuts', h('div', null,
        h('table.cl-table.cl-keys', null, SHORTCUTS.map(([k, v]) => h('tr', null, h('th', null, h('kbd', null, k)), h('td', null, v)))),
        h('p.cl-note', null, 'Cutline v1.8. Everything stays in this browser; nothing is uploaded. ', h('a', { href: 'features.html' }, 'What is built and what is not'), '.')));
}
