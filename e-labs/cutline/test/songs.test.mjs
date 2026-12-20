/* Song shelf (matching, tags) and beat layouts (planning, frame alignment, timeline). */
import { group, check, checkNear } from './harness.mjs';
import { createProject, createMedia, mainTrack, clipById } from '../src/engine/project.js';
import { SONG_SHELF, cleanTitle, matchScore, matchFiles, readAudioTags, titleFromName, songSlug, shelfMediaId, isShelfMediaId } from '../src/engine/songs.js';
import { beatGrid, snapExtract, suggestExtracts, planLayouts, alignCuts, buildBeatLayout, fillSlots, replaceSlot, PACES, SYNC_DETECT, clampSegment, segmentSpeed, emptySlots, SEGMENT_SPEED } from '../src/engine/beatplan.js';
import { analyzeMusic, refineBeats } from '../src/engine/beats.js';
import { mixToMono } from '../src/engine/dsp.js';
import { clickTrack, generateTrack } from '../src/engine/music.js';

/** A beat analysis: `n` beats from t0, optional tempo drift (fraction), downbeats every 4. */
function analysis(bpm, n, { t0 = 0.5, drift = 0, strength } = {}) {
    const times = [];
    let t = t0;
    for (let i = 0; i < n; i++) { times.push(+t.toFixed(4)); t += (60 / bpm) * (1 + drift * Math.sin(i / 7)); }
    return { bpm, times, downbeats: times.filter((_, i) => i % 4 === 0), strength: strength ? times.map((_, i) => strength(i)) : undefined, onsets: [] };
}
const onGrid = (x, grid, eps = 1e-6) => grid.some((g) => Math.abs(g - x) < eps);

// ---- tag fixtures ----
function id3v23(frames) {
    const body = [];
    for (const [id, bytes] of frames) {
        const len = bytes.length;
        body.push(...[...id].map((c) => c.charCodeAt(0)), (len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, 0, 0, ...bytes);
    }
    const size = body.length + 16;   // with padding
    const ss = [(size >> 21) & 127, (size >> 14) & 127, (size >> 7) & 127, size & 127];
    return new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, ...ss, ...body, ...new Array(16).fill(0), 0xff, 0xfb, 0x90, 0x00]);
}
const utf16bom = (s) => [1, 0xff, 0xfe, ...[...s].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])];
const latin1 = (s) => [0, ...[...s].map((c) => c.charCodeAt(0))];
function id3v24utf8(title, artist) {
    const enc = (s) => [3, ...new TextEncoder().encode(s)];
    const frame = (id, b) => { const n = b.length; return [...[...id].map((c) => c.charCodeAt(0)), (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127, 0, 0, ...b]; };
    const body = [...frame('TIT2', enc(title)), ...frame('TPE1', enc(artist))];
    const n = body.length;
    return new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127, ...body]);
}
function box(type, payload) {
    const t = [...type].map((c) => c.charCodeAt(0) & 255);
    const n = 8 + payload.length;
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255, ...t, ...payload];
}
function m4aTags(title, artist) {
    const data = (s) => box('data', [0, 0, 0, 1, 0, 0, 0, 0, ...new TextEncoder().encode(s)]);
    const ilst = box('ilst', [...box('\u00a9nam', data(title)), ...box('\u00a9ART', data(artist))]);
    const meta = box('meta', [0, 0, 0, 0, ...box('hdlr', new Array(25).fill(0)), ...ilst]);
    return new Uint8Array([...box('ftyp', [...'M4A '].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0])), ...box('moov', box('udta', meta))]);
}

