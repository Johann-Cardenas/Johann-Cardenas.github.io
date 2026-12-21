/* ============================================================
   Cutline — MP4 (ISO/IEC 14496-12) muxer.

   Takes the encoded chunks WebCodecs produces (H.264 / HEVC video,
   AAC / Opus audio) and writes a progressive, "fast start" MP4: the
   moov box BEFORE the media data, so the file plays while it is still
   downloading and every platform's upload checker accepts it.

   The layout is deliberately the simplest valid one: one sample per
   chunk, samples interleaved in time order, 64-bit chunk offsets only
   when the file passes 4 GiB. Decode order is the order the encoder
   emitted; if presentation timestamps are not monotonic (B-frames)
   a composition-offset table (ctts, signed, version 1) is written.

   Verified by reading the output back with Stride Lab's independent
   demuxer (a different author's assumptions about the same format)
   and with a box walker in the test suite.
   ============================================================ */

class Writer {
    constructor(size = 1 << 16) { this.buf = new Uint8Array(size); this.dv = new DataView(this.buf.buffer); this.pos = 0; }
    need(n) {
        if (this.pos + n <= this.buf.length) return;
        let s = this.buf.length * 2;
        while (s < this.pos + n) s *= 2;
        const b = new Uint8Array(s); b.set(this.buf.subarray(0, this.pos));
        this.buf = b; this.dv = new DataView(b.buffer);
    }
    u8(v) { this.need(1); this.dv.setUint8(this.pos, v); this.pos += 1; }
    u16(v) { this.need(2); this.dv.setUint16(this.pos, v); this.pos += 2; }
    i16(v) { this.need(2); this.dv.setInt16(this.pos, v); this.pos += 2; }
    u24(v) { this.u8((v >>> 16) & 255); this.u16(v & 0xffff); }
    u32(v) { this.need(4); this.dv.setUint32(this.pos, v >>> 0); this.pos += 4; }
    i32(v) { this.need(4); this.dv.setInt32(this.pos, v); this.pos += 4; }
    u64(v) { this.u32(Math.floor(v / 4294967296)); this.u32(v % 4294967296); }
    str(s) { for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i)); }
    bytes(b) { this.need(b.length); this.buf.set(b, this.pos); this.pos += b.length; }
    zeros(n) { this.need(n); this.buf.fill(0, this.pos, this.pos + n); this.pos += n; }
    box(type, fn) {
        const start = this.pos;
        this.u32(0); this.str(type);
        fn();
        this.dv.setUint32(start, this.pos - start);
    }
    full(type, version, flags, fn) { this.box(type, () => { this.u8(version); this.u24(flags); fn(); }); }
    out() { return this.buf.slice(0, this.pos); }
}

const MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000];

/** Run-length table of equal consecutive values: [[count, value]...] */
function rle(values) {
    const out = [];
    for (const v of values) {
        const last = out[out.length - 1];
        if (last && last[1] === v) last[0]++; else out.push([1, v]);
    }
    return out;
}

/** Per-track sample tables from WebCodecs-style samples (µs timestamps). */
function prepareTrack(t, timescale) {
    const s = t.samples;
    const pts = s.map((x) => Math.round((x.pts * timescale) / 1e6));
    const sorted = [...pts].sort((a, b) => a - b);
    const dts = sorted.map((v) => v - sorted[0]);
    const base = sorted[0];
    const ptsRel = pts.map((v) => v - base);
    const lastDur = (i) => {
        const own = Math.round(((s[i].duration || 0) * timescale) / 1e6);
        if (own > 0) return own;
        return dts.length > 1 ? dts[i] - dts[i - 1] : 1;
    };
    const durations = dts.map((d, i) => (i + 1 < dts.length ? dts[i + 1] - d : lastDur(i)));
    const offsets = ptsRel.map((p, i) => p - dts[i]);
    const needCtts = offsets.some((o) => o !== 0);
    const total = dts.length ? dts[dts.length - 1] + durations[durations.length - 1] : 0;
    return { pts: ptsRel, dts, durations, offsets, needCtts, total, sizes: s.map((x) => x.data.byteLength), sync: s.map((x) => x.key !== false) };
}

