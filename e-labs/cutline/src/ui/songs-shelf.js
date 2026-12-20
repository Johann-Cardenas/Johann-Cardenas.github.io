/* Cutline — "My songs": a shelf of songs kept across projects.

   Cutline lists the songs; the user adds their own copy of each once
   (a file from their library, or what their own download tool saved).
   The file is stored in this browser under a fixed id (song_<id>), so
   every project can use it without importing it again, and the beat
   analysis is stored with it, so planning a layout is instant. */

import { h, icon, btn, iconBtn, clear, toast, menu, promptBox, pickFiles, modal } from './dom.js';
import { SONG_SHELF, shelfMediaId, matchFiles, readAudioTags, titleFromName, songSlug } from '../engine/songs.js';
import { createMedia, mainTrack } from '../engine/project.js';
import { fillSlots } from '../engine/beatplan.js';
import { placeClip, addTrack } from '../engine/timeline.js';
import { createClip } from '../engine/project.js';
import { store } from '../media/store.js';

const KEY = 'songShelf.v1';
const FOLDER_KEY = 'songFolder';
const AUDIO_EXT = /\.(mp3|m4a|aac|wav|flac|ogg|oga|opus|weba|webm|aif|aiff)$/i;

/* ---------------- state ---------------- */

export async function loadShelf(app) {
    if (app.shelf) return app.shelf;
    let list = await store.get(KEY).catch(() => null);
    if (!Array.isArray(list)) {
        list = SONG_SHELF.map((s) => ({ ...s, hasFile: false, analysis: null }));
        await store.set(KEY, list).catch(() => {});
    }
    app.shelf = list;
    app.shelfBusy = app.shelfBusy || new Set();
    app.songFolder = await store.get(FOLDER_KEY).catch(() => null);
    return list;
}

async function save(app) { await store.set(KEY, app.shelf); app.emit('panel-refresh'); }

const entryOf = (app, id) => app.shelf.find((e) => e.id === id);

/** The media record a project uses for a shelf song. */
export function songMedia(e) {
    return createMedia({
        id: shelfMediaId(e.id), name: e.artist ? `${e.artist} - ${e.title}` : e.title, kind: 'audio',
        mime: e.mime || '', size: e.size || 0, duration: e.duration || 0, hasAudio: true, stored: true,
        license: { source: 'personal', commercial: false, platforms: [], attribution: [e.title, e.artist].filter(Boolean).join(' — '), note: 'Your own copy, from My songs. A commercial recording: check each platform\'s music rules before posting.' },
        analysis: e.analysis ? JSON.parse(JSON.stringify(e.analysis)) : {}
    });
}

/** Decode a shelf song into the media library (once per session). */
export async function ensureSongLoaded(app, e) {
    const id = shelfMediaId(e.id);
    const m = app.p.media[id] || songMedia(e);
    if (app.lib.blobs.has(id) && app.lib.getAudio(id)) return m;
    const rec = await store.getMedia(id).catch(() => null);
    if (!rec || !rec.blob) { e.hasFile = false; await save(app); throw new Error(`The file for "${e.title}" is no longer in this browser. Add it again.`); }
    await app.lib.attach(m, rec.blob);
    return m;
}

/* ---------------- adding files ---------------- */

async function fileInfo(f) {
    let tags = {};
    try { tags = readAudioTags(new Uint8Array(await f.arrayBuffer())); } catch { /* no tags */ }
    return { name: f.name, title: tags.title || '', artist: tags.artist || '' };
}

/** Store one file as a song's copy, decode it, then analyse it. */
async function storeSongFile(app, e, f) {
    const id = shelfMediaId(e.id);
    const decoded = await app.lib.decodeAudio(f);
    if (!decoded || decoded.silent) throw new Error(`${f.name}: no audio could be decoded from this file.`);
    await store.putMedia(id, f, { name: f.name, kind: 'audio', shelf: true });
    // forget any earlier copy held in memory or by the mix worker
    for (const map of [app.lib.blobs, app.lib.audio, app.lib.peaks]) map.delete(id);
    const old = app.lib.urls.get(id); if (old) { URL.revokeObjectURL(old); app.lib.urls.delete(id); }
    app.audio.sent && app.audio.sent.delete(id);
    Object.assign(e, { hasFile: true, fileName: f.name, size: f.size, mime: f.type, modified: f.lastModified || Date.now(), duration: decoded.channels[0].length / decoded.sr, analysis: null, added: Date.now() });
    await save(app);
}

/**
 * Add any number of audio files: each goes to the shelf song it names
 * (tags first, then the file name); files that match nothing become new
 * songs. Then the added songs are analysed one by one.
 */
