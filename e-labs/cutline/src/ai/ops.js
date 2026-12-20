/* ============================================================
   Cutline — assisted operations that read pixels or audio and
   write ordinary edits: captions, silence and filler removal, scene
   detection, stabilization, point tracking, auto-reframe, auto-zoom,
   auto colour / colour match, match-cut and hook heuristics, and the
   cutout segmenter used by the preview and the exporter.

   Every operation ends in one app.commit(), so each is one undo step
   and the result is plain clips and keyframes the user can edit.
   ============================================================ */

import { clipById, createClip, mainTrack } from '../engine/project.js';
import { removeSourceRanges, splitClip, relayout, insertOnMain, autoCutToBeats, mainClips, placeClip, addTrack } from '../engine/timeline.js';
import { sourceTime, localTimeForSource } from '../engine/time.js';
import { setKeyframe } from '../engine/keyframes.js';
import { fillerRanges, isEmphasis } from '../engine/captions.js';
import { autoColor, colorMatch, detectShots, colorHistogram, toGray, trackPoint, phaseCorrelate, stabilizePath } from '../engine/vision.js';
import { keepRanges } from '../engine/silence.js';
import { sampleFrames } from '../media/decoder.js';
import { toast } from '../ui/dom.js';
import { clamp, uid } from '../engine/util.js';

/* ---------- frame access ---------- */

/** Iterate frames of a media item (RGBA, rotated upright). */
export function framesOf(app, mediaId, { fps = 5, width = 160, from = 0, to = Infinity, signal } = {}) {
    const m = app.p.media[mediaId];
    return sampleFrames({ probe: app.lib.probes.get(mediaId), url: app.lib.url(mediaId), duration: m.duration, fps, width, from, to, signal });
}

/** One frame of a clip at timeline time T as RGBA (small). */
export async function clipFrame(app, c, T, width = 160) {
    const m = app.p.media[c.mediaId];
    if (!m) return null;
    if (m.kind === 'image') {
        const bmp = app.lib.images.get(m.id);
        if (!bmp) return null;
        const h = Math.max(1, Math.round((width * bmp.height) / bmp.width));
        const cv = new OffscreenCanvas(width, h);
        const ctx = cv.getContext('2d');
        ctx.drawImage(bmp, 0, 0, width, h);
        return { w: width, h, rgba: ctx.getImageData(0, 0, width, h).data };
    }
    const s = sourceTime(c, clamp(T - c.start, 0, c.duration));
    for await (const f of framesOf(app, m.id, { fps: 30, width, from: s, to: s + 0.04 })) return f;
    return null;
}

/* ---------- progress helper ---------- */
export function task(label) {
    const ctl = new AbortController();
    const t = toast(label, 'info', 3600 * 1000);
    t.classList.add('cl-toast--task');
    const bar = document.createElement('span'); bar.className = 'cl-toast__bar';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'cl-linkbtn'; cancel.textContent = 'Cancel';
    cancel.onclick = () => ctl.abort();
    t.append(bar, cancel);
    return {
        signal: ctl.signal,
        progress(f, text) { bar.style.width = Math.round(clamp(f, 0, 1) * 100) + '%'; if (text) t.firstChild.textContent = text; },
        done(msg, kind = 'success') { t.remove(); if (msg) toast(msg, kind); }
    };
}

/* ---------- captions ---------- */

export async function autoCaptions(app, mediaIds, { model = 'base', language = null, task: tk = 'transcribe' } = {}) {
    const { transcribe } = await import('./whisper.js');
    const job = task('Loading the speech model (about 80 MB, cached after the first time)…');
    try {
        let k = 0;
        for (const id of mediaIds) {
            const audio = app.lib.getAudio(id);
            if (!audio) continue;
            const r = await transcribe(audio, {
                model, language, task: tk, signal: job.signal,
                onProgress: (e) => {
                    if (e.stage === 'transcribe') job.progress((k + e.done / Math.max(1, e.total)) / mediaIds.length, `Transcribing ${app.p.media[id].name}: ${e.done}/${e.total}`);
                    else if (e.progress !== undefined) job.progress(e.progress / 100, `Downloading model: ${Math.round(e.progress)}%`);
                }
            });
            k++;
            app.commit('Auto captions', (q) => {
                const m = q.media[id];
                if (!m) return;
                if (tk === 'translate') {
                    // a translation has segment timing only: spread words evenly inside each segment
                    const words = [];
                    for (const s of r.segments) {
                        const ws = s.text.split(/\s+/).filter(Boolean);
                        ws.forEach((w, i) => words.push({ id: uid('w'), w, s: +(s.s + ((s.e - s.s) * i) / ws.length).toFixed(3), e: +(s.s + ((s.e - s.s) * (i + 1)) / ws.length).toFixed(3), approx: true }));
                    }
                    m.analysis.transcript = { words, model: r.model, task: 'translate', language: 'en', approximate: true };
                } else m.analysis.transcript = { words: r.words, model: r.model, task: 'transcribe', language };
                q.captions.enabled = true;
                if (!q.captions.mediaIds.includes(id)) q.captions.mediaIds.push(id);
            }, { remix: false });
        }
        job.done('Captions ready. Edit words in the Captions panel.');
    } catch (e) {
        job.done(e.message === 'cancelled' ? 'Cancelled' : 'Captions failed: ' + e.message, e.message === 'cancelled' ? 'info' : 'error');
        console.error(e);
    }
}

