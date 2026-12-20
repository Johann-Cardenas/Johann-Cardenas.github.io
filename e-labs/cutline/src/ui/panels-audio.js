/* Cutline — Audio panel: generated music and SFX, voiceover, beat
   analysis and beat tools (auto-cut, transitions on beats, fit song to
   length), and the track mixer. */

import { h, icon, btn, iconBtn, clear, section, select, slider, toggle, toast, modal } from './dom.js';
import { MOODS, generateTrack, SFX, generateSfx } from '../engine/music.js';
import { PITCH_NAMES, fitToLength } from '../engine/beats.js';
import { clipById, createClip, mainTrack, trackById } from '../engine/project.js';
import { placeClip, addTrack, autoCutToBeats, mainClips, setTransitionAll, relayout, clipsOn } from '../engine/timeline.js';
import { uid } from '../engine/util.js';
import { TRANSITIONS } from '../engine/catalog.js';
import { songsSection } from './songs-shelf.js';

export function audioPanel(app, root) {
    const st = app.audioUi = app.audioUi || { mood: 'upbeat', bpm: 0, bars: 16, key: 0, seed: 7 };
    const music = () => {
        const M = MOODS[st.mood];
        return [
            select(Object.entries(MOODS).map(([k, v]) => [k, v.label]), st.mood, (v) => { st.mood = v; st.bpm = 0; app.emit('panel-refresh'); }, { title: 'Mood' }),
            slider({ label: 'Tempo', min: 60, max: 180, step: 1, value: st.bpm || M.bpm, unit: 'BPM', onInput: (v) => { st.bpm = Math.round(v); } }),
            slider({ label: 'Length', min: 4, max: 64, step: 4, value: st.bars, unit: 'bars', onInput: (v) => { st.bars = Math.round(v); } }),
            h('div.cl-row', null,
                select(PITCH_NAMES.map((n, i) => [i, n]), st.key, (v) => { st.key = +v; }, { title: 'Key' }),
                btn('Variation', () => { st.seed = (st.seed * 7919 + 13) % 100000; toast(`Variation ${st.seed}`, 'info', 900); }, { icon: 'random' })),
            h('div.cl-row', null,
                btn('Preview', () => previewMusic(app, st), { icon: 'play' }),
                btn('Add to timeline', () => addMusic(app, st), { icon: 'plus', primary: true })),
            h('p.cl-note', null, 'Synthesized in this browser from a seed: drums, bass, chords and a lead, with exact beat and section markers. Royalty-free; licensed as "Generated in Cutline".')
        ];
    };
    const sfx = h('div.cl-sfx', null, Object.entries(SFX).map(([k, label]) => h('div.cl-sfx__item', null,
        iconBtn('play', `Play ${label}`, () => { const ch = generateSfx(k); app.audio.playBuffer(ch, 48000); }),
        h('span', null, label),
        iconBtn('plus', `Add ${label} at the playhead`, () => addSfx(app, k, label)))));
    const voice = [
        btn('Record voiceover…', () => app.emit('voiceover'), { icon: 'microphone', primary: true }),
        btn('Text to speech…', () => app.emit('tts'), { icon: 'comment-dots' }),
        h('p.cl-note', null, 'Recordings punch in at the playhead on a voice track, so music ducks under them when ducking is on.')
    ];
    clear(root).append(
        section('My songs', songsSection(app)),
        section('Generate music', music(), { open: false }),
        section('Sound effects', [sfx], { open: false }),
        section('Voice', voice, { open: false }),
        section('Beat sync', beatTools(app)),
        section('Mixer', mixer(app), { open: false }));
}

/* ---------- music & sfx ---------- */

function makeTrack(st) {
    return generateTrack({ mood: st.mood, bpm: st.bpm || MOODS[st.mood].bpm, bars: st.bars, key: st.key, seed: st.seed });
}

function previewMusic(app, st) {
    const t = makeTrack(st);
    app.audio.playBuffer(t.channels, t.sr);
}