export async function addSongFiles(app, files, { replace = false, target = null } = {}) {
    await loadShelf(app);
    files = files.filter((f) => AUDIO_EXT.test(f.name) || (f.type || '').startsWith('audio/'));
    if (!files.length) { toast('No audio files there (MP3, M4A, WAV, FLAC, OGG, OPUS).', 'warn'); return []; }
    const t = toast(`Reading ${files.length} file(s)…`, 'info', 120000);
    const done = [], failed = [];
    try {
        let plan;
        if (target) plan = { assigned: [{ songId: target, file: 0 }], unmatched: files.slice(1).map((_, i) => i + 1) };
        else {
            const infos = await Promise.all(files.map(fileInfo));
            plan = matchFiles(app.shelf, infos, { replace });
            plan.infos = infos;
        }
        let k = 0;
        for (const a of plan.assigned) {
            const e = entryOf(app, a.songId);
            t.textContent = `Saving ${++k}/${files.length}: ${e.title}…`;
            try { await storeSongFile(app, e, files[a.file]); done.push(e); } catch (err) { failed.push(err.message); }
        }
        for (const i of plan.unmatched) {
            const info = plan.infos ? plan.infos[i] : await fileInfo(files[i]);
            const guess = info.title ? { title: info.title, artist: info.artist } : titleFromName(files[i].name);
            const e = { id: songSlug(guess.title, new Set(app.shelf.map((x) => x.id))), title: guess.title, artist: guess.artist || '', hasFile: false, analysis: null };
            app.shelf.push(e);
            t.textContent = `Saving ${++k}/${files.length}: ${e.title}…`;
            try { await storeSongFile(app, e, files[i]); done.push(e); e.isNew = true; } catch (err) { app.shelf.splice(app.shelf.indexOf(e), 1); failed.push(err.message); }
        }
        await save(app);
    } finally { t.remove(); }
    if (done.length) {
        const fresh = done.filter((e) => e.isNew).map((e) => e.title);
        const known = done.filter((e) => !e.isNew).map((e) => e.title);
        toast([known.length ? `Saved: ${known.join(', ')}.` : '', fresh.length ? `New on the shelf: ${fresh.join(', ')}.` : ''].filter(Boolean).join(' '), 'success', 6000);
        done.forEach((e) => delete e.isNew);
    }
    if (failed.length) toast(failed.join(' '), 'error', 8000);
    analyseQueue(app, done);
    return done;
}

/** Analyse songs one after another (tempo, beats, strengths, key, sections). */
async function analyseQueue(app, entries) {
    for (const e of entries) {
        if (e.analysis || app.shelfBusy.has(e.id)) continue;
        try { await analyseSong(app, e); } catch (err) { toast(`${e.title}: analysis failed (${err.message})`, 'error'); }
    }
}

export async function analyseSong(app, e) {
    app.shelfBusy.add(e.id); app.emit('panel-refresh');
    try {
        const m = await ensureSongLoaded(app, e);
        const r = await app.audio.analyze(m.id, { sensitivity: 0.5 });
        if (r.error) throw new Error(r.error);
        e.analysis = { beats: r.beats, key: r.key, sections: r.sections };
        if (app.p.media[m.id]) app.commit('Analyse song', (q) => { q.media[m.id].analysis = JSON.parse(JSON.stringify(e.analysis)); }, { remix: false });
        await save(app);
        return e.analysis;
    } finally { app.shelfBusy.delete(e.id); app.emit('panel-refresh'); }
}

/* ---------------- a linked folder (Chromium) ---------------- */

export const canLinkFolder = () => typeof window.showDirectoryPicker === 'function';

async function linkFolder(app) {
    try {
        const dir = await window.showDirectoryPicker({ id: 'cutline-songs', mode: 'read' });
        app.songFolder = dir;
        await store.set(FOLDER_KEY, dir);
        await rescan(app);
    } catch (e) { if (e.name !== 'AbortError') toast(e.message, 'error'); }
}

/** Files in the linked folder (and one level of sub-folders) not on the shelf yet. */
export async function rescan(app) {
    const dir = app.songFolder;
    if (!dir) return;
    let perm = await dir.queryPermission({ mode: 'read' });
    if (perm !== 'granted') perm = await dir.requestPermission({ mode: 'read' });
    if (perm !== 'granted') { toast('Permission to read the folder was not given.', 'warn'); return; }
    const have = new Set(app.shelf.filter((e) => e.hasFile).map((e) => `${e.fileName}|${e.size}`));
    const files = [];
    const walk = async (d, depth) => {
        for await (const h0 of d.values()) {
            if (h0.kind === 'file' && AUDIO_EXT.test(h0.name)) { const f = await h0.getFile(); if (!have.has(`${f.name}|${f.size}`)) files.push(f); }
            else if (h0.kind === 'directory' && depth < 1) await walk(h0, depth + 1);
        }
    };
    await walk(dir, 0);
    if (!files.length) { toast(`Nothing new in "${dir.name}".`, 'info'); return; }
    await addSongFiles(app, files);
}

