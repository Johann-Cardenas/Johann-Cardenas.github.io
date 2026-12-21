import { group, check } from './harness.mjs';
import { zipLayout, readZipDirectory, mediaPath, mediaIdFromPath } from '../src/engine/bundle.js';
import { crc32, zipStore } from '../src/engine/formats.js';

/** Assemble the bytes the browser would put in a Blob: locals[i], data[i], …, tail. */
export function assemble(files, opts) {
    const layout = zipLayout(files.map((f) => ({ name: f.name, size: f.data.length, crc: crc32(f.data) })), opts);
    const parts = [];
    files.forEach((f, i) => { parts.push(layout.locals[i], f.data); });
    parts.push(layout.tail);
    const out = new Uint8Array(parts.reduce((s, b) => s + b.length, 0));
    let o = 0; for (const b of parts) { out.set(b, o); o += b.length; }
    return { bytes: out, layout };
}
const readerFor = (bytes) => async (o, l) => bytes.subarray(o, o + l);

async function roundTrip(files, opts) {
    const { bytes, layout } = assemble(files, opts);
    const dir = await readZipDirectory(bytes.length, readerFor(bytes));
    const ok = dir.length === files.length && files.every((f, i) => {
        const d = dir[i];
        const got = bytes.subarray(d.start, d.start + d.size);
        return d.name === f.name && d.size === f.data.length && d.crc === crc32(f.data) && crc32(got) === d.crc && d.method === 0;
    });
    return { ok, bytes, layout, dir };
}

export default async function run() {
    group('project files (.cutline.zip): ZIP layout, ZIP64, reading without loading');
    const json = new TextEncoder().encode(JSON.stringify({ schema: 'cutline/1', name: 'Mi proyecto — ñ', clips: [] }));
    const media = new Uint8Array(70000).map((_, i) => (i * 7 + 3) & 255);
    const files = [
        { name: 'project.cutline.json', data: json },
        { name: mediaPath('m_1', 'Clip: día 1?.mp4'), data: media },
        { name: mediaPath('song_bittersweet', 'Bittersweet.mp3'), data: new Uint8Array(0) }
    ];
    const plain = await roundTrip(files);
    check('round trip: names, sizes, CRCs and data read back', plain.ok);
    check('small project is a plain ZIP (no ZIP64)', !plain.layout.zip64);
    check('total size is what the layout promised', plain.bytes.length === plain.layout.total);
    const z64 = await roundTrip(files, { force64: true });
    check('ZIP64 round trip (sizes and offsets in the 0x0001 extra)', z64.ok && z64.layout.zip64);
    check('ZIP64 end records present', [0x06064b50, 0x07064b50].every((sig) => { const dv = new DataView(z64.bytes.buffer); for (let i = z64.bytes.length - 120; i < z64.bytes.length - 4; i++) if (dv.getUint32(i, true) === sig) return true; return false; }));
    // bundles written by v1.3.1 and earlier (zipStore) still open
    const old = zipStore(files.map((f) => ({ name: f.name, data: f.data })));
    const od = await readZipDirectory(old.length, readerFor(old));
    check('older bundles (zipStore) read back', od.length === 3 && od[1].size === media.length && crc32(old.subarray(od[1].start, od[1].start + od[1].size)) === crc32(media));
    check('media id from path, with odd characters in the name', mediaIdFromPath(files[1].name) === 'm_1' && mediaIdFromPath(files[2].name) === 'song_bittersweet' && mediaIdFromPath('project.cutline.json') === null);
    check('names are made safe for any file system', !/[:?]/.test(files[1].name));
    let threw = false;
    try { await readZipDirectory(10, async () => new Uint8Array(10)); } catch { threw = true; }
    check('a file that is not a ZIP is refused', threw);
}