/** Remove the source ranges of hidden transcript words / fillers from every clip of the media. */
export function cutWords(app, mediaId, wordIds, label = 'Cut words') {
    const m = app.p.media[mediaId];
    const tr = m && m.analysis.transcript;
    if (!tr) return;
    const set = new Set(wordIds);
    const ranges = tr.words.filter((w) => set.has(w.id)).map((w) => [w.s - 0.02, w.e + 0.02]);
    if (!ranges.length) return;
    app.commit(label, (q) => {
        removeSourceRanges(q, mediaId, mergeRanges(ranges), { minKeep: 0.12 });
        for (const w of q.media[mediaId].analysis.transcript.words) if (set.has(w.id)) w.cut = true;
    });
}

export function removeFillers(app, mediaId) {
    const m = app.p.media[mediaId];
    const tr = m && m.analysis.transcript;
    if (!tr) { toast('Transcribe this media first (Captions panel).', 'warn'); return; }
    const r = fillerRanges(tr.words.filter((w) => !w.cut));
    if (!r.length) { toast('No filler words found.', 'info'); return; }
    app.commit('Remove filler words', (q) => { removeSourceRanges(q, mediaId, mergeRanges(r), { minKeep: 0.12 }); });
    toast(`Removed ${r.length} filler word(s).`, 'success');
}

export async function removeSilence(app, mediaId, { thresholdDb = 'auto', minSilence = 0.45, pad = 0.08 } = {}) {
    const r = await app.audio.silence(mediaId, { thresholdDb, minSilence, pad });
    if (!r.ranges.length) { toast('No silences long enough to cut.', 'info'); return 0; }
    const total = r.ranges.reduce((a, [x, y]) => a + (y - x), 0);
    app.commit('Remove silences', (q) => { removeSourceRanges(q, mediaId, r.ranges, { minKeep: 0.15 }); });
    toast(`Cut ${r.ranges.length} pause(s), ${total.toFixed(1)} s (threshold ${r.threshold.toFixed(0)} dBFS).`, 'success');
    return r.ranges.length;
}

function mergeRanges(rs) {
    const s = rs.map((r) => [...r]).sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const r of s) { const l = out[out.length - 1]; if (l && r[0] <= l[1] + 0.03) l[1] = Math.max(l[1], r[1]); else out.push(r); }
    return out;
}

/* ---------- scene detection ---------- */

export async function detectScenes(app, c) {
    const m = app.p.media[c.mediaId];
    const job = task(`Finding cuts in ${m.name}…`);
    try {
        const frames = [];
        for await (const f of framesOf(app, m.id, { fps: 6, width: 64, from: c.in, to: c.out, signal: job.signal })) {
            frames.push({ t: f.t, rgba: f.rgba });
            job.progress((f.t - c.in) / Math.max(0.1, c.out - c.in));
        }
        const cuts = detectShots(frames, {}).filter((t) => t > c.in + 0.3 && t < c.out - 0.3);
        if (!cuts.length) { job.done('No scene cuts found.', 'info'); return; }
        app.commit('Split at scene cuts', (q) => {
            const x = clipById(q, c.id);
            const times = cuts.map((s) => x.start + localTimeForSource(x, s)).filter(Number.isFinite).sort((a, b) => b - a);
            for (const T of times) splitClip(q, c.id, T);
        });
        job.done(`Split into ${cuts.length + 1} shots.`);
    } catch (e) { job.done(e.name === 'AbortError' || e.message === 'cancelled' ? 'Cancelled' : 'Scene detection failed: ' + e.message, 'error'); }
}

