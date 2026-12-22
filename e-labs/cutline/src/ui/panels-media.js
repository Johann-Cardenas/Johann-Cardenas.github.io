/* Cutline — Media panel: import, bins, tags, favourites, licence,
   smart search (names, tags, notes, spoken words), relink, cleanup. */

import { h, icon, btn, iconBtn, clear, menu, promptBox, toast, pickFiles, fmtBytes, select, modal, toggle } from './dom.js';
import { LICENSE_SOURCES } from '../engine/platform.js';
import { shortDuration } from '../engine/util.js';
import { store } from '../media/store.js';
import { classifyLink, fetchLink } from '../media/link.js';
import { emptySlots } from '../engine/beatplan.js';

export const ACCEPT = 'video/*,image/*,audio/*,.srt,.vtt,.cube,.ttf,.otf,.woff,.woff2,.cutline,.json,.zip,.gif,.mkv,.mov,.m4a,.wav,.mp3,.ogg,.webm,.flac,.aac,.opus';
const TAG_COLORS = ['#ef4444', '#f59e0b', '#10b981', '#22d3d1', '#6366f1', '#e5e7eb'];

export function mediaPanel(app, root) {
    const st = app.mediaUi = app.mediaUi || { q: '', filter: 'all', folder: '' };
    const p = app.p;
    const list = Object.values(p.media);
    const used = new Set(p.clips.map((c) => c.mediaId).filter(Boolean));
    const folders = [...new Set(list.map((m) => m.folder).filter(Boolean))].sort();
    const q = st.q.trim().toLowerCase();
    const shown = list.filter((m) => {
        if (st.filter === 'fav' && !m.favorite) return false;
        if (st.filter === 'unused' && used.has(m.id)) return false;
        if (['video', 'image', 'audio'].includes(st.filter) && m.kind !== st.filter && !(st.filter === 'image' && m.kind === 'gif')) return false;
        if (st.folder && m.folder !== st.folder) return false;
        if (!q) return true;
        const hay = [m.name, m.note, m.folder, ...(m.tags || [])].join(' ').toLowerCase();
        if (hay.includes(q)) return true;
        const tr = m.analysis && m.analysis.transcript;
        return !!(tr && tr.words.some((w) => w.w.toLowerCase().includes(q)));
    }).sort((a, b) => (b.favorite - a.favorite) || b.created - a.created);

    const search = h('input.cl-input', { type: 'search', placeholder: 'Search media', title: 'Names, tags, notes and spoken words', value: st.q, 'aria-label': 'Search media' });
    search.addEventListener('input', () => { st.q = search.value; clearTimeout(st.t); st.t = setTimeout(() => app.emit('panel-refresh'), 160); });

    const top = h('div.cl-panel__top', null,
        h('div.cl-row', null,
            btn('Import', async () => { const fs = await pickFiles({ accept: ACCEPT }); if (fs.length) app.importAny(fs); }, { icon: 'file-import', primary: true }),
            h('span.cl-grow'),
            iconBtn('video', 'Record with the camera (multi-segment, teleprompter, timer)', () => app.emit('capture')),
            iconBtn('microphone', 'Record a voiceover at the playhead', () => app.emit('voiceover'))),
        linkRow(app),
        search,
        h('div.cl-chips', null, [['all', 'All'], ['video', 'Video'], ['image', 'Images'], ['audio', 'Audio'], ['fav', 'Favourites'], ['unused', 'Unused']].map(([k, l]) =>
            h('button.cl-chip', { type: 'button', 'aria-pressed': st.filter === k ? 'true' : 'false', onclick: () => { st.filter = k; app.emit('panel-refresh'); } }, l))),
        folders.length ? select([['', 'All folders'], ...folders.map((f) => [f, f])], st.folder, (v) => { st.folder = v; app.emit('panel-refresh'); }, { title: 'Folder (bin)' }) : null);

    const grid = h('div.cl-media-grid', { role: 'list' });
    for (const m of shown) grid.appendChild(card(app, m, used.has(m.id), q));
    if (!list.length) grid.appendChild(h('p.cl-note.cl-media-none', { title: 'Files stay in this browser (IndexedDB). Nothing is uploaded.' }, 'No media yet.'));
    else if (!shown.length) grid.appendChild(h('p.cl-note', null, 'Nothing matches.'));

    const foot = h('div.cl-panel__foot', null,
        btn('Clean up', () => cleanup(app), { icon: 'broom', title: 'Remove media that no clip uses, and free browser storage' }),
        h('span.cl-grow'),
        h('span.cl-note', { id: 'cl-storage' }, ''));
    store.estimate().then((e) => { const el = foot.querySelector('#cl-storage'); if (el && e) el.textContent = `${fmtBytes(e.usage || 0)} used`; }).catch(() => {});
    clear(root).append(top, grid, foot);
}

