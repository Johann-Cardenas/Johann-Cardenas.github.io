/* Cutline — Beat layout dialog. Pick an extract of a song (snapped to
   whole bars), compare clip layouts whose cuts all land on detected
   beats, audition one against the music, and build it on the timeline:
   placeholder slots, or slots filled with footage. */

import { h, icon, btn, clear, toast, modal, segmented, slider, select, toggle, pickFiles } from './dom.js';
import { snapExtract, suggestExtracts, planLayouts, alignCuts, buildBeatLayout, beatGrid, PACES, mmss } from '../engine/beatplan.js';
import { mainClips } from '../engine/timeline.js';
import { loadShelf, ensureSongLoaded, analyseSong, songMedia } from './songs-shelf.js';
import { store } from '../media/store.js';

const slotHue = (k) => `hsl(${(186 + k * 47) % 360} 42% 34%)`;

export async function beatLayoutDialog(app, songId) {
    if (app.layoutOpen) return;                         // a second click while it loads
    app.layoutOpen = true;
    try { await openDialog(app, songId); } finally { if (!document.querySelector('.cl-modal--layout')) app.layoutOpen = false; }
}

async function openDialog(app, songId) {
    await loadShelf(app);
    const e = app.shelf.find((x) => x.id === songId);
    if (!e) return;
    let m;
    try {
        m = await ensureSongLoaded(app, e);
        if (!e.analysis) { const t = toast(`Analysing ${e.title}…`, 'info', 120000); try { await analyseSong(app, e); } finally { t.remove(); } }
    } catch (err) { toast(err.message, 'error', 6000); return; }
    const A = e.analysis.beats, sections = e.analysis.sections || [];
    if (!A || !A.times || A.times.length < 8) { toast('Too few beats were found in this song to plan a layout. Tap beats by hand (B) instead.', 'warn', 6000); return; }
    const audio = app.lib.getAudio(m.id), peaks = app.lib.peaks.get(m.id);
    const songDur = audio.channels[0].length / audio.sr;
    const fps = app.p.canvas.fps;
    const sugg = suggestExtracts(A, sections, 12);
    app.layoutUi = app.layoutUi || {};
    const st = app.layoutUi[e.id] = app.layoutUi[e.id] || {
        start: e.lastExtract ? e.lastExtract.start : (sugg[0] ? sugg[0].start : A.times[0]),
        len: e.lastExtract ? e.lastExtract.len : 12, pace: 'balanced', clips: 0, pick: null, fill: 'library', mute: true
    };
    let ex, layouts, sel, align;
    const recompute = () => {
        ex = snapExtract(A, st.start, st.len);
        layouts = planLayouts(A, ex, { pace: st.pace, clips: st.clips, sections });
        sel = layouts.find((l) => l.id === st.pick) || layouts[0];
        const seg = beatGrid(A).slice(ex.b0, ex.b1 + 1);
        align = sel ? alignCuts([seg[0].t, ...sel.slots.map((s) => seg[s.b1].t)], fps) : null;
    };
    recompute();

    /* ---------- elements ---------- */
    const b = A;
    const stats = h('div.cl-bl__stats', null,
        h('span', null, icon('drum'), ` ${b.bpm.toFixed(1)} BPM`),
        e.analysis.key ? h('span', null, e.analysis.key.key) : null,
        h('span', null, mmss(songDur).replace(/\.\d$/, '')),
        h('span', { title: 'How sure the tempo estimate is (0 to 1). Below ~0.3, check the beats by ear.' }, `confidence ${b.confidence.toFixed(2)}`));
    const over = h('canvas.cl-bl__over', { 'aria-label': 'Whole song: click or drag to choose where the extract starts', role: 'slider', tabindex: '0' });
    const detail = h('canvas.cl-bl__detail', { 'aria-hidden': 'true' });
    const chips = h('div.cl-chips', null, sugg.map((s) => h('button.cl-chip', { type: 'button', title: `Start at ${mmss(s.start)}`, onclick: () => { st.start = s.start; update(); } }, s.label)));
    const lenField = slider({ label: 'Length', min: 4, max: 30, step: 0.5, value: st.len, unit: 's', title: 'Snapped to whole bars, starting on a downbeat', fmt: (v) => (+v).toFixed(1), onInput: (v) => { st.len = v; update(); } });
    const paceSeg = h('div');
    const clipsIn = h('input.cl-input.cl-bl__n', { type: 'number', min: 0, max: 40, step: 1, value: st.clips || '', placeholder: 'any', 'aria-label': 'Number of clips you have' });
    clipsIn.addEventListener('input', () => { st.clips = Math.max(0, Math.min(40, Math.round(+clipsIn.value || 0))); st.pick = null; update(); });
    const cards = h('div.cl-bl__cards', { role: 'radiogroup', 'aria-label': 'Layouts' });
    const box = h('div.cl-bl__box', null, h('span.cl-bl__num'), h('span.cl-bl__dur'), h('span.cl-bl__bar', null, h('i')), h('span.cl-bl__flash'), h('span.cl-bl__beat'));
    const playBtn = btn('Play extract', () => (playing ? stop() : play()), { icon: 'play', primary: true, title: 'Hear the extract with the cuts flashing (Space)' });
    const info = h('p.cl-note.cl-bl__info');
    const mainN = mainClips(app.p).filter((c) => c.mediaId && c.kind !== 'color').length;
    const fillSel = select([['library', 'Pick a clip and its part for each slot'], ['placeholders', 'Empty slots, fill later'], ['main', `The ${mainN} clip(s) on the main track`], ['files', 'Choose clips or photos…']].filter(([k]) => k !== 'main' || mainN), st.fill, (v) => { st.fill = v; });
    const muteT = toggle('Mute the clips\' own sound', st.mute, (on) => { st.mute = on; });

    const body = h('div.cl-bl', null,
        h('div.cl-bl__song', null, h('strong', null, e.title), e.artist ? h('span', null, ` · ${e.artist}`) : null, stats),
        over, chips,
        h('div.cl-bl__ctl', null, lenField, h('div.cl-bl__pace', null, h('label.cl-field__label', null, 'Pace'), paceSeg), h('label.cl-bl__clips', null, h('span.cl-field__label', null, 'Clips I have'), clipsIn)),
        detail,
        h('div.cl-bl__main', null, cards, h('div.cl-bl__aud', null, box, playBtn)),
        info,
        h('div.cl-bl__fill', null, h('label.cl-field__label', null, 'Fill with'), fillSel, muteT),
        h('p.cl-note', null, 'Building replaces the main track and puts the extract on a Music track at 0:00. Ctrl+Z undoes it.'));

    /* ---------- drawing ---------- */
    const ctx2 = (cv) => {
        const dpr = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth || 600, hh = cv.clientHeight || 60;
        if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr); }
        const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, hh);
        return [c, w, hh];
    };
    const col = (v, d) => (getComputedStyle(document.querySelector('.Cutline') || document.documentElement).getPropertyValue(v).trim() || d);
    const wave = (c, w, hh, t0, t1, color) => {
        if (!peaks) return;
        const n = peaks.length / 2, rate = n / songDur;
        c.fillStyle = color;
        for (let x = 0; x < w; x++) {
            const a = Math.floor((t0 + (x / w) * (t1 - t0)) * rate), z = Math.max(a + 1, Math.floor((t0 + ((x + 1) / w) * (t1 - t0)) * rate));
            let lo = 0, hi = 0;
            for (let i = a; i < z && i < n; i++) { if (peaks[2 * i] < lo) lo = peaks[2 * i]; if (peaks[2 * i + 1] > hi) hi = peaks[2 * i + 1]; }
            c.fillRect(x, hh / 2 - hi * hh * 0.45, 1, Math.max(1, (hi - lo) * hh * 0.45));
        }
    };
    function drawOver() {
        const [c, w, hh] = ctx2(over);
        const accent = col('--cl-accent', '#22d3d1'), muted = col('--cl-muted', '#7c8aa5');
        const maxE = Math.max(...sections.map((s) => s.energy), 1);
        for (const s of sections) {
            c.fillStyle = `rgba(99,102,241,${0.06 + 0.22 * (s.energy / maxE)})`;
            c.fillRect((s.start / songDur) * w, 0, ((s.end - s.start) / songDur) * w, hh);
        }
        wave(c, w, hh, 0, songDur, muted);
        const x0 = (ex.start / songDur) * w, x1 = (ex.end / songDur) * w;
        c.fillStyle = 'rgba(34,211,209,0.18)'; c.fillRect(x0, 0, x1 - x0, hh);
        c.strokeStyle = accent; c.lineWidth = 2; c.strokeRect(x0 + 1, 1, Math.max(2, x1 - x0 - 2), hh - 2);
        if (playing) { const x = ((ex.start + nowT()) / songDur) * w; c.fillStyle = '#fff'; c.fillRect(x, 0, 1.5, hh); }
    }
    function drawDetail() {
        const [c, w, hh] = ctx2(detail);
        const T = ex.end - ex.start, X = (t) => ((t - ex.start) / T) * w;
        const stripH = 16, waveH = hh - stripH - 4;
        if (sel) sel.slots.forEach((s, k) => {
            c.fillStyle = slotHue(k);
            c.fillRect(X(ex.start + s.t0) + 1, hh - stripH, X(ex.start + s.t1) - X(ex.start + s.t0) - 2, stripH);
            if (X(ex.start + s.t1) - X(ex.start + s.t0) > 16) { c.fillStyle = 'rgba(255,255,255,0.85)'; c.font = '600 10px system-ui, sans-serif'; c.fillText(String(k + 1), X(ex.start + s.t0) + 4, hh - 4); }
        });
        c.save(); c.translate(0, 0); wave(c, w, waveH, ex.start, ex.end, col('--cl-muted', '#7c8aa5')); c.restore();
        const grid = beatGrid(A).slice(ex.b0, ex.b1 + 1);
        for (const g of grid) { c.fillStyle = g.down ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.18)'; c.fillRect(Math.round(X(g.t)), 0, 1, g.down ? waveH : waveH * 0.35); }
        if (sel) { c.fillStyle = col('--cl-accent', '#22d3d1'); for (const s of sel.slots.slice(1)) c.fillRect(Math.round(X(ex.start + s.t0)) - 1, 0, 2, hh); }
        if (playing) { c.fillStyle = '#fff'; c.fillRect(X(ex.start + nowT()), 0, 1.5, hh); }
    }

    function renderCards() {
        clear(cards).append(...layouts.map((L) => {
            const on = L === sel;
            return h('button.cl-bl__card', { type: 'button', role: 'radio', 'aria-checked': on ? 'true' : 'false', onclick: () => { st.pick = L.id; sel = L; recompute(); renderCards(); drawDetail(); updateInfo(); } },
                h('span.cl-bl__name', null, L.name, L.recommended ? h('span.cl-pill.cl-bl__best', null, L.yours ? 'Your count' : `Best for ${PACES[st.pace].label.toLowerCase()}`) : null),
                h('span.cl-bl__sum', null, L.summary),
                h('span.cl-bl__strip', null, L.slots.map((s, k) => h('i', { style: { flexGrow: String(s.dur), background: slotHue(k) }, title: `${k + 1}: ${s.dur.toFixed(2)} s (${s.beats} beat${s.beats > 1 ? 's' : ''})` }, L.count <= 16 ? String(k + 1) : ''))));
        }));
        if (!layouts.length) cards.append(h('p.cl-note', null, 'No layout fits this extract. Make it longer.'));
    }
    function updateInfo() {
        const bars = ex.bars;
        lenField.querySelector('.cl-num').value = (ex.end - ex.start).toFixed(1);
        clear(info).append(
            h('strong', null, `${bars} bar${bars === 1 ? '' : 's'}, ${(ex.end - ex.start).toFixed(2)} s from ${mmss(ex.start)}. `),
            align ? h('span', { title: 'Cuts can only sit on frames, so each takes the frame next to its beat. They lean early: viewers notice a picture change after the beat much sooner than one just before it (ITU-R BT.1359: 45 ms against 125 ms).' }, `Every cut is on a detected beat: on ${fps} fps frames, at most ${(align.late * 1000).toFixed(1)} ms after it (or ${(align.early * 1000).toFixed(1)} ms before).`) : null);
    }
    function update() { recompute(); renderCards(); drawOver(); drawDetail(); updateInfo(); }
    const paceOpts = Object.entries(PACES).map(([k, v]) => [k, v.label]);
    const drawPace = () => clear(paceSeg).append(segmented(paceOpts, st.pace, (v) => { st.pace = v; st.pick = null; drawPace(); update(); }));
    drawPace();

    /* ---------- choosing the extract on the overview ---------- */
    const atX = (ev) => { const r = over.getBoundingClientRect(); return Math.max(0, Math.min(songDur, ((ev.clientX - r.left) / r.width) * songDur)); };
    let dragOff = null;
    over.addEventListener('pointerdown', (ev) => {
        over.setPointerCapture(ev.pointerId);
        const t = atX(ev);
        dragOff = t >= ex.start && t <= ex.end ? t - ex.start : (ex.end - ex.start) / 2;
        st.start = t - dragOff; update();
    });
    over.addEventListener('pointermove', (ev) => { if (dragOff === null) return; st.start = atX(ev) - dragOff; recompute(); drawOver(); drawDetail(); updateInfo(); });
    over.addEventListener('pointerup', () => { dragOff = null; renderCards(); });
    over.addEventListener('keydown', (ev) => {
        if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
        ev.preventDefault();
        st.start = ex.start + (ev.key === 'ArrowRight' ? 1 : -1) * (ex.barLen || 2) * (ev.shiftKey ? 4 : 1); update();
    });

    /* ---------- audition ---------- */
    let playing = false, src = null, t0 = 0, raf = 0, lastK = -1, lastBeat = -1;
    const actx = () => app.audio.ctx;
    const nowT = () => (playing && actx() ? Math.max(0, actx().currentTime - t0 - (actx().outputLatency || actx().baseLatency || 0)) : 0);
    function play() {
        stop();
        const sr = audio.sr, s0 = Math.floor(ex.start * sr), s1 = Math.min(audio.channels[0].length, Math.floor(ex.end * sr));
        const fade = Math.floor(0.008 * sr);
        const chans = audio.channels.map((ch) => { const c = ch.slice(s0, s1); for (let i = 0; i < fade && i < c.length; i++) { c[i] *= i / fade; c[c.length - 1 - i] *= i / fade; } return c; });
        app.audio.stopAudition();
        src = app.audio.playBuffer(chans, sr);
        t0 = actx().currentTime;
        playing = true; lastK = -1; lastBeat = -1;
        playBtn.lastChild.textContent = 'Stop';
        playBtn.querySelector('i').className = 'fas fa-stop';
        tick();
    }
    function stop() {
        if (src) { try { src.stop(); } catch { /* */ } src = null; }
        playing = false; cancelAnimationFrame(raf);
        playBtn.lastChild.textContent = 'Play extract';
        const i = playBtn.querySelector('i'); if (i) i.className = 'fas fa-play';
        paintBox(-1, 0, false, false); drawOver(); drawDetail();
    }
    const grid = () => beatGrid(A).slice(ex.b0, ex.b1 + 1).map((g) => g.t - ex.start);
    function tick() {
        const t = nowT();
        if (t >= ex.end - ex.start) { stop(); return; }
        const k = sel ? sel.slots.findIndex((s) => t < s.t1) : -1;
        const gb = grid(); let bi = 0; while (bi + 1 < gb.length && gb[bi + 1] <= t) bi++;
        paintBox(k, sel && k >= 0 ? (t - sel.slots[k].t0) / sel.slots[k].dur : 0, k !== lastK, bi !== lastBeat);
        lastK = k; lastBeat = bi;
        drawOver(); drawDetail();
        raf = requestAnimationFrame(tick);
    }
    function paintBox(k, frac, cut, beat) {
        box.style.background = k >= 0 ? slotHue(k) : '';
        box.querySelector('.cl-bl__num').textContent = k >= 0 ? String(k + 1) : sel ? `${sel.count}` : '';
        box.querySelector('.cl-bl__dur').textContent = k >= 0 ? `${sel.slots[k].dur.toFixed(2)} s` : sel ? 'clips' : '';
        box.querySelector('.cl-bl__bar i').style.width = `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%`;
        if (cut && k > 0) { const f = box.querySelector('.cl-bl__flash'); f.classList.remove('is-on'); void f.offsetWidth; f.classList.add('is-on'); }
        if (beat) { const d = box.querySelector('.cl-bl__beat'); d.classList.remove('is-on'); void d.offsetWidth; d.classList.add('is-on'); }
    }

    /* ---------- build ---------- */
    async function build() {
        if (!sel) return false;
        stop();
        let sources = [];
        if (st.fill === 'main') sources = mainClips(app.p).filter((c) => c.mediaId && c.kind !== 'color').map((c) => ({ mediaId: c.mediaId, in: c.kind === 'image' ? 0 : c.in, out: c.kind === 'image' ? 0 : c.out }));
        else if (st.fill === 'files') {
            const fs = await pickFiles({ accept: 'video/*,image/*' });
            if (!fs.length) return false;
            const media = await app.importFiles(fs, { place: false });
            sources = media.filter((x) => x && x.id && (x.kind === 'video' || x.kind === 'image')).map((x) => ({ mediaId: x.id }));
        }
        let r;
        const L = sel, X = ex;
        app.commit(`Beat layout: ${L.name}`, (q) => {
            const rec = q.media[m.id] || songMedia(e);
            rec.duration = rec.duration || songDur;
            rec.analysis = JSON.parse(JSON.stringify(e.analysis));
            q.media[m.id] = rec;
            r = buildBeatLayout(q, { media: rec, analysis: A, extract: X, layout: L, sources, fitFor: (mm) => app.fitFor(mm), muteFootage: st.mute });
        });
        e.lastExtract = { start: X.start, len: st.len };
        store.set('songShelf.v1', app.shelf).catch(() => {});
        app.select([]);
        app.seek(0);
        app.emit('media');
        app.emit('fit-timeline');
        void r;
        if (st.fill === 'library') {
            app.emit('fill-slots');
            return true;
        }
        toast(`${L.count} slots on the beat of ${e.title} (${mmss(X.start)}–${mmss(X.end)}). ${sources.length ? 'Filled with your clips. Right-click a slot to change the part it uses.' : 'Double-click a slot (or drag a clip from Media onto it) to fill it.'}`, 'success', 7000);
        return true;
    }

    const dlg = modal(`Beat layout · ${e.title}`, body, {
        wide: true,
        onClose: () => { stop(); ro.disconnect(); app.layoutOpen = false; },
        actions: [{ label: 'Cancel', onClick: () => {} }, { label: 'Build on timeline', primary: true, icon: 'magic', onClick: (close) => { build().then((ok) => { if (ok) close(); }); return false; } }]
    });
    dlg.el.classList.add('cl-modal--layout');
    dlg.el.addEventListener('keydown', (ev) => {
        if (ev.key === ' ' && !ev.target.matches('input, select, textarea')) { ev.preventDefault(); playing ? stop() : play(); }
    });
    const ro = new ResizeObserver(() => { drawOver(); drawDetail(); });
    ro.observe(over); ro.observe(detail);
    update();
    paintBox(-1, 0, false, false);
}
