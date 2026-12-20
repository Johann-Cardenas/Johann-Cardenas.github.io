/* ============================================================
   Cutline — the song shelf: a standing list of songs the user edits to
   often, kept across projects. Pure: titles, matching a file to a
   title, and reading the title/artist tags inside audio files.

   Cutline ships the list, never the recordings. Commercial songs cannot
   be redistributed from a public page, so each entry is an empty slot
   until the user adds their own copy once; the copy then lives in this
   browser's storage and every project can use it.

   Files usually come from a downloader or a music library, so a name
   can look like "AC⧸DC - Thunderstruck (Official Video) [v2AC41dglnM].mp3".
   Matching cleans that up and compares word sets, and prefers the
   title/artist tags written inside the file when there are any.
   ============================================================ */

/** The starting shelf. `id` is stable: stored copies are keyed by it. */
export const SONG_SHELF = [
    { id: 'thunderstruck', title: 'Thunderstruck', artist: 'AC/DC' },
    { id: 'money-for-nothing', title: 'Money for Nothing', artist: 'Dire Straits' },
    { id: 'nos-siguen-pegando-abajo', title: 'Nos Siguen Pegando Abajo', artist: 'Charly García' },
    { id: 'flower-in-a-hurricane', title: 'Flower in a Hurricane', artist: 'Justice' },
    { id: 'bitter-sweet-symphony', title: 'Bitter Sweet Symphony', artist: 'The Verve' },
    { id: 'lose-my-mind', title: 'Lose My Mind (feat. Doja Cat)', artist: 'Don Toliver' },
    { id: 'smalltown-boy', title: 'Smalltown Boy', artist: 'Bronski Beat' },
    { id: 'come-on', title: 'Come On!', artist: 'The Hives' },
    { id: 'pumped-up-kicks', title: 'Pumped Up Kicks', artist: 'Foster the People' },
    { id: 'blue-monday', title: 'Blue Monday', artist: 'New Order' }
];

/** Storage id of a shelf song's file (IndexedDB media store). */
export const shelfMediaId = (songId) => 'song_' + songId;
export const isShelfMediaId = (id) => typeof id === 'string' && id.startsWith('song_');

/** A slug for a new shelf entry. */
export function songSlug(title, taken = new Set()) {
    let base = fold(title).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'song';
    let s = base, k = 2;
    while (taken.has(s)) s = `${base}-${k++}`;
    return s;
}

/* ---------------- cleaning and matching ---------------- */