function card(app, m, isUsed, q) {
    const thumb = h('div.cl-media__thumb');
    const bmp = app.lib.thumb(m.id) || app.lib.images.get(m.id);
    const cover = (ctx, b) => { const s = Math.max(160 / b.width, 90 / b.height); ctx.clearRect(0, 0, 160, 90); ctx.drawImage(b, (160 - b.width * s) / 2, (90 - b.height * s) / 2, b.width * s, b.height * s); };
    if (bmp) {
        const cv = h('canvas', { width: 160, height: 90 });
        const ctx = cv.getContext('2d');
        cover(ctx, bmp);
        thumb.appendChild(cv);
        if (m.kind === 'video' && m.duration) {
            // skimming: the pointer's position across the thumbnail is the time in the clip (filmstrip frames)
            const head = h('span.cl-media__skim', { 'aria-hidden': 'true' });
            thumb.appendChild(head);
            thumb.addEventListener('pointerenter', () => app.lib.filmstrip(m));
            thumb.addEventListener('pointermove', (e) => {
                if (e.pointerType === 'touch') return;
                const r = thumb.getBoundingClientRect(), f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
                const b = app.lib.stripAt(m.id, f * m.duration);
                if (b) cover(ctx, b);
                head.style.left = `${f * 100}%`;
                thumb.classList.add('is-skim');
            });
            thumb.addEventListener('pointerleave', () => { cover(ctx, app.lib.thumb(m.id) || bmp); thumb.classList.remove('is-skim'); });
        }
    } else if (m.kind === 'audio') {
        const pk = app.lib.peaks.get(m.id);
        const cv = h('canvas', { width: 160, height: 90 });
        if (pk) { const ctx = cv.getContext('2d'); ctx.fillStyle = '#818cf8'; const n = pk.length / 2; for (let x = 0; x < 160; x++) { const i = Math.floor((x / 160) * n); const a = Math.max(-pk[2 * i], pk[2 * i + 1]); ctx.fillRect(x, 45 - a * 40, 1, Math.max(1, a * 80)); } }
        thumb.appendChild(cv);
    } else thumb.appendChild(icon(m.kind === 'video' ? 'film' : 'image', 'fa-2x'));
    const badges = h('div.cl-media__badges', null,
        m.colorTag ? h('span.cl-dot', { style: { background: m.colorTag } }) : null,
        m.favorite ? icon('star') : null,
        m.missing ? h('span.cl-badge.cl-badge--warn', { title: 'File missing: relink' }, icon('unlink')) : null,
        m.license && m.license.commercial === false ? h('span.cl-badge', { title: 'Personal use only' }, icon('user-lock')) : null,
        m.analysis?.transcript ? h('span.cl-badge', { title: 'Transcribed' }, icon('closed-captioning')) : null,
        m.analysis?.beats ? h('span.cl-badge', { title: `${Math.round(m.analysis.beats.bpm)} BPM` }, `${Math.round(m.analysis.beats.bpm)}`) : null,
        isUsed ? null : h('span.cl-badge', { title: 'Not on the timeline' }, 'unused'));
    let hit = null;
    if (q && m.analysis?.transcript) {
        const w = m.analysis.transcript.words.find((x) => x.w.toLowerCase().includes(q));
        if (w) hit = h('button.cl-linkbtn.cl-media__hit', { type: 'button', title: 'Add from this word', onclick: (e) => { e.stopPropagation(); app.addMediaRange(m, Math.max(0, w.s - 1)); } }, `"…${w.w}…" at ${w.s.toFixed(1)} s`);
    }
    const el = h('div.cl-media', { role: 'listitem', tabindex: '0', title: `${m.name}\n${m.width ? m.width + 'x' + m.height + ' ' : ''}${m.duration ? shortDuration(m.duration) : ''}${m.note ? '\n' + m.note : ''}` },
        thumb, badges,
        h('div.cl-media__meta', null, h('span.cl-media__name', null, m.name), m.duration ? h('span.cl-media__dur', null, shortDuration(m.duration)) : null),
        hit,
        h('div.cl-media__actions', null,
            m.kind !== 'audio' ? iconBtn('plus', m.kind === 'gif' ? 'Add as overlay' : 'Add to the main track', (e) => { e.stopPropagation(); app.addMedia(m, 'main', Infinity); }) : iconBtn('plus', 'Add at the playhead', (e) => { e.stopPropagation(); app.addMedia(m, 'audio', app.T); }),
            m.kind !== 'audio' ? iconBtn('layer-group', 'Add as overlay at the playhead', (e) => { e.stopPropagation(); app.addMedia(m, 'overlay', app.T); }) : null,
            iconBtn('ellipsis-h', 'More', (e) => { e.stopPropagation(); mediaMenu(app, m, e.clientX, e.clientY); })));
    if (m.kind === 'video' || m.kind === 'image') {     // drag onto a beat slot (or anywhere on the timeline)
        el.draggable = true;
        el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-cutline-media', m.id); e.dataTransfer.effectAllowed = 'copy'; });
    }
    el.addEventListener('dblclick', () => app.addMedia(m, m.kind === 'audio' ? 'audio' : 'main', m.kind === 'audio' ? app.T : Infinity));
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); mediaMenu(app, m, e.clientX, e.clientY); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') app.addMedia(m, m.kind === 'audio' ? 'audio' : 'main', m.kind === 'audio' ? app.T : Infinity); });
    return el;
}

