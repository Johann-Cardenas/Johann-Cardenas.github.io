/* Cutline — "Year in sport": a 30 s reel from a year of Strava activities.

   Three steps in one dialog: the details (activities, picture, name,
   label, line, units, sound), stills of the start, middle, pulse and end
   in the chosen design, colours and lines, and only then the render: the reel with sound, the
   same picture without, and the pulse as a cover. What is typed or
   opened stays in this browser and can be forgotten with one button. */

import { h, icon, btn, clear, toast, modal, pickFiles, download, select, segmented, slider, toggle, tip, fmtBytes } from './dom.js';
import { REEL, readActivities, sumYear, sportName, formatTotals, buildYear, stillTimes, suggestExtracts, pulseFor, cutSound } from '../engine/year.js';
import { countriesOf } from '../engine/countries.js';
import { YearPainter, DESIGNS, loadYearFonts, loadYearIcons, loadYearFlags, yearFace } from '../render/year-canvas.js';
import { FACES, DEFAULT_FACE, faceOf, longestRoute } from '../render/year-faces.js';
import { THEMES, DEFAULT_THEME, swatch } from '../render/year-themes.js';
import { MOODS, generateTrack } from '../engine/music.js';
import { measureLoudness, normalizationGain, applyGainDb } from '../engine/loudness.js';
import { limit } from '../engine/dsp.js';
import { mmss } from '../engine/beatplan.js';
import { clamp } from '../engine/util.js';
import { loadShelf, ensureSongLoaded, addSongFiles } from './songs-shelf.js';
import { store } from '../media/store.js';

const KEY = 'yearReel.v1', SOUND_ID = 'year_sound';
const AUDIO = 'audio/*,.mp3,.m4a,.wav,.flac,.ogg,.opus,.aac';

const countryName = (code) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(code.toUpperCase()); } catch { return code.toUpperCase(); } };

const fresh = () => {
    const d = new Date();
    return {
        year: d.getMonth() < 1 ? d.getFullYear() - 1 : d.getFullYear(), docs: null, source: '', name: '', label: 'Cross-Training', units: 'km',
        picture: null, face: DEFAULT_FACE, crop: { zoom: 1, x: 0.5, y: 0.5 }, sound: { kind: 'none', id: '', name: '', start: null }, design: 'stack', theme: DEFAULT_THEME, lines: 'sport', icons: true, flags: true, sports: {}, virtual: true
    };
};

