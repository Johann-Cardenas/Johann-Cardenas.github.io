/* ============================================================
   Cutline — save a project to a file and open it again.

   project.cutline.zip  = project.cutline.json + every media file + the
   LUTs it uses. The ZIP is assembled as a Blob of references to the
   stored media, so a project with gigabytes of footage is not copied
   into memory; only CRC-32 needs a pass over the bytes.

   Opening reads the ZIP's directory and stores each media file from a
   slice of the chosen file, again without loading it whole.

   A project file is the way to keep work safe outside this browser
   (clearing site data, another computer, a new version of the app).
   ============================================================ */

import { zipLayout, readZipDirectory, mediaPath, mediaIdFromPath } from '../engine/bundle.js';
import { crc32 } from '../engine/formats.js';
import { migrate } from '../engine/project.js';
import { store } from './store.js';

const PROJECT_JSON = 'project.cutline.json';

async function blobCrc(blob, onBytes) {
    let crc = 0;
    const reader = blob.stream().getReader();
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        crc = crc32(value, crc);
        onBytes && onBytes(value.length);
    }
    return crc;
}

/** Collect the project's files. withMedia: include media + LUTs. */
async function collect(p, lib, withMedia) {
    const json = new TextEncoder().encode(JSON.stringify(p));
    const files = [{ name: PROJECT_JSON, data: new Blob([json], { type: 'application/json' }) }];
    const missing = [];
    if (withMedia) {
        for (const m of Object.values(p.media)) {
            let b = lib.blobs.get(m.id);
            if (!b) { const rec = await store.getMedia(m.id).catch(() => null); b = rec && rec.blob; }
            if (b) files.push({ name: mediaPath(m.id, m.name), data: b });
            else missing.push(m.name || m.id);
        }
        const luts = new Set(p.clips.map((c) => c.grade && c.grade.lut && c.grade.lut.id).filter(Boolean));
        for (const id of luts) {
            const r = await store.get('lut:' + id);
            if (r) files.push({ name: `luts/${id}.json`, data: new Blob([JSON.stringify(r)], { type: 'application/json' }) });
        }
    }
    return { files, missing };
}

/**
 * Build the project file. Returns { blob, name, bytes, media, missing }.
 * onProgress(fraction) while the CRCs are computed.
 */
export async function buildProjectFile(p, lib, { withMedia = true, onProgress, signal } = {}) {
    const { files, missing } = await collect(p, lib, withMedia);
    const total = files.reduce((s, f) => s + f.data.size, 0) || 1;
    let seen = 0;
    const entries = [];
    for (const f of files) {
        if (signal && signal.aborted) throw new Error('cancelled');
        const crc = await blobCrc(f.data, (n) => { seen += n; onProgress && onProgress(seen / total); });
        entries.push({ name: f.name, size: f.data.size, crc });
    }
    const layout = zipLayout(entries);
    const parts = [];
    files.forEach((f, i) => parts.push(layout.locals[i], f.data));
    parts.push(layout.tail);
    const blob = new Blob(parts, { type: 'application/zip' });
    if (blob.size !== layout.total) throw new Error('project file size mismatch');
    const safe = (p.name || 'cutline').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'cutline';
    return { blob, name: `${safe}${withMedia ? '' : '_no-media'}.cutline.zip`, bytes: blob.size, media: files.length - 1, missing };
}

/** Write a Blob where the user chooses (File System Access), else download it. Returns 'saved' | 'downloaded' | 'cancelled'. */
export async function saveBlobAs(blob, name, download) {
    if (typeof window !== 'undefined' && window.showSaveFilePicker) {
        try {
            const handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'Cutline project', accept: { 'application/zip': ['.zip'] } }] });
            const w = await handle.createWritable();
            await blob.stream().pipeTo(w);
            return 'saved';
        } catch (e) {
            if (e && e.name === 'AbortError') return 'cancelled';
            // a picker that is blocked (iframe, policy) falls through to a download
        }
    }
    download(blob, name);
    return 'downloaded';
}

/**
 * Open a .cutline.zip (or an older bundle): stores media and LUTs, returns the project (not yet loaded).
 * Reads the directory and slices the file; nothing is loaded whole.
 */
export async function readProjectFile(file, { onProgress } = {}) {
    const readAt = async (o, l) => new Uint8Array(await file.slice(o, o + l).arrayBuffer());
    const dir = await readZipDirectory(file.size, readAt);
    const pj = dir.find((d) => d.name === PROJECT_JSON);
    if (!pj) throw new Error('That ZIP is not a Cutline project file (no project.cutline.json).');
    if (dir.some((d) => d.method !== 0)) throw new Error('This ZIP was recompressed by another program; Cutline reads the files it wrote itself (stored, not deflated).');
    const jsonBytes = await readAt(pj.start, pj.size);
    if (crc32(jsonBytes) !== pj.crc) throw new Error('The project file is damaged (the project data does not match its checksum).');
    const p = migrate(JSON.parse(new TextDecoder().decode(jsonBytes)));
    const media = dir.filter((d) => mediaIdFromPath(d.name));
    let k = 0;
    for (const d of media) {
        const id = mediaIdFromPath(d.name);
        const meta = p.media[id];
        if (!meta) continue;
        await store.putMedia(id, file.slice(d.start, d.start + d.size, meta.mime || ''), { name: meta.name, kind: meta.kind });
        meta.stored = true;
        delete meta.missing;
        onProgress && onProgress(++k / Math.max(1, media.length));
    }
    for (const d of dir.filter((x) => x.name.startsWith('luts/'))) {
        try { const r = JSON.parse(new TextDecoder().decode(await readAt(d.start, d.size))); const id = d.name.slice(5).replace(/\.json$/, ''); await store.set('lut:' + id, r); } catch { /* a bad LUT entry is skipped */ }
    }
    return { project: p, media: media.length, withMedia: media.length > 0 };
}