/** Lower case, accents removed, look-alike slashes and quotes unified. */
export function fold(s) {
    return String(s || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[\u2044\u2215\u29F8\uFF0F]/g, '/')        // fraction slash, division slash, big solidus, fullwidth (downloaders swap "/" for these)
        .replace(/[\u2018\u2019\u02BC`´]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/[\u2010-\u2015\u2212]/g, '-')
        .toLowerCase();
}

// Bracketed or trailing phrases that describe the upload, not the song.
const NOISE = /\b(official|music|lyric|lyrics|video|audio|visualizer|visualiser|hd|hq|4k|1080p|720p|remaster(ed)?|\d{4}\s*remaster(ed)?|remastered\s*\d{4}|explicit|clean|radio\s*edit|full\s*version|original\s*mix|mv|m\/v|live|from|soundtrack|ost|topic|vevo|with\s*lyrics|letra|video\s*oficial|oficial|audio\s*oficial)\b/;

/**
 * A file name (or tag) reduced to the words that name the song:
 * extension, track numbers, "[video id]", "(Official Video)" and similar,
 * "- Topic" channel suffixes and featuring credits are removed.
 */
export function cleanTitle(name) {
    let s = fold(name);
    s = s.replace(/\.(mp3|m4a|aac|wav|flac|ogg|oga|opus|webm|mp4|weba|aif|aiff)$/i, '');
    s = s.replace(/\[[^\]]*\]/g, ' ');                                   // [v2AC41dglnM], [Official Video]
    s = s.replace(/\(([^)]*)\)/g, (m, inner) => (NOISE.test(inner) ? ' ' : /\b(feat|ft|featuring|with)\b/.test(inner) ? ' ' : ` ${inner} `));
    s = s.replace(/\b(feat|ft|featuring)\.?\s.+$/i, ' ');                  // trailing "feat. X"
    s = s.replace(/^\s*\d{1,3}\s*[-._)]\s*/, ' ');                        // "01 - ", "3. "
    s = s.replace(/\s-\s*topic\b/g, ' ');
    s = s.replace(/[_]+/g, ' ');
    s = s.replace(/[^a-z0-9/'& -]+/g, ' ');
    return s.replace(/\s+/g, ' ').trim();
}

const STOP = new Set(['the', 'a', 'an', 'and', '&', 'of', 'el', 'la', 'los', 'las', 'de', 'y', 'feat', 'ft', 'by']);
const words = (s) => cleanTitle(s).split(/[\s/-]+/).map((w) => w.replace(/'/g, '')).filter((w) => w && !STOP.has(w));

/**
 * How well a file names a shelf song, 0..1. All of the song's title words
 * must appear for a high score; the artist's words add confidence, extra
 * words in the file name cost a little.
 */
export function matchScore(song, { name = '', title = '', artist = '' } = {}) {
    const want = words(song.title);
    if (!want.length) return 0;
    const list = [...words(title || ''), ...words(name), ...words(artist || '')];
    const fileWords = new Set(list);
    const hit = want.filter((w) => fileWords.has(w)).length;
    // "Bittersweet Symphony" / "Small Town Boy": compare with spaces removed too
    const joined = list.join(''), wantJoined = want.join('');
    const titleCover = joined.includes(wantJoined) ? 1 : hit / want.length;
    if (titleCover < 0.99) return titleCover * 0.5;                       // a missing title word is a different song
    const art = words(song.artist || '');
    const artHit = art.length ? art.filter((w) => fileWords.has(w) || joined.includes(w)).length / art.length : 0;
    const extra = list.filter((w) => !want.includes(w) && !art.includes(w) && !wantJoined.includes(w)).length;
    // a short title ("Come On!") inside a longer name with no sign of the
    // artist is more likely another song ("Come On Eileen")
    if (want.length <= 2 && artHit === 0 && extra > 0) return 0.5;
    return Math.max(0, Math.min(1, 0.7 + 0.25 * artHit - 0.03 * extra + (title ? 0.05 : 0)));
}

/**
 * Assign files to shelf songs. files: [{ name, title?, artist? }].
 * Greedy on the best scores, each song and file used once; a song that
 * already has a file is only replaced when `replace` is set.
 * @returns {{ assigned: {songId, file:number, score}[], unmatched: number[] }}
 */
export function matchFiles(shelf, files, { threshold = 0.6, replace = false } = {}) {
    const pairs = [];
    shelf.forEach((song) => {
        if (song.hasFile && !replace) return;
        files.forEach((f, i) => { const s = matchScore(song, f); if (s >= threshold) pairs.push({ songId: song.id, file: i, score: s }); });
    });
    pairs.sort((a, b) => b.score - a.score);
    const usedSong = new Set(), usedFile = new Set(), assigned = [];
    for (const p of pairs) {
        if (usedSong.has(p.songId) || usedFile.has(p.file)) continue;
        usedSong.add(p.songId); usedFile.add(p.file); assigned.push(p);
    }
    const unmatched = files.map((_, i) => i).filter((i) => !usedFile.has(i));
    return { assigned, unmatched };
}

/** A display title from a messy file name (for files that match nothing). */
export function titleFromName(name) {
    const s = cleanTitle(name);
    const parts = s.split(/\s+-\s+/);
    const t = parts.length > 1 ? parts.slice(1).join(' - ') : s;
    const artist = parts.length > 1 ? parts[0] : '';
    const cap = (x) => x.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
    return { title: cap(t) || 'Untitled song', artist: cap(artist) };
}

/* ---------------- tags inside audio files ---------------- */

/**
 * Title and artist from an MP3's ID3v2 tag (v2.2–v2.4), an ID3v1 tag, or
 * an MP4/M4A "ilst" atom. Returns {} when there is none.
 * @param {ArrayBuffer|Uint8Array} buf  the start of the file is enough for
 *        ID3v2; ID3v1 and MP4 tags need the whole file
 */
export function readAudioTags(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    return readID3v2(u8) || readMP4Tags(u8) || readID3v1(u8) || {};
}

function readID3v2(u8) {
    if (u8.length < 10 || u8[0] !== 0x49 || u8[1] !== 0x44 || u8[2] !== 0x33) return null;       // "ID3"
    const ver = u8[3], flags = u8[5];
    const syncsafe = (i) => ((u8[i] & 0x7f) << 21) | ((u8[i + 1] & 0x7f) << 14) | ((u8[i + 2] & 0x7f) << 7) | (u8[i + 3] & 0x7f);
    const size = syncsafe(6);
    let p = 10;
    const end = Math.min(u8.length, 10 + size);
    if (flags & 0x40 && ver >= 3) p += ver === 4 ? syncsafe(10) : ((u8[10] << 24) | (u8[11] << 16) | (u8[12] << 8) | u8[13]) + 4;   // extended header
    const out = {};
    const idLen = ver === 2 ? 3 : 4, hdr = ver === 2 ? 6 : 10;
    const want = ver === 2 ? { TT2: 'title', TP1: 'artist' } : { TIT2: 'title', TPE1: 'artist' };
    while (p + hdr <= end) {
        const id = String.fromCharCode(...u8.subarray(p, p + idLen));
        if (!/^[A-Z0-9]+$/.test(id)) break;                                 // padding
        const len = ver === 2 ? (u8[p + 3] << 16) | (u8[p + 4] << 8) | u8[p + 5]
            : ver === 4 ? syncsafe(p + 4) : ((u8[p + 4] << 24) | (u8[p + 5] << 16) | (u8[p + 6] << 8) | u8[p + 7]) >>> 0;
        const body = u8.subarray(p + hdr, Math.min(end, p + hdr + len));
        if (want[id] && body.length > 1) out[want[id]] = decodeText(body[0], body.subarray(1));
        p += hdr + len;
        if (len <= 0) break;
    }
    return out.title || out.artist ? out : null;
}

/** ID3 text: encoding byte 0 latin-1, 1 UTF-16 with BOM, 2 UTF-16BE, 3 UTF-8. v2.4 lists are NUL separated. */
function decodeText(enc, b) {
    let s;
    if (enc === 1 || enc === 2) {
        let le = enc === 1, i = 0;
        if (enc === 1 && b.length >= 2) { if (b[0] === 0xff && b[1] === 0xfe) { le = true; i = 2; } else if (b[0] === 0xfe && b[1] === 0xff) { le = false; i = 2; } }
        if (enc === 2) le = false;
        let t = '';
        for (; i + 1 < b.length; i += 2) {
            const c = le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1];
            t += String.fromCharCode(c);
        }
        s = t;
    } else if (enc === 3) s = new TextDecoder('utf-8').decode(b);
    else s = Array.from(b, (c) => String.fromCharCode(c)).join('');
    return s.split('\0').filter(Boolean).join(', ').trim();
}

function readID3v1(u8) {
    if (u8.length < 128) return null;
    const t = u8.subarray(u8.length - 128);
    if (t[0] !== 0x54 || t[1] !== 0x41 || t[2] !== 0x47) return null;      // "TAG"
    const str = (a, b) => Array.from(t.subarray(a, b), (c) => String.fromCharCode(c)).join('').replace(/\0.*$/, '').trim();
    const out = { title: str(3, 33), artist: str(33, 63) };
    return out.title || out.artist ? out : null;
}

/** moov > udta > meta > ilst > ©nam / ©ART > data. */
function readMP4Tags(u8) {
    if (u8.length < 12 || String.fromCharCode(...u8.subarray(4, 8)) !== 'ftyp') return null;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const find = (from, to, path) => {
        let p = from;
        while (p + 8 <= to) {
            let size = dv.getUint32(p);
            const type = String.fromCharCode(...u8.subarray(p + 4, p + 8));
            let head = 8;
            if (size === 1 && p + 16 <= to) { size = Number(dv.getBigUint64(p + 8)); head = 16; }
            if (size === 0) size = to - p;
            if (size < head) return null;
            if (type === path[0]) {
                let inner = p + head;
                if (type === 'meta') inner += 4;                            // full box: version + flags
                return path.length === 1 ? { start: inner, end: Math.min(to, p + size) } : find(inner, Math.min(to, p + size), path.slice(1));
            }
            p += size;
        }
        return null;
    };
    const ilst = find(0, u8.length, ['moov', 'udta', 'meta', 'ilst']);
    if (!ilst) return null;
    const out = {};
    const keys = { '\u00a9nam': 'title', '\u00a9ART': 'artist' };
    let p = ilst.start;
    while (p + 8 <= ilst.end) {
        const size = dv.getUint32(p);
        if (size < 8) break;
        const key = keys[String.fromCharCode(...u8.subarray(p + 4, p + 8))];   // byte 0xA9 decodes to "©"
        if (key) {
            const d = find(p + 8, p + size, ['data']);
            if (d && d.end - d.start > 8) out[key] = new TextDecoder('utf-8').decode(u8.subarray(d.start + 8, d.end)).trim();
        }
        p += size;
    }
    return out.title || out.artist ? out : null;
}