export async function yearReelDialog(app) {
    const st = Object.assign(fresh(), await store.get(KEY).catch(() => null) || {});
    const rt = { step: 0, activities: [], year: null, image: null, snd: null, busy: '', results: [], countries: [], t: REEL.pulse, playing: null, abort: null, closed: false };
    let saveT = 0;
    const save = () => { clearTimeout(saveT); saveT = setTimeout(() => store.set(KEY, st).catch(() => toast('These details could not be saved in this browser.', 'warn')), 250); };

    /* ---------------- data ---------------- */
    const readDocs = () => { rt.activities = st.docs ? readActivities(st.docs, st.year).activities : []; };
    const rebuild = () => {
        const at = rt.year ? rt.year.pulse : REEL.pulse;
        rt.year = rt.activities.length ? buildYear(rt.activities, { virtual: st.virtual, pulse: rt.snd ? rt.snd.pulse : REEL.pulse, beats: rt.snd ? rt.snd.beats : null }) : null;
        rt.countries = rt.flags ? countriesOf(rt.activities, rt.flags.find) : [];
        rt.painter = null;
        if (rt.year && rt.t === at) rt.t = rt.year.pulse;          // the preview rests on the pulse: follow it when the sound moves it
    };
    // v: a design with its colours and lines (by default the chosen ones)
    const variant = (design = st.design) => ({ design, theme: st.theme, lines: DESIGNS[design].lines || st.lines });
    const look = (v = variant()) => {
        const im = rt.image, size = im ? Math.min(im.width, im.height) / st.crop.zoom : 0;
        return {
            ...v, face: st.face, icons: st.icons ? rt.icons : null, flags: st.flags ? rt.flags : null, countries: rt.year ? rt.countries : [], name: st.name, label: st.label, units: st.units, year: st.year, sports: st.sports[v.design] ?? DESIGNS[v.design].sports,
            picture: im ? { image: im, size, x: clamp(st.crop.x * im.width - size / 2, 0, im.width - size), y: clamp(st.crop.y * im.height - size / 2, 0, im.height - size) } : null
        };
    };
    const setPicture = async (blob) => {
        try { rt.image = blob ? await createImageBitmap(blob, { imageOrientation: 'from-image' }) : null; st.picture = blob; }
        catch { toast('That picture could not be read. Use a JPG, PNG or WebP.', 'error'); }
    };

    /* ---------------- sound ---------------- */
    // the piece, its beats, and good places to start; then the 30 s that are used, at the level Instagram plays
    async function loadSound() {
        const s = st.sound;
        rt.snd = null;
        if (s.kind === 'none') return;
        let a, beats;
        if (s.kind === 'made') { const m = generateTrack({ mood: s.id, bars: Math.ceil((64 * MOODS[s.id].bpm) / 240), seed: 7 }); a = { channels: m.channels, sr: m.sr }; beats = { times: m.beats, downbeats: m.downbeats }; }
        else {
            if (s.kind === 'song') {
                const e = (await loadShelf(app)).find((x) => x.id === s.id);
                if (!e || !e.hasFile) throw new Error('This song has no file in this browser yet.');
                const m = await ensureSongLoaded(app, e);
                a = app.lib.getAudio(m.id); beats = e.analysis && e.analysis.beats;
                if (!beats) beats = (await app.audio.analyze(m.id, { sensitivity: 0.5 })).beats;
            } else {
                if (!app.lib.getAudio(SOUND_ID)) {
                    const rec = await store.getMedia(SOUND_ID).catch(() => null), d = rec && await app.lib.decodeAudio(rec.blob);
                    if (!d || d.silent) throw new Error('This file has no sound this browser can read.');
                    app.lib.audio.set(SOUND_ID, d); app.audio.sent.delete(SOUND_ID);
                }
                a = app.lib.getAudio(SOUND_ID);
                beats = (await app.audio.analyze(SOUND_ID, { sensitivity: 0.5 })).beats;
            }
        }
        const src = { a, beats, length: a.channels[0].length / a.sr, ideas: suggestExtracts(a.channels, a.sr, { downbeats: (beats && beats.downbeats) || [] }) };
        rt.src = src;
        useExtract(s.start === null || s.start > src.length - 5 ? src.ideas[0].start : s.start);
    }
    function useExtract(start) {
        const { a, beats } = rt.src, p = pulseFor(a.channels, a.sr, start), ch = cutSound(a.channels, a.sr, start);
        const m = measureLoudness(ch, a.sr, { truePeak: false });
        applyGainDb(ch, clamp(normalizationGain(m.integrated, -14), -24, 18)); limit(ch, a.sr, -1.3);
        st.sound.start = start;
        rt.snd = { channels: ch, sr: a.sr, pulse: p.t, hit: p.hit, beats: beats ? beats.times.filter((t) => t >= start - 1 && t <= start + REEL.seconds + 1).map((t) => t - start) : null };
    }
    async function changeSound(next) {
        stop();
        st.sound = { start: null, id: '', name: '', ...next };
        await work('Listening to the sound…', loadSound);
    }

    /* ---------------- preview ---------------- */
    const PS = 0.5, cv = h('canvas.cl-year__screen', { width: REEL.W * PS, height: REEL.H * PS, role: 'img', 'aria-label': 'Preview of the reel' });
    const cx = cv.getContext('2d', { alpha: false });
    const playBtn = btn('', () => (rt.playing ? stop() : play()), { icon: 'play', title: 'Play', cls: 'cl-icon-btn' });
    const seek = h('input.cl-range', { type: 'range', min: 0, max: REEL.seconds, step: 1 / REEL.fps, 'aria-label': 'Time in the reel' });
    const clock = h('span.cl-year__clock', null, '0.0 s');
    seek.addEventListener('input', () => { stop(); rt.t = +seek.value; paint(); });
    const paint = () => {
        if (rt.closed) return;
        seek.value = rt.t; clock.textContent = `${rt.t.toFixed(1)} s`;
        if (!rt.painter) rt.painter = new YearPainter(PS);
        rt.painter.set(rt.year || buildYear([]), look()).draw(cx, Math.min(rt.t, REEL.seconds - 1 / REEL.fps));
    };
    function play() {
        if (!rt.year) return;
        const ctx = app.audio.ensureCtx(), from = rt.t >= REEL.seconds - 0.1 ? 0 : rt.t;
        let node = null;
        if (rt.snd) { const b = ctx.createBuffer(2, rt.snd.channels[0].length, rt.snd.sr); rt.snd.channels.forEach((c, i) => b.copyToChannel(c, i)); node = ctx.createBufferSource(); node.buffer = b; node.connect(ctx.destination); node.start(0, from); }
        const p = rt.playing = { node, raf: 0 }, t0 = performance.now(), a0 = ctx.currentTime;
        clear(playBtn).append(icon('pause')); playBtn.title = 'Pause';
        const tick = () => {
            if (rt.playing !== p) return;
            rt.t = from + (node && ctx.state === 'running' ? ctx.currentTime - a0 : (performance.now() - t0) / 1000);
            if (rt.t >= REEL.seconds) { rt.t = REEL.seconds; stop(); return; }
            paint(); p.raf = requestAnimationFrame(tick);
        };
        tick();
    }
    function stop() {
        const p = rt.playing;
        if (!p) return;
        rt.playing = null; cancelAnimationFrame(p.raf);
        if (p.node) { try { p.node.stop(); } catch { /* ended */ } }
        clear(playBtn).append(icon('play')); playBtn.title = 'Play';
        paint();
    }

    /* ---------------- step 1: details ---------------- */
    const text = (key, label, max, placeholder) => {
        const i = h('input.cl-input', { type: 'text', maxlength: max, placeholder, 'aria-label': label });
        i.value = st[key]; i.addEventListener('input', () => { st[key] = i.value.trim(); save(); paint(); });
        if (key === 'name') i.addEventListener('change', () => { const f = main.querySelector('.cl-year__pic'); if (f && !rt.image) f.replaceWith(pictureField()); });      // the initials
        return [h('label', null, label), i];
    };
    async function openYearFile() {
        const files = await pickFiles({ accept: '.json,application/json' });
        if (!files.length) return;
        await work('Reading the activities…', async () => {
            const docs = [];
            let who = null;
            for (const f of files) { let d; try { d = JSON.parse(await f.text()); } catch { throw new Error(`${f.name} is not a JSON file.`); } docs.push(d); who = who || (d && d.athlete); }
            const all = readActivities(docs);
            if (!all.activities.length) throw new Error('No activities in this file.');
            take(all.activities, `${files.length === 1 ? files[0].name : `${files.length} files`}`, all.years, who);
        });
    }
    function take(list, source, years, who) {
        st.docs = [{ activities: list }]; st.source = source;
        if (!years.includes(+st.year)) st.year = years[years.length - 1];
        if (who && who.name && !st.name) st.name = who.name;
        if (who && who.units) st.units = who.units === 'mi' ? 'mi' : 'km';
        readDocs(); rebuild(); rt.results = [];
    }
    function stravaBox() {
        const id = h('input.cl-input', { type: 'text', inputmode: 'numeric', placeholder: 'Client ID', 'aria-label': 'Strava Client ID', autocomplete: 'off' });
        const key = h('input.cl-input', { type: 'password', placeholder: 'Client Secret', 'aria-label': 'Strava Client Secret', autocomplete: 'off' });
        id.value = rt.clientId || ''; key.value = rt.secret || '';
        const go = btn('Connect with Strava', async () => {
            const cid = id.value.trim(), sec = key.value.trim();
            if (!/^\d+$/.test(cid) || !sec) { toast('Fill in the Client ID (a number) and the Client Secret first.', 'warn'); return; }
            rt.clientId = cid; rt.secret = sec;
            const S = await import('../media/strava.js'), ac = rt.abort = new AbortController();
            await work('Waiting for Strava…', async (say) => {
                const token = await S.exchange(cid, sec, await S.askPermission(cid, { signal: ac.signal }));
                const who = await S.fetchProfile(token).catch(() => null);
                const list = await S.fetchYear(token, +st.year, { signal: ac.signal, onPage: (n, p) => say(`${n} activities read, page ${p}…`) });
                if (!list.length) throw new Error(`Strava has no activities in ${st.year}.`);
                take(list, `Strava, ${new Date().toLocaleDateString()}`, [+st.year], who);
                if (who && who.picture && !st.picture) await setPicture(who.picture);
            }, () => ac.abort());
        }, { icon: 'link', primary: true });
        return h('details.cl-year__strava', { open: !st.docs }, h('summary', null, 'Connect with Strava'),
            h('ol', null,
                h('li', null, 'Create an application at ', h('a', { href: 'https://www.strava.com/settings/api', target: '_blank', rel: 'noopener' }, 'strava.com/settings/api'), '. Authorization Callback Domain: ', h('code', null, location.hostname)),
                h('li', null, 'Copy its two codes here. They are used once, with Strava only, and are not stored.')),
            h('div.cl-year__pair', null, id, key), h('div.cl-row', null, go, h('span.cl-note', null, 'Read access. Powered by Strava.')));
    }
    function dataSummary() {
        if (!st.docs) return h('p.cl-note', null, 'No activities yet.');
        const T = sumYear(rt.activities), one = (o) => formatTotals(o, st.units), str = (p) => p.map(([v, u]) => `${v} ${u}`).join(' ');
        if (!T.count) return h('p.cl-note.cl-warn', null, `No activities in ${st.year} in ${st.source}.`);
        const short = (m) => { const v = m / (st.units === 'mi' ? 1609.344 : 1000); return v > 0 && v < 9.95 ? `${v.toFixed(2)} ${st.units}` : ''; };       // 350 m of swimming is not 0 km
        const d = (s) => new Date(s + 'Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
        const row = (name, o) => { const f = one(o); return h('tr', null, h('td', null, name), h('td', null, o.count), h('td', null, o.routes), h('td', null, short(o.distance) || str(f.distance)), h('td', null, str(f.time)), h('td', null, str(f.elevation))); };
        return h('div', null,
            h('p.cl-note', null, icon('check-circle'), ` ${T.count} activities, ${rt.year ? rt.year.routes.length : 0} routes to draw, ${d(rt.activities[0].start)} to ${d(rt.activities[rt.activities.length - 1].start)} (${st.source})`),
            h('details.cl-year__sums', null, h('summary', null, 'By sport'), h('div.cl-year__scroll', null, h('table.cl-table', null,
                h('thead', null, h('tr', null, ['Sport', 'Count', 'Routes', 'Distance', 'Moving time', 'Elevation'].map((c) => h('th', null, c)))),
                h('tbody', null, T.sports.map((s) => row(sportName(s.sport), s)), row('Total', T))))));
    }
    // no photo: backgrounds drawn in code, each shown as it will look
    function faces() {
        const now = faceOf(st.face, rt.year);
        return h('div.cl-year__faces', { role: 'radiogroup', 'aria-label': 'Background' }, Object.entries(FACES).filter(([k]) => k !== 'route' || longestRoute(rt.year)).map(([k, F]) => {
            const c = h('canvas', { width: 80, height: 80 });
            yearFace(c.getContext('2d'), { ...look(), face: k }, rt.year, 40, 40, 40);
            return h('button.cl-year__facebtn', { type: 'button', role: 'radio', 'aria-checked': k === now ? 'true' : 'false', 'aria-label': F.label, title: F.label, onclick: () => { st.face = k; save(); render(); } }, c);
        }));
    }
    function pictureField() {
        const c = h('canvas.cl-year__face', { width: 144, height: 144, title: rt.image ? 'Drag to move the picture' : '' }), g = c.getContext('2d');
        const show = () => {
            const p = look().picture;
            g.clearRect(0, 0, 144, 144);
            if (p) { g.imageSmoothingQuality = 'high'; g.drawImage(p.image, p.x, p.y, p.size, p.size, 0, 0, 144, 144); }
            else yearFace(g, look(), rt.year, 72, 72, 72);
        };
        show();
        c.addEventListener('pointerdown', (e) => {
            if (!rt.image) return;
            c.setPointerCapture(e.pointerId);
            let px = e.clientX, py = e.clientY;
            const move = (ev) => {
                const p = look().picture, k = p.size / c.clientWidth, im = rt.image;
                st.crop.x = clamp((p.x + p.size / 2 - (ev.clientX - px) * k) / im.width, 0, 1); st.crop.y = clamp((p.y + p.size / 2 - (ev.clientY - py) * k) / im.height, 0, 1);
                px = ev.clientX; py = ev.clientY; show(); paint();
            };
            c.addEventListener('pointermove', move);
            const up = () => { c.removeEventListener('pointermove', move); save(); };
            c.addEventListener('pointerup', up, { once: true }); c.addEventListener('pointercancel', up, { once: true });
        });
        return h('div.cl-year__pic', null, c, h('div.cl-year__picctl', null,
            h('div.cl-row', null,
                btn(rt.image ? 'Change' : 'Choose picture', async () => { const [f] = await pickFiles({ accept: 'image/*', multiple: false }); if (!f) return; st.crop = { zoom: 1, x: 0.5, y: 0.5 }; await setPicture(f); save(); render(); }, { icon: 'user-circle' }),
                rt.image ? btn('', () => { setPicture(null).then(() => { save(); render(); }); }, { icon: 'trash-alt', title: 'Remove the picture' }) : h('span.cl-note', null, 'or a background:')),
            rt.image ? slider({ label: 'Zoom', min: 1, max: 4, step: 0.05, value: st.crop.zoom, onInput: (v) => { st.crop.zoom = v; show(); paint(); save(); } }) : faces()));
    }
    function soundField() {
        const s = st.sound, shelf = app.shelf || [];
        const opts = [['none', 'No sound'], ...shelf.filter((e) => e.hasFile).map((e) => [`song:${e.id}`, `My songs: ${e.title}`]), ...Object.entries(MOODS).map(([k, m]) => [`made:${k}`, `Cutline music: ${m.label}`]), ...(s.kind === 'file' ? [['file:', `File: ${s.name}`]] : [])];
        const pick = select(opts, s.kind === 'none' ? 'none' : `${s.kind}:${s.kind === 'file' ? '' : s.id}`, (v) => { const [kind, id = ''] = v.split(':'); changeSound({ kind, id, name: s.name }); });
        pick.setAttribute('aria-label', 'Sound');
        const missing = shelf.filter((e) => !e.hasFile);
        return h('div.cl-year__sound', null,
            h('div.cl-row', null, pick,
                btn('File', async () => {
                    const [f] = await pickFiles({ accept: AUDIO, multiple: false });
                    if (!f) return;
                    await store.putMedia(SOUND_ID, f, { name: f.name, kind: 'audio' }).catch(() => {});
                    app.lib.audio.delete(SOUND_ID); app.audio.sent.delete(SOUND_ID);
                    await changeSound({ kind: 'file', name: f.name });
                }, { icon: 'file-audio', title: 'Use a sound file from this device' }),
                missing.length ? btn('Add my songs', async () => { const fs = await pickFiles({ accept: AUDIO }); if (!fs.length) return; const done = await addSongFiles(app, fs); if (done.length) await changeSound({ kind: 'song', id: done[0].id }); else render(); }, { icon: 'plus', title: `No file in this browser yet: ${missing.map((e) => e.title).join(', ')}` }) : null),
            rt.snd ? h('div', null,
                rt.src.length > REEL.seconds + 1 ? slider({ label: 'Starts at', unit: 's', min: 0, max: Math.floor(rt.src.length - REEL.seconds), step: 0.1, value: st.sound.start, onInput: (v, done) => { if (!done) return; stop(); useExtract(v); rebuild(); save(); render(); } }) : null,
                rt.src.length > REEL.seconds + 1 ? h('div.cl-chips', null, rt.src.ideas.map((x, i) => h('button.cl-chip', { type: 'button', 'aria-pressed': Math.abs(x.start - st.sound.start) < 0.05 ? 'true' : 'false', title: `Bass hit ${x.t.toFixed(2)} s into the reel`, onclick: () => { stop(); useExtract(x.start); rebuild(); save(); render(); } }, `${i ? '' : 'Best: '}${mmss(x.start)}`))) : null,
                h('p.cl-note', null, rt.snd.hit ? `Pulse on the bass hit at ${rt.snd.pulse.toFixed(2)} s.` : `No clear bass hit near the end: the pulse stays at ${REEL.pulse} s.`)) : null);
    }
    function details() {
        const yr = h('input.cl-num', { type: 'number', min: 2000, max: 2100, step: 1, 'aria-label': 'Year' });
        yr.value = st.year; yr.addEventListener('change', () => { st.year = clamp(Math.round(+yr.value) || st.year, 2000, 2100); readDocs(); rebuild(); save(); render(); });
        return h('div.cl-year__form', null,
            h('div.cl-form', null, h('label', null, 'Year'), yr),
            stravaBox(),
            h('div.cl-row', null, btn('Open a year file', openYearFile, { icon: 'folder-open', title: 'A Cutline year file, or activities saved from the Strava API as JSON' }),
                st.docs || st.picture ? btn('Forget my data', async () => { stop(); Object.assign(st, fresh()); clearTimeout(saveT); await store.set(KEY, null); await store.deleteMedia(SOUND_ID).catch(() => {}); app.lib.audio.delete(SOUND_ID); Object.assign(rt, { activities: [], countries: [], year: null, image: null, snd: null, results: [], clientId: '', secret: '' }); render(); toast('Forgotten in this browser.', 'success'); }, { icon: 'trash-alt', title: 'Delete the activities, the picture and these texts from this browser' }) : null),
            dataSummary(),
            h('div.cl-form', null,
                h('label', null, 'Picture'), pictureField(),
                ...text('name', 'Name', 40, 'Your name'), ...text('label', 'Label, top right', 26, 'Cross-Training'),
                h('label', null, 'Units'), segmented([['km', 'km, m'], ['mi', 'mi, ft']], st.units, (v) => { st.units = v; save(); render(); }),
                h('label', null, 'Sound'), soundField()));
    }

    /* ---------------- step 2: stills ---------------- */
    const drawStill = (c, v, t, scale) => { new YearPainter(scale).set(rt.year, look(v)).draw(c.getContext('2d', { alpha: false }), t); return c; };
    const blank = (scale) => h('canvas', { width: Math.round(REEL.W * scale), height: Math.round(REEL.H * scale) });
    // drawn one per frame, so a click answers at once; a newer page drops what an older one still had to draw
    let queue = [];
    const later = (v, t, scale) => { const c = blank(scale); queue.push(() => drawStill(c, v, t, scale)); return c; };
    const drain = () => { const mine = queue; const next = () => { if (mine !== queue || rt.closed) return; const f = mine.shift(); if (f) { f(); requestAnimationFrame(next); } }; requestAnimationFrame(next); };
    function stills() {
        const times = stillTimes(rt.year), pick = (o) => { stop(); Object.assign(st, o); rt.painter = null; save(); render(); };
        const page = h('div.cl-year__form', null,
            h('div.cl-year__stills', null, times.map(([k, label, t]) => h('figure', null, h('button.cl-year__still', { type: 'button', title: `Show ${label.toLowerCase()} in the preview`, 'aria-label': `Show ${label.toLowerCase()} in the preview`, onclick: () => { stop(); rt.t = t; paint(); } }, later(variant(), t, 0.3)), h('figcaption', null, label, h('span', null, `${t.toFixed(1)} s`))))),
            h('div.cl-year__designs', { role: 'radiogroup', 'aria-label': 'Design' }, Object.entries(DESIGNS).map(([k, D]) => h('button.cl-year__design', { type: 'button', role: 'radio', 'aria-checked': k === st.design ? 'true' : 'false', title: D.note, onclick: () => pick({ design: k }) }, later(variant(k), times[3][2], 0.16), h('span', null, D.label)))),
            h('p.cl-note', null, DESIGNS[st.design].note),
            h('div.cl-form', null,
                h('label', null, 'Colours'), h('div.cl-year__themes', { role: 'radiogroup', 'aria-label': 'Colours' }, Object.entries(THEMES).map(([k, T]) => h('button.cl-year__theme', { type: 'button', role: 'radio', 'aria-checked': k === st.theme ? 'true' : 'false', title: T.dark ? `${T.label} (dark)` : T.label, onclick: () => pick({ theme: k }) }, h('i', { style: { background: swatch(T) } }), h('span', null, T.label)))),
                ...(DESIGNS[st.design].lines ? [] : [h('label', null, 'Lines'), segmented([['sport', 'By sport, with legend'], ['one', 'One colour']], st.lines, (v) => pick({ lines: v }))])),
            h('div.cl-row', null,
                rt.icons ? toggle('Bike and shoe', st.icons, (on) => pick({ icons: on }), { title: 'A Cannondale Synapse and an adidas Adios Pro 4 at the bottom. They turn until the pulse.' }) : null,
                rt.countries.length ? toggle('Flags', st.flags, (on) => pick({ flags: on }), { title: `${rt.countries.map((c) => countryName(c.code)).join(', ')}. From where each route starts, found on this device. Virtual rides do not count.` }) : null,
                variant().lines === 'one' ? toggle('Counts by sport', look().sports, (on) => pick({ sports: { ...st.sports, [st.design]: on } })) : null,
                rt.activities.some((a) => a.polyline && /^Virtual/.test(a.sport)) ? toggle('Draw virtual rides', st.virtual, (on) => { st.virtual = on; rebuild(); save(); render(); }, { title: 'Courses ridden on a trainer. They count in the numbers either way.' }) : null));
        drain();
        return page;
    }

    /* ---------------- step 3: the reel ---------------- */
    // a finished reel is offered only while it still shows what the details say
    const madeOf = (v) => { const L = look(v); return JSON.stringify([rt.activities.length, L.lines === 'one' && L.sports, !!L.icons, !!L.flags, st.year, st.name, st.label, st.units, st.virtual, st.face, st.crop, st.sound, st.picture && [st.picture.size, st.picture.type]]); };
    const keyOf = (v) => `${v.design}-${v.theme}${v.lines === 'sport' && !DESIGNS[v.design].lines ? '-by-sport' : ''}`;
    const titleOf = (v) => `${DESIGNS[v.design].label}, ${THEMES[v.theme].label}${v.lines === 'sport' && !DESIGNS[v.design].lines ? ', by sport' : ''}`;
    const names = (v, what) => `year-in-sport-${st.year}-${keyOf(v)}-${what}`;
    async function renderReels(designs) {
        stop();
        rt.abort = new AbortController();
        await work('Rendering…', async (say, bar) => {
            const { exportFrames } = await import('../export/exporter.js');
            for (const [i, d] of designs.entries()) {
                const v = variant(d), L = look(v), year = rt.year;
                const r = await exportFrames({
                    W: REEL.W, H: REEL.H, fps: REEL.fps, seconds: REEL.seconds, sound: rt.snd ? rt.snd.channels : null, signal: rt.abort.signal, comment: `Year in sport ${st.year}`,
                    renderer: () => {
                        const c = new OffscreenCanvas(REEL.W, REEL.H), g = c.getContext('2d', { alpha: false }), p = new YearPainter(1).set(year, L);
                        return { canvas: c, render: async (t) => { p.draw(g, t); return () => {}; }, server: { stats: {} }, close() {} };
                    },
                    onProgress: (p) => { bar((i + p.done / p.total) / designs.length); say(`${DESIGNS[d].label}${designs.length > 1 ? ` (${i + 1} of ${designs.length})` : ''}: frame ${p.done} of ${p.total}`); }
                });
                const cover = await new Promise((res, rej) => drawStill(blank(1), v, stillTimes(year)[2][2], 1).toBlob((b) => (b ? res(b) : rej(new Error('The cover could not be saved.'))), 'image/png'));
                rt.results = rt.results.filter((x) => keyOf(x.v) !== keyOf(v)); rt.results.unshift({ v, madeOf: madeOf(v), ...r, cover, url: URL.createObjectURL(r.sound || r.silent), poster: URL.createObjectURL(cover) });
            }
        }, () => rt.abort.abort());
    }
    function reel() {
        const all = Object.keys(DESIGNS);
        rt.results = rt.results.filter((r) => r.madeOf === madeOf(r.v));
        return h('div.cl-year__form', null,
            h('div.cl-row', null, btn(`Render ${titleOf(variant())}`, () => renderReels([st.design]), { icon: 'film', primary: true }), btn(`Render all ${all.length} designs`, () => renderReels(all), { icon: 'clone', title: `Every design in ${THEMES[st.theme].label}` })),
            h('p.cl-note', null, `${REEL.W} x ${REEL.H}, ${REEL.fps} fps, ${REEL.seconds} s, MP4. ${rt.snd ? 'With and without sound, from one encode, and the pulse as a cover.' : 'Choose a sound under Details to also get a version with sound.'}`),
            rt.results.map((r) => h('div.cl-result', null, h('video.cl-result__video', { src: r.url, poster: r.poster, preload: 'metadata', controls: true, playsInline: true, loop: true }), h('div', null,
                h('strong', null, titleOf(r.v)),
                h('p.cl-note', null, `${r.frames} frames, all checked. ${fmtBytes((r.sound || r.silent).size)}, ${r.seconds.toFixed(0)} s to make.`),
                h('div.cl-year__files', null,
                    r.sound ? btn('Reel with sound', () => download(r.sound, names(r.v, 'sound.mp4')), { icon: 'volume-up', primary: true }) : null,
                    btn('Reel without sound', () => download(r.silent, names(r.v, 'silent.mp4')), { icon: 'volume-mute', primary: !r.sound }),
                    btn('Cover (PNG)', () => download(r.cover, names(r.v, 'cover.png')), { icon: 'image' }),
                    btn('Add to the edit', async () => { const f = new File([r.sound || r.silent], names(r.v, 'reel.mp4'), { type: 'video/mp4' }); dlg.close(); await app.importFiles([f]); }, { icon: 'plus', title: 'Put this reel on the timeline of the open project' }))))));
    }

    /* ---------------- frame ---------------- */
    const main = h('div.cl-year__main'), steps = h('div.cl-year__steps'), foot = h('div.cl-year__next');
    const statusText = h('span'), statusBar = h('span.cl-year__bar'), cancel = h('button.cl-linkbtn', { type: 'button' }, 'Cancel');
    const status = h('div.cl-year__status', { role: 'status', hidden: true }, icon('circle-notch', 'fa-spin'), statusText, cancel, statusBar);
    async function work(label, fn, onCancel) {
        if (rt.busy) return;
        rt.busy = label; statusText.textContent = label; statusBar.style.width = '0'; status.hidden = false; cancel.hidden = !onCancel; cancel.onclick = onCancel || null; main.inert = true; steps.inert = true; foot.inert = true;
        try { await new Promise((r) => setTimeout(r, 20)); await fn((s) => { statusText.textContent = s; }, (f) => { statusBar.style.width = `${Math.round(f * 100)}%`; }); }
        catch (e) { if (!rt.closed) toast(/cancel/i.test(e.message) ? 'Cancelled.' : e.message, /cancel/i.test(e.message) ? 'info' : 'error', 8000); if (st.sound.kind !== 'none' && !rt.snd) st.sound = { kind: 'none', id: '', name: '', start: null }; }
        rt.busy = ''; status.hidden = true; main.inert = steps.inert = foot.inert = false;
        if (rt.closed) return;
        rebuild(); save(); render();
    }
    const STEPS = [['Details', details], ['Stills', stills], ['Reel', reel]];
    const go = (i) => { if (i && !rt.year) { toast('Add your activities first.', 'info'); return; } rt.step = i; render(); dlg.body.scrollTop = 0; };
    function render() {
        clear(steps).append(segmented(STEPS.map(([l], i) => [i, `${i + 1}. ${l}`]), rt.step, go));
        clear(main).append(STEPS[rt.step][1]());
        clear(foot);
        if (rt.step) foot.append(btn('Back', () => go(rt.step - 1), { icon: 'arrow-left' }));
        if (rt.step < 2) foot.append(btn(rt.step ? 'Looks good: go to the render' : 'See the stills', () => go(rt.step + 1), { icon: 'arrow-right', primary: true, disabled: !rt.year }));
        paint();
    }
    const body = h('div.cl-year', null, h('div.cl-year__left', null, h('div.cl-year__head', null, steps, tip('Everything is added up and drawn on this device. The activities, the picture and the texts are kept in this browser until you choose Forget my data.')), status, main, foot),
        h('div.cl-year__right', null, cv, h('div.cl-year__bar2', null, playBtn, seek, clock)));
    const dlg = modal('Year in sport', body, { wide: true, onClose: () => { stop(); rt.closed = true; if (rt.abort) rt.abort.abort(); clearTimeout(saveT); if (st.docs || st.picture || st.name) store.set(KEY, st).catch(() => {}); setTimeout(() => rt.results.forEach((r) => { URL.revokeObjectURL(r.url); URL.revokeObjectURL(r.poster); }), 60000); } });
    if (app.playing && app.toggle) app.toggle();

    await Promise.all([loadShelf(app).catch(() => []), loadYearFonts(), setPicture(st.picture), loadYearIcons().then((x) => { rt.icons = x; }, () => {}), loadYearFlags().then((x) => { rt.flags = x; }, () => {})]);
    try { readDocs(); } catch { st.docs = null; }
    rebuild(); render();
    if (st.sound.kind !== 'none') await work('Listening to the sound…', loadSound);
    return dlg;
}