/* ---------- stabilization ---------- */

export async function stabilize(app, c, strength = 0.6) {
    const m = app.p.media[c.mediaId];
    const job = task(`Analysing camera motion in ${m.name}…`);
    try {
        const rate = 15, W = 128;
        let prev = null, h = 0;
        const motions = [];
        for await (const f of framesOf(app, m.id, { fps: rate, width: W, from: c.in, to: c.out, signal: job.signal })) {
            const g = toGray(f.rgba, f.w, f.h);
            h = f.h;
            motions.push(prev ? phaseCorrelate(prev, g, f.w, f.h) : { dx: 0, dy: 0 });
            prev = g;
            job.progress((f.t - c.in) / Math.max(0.1, c.out - c.in));
        }
        const r = stabilizePath(motions, W, h, strength);
        app.commit('Stabilize', (q) => {
            const x = clipById(q, c.id);
            x.stab = { corr: r.corr.map(([a, b]) => [+a.toFixed(5), +b.toFixed(5)]), rate, s0: c.in, zoom: +r.zoom.toFixed(4), strength: 1 };
        });
        job.done(`Stabilized (crop zoom ${((r.zoom - 1) * 100).toFixed(1)} %).`);
    } catch (e) { job.done('Stabilization failed: ' + e.message, 'error'); }
}

/* ---------- point tracking ---------- */

/** Track a point (u, v in 0..1 of the source frame) through clip `c`
    from timeline time T. Stores a path on the target: an overlay follows
    it (target = overlay clip id) or the clip's own mask follows it. */
export async function trackFrom(app, c, u, v, T, { targetId = null, mask = false } = {}) {
    const m = app.p.media[c.mediaId];
    const job = task('Tracking…');
    try {
        const W = 240;
        const s0 = sourceTime(c, clamp(T - c.start, 0, c.duration));
        const frames = [], times = [];
        let fh = 0;
        for await (const f of framesOf(app, m.id, { fps: 15, width: W, from: s0, to: c.reverse ? s0 : c.out, signal: job.signal })) {
            frames.push(toGray(f.rgba, f.w, f.h)); times.push(f.t); fh = f.h;
            job.progress(((f.t - s0) / Math.max(0.1, c.out - s0)) * 0.6);
        }
        const pts = trackPoint(frames, W, fh, u * W, v * fh, { radius: 10, search: 20 });
        job.progress(1);
        const points = pts.map((p, i) => ({ s: +times[i].toFixed(4), x: +(p.x / W).toFixed(5), y: +(p.y / fh).toFixed(5) }));
        const lost = pts.findIndex((p) => p.score < 0.4);
        app.commit('Track point', (q) => {
            if (mask) {
                const x = clipById(q, c.id);
                x.mask.follow = { points, dx: x.mask.x - (u - 0.5), dy: x.mask.y - (v - 0.5) };
            } else {
                const o = clipById(q, targetId);
                o.follow = { clipId: c.id, points, baseX: o.transform.x, baseY: o.transform.y, u0: u, v0: v, dx: 0, dy: 0 };
            }
        });
        job.done(lost > 0 ? `Tracked; confidence drops at ${times[lost].toFixed(1)} s, check the end of the path.` : 'Tracked.');
    } catch (e) { job.done('Tracking failed: ' + e.message, 'error'); }
}

/* ---------- auto reframe ---------- */

/** Keep the subject in a vertical crop of a wide clip: keyframe
    transform.x from face boxes (or the person mask centroid). */