/* ---------------- the panel section ---------------- */

export function songsSection(app) {
    const root = h('div.cl-shelf-wrap');
    if (!app.shelf) { loadShelf(app).then(() => app.emit('panel-refresh')); root.append(h('p.cl-note', null, 'Loading your songs…')); return root; }
    const main = mainTrack(app.p);
    const slots = app.p.clips.filter((c) => c.trackId === main.id && c.slot).length;
    const rows = app.shelf.map((e) => songRow(app, e));
    const list = h('div.cl-shelf', { role: 'list' }, rows);
    // drop files straight onto the shelf
    list.addEventListener('dragover', (ev) => { ev.preventDefault(); ev.stopPropagation(); list.classList.add('is-drop'); });
    list.addEventListener('dragleave', () => list.classList.remove('is-drop'));
    list.addEventListener('drop', (ev) => { ev.preventDefault(); ev.stopPropagation(); list.classList.remove('is-drop'); addSongFiles(app, [...ev.dataTransfer.files]); });
    const folder = app.songFolder;
    root.append(
        list,
        h('div.cl-row', null,
            btn('Add files', async () => { const fs = await pickFiles({ accept: 'audio/*,.mp3,.m4a,.wav,.flac,.ogg,.opus' }); if (fs.length) addSongFiles(app, fs); }, { icon: 'plus', title: 'Pick one or many audio files: each goes to the song it names; the rest become new songs' }),
            canLinkFolder() ? (folder
                ? btn(`Rescan "${folder.name}"`, () => rescan(app), { icon: 'sync-alt', title: 'Add new audio files from the linked folder (for example where your download tool saves)' })
                : btn('Link a folder', () => linkFolder(app), { icon: 'folder-open', title: 'Link the folder your music or download tool saves to; Rescan picks up new files' })) : null,
            iconBtn('ellipsis-h', 'More', (ev) => menu(ev.clientX, ev.clientY, [
                { label: 'New empty song…', icon: 'plus-circle', onClick: async () => { const t = await promptBox('Song title'); if (t && t.trim()) { app.shelf.push({ id: songSlug(t, new Set(app.shelf.map((x) => x.id))), title: t.trim(), artist: '', hasFile: false, analysis: null }); save(app); } } },
                folder ? { label: 'Unlink the folder', icon: 'unlink', onClick: async () => { app.songFolder = null; await store.set(FOLDER_KEY, null); app.emit('panel-refresh'); } } : null,
                { label: 'Restore the starting list', icon: 'undo', onClick: () => { for (const s of SONG_SHELF) if (!entryOf(app, s.id)) app.shelf.push({ ...s, hasFile: false, analysis: null }); save(app); } }
            ].filter(Boolean)))),
        slots ? h('div.cl-row', null,
            btn(`Fill ${slots} slots…`, () => app.emit('fill-slots'), { icon: 'th', primary: true, title: 'Pick a clip from your library for each slot and choose the part of it to use' }),
            btn('From files, in order', () => fillWithFiles(app), { icon: 'film', title: 'Pick clips or photos; they go into the beat slots in order, each cut from the start to its slot' })) : null,
        h('p.cl-note', null, 'Add each song once. The file stays in this browser and every project can use it. ', h('a', { href: '#', onclick: (ev) => { ev.preventDefault(); explainDownloads(); } }, 'Using files from a download tool')));
    return root;
}

