/* ============================================================
   Cutline — local storage (IndexedDB). Nothing leaves the device.

   projects   id -> { id, name, modified, duration, thumb, json }
   media      id -> { id, blob, meta }   (the original file bytes)
   snapshots  auto id -> { projectId, time, label, json }
   kv         key -> value  (settings, templates, brand kit, sounds)
   ============================================================ */

const DB_NAME = 'cutline';
const DB_VERSION = 1;
let dbp = null;

function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
            if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' });
            if (!db.objectStoreNames.contains('snapshots')) {
                const s = db.createObjectStore('snapshots', { keyPath: 'sid', autoIncrement: true });
                s.createIndex('project', 'projectId');
            }
            if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    return dbp;
}

async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        let out;
        Promise.resolve(fn(s)).then((v) => { out = v; });
        t.oncomplete = () => resolve(out);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error('transaction aborted'));
    });
}
const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const store = {
    async saveProject(p, thumb) {
        const json = JSON.stringify(p);
        const dur = p.clips.reduce((e, c) => Math.max(e, c.start + c.duration), 0);
        return tx('projects', 'readwrite', (s) => s.put({ id: p.id, name: p.name, modified: Date.now(), created: p.created, duration: dur, aspect: p.canvas.aspect, thumb: thumb || null, json, mediaIds: Object.keys(p.media) }));
    },
    async loadProject(id) {
        const r = await tx('projects', 'readonly', (s) => req2p(s.get(id)));
        return r ? JSON.parse(r.json) : null;
    },
    async listProjects() {
        const all = await tx('projects', 'readonly', (s) => req2p(s.getAll()));
        return all.map(({ json, ...rest }) => rest).sort((a, b) => b.modified - a.modified);
    },
    async deleteProject(id) {
        await tx('projects', 'readwrite', (s) => s.delete(id));
        const snaps = await this.listSnapshots(id);
        await tx('snapshots', 'readwrite', (s) => { for (const x of snaps) s.delete(x.sid); });
    },
    async renameProject(id, name) {
        const r = await tx('projects', 'readonly', (s) => req2p(s.get(id)));
        if (!r) return;
        const p = JSON.parse(r.json); p.name = name;
        r.name = name; r.json = JSON.stringify(p);
        return tx('projects', 'readwrite', (s) => s.put(r));
    },

    async putMedia(id, blob, meta) { return tx('media', 'readwrite', (s) => s.put({ id, blob, meta })); },
    async getMedia(id) { return tx('media', 'readonly', (s) => req2p(s.get(id))); },
    async deleteMedia(id) { return tx('media', 'readwrite', (s) => s.delete(id)); },
    async listMediaIds() { return tx('media', 'readonly', (s) => req2p(s.getAllKeys())); },
    async mediaSizes() {
        const all = await tx('media', 'readonly', (s) => req2p(s.getAll()));
        return all.map((m) => ({ id: m.id, size: m.blob ? m.blob.size : 0, name: m.meta && m.meta.name }));
    },

    async addSnapshot(projectId, json, label) { return tx('snapshots', 'readwrite', (s) => s.add({ projectId, time: Date.now(), label: label || 'Auto', json })); },
    async listSnapshots(projectId) {
        const all = await tx('snapshots', 'readonly', (s) => req2p(s.index('project').getAll(projectId)));
        return all.map(({ json, ...rest }) => ({ ...rest, size: json.length })).sort((a, b) => b.time - a.time);
    },
    async getSnapshot(sid) { const r = await tx('snapshots', 'readonly', (s) => req2p(s.get(sid))); return r ? JSON.parse(r.json) : null; },
    async pruneSnapshots(projectId, keep = 30) {
        const list = await this.listSnapshots(projectId);
        const auto = list.filter((x) => x.label === 'Auto');
        const drop = auto.slice(keep);
        if (drop.length) await tx('snapshots', 'readwrite', (s) => { for (const x of drop) s.delete(x.sid); });
    },

    async get(key, def = null) { const v = await tx('kv', 'readonly', (s) => req2p(s.get(key))); return v === undefined ? def : v; },
    async set(key, value) { return tx('kv', 'readwrite', (s) => s.put(value, key)); },

    /** Media stored on the device that no saved project references. */
    async unusedMedia() {
        const [ids, projects] = await Promise.all([this.listMediaIds(), this.listProjects()]);
        const used = new Set(projects.flatMap((p) => p.mediaIds || []));
        const sizes = await this.mediaSizes();
        // song-shelf files (song_*) belong to every project, never orphans
        return sizes.filter((m) => !used.has(m.id) && ids.includes(m.id) && !String(m.id).startsWith('song_'));
    },

    async estimate() {
        if (navigator.storage && navigator.storage.estimate) return navigator.storage.estimate();
        return null;
    },
    async persist() {
        if (navigator.storage && navigator.storage.persist) return navigator.storage.persist();
        return false;
    }
};