export async function autoReframe(app, c) {
    const { faces, personMask, maskCentroid } = await import('./vision-models.js');
    const m = app.p.media[c.mediaId];
    const job = task('Loading the face model…');
    try {
        const xs = [];
        for await (const f of framesOf(app, m.id, { fps: 3, width: 320, from: c.in, to: c.out, signal: job.signal })) {
            const img = new ImageData(new Uint8ClampedArray(f.rgba), f.w, f.h);
            const bmp = await createImageBitmap(img);
            let fx = null;
            const fs = await faces(bmp);
            if (fs.length) { const b = fs.sort((a, z) => z.w * z.h - a.w * a.h)[0]; fx = b.x + b.w / 2; }
            else { const pm = await personMask(bmp); const ct = pm && maskCentroid(pm); if (ct && ct.area > 0.02) fx = ct.x; }
            bmp.close();
            xs.push({ s: f.t, x: fx });
            job.progress((f.t - c.in) / Math.max(0.1, c.out - c.in), 'Finding the subject…');
        }
        // fill gaps, smooth (critically damped follow), then keyframe
        let last = 0.5;
        for (const p of xs) { if (p.x === null) p.x = last; last = p.x; }
        const sm = []; let y = xs.length ? xs[0].x : 0.5, vel = 0;
        for (const p of xs) { const k = 0.35; vel = vel * 0.6 + (p.x - y) * k; y += vel; sm.push({ s: p.s, x: y }); }
        app.commit('Auto reframe', (q) => {
            const x = clipById(q, c.id);
            x.transform.fit = 'cover';
            const sw = m.width / m.height, cw = q.canvas.width / q.canvas.height;
            const visible = Math.min(1, cw / sw);        // fraction of source width that fits
            delete x.keyframes['transform.x'];
            for (const p of sm) {
                const tl = localTimeForSource(x, p.s);
                if (tl === null || tl < 0 || tl > x.duration) continue;
                const off = clamp(0.5 - p.x, -(1 - visible) / 2, (1 - visible) / 2); // fraction of source width
                const tx = (off * sw) / cw;                  // as a fraction of canvas width
                setKeyframe(x, 'transform.x', +tl.toFixed(3), +tx.toFixed(4), 'smooth');
            }
        });
        job.done('Reframed. The keyframes are on Position X; adjust any of them.');
    } catch (e) { job.done('Reframe failed: ' + e.message, 'error'); }
}

/* ---------- auto zoom (punch-ins) ---------- */

export function autoZoom(app, c, { amount = 0.12, every = 4 } = {}) {
    const m = app.p.media[c.mediaId];
    const tr = m && m.analysis.transcript;
    const beats = app.beats().beats.filter((b) => b > c.start && b < c.start + c.duration);
    const times = [];
    if (tr) for (const w of tr.words) { if (!w.cut && isEmphasis(w.w)) { const tl = localTimeForSource(c, w.s); if (tl !== null && tl > 0.2 && tl < c.duration - 0.3) times.push(tl); } }
    if (!times.length) beats.forEach((b, i) => { if (i % every === 0) times.push(b - c.start); });
    if (!times.length) for (let t = 1; t < c.duration - 0.5; t += 2.5) times.push(t);
    app.commit('Auto zoom', (q) => {
        const x = clipById(q, c.id);
        delete x.keyframes['transform.scale'];
        const base = x.transform.scale;
        setKeyframe(x, 'transform.scale', 0, base, 'hold');
        let lastT = -1;
        for (const t of times) {
            if (t - lastT < 1.2) continue;
            setKeyframe(x, 'transform.scale', +(t - 0.12).toFixed(3), base, 'out');
            setKeyframe(x, 'transform.scale', +t.toFixed(3), +(base * (1 + amount)).toFixed(4), 'hold');
            lastT = t;
        }
    });
    toast(`${times.length} punch-in(s) ${tr ? 'on emphasised words' : beats.length ? 'on beats' : 'every 2.5 s'}.`, 'success');
}

/* ---------- colour ---------- */

export async function applyAutoColor(app, c) {
    const f = await clipFrame(app, c, app.T, 200);
    if (!f) return;
    const r = autoColor(f.rgba);
    app.commit('Auto colour', (q) => {
        const x = clipById(q, c.id);
        x.grade.wheels.gain = r.gains.map((g) => +(g - 1).toFixed(4));
        x.grade.wheels.offset = r.offsets.map((o) => +o.toFixed(4));
        x.grade.wheels.lift = [0, 0, 0];
    });
}

export async function applyColorMatch(app, c, ref) {
    const a = await clipFrame(app, c, clamp(app.T, c.start, c.start + c.duration), 200);
    const b = await clipFrame(app, ref, ref.start + ref.duration / 2, 200);
    if (!a || !b) return;
    const r = colorMatch(a.rgba, b.rgba);
    app.commit('Colour match', (q) => {
        const x = clipById(q, c.id);
        x.grade.wheels.gain = r.gains.map((g) => +(g - 1).toFixed(4));
        x.grade.wheels.offset = r.offsets.map((o) => +o.toFixed(4));
        x.grade.wheels.lift = [0, 0, 0];
    });
}

/* ---------- match cut finder ---------- */

/** For the cut after clip `a`, find the source time in clip `b`'s media
    whose frame is most similar to a's last frame, and slip b to it. */