function writeStbl(w, t, prep, chunkOffsets, use64, writeStsd) {
    w.box('stbl', () => {
        writeStsd();
        w.full('stts', 0, 0, () => {
            const runs = rle(prep.durations);
            w.u32(runs.length);
            for (const [c, v] of runs) { w.u32(c); w.u32(v); }
        });
        if (prep.needCtts) {
            w.full('ctts', 1, 0, () => {
                const runs = rle(prep.offsets);
                w.u32(runs.length);
                for (const [c, v] of runs) { w.u32(c); w.i32(v); }
            });
        }
        if (t.kind === 'video' && prep.sync.some((k) => !k)) {
            w.full('stss', 0, 0, () => {
                const idx = prep.sync.map((k, i) => (k ? i + 1 : 0)).filter(Boolean);
                w.u32(idx.length);
                for (const i of idx) w.u32(i);
            });
        }
        w.full('stsc', 0, 0, () => { w.u32(1); w.u32(1); w.u32(1); w.u32(1); });
        w.full('stsz', 0, 0, () => { w.u32(0); w.u32(prep.sizes.length); for (const s of prep.sizes) w.u32(s); });
        if (use64) w.full('co64', 0, 0, () => { w.u32(chunkOffsets.length); for (const o of chunkOffsets) w.u64(o); });
        else w.full('stco', 0, 0, () => { w.u32(chunkOffsets.length); for (const o of chunkOffsets) w.u32(o); });
    });
}

function videoEntry(w, v) {
    const type = v.codec === 'hevc' ? 'hvc1' : v.codec === 'vp9' ? 'vp09' : v.codec === 'av1' ? 'av01' : 'avc1';
    const cfg = v.codec === 'hevc' ? 'hvcC' : v.codec === 'vp9' ? 'vpcC' : v.codec === 'av1' ? 'av1C' : 'avcC';
    w.box(type, () => {
        w.zeros(6); w.u16(1);               // reserved, data_reference_index
        w.zeros(16);                        // pre_defined, reserved
        w.u16(v.width); w.u16(v.height);
        w.u32(0x00480000); w.u32(0x00480000); // 72 dpi
        w.u32(0); w.u16(1);                 // reserved, frame_count
        const name = 'Cutline';
        w.u8(name.length); w.str(name); w.zeros(31 - name.length);
        w.u16(0x0018); w.i16(-1);
        if (v.description) {
            if (cfg === 'vpcC') w.full(cfg, 1, 0, () => w.bytes(v.description));
            else w.box(cfg, () => w.bytes(v.description));
        }
        w.box('pasp', () => { w.u32(1); w.u32(1); });
        const c = nclx(v.colorSpace);
        w.box('colr', () => { w.str('nclx'); w.u16(c.primaries); w.u16(c.transfer); w.u16(c.matrix); w.u8(c.fullRange ? 0x80 : 0); });
    });
}

/* WebCodecs VideoColorSpace names -> ISO/IEC 23091-2 code points. */
const PRIMARIES = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 };
const TRANSFER = { bt709: 1, smpte170m: 6, linear: 8, 'iec61966-2-1': 13, pq: 16, hlg: 18 };
const COEFFS = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9 };

/**
 * The colr box must describe the stream as the encoder wrote it. A box that
 * disagrees with the stream's own VUI (Chrome's hardware encoder writes full
 * range, its software encoder limited range) shows wrong levels in players
 * that trust the container. Without a reported colour space: BT.709 limited.
 */
export function nclx(cs) {
    if (!cs) return { primaries: 1, transfer: 1, matrix: 1, fullRange: false };
    return {
        primaries: PRIMARIES[cs.primaries] ?? 1,
        transfer: TRANSFER[cs.transfer] ?? 1,
        matrix: COEFFS[cs.matrix] ?? 1,
        fullRange: !!cs.fullRange
    };
}

function descriptor(w, tag, body) {
    // expandable size, always written as four bytes
    const len = body.length;
    w.u8(tag);
    w.u8(0x80 | ((len >> 21) & 0x7f)); w.u8(0x80 | ((len >> 14) & 0x7f)); w.u8(0x80 | ((len >> 7) & 0x7f)); w.u8(len & 0x7f);
    w.bytes(body);
}

function esds(a) {
    const asc = a.description || aacConfig(a.sampleRate, a.channels);
    const dsi = new Writer(64); descriptor(dsi, 0x05, asc);
    const dcd = new Writer(64);
    dcd.u8(0x40); dcd.u8(0x15); dcd.u24(0); dcd.u32(a.bitrate || 192000); dcd.u32(a.bitrate || 192000);
    dcd.bytes(dsi.out());
    const dcdW = new Writer(64); descriptor(dcdW, 0x04, dcd.out());
    const sl = new Writer(8); descriptor(sl, 0x06, Uint8Array.of(0x02));
    const es = new Writer(128); es.u16(2); es.u8(0); es.bytes(dcdW.out()); es.bytes(sl.out());
    const out = new Writer(160); descriptor(out, 0x03, es.out());
    return out.out();
}

