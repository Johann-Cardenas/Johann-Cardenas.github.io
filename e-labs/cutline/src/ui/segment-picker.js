/* Cutline — Segment picker. Choose the part of a video to use before it
   goes on the timeline: a window over the clip's filmstrip, dragged to
   where the good part is, looped in the preview.

   Two modes:
   - slot mode (`target` = the slot's length): the window starts at the
     slot's length (1x). Shorter or longer windows are allowed and are
     slowed or sped up to fill the slot exactly; the preview plays at that
     speed so what you see is what the slot will show.
   - free mode (no target): the window is the clip, any length. */

import { h, btn, iconBtn, clear, toast, modal } from './dom.js';
import { clampSegment, segmentSpeed, SEGMENT_SPEED } from '../engine/beatplan.js';

const fmtT = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; };

/**
 * @param m     media record (video)
 * @param opts  { target?, start?, len?, title?, okLabel?, note? }
 * @returns Promise<{in, out} | null>
 */
export function segmentPicker(app, m, opts = {}) {
    const url = app.lib.url(m.id);
    if (!url || m.missing) { toast(`${m.name} is not loaded in this browser. Relink it from the Media panel.`, 'warn', 5000); return Promise.resolve(null); }
    const D = m.duration || 0;
    if (!(D > 0)) return Promise.resolve({ in: 0, out: 0 });
    const target = opts.target > 0 ? opts.target : null;
    const sfps = m.fps || app.p.canvas.fps || 30, fr = 1 / sfps;
    const minL = target ? Math.max(fr, target * SEGMENT_SPEED.min) : Math.min(D, Math.max(fr, 0.1));
    const maxL = target ? Math.min(D, target * SEGMENT_SPEED.max) : D;
    const st = { a: 0, L: 0 };
    const set = (a, L) => {
        const LL = Math.max(Math.min(minL, D), Math.min(maxL, L));
        const s = clampSegment(a, LL, D);
        st.a = s.in; st.L = s.out - s.in;
    };
    set(opts.start || 0, opts.len ?? (target ? Math.min(target, D) : Math.min(D, 3)));
    const speed = () => (target ? segmentSpeed(st.L, target) : 1);

    /* ---------- elements ---------- */
    const video = h('video.cl-seg-pick__video', { src: url, muted: true, playsInline: true, preload: 'auto', 'aria-label': `Preview of ${m.name}` });
    video.muted = true;
    const stamp = h('span.cl-seg-pick__stamp');
    const strip = h('canvas.cl-seg-pick__strip', { tabindex: '0', role: 'slider', 'aria-label': 'Segment: drag to move it, drag its edges to change its length. Arrow keys move it by a frame, Shift+arrows by a second.' });
    const playBtn = btn('Play segment', () => (playing ? pause() : play()), { icon: 'play', primary: true, title: 'Loop the segment (Space)' });
    const soundBtn = iconBtn('volume-mute', 'Sound off (the song carries a beat layout)', () => { video.muted = !video.muted; soundBtn.querySelector('i').className = `fas fa-${video.muted ? 'volume-mute' : 'volume-up'}`; });
    const startIn = h('input.cl-input.cl-seg-pick__num', { type: 'number', min: 0, step: +fr.toFixed(4), 'aria-label': 'Start (s)' });
    const lenIn = h('input.cl-input.cl-seg-pick__num', { type: 'number', min: +minL.toFixed(3), max: +maxL.toFixed(3), step: +fr.toFixed(4), 'aria-label': 'Length (s)' });
    startIn.addEventListener('change', () => { set(+startIn.value || 0, st.L); seekTo(st.a); refresh(); });
    lenIn.addEventListener('change', () => { set(st.a, +lenIn.value || st.L); refresh(); });
    const speeds = h('div.cl-chips.cl-seg-pick__speeds');
    const info = h('p.cl-seg-pick__info');
    const nudge = (d) => { set(st.a + d, st.L); seekTo(st.a); refresh(); };

    const body = h('div.cl-seg-pick', null,
        h('div.cl-seg-pick__stage', { style: { aspectRatio: m.width && m.height ? `${m.width} / ${m.height}` : '9 / 16' } }, video, stamp),
        strip,
        h('div.cl-seg-pick__ctl', null,
            iconBtn('step-backward', 'Move back one frame (Left)', () => nudge(-fr)),
            playBtn,
            iconBtn('step-forward', 'Move on one frame (Right)', () => nudge(fr)),
            soundBtn,
            h('label.cl-seg-pick__f', null, h('span.cl-field__label', null, 'Start'), startIn, h('span.cl-unit', null, 's')),
            h('label.cl-seg-pick__f', null, h('span.cl-field__label', null, 'Length'), lenIn, h('span.cl-unit', null, 's'))),
        target ? speeds : null,
        info,
        opts.note ? h('p.cl-note', null, opts.note) : null);

    /* ---------- drawing ---------- */
    const col = (v, d) => (getComputedStyle(document.querySelector('.Cutline') || document.documentElement).getPropertyValue(v).trim() || d);
    let hoverT = null;
    function draw() {
        const dpr = Math.min(2, devicePixelRatio || 1), w = strip.clientWidth || 600, hh = strip.clientHeight || 64;
        if (strip.width !== Math.round(w * dpr) || strip.height !== Math.round(hh * dpr)) { strip.width = Math.round(w * dpr); strip.height = Math.round(hh * dpr); }
        const c = strip.getContext('2d');
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, w, hh);
        const X = (t) => (t / D) * w;
        // filmstrip tiles
        const ar = m.width && m.height ? m.width / m.height : 9 / 16;
        const tw = Math.max(18, hh * ar);
        c.fillStyle = col('--cl-bg3', '#1a283f'); c.fillRect(0, 0, w, hh);
        for (let x = 0; x < w; x += tw) {
            const bmp = app.lib.stripAt(m.id, ((x + tw / 2) / w) * D);
            if (!bmp) continue;
            const s = Math.max(tw / bmp.width, hh / bmp.height);
            c.save(); c.beginPath(); c.rect(x, 0, tw, hh); c.clip();
            c.drawImage(bmp, x + (tw - bmp.width * s) / 2, (hh - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
            c.restore();
        }
        // outside the window dimmed
        const x0 = X(st.a), x1 = X(st.a + st.L);
        c.fillStyle = 'rgba(4,8,16,0.62)';
        c.fillRect(0, 0, x0, hh); c.fillRect(x1, 0, w - x1, hh);
        const accent = col('--cl-accent', '#22d3d1');
        c.strokeStyle = accent; c.lineWidth = 2;
        c.strokeRect(x0 + 1, 1, Math.max(2, x1 - x0 - 2), hh - 2);
        c.fillStyle = accent;
        for (const x of [x0, x1]) c.fillRect(Math.round(x) - 3, hh / 2 - 12, 6, 24);
        // playhead and hover
        if (hoverT !== null && !drag) { c.fillStyle = 'rgba(255,255,255,0.5)'; c.fillRect(X(hoverT), 0, 1, hh); }
        c.fillStyle = '#fff'; c.fillRect(X(video.currentTime || 0) - 0.75, 0, 1.5, hh);
    }
    function refresh() {
        startIn.value = st.a.toFixed(2);
        lenIn.value = st.L.toFixed(2);
        const sp = speed();
        if (target) {
            clear(speeds).append(...[[0.5, '0.5x slow'], [1, '1x'], [2, '2x fast']].map(([k, l]) => {
                const L = target * k, ok = L <= D + 1e-6;
                return h('button.cl-chip', { type: 'button', disabled: !ok, 'aria-pressed': Math.abs(sp - k) < 1e-3 ? 'true' : 'false', title: ok ? `Use ${L.toFixed(2)} s of the clip` : `The clip is only ${D.toFixed(2)} s`, onclick: () => { set(st.a, L); refresh(); } }, l);
            }));
        }
        clear(info).append(
            h('strong', null, `${fmtT(st.a)} – ${fmtT(st.a + st.L)}`), ` · ${st.L.toFixed(2)} s of ${D.toFixed(2)} s`,
            target ? h('span', { class: Math.abs(sp - 1) > 1e-3 ? 'cl-seg-pick__warn' : '' }, ` · fills the ${target.toFixed(2)} s slot at ${sp.toFixed(2)}x${sp < 1 - 1e-3 ? ' (slow motion)' : sp > 1 + 1e-3 ? ' (sped up)' : ''}`) : null);
        video.playbackRate = Math.max(0.0625, Math.min(16, sp));
        draw();
    }
    const seekTo = (t) => { try { video.currentTime = Math.max(0, Math.min(D - 1e-3, t)); } catch { /* not ready */ } };
    video.addEventListener('seeked', draw);
    video.addEventListener('loadeddata', () => { seekTo(st.a); draw(); });
    video.addEventListener('timeupdate', () => { stamp.textContent = fmtT(video.currentTime); });

    /* ---------- playback: loop the window ---------- */
    let playing = false, raf = 0;
    function play() {
        playing = true;
        if (video.currentTime < st.a || video.currentTime >= st.a + st.L - fr / 2) seekTo(st.a);
        video.play().catch(() => {});
        playBtn.querySelector('i').className = 'fas fa-pause';
        playBtn.lastChild.textContent = 'Pause';
        loop();
    }
    function pause() {
        playing = false; cancelAnimationFrame(raf); video.pause();
        playBtn.querySelector('i').className = 'fas fa-play';
        playBtn.lastChild.textContent = 'Play segment';
        draw();
    }
    function loop() {
        if (!playing) return;
        if (video.currentTime >= st.a + st.L - fr / 2 || video.currentTime < st.a - 0.05 || video.ended) { seekTo(st.a); if (video.paused) video.play().catch(() => {}); }
        draw();
        raf = requestAnimationFrame(loop);
    }

    /* ---------- dragging on the strip ---------- */
    let drag = null;
    const tAt = (ev) => { const r = strip.getBoundingClientRect(); return Math.max(0, Math.min(D, ((ev.clientX - r.left) / r.width) * D)); };
    const pxPerS = () => (strip.clientWidth || 600) / D;
    strip.style.touchAction = 'none';
    strip.addEventListener('pointerdown', (ev) => {
        strip.setPointerCapture(ev.pointerId);
        const t = tAt(ev), edgeTol = 9 / pxPerS();
        if (Math.abs(t - st.a) <= edgeTol && st.L > minL - 1e-9) drag = { kind: 'start', end: st.a + st.L };
        else if (Math.abs(t - (st.a + st.L)) <= edgeTol) drag = { kind: 'end' };
        else if (t > st.a && t < st.a + st.L) drag = { kind: 'move', off: t - st.a };
        else { set(t - st.L / 2, st.L); drag = { kind: 'move', off: st.L / 2 }; }
        seekTo(drag.kind === 'end' ? st.a + st.L - fr : st.a);
        refresh();
    });
    strip.addEventListener('pointermove', (ev) => {
        const t = tAt(ev);
        if (!drag) {
            hoverT = t;
            const edgeTol = 9 / pxPerS();
            strip.style.cursor = Math.abs(t - st.a) <= edgeTol || Math.abs(t - (st.a + st.L)) <= edgeTol ? 'ew-resize' : t > st.a && t < st.a + st.L ? 'grab' : 'pointer';
            if (!playing) seekTo(t);
            draw();
            return;
        }
        if (drag.kind === 'move') { set(t - drag.off, st.L); seekTo(st.a); }
        else if (drag.kind === 'end') { set(st.a, t - st.a); seekTo(st.a + st.L - fr); }
        else { const e = drag.end; const L = Math.max(minL, Math.min(maxL, e - t)); set(e - L, L); seekTo(st.a); }
        refresh();
    });
    const up = () => { if (!drag) return; drag = null; if (!playing) seekTo(st.a); draw(); };
    strip.addEventListener('pointerup', up);
    strip.addEventListener('pointercancel', up);
    strip.addEventListener('pointerleave', () => { hoverT = null; if (!drag && !playing) seekTo(st.a); draw(); });
    strip.addEventListener('keydown', (ev) => {
        if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
        ev.preventDefault();
        nudge((ev.key === 'ArrowRight' ? 1 : -1) * (ev.shiftKey ? 1 : fr));
    });

    // thumbnails arrive in the background
    app.lib.filmstrip(m);
    const offStrip = app.lib.on((type, id) => { if (type === 'strip' && id === m.id) draw(); });

    return new Promise((resolve) => {
        let done = false;
        const finish = (v) => { if (done) return; done = true; resolve(v); };
        const dlg = modal(opts.title || `Choose the part of ${m.name}`, body, {
            wide: true,
            onClose: () => { pause(); ro.disconnect(); offStrip(); video.removeAttribute('src'); video.load(); finish(null); },
            actions: [
                { label: 'Cancel', onClick: () => {} },
                { label: opts.okLabel || 'Use this part', primary: true, icon: 'check', onClick: () => finish({ in: st.a, out: st.a + st.L }) }
            ]
        });
        dlg.el.classList.add('cl-modal--segment');
        dlg.el.addEventListener('keydown', (ev) => {
            if (ev.target.matches('input, select, textarea')) return;
            if (ev.key === ' ') { ev.preventDefault(); playing ? pause() : play(); }
            else if (ev.key === 'Enter' && !ev.target.matches('button')) { ev.preventDefault(); finish({ in: st.a, out: st.a + st.L }); dlg.close(); }
        });
        const ro = new ResizeObserver(draw);
        ro.observe(strip);
        refresh();
        setTimeout(() => strip.focus(), 40);
    });
}

export { fmtT };