export async function matchCut(app, a, b) {
    const la = await clipFrame(app, a, a.start + a.duration - 1 / app.p.canvas.fps, 96);
    if (!la) return;
    const ha = colorHistogram(la.rgba);
    const ga = toGray(la.rgba, la.w, la.h);
    const m = app.p.media[b.mediaId];
    const job = task('Looking for a matching frame…');
    let best = null;
    const span = b.out - b.in;
    for await (const f of framesOf(app, m.id, { fps: 6, width: 96, signal: job.signal, to: m.duration - span })) {
        const hb = colorHistogram(f.rgba);
        let d = 0; for (let i = 0; i < ha.length; i++) d += Math.abs(ha[i] - hb[i]);
        const gb = toGray(f.rgba, f.w, f.h);
        let e = 0; const n = Math.min(ga.length, gb.length); for (let i = 0; i < n; i += 3) e += Math.abs(ga[i] - gb[i]);
        const score = d * 0.5 + (e / (n / 3)) * 2;
        if (!best || score < best.score) best = { t: f.t, score };
        job.progress(f.t / Math.max(0.1, m.duration - span));
    }
    if (!best) { job.done('No frames to compare.', 'warn'); return; }
    app.commit('Match cut', (q) => {
        const x = clipById(q, b.id);
        const d = best.t - x.in;
        x.in += d; x.out += d;
    });
    job.done(`Slipped "${m.name}" to ${best.t.toFixed(2)} s for the closest match.`);
}

/* ---------- hook heuristic ---------- */

/** Scores the first three seconds on measurable proxies. Not a model of
    audience behaviour: every point below says what was measured. */
export async function hookReport(app) {
    const p = app.p;
    const items = [];
    const first = mainClips(p)[0];
    const cutsIn3 = mainClips(p).filter((c) => c.start > 0.05 && c.start < 3).length;
    items.push({ ok: cutsIn3 >= 1, text: `${cutsIn3} cut(s) in the first 3 s`, hint: 'A change of shot early tends to hold attention.' });
    const textIn = p.clips.filter((c) => (c.kind === 'text' || c.kind === 'caption') && c.start < 1.2);
    items.push({ ok: textIn.length > 0 || p.captions.enabled, text: textIn.length ? `On-screen text at ${textIn[0].start.toFixed(1)} s` : p.captions.enabled ? 'Captions are on' : 'No on-screen text in the first second', hint: 'Many people watch muted; a text hook carries the opening.' });
    let speechAt = null;
    for (const c of p.clips) {
        const tr = c.mediaId && p.media[c.mediaId]?.analysis?.transcript;
        if (!tr) continue;
        for (const w of tr.words) { const tl = localTimeForSource(c, w.s); if (tl !== null && tl >= 0 && tl <= c.duration) { const T = c.start + tl; if (speechAt === null || T < speechAt) speechAt = T; break; } }
    }
    if (speechAt !== null) items.push({ ok: speechAt < 1, text: `First word at ${speechAt.toFixed(2)} s`, hint: 'Dead air at the start is the most common reason to cut.' });
    if (first && first.kind === 'video') {
        const a = await clipFrame(app, first, 0.05, 64), b = await clipFrame(app, first, Math.min(first.duration, 1.5), 64);
        if (a && b) {
            const ha = colorHistogram(a.rgba), hb = colorHistogram(b.rgba);
            let d = 0; for (let i = 0; i < ha.length; i++) d += Math.abs(ha[i] - hb[i]);
            items.push({ ok: d > 0.25 || cutsIn3 > 0, text: `Visual change over the first 1.5 s: ${(d * 50).toFixed(0)} / 100`, hint: 'Motion, a zoom or a cut in the opening reads as "something is happening".' });
        }
    }
    const zoom = first && Object.keys(first.keyframes || {}).some((k) => k.startsWith('transform.scale'));
    items.push({ ok: !!zoom || (first && (first.effects || []).length > 0), text: zoom ? 'Opening shot has a zoom' : 'No zoom or effect on the opening shot', hint: 'Try Auto zoom or a beat zoom on the first clip.' });
    const score = Math.round((items.filter((i) => i.ok).length / items.length) * 100);
    return { score, items };
}

/* ---------- auto edit (highlight reel) ---------- */