function edit(app, id, label, fn) { app.commit(label, (q) => fn(q.media[id]), { remix: false }); }

export function mediaMenu(app, m, x, y) {
    const items = [
        { label: 'Rename…', icon: 'i-cursor', onClick: async () => { const n = await promptBox('Media name', m.name); if (n) edit(app, m.id, 'Rename media', (x) => { x.name = n; }); } },
        { label: m.favorite ? 'Remove favourite' : 'Favourite', icon: 'star', onClick: () => edit(app, m.id, 'Favourite', (x) => { x.favorite = !x.favorite; }) },
        { label: 'Colour tag…', icon: 'tag', onClick: () => menu(x, y, [null, ...TAG_COLORS].map((c) => ({ label: c || 'None', icon: 'circle', onClick: () => edit(app, m.id, 'Colour tag', (q) => { q.colorTag = c; }) }))) },
        { label: 'Tags…', icon: 'tags', onClick: async () => { const t = await promptBox('Tags (comma separated)', (m.tags || []).join(', ')); if (t !== null) edit(app, m.id, 'Tags', (q) => { q.tags = t.split(',').map((s) => s.trim()).filter(Boolean); }); } },
        { label: 'Folder…', icon: 'folder', onClick: async () => { const f = await promptBox('Folder (bin)', m.folder || ''); if (f !== null) edit(app, m.id, 'Folder', (q) => { q.folder = f.trim(); }); } },
        { label: 'Note…', icon: 'sticky-note', onClick: async () => { const n = await promptBox('Note', m.note || '', { multiline: true }); if (n !== null) edit(app, m.id, 'Note', (q) => { q.note = n; }); } },
        { label: 'Licence…', icon: 'balance-scale', onClick: () => licenceDialog(app, m) },
        { label: 'Details', icon: 'info-circle', onClick: () => details(app, m) },
        '-'
    ];
    if (m.kind === 'video') {
        items.push({ label: 'Choose a part and add…', icon: 'crop-alt', title: 'Trim before it goes on the timeline', onClick: () => app.emit('trim-and-add', { mediaId: m.id }) });
        items.push({ label: 'Choose a part, add as overlay…', icon: 'layer-group', onClick: () => app.emit('trim-and-add', { mediaId: m.id, where: 'overlay' }) });
    }
    if (m.kind === 'video' || m.kind === 'image') {
        const empty = emptySlots(app.p);
        if (empty.length) items.push({ label: `Put in slot ${empty[0].slot.index + 1} (${empty[0].duration.toFixed(2)} s)…`, icon: 'th', title: 'The next empty beat slot; choose the part first', onClick: () => app.emit('fill-slot-with', { slotId: empty[0].id, mediaId: m.id }) });
    }
    if (m.kind === 'video' || m.kind === 'image' || m.hasAudio) items.push('-');
    if (m.hasAudio || m.kind === 'audio') {
        if (m.kind !== 'audio') items.push({ label: 'Add its audio only', icon: 'music', onClick: () => app.addAudioOf(m, app.T) });
        items.push({ label: 'Save audio as MP3', icon: 'file-audio', onClick: () => saveMP3(app, m) });
        items.push({ label: 'Transcribe (captions)', icon: 'closed-captioning', onClick: () => app.emit('panel', { tab: 'captions', transcribe: m.id }) });
        items.push({ label: 'Analyse beats, key and sections', icon: 'drum', onClick: () => app.analyzeMusic(m.id) });
    }
    if (m.missing) items.push({ label: 'Relink file…', icon: 'link', onClick: () => relink(app, m) });
    items.push({ label: 'Remove from project', icon: 'trash-alt', onClick: () => {
        const n = app.p.clips.filter((c) => c.mediaId === m.id).length;
        app.commit('Remove media', (q) => { q.clips = q.clips.filter((c) => c.mediaId !== m.id); delete q.media[m.id]; q.captions.mediaIds = q.captions.mediaIds.filter((i) => i !== m.id); });
        toast(n ? `Removed with ${n} clip(s). Undo restores both.` : 'Removed.', 'info');
    } });
    menu(x, y, items);
}