function songRow(app, e) {
    const busy = app.shelfBusy && app.shelfBusy.has(e.id);
    const b = e.analysis && e.analysis.beats;
    const playing = app.shelfPlaying === e.id;
    const meta = !e.hasFile ? h('span.cl-shelf__missing', null, 'No file yet')
        : busy ? h('span', null, icon('spinner', 'fa-spin'), ' Analysing beats…')
        : [h('span', null, fmt(e.duration)), b ? h('span', null, `${b.bpm.toFixed(0)} BPM`) : null, e.analysis && e.analysis.key ? h('span', null, e.analysis.key.key) : null];
    return h('div.cl-shelf__row', { role: 'listitem', class: e.hasFile ? '' : 'is-empty' },
        e.hasFile ? iconBtn(playing ? 'stop' : 'play', playing ? 'Stop' : `Play ${e.title}`, () => togglePlay(app, e)) : h('span.cl-shelf__dot', null, icon('music')),
        h('div.cl-shelf__text', null,
            h('div.cl-shelf__title', { title: [e.title, e.artist, e.fileName ? `File: ${e.fileName}` : ''].filter(Boolean).join('\n') }, e.title),
            h('div.cl-shelf__meta', null, e.artist ? h('span', null, e.artist) : null, meta)),
        e.hasFile
            ? iconBtn('th-large', `Beat layout for ${e.title}: pick an extract, get clips cut on the beat`, () => app.emit('beat-layout', e.id), { disabled: busy, cls: 'cl-shelf__go' })
            : iconBtn('file-import', `Add your file of ${e.title}`, async () => { const [f] = await pickFiles({ accept: 'audio/*,.mp3,.m4a,.wav,.flac,.ogg,.opus', multiple: false }); if (f) addSongFiles(app, [f], { target: e.id }); }),
        iconBtn('ellipsis-v', 'More', (ev) => menu(ev.clientX, ev.clientY, [
            e.hasFile ? { label: 'Add whole song at the playhead', icon: 'plus', onClick: () => addWholeSong(app, e) } : null,
            { label: e.hasFile ? 'Replace the file…' : 'Add a file…', icon: 'file-audio', onClick: async () => { const [f] = await pickFiles({ accept: 'audio/*', multiple: false }); if (f) addSongFiles(app, [f], { target: e.id }); } },
            e.hasFile ? { label: 'Re-analyse', icon: 'drum', onClick: () => analyseSong(app, e).catch((err) => toast(err.message, 'error')) } : null,
            { label: 'Rename…', icon: 'i-cursor', onClick: async () => { const t = await promptBox('Title', e.title); if (t === null) return; const a = await promptBox('Artist', e.artist || ''); e.title = t.trim() || e.title; if (a !== null) e.artist = a.trim(); save(app); } },
            { label: 'Remove from My songs', icon: 'trash-alt', onClick: async () => { app.shelf.splice(app.shelf.indexOf(e), 1); if (!Object.values(app.p.media).some((m) => m.id === shelfMediaId(e.id))) await store.deleteMedia(shelfMediaId(e.id)).catch(() => {}); save(app); } }
        ].filter(Boolean))));
}

const fmt = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');

async function togglePlay(app, e) {
    if (app.shelfPlaying === e.id) { app.audio.stopAudition(); app.shelfPlaying = null; app.emit('panel-refresh'); return; }
    try {
        const m = await ensureSongLoaded(app, e);
        const s = app.audio.audition(m.id, 0);
        app.shelfPlaying = e.id; app.emit('panel-refresh');
        if (s) s.addEventListener('ended', () => { if (app.shelfPlaying === e.id) { app.shelfPlaying = null; app.emit('panel-refresh'); } });
    } catch (err) { toast(err.message, 'error'); }
}

async function addWholeSong(app, e) {
    try {
        const m = await ensureSongLoaded(app, e);
        app.commit(`Add ${e.title}`, (q) => {
            q.media[m.id] = q.media[m.id] || m;
            let tr = q.tracks.find((x) => x.kind === 'audio' && x.role === 'music');
            if (!tr) { tr = addTrack(q, 'audio', 'Music'); tr.role = 'music'; }
            placeClip(q, createClip('audio', { mediaId: m.id, in: 0, out: m.duration, duration: m.duration, label: e.title }), app.T, tr.id);
        });
        app.emit('media');
    } catch (err) { toast(err.message, 'error'); }
}

export async function fillWithFiles(app) {
    const fs = await pickFiles({ accept: 'video/*,image/*' });
    if (!fs.length) return;
    const media = await app.importFiles(fs, { place: false });
    const ids = media.filter((m) => m && m.id && (m.kind === 'video' || m.kind === 'image')).map((m) => ({ mediaId: m.id }));
    if (!ids.length) return;
    let n = 0;
    app.commit('Fill beat slots', (q) => { n = fillSlots(q, ids, { fitFor: (m) => app.fitFor(m) }).length; });
    toast(`${n} slots filled from ${ids.length} file(s), each cut to its slot.`, 'success');
}

export function explainDownloads() {
    modal('Using your own downloads', h('div', null,
        h('p', null, 'Cutline does not download from streaming sites. If you saved audio with another tool, add the files here: names like "Artist - Title (Official Video) [id].mp3" are cleaned up and matched to your songs, and title tags inside the file are read first.'),
        canLinkFolder() ? h('p', null, 'Link the folder the tool saves to, then press Rescan after each download.') : h('p', null, 'In Chrome or Edge you can also link that folder and rescan it.')));
}