export async function autoEdit(app, videoIds, { maxShots = 24 } = {}) {
    const beats = app.beats().beats;
    const job = task('Choosing moments…');
    const shots = [];
    try {
        let k = 0;
        for (const id of videoIds) {
            const m = app.p.media[id];
            if (m.kind === 'image') { shots.push({ mediaId: id, s: 0, e: 0, score: 0.5 }); continue; }
            let prev = null;
            const frames = [];
            for await (const f of framesOf(app, id, { fps: 4, width: 64, signal: job.signal })) {
                const g = toGray(f.rgba, f.w, f.h);
                let motion = 0; if (prev) for (let i = 0; i < g.length; i += 2) motion += Math.abs(g[i] - prev[i]);
                let mean = 0, sd = 0; for (let i = 0; i < g.length; i += 2) mean += g[i]; mean /= g.length / 2;
                for (let i = 0; i < g.length; i += 2) sd += (g[i] - mean) ** 2; sd = Math.sqrt(sd / (g.length / 2));
                frames.push({ t: f.t, motion: prev ? motion / (g.length / 2) : 0, contrast: sd, rgba: f.rgba });
                prev = g;
            }
            const cuts = [0, ...detectShots(frames, {}), m.duration];
            for (let i = 0; i < cuts.length - 1; i++) {
                const seg = frames.filter((f) => f.t >= cuts[i] && f.t < cuts[i + 1]);
                if (!seg.length) continue;
                const best = seg.reduce((a, b) => (b.motion * 2 + b.contrast > a.motion * 2 + a.contrast ? b : a));
                shots.push({ mediaId: id, s: best.t, score: best.motion * 2 + best.contrast, segEnd: cuts[i + 1], segStart: cuts[i] });
            }
            k++; job.progress(k / videoIds.length);
        }
        shots.sort((a, b) => b.score - a.score);
        const chosen = shots.slice(0, maxShots).sort((a, b) => (a.mediaId === b.mediaId ? a.s - b.s : videoIds.indexOf(a.mediaId) - videoIds.indexOf(b.mediaId)));
        app.commit('Auto edit', (q) => {
            const main = mainTrack(q);
            q.clips = q.clips.filter((c) => c.trackId !== main.id);
            const grid = beats.length > 8 ? beats : Array.from({ length: 129 }, (_, i) => i * 0.5); // 120 BPM when there is no music
            autoCutToBeats(q, chosen.map((s) => ({ mediaId: s.mediaId, in: Math.max(s.segStart ?? 0, s.s - 0.3), out: s.segEnd })), grid, {
                pattern: [2], maxSlots: chosen.length, mediaFor: (id) => q.media[id]
            });
        });
        job.done(`Built ${Math.min(maxShots, shots.length)} shots${beats.length ? ' cut to the beat' : ''}.`);
    } catch (e) { job.done('Auto edit failed: ' + e.message, 'error'); console.error(e); }
}

/* ---------- multicam sync (audio cross-correlation) ---------- */

export async function syncAngles(app, mediaIds) {
    const ref = mediaIds[0];
    const out = { [ref]: 0 };
    for (const id of mediaIds) app.audio.sendMedia(id);
    for (const id of mediaIds.slice(1)) out[id] = await app.audio.call({ type: 'sync', a: ref, b: id }).then((r) => r.offset).catch(() => 0);
    return out;
}

/* ---------- live cutout segmenter for the preview ---------- */

export function makePreviewSegmenter(app) {
    const cache = new Map();
    let vm = null;
    return (L, sources) => {
        const key = L.clipId;
        let e = cache.get(key);
        if (!e) { e = { mask: null, busy: false, stamp: -1 }; cache.set(key, e); }
        const want = L.source && L.source.time !== undefined ? +L.source.time.toFixed(3) : 0;
        if (!e.busy && Math.abs(e.stamp - want) > 1 / 60) {
            const img = L.source.kind === 'image' ? app.lib.images.get(L.source.mediaId) : sources.videoFor(L.clipId);
            if (img && (!(img instanceof HTMLVideoElement) || img.readyState >= 2)) {
                e.busy = true;
                (vm ? Promise.resolve(vm) : import('./vision-models.js').then((m) => (vm = m)))
                    .then((m) => m.personMask(img))
                    .then((mask) => { e.mask = mask; e.stamp = want; e.busy = false; app.requestRender(); })
                    .catch((err) => { e.busy = false; console.warn(err); });
            }
        }
        return e.mask ? { ...e.mask, stamp: e.stamp } : null;
    };
}

export async function exportSegmenter() {
    const m = await import('./vision-models.js');
    return async (L, image) => m.personMask(image);
}
