/* ============================================================
   Cutline — project files (.cutline.zip): layout and reading.

   A project file is a store-only ZIP: project.cutline.json plus every
   media file under media/<id>__<name>. Pure functions, so the browser
   can assemble the file as a Blob of references to the stored media
   (nothing is copied into memory) and Node can test the bytes.

   ZIP64 (APPNOTE 6.3.x, 4.5.3) is used when any size or offset passes
   4 GiB, which a project of phone 4K footage easily does.
   ============================================================ */

const U32 = 0xffffffff;
const enc = new TextEncoder();
const dec = new TextDecoder();

function dosDateTime(date) {
    return {
        time: ((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)) & 0xffff,
        date: (((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff
    };
}
const put64 = (dv, o, v) => { dv.setUint32(o, v % 4294967296, true); dv.setUint32(o + 4, Math.floor(v / 4294967296), true); };
const get64 = (dv, o) => dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 4294967296;

/**
 * Headers for a store-only ZIP. entries: [{ name, size, crc }].
 * Returns { locals: [Uint8Array per entry], tail: Uint8Array, total, zip64 }:
 * the file is locals[0], data[0], locals[1], data[1], …, tail.
 */
export function zipLayout(entries, { date = new Date(), force64 = false } = {}) {
    const dt = dosDateTime(date);
    const names = entries.map((e) => enc.encode(e.name));
    // offsets without ZIP64 extras decide whether ZIP64 is needed at all
    let probe = 0;
    for (let i = 0; i < entries.length; i++) probe += 30 + names[i].length + entries[i].size;
    const zip64 = force64 || probe >= U32 || entries.some((e) => e.size >= U32) || entries.length >= 0xffff;
    const locals = [], centrals = [];
    let offset = 0;
    entries.forEach((e, i) => {
        const name = names[i];
        const lx = zip64 ? 20 : 0;
        const lh = new Uint8Array(30 + name.length + lx), ldv = new DataView(lh.buffer);
        ldv.setUint32(0, 0x04034b50, true); ldv.setUint16(4, zip64 ? 45 : 20, true); ldv.setUint16(6, 0x0800, true); ldv.setUint16(8, 0, true);
        ldv.setUint16(10, dt.time, true); ldv.setUint16(12, dt.date, true);
        ldv.setUint32(14, e.crc >>> 0, true);
        ldv.setUint32(18, zip64 ? U32 : e.size, true); ldv.setUint32(22, zip64 ? U32 : e.size, true);
        ldv.setUint16(26, name.length, true); ldv.setUint16(28, lx, true);
        lh.set(name, 30);
        if (zip64) { const x = 30 + name.length; ldv.setUint16(x, 0x0001, true); ldv.setUint16(x + 2, 16, true); put64(ldv, x + 4, e.size); put64(ldv, x + 12, e.size); }
        locals.push(lh);
        const cx = zip64 ? 28 : 0;
        const ch = new Uint8Array(46 + name.length + cx), cdv = new DataView(ch.buffer);
        cdv.setUint32(0, 0x02014b50, true); cdv.setUint16(4, zip64 ? 45 : 20, true); cdv.setUint16(6, zip64 ? 45 : 20, true); cdv.setUint16(8, 0x0800, true);
        cdv.setUint16(10, 0, true); cdv.setUint16(12, dt.time, true); cdv.setUint16(14, dt.date, true);
        cdv.setUint32(16, e.crc >>> 0, true);
        cdv.setUint32(20, zip64 ? U32 : e.size, true); cdv.setUint32(24, zip64 ? U32 : e.size, true);
        cdv.setUint16(28, name.length, true); cdv.setUint16(30, cx, true);
        cdv.setUint32(42, zip64 ? U32 : offset, true);
        ch.set(name, 46);
        if (zip64) { const x = 46 + name.length; cdv.setUint16(x, 0x0001, true); cdv.setUint16(x + 2, 24, true); put64(cdv, x + 4, e.size); put64(cdv, x + 12, e.size); put64(cdv, x + 20, offset); }
        centrals.push(ch);
        offset += lh.length + e.size;
    });
    const cdSize = centrals.reduce((s, b) => s + b.length, 0), cdOffset = offset;
    const tailParts = [...centrals];
    if (zip64) {
        const z = new Uint8Array(56 + 20), zdv = new DataView(z.buffer);
        zdv.setUint32(0, 0x06064b50, true); put64(zdv, 4, 44); zdv.setUint16(12, 45, true); zdv.setUint16(14, 45, true);
        zdv.setUint32(16, 0, true); zdv.setUint32(20, 0, true); put64(zdv, 24, entries.length); put64(zdv, 32, entries.length);
        put64(zdv, 40, cdSize); put64(zdv, 48, cdOffset);
        zdv.setUint32(56, 0x07064b50, true); zdv.setUint32(60, 0, true); put64(zdv, 64, cdOffset + cdSize); zdv.setUint32(72, 1, true);
        tailParts.push(z);
    }
    const end = new Uint8Array(22), edv = new DataView(end.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(8, zip64 ? 0xffff : entries.length, true); edv.setUint16(10, zip64 ? 0xffff : entries.length, true);
    edv.setUint32(12, zip64 ? U32 : cdSize, true); edv.setUint32(16, zip64 ? U32 : cdOffset, true);
    tailParts.push(end);
    const tail = new Uint8Array(tailParts.reduce((s, b) => s + b.length, 0));
    let o = 0; for (const b of tailParts) { tail.set(b, o); o += b.length; }
    return { locals, tail, total: offset + tail.length, zip64 };
}

/**
 * Read a ZIP's directory without loading the file: readAt(offset, length) -> Promise<Uint8Array>.
 * Returns [{ name, start, size, crc, method }] where start is the first data byte.
 */
export async function readZipDirectory(size, readAt) {
    const tailLen = Math.min(size, 65535 + 22 + 20);
    const tail = await readAt(size - tailLen, tailLen);
    const tdv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    let e = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tdv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('not a ZIP file (no end of central directory)');
    let count = tdv.getUint16(e + 10, true), cdSize = tdv.getUint32(e + 12, true), cdOffset = tdv.getUint32(e + 16, true);
    if (e >= 20 && tdv.getUint32(e - 20, true) === 0x07064b50) {
        const zOff = get64(tdv, e - 20 + 8);
        const z = await readAt(zOff, 56), zdv = new DataView(z.buffer, z.byteOffset, z.byteLength);
        if (zdv.getUint32(0, true) !== 0x06064b50) throw new Error('broken ZIP64 directory');
        count = get64(zdv, 32); cdSize = get64(zdv, 40); cdOffset = get64(zdv, 48);
    }
    const cd = await readAt(cdOffset, cdSize), cdv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
    const out = [];
    let p = 0;
    for (let i = 0; i < count; i++) {
        if (cdv.getUint32(p, true) !== 0x02014b50) throw new Error('broken ZIP directory entry');
        const method = cdv.getUint16(p + 10, true), crc = cdv.getUint32(p + 16, true);
        let csize = cdv.getUint32(p + 20, true), usize = cdv.getUint32(p + 24, true);
        const nlen = cdv.getUint16(p + 28, true), xlen = cdv.getUint16(p + 30, true), clen = cdv.getUint16(p + 32, true);
        let local = cdv.getUint32(p + 42, true);
        const name = dec.decode(cd.subarray(p + 46, p + 46 + nlen));
        // ZIP64 extra: only the fields that are 0xFFFFFFFF above, in this order
        let x = p + 46 + nlen;
        const xend = x + xlen;
        while (x + 4 <= xend) {
            const id = cdv.getUint16(x, true), len = cdv.getUint16(x + 2, true);
            if (id === 0x0001) {
                let q = x + 4;
                if (usize === U32) { usize = get64(cdv, q); q += 8; }
                if (csize === U32) { csize = get64(cdv, q); q += 8; }
                if (local === U32) { local = get64(cdv, q); q += 8; }
            }
            x += 4 + len;
        }
        out.push({ name, local, size: csize, usize, crc, method });
        p = xend + clen;
    }
    for (const f of out) {
        const lh = await readAt(f.local, 30), ldv = new DataView(lh.buffer, lh.byteOffset, lh.byteLength);
        if (ldv.getUint32(0, true) !== 0x04034b50) throw new Error(`broken ZIP entry ${f.name}`);
        f.start = f.local + 30 + ldv.getUint16(26, true) + ldv.getUint16(28, true);
    }
    return out;
}

/** media/<id>__<name> path for a media item. */
export function mediaPath(id, name) {
    return `media/${id}__${String(name || id).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')}`;
}
/** The media id back from a media/<id>__<name> path, or null. */
export function mediaIdFromPath(path) {
    if (!path.startsWith('media/')) return null;
    const i = path.indexOf('__', 6);
    return i > 6 ? path.slice(6, i) : null;
}