async function addMusic(app, st) {
    const t = makeTrack(st);
    const name = `${MOODS[st.mood].label} ${Math.round(t.bpm)} BPM (${t.key})`;
    const m = await app.lib.addGeneratedAudio(t.channels, t.sr, name, { source: 'generated', commercial: true, note: `Cutline music generator, seed ${st.seed}` });
    m.analysis.beats = { bpm: t.bpm, confidence: 1, times: t.beats, downbeats: t.downbeats, onsets: [], exact: true };
    m.analysis.key = { key: t.key, confidence: 1 };
    m.analysis.sections = t.sections;
    app.commit('Add music', (q) => {
        q.media[m.id] = m;
        let tr = q.tracks.find((x) => x.kind === 'audio' && x.role === 'music') || q.tracks.find((x) => x.kind === 'audio' && !clipsOn(q, x.id).length);
        if (!tr) tr = addTrack(q, 'audio', 'Music');
        tr.role = tr.role || 'music';
        const c = createClip('audio', { mediaId: m.id, in: 0, out: m.duration, duration: m.duration, label: name });
        placeClip(q, c, 0, tr.id);
    });
    app.emit('media');
}

async function addSfx(app, k, label) {
    const ch = generateSfx(k);
    const m = await app.lib.addGeneratedAudio(ch, 48000, label, { source: 'generated', commercial: true });
    app.commit(`SFX: ${label}`, (q) => {
        q.media[m.id] = m;
        let tr = q.tracks.find((x) => x.kind === 'audio' && x.role === 'sfx');
        if (!tr) { tr = addTrack(q, 'audio', 'Effects'); tr.role = 'sfx'; }
        placeClip(q, createClip('audio', { mediaId: m.id, in: 0, out: m.duration, duration: m.duration, label }), app.T, tr.id);
    });
    app.emit('media');
}

/* ---------- beat tools ---------- */

function musicClips(app) {
    return app.p.clips.filter((c) => c.kind === 'audio' && app.p.media[c.mediaId]);
}

function beatTools(app) {
    const p = app.p;
    const { beats, downbeats } = app.beats();
    const songs = musicClips(app);
    const info = songs.map((c) => {
        const m = p.media[c.mediaId];
        const a = m.analysis || {};
        return h('div.cl-song', null,
            h('div.cl-song__name', null, icon('music'), ' ', m.name),
            a.beats ? h('div.cl-song__stats', null,
                h('span', null, `${a.beats.bpm.toFixed(1)} BPM`), a.key ? h('span', null, a.key.key) : null,
                h('span', null, `${a.beats.times.length} beats`), a.beats.exact ? h('span.cl-pill', null, 'exact') : h('span', { title: 'Tempo-estimate confidence' }, `conf ${a.beats.confidence.toFixed(2)}`)) : h('p.cl-note', null, 'Not analysed yet.'),
            a.sections && a.sections.length ? h('div.cl-sections', null, a.sections.map((s) => h('button.cl-chip', { type: 'button', title: `${s.start.toFixed(1)}–${s.end.toFixed(1)} s in the song`, onclick: () => app.commit('Start song at section', (q) => { const x = clipById(q, c.id); const span = x.out - x.in; x.in = s.start; x.out = Math.min(m.duration, s.start + span); }) }, s.label))) : null,
            h('div.cl-row', null,
                btn(a.beats ? 'Re-analyse' : 'Analyse', () => app.analyzeMusic(m.id), { icon: 'drum' }),
                btn('Fit to video length', () => fitSong(app, c), { icon: 'compress-arrows-alt', title: 'Remove or repeat whole bars from the middle so the song ends with the video' })));
    });
    const transSel = select(Object.entries(TRANSITIONS).map(([k, v]) => [k, v.label]), app.beatTr || 'flash', (v) => { app.beatTr = v; });
    return [
        songs.length ? info : h('p.cl-note', null, 'Add music (generated above or imported) to detect beats. You can also tap beats by hand with B while playing.'),
        h('p.cl-note', null, `${beats.length} beat marker(s) on the timeline${p.manualBeats.length ? `, ${p.manualBeats.length} tapped` : ''}.`),
        p.manualBeats.length ? btn('Clear tapped beats', () => app.commit('Clear tapped beats', (q) => { q.manualBeats = []; })) : null,
        h('div.cl-sub', null, 'Cut to the beat'),
        h('div.cl-row', null,
            select([['1', 'Every beat'], ['2', 'Every 2 beats'], ['4', 'Every bar'], ['4,4,2,2,1,1,1,1', 'Build-up']], app.beatPat || '2', (v) => { app.beatPat = v; }, { title: 'Pattern' }),
            btn('Auto-cut', () => autoCut(app), { icon: 'cut', primary: true, disabled: beats.length < 2, title: 'Rebuild the main track so every cut lands on a beat, using the current clips in order' })),
        h('div.cl-row', null, transSel, btn('Transitions on beats', () => app.commit('Transitions on beats', (q) => setTransitionAll(q, { type: app.beatTr || 'flash', duration: 0.3, easing: 'inOut' }, { onlyOnBeats: beats })), { icon: 'exchange-alt', disabled: !beats.length })),
        h('div.cl-row', null, btn('Beat zoom on all clips', () => app.commit('Beat zoom on all', (q) => { for (const c of mainClips(q)) if (!c.effects.some((e) => e.id === 'beatZoom')) c.effects.push({ id: 'beatZoom', uid: uid('e'), enabled: true, params: { amount: 0.5, decay: 0.35 } }); }), { icon: 'search-plus', disabled: !beats.length }),
            btn('Flash on downbeats', () => app.commit('Beat flash', (q) => { for (const c of mainClips(q)) if (!c.mods.some((m) => m.path === 'grade.exposure')) c.mods.push({ path: 'grade.exposure', source: 'beat', amount: 0.6, decay: 0.12, every: 4 }); }), { icon: 'bolt', disabled: !downbeats.length }))
    ];
}