function licenceDialog(app, m) {
    const L = { ...m.license };
    const COMMERCIAL = { own: true, generated: true, licensed: true, personal: false, cc: true, unknown: false };
    const src = select(Object.entries(LICENSE_SOURCES), L.source, (v) => { L.source = v; L.commercial = COMMERCIAL[v] ?? false; com.querySelector('input').checked = L.commercial; });
    const com = toggle('Cleared for commercial use', L.commercial, (on) => { L.commercial = on; });
    const attr = h('input.cl-input', { type: 'text', value: L.attribution || '', placeholder: 'Attribution / source URL' });
    const note = h('textarea.cl-input', { rows: 2, placeholder: 'Notes (licence ID, receipt…)' }); note.value = L.note || '';
    modal(`Licence: ${m.name}`, h('div.cl-form', null, h('label', null, 'Source'), src, com, h('label', null, 'Attribution'), attr, h('label', null, 'Notes'), note,
        h('p.cl-note', null, 'The export check uses these flags: one personal-use asset makes the whole video personal-use, and business accounts are warned.')), {
        actions: [{ label: 'Cancel', onClick: () => {} }, { label: 'Save', primary: true, onClick: () => edit(app, m.id, 'Licence', (q) => { q.license = { ...L, attribution: attr.value, note: note.value }; }) }]
    });
}

function details(app, m) {
    const rows = [['Kind', m.kind], ['File', m.name], ['Size', fmtBytes(m.size || 0)], ['Type', m.mime || '?'], m.width ? ['Frame', `${m.width} x ${m.height}${m.rotation ? ` (rotated ${m.rotation}°)` : ''}`] : null,
        m.fps ? ['Frame rate', `${(+m.fps).toFixed(3)} fps`] : null, m.duration ? ['Duration', `${m.duration.toFixed(3)} s`] : null, ['Audio', m.hasAudio ? 'yes' : 'no'],
        m.codec ? ['Codec', m.codec] : null, m.analysis?.beats ? ['Tempo', `${m.analysis.beats.bpm.toFixed(1)} BPM`] : null, m.analysis?.key ? ['Key', m.analysis.key.key] : null,
        m.analysis?.transcript ? ['Transcript', `${m.analysis.transcript.words.length} words (${m.analysis.transcript.model})`] : null,
        ['Licence', `${LICENSE_SOURCES[m.license.source] || m.license.source}, ${m.license.commercial ? 'commercial OK' : 'personal use'}`]].filter(Boolean);
    modal('Media details', h('table.cl-table', null, rows.map(([k, v]) => h('tr', null, h('th', null, k), h('td', null, String(v))))));
}

async function relink(app, m) {
    const [f] = await pickFiles({ accept: m.kind === 'audio' ? 'audio/*' : m.kind === 'image' ? 'image/*' : 'video/*', multiple: false });
    if (!f) return;
    await app.lib.relink(m, f);
    app.commit('Relink media', (q) => { Object.assign(q.media[m.id], { missing: false, size: f.size }); });
    app.emit('media');
}