export default function run() {
    group('songs: shelf and file names');
    {
        check('ten songs on the starting shelf', SONG_SHELF.length === 10);
        check('shelf ids are unique', new Set(SONG_SHELF.map((s) => s.id)).size === 10);
        check('shelf media ids are recognisable', isShelfMediaId(shelfMediaId('blue-monday')) && !isShelfMediaId('m_abc'));
        check('clean: downloader name', cleanTitle('AC⧸DC - Thunderstruck (Official Video) [v2AC41dglnM].mp3') === 'ac/dc - thunderstruck');
        check('clean: track number, remaster, feat', cleanTitle('03. Don Toliver - Lose My Mind (feat. Doja Cat) [From F1® The Movie] (Remastered 2025).m4a') === 'don toliver - lose my mind');
        check('clean: accents and Spanish', cleanTitle('Charly García - Nos Siguen Pegando Abajo (Video Oficial).mp3') === 'charly garcia - nos siguen pegando abajo');
        check('clean: "- Topic" channel', cleanTitle('New Order - Topic - Blue Monday.opus').includes('blue monday'));
        const T = (id) => SONG_SHELF.find((s) => s.id === id);
        const names = {
            'thunderstruck': 'AC⧸DC - Thunderstruck (Official Video) [v2AC41dglnM].mp3',
            'money-for-nothing': 'Dire Straits - Money For Nothing (Official Music Video) [wTP2RUD_cL0].mp3',
            'nos-siguen-pegando-abajo': 'Charly García - Nos Siguen Pegando Abajo (Video Oficial).mp3',
            'flower-in-a-hurricane': 'Justice, SZA, Tame Impala, King Gizzard & The Lizard Wizard - Flower In A Hurricane (Official Audio).mp3',
            'bitter-sweet-symphony': 'The Verve - Bittersweet Symphony (Official Music Video).mp3',
            'lose-my-mind': 'Don Toliver, Doja Cat - Lose My Mind (From F1® The Movie) [Official Video].mp3',
            'smalltown-boy': 'Bronski Beat - Small Town Boy (Official Video).mp3',
            'come-on': 'The Hives - Come On! (Official Video).mp3',
            'pumped-up-kicks': 'Foster The People - Pumped Up Kicks (Official Video).mp3',
            'blue-monday': 'New Order - Blue Monday \'88 (Official Music Video).mp3'
        };
        const files = Object.values(names).map((name) => ({ name }));
        const shuffled = [...files].reverse();
        const r = matchFiles(SONG_SHELF, shuffled);
        const got = Object.fromEntries(r.assigned.map((a) => [a.songId, shuffled[a.file].name]));
        const wrong = Object.entries(names).filter(([id, n]) => got[id] !== n).map(([id]) => id);
        check('all ten downloader file names land on the right song', wrong.length === 0, wrong.join(', '));
        check('nothing left unmatched', r.unmatched.length === 0);
        check('"Come On Eileen" is not "Come On!"', matchScore(T('come-on'), { name: 'Dexys Midnight Runners - Come On Eileen.mp3' }) < 0.6);
        check('"Come On!" by the Hives with no artist in the name still matches', matchScore(T('come-on'), { name: 'Come On!.mp3' }) >= 0.6);
        check('a cover with the title alone still needs the title words', matchScore(T('pumped-up-kicks'), { name: 'Pumped Up.mp3' }) < 0.6);
        check('tags win over a useless file name', matchScore(T('blue-monday'), { name: 'track07.mp3', title: 'Blue Monday', artist: 'New Order' }) >= 0.9);
        const filled = SONG_SHELF.map((s, i) => ({ ...s, hasFile: i === 0 }));
        check('a song that has a file is not replaced unless asked', !matchFiles(filled, [{ name: 'AC/DC - Thunderstruck.mp3' }]).assigned.length);
        check('title from an unknown file', titleFromName('Daft Punk - One More Time (Official Video) [FGBhQbmPwH8].mp3').title === 'One More Time');
        check('slugs do not collide', songSlug('Blue Monday', new Set(['blue-monday'])) === 'blue-monday-2');
    }

    group('songs: tags inside audio files');
    {
        const a = readAudioTags(id3v23([['TIT2', utf16bom('Smalltown Boy')], ['TPE1', latin1('Bronski Beat')]]));
        check('ID3v2.3 UTF-16 title + latin-1 artist', a.title === 'Smalltown Boy' && a.artist === 'Bronski Beat', JSON.stringify(a));
        const b = readAudioTags(id3v24utf8('Nos Siguen Pegando Abajo', 'Charly García'));
        check('ID3v2.4 UTF-8 with accents', b.title === 'Nos Siguen Pegando Abajo' && b.artist === 'Charly García', JSON.stringify(b));
        const v1 = new Uint8Array(400);
        v1.set([0x54, 0x41, 0x47], 272); v1.set([...'Blue Monday'].map((c) => c.charCodeAt(0)), 275); v1.set([...'New Order'].map((c) => c.charCodeAt(0)), 305);
        const c = readAudioTags(v1);
        check('ID3v1 at the end of the file', c.title === 'Blue Monday' && c.artist === 'New Order', JSON.stringify(c));
        const d = readAudioTags(m4aTags('Come On!', 'The Hives'));
        check('M4A ilst ©nam/©ART', d.title === 'Come On!' && d.artist === 'The Hives', JSON.stringify(d));
        check('no tag: empty object', Object.keys(readAudioTags(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).length === 0);
    }

    group('beat layouts: extracts');
    {
        const A = analysis(120, 64);           // 0.5 s beats, 2 s bars, first downbeat 0.5
        const ex = snapExtract(A, 3.3, 12);
        check('extract starts on the nearest downbeat', ex.start === 2.5 || ex.start === 4.5);
        checkNear('12 s at 2 s bars is 6 bars', ex.bars, 6, 0);
        checkNear('extract length is whole bars', ex.end - ex.start, 12, 1e-6);
        const late = snapExtract(A, 31, 12);
        check('near the end the window slides back instead of shrinking', late.bars === 6 && late.end <= A.times.at(-1) + 1e-9);
        const sug = suggestExtracts({ ...A, strength: A.times.map((_, i) => (i >= 40 && i < 56 ? 1 : 0.2)) }, [{ start: 0.5, end: 16, energy: 0.4 }, { start: 16.5, end: 32, energy: 1, label: 'peak' }], 8);
        check('strongest section is suggested first', sug[0].kind === 'peak' && Math.abs(sug[0].start - 16.5) < 1e-9);
        check('hardest-hitting window found', sug.some((s) => s.kind === 'hits' && Math.abs(s.start - A.times[40]) < 1e-9));
    }

    group('beat layouts: planning');
    {
        const A = analysis(120, 64);
        const ex = snapExtract(A, 0.5, 8);                               // 4 bars, 16 beats, 8 s
        const L = planLayouts(A, ex, { pace: 'balanced' });
        const grid = A.times.map((t) => t - ex.start);
        check('several layouts offered', L.length >= 5, String(L.length));
        check('every layout covers the extract exactly', L.every((l) => Math.abs(l.slots.at(-1).t1 - (ex.end - ex.start)) < 1e-9 && l.slots[0].t0 === 0));
        check('every cut is on a detected beat', L.every((l) => l.slots.every((s) => onGrid(s.t0, grid) && onGrid(s.t1, grid))));
        const bars = L.find((l) => l.id === 'every-4');
        check('"every bar": 4 clips of 2 s', bars && bars.count === 4 && Math.abs(bars.mean - 2) < 1e-9, bars && bars.summary);
        check('the summary says so', bars.summary.startsWith('4 clips × 1 bar (2.00 s'), bars.summary);
        check('exactly one recommended', L.filter((l) => l.recommended).length === 1);
        const calm = planLayouts(A, ex, { pace: 'calm' })[0], fast = planLayouts(A, ex, { pace: 'energetic' })[0];
        check('pace changes the recommendation', calm.mean > fast.mean, `${calm.mean} vs ${fast.mean}`);
        const five = planLayouts(A, ex, { clips: 5 });
        check('"clips I have" comes first with that count', five[0].yours && five[0].count === 5 && five[0].recommended);
        const four = planLayouts(A, ex, { clips: 4 });
        check('a count that equals "every bar" still comes first, under that name', four[0].yours && four[0].id === 'every-4' && four[0].recommended, four[0].name);
        const cutsOnBars = five[0].slots.slice(1).filter((s) => grid.indexOf(s.t0) % 4 === 0 || A.downbeats.includes(+(s.t0 + ex.start).toFixed(4))).length;
        check('5 clips in 4 bars: cuts on bar or half-bar lines', five[0].slots.slice(1).every((s) => { const i = s.b0; return i % 2 === 0; }), five[0].units.join(','));
        check('5 clips are as even as whole half-bars allow', five[0].max - five[0].min <= 1 + 1e-9, five[0].units.join(','));
        void cutsOnBars;
        const build = L.find((l) => l.kind === 'build');
        check('build-up gets faster', build && build.slots[0].dur > build.slots.at(-1).dur, build && build.units.join(','));
        check('hook is the build-up reversed', L.find((l) => l.kind === 'hook').units.join() === [...build.units].reverse().join());
        // accents: strong hits off the bar line should attract cuts
        const S = analysis(120, 64, { strength: (i) => ([3, 6, 11, 13].includes(i) ? 1 : 0.15) });
        const acc = planLayouts(S, snapExtract(S, 0.5, 8), { pace: 'balanced' }).find((l) => l.kind === 'accents');
        const accCuts = acc.slots.slice(1).map((s) => s.b0);
        check('accent layout cuts on the strong beats', [3, 6, 11, 13].filter((b) => accCuts.includes(b)).length >= 3, accCuts.join(','));
        // section change inside the extract
        const ch = planLayouts(A, snapExtract(A, 0.5, 16), { sections: [{ start: 8.5, end: 20, energy: 1 }] }).find((l) => l.kind === 'change');
        check('section change: long before, short after', ch && ch.slots.filter((s) => s.t1 <= 8 + 1e-9).every((s) => s.beats === 4) && ch.slots.filter((s) => s.t0 >= 8 - 1e-9).every((s) => s.beats <= 2), ch && ch.units.join(','));
        // very fast tempo: never a cut on every beat
        const F = analysis(220, 64);
        check('at 220 BPM no layout cuts on single beats', planLayouts(F, snapExtract(F, 0.5, 8)).every((l) => l.units.every((u) => u >= 2)));
        // drifting live tempo: cuts follow the measured beats, not a BPM grid
        const D = analysis(132, 80, { drift: 0.04 });
        const dex = snapExtract(D, 3, 12);
        const dl = planLayouts(D, dex).find((l) => l.id === 'every-4');
        const dgrid = D.times.map((t) => t - dex.start);
        check('drifting tempo: bar cuts on the measured beats', dl.slots.every((s) => onGrid(s.t1, dgrid)));
        check('drifting tempo: bars differ in length', dl.max - dl.min > 0.01, `${dl.min}..${dl.max}`);
        check('summary marks uneven bars as approximate', dl.summary.includes('≈'), dl.summary);
    }

    group('beat layouts: frames and timeline');
    {
        const w = (e) => (e > 0 ? e / SYNC_DETECT.soundFirst : -e / SYNC_DETECT.pictureFirst);
        for (const fps of [24, 25, 30, 60]) {
            for (const [bpm, t0] of [[128, 0.37], [97, 1.13], [174, 0.52]]) {
                const A = analysis(bpm, 80, { t0 });
                const times = A.times.slice(8, 41);
                const al = alignCuts(times, fps);
                const tag = `${fps} fps, ${bpm} BPM`;
                check(`${tag}: cuts on frames, first at 0`, al.cuts[0] === 0 && al.cuts.every((c) => Math.abs(c * fps - Math.round(c * fps)) < 1e-6));
                check(`${tag}: no cut more than 0.3 frame after its beat`, al.late <= 0.3 / fps + 1e-9, (al.late * 1000).toFixed(2) + ' ms');
                check(`${tag}: no cut more than 0.75 frame before its beat`, al.early <= 0.75 / fps + 1e-9, (al.early * 1000).toFixed(2) + ' ms');
                // against plain rounding with the song started on the extract
                const naive = times.map((t) => { const x = t - times[0]; return Math.round(x * fps) / fps - x; });
                const naiveLate = Math.max(0, ...naive);
                check(`${tag}: never later than plain rounding`, al.late <= naiveLate + 1e-12, `${(al.late * 1000).toFixed(2)} vs ${(naiveLate * 1000).toFixed(2)} ms`);
                const errs = times.map((t, i) => al.cuts[i] - (t - al.musicIn));
                check(`${tag}: reported late/early match the cuts`, Math.abs(Math.max(0, ...errs) - al.late) < 1e-9 && Math.abs(Math.max(0, ...errs.map((e) => -e)) - al.early) < 1e-9);
                check(`${tag}: weighted offset no worse than plain rounding`, Math.max(...errs.map(w)) <= Math.max(...naive.map(w)) + 1e-12);
            }
        }
        const p = createProject();
        const song = createMedia({ id: 'song_test', name: 'Test song.mp3', kind: 'audio', duration: 40, hasAudio: true });
        const A = analysis(124, 80, { t0: 0.41, drift: 0.01 });
        song.analysis = { beats: A };
        const ex = snapExtract(A, 10, 12);
        const lay = planLayouts(A, ex).find((l) => l.id === 'every-4');
        const r = buildBeatLayout(p, { media: song, analysis: A, extract: ex, layout: lay });
        const main = mainTrack(p);
        const slots = p.clips.filter((c) => c.trackId === main.id).sort((a, b) => a.start - b.start);
        const music = clipById(p, r.musicId);
        check('one placeholder per slot', slots.length === lay.count && slots.every((c) => c.kind === 'color' && c.slot));
        checkNear('music starts at 0', music.start, 0, 0);
        checkNear('music runs exactly as long as the slots', music.duration, slots.at(-1).start + slots.at(-1).duration, 1e-9);
        const beatsOnTimeline = A.times.map((t) => t - music.in);
        const worst = Math.max(...slots.map((c) => Math.min(...beatsOnTimeline.map((b) => Math.abs(b - c.start)))));
        check('every slot starts within the reported offset of a beat', worst <= r.maxErr + 1e-9, `${(worst * 1000).toFixed(2)} ms`);
        check('no slot starts more than 0.3 frame after its beat', r.late <= 0.3 / p.canvas.fps + 1e-9, (r.late * 1000).toFixed(2) + ' ms');
        const lateOnTimeline = Math.max(...slots.map((c) => { const b = beatsOnTimeline.reduce((m, x) => (Math.abs(x - c.start) < Math.abs(m - c.start) ? x : m), Infinity); return c.start - b; }));
        check('measured on the timeline too', lateOnTimeline <= r.late + 1e-9, (lateOnTimeline * 1000).toFixed(2) + ' ms');
        check('the song is the project media', p.media.song_test === song);
        // again with another layout: replaces, does not stack
        const lay2 = planLayouts(A, ex).find((l) => l.id === 'every-2');
        buildBeatLayout(p, { media: song, analysis: A, extract: ex, layout: lay2 });
        check('a second layout replaces the first layout\'s music', p.clips.filter((c) => c.fromLayout).length === 1);
        check('and its slots', p.clips.filter((c) => c.trackId === main.id).length === lay2.count);
        // fill with footage
        const v1 = createMedia({ id: 'v1', name: 'a.mp4', kind: 'video', duration: 5, width: 1080, height: 1920, fps: 30 });
        const v2 = createMedia({ id: 'v2', name: 'b.mp4', kind: 'video', duration: 0.4, width: 1080, height: 1920, fps: 30 });
        const im = createMedia({ id: 'im', name: 'c.jpg', kind: 'image', width: 1080, height: 1920 });
        Object.assign(p.media, { v1, v2, im });
        const before = p.clips.filter((c) => c.trackId === main.id).sort((a, b) => a.start - b.start).map((c) => [c.start, c.duration]);
        const made = fillSlots(p, [{ mediaId: 'v1' }, { mediaId: 'v2' }, { mediaId: 'im' }]);
        const after = p.clips.filter((c) => c.trackId === main.id).sort((a, b) => a.start - b.start);
        check('every slot filled', made.length === before.length && after.every((c) => c.kind !== 'color'));
        check('slot timing unchanged by filling', after.every((c, i) => Math.abs(c.start - before[i][0]) < 1e-9 && Math.abs(c.duration - before[i][1]) < 1e-9));
        const shortOne = after.find((c) => c.mediaId === 'v2');
        check('footage shorter than its slot is slowed to fit', shortOne.speed.value < 1 && Math.abs(shortOne.out - 0.4) < 0.02, `speed ${shortOne.speed.value}, out ${shortOne.out}`);
        const v1s = after.filter((c) => c.mediaId === 'v1');
        check('one video feeds several slots in order', v1s.length >= 2 && v1s[1].in >= v1s[0].out - 1e-9);
        check('footage sound muted so the song carries the edit', after.filter((c) => c.audio).every((c) => c.audio.mute));
        check('filled clips stay slots (can be refilled)', after.every((c) => c.slot));
        const third = after[2];
        const swapped = replaceSlot(p, third.id, { mediaId: 'im' });
        check('one slot refilled: same start and length', swapped && swapped.kind === 'image' && Math.abs(swapped.start - third.start) < 1e-9 && Math.abs(swapped.duration - third.duration) < 1e-9);
        check('refilling one slot leaves the others alone', p.clips.filter((c) => c.trackId === main.id).length === after.length);

        // v1.3: the part of a clip picked in the segment picker
        const fps = p.canvas.fps;
        const slot = p.clips.filter((c) => c.trackId === main.id).sort((a, b) => a.start - b.start)[1];
        const sd = slot.duration;
        const exact = replaceSlot(p, slot.id, { mediaId: 'v1', in: 2.2, out: 2.2 + sd, exact: true });
        check('picked part used exactly at 1x', Math.abs(exact.in - 2.2) < 0.5 / fps + 1e-9 && Math.abs(exact.speed.value - 1) < 1e-9, `in ${exact.in}, speed ${exact.speed.value}`);
        check('picked part keeps the slot\'s start and length', Math.abs(exact.start - slot.start) < 1e-9 && Math.abs(exact.duration - sd) < 1e-9);
        const slow = replaceSlot(p, exact.id, { mediaId: 'v1', in: 1, out: 1 + sd / 2, exact: true });
        check('half-length part plays at 0.5x to fill the slot', Math.abs(slow.speed.value - 0.5) < 1e-6 && Math.abs(slow.duration - sd) < 1e-9, `speed ${slow.speed.value}`);
        const fast = replaceSlot(p, slow.id, { mediaId: 'v1', in: 0, out: sd * 2, exact: true });
        check('double-length part plays at 2x', Math.abs(fast.speed.value - 2) < 1e-6 && Math.abs(fast.out - sd * 2) < 1e-6, `speed ${fast.speed.value}, out ${fast.out}`);
        const late = replaceSlot(p, fast.id, { mediaId: 'v1', in: 4.9, out: 4.9 + sd, exact: true });
        check('a part past the end of the clip is pulled back inside it', late.out <= 5 + 1e-9 && Math.abs(late.out - late.in - sd) < 1e-6, `in ${late.in}, out ${late.out}`);
        check('still a slot after picking a part', !!late.slot && late.slot.index === slot.slot.index);

        // only the empty slots
        buildBeatLayout(p, { media: song, analysis: A, extract: ex, layout: lay2 });
        const all = emptySlots(p);
        check('a fresh layout: every slot empty', all.length === lay2.count);
        replaceSlot(p, all[0].id, { mediaId: 'im' });
        check('filling one leaves one fewer empty', emptySlots(p).length === lay2.count - 1);
        const firstMedia = p.clips.filter((c) => c.trackId === main.id).sort((a, b) => a.start - b.start)[0].mediaId;
        const nEmpty = fillSlots(p, [{ mediaId: 'v1' }], { onlyEmpty: true }).length;
        check('onlyEmpty fills the rest and leaves the filled one alone', nEmpty === lay2.count - 1 && firstMedia === 'im' && p.clips.filter((c) => c.trackId === main.id).sort((a, b) => a.start - b.start)[0].mediaId === 'im');
        check('no empty slots left', emptySlots(p).length === 0);
    }

    group('segments: clamp and speed');
    {
        const a = clampSegment(3, 1, 3.5);
        check('window pulled back inside the source', Math.abs(a.in - 2.5) < 1e-9 && Math.abs(a.out - 3.5) < 1e-9, JSON.stringify(a));
        const b = clampSegment(-2, 1, 5);
        check('negative start clamps to 0', b.in === 0 && b.out === 1);
        const c = clampSegment(1, 9, 2);
        check('window longer than the source becomes the whole source', c.in === 0 && c.out === 2);
        check('segment speed: 0.8 s of source for a 0.8 s slot is 1x', segmentSpeed(0.8, 0.8) === 1);
        check('segment speed bounded below', segmentSpeed(0.01, 1) === SEGMENT_SPEED.min);
        check('segment speed bounded above', segmentSpeed(100, 1) === SEGMENT_SPEED.max);
    }

    group('analysis: beat timing (cuts land on the hit)');
    {
        const errs = (truth, got) => truth.map((b) => { let m = Infinity; for (const x of got) if (Math.abs(x - b) < Math.abs(m)) m = x - b; return Math.abs(m); });
        const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
        for (const [mood, bpm] of [['upbeat', 126], ['chill', 84], ['lofi', 78]]) {
            const tr = generateTrack({ mood, bpm, bars: 16, seed: 5, sr: 22050 });
            const e = errs(tr.beats, analyzeMusic(tr.channels, 22050).times);
            check(`${mood} ${bpm} BPM: mean beat error under 3 ms`, mean(e) < 0.003, (mean(e) * 1000).toFixed(2) + ' ms');
            check(`${mood} ${bpm} BPM: every beat within 12 ms, drumless intro and break included`, Math.max(...e) < 0.012, (Math.max(...e) * 1000).toFixed(1) + ' ms');
        }
        // a drummer off the grid by up to +/-12 ms: follow the hits, not a straight grid
        const live = clickTrack(104, 24, 22050, { jitter: 0.012, noise: 0.01, seed: 9 });
        const el = errs(live.beats, analyzeMusic(live.channels, 22050).times);
        check('loose drummer: beats follow each hit (mean under 2 ms)', mean(el) < 0.002, (mean(el) * 1000).toFixed(2) + ' ms');
        // nothing to snap to: tracked times are kept
        const flat = new Float32Array(22050 * 4).fill(0.1);
        const kept = refineBeats(flat, 22050, [1, 1.5, 2, 2.5]);
        check('no attacks: times unchanged', kept.times.join() === '1,1.5,2,2.5' && kept.moved === 0, kept.times.join());
    }

    group('analysis: beat strength');
    {
        const { channels } = clickTrack(110, 16, 22050, { accent: 4, noise: 0.005, seed: 3 });
        const a = analyzeMusic(channels, 22050);
        check('one strength per beat', a.strength.length === a.times.length);
        const db = new Set(a.downbeats);
        const mean = (xs) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
        const sd = mean(a.strength.filter((_, i) => db.has(a.times[i]))), so = mean(a.strength.filter((_, i) => !db.has(a.times[i])));
        check('accented clicks measure stronger', sd > so, `${sd.toFixed(3)} vs ${so.toFixed(3)}`);
        check('strengths are 0..1', a.strength.every((s) => s >= 0 && s <= 1));
        check('grid uses measured strengths', beatGrid(a).every((g, i) => g.s === a.strength[i]));
        check('pace targets ordered', PACES.calm.target > PACES.balanced.target && PACES.balanced.target > PACES.energetic.target);
    }
}