function autoCut(app) {
    const pat = (app.beatPat || '2').split(',').map(Number);
    const beats = app.beats().beats;
    const sources = mainClips(app.p).filter((c) => c.mediaId).map((c) => ({ mediaId: c.mediaId, in: c.in, out: c.kind === 'image' ? 0 : c.out }));
    if (!sources.length) { toast('Put some clips on the main track first.', 'warn'); return; }
    app.commit('Auto-cut to beats', (q) => {
        const made = autoCutToBeats(q, sources, beats, { pattern: pat, maxSlots: 64, mediaFor: (id) => q.media[id] });
        toast(`${made.length} cuts on the beat.`, 'success');
    });
}

function fitSong(app, c) {
    const m = app.p.media[c.mediaId];
    const target = mainClips(app.p).reduce((e, x) => Math.max(e, x.start + x.duration), 0) || app.duration();
    const db = m.analysis.beats && m.analysis.beats.downbeats;
    if (!db || db.length < 4) { toast('Analyse the song first (bars are needed).', 'warn'); return; }
    const r = fitToLength(m.duration, db, target);
    app.commit('Fit song to length', (q) => {
        const x = clipById(q, c.id);
        q.clips = q.clips.filter((y) => y.id !== c.id);
        let at = x.start;
        r.segments.forEach(([a, b], i) => {
            const part = createClip('audio', { ...structuredClone(x), id: uid('c'), in: a, out: b, duration: b - a, keyframes: {} });
            part.audio.fadeIn = i ? 0.02 : x.audio.fadeIn;
            part.audio.fadeOut = i === r.segments.length - 1 ? Math.max(0.8, x.audio.fadeOut) : 0.02;
            q.clips.push(part); part.start = at; at += b - a;
        });
        relayout(q);
    });
    toast(`Song re-edited to ${r.length.toFixed(1)} s on bar lines.`, 'success');
}

/* ---------- mixer ---------- */

function mixer(app) {
    const p = app.p;
    const rows = p.tracks.filter((t) => t.kind === 'audio' || t.kind === 'main' || t.kind === 'video').map((t) => h('div.cl-mix', null,
        h('div.cl-mix__name', null, t.name, t.role ? h('span.cl-pill', null, t.role) : null),
        slider({ label: 'Gain', min: 0, max: 2, value: t.volume ?? 1, fmt: (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-inf'), unit: 'dB', onInput: (v, f) => { if (f) app.commit('Track gain', (q) => { trackById(q, t.id).volume = v; }); } }),
        slider({ label: 'Pan', min: -1, max: 1, value: t.pan ?? 0, onInput: (v, f) => { if (f) app.commit('Track pan', (q) => { trackById(q, t.id).pan = v; }); } }),
        h('div.cl-row', null,
            toggle('Mute', !!t.muted, (on) => app.commit('Mute track', (q) => { trackById(q, t.id).muted = on; })),
            toggle('Solo', !!t.solo, (on) => app.commit('Solo track', (q) => { trackById(q, t.id).solo = on; })))));
    return [...rows, btn('Measure loudness', () => app.emit('loudness'), { icon: 'tachometer-alt' })];
}