async function cleanup(app) {
    const used = new Set(app.p.clips.map((c) => c.mediaId).filter(Boolean));
    const unused = Object.values(app.p.media).filter((m) => !used.has(m.id));
    const orphans = (await store.unusedMedia().catch(() => [])).map((o) => o.id).filter((id) => !app.p.media[id]);
    const body = h('div', null,
        h('p', null, `${unused.length} media item(s) in this project are not on the timeline.`),
        h('p', null, `${orphans.length} stored file(s) belong to no saved project.`),
        h('p.cl-note', null, 'Removing unused project media can be undone. Deleting orphaned files frees browser storage and cannot be undone.'));
    modal('Clean up media', body, {
        actions: [
            { label: 'Cancel', onClick: () => {} },
            { label: 'Remove unused from project', onClick: () => app.commit('Remove unused media', (q) => { for (const m of unused) delete q.media[m.id]; }) },
            { label: 'Delete orphaned files', primary: true, onClick: async () => { for (const id of orphans) await store.deleteMedia(id); toast(`Deleted ${orphans.length} file(s).`, 'success'); app.emit('panel-refresh'); } }
        ]
    });
}

/* ---------------- import from a link ---------------- */

function linkRow(app) {
    const input = h('input.cl-input', { type: 'url', placeholder: 'Paste a link to a media file', 'aria-label': 'Media link', inputmode: 'url' });
    const go = () => { const v = input.value.trim(); if (v) importLink(app, v).then((ok) => { if (ok) input.value = ''; }); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    return h('div.cl-linkrow', null, input, iconBtn('link', 'Add from link', go));
}

/** Import a pasted link. Streaming-site links get an explanation instead. */
export async function importLink(app, text) {
    const info = classifyLink(text);
    if (info.kind === 'invalid') { toast('That is not a web link.', 'error'); return false; }
    if (info.kind === 'stream') { streamSiteDialog(info.site); return false; }
    const t = toast('Downloading from the link…', 'info', 120000);
    try {
        const f = await fetchLink(text);
        t.remove();
        await app.importAny([f]);
        return true;
    } catch (e) {
        t.remove();
        toast(e.message, 'error', 8000);
        return false;
    }
}

function streamSiteDialog(site) {
    const yt = site === 'YouTube';
    modal(`${site} links can't be imported`, h('div', null,
        h('p', null, `Cutline runs entirely in your browser on a static page. ${site} does not serve a downloadable file at its links, its streams are locked to its own player, and its terms do not allow downloading outside its apps. The only way around that is a server that rips the stream, which would also send your link to a third party, so Cutline does not do it.`),
        h('p', null, h('strong', null, 'What works instead')),
        h('ul.cl-list', null,
            yt ? h('li', null, 'Your own uploads: YouTube Studio → Content → ⋮ → Download gives you the MP4. Drop it here.') : h('li', null, `Your own posts: ${site} lets you download your own content from its app or account data export.`),
            yt ? h('li', null, 'Free music for videos: the YouTube Audio Library (YouTube Studio → Audio Library) downloads MP3s you may use.') : null,
            h('li', null, 'Any audio or video file you have: drop it on the editor, or paste a direct file link (one ending in .mp3, .mp4, .wav …) from a site that allows downloads.'),
            h('li', null, 'Songs you saved with another tool: add them under Audio → My songs. Downloader-style names ("Artist - Title (Official Video) [id].mp3") and the tags inside the file are matched to your songs, and in Chrome or Edge you can link the folder the tool saves to and rescan it.'),
            h('li', null, 'Then: right-click the media → "Add its audio only" to edit just the sound, and "Save audio as MP3" to get an MP3.'))));
}

async function saveMP3(app, m) {
    const a = app.lib.getAudio(m.id);
    if (!a) { toast('The audio for this file is not decoded yet.', 'error'); return; }
    const t = toast('Encoding MP3…', 'info', 120000);
    try {
        const { encodeMP3 } = await import('../export/mp3.js');
        const blob = await encodeMP3(a.channels, a.sr, { onProgress: (f) => { t.textContent = `Encoding MP3… ${Math.round(f * 100)}%`; } });
        t.remove();
        const { download } = await import('./dom.js');
        download(blob, m.name.replace(/\.[^.]+$/, '') + '.mp3');
    } catch (e) { t.remove(); toast(e.message, 'error', 8000); }
}