/** AudioSpecificConfig for AAC-LC when the encoder did not supply one. */
export function aacConfig(sampleRate, channels) {
    const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
    const idx = Math.max(0, rates.indexOf(sampleRate));
    return Uint8Array.of((2 << 3) | (idx >> 1), ((idx & 1) << 7) | (channels << 3));
}

/** Opus: WebCodecs hands over an OpusHead (little-endian); MP4 wants dOps (big-endian). */
function dOps(a) {
    const d = a.description;
    const w = new Writer(32);
    w.u8(0);
    w.u8(a.channels);
    const preSkip = d && d.length >= 12 ? d[10] | (d[11] << 8) : 312;
    w.u16(preSkip);
    w.u32(a.sampleRate);
    w.i16(0);
    w.u8(0);
    return w.out();
}

function audioEntry(w, a) {
    const opus = a.codec === 'opus';
    w.box(opus ? 'Opus' : 'mp4a', () => {
        w.zeros(6); w.u16(1);
        w.zeros(8);
        w.u16(a.channels); w.u16(16); w.u16(0); w.u16(0);
        w.u32((opus ? 48000 : a.sampleRate) * 65536 >>> 0);
        if (opus) w.box('dOps', () => w.bytes(dOps(a)));
        else w.full('esds', 0, 0, () => w.bytes(esds(a)));
    });
}

/**
 * @param {{video?:object, audio?:object}} tracks
 *   video: { codec:'avc'|'hevc'|'vp9'|'av1', width, height, description:Uint8Array, samples:[{data,pts,duration,key}] }
 *   audio: { codec:'aac'|'opus', sampleRate, channels, description, bitrate, samples:[{data,pts,duration}] }
 * @returns {Uint8Array}
 */
