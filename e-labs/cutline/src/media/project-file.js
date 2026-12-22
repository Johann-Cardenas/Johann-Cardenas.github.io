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
import { projectFontFiles, registerFont } from './fonts.js';
import { usedFonts } from '../engine/textlayout.js';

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
    // uploaded fonts the titles use travel with the project, with or without media (they are small)
    for (const f of await projectFontFiles(p, usedFonts(p).map((x) => x.family)).catch(() => [])) files.push({ name: f.path, data: f.blob });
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

/** A project file could not be opened because browser storage is full. */
export class StorageFullError extends Error {}

/**
 * Open a project file in two steps, so nothing is written before the user has decided what to do with it:
 *   const f = await inspectProjectFile(file);   // reads the directory and the project only
 *   ...ask...                                    // f.project, f.media, f.bytesNeeded
 *   await f.store({ onProgress });               // writes the media and LUTs into this browser
 * store() writes only media this browser does not already hold (same id and size = same file), checks the
 * free space first, and on any failure removes what it wrote, so a failed or abandoned open leaves nothing behind.
 */
export async function inspectProjectFile(file) {
    const readAt = async (o, l) => new Uint8Array(await file.slice(o, o + l).arrayBuffer());
    const dir = await readZipDirectory(file.size, readAt);
    const pj = dir.find((d) => d.name === PROJECT_JSON);
    if (!pj) throw new Error('That ZIP is not a Cutline project file (no project.cutline.json).');
    if (dir.some((d) => d.method !== 0)) throw new Error('This ZIP was recompressed by another program; Cutline reads the files it wrote itself (stored, not deflated).');
    const jsonBytes = await readAt(pj.start, pj.size);
    if (crc32(jsonBytes) !== pj.crc) throw new Error('The project file is damaged (the project data does not match its checksum).');
    const project = migrate(JSON.parse(new TextDecoder().decode(jsonBytes)));
    const entries = dir.filter((d) => { const id = mediaIdFromPath(d.name); return id && project.media[id]; });
    const have = new Map((await store.mediaSizes().catch(() => [])).map((m) => [m.id, m.size]));
    const toWrite = entries.filter((d) => have.get(mediaIdFromPath(d.name)) !== d.size);
    const bytesNeeded = toWrite.reduce((a, d) => a + d.size, 0);
    const luts = dir.filter((x) => x.name.startsWith('luts/'));
    const fonts = dir.filter((x) => /^fonts\/.+\.(ttf|otf|woff2?)$/i.test(x.name));
    return {
        project, media: entries.length, withMedia: entries.length > 0, bytesNeeded,
        async store({ onProgress } = {}) {
            if (bytesNeeded && navigator.storage && navigator.storage.estimate) {
                const { quota = Infinity, usage = 0 } = await navigator.storage.estimate().catch(() => ({}));
                // keep a margin: the browser's own bookkeeping also lives in this quota
                if (usage + bytesNeeded * 1.02 + 16e6 > quota) throw new StorageFullError(storageMessage(bytesNeeded, quota - usage));
            }
            const written = [];
            try {
                let k = 0;
                for (const d of toWrite) {
                    const id = mediaIdFromPath(d.name), meta = project.media[id];
                    // recorded before the write, so a write that fails halfway is removed too; media this browser
                    // already had (an older copy under the same id) is never deleted by the clean-up
                    if (!have.has(id)) written.push(id);
                    await store.putMedia(id, file.slice(d.start, d.start + d.size, meta.mime || ''), { name: meta.name, kind: meta.kind });
                    onProgress && onProgress(++k / Math.max(1, toWrite.length));
                }
            } catch (e) {
                for (const id of written) await store.deleteMedia(id).catch(() => {});
                if (e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || ''))) throw new StorageFullError(storageMessage(bytesNeeded));
                throw e;
            }
            for (const d of entries) { const meta = project.media[mediaIdFromPath(d.name)]; meta.stored = true; delete meta.missing; }
            for (const d of luts) {
                try { const r = JSON.parse(new TextDecoder().decode(await readAt(d.start, d.size))); await store.set('lut:' + d.name.slice(5).replace(/\.json$/, ''), r); } catch { /* a bad LUT entry is skipped */ }
            }
            for (const d of fonts) {
                const fileName = d.name.slice(6), name = fileName.replace(/\.(ttf|otf|woff2?)$/i, '');
                try { await registerFont(new File([file.slice(d.start, d.start + d.size)], fileName), name); } catch { /* a font the browser cannot read is skipped: titles fall back */ }
            }
            return { written: written.length };
        },
    };
}

const mb = (b) => b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e7 ? `${Math.round(b / 1e6)} MB` : `${Math.max(0.1, b / 1e6).toFixed(1)} MB`;
function storageMessage(need, free) {
    return `Not enough browser storage to open this project: its media needs ${mb(need)}` + (free !== undefined && free >= 0 ? `, and about ${mb(free)} is free.` : '.') +
        ' Delete projects or media you no longer need (Projects in this browser, or the Media panel), or open the project file without media and relink the footage. Nothing was saved.';
}

/** Open a .cutline.zip (or an older bundle) and store it in one go, without asking; returns the project, not yet loaded. */
export async function readProjectFile(file, { onProgress } = {}) {
    const f = await inspectProjectFile(file);
    await f.store({ onProgress });
    return { project: f.project, media: f.media, withMedia: f.withMedia };
}