export function muxMP4({ video, audio, comment = '' }) {
    const tracks = [];
    if (video && video.samples.length) tracks.push({ kind: 'video', ...video, timescale: video.timescale || 90000 });
    if (audio && audio.samples.length) tracks.push({ kind: 'audio', ...audio, timescale: audio.codec === 'opus' ? 48000 : audio.sampleRate });
    if (!tracks.length) throw new Error('nothing to mux');
    tracks.forEach((t, i) => { t.id = i + 1; t.prep = prepareTrack(t, t.timescale); });

    // interleave in decode-time order
    const order = [];
    for (const t of tracks) t.samples.forEach((s, i) => order.push({ t, i, time: t.prep.dts[i] / t.timescale }));
    order.sort((a, b) => a.time - b.time || a.t.id - b.t.id);
    const mdatPayload = order.reduce((s, o) => s + o.t.samples[o.i].data.byteLength, 0);

    const ftyp = new Writer(64);
    ftyp.box('ftyp', () => { ftyp.str('isom'); ftyp.u32(0x200); for (const b of ['isom', 'iso2', tracks.some((t) => t.codec === 'hevc') ? 'hvc1' : 'avc1', 'mp41']) ftyp.str(b); });
    const ftypBytes = ftyp.out();

    const movieScale = 1000;
    const buildMoov = (offsets, use64) => {
        const w = new Writer();
        const durMs = Math.max(...tracks.map((t) => Math.round((t.prep.total * movieScale) / t.timescale)));
        w.box('moov', () => {
            w.full('mvhd', 0, 0, () => {
                w.u32(0); w.u32(0); w.u32(movieScale); w.u32(durMs);
                w.u32(0x00010000); w.u16(0x0100); w.zeros(10);
                for (const m of MATRIX) w.u32(m);
                w.zeros(24); w.u32(tracks.length + 1);
            });
            for (const t of tracks) {
                w.box('trak', () => {
                    w.full('tkhd', 0, 3, () => {
                        w.u32(0); w.u32(0); w.u32(t.id); w.u32(0);
                        w.u32(Math.round((t.prep.total * movieScale) / t.timescale));
                        w.zeros(8); w.u16(0); w.u16(t.kind === 'audio' ? 1 : 0);
                        w.u16(t.kind === 'audio' ? 0x0100 : 0); w.u16(0);
                        for (const m of MATRIX) w.u32(m);
                        w.u32(t.kind === 'video' ? t.width * 65536 : 0); w.u32(t.kind === 'video' ? t.height * 65536 : 0);
                    });
                    w.box('mdia', () => {
                        w.full('mdhd', 0, 0, () => { w.u32(0); w.u32(0); w.u32(t.timescale); w.u32(t.prep.total); w.u16(0x55c4); w.u16(0); });
                        w.full('hdlr', 0, 0, () => {
                            w.u32(0); w.str(t.kind === 'video' ? 'vide' : 'soun'); w.zeros(12);
                            w.str(t.kind === 'video' ? 'VideoHandler' : 'SoundHandler'); w.u8(0);
                        });
                        w.box('minf', () => {
                            if (t.kind === 'video') w.full('vmhd', 0, 1, () => { w.u16(0); w.u16(0); w.u16(0); w.u16(0); });
                            else w.full('smhd', 0, 0, () => { w.u16(0); w.u16(0); });
                            w.box('dinf', () => w.full('dref', 0, 0, () => { w.u32(1); w.full('url ', 0, 1, () => {}); }));
                            writeStbl(w, t, t.prep, offsets.get(t.id), use64, () => {
                                w.full('stsd', 0, 0, () => { w.u32(1); if (t.kind === 'video') videoEntry(w, t); else audioEntry(w, t); });
                            });
                        });
                    });
                });
            }
            // QuickTime-style text atoms: ©too (encoding tool) and ©cmt (provenance note)
            const textAtom = (type, s) => w.box(type, () => { const b = new TextEncoder().encode(s); w.u16(b.length); w.u16(0x55c4); w.bytes(b); });
            w.box('udta', () => { textAtom('©too', 'Cutline (WebCodecs)'); if (comment) textAtom('©cmt', comment); });
        });
        return w.out();
    };

    const use64 = ftypBytes.length + mdatPayload + 1e6 > 0xffffffff;
    // pass 1 sizes the moov with placeholder offsets; pass 2 fills them in
    const zeroOffsets = new Map(tracks.map((t) => [t.id, new Array(t.samples.length).fill(0)]));
    const moovSize = buildMoov(zeroOffsets, use64).length;
    const mdatHeader = use64 ? 16 : 8;
    let pos = ftypBytes.length + moovSize + mdatHeader;
    const offsets = new Map(tracks.map((t) => [t.id, new Array(t.samples.length)]));
    for (const o of order) { offsets.get(o.t.id)[o.i] = pos; pos += o.t.samples[o.i].data.byteLength; }
    const moov = buildMoov(offsets, use64);
    if (moov.length !== moovSize) throw new Error('moov size changed between passes');

    const total = ftypBytes.length + moov.length + mdatHeader + mdatPayload;
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    out.set(ftypBytes, 0);
    out.set(moov, ftypBytes.length);
    let p = ftypBytes.length + moov.length;
    if (use64) {
        dv.setUint32(p, 1); out.set([0x6d, 0x64, 0x61, 0x74], p + 4);
        dv.setUint32(p + 8, Math.floor((mdatPayload + 16) / 4294967296)); dv.setUint32(p + 12, (mdatPayload + 16) % 4294967296);
        p += 16;
    } else {
        dv.setUint32(p, mdatPayload + 8); out.set([0x6d, 0x64, 0x61, 0x74], p + 4);
        p += 8;
    }
    for (const o of order) { const d = o.t.samples[o.i].data; out.set(d instanceof Uint8Array ? d : new Uint8Array(d), p); p += d.byteLength; }
    return out;
}

/** Walk top-level / nested boxes (used by tests and the export report). */
export function listBoxes(bytes, start = 0, end = bytes.length, depth = 0, out = []) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const containers = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'dinf', 'udta', 'edts']);
    let p = start;
    while (p + 8 <= end) {
        let size = dv.getUint32(p);
        const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
        let hdr = 8;
        if (size === 1) { size = dv.getUint32(p + 8) * 4294967296 + dv.getUint32(p + 12); hdr = 16; }
        if (size < hdr || p + size > end) throw new RangeError(`bad box ${type} at ${p}`);
        out.push({ type, start: p, size, depth });
        if (containers.has(type)) listBoxes(bytes, p + hdr, p + size, depth + 1, out);
        p += size;
    }
    return out;
}
